from __future__ import annotations

import time

import pytest

from app.cache.backend import MemoryCache
from app.core.config import Settings
from app.providers.opensky import ProviderError
from app.services.reference import ReferenceData
from app.services.traffic import TrafficService, decode_snapshot, encode_snapshot
from tests.conftest import FakeProvider


class Clock:
    def __init__(self, now: float) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def service_settings() -> Settings:
    return Settings(
        environment="test",
        ingest_mode="on_demand",
        refresh_interval_seconds=60,
        stale_after_seconds=120,
        backoff_base_seconds=10,
        backoff_max_seconds=100,
        _env_file=None,
    )


def make_service(settings: Settings, provider: FakeProvider, cache=None, clock=None):
    return TrafficService(
        provider, cache or MemoryCache(), settings, ReferenceData(), None, clock=clock or Clock(0)
    )


async def test_unavailable_before_first_refresh(service_settings) -> None:
    service = make_service(service_settings, FakeProvider())
    assert service.status().state == "unavailable"
    assert service.status().aircraft_count == 0


async def test_refresh_success_reports_live(service_settings) -> None:
    provider = FakeProvider()
    service = make_service(service_settings, provider)
    snapshot = await provider.fetch_states()
    service._clock = Clock(snapshot.data_time + 5)
    assert await service.refresh(force=True)
    status = service.status()
    assert status.state == "live"
    assert status.aircraft_count == len(provider.states)
    assert status.last_error is None


async def test_on_demand_refresh_is_throttled_by_interval(service_settings) -> None:
    provider = FakeProvider()
    clock = Clock(time.time())
    service = make_service(service_settings, provider, clock=clock)
    await service.current()
    await service.current()
    assert provider.calls == 1
    clock.now += 61
    await service.current()
    assert provider.calls == 2


async def test_failure_keeps_last_snapshot_and_backs_off(service_settings) -> None:
    provider = FakeProvider()
    clock = Clock(time.time())
    service = make_service(service_settings, provider, clock=clock)
    await service.current()
    first = service._snapshot

    provider.error = ProviderError("boom")
    clock.now += 61
    assert await service.refresh() is False
    assert service._snapshot is first
    status = service.status()
    assert status.consecutive_failures == 1
    assert status.last_error == "boom"
    assert status.next_attempt_at is not None and status.next_attempt_at > clock.now

    # Calls during the backoff window do not hit the provider again.
    calls = provider.calls
    await service.current()
    assert provider.calls == calls


async def test_retry_after_is_honoured(service_settings) -> None:
    provider = FakeProvider()
    provider.error = ProviderError("rate limited", retry_after=500, status=429)
    clock = Clock(1_000)
    service = make_service(service_settings, provider, clock=clock)
    await service.refresh()
    assert service.status().next_attempt_at >= clock.now + 500


async def test_backoff_grows_exponentially_and_is_capped(service_settings) -> None:
    provider = FakeProvider()
    provider.error = ProviderError("down")
    clock = Clock(0)
    service = make_service(service_settings, provider, clock=clock)
    delays = []
    for _ in range(6):
        await service.refresh(force=True)
        delays.append(service._next_attempt_at - clock.now)
    assert delays[1] > delays[0]
    assert max(delays) <= 100 * 1.2


async def test_stale_when_data_is_old(service_settings) -> None:
    provider = FakeProvider()
    clock = Clock(0)
    service = make_service(service_settings, provider, clock=clock)
    snapshot = await provider.fetch_states()
    clock.now = snapshot.data_time
    await service.refresh(force=True)
    clock.now = service._snapshot.data_time + 121  # type: ignore[union-attr]
    assert service.status().state == "stale"


async def test_snapshot_shared_between_instances(service_settings) -> None:
    cache = MemoryCache()
    provider = FakeProvider()
    writer = make_service(service_settings, provider, cache=cache, clock=Clock(0))
    await writer.refresh(force=True)

    reader_settings = service_settings.model_copy(update={"ingest_mode": "background"})
    reader = make_service(reader_settings, FakeProvider(states=[]), cache=cache, clock=Clock(0))
    snapshot = await reader.current()
    assert snapshot is not None
    assert len(snapshot.states) == len(provider.states)


def test_snapshot_codec_round_trip(provider: FakeProvider) -> None:
    import asyncio

    snapshot = asyncio.run(provider.fetch_states())
    decoded = decode_snapshot(encode_snapshot(snapshot))
    assert decoded.version == snapshot.version
    assert decoded.states[0].to_row() == snapshot.states[0].to_row()


async def test_full_payload_excludes_aircraft_without_position(service_settings) -> None:
    import json

    service = make_service(service_settings, FakeProvider())
    await service.refresh(force=True)
    payload = json.loads(service.full_payload(service._snapshot))  # type: ignore[arg-type]
    assert "0a0b0c" not in {row[0] for row in payload["aircraft"]}
    assert len(payload["aircraft"]) == 3
