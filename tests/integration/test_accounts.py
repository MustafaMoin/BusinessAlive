"""ADR-0005: self-serve accounts, team invites, password change, webhook connection, and the QA fixes."""
import hashlib
import hmac
import json
import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import text

from tests.conftest import booking, login

pytestmark = pytest.mark.integration
H_SIGNUP = {"X-Requested-With": "businessalive"}
PW = "correct horse battery"


async def signup(client, email=None, name="Maple Dental"):
    email = email or f"owner-{uuid.uuid4().hex[:8]}@example.com"
    r = await client.post("/api/v1/auth/signup", headers=H_SIGNUP,
                          json={"email": email, "password": PW, "business_name": name})
    assert r.status_code == 201, r.text
    return r.json(), email


async def test_signup_creates_a_real_unconnected_workspace(db, worker, client_factory):
    c = client_factory()
    assert (await c.post("/api/v1/auth/signup", json={"email": "a@example.com", "password": PW,
                                                      "business_name": "X Y"})).status_code == 403
    assert (await c.post("/api/v1/auth/signup", headers=H_SIGNUP, json={
        "email": "weak@example.com", "password": "aaaaaaaaaa", "business_name": "Weak"})).status_code == 422
    s, email = await signup(c)
    assert s["role"] == "owner" and s["demo"] is False and s["sandbox"] is False
    assert s["workspace_slug"].startswith("maple-dental-")
    assert (await client_factory().post("/api/v1/auth/signup", headers=H_SIGNUP, json={
        "email": email.upper(), "password": PW, "business_name": "Dup"})).status_code == 409
    base = f"/api/v1/workspaces/{s['workspace_id']}"
    integ = (await c.get(f"{base}/integration")).json()
    assert integ["kind"] == "inbox"
    biz = (await client_factory().get(f"/api/v1/public/{s['workspace_slug']}")).json()
    assert biz["services"] == ["Appointment"]
    r = await client_factory().post(f"/api/v1/public/{s['workspace_slug']}/intents",
                                    json=booking(service="Appointment"), headers={"Idempotency-Key": str(uuid.uuid4())})
    assert r.status_code == 202
    await worker.probe_due()
    assert (await c.get(f"{base}/integration")).json()["health"] == "UNKNOWN"  # never probed: not connected
    assert await worker.relay_batch() == 0  # nothing is sent anywhere
    inbox = (await c.get(f"{base}/inbox")).json()
    assert len(inbox) == 1 and inbox[0]["customer"]["name"] == "Asha Rao"
    assert (await c.post(f"{base}/demo/fault", json={"mode": "offline"},
                         headers={"X-CSRF-Token": s["csrf_token"]})).status_code == 404  # demo controls do not exist here


async def test_business_profile_controls_the_booking_form(client_factory):
    c = client_factory()
    s, _ = await signup(c)
    base, H = f"/api/v1/workspaces/{s['workspace_id']}", {"X-CSRF-Token": s["csrf_token"]}
    r = await c.patch(f"{base}/settings", headers=H, json={"name": "Maple Dental Clinic",
                                                           "services": ["Check-up", " Cleaning ", "check-up"]})
    assert r.status_code == 200 and r.json()["services"] == ["Check-up", "Cleaning"]
    pub = client_factory()
    assert (await pub.get(f"/api/v1/public/{s['workspace_slug']}")).json()["name"] == "Maple Dental Clinic"
    bad = await pub.post(f"/api/v1/public/{s['workspace_slug']}/intents", json=booking(service="Appointment"),
                         headers={"Idempotency-Key": str(uuid.uuid4())})
    assert bad.status_code == 422
    ok = await pub.post(f"/api/v1/public/{s['workspace_slug']}/intents", json=booking(service="Cleaning"),
                        headers={"Idempotency-Key": str(uuid.uuid4())})
    assert ok.status_code == 202


async def test_team_invites_roles_and_removal(client_factory):
    owner = client_factory()
    s, _ = await signup(owner)
    base, H = f"/api/v1/workspaces/{s['workspace_id']}", {"X-CSRF-Token": s["csrf_token"]}
    inv = (await owner.post(f"{base}/invites", headers=H, json={"role": "operator"})).json()
    assert inv["state"] == "pending" and "/join#" in inv["link"]
    token = inv["link"].split("#", 1)[1]
    stranger = client_factory()
    prev = (await stranger.post("/api/v1/auth/invite-preview", json={"token": token})).json()
    assert prev == {"workspace_name": "Maple Dental", "role": "operator"}
    joined = await stranger.post("/api/v1/auth/accept-invite",
                                 json={"token": token, "email": f"op-{uuid.uuid4().hex[:6]}@example.com", "password": PW})
    assert joined.status_code == 201 and joined.json()["role"] == "operator"
    again = await client_factory().post("/api/v1/auth/accept-invite",
                                        json={"token": token, "email": "x2@example.com", "password": PW})
    assert again.status_code == 410  # single use
    op_csrf = joined.json()["csrf_token"]
    assert (await stranger.post(f"{base}/invites", headers={"X-CSRF-Token": op_csrf},
                                json={"role": "owner"})).status_code == 403  # only owners invite
    members = (await owner.get(f"{base}/members")).json()
    assert {m["role"] for m in members} == {"owner", "operator"}
    op_id = next(m["user_id"] for m in members if m["role"] == "operator")
    assert (await owner.delete(f"{base}/members/{s['user_id']}", headers=H)).status_code == 422
    assert (await owner.delete(f"{base}/members/{op_id}", headers=H)).status_code == 204
    assert (await stranger.get("/api/v1/auth/session")).status_code == 401  # their session ended
    revoked = (await owner.post(f"{base}/invites", headers=H, json={"role": "viewer"})).json()
    assert (await owner.delete(f"{base}/invites/{revoked['id']}", headers=H)).status_code == 204
    assert (await client_factory().post("/api/v1/auth/invite-preview",
                                        json={"token": revoked["link"].split("#")[1]})).status_code == 410


async def test_password_change_signs_out_other_sessions(client_factory):
    a, b = client_factory(), client_factory()
    s, email = await signup(a)
    r = await b.post("/api/v1/auth/login", json={"email": email, "password": PW})
    assert r.status_code == 200
    H = {"X-CSRF-Token": s["csrf_token"]}
    assert (await a.post("/api/v1/auth/password", headers=H,
                         json={"current_password": "wrong", "new_password": "a new long secret"})).status_code == 400
    assert (await a.post("/api/v1/auth/password", headers=H,
                         json={"current_password": PW, "new_password": "a new long secret"})).status_code == 204
    assert (await a.get("/api/v1/auth/session")).status_code == 200
    assert (await b.get("/api/v1/auth/session")).status_code == 401
    assert (await client_factory().post("/api/v1/auth/login", json={"email": email, "password": "a new long secret"})
            ).status_code == 200


async def test_webhook_connection_delivers_signed_requests_exactly_once(db, worker, client_factory, monkeypatch):
    from app.core import webhook
    calls = []
    script = {"post": [503, 200]}

    async def fake_validate(url):
        return webhook.check_shape(url)

    async def fake_send(method, url, *, body=None, headers=None, timeout):
        calls.append((method, url, body, headers or {}))
        if method == "GET":
            return 405, b"", None  # a POST-only receiver is still "up"
        code = script["post"].pop(0) if script["post"] else 200
        return code, json.dumps({"id": "bk_123"}).encode() if code == 200 else b"", None

    monkeypatch.setattr(webhook, "validate", fake_validate)
    monkeypatch.setattr(webhook, "_send", fake_send)
    c = client_factory()
    s, _ = await signup(c)
    base, H = f"/api/v1/workspaces/{s['workspace_id']}", {"X-CSRF-Token": s["csrf_token"]}
    assert (await c.put(f"{base}/integration/connection", headers=H,
                        json={"webhook_url": "http://insecure.example.com/x"})).status_code == 422
    conn = (await c.put(f"{base}/integration/connection", headers=H,
                        json={"webhook_url": "https://hooks.example.com/booking"})).json()
    secret = conn["signing_secret"]
    assert secret.startswith("whsec_") and conn["integration"]["kind"] == "webhook"
    again = (await c.put(f"{base}/integration/connection", headers=H,
                         json={"webhook_url": "https://hooks.example.com/booking-v2"})).json()
    assert again["signing_secret"] is None  # not rotated by an address change
    test = (await c.post(f"{base}/integration/connection/test", headers=H)).json()
    assert test["ok"] is True and test["status_code"] == 405
    ref = (await client_factory().post(f"/api/v1/public/{s['workspace_slug']}/intents",
                                       json=booking(service="Appointment"),
                                       headers={"Idempotency-Key": str(uuid.uuid4())})).json()["reference"]
    for _ in range(3):
        await worker.probe_due()
    assert (await c.get(f"{base}/integration")).json()["health"] == "ONLINE"
    for _ in range(4):
        await worker.reclaim_expired()
        await worker.relay_batch()
    posts = [x for x in calls if x[0] == "POST"]
    assert len(posts) == 2  # 503 then 200: retried once, then never again
    body, headers = posts[-1][2], posts[-1][3]
    assert headers["Idempotency-Key"] == ref == posts[0][3]["Idempotency-Key"]
    ts, mac = (p.split("=", 1)[1] for p in headers["BusinessAlive-Signature"].split(","))
    assert hmac.compare_digest(mac, hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest())
    assert json.loads(body)["data"]["name"] == "Asha Rao"
    async with db.async_session_maker() as ss:
        row = (await ss.execute(text("SELECT status, primary_id FROM intents WHERE id = :i"), {"i": ref})).one()
    assert row == ("DELIVERED", "bk_123")


async def test_intake_rejects_impossible_dates_and_blank_names(client_factory, make_tenant):
    t = await make_tenant()
    c = client_factory()
    for over in ({"preferred_date": "2020-01-01"}, {"preferred_date": "9999-12-31"}, {"name": "    "}):
        r = await c.post(f"/api/v1/public/{t.slug}/intents", json=booking(**over),
                         headers={"Idempotency-Key": str(uuid.uuid4())})
        assert r.status_code == 422, over
    ok = await c.post(f"/api/v1/public/{t.slug}/intents",
                      json=booking(preferred_date=(date.today() + timedelta(days=3)).isoformat()),
                      headers={"Idempotency-Key": str(uuid.uuid4())})
    assert ok.status_code == 202


async def test_incident_counts_agree_everywhere(db, primary, worker, client_factory, make_tenant):
    t = await make_tenant(probe=True)
    op, pub = client_factory(), client_factory()
    csrf = await login(op, t.emails["operator"])
    base, H = f"/api/v1/workspaces/{t.workspace_id}", {"X-CSRF-Token": csrf}
    await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    for _ in range(3):
        await worker.probe_due()
    await worker.relay_batch()  # one request before the outage: not part of it
    await op.post(f"{base}/demo/fault", json={"mode": "offline"}, headers=H)
    for _ in range(3):
        await worker.probe_due()
    for _ in range(3):
        await pub.post(f"/api/v1/public/{t.slug}/intents", json=booking(), headers={"Idempotency-Key": str(uuid.uuid4())})
    await op.post(f"{base}/demo/fault", json={"mode": "restore"}, headers=H)
    for _ in range(6):
        await worker.probe_due()
        await worker.relay_batch()
        await worker.reconcile_incidents()
    inc = (await op.get(f"{base}/incidents")).json()["items"][0]
    detail = (await op.get(f"{base}/incidents/{inc['id']}")).json()
    tl = (await op.get(f"{base}/incidents/{inc['id']}/timeline")).json()
    rep = (await op.post(f"{base}/proof", headers=H, json={"incident_id": inc["id"]})).json()["report"]
    assert detail["metrics"]["accepted"] == len(tl["intents"]) == rep["requests"]["accepted"] == 3


async def test_request_list_shows_customer_to_staff_only(client_factory, make_tenant):
    t = await make_tenant()
    await client_factory().post(f"/api/v1/public/{t.slug}/intents", json=booking(),
                                headers={"Idempotency-Key": str(uuid.uuid4())})
    owner, viewer = client_factory(), client_factory()
    await login(owner, t.emails["owner"])
    await login(viewer, t.emails["viewer"])
    base = f"/api/v1/workspaces/{t.workspace_id}/intents"
    assert (await owner.get(base)).json()["items"][0]["customer"]["name"] == "Asha Rao"
    assert (await viewer.get(base)).json()["items"][0]["customer"] is None
