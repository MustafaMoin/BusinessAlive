"""ADR-0004 serverless mode: one worker cycle per scheduler tick gives the same recovery guarantees."""
import importlib.util
import os
import uuid

import httpx
import pytest
from sqlalchemy import text

from tests.conftest import ROOT, booking, login

pytestmark = pytest.mark.integration


async def test_run_once_recovers_an_outage_exactly_once(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    op, pub = client_factory(), client_factory()
    csrf = await login(op, t.emails["operator"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    H = {"X-CSRF-Token": csrf}
    for _ in range(3):
        await worker.run_once(15)
    await op.post(f"{base}/demo/fault", json={"mode": "offline"}, headers=H)
    for _ in range(3):  # three failed checks, one per tick
        await worker.run_once(15)
    refs = []
    for _ in range(3):
        r = await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(),
                           headers={"Idempotency-Key": str(uuid.uuid4())})
        assert r.status_code == 202
        refs.append(r.json()["reference"])
    await op.post(f"{base}/demo/fault", json={"mode": "restore"}, headers=H)
    totals = {"delivered": 0}
    for _ in range(6):
        out = await worker.run_once(15)
        totals["delivered"] += out["delivered"]
    async with db.async_session_maker() as s:
        statuses = (await s.execute(text("SELECT status FROM intents WHERE workspace_id = :w"),
                                    {"w": t.workspace_id})).scalars().all()
        incident = (await s.execute(text("SELECT status FROM incidents WHERE workspace_id = :w"),
                                    {"w": t.workspace_id})).scalar()
    assert sorted(statuses) == ["DELIVERED"] * 3 and totals["delivered"] == 3
    assert incident == "CLOSED"
    assert primary.count(str(t.workspace_id)) == 3  # one primary record per request


async def test_tick_endpoint_requires_secret(db, monkeypatch):
    monkeypatch.setenv("TICK_SECRET", "t" * 32)
    spec = importlib.util.spec_from_file_location("vercel_entry", os.path.join(ROOT, "services", "api", "index.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=mod.app), base_url="http://t") as c:
        assert (await c.post("/internal/tick")).status_code == 401
        assert (await c.post("/internal/tick", headers={"Authorization": "Bearer wrong"})).status_code == 401
        r = await c.post("/internal/tick", headers={"Authorization": "Bearer " + "t" * 32})
        assert r.status_code == 200 and r.json()["ok"] is True
