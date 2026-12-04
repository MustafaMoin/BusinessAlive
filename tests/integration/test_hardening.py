"""Regression tests for the platform audit (security + correctness findings fixed after ADR-0003)."""
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.conftest import booking, login

pytestmark = pytest.mark.integration


async def test_audit_events_cannot_be_truncated(db, make_tenant):
    await make_tenant()
    async with db.async_session_maker() as s:
        with pytest.raises(DBAPIError):
            await s.execute(text("TRUNCATE audit_events"))
            await s.commit()


async def test_login_is_rate_limited(client_factory, make_tenant, monkeypatch):
    from app.core import ratelimit
    from app.core.config import get_settings
    t = await make_tenant()
    monkeypatch.setattr(get_settings(), "login_rate_per_minute", 3)
    ratelimit.reset()
    c = client_factory()
    codes = [(await c.post("/api/v1/auth/login", json={"email": t.emails["owner"], "password": "wrong-password"})).status_code
             for _ in range(4)]
    assert codes == [401, 401, 401, 429]
    ratelimit.reset()


async def test_oversized_and_malformed_public_bodies(client_factory):
    c = client_factory()
    big = {"report": {"pad": "x" * 70_000}, "signature": "A" * 86}
    assert (await c.post("/api/v1/public/proof/verify", json=big)).status_code == 413
    # Wrong shapes inside the report are a failed verification, not a server error.
    odd = {"report": {"report_id": str(uuid.uuid4()), "signing": "x", "audit_chain": ["y"]}, "signature": "A" * 86}
    r = await c.post("/api/v1/public/proof/verify", json=odd)
    assert r.status_code == 200 and r.json()["signature_valid"] is False


async def test_viewer_does_not_see_alert_email(client_factory, make_tenant):
    t = await make_tenant()
    owner, viewer = client_factory(), client_factory()
    csrf = await login(owner, t.emails["owner"])
    await login(viewer, t.emails["viewer"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    assert (await owner.patch(f"{base}/settings", json={"alert_email": "owner@example.com"},
                              headers={"X-CSRF-Token": csrf})).status_code == 200
    assert (await owner.get(f"{base}/settings")).json()["alert_email"] == "owner@example.com"
    assert (await viewer.get(f"{base}/settings")).json()["alert_email"] is None


async def test_proof_detects_altered_request_and_open_incident(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    op, pub = client_factory(), client_factory()
    csrf = await login(op, t.emails["operator"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    H = {"X-CSRF-Token": csrf}
    for _ in range(3):
        await worker.probe_due()
    r = await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(),
                       headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 202
    for _ in range(4):
        if not await worker.relay_batch():
            break
    rep = (await op.post(f"{base}/proof", json={"window": "24h"}, headers=H)).json()["report"]
    checks = {c["id"]: c["result"] for c in rep["checks"]}
    assert checks["requests_unaltered"] == "pass" and checks["recovery_complete"] == "pass"

    # An open incident means a window report is not "complete", even if this window's requests are done.
    await op.post(f"{base}/demo/fault", json={"mode": "offline"}, headers=H)
    for _ in range(3):
        await worker.probe_due()
    rep = (await op.post(f"{base}/proof", json={"window": "24h"}, headers=H)).json()["report"]
    assert {c["id"]: c["result"] for c in rep["checks"]}["recovery_complete"] == "fail"
    assert rep["verdict"] == "issues_found"

    # A stored payload edited after intake no longer matches its hash.
    async with db.async_session_maker() as s:
        await s.execute(text("UPDATE intents SET payload = jsonb_set(payload, '{name}', '\"Someone else\"') "
                             "WHERE workspace_id = :w"), {"w": t.workspace_id})
        await s.commit()
    rep = (await op.post(f"{base}/proof", json={"window": "24h"}, headers=H)).json()["report"]
    assert {c["id"]: c["result"] for c in rep["checks"]}["requests_unaltered"] == "fail"
    assert rep["requests"]["altered"] == 1


async def test_sandbox_burst_is_capped(client_factory, monkeypatch):
    from app.core import ratelimit
    from app.core.config import get_settings
    monkeypatch.setattr(get_settings(), "sandbox_max_intents", 30)
    ratelimit.reset()
    c = client_factory()
    s = (await c.post("/api/v1/sandbox", headers={"X-Requested-With": "businessalive"})).json()
    base, H = f"/api/v1/workspaces/{s['workspace_id']}", {"X-CSRF-Token": s["csrf_token"]}
    assert (await c.post(f"{base}/demo/burst", json={"count": 25}, headers=H)).status_code == 200
    r = await c.post(f"{base}/demo/burst", json={"count": 10}, headers=H)
    assert r.status_code == 429 and r.json()["error"]["code"] == "SANDBOX_FULL"
    ratelimit.reset()


async def test_audit_api_exposes_only_enumerated_metadata(client_factory, make_tenant):
    t = await make_tenant()
    owner = client_factory()
    csrf = await login(owner, t.emails["owner"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    H = {"X-CSRF-Token": csrf}
    assert (await owner.post(f"{base}/demo/fault", json={"mode": "conflict_next"}, headers=H)).status_code == 200
    assert (await owner.patch(f"{base}/settings", json={"alert_email": "secret-owner@example.com"}, headers=H)).status_code == 200
    items = (await owner.get(f"{base}/audit")).json()["items"]
    fault = next(i for i in items if i["action"] == "demo.fault_set")
    assert fault["metadata"] == {"mode": "conflict_next"}
    assert "secret-owner@example.com" not in str(items)
