"""Cached access to per-aircraft enrichment and weather data.

Each upstream lookup is cached (including negative results) so repeated panel opens
and many concurrent viewers cost a single upstream request.
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from app.cache.backend import CacheBackend, get_json, set_json
from app.providers.enrichment import EnrichmentClient

logger = logging.getLogger("aerotrack.enrichment")

_MISS = {"__miss__": True}


class EnrichmentService:
    def __init__(self, client: EnrichmentClient, cache: CacheBackend) -> None:
        self._client = client
        self._cache = cache

    async def _cached(
        self,
        key: str,
        loader: Callable[[], Awaitable[dict[str, Any] | None]],
        ttl: int,
        miss_ttl: int,
    ) -> tuple[dict[str, Any] | None, bool]:
        """Returns ``(value, ok)``; ``ok`` is ``False`` when the upstream failed."""
        cached = await get_json(self._cache, key)
        if cached is not None:
            return (None if cached == _MISS else cached), True
        try:
            value = await loader()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("enrichment lookup failed", extra={"key": key, "error": str(exc)})
            # Remember the failure briefly to avoid hammering a struggling upstream.
            await set_json(self._cache, key, _MISS, 60)
            return None, False
        await set_json(
            self._cache, key, value if value is not None else _MISS, ttl if value else miss_ttl
        )
        return value, True

    async def aircraft(self, icao24: str) -> tuple[dict[str, Any] | None, bool]:
        return await self._cached(
            f"enrich:aircraft:{icao24}", lambda: self._client.aircraft(icao24), 7 * 86400, 86400
        )

    async def route(self, callsign: str) -> tuple[dict[str, Any] | None, bool]:
        return await self._cached(
            f"enrich:route:{callsign}", lambda: self._client.route(callsign), 6 * 3600, 3600
        )

    async def photo(self, icao24: str) -> tuple[dict[str, Any] | None, bool]:
        return await self._cached(
            f"enrich:photo:{icao24}", lambda: self._client.photo(icao24), 3 * 86400, 86400
        )

    async def metar(self, icao: str) -> tuple[dict[str, Any] | None, bool]:
        return await self._cached(f"wx:metar:{icao}", lambda: self._client.metar(icao), 300, 300)

    async def taf(self, icao: str) -> tuple[dict[str, Any] | None, bool]:
        return await self._cached(f"wx:taf:{icao}", lambda: self._client.taf(icao), 900, 900)
