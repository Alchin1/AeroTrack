"""Demonstration traffic generator.

Used only when ``AEROTRACK_DEMO_MODE=true``. Every snapshot it produces is flagged
``is_demo`` and the API reports ``status.state == "demo"`` so clients can label the
data unambiguously. Aircraft fly great-circle routes between real airports; their
callsigns start with ``DEMO`` and they never mix with live provider data.
"""

from __future__ import annotations

import math
import random
import time

from app.providers.models import AircraftState, TrafficSnapshot

# (ICAO, latitude, longitude) of busy airports used as route endpoints.
_HUBS: tuple[tuple[str, float, float], ...] = (
    ("KATL", 33.6367, -84.4281),
    ("KLAX", 33.9425, -118.4081),
    ("KORD", 41.9786, -87.9048),
    ("KDFW", 32.8968, -97.0380),
    ("KJFK", 40.6398, -73.7789),
    ("EGLL", 51.4706, -0.4619),
    ("LFPG", 49.0128, 2.5500),
    ("EDDF", 50.0333, 8.5706),
    ("EHAM", 52.3086, 4.7639),
    ("LEMD", 40.4719, -3.5626),
    ("OMDB", 25.2528, 55.3644),
    ("OTHH", 25.2731, 51.6081),
    ("VHHH", 22.3089, 113.9150),
    ("RJTT", 35.5523, 139.7800),
    ("RKSI", 37.4691, 126.4510),
    ("WSSS", 1.3502, 103.9940),
    ("VIDP", 28.5665, 77.1031),
    ("YSSY", -33.9461, 151.1772),
    ("SBGR", -23.4356, -46.4731),
    ("FAOR", -26.1392, 28.2460),
    ("CYYZ", 43.6772, -79.6306),
    ("MMMX", 19.4363, -99.0721),
    ("ZBAA", 40.0801, 116.5846),
    ("LTFM", 41.2753, 28.7519),
)
_COUNTRIES = ("Demo Airways", "Demo Air Cargo", "Demo Regional")


def _interpolate(
    lat1: float, lon1: float, lat2: float, lon2: float, f: float
) -> tuple[float, float]:
    p1, l1, p2, l2 = map(math.radians, (lat1, lon1, lat2, lon2))
    d = 2 * math.asin(
        math.sqrt(
            math.sin((p2 - p1) / 2) ** 2
            + math.cos(p1) * math.cos(p2) * math.sin((l2 - l1) / 2) ** 2
        )
    )
    if d == 0:
        return lat1, lon1
    a = math.sin((1 - f) * d) / math.sin(d)
    b = math.sin(f * d) / math.sin(d)
    x = a * math.cos(p1) * math.cos(l1) + b * math.cos(p2) * math.cos(l2)
    y = a * math.cos(p1) * math.sin(l1) + b * math.cos(p2) * math.sin(l2)
    z = a * math.sin(p1) + b * math.sin(p2)
    return math.degrees(math.atan2(z, math.hypot(x, y))), math.degrees(math.atan2(y, x))


def _bearing(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


class DemoProvider:
    name = "demo"
    attribution = "Simulated demonstration data (not real aircraft)"

    def __init__(self, aircraft_count: int = 600, seed: int = 7) -> None:
        rng = random.Random(seed)
        self._flights = []
        for index in range(aircraft_count):
            origin, destination = rng.sample(_HUBS, 2)
            self._flights.append(
                {
                    "icao24": f"de{index:04x}",
                    "callsign": f"DEMO{index + 1:03d}",
                    "origin": origin,
                    "destination": destination,
                    "period": rng.uniform(4, 14) * 3600,
                    "phase": rng.random(),
                    "cruise": rng.choice((9_750, 10_360, 10_970, 11_580, 12_190)),
                    "speed": rng.uniform(215, 255),
                    "country": rng.choice(_COUNTRIES),
                }
            )

    async def fetch_states(self) -> TrafficSnapshot:
        now = time.time()
        states = []
        for f in self._flights:
            progress = ((now / f["period"]) + f["phase"]) % 1.0
            _, lat1, lon1 = f["origin"]
            _, lat2, lon2 = f["destination"]
            lat, lon = _interpolate(lat1, lon1, lat2, lon2, progress)
            ahead_lat, ahead_lon = _interpolate(lat1, lon1, lat2, lon2, min(progress + 0.001, 1.0))
            edge = min(progress, 1 - progress)
            climbing = progress < 0.5
            altitude = f["cruise"] * min(1.0, edge / 0.06)
            vertical = 0.0 if edge >= 0.06 else (9.0 if climbing else -8.0)
            states.append(
                AircraftState(
                    icao24=f["icao24"],
                    callsign=f["callsign"],
                    origin_country=f["country"],
                    longitude=lon,
                    latitude=lat,
                    baro_altitude=altitude,
                    geo_altitude=altitude + 60,
                    velocity=f["speed"] * (0.55 + 0.45 * min(1.0, edge / 0.06)),
                    true_track=_bearing(lat, lon, ahead_lat, ahead_lon),
                    vertical_rate=vertical,
                    on_ground=False,
                    time_position=int(now),
                    last_contact=int(now),
                    position_source=0,
                )
            )
        return TrafficSnapshot(
            source="demo", data_time=int(now), fetched_at=now, states=states, is_demo=True
        )
