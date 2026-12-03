from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.core.container import Container, get_container
from app.providers.models import AircraftState
from app.services.analytics import compute_heatmap, compute_highlights

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])


@router.get("/summary", summary="Statistics computed from the current snapshot")
async def summary(container: Annotated[Container, Depends(get_container)]) -> dict[str, Any]:
    snapshot = await container.traffic.current()
    status = container.traffic.status().as_dict()
    if snapshot is None:
        return {"status": status, "summary": None}
    return {"status": status, "summary": container.traffic.summary_for(snapshot)}


@router.get("/history", summary="Traffic trend from collected snapshots")
async def history(
    container: Annotated[Container, Depends(get_container)],
    hours: Annotated[int, Query(ge=1, le=24 * 30)] = 24,
    source: Annotated[str | None, Query(pattern=r"^[a-z0-9.\-]{2,32}$")] = None,
) -> dict[str, Any]:
    points = await container.history.trend(hours, source)
    return {
        "hours": hours,
        "points": points,
        "note": "Each point is one snapshot ingested by this AeroTrack server.",
    }


@router.get("/heatmap", summary="Aircraft density grid from the current snapshot")
async def heatmap(
    container: Annotated[Container, Depends(get_container)],
    cell: Annotated[float, Query(ge=0.5, le=10)] = 2.0,
) -> dict[str, Any]:
    snapshot = await container.traffic.current()
    return {
        "status": container.traffic.status().as_dict(),
        "cell_degrees": cell,
        "cells": compute_heatmap(snapshot, cell) if snapshot else [],
    }


@router.get(
    "/highlights",
    summary="Notable aircraft and busiest airports in the current snapshot",
    description=(
        "Fastest and highest aircraft (implausible transponder values excluded), active "
        "emergency squawks, and large airports ranked by aircraft within `radius_km`."
    ),
)
async def highlights(container: Annotated[Container, Depends(get_container)]) -> dict[str, Any]:
    snapshot = await container.traffic.current()
    status = container.traffic.status().as_dict()
    if snapshot is None:
        return {"status": status, "highlights": None}
    derived = container.traffic.derived_for(snapshot)
    if "highlights" not in derived:
        derived["highlights"] = compute_highlights(snapshot, container.reference)
    return {"status": status, "highlights": derived["highlights"]}


@router.get(
    "/hubs",
    summary="Live traffic sampled around major hubs",
    description=(
        "Statistics from live aircraft within 250 NM of eight major hubs, sampled every "
        "`hub_sample_minutes` from adsb.lol (ODbL). Used where the global feed is "
        "unavailable; figures describe those areas only, not global traffic."
    ),
)
async def hubs(container: Annotated[Container, Depends(get_container)]) -> dict[str, Any]:
    sample = await container.hubs.latest()
    if sample is not None:
        sample = {k: v for k, v in sample.items() if k != "rows"}
    return {"sample": sample, "source_id": "adsb.lol-hubs"}


@router.get(
    "/hubs/positions",
    summary="Aircraft positions from the latest hub sample",
    description="Compact `[longitude, latitude, altitude_ft, on_ground]` rows for overview maps.",
)
async def hub_positions(container: Annotated[Container, Depends(get_container)]) -> dict[str, Any]:
    sample = await container.hubs.latest()
    if not sample or not sample.get("rows"):
        return {"data_time": None, "positions": []}
    states = [AircraftState.from_row(row) for row in sample["rows"]]
    return {
        "data_time": sample["data_time"],
        "hubs": len([h for h in sample["hubs"] if h.get("aircraft") is not None]),
        "positions": [
            [
                round(s.longitude, 3),  # type: ignore[arg-type]
                round(s.latitude, 3),  # type: ignore[arg-type]
                round(s.altitude * 3.28084) if s.altitude is not None else None,
                s.on_ground,
            ]
            for s in states
            if s.has_position
        ],
    }
