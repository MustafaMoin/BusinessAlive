"""Pydantic schemas aligned with contracts/openapi.yaml."""
import uuid
from datetime import date, datetime
from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, EmailStr, Field

Health = Literal["UNKNOWN", "ONLINE", "DEGRADED", "OFFLINE", "RECOVERING"]
IntentStatus = Literal["PENDING", "DELIVERING", "RETRY_WAIT", "DELIVERED", "NEEDS_REVIEW", "REVIEWED"]
Role = Literal["owner", "operator", "viewer"]

NOTICE_VERSION = "2026-12-v1"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- Auth ---
class LoginRequest(Strict):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class SessionOut(BaseModel):
    user_id: uuid.UUID
    workspace_id: uuid.UUID
    role: Role
    csrf_token: str
    # Additive display fields (ADR-0002)
    email: str
    workspace_name: str
    workspace_slug: str
    demo: bool
    sandbox: bool = False
    expires_at: Optional[datetime] = None


# --- Public intake (discriminated by kind) ---
class _IntentBase(Strict):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr = Field(max_length=254)
    consent: Literal[True]
    notice_version: str = Field(max_length=20)
    note: Optional[str] = Field(default=None, max_length=500)


class BookingIntent(_IntentBase):
    kind: Literal["booking"]
    service: str = Field(min_length=1, max_length=80)
    preferred_date: date


class InquiryIntent(_IntentBase):
    kind: Literal["inquiry"]
    subject: str = Field(min_length=1, max_length=120)


class OrderIntent(_IntentBase):
    kind: Literal["order"]
    item_reference: str = Field(min_length=1, max_length=80)
    quantity: int = Field(ge=1, le=100)


IntentInput = Annotated[Union[BookingIntent, InquiryIntent, OrderIntent], Field(discriminator="kind")]


class IntakeAck(BaseModel):
    reference: uuid.UUID
    status: IntentStatus
    received_at: datetime
    message: str
    receipt_token: str


class ReceiptLookup(Strict):
    receipt_token: str = Field(min_length=32, max_length=200)


class Receipt(BaseModel):
    reference: uuid.UUID
    status: IntentStatus
    received_at: datetime
    message: str


class PublicBusiness(BaseModel):
    name: str
    slug: str
    health: Health
    enabled: bool
    services: list[str]
    notice_version: str


# --- Workspace ---
class IntegrationOut(BaseModel):
    id: uuid.UUID
    name: str
    enabled: bool
    health: Health
    last_probe_at: Optional[datetime]


class IntegrationPatch(Strict):
    enabled: bool


class Overview(BaseModel):
    health: Health
    last_probe_at: Optional[datetime]
    accepted: int
    delivered: int
    pending: int
    needs_review: int
    reviewed: int
    oldest_pending_seconds: Optional[int]
    window_start: datetime
    window_end: datetime


class IntentRow(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    kind: str
    status: IntentStatus
    created_at: datetime
    attempts: int
    primary_id: Optional[str]


class AttemptOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    attempt_no: int
    started_at: datetime
    result: str
    error_code: Optional[str]


class IntentDetail(BaseModel):
    record: IntentRow
    attempts: list[AttemptOut]
    payload: Optional[dict]
    last_error_code: Optional[str] = None
    review_reason: Optional[str] = None


class IntentPage(BaseModel):
    items: list[IntentRow]
    next_cursor: Optional[str]


class Reason(Strict):
    reason: str = Field(min_length=3, max_length=500)


class IncidentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    integration_id: uuid.UUID
    status: str
    opened_at: datetime
    recovery_cutoff: Optional[datetime]
    closed_at: Optional[datetime]


class IncidentEvent(BaseModel):
    at: datetime
    code: str
    description: str


class IncidentDetail(BaseModel):
    incident: IncidentOut
    metrics: Overview
    events: list[IncidentEvent]


class ExportedRequest(BaseModel):
    reference: uuid.UUID
    kind: str
    status: IntentStatus
    received_at: datetime
    acknowledged_at: Optional[datetime]


class IncidentExport(IncidentDetail):
    """JSON export = IncidentDetail plus PII-free request rows (CSV variant via ?format=csv)."""
    generated_at: datetime
    workspace: str
    requests: list[ExportedRequest]
    note: str


class IncidentPage(BaseModel):
    items: list[IncidentOut]
    next_cursor: Optional[str]


class AuditOut(BaseModel):
    id: uuid.UUID
    action: str
    actor_kind: str
    target_type: str
    target_id: Optional[str]
    correlation_id: uuid.UUID
    occurred_at: datetime
    # Additive (ADR-0002 style): only enumerated, non-personal keys, used for readable labels.
    metadata: dict = {}


class AuditPage(BaseModel):
    items: list[AuditOut]
    next_cursor: Optional[str]


class DemoFault(Strict):
    # offline / restore / drop_next_response / conflict_next are contract modes (ADR-0002).
    # slow_next (primary answers after the worker's timeout) and worker_crash_next (worker dies after
    # claiming a delivery) are Chaos Lab additions (ADR-0003).
    mode: Literal["offline", "restore", "drop_next_response", "conflict_next", "slow_next", "worker_crash_next"]


class DemoState(BaseModel):
    offline: bool
    primary_count: Optional[int]
    mode: str
    records: list[IntentRow]
    worker_crash_armed: bool = False


class DemoBurst(Strict):
    count: int = Field(ge=1, le=25)


# --- Workspace settings / impact (FR-15 extension, ADR-0003) ---
class WorkspaceSettingsOut(BaseModel):
    name: str
    slug: str
    demo: bool
    sandbox: bool
    expires_at: Optional[datetime]
    avg_request_value_cents: Optional[int]
    currency: str
    alert_email: Optional[str]
    email_provider_configured: bool


class WorkspaceSettingsPatch(Strict):
    avg_request_value_cents: Optional[int] = Field(default=None, ge=0, le=100_000_000)
    currency: Optional[str] = Field(default=None, pattern=r"^[A-Z]{3}$")
    alert_email: Optional[EmailStr] = None
    clear_alert_email: bool = False


# --- Proof engine ---
class ProofCreate(Strict):
    incident_id: Optional[uuid.UUID] = None
    window: Optional[Literal["1h", "24h", "7d", "30d"]] = None


class ProofSummary(BaseModel):
    id: uuid.UUID
    created_at: datetime
    scope_type: str
    scope_id: Optional[uuid.UUID]
    verdict: str
    accepted: int
    key_id: str


class ProofOut(BaseModel):
    id: uuid.UUID
    report: dict
    signature: str
    key_id: str
    public_key: str
    share_path: str


class ProofVerifyIn(Strict):
    report: dict
    signature: str = Field(min_length=40, max_length=200)


class ProofVerifyOut(BaseModel):
    signature_valid: bool
    signed_by_this_server: bool
    report_on_record: bool
    chain_head_on_record: bool
    verdict: Optional[str]
    message: str


class ChainStatus(BaseModel):
    events: int
    head_seq: int
    head_hash: str
    intact: bool
    problems: dict


# --- Time machine ---
class TimelinePoint(BaseModel):
    at: datetime
    healthy: bool


class TimelineTransition(BaseModel):
    at: datetime
    to: str
    from_: Optional[str] = Field(default=None, alias="from")
    model_config = ConfigDict(populate_by_name=True)


class TimelineIntent(BaseModel):
    id: uuid.UUID
    created_at: datetime
    acknowledged_at: Optional[datetime]
    reviewed_at: Optional[datetime]
    status: IntentStatus


class Timeline(BaseModel):
    start: datetime
    end: datetime
    probes: list[TimelinePoint]
    transitions: list[TimelineTransition]
    intents: list[TimelineIntent]
    events: list["IncidentEvent"]


# --- Outage inbox / alerts ---
class InboxItem(BaseModel):
    id: uuid.UUID
    kind: str
    status: IntentStatus
    created_at: datetime
    attempts: int
    last_error_code: Optional[str]
    customer: dict


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    kind: str
    to_email: str
    subject: str
    status: str
    attempts: int
    last_error: Optional[str]
    created_at: datetime
    sent_at: Optional[datetime]


class PublicStatus(BaseModel):
    slug: str
    name: str
    health: Health
    accepting: bool
    primary_down: bool
    intake_path: str
    checked_at: Optional[datetime]


class HealthResponse(BaseModel):
    status: str
    timestamp: datetime
