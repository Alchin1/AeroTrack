"""Health, status, search, airlines, playback and internal ingestion endpoints."""

from __future__ import annotations

import hmac
import re
import time
from collections import Counter
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Path, Query
from fastapi.responses import JSONResponse

from app.cache.backend import get_json
from app.core.container import Container, get_container
from app.core.errors import AppError, NotFoundError
from app.db.session import check_database
from app.providers.airlabs import key_shape
from app.services.live import live_states

health_router = APIRouter(tags=["health"])
router = APIRouter(prefix="/api/v1", tags=["platform"])
internal_router = APIRouter(prefix="/internal", tags=["internal"], include_in_schema=False)


@health_router.get("/health", summary="Liveness probe")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@health_router.get("/health/ready", summary="Readiness probe with dependency checks")
async def ready(container: Annotated[Container, Depends(get_container)]) -> JSONResponse:
    database = await check_database(container.engine)
    cache = await container.cache.ping()
    feed = container.traffic.status()
    ok = database and cache
    return JSONResponse(
        {
            "status": "ok" if ok else "degraded",
            "checks": {
                "database": "ok" if database else "error",
                "cache": f"{container.cache.name}:{'ok' if cache else 'error'}",
                "feed": feed.state,
            },
            "feed": feed.as_dict(),
        },
        status_code=200 if ok else 503,
    )


@router.get("/status", summary="Data feed status and server capabilities")
async def status(container: Annotated[Container, Depends(get_container)]) -> dict[str, Any]:
    await container.traffic.current()
    settings = container.settings
    return {
        "feed": container.traffic.status().as_dict(),
        "capabilities": {
            "airport_flights": settings.has_opensky_credentials,
            "position_history": settings.store_positions,
            "position_retention_minutes": settings.position_retention_minutes,
            "demo_mode": settings.demo_mode,
            "regional_traffic": settings.adsblol_enabled,
            "airport_schedules": settings.airlabs_api_key is not None and settings.airlabs_public,
            "airport_schedules_pending": settings.airlabs_api_key is not None
            and not settings.airlabs_public,
        },
        "server_time": time.time(),
    }


_HEX = re.compile(r"^[0-9a-f]{1,6}$")
REGIONAL_BUCKET_SECONDS = 60
# Regional cells refresh about once a minute, so a frame looks back slightly further.
REGIONAL_FRAME_WINDOW = 150


@router.get("/search", summary="Search aircraft, airports and airlines")
async def search(
    container: Annotated[Container, Depends(get_container)],
    q: Annotated[str, Query(min_length=2, max_length=60)],
    limit: Annotated[int, Query(ge=1, le=25)] = 8,
) -> dict[str, Any]:
    needle = q.strip().upper().replace(" ", "")
    states, coverage = await live_states(container)
    counts = Counter(s.airline_designator for s in states if s.airline_designator)
    aircraft = []
    if states:
        exact, prefix = [], []
        for s in states:
            callsign = (s.callsign or "").upper()
            if callsign == needle or s.icao24 == needle.lower():
                exact.append(s)
            elif callsign.startswith(needle) or (
                len(needle) >= 3
                and _HEX.match(needle.lower())
                and s.icao24.startswith(needle.lower())
            ):
                prefix.append(s)
            if len(exact) >= limit:
                break
        aircraft = [
            {
                "icao24": s.icao24,
                "callsign": s.callsign,
                "origin_country": s.origin_country,
                "on_ground": s.on_ground,
                "latitude": s.latitude,
                "longitude": s.longitude,
                "altitude": s.altitude,
            }
            for s in (exact + prefix)[:limit]
        ]
    airports = container.reference.search_airports(q, limit=limit).items
    airlines = [
        {**a, "live_count": counts.get(a["icao"], 0)}
        for a in container.reference.search_airlines(q, limit=limit)
    ]
    return {
        "query": q,
        "aircraft": aircraft,
        "airports": airports,
        "airlines": airlines,
        "coverage": coverage,
    }


@router.get("/airlines", summary="Airline directory with live aircraft counts")
async def airlines(
    container: Annotated[Container, Depends(get_container)],
    q: Annotated[str | None, Query(max_length=60)] = None,
    active_only: bool = True,
    sort: Annotated[str, Query(pattern="^(live|name)$")] = "live",
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> dict[str, Any]:
    states, coverage = await live_states(container)
    counts = Counter(s.airline_designator for s in states if s.airline_designator)
    items = [
        {**a, "live_count": counts.get(a["icao"], 0)}
        for a in container.reference.search_airlines(q, limit=10_000)
        if a["active"] or not active_only
    ]
    if sort == "live":
        items.sort(key=lambda a: (-a["live_count"], a["name"]))
    return {
        "total": len(items),
        "items": items[:limit],
        "status": container.traffic.status().as_dict(),
        "coverage": coverage,
    }


@router.get("/airlines/{icao}", summary="Airline details and its currently tracked aircraft")
async def airline_details(
    icao: Annotated[str, Path(pattern=r"^[A-Za-z]{3}$")],
    container: Annotated[Container, Depends(get_container)],
) -> dict[str, Any]:
    airline = container.reference.get_airline(icao)
    if airline is None:
        raise NotFoundError(f"Airline {icao.upper()} was not found.")
    states, coverage = await live_states(container)
    fleet = [s.to_dict() for s in states if s.airline_designator == airline["icao"]]
    return {
        "airline": airline,
        "live": fleet,
        "status": container.traffic.status().as_dict(),
        "coverage": coverage,
    }


@router.get(
    "/history/timeline",
    summary="Times available for playback",
    description=(
        "Global snapshot times when the server has them (`mode: snapshots`). Otherwise "
        "one-minute buckets of positions recorded from regional data inside the given "
        "bounds (`mode: regional`), which cover only areas viewed recently. "
        "`window_seconds` is the frame window clients should request."
    ),
)
async def playback_timeline(
    container: Annotated[Container, Depends(get_container)],
    lamin: Annotated[float, Query(ge=-90, le=90)] = -90,
    lomin: Annotated[float, Query(ge=-180, le=180)] = -180,
    lamax: Annotated[float, Query(ge=-90, le=90)] = 90,
    lomax: Annotated[float, Query(ge=-180, le=180)] = 180,
) -> dict[str, Any]:
    times = await container.history.timeline()
    if times:
        mode, window = "snapshots", max(60, container.traffic.refresh_interval + 30)
    else:
        bbox = (lamin, lomin, lamax, lomax)
        times = await container.history.position_buckets(bbox, REGIONAL_BUCKET_SECONDS)
        mode, window = "regional", REGIONAL_FRAME_WINDOW
    return {
        "times": times,
        "mode": mode,
        "window_seconds": window,
        "retention_minutes": container.settings.position_retention_minutes,
    }


@router.get("/history/frame", summary="Recorded aircraft positions at a point in time")
async def playback_frame(
    container: Annotated[Container, Depends(get_container)],
    at: Annotated[int, Query(ge=0)],
    lamin: Annotated[float, Query(ge=-90, le=90)] = -90,
    lomin: Annotated[float, Query(ge=-180, le=180)] = -180,
    lamax: Annotated[float, Query(ge=-90, le=90)] = 90,
    lomax: Annotated[float, Query(ge=-180, le=180)] = 180,
    limit: Annotated[int, Query(ge=1, le=15000)] = 12000,
    window: Annotated[int | None, Query(ge=30, le=1800)] = None,
) -> dict[str, Any]:
    window = window or max(60, container.traffic.refresh_interval + 30)
    items = await container.history.frame(at, (lamin, lomin, lamax, lomax), window, limit)
    return {"at": at, "count": len(items), "items": items}


def _require_token(container: Container, authorization: str | None) -> None:
    token = container.settings.ingest_token
    supplied = (authorization or "").removeprefix("Bearer ").strip()
    if token is None or not hmac.compare_digest(supplied, token.get_secret_value()):
        raise AppError("Invalid ingestion token.", code="unauthorized", status_code=401)


@internal_router.get("/schedule/{code}")
async def internal_schedule(
    code: Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{2,10}$")],
    container: Annotated[Container, Depends(get_container)],
    direction: Annotated[str, Query(pattern="^(departures|arrivals)$")] = "departures",
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    """Operator verification of the schedule source (works while public display is off)."""
    from app.api.routes.airports import schedule_response

    _require_token(container, authorization)
    if not container.schedules.configured:
        raise AppError("AirLabs is not configured.", code="feature_unavailable", status_code=501)
    airport = container.reference.get_airport(code)
    if airport is None:
        raise NotFoundError(f"Airport {code.upper()} was not found.")
    return await schedule_response(container, airport, direction)


@internal_router.get("/schedule-usage")
async def internal_schedule_usage(
    container: Annotated[Container, Depends(get_container)],
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    _require_token(container, authorization)
    key = container.settings.airlabs_api_key
    return {
        "configured": container.schedules.configured,
        "public": container.settings.airlabs_public,
        "key_shape": key_shape(key.get_secret_value()) if key else None,
        "paused": await get_json(container.cache, "airlabs:paused_until"),
        **await container.schedules.usage(),
    }


@internal_router.post("/schedule-resume")
async def internal_schedule_resume(
    container: Annotated[Container, Depends(get_container)],
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    """Clear a schedule pause after fixing configuration (e.g. a corrected API key)."""
    _require_token(container, authorization)
    await container.cache.delete("airlabs:paused_until")
    return {"resumed": True}


@internal_router.post("/ingest")
async def trigger_ingest(
    container: Annotated[Container, Depends(get_container)],
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    _require_token(container, authorization)
    refreshed = await container.traffic.refresh()
    sample = await container.hubs.latest() if container.regional.enabled else None
    return {
        "refreshed": refreshed,
        "feed": container.traffic.status().as_dict(),
        "hub_sample_at": sample["sampled_at"] if sample else None,
    }
