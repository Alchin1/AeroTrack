from app.core.config import Settings
from app.db.session import prepare_postgres_url


def test_supabase_pooler_url_is_translated_for_asyncpg() -> None:
    url = Settings(
        database_url="postgres://u:p@aws-0.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x",
        _env_file=None,
    ).database_url
    cleaned, connect_args, pooler = prepare_postgres_url(url)
    assert cleaned == "postgresql+asyncpg://u:p@aws-0.pooler.supabase.com:6543/postgres"
    assert connect_args == {"ssl": "require"}
    assert pooler is True


def test_session_mode_url_keeps_unknown_params_and_pooling() -> None:
    cleaned, connect_args, pooler = prepare_postgres_url(
        "postgresql+asyncpg://u:p@db.example.com:5432/app?sslmode=disable&application_name=x"
    )
    assert cleaned.endswith("/app?application_name=x")
    assert connect_args == {}
    assert pooler is False
