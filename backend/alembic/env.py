import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import create_async_engine

from app.config import get_settings
from app.database import Base, build_async_database_config
import app.models  # noqa: F401  # Ensure ORM models are registered on Base.metadata

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def get_database_url_and_args() -> tuple[str, dict]:
    """Resolve DATABASE_URL from settings or alembic.ini and normalize for asyncpg."""
    settings = get_settings()
    raw_url = settings.database_url or config.get_main_option("sqlalchemy.url") or ""
    return build_async_database_config(raw_url)


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    async_url, _ = get_database_url_and_args()
    context.configure(
        url=async_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    """Execute migrations using a synchronous SQLAlchemy connection."""
    context.configure(connection=connection, target_metadata=target_metadata)

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Create an async engine and run Alembic migrations."""
    async_url, connect_args = get_database_url_and_args()
    connectable = create_async_engine(
        async_url,
        connect_args=connect_args,
        poolclass=pool.NullPool,
    )

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
