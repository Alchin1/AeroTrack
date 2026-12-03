from __future__ import annotations

import httpx
import respx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.main import build_container, create_app


def test_schedule_requires_key(client: TestClient) -> None:
    response = client.get("/api/v1/airports/GYD/schedule")
    assert response.status_code == 501
    assert "AirLabs" in response.json()["error"]["message"]


@respx.mock
def test_schedule_normalizes_and_caches(settings, provider) -> None:
    keyed = settings.model_copy(update={"airlabs_api_key": SecretStr("test-key")})
    container = build_container(keyed, httpx.AsyncClient())
    container.traffic._provider = provider
    dep = {
        "flight_iata": "J2001",
        "airline_iata": "J2",
        "dep_iata": "GYD",
        "arr_iata": "IST",
        "dep_time": "2026-12-03 09:10",
        "status": "scheduled",
    }
    arr = {
        "flight_iata": "TK332",
        "dep_iata": "IST",
        "arr_iata": "GYD",
        "arr_time": "2026-12-03 08:05",
        "arr_estimated": "",
        "status": "active",
    }
    route = respx.get("https://airlabs.co/api/v9/schedules").mock(
        side_effect=lambda request: httpx.Response(
            200,
            json={"response": [dep] if "dep_iata" in request.url.params else [arr]},
        )
    )
    with TestClient(create_app(keyed, container)) as keyed_client:
        body = keyed_client.get("/api/v1/airports/UBBB/schedule").json()
        assert body["departures"][0]["flight_iata"] == "J2001"
        assert body["departures"][0]["dep_gate"] is None  # missing fields stay null
        assert body["arrivals"][0]["arr_estimated"] is None  # empty strings are not data
        assert body["arrivals"][0]["status"] == "active"
        assert route.call_count == 2
        keyed_client.get("/api/v1/airports/GYD/schedule")
        assert route.call_count == 2  # cached
        params = {r.request.url.params.get("dep_iata") or r.request.url.params.get("arr_iata")
                  for r in route.calls}  # fmt: skip
        assert params == {"GYD"}


@respx.mock
def test_schedule_provider_errors_are_reported(settings, provider) -> None:
    keyed = settings.model_copy(update={"airlabs_api_key": SecretStr("bad")})
    container = build_container(keyed, httpx.AsyncClient())
    container.traffic._provider = provider
    respx.get("https://airlabs.co/api/v9/schedules").mock(
        return_value=httpx.Response(200, json={"error": {"message": "Unknown api_key"}})
    )
    with TestClient(create_app(keyed, container)) as keyed_client:
        response = keyed_client.get("/api/v1/airports/GYD/schedule")
        assert response.status_code == 502
        assert "Unknown api_key" in response.json()["error"]["message"]
