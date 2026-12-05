"""Workspace features added in ADR-0003: impact settings, proof engine, outage time machine,
outage inbox, alert outbox, chaos burst. Every query is tenant-scoped."""
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app import primary_client, proof
from app.api.deps import TenantCtx, tenant
from app.api.v1.workspaces import WINDOWS, _incident_detail, _require_demo, audit, incident_window
from app.api.v1.public import services_for
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db import get_db
from app.models import Incident, Intent, Notification, ProofReport
from app.models.schemas import (ChainStatus, DemoBurst, InboxItem, IntentRow, NotificationOut, ProofCreate,
                                ProofOut, ProofSummary, Timeline, TimelineIntent, TimelinePoint,
                                TimelineTransition, WorkspaceSettingsOut, WorkspaceSettingsPatch)

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["workspaces"])


def _settings_out(ws, role: str = "owner") -> WorkspaceSettingsOut:
    s = get_settings()
    return WorkspaceSettingsOut(name=ws.name, slug=ws.slug, demo=ws.demo, sandbox=ws.sandbox, expires_at=ws.expires_at,
                                avg_request_value_cents=ws.avg_request_value_cents, currency=ws.currency,
                                alert_email=ws.alert_email if role in ("owner", "operator") else None,
                                services=services_for(ws), plan=ws.plan,
                                email_provider_configured=bool(s.resend_api_key and s.alert_from_email))


# --- settings / impact ------------------------------------------------------------------------
@router.get("/settings", response_model=WorkspaceSettingsOut)
async def get_settings_(ctx: TenantCtx = Depends(tenant())):
    return _settings_out(ctx.workspace, ctx.role)


@router.patch("/settings", response_model=WorkspaceSettingsOut)
async def patch_settings(body: WorkspaceSettingsPatch, ctx: TenantCtx = Depends(tenant("owner", write=True)),
                         db: AsyncSession = Depends(get_db)):
    ws = await db.merge(ctx.workspace)
    changed = {}
    if body.name is not None:
        if ws.demo:
            raise ApiError(403, "DEMO_WORKSPACE", "Demo workspace names are fixed.")
        ws.name = " ".join(body.name.split())
        changed["name"] = "changed"
    if body.services is not None:
        if ws.demo:
            raise ApiError(403, "DEMO_WORKSPACE", "Demo workspace services are fixed.")
        ws.services = body.services
        changed["services"] = len(body.services)
    if body.avg_request_value_cents is not None:
        ws.avg_request_value_cents = body.avg_request_value_cents
        changed["avg_request_value_cents"] = body.avg_request_value_cents
    if body.currency is not None:
        ws.currency = body.currency
        changed["currency"] = body.currency
    if body.clear_alert_email:
        ws.alert_email = None
        changed["alert_email"] = "cleared"
    elif body.alert_email is not None:
        ws.alert_email = str(body.alert_email).lower()
        changed["alert_email"] = "set"  # never put the address itself in the audit chain
    if not changed:
        raise ApiError(422, "VALIDATION_ERROR", "Nothing to change.")
    audit(db, ctx, "workspace.settings_changed", "workspace", str(ws.id), changed)
    await db.commit()
    from app.api.v1.public import invalidate_slug_cache
    invalidate_slug_cache()
    return _settings_out(ws)


# --- proof engine -----------------------------------------------------------------------------
def _proof_out(r: ProofReport) -> ProofOut:
    return ProofOut(id=r.id, report=r.report, signature=r.signature, key_id=r.key_id,
                    public_key=proof._b64(proof.public_key_raw()), share_path=f"/verify/{r.id}")


@router.post("/proof", response_model=ProofOut, status_code=201)
async def create_proof(body: ProofCreate, ctx: TenantCtx = Depends(tenant("owner", "operator", write=True)),
                       db: AsyncSession = Depends(get_db)):
    verify = None
    if ctx.workspace.demo:
        tenant_key = str(ctx.workspace.id)

        async def verify(items):
            return await primary_client.demo_verify(tenant_key, items)
    try:
        report = await proof.measure(db, ctx.workspace, incident_id=body.incident_id,
                                     window=WINDOWS[body.window] if body.window else None, primary_verify=verify)
    except LookupError:
        raise ApiError(404, "NOT_FOUND", "Incident not found")
    sig = proof.sign(report)
    rid = uuid.UUID(report["report_id"])
    row = ProofReport(id=rid, workspace_id=ctx.workspace.id, scope_type=report["scope"]["type"],
                      scope_id=body.incident_id, report=report, signature=sig, key_id=proof.key_id())
    db.add(row)
    audit(db, ctx, "proof.generated", "proof_report", str(rid), {"verdict": report["verdict"]})
    await db.commit()
    return _proof_out(row)


@router.get("/proof", response_model=list[ProofSummary])
async def list_proofs(ctx: TenantCtx = Depends(tenant()), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(ProofReport).where(ProofReport.workspace_id == ctx.workspace.id)
                             .order_by(ProofReport.created_at.desc()).limit(50))).scalars().all()
    return [ProofSummary(id=r.id, created_at=r.created_at, scope_type=r.scope_type, scope_id=r.scope_id,
                         verdict=r.report.get("verdict", "unknown"), accepted=r.report["requests"]["accepted"],
                         key_id=r.key_id) for r in rows]


@router.get("/proof/{report_id}", response_model=ProofOut)
async def get_proof(report_id: uuid.UUID, ctx: TenantCtx = Depends(tenant()), db: AsyncSession = Depends(get_db)):
    r = (await db.execute(select(ProofReport).where(and_(ProofReport.id == report_id,
                                                         ProofReport.workspace_id == ctx.workspace.id)))).scalar_one_or_none()
    if r is None:
        raise ApiError(404, "NOT_FOUND", "Report not found")
    return _proof_out(r)


@router.get("/audit/verify", response_model=ChainStatus)
async def verify_chain(ctx: TenantCtx = Depends(tenant("owner", "operator")), db: AsyncSession = Depends(get_db)):
    return ChainStatus(**await proof.chain_status(db, ctx.workspace.id))


# --- outage time machine ------------------------------------------------------------------------
@router.get("/incidents/{incident_id}/timeline", response_model=Timeline)
async def incident_timeline(incident_id: uuid.UUID, ctx: TenantCtx = Depends(tenant()),
                            db: AsyncSession = Depends(get_db)):
    detail = await _incident_detail(db, ctx, incident_id)
    inc = detail.incident
    now = datetime.now(timezone.utc)
    start = min(e.at for e in detail.events) - timedelta(seconds=30)
    last_ack = (await db.execute(text("""SELECT max(acknowledged_at) FROM intents WHERE workspace_id = :ws
                   AND integration_id = :g AND created_at >= :a AND created_at <= :b"""),
                                 {"ws": ctx.workspace.id, "g": inc.integration_id, "a": start,
                                  "b": inc.recovery_cutoff or now})).scalar()
    end = max([t for t in (inc.closed_at, last_ack, inc.recovery_cutoff) if t] or [now]) + timedelta(seconds=30)
    if not inc.closed_at:
        end = max(end, now)
    probes = (await db.execute(text("""SELECT observed_at, healthy FROM probes WHERE workspace_id = :ws
                 AND integration_id = :g AND observed_at BETWEEN :a AND :b ORDER BY observed_at LIMIT 2000"""),
                               {"ws": ctx.workspace.id, "g": inc.integration_id, "a": start, "b": end})).all()
    trans = (await db.execute(text("""SELECT occurred_at, metadata FROM audit_events WHERE workspace_id = :ws
                 AND action = 'integration.health_changed' AND target_id = :g
                 AND occurred_at BETWEEN :a AND :b ORDER BY seq"""),
                              {"ws": ctx.workspace.id, "g": str(inc.integration_id), "a": start, "b": end})).all()
    # Same request set as the incident's backlog and its proof report (incident_window).
    inc_row = (await db.execute(select(Incident).where(Incident.id == inc.id))).scalar_one()
    w_start, w_end = await incident_window(db, ctx.workspace.id, inc_row)
    intents = (await db.execute(select(Intent.id, Intent.created_at, Intent.acknowledged_at, Intent.reviewed_at,
                                       Intent.status).where(and_(
        Intent.workspace_id == ctx.workspace.id, Intent.integration_id == inc.integration_id,
        Intent.created_at >= w_start, Intent.created_at <= w_end)).order_by(Intent.created_at).limit(2000))).all()
    return Timeline(
        start=start, end=end,
        probes=[TimelinePoint(at=p.observed_at, healthy=p.healthy) for p in probes],
        transitions=[TimelineTransition(at=t.occurred_at, to=t.metadata.get("to", "?"),
                                        **{"from": t.metadata.get("from")}) for t in trans],
        intents=[TimelineIntent(id=i.id, created_at=i.created_at, acknowledged_at=i.acknowledged_at,
                                reviewed_at=i.reviewed_at, status=i.status) for i in intents],
        events=detail.events,
    )


# --- outage inbox (mobile-first manual handling) -----------------------------------------------
INBOX_FIELDS = ("name", "email", "service", "preferred_date", "note", "subject", "item_reference", "quantity")


@router.get("/inbox", response_model=list[InboxItem])
async def outage_inbox(limit: int = Query(50, ge=1, le=200),
                       ctx: TenantCtx = Depends(tenant("owner", "operator")), db: AsyncSession = Depends(get_db)):
    """Requests still waiting (or held for review), with the customer details an owner needs to call back."""
    rows = (await db.execute(select(Intent).where(and_(
        Intent.workspace_id == ctx.workspace.id,
        Intent.status.in_(("PENDING", "DELIVERING", "RETRY_WAIT", "NEEDS_REVIEW"))))
        .order_by(Intent.created_at).limit(limit))).scalars().all()
    return [InboxItem(id=r.id, kind=r.kind, status=r.status, created_at=r.created_at, attempts=r.attempts,
                      last_error_code=r.last_error_code,
                      customer={k: r.payload[k] for k in INBOX_FIELDS if k in r.payload}) for r in rows]


# --- alert outbox ------------------------------------------------------------------------------
@router.get("/notifications", response_model=list[NotificationOut])
async def list_notifications(ctx: TenantCtx = Depends(tenant("owner", "operator")),
                             db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Notification).where(Notification.workspace_id == ctx.workspace.id)
                             .order_by(Notification.created_at.desc()).limit(50))).scalars().all()
    return [NotificationOut.model_validate(r) for r in rows]


# --- chaos: burst of synthetic customers -------------------------------------------------------
@router.post("/demo/burst", response_model=list[IntentRow])
async def demo_burst(body: DemoBurst, ctx: TenantCtx = Depends(tenant("owner", "operator", write=True)),
                     db: AsyncSession = Depends(get_db)):
    """Submit N synthetic bookings through the real intake path (same validation, hash and commit)."""
    _require_demo(ctx)
    from app.api.v1.public import DEMO_SERVICES, create_intent
    from app.models import AuditEvent
    from app.models.schemas import NOTICE_VERSION
    ws_id, user_id, slug = ctx.workspace.id, ctx.user.id, ctx.workspace.slug  # read before the session is reset
    if ctx.workspace.sandbox:
        # Anonymous visitors own sandboxes: bound how much synthetic data one can create.
        from app.core import ratelimit
        ratelimit.hit(("burst", str(ws_id)), 6, 60, "Too many bursts. Wait a minute.")
        held = (await db.execute(select(func.count()).select_from(Intent).where(Intent.workspace_id == ws_id))).scalar()
        if held + body.count > get_settings().sandbox_max_intents:
            raise ApiError(429, "SANDBOX_FULL", "This sandbox holds the maximum number of requests. Start a new one.")
    made = []
    for i in range(body.count):
        payload = {"kind": "booking", "name": f"Synthetic customer {i + 1:02d}", "email": "synthetic@example.com",
                   "consent": True, "notice_version": NOTICE_VERSION, "service": DEMO_SERVICES[i % len(DEMO_SERVICES)],
                   "preferred_date": (datetime.now(timezone.utc) + timedelta(days=7 + i % 14)).date().isoformat()}
        made.append(await create_intent(db, slug, payload, uuid.uuid4()))
    db.add(AuditEvent(workspace_id=ws_id, actor_user_id=user_id, actor_kind="user", action="demo.burst",
                      target_type="demo", target_id=str(ws_id), correlation_id=uuid.uuid4(),
                      event_metadata={"count": body.count}))
    await db.commit()
    rows = (await db.execute(select(Intent).where(Intent.id.in_(made)))).scalars().all()
    return [IntentRow.model_validate(r) for r in rows]
