"""Aircraft state management.

``TrafficService`` owns the current global traffic snapshot. It

* refreshes from the provider either on a background schedule or on demand,
* coalesces concurrent refreshes (in-process lock + distributed cache lock),
* shares the latest snapshot between instances through the cache backend,
* backs off exponentially after provider failures and honours ``Retry-After``,
* keeps serving the last good snapshot and reports how stale it is.
"""

from __future__ import annotations

import asyncio
import contextlib
import gzip
import json
import logging
import random
import time
from collections import Counter
from dataclasses import dataclass
from typing import Any, Protocol

from app.cache.backend import CacheBackend
from app.core.config import Settings
from app.providers.models import STATE_FIELDS, AircraftState, TrafficSnapshot
from app.providers.opensky import ProviderError
from app.services.analytics import compact_stats, compute_summary
from app.services.history import HistoryStore
from app.services.reference import ReferenceData

logger = logging.getLogger("aerotrack.traffic")

SNAPSHOT_CACHE_KEY = "traffic:snapshot:v1"
REFRESH_LOCK_KEY = "traffic:refresh"


class StateProvider(Protocol):
    name: str
    attribution: str

    async def fetch_states(self) -> TrafficSnapshot: ...


@dataclass
class FeedStatus:
    state: str  # live | stale | unavailable | demo
    source: str
    attribution: str
    data_time: int | None
    fetched_at: float | None
    age_seconds: float | None
    refresh_interval_seconds: int
    stale_after_seconds: int
    last_attempt_at: float | None
    last_error: str | None
    consecutive_failures: int
    next_attempt_at: float | None
    aircraft_count: int
    authenticated: bool

    def as_dict(self) -> dict[str, Any]:
        return {k: (round(v, 1) if isinstance(v, float) else v) for k, v in self.__dict__.items()}


def encode_snapshot(snapshot: TrafficSnapshot) -> bytes:
    payload = {
        "source": snapshot.source,
        "data_time": snapshot.data_time,
        "fetched_at": snapshot.fetched_at,
        "is_demo": snapshot.is_demo,
        "rows": [s.to_row() for s in snapshot.states],
    }
    return gzip.compress(json.dumps(payload, separators=(",", ":")).encode(), compresslevel=5)


def decode_snapshot(raw: bytes) -> TrafficSnapshot:
    payload = json.loads(gzip.decompress(raw))
    return TrafficSnapshot(
        source=payload["source"],
        data_time=payload["data_time"],
        fetched_at=payload["fetched_at"],
        is_demo=payload.get("is_demo", False),
        states=[AircraftState.from_row(row) for row in payload["rows"]],
    )


class TrafficService:
    def __init__(
        self,
        provider: StateProvider,
        cache: CacheBackend,
        settings: Settings,
        reference: ReferenceData,
        history: HistoryStore | None = None,
        *,
        authenticated: bool = False,
        clock: Any = time.time,
    ) -> None:
        self._provider = provider
        self._cache = cache
        self._settings = settings
        self._reference = reference
        self._history = history
        self._authenticated = authenticated
        self._clock = clock
        self._snapshot: TrafficSnapshot | None = None
        self._refresh_lock = asyncio.Lock()
        self._failures = 0
        self._last_error: str | None = None
        self._last_attempt: float | None = None
        self._next_attempt_at = 0.0
        self._derived: dict[str, Any] = {}
        self._derived_version: str | None = None
        self._background: asyncio.Task | None = None
        self._last_shared_check = float("-inf")

    # ------------------------------------------------------------------ status
    @property
    def refresh_interval(self) -> int:
        return self._settings.effective_refresh_seconds

    @property
    def stale_after(self) -> int:
        return self._settings.effective_stale_seconds

    def status(self) -> FeedStatus:
        snapshot = self._snapshot
        now = self._clock()
        age = now - snapshot.data_time if snapshot else None
        if snapshot is None:
            state = "unavailable"
        elif snapshot.is_demo:
            state = "demo"
        elif age is not None and age <= self.stale_after:
            state = "live"
        else:
            state = "stale"
        return FeedStatus(
            state=state,
            source=snapshot.source if snapshot else self._provider.name,
            attribution=self._provider.attribution,
            data_time=snapshot.data_time if snapshot else None,
            fetched_at=snapshot.fetched_at if snapshot else None,
            age_seconds=max(0.0, age) if age is not None else None,
            refresh_interval_seconds=self.refresh_interval,
            stale_after_seconds=self.stale_after,
            last_attempt_at=self._last_attempt,
            last_error=self._last_error,
            consecutive_failures=self._failures,
            next_attempt_at=self._next_attempt_at or None,
            aircraft_count=len(snapshot.states) if snapshot else 0,
            authenticated=self._authenticated,
        )

    # --------------------------------------------------------------- snapshots
    async def current(self) -> TrafficSnapshot | None:
        """Return the newest snapshot, refreshing first when running on demand."""
        if self._settings.ingest_mode == "on_demand" and self._needs_refresh():
            await self.refresh()
        elif not self._is_fresh() and self._clock() - self._last_shared_check >= 5:
            # Another instance may own ingestion; pick up its newer snapshot.
            self._last_shared_check = self._clock()
            await self._load_shared()
        return self._snapshot

    def _is_fresh(self) -> bool:
        snapshot = self._snapshot
        return snapshot is not None and self._clock() - snapshot.fetched_at < self.refresh_interval

    def _needs_refresh(self) -> bool:
        if self._clock() < self._next_attempt_at:
            return False
        if self._snapshot is None:
            return True
        return self._clock() - self._snapshot.fetched_at >= self.refresh_interval

    async def _load_shared(self) -> None:
        raw = await self._cache.get(SNAPSHOT_CACHE_KEY)
        if raw is None:
            return
        try:
            shared = decode_snapshot(raw)
        except (ValueError, KeyError, OSError, TypeError) as exc:
            logger.warning("discarding unreadable cached snapshot", extra={"error": str(exc)})
            return
        if self._snapshot is None or shared.fetched_at > self._snapshot.fetched_at:
            self._snapshot = shared

    async def refresh(self, *, force: bool = False) -> bool:
        """Fetch a new snapshot. Returns ``True`` when fresh data is available afterwards."""
        async with self._refresh_lock:
            await self._load_shared()
            if not force and self._is_fresh():
                return True
            if not force and self._clock() < self._next_attempt_at:
                return False
            if not await self._cache.acquire_lock(REFRESH_LOCK_KEY, 60):
                return self._snapshot is not None
            self._last_attempt = self._clock()
            started = time.perf_counter()
            try:
                snapshot = await self._provider.fetch_states()
            except ProviderError as exc:
                self._record_failure(str(exc), exc.retry_after)
                return False
            except Exception as exc:
                logger.exception("unexpected provider failure")
                self._record_failure(f"{exc.__class__.__name__}: {exc}", None)
                return False
            finally:
                await self._cache.release_lock(REFRESH_LOCK_KEY)

            self._snapshot = snapshot
            self._failures = 0
            self._last_error = None
            self._next_attempt_at = 0.0
            await self._cache.set(
                SNAPSHOT_CACHE_KEY, encode_snapshot(snapshot), ttl_seconds=self.stale_after * 6
            )
            logger.info(
                "traffic snapshot refreshed",
                extra={
                    "source": snapshot.source,
                    "aircraft": len(snapshot.states),
                    "ms": round((time.perf_counter() - started) * 1000),
                    "credits_remaining": getattr(self._provider, "credits_remaining", None),
                },
            )
        await self._persist(snapshot)
        return True

    def _record_failure(self, message: str, retry_after: float | None) -> None:
        self._failures += 1
        self._last_error = message
        delay = min(
            self._settings.backoff_base_seconds * 2 ** (self._failures - 1),
            self._settings.backoff_max_seconds,
        ) * random.uniform(0.8, 1.2)
        if retry_after:
            delay = max(delay, retry_after)
        self._next_attempt_at = self._clock() + delay
        logger.warning(
            "traffic refresh failed",
            extra={"error": message, "failures": self._failures, "retry_in_s": round(delay)},
        )

    async def _persist(self, snapshot: TrafficSnapshot) -> None:
        if self._history is None or snapshot.is_demo:
            return
        summary = self.summary_for(snapshot)
        try:
            await self._history.record(snapshot, {**summary, "compact": compact_stats(summary)})
        except Exception as exc:
            logger.warning("failed to persist snapshot history", extra={"error": str(exc)})

    # ----------------------------------------------------------- derived data
    def derived_for(self, snapshot: TrafficSnapshot) -> dict[str, Any]:
        """Per-snapshot memo for values computed from that snapshot."""
        return self._derived_for(snapshot)

    def _derived_for(self, snapshot: TrafficSnapshot) -> dict[str, Any]:
        if self._derived_version != snapshot.version:
            self._derived = {}
            self._derived_version = snapshot.version
        return self._derived

    def summary_for(self, snapshot: TrafficSnapshot) -> dict[str, Any]:
        derived = self._derived_for(snapshot)
        if "summary" not in derived:
            derived["summary"] = compute_summary(snapshot, self._reference)
        return derived["summary"]

    def full_payload(self, snapshot: TrafficSnapshot) -> bytes:
        """Serialized columnar payload of every aircraft, memoized per snapshot."""
        derived = self._derived_for(snapshot)
        if "payload" not in derived:
            derived["payload"] = json.dumps(
                {
                    "fields": STATE_FIELDS,
                    "aircraft": [s.to_row() for s in snapshot.states if s.has_position],
                },
                separators=(",", ":"),
            ).encode()
        return derived["payload"]

    def airline_counts(self) -> Counter[str]:
        """Live aircraft per ICAO airline designator in the current snapshot."""
        if self._snapshot is None:
            return Counter()
        derived = self._derived_for(self._snapshot)
        if "airline_counts" not in derived:
            derived["airline_counts"] = Counter(
                s.airline_designator for s in self._snapshot.states if s.airline_designator
            )
        return derived["airline_counts"]

    def find(self, icao24: str) -> AircraftState | None:
        if self._snapshot is None:
            return None
        derived = self._derived_for(self._snapshot)
        if "index" not in derived:
            derived["index"] = {s.icao24: s for s in self._snapshot.states}
        return derived["index"].get(icao24.lower())

    # ------------------------------------------------------------- background
    def start_background(self) -> None:
        if self._background is None:
            self._background = asyncio.create_task(self._run(), name="traffic-ingest")

    async def stop_background(self) -> None:
        if self._background is not None:
            self._background.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._background
            self._background = None

    async def _run(self) -> None:
        logger.info(
            "background ingestion started",
            extra={"provider": self._provider.name, "interval_s": self.refresh_interval},
        )
        while True:
            try:
                await self.refresh()
            except Exception:
                logger.exception("ingestion loop error")
            now = self._clock()
            if self._next_attempt_at > now:
                wait = self._next_attempt_at - now
            elif self._snapshot is not None:
                wait = max(1.0, self._snapshot.fetched_at + self.refresh_interval - now)
            else:
                wait = self.refresh_interval
            await asyncio.sleep(wait)
