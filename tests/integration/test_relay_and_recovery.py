"""End-to-end continuity: real primary process outage, recovery, lost response, conflicts, leases (FR-05, FR-10..14, FR-17)."""
import uuid

import pytest
from sqlalchemy import select, text

from tests.conftest import booking, login

pytestmark = pytest.mark.integration


async def probe(worker, n: int = 1):
    for _ in range(n):
        await worker.probe_due()


async def drain(worker, rounds: int = 6):
    for _ in range(rounds):
        await worker.reclaim_expired()
        await worker.probe_due()  # the real loop probes continuously; keep health current between steps
        if not await worker.relay_batch():
            break


async def intent_row(db, intent_id):
    from app.models import Intent
    async with db.async_session_maker() as s:
        return (await s.execute(select(Intent).where(Intent.id == uuid.UUID(intent_id)))).scalar_one()


async def health(db, integration_id) -> str:
    async with db.async_session_maker() as s:
        return (await s.execute(text("SELECT health FROM integrations WHERE id = :i"), {"i": integration_id})).scalar()


async def submit(client, t, **over) -> str:
    r = await client.post(f"/api/v1/public/{t.slug}/intents", json=booking(**over),
                          headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 202, r.text
    return r.json()["reference"]


async def test_real_outage_then_recovery_delivers_exactly_one_primary_record(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    pub = client_factory()

    # Healthy path: UNKNOWN needs 3 good probes before relay starts.
    first = await submit(pub, t)
    await probe(worker, 2)
    assert await worker.relay_batch() == 0
    assert (await intent_row(db, first)).status == "PENDING"  # still UNKNOWN: relay paused, intake fine
    await probe(worker, 1)
    assert await health(db, t.integration_id) == "ONLINE"
    await drain(worker)
    row = await intent_row(db, first)
    assert row.status == "DELIVERED" and row.primary_id and row.acknowledged_at
    assert primary.count(str(t.workspace_id)) == 1

    # Real outage: kill the primary process.
    primary.stop()
    try:
        await probe(worker, 1)
        assert await health(db, t.integration_id) == "DEGRADED"
        during = [await submit(pub, t, name=f"Outage {i}") for i in range(3)]  # intake keeps accepting
        await probe(worker, 2)
        assert await health(db, t.integration_id) == "OFFLINE"
        assert await worker.relay_batch() == 0  # nothing is sent to an offline primary
        for ref in during:
            assert (await intent_row(db, ref)).status in ("PENDING", "RETRY_WAIT")

        owner = client_factory()
        await login(owner, t.emails["owner"])
        incidents = (await owner.get(f"/api/v1/workspaces/{t.workspace_id}/incidents")).json()["items"]
        assert len(incidents) == 1 and incidents[0]["status"] == "OPEN"
        receipt = await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(name="Outage 0"),
                                 headers={"Idempotency-Key": str(uuid.uuid4())})
        assert receipt.json()["status"] == "PENDING"
    finally:
        primary.start()

    # Recovery: 3 good probes -> RECOVERING, replay backlog, reconcile -> incident closed, ONLINE.
    await probe(worker, 3)
    assert await health(db, t.integration_id) == "RECOVERING"
    await worker.reconcile_incidents()
    assert await health(db, t.integration_id) == "RECOVERING"  # backlog not yet replayed: must not close
    await drain(worker)
    await worker.reconcile_incidents()
    assert await health(db, t.integration_id) == "ONLINE"
    for ref in during:
        assert (await intent_row(db, ref)).status == "DELIVERED"
    assert primary.count(str(t.workspace_id)) == 1 + 3 + 1

    inc = (await owner.get(f"/api/v1/workspaces/{t.workspace_id}/incidents")).json()["items"][0]
    assert inc["status"] == "CLOSED" and inc["recovery_cutoff"] and inc["closed_at"]
    detail = (await owner.get(f"/api/v1/workspaces/{t.workspace_id}/incidents/{inc['id']}")).json()
    codes = [e["code"] for e in detail["events"]]
    assert codes[0] == "FIRST_FAILED_PROBE" and "OPENED" in codes and "RECOVERING" in codes and codes[-1] == "CLOSED"
    m = detail["metrics"]
    assert m["accepted"] == m["delivered"] + m["reviewed"] + m["pending"] + m["needs_review"]
    export = await owner.get(f"/api/v1/workspaces/{t.workspace_id}/incidents/{inc['id']}/export")
    assert export.status_code == 200 and "attachment" in export.headers["content-disposition"]
    assert "asha@example.com" not in export.text
    actions = [a["action"] for a in (await owner.get(f"/api/v1/workspaces/{t.workspace_id}/audit")).json()["items"]]
    assert {"incident.opened", "incident.recovering", "incident.closed", "incident.exported",
            "integration.health_changed"} <= set(actions)


async def test_lost_response_after_commit_is_deduplicated(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    owner, pub = client_factory(), client_factory()
    csrf = await login(owner, t.emails["owner"])
    await probe(worker, 3)
    r = await owner.post(f"/api/v1/workspaces/{t.workspace_id}/demo/fault", json={"mode": "drop_next_response"},
                         headers={"X-CSRF-Token": csrf})
    assert r.status_code == 200 and r.json()["mode"] == "drop_next_response"

    ref = await submit(pub, t)
    c = await worker.claim()
    assert c is not None and str(c.id) == ref
    assert await worker.deliver(c) == "RETRY_WAIT"  # primary committed but the response was lost
    assert primary.count(str(t.workspace_id)) == 1
    await drain(worker)
    row = await intent_row(db, ref)
    assert row.status == "DELIVERED" and row.attempts == 2
    assert primary.count(str(t.workspace_id)) == 1  # same intent ID -> same primary record

    detail = (await owner.get(f"/api/v1/workspaces/{t.workspace_id}/intents/{ref}")).json()
    assert [a["result"] for a in detail["attempts"]] == ["TRANSIENT", "ACK"]
    demo = (await owner.get(f"/api/v1/workspaces/{t.workspace_id}/demo")).json()
    assert demo["primary_count"] == 1 and demo["offline"] is False


async def test_conflict_goes_to_review_then_operator_resolves(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    op, pub = client_factory(), client_factory()
    csrf = await login(op, t.emails["operator"])
    await probe(worker, 3)
    await op.post(f"/api/v1/workspaces/{t.workspace_id}/demo/fault", json={"mode": "conflict_next"},
                  headers={"X-CSRF-Token": csrf})
    a, b = await submit(pub, t, name="Conflict A"), await submit(pub, t, name="Retry B")
    await drain(worker)
    statuses = {(await intent_row(db, x)).status for x in (a, b)}
    assert statuses == {"NEEDS_REVIEW", "DELIVERED"}
    review_ref = a if (await intent_row(db, a)).status == "NEEDS_REVIEW" else b
    base = f"/api/v1/workspaces/{t.workspace_id}/intents/{review_ref}"

    # Reason is required; requeue keeps the same ID and hash and resets the retry budget.
    assert (await op.post(f"{base}/retry", json={"reason": ""}, headers={"X-CSRF-Token": csrf})).status_code == 422
    before = await intent_row(db, review_ref)
    r = await op.post(f"{base}/retry", json={"reason": "slot freed up"}, headers={"X-CSRF-Token": csrf})
    assert r.status_code == 200 and r.json()["status"] == "PENDING" and r.json()["attempts"] == 0
    await drain(worker)
    after = await intent_row(db, review_ref)
    assert after.status == "DELIVERED" and after.payload_hash == before.payload_hash
    assert primary.count(str(t.workspace_id)) == 2

    # Mark-reviewed path on a fresh conflict.
    await op.post(f"/api/v1/workspaces/{t.workspace_id}/demo/fault", json={"mode": "conflict_next"},
                  headers={"X-CSRF-Token": csrf})
    c = await submit(pub, t, name="Conflict C")
    await drain(worker)
    assert (await intent_row(db, c)).status == "NEEDS_REVIEW"
    r = await op.post(f"/api/v1/workspaces/{t.workspace_id}/intents/{c}/review",
                      json={"reason": "customer booked by phone"}, headers={"X-CSRF-Token": csrf})
    assert r.status_code == 200 and r.json()["status"] == "REVIEWED"
    detail = (await op.get(f"/api/v1/workspaces/{t.workspace_id}/intents/{c}")).json()
    assert detail["review_reason"] == "customer booked by phone"
    o = (await op.get(f"/api/v1/workspaces/{t.workspace_id}/overview")).json()
    assert o["reviewed"] == 1 and o["accepted"] == o["delivered"] + o["reviewed"] + o["pending"] + o["needs_review"]


async def test_stale_lease_cannot_overwrite_and_expired_lease_is_reclaimed(db, primary, worker, client_factory, make_tenant):
    from app import primary_client
    t = await make_tenant(probe=True)
    pub = client_factory()
    await probe(worker, 3)
    ref = await submit(pub, t)

    stale = await worker.claim()
    assert stale is not None
    # Simulate the worker stalling past its lease.
    async with db.async_session_maker() as s:
        await s.execute(text("UPDATE intents SET lease_until = now() - interval '1 second' WHERE id = :i"), {"i": stale.id})
        await s.commit()
    assert await worker.reclaim_expired() == 1
    row = await intent_row(db, ref)
    assert row.status == "RETRY_WAIT" and row.last_error_code == "LEASE_EXPIRED"

    fresh = await worker.claim()
    assert fresh is not None and fresh.id == stale.id and fresh.lease_token != stale.lease_token
    # The stale worker finally returns: its result must be ignored.
    fake_ack = primary_client.DeliveryResult("ACK", 200, None, primary_id=str(uuid.uuid4()))
    assert await worker.finalize(stale, fake_ack) == "STALE"
    assert (await intent_row(db, ref)).status == "DELIVERING"
    assert await worker.deliver(fresh) == "DELIVERED"
    row = await intent_row(db, ref)
    assert row.status == "DELIVERED" and row.primary_id != fake_ack.primary_id
    assert primary.count(str(t.workspace_id)) == 1

    from app.models import DeliveryAttempt
    async with db.async_session_maker() as s:
        results = sorted((await s.execute(select(DeliveryAttempt.result).where(
            DeliveryAttempt.intent_id == stale.id))).scalars().all())
    assert results == ["ACK", "UNKNOWN"]


async def test_demo_controls_require_demo_workspace_and_role(client_factory, make_tenant, primary):
    real = await make_tenant(demo=False)
    demo = await make_tenant(demo=True)
    c = client_factory()
    csrf = await login(c, real.emails["owner"])
    assert (await c.post(f"/api/v1/workspaces/{real.workspace_id}/demo/fault", json={"mode": "offline"},
                         headers={"X-CSRF-Token": csrf})).status_code == 404
    v = client_factory()
    vcsrf = await login(v, demo.emails["viewer"])
    assert (await v.post(f"/api/v1/workspaces/{demo.workspace_id}/demo/fault", json={"mode": "offline"},
                         headers={"X-CSRF-Token": vcsrf})).status_code == 403
    o = client_factory()
    ocsrf = await login(o, demo.emails["owner"])
    r = await o.post(f"/api/v1/workspaces/{demo.workspace_id}/demo/fault", json={"mode": "offline"},
                     headers={"X-CSRF-Token": ocsrf})
    assert r.status_code == 200 and r.json()["offline"] is True
    r = await o.post(f"/api/v1/workspaces/{demo.workspace_id}/demo/fault", json={"mode": "restore"},
                     headers={"X-CSRF-Token": ocsrf})
    assert r.json()["offline"] is False
