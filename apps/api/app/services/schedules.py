"""Airport schedules with strict request budgeting.

AirLabs' free plan allows 1,000 requests per month, so every upstream request is
deliberate:

* only the requested direction (departures or arrivals) is fetched — never both;
* responses are cached per airport and direction (``airlabs_cache_minutes``) and kept
  for 24 hours so they can still be shown, labelled stale, when the budget is spent;
* a monthly budget below the plan limit is spread evenly over the remaining days, so
  one busy day cannot exhaust the month;
* concurrent requests for the same airport share one upstream call;
* AirLabs' own limit errors pause requests until the limit window has passed.
"""

from __future__ import annotations

import calendar
import logging
import time
from datetime import UTC, datetime
from typing import Any

from app.cache.backend import CacheBackend, get_json, set_json
from app.core.config import Settings
from app.providers.airlabs import AirLabsClient, Direction
from app.providers.opensky import ProviderError

logger = logging.getLogger("aerotrack.schedules")

_PAUSE_KEY = "airlabs:paused_until"
_KEEP_SECONDS = 24 * 3600


def collapse_codeshares(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge marketing codeshare rows into the flight that actually operates.

    AirLabs lists each codeshare as its own row with ``cs_flight_iata`` naming the
    operating flight. Rows whose operating flight is present are folded into it as
    ``codeshares``; a codeshare whose operating flight is missing is kept and keeps
    ``cs_flight_iata`` so the interface can say "operated as". Idempotent.
    """
    operating = {r.get("flight_iata"): r for r in rows if not r.get("cs_flight_iata")}
    merged: dict[str, list[str]] = {}
    kept: list[dict[str, Any]] = []
    for row in rows:
        target = row.get("cs_flight_iata")
        if target and target in operating:
            if row.get("flight_iata"):
                merged.setdefault(target, []).append(row["flight_iata"])
            continue
        kept.append(row)
    result = []
    for row in kept:
        extra = merged.get(row.get("flight_iata") or "", [])
        existing = row.get("codeshares") or []
        codeshares = sorted({*existing, *extra})
        result.append({**row, "codeshares": codeshares})
    return result


class ScheduleUnavailable(Exception):
    """No data can be served (nothing cached and no request allowed)."""


def _month_key(now: datetime) -> str:
    return f"airlabs:month:{now:%Y%m}"


def _day_key(now: datetime) -> str:
    return f"airlabs:day:{now:%Y%m%d}"


class ScheduleService:
    def __init__(self, client: AirLabsClient, cache: CacheBackend, settings: Settings) -> None:
        self._client = client
        self._cache = cache
        self._settings = settings

    @property
    def configured(self) -> bool:
        return self._client.enabled

    async def usage(self) -> dict[str, Any]:
        now = datetime.now(UTC)
        month = int(await self._cache.get(_month_key(now)) or 0)
        day = int(await self._cache.get(_day_key(now)) or 0)
        return {
            "month_used": month,
            "month_budget": self._settings.airlabs_monthly_budget,
            "day_used": day,
            "day_allowance": self._daily_allowance(now, month, day),
        }

    def _daily_allowance(self, now: datetime, month_used: int, day_used: int) -> int:
        """Requests allowed today: the remaining monthly budget spread over remaining days."""
        days_in_month = calendar.monthrange(now.year, now.month)[1]
        remaining_days = days_in_month - now.day + 1
        remaining = max(0, self._settings.airlabs_monthly_budget - month_used + day_used)
        return max(1, remaining // remaining_days) if remaining else 0

    async def get(self, airport: dict[str, Any], direction: Direction) -> dict[str, Any]:
        code = airport.get("iata") or airport.get("icao") or airport["ident"]
        key = f"schedule:v2:{code}:{direction}"
        cached = await get_json(self._cache, key)
        now = time.time()
        if cached:
            cached = {**cached, "flights": collapse_codeshares(cached["flights"])}
        if cached and now - cached["fetched_at"] < self._settings.airlabs_cache_minutes * 60:
            return {**cached, "cache_state": "fresh"}

        reason = await self._blocked_reason()
        if reason is None and not await self._cache.acquire_lock(key, 30):
            reason = "Another request for this airport is already updating the schedule."
        if reason is not None:
            return self._stale_or_raise(cached, reason)
        try:
            await self._spend()
            rows = await self._client.schedules(
                iata=airport.get("iata"), icao=airport.get("icao"), direction=direction
            )
        except ProviderError as exc:
            await self._pause_for(exc)
            logger.warning("schedule fetch failed", extra={"airport": code, "error": str(exc)})
            return self._stale_or_raise(cached, str(exc))
        finally:
            await self._cache.release_lock(key)

        time_field = "dep_time" if direction == "departures" else "arr_time"
        entry = {
            "direction": direction,
            "flights": collapse_codeshares(sorted(rows, key=lambda r: r.get(time_field) or "")),
            "raw_rows": len(rows),
            "fetched_at": now,
        }
        await set_json(self._cache, key, entry, _KEEP_SECONDS)
        return {**entry, "cache_state": "fresh"}

    async def _blocked_reason(self) -> str | None:
        paused = await get_json(self._cache, _PAUSE_KEY)
        if paused and time.time() < paused["until"]:
            return paused["reason"]
        now = datetime.now(UTC)
        month = int(await self._cache.get(_month_key(now)) or 0)
        day = int(await self._cache.get(_day_key(now)) or 0)
        if month >= self._settings.airlabs_monthly_budget:
            return "The monthly flight-schedule request budget has been used."
        if day >= self._daily_allowance(now, month, day):
            return "Today's share of the flight-schedule request budget has been used."
        return None

    async def _spend(self) -> None:
        now = datetime.now(UTC)
        await self._cache.incr(_month_key(now), 32 * 86_400)
        await self._cache.incr(_day_key(now), 2 * 86_400)

    async def _pause_for(self, exc: ProviderError) -> None:
        message = str(exc)
        if "month_limit_exceeded" in message:
            now = datetime.now(UTC)
            next_month = datetime(now.year + (now.month == 12), now.month % 12 + 1, 1, tzinfo=UTC)
            seconds = (next_month - now).total_seconds()
        elif "hour_limit_exceeded" in message:
            seconds = 3600
        elif "minute_limit_exceeded" in message or exc.status == 429:
            seconds = 60
        elif "api_key" in message:
            seconds = 3600  # configuration problem; avoid repeated failing calls
        else:
            return
        await set_json(
            self._cache,
            _PAUSE_KEY,
            {"until": time.time() + seconds, "reason": f"Schedules paused: {message}"},
            int(seconds) + 60,
        )

    @staticmethod
    def _stale_or_raise(cached: dict[str, Any] | None, reason: str) -> dict[str, Any]:
        if cached:
            return {**cached, "cache_state": "stale", "note": reason}
        raise ScheduleUnavailable(reason)
