from __future__ import annotations

import logging

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from app.db.models import Base

logger = logging.getLogger("aerotrack.db")


def create_engine(database_url: str) -> AsyncEngine:
    connect_args: dict[str, object] = {}
    kwargs: dict[str, object] = {"pool_pre_ping": True}
    if database_url.startswith("postgresql+asyncpg"):
        # Transaction-mode poolers (Supabase, PgBouncer) do not support prepared
        # statement caching across connections.
        connect_args["statement_cache_size"] = 0
        kwargs.update(pool_size=5, max_overflow=5, pool_recycle=1800)
    return create_async_engine(database_url, connect_args=connect_args, **kwargs)


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker:
    return async_sessionmaker(engine, expire_on_commit=False)


async def init_models(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    logger.info("database schema ready", extra={"dialect": engine.dialect.name})


async def check_database(engine: AsyncEngine) -> bool:
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception as exc:
        logger.warning("database check failed", extra={"error": str(exc)})
        return False
