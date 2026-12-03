from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.core.container import Container, get_container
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
) -> dict[str, Any]:
    points = await container.history.trend(hours)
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
