"""ADR-0003 features: tamper-evident audit chain, signed proof reports, judge sandbox, chaos lab (worker crash,
slow primary, burst), impact settings, embed status, alert outbox, time machine, outage inbox."""
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from tests.conftest import booking, login

pytestmark = pytest.mark.integration


async def submit(client, slug, **over) -> str:
    r = await client.post(f"/api/v1/public/{slug}/intents", json=booking(**over),
                          headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 202, r.text
    return r.json()["reference"]


async def health(db, integration_id):
    async with db.async_session_maker() as s:
        return (await s.execute(text("SELECT health FROM integrations WHERE id = :i"), {"i": integration_id})).scalar()


async def status_of(db, ref):
    async with db.async_session_maker() as s:
        return (await s.execute(text("SELECT status FROM intents WHERE id = :i"), {"i": ref})).scalar()


async def drain(worker, n=8):
    for _ in range(n):
        await worker.reclaim_expired()
        await worker.probe_due()
        if not await worker.relay_batch():
            break


async def test_audit_chain_is_append_only_and_detects_tampering(db, client_factory, make_tenant):
    t = await make_tenant()
    owner = client_factory()
    csrf = await login(owner, t.emails["owner"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    for v in (1000, 2000, 3000):
        assert (await owner.patch(f"{base}/settings", json={"avg_request_value_cents": v},
                                  headers={"X-CSRF-Token": csrf})).status_code == 200
    chain = (await owner.get(f"{base}/audit/verify")).json()
    assert chain["events"] == 3 and chain["head_seq"] == 3 and chain["intact"] is True

    async with db.async_session_maker() as s:  # the app (and anyone with app credentials) cannot edit history
        with pytest.raises(DBAPIError):
            await s.execute(text("UPDATE audit_events SET action = 'x' WHERE workspace_id = :w"), {"w": t.workspace_id})
            await s.commit()
        await s.rollback()
        # A privileged attacker who disables the guard and rewrites a row is still detected.
        await s.execute(text("ALTER TABLE audit_events DISABLE TRIGGER audit_no_update"))
        await s.execute(text("""UPDATE audit_events SET metadata = '{"avg_request_value_cents": 1}'::jsonb
                                WHERE workspace_id = :w AND seq = 2"""), {"w": t.workspace_id})
        await s.execute(text("ALTER TABLE audit_events ENABLE TRIGGER audit_no_update"))
        await s.commit()
    chain = (await owner.get(f"{base}/audit/verify")).json()
    assert chain["intact"] is False and chain["problems"]["hash_mismatch"] == 1


async def test_signed_proof_report_for_real_outage(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    pub, op = client_factory(), client_factory()
    csrf = await login(op, t.emails["operator"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    for _ in range(3):
        await worker.probe_due()
    await op.post(f"{base}/demo/fault", json={"mode": "offline"}, headers={"X-CSRF-Token": csrf})
    for _ in range(3):
        await worker.probe_due()
    assert await health(db, t.integration_id) == "OFFLINE"
    refs = [await submit(pub, t.slug, name=f"Proof {i}") for i in range(4)]
    await op.post(f"{base}/demo/fault", json={"mode": "restore"}, headers={"X-CSRF-Token": csrf})
    # Make recovery harder: the first replayed delivery commits in the primary but its response is lost.
    await op.post(f"{base}/demo/fault", json={"mode": "drop_next_response"}, headers={"X-CSRF-Token": csrf})
    for _ in range(3):
        await worker.probe_due()
    await drain(worker)
    await worker.reconcile_incidents()
    assert all([await status_of(db, r) == "DELIVERED" for r in refs])
    inc = (await op.get(f"{base}/incidents")).json()["items"][0]
    assert inc["status"] == "CLOSED"

    p = await op.post(f"{base}/proof", json={"incident_id": inc["id"]}, headers={"X-CSRF-Token": csrf})
    assert p.status_code == 201, p.text
    out = p.json()
    rep = out["report"]
    assert rep["requests"]["accepted"] == 4 and rep["requests"]["delivered"] == 4 and rep["requests"]["unaccounted"] == 0
    assert rep["primary"]["verified_by"] == "adapter" and rep["primary"]["records_found"] == 4
    assert rep["primary"]["duplicate_records"] == 0 and rep["primary"]["payload_hash_mismatches"] == 0
    assert rep["recovery"]["outage_observed_seconds"] is not None and rep["audit_chain"]["intact"] is True
    assert rep["verdict"] == "verified", rep["checks"]
    assert "asha@example.com" not in p.text and "Proof 1" not in p.text  # no PII in reports

    pubc = client_factory()
    v = (await pubc.post("/api/v1/public/proof/verify", json={"report": rep, "signature": out["signature"]})).json()
    assert v["signature_valid"] and v["report_on_record"] and v["chain_head_on_record"] and v["verdict"] == "verified"
    forged = dict(rep, requests=dict(rep["requests"], accepted=999))
    v2 = (await pubc.post("/api/v1/public/proof/verify", json={"report": forged, "signature": out["signature"]})).json()
    assert v2["signature_valid"] is False
    share = await pubc.get(f"/api/v1/public/proof/{out['id']}")
    assert share.status_code == 200 and share.json()["signature"] == out["signature"]
    key = (await pubc.get("/api/v1/public/proof/key")).json()
    from app import proof as proofmod
    assert proofmod.verify_signature(rep, out["signature"], key["public_key"])  # offline verification
    assert len((await op.get(f"{base}/proof")).json()) == 1


async def test_sandbox_is_isolated_and_expires(db, primary, worker, client_factory, make_tenant):
    other = await make_tenant(probe=True)
    c = client_factory()
    assert (await c.post("/api/v1/sandbox")).status_code == 403  # login-CSRF guard: header required
    r = await c.post("/api/v1/sandbox", headers={"X-Requested-With": "businessalive"})
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["sandbox"] and s["demo"] and s["role"] == "owner" and s["workspace_slug"].startswith("sbx-")
    assert (await c.get("/api/v1/auth/session")).json()["workspace_id"] == s["workspace_id"]
    base = f"/api/v1/workspaces/{s['workspace_id']}"
    assert (await c.post(f"{base}/demo/fault", json={"mode": "offline"},
                         headers={"X-CSRF-Token": s["csrf_token"]})).status_code == 200
    for _ in range(3):
        await worker.probe_due()
    async with db.async_session_maker() as ss:
        sb_health = (await ss.execute(text("SELECT health FROM integrations WHERE workspace_id = :w"),
                                      {"w": s["workspace_id"]})).scalar()
    assert sb_health == "OFFLINE" and await health(db, other.integration_id) == "ONLINE"  # faults are per tenant
    assert (await c.get(f"/api/v1/workspaces/{other.workspace_id}/overview")).status_code == 404
    await c.post(f"{base}/demo/fault", json={"mode": "restore"}, headers={"X-CSRF-Token": s["csrf_token"]})
    async with db.async_session_maker() as ss:
        await ss.execute(text("UPDATE workspaces SET expires_at = now() - interval '1 minute' WHERE id = :w"),
                         {"w": s["workspace_id"]})
        await ss.commit()
    assert (await c.get(f"{base}/overview")).status_code == 410
    assert (await c.get("/api/v1/auth/session")).status_code == 410
    # An expired sandbox no longer takes customer requests it would never deliver.
    from app.api.v1 import public as public_mod
    public_mod.invalidate_slug_cache()
    r = await client_factory().post(f"/api/v1/public/{s['workspace_slug']}/intents", json=booking(),
                                    headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 410 and r.json()["error"]["code"] == "SANDBOX_EXPIRED"


async def test_chaos_worker_crash_is_recovered_without_duplicate(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    op, pub = client_factory(), client_factory()
    csrf = await login(op, t.emails["operator"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    for _ in range(3):
        await worker.probe_due()
    st = (await op.post(f"{base}/demo/fault", json={"mode": "worker_crash_next"}, headers={"X-CSRF-Token": csrf})).json()
    assert st["worker_crash_armed"] is True
    ref = await submit(pub, t.slug)
    await worker.refresh_chaos()
    c = await worker.claim()
    assert await worker.deliver(c) == "CRASHED"
    assert await status_of(db, ref) == "DELIVERING"  # lease still held by the "dead" worker
    async with db.async_session_maker() as s:
        await s.execute(text("UPDATE intents SET lease_until = now() - interval '1 second' WHERE id = :i"), {"i": ref})
        await s.commit()
    await drain(worker)
    assert await status_of(db, ref) == "DELIVERED"
    assert primary.count(str(t.workspace_id)) == 1
    detail = (await op.get(f"{base}/intents/{ref}")).json()
    assert [a["result"] for a in detail["attempts"]] == ["UNKNOWN", "ACK"]


async def test_chaos_slow_primary_and_burst(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    op = client_factory()
    csrf = await login(op, t.emails["operator"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    for _ in range(3):
        await worker.probe_due()
    await op.post(f"{base}/demo/fault", json={"mode": "slow_next"}, headers={"X-CSRF-Token": csrf})
    burst = await op.post(f"{base}/demo/burst", json={"count": 3}, headers={"X-CSRF-Token": csrf})
    assert burst.status_code == 200 and len(burst.json()) == 3
    assert (await op.post(f"{base}/demo/burst", json={"count": 26}, headers={"X-CSRF-Token": csrf})).status_code == 422
    await drain(worker, 12)
    refs = [r["id"] for r in burst.json()]
    assert all([await status_of(db, r) == "DELIVERED" for r in refs])
    assert primary.count(str(t.workspace_id)) == 3  # the timed-out call committed once; the retry was a duplicate
    attempts = [len((await op.get(f"{base}/intents/{r}")).json()["attempts"]) for r in refs]
    assert sorted(attempts) == [1, 1, 2]


async def test_impact_settings_and_roles(client_factory, make_tenant):
    t = await make_tenant(demo=False)
    owner, viewer = client_factory(), client_factory()
    oc = await login(owner, t.emails["owner"])
    vc = await login(viewer, t.emails["viewer"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    assert (await viewer.patch(f"{base}/settings", json={"currency": "EUR"}, headers={"X-CSRF-Token": vc})).status_code == 403
    assert (await owner.patch(f"{base}/settings", json={"currency": "euro"}, headers={"X-CSRF-Token": oc})).status_code == 422
    r = await owner.patch(f"{base}/settings", json={"avg_request_value_cents": 4500, "currency": "EUR",
                                                    "alert_email": "Owner@Example.com"}, headers={"X-CSRF-Token": oc})
    assert r.status_code == 200 and r.json()["alert_email"] == "owner@example.com"
    assert r.json()["email_provider_configured"] is False
    pub = client_factory()
    for i in range(2):
        await submit(pub, t.slug, name=f"Impact {i}")
    rep = (await owner.post(f"{base}/proof", json={"window": "24h"}, headers={"X-CSRF-Token": oc})).json()["report"]
    assert rep["impact"]["estimated_value_preserved_cents"] == 9000 and rep["impact"]["currency"] == "EUR"
    assert rep["primary"]["verified_by"] == "not_available"  # non-demo tenant: no adapter verification claimed
    audit = (await owner.get(f"{base}/audit")).json()["items"]
    assert any(a["action"] == "workspace.settings_changed" for a in audit)


async def test_public_status_for_embed_is_cors_open(client_factory, make_tenant):
    t = await make_tenant()
    c = client_factory()
    r = await c.get(f"/api/v1/public/{t.slug}/status", headers={"Origin": "https://merchant.example"})
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "*"
    assert "access-control-allow-credentials" not in r.headers
    body = r.json()
    assert body["intake_path"] == f"/b/{t.slug}" and body["accepting"] is True and body["primary_down"] is False


async def test_alerts_timeline_and_inbox(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    owner, viewer, pub = client_factory(), client_factory(), client_factory()
    oc = await login(owner, t.emails["owner"])
    await login(viewer, t.emails["viewer"])
    base = f"/api/v1/workspaces/{t.workspace_id}"
    await owner.patch(f"{base}/settings", json={"alert_email": "alerts@example.com"}, headers={"X-CSRF-Token": oc})
    for _ in range(3):
        await worker.probe_due()
    await owner.post(f"{base}/demo/fault", json={"mode": "offline"}, headers={"X-CSRF-Token": oc})
    for _ in range(3):
        await worker.probe_due()
    ref = await submit(pub, t.slug, name="Call Me Back")
    inbox = await owner.get(f"{base}/inbox")
    assert inbox.status_code == 200 and inbox.json()[0]["customer"]["name"] == "Call Me Back"
    assert (await viewer.get(f"{base}/inbox")).status_code == 403
    await worker.send_notifications()
    notes = (await owner.get(f"{base}/notifications")).json()
    assert notes and notes[0]["kind"] == "incident.opened" and notes[0]["status"] == "skipped"
    assert "no email provider" in notes[0]["last_error"]
    await owner.post(f"{base}/demo/fault", json={"mode": "restore"}, headers={"X-CSRF-Token": oc})
    for _ in range(3):
        await worker.probe_due()
    await drain(worker)
    await worker.reconcile_incidents()
    assert await status_of(db, ref) == "DELIVERED"
    inc = (await owner.get(f"{base}/incidents")).json()["items"][0]
    tl = (await owner.get(f"{base}/incidents/{inc['id']}/timeline")).json()
    assert tl["probes"] and any(p["healthy"] is False for p in tl["probes"])
    assert [x["to"] for x in tl["transitions"]][:2] == ["ONLINE", "DEGRADED"] or "OFFLINE" in [x["to"] for x in tl["transitions"]]
    assert any(i["id"] == ref and i["acknowledged_at"] for i in tl["intents"])
    kinds = {n["kind"] for n in (await owner.get(f"{base}/notifications")).json()}
    assert {"incident.opened", "incident.recovering", "incident.closed"} <= kinds
