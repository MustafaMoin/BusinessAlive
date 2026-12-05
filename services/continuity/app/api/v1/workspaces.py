"""Tenant-scoped workspace API (FR-03, FR-04, FR-13..FR-19). Every query filters by workspace_id."""
import base64
import csv
import io
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import JSONResponse
from sqlalchemy import and_, case, func, select, text, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import primary_client
from app.api.deps import TenantCtx, tenant
from app.api.v1.public import invalidate_slug_cache
from app.core.errors import ApiError
from app.db import get_db
from app.models import AuditEvent, DeliveryAttempt, Incident, Integration, Intent, Probe
from app.models.schemas import (AttemptOut, AuditOut, AuditPage, DemoFault, DemoState, IncidentDetail,
                                IncidentEvent, IncidentExport, IncidentOut, IncidentPage, IntegrationOut, IntegrationPatch,
                                IntentDetail, IntentPage, IntentRow, Overview, Reason)

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["workspaces"])

PENDING = ("PENDING", "DELIVERING", "RETRY_WAIT")
WINDOWS = {"1h": timedelta(hours=1), "24h": timedelta(hours=24), "7d": timedelta(days=7), "30d": timedelta(days=30)}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def audit(db: AsyncSession, ctx: TenantCtx, action: str, target_type: str, target_id: Optional[str],
          metadata: Optional[dict] = None) -> None:
    db.add(AuditEvent(workspace_id=ctx.workspace.id, actor_user_id=ctx.user.id, actor_kind="user",
                      action=action, target_type=target_type, target_id=target_id,
                      correlation_id=uuid.uuid4(), event_metadata=metadata or {}))


def _encode_cursor(ts: datetime, rid: uuid.UUID) -> str:
    return base64.urlsafe_b64encode(f"{ts.isoformat()}|{rid}".encode()).decode()


def _decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        ts, rid = base64.urlsafe_b64decode(cursor.encode()).decode().split("|")
        return datetime.fromisoformat(ts), uuid.UUID(rid)
    except Exception:
        raise ApiError(422, "BAD_CURSOR", "Invalid cursor")


async def _integration(db: AsyncSession, ctx: TenantCtx) -> Integration:
    integ = (await db.execute(select(Integration).where(Integration.workspace_id == ctx.workspace.id)
                              .order_by(Integration.adapter_key).limit(1))).scalar_one_or_none()
    if integ is None:
        raise ApiError(404, "NOT_FOUND", "No integration configured")
    return integ


def _integration_out(i: Integration, role: str = "viewer") -> IntegrationOut:
    show = role in ("owner", "operator")
    return IntegrationOut(id=i.id, name=i.adapter_key, enabled=i.enabled, health=i.health,
                          last_probe_at=i.last_probe_at, kind=i.kind,
                          webhook_url=i.webhook_url if show else None, health_url=i.health_url if show else None)


async def compute_overview(db: AsyncSession, workspace_id: uuid.UUID, start: datetime, end: datetime,
                           integration_id: Optional[uuid.UUID] = None,
                           created_upto: Optional[datetime] = None) -> Overview:
    conds = [Intent.workspace_id == workspace_id, Intent.created_at >= start, Intent.created_at <= (created_upto or end)]
    if integration_id:
        conds.append(Intent.integration_id == integration_id)
    s = Intent.status
    row = (await db.execute(select(
        func.count(Intent.id),
        func.count(case((s == "DELIVERED", 1))),
        func.count(case((s.in_(PENDING), 1))),
        func.count(case((s == "NEEDS_REVIEW", 1))),
        func.count(case((s == "REVIEWED", 1))),
        func.min(case((s.in_(PENDING + ("NEEDS_REVIEW",)), Intent.created_at))),
    ).where(and_(*conds)))).one()
    integ = (await db.execute(select(Integration).where(Integration.workspace_id == workspace_id)
                              .order_by(Integration.adapter_key).limit(1))).scalar_one_or_none()
    oldest = row[5]
    return Overview(
        health=integ.health if integ else "UNKNOWN",
        last_probe_at=integ.last_probe_at if integ else None,
        accepted=row[0], delivered=row[1], pending=row[2], needs_review=row[3], reviewed=row[4],
        oldest_pending_seconds=max(0, int((now_utc() - oldest).total_seconds())) if oldest else None,
        window_start=start, window_end=end,
    )


# --- Overview (FR-15) ---
@router.get("/overview", response_model=Overview)
async def overview(window: str = Query("24h"), ctx: TenantCtx = Depends(tenant()),
                   db: AsyncSession = Depends(get_db)):
    if window not in WINDOWS:
        raise ApiError(422, "BAD_WINDOW", f"window must be one of {', '.join(WINDOWS)}")
    end = now_utc()
    return await compute_overview(db, ctx.workspace.id, end - WINDOWS[window], end)


# --- Integration (FR-04, FR-05) ---
@router.get("/integration", response_model=IntegrationOut)
async def get_integration(ctx: TenantCtx = Depends(tenant()), db: AsyncSession = Depends(get_db)):
    return _integration_out(await _integration(db, ctx), ctx.role)


@router.patch("/integration", response_model=IntegrationOut)
async def patch_integration(body: IntegrationPatch, ctx: TenantCtx = Depends(tenant("owner", write=True)),
                            db: AsyncSession = Depends(get_db)):
    integ = await _integration(db, ctx)
    before = integ.enabled
    integ.enabled = body.enabled
    audit(db, ctx, "integration.enabled_changed", "integration", str(integ.id),
          {"from": before, "to": body.enabled})
    await db.commit()
    invalidate_slug_cache()  # intake in this process sees the change immediately
    return _integration_out(integ, ctx.role)


@router.post("/integration/probe", response_model=IntegrationOut, status_code=202)
async def request_probe(ctx: TenantCtx = Depends(tenant("owner", "operator", write=True)),
                        db: AsyncSession = Depends(get_db)):
    """Schedules an immediate probe; the worker runs it (probes never overlap per integration)."""
    integ = await _integration(db, ctx)
    integ.next_probe_at = now_utc()
    audit(db, ctx, "integration.probe_requested", "integration", str(integ.id))
    await db.commit()
    return _integration_out(integ, ctx.role)


# --- Intents (FR-13, FR-18) ---
@router.get("/intents", response_model=IntentPage)
async def list_intents(
    status: Optional[str] = None, kind: Optional[str] = None, reference: Optional[str] = None,
    window: str = Query("7d"), cursor: Optional[str] = None, limit: int = Query(25, ge=1, le=100),
    ctx: TenantCtx = Depends(tenant()), db: AsyncSession = Depends(get_db),
):
    if window not in WINDOWS:
        raise ApiError(422, "BAD_WINDOW", f"window must be one of {', '.join(WINDOWS)}")
    q = select(Intent).where(and_(Intent.workspace_id == ctx.workspace.id,
                                  Intent.created_at >= now_utc() - WINDOWS[window]))
    if status:
        q = q.where(Intent.status == status)
    if kind:
        q = q.where(Intent.kind == kind)
    if reference:
        try:
            q = q.where(Intent.id == uuid.UUID(reference.strip()))
        except ValueError:
            return IntentPage(items=[], next_cursor=None)
    if cursor:
        ts, rid = _decode_cursor(cursor)
        q = q.where(tuple_(Intent.created_at, Intent.id) < tuple_(ts, rid))
    rows = (await db.execute(q.order_by(Intent.created_at.desc(), Intent.id.desc()).limit(limit + 1))).scalars().all()
    next_cursor = _encode_cursor(rows[limit - 1].created_at, rows[limit - 1].id) if len(rows) > limit else None
    show = ctx.role in ("owner", "operator")
    items = [IntentRow.model_validate(r).model_copy(update={"customer": _customer(r.payload) if show else None})
             for r in rows[:limit]]
    return IntentPage(items=items, next_cursor=next_cursor)


CUSTOMER_FIELDS = ("name", "service", "preferred_date", "subject", "item_reference")


def _customer(payload: dict) -> dict:
    return {k: payload[k] for k in CUSTOMER_FIELDS if k in payload}


async def incident_window(db: AsyncSession, workspace_id: uuid.UUID, inc: Incident) -> tuple[datetime, datetime]:
    """The one definition of an incident's requests, used by the detail page, the time machine and proof reports:
    received from the first failed check (or the opening) up to the recovery cutoff (or close, or now)."""
    first_fail = (await db.execute(select(func.min(Probe.observed_at)).where(and_(
        Probe.workspace_id == workspace_id, Probe.integration_id == inc.integration_id, Probe.healthy.is_(False),
        Probe.observed_at >= inc.opened_at - timedelta(minutes=5), Probe.observed_at <= inc.opened_at)))).scalar()
    return first_fail or inc.opened_at, inc.recovery_cutoff or inc.closed_at or now_utc()


async def _intent(db: AsyncSession, ctx: TenantCtx, intent_id: uuid.UUID) -> Intent:
    intent = (await db.execute(select(Intent).where(and_(
        Intent.id == intent_id, Intent.workspace_id == ctx.workspace.id))
        .execution_options(populate_existing=True))).scalar_one_or_none()
    if intent is None:
        raise ApiError(404, "NOT_FOUND", "Request not found")
    return intent


async def _detail(db: AsyncSession, ctx: TenantCtx, intent: Intent) -> IntentDetail:
    attempts = (await db.execute(select(DeliveryAttempt).where(and_(
        DeliveryAttempt.workspace_id == ctx.workspace.id, DeliveryAttempt.intent_id == intent.id))
        .order_by(DeliveryAttempt.attempt_no, DeliveryAttempt.started_at))).scalars().all()
    return IntentDetail(
        record=IntentRow.model_validate(intent),
        attempts=[AttemptOut.model_validate(a) for a in attempts],
        payload=intent.payload if ctx.role in ("owner", "operator") else None,  # viewers never see PII
        last_error_code=intent.last_error_code, review_reason=intent.review_reason,
    )


@router.get("/intents/{intent_id}", response_model=IntentDetail)
async def intent_detail(intent_id: uuid.UUID, ctx: TenantCtx = Depends(tenant()), db: AsyncSession = Depends(get_db)):
    return await _detail(db, ctx, await _intent(db, ctx, intent_id))


@router.post("/intents/{intent_id}/retry", response_model=IntentRow)
async def retry_intent(intent_id: uuid.UUID, body: Reason,
                       ctx: TenantCtx = Depends(tenant("owner", "operator", write=True)),
                       db: AsyncSession = Depends(get_db)):
    await _intent(db, ctx, intent_id)
    # Conditional transition: same intent ID and hash, fresh retry budget.
    res = await db.execute(update(Intent).where(and_(
        Intent.id == intent_id, Intent.workspace_id == ctx.workspace.id, Intent.status == "NEEDS_REVIEW",
    )).values(status="PENDING", attempts=0, next_attempt_at=now_utc(), last_error_code=None, updated_at=now_utc()))
    if res.rowcount != 1:
        await db.rollback()
        raise ApiError(409, "INVALID_STATE", "Only requests that need review can be retried")
    audit(db, ctx, "intent.retry_requested", "intent", str(intent_id), {"reason": body.reason})
    await db.commit()
    return IntentRow.model_validate(await _intent(db, ctx, intent_id))


@router.post("/intents/{intent_id}/review", response_model=IntentRow)
async def review_intent(intent_id: uuid.UUID, body: Reason,
                        ctx: TenantCtx = Depends(tenant("owner", "operator", write=True)),
                        db: AsyncSession = Depends(get_db)):
    await _intent(db, ctx, intent_id)
    res = await db.execute(update(Intent).where(and_(
        Intent.id == intent_id, Intent.workspace_id == ctx.workspace.id, Intent.status == "NEEDS_REVIEW",
    )).values(status="REVIEWED", reviewed_at=now_utc(), review_reason=body.reason, updated_at=now_utc()))
    if res.rowcount != 1:
        await db.rollback()
        raise ApiError(409, "INVALID_STATE", "Only requests that need review can be marked reviewed")
    audit(db, ctx, "intent.marked_reviewed", "intent", str(intent_id), {"reason": body.reason})
    await db.commit()
    return IntentRow.model_validate(await _intent(db, ctx, intent_id))


# --- Incidents (FR-14, FR-19) ---
@router.get("/incidents", response_model=IncidentPage)
async def list_incidents(cursor: Optional[str] = None, limit: int = Query(25, ge=1, le=100),
                         ctx: TenantCtx = Depends(tenant()), db: AsyncSession = Depends(get_db)):
    q = select(Incident).where(Incident.workspace_id == ctx.workspace.id)
    if cursor:
        ts, rid = _decode_cursor(cursor)
        q = q.where(tuple_(Incident.opened_at, Incident.id) < tuple_(ts, rid))
    rows = (await db.execute(q.order_by(Incident.opened_at.desc(), Incident.id.desc()).limit(limit + 1))).scalars().all()
    nc = _encode_cursor(rows[limit - 1].opened_at, rows[limit - 1].id) if len(rows) > limit else None
    return IncidentPage(items=[IncidentOut.model_validate(r) for r in rows[:limit]], next_cursor=nc)


async def _incident_detail(db: AsyncSession, ctx: TenantCtx, incident_id: uuid.UUID) -> IncidentDetail:
    inc = (await db.execute(select(Incident).where(and_(
        Incident.id == incident_id, Incident.workspace_id == ctx.workspace.id)))).scalar_one_or_none()
    if inc is None:
        raise ApiError(404, "NOT_FOUND", "Incident not found")
    start, cutoff = await incident_window(db, ctx.workspace.id, inc)
    metrics = await compute_overview(db, ctx.workspace.id, start, inc.closed_at or now_utc(),
                                     integration_id=inc.integration_id, created_upto=cutoff)
    events = [IncidentEvent(at=inc.opened_at, code="OPENED",
                            description="Primary marked offline after consecutive failed probes.")]
    first_fail = (await db.execute(select(func.min(Probe.observed_at)).where(and_(
        Probe.workspace_id == ctx.workspace.id, Probe.integration_id == inc.integration_id,
        Probe.healthy.is_(False), Probe.observed_at >= inc.opened_at - timedelta(minutes=5),
        Probe.observed_at <= inc.opened_at)))).scalar()
    if first_fail:
        events.insert(0, IncidentEvent(at=first_fail, code="FIRST_FAILED_PROBE",
                                       description="First failed probe observed (detection, not true outage onset)."))
    if inc.recovery_cutoff:
        events.append(IncidentEvent(at=inc.recovery_cutoff, code="RECOVERING",
                                    description="Primary answered again; replaying requests received up to this time."))
    if inc.closed_at:
        label = "with some requests reviewed, not delivered" if inc.status == "CLOSED_WITH_REVIEW" else "all backlog delivered"
        events.append(IncidentEvent(at=inc.closed_at, code=inc.status, description=f"Incident closed ({label})."))
    return IncidentDetail(incident=IncidentOut.model_validate(inc), metrics=metrics, events=events)


@router.get("/incidents/{incident_id}", response_model=IncidentDetail)
async def incident_detail(incident_id: uuid.UUID, ctx: TenantCtx = Depends(tenant()),
                          db: AsyncSession = Depends(get_db)):
    return await _incident_detail(db, ctx, incident_id)


def csv_safe(value) -> str:
    """Neutralize spreadsheet formula injection (cells starting with = + - @ tab CR)."""
    s = "" if value is None else str(value)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


@router.get("/incidents/{incident_id}/export", response_model=None,
            responses={200: {"model": IncidentExport,
                             "content": {"text/csv": {"schema": {"type": "string"}}}}})
async def incident_export(incident_id: uuid.UUID, format: str = Query("json", pattern="^(json|csv)$"),
                          ctx: TenantCtx = Depends(tenant("owner", "operator")),
                          db: AsyncSession = Depends(get_db)):
    """Incident report (JSON or CSV) without customer PII: references, statuses and timestamps only."""
    detail = await _incident_detail(db, ctx, incident_id)
    upto = detail.incident.recovery_cutoff or detail.incident.closed_at or now_utc()
    rows = (await db.execute(select(Intent.id, Intent.kind, Intent.status, Intent.created_at, Intent.acknowledged_at)
                             .where(and_(Intent.workspace_id == ctx.workspace.id,
                                         Intent.integration_id == detail.incident.integration_id,
                                         Intent.created_at >= detail.metrics.window_start,
                                         Intent.created_at <= upto))
                             .order_by(Intent.created_at))).all()
    report = {
        "generated_at": now_utc().isoformat(), "workspace": ctx.workspace.slug,
        "incident": json.loads(detail.incident.model_dump_json()),
        "metrics": json.loads(detail.metrics.model_dump_json()),
        "events": [json.loads(e.model_dump_json()) for e in detail.events],
        "requests": [{"reference": str(r.id), "kind": r.kind, "status": r.status,
                      "received_at": r.created_at.isoformat(),
                      "acknowledged_at": r.acknowledged_at.isoformat() if r.acknowledged_at else None} for r in rows],
        "note": "Observed data from the continuity store. Delivered means passed to the primary system, "
                "not confirmed by the business.",
    }
    audit(db, ctx, "incident.exported", "incident", str(incident_id), {"format": format})
    await db.commit()
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        m = report["metrics"]
        w.writerow(["# incident", csv_safe(report["incident"]["id"]), csv_safe(report["incident"]["status"])])
        w.writerow(["# counts", f"accepted={m['accepted']}", f"delivered={m['delivered']}", f"pending={m['pending']}",
                    f"needs_review={m['needs_review']}", f"reviewed={m['reviewed']}"])
        w.writerow(["reference", "kind", "status", "received_at", "acknowledged_at"])
        for r in report["requests"]:
            w.writerow([csv_safe(r[k]) for k in ("reference", "kind", "status", "received_at", "acknowledged_at")])
        return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="incident-{incident_id}.csv"'})
    return JSONResponse(report, headers={"Content-Disposition": f'attachment; filename="incident-{incident_id}.json"'})


# --- Audit (FR-16) ---
# Metadata keys safe to show in the UI: enumerated values only, never free-text reasons or addresses.
AUDIT_SAFE_KEYS = {"from", "to", "mode", "count", "status", "format", "verdict", "enabled"}


@router.get("/audit", response_model=AuditPage)
async def list_audit(cursor: Optional[str] = None, limit: int = Query(50, ge=1, le=200),
                     ctx: TenantCtx = Depends(tenant("owner", "operator")), db: AsyncSession = Depends(get_db)):
    q = select(AuditEvent).where(AuditEvent.workspace_id == ctx.workspace.id)
    if cursor:
        ts, rid = _decode_cursor(cursor)
        q = q.where(tuple_(AuditEvent.occurred_at, AuditEvent.id) < tuple_(ts, rid))
    rows = (await db.execute(q.order_by(AuditEvent.occurred_at.desc(), AuditEvent.id.desc()).limit(limit + 1))).scalars().all()
    nc = _encode_cursor(rows[limit - 1].occurred_at, rows[limit - 1].id) if len(rows) > limit else None
    items = [AuditOut(id=r.id, action=r.action, actor_kind=r.actor_kind, target_type=r.target_type,
                      target_id=r.target_id, correlation_id=r.correlation_id, occurred_at=r.occurred_at,
                      metadata={k: v for k, v in (r.event_metadata or {}).items() if k in AUDIT_SAFE_KEYS
                                and isinstance(v, (str, int, bool))})
             for r in rows[:limit]]
    return AuditPage(items=items, next_cursor=nc)


# --- Demo controls (FR-17): demo workspaces only, server-side adapter secret ---
def _require_demo(ctx: TenantCtx) -> None:
    if not ctx.workspace.demo:
        raise ApiError(404, "NOT_FOUND", "Demo controls are only available in demo workspaces")


async def _demo_state(db: AsyncSession, ctx: TenantCtx) -> DemoState:
    recent = (await db.execute(select(Intent).where(Intent.workspace_id == ctx.workspace.id)
                               .order_by(Intent.created_at.desc()).limit(20))).scalars().all()
    armed = bool((await db.execute(text("SELECT crash_next FROM demo_controls WHERE workspace_id = :w"),
                                   {"w": ctx.workspace.id})).scalar())
    rows = [IntentRow.model_validate(r) for r in recent]
    try:
        st = await primary_client.demo_state(str(ctx.workspace.id))
        return DemoState(offline=bool(st.get("offline")), primary_count=st.get("primary_count"),
                         mode=st.get("mode", "normal"), records=rows, worker_crash_armed=armed)
    except (httpx.HTTPError, ValueError):
        # Primary process unreachable: report that honestly; do not invent a count.
        return DemoState(offline=True, primary_count=None, mode="unreachable", records=rows,
                         worker_crash_armed=armed)


@router.get("/demo", response_model=DemoState)
async def demo_get(ctx: TenantCtx = Depends(tenant("owner", "operator")), db: AsyncSession = Depends(get_db)):
    _require_demo(ctx)
    return await _demo_state(db, ctx)


@router.post("/demo/fault", response_model=DemoState)
async def demo_fault(body: DemoFault, ctx: TenantCtx = Depends(tenant("owner", "operator", write=True)),
                     db: AsyncSession = Depends(get_db)):
    _require_demo(ctx)
    if body.mode in ("worker_crash_next", "restore"):
        # Continuity-side chaos: the worker abandons its next claimed delivery for this workspace (simulated
        # process death); the lease must expire and another attempt must deliver without a duplicate.
        await db.execute(text("""INSERT INTO demo_controls (workspace_id, crash_next) VALUES (:w, :v)
                                 ON CONFLICT (workspace_id) DO UPDATE SET crash_next = EXCLUDED.crash_next"""),
                         {"w": ctx.workspace.id, "v": body.mode == "worker_crash_next"})
    if body.mode != "worker_crash_next":
        try:
            await primary_client.demo_fault(str(ctx.workspace.id), body.mode)
        except httpx.HTTPError:
            raise ApiError(502, "PRIMARY_UNREACHABLE", "The demo primary service is not reachable")
    audit(db, ctx, "demo.fault_set", "demo", str(ctx.workspace.id), {"mode": body.mode})
    await db.commit()
    return await _demo_state(db, ctx)
