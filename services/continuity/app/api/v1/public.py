"""Public intake and receipt lookup (FR-06, FR-07, FR-08, FR-09).

Intake commits to the continuity store before returning 202 and never calls the primary.
"""
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Body, Depends, Header, Request, Response
from sqlalchemy import and_, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import (CanonicalizationError, canonical_payload, compute_payload_hash,
                           generate_receipt_token, hash_receipt_token)
from app.core import ratelimit
from app.core.config import get_settings
from app.core.errors import ApiError
from app import db as dbmod
from app.db import get_db
from app.models import Integration, Intent, Workspace
from app.models.schemas import (NOTICE_VERSION, IntakeAck, IntentInput, PublicBusiness, Receipt,
                                ReceiptLookup)

router = APIRouter(prefix="/public", tags=["public"])

# Synthetic demo catalogue (P0 has no service configuration UI).
DEMO_SERVICES = ["Initial consultation", "Brand strategy session", "UX design workshop",
                 "Sprint planning", "Technical review"]

STATUS_MESSAGES = {
    "PENDING": "Saved. Waiting to be passed to the business.",
    "DELIVERING": "Saved. Passing your request to the business now.",
    "RETRY_WAIT": "Saved. The business system is not reachable yet; we will keep trying.",
    "DELIVERED": "Passed to the business. They have not confirmed a booking yet.",
    "NEEDS_REVIEW": "Saved. A team member needs to review this request.",
    "REVIEWED": "Reviewed by the business team. It was not passed on automatically.",
}

# --- Minimal in-process rate limiter (P0; per process, not shared across replicas) ---------
def _rate_limit(request: Request, slug: str) -> None:
    ratelimit.hit(("public", ratelimit.client_ip(request), slug), get_settings().intake_rate_per_minute, 60,
                  "Too many requests. Please wait a minute and try again.")


async def _workspace_and_integration(db: AsyncSession, slug: str):
    row = (await db.execute(
        select(Workspace, Integration).join(Integration, Integration.workspace_id == Workspace.id)
        .where(Workspace.slug == slug).order_by(Integration.adapter_key).limit(1)
    )).first()
    if row is None:
        raise ApiError(404, "NOT_FOUND", "Business not found")
    ws = row[0]
    if ws.sandbox and ws.expires_at and ws.expires_at <= datetime.now(timezone.utc):
        # The worker no longer delivers for an expired sandbox, so do not accept requests it would strand.
        raise ApiError(410, "SANDBOX_EXPIRED", "This demo sandbox has expired.")
    return row


# Slug -> (workspace_id, integration_id, enabled). Short TTL keeps intake to one DB round trip;
# PATCH /integration in this process invalidates immediately, other processes within SLUG_TTL seconds.
SLUG_TTL = 5.0
_slug_cache: dict[str, tuple[float, uuid.UUID, uuid.UUID, bool, tuple]] = {}


def services_for(ws) -> list[str]:
    """The booking form's service list: the owner's own, or the demo catalogue for demo workspaces."""
    # Workspaces created before ADR-0005 have no list and keep the original catalogue; sign-up sets its own.
    return list(ws.services) if ws.services else DEMO_SERVICES


def invalidate_slug_cache() -> None:
    _slug_cache.clear()


async def _intake_target(db: AsyncSession, slug: str) -> tuple[uuid.UUID, uuid.UUID, bool, tuple]:
    hit = _slug_cache.get(slug)
    if hit and time.monotonic() - hit[0] < SLUG_TTL:
        return hit[1], hit[2], hit[3], hit[4]
    ws, integ = await _workspace_and_integration(db, slug)
    target = (ws.id, integ.id, integ.enabled, tuple(services_for(ws)))  # read before rollback expires them
    await db.rollback()  # release the connection before the autocommit insert
    _slug_cache[slug] = (time.monotonic(), *target)
    return target


async def insert_intent(stmt):
    """Single-statement autocommit INSERT ... ON CONFLICT DO NOTHING RETURNING id.

    Postgres commits an autocommit statement before it returns its result, so a returned id means the
    request is durable. One network round trip instead of BEGIN + INSERT + COMMIT. Returns None when
    the (workspace_id, client_key) row already exists, otherwise the (id, created_at) row.
    """
    async with dbmod.engine.connect() as conn:
        conn = await conn.execution_options(isolation_level="AUTOCOMMIT")
        return (await conn.execute(stmt)).one_or_none()


@router.get("/{slug}", response_model=PublicBusiness)
async def get_business(slug: str, db: AsyncSession = Depends(get_db)):
    ws, integ = await _workspace_and_integration(db, slug)
    return PublicBusiness(name=ws.name, slug=ws.slug, health=integ.health, enabled=integ.enabled,
                          services=services_for(ws), notice_version=NOTICE_VERSION)


def _ack(intent: Intent, token: str) -> IntakeAck:
    return IntakeAck(reference=intent.id, status=intent.status, received_at=intent.created_at,
                     message=STATUS_MESSAGES[intent.status], receipt_token=token)


@router.post("/{slug}/intents", status_code=202, response_model=IntakeAck)
async def submit_intent(
    slug: str,
    request: Request,
    body: IntentInput = Body(...),
    idempotency_key: uuid.UUID = Header(..., alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    _rate_limit(request, slug)
    try:
        ws_id, integ_id, enabled, services = await _intake_target(db, slug)
    except ApiError:
        raise
    except (OperationalError, DBAPIError, PoolTimeoutError, OSError, TimeoutError):
        raise ApiError(503, "STORAGE_UNAVAILABLE",
                       "We could not save your request. Please try again. No confirmation has been issued.",
                       headers={"Retry-After": "5"})
    if not enabled:
        raise ApiError(503, "INTAKE_DISABLED", "This business is not accepting requests here right now.")

    if body.kind == "booking" and body.service not in services:
        raise ApiError(422, "VALIDATION_ERROR", "Choose one of the listed services.")
    if body.notice_version != NOTICE_VERSION:
        raise ApiError(409, "NOTICE_CHANGED", "The privacy notice changed. Please reload the page.")

    try:
        payload = canonical_payload(body.model_dump(mode="json", exclude_none=True))
        payload_hash = compute_payload_hash(payload, integ_id)
    except CanonicalizationError:
        raise ApiError(422, "VALIDATION_ERROR", "Unsupported value in request.")

    now = datetime.now(timezone.utc)
    new_id = uuid.uuid4()
    version = settings.receipt_key_version
    new_token = generate_receipt_token(new_id, settings.receipt_hmac_secret, version)

    stmt = pg_insert(Intent).values(
        id=new_id, workspace_id=ws_id, integration_id=integ_id, client_key=idempotency_key,
        kind=body.kind, payload=payload, payload_hash=payload_hash,
        receipt_hash=hash_receipt_token(new_token), receipt_key_version=version,
        receipt_expires_at=now + timedelta(days=settings.receipt_ttl_days),
        status="PENDING", attempts=0, next_attempt_at=func.now(), created_at=func.now(), updated_at=func.now(),
    ).on_conflict_do_nothing(index_elements=["workspace_id", "client_key"]).returning(Intent.id, Intent.created_at)

    try:
        inserted = await insert_intent(stmt)  # committed when this returns (FR-06)
        if inserted is None:
            existing = (await db.execute(select(Intent).where(and_(
                Intent.workspace_id == ws_id, Intent.client_key == idempotency_key)))).scalar_one()
            if existing.payload_hash != payload_hash:
                await db.rollback()
                raise ApiError(409, "IDEMPOTENCY_CONFLICT",
                               "This request key was already used with different details. Start a new request.")
            token = generate_receipt_token(existing.id, settings.receipt_hmac_secret, existing.receipt_key_version)
            ack = _ack(existing, token)  # build before rollback expires the instance
            await db.rollback()
            return ack
    except ApiError:
        raise
    except (OperationalError, DBAPIError, PoolTimeoutError, OSError, TimeoutError):
        raise ApiError(503, "STORAGE_UNAVAILABLE",
                       "We could not save your request. Please try again. No confirmation has been issued.",
                       headers={"Retry-After": "5"})

    # Values are exactly what was committed above; no extra round trip needed.
    return IntakeAck(reference=new_id, status="PENDING", received_at=inserted.created_at,
                     message=STATUS_MESSAGES["PENDING"], receipt_token=new_token)


_INTENT_ADAPTER = None


async def create_intent(db: AsyncSession, slug: str, body_dict: dict, key: uuid.UUID) -> uuid.UUID:
    """Same validation, canonical hash and single-statement durable insert as the public endpoint.
    Used by the Chaos Lab burst so synthetic traffic exercises the real intake path."""
    global _INTENT_ADAPTER
    from pydantic import TypeAdapter
    if _INTENT_ADAPTER is None:
        _INTENT_ADAPTER = TypeAdapter(IntentInput)
    body = _INTENT_ADAPTER.validate_python(body_dict)
    settings = get_settings()
    ws_id, integ_id, enabled, _services = await _intake_target(db, slug)
    if not enabled:
        raise ApiError(503, "INTAKE_DISABLED", "Intake is disabled for this workspace.")
    payload = canonical_payload(body.model_dump(mode="json", exclude_none=True))
    now = datetime.now(timezone.utc)
    new_id = uuid.uuid4()
    token = generate_receipt_token(new_id, settings.receipt_hmac_secret, settings.receipt_key_version)
    stmt = pg_insert(Intent).values(
        id=new_id, workspace_id=ws_id, integration_id=integ_id, client_key=key, kind=body.kind, payload=payload,
        payload_hash=compute_payload_hash(payload, integ_id), receipt_hash=hash_receipt_token(token),
        receipt_key_version=settings.receipt_key_version,
        receipt_expires_at=now + timedelta(days=settings.receipt_ttl_days), status="PENDING", attempts=0,
        next_attempt_at=func.now(), created_at=func.now(), updated_at=func.now(),
    ).on_conflict_do_nothing(index_elements=["workspace_id", "client_key"]).returning(Intent.id, Intent.created_at)
    inserted = await insert_intent(stmt)
    if inserted is None:
        raise ApiError(409, "IDEMPOTENCY_CONFLICT", "Key already used.")
    return inserted.id


@router.post("/receipt", response_model=Receipt)
async def lookup_receipt(body: ReceiptLookup, request: Request, response: Response,
                         db: AsyncSession = Depends(get_db)):
    _rate_limit(request, "__receipt__")
    response.headers["Cache-Control"] = "no-store"
    intent = (await db.execute(select(Intent).where(and_(
        Intent.receipt_hash == hash_receipt_token(body.receipt_token),
        Intent.receipt_expires_at > datetime.now(timezone.utc),
    )))).scalar_one_or_none()
    if intent is None:
        raise ApiError(404, "RECEIPT_NOT_FOUND", "We could not find that receipt. It may have expired.")
    return Receipt(reference=intent.id, status=intent.status, received_at=intent.created_at,
                   message=STATUS_MESSAGES[intent.status])
