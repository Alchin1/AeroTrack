from __future__ import annotations

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.cache.backend import MemoryCache
from app.core.config import Settings
from app.providers.adsblol import AdsbLolClient, parse_adsblol_aircraft
from app.services.regional import RegionalTrafficService, snap

AIRBORNE = {
    "hex": "4ca87c",
    "flight": "RYR1234 ",
    "r": "EI-DCL",
    "t": "B738",
    "alt_baro": 35000,
    "alt_geom": 35500,
    "gs": 450,
    "track": 95.5,
    "baro_rate": -1000,
    "squawk": "2200",
    "category": "A3",
    "lat": 51.5,
    "lon": -0.4,
    "seen_pos": 2.0,
    "seen": 1.0,
    "mlat": [],
}
GROUND = {"hex": "abcdef", "alt_baro": "ground", "gs": 5, "lat": 51.47, "lon": -0.46, "seen": 3}


def payload(*aircraft: dict) -> dict:
    return {
        "ac": list(aircraft),
        "now": 1_800_000_000_000,
        "total": len(aircraft),
        "msg": "No error",
    }


def test_parser_converts_units_and_hints() -> None:
    state, hints = parse_adsblol_aircraft(AIRBORNE, 1_800_000_000)  # type: ignore[misc]
    assert state.callsign == "RYR1234"
    assert state.baro_altitude == pytest.approx(10_668)
    assert state.velocity == pytest.approx(231.5, rel=1e-3)
    assert state.vertical_rate == pytest.approx(-5.08)
    assert state.category == 4
    assert state.time_position == 1_800_000_000 - 2
    assert state.origin_country is None
    assert hints == {"registration": "EI-DCL", "type": "B738"}


def test_parser_handles_ground_and_rejects_unusable_rows() -> None:
    state, _ = parse_adsblol_aircraft(GROUND, 0)  # type: ignore[misc]
    assert state.on_ground and state.baro_altitude is None
    assert parse_adsblol_aircraft({"hex": "~1a2b3c", "lat": 1, "lon": 1}, 0) is None
    assert parse_adsblol_aircraft({"hex": "4ca87c"}, 0) is None


def test_snap_shares_cells_between_nearby_queries() -> None:
    assert snap(51.2, -0.3, 200) == snap(51.9, -0.9, 249)
    assert snap(51.0, -1.0, 40)[2] == 80  # at the cell centre no offset is needed
    assert snap(-89.9, 179.9, 250)[1] == 179.0


def test_snap_bucket_covers_offset_from_cell_centre() -> None:
    # Baku (GYD) sits ~98 km from its cell centre: a 33 NM request needs > 80 NM.
    lat, lon, radius = snap(40.4728, 50.0509, 33)
    from app.services.geo import haversine_km

    offset_nm = haversine_km(40.4728, 50.0509, lat, lon) / 1.852
    assert radius >= 33 + offset_nm
    assert radius == 150


def regional(settings: Settings) -> RegionalTrafficService:
    http = httpx.AsyncClient()
    return RegionalTrafficService(AdsbLolClient(settings, http), MemoryCache(), settings)


@pytest.fixture
def regional_settings() -> Settings:
    return Settings(
        environment="test", adsblol_daily_budget=2, adsblol_burst_limit=50, _env_file=None
    )


@respx.mock
async def test_area_is_cached_per_cell(regional_settings: Settings) -> None:
    route = respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE, GROUND))
    )
    service = regional(regional_settings)
    first = await service.area(51.5, -0.4, 250)
    second = await service.area(51.6, -0.5, 200)
    assert route.call_count == 1
    assert first["status"]["state"] == "live"
    assert len(second["aircraft"]) == 2
    assert first["hints"]["4ca87c"]["type"] == "B738"


@respx.mock
async def test_budget_exhaustion_serves_unavailable_without_calling(
    regional_settings: Settings,
) -> None:
    route = respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE))
    )
    service = regional(regional_settings)
    await service.area(10, 10, 250)
    await service.area(30, 30, 250)
    third = await service.area(-30, -60, 250)
    assert route.call_count == 2
    assert third["status"]["state"] == "unavailable"
    assert "budget" in third["status"]["last_error"]


@respx.mock
async def test_quota_error_backs_off(regional_settings: Settings) -> None:
    route = respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(429, headers={"Retry-After": "120"})
    )
    service = regional(regional_settings.model_copy(update={"adsblol_daily_budget": 100}))
    result = await service.area(10, 10, 250)
    assert result["status"]["state"] == "unavailable"
    await service.area(40, 40, 250)
    assert route.call_count == 1  # no further calls while blocked


@respx.mock
def test_area_endpoint(client: TestClient) -> None:
    respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE))
    )
    body = client.get("/api/v1/aircraft/area", params={"lat": 51.5, "lon": -0.4}).json()
    assert body["status"]["source"] == "adsb.lol"
    assert body["fields"][0] == "icao24"
    assert body["aircraft"][0][0] == "4ca87c"
    assert client.get("/api/v1/aircraft/area", params={"lat": 100, "lon": 0}).status_code == 422


@respx.mock
def test_details_for_regional_aircraft_resolve_route_by_callsign(client: TestClient) -> None:
    respx.get("https://api.adsbdb.com/v0/aircraft/5a5a5a").mock(
        return_value=httpx.Response(404, json={"response": "unknown aircraft"})
    )
    respx.get(
        "https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01/R/RYR-all.csv"
    ).mock(
        return_value=httpx.Response(
            200,
            text="Callsign,Code,Number,AirlineCode,AirportCodes\nRYR1234,RYR,1234,RYR,EGSS-LEMG\n",
        )
    )
    respx.get("https://api.planespotters.net/pub/photos/hex/5a5a5a").mock(
        return_value=httpx.Response(200, json={"photos": []})
    )
    body = client.get("/api/v1/aircraft/5a5a5a", params={"callsign": "RYR1234"}).json()
    assert body["tracked"] is False
    assert body["route"]["origin"]["iata"] == "STN"
    assert body["airline"]["icao"] == "RYR"


@respx.mock
def test_regional_positions_build_a_track(client: TestClient) -> None:
    respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE, GROUND))
    )
    client.get("/api/v1/aircraft/area", params={"lat": 51.5, "lon": -0.4})
    client.get("/api/v1/aircraft/area", params={"lat": 51.5, "lon": -0.4})  # cached: no duplicate
    points = client.get("/api/v1/aircraft/4ca87c/track").json()["points"]
    assert len(points) == 1
    assert points[0]["latitude"] == 51.5
    assert (
        client.get("/api/v1/aircraft/abcdef/track").json()["points"] == []
    )  # ground traffic skipped


@respx.mock
def test_hub_sample_statistics_and_trend(client: TestClient) -> None:
    respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE, GROUND))
    )
    sample = client.get("/api/v1/analytics/hubs").json()["sample"]
    assert len(sample["hubs"]) == 8
    assert sample["hubs"][0]["aircraft"] == 2
    assert sample["summary"]["totals"]["tracked"] == 2  # deduplicated across hubs
    assert sample["complete"] is True
    # A second request within the interval reuses the sample.
    again = client.get("/api/v1/analytics/hubs").json()["sample"]
    assert again["sampled_at"] == sample["sampled_at"]
    points = client.get(
        "/api/v1/analytics/history", params={"hours": 1, "source": "adsb.lol-hubs"}
    ).json()["points"]
    assert len(points) == 1
    assert points[0]["hubs"]["JFK"] == 2


@respx.mock
def test_hosted_mode_fallbacks_without_global_feed(client: TestClient, provider) -> None:
    from app.providers.opensky import ProviderError

    provider.error = ProviderError("OpenSky request failed: ConnectError", status=None)
    respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE, GROUND))
    )
    # Airport traffic comes from regional data.
    traffic = client.get("/api/v1/airports/LHR/traffic", params={"radius_km": 60}).json()
    assert traffic["status"]["source"] == "adsb.lol"
    assert {a["icao24"] for a in traffic["items"]} == {"4ca87c", "abcdef"}

    # Airline counts, fleets and aircraft search use the hub sample, and say so.
    airlines = client.get("/api/v1/airlines", params={"limit": 1}).json()
    assert airlines["coverage"]["source"] == "hub_sample"
    assert airlines["items"][0]["icao"] == "RYR" and airlines["items"][0]["live_count"] == 1
    fleet = client.get("/api/v1/airlines/RYR").json()
    assert fleet["live"][0]["callsign"] == "RYR1234"
    search = client.get("/api/v1/search", params={"q": "RYR12"}).json()
    assert search["aircraft"][0]["icao24"] == "4ca87c"
    assert "rows" not in client.get("/api/v1/analytics/hubs").json()["sample"]

    # Playback falls back to one-minute buckets of regional positions.
    timeline = client.get(
        "/api/v1/history/timeline", params={"lamin": 50, "lomin": -2, "lamax": 53, "lomax": 2}
    ).json()
    assert timeline["mode"] == "regional"
    assert timeline["window_seconds"] == 150
    assert len(timeline["times"]) == 1
    frame = client.get(
        "/api/v1/history/frame", params={"at": timeline["times"][0], "window": 150}
    ).json()
    assert [item["icao24"] for item in frame["items"]] == ["4ca87c"]
    elsewhere = client.get(
        "/api/v1/history/timeline", params={"lamin": -40, "lomin": 100, "lamax": -30, "lomax": 120}
    ).json()
    assert elsewhere["times"] == []


@respx.mock
async def test_transient_timeout_is_retried_once(regional_settings: Settings) -> None:
    route = respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        side_effect=[httpx.ConnectTimeout("slow"), httpx.Response(200, json=payload(AIRBORNE))]
    )
    result = await regional(regional_settings).area(51.5, -0.4, 250)
    assert route.call_count == 2
    assert result["status"]["state"] == "live"


@respx.mock
def test_hub_positions_for_overview_maps(client: TestClient) -> None:
    respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE, GROUND))
    )
    body = client.get("/api/v1/analytics/hubs/positions").json()
    assert body["hubs"] == 8
    assert sorted(p[3] for p in body["positions"]) == [False, True]
    assert [-0.4, 51.5, 35000, False] in body["positions"]


async def test_disabled_global_provider_reports_reason_immediately() -> None:
    from app.providers.opensky import DisabledGlobalProvider, ProviderError

    with pytest.raises(ProviderError) as info:
        await DisabledGlobalProvider().fetch_states()
    assert "cloud-hosting" in str(info.value)
    assert info.value.retry_after == 3600


def test_coverage_assessment_distinguishes_gaps_from_quiet_skies() -> None:
    from app.api.routes.airports import assess_coverage

    assert assess_coverage(nearby=0, regional=40, available=True, scheduled=True)["level"] == "good"
    assert (
        "quiet" in assess_coverage(nearby=0, regional=40, available=True, scheduled=True)["message"]
    )
    limited = assess_coverage(nearby=0, regional=2, available=True, scheduled=True)
    assert limited["level"] == "limited" and "Only 2 aircraft" in limited["message"]
    none = assess_coverage(nearby=0, regional=0, available=True, scheduled=True)
    assert none["level"] == "none" and "missing receiver coverage" in none["message"]
    assert (
        assess_coverage(nearby=0, regional=0, available=False, scheduled=True)["level"]
        == "unavailable"
    )


@respx.mock
def test_airport_traffic_reports_coverage_for_sparse_regions(client: TestClient, provider) -> None:
    from app.providers.opensky import ProviderError

    provider.error = ProviderError("down")
    far = {**AIRBORNE, "hex": "77aa01", "lat": 41.2, "lon": 49.4}  # ~95 km from GYD
    route = respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(far))
    )
    body = client.get("/api/v1/airports/GYD/traffic", params={"radius_km": 60}).json()
    assert route.calls.last.request.url.path.endswith("/250")  # full cell queried
    assert body["count"] == 0
    assert body["coverage"]["level"] == "limited"
    assert body["coverage"]["regional_aircraft"] == 1
    wider = client.get("/api/v1/airports/GYD/traffic", params={"radius_km": 150}).json()
    assert wider["count"] == 1


@respx.mock
async def test_burst_gate_serves_cached_data_without_spending_quota() -> None:
    settings = Settings(
        environment="test", adsblol_daily_budget=100, adsblol_burst_limit=2, _env_file=None
    )
    route = respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(200, json=payload(AIRBORNE))
    )
    service = regional(settings)
    await service.area(10, 10, 250)
    await service.area(30, 30, 250)
    blocked = await service.area(50, 50, 250)
    assert route.call_count == 2
    assert blocked["status"]["state"] == "unavailable"
    assert "busy" in blocked["status"]["last_error"]
