"""Hub traffic sampling for hosted deployments without the global feed.

Every ``hub_sample_minutes`` the service queries live traffic within 250 NM of a
fixed set of major hubs through the regional provider (so requests are cached and
count against the same daily budget), merges the results, and computes the same
statistics as for a global snapshot. Results are labelled as a sample of those
areas — they are not global totals.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from app.cache.backend import CacheBackend, get_json, set_json
from app.core.config import Settings
from app.providers.models import AircraftState, TrafficSnapshot
from app.services.analytics import compact_stats, compute_highlights, compute_summary
from app.services.history import SAMPLE_SOURCE, HistoryStore
from app.services.reference import ReferenceData
from app.services.regional import RegionalTrafficService

logger = logging.getLogger("aerotrack.hubs")

SOURCE = SAMPLE_SOURCE
LATEST_KEY = "hubs:latest:v1"

# (name, airport code, latitude, longitude)
HUBS: tuple[tuple[str, str, float, float], ...] = (
    ("New York", "JFK", 40.64, -73.78),
    ("Chicago", "ORD", 41.98, -87.90),
    ("Los Angeles", "LAX", 33.94, -118.41),
    ("London", "LHR", 51.47, -0.46),
    ("Frankfurt", "FRA", 50.03, 8.57),
    ("Dubai", "DXB", 25.25, 55.36),
    ("Singapore", "SIN", 1.35, 103.99),
    ("Tokyo", "HND", 35.55, 139.78),
)
RADIUS_NM = 250


class HubSampler:
    def __init__(
        self,
        regional: RegionalTrafficService,
        cache: CacheBackend,
        reference: ReferenceData,
        settings: Settings,
        history: HistoryStore | None = None,
    ) -> None:
        self._regional = regional
        self._cache = cache
        self._reference = reference
        self._settings = settings
        self._history = history

    @property
    def interval_seconds(self) -> int:
        return self._settings.hub_sample_minutes * 60

    async def latest(self, *, refresh: bool = True) -> dict[str, Any] | None:
        """Most recent sample, taking a new one first when the last is due."""
        latest = await get_json(self._cache, LATEST_KEY)
        due = latest is None or time.time() - latest["sampled_at"] >= self.interval_seconds
        if refresh and due and self._regional.enabled:
            sampled = await self.sample()
            if sampled is not None:
                return sampled
            latest = await get_json(self._cache, LATEST_KEY)
        return latest

    async def sample(self) -> dict[str, Any] | None:
        if not await self._cache.acquire_lock("hubs:sample", 120):
            return None
        try:
            responses = await asyncio.gather(
                *(self._regional.area(lat, lon, RADIUS_NM) for _, _, lat, lon in HUBS)
            )
            merged: dict[str, AircraftState] = {}
            hubs = []
            failed = 0
            data_times = []
            for (name, code, _, _), response in zip(HUBS, responses, strict=True):
                status = response["status"]
                if status["state"] == "unavailable":
                    failed += 1
                    hubs.append({"name": name, "code": code, "aircraft": None, "airborne": None})
                    continue
                states = [AircraftState.from_row(row) for row in response["aircraft"]]
                for state in states:
                    merged[state.icao24] = state
                if status.get("data_time"):
                    data_times.append(status["data_time"])
                hubs.append(
                    {
                        "name": name,
                        "code": code,
                        "aircraft": len(states),
                        "airborne": sum(1 for s in states if not s.on_ground),
                        "state": status["state"],
                    }
                )
            if failed == len(HUBS):
                logger.warning("hub sample failed for every hub")
                return None

            now = time.time()
            snapshot = TrafficSnapshot(
                source=SOURCE,
                data_time=int(min(data_times) if data_times else now),
                fetched_at=now,
                states=list(merged.values()),
            )
            summary = compute_summary(snapshot, self._reference)
            result = {
                "sampled_at": now,
                "data_time": snapshot.data_time,
                "interval_minutes": self._settings.hub_sample_minutes,
                "radius_nm": RADIUS_NM,
                "hubs": hubs,
                "complete": failed == 0,
                "summary": summary,
                "highlights": compute_highlights(snapshot, self._reference),
                "attribution": "adsb.lol (ODbL 1.0)",
                # Aircraft rows are cached for search and airline views, not returned.
                "rows": [s.to_row() for s in merged.values()],
            }
            await set_json(self._cache, LATEST_KEY, result, 7 * 86_400)
            if self._history is not None:
                try:
                    compact = {**compact_stats(summary), "hubs": hubs}
                    await self._history.record(
                        snapshot, {**summary, "compact": compact}, positions=False
                    )
                except Exception as exc:
                    logger.warning("failed to persist hub sample", extra={"error": str(exc)})
            logger.info(
                "hub sample recorded",
                extra={"aircraft": len(merged), "failed_hubs": failed},
            )
            return result
        finally:
            await self._cache.release_lock("hubs:sample")
