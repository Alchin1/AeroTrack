from __future__ import annotations

import pytest

from app.providers.demo import DemoProvider
from app.providers.models import STATE_FIELDS, AircraftState
from app.providers.opensky import ProviderError, parse_state_vector, parse_states_payload

RAW = [
    "39cf06",
    "AFR696  ",
    "France",
    1796255181,
    1796255181,
    8.5288,
    47.2859,
    11277.6,
    False,
    250.6,
    117.77,
    0,
    None,
    11582.4,
    "7566",
    False,
    0,
    3,
]


def test_parse_state_vector_normalizes_fields() -> None:
    state = parse_state_vector(RAW)
    assert state is not None
    assert state.icao24 == "39cf06"
    assert state.callsign == "AFR696"
    assert state.latitude == pytest.approx(47.2859)
    assert state.longitude == pytest.approx(8.5288)
    assert state.velocity == pytest.approx(250.6)
    assert state.category == 3
    assert state.airline_designator == "AFR"


@pytest.mark.parametrize(
    "row",
    [
        ["xyz", *RAW[1:]],  # address is not 6 hex characters
        [None, *RAW[1:]],  # missing address
        RAW[:10],  # truncated vector
        "not-a-list",
    ],
)
def test_parse_state_vector_rejects_malformed_rows(row) -> None:
    assert parse_state_vector(row) is None


def test_out_of_range_coordinates_drop_position() -> None:
    row = list(RAW)
    row[6] = 123.0  # latitude > 90
    state = parse_state_vector(row)
    assert state is not None
    assert state.latitude is None and state.longitude is None
    assert not state.has_position


def test_zero_category_means_unknown() -> None:
    row = list(RAW)
    row[17] = 0
    assert parse_state_vector(row).category is None  # type: ignore[union-attr]


def test_parse_payload_deduplicates_and_requires_time() -> None:
    snapshot = parse_states_payload({"time": 100, "states": [RAW, RAW, ["bad"]]}, fetched_at=101)
    assert snapshot.data_time == 100
    assert len(snapshot.states) == 1
    with pytest.raises(ProviderError):
        parse_states_payload({"states": []}, fetched_at=0)


def test_payload_with_null_states_is_empty() -> None:
    assert parse_states_payload({"time": 1, "states": None}, fetched_at=1).states == []


def test_airline_designator_only_for_airline_style_callsigns() -> None:
    state = parse_state_vector(RAW)
    assert state is not None
    for callsign, expected in (("N123AB", None), ("GABCD", None), ("UAL1", "UAL"), (None, None)):
        state.callsign = callsign
        assert state.airline_designator == expected


def test_row_round_trip() -> None:
    state = parse_state_vector(RAW)
    assert state is not None
    row = state.to_row()
    assert len(row) == len(STATE_FIELDS)
    assert AircraftState.from_row(row).icao24 == state.icao24


async def test_demo_provider_marks_snapshot_as_demo() -> None:
    snapshot = await DemoProvider(aircraft_count=25).fetch_states()
    assert snapshot.is_demo
    assert len(snapshot.states) == 25
    assert all(s.callsign and s.callsign.startswith("DEMO") for s in snapshot.states)
    assert all(-90 <= s.latitude <= 90 for s in snapshot.states)  # type: ignore[operator]
