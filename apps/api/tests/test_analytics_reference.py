from __future__ import annotations

import pytest

from app.providers.models import TrafficSnapshot
from app.services.analytics import compute_heatmap, compute_summary, flight_phase
from app.services.geo import haversine_km, in_bbox, region_for
from app.services.reference import ReferenceData
from tests.conftest import default_states, make_state


@pytest.fixture(scope="module")
def reference() -> ReferenceData:
    return ReferenceData()


def snapshot() -> TrafficSnapshot:
    return TrafficSnapshot(source="opensky", data_time=1, fetched_at=1, states=default_states())


def test_summary_counts_match_input(reference) -> None:
    summary = compute_summary(snapshot(), reference)
    totals = summary["totals"]
    assert totals["tracked"] == 4
    assert totals["on_ground"] == 1
    assert totals["airborne"] == 3
    assert totals["with_position"] == 3
    countries = {c["country"]: c["count"] for c in summary["by_country"]}
    assert countries == {"United States": 2, "United Kingdom": 2}
    assert sum(b["count"] for b in summary["altitude_histogram"]) == 3


def test_summary_resolves_airline_names(reference) -> None:
    summary = compute_summary(snapshot(), reference)
    airlines = {a["icao"]: a["name"] for a in summary["by_airline"]}
    assert airlines["BAW"] == "British Airways"
    assert airlines["DAL"] == "Delta Air Lines"


def test_histogram_bins_by_feet(reference) -> None:
    state = make_state(baro_altitude=11_000)  # 36,089 ft
    summary = compute_summary(
        TrafficSnapshot(source="t", data_time=1, fetched_at=1, states=[state]), reference
    )
    populated = [b for b in summary["altitude_histogram"] if b["count"]]
    assert populated[0]["min"] == 35_000


@pytest.mark.parametrize(
    ("overrides", "expected"),
    [
        ({"on_ground": True}, "ground"),
        ({"vertical_rate": 10.0}, "climbing"),
        ({"vertical_rate": -10.0}, "descending"),
        ({"vertical_rate": 0.2}, "level"),
        ({"vertical_rate": None}, "unknown"),
    ],
)
def test_flight_phase(overrides, expected) -> None:
    assert flight_phase(make_state(**overrides)) == expected


def test_heatmap_aggregates_airborne_positions() -> None:
    cells = compute_heatmap(snapshot(), 2.0)
    assert sum(c[2] for c in cells) == 2  # one on ground, one without position


def test_geo_helpers() -> None:
    assert haversine_km(51.47, -0.46, 40.64, -73.78) == pytest.approx(5540, rel=0.01)
    assert region_for(51.5, -0.1) == "Europe"
    assert region_for(40.7, -74.0) == "North America"
    assert region_for(25.2, 55.3) == "Middle East"
    assert region_for(-33.9, 151.2) == "Oceania"
    assert in_bbox(0, 179.5, -10, 170, 10, -170)  # antimeridian crossing
    assert not in_bbox(0, 0, -10, 170, 10, -170)


def test_airport_lookup_by_iata_icao(reference) -> None:
    assert reference.get_airport("lhr")["icao"] == "EGLL"  # type: ignore[index]
    assert reference.get_airport("KJFK")["iata"] == "JFK"  # type: ignore[index]
    assert reference.get_airport("ZZZZ") is None


def test_airport_search_ranks_exact_codes_first(reference) -> None:
    result = reference.search_airports("JFK", limit=5)
    assert result.items[0]["icao"] == "KJFK"
    result = reference.search_airports("zurich")
    assert any(a["icao"] == "LSZH" for a in result.items)


def test_airport_search_filters(reference) -> None:
    result = reference.search_airports(None, country="IS", airport_type="large", limit=200)
    assert result.total >= 1
    assert all(a["country_code"] == "IS" and a["type"] == "large" for a in result.items)


def test_accent_insensitive_search(reference) -> None:
    assert reference.search_airports("Sao Paulo").total >= 1


def test_airline_search(reference) -> None:
    results = reference.search_airlines("lufthansa")
    assert any(a["icao"] == "DLH" for a in results)
