import logging
import ssl
from collections.abc import AsyncGenerator
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.config import get_settings

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    """SQLAlchemy declarative base for ORM models."""


def build_async_database_config(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize a PostgreSQL connection URL for SQLAlchemy + asyncpg.

    Converts standard postgres:// or postgresql:// schemes to postgresql+asyncpg://
    and translates libpq SSL query parameters (e.g. sslmode=require from Neon)
    into asyncpg-compatible connect_args.
    """
    cleaned = raw_url.strip()
    if not cleaned:
        raise ValueError("DATABASE_URL must not be empty.")

    if cleaned.startswith("sqlite"):
        raise ValueError("SQLite is not supported; configure a PostgreSQL DATABASE_URL.")

    if cleaned.startswith("postgres://"):
        cleaned = "postgresql+asyncpg://" + cleaned[len("postgres://") :]
    elif cleaned.startswith("postgresql://"):
        cleaned = "postgresql+asyncpg://" + cleaned[len("postgresql://") :]
    elif cleaned.startswith("postgresql+psycopg://"):
        cleaned = "postgresql+asyncpg://" + cleaned[len("postgresql+psycopg://") :]
    elif not cleaned.startswith("postgresql+asyncpg://"):
        raise ValueError("DATABASE_URL must be a PostgreSQL connection string.")

    parsed = urlparse(cleaned)
    query_pairs = parse_qsl(parsed.query, keep_blank_values=True)
    filtered_pairs: list[tuple[str, str]] = []
    require_ssl = False

    for key, value in query_pairs:
        lowered = key.lower()
        if lowered == "sslmode":
            if value.lower() in {"require", "verify-ca", "verify-full"}:
                require_ssl = True
            continue
        if lowered == "ssl":
            if value.lower() in {"require", "true", "1", "verify-ca", "verify-full"}:
                require_ssl = True
            continue
        if lowered == "channel_binding":
            # asyncpg does not support libpq's channel_binding URL argument.
            continue
        filtered_pairs.append((key, value))

    rebuilt_url = urlunparse(parsed._replace(query=urlencode(filtered_pairs)))
    connect_args: dict[str, Any] = {}
    if require_ssl:
        connect_args["ssl"] = ssl.create_default_context()

    return rebuilt_url, connect_args


_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def get_engine() -> AsyncEngine | None:
    """Return the lazily initialized async SQLAlchemy engine, or None if unconfigured."""
    global _engine, _session_factory
    if _engine is not None:
        return _engine

    settings = get_settings()
    if not settings.is_database_configured:
        return None

    async_url, connect_args = build_async_database_config(settings.database_url)
    _engine = create_async_engine(
        async_url,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=5,
        max_overflow=10,
    )
    _session_factory = async_sessionmaker(
        bind=_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession] | None:
    """Return the async session factory, initializing the engine if configured."""
    if _session_factory is None:
        get_engine()
    return _session_factory


async def dispose_engine() -> None:
    """Dispose the database engine on application shutdown."""
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session for FastAPI endpoints."""
    factory = get_session_factory()
    if factory is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is not configured. Set DATABASE_URL in backend/.env.",
        )

    async with factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise


async def check_db_connection() -> tuple[str, str | None]:
    """Check PostgreSQL connectivity for the /health endpoint."""
    engine = get_engine()
    if engine is None:
        return "not_configured", "DATABASE_URL is not configured."

    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return "connected", None
    except Exception as exc:
        logger.warning("Database health check failed (%s).", type(exc).__name__)
        return "error", f"Database connection failed ({type(exc).__name__})."
