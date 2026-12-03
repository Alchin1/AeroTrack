"""Download and compact the static reference datasets bundled with the API.

Sources
-------
* OurAirports (https://ourairports.com/data/) — airports, runways, countries.
  Released into the public domain.
* OpenFlights (https://openflights.org/data) — airline designators.
  Licensed under the Open Database License (ODbL) 1.0.

Usage::

    python scripts/build_reference_data.py

Writes ``app/data/airports.json.gz`` and ``app/data/airlines.json.gz``.
"""

from __future__ import annotations

import csv
import gzip
import io
import json
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

OURAIRPORTS = "https://davidmegginson.github.io/ourairports-data"
OPENFLIGHTS_AIRLINES = (
    "https://raw.githubusercontent.com/jpatokal/openflights/master/data/airlines.dat"
)
OUT_DIR = Path(__file__).resolve().parent.parent / "app" / "data"
USER_AGENT = "AeroTrack/1.0 (+https://github.com/Alchin1/AeroTrack)"


def fetch_text(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read().decode("utf-8")


def to_float(value: str) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def to_int(value: str) -> int | None:
    number = to_float(value)
    return int(number) if number is not None else None


def build_airports() -> list[dict]:
    countries = {
        row["code"]: row["name"]
        for row in csv.DictReader(io.StringIO(fetch_text(f"{OURAIRPORTS}/countries.csv")))
    }
    regions = {
        row["code"]: row["name"]
        for row in csv.DictReader(io.StringIO(fetch_text(f"{OURAIRPORTS}/regions.csv")))
    }
    airports: list[dict] = []
    for row in csv.DictReader(io.StringIO(fetch_text(f"{OURAIRPORTS}/airports.csv"))):
        kind = row["type"]
        iata = row["iata_code"].strip()
        scheduled = row["scheduled_service"] == "yes"
        keep = kind in ("large_airport", "medium_airport") or (
            kind == "small_airport" and iata and scheduled
        )
        if not keep or row["name"].lower().startswith("(duplicate"):
            continue
        lat, lon = to_float(row["latitude_deg"]), to_float(row["longitude_deg"])
        if lat is None or lon is None:
            continue
        icao = (row["icao_code"] or row["gps_code"] or "").strip()
        airports.append(
            {
                "ident": row["ident"],
                "icao": icao if len(icao) == 4 and icao.isalnum() else None,
                "iata": iata or None,
                "name": row["name"],
                "type": kind.replace("_airport", ""),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "elevation_ft": to_int(row["elevation_ft"]),
                "continent": row["continent"],
                "country_code": row["iso_country"],
                "country": countries.get(row["iso_country"], row["iso_country"]),
                "region": regions.get(row["iso_region"], row["iso_region"]),
                "municipality": row["municipality"] or None,
                "scheduled_service": scheduled,
                "home_link": row["home_link"] or None,
                "wikipedia_link": row["wikipedia_link"] or None,
            }
        )

    idents = {a["ident"] for a in airports}
    runways: dict[str, list[dict]] = defaultdict(list)
    for row in csv.DictReader(io.StringIO(fetch_text(f"{OURAIRPORTS}/runways.csv"))):
        if row["airport_ident"] not in idents or row["closed"] == "1":
            continue
        runways[row["airport_ident"]].append(
            {
                "ident": "/".join(x for x in (row["le_ident"], row["he_ident"]) if x),
                "length_ft": to_int(row["length_ft"]),
                "width_ft": to_int(row["width_ft"]),
                "surface": row["surface"] or None,
                "lighted": row["lighted"] == "1",
                "heading_deg": to_float(row["le_heading_degT"]),
            }
        )
    for airport in airports:
        airport["runways"] = runways.get(airport["ident"], [])
    airports.sort(key=lambda a: ({"large": 0, "medium": 1, "small": 2}[a["type"]], a["name"]))
    return airports


def build_airlines() -> list[dict]:
    airlines: dict[str, dict] = {}
    reader = csv.reader(io.StringIO(fetch_text(OPENFLIGHTS_AIRLINES)))
    for row in reader:
        if len(row) < 8:
            continue
        _, name, _alias, iata, icao, callsign, country, active = row[:8]
        icao = icao.strip().upper()
        if len(icao) != 3 or not icao.isalpha() or name in ("", "\\N"):
            continue
        entry = {
            "icao": icao,
            "iata": iata if iata not in ("", "\\N", "-") and len(iata) == 2 else None,
            "name": name,
            "callsign": callsign if callsign not in ("", "\\N") else None,
            "country": country if country not in ("", "\\N") else None,
            "active": active == "Y",
        }
        # Several defunct carriers share designators with current ones; prefer active.
        existing = airlines.get(icao)
        if existing is None or (entry["active"] and not existing["active"]):
            airlines[icao] = entry
    return sorted(airlines.values(), key=lambda a: a["icao"])


def write(name: str, data: list[dict]) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / name
    with gzip.open(path, "wt", encoding="utf-8", compresslevel=9) as handle:
        json.dump(data, handle, separators=(",", ":"), ensure_ascii=False)
    size_kib = path.stat().st_size // 1024
    print(f"wrote {path.name} ({len(data)} records, {size_kib} KiB)")


def main() -> int:
    write("airports.json.gz", build_airports())
    write("airlines.json.gz", build_airlines())
    return 0


if __name__ == "__main__":
    sys.exit(main())
