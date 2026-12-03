"""Async Alembic environment. Migrations run inside the dedicated schema (settings.db_schema)."""
import asyncio

from alembic import context
from sqlalchemy import text

from app.core.config import get_settings
from app.db import make_engine

config = context.config


def _schema() -> str:
    return config.attributes.get("schema") or get_settings().db_schema


def _url() -> str:
    url = config.attributes.get("database_url") or get_settings().database_url
    if not url:
        raise RuntimeError("DATABASE_URL is not set")
    return url


def do_run_migrations(connection) -> None:
    context.configure(connection=connection, version_table_schema=_schema())
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    schema = _schema()
    engine = make_engine(_url(), schema)
    async with engine.connect() as connection:
        await connection.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema}"'))
        await connection.commit()
        await connection.run_sync(do_run_migrations)
    await engine.dispose()


def run_migrations_online() -> None:
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        loop = None
    if loop and loop.is_running():
        raise RuntimeError("use app.db.migrate.upgrade() from async code")
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    raise RuntimeError("offline migrations are not supported")
run_migrations_online()
