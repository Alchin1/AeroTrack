"""Application settings loaded from environment variables.

Every variable is prefixed with ``AEROTRACK_`` (for example ``AEROTRACK_REDIS_URL``).
A handful of conventional unprefixed names (``DATABASE_URL``, ``REDIS_URL``) are also
accepted so the service works with hosting providers that inject them automatically.
"""

from __future__ import annotations

import os
from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# OpenSky allots 400 API credits/day to anonymous clients and 4,000 to registered
# ones. A global /states/all request costs 4 credits, so the safe polling intervals
# are 86,400 / (400 / 4) = 864 s and 86,400 / (4000 / 4) = 86.4 s. A small margin is
# added so that occasional manual refreshes never exhaust the daily budget.
ANONYMOUS_REFRESH_SECONDS = 900
AUTHENTICATED_REFRESH_SECONDS = 90


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AEROTRACK_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"
    log_json: bool = True

    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])
    trust_proxy_headers: bool = False

    database_url: str = "sqlite+aiosqlite:///./aerotrack.db"
    redis_url: str | None = None

    # Aviation data providers
    # Disable where OpenSky is unreachable (it blocks cloud-hosting networks), so the
    # server reports the feed as unavailable immediately instead of timing out.
    opensky_enabled: bool = True
    opensky_base_url: str = "https://opensky-network.org/api"
    opensky_token_url: str = (
        "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token"
    )
    opensky_client_id: str | None = None
    opensky_client_secret: SecretStr | None = None
    adsbdb_base_url: str = "https://api.adsbdb.com/v0"
    planespotters_base_url: str = "https://api.planespotters.net/pub"
    aviationweather_base_url: str = "https://aviationweather.gov/api/data"
    # adsb.lol regional live traffic (ODbL). Used for viewport queries; works from
    # hosted backends, unlike OpenSky which blocks cloud-provider networks.
    adsblol_enabled: bool = True
    adsblol_base_url: str = "https://api.adsb.lol"
    adsblol_api_key: SecretStr | None = None
    adsblol_daily_budget: int = Field(default=450, ge=0)
    adsblol_cache_seconds: int = Field(default=60, ge=5)
    # Upstream requests allowed per 20-second window across all instances; the
    # provider also enforces short burst windows besides its daily quota.
    adsblol_burst_limit: int = Field(default=10, ge=1)
    # AirLabs schedules (departures, arrivals, flight status). Optional free key.
    airlabs_base_url: str = "https://airlabs.co/api/v9"
    airlabs_api_key: SecretStr | None = None
    airlabs_monthly_budget: int = Field(default=900, ge=0)
    airlabs_cache_minutes: int = Field(default=60, ge=5)
    # Public display stays off until the provider confirms the plan permits it;
    # the token-protected internal endpoint still works for verification.
    airlabs_public: bool = False
    # Minutes between hub traffic samples (8 regional requests each).
    hub_sample_minutes: int = Field(default=90, ge=15)
    http_timeout_seconds: float = 20.0
    user_agent: str = "AeroTrack/1.0 (+https://github.com/Alchin1/AeroTrack)"

    # Ingestion
    ingest_mode: Literal["background", "on_demand"] = "background"
    refresh_interval_seconds: int | None = Field(default=None, ge=10)
    stale_after_seconds: int | None = Field(default=None, ge=10)
    backoff_base_seconds: float = 15.0
    backoff_max_seconds: float = 900.0
    ingest_token: SecretStr | None = None
    demo_mode: bool = False

    # History
    store_positions: bool = True
    position_retention_minutes: int = Field(default=120, ge=5)
    snapshot_retention_days: int = Field(default=30, ge=1)

    # Rate limiting (per client IP)
    rate_limit_enabled: bool = True
    rate_limit_per_minute: int = Field(default=240, ge=1)

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip().startswith("["):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_database_url(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        if value.startswith("postgres://"):
            value = "postgresql://" + value.removeprefix("postgres://")
        if value.startswith("postgresql://"):
            value = "postgresql+asyncpg://" + value.removeprefix("postgresql://")
        return value

    @property
    def has_opensky_credentials(self) -> bool:
        return bool(self.opensky_client_id and self.opensky_client_secret)

    @property
    def effective_refresh_seconds(self) -> int:
        if self.refresh_interval_seconds:
            return self.refresh_interval_seconds
        if self.demo_mode:
            return 10
        if self.has_opensky_credentials:
            return AUTHENTICATED_REFRESH_SECONDS
        return ANONYMOUS_REFRESH_SECONDS

    @property
    def effective_stale_seconds(self) -> int:
        if self.stale_after_seconds:
            return self.stale_after_seconds
        return int(self.effective_refresh_seconds * 2.5)


def _apply_conventional_env_names() -> None:
    """Map unprefixed variables commonly injected by hosting platforms."""
    for conventional, prefixed in (
        ("DATABASE_URL", "AEROTRACK_DATABASE_URL"),
        ("REDIS_URL", "AEROTRACK_REDIS_URL"),
    ):
        if os.environ.get(conventional) and not os.environ.get(prefixed):
            os.environ[prefixed] = os.environ[conventional]


@lru_cache
def get_settings() -> Settings:
    _apply_conventional_env_names()
    return Settings()
