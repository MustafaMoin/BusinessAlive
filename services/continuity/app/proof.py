"""Continuity Proof Engine.

A proof report is a set of *measured* facts from the continuity store (and, where the adapter supports it, the
primary store), plus the head of the workspace's tamper-evident audit chain, signed with Ed25519.
Anyone holding the public key (GET /api/v1/public/proof/key) can verify a report offline; the
verify endpoint also checks that the report and its chain head exist on this server.

No value in a report is estimated except `impact.estimated_value_preserved`, which is labelled as an
owner-supplied assumption.
"""
import base64
import hashlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Optional

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import compute_payload_hash
from app.core.config import get_settings

REPORT_VERSION = 1
GENESIS = "0" * 64


# --- keys -----------------------------------------------------------------------------------

def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


@lru_cache()
def signing_key() -> Ed25519PrivateKey:
    s = get_settings()
    if s.proof_signing_key:
        seed = _unb64(s.proof_signing_key)
    else:
        seed = HKDF(algorithm=hashes.SHA256(), length=32, salt=b"businessalive",
                    info=b"businessalive-proof-ed25519-v1").derive(s.secret_key.encode("utf-8"))
    return Ed25519PrivateKey.from_private_bytes(seed)


def public_key_raw() -> bytes:
    return signing_key().public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def key_id() -> str:
    return hashlib.sha256(public_key_raw()).hexdigest()[:16]


def _norm(v):
    """JSON numbers must survive a JavaScript round trip: JS prints 30.0 as 30, so integral floats become ints."""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, dict):
        return {k: _norm(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_norm(x) for x in v]
    return v


def canonical(report: dict) -> bytes:
    return json.dumps(_norm(report), sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def sign(report: dict) -> str:
    return _b64(signing_key().sign(canonical(report)))


def verify_signature(report: dict, signature: str, public_key_b64: Optional[str] = None) -> bool:
    try:
        raw = _unb64(public_key_b64) if public_key_b64 else public_key_raw()
        Ed25519PublicKey.from_public_bytes(raw).verify(_unb64(signature), canonical(report))
        return True
    except Exception:
        return False


# --- audit chain ----------------------------------------------------------------------------

async def chain_status(db: AsyncSession, workspace_id: uuid.UUID) -> dict:
    """Recompute every hash in SQL (same function the trigger uses) and check sequence + links."""
    row = (await db.execute(text("""
        WITH c AS (
          SELECT seq, hash, prev_hash,
                 ba_audit_hash(prev_hash, seq, id, workspace_id, actor_kind, action, target_type, target_id,
                               correlation_id, metadata, occurred_at) AS calc,
                 lag(hash) OVER (ORDER BY seq) AS prev_actual, lag(seq) OVER (ORDER BY seq) AS prev_seq
          FROM audit_events WHERE workspace_id = :ws)
        SELECT count(*) AS n, max(seq) AS head_seq,
               count(*) FILTER (WHERE calc <> hash) AS bad_hash,
               count(*) FILTER (WHERE seq > 1 AND (prev_actual IS DISTINCT FROM prev_hash OR prev_seq <> seq - 1)) AS bad_link,
               count(*) FILTER (WHERE seq = 1 AND prev_hash <> :genesis) AS bad_genesis,
               count(*) FILTER (WHERE seq = 1) AS genesis_count
        FROM c"""), {"ws": workspace_id, "genesis": GENESIS})).mappings().one()
    head = (await db.execute(text("SELECT hash FROM audit_events WHERE workspace_id = :ws ORDER BY seq DESC LIMIT 1"),
                             {"ws": workspace_id})).scalar()
    n = row["n"] or 0
    intact = (row["bad_hash"] == 0 and row["bad_link"] == 0 and row["bad_genesis"] == 0
              and (n == 0 or (row["genesis_count"] == 1 and row["head_seq"] == n)))
    return {"events": n, "head_seq": row["head_seq"] or 0, "head_hash": head or GENESIS, "intact": bool(intact),
            "problems": {"hash_mismatch": row["bad_hash"], "broken_links": row["bad_link"],
                         "bad_genesis": row["bad_genesis"]}}


# --- measurement ----------------------------------------------------------------------------

def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if dt else None


def _secs(a: Optional[datetime], b: Optional[datetime]) -> Optional[float]:
    return round((b - a).total_seconds(), 1) if a and b else None


async def measure(db: AsyncSession, workspace, *, incident_id: Optional[uuid.UUID] = None,
                  window: Optional[timedelta] = None, primary_verify=None) -> dict:
    """Build the unsigned report body. primary_verify(external_ids) -> dict | None (adapter capability)."""
    now = datetime.now(timezone.utc)
    ws = workspace.id
    incident = None
    if incident_id:
        incident = (await db.execute(text("""SELECT id, integration_id, status, opened_at, recovery_cutoff, closed_at
                                             FROM incidents WHERE id = :i AND workspace_id = :ws"""),
                                     {"i": incident_id, "ws": ws})).mappings().first()
        if incident is None:
            raise LookupError("incident not found")
        first_fail = (await db.execute(text("""SELECT min(observed_at) FROM probes WHERE workspace_id = :ws
                         AND integration_id = :g AND healthy = false
                         AND observed_at BETWEEN :a AND :b"""),
                                       {"ws": ws, "g": incident["integration_id"],
                                        "a": incident["opened_at"] - timedelta(minutes=5),
                                        "b": incident["opened_at"]})).scalar()
        start = first_fail or incident["opened_at"]
        end = incident["recovery_cutoff"] or incident["closed_at"] or now
        scope = {"type": "incident", "incident_id": str(incident["id"]), "incident_status": incident["status"],
                 "from": _iso(start), "to": _iso(end)}
        conds, params = "integration_id = :g AND created_at >= :a AND created_at <= :b", \
            {"g": incident["integration_id"], "a": start, "b": end}
    else:
        start, end = now - (window or timedelta(hours=24)), now
        scope = {"type": "window", "from": _iso(start), "to": _iso(end)}
        conds, params = "created_at >= :a AND created_at <= :b", {"a": start, "b": end}

    params["ws"] = ws
    c = (await db.execute(text(f"""
        SELECT count(*) AS accepted,
               count(*) FILTER (WHERE status = 'DELIVERED') AS delivered,
               count(*) FILTER (WHERE status = 'REVIEWED') AS reviewed,
               count(*) FILTER (WHERE status IN ('PENDING','DELIVERING','RETRY_WAIT')) AS pending,
               count(*) FILTER (WHERE status = 'NEEDS_REVIEW') AS needs_review,
               max(acknowledged_at) FILTER (WHERE status = 'DELIVERED') AS last_ack,
               max(extract(epoch FROM acknowledged_at - created_at)) FILTER (WHERE status = 'DELIVERED') AS max_lag,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM acknowledged_at - created_at))
                   FILTER (WHERE status = 'DELIVERED') AS p50_lag,
               coalesce(sum(attempts), 0) AS attempts
        FROM intents WHERE workspace_id = :ws AND {conds}"""), params)).mappings().one()
    accepted = c["accepted"]
    accounted = c["delivered"] + c["reviewed"] + c["pending"] + c["needs_review"]

    delivered = [{"external_intent_id": str(r[0]), "payload_hash": r[1]} for r in (await db.execute(text(
        f"SELECT id, payload_hash FROM intents WHERE workspace_id = :ws AND status = 'DELIVERED' AND {conds}"),
        params)).all()]
    delivered_ids = delivered
    # Integrity: recompute each stored request's content hash (protocol §1). Detects payloads edited after intake.
    rows = (await db.execute(text(f"SELECT payload, payload_hash, integration_id FROM intents "
                                  f"WHERE workspace_id = :ws AND {conds}"), params)).all()
    altered = sum(1 for p, h, g in rows if compute_payload_hash(p, g) != h)
    if incident is None:
        open_incidents = (await db.execute(text("SELECT count(*) FROM incidents WHERE workspace_id = :ws "
                                                "AND closed_at IS NULL"), {"ws": ws})).scalar()
        older_waiting = (await db.execute(text("""SELECT count(*) FROM intents WHERE workspace_id = :ws AND created_at < :a
                                                  AND status IN ('PENDING','DELIVERING','RETRY_WAIT','NEEDS_REVIEW')"""),
                                          {"ws": ws, "a": start})).scalar()
    pv = None
    if primary_verify is not None:
        try:
            pv = await primary_verify(delivered)
        except Exception:
            pv = None
    primary = ({"verified_by": "adapter", "delivered_checked": len(delivered_ids), "records_found": pv["found"],
                "duplicate_records": pv["duplicates"], "payload_hash_mismatches": pv["hash_mismatches"]}
               if pv else {"verified_by": "not_available", "delivered_checked": len(delivered_ids),
                           "records_found": None, "duplicate_records": None, "payload_hash_mismatches": None})

    recovery = {"recovery_started_at": None, "backlog_drained_at": None, "drain_seconds": None,
                "detection_seconds": None, "outage_observed_seconds": None}
    if incident:
        recovery.update({
            "outage_detected_at": _iso(incident["opened_at"]),
            "detection_seconds": _secs(start, incident["opened_at"]),
            "recovery_started_at": _iso(incident["recovery_cutoff"]),
            "outage_observed_seconds": _secs(start, incident["recovery_cutoff"]),
            "backlog_drained_at": _iso(c["last_ack"]) if c["pending"] == 0 and c["needs_review"] == 0 else None,
            "drain_seconds": (_secs(incident["recovery_cutoff"], c["last_ack"])
                              if incident["recovery_cutoff"] and c["last_ack"] and c["last_ack"] > incident["recovery_cutoff"]
                              and c["pending"] == 0 and c["needs_review"] == 0 else None),
            "incident_closed_at": _iso(incident["closed_at"]),
        })
    recovery["p50_request_lag_seconds"] = round(float(c["p50_lag"]), 1) if c["p50_lag"] is not None else None
    recovery["max_request_lag_seconds"] = round(float(c["max_lag"]), 1) if c["max_lag"] is not None else None

    chain = await chain_status(db, ws)
    impact = {"basis": "owner_supplied_average_value", "average_request_value_cents": workspace.avg_request_value_cents,
              "currency": workspace.currency,
              "estimated_value_preserved_cents": (accepted * workspace.avg_request_value_cents
                                                  if workspace.avg_request_value_cents is not None else None),
              "note": "Estimate only: requests saved during this scope multiplied by the owner's own average value. "
                      "It is not earned revenue."}

    def check(cid, label, ok):
        return {"id": cid, "label": label, "result": "pass" if ok is True else "fail" if ok is False else "not_verifiable"}

    # A window report is only "complete" if no incident is open and nothing older is still waiting.
    incident_closed = (open_incidents == 0 and older_waiting == 0) if incident is None \
        else incident["status"] in ("CLOSED", "CLOSED_WITH_REVIEW")
    checks = [
        check("requests_unaltered", "Every saved request is unchanged since intake (content hash recomputed)",
              (altered == 0 and accounted == accepted) if accepted else None),
        check("recovery_complete", "Nothing left waiting: all requests delivered or explicitly reviewed",
              (c["pending"] == 0 and c["needs_review"] == 0 and incident_closed) if accepted else None),
        check("no_duplicate_records", "The primary holds at most one record per request ID",
              (pv["duplicates"] == 0) if pv else None),
        check("primary_records_match", "Every delivered request exists in the primary with the same content hash",
              (pv["found"] == len(delivered_ids) and pv["hash_mismatches"] == 0) if pv else None),
        check("audit_chain_intact", "The tamper-evident audit chain verifies end to end", chain["intact"]),
    ]
    return {
        "version": REPORT_VERSION,
        "report_id": str(uuid.uuid4()),
        "generated_at": _iso(now),
        "workspace": {"slug": workspace.slug, "name": workspace.name, "demo": workspace.demo},
        "scope": scope,
        "requests": {"accepted": accepted, "delivered": c["delivered"], "reviewed_not_delivered": c["reviewed"],
                     "still_pending": c["pending"], "needs_review": c["needs_review"],
                     "unaccounted": accepted - accounted, "altered": altered,
                     "delivery_attempts": int(c["attempts"])},
        "primary": primary,
        "recovery": recovery,
        "audit_chain": {"events": chain["events"], "head_seq": chain["head_seq"], "head_hash": chain["head_hash"],
                        "intact": chain["intact"]},
        "impact": impact,
        "checks": checks,
        "verdict": ("verified" if all(x["result"] == "pass" for x in checks)
                    else "issues_found" if any(x["result"] == "fail" for x in checks) else "partially_verified"),
        "signing": {"algorithm": "Ed25519", "key_id": key_id(),
                    "canonicalization": "JSON, sorted keys, compact separators, UTF-8, integral numbers written without a fraction"},
    }
