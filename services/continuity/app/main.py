"""BusinessAlive Continuity API."""
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app import db as dbmod
from app.api.v1 import accounts, auth, public, public_ext, workspaces, workspaces_ext
from app.core import errors
from app.core.bodylimit import BodyLimitMiddleware
from app.core.config import get_settings
from app.models.schemas import HealthResponse

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","msg":"%(message)s"}')


_init_lock = None


async def ensure_db() -> None:
    """Initialize the database once. Serverless hosts may not run the ASGI lifespan, so requests call this too."""
    global _init_lock
    import asyncio
    if dbmod.engine is not None:
        return
    if _init_lock is None:
        _init_lock = asyncio.Lock()
    async with _init_lock:
        if dbmod.engine is None:
            settings = get_settings()
            settings.require()
            warm = 0 if os.getenv("SERVERLESS") else int(os.getenv("DB_POOL_SIZE", "10"))
            await dbmod.init_db(settings.database_url, settings.db_schema, warm=warm)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await ensure_db()
    yield
    await dbmod.close_db()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="BusinessAlive Continuity API", version="1.0.0", lifespan=lifespan)
    errors.install(app)
    app.add_middleware(BodyLimitMiddleware, max_bytes=settings.max_body_bytes)  # before any body parsing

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

    @app.middleware("http")
    async def lazy_db(request, call_next):
        await ensure_db()
        return await call_next(request)

    async def embed_cors(request, call_next):
        # The embed snippet runs on the merchant's own site, so the public status endpoint is readable from any
        # origin. No cookies are involved (credentials are never allowed on this path).
        response = await call_next(request)
        p = request.url.path
        if request.method == "GET" and p.startswith("/api/v1/public/") and p.endswith("/status"):
            response.headers["Access-Control-Allow-Origin"] = "*"
            if "access-control-allow-credentials" in response.headers:
                del response.headers["access-control-allow-credentials"]
        return response

    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(public_ext.router, prefix="/api/v1")  # before public: /public/proof/* vs /public/{slug}
    app.include_router(public.router, prefix="/api/v1")
    app.include_router(public_ext.sandbox_router, prefix="/api/v1")
    app.include_router(workspaces.router, prefix="/api/v1")
    app.include_router(workspaces_ext.router, prefix="/api/v1")
    app.include_router(accounts.router, prefix="/api/v1")
    # Added last so it is the outermost layer: CORS headers are present even on 413s and middleware errors.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
        allow_headers=["Content-Type", "Idempotency-Key", "X-CSRF-Token", "X-Requested-With"],
    )
    # Outside CORS: the public status endpoint is readable from any merchant site and never with credentials,
    # so this layer must have the last word on its CORS headers.
    app.add_middleware(BaseHTTPMiddleware, dispatch=embed_cors)
    return app


app = create_app()
