"""Statistics computed from a traffic snapshot.

Everything here is derived from the aircraft actually present in a snapshot; nothing
is extrapolated. Histogram bins are fixed so that series remain comparable over time.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from app.providers.models import AircraftState, TrafficSnapshot
from app.services.geo import haversine_km, region_for
from app.services.reference import ReferenceData

# Altitude bins in feet, speed bins in knots (the units pilots and ATC use).
ALTITUDE_BINS_FT = (0, 5_000, 10_000, 20_000, 30_000, 35_000, 40_000, 45_000)
SPEED_BINS_KT = (0, 100, 200, 300, 400, 500, 600)
M_TO_FT = 3.28084
MS_TO_KT = 1.943844
CLIMB_THRESHOLD_MS = 1.5  # ~300 ft/min


def _bin_label(edges: tuple[int, ...], index: int, unit: str) -> str:
    if index == len(edges) - 1:
        return f"{edges[index]:,}+ {unit}"
    return f"{edges[index]:,}–{edges[index + 1]:,} {unit}"


def _histogram(values: list[float], edges: tuple[int, ...], unit: str) -> list[dict[str, Any]]:
    counts = [0] * len(edges)
    for value in values:
        for i in range(len(edges) - 1, -1, -1):
            if value >= edges[i]:
                counts[i] += 1
                break
    return [
        {"bin": _bin_label(edges, i, unit), "min": edges[i], "count": counts[i]}
        for i in range(len(edges))
    ]


def flight_phase(state: AircraftState) -> str:
    if state.on_ground:
        return "ground"
    rate = state.vertical_rate
    if rate is None:
        return "unknown"
    if rate > CLIMB_THRESHOLD_MS:
        return "climbing"
    if rate < -CLIMB_THRESHOLD_MS:
        return "descending"
    return "level"


def compute_summary(
    snapshot: TrafficSnapshot, reference: ReferenceData, *, top: int = 15
) -> dict[str, Any]:
    states = snapshot.states
    airborne = [s for s in states if not s.on_ground]
    with_position = [s for s in states if s.has_position]

    countries = Counter(s.origin_country or "Unknown" for s in states)
    regions = Counter(region_for(s.latitude, s.longitude) for s in with_position)  # type: ignore[arg-type]
    phases = Counter(flight_phase(s) for s in states)

    airline_counts = Counter(s.airline_designator for s in airborne if s.airline_designator)
    airlines = []
    for icao, count in airline_counts.most_common(top):
        info = reference.get_airline(icao)
        airlines.append({"icao": icao, "name": info["name"] if info else None, "count": count})

    altitudes_ft = [s.altitude * M_TO_FT for s in airborne if s.altitude is not None]
    speeds_kt = [s.velocity * MS_TO_KT for s in airborne if s.velocity is not None]

    return {
        "source": snapshot.source,
        "is_demo": snapshot.is_demo,
        "data_time": snapshot.data_time,
        "totals": {
            "tracked": len(states),
            "airborne": len(airborne),
            "on_ground": len(states) - len(airborne),
            "with_position": len(with_position),
            "countries": len(countries),
            "airlines": len(airline_counts),
        },
        "by_country": [{"country": c, "count": n} for c, n in countries.most_common(top)],
        "by_region": [{"region": r, "count": n} for r, n in regions.most_common()],
        "by_phase": [{"phase": p, "count": n} for p, n in phases.most_common()],
        "by_airline": airlines,
        "altitude_histogram": _histogram(altitudes_ft, ALTITUDE_BINS_FT, "ft"),
        "speed_histogram": _histogram(speeds_kt, SPEED_BINS_KT, "kt"),
        "averages": {
            "altitude_ft": round(sum(altitudes_ft) / len(altitudes_ft)) if altitudes_ft else None,
            "speed_kt": round(sum(speeds_kt) / len(speeds_kt)) if speeds_kt else None,
        },
    }


def compute_heatmap(snapshot: TrafficSnapshot, cell_degrees: float = 2.0) -> list[list[float]]:
    """Aircraft density on a regular lat/lon grid as ``[lon, lat, count]`` cell centres."""
    cells: Counter[tuple[int, int]] = Counter()
    for s in snapshot.states:
        if s.has_position and not s.on_ground:
            cells[
                (int((s.longitude + 180) // cell_degrees), int((s.latitude + 90) // cell_degrees))
            ] += 1  # type: ignore[operator]
    half = cell_degrees / 2
    return [
        [round(x * cell_degrees - 180 + half, 3), round(y * cell_degrees - 90 + half, 3), count]
        for (x, y), count in cells.items()
    ]


EMERGENCY_SQUAWKS = {"7500", "7600", "7700"}


def compute_highlights(
    snapshot: TrafficSnapshot, reference: ReferenceData, *, radius_km: float = 40.0
) -> dict[str, Any]:
    """Notable aircraft and the busiest airports, derived from one snapshot."""
    airborne = [s for s in snapshot.states if s.has_position and not s.on_ground]

    def brief(state: AircraftState) -> dict[str, Any]:
        return {
            "icao24": state.icao24,
            "callsign": state.callsign,
            "origin_country": state.origin_country,
            "latitude": state.latitude,
            "longitude": state.longitude,
            "altitude": state.altitude,
            "velocity": state.velocity,
            "true_track": state.true_track,
            "squawk": state.squawk,
        }

    with_speed = [s for s in airborne if s.velocity is not None and s.altitude is not None]
    # Exclude implausible outliers (bad transponder data) from the "fastest" pick.
    plausible = [s for s in with_speed if s.velocity < 320 and s.altitude > 3000]  # type: ignore[operator]
    fastest = sorted(plausible, key=lambda s: s.velocity, reverse=True)[:3]  # type: ignore[arg-type, return-value]
    highest = sorted(
        [s for s in airborne if s.altitude is not None and s.altitude < 20_000],
        key=lambda s: s.altitude,  # type: ignore[arg-type, return-value]
        reverse=True,
    )[:3]
    emergencies = [s for s in snapshot.states if s.squawk in EMERGENCY_SQUAWKS]

    # Bucket aircraft on a 1-degree grid so each airport only checks nearby cells.
    grid: dict[tuple[int, int], list[AircraftState]] = {}
    for s in snapshot.states:
        if s.has_position:
            grid.setdefault((int(s.latitude // 1), int(s.longitude // 1)), []).append(s)  # type: ignore[operator]
    busiest = []
    for airport in reference.airports:
        if airport["type"] != "large":
            continue
        lat, lon = airport["lat"], airport["lon"]
        cell = (int(lat // 1), int(lon // 1))
        count = on_ground = 0
        for dlat in (-1, 0, 1):
            for dlon in (-1, 0, 1):
                for s in grid.get((cell[0] + dlat, cell[1] + dlon), ()):
                    if haversine_km(lat, lon, s.latitude, s.longitude) <= radius_km:  # type: ignore[arg-type]
                        count += 1
                        on_ground += s.on_ground
        if count:
            busiest.append((count, on_ground, airport))
    busiest.sort(key=lambda item: item[0], reverse=True)

    return {
        "data_time": snapshot.data_time,
        "radius_km": radius_km,
        "fastest": [brief(s) for s in fastest],
        "highest": [brief(s) for s in highest],
        "emergencies": [brief(s) for s in emergencies],
        "busiest_airports": [
            {**reference.public_airport(a), "aircraft": n, "on_ground": g}
            for n, g, a in busiest[:8]
        ],
    }


def compact_stats(summary: dict[str, Any]) -> dict[str, Any]:
    """Subset of the summary persisted with every snapshot for historical trends."""
    return {
        "by_region": summary["by_region"],
        "by_phase": summary["by_phase"],
        "by_country": summary["by_country"][:10],
        "averages": summary["averages"],
        "altitude_histogram": [b["count"] for b in summary["altitude_histogram"]],
        "speed_histogram": [b["count"] for b in summary["speed_histogram"]],
    }
