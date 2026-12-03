"""Intake durability/idempotency (FR-06/08/09), auth + CSRF (FR-02), tenant/role isolation (FR-03), metrics (FR-15)."""
import asyncio
import uuid

import pytest
from sqlalchemy import func, select

from tests.conftest import booking, login

pytestmark = pytest.mark.integration


async def count_intents(db, workspace_id) -> int:
    from app.models import Intent
    async with db.async_session_maker() as s:
        return (await s.execute(select(func.count()).select_from(Intent).where(Intent.workspace_id == workspace_id))).scalar()


async def test_intake_commits_before_ack_and_receipt_works(db, client_factory, make_tenant):
    t = await make_tenant()
    c = client_factory()
    r = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 202, r.text
    ack = r.json()
    assert ack["status"] == "PENDING" and len(ack["receipt_token"]) >= 32
    assert "booked" not in ack["message"].lower()
    assert await count_intents(db, t.workspace_id) == 1  # durable at the moment the 202 is observed

    rr = await c.post("/api/v1/public/receipt", json={"receipt_token": ack["receipt_token"]})
    assert rr.status_code == 200 and rr.json()["reference"] == ack["reference"]
    assert rr.headers["cache-control"] == "no-store"
    assert "email" not in rr.text and "Asha" not in rr.text  # receipt carries no PII
    bad = await c.post("/api/v1/public/receipt", json={"receipt_token": "v1." + "x" * 43})
    assert bad.status_code == 404


async def test_same_key_replay_and_conflict(db, client_factory, make_tenant):
    t = await make_tenant()
    c = client_factory()
    key = str(uuid.uuid4())
    a = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": key})
    # Whitespace / key-order differences canonicalize to the same payload.
    b = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(name="  Asha Rao "), headers={"Idempotency-Key": key})
    assert a.status_code == b.status_code == 202
    assert a.json()["reference"] == b.json()["reference"]
    assert a.json()["receipt_token"] == b.json()["receipt_token"]
    conflict = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(name="Someone Else"),
                            headers={"Idempotency-Key": key})
    assert conflict.status_code == 409 and conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
    assert await count_intents(db, t.workspace_id) == 1


async def test_concurrent_duplicate_intake_creates_one_record(db, client_factory, make_tenant):
    t = await make_tenant()
    key = str(uuid.uuid4())
    clients = [client_factory() for _ in range(10)]
    rs = await asyncio.gather(*(c.post(f"/api/v1/public/{t.slug}/intents", json=booking(),
                                       headers={"Idempotency-Key": key}) for c in clients))
    assert all(r.status_code == 202 for r in rs), [r.text for r in rs]
    assert len({r.json()["reference"] for r in rs}) == 1
    assert await count_intents(db, t.workspace_id) == 1


async def test_intake_validation(client_factory, make_tenant):
    t = await make_tenant()
    c = client_factory()
    h = {"Idempotency-Key": str(uuid.uuid4())}
    assert (await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(consent=False), headers=h)).status_code == 422
    assert (await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(service="Not a service"), headers=h)).status_code == 422
    assert (await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(extra="x"), headers=h)).status_code == 422
    assert (await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(),
                         headers={"Idempotency-Key": "not-a-uuid"})).status_code == 422
    assert (await c.post("/api/v1/public/does-not-exist/intents", json=booking(), headers=h)).status_code == 404
    r = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(name="x" * 101), headers=h)
    assert r.status_code == 422 and "x" * 101 not in r.text  # validation errors never echo submitted values


async def test_login_session_logout_and_csrf(client_factory, make_tenant):
    t = await make_tenant()
    c = client_factory()
    assert (await c.get("/api/v1/auth/session")).status_code == 401
    bad = await c.post("/api/v1/auth/login", json={"email": t.emails["owner"], "password": "wrong"})
    assert bad.status_code == 401
    csrf = await login(c, t.emails["owner"])
    s = await c.get("/api/v1/auth/session")
    assert s.status_code == 200 and s.json()["role"] == "owner" and s.json()["csrf_token"] == csrf
    path = f"/api/v1/workspaces/{t.workspace_id}/integration"
    assert (await c.patch(path, json={"enabled": False})).status_code == 403  # no CSRF header
    assert (await c.patch(path, json={"enabled": False}, headers={"X-CSRF-Token": "forged"})).status_code == 403
    ok = await c.patch(path, json={"enabled": False}, headers={"X-CSRF-Token": csrf})
    assert ok.status_code == 200 and ok.json()["enabled"] is False
    # Disabled intake refuses honestly instead of pretending to accept.
    r = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 503
    assert (await c.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf})).status_code == 204
    assert (await c.get("/api/v1/auth/session")).status_code == 401


async def test_cross_tenant_isolation(client_factory, make_tenant):
    a, b = await make_tenant(), await make_tenant()
    pub = client_factory()
    r = await pub.post(f"/api/v1/public/{b.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    b_intent = r.json()["reference"]

    c = client_factory()
    csrf = await login(c, a.emails["owner"])
    for path in ("overview", "integration", "intents", "incidents", "audit", f"intents/{b_intent}"):
        resp = await c.get(f"/api/v1/workspaces/{b.workspace_id}/{path}")
        assert resp.status_code == 404, (path, resp.status_code)
    # Tenant A cannot reach tenant B's intent through A's own workspace either.
    assert (await c.get(f"/api/v1/workspaces/{a.workspace_id}/intents/{b_intent}")).status_code == 404
    assert (await c.post(f"/api/v1/workspaces/{b.workspace_id}/intents/{b_intent}/review",
                         json={"reason": "not mine"}, headers={"X-CSRF-Token": csrf})).status_code == 404
    listing = (await c.get(f"/api/v1/workspaces/{a.workspace_id}/intents")).json()
    assert all(i["id"] != b_intent for i in listing["items"])


async def test_role_permissions(client_factory, make_tenant):
    t = await make_tenant()
    pub = client_factory()
    ref = (await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(),
                          headers={"Idempotency-Key": str(uuid.uuid4())})).json()["reference"]
    viewer, operator = client_factory(), client_factory()
    vcsrf = await login(viewer, t.emails["viewer"])
    ocsrf = await login(operator, t.emails["operator"])
    base = f"/api/v1/workspaces/{t.workspace_id}"

    detail = (await viewer.get(f"{base}/intents/{ref}")).json()
    assert detail["payload"] is None  # viewers never see customer details
    assert (await operator.get(f"{base}/intents/{ref}")).json()["payload"]["name"] == "Asha Rao"
    assert (await viewer.patch(f"{base}/integration", json={"enabled": False},
                               headers={"X-CSRF-Token": vcsrf})).status_code == 403
    assert (await operator.patch(f"{base}/integration", json={"enabled": False},
                                 headers={"X-CSRF-Token": ocsrf})).status_code == 403
    assert (await viewer.post(f"{base}/intents/{ref}/review", json={"reason": "nope"},
                              headers={"X-CSRF-Token": vcsrf})).status_code == 403
    assert (await viewer.get(f"{base}/audit")).status_code == 403
    # Operator may act, but only on NEEDS_REVIEW requests.
    r = await operator.post(f"{base}/intents/{ref}/review", json={"reason": "duplicate"}, headers={"X-CSRF-Token": ocsrf})
    assert r.status_code == 409


async def test_overview_metrics_reconcile(client_factory, make_tenant):
    t = await make_tenant()
    pub = client_factory()
    for _ in range(3):
        await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    c = client_factory()
    await login(c, t.emails["viewer"])
    o = (await c.get(f"/api/v1/workspaces/{t.workspace_id}/overview?window=24h")).json()
    assert o["accepted"] == 3 and o["pending"] == 3
    assert o["accepted"] == o["delivered"] + o["reviewed"] + o["pending"] + o["needs_review"]
    assert o["oldest_pending_seconds"] is not None and o["health"] == "UNKNOWN"
    assert (await c.get(f"/api/v1/workspaces/{t.workspace_id}/overview?window=bogus")).status_code == 422


async def test_ready_endpoint(client_factory):
    c = client_factory()
    assert (await c.get("/health/ready")).status_code == 200
