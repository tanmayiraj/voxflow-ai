import json
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_CORS_ORIGINS = ["http://localhost:5173"]


def parse_cors_origins(raw_origins: str) -> list[str]:
    """Parse ALLOWED_ORIGINS from either a JSON array string or comma-separated list."""
    cleaned = raw_origins.strip()
    if not cleaned:
        return list(DEFAULT_CORS_ORIGINS)

    candidates: list[str] = []
    if cleaned.startswith("["):
        try:
            parsed = json.loads(cleaned)
            if isinstance(parsed, list):
                candidates = [str(item) for item in parsed]
        except json.JSONDecodeError:
            inner = cleaned.strip("[]")
            candidates = inner.split(",")

    if not candidates:
        candidates = cleaned.split(",")

    origins: list[str] = []
    for item in candidates:
        normalized = item.strip().strip("\"'").rstrip("/")
        if normalized and normalized not in origins:
            origins.append(normalized)

    return origins or list(DEFAULT_CORS_ORIGINS)


class Settings(BaseSettings):
    """Application configuration loaded from environment variables."""

    app_name: str = "VoxFlow AI API"
    app_env: str = "development"
    gemini_api_key: str = ""
    gemini_live_model: str = "gemini-3.5-transcribe-live"
    database_url: str = ""
    allowed_origins: str = "http://localhost:5173"

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins(self) -> list[str]:
        """Parse ALLOWED_ORIGINS into a normalized list of origin strings."""
        return parse_cors_origins(self.allowed_origins)

    @property
    def is_database_configured(self) -> bool:
        """Return True when a non-placeholder DATABASE_URL is configured."""
        url = self.database_url.strip()
        return bool(url) and "user:password@host" not in url


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
