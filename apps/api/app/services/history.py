"""Persistence of collected snapshots for trends, trails and playback."""

from __future__ import annotations

import logging
import time
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, distinct, func, insert, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.db.models import PositionReport, TrafficSnapshotRecord
from app.providers.models import AircraftState, TrafficSnapshot

logger = logging.getLogger("aerotrack.history")
_BATCH = 2000
# Source id of hub samples (statistics-only snapshot records).
SAMPLE_SOURCE = "adsb.lol-hubs"


class HistoryStore:
    def __init__(
        self,
        session_factory: async_sessionmaker,
        *,
        store_positions: bool,
        position_retention_minutes: int,
        snapshot_retention_days: int,
    ) -> None:
        self._sessions = session_factory
        self._store_positions = store_positions
        self._position_retention = position_retention_minutes * 60
        self._snapshot_retention = timedelta(days=snapshot_retention_days)

    async def record(
        self, snapshot: TrafficSnapshot, stats: dict[str, Any], *, positions: bool = True
    ) -> None:
        started = time.perf_counter()
        totals = stats["totals"]
        async with self._sessions() as session, session.begin():
            exists = await session.scalar(
                select(func.count())
                .select_from(TrafficSnapshotRecord)
                .where(TrafficSnapshotRecord.data_time == snapshot.data_time)
                .where(TrafficSnapshotRecord.source == snapshot.source)
            )
            if exists:
                return  # another instance already stored this provider snapshot
            session.add(
                TrafficSnapshotRecord(
                    captured_at=datetime.fromtimestamp(snapshot.fetched_at, UTC),
                    data_time=snapshot.data_time,
                    source=snapshot.source,
                    total=totals["tracked"],
                    airborne=totals["airborne"],
                    on_ground=totals["on_ground"],
                    stats=stats["compact"],
                )
            )
            if self._store_positions and positions:
                rows = [
                    {
                        "data_time": s.time_position or snapshot.data_time,
                        "icao24": s.icao24,
                        "callsign": s.callsign,
                        "latitude": s.latitude,
                        "longitude": s.longitude,
                        "altitude": s.altitude,
                        "velocity": s.velocity,
                        "true_track": s.true_track,
                        "vertical_rate": s.vertical_rate,
                        "on_ground": s.on_ground,
                    }
                    for s in snapshot.states
                    if s.has_position and not s.on_ground
                ]
                for start in range(0, len(rows), _BATCH):
                    await session.execute(insert(PositionReport), rows[start : start + _BATCH])
            await session.execute(
                delete(PositionReport).where(
                    PositionReport.data_time < snapshot.data_time - self._position_retention
                )
            )
            await session.execute(
                delete(TrafficSnapshotRecord).where(
                    TrafficSnapshotRecord.captured_at < datetime.now(UTC) - self._snapshot_retention
                )
            )
        logger.info(
            "snapshot persisted",
            extra={
                "source": snapshot.source,
                "aircraft": totals["tracked"],
                "ms": round((time.perf_counter() - started) * 1000),
            },
        )

    async def record_positions(self, states: list[AircraftState], data_time: int) -> int:
        """Store airborne positions from a partial (regional) update, skipping duplicates."""
        rows = [
            {
                "data_time": s.time_position or data_time,
                "icao24": s.icao24,
                "callsign": s.callsign,
                "latitude": s.latitude,
                "longitude": s.longitude,
                "altitude": s.altitude,
                "velocity": s.velocity,
                "true_track": s.true_track,
                "vertical_rate": s.vertical_rate,
                "on_ground": False,
            }
            for s in states
            if s.has_position and not s.on_ground
        ]
        if not rows:
            return 0
        async with self._sessions() as session, session.begin():
            existing = await session.execute(
                select(PositionReport.icao24, PositionReport.data_time).where(
                    PositionReport.icao24.in_({r["icao24"] for r in rows}),
                    PositionReport.data_time >= min(r["data_time"] for r in rows),
                )
            )
            seen = {(icao, t) for icao, t in existing.all()}
            fresh = [r for r in rows if (r["icao24"], r["data_time"]) not in seen]
            for start in range(0, len(fresh), _BATCH):
                await session.execute(insert(PositionReport), fresh[start : start + _BATCH])
            await session.execute(
                delete(PositionReport).where(
                    PositionReport.data_time < data_time - self._position_retention
                )
            )
        return len(fresh)

    async def trend(self, hours: int, source: str | None = None) -> list[dict[str, Any]]:
        since = datetime.now(UTC) - timedelta(hours=hours)
        query = select(TrafficSnapshotRecord).where(TrafficSnapshotRecord.captured_at >= since)
        if source:
            query = query.where(TrafficSnapshotRecord.source == source)
        async with self._sessions() as session:
            result = await session.execute(query.order_by(TrafficSnapshotRecord.captured_at))
            records = result.scalars().all()
        return [
            {
                "captured_at": _iso(r.captured_at),
                "data_time": r.data_time,
                "source": r.source,
                "total": r.total,
                "airborne": r.airborne,
                "on_ground": r.on_ground,
                "regions": {item["region"]: item["count"] for item in r.stats.get("by_region", [])},
                "avg_altitude_ft": r.stats.get("averages", {}).get("altitude_ft"),
                "avg_speed_kt": r.stats.get("averages", {}).get("speed_kt"),
                "hubs": {h["code"]: h["aircraft"] for h in r.stats.get("hubs", [])} or None,
            }
            for r in records
        ]

    async def track(self, icao24: str) -> list[dict[str, Any]]:
        async with self._sessions() as session:
            result = await session.execute(
                select(PositionReport)
                .where(PositionReport.icao24 == icao24)
                .order_by(PositionReport.data_time)
            )
            points = result.scalars().all()
        deduped: list[dict[str, Any]] = []
        for p in points:
            if deduped and deduped[-1]["time"] == p.data_time:
                continue
            deduped.append(
                {
                    "time": p.data_time,
                    "latitude": p.latitude,
                    "longitude": p.longitude,
                    "altitude": p.altitude,
                    "velocity": p.velocity,
                    "true_track": p.true_track,
                }
            )
        return deduped

    async def timeline(self) -> list[int]:
        """Global snapshot times available for playback (within position retention).

        Hub samples are excluded: they store statistics only, not positions.
        """
        async with self._sessions() as session:
            result = await session.execute(
                select(TrafficSnapshotRecord.data_time)
                .where(
                    TrafficSnapshotRecord.data_time >= int(time.time()) - self._position_retention
                )
                .where(TrafficSnapshotRecord.source != SAMPLE_SOURCE)
                .order_by(TrafficSnapshotRecord.data_time)
            )
            return [int(t) for t in result.scalars().all()]

    async def position_buckets(
        self, bbox: tuple[float, float, float, float], bucket_seconds: int
    ) -> list[int]:
        """Distinct time buckets of recorded positions inside ``bbox`` (bucket end times)."""
        lamin, lomin, lamax, lomax = bbox
        since = int(time.time()) - self._position_retention
        query = (
            select(PositionReport.data_time)
            .where(PositionReport.data_time >= since)
            .where(PositionReport.latitude.between(lamin, lamax))
        )
        if lomin <= lomax:
            query = query.where(PositionReport.longitude.between(lomin, lomax))
        async with self._sessions() as session:
            times = (await session.execute(query.distinct())).scalars().all()
        buckets = {(int(t) // bucket_seconds + 1) * bucket_seconds for t in times}
        return sorted(buckets)

    async def frame(
        self, at: int, bbox: tuple[float, float, float, float], window_seconds: int, limit: int
    ) -> list[dict[str, Any]]:
        """Latest position of each aircraft in ``bbox`` during ``window_seconds`` before ``at``."""
        lamin, lomin, lamax, lomax = bbox
        async with self._sessions() as session:
            query = (
                select(PositionReport)
                .where(PositionReport.data_time <= at)
                .where(PositionReport.data_time > at - window_seconds)
                .where(PositionReport.latitude.between(lamin, lamax))
            )
            if lomin <= lomax:
                query = query.where(PositionReport.longitude.between(lomin, lomax))
            query = query.order_by(PositionReport.data_time.desc()).limit(limit * 3)
            rows = (await session.execute(query)).scalars().all()
        latest: dict[str, PositionReport] = {}
        for row in rows:
            if lomin > lomax and not (row.longitude >= lomin or row.longitude <= lomax):
                continue
            latest.setdefault(row.icao24, row)
        return [
            {
                "icao24": r.icao24,
                "callsign": r.callsign,
                "latitude": r.latitude,
                "longitude": r.longitude,
                "altitude": r.altitude,
                "velocity": r.velocity,
                "true_track": r.true_track,
                "time": r.data_time,
            }
            for r in list(latest.values())[:limit]
        ]

    async def position_count(self) -> int:
        async with self._sessions() as session:
            return int(
                await session.scalar(select(func.count(distinct(PositionReport.data_time)))) or 0
            )


def _iso(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.isoformat()
