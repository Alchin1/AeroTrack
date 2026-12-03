"""Provider-neutral aviation data models.

All units are SI so that conversions happen in exactly one place (the client):
altitudes in metres, speeds in metres/second, angles in degrees from true north.
"""

from __future__ import annotations

from dataclasses import dataclass, field

# Order of columns in the compact (columnar) aircraft payload sent to clients.
STATE_FIELDS: tuple[str, ...] = (
    "icao24",
    "callsign",
    "origin_country",
    "longitude",
    "latitude",
    "baro_altitude",
    "geo_altitude",
    "velocity",
    "true_track",
    "vertical_rate",
    "on_ground",
    "squawk",
    "category",
    "time_position",
    "last_contact",
    "position_source",
)


@dataclass(slots=True)
class AircraftState:
    icao24: str
    callsign: str | None
    origin_country: str | None
    longitude: float | None
    latitude: float | None
    baro_altitude: float | None
    geo_altitude: float | None
    velocity: float | None
    true_track: float | None
    vertical_rate: float | None
    on_ground: bool
    squawk: str | None = None
    category: int | None = None
    time_position: int | None = None
    last_contact: int | None = None
    position_source: int | None = None

    @property
    def has_position(self) -> bool:
        return self.latitude is not None and self.longitude is not None

    @property
    def altitude(self) -> float | None:
        return self.baro_altitude if self.baro_altitude is not None else self.geo_altitude

    @property
    def airline_designator(self) -> str | None:
        """ICAO airline designator inferred from an airline-style callsign (e.g. ``BAW``)."""
        cs = self.callsign
        if cs and len(cs) >= 4 and cs[:3].isalpha() and cs[3].isdigit():
            return cs[:3].upper()
        return None

    def to_row(self) -> list[object]:
        return [
            self.icao24,
            self.callsign,
            self.origin_country,
            _round(self.longitude, 4),
            _round(self.latitude, 4),
            _round(self.baro_altitude, 0),
            _round(self.geo_altitude, 0),
            _round(self.velocity, 1),
            _round(self.true_track, 1),
            _round(self.vertical_rate, 1),
            self.on_ground,
            self.squawk,
            self.category,
            self.time_position,
            self.last_contact,
            self.position_source,
        ]

    def to_dict(self) -> dict[str, object]:
        return dict(zip(STATE_FIELDS, self.to_row(), strict=True))

    @classmethod
    def from_row(cls, row: list[object]) -> AircraftState:
        return cls(**dict(zip(STATE_FIELDS, row, strict=True)))  # type: ignore[arg-type]


@dataclass(slots=True)
class TrafficSnapshot:
    """One complete picture of global traffic returned by a provider."""

    source: str
    data_time: int  # provider timestamp (unix seconds) the states refer to
    fetched_at: float  # when we received it (unix seconds)
    states: list[AircraftState] = field(default_factory=list)
    is_demo: bool = False

    @property
    def version(self) -> str:
        return f"{self.source}-{self.data_time}-{len(self.states)}"


def _round(value: float | None, digits: int) -> float | None:
    if value is None:
        return None
    rounded = round(value, digits)
    return int(rounded) if digits == 0 else rounded
