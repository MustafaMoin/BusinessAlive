"""BusinessAlive worker: health probes, durable relay with leases + fencing, lease recovery, incidents.

Implements docs/04-continuity-protocol.md. Network I/O never happens while a DB transaction is open.
"""
import asyncio
import contextlib
import logging
import os
import sys
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

HERE = os.path.dirname(os.path.abspath(__file__))
for candidate in (os.path.join(HERE, "..", "continuity"), os.path.join(HERE, "continuity")):
    if os.path.isdir(os.path.join(candidate, "app")):
        sys.path.insert(0, os.path.abspath(candidate))
        break

from sqlalchemy import text  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker  # noqa: E402

from app import primary_client  # noqa: E402
from app.core import webhook  # noqa: E402
from app.core.auth import backoff_seconds  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.db import make_engine  # noqa: E402

log = logging.getLogger("businessalive.worker")

PROBE_INTERVAL = float(os.getenv("PROBE_INTERVAL_SECONDS", "10"))
PROBE_TIMEOUT = float(os.getenv("PROBE_TIMEOUT_SECONDS", "3"))
# Serverless ticks run once a minute, so a 35 s staleness window would flap health and block relay between ticks.
PROBE_STALE_SECONDS = float(os.getenv("PROBE_STALE_SECONDS", "180" if os.getenv("SERVERLESS") else "35"))
LEASE_SECONDS = float(os.getenv("LEASE_SECONDS", "30"))
DELIVERY_TIMEOUT = float(os.getenv("DELIVERY_TIMEOUT_SECONDS", "8"))
BACKOFF_BASE = float(os.getenv("BACKOFF_BASE_SECONDS", "2"))
MAX_ATTEMPTS = int(os.getenv("MAX_ATTEMPTS", "8"))
CONCURRENCY = int(os.getenv("WORKER_CONCURRENCY", "4"))  # max in-flight deliveries per integration (protocol)
GLOBAL_POOL = int(os.getenv("WORKER_GLOBAL_POOL", "16"))  # max in-flight deliveries per worker process
THRESHOLD = 3  # consecutive probes for transitions

RELAY_HEALTH = ("ONLINE", "DEGRADED", "RECOVERING")


# --- Pure health state machine (protocol: Health state machine) -----------------------------
def next_health(health: str, fail_streak: int, success_streak: int, healthy: bool) -> tuple[str, int, int]:
    if healthy:
        s, f = success_streak + 1, 0
        if health == "UNKNOWN":
            return ("ONLINE" if s >= THRESHOLD else "UNKNOWN"), f, s
        if health in ("ONLINE", "DEGRADED"):
            return "ONLINE", f, s
        if health == "OFFLINE":
            return ("RECOVERING" if s >= THRESHOLD else "OFFLINE"), f, s
        return "RECOVERING", f, s  # RECOVERING -> ONLINE only once the cutoff backlog is accounted for
    f, s = fail_streak + 1, 0
    if health in ("UNKNOWN", "DEGRADED"):
        return ("OFFLINE" if f >= THRESHOLD else health), f, s
    if health == "ONLINE":
        return ("OFFLINE" if f >= THRESHOLD else "DEGRADED"), f, s
    return "OFFLINE", f, s  # OFFLINE stays; RECOVERING returns to OFFLINE


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _audit_sql() -> str:
    return ("INSERT INTO audit_events (id, workspace_id, actor_kind, action, target_type, target_id, correlation_id, metadata)"
            " VALUES (:id, :ws, 'worker', :action, :tt, :tid, :cid, CAST(:meta AS jsonb))")


ALERT_COPY = {
    "incident.opened": ("{name}: booking system offline, requests are being saved",
                        "BusinessAlive stopped getting answers from your booking system after 3 health checks in a row.\n\n"
                        "Your public request form is still taking requests. They are saved and will be passed on "
                        "automatically when the system answers again. Nothing is shown to customers as booked.\n\n"
                        "Waiting requests (with customer details): {app}/app/requests?tab=inbox\n"
                        "Incident: {app}/app/incidents"),
    "incident.recovering": ("{name}: booking system is back, replaying saved requests",
                            "Your booking system is answering again. BusinessAlive is now passing on the requests it "
                            "saved during the outage, each exactly once.\n\nFollow along: {app}/app/incidents"),
    "incident.closed": ("{name}: recovery complete",
                        "All requests saved during the outage are now accounted for ({status}).\n\n"
                        "Generate a signed proof report: {app}/app/proof"),
}


async def _notify(s: AsyncSession, ws, kind: str, **fmt) -> None:
    """Queue an alert email if the workspace has an alert address (sent by send_notifications)."""
    row = (await s.execute(text("SELECT name, alert_email FROM workspaces WHERE id = :w"), {"w": ws})).first()
    if not row or not row.alert_email:
        return
    subject, body = ALERT_COPY[kind]
    app = get_settings().public_app_url.rstrip("/")
    await s.execute(text("""INSERT INTO notifications (id, workspace_id, kind, to_email, subject, body)
                            VALUES (:id, :w, :k, :to, :sub, :body)"""),
                    {"id": uuid.uuid4(), "w": ws, "k": kind, "to": row.alert_email,
                     "sub": "[BusinessAlive] " + subject.format(name=row.name, app=app, **fmt),
                     "body": body.format(name=row.name, app=app, **fmt)})


async def _audit(s: AsyncSession, ws, action: str, target_type: str, target_id, meta: str = "{}") -> None:
    await s.execute(text(_audit_sql()), {"id": uuid.uuid4(), "ws": ws, "action": action, "tt": target_type,
                                         "tid": str(target_id), "cid": uuid.uuid4(), "meta": meta})


@dataclass
class Claimed:
    id: uuid.UUID
    workspace_id: uuid.UUID
    integration_id: uuid.UUID
    payload: dict
    payload_hash: str
    attempts: int
    lease_token: uuid.UUID
    kind: str = "booking"
    created_at: Optional[datetime] = None


class Worker:
    def __init__(self, session_maker: async_sessionmaker):
        self.sm = session_maker
        self.engine = session_maker.kw["bind"]
        self.running = False

    @contextlib.asynccontextmanager
    async def _autocommit(self):
        """Connection in autocommit mode for single-statement atomic writes (no BEGIN/COMMIT round trips)."""
        async with self.engine.connect() as conn:
            yield await conn.execution_options(isolation_level="AUTOCOMMIT")

    # --- Probes ---------------------------------------------------------------------------
    async def probe_due(self) -> int:
        """Claim each due integration with a probe lease (no overlap), probe outside the txn, then apply."""
        token = uuid.uuid4()
        async with self.sm() as s:
            rows = (await s.execute(text("""
                UPDATE integrations SET probe_lease_token = :t,
                       probe_lease_until = now() + make_interval(secs => :ttl)
                WHERE id IN (SELECT g.id FROM integrations g
                             WHERE g.next_probe_at <= now() AND g.kind <> 'inbox'
                               AND (g.probe_lease_until IS NULL OR g.probe_lease_until < now())
                               AND NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.id = g.workspace_id
                                               AND w.expires_at IS NOT NULL AND w.expires_at <= now())
                             FOR UPDATE OF g SKIP LOCKED)
                RETURNING id, workspace_id, kind, coalesce(health_url, webhook_url)"""),
                {"t": token, "ttl": PROBE_TIMEOUT + 5})).all()
            await s.commit()

        async def one(integration_id, workspace_id, kind, url):
            if kind == "webhook":
                r = await webhook.probe(url, timeout=PROBE_TIMEOUT)
                await self.apply_probe(integration_id, token, r.outcome == "ACK", r.latency_ms, r.error_code or "OK")
                return
            result = await primary_client.probe(str(workspace_id), timeout=PROBE_TIMEOUT)
            await self.apply_probe(integration_id, token, result.healthy, result.latency_ms, result.result_code)

        await asyncio.gather(*(one(*r) for r in rows))  # each integration still has a single probe lease
        return len(rows)

    async def apply_probe(self, integration_id, token, healthy: bool, latency_ms, result_code: str) -> Optional[str]:
        async with self.sm() as s:
            g = (await s.execute(text("""SELECT id, workspace_id, health, failure_streak, success_streak, last_probe_at
                                         FROM integrations WHERE id = :id AND probe_lease_token = :t FOR UPDATE"""),
                                 {"id": integration_id, "t": token})).mappings().first()
            if g is None:  # lease lost; another worker owns this probe now
                await s.rollback()
                return None
            health = g["health"]
            stale = g["last_probe_at"] is None or (now_utc() - g["last_probe_at"]).total_seconds() > PROBE_STALE_SECONDS
            fail, succ = g["failure_streak"], g["success_streak"]
            if stale and health in ("ONLINE", "DEGRADED"):
                health, fail, succ = "UNKNOWN", 0, 0
            new, fail, succ = next_health(health, fail, succ, healthy)
            await s.execute(text("""INSERT INTO probes (id, workspace_id, integration_id, observed_at, healthy, latency_ms, result_code)
                                    VALUES (:id, :ws, :g, now(), :h, :l, :rc)"""),
                            {"id": uuid.uuid4(), "ws": g["workspace_id"], "g": integration_id, "h": healthy,
                             "l": latency_ms, "rc": result_code[:40]})
            await s.execute(text("""UPDATE integrations SET health = :h, failure_streak = :f, success_streak = :s,
                                        last_probe_at = now(), next_probe_at = now() + make_interval(secs => :iv),
                                        probe_lease_token = NULL, probe_lease_until = NULL
                                    WHERE id = :id"""),
                            {"h": new, "f": fail, "s": succ, "iv": PROBE_INTERVAL, "id": integration_id})
            if new != g["health"]:
                await self._on_transition(s, g["workspace_id"], integration_id, g["health"], new)
            await s.commit()
        if new != g["health"]:
            log.info("integration %s health %s -> %s (%s)", integration_id, g["health"], new, result_code)
        return new

    async def _on_transition(self, s: AsyncSession, ws, integration_id, old: str, new: str) -> None:
        await _audit(s, ws, "integration.health_changed", "integration", integration_id,
                     f'{{"from":"{old}","to":"{new}"}}')
        if new == "OFFLINE":
            inc = (await s.execute(text("""SELECT id, status FROM incidents
                                           WHERE integration_id = :g AND closed_at IS NULL FOR UPDATE"""),
                                   {"g": integration_id})).mappings().first()
            if inc is None:
                inc_id = uuid.uuid4()
                await s.execute(text("""INSERT INTO incidents (id, workspace_id, integration_id, opened_at, status)
                                        VALUES (:id, :ws, :g, now(), 'OPEN')
                                        ON CONFLICT (integration_id) WHERE closed_at IS NULL DO NOTHING"""),
                                {"id": inc_id, "ws": ws, "g": integration_id})
                await _audit(s, ws, "incident.opened", "incident", inc_id)
                await _notify(s, ws, "incident.opened")
            elif inc["status"] == "RECOVERING":
                await s.execute(text("UPDATE incidents SET status = 'OPEN' WHERE id = :id"), {"id": inc["id"]})
                await _audit(s, ws, "incident.outage_resumed", "incident", inc["id"])
        elif new == "RECOVERING":
            res = await s.execute(text("""UPDATE incidents SET status = 'RECOVERING', recovery_cutoff = now()
                                          WHERE integration_id = :g AND closed_at IS NULL RETURNING id"""),
                                  {"g": integration_id})
            row = res.first()
            if row:
                await _audit(s, ws, "incident.recovering", "incident", row[0])
                await _notify(s, ws, "incident.recovering")

    # --- Incident reconciliation ----------------------------------------------------------
    async def reconcile_incidents(self) -> None:
        """RECOVERING -> ONLINE once every intent received <= cutoff is DELIVERED or REVIEWED."""
        async with self.sm() as s:
            rows = (await s.execute(text("""
                SELECT g.id AS gid, g.workspace_id AS ws, i.id AS iid, i.recovery_cutoff AS cutoff
                FROM integrations g LEFT JOIN incidents i ON i.integration_id = g.id AND i.closed_at IS NULL
                WHERE g.health = 'RECOVERING' FOR UPDATE OF g SKIP LOCKED"""))).mappings().all()
            for r in rows:
                if r["iid"] is None:
                    await s.execute(text("UPDATE integrations SET health = 'ONLINE' WHERE id = :g"), {"g": r["gid"]})
                    continue
                c = (await s.execute(text("""
                    SELECT count(*) FILTER (WHERE status NOT IN ('DELIVERED','REVIEWED')) AS open,
                           count(*) FILTER (WHERE status = 'REVIEWED') AS reviewed
                    FROM intents WHERE integration_id = :g AND created_at <= :cutoff"""),
                    {"g": r["gid"], "cutoff": r["cutoff"]})).mappings().one()
                if c["open"] == 0:
                    status = "CLOSED_WITH_REVIEW" if c["reviewed"] else "CLOSED"
                    await s.execute(text("UPDATE incidents SET status = :st, closed_at = now() WHERE id = :id"),
                                    {"st": status, "id": r["iid"]})
                    await s.execute(text("UPDATE integrations SET health = 'ONLINE' WHERE id = :g"), {"g": r["gid"]})
                    await _audit(s, r["ws"], "integration.health_changed", "integration", r["gid"],
                                 '{"from":"RECOVERING","to":"ONLINE"}')
                    await _audit(s, r["ws"], "incident.closed", "incident", r["iid"], f'{{"status":"{status}"}}')
                    await _notify(s, r["ws"], "incident.closed",
                                  status="all delivered" if status == "CLOSED" else "some reviewed, not delivered")
                    log.info("incident %s closed (%s)", r["iid"], status)
            await s.commit()

    # --- Relay ----------------------------------------------------------------------------
    async def claim(self) -> Optional[Claimed]:
        claimed = await self.claim_batch(1)
        return claimed[0] if claimed else None

    async def claim_batch(self, limit: int) -> list[Claimed]:
        """Claim up to `limit` due intents in one short transaction, at most CONCURRENCY per integration.
        Each claimed intent gets its own lease token (fencing) and a STARTED attempt row."""
        # One atomic statement (data-modifying CTEs) in autocommit: claim + attempt rows in a single round trip.
        async with self._autocommit() as s:
            rows = (await s.execute(text("""
                WITH due AS (
                  SELECT i.id, i.integration_id,
                         row_number() OVER (PARTITION BY i.integration_id ORDER BY i.next_attempt_at, i.created_at) AS rn
                  FROM intents i
                  JOIN integrations g ON g.workspace_id = i.workspace_id AND g.id = i.integration_id
                  WHERE i.status IN ('PENDING','RETRY_WAIT') AND i.next_attempt_at <= now()
                    AND g.enabled AND g.health IN ('ONLINE','DEGRADED','RECOVERING')
                    AND g.last_probe_at > now() - make_interval(secs => :stale)
                    AND NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.id = i.workspace_id
                                    AND w.expires_at IS NOT NULL AND w.expires_at <= now())),
                inflight AS (
                  SELECT integration_id, count(*) AS n FROM intents WHERE status = 'DELIVERING' GROUP BY integration_id),
                c AS (
                  SELECT i.id FROM intents i JOIN due d ON d.id = i.id
                  LEFT JOIN inflight f ON f.integration_id = d.integration_id
                  WHERE d.rn <= :per - coalesce(f.n, 0)
                    -- re-checked on the locked row version: the `due` snapshot may predate another worker's claim
                    AND i.status IN ('PENDING','RETRY_WAIT') AND i.next_attempt_at <= now()
                  ORDER BY i.next_attempt_at, i.created_at
                  LIMIT :lim FOR UPDATE OF i SKIP LOCKED),
                upd AS (
                  UPDATE intents SET status = 'DELIVERING', lease_token = gen_random_uuid(),
                         lease_until = now() + make_interval(secs => :lease), attempts = intents.attempts + 1,
                         updated_at = now()
                  FROM c WHERE intents.id = c.id AND intents.status IN ('PENDING','RETRY_WAIT')
                  RETURNING intents.id, intents.workspace_id, intents.integration_id, intents.payload,
                            intents.payload_hash, intents.attempts, intents.lease_token, intents.kind,
                            intents.created_at),
                att AS (
                  INSERT INTO delivery_attempts (id, workspace_id, intent_id, lease_token, attempt_no, result)
                  SELECT gen_random_uuid(), workspace_id, id, lease_token, attempts, 'STARTED' FROM upd)
                SELECT * FROM upd"""),
                {"lease": LEASE_SECONDS, "stale": PROBE_STALE_SECONDS, "per": CONCURRENCY, "lim": limit})).mappings().all()
        return [Claimed(r["id"], r["workspace_id"], r["integration_id"], r["payload"], r["payload_hash"],
                        r["attempts"], r["lease_token"], r["kind"], r["created_at"]) for r in rows]

    async def deliver(self, c: Claimed) -> str:
        if c.workspace_id in self._crash_armed and await self._consume_crash(c.workspace_id):
            # Chaos Lab: behave exactly like a worker process that died right after claiming. Nothing is
            # finalized; the lease expires and reclaim_expired() makes the intent eligible again.
            log.warning("chaos: simulated worker crash holding lease for intent %s", c.id)
            return "CRASHED"
        conn = await self._connection(c.integration_id)
        if conn["kind"] == "webhook":
            secret = webhook.unseal(conn["secret_enc"] or "")
            if not secret:
                w = webhook.Result("PERMANENT", None, "SIGNING_SECRET_UNREADABLE")
            else:
                w = await webhook.deliver(conn["webhook_url"], secret, intent_id=str(c.id), kind=c.kind,
                                          payload=c.payload, payload_hash=c.payload_hash,
                                          received_at=c.created_at.isoformat() if c.created_at else "",
                                          timeout=DELIVERY_TIMEOUT)
            r = primary_client.DeliveryResult(w.outcome, w.response_code, w.error_code, primary_id=w.primary_id)
        else:
            r = await primary_client.deliver(tenant_key=str(c.workspace_id), integration_id=str(c.integration_id),
                                             external_intent_id=str(c.id), payload_hash=c.payload_hash,
                                             payload=c.payload, timeout=DELIVERY_TIMEOUT)
        return await self.finalize(c, r)

    async def _connection(self, integration_id) -> dict:
        async with self.sm() as s:
            row = (await s.execute(text("SELECT kind, webhook_url, secret_enc FROM integrations WHERE id = :g"),
                                   {"g": integration_id})).mappings().one()
        return dict(row)

    async def finalize(self, c: Claimed, r: primary_client.DeliveryResult) -> str:
        if r.outcome == "ACK":
            status, sets = "DELIVERED", "primary_id = :pid, acknowledged_at = now(), last_error_code = NULL"
        elif r.outcome == "PERMANENT" or c.attempts >= MAX_ATTEMPTS:
            status, sets = "NEEDS_REVIEW", "last_error_code = :err"
        else:
            status, sets = "RETRY_WAIT", "last_error_code = :err, next_attempt_at = now() + make_interval(secs => :delay)"
        delay = max(backoff_seconds(c.attempts, BACKOFF_BASE), r.retry_after or 0)
        err = r.error_code if r.outcome != "TRANSIENT" or c.attempts < MAX_ATTEMPTS else f"MAX_ATTEMPTS:{r.error_code}"
        async with self._autocommit() as s:
            # Fencing: only the current lease holder may write the outcome. One atomic statement, one round trip.
            applied = (await s.execute(text(f"""
                WITH upd AS (
                  UPDATE intents SET status = :st, {sets}, lease_token = NULL, lease_until = NULL, updated_at = now()
                  WHERE id = :id AND lease_token = :t AND status = 'DELIVERING' RETURNING id),
                att AS (
                  UPDATE delivery_attempts SET result = :res, finished_at = now(), response_code = :rc, error_code = :ec
                  WHERE lease_token = :t AND result = 'STARTED' RETURNING id)
                SELECT (SELECT count(*) FROM upd) AS n, (SELECT count(*) FROM att) AS a"""),
                {"st": status, "pid": r.primary_id, "err": err, "delay": delay, "id": c.id, "t": c.lease_token,
                 "res": r.outcome, "rc": r.response_code, "ec": r.error_code})).scalar()
        if applied != 1:
            log.warning("stale lease for intent %s; outcome %s not applied", c.id, r.outcome)
            return "STALE"
        log.info("intent %s attempt %d -> %s (%s)", c.id, c.attempts, status, r.error_code or "ack")
        return status

    async def reclaim_expired(self) -> int:
        """Expired DELIVERING leases become eligible again; their attempt is recorded as UNKNOWN."""
        async with self.sm() as s:
            rows = (await s.execute(text("""
                WITH exp AS (
                  SELECT id, lease_token FROM intents
                  WHERE status = 'DELIVERING' AND lease_until < now() FOR UPDATE SKIP LOCKED),
                upd AS (
                  UPDATE intents i SET
                    status = CASE WHEN i.attempts >= :max THEN 'NEEDS_REVIEW' ELSE 'RETRY_WAIT' END,
                    last_error_code = CASE WHEN i.attempts >= :max THEN 'MAX_ATTEMPTS:LEASE_EXPIRED' ELSE 'LEASE_EXPIRED' END,
                    lease_token = NULL, lease_until = NULL, next_attempt_at = now(), updated_at = now()
                  FROM exp WHERE i.id = exp.id RETURNING exp.lease_token AS old_token)
                UPDATE delivery_attempts SET result = 'UNKNOWN', finished_at = now(), error_code = 'LEASE_EXPIRED'
                WHERE result = 'STARTED' AND lease_token IN (SELECT old_token FROM upd)
                RETURNING id"""), {"max": MAX_ATTEMPTS})).all()
            await s.commit()
        return len(rows)

    async def relay_batch(self) -> int:
        claims = await self.claim_batch(GLOBAL_POOL)
        if claims:
            await asyncio.gather(*(self.deliver(c) for c in claims))
        return len(claims)

    # --- Main loops -----------------------------------------------------------------------
    async def _loop(self, name: str, step, idle: float) -> None:
        while self.running:
            try:
                busy = await step()
                if not busy:
                    await asyncio.sleep(idle)
            except Exception:
                log.exception("%s loop failed; retrying in 5s", name)
                await asyncio.sleep(5.0)

    async def _relay_step(self) -> int:
        """Keep up to CONCURRENCY deliveries in flight per integration; refill as each one finishes."""
        free = GLOBAL_POOL - len(self._inflight)
        if free > 0:
            for c in await self.claim_batch(free):
                t = asyncio.create_task(self.deliver(c))
                self._inflight.add(t)
                t.add_done_callback(self._inflight.discard)
        if self._inflight:
            await asyncio.wait(self._inflight, return_when=asyncio.FIRST_COMPLETED)
            return 1
        return 0

    async def _maintenance_step(self) -> int:
        await self.reclaim_expired()
        await self.reconcile_incidents()
        await self.refresh_chaos()
        return 0

    async def run_once(self, budget_seconds: float = 40.0) -> dict:
        """One full cycle for serverless hosting (ADR-0004): an external scheduler calls this every minute instead
        of running the long-lived loops. Same SQL, leases and fencing as run(); only the cadence differs."""
        loop = asyncio.get_running_loop()
        deadline = loop.time() + budget_seconds
        out = {"reclaimed": 0, "probed": 0, "delivered": 0, "notified": 0}
        await self.refresh_chaos()
        out["reclaimed"] = await self.reclaim_expired()
        out["probed"] = await self.probe_due()
        await self.reconcile_incidents()
        # Leave room for the 8 s delivery timeout so no call outlives the function.
        while loop.time() + DELIVERY_TIMEOUT + 2 < deadline:
            n = await self.relay_batch()
            out["delivered"] += n
            if not n:
                break
        await self.reconcile_incidents()
        # Up to 10 emails x 10 s each: only start them when the function has time left; the rest go next tick.
        if loop.time() + 25 < deadline:
            out["notified"] = await self.send_notifications()
        return out

    # --- chaos controls -------------------------------------------------------------------
    _crash_armed: set = set()

    async def refresh_chaos(self) -> None:
        async with self.sm() as s:
            self._crash_armed = {r[0] for r in (await s.execute(
                text("SELECT workspace_id FROM demo_controls WHERE crash_next"))).all()}

    async def _consume_crash(self, workspace_id) -> bool:
        async with self._autocommit() as s:
            return (await s.execute(text("""UPDATE demo_controls SET crash_next = false
                                             WHERE workspace_id = :w AND crash_next RETURNING 1"""),
                                    {"w": workspace_id})).first() is not None

    # --- email alerts (outbox) --------------------------------------------------------------
    async def send_notifications(self) -> int:
        """Deliver pending alert emails. Resend is used only when RESEND_API_KEY and ALERT_FROM_EMAIL are set;
        sandbox workspaces never send. Each email uses its notification id as the provider idempotency key."""
        settings = get_settings()
        async with self._autocommit() as s:
            rows = (await s.execute(text("""
                UPDATE notifications n SET attempts = n.attempts + 1, next_attempt_at = now() + interval '2 minutes'
                FROM workspaces w
                WHERE n.id IN (SELECT id FROM notifications WHERE status = 'pending' AND next_attempt_at <= now()
                               ORDER BY created_at LIMIT 10 FOR UPDATE SKIP LOCKED)
                  AND w.id = n.workspace_id
                RETURNING n.id, n.to_email, n.subject, n.body, n.attempts, w.sandbox, w.demo"""))).mappings().all()
        # Demo workspaces have publicly known logins, so anyone could point their alerts at a stranger.
        # They only send to addresses the operator allow-lists in ALERT_DEMO_RECIPIENTS.
        demo_ok = {a.strip().lower() for a in os.getenv("ALERT_DEMO_RECIPIENTS", "").split(",") if a.strip()}
        for n in rows:
            status, err, provider_id = "sent", None, None
            if n["sandbox"]:
                status, err = "skipped", "sandbox workspaces never send email"
            elif not (settings.resend_api_key and settings.alert_from_email):
                status, err = "skipped", "no email provider configured (RESEND_API_KEY, ALERT_FROM_EMAIL)"
            elif n["demo"] and n["to_email"].lower() not in demo_ok:
                status, err = "skipped", "demo workspace: recipient not in ALERT_DEMO_RECIPIENTS"
            else:
                try:
                    import httpx
                    async with httpx.AsyncClient(timeout=10) as http:
                        r = await http.post("https://api.resend.com/emails",
                                            headers={"Authorization": f"Bearer {settings.resend_api_key}",
                                                     "Idempotency-Key": str(n["id"])},
                                            json={"from": settings.alert_from_email, "to": [n["to_email"]],
                                                  "subject": n["subject"], "text": n["body"]})
                    if r.status_code < 300:
                        provider_id = (r.json() or {}).get("id")
                    elif r.status_code in (409, 429) or r.status_code >= 500:
                        # 409: Resend is still processing the same idempotency key; ask again later.
                        status, err = ("failed" if n["attempts"] >= 5 else "pending"), f"HTTP_{r.status_code}"
                    else:
                        status, err = "failed", f"HTTP_{r.status_code}"
                except Exception as exc:  # network: retry later
                    status, err = ("failed" if n["attempts"] >= 5 else "pending"), type(exc).__name__
            async with self._autocommit() as s:
                await s.execute(text("""UPDATE notifications SET status = :st, last_error = :e, provider_id = :p,
                                          sent_at = CASE WHEN :st = 'sent' THEN now() ELSE sent_at END WHERE id = :id"""),
                                {"st": status, "e": err, "p": provider_id, "id": n["id"]})
        return len(rows)

    async def run(self) -> None:
        """Probes, relay and maintenance run as independent loops so slow DB round trips in one
        never stall the others. All coordination is in the database (leases), so several worker
        processes can run side by side."""
        self.running = True
        self._inflight: set[asyncio.Task] = set()
        log.info("worker started")
        await asyncio.gather(
            self._loop("probe", self.probe_due, 1.0),
            self._loop("relay", self._relay_step, 1.0),
            self._loop("maintenance", self._maintenance_step, 5.0),
            self._loop("notifications", self.send_notifications, 5.0),
        )


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    settings = get_settings()
    settings.require()
    # Every in-flight delivery finalizes on its own connection; size the pool so finalize never waits for one.
    engine = make_engine(settings.database_url, settings.db_schema, pre_ping=False,
                         pool_size=int(os.getenv("DB_POOL_SIZE", str(GLOBAL_POOL + 4))))
    # Start only when the schema is ready (protocol: worker starts only if DB ready).
    while True:
        try:
            async with engine.connect() as conn:
                await conn.execute(text("SELECT 1 FROM intents LIMIT 1"))
            break
        except Exception as exc:
            log.warning("database not ready (%s); retrying", type(exc).__name__)
            await asyncio.sleep(3)
    worker = Worker(async_sessionmaker(engine, expire_on_commit=False))
    try:
        await worker.run()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
