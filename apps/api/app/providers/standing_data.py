"""Flight routes from the Virtual Radar Server standing-data repository.

https://github.com/vradarserver/standing-data — released under CC0-1.0 (public
domain dedication), built from routes submitted by Virtual Radar Server users to the
SDM site. Routes are stored per airline in ``routes/schema-01/<A>/<CODE>-all.csv``;
large airlines are split by the first digit of the flight number
(``<CODE>-<digit>.csv``). Each row holds ``Callsign,Code,Number,AirlineCode,
AirportCodes`` where ``AirportCodes`` is a dash-separated list of ICAO codes.

Routes are *filed/scheduled* routes associated with a callsign; the aircraft may be
flying something else (charters, re-used callsigns), so the interface labels them.
"""

from __future__ import annotations

import csv
import io
import logging
import re
from typing import Any

import httpx

from app.cache.backend import CacheBackend, get_json, set_json

logger = logging.getLogger("aerotrack.routes")

BASE_URL = "https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01"
ATTRIBUTION = "Virtual Radar Server standing data (CC0), routes contributed by VRS users"
_CALLSIGN = re.compile(r"^(?P<code>[A-Z]{3})(?P<number>\d[A-Z0-9]*)$")
_FILE_TTL = 24 * 3600


def normalize_callsign(callsign: str | None) -> tuple[str, str] | None:
    """Split an airline callsign into (ICAO code, normalised number) per schema 1.

    Leading zeros are stripped from the number; numbers longer than four characters
    (after trimming) are not valid route callsigns.
    """
    if not callsign:
        return None
    match = _CALLSIGN.match(callsign.strip().upper())
    if not match:
        return None
    number = match.group("number").lstrip("0") or "0"
    if number[0].isalpha():
        number = "0" + number
    if len(number) > 4 or not re.fullmatch(r"\d{1,4}|\d{1,3}[A-Z]|\d{1,2}[A-Z]{2}", number):
        return None
    return match.group("code"), number


class StandingDataRoutes:
    name = "VRS standing data"
    attribution = ATTRIBUTION

    def __init__(self, client: httpx.AsyncClient, cache: CacheBackend) -> None:
        self._client = client
        self._cache = cache

    async def _fetch(self, path: str) -> dict[str, list[str]] | None:
        try:
            response = await self._client.get(f"{BASE_URL}/{path}", timeout=15.0)
        except httpx.HTTPError as exc:
            logger.warning("route file fetch failed", extra={"path": path, "error": str(exc)})
            raise
        if response.status_code == 404:
            return None
        response.raise_for_status()
        routes: dict[str, list[str]] = {}
        reader = csv.DictReader(io.StringIO(response.text.lstrip("﻿")))
        for row in reader:
            codes = [c for c in (row.get("AirportCodes") or "").split("-") if c]
            if row.get("Callsign") and len(codes) >= 2:
                routes[row["Callsign"].upper()] = codes
        return routes

    async def _file(self, code: str, number: str) -> dict[str, list[str]]:
        """Routes for an airline file, trying the single file then the split file."""
        for name in (f"{code}-all.csv", f"{code}-{number[0]}.csv"):
            key = f"routes:v1:{name}"
            cached = await get_json(self._cache, key)
            if cached is not None:
                if cached.get("missing"):
                    continue
                return cached["routes"]
            try:
                routes = await self._fetch(f"{code[0]}/{name}")
            except httpx.HTTPError:
                return {}
            if routes is None:
                await set_json(self._cache, key, {"missing": True}, _FILE_TTL)
                continue
            await set_json(self._cache, key, {"routes": routes}, _FILE_TTL)
            return routes
        return {}

    async def lookup(self, callsign: str | None) -> list[str] | None:
        """ICAO airport codes on the filed route for ``callsign``, or ``None``."""
        parts = normalize_callsign(callsign)
        if parts is None:
            return None
        code, number = parts
        routes = await self._file(code, number)
        return routes.get(f"{code}{number}")

    async def lookup_many(self, callsigns: list[str]) -> dict[str, list[str]]:
        result: dict[str, list[str]] = {}
        for callsign in callsigns:
            codes = await self.lookup(callsign)
            if codes:
                result[callsign] = codes
        return result


def describe_route(
    callsign: str, codes: list[str], reference: Any, airline: dict[str, Any] | None
) -> dict[str, Any]:
    """Shape a route like the aircraft details API expects, resolving airports."""

    def airport(icao: str) -> dict[str, Any]:
        record = reference.get_airport(icao)
        if record is None:
            return {"icao": icao, "iata": None, "name": None, "municipality": None,
                    "country": None, "latitude": None, "longitude": None}  # fmt: skip
        return {
            "icao": record.get("icao") or icao,
            "iata": record.get("iata"),
            "name": record.get("name"),
            "municipality": record.get("municipality"),
            "country": record.get("country"),
            "latitude": record.get("lat"),
            "longitude": record.get("lon"),
        }

    return {
        "callsign": callsign,
        "callsign_iata": None,
        "airline": (
            {"name": airline["name"], "icao": airline["icao"], "iata": airline.get("iata")}
            if airline
            else None
        ),
        "origin": airport(codes[0]),
        "destination": airport(codes[-1]),
        "stops": [airport(code) for code in codes[1:-1]],
        "source": ATTRIBUTION,
    }
