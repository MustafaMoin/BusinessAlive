"""Failure injection: continuity store down / commit failure (FR-06, NFR-01), stale probes (FR-05), export (FR-19)."""
import csv
import io
import uuid

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from tests.conftest import booking, login

pytestmark = pytest.mark.integration


async def count(db, workspace_id):
    from app.models import Intent
    async with db.async_session_maker() as s:
        return (await s.execute(select(func.count()).select_from(Intent).where(Intent.workspace_id == workspace_id))).scalar()


async def test_continuity_store_unreachable_returns_503(db, client_factory, make_tenant, monkeypatch):
    t = await make_tenant()
    dead = create_async_engine("postgresql+asyncpg://nobody:nothing@127.0.0.1:1/none",
                               connect_args={"timeout": 2})
    monkeypatch.setattr(db, "async_session_maker", async_sessionmaker(dead, class_=AsyncSession))
    monkeypatch.setattr(db, "engine", dead)
    c = client_factory()
    r = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 503, r.text
    body = r.json()["error"]
    assert body["code"] == "STORAGE_UNAVAILABLE" and "No confirmation" in body["message"]
    assert "receipt_token" not in r.text
    await dead.dispose()


async def test_commit_failure_is_not_acknowledged_and_retry_is_safe(db, client_factory, make_tenant, monkeypatch):
    from app.api.v1 import public
    t = await make_tenant()
    c = client_factory()
    key = str(uuid.uuid4())
    real_insert = public.insert_intent
    calls = {"n": 0}

    async def failing_insert(stmt):
        calls["n"] += 1
        raise OperationalError("INSERT", {}, ConnectionResetError("connection lost before commit"))

    monkeypatch.setattr(public, "insert_intent", failing_insert)
    r = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": key})
    monkeypatch.setattr(public, "insert_intent", real_insert)
    assert calls["n"] == 1 and r.status_code == 503
    assert await count(db, t.workspace_id) == 0  # nothing durable, and no 202 was sent

    # Browser retries with the same key: accepted exactly once.
    r2 = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": key})
    r3 = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": key})
    assert r2.status_code == r3.status_code == 202
    assert r2.json()["reference"] == r3.json()["reference"]
    assert await count(db, t.workspace_id) == 1


async def test_committed_but_response_lost_retry_returns_same_request(db, client_factory, make_tenant, monkeypatch):
    """Commit uncertainty (protocol §1.4): the row commits, then the connection drops before the API learns it.
    The client sees 503 (never a false 202), retries with the same key, and gets the original request."""
    from app.api.v1 import public
    t = await make_tenant()
    c = client_factory()
    key = str(uuid.uuid4())
    real_insert = public.insert_intent

    async def commit_then_lose(stmt):
        await real_insert(stmt)
        raise OperationalError("INSERT", {}, ConnectionResetError("connection lost after commit"))

    monkeypatch.setattr(public, "insert_intent", commit_then_lose)
    r = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": key})
    monkeypatch.setattr(public, "insert_intent", real_insert)
    assert r.status_code == 503 and "receipt_token" not in r.text
    assert await count(db, t.workspace_id) == 1  # it did commit

    again = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": key})
    assert again.status_code == 202
    from app.models import Intent
    async with db.async_session_maker() as s:
        only = (await s.execute(select(Intent.id).where(Intent.workspace_id == t.workspace_id))).scalar_one()
    assert again.json()["reference"] == str(only)
    receipt = await c.post("/api/v1/public/receipt", json={"receipt_token": again.json()["receipt_token"]})
    assert receipt.status_code == 200 and receipt.json()["reference"] == str(only)


async def test_stale_probe_resets_to_unknown_and_pauses_relay(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    for _ in range(3):
        await worker.probe_due()
    async with db.async_session_maker() as s:
        assert (await s.execute(text("SELECT health FROM integrations WHERE id = :i"), {"i": t.integration_id})).scalar() == "ONLINE"
        # Simulate the worker having been down for an hour: last probe is stale.
        await s.execute(text("UPDATE integrations SET last_probe_at = now() - interval '1 hour' WHERE id = :i"),
                        {"i": t.integration_id})
        await s.commit()
    pub = client_factory()
    await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    assert await worker.claim() is None  # stale health is not trusted for relay
    await worker.probe_due()
    async with db.async_session_maker() as s:
        assert (await s.execute(text("SELECT health FROM integrations WHERE id = :i"), {"i": t.integration_id})).scalar() == "UNKNOWN"
    assert await worker.relay_batch() == 0
    await worker.probe_due()
    await worker.probe_due()
    assert await worker.relay_batch() == 1  # three fresh successes -> ONLINE -> relay resumes


def test_csv_safe_neutralizes_formulas():
    from app.api.v1.workspaces import csv_safe
    assert csv_safe("=HYPERLINK(\"x\")") == "'=HYPERLINK(\"x\")"
    assert csv_safe("+1") == "'+1" and csv_safe("-1") == "'-1" and csv_safe("@SUM") == "'@SUM"
    assert csv_safe("DELIVERED") == "DELIVERED" and csv_safe(None) == ""


async def test_incident_csv_export(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    from app.models import Incident
    async with db.async_session_maker() as s:
        inc = Incident(workspace_id=t.workspace_id, integration_id=t.integration_id, status="OPEN")
        s.add(inc)
        await s.commit()
    pub = client_factory()
    await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(name="=cmd|' /C calc'!A0"),
                   headers={"Idempotency-Key": str(uuid.uuid4())})
    owner, viewer = client_factory(), client_factory()
    await login(owner, t.emails["owner"])
    await login(viewer, t.emails["viewer"])
    base = f"/api/v1/workspaces/{t.workspace_id}/incidents/{inc.id}/export"
    assert (await viewer.get(base)).status_code == 403
    r = await owner.get(base + "?format=csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "calc" not in r.text and "asha@example.com" not in r.text  # no PII in exports
    rows = list(csv.reader(io.StringIO(r.text)))
    assert rows[2] == ["reference", "kind", "status", "received_at", "acknowledged_at"]
    assert len(rows) == 4 and rows[3][2] == "PENDING"
    assert (await owner.get(base + "?format=xml")).status_code == 422
