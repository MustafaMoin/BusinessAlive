"""Primary demo merchant: an isolated system with its own store and an idempotent adapter.

Store: PRIMARY_DATABASE_URL (default: local SQLite file). Never the continuity database.
Demo fault controls exist only when DEMO_MODE=true and require the adapter bearer secret.
"""
import asyncio
import hmac
import logging
import os
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import (JSON, Boolean, Column, DateTime, MetaData, Table, Text, Uuid, UniqueConstraint,
                        func, select)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from app.canonical import payload_hash

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("primary-demo")

DATABASE_URL = os.getenv("PRIMARY_DATABASE_URL", "sqlite+aiosqlite:///./primary_demo.db")
ADAPTER_SECRET = os.getenv("ADAPTER_SECRET", "")
DEMO_MODE = os.getenv("DEMO_MODE", "true").lower() == "true"
# Comma-separated tenant keys this adapter accepts. Empty = accept any authenticated tenant (demo only).
ALLOWED_TENANTS = {t.strip() for t in os.getenv("ALLOWED_TENANT_KEYS", "").split(",") if t.strip()}

metadata = MetaData()
primary_requests = Table(
    "primary_requests", metadata,
    Column("id", Uuid, primary_key=True),
    Column("tenant_key", Text, nullable=False),
    Column("external_intent_id", Uuid, nullable=False),
    Column("kind", Text, nullable=False),
    Column("payload", JSON, nullable=False),
    Column("payload_hash", Text, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
    UniqueConstraint("tenant_key", "external_intent_id", name="uq_tenant_external"),
)
demo_faults = Table(
    "demo_faults", metadata,
    Column("tenant_key", Text, primary_key=True),
    Column("offline", Boolean, nullable=False, default=False),
    Column("drop_next_response", Boolean, nullable=False, default=False),
    Column("conflict_next", Boolean, nullable=False, default=False),
    Column("slow_next", Boolean, nullable=False, default=False),
)

engine: Optional[AsyncEngine] = None


_init_lock: Optional[asyncio.Lock] = None


def _db_url(url: str) -> str:
    """Hosted Postgres URLs (e.g. Supabase) use postgresql://; this service uses the asyncpg driver."""
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+asyncpg://" + url[len(prefix):]
    return url


async def ensure_engine() -> None:
    """Create the store once. Serverless hosts may skip the ASGI lifespan, so requests call this as well."""
    global engine, _init_lock
    if engine is not None:
        return
    if _init_lock is None:
        _init_lock = asyncio.Lock()
    async with _init_lock:
        if engine is not None:
            return
        if not ADAPTER_SECRET:
            raise RuntimeError("ADAPTER_SECRET must be set")
        url = _db_url(DATABASE_URL)
        # Optional dedicated Postgres schema (e.g. when the demo primary shares a hosted instance); never "ba".
        schema = os.getenv("PRIMARY_DB_SCHEMA", "")
        if schema and not (schema.replace("_", "").isalnum() and schema.islower() and schema != "ba"):
            raise RuntimeError("PRIMARY_DB_SCHEMA must be a lowercase identifier other than 'ba'")
        kwargs = {} if url.startswith("sqlite") else {"pool_pre_ping": True, "pool_recycle": 120,
                                                      "pool_size": int(os.getenv("DB_POOL_SIZE", "5"))}
        if schema and not url.startswith("sqlite"):
            kwargs["connect_args"] = {"server_settings": {"search_path": schema}}
        eng = create_async_engine(url, **kwargs)
        if schema and not url.startswith("sqlite"):
            async with eng.begin() as conn:
                await conn.exec_driver_sql(f'CREATE SCHEMA IF NOT EXISTS "{schema}"')
        async with eng.begin() as conn:
            await conn.run_sync(metadata.create_all)
        try:  # stores created before slow_next existed
            async with eng.begin() as conn:
                await conn.exec_driver_sql("ALTER TABLE demo_faults ADD COLUMN slow_next BOOLEAN NOT NULL DEFAULT false")
        except Exception:
            pass
        engine = eng


@asynccontextmanager
async def lifespan(app: FastAPI):
    await ensure_engine()
    yield
    if engine is not None:
        await engine.dispose()


app = FastAPI(title="Primary Demo Merchant", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def _lazy_engine(request, call_next):
    await ensure_engine()
    return await call_next(request)


def authorize(authorization: Optional[str] = Header(default=None)) -> None:
    expected = f"Bearer {ADAPTER_SECRET}"
    if not authorization or not hmac.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(401, detail={"code": "UNAUTHORIZED", "message": "invalid adapter credential"})


def check_tenant(tenant_key: str) -> None:
    if ALLOWED_TENANTS and tenant_key not in ALLOWED_TENANTS:
        raise HTTPException(403, detail={"code": "TENANT_NOT_ALLOWED", "message": "tenant not served here"})


async def _faults(conn, tenant_key: str) -> dict:
    row = (await conn.execute(select(demo_faults).where(demo_faults.c.tenant_key == tenant_key))).mappings().first()
    return dict(row) if row else {"tenant_key": tenant_key, "offline": False, "drop_next_response": False,
                                  "conflict_next": False, "slow_next": False}


async def _consume_flag(conn, tenant_key: str, flag: str) -> bool:
    """Atomically clear a one-shot fault flag; True only for the single request that consumed it."""
    col = demo_faults.c[flag]
    res = await conn.execute(demo_faults.update()
                             .where((demo_faults.c.tenant_key == tenant_key) & col.is_(True))
                             .values({flag: False}))
    return res.rowcount == 1


async def _set_faults(conn, tenant_key: str, **values) -> None:
    current = await _faults(conn, tenant_key)
    current.update(values)
    await conn.execute(demo_faults.delete().where(demo_faults.c.tenant_key == tenant_key))
    await conn.execute(demo_faults.insert().values(**current))


@app.get("/internal/v1/health")
async def health(tenant_key: Optional[str] = None):
    """Health as seen by one tenant's integration. Demo faults are tenant-scoped (contracts/primary.sql),
    so one demo tenant's simulated outage never affects another tenant."""
    async with engine.connect() as conn:
        q = select(func.count()).select_from(demo_faults).where(demo_faults.c.offline.is_(True))
        if tenant_key is not None:
            q = q.where(demo_faults.c.tenant_key == tenant_key)
        offline = (await conn.execute(q)).scalar() if tenant_key is not None else 0
    if offline:
        raise HTTPException(503, detail={"code": "OFFLINE", "message": "primary unavailable (demo fault)"})
    return {"status": "ok", "time": datetime.now(timezone.utc).isoformat()}


class PrimaryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tenant_key: str = Field(min_length=1, max_length=100)
    integration_id: uuid.UUID
    external_intent_id: uuid.UUID
    payload_hash: str = Field(pattern=r"^[a-f0-9]{64}$")
    payload: dict


@app.post("/internal/v1/intents", dependencies=[Depends(authorize)])
async def receive_intent(body: PrimaryInput):
    check_tenant(body.tenant_key)
    try:
        recomputed = payload_hash(body.payload, str(body.integration_id))
    except ValueError:
        raise HTTPException(422, detail={"code": "BAD_PAYLOAD", "message": "payload not canonical"})
    if recomputed != body.payload_hash:
        raise HTTPException(422, detail={"code": "HASH_MISMATCH", "message": "payload hash does not match"})
    kind = body.payload.get("kind")
    if kind not in ("booking", "inquiry", "order"):
        raise HTTPException(422, detail={"code": "BAD_KIND", "message": "unsupported kind"})

    async with engine.begin() as conn:
        faults = await _faults(conn, body.tenant_key)
        if faults["offline"]:
            raise HTTPException(503, detail={"code": "OFFLINE", "message": "primary unavailable (demo fault)"})
        conflict = await _consume_flag(conn, body.tenant_key, "conflict_next")
        slow = False if conflict else await _consume_flag(conn, body.tenant_key, "slow_next")
    if slow:
        # Simulated slow primary: longer than the worker's 8 s timeout. The record still commits below,
        # so the worker's retry with the same intent ID must be recognised as a duplicate.
        await asyncio.sleep(10)
    if conflict:
        raise HTTPException(409, detail={"code": "CONFLICT", "message": "simulated business conflict (demo)"})

    new_id = uuid.uuid4()
    created = False
    try:
        async with engine.begin() as conn:  # one transaction: insert unique (tenant, external id) + hash
            await conn.execute(primary_requests.insert().values(
                id=new_id, tenant_key=body.tenant_key, external_intent_id=body.external_intent_id, kind=kind,
                payload=body.payload, payload_hash=body.payload_hash, created_at=datetime.now(timezone.utc)))
        created = True
    except IntegrityError:
        pass

    async with engine.begin() as conn:
        row = (await conn.execute(select(primary_requests.c.id, primary_requests.c.payload_hash).where(
            (primary_requests.c.tenant_key == body.tenant_key)
            & (primary_requests.c.external_intent_id == body.external_intent_id)))).first()
        if row.payload_hash != body.payload_hash:
            raise HTTPException(409, detail={"code": "PAYLOAD_MISMATCH", "message": "same ID, different payload"})
        drop = created and await _consume_flag(conn, body.tenant_key, "drop_next_response")
    if drop:
        # Record is committed; the caller never learns it (simulated lost response).
        log.info("demo fault: dropped response after commit for %s", body.external_intent_id)
        raise HTTPException(500, detail={"code": "RESPONSE_DROPPED", "message": "simulated lost response"})
    return {"external_intent_id": str(body.external_intent_id), "primary_id": str(row.id),
            "payload_hash": body.payload_hash, "duplicate": not created}


# --- Demo-only controls --------------------------------------------------------------------
class FaultIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["offline", "restore", "drop_next_response", "conflict_next", "slow_next"]


def _demo_guard() -> None:
    if not DEMO_MODE:
        raise HTTPException(404, detail={"code": "NOT_FOUND", "message": "not found"})


def _mode(f: dict) -> str:
    if f["offline"]:
        return "offline"
    if f["drop_next_response"]:
        return "drop_next_response"
    if f["conflict_next"]:
        return "conflict_next"
    if f.get("slow_next"):
        return "slow_next"
    return "normal"


@app.get("/internal/v1/demo/{tenant_key}", dependencies=[Depends(authorize), Depends(_demo_guard)])
async def demo_state(tenant_key: str):
    check_tenant(tenant_key)
    async with engine.connect() as conn:
        f = await _faults(conn, tenant_key)
        count = (await conn.execute(select(func.count()).select_from(primary_requests)
                                    .where(primary_requests.c.tenant_key == tenant_key))).scalar()
        recent = (await conn.execute(select(primary_requests.c.id, primary_requests.c.external_intent_id,
                                            primary_requests.c.kind, primary_requests.c.created_at)
                                     .where(primary_requests.c.tenant_key == tenant_key)
                                     .order_by(primary_requests.c.created_at.desc()).limit(20))).all()
    return {"offline": f["offline"], "mode": _mode(f), "primary_count": count,
            "records": [{"primary_id": str(r.id), "external_intent_id": str(r.external_intent_id),
                         "kind": r.kind, "created_at": r.created_at.isoformat()} for r in recent]}


@app.post("/internal/v1/demo/{tenant_key}/fault", dependencies=[Depends(authorize), Depends(_demo_guard)])
async def demo_fault(tenant_key: str, body: FaultIn):
    check_tenant(tenant_key)
    async with engine.begin() as conn:
        if body.mode == "restore":
            await _set_faults(conn, tenant_key, offline=False, drop_next_response=False, conflict_next=False,
                              slow_next=False)
        elif body.mode == "offline":
            await _set_faults(conn, tenant_key, offline=True)
        else:
            await _set_faults(conn, tenant_key, **{body.mode: True})
    return await demo_state(tenant_key)


class VerifyItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    external_intent_id: uuid.UUID
    payload_hash: str = Field(pattern=r"^[a-f0-9]{64}$")


class VerifyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[VerifyItem] = Field(max_length=10000)


@app.post("/internal/v1/demo/{tenant_key}/verify", dependencies=[Depends(authorize), Depends(_demo_guard)])
async def demo_verify(tenant_key: str, body: VerifyIn):
    """Proof support: for these intents, how many exist here, duplicates, and stored-hash mismatches."""
    check_tenant(tenant_key)
    expected = {i.external_intent_id: i.payload_hash for i in body.items}
    if not expected:
        return {"found": 0, "duplicates": 0, "hash_mismatches": 0}
    found: dict[uuid.UUID, list[str]] = {}
    ids = list(expected)
    async with engine.connect() as conn:
        for i in range(0, len(ids), 500):
            rows = (await conn.execute(select(primary_requests.c.external_intent_id, primary_requests.c.payload_hash)
                                       .where((primary_requests.c.tenant_key == tenant_key)
                                              & (primary_requests.c.external_intent_id.in_(ids[i:i + 500]))))).all()
            for r in rows:
                found.setdefault(r.external_intent_id, []).append(r.payload_hash)
    return {"found": len(found),
            "duplicates": sum(len(v) - 1 for v in found.values()),
            "hash_mismatches": sum(1 for k, v in found.items() if any(h != expected[k] for h in v))}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8081")))
