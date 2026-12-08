from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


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
        """Parse comma-separated CORS origins into a clean list."""
        origins = [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]
        return origins or ["http://localhost:5173"]

    @property
    def is_database_configured(self) -> bool:
        """Return True when a non-placeholder DATABASE_URL is configured."""
        url = self.database_url.strip()
        return bool(url) and "user:password@host" not in url


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
