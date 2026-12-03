"""Live walkthrough of the ADR-0003 features against the running stack (no seed needed):
judge sandbox -> outage -> customers arrive -> restore -> replay -> signed proof -> public verify -> tamper check.
Usage: python scripts/smoke_lab.py [--api http://127.0.0.1:8080]
"""
import argparse
import copy
import sys
import time
import uuid

import httpx

p = argparse.ArgumentParser()
p.add_argument("--api", default="http://127.0.0.1:8080")
p.add_argument("--customers", type=int, default=10)
args = p.parse_args()
c = httpx.Client(base_url=args.api, timeout=20)
t0 = time.time()


def log(msg: str) -> None:
    print(f"[{time.time() - t0:6.1f}s] {msg}", flush=True)


def check(cond: bool, msg: str) -> None:
    if not cond:
        log(f"FAIL: {msg}")
        sys.exit(1)
    log(f"ok   {msg}")


def wait(desc: str, fn, timeout: float = 180, every: float = 2):
    deadline = time.time() + timeout
    while time.time() < deadline:
        v = fn()
        if v:
            log(f"ok   {desc}")
            return v
        time.sleep(every)
    log(f"FAIL: timed out waiting for {desc}")
    sys.exit(1)


r = c.post("/api/v1/sandbox", headers={"X-Requested-With": "businessalive"})
check(r.status_code == 201 or r.status_code == 200, f"sandbox created ({r.status_code})")
s = r.json()
ws, csrf = s["workspace_id"], s["csrf_token"]
H = {"X-CSRF-Token": csrf}
W = f"/api/v1/workspaces/{ws}"
slug = c.get("/api/v1/auth/session").json()["workspace_slug"]
log(f"sandbox workspace {slug}")

st = c.get(f"/api/v1/public/{slug}/status").json()
check(st["slug"] == slug, "public status endpoint answers")

wait("primary ONLINE", lambda: c.get(f"{W}/overview").json()["health"] == "ONLINE")
check(c.post(f"{W}/demo/fault", json={"mode": "offline"}, headers=H).status_code == 200, "primary taken offline")
inc = wait("incident opened", lambda: next(iter(c.get(f"{W}/incidents").json()["items"]), None))

made = c.post(f"{W}/demo/burst", json={"count": args.customers}, headers=H)
check(made.status_code == 200 and len(made.json()) == args.customers, f"{args.customers} customers saved during outage")
public = c.post(f"/api/v1/public/{slug}/intents", headers={"Idempotency-Key": str(uuid.uuid4())}, json={
    "kind": "booking", "name": "Smoke Walkin", "email": "walkin@example.com", "consent": True,
    "notice_version": "2026-12-v1", "service": "Initial consultation",
    "preferred_date": time.strftime("%Y-%m-%d", time.gmtime(time.time() + 9 * 86400))})
check(public.status_code == 202, f"public form intake committed ({public.status_code} {public.text[:160]})")
inbox = c.get(f"{W}/inbox").json()
check(len(inbox) == args.customers + 1, f"outage inbox shows {len(inbox)} waiting")

check(c.post(f"{W}/demo/fault", json={"mode": "restore"}, headers=H).status_code == 200, "primary restored")
wait("incident closed", lambda: c.get(f"{W}/incidents/{inc['id']}").json()["incident"].get("closed_at"), timeout=240)
check(len(c.get(f"{W}/inbox").json()) == 0, "inbox empty after replay")

tl = c.get(f"{W}/incidents/{inc['id']}/timeline")
check(tl.status_code == 200, "time machine timeline available")

chain = c.get(f"{W}/audit/verify").json()
check(chain.get("intact") is True, f"audit chain intact ({chain.get('events')} events)")

pr = c.post(f"{W}/proof", json={"incident_id": inc["id"]}, headers=H)
check(pr.status_code in (200, 201), f"proof report created ({pr.status_code})")
proof = pr.json()
rep = proof["report"]
log(f"verdict={rep.get('verdict')}")
for ck in rep.get("checks", []):
    log(f"     check {ck.get('id', ck.get('name'))}: {ck.get('status', ck.get('result'))}")
check(rep.get("verdict") == "verified", "proof verdict verified")

pub = c.get(f"/api/v1/public/proof/{proof['id']}")
check(pub.status_code == 200, "report readable publicly by id")
v = c.post("/api/v1/public/proof/verify", json={"report": rep, "signature": proof["signature"]}).json()
check(v["signature_valid"] and v["report_on_record"] and v["chain_head_on_record"], "public verify: authentic")

bad = copy.deepcopy(rep)
bad["verdict"] = "issues_found" if rep.get("verdict") == "verified" else "verified"
v2 = c.post("/api/v1/public/proof/verify", json={"report": bad, "signature": proof["signature"]}).json()
check(not v2["signature_valid"], "tampered report rejected")
log("SMOKE LAB PASS")
