from __future__ import annotations

import asyncio
import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Query, Request
from fastapi.responses import Response

from app.core.container import Container, get_container
from app.core.errors import FeatureUnavailableError, NotFoundError
from app.providers.models import STATE_FIELDS
from app.providers.standing_data import describe_route
from app.services.analytics import flight_phase
from app.services.geo import in_bbox

router = APIRouter(prefix="/api/v1/aircraft", tags=["aircraft"])

Icao24 = Annotated[str, Path(pattern=r"^[0-9a-fA-F]{6}$", description="ICAO 24-bit address (hex)")]


def _status_header(container: Container) -> str:
    return json.dumps(container.traffic.status().as_dict(), separators=(",", ":"))


@router.get(
    "",
    summary="Current aircraft positions",
    description=(
        "Columnar payload of every aircraft with a known position. `fields` names the "
        "columns of each row in `aircraft`. Units: metres, metres/second, degrees. "
        "Supports conditional requests via `ETag`."
    ),
)
async def list_aircraft(
    request: Request,
    container: Annotated[Container, Depends(get_container)],
    lamin: Annotated[float | None, Query(ge=-90, le=90)] = None,
    lomin: Annotated[float | None, Query(ge=-180, le=180)] = None,
    lamax: Annotated[float | None, Query(ge=-90, le=90)] = None,
    lomax: Annotated[float | None, Query(ge=-180, le=180)] = None,
) -> Response:
    snapshot = await container.traffic.current()
    status = container.traffic.status().as_dict()
    if snapshot is None:
        body = json.dumps({"status": status, "fields": STATE_FIELDS, "aircraft": []})
        return Response(body, media_type="application/json", headers={"Cache-Control": "no-store"})

    bbox = (lamin, lomin, lamax, lomax)
    filtered = all(v is not None for v in bbox)
    etag = f'W/"{snapshot.version}{"-" + "-".join(map(str, bbox)) if filtered else ""}"'
    headers = {"ETag": etag, "Cache-Control": "public, max-age=5, stale-while-revalidate=30"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)

    if filtered:
        rows = [
            s.to_row()
            for s in snapshot.states
            if s.has_position and in_bbox(s.latitude, s.longitude, *bbox)  # type: ignore[arg-type]
        ]
        payload = json.dumps(
            {"fields": STATE_FIELDS, "aircraft": rows}, separators=(",", ":")
        ).encode()
    else:
        payload = container.traffic.full_payload(snapshot)

    # Splice the (small, frequently changing) status object into the memoized body.
    body = b'{"status":' + json.dumps(status, separators=(",", ":")).encode() + b"," + payload[1:]
    return Response(body, media_type="application/json", headers=headers)


@router.get(
    "/area",
    summary="Live aircraft around a point (regional provider)",
    description=(
        "Live aircraft within `radius_nm` (max 250) of a point from adsb.lol (ODbL). "
        "Queries snap to a 2° grid and are cached and shared between viewers to stay "
        "within the provider's daily quota; `status.state` is `stale` when cached data "
        "is served because of quota or provider errors."
    ),
)
async def aircraft_in_area(
    container: Annotated[Container, Depends(get_container)],
    lat: Annotated[float, Query(ge=-90, le=90)],
    lon: Annotated[float, Query(ge=-180, le=180)],
    radius_nm: Annotated[float, Query(gt=0, le=250)] = 250,
) -> dict[str, Any]:
    if not container.regional.enabled:
        raise FeatureUnavailableError("Regional live traffic is disabled on this server.")
    return await container.regional.area(lat, lon, radius_nm)


@router.get(
    "/{icao24}",
    summary="Aircraft details",
    description=(
        "Current state (from the global snapshot), registry, route, photo and airline. "
        "Pass `callsign` for aircraft known only from regional data so the scheduled "
        "route and airline can still be resolved."
    ),
)
async def aircraft_details(
    icao24: Icao24,
    container: Annotated[Container, Depends(get_container)],
    callsign: Annotated[str | None, Query(pattern=r"^[A-Za-z0-9]{2,8}$")] = None,
) -> dict[str, Any]:
    icao24 = icao24.lower()
    await container.traffic.current()
    state = container.traffic.find(icao24)
    is_demo = state is not None and container.traffic.status().state == "demo"
    callsign = (state.callsign if state else None) or (callsign.upper() if callsign else None)

    if is_demo:
        registry = route = photo = None
        registry_ok = route_ok = photo_ok = True
    else:
        (registry, registry_ok), (route, route_ok), (photo, photo_ok) = await asyncio.gather(
            container.enrichment.aircraft(icao24),
            _route(container, callsign),
            container.enrichment.photo(icao24),
        )

    if (
        state is None
        and registry is None
        and callsign is None
        and not await _known_in_history(container, icao24)
    ):
        raise NotFoundError(f"Aircraft {icao24} is not currently tracked.")

    airline = None
    designator = state.airline_designator if state else _designator(callsign)
    if designator:
        info = container.reference.get_airline(designator)
        if info:
            airline = {**info, "source": "callsign designator"}

    nearest = None
    if state and state.has_position:
        nearest = container.reference.nearest_airports(state.latitude, state.longitude, 1)[0]  # type: ignore[arg-type]

    return {
        "icao24": icao24,
        "tracked": state is not None,
        "state": {**state.to_dict(), "phase": flight_phase(state)} if state else None,
        "status": container.traffic.status().as_dict(),
        "airline": airline,
        "registry": registry,
        "route": route,
        "photo": photo,
        "nearest_airport": nearest,
        "sources": {"registry": registry_ok, "route": route_ok, "photo": photo_ok},
    }


@router.get("/{icao24}/track", summary="Recorded positions for an aircraft")
async def aircraft_track(
    icao24: Icao24, container: Annotated[Container, Depends(get_container)]
) -> dict[str, Any]:
    points = await container.history.track(icao24.lower())
    return {
        "icao24": icao24.lower(),
        "retention_minutes": container.settings.position_retention_minutes,
        "points": points,
    }


def _designator(callsign: str | None) -> str | None:
    if callsign and len(callsign) >= 4 and callsign[:3].isalpha() and callsign[3].isdigit():
        return callsign[:3].upper()
    return None


async def _route(container: Container, callsign: str | None) -> tuple[dict[str, Any] | None, bool]:
    """Filed route from Virtual Radar Server standing data (CC0)."""
    if not callsign:
        return None, True
    try:
        codes = await container.routes.lookup(callsign)
    except Exception:
        return None, False
    if not codes:
        return None, True
    airline = container.reference.get_airline(callsign[:3])
    return describe_route(callsign, codes, container.reference, airline), True


async def _none() -> tuple[None, bool]:
    return None, True


async def _known_in_history(container: Container, icao24: str) -> bool:
    try:
        return bool(await container.history.track(icao24))
    except Exception:
        return False
