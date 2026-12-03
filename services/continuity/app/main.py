"""BusinessAlive Continuity API."""
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app import db as dbmod
from app.api.v1 import auth, public, workspaces
from app.core import errors
from app.core.config import get_settings
from app.models.schemas import HealthResponse

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","msg":"%(message)s"}')


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    settings.require()
    await dbmod.init_db(settings.database_url, settings.db_schema, warm=int(os.getenv("DB_POOL_SIZE", "10")))
    yield
    await dbmod.close_db()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="BusinessAlive Continuity API", version="1.0.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH"],
        allow_headers=["Content-Type", "Idempotency-Key", "X-CSRF-Token"],
    )
    errors.install(app)

    @app.get("/health/live", response_model=HealthResponse)
    async def live():
        return HealthResponse(status="ok", timestamp=datetime.now(timezone.utc))

    @app.get("/health/ready", response_model=HealthResponse)
    async def ready():
        try:
            async with dbmod.engine.connect() as conn:
                await conn.execute(text("SELECT 1 FROM intents LIMIT 1"))
        except Exception:
            return JSONResponse(status_code=503, content={"status": "not_ready",
                                                          "timestamp": datetime.now(timezone.utc).isoformat()})
        return HealthResponse(status="ready", timestamp=datetime.now(timezone.utc))

    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(public.router, prefix="/api/v1")
    app.include_router(workspaces.router, prefix="/api/v1")
    return app


app = create_app()
