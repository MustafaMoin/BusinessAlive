"""Public endpoints added in ADR-0003: embed status, proof key / verify / share, judge sandbox."""
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import and_, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app import proof
from app.api.deps import SESSION_COOKIE, csrf_for
from app.api.v1.public import _rate_limit, _workspace_and_integration
from app.core.auth import generate_token, hash_password, sha256_hex
from app.core import ratelimit
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db import get_db
from app.models import AuditEvent, Integration, Membership, ProofReport, Session, User, Workspace
from app.models.schemas import ProofOut, ProofVerifyIn, ProofVerifyOut, PublicStatus, SessionOut

router = APIRouter(prefix="/public", tags=["public"])
sandbox_router = APIRouter(tags=["sandbox"])

DOWN = ("OFFLINE", "DEGRADED", "RECOVERING")


# --- embed status (CORS: any origin, no credentials; see main.py middleware) -------------------
@router.get("/{slug}/status", response_model=PublicStatus)
async def public_status(slug: str, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    _rate_limit(request, f"status:{slug}")
    ws, integ = await _workspace_and_integration(db, slug)
    response.headers["Cache-Control"] = "public, max-age=10"
    return PublicStatus(slug=ws.slug, name=ws.name, health=integ.health, accepting=integ.enabled,
                        primary_down=integ.health in DOWN, intake_path=f"/b/{ws.slug}",
                        checked_at=integ.last_probe_at)


# --- proof: key, verify, share ------------------------------------------------------------------
@router.get("/proof/key")
async def proof_key():
    return {"algorithm": "Ed25519", "key_id": proof.key_id(), "public_key": proof._b64(proof.public_key_raw()),
            "canonicalization": "JSON, sorted keys, compact separators, UTF-8, integral numbers written without a fraction"}


@router.post("/proof/verify", response_model=ProofVerifyOut)
async def proof_verify(body: ProofVerifyIn, request: Request, db: AsyncSession = Depends(get_db)):
    _rate_limit(request, "proof-verify")
    valid = proof.verify_signature(body.report, body.signature)
    signing, chain = body.report.get("signing"), body.report.get("audit_chain")
    key_ok = isinstance(signing, dict) and signing.get("key_id") == proof.key_id()
    on_record = head_ok = False
    rid = body.report.get("report_id")
    try:
        rid = uuid.UUID(str(rid))
    except ValueError:
        rid = None
    if rid:
        rec = (await db.execute(select(ProofReport).where(ProofReport.id == rid))).scalar_one_or_none()
        on_record = bool(rec and rec.signature == body.signature)
        if rec:
            head = chain.get("head_hash") if isinstance(chain, dict) else None
            head_ok = isinstance(head, str) and len(head) <= 128 and (head == proof.GENESIS or bool((await db.execute(
                select(func.count()).select_from(AuditEvent).where(
                    and_(AuditEvent.workspace_id == rec.workspace_id, AuditEvent.hash == head)))).scalar()))
    if not valid:
        msg = "Signature does not match. The report was changed after it was signed, or it was not signed here."
    elif not on_record:
        msg = "Signature is valid for this server's key, but no matching report is on record."
    else:
        msg = "Authentic: signed by this BusinessAlive server, unchanged, and its audit-chain head is on record."
    return ProofVerifyOut(signature_valid=valid, signed_by_this_server=valid and key_ok, report_on_record=on_record,
                          chain_head_on_record=head_ok, verdict=body.report.get("verdict") if valid else None,
                          message=msg)


@router.get("/proof/{report_id}", response_model=ProofOut)
async def proof_public(report_id: uuid.UUID, request: Request, response: Response,
                       db: AsyncSession = Depends(get_db)):
    """Share link. Reports contain counts, timings and hashes only, never customer details."""
    _rate_limit(request, "proof-share")
    r = (await db.execute(select(ProofReport).where(ProofReport.id == report_id))).scalar_one_or_none()
    if r is None:
        raise ApiError(404, "NOT_FOUND", "Report not found")
    response.headers["Cache-Control"] = "no-store"
    return ProofOut(id=r.id, report=r.report, signature=r.signature, key_id=r.key_id,
                    public_key=proof._b64(proof.public_key_raw()), share_path=f"/verify/{r.id}")


# --- judge sandbox ------------------------------------------------------------------------------
def _sandbox_rate(request: Request) -> None:
    ratelimit.hit(("sandbox", ratelimit.client_ip(request)), get_settings().sandbox_per_ip_per_hour, 3600,
                  "Too many sandboxes from this network. Try again in an hour.")


@sandbox_router.post("/sandbox", response_model=SessionOut, status_code=201)
async def create_sandbox(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    """One click: a private synthetic workspace (own primary tenant, own faults) and a signed-in owner session."""
    s = get_settings()
    if not s.sandbox_enabled:
        raise ApiError(404, "NOT_FOUND", "Sandboxes are not enabled on this server")
    # Login-CSRF guard: a cross-site form cannot set this header, and a cross-site fetch with it needs a CORS
    # preflight that only the configured origins pass. Without it another site could swap the visitor's session.
    if request.headers.get("x-requested-with", "").lower() != "businessalive":
        raise ApiError(403, "CSRF_FAILED", "Missing request header")
    _sandbox_rate(request)
    now = datetime.now(timezone.utc)
    # Serialize sandbox creation so concurrent requests cannot overshoot the active cap.
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('ba_sandbox_create'))"))
    active = (await db.execute(select(func.count()).select_from(Workspace).where(
        and_(Workspace.sandbox.is_(True), Workspace.expires_at > now)))).scalar()
    if active >= s.sandbox_max_active:
        raise ApiError(503, "SANDBOX_CAPACITY", "All sandboxes are in use right now. Please try again shortly.")

    tag = secrets.token_hex(4)
    ws_id, user_id, integ_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    expires = now + timedelta(hours=s.sandbox_ttl_hours)
    db.add(Workspace(id=ws_id, slug=f"sbx-{tag}", name=f"Sandbox Studio {tag.upper()}", demo=True, sandbox=True,
                     expires_at=expires, avg_request_value_cents=4500, currency="USD"))
    db.add(User(id=user_id, email=f"sbx-{tag}@sandbox.businessalive.invalid",
                password_hash=hash_password(secrets.token_urlsafe(24))))  # never usable for password login
    await db.flush()
    db.add(Membership(workspace_id=ws_id, user_id=user_id, role="owner"))
    db.add(Integration(id=integ_id, workspace_id=ws_id, adapter_key="sandbox-primary",
                       secret_ref="env:PRIMARY_ADAPTER_SECRET", enabled=True, health="UNKNOWN"))
    token = generate_token()
    token_hash = sha256_hex(token)
    session_expiry = min(expires, now + timedelta(seconds=s.session_max_age_seconds))
    db.add(Session(token_hash=token_hash, user_id=user_id, csrf_hash=sha256_hex(csrf_for(token_hash)),
                   expires_at=session_expiry))
    await db.flush()
    db.add(AuditEvent(workspace_id=ws_id, actor_user_id=user_id, actor_kind="system", action="sandbox.created",
                      target_type="workspace", target_id=str(ws_id), correlation_id=uuid.uuid4(),
                      event_metadata={"expires_at": expires.isoformat()}))
    await db.commit()
    response.set_cookie(SESSION_COOKIE, token, httponly=True, samesite="lax", secure=s.cookie_secure,
                        max_age=int((session_expiry - now).total_seconds()), path="/")
    return SessionOut(user_id=user_id, workspace_id=ws_id, role="owner", csrf_token=csrf_for(token_hash),
                      email=f"sbx-{tag}@sandbox.businessalive.invalid", workspace_name=f"Sandbox Studio {tag.upper()}",
                      workspace_slug=f"sbx-{tag}", demo=True, sandbox=True, expires_at=expires)
