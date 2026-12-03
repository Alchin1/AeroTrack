"""Database models for collected traffic history.

User-owned data (saved aircraft, collections, preferences) lives in Supabase and is
protected by row-level security; see ``supabase/migrations``. This service only
stores data it collects itself.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, Float, Index, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class TrafficSnapshotRecord(Base):
    """Aggregate statistics for one ingested global snapshot."""

    __tablename__ = "traffic_snapshots"

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    data_time: Mapped[int] = mapped_column(BigInteger)
    source: Mapped[str] = mapped_column(String(32))
    total: Mapped[int] = mapped_column(Integer)
    airborne: Mapped[int] = mapped_column(Integer)
    on_ground: Mapped[int] = mapped_column(Integer)
    stats: Mapped[dict] = mapped_column(JSON)


class PositionReport(Base):
    """Airborne aircraft position captured from a snapshot (short retention)."""

    __tablename__ = "position_reports"
    __table_args__ = (
        Index("ix_position_reports_icao24_time", "icao24", "data_time"),
        Index("ix_position_reports_time", "data_time"),
    )

    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True)
    data_time: Mapped[int] = mapped_column(BigInteger)
    icao24: Mapped[str] = mapped_column(String(6))
    callsign: Mapped[str | None] = mapped_column(String(8))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    altitude: Mapped[float | None] = mapped_column(Float)
    velocity: Mapped[float | None] = mapped_column(Float)
    true_track: Mapped[float | None] = mapped_column(Float)
    vertical_rate: Mapped[float | None] = mapped_column(Float)
    on_ground: Mapped[bool] = mapped_column(Boolean, default=False)
