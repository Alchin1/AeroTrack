"""Best available live aircraft set for features that need "current traffic".

Uses the global snapshot when the server has one. Otherwise (hosted deployments
where OpenSky is unreachable) it falls back to the most recent hub sample, and
the returned ``coverage`` tells clients that only those areas are represented.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from app.providers.models import AircraftState

if TYPE_CHECKING:
    from app.core.container import Container


async def live_states(container: Container) -> tuple[list[AircraftState], dict[str, Any]]:
    snapshot = await container.traffic.current()
    if snapshot is not None and snapshot.states:
        return snapshot.states, {"source": "global", "data_time": snapshot.data_time}
    if container.regional.enabled:
        sample = await container.hubs.latest()
        if sample and sample.get("rows"):
            return [AircraftState.from_row(row) for row in sample["rows"]], {
                "source": "hub_sample",
                "data_time": sample["data_time"],
                "radius_nm": sample["radius_nm"],
                "hubs": [h["code"] for h in sample["hubs"] if h.get("aircraft") is not None],
                "attribution": sample.get("attribution"),
            }
    return [], {"source": None, "data_time": None}
