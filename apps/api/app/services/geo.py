"""Geographic helpers."""

from __future__ import annotations

import math

EARTH_RADIUS_KM = 6371.0088

# Coarse world regions, checked in order. Boxes are (lat_min, lat_max, lon_min, lon_max).
# These are deliberately simple and are labelled as approximate wherever they are shown.
REGIONS: tuple[tuple[str, tuple[tuple[float, float, float, float], ...]], ...] = (
    ("Middle East", ((12, 42, 34, 63),)),
    ("Europe", ((35, 72, -25, 45),)),
    ("North America", ((7, 84, -170, -50),)),
    ("South America", ((-57, 7, -92, -30),)),
    ("Africa", ((-36, 37, -20, 52),)),
    ("Asia", ((-11, 82, 45, 180), (5, 45, 63, 150))),
    ("Oceania", ((-50, -11, 110, 180), (-50, 0, -180, -130))),
)
OTHER_REGION = "Oceanic & other"


def region_for(lat: float, lon: float) -> str:
    for name, boxes in REGIONS:
        for lat_min, lat_max, lon_min, lon_max in boxes:
            if lat_min <= lat <= lat_max and lon_min <= lon <= lon_max:
                return name
    return OTHER_REGION


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def in_bbox(lat: float, lon: float, lamin: float, lomin: float, lamax: float, lomax: float) -> bool:
    if not lamin <= lat <= lamax:
        return False
    if lomin <= lomax:
        return lomin <= lon <= lomax
    return lon >= lomin or lon <= lomax  # box crosses the antimeridian
