from __future__ import annotations

import logging
import re
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.db.models import Base

logger = logging.getLogger("aerotrack.db")


# libpq-style parameters that asyncpg does not accept as connection keywords.
_LIBPQ_PARAMS = {"sslmode", "supa", "pgbouncer", "sslrootcert", "options"}


def prepare_postgres_url(database_url: str) -> tuple[str, dict[str, object], bool]:
    """Translate a hosted PostgreSQL URL for asyncpg.

    Returns the cleaned URL, extra connect arguments and whether the URL points at
    a transaction-mode pooler (PgBouncer/Supavisor on port 6543 or ``pgbouncer=true``).
    """
    parts = urlsplit(database_url)
    query = parse_qs(parts.query, keep_blank_values=True)
    connect_args: dict[str, object] = {}
    sslmode = (query.get("sslmode") or [""])[0]
    if sslmode and sslmode not in ("disable", "allow"):
        connect_args["ssl"] = "require"
    transaction_pooler = parts.port == 6543 or (query.get("pgbouncer") or [""])[0] == "true"
    kept = {k: v for k, v in query.items() if k not in _LIBPQ_PARAMS}
    cleaned = urlunsplit(parts._replace(query=urlencode(kept, doseq=True)))
    return cleaned, connect_args, transaction_pooler


def create_engine(database_url: str) -> AsyncEngine:
    connect_args: dict[str, object] = {}
    kwargs: dict[str, object] = {"pool_pre_ping": True}
    if database_url.startswith("postgresql+asyncpg"):
        database_url, extra, transaction_pooler = prepare_postgres_url(database_url)
        connect_args.update(extra)
        # Poolers (Supabase, PgBouncer) cannot reuse prepared statements across
        # server connections, so disable caching and use unique statement names.
        connect_args["statement_cache_size"] = 0
        connect_args["prepared_statement_name_func"] = lambda: f"__asyncpg_{uuid4().hex}__"
        if transaction_pooler:
            # The pooler does the pooling; short-lived serverless instances should not.
            kwargs["poolclass"] = NullPool
        else:
            kwargs.update(pool_size=5, max_overflow=5, pool_recycle=1800)
    return create_async_engine(database_url, connect_args=connect_args, **kwargs)


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker:
    return async_sessionmaker(engine, expire_on_commit=False)


async def init_models(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    if engine.dialect.name == "postgresql":
        await secure_tables(engine)
    logger.info("database schema ready", extra={"dialect": engine.dialect.name})


# Roles that Supabase exposes through its auto-generated Data API (PostgREST).
_API_ROLES = ("anon", "authenticated")
_IDENTIFIER = re.compile(r"^[a-z_][a-z0-9_]*$")

_SECURE_TABLES_TEMPLATE = """
DO $$
DECLARE
  t text;
  r text;
  seq text;
BEGIN
  FOREACH t IN ARRAY ARRAY[{tables}]::text[] LOOP
    CONTINUE WHEN to_regclass(quote_ident(t)) IS NULL;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(quote_ident(t))) THEN
      EXECUTE 'ALTER TABLE ' || quote_ident(t) || ' ENABLE ROW LEVEL SECURITY';
    END IF;
    FOREACH r IN ARRAY ARRAY[{roles}]::text[] LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
      IF has_table_privilege(r, quote_ident(t),
          'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        EXECUTE 'REVOKE ALL ON TABLE ' || quote_ident(t) || ' FROM ' || quote_ident(r);
      END IF;
      FOR seq IN
        SELECT s.oid::regclass::text FROM pg_depend d
        JOIN pg_class s ON s.oid = d.objid AND s.relkind = 'S'
        WHERE d.refobjid = to_regclass(quote_ident(t)) AND d.deptype IN ('a', 'i')
      LOOP
        IF has_sequence_privilege(r, seq, 'USAGE, SELECT, UPDATE') THEN
          EXECUTE 'REVOKE ALL ON SEQUENCE ' || seq || ' FROM ' || quote_ident(r);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END
$$
"""


def secure_tables_sql(table_names: list[str]) -> str:
    """Build an idempotent statement that hides service tables from the Data API.

    The service connects as the table owner, which bypasses row-level security, so
    enabling RLS without policies changes nothing for it while denying every row to
    Supabase's public ``anon`` and ``authenticated`` roles. Privileges those roles get
    from Supabase's default privileges are revoked as a second layer. Statements run
    only when something needs changing, so routine startups take no table locks.
    """
    for name in table_names:
        if not _IDENTIFIER.match(name):
            raise ValueError(f"unexpected table name: {name!r}")
    return _SECURE_TABLES_TEMPLATE.format(
        tables=", ".join(f"'{name}'" for name in table_names),
        roles=", ".join(f"'{role}'" for role in _API_ROLES),
    )


async def secure_tables(engine: AsyncEngine) -> None:
    """Keep the service's own tables private on Supabase (and other PostgreSQL hosts).

    A failure is logged rather than raised so the API keeps serving on a host whose
    role cannot alter tables; the Supabase migration applies the same protection.
    """
    statement = secure_tables_sql([table.name for table in Base.metadata.sorted_tables])
    try:
        async with engine.begin() as conn:
            await conn.exec_driver_sql(statement)
    except Exception as exc:
        logger.error("could not restrict public access to tables", extra={"error": str(exc)})


async def check_database(engine: AsyncEngine) -> bool:
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return True
    except Exception as exc:
        logger.warning("database check failed", extra={"error": str(exc)})
        return False
