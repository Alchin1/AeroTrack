"""AeroTrack API entry point.

Run locally with::

    uvicorn app.main:app --reload --port 8000

Interactive API documentation is served at ``/docs`` (Swagger UI) and ``/redoc``.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.api.routes import aircraft, airports, analytics, misc
from app.cache.backend import create_cache
from app.core.config import Settings, get_settings
from app.core.container import Container
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import RateLimitMiddleware, RequestContextMiddleware
from app.db.session import create_engine, create_session_factory, init_models
from app.providers.adsblol import AdsbLolClient
from app.providers.airlabs import AirLabsClient
from app.providers.demo import DemoProvider
from app.providers.enrichment import EnrichmentClient
from app.providers.opensky import DisabledGlobalProvider, OpenSkyProvider
from app.providers.standing_data import StandingDataRoutes
from app.services.enrichment import EnrichmentService
from app.services.history import HistoryStore
from app.services.hubs import HubSampler
from app.services.reference import ReferenceData
from app.services.regional import RegionalTrafficService
from app.services.schedules import ScheduleService
from app.services.traffic import TrafficService

logger = logging.getLogger("aerotrack")

API_DESCRIPTION = """
AeroTrack aggregates live aircraft state vectors, enriches them with registry, route,
photo and weather data, and computes analytics from collected snapshots.

**Data sources:** The OpenSky Network (aircraft states, flight history), adsbdb
(aircraft registry), Virtual Radar Server standing data (routes, CC0),
Planespotters.net (photos), NOAA Aviation Weather Center (METAR/TAF), AirLabs
(schedules, optional), adsb.lol (regional live traffic, ODbL), OurAirports (airports,
public domain) and OpenFlights (airlines, ODbL).

**Units:** metres, metres per second and degrees unless stated otherwise.

**Errors** use a consistent envelope: `{"error": {"code", "message", "request_id"}}`.
"""


def build_container(settings: Settings, http: httpx.AsyncClient | None = None) -> Container:
    http = http or httpx.AsyncClient(
        timeout=settings.http_timeout_seconds,
        headers={"User-Agent": settings.user_agent},
        follow_redirects=True,
    )
    cache = create_cache(settings.redis_url)
    engine = create_engine(settings.database_url)
    reference = ReferenceData()
    history = HistoryStore(
        create_session_factory(engine),
        store_positions=settings.store_positions,
        position_retention_minutes=settings.position_retention_minutes,
        snapshot_retention_days=settings.snapshot_retention_days,
    )
    opensky = OpenSkyProvider(settings, http)
    if settings.demo_mode:
        provider = DemoProvider()
    elif settings.opensky_enabled:
        provider = opensky
    else:
        provider = DisabledGlobalProvider()
    traffic = TrafficService(
        provider,
        cache,
        settings,
        reference,
        history,
        authenticated=settings.has_opensky_credentials,
    )
    enrichment = EnrichmentService(EnrichmentClient(settings, http), cache)
    airlabs = AirLabsClient(settings, http)
    regional = RegionalTrafficService(AdsbLolClient(settings, http), cache, settings, history)
    return Container(
        settings=settings,
        cache=cache,
        http=http,
        engine=engine,
        reference=reference,
        history=history,
        traffic=traffic,
        enrichment=enrichment,
        opensky=opensky,
        regional=regional,
        hubs=HubSampler(regional, cache, reference, settings, history),
        airlabs=airlabs,
        schedules=ScheduleService(airlabs, cache, settings),
        routes=StandingDataRoutes(http, cache),
    )


def create_app(settings: Settings | None = None, container: Container | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, settings.log_json)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        c = container or build_container(settings)
        app.state.container = c
        await init_models(c.engine)
        _ = c.reference.airports  # load reference data before serving traffic
        if settings.ingest_mode == "background":
            c.traffic.start_background()
        logger.info(
            "aerotrack api started",
            extra={
                "environment": settings.environment,
                "ingest_mode": settings.ingest_mode,
                "cache": c.cache.name,
                "opensky_authenticated": settings.has_opensky_credentials,
                "demo_mode": settings.demo_mode,
            },
        )
        try:
            yield
        finally:
            await c.traffic.stop_background()
            await c.http.aclose()
            await c.cache.close()
            await c.engine.dispose()

    app = FastAPI(
        title="AeroTrack API",
        version="1.0.0",
        description=API_DESCRIPTION,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
    )
    register_exception_handlers(app)

    # Middleware executes in reverse order of registration.
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)
    if settings.rate_limit_enabled:
        app.add_middleware(
            RateLimitMiddleware,
            limit_per_minute=settings.rate_limit_per_minute,
            trust_proxy=settings.trust_proxy_headers,
        )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=["ETag", "X-Request-ID", "X-RateLimit-Remaining"],
        max_age=600,
    )
    app.add_middleware(RequestContextMiddleware)

    app.include_router(misc.health_router)
    app.include_router(misc.router)
    app.include_router(aircraft.router)
    app.include_router(airports.router)
    app.include_router(analytics.router)
    app.include_router(misc.internal_router)
    return app


app = create_app()
