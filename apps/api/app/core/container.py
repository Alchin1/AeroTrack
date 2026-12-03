"""Application service container, built once per process in the lifespan handler."""

from __future__ import annotations

from dataclasses import dataclass

import httpx
from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncEngine

from app.cache.backend import CacheBackend
from app.core.config import Settings
from app.providers.airlabs import AirLabsClient
from app.providers.opensky import OpenSkyProvider
from app.providers.standing_data import StandingDataRoutes
from app.services.enrichment import EnrichmentService
from app.services.history import HistoryStore
from app.services.hubs import HubSampler
from app.services.reference import ReferenceData
from app.services.regional import RegionalTrafficService
from app.services.schedules import ScheduleService
from app.services.traffic import TrafficService


@dataclass
class Container:
    settings: Settings
    cache: CacheBackend
    http: httpx.AsyncClient
    engine: AsyncEngine
    reference: ReferenceData
    history: HistoryStore
    traffic: TrafficService
    enrichment: EnrichmentService
    opensky: OpenSkyProvider
    regional: RegionalTrafficService
    hubs: HubSampler
    airlabs: AirLabsClient
    schedules: ScheduleService
    routes: StandingDataRoutes


def get_container(request: Request) -> Container:
    return request.app.state.container
