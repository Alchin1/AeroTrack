from __future__ import annotations

import os
import time
from collections.abc import Iterator
from pathlib import Path

# Use SQLAlchemy's pure-Python implementation so tests do not depend on compiled
# extensions being loadable (some locked-down Windows hosts block unsigned DLLs).
os.environ.setdefault("DISABLE_SQLALCHEMY_CEXT_RUNTIME", "1")

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import build_container, create_app
from app.providers.models import AircraftState, TrafficSnapshot
from app.providers.opensky import ProviderError


def make_state(**overrides) -> AircraftState:
    base = {
        "icao24": "4ca87c",
        "callsign": "BAW117",
        "origin_country": "United Kingdom",
        "longitude": -0.30,
        "latitude": 51.50,
        "baro_altitude": 900.0,
        "geo_altitude": 950.0,
        "velocity": 80.0,
        "true_track": 270.0,
        "vertical_rate": -5.0,
        "on_ground": False,
        "squawk": "1234",
        "category": None,
        "time_position": int(time.time()) - 5,
        "last_contact": int(time.time()) - 5,
        "position_source": 0,
    }
    base.update(overrides)
    return AircraftState(**base)


class FakeProvider:
    name = "opensky"
    attribution = "Test provider"

    def __init__(self, states: list[AircraftState] | None = None) -> None:
        self.states = states if states is not None else default_states()
        self.calls = 0
        self.error: ProviderError | None = None

    async def fetch_states(self) -> TrafficSnapshot:
        self.calls += 1
        if self.error:
            raise self.error
        now = time.time()
        return TrafficSnapshot(
            source="opensky", data_time=int(now) - 3, fetched_at=now, states=list(self.states)
        )


def default_states() -> list[AircraftState]:
    return [
        make_state(),
        make_state(
            icao24="a1b2c3",
            callsign="DAL42",
            origin_country="United States",
            latitude=40.7,
            longitude=-73.9,
            baro_altitude=11000.0,
            velocity=240.0,
            vertical_rate=0.0,
        ),
        make_state(
            icao24="abcdef",
            callsign=None,
            origin_country="United States",
            latitude=33.9,
            longitude=-118.4,
            on_ground=True,
            baro_altitude=None,
            velocity=0.0,
            vertical_rate=None,
        ),
        make_state(icao24="0a0b0c", latitude=None, longitude=None, callsign="NOPOS1"),
    ]


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        environment="test",
        log_json=False,
        log_level="WARNING",
        database_url=f"sqlite+aiosqlite:///{(tmp_path / 'test.db').as_posix()}",
        ingest_mode="on_demand",
        refresh_interval_seconds=60,
        rate_limit_per_minute=1000,
        ingest_token="test-token",
        adsblol_burst_limit=100,
        _env_file=None,
    )


@pytest.fixture
def provider() -> FakeProvider:
    return FakeProvider()


@pytest.fixture
def client(settings: Settings, provider: FakeProvider) -> Iterator[TestClient]:
    http = httpx.AsyncClient(headers={"User-Agent": settings.user_agent})
    container = build_container(settings, http)
    container.traffic._provider = provider
    app = create_app(settings, container)
    with TestClient(app) as test_client:
        yield test_client
