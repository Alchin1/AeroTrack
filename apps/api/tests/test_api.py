"""Integration tests: full application stack with a fake state provider and mocked
third-party HTTP services."""

from __future__ import annotations

import httpx
import respx
from fastapi.testclient import TestClient

from app.providers.opensky import ProviderError
from tests.conftest import FakeProvider


def test_health(client: TestClient) -> None:
    assert client.get("/health").json() == {"status": "ok"}
    ready = client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["checks"]["database"] == "ok"


def test_openapi_documents_core_routes(client: TestClient) -> None:
    paths = client.get("/openapi.json").json()["paths"]
    for path in ("/api/v1/aircraft", "/api/v1/airports/{code}", "/api/v1/analytics/summary"):
        assert path in paths


def test_aircraft_payload_and_status(client: TestClient) -> None:
    response = client.get("/api/v1/aircraft")
    assert response.status_code == 200
    body = response.json()
    assert body["status"]["state"] == "live"
    assert body["fields"][0] == "icao24"
    icaos = {row[0] for row in body["aircraft"]}
    assert icaos == {"4ca87c", "a1b2c3", "abcdef"}
    assert response.headers["x-request-id"]


def test_aircraft_etag_conditional_request(client: TestClient) -> None:
    first = client.get("/api/v1/aircraft")
    etag = first.headers["etag"]
    second = client.get("/api/v1/aircraft", headers={"If-None-Match": etag})
    assert second.status_code == 304


def test_aircraft_bbox_filter(client: TestClient) -> None:
    body = client.get(
        "/api/v1/aircraft", params={"lamin": 50, "lomin": -2, "lamax": 53, "lomax": 2}
    ).json()
    assert [row[0] for row in body["aircraft"]] == ["4ca87c"]


def test_aircraft_validation_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/aircraft/not-hex")
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert error["request_id"]


@respx.mock
def test_aircraft_details_with_enrichment(client: TestClient) -> None:
    respx.get("https://api.adsbdb.com/v0/aircraft/4ca87c").mock(
        return_value=httpx.Response(
            200,
            json={
                "response": {
                    "aircraft": {
                        "registration": "G-XWBA",
                        "type": "A350 1041",
                        "icao_type": "A35K",
                        "manufacturer": "Airbus",
                        "registered_owner": "British Airways",
                    }
                }
            },
        )
    )
    respx.get("https://api.adsbdb.com/v0/callsign/BAW117").mock(
        return_value=httpx.Response(
            200,
            json={
                "response": {
                    "flightroute": {
                        "callsign": "BAW117",
                        "airline": {"name": "British Airways", "icao": "BAW", "iata": "BA"},
                        "origin": {"icao_code": "EGLL", "iata_code": "LHR", "name": "Heathrow"},
                        "destination": {"icao_code": "KJFK", "iata_code": "JFK", "name": "JFK"},
                    }
                }
            },
        )
    )
    respx.get("https://api.planespotters.net/pub/photos/hex/4ca87c").mock(
        return_value=httpx.Response(200, json={"photos": []})
    )
    body = client.get("/api/v1/aircraft/4CA87C").json()
    assert body["tracked"] is True
    assert body["state"]["callsign"] == "BAW117"
    assert body["state"]["phase"] == "descending"
    assert body["registry"]["registration"] == "G-XWBA"
    assert body["route"]["origin"]["iata"] == "LHR"
    assert body["photo"] is None
    assert body["airline"]["name"] == "British Airways"
    assert body["sources"] == {"registry": True, "route": True, "photo": True}


@respx.mock
def test_aircraft_details_survive_enrichment_outage(client: TestClient) -> None:
    respx.get(url__startswith="https://api.adsbdb.com").mock(side_effect=httpx.ConnectError("x"))
    respx.get(url__startswith="https://api.planespotters.net").mock(
        return_value=httpx.Response(503)
    )
    body = client.get("/api/v1/aircraft/a1b2c3").json()
    assert body["state"]["icao24"] == "a1b2c3"
    assert body["registry"] is None
    assert body["sources"]["registry"] is False
    assert body["sources"]["photo"] is False


@respx.mock
def test_unknown_aircraft_returns_404(client: TestClient) -> None:
    respx.get("https://api.adsbdb.com/v0/aircraft/ffffff").mock(
        return_value=httpx.Response(404, json={"response": "unknown aircraft"})
    )
    respx.get("https://api.planespotters.net/pub/photos/hex/ffffff").mock(
        return_value=httpx.Response(200, json={"photos": []})
    )
    response = client.get("/api/v1/aircraft/ffffff")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


def test_track_returns_recorded_positions(client: TestClient) -> None:
    client.get("/api/v1/aircraft")  # triggers on-demand ingestion and persistence
    points = client.get("/api/v1/aircraft/4ca87c/track").json()["points"]
    assert len(points) == 1
    assert points[0]["latitude"] == 51.5


def test_provider_outage_reports_unavailable(
    settings, client: TestClient, provider: FakeProvider
) -> None:
    provider.error = ProviderError("OpenSky responded with HTTP 503", status=503)
    body = client.get("/api/v1/aircraft").json()
    assert body["status"]["state"] == "unavailable"
    assert body["status"]["last_error"] == "OpenSky responded with HTTP 503"
    assert body["aircraft"] == []


def test_airport_directory(client: TestClient) -> None:
    body = client.get("/api/v1/airports", params={"q": "heathrow"}).json()
    assert body["items"][0]["code"] == "LHR"
    details = client.get("/api/v1/airports/egll").json()
    assert details["iata"] == "LHR"
    assert len(details["runways"]) >= 2
    assert client.get("/api/v1/airports/QQQQ").status_code == 404


def test_airports_map_payload(client: TestClient) -> None:
    response = client.get("/api/v1/airports/map")
    assert response.status_code == 200
    assert "max-age=86400" in response.headers["cache-control"]
    body = response.json()
    assert body["fields"][0] == "code"
    assert any(row[0] == "LHR" for row in body["rows"])


def test_airport_traffic_infers_activity(client: TestClient) -> None:
    body = client.get("/api/v1/airports/LHR/traffic", params={"radius_km": 30}).json()
    assert body["count"] == 1
    aircraft = body["items"][0]
    assert aircraft["icao24"] == "4ca87c"
    assert aircraft["activity"] == "approaching"  # descending, low, heading west toward LHR


@respx.mock
def test_airport_weather(client: TestClient) -> None:
    respx.get("https://aviationweather.gov/api/data/metar").mock(
        return_value=httpx.Response(
            200, json=[{"icaoId": "EGLL", "rawOb": "METAR EGLL 021220Z 24010KT", "temp": 9}]
        )
    )
    respx.get("https://aviationweather.gov/api/data/taf").mock(
        return_value=httpx.Response(200, json=[])
    )
    body = client.get("/api/v1/airports/LHR/weather").json()
    assert body["station"] == "EGLL"
    assert body["metar"]["raw"].startswith("METAR EGLL")
    assert body["taf"] is None


def test_airport_flights_require_credentials(client: TestClient) -> None:
    response = client.get("/api/v1/airports/LHR/flights")
    assert response.status_code == 501
    assert response.json()["error"]["code"] == "feature_unavailable"


def test_analytics_summary_and_history(client: TestClient) -> None:
    summary = client.get("/api/v1/analytics/summary").json()["summary"]
    assert summary["totals"]["tracked"] == 4
    history = client.get("/api/v1/analytics/history", params={"hours": 1}).json()
    assert len(history["points"]) == 1
    assert history["points"][0]["total"] == 4
    heatmap = client.get("/api/v1/analytics/heatmap").json()
    assert sum(c[2] for c in heatmap["cells"]) == 2


def test_analytics_highlights(client: TestClient) -> None:
    highlights = client.get("/api/v1/analytics/highlights").json()["highlights"]
    assert highlights["fastest"][0]["icao24"] == "a1b2c3"
    busiest = {a["icao"]: a["aircraft"] for a in highlights["busiest_airports"]}
    assert busiest["EGLL"] == 1
    assert busiest["KLAX"] == 1  # the aircraft on the ground at LAX
    assert highlights["emergencies"] == []


def test_search_across_entities(client: TestClient) -> None:
    body = client.get("/api/v1/search", params={"q": "BAW"}).json()
    assert body["aircraft"][0]["callsign"] == "BAW117"
    assert any(a["icao"] == "BAW" and a["live_count"] == 1 for a in body["airlines"])


def test_airlines_directory_sorted_by_live_traffic(client: TestClient) -> None:
    items = client.get("/api/v1/airlines", params={"limit": 3}).json()["items"]
    assert {items[0]["icao"], items[1]["icao"]} == {"BAW", "DAL"}
    assert client.get("/api/v1/airlines/DAL").json()["live"][0]["callsign"] == "DAL42"


def test_playback_timeline_and_frame(client: TestClient) -> None:
    client.get("/api/v1/aircraft")
    times = client.get("/api/v1/history/timeline").json()["times"]
    assert len(times) == 1
    frame = client.get("/api/v1/history/frame", params={"at": times[0] + 5}).json()
    assert {item["icao24"] for item in frame["items"]} == {"4ca87c", "a1b2c3"}


def test_internal_ingest_requires_token(client: TestClient) -> None:
    assert client.post("/internal/ingest").status_code == 401
    response = client.post("/internal/ingest", headers={"Authorization": "Bearer test-token"})
    assert response.status_code == 200
    assert response.json()["refreshed"] is True


def test_rate_limiting(settings, provider) -> None:
    from app.main import build_container, create_app

    limited = settings.model_copy(update={"rate_limit_per_minute": 3})
    container = build_container(limited, httpx.AsyncClient())
    container.traffic._provider = provider
    with TestClient(create_app(limited, container)) as limited_client:
        codes = [limited_client.get("/api/v1/airports").status_code for _ in range(5)]
        assert codes[:3] == [200, 200, 200]
        assert codes[3] == 429
        blocked = limited_client.get("/api/v1/airports")
        assert blocked.headers["retry-after"]
        assert blocked.json()["error"]["code"] == "rate_limited"
        # Health checks are never rate limited.
        assert limited_client.get("/health").status_code == 200
