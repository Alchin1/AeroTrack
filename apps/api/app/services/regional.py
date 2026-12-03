"""Regional live traffic from adsb.lol.

Requests are snapped to a coarse grid so that viewers looking at the same area
share one cached upstream request. A daily request budget (tracked in the shared
cache) keeps usage inside the provider's quota; when it is exhausted, or the
provider rate-limits us, the last cached data for the cell is served and marked.
"""

from __future__ import annotations

import logging
import time
from datetime import UTC, datetime
from typing import Any

from app.cache.backend import CacheBackend, get_json, set_json
from app.core.config import Settings
from app.providers.adsblol import AdsbLolClient
from app.providers.models import STATE_FIELDS
from app.providers.opensky import ProviderError
from app.services.geo import haversine_km
from app.services.history import HistoryStore

logger = logging.getLogger("aerotrack.regional")

CELL_DEGREES = 2.0
MAX_RADIUS_NM = 250


def snap(lat: float, lon: float, radius_nm: float) -> tuple[float, float, int]:
    """Snap a query to the centre of its grid cell and a radius bucket."""
    cell_lat = (int((lat + 90) // CELL_DEGREES) + 0.5) * CELL_DEGREES - 90
    cell_lon = (int((lon + 180) // CELL_DEGREES) + 0.5) * CELL_DEGREES - 180
    # The cell centre can be ~85 NM from the requested point, so the bucket must cover
    # the requested radius *plus* that offset, or edges of the area would be missed.
    needed = radius_nm + haversine_km(lat, lon, cell_lat, cell_lon) / 1.852
    bucket = next((b for b in (80, 150) if b >= needed), MAX_RADIUS_NM)
    return round(cell_lat, 2), round(cell_lon, 2), bucket


class RegionalTrafficService:
    def __init__(
        self,
        client: AdsbLolClient,
        cache: CacheBackend,
        settings: Settings,
        history: HistoryStore | None = None,
    ) -> None:
        self._client = client
        self._history = history
        self._cache = cache
        self._settings = settings

    @property
    def enabled(self) -> bool:
        return self._settings.adsblol_enabled

    def _budget_key(self) -> str:
        return f"adsblol:budget:{datetime.now(UTC):%Y%m%d}"

    async def area(self, lat: float, lon: float, radius_nm: float) -> dict[str, Any]:
        cell_lat, cell_lon, radius = snap(lat, lon, radius_nm)
        key = f"regional:{cell_lat}:{cell_lon}:{radius}"
        cached = await get_json(self._cache, key)
        now = time.time()
        ttl = self._settings.adsblol_cache_seconds

        if cached and now - cached["fetched_at"] < ttl:
            return self._response(cached, "live")

        blocked_until = await get_json(self._cache, "regional:blocked_until")
        if blocked_until and now < blocked_until:
            return self._stale_or_unavailable(
                cached, "Regional data quota reached; retrying later."
            )

        window = int(now // 20)
        if (
            await self._cache.incr(f"adsblol:burst:{window}", 25)
            > self._settings.adsblol_burst_limit
        ):
            return self._stale_or_unavailable(
                cached, "Regional data is busy right now; this area will load shortly."
            )

        used = await self._cache.incr(self._budget_key(), 86_400 + 3_600)
        if used > self._settings.adsblol_daily_budget:
            return self._stale_or_unavailable(cached, "Daily regional data budget reached.")

        try:
            states, hints, data_time = await self._client.point(cell_lat, cell_lon, radius)
        except ProviderError as exc:
            logger.warning("regional fetch failed", extra={"error": str(exc), "cell": key})
            if exc.status == 429:
                await set_json(
                    self._cache, "regional:blocked_until", now + (exc.retry_after or 600), 3600
                )
            return self._stale_or_unavailable(cached, str(exc))

        entry = {
            "fetched_at": now,
            "data_time": data_time,
            "center": [cell_lat, cell_lon],
            "radius_nm": radius,
            "rows": [s.to_row() for s in states],
            "hints": hints,
        }
        if self._history is not None and self._settings.store_positions:
            try:
                await self._history.record_positions(states, int(data_time))
            except Exception as exc:
                logger.warning("failed to store regional positions", extra={"error": str(exc)})
        # Keep the entry well beyond its freshness window so it can be served stale.
        await set_json(self._cache, key, entry, 6 * 3600)
        return self._response(entry, "live")

    def _stale_or_unavailable(self, cached: dict[str, Any] | None, reason: str) -> dict[str, Any]:
        if cached:
            return self._response(cached, "stale", reason)
        return {
            "status": {
                "state": "unavailable",
                "source": AdsbLolClient.name,
                "attribution": AdsbLolClient.attribution,
                "data_time": None,
                "age_seconds": None,
                "last_error": reason,
            },
            "fields": list(STATE_FIELDS),
            "aircraft": [],
            "hints": {},
        }

    def _response(
        self, entry: dict[str, Any], state: str, reason: str | None = None
    ) -> dict[str, Any]:
        return {
            "status": {
                "state": state,
                "source": AdsbLolClient.name,
                "attribution": AdsbLolClient.attribution,
                "data_time": entry["data_time"],
                "age_seconds": round(max(0.0, time.time() - entry["data_time"]), 1),
                "last_error": reason,
            },
            "center": entry["center"],
            "radius_nm": entry["radius_nm"],
            "fields": list(STATE_FIELDS),
            "aircraft": entry["rows"],
            "hints": entry["hints"],
        }
