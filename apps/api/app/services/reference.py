"""Static reference data: airports (OurAirports) and airlines (OpenFlights)."""

from __future__ import annotations

import gzip
import json
import unicodedata
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path
from typing import Any

from app.services.geo import haversine_km

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
_TYPE_RANK = {"large": 0, "medium": 1, "small": 2}


def _fold(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text)
    return "".join(c for c in normalized if not unicodedata.combining(c)).casefold()


@dataclass
class AirportSearchResult:
    total: int
    items: list[dict[str, Any]]


class ReferenceData:
    def __init__(self, data_dir: Path = DATA_DIR) -> None:
        self._data_dir = data_dir

    def _load(self, name: str) -> list[dict[str, Any]]:
        with gzip.open(self._data_dir / name, "rt", encoding="utf-8") as handle:
            return json.load(handle)

    @cached_property
    def airports(self) -> list[dict[str, Any]]:
        airports = self._load("airports.json.gz")
        for airport in airports:
            airport["_search"] = _fold(
                " ".join(
                    filter(
                        None,
                        (
                            airport["name"],
                            airport.get("icao"),
                            airport.get("iata"),
                            airport.get("municipality"),
                            airport.get("country"),
                            airport["ident"],
                        ),
                    )
                )
            )
        return airports

    @cached_property
    def _airport_index(self) -> dict[str, dict[str, Any]]:
        index: dict[str, dict[str, Any]] = {}
        # Large airports first so that an IATA code shared with a smaller field resolves
        # to the commercially relevant airport.
        for airport in sorted(self.airports, key=lambda a: _TYPE_RANK[a["type"]]):
            for key in (airport.get("icao"), airport.get("iata"), airport["ident"]):
                if key:
                    index.setdefault(key.upper(), airport)
        return index

    @cached_property
    def airlines(self) -> list[dict[str, Any]]:
        return self._load("airlines.json.gz")

    @cached_property
    def _airline_index(self) -> dict[str, dict[str, Any]]:
        return {a["icao"]: a for a in self.airlines}

    @staticmethod
    def public_airport(airport: dict[str, Any], *, include_runways: bool = False) -> dict[str, Any]:
        result = {k: v for k, v in airport.items() if not k.startswith("_") and k != "runways"}
        result["code"] = airport.get("iata") or airport.get("icao") or airport["ident"]
        if include_runways:
            result["runways"] = airport.get("runways", [])
        return result

    @cached_property
    def _map_payload(self) -> bytes:
        rows = [
            [
                a.get("iata") or a.get("icao") or a["ident"],
                a.get("icao"),
                a.get("iata"),
                a["name"],
                a["type"],
                a["lat"],
                a["lon"],
            ]
            for a in self.airports
        ]
        fields = ["code", "icao", "iata", "name", "type", "lat", "lon"]
        return json.dumps({"fields": fields, "rows": rows}, separators=(",", ":")).encode()

    def map_payload(self) -> bytes:
        return self._map_payload

    def get_airport(self, code: str) -> dict[str, Any] | None:
        return self._airport_index.get(code.strip().upper())

    def search_airports(
        self,
        query: str | None = None,
        *,
        country: str | None = None,
        airport_type: str | None = None,
        scheduled_only: bool = False,
        limit: int = 50,
        offset: int = 0,
    ) -> AirportSearchResult:
        needle = _fold(query.strip()) if query else ""
        code = needle.upper()
        matches: list[tuple[tuple[int, int, str], dict[str, Any]]] = []
        for airport in self.airports:
            if country and airport["country_code"] != country.upper():
                continue
            if airport_type and airport["type"] != airport_type:
                continue
            if scheduled_only and not airport["scheduled_service"]:
                continue
            if needle:
                if code in (airport.get("iata") or "", airport.get("icao") or ""):
                    relevance = 0
                elif _fold(airport["name"]).startswith(needle) or _fold(
                    airport.get("municipality") or ""
                ).startswith(needle):
                    relevance = 1
                elif needle in airport["_search"]:
                    relevance = 2
                else:
                    continue
            else:
                relevance = 0
            matches.append(((relevance, _TYPE_RANK[airport["type"]], airport["name"]), airport))
        matches.sort(key=lambda m: m[0])
        page = matches[offset : offset + limit]
        return AirportSearchResult(
            total=len(matches), items=[self.public_airport(a) for _, a in page]
        )

    def airports_in_bbox(
        self, lamin: float, lomin: float, lamax: float, lomax: float, *, limit: int = 2000
    ) -> list[dict[str, Any]]:
        result = []
        for airport in self.airports:
            lat, lon = airport["lat"], airport["lon"]
            if not lamin <= lat <= lamax:
                continue
            if lomin <= lomax and not lomin <= lon <= lomax:
                continue
            if lomin > lomax and not (lon >= lomin or lon <= lomax):
                continue
            result.append(self.public_airport(airport))
            if len(result) >= limit:
                break
        return result

    def nearest_airports(self, lat: float, lon: float, limit: int = 5) -> list[dict[str, Any]]:
        ranked = sorted(self.airports, key=lambda a: haversine_km(lat, lon, a["lat"], a["lon"]))
        return [
            {
                **self.public_airport(a),
                "distance_km": round(haversine_km(lat, lon, a["lat"], a["lon"]), 1),
            }
            for a in ranked[:limit]
        ]

    def countries(self) -> list[dict[str, Any]]:
        counts: dict[str, dict[str, Any]] = {}
        for airport in self.airports:
            entry = counts.setdefault(
                airport["country_code"],
                {"code": airport["country_code"], "name": airport["country"], "airports": 0},
            )
            entry["airports"] += 1
        return sorted(counts.values(), key=lambda c: c["name"])

    def get_airline(self, icao: str | None) -> dict[str, Any] | None:
        if not icao:
            return None
        return self._airline_index.get(icao.upper())

    def search_airlines(self, query: str | None, limit: int = 50) -> list[dict[str, Any]]:
        needle = _fold(query.strip()) if query else ""
        results = []
        for airline in self.airlines:
            if needle:
                haystack = _fold(
                    " ".join(
                        filter(
                            None,
                            (
                                airline["name"],
                                airline["icao"],
                                airline.get("iata"),
                                airline.get("callsign"),
                            ),
                        )
                    )
                )
                if needle not in haystack:
                    continue
            results.append(airline)
        results.sort(key=lambda a: (not a["active"], a["name"]))
        return results[:limit]
