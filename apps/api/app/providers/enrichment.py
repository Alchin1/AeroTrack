"""Per-aircraft enrichment providers.

* adsbdb (https://www.adsbdb.com) — aircraft registry data by Mode S address
  (credited to PlaneBase). adsbdb's route data is not used: its README restricts
  publishing it without permission; routes come from VRS standing data (CC0).
* Planespotters.net public photo API — photos with mandatory photographer credit and
  a link back to the photo page (https://www.planespotters.net/photo/api).
* aviationweather.gov Data API — METAR and TAF reports.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.core.config import Settings

logger = logging.getLogger("aerotrack.providers.enrichment")


class EnrichmentClient:
    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self._settings = settings
        self._client = client

    async def _get_json(self, url: str, params: dict[str, Any] | None = None) -> Any | None:
        """GET JSON; returns ``None`` for 404/empty and raises on transport/5xx errors."""
        response = await self._client.get(url, params=params)
        if response.status_code in (204, 404):
            return None
        response.raise_for_status()
        if not response.content:
            return None
        return response.json()

    async def aircraft(self, icao24: str) -> dict[str, Any] | None:
        data = await self._get_json(f"{self._settings.adsbdb_base_url}/aircraft/{icao24}")
        aircraft = (data or {}).get("response", {})
        if not isinstance(aircraft, dict):
            return None  # adsbdb answers {"response": "unknown aircraft"} for misses
        raw = aircraft.get("aircraft")
        if not isinstance(raw, dict):
            return None
        return {
            "registration": raw.get("registration") or None,
            "type": raw.get("type") or None,
            "icao_type": raw.get("icao_type") or None,
            "manufacturer": raw.get("manufacturer") or None,
            "owner": raw.get("registered_owner") or None,
            "owner_country": raw.get("registered_owner_country_name") or None,
            "operator_code": raw.get("registered_owner_operator_flag_code") or None,
        }

    async def photo(self, icao24: str) -> dict[str, Any] | None:
        data = await self._get_json(f"{self._settings.planespotters_base_url}/photos/hex/{icao24}")
        photos = (data or {}).get("photos") or []
        if not photos:
            return None
        photo = photos[0]
        thumb = photo.get("thumbnail_large") or photo.get("thumbnail") or {}
        if not thumb.get("src"):
            return None
        return {
            "src": thumb["src"],
            "width": (thumb.get("size") or {}).get("width"),
            "height": (thumb.get("size") or {}).get("height"),
            "link": photo.get("link"),
            "photographer": photo.get("photographer"),
            "source": "Planespotters.net",
        }

    async def metar(self, icao: str) -> dict[str, Any] | None:
        data = await self._get_json(
            f"{self._settings.aviationweather_base_url}/metar",
            {"ids": icao, "format": "json"},
        )
        if not isinstance(data, list) or not data:
            return None
        m = data[0]
        return {
            "station": m.get("icaoId"),
            "raw": m.get("rawOb"),
            "observed_at": m.get("reportTime"),
            "observed_epoch": m.get("obsTime"),
            "temperature_c": m.get("temp"),
            "dewpoint_c": m.get("dewp"),
            "wind_direction_deg": m.get("wdir"),
            "wind_speed_kt": m.get("wspd"),
            "wind_gust_kt": m.get("wgst"),
            "visibility": m.get("visib"),
            "altimeter_hpa": m.get("altim"),
            "weather": m.get("wxString"),
            "clouds": m.get("clouds") or [],
            "flight_category": m.get("fltCat"),
        }

    async def taf(self, icao: str) -> dict[str, Any] | None:
        data = await self._get_json(
            f"{self._settings.aviationweather_base_url}/taf",
            {"ids": icao, "format": "json"},
        )
        if not isinstance(data, list) or not data:
            return None
        t = data[0]
        return {"raw": t.get("rawTAF"), "issued_at": t.get("issueTime")}
