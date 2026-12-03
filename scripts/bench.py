"""Benchmarks for NFR-03 (intake p95 at 10 req/s for 60 s) and NFR-05 (replay 100 queued intents after recovery).

Runs against live services. The API must be started with a raised intake rate limit for the intake test, e.g.
  $env:INTAKE_RATE_PER_MINUTE='5000'; python -m uvicorn app.main:app --port 8080
Usage: python scripts/bench.py [intake|recovery|all]
"""
import asyncio
import platform
import statistics
import sys
import time
import uuid

import httpx

API = "http://127.0.0.1:8080"
SLUG = "northline"
EMAIL, PASSWORD = "owner@demo.businessalive.io", "demo123"


def pct(values, p):
    values = sorted(values)
    k = max(0, min(len(values) - 1, int(round(p / 100 * len(values) + 0.5)) - 1))
    return values[k]


def body(notice, i):
    return {"kind": "booking", "name": f"Bench {i}", "email": "bench@example.com", "consent": True,
            "notice_version": notice, "service": "Sprint planning", "preferred_date": "2027-02-01"}


async def intake(rate=10, seconds=60):
    async with httpx.AsyncClient(base_url=API, timeout=30) as c:
        notice = (await c.get(f"/api/v1/public/{SLUG}")).json()["notice_version"]
        lat, codes, tasks = [], {}, []

        async def one(i):
            t = time.perf_counter()
            try:
                r = await c.post(f"/api/v1/public/{SLUG}/intents", json=body(notice, i),
                                 headers={"Idempotency-Key": str(uuid.uuid4())})
                key = r.status_code
            except httpx.TimeoutException:
                key = "client_timeout_30s"
            lat.append((time.perf_counter() - t) * 1000)
            codes[key] = codes.get(key, 0) + 1

        start = time.perf_counter()
        for i in range(rate * seconds):  # open-loop schedule: fixed arrival rate regardless of response time
            await asyncio.sleep(max(0.0, start + i / rate - time.perf_counter()))
            tasks.append(asyncio.create_task(one(i)))
        await asyncio.gather(*tasks)
        total = time.perf_counter() - start
    print(f"NFR-03 intake: {len(lat)} requests at {rate}/s over {total:.1f}s, status codes {codes}")
    print(f"  latency ms: p50={pct(lat, 50):.0f} p95={pct(lat, 95):.0f} p99={pct(lat, 99):.0f} "
          f"max={max(lat):.0f} mean={statistics.mean(lat):.0f}")
    print(f"  target p95 < 500 ms: {'MET' if pct(lat, 95) < 500 else 'NOT MET'}")


BENCH_SLUG, BENCH_EMAIL = "bench", "bench-owner@demo.businessalive.io"


async def ensure_bench_tenant():
    """Idempotently create a dedicated synthetic demo workspace so the measurement starts from an empty queue."""
    import os
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    sys.path.insert(0, os.path.join(root, "services", "continuity"))
    cwd = os.getcwd()
    os.chdir(os.path.join(root, "services", "continuity"))
    from sqlalchemy.dialects.postgresql import insert as pg_insert
    from app import db as dbmod
    from app.core.auth import hash_password
    from app.core.config import get_settings
    from app.models import Integration, Membership, User, Workspace
    s = get_settings()
    await dbmod.init_db(s.database_url, s.db_schema)
    ws_id, user_id, integ_id = (uuid.UUID(x) for x in (
        "44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555",
        "66666666-6666-4666-8666-666666666666"))
    async with dbmod.async_session_maker() as db:
        await db.execute(pg_insert(Workspace).values(id=ws_id, slug=BENCH_SLUG, name="Bench Studio", demo=True)
                         .on_conflict_do_nothing())
        await db.execute(pg_insert(User).values(id=user_id, email=BENCH_EMAIL, password_hash=hash_password(PASSWORD))
                         .on_conflict_do_nothing())
        await db.execute(pg_insert(Membership).values(workspace_id=ws_id, user_id=user_id, role="owner")
                         .on_conflict_do_nothing())
        await db.execute(pg_insert(Integration).values(id=integ_id, workspace_id=ws_id, adapter_key="bench-primary",
                                                       secret_ref="env:PRIMARY_ADAPTER_SECRET")
                         .on_conflict_do_nothing())
        await db.commit()
    await dbmod.close_db()
    os.chdir(cwd)


async def recovery(n=100):
    global SLUG
    await ensure_bench_tenant()
    SLUG = BENCH_SLUG
    async with httpx.AsyncClient(base_url=API, timeout=30) as c:
        s = (await c.post("/api/v1/auth/login", json={"email": BENCH_EMAIL, "password": PASSWORD})).json()
        ws, h = s["workspace_id"], {"X-CSRF-Token": s["csrf_token"]}
        notice = (await c.get(f"/api/v1/public/{SLUG}")).json()["notice_version"]

        async def health():
            return (await c.get(f"/api/v1/workspaces/{ws}/integration")).json()["health"]

        async def pending():
            return (await c.get(f"/api/v1/workspaces/{ws}/overview?window=30d")).json()["pending"]

        async def until(pred, timeout=300):
            end = time.time() + timeout
            while time.time() < end:
                if await pred():
                    return True
                await asyncio.sleep(0.5)
            return False

        await c.post(f"/api/v1/workspaces/{ws}/demo/fault", json={"mode": "restore"}, headers=h)
        assert await until(lambda: _eq(health(), "ONLINE")), "primary not online"
        print("  waiting for any existing backlog to drain before measuring…", flush=True)
        assert await until(lambda: _eq(pending(), 0), 3600), "existing backlog did not drain"
        await c.post(f"/api/v1/workspaces/{ws}/demo/fault", json={"mode": "offline"}, headers=h)
        assert await until(lambda: _eq(health(), "OFFLINE")), "never went offline"
        sem = asyncio.Semaphore(10)

        async def submit(i):
            async with sem:
                r = await c.post(f"/api/v1/public/{SLUG}/intents", json=body(notice, i),
                                 headers={"Idempotency-Key": str(uuid.uuid4())})
                r.raise_for_status()
        await asyncio.gather(*(submit(i) for i in range(n)))
        print(f"NFR-05 recovery: {n} intents queued while OFFLINE (pending={await pending()})")
        restored = time.time()
        await c.post(f"/api/v1/workspaces/{ws}/demo/fault", json={"mode": "restore"}, headers=h)
        assert await until(lambda: _in(health(), ("RECOVERING", "ONLINE"))), "never recovered"
        detected = time.time()
        assert await until(lambda: _eq(pending(), 0), 900), "backlog not drained"
        drained = time.time()
        print(f"  restore -> recovery detected: {detected - restored:.1f}s (3 healthy probes)")
        print(f"  recovery detected -> {n} delivered: {drained - detected:.1f}s "
              f"({n / (drained - detected):.2f} intents/s)")
        print(f"  target 100 within 60 s after detection: {'MET' if drained - detected <= 60 else 'NOT MET'}")


async def _eq(coro, value):
    return (await coro) == value


async def _in(coro, values):
    return (await coro) in values


async def rtt():
    """Measure the continuity DB round trip the API is paying (lower bound for any durable intake)."""
    import os
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    sys.path.insert(0, os.path.join(root, "services", "continuity"))
    os.chdir(os.path.join(root, "services", "continuity"))
    from sqlalchemy import text
    from app.core.config import get_settings
    from app.db import make_engine
    e = make_engine(get_settings().database_url, get_settings().db_schema)
    async with e.connect() as c:
        await c.execute(text("select 1"))
        t = time.perf_counter()
        for _ in range(10):
            await c.execute(text("select 1"))
        ms = (time.perf_counter() - t) / 10 * 1000
    await e.dispose()
    os.chdir(root)
    print(f"continuity DB round trip: {ms:.0f} ms (floor for a committed intake)")


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    rate = int(sys.argv[2]) if len(sys.argv) > 2 else 10
    print(f"host: {platform.platform()} / Python {platform.python_version()} / continuity DB: remote (see DATABASE_URL)")
    asyncio.run(rtt())
    if which in ("intake", "all"):
        asyncio.run(intake(rate=rate))
    if which in ("recovery", "all"):
        asyncio.run(recovery())
