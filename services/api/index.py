"""Vercel entrypoint (ADR-0004): the continuity API plus POST /internal/tick, which runs one worker cycle.

A scheduler (the Cloudflare cron in cloudflare/worker.js) calls the tick every minute with TICK_SECRET.
Locally and in Docker the long-running worker process is used instead; this file is not involved there.
"""
import hmac
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
for sub in ("continuity", "worker"):
    path = os.path.abspath(os.path.join(HERE, "..", sub))
    if path not in sys.path:
        sys.path.insert(0, path)

from fastapi import Header  # noqa: E402
from sqlalchemy.ext.asyncio import async_sessionmaker  # noqa: E402

from app import db as dbmod  # noqa: E402
from app.core.errors import ApiError  # noqa: E402
from app.main import create_app, ensure_db  # noqa: E402

app = create_app()


@app.post("/internal/tick", include_in_schema=False)
async def tick(authorization: str = Header(default="")):
    secret = os.getenv("TICK_SECRET", "")
    # Compare bytes: compare_digest raises TypeError on non-ASCII str input.
    if len(secret) < 24 or not hmac.compare_digest(authorization.encode(), f"Bearer {secret}".encode()):
        raise ApiError(401, "UNAUTHORIZED", "Invalid tick credential")
    await ensure_db()
    import worker as worker_mod  # imported lazily: only the tick needs it
    w = worker_mod.Worker(async_sessionmaker(dbmod.engine, expire_on_commit=False))
    return {"ok": True, **(await w.run_once(float(os.getenv("TICK_BUDGET_SECONDS", "40"))))}
