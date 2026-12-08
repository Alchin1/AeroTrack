import pytest

from app.db.models import Base
from app.db.session import secure_tables_sql


def test_secure_tables_sql_covers_every_service_table() -> None:
    names = [table.name for table in Base.metadata.sorted_tables]
    assert {"traffic_snapshots", "position_reports"} <= set(names)
    statement = secure_tables_sql(names)
    for name in names:
        assert f"'{name}'" in statement
    assert "ENABLE ROW LEVEL SECURITY" in statement
    assert "ARRAY['anon', 'authenticated']" in statement
    # asyncpg's driver layer must not see printf-style placeholders.
    assert "%" not in statement


def test_secure_tables_sql_rejects_unexpected_identifiers() -> None:
    with pytest.raises(ValueError):
        secure_tables_sql(["position_reports; drop table x"])
