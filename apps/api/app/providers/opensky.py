"""OpenSky Network state-vector provider.

Docs: https://openskynetwork.github.io/opensky-api/rest.html

* Anonymous access is limited to 400 credits/day; registered API clients get 4,000.
  Global ``/states/all`` requests cost 4 credits each.
* Registered clients authenticate with the OAuth2 client-credentials flow; tokens are
  valid for 30 minutes and are refreshed shortly before they expire.
* Data from OpenSky must be attributed (see the About page) and is provided for
  non-commercial use.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import httpx

from app.core.config import Settings
from app.providers.models import AircraftState, TrafficSnapshot

logger = logging.getLogger("aerotrack.providers.opensky")


class ProviderError(Exception):
    def __init__(
        self, message: str, *, retry_after: float | None = None, status: int | None = None
    ):
        super().__init__(message)
        self.retry_after = retry_after
        self.status = status


class OpenSkyProvider:
    name = "opensky"
    attribution = "The OpenSky Network, https://opensky-network.org"

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self._settings = settings
        self._client = client
        self._token: str | None = None
        self._token_expires_at = 0.0
        self._token_lock = asyncio.Lock()
        self.credits_remaining: int | None = None

    @property
    def authenticated(self) -> bool:
        return self._settings.has_opensky_credentials

    async def _auth_headers(self) -> dict[str, str]:
        if not self.authenticated:
            return {}
        async with self._token_lock:
            if self._token and time.time() < self._token_expires_at - 60:
                return {"Authorization": f"Bearer {self._token}"}
            secret = self._settings.opensky_client_secret
            try:
                response = await self._client.post(
                    self._settings.opensky_token_url,
                    data={
                        "grant_type": "client_credentials",
                        "client_id": self._settings.opensky_client_id,
                        "client_secret": secret.get_secret_value() if secret else "",
                    },
                )
                response.raise_for_status()
                payload = response.json()
            except (httpx.HTTPError, ValueError) as exc:
                raise ProviderError(f"OpenSky authentication failed: {exc}") from exc
            self._token = payload["access_token"]
            self._token_expires_at = time.time() + float(payload.get("expires_in", 1800))
            logger.info("obtained opensky access token")
            return {"Authorization": f"Bearer {self._token}"}

    async def _get(self, path: str, params: dict[str, Any]) -> httpx.Response:
        headers = await self._auth_headers()
        try:
            response = await self._client.get(
                f"{self._settings.opensky_base_url}{path}", params=params, headers=headers
            )
        except httpx.HTTPError as exc:
            detail = str(exc)[:160] or "no detail"
            name = exc.__class__.__name__
            raise ProviderError(f"OpenSky request failed: {name} ({detail})") from exc

        remaining = response.headers.get("X-Rate-Limit-Remaining")
        if remaining and remaining.isdigit():
            self.credits_remaining = int(remaining)

        if response.status_code == 429:
            retry = response.headers.get("X-Rate-Limit-Retry-After-Seconds")
            raise ProviderError(
                "OpenSky rate limit reached",
                retry_after=float(retry) if retry and retry.isdigit() else None,
                status=429,
            )
        if response.status_code == 401:
            self._token = None
            raise ProviderError("OpenSky rejected the credentials", status=401)
        if response.status_code >= 400:
            raise ProviderError(
                f"OpenSky responded with HTTP {response.status_code}", status=response.status_code
            )
        return response

    async def fetch_states(self) -> TrafficSnapshot:
        response = await self._get("/states/all", {"extended": 1})
        try:
            payload = response.json()
        except ValueError as exc:
            raise ProviderError("OpenSky returned invalid JSON") from exc
        return parse_states_payload(payload, fetched_at=time.time())

    async def fetch_airport_flights(
        self, airport_icao: str, kind: str, begin: int, end: int
    ) -> list[dict[str, Any]]:
        """Arrivals or departures for an airport (requires a registered API client)."""
        response = await self._get(
            f"/flights/{kind}", {"airport": airport_icao, "begin": begin, "end": end}
        )
        if response.status_code == 404:
            return []
        try:
            data = response.json()
        except ValueError as exc:
            raise ProviderError("OpenSky returned invalid JSON") from exc
        return data if isinstance(data, list) else []


class DisabledGlobalProvider:
    """Stands in for OpenSky when the global feed is disabled on a deployment."""

    name = "opensky"
    attribution = OpenSkyProvider.attribution
    message = (
        "The worldwide feed is not available on this deployment: OpenSky blocks "
        "requests from cloud-hosting networks."
    )

    async def fetch_states(self) -> TrafficSnapshot:
        raise ProviderError(self.message, retry_after=3600)


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int | float):
        return float(value)
    return None


def _int(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value)
    return None


def parse_state_vector(raw: list[Any]) -> AircraftState | None:
    """Normalize one OpenSky state vector. Returns ``None`` for malformed rows."""
    if not isinstance(raw, list) or len(raw) < 17:
        return None
    icao24 = raw[0]
    if not isinstance(icao24, str) or len(icao24.strip()) != 6:
        return None
    callsign = raw[1].strip() if isinstance(raw[1], str) else None
    lat, lon = _num(raw[6]), _num(raw[5])
    if lat is not None and not -90 <= lat <= 90:
        lat = None
    if lon is not None and not -180 <= lon <= 180:
        lon = None
    track = _num(raw[10])
    category = _int(raw[17]) if len(raw) > 17 else None
    return AircraftState(
        icao24=icao24.strip().lower(),
        callsign=callsign or None,
        origin_country=raw[2] if isinstance(raw[2], str) and raw[2] else None,
        longitude=lon if lat is not None else None,
        latitude=lat if lon is not None else None,
        baro_altitude=_num(raw[7]),
        geo_altitude=_num(raw[13]),
        velocity=_num(raw[9]),
        true_track=track % 360 if track is not None else None,
        vertical_rate=_num(raw[11]),
        on_ground=bool(raw[8]),
        squawk=raw[14] if isinstance(raw[14], str) and raw[14] else None,
        category=category if category else None,
        time_position=_int(raw[3]),
        last_contact=_int(raw[4]),
        position_source=_int(raw[16]),
    )


def parse_states_payload(payload: dict[str, Any], *, fetched_at: float) -> TrafficSnapshot:
    if not isinstance(payload, dict) or "time" not in payload:
        raise ProviderError("OpenSky payload is missing the 'time' field")
    states: list[AircraftState] = []
    seen: set[str] = set()
    for raw in payload.get("states") or []:
        state = parse_state_vector(raw)
        if state is None or state.icao24 in seen:
            continue
        seen.add(state.icao24)
        states.append(state)
    return TrafficSnapshot(
        source="opensky", data_time=int(payload["time"]), fetched_at=fetched_at, states=states
    )
