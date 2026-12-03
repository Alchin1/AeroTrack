"""Health, status, search, airlines, playback and internal ingestion endpoints."""

from __future__ import annotations

import hmac
import re
import time
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Path, Query
from fastapi.responses import JSONResponse

from app.core.container import Container, get_container
from app.core.errors import AppError, NotFoundError
from app.db.session import check_database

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
        },
        "server_time": time.time(),
    }


_HEX = re.compile(r"^[0-9a-f]{1,6}$")


@router.get("/search", summary="Search aircraft, airports and airlines")
async def search(
    container: Annotated[Container, Depends(get_container)],
    q: Annotated[str, Query(min_length=2, max_length=60)],
    limit: Annotated[int, Query(ge=1, le=25)] = 8,
) -> dict[str, Any]:
    needle = q.strip().upper().replace(" ", "")
    snapshot = await container.traffic.current()
    aircraft = []
    if snapshot:
        exact, prefix = [], []
        for s in snapshot.states:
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
        {**a, "live_count": container.traffic.airline_counts().get(a["icao"], 0)}
        for a in container.reference.search_airlines(q, limit=limit)
    ]
    return {"query": q, "aircraft": aircraft, "airports": airports, "airlines": airlines}


@router.get("/airlines", summary="Airline directory with live aircraft counts")
async def airlines(
    container: Annotated[Container, Depends(get_container)],
    q: Annotated[str | None, Query(max_length=60)] = None,
    active_only: bool = True,
    sort: Annotated[str, Query(pattern="^(live|name)$")] = "live",
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> dict[str, Any]:
    await container.traffic.current()
    counts = container.traffic.airline_counts()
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
    }


@router.get("/airlines/{icao}", summary="Airline details and its currently tracked aircraft")
async def airline_details(
    icao: Annotated[str, Path(pattern=r"^[A-Za-z]{3}$")],
    container: Annotated[Container, Depends(get_container)],
) -> dict[str, Any]:
    airline = container.reference.get_airline(icao)
    if airline is None:
        raise NotFoundError(f"Airline {icao.upper()} was not found.")
    snapshot = await container.traffic.current()
    fleet = [
        s.to_dict()
        for s in (snapshot.states if snapshot else [])
        if s.airline_designator == airline["icao"]
    ]
    return {"airline": airline, "live": fleet, "status": container.traffic.status().as_dict()}


@router.get("/history/timeline", summary="Snapshot times available for playback")
async def playback_timeline(
    container: Annotated[Container, Depends(get_container)],
) -> dict[str, Any]:
    return {
        "times": await container.history.timeline(),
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
) -> dict[str, Any]:
    window = max(60, container.traffic.refresh_interval + 30)
    items = await container.history.frame(at, (lamin, lomin, lamax, lomax), window, limit)
    return {"at": at, "count": len(items), "items": items}


@internal_router.post("/ingest")
async def trigger_ingest(
    container: Annotated[Container, Depends(get_container)],
    authorization: Annotated[str | None, Header()] = None,
) -> dict[str, Any]:
    token = container.settings.ingest_token
    supplied = (authorization or "").removeprefix("Bearer ").strip()
    if token is None or not hmac.compare_digest(supplied, token.get_secret_value()):
        raise AppError("Invalid ingestion token.", code="unauthorized", status_code=401)
    refreshed = await container.traffic.refresh()
    sample = await container.hubs.latest() if container.regional.enabled else None
    return {
        "refreshed": refreshed,
        "feed": container.traffic.status().as_dict(),
        "hub_sample_at": sample["sampled_at"] if sample else None,
    }
