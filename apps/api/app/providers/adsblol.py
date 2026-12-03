"""adsb.lol regional aircraft provider.

API: https://api.adsb.lol (OpenAPI at /api/openapi.json). Data is published under
the Open Database License (ODbL 1.0) and must be attributed to adsb.lol.

The free API answers point + radius queries (max 250 NM) under a daily request
quota (500/day per IP without a key, more with a free key), so AeroTrack uses it
for regional, viewport-driven live traffic rather than a global snapshot.
"""

from __future__ import annotations

import time
from typing import Any

import httpx

from app.core.config import Settings
from app.providers.models import AircraftState
from app.providers.opensky import ProviderError

FT_TO_M = 0.3048
KT_TO_MS = 0.514444
FPM_TO_MS = 0.00508

# ADS-B emitter category letters mapped to OpenSky's numeric categories.
_CATEGORIES = {
    "A1": 2, "A2": 3, "A3": 4, "A4": 5, "A5": 6, "A6": 7, "A7": 8,
    "B1": 9, "B2": 10, "B3": 11, "B4": 12, "B6": 14, "B7": 15,
    "C1": 16, "C2": 17,
}  # fmt: skip


def _num(value: Any) -> float | None:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


def parse_adsblol_aircraft(
    raw: dict[str, Any], now: float
) -> tuple[AircraftState, dict[str, Any]] | None:
    """Normalize one adsb.lol aircraft record to SI units.

    Returns the state plus registry hints (registration, type) the feed carries.
    """
    hex_code = raw.get("hex")
    if not isinstance(hex_code, str):
        return None
    icao24 = hex_code.strip().lower()
    if icao24.startswith("~") or len(icao24) != 6:
        return None  # non-ICAO (TIS-B) addresses cannot be looked up reliably
    lat, lon = _num(raw.get("lat")), _num(raw.get("lon"))
    if lat is None or lon is None:
        return None

    alt_baro = raw.get("alt_baro")
    on_ground = alt_baro == "ground"
    seen_pos = _num(raw.get("seen_pos")) or 0.0
    seen = _num(raw.get("seen")) or 0.0
    baro = _num(alt_baro) if not on_ground else None
    geom = _num(raw.get("alt_geom"))
    speed = _num(raw.get("gs"))
    rate = _num(raw.get("baro_rate"))
    if rate is None:
        rate = _num(raw.get("geom_rate"))
    track = _num(raw.get("track"))
    if track is None:
        track = _num(raw.get("true_heading"))
    callsign = (raw.get("flight") or "").strip() or None

    state = AircraftState(
        icao24=icao24,
        callsign=callsign,
        origin_country=None,  # not provided by this feed
        longitude=lon,
        latitude=lat,
        baro_altitude=baro * FT_TO_M if baro is not None else None,
        geo_altitude=geom * FT_TO_M if geom is not None else None,
        velocity=speed * KT_TO_MS if speed is not None else None,
        true_track=track % 360 if track is not None else None,
        vertical_rate=rate * FPM_TO_MS if rate is not None else None,
        on_ground=on_ground,
        squawk=raw.get("squawk") or None,
        category=_CATEGORIES.get(str(raw.get("category") or "")),
        time_position=int(now - seen_pos),
        last_contact=int(now - seen),
        position_source=2 if raw.get("mlat") else 0,
    )
    hints = {"registration": raw.get("r") or None, "type": raw.get("t") or None}
    return state, hints


class AdsbLolClient:
    name = "adsb.lol"
    attribution = "adsb.lol (ODbL 1.0), https://adsb.lol"

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self._settings = settings
        self._client = client

    async def point(
        self, lat: float, lon: float, radius_nm: float
    ) -> tuple[list[AircraftState], dict[str, dict[str, Any]], float]:
        """Aircraft within ``radius_nm`` of a point. Returns states, hints and data time."""
        headers = {}
        key = self._settings.adsblol_api_key
        if key:
            headers["x-api-key"] = key.get_secret_value()
        url = f"{self._settings.adsblol_base_url}/v2/point/{lat:.4f}/{lon:.4f}/{int(radius_nm)}"
        response = None
        for attempt in range(2):
            try:
                response = await self._client.get(url, headers=headers, timeout=10.0)
                break
            except httpx.TimeoutException as exc:
                # One quick retry: occasional connection timeouts are transient.
                if attempt == 1:
                    raise ProviderError(
                        f"adsb.lol request failed: {exc.__class__.__name__}"
                    ) from exc
            except httpx.HTTPError as exc:
                raise ProviderError(f"adsb.lol request failed: {exc.__class__.__name__}") from exc
        assert response is not None
        if response.status_code == 429:
            retry = response.headers.get("Retry-After")
            raise ProviderError(
                "adsb.lol quota reached",
                retry_after=float(retry) if retry and retry.isdigit() else None,
                status=429,
            )
        if response.status_code >= 400:
            raise ProviderError(
                f"adsb.lol responded with HTTP {response.status_code}", status=response.status_code
            )
        try:
            payload = response.json()
        except ValueError as exc:
            raise ProviderError("adsb.lol returned invalid JSON") from exc
        now_ms = payload.get("now")
        now = now_ms / 1000 if isinstance(now_ms, int | float) else time.time()
        states: list[AircraftState] = []
        hints: dict[str, dict[str, Any]] = {}
        for raw in payload.get("ac") or []:
            parsed = parse_adsblol_aircraft(raw, now) if isinstance(raw, dict) else None
            if parsed is None:
                continue
            state, hint = parsed
            states.append(state)
            hints[state.icao24] = hint
        return states, hints, now
