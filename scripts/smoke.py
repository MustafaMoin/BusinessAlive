"""Live end-to-end walkthrough against running services (API :8080, worker, primary :8081).

Uses the demo fault control to take the primary offline, so it needs the seeded 'northline' demo workspace.
Usage: python scripts/smoke.py [--api http://localhost:8080] [--password demo123]
"""
import argparse
import sys
import time
import uuid

import httpx

p = argparse.ArgumentParser()
p.add_argument("--api", default="http://127.0.0.1:8080")
p.add_argument("--email", default="owner@demo.businessalive.io")
p.add_argument("--password", default="demo123")
p.add_argument("--slug", default="northline")
args = p.parse_args()

c = httpx.Client(base_url=args.api, timeout=15)
t0 = time.time()


def log(msg: str) -> None:
    print(f"[{time.time() - t0:6.1f}s] {msg}", flush=True)


def wait(desc: str, fn, timeout: float = 120, every: float = 2):
    deadline = time.time() + timeout
    while time.time() < deadline:
        v = fn()
        if v:
            return v
        time.sleep(every)
    log(f"FAIL: timed out waiting for {desc}")
    sys.exit(1)


s = c.post("/api/v1/auth/login", json={"email": args.email, "password": args.password})
s.raise_for_status()
sess = s.json()
ws, csrf = sess["workspace_id"], sess["csrf_token"]
H = {"X-CSRF-Token": csrf}
log(f"logged in as {sess['role']} of {sess['workspace_name']}")
notice = c.get(f"/api/v1/public/{args.slug}").json()["notice_version"]


def health():
    return c.get(f"/api/v1/workspaces/{ws}/integration").json()["health"]


def submit(name: str) -> str:
    body = {"kind": "booking", "name": name, "email": "smoke@example.com", "consent": True, "notice_version": notice,
            "service": "Technical review", "preferred_date": "2026-12-30"}
    r = c.post(f"/api/v1/public/{args.slug}/intents", json=body, headers={"Idempotency-Key": str(uuid.uuid4())})
    r.raise_for_status()
    return r.json()["reference"]


def status(ref: str) -> str:
    return c.get(f"/api/v1/workspaces/{ws}/intents/{ref}").json()["record"]["status"]


def demo():
    return c.get(f"/api/v1/workspaces/{ws}/demo").json()


c.post(f"/api/v1/workspaces/{ws}/demo/fault", json={"mode": "restore"}, headers=H).raise_for_status()
wait("primary ONLINE", lambda: health() == "ONLINE")
log("primary ONLINE")
# Let any earlier backlog drain so the primary-record delta below counts only this run.
wait("existing backlog drained",
     lambda: c.get(f"/api/v1/workspaces/{ws}/overview?window=30d").json()["pending"] == 0, 120)
before = demo()["primary_count"]

ref = submit("Smoke healthy")
wait("healthy delivery", lambda: status(ref) == "DELIVERED", 60, 1)
log(f"healthy request {ref[:8]} DELIVERED")

c.post(f"/api/v1/workspaces/{ws}/demo/fault", json={"mode": "offline"}, headers=H).raise_for_status()
log("primary set offline (demo fault)")
wait("OFFLINE", lambda: health() == "OFFLINE")
log("health OFFLINE")
held = [submit(f"Smoke outage {i}") for i in range(3)]
log(f"3 requests accepted during outage: {[status(r) for r in held]}")
time.sleep(5)
assert all(status(r) in ("PENDING", "RETRY_WAIT") for r in held), "nothing should be delivered while offline"
inc = c.get(f"/api/v1/workspaces/{ws}/incidents").json()["items"][0]
log(f"incident {inc['id'][:8]} {inc['status']}")

c.post(f"/api/v1/workspaces/{ws}/demo/fault", json={"mode": "restore"}, headers=H).raise_for_status()
log("primary restored")
wait("backlog delivered", lambda: all(status(r) == "DELIVERED" for r in held), 120)
log("all outage requests DELIVERED")
wait("ONLINE after reconciliation", lambda: health() == "ONLINE", 60)
inc = c.get(f"/api/v1/workspaces/{ws}/incidents/{inc['id']}").json()
log(f"incident closed: {inc['incident']['status']}; events: {[e['code'] for e in inc['events']]}")
after = demo()["primary_count"]
assert after - before == 4, f"expected 4 new primary records, got {after - before}"
log(f"primary store gained exactly {after - before} records for 4 requests")
o = c.get(f"/api/v1/workspaces/{ws}/overview").json()
assert o["accepted"] == o["delivered"] + o["reviewed"] + o["pending"] + o["needs_review"]
log(f"overview reconciles: accepted={o['accepted']} delivered={o['delivered']} pending={o['pending']}")
log("PASS")
