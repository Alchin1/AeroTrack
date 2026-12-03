from __future__ import annotations

import time
from datetime import UTC, datetime

import httpx
import pytest
import respx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.cache.backend import MemoryCache
from app.core.config import Settings
from app.main import build_container, create_app
from app.providers.airlabs import AirLabsClient
from app.services.schedules import ScheduleService, ScheduleUnavailable

GYD = {"ident": "UBBB", "iata": "GYD", "icao": "UBBB"}
DEP = {
    "flight_iata": "J2001",
    "airline_iata": "J2",
    "dep_iata": "GYD",
    "arr_iata": "IST",
    "dep_time": "2026-12-03 09:10",
    "dep_terminal": "1",
    "status": "scheduled",
}
ARR = {
    "flight_iata": "TK332",
    "dep_iata": "IST",
    "arr_iata": "GYD",
    "arr_time": "2026-12-03 08:05",
    "arr_estimated": "",
    "status": "active",
}


def airlabs_settings(**overrides) -> Settings:
    base = {
        "environment": "test",
        "airlabs_api_key": "test-key",
        "airlabs_monthly_budget": 900,
        "_env_file": None,
    }
    return Settings(**{**base, **overrides})


def service(settings: Settings) -> ScheduleService:
    return ScheduleService(AirLabsClient(settings, httpx.AsyncClient()), MemoryCache(), settings)


def mock_airlabs():
    return respx.get("https://airlabs.co/api/v9/schedules").mock(
        side_effect=lambda request: httpx.Response(
            200, json={"response": [DEP] if "dep_iata" in request.url.params else [ARR]}
        )
    )


@respx.mock
async def test_fetches_only_the_requested_direction_and_caches() -> None:
    route = mock_airlabs()
    svc = service(airlabs_settings())
    departures = await svc.get(GYD, "departures")
    assert route.call_count == 1
    assert route.calls.last.request.url.params["dep_iata"] == "GYD"
    assert departures["flights"][0]["flight_iata"] == "J2001"
    assert departures["flights"][0]["dep_gate"] is None  # missing fields stay null
    assert departures["cache_state"] == "fresh"
    await svc.get(GYD, "departures")
    assert route.call_count == 1  # served from cache
    arrivals = await svc.get(GYD, "arrivals")
    assert route.call_count == 2
    assert arrivals["flights"][0]["arr_estimated"] is None  # empty strings are not data
    assert (await svc.usage())["month_used"] == 2


@respx.mock
async def test_budget_exhaustion_serves_stale_cache_or_reports() -> None:
    mock_airlabs()
    svc = service(airlabs_settings(airlabs_monthly_budget=1, airlabs_cache_minutes=5))
    first = await svc.get(GYD, "departures")
    # Expire freshness but keep the cached copy.
    cached = await svc._cache.get("schedule:v2:GYD:departures")
    import json

    entry = json.loads(cached)
    entry["fetched_at"] = time.time() - 3600
    await svc._cache.set("schedule:v2:GYD:departures", json.dumps(entry).encode(), 3600)
    stale = await svc.get(GYD, "departures")
    assert stale["cache_state"] == "stale"
    assert "monthly" in stale["note"]
    assert stale["flights"] == first["flights"]
    with pytest.raises(ScheduleUnavailable):
        await svc.get(GYD, "arrivals")


def test_daily_allowance_spreads_the_monthly_budget() -> None:
    svc = service(airlabs_settings(airlabs_monthly_budget=900))
    first_day = datetime(2026, 12, 1, tzinfo=UTC)
    assert svc._daily_allowance(first_day, 0, 0) == 29  # 900 / 31 days
    last_day = datetime(2026, 12, 31, tzinfo=UTC)
    assert svc._daily_allowance(last_day, 880, 0) == 20  # everything left today
    assert svc._daily_allowance(last_day, 900, 0) == 0


@respx.mock
async def test_provider_limit_errors_pause_requests() -> None:
    route = respx.get("https://airlabs.co/api/v9/schedules").mock(
        return_value=httpx.Response(
            200, json={"error": {"code": "month_limit_exceeded", "message": "Limit reached"}}
        )
    )
    svc = service(airlabs_settings())
    with pytest.raises(ScheduleUnavailable, match="month_limit_exceeded"):
        await svc.get(GYD, "departures")
    with pytest.raises(ScheduleUnavailable, match="paused"):
        await svc.get(GYD, "arrivals")
    assert route.call_count == 1


@respx.mock
async def test_concurrent_refresh_of_same_airport_is_not_duplicated() -> None:
    route = mock_airlabs()
    svc = service(airlabs_settings())
    await svc._cache.acquire_lock("schedule:v2:GYD:departures", 30)
    with pytest.raises(ScheduleUnavailable, match="already updating"):
        await svc.get(GYD, "departures")
    assert route.call_count == 0


def test_schedule_requires_key(client: TestClient) -> None:
    response = client.get("/api/v1/airports/GYD/schedule")
    assert response.status_code == 501
    assert "AirLabs API key" in response.json()["error"]["message"]


@respx.mock
def test_public_display_stays_off_until_enabled(settings, provider) -> None:
    route = mock_airlabs()
    keyed = settings.model_copy(update={"airlabs_api_key": SecretStr("k"), "airlabs_public": False})
    container = build_container(keyed, httpx.AsyncClient())
    container.traffic._provider = provider
    with TestClient(create_app(keyed, container)) as c:
        response = c.get("/api/v1/airports/GYD/schedule")
        assert response.status_code == 501
        assert "confirm" in response.json()["error"]["message"]
        assert route.call_count == 0  # no upstream request for public visitors
        # Operators can verify with the internal token.
        assert c.get("/internal/schedule/GYD").status_code == 401
        verified = c.get(
            "/internal/schedule/UBBB",
            params={"direction": "arrivals"},
            headers={"Authorization": "Bearer test-token"},
        ).json()
        assert verified["flights"][0]["flight_iata"] == "TK332"
        assert verified["source"] == "AirLabs"
        usage = c.get(
            "/internal/schedule-usage", headers={"Authorization": "Bearer test-token"}
        ).json()
        assert usage["month_used"] == 1 and usage["public"] is False


@respx.mock
def test_public_schedule_when_enabled(settings, provider) -> None:
    mock_airlabs()
    keyed = settings.model_copy(update={"airlabs_api_key": SecretStr("k"), "airlabs_public": True})
    container = build_container(keyed, httpx.AsyncClient())
    container.traffic._provider = provider
    with TestClient(create_app(keyed, container)) as c:
        body = c.get("/api/v1/airports/GYD/schedule").json()
        assert body["direction"] == "departures"
        assert body["flights"][0]["arr_iata"] == "IST"
        assert body["fetched_at"] and body["source_url"] == "https://airlabs.co"


def test_key_cleaning_and_shape_reveal_nothing_secret() -> None:
    from app.providers.airlabs import clean_key, key_shape

    assert clean_key('  "abc-123"\n') == "abc-123"
    shape = key_shape(' "abc-123" ')
    assert shape == {
        "length": 7,
        "had_surrounding_whitespace": True,
        "had_quotes": True,
        "contains_inner_whitespace": False,
    }
    assert "abc" not in str(shape)


def test_codeshares_collapse_into_operating_flight() -> None:
    from app.services.schedules import collapse_codeshares

    rows = [
        {"flight_iata": "TK185", "cs_flight_iata": None, "arr_iata": "ORD"},
        {"flight_iata": "PK5185", "cs_flight_iata": "TK185", "arr_iata": "ORD"},
        {"flight_iata": "6E4035", "cs_flight_iata": "TK185", "arr_iata": "ORD"},
        {"flight_iata": "LY9950", "cs_flight_iata": "J221", "arr_iata": "TLV"},  # operator absent
    ]
    collapsed = collapse_codeshares(rows)
    assert [r["flight_iata"] for r in collapsed] == ["TK185", "LY9950"]
    assert collapsed[0]["codeshares"] == ["6E4035", "PK5185"]
    assert collapsed[1]["cs_flight_iata"] == "J221" and collapsed[1]["codeshares"] == []
    assert collapse_codeshares(collapsed) == collapsed  # idempotent on cached data
