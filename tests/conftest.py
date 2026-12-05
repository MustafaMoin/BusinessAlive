"""Shared test setup.

Integration tests use a throwaway Postgres schema (ba_test_<random>) in DATABASE_URL, migrated with the real
Alembic migration and dropped afterwards, plus a real primary-demo uvicorn process with its own SQLite store.
"""
import asyncio
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from dataclasses import dataclass

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTINUITY = os.path.join(ROOT, "services", "continuity")
WORKER = os.path.join(ROOT, "services", "worker")
PRIMARY = os.path.join(ROOT, "services", "primary-demo")
sys.path.insert(0, CONTINUITY)
sys.path.insert(0, WORKER)


def _env_file_value(path: str, key: str) -> str | None:
    if not os.path.exists(path):
        return None
    for line in open(path, encoding="utf-8"):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip()
    return None


def _free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


DATABASE_URL = os.getenv("TEST_DATABASE_URL") or _env_file_value(os.path.join(CONTINUITY, ".env"), "DATABASE_URL")
SCHEMA = f"ba_test_{secrets.token_hex(4)}"
PRIMARY_PORT = _free_port()
ADAPTER_SECRET = secrets.token_urlsafe(24)
PASSWORD = "correct-horse-test"

# Must be set before any app module reads settings.
os.environ.update({
    "DATABASE_URL": DATABASE_URL or "",
    "DB_SCHEMA": SCHEMA,
    "PRIMARY_ADAPTER_URL": f"http://127.0.0.1:{PRIMARY_PORT}",
    "PRIMARY_ADAPTER_SECRET": ADAPTER_SECRET,
    "SECRET_KEY": secrets.token_urlsafe(32),
    "RECEIPT_HMAC_SECRET": secrets.token_urlsafe(32),
    "INTAKE_RATE_PER_MINUTE": "10000",
    "PROBE_INTERVAL_SECONDS": "0",
    "SANDBOX_PER_IP_PER_HOUR": "1000",
    "LOGIN_RATE_PER_MINUTE": "10000",
    "SIGNUP_PER_IP_PER_HOUR": "10000",  # tests that check the limiter lower it themselves
    "DB_POOL_SIZE": "8",  # leave room for a running dev stack on the same database
    "DB_MAX_OVERFLOW": "6",
    # Remote test DB round-trips are slow; widen staleness so steps within one test stay "fresh".
    "PROBE_STALE_SECONDS": "900",
    "BACKOFF_BASE_SECONDS": "0",
})


def pytest_collection_modifyitems(config, items):
    if not DATABASE_URL:
        skip = pytest.mark.skip(reason="DATABASE_URL not configured (services/continuity/.env or TEST_DATABASE_URL)")
        for item in items:
            if "integration" in item.keywords:
                item.add_marker(skip)


class PrimaryProcess:
    """A real primary-demo server process that tests can stop and start (actual outage, not a mock)."""

    def __init__(self):
        self.db_file = os.path.join(tempfile.mkdtemp(prefix="primary-"), "primary.db")
        self.proc: subprocess.Popen | None = None

    def start(self) -> None:
        env = dict(os.environ, ADAPTER_SECRET=ADAPTER_SECRET, DEMO_MODE="true",
                   PRIMARY_DATABASE_URL=f"sqlite+aiosqlite:///{self.db_file}")
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(PRIMARY_PORT),
             "--log-level", "warning"], cwd=PRIMARY, env=env)
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                socket.create_connection(("127.0.0.1", PRIMARY_PORT), 0.5).close()
                return
            except OSError:
                time.sleep(0.2)
        raise RuntimeError("primary-demo did not start")

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait(10)
        self.proc = None

    def count(self, tenant_key: str) -> int:
        import sqlite3
        con = sqlite3.connect(self.db_file)
        try:
            return con.execute("SELECT count(*) FROM primary_requests WHERE tenant_key = ?", (tenant_key,)).fetchone()[0]
        finally:
            con.close()


@pytest.fixture(scope="session")
async def db():
    from app import db as dbmod
    from app.db.migrate import upgrade
    await asyncio.to_thread(upgrade, DATABASE_URL, SCHEMA)
    await dbmod.init_db(DATABASE_URL, SCHEMA)
    yield dbmod
    from sqlalchemy import text
    async with dbmod.engine.begin() as conn:
        await conn.execute(text(f'DROP SCHEMA IF EXISTS "{SCHEMA}" CASCADE'))
    await dbmod.close_db()


@pytest.fixture(scope="session")
def primary():
    p = PrimaryProcess()
    p.start()
    yield p
    p.stop()


@pytest.fixture(scope="session")
async def app(db):
    from app.main import create_app
    return create_app()


@pytest.fixture
async def client_factory(app):
    import httpx
    clients = []

    def make():
        c = httpx.AsyncClient(transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 50000)),
                              base_url="http://testserver")
        clients.append(c)
        return c

    yield make
    for c in clients:
        await c.aclose()


@dataclass
class Tenant:
    workspace_id: uuid.UUID
    integration_id: uuid.UUID
    slug: str
    emails: dict


@pytest.fixture
async def make_tenant(db):
    from sqlalchemy import text
    from app.core.auth import hash_password
    from app.models import Integration, Membership, User, Workspace
    created: list[Tenant] = []
    pw_hash = hash_password(PASSWORD)

    async def make(demo: bool = True, probe: bool = False) -> Tenant:
        ws_id, integ_id = uuid.uuid4(), uuid.uuid4()
        slug = f"t-{ws_id.hex[:10]}"
        emails = {}
        async with db.async_session_maker() as s:
            s.add(Workspace(id=ws_id, slug=slug, name=f"Tenant {slug}", demo=demo))
            await s.flush()
            for role in ("owner", "operator", "viewer"):
                uid = uuid.uuid4()
                emails[role] = f"{role}-{uid.hex[:8]}@test.example"
                s.add(User(id=uid, email=emails[role], password_hash=pw_hash))
                await s.flush()
                s.add(Membership(workspace_id=ws_id, user_id=uid, role=role))
            s.add(Integration(id=integ_id, workspace_id=ws_id, adapter_key=f"{slug}-primary", secret_ref="env:TEST",
                              enabled=True, health="UNKNOWN"))
            await s.flush()
            if not probe:  # keep the worker from probing tenants that are not part of a relay test
                await s.execute(text("UPDATE integrations SET next_probe_at = 'infinity' WHERE id = :i"), {"i": integ_id})
            await s.commit()
        t = Tenant(ws_id, integ_id, slug, emails)
        created.append(t)
        return t

    yield make
    async with db.async_session_maker() as s:  # park tenants so later tests' workers ignore them
        for t in created:
            await s.execute(text("UPDATE integrations SET enabled = false, next_probe_at = 'infinity' WHERE id = :i"),
                            {"i": t.integration_id})
        await s.commit()


async def login(client, email: str) -> str:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()["csrf_token"]


def booking(name: str = "Asha Rao", **over) -> dict:
    from app.models.schemas import NOTICE_VERSION
    body = {"kind": "booking", "name": name, "email": "asha@example.com", "consent": True,
            "notice_version": NOTICE_VERSION, "service": "UX design workshop",
            "preferred_date": (__import__("datetime").date.today() + __import__("datetime").timedelta(days=10)).isoformat()}
    body.update(over)
    return body


@pytest.fixture
async def worker(db):
    from sqlalchemy.ext.asyncio import async_sessionmaker
    import worker as worker_mod
    return worker_mod.Worker(async_sessionmaker(db.engine, expire_on_commit=False))
