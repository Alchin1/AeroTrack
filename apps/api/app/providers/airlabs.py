"""AirLabs airport schedules (departures, arrivals and flight status).

Docs: https://airlabs.co/docs/schedules — ``GET /api/v9/schedules`` with ``dep_iata``
/ ``arr_iata`` (or ICAO) and ``api_key``. Results cover roughly the next 10 hours.
Times without a suffix are local airport time; ``*_utc`` fields are UTC. Free keys
return at most 50 rows and a reduced field set, so every field is optional here and
missing values are passed through as ``None`` (never estimated).

Enabled only when ``AEROTRACK_AIRLABS_API_KEY`` is set.
"""

from __future__ import annotations

from typing import Any, Literal

import httpx

from app.core.config import Settings
from app.providers.opensky import ProviderError

Direction = Literal["departures", "arrivals"]

_FIELDS = (
    "flight_iata",
    "flight_icao",
    "flight_number",
    "airline_iata",
    "airline_icao",
    "dep_iata",
    "dep_icao",
    "arr_iata",
    "arr_icao",
    "dep_time",
    "dep_time_utc",
    "dep_estimated",
    "dep_actual",
    "arr_time",
    "arr_time_utc",
    "arr_estimated",
    "arr_actual",
    "dep_terminal",
    "dep_gate",
    "arr_terminal",
    "arr_gate",
    "arr_baggage",
    "status",
    "dep_delayed",
    "arr_delayed",
    "cs_flight_iata",
)


def normalize_schedule(raw: dict[str, Any]) -> dict[str, Any]:
    return {field: raw.get(field) if raw.get(field) not in ("", []) else None for field in _FIELDS}


def clean_key(raw: str) -> str:
    """Remove whitespace and wrapping quotes that often sneak in when pasting keys."""
    return raw.strip().strip("\"'").strip()


def key_shape(raw: str) -> dict[str, Any]:
    """Non-secret facts about a configured key, for diagnosing configuration problems."""
    cleaned = clean_key(raw)
    return {
        "length": len(cleaned),
        "had_surrounding_whitespace": raw != raw.strip(),
        "had_quotes": raw.strip() != raw.strip().strip("\"'"),
        "contains_inner_whitespace": any(c.isspace() for c in cleaned),
    }


class AirLabsClient:
    name = "AirLabs"
    attribution = "AirLabs, https://airlabs.co"

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self._settings = settings
        self._client = client

    @property
    def enabled(self) -> bool:
        return self._settings.airlabs_api_key is not None

    async def schedules(
        self, *, iata: str | None, icao: str | None, direction: Direction
    ) -> list[dict[str, Any]]:
        key = self._settings.airlabs_api_key
        if key is None:
            raise ProviderError("AirLabs is not configured")
        prefix = "dep" if direction == "departures" else "arr"
        params: dict[str, Any] = {"api_key": clean_key(key.get_secret_value()), "limit": 50}
        if iata:
            params[f"{prefix}_iata"] = iata
        elif icao:
            params[f"{prefix}_icao"] = icao
        else:
            raise ProviderError("Airport has no IATA or ICAO code")
        try:
            response = await self._client.get(
                f"{self._settings.airlabs_base_url}/schedules", params=params, timeout=20.0
            )
        except httpx.HTTPError as exc:
            raise ProviderError(f"AirLabs request failed: {exc.__class__.__name__}") from exc
        if response.status_code == 429:
            raise ProviderError("AirLabs quota reached", status=429)
        try:
            payload = response.json()
        except ValueError as exc:
            raise ProviderError(f"AirLabs returned HTTP {response.status_code}") from exc
        if isinstance(payload, dict) and payload.get("error"):
            error = payload["error"]
            if isinstance(error, dict):
                code, message = error.get("code", "error"), error.get("message", "")
            else:
                code, message = "error", str(error)
            raise ProviderError(f"AirLabs error ({code}): {message}", status=response.status_code)
        rows = payload.get("response") if isinstance(payload, dict) else payload
        if not isinstance(rows, list):
            raise ProviderError("AirLabs returned an unexpected response")
        return [normalize_schedule(row) for row in rows if isinstance(row, dict)]
