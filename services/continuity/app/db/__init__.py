"""Database engine/session management for the continuity store."""
import os
import re
from typing import AsyncIterator, Optional

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import normalize_db_url


class Base(DeclarativeBase):
    pass


engine: Optional[AsyncEngine] = None
async_session_maker: Optional[async_sessionmaker[AsyncSession]] = None

_SCHEMA_RE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")


def make_engine(database_url: str, schema: str, pre_ping: bool = False,
                pool_size: Optional[int] = None) -> AsyncEngine:
    """pre_ping would cost one extra round trip per checkout (~300 ms to a remote DB). Off by default:
    connections are recycled every 120 s; a dead pooled connection surfaces as a safe 503 that the
    client retries with the same idempotency key (intake) or the next worker cycle retries."""
    if not _SCHEMA_RE.match(schema):
        raise ValueError("invalid schema name")
    return create_async_engine(
        normalize_db_url(database_url),
        pool_pre_ping=pre_ping,
        pool_recycle=120,
        # Steady pool sized to load: overflow connections are closed on return, and re-opening one costs
        # ~1.5 s to a remote DB. Keep (API + worker + tools) under the server's connection limit
        # (Supabase free tier: ~60). Override with DB_POOL_SIZE.
        pool_size=pool_size or int(os.getenv("DB_POOL_SIZE", "10")),
        max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "4")),
        pool_timeout=10,
        connect_args={"server_settings": {"search_path": schema}, "command_timeout": 10},
    )


async def init_db(database_url: str, schema: str, warm: int = 0) -> None:
    global engine, async_session_maker
    engine = make_engine(database_url, schema)
    async_session_maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    if warm:
        await warm_pool(warm)


async def warm_pool(n: int) -> None:
    """Open n pooled connections up front so the first requests do not pay TLS + auth setup (~1.5 s remote)."""
    import asyncio
    from sqlalchemy import text

    async def one():
        async with engine.connect() as c:
            await c.execute(text("SELECT 1"))
            await asyncio.sleep(0.2)  # hold briefly so the pool opens n distinct connections

    try:
        await asyncio.gather(*(one() for _ in range(n)))
    except Exception:
        pass  # readiness endpoint reports DB problems; warming is best effort


async def close_db() -> None:
    global engine
    if engine is not None:
        await engine.dispose()
        engine = None


async def get_db() -> AsyncIterator[AsyncSession]:
    if async_session_maker is None:
        raise RuntimeError("database not initialized")
    async with async_session_maker() as session:
        yield session
