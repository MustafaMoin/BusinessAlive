"""Real accounts (ADR-0005): self-serve signup, team invitations, password change, booking-system connection."""
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Request, Response
from pydantic import EmailStr, Field, field_validator
from sqlalchemy import and_, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SESSION_COOKIE, TenantCtx, csrf_for, csrf_protected, tenant
from app.api.v1.auth import _session_out
from app.api.v1.public import invalidate_slug_cache
from app.api.v1.workspaces import _integration_out as integration_out, audit
from app.core import ratelimit, webhook
from app.core.auth import generate_token, hash_password, sha256_hex, verify_password
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db import get_db
from app.models import AuditEvent, Integration, Invite, Membership, Session, User, Workspace
from app.models.schemas import IntegrationOut, SessionOut, Strict
from pydantic import BaseModel

router = APIRouter(tags=["accounts"])
INVITE_DAYS = 7


# --- schemas ----------------------------------------------------------------------------------------
class _Password(Strict):
    password: str = Field(min_length=10, max_length=256)

    @field_validator("password")
    @classmethod
    def _strong(cls, v: str) -> str:
        if v.strip() != v or len(set(v)) < 5:
            raise ValueError("Use at least 10 characters, without leading or trailing spaces.")
        return v


class SignupIn(_Password):
    email: EmailStr = Field(max_length=254)
    business_name: str = Field(min_length=2, max_length=80)

    @field_validator("business_name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Enter your business name.")
        return v


class AcceptInviteIn(_Password):
    token: str = Field(min_length=20, max_length=200)
    email: EmailStr = Field(max_length=254)


class PasswordChangeIn(Strict):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=10, max_length=256)


class InviteCreate(Strict):
    role: Literal["owner", "operator", "viewer"]


class InviteOut(BaseModel):
    id: uuid.UUID
    role: str
    created_at: datetime
    expires_at: datetime
    state: Literal["pending", "accepted", "revoked", "expired"]
    link: Optional[str] = None  # only in the create response; the token is never stored


class InvitePreview(BaseModel):
    workspace_name: str
    role: str


class MemberOut(BaseModel):
    user_id: uuid.UUID
    email: str
    role: str
    you: bool


class ConnectionIn(Strict):
    webhook_url: str = Field(min_length=10, max_length=500)
    health_url: Optional[str] = Field(default=None, max_length=500)


class ConnectionOut(BaseModel):
    integration: IntegrationOut
    signing_secret: Optional[str] = None  # shown once, when created or rotated


class ConnectionTest(BaseModel):
    ok: bool
    status_code: Optional[int]
    message: str


# --- helpers ----------------------------------------------------------------------------------------
def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:30].strip("-") or "business"
    return f"{base}-{secrets.token_hex(2)}"


async def _start_session(db: AsyncSession, user_id: uuid.UUID, response: Response) -> Session:
    s = get_settings()
    token = generate_token()
    token_hash = sha256_hex(token)
    session = Session(token_hash=token_hash, user_id=user_id, csrf_hash=sha256_hex(csrf_for(token_hash)),
                      expires_at=datetime.now(timezone.utc) + timedelta(seconds=s.session_max_age_seconds))
    db.add(session)
    await db.commit()
    response.set_cookie(SESSION_COOKIE, token, httponly=True, samesite="lax", secure=s.cookie_secure,
                        max_age=s.session_max_age_seconds, path="/")
    return session


def _invite_state(i: Invite, now: datetime) -> str:
    if i.revoked_at:
        return "revoked"
    if i.accepted_at:
        return "accepted"
    return "expired" if i.expires_at <= now else "pending"


# --- signup -----------------------------------------------------------------------------------------
@router.post("/auth/signup", response_model=SessionOut, status_code=201)
async def signup(body: SignupIn, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    """Create a business workspace with its owner. Starts unconnected: requests are saved and handled in the inbox."""
    s = get_settings()
    if not s.signup_enabled:
        raise ApiError(404, "NOT_FOUND", "Sign-up is not open on this server")
    if request.headers.get("x-requested-with", "").lower() != "businessalive":
        raise ApiError(403, "CSRF_FAILED", "Missing request header")
    ratelimit.hit(("signup", ratelimit.client_ip(request)), s.signup_per_ip_per_hour, 3600,
                  "Too many sign-ups from this network. Try again in an hour.")
    email = body.email.lower()
    if (await db.execute(select(User.id).where(User.email == email))).first():
        raise ApiError(409, "EMAIL_TAKEN", "An account with this email already exists. Sign in instead.")
    user_id, ws_id = uuid.uuid4(), uuid.uuid4()
    db.add(User(id=user_id, email=email, password_hash=hash_password(body.password)))
    db.add(Workspace(id=ws_id, slug=_slugify(body.business_name), name=body.business_name, demo=False,
                     services=["Appointment"], plan="free"))
    await db.flush()
    db.add(Membership(workspace_id=ws_id, user_id=user_id, role="owner"))
    db.add(Integration(workspace_id=ws_id, adapter_key="booking-system", secret_ref="none", kind="inbox",
                       enabled=True, health="UNKNOWN"))
    db.add(AuditEvent(workspace_id=ws_id, actor_user_id=user_id, actor_kind="user", action="workspace.created",
                      target_type="workspace", target_id=str(ws_id), correlation_id=uuid.uuid4(),
                      event_metadata={"plan": "free"}))
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise ApiError(409, "EMAIL_TAKEN", "An account with this email already exists. Sign in instead.")
    session = await _start_session(db, user_id, response)
    return await _session_out(db, session)


# --- password -----------------------------------------------------------------------------------------
@router.post("/auth/password", status_code=204)
async def change_password(body: PasswordChangeIn, response: Response, session: Session = Depends(csrf_protected),
                          db: AsyncSession = Depends(get_db)):
    _Password(password=body.new_password)  # same strength rule as sign-up
    user = (await db.execute(select(User).where(User.id == session.user_id))).scalar_one()
    if not verify_password(body.current_password, user.password_hash):
        raise ApiError(400, "WRONG_PASSWORD", "Your current password is incorrect.")
    user.password_hash = hash_password(body.new_password)
    now = datetime.now(timezone.utc)
    # Sign out every other session for this user.
    await db.execute(update(Session).where(and_(Session.user_id == user.id, Session.token_hash != session.token_hash,
                                                Session.revoked_at.is_(None))).values(revoked_at=now))
    m = (await db.execute(select(Membership).where(Membership.user_id == user.id))).scalars().first()
    if m:
        db.add(AuditEvent(workspace_id=m.workspace_id, actor_user_id=user.id, actor_kind="user",
                          action="user.password_changed", target_type="user", target_id=str(user.id),
                          correlation_id=uuid.uuid4(), event_metadata={}))
    await db.commit()
    response.status_code = 204
    return response


# --- team ---------------------------------------------------------------------------------------------
@router.get("/workspaces/{workspace_id}/members", response_model=list[MemberOut])
async def list_members(ctx: TenantCtx = Depends(tenant("owner", "operator")), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(User.id, User.email, Membership.role).join(Membership, Membership.user_id == User.id)
                             .where(Membership.workspace_id == ctx.workspace.id).order_by(User.email))).all()
    return [MemberOut(user_id=r[0], email=r[1], role=r[2], you=r[0] == ctx.user.id) for r in rows]


@router.delete("/workspaces/{workspace_id}/members/{user_id}", status_code=204)
async def remove_member(user_id: uuid.UUID, response: Response, ctx: TenantCtx = Depends(tenant("owner", write=True)),
                        db: AsyncSession = Depends(get_db)):
    if user_id == ctx.user.id:
        raise ApiError(422, "CANNOT_REMOVE_SELF", "You cannot remove yourself.")
    m = (await db.execute(select(Membership).where(and_(Membership.workspace_id == ctx.workspace.id,
                                                        Membership.user_id == user_id)))).scalar_one_or_none()
    if m is None:
        raise ApiError(404, "NOT_FOUND", "Member not found")
    await db.delete(m)
    await db.execute(update(Session).where(and_(Session.user_id == user_id, Session.revoked_at.is_(None)))
                     .values(revoked_at=datetime.now(timezone.utc)))
    audit(db, ctx, "member.removed", "user", str(user_id), {"role": m.role})
    await db.commit()
    response.status_code = 204
    return response


@router.get("/workspaces/{workspace_id}/invites", response_model=list[InviteOut])
async def list_invites(ctx: TenantCtx = Depends(tenant("owner")), db: AsyncSession = Depends(get_db)):
    now = datetime.now(timezone.utc)
    rows = (await db.execute(select(Invite).where(Invite.workspace_id == ctx.workspace.id)
                             .order_by(Invite.created_at.desc()).limit(50))).scalars().all()
    return [InviteOut(id=i.id, role=i.role, created_at=i.created_at, expires_at=i.expires_at,
                      state=_invite_state(i, now)) for i in rows]


@router.post("/workspaces/{workspace_id}/invites", response_model=InviteOut, status_code=201)
async def create_invite(body: InviteCreate, ctx: TenantCtx = Depends(tenant("owner", write=True)),
                        db: AsyncSession = Depends(get_db)):
    if ctx.workspace.sandbox:
        raise ApiError(403, "SANDBOX", "Sandboxes cannot invite people.")
    pending = (await db.execute(select(func.count()).select_from(Invite).where(and_(
        Invite.workspace_id == ctx.workspace.id, Invite.accepted_at.is_(None), Invite.revoked_at.is_(None),
        Invite.expires_at > datetime.now(timezone.utc))))).scalar()
    if pending >= 20:
        raise ApiError(429, "TOO_MANY_INVITES", "Revoke unused invitations before creating more.")
    token = secrets.token_urlsafe(32)
    inv = Invite(id=uuid.uuid4(), workspace_id=ctx.workspace.id, role=body.role, token_hash=sha256_hex(token),
                 created_by=ctx.user.id, expires_at=datetime.now(timezone.utc) + timedelta(days=INVITE_DAYS))
    db.add(inv)
    audit(db, ctx, "invite.created", "invite", str(inv.id), {"role": body.role})
    await db.commit()
    link = f"{get_settings().public_app_url.rstrip('/')}/join#{token}"  # fragment: never sent to servers or logs
    return InviteOut(id=inv.id, role=inv.role, created_at=inv.created_at, expires_at=inv.expires_at,
                     state="pending", link=link)


@router.delete("/workspaces/{workspace_id}/invites/{invite_id}", status_code=204)
async def revoke_invite(invite_id: uuid.UUID, response: Response, ctx: TenantCtx = Depends(tenant("owner", write=True)),
                        db: AsyncSession = Depends(get_db)):
    inv = (await db.execute(select(Invite).where(and_(Invite.id == invite_id, Invite.workspace_id == ctx.workspace.id))
                            )).scalar_one_or_none()
    if inv is None:
        raise ApiError(404, "NOT_FOUND", "Invitation not found")
    if not inv.accepted_at and not inv.revoked_at:
        inv.revoked_at = datetime.now(timezone.utc)
        audit(db, ctx, "invite.revoked", "invite", str(inv.id), {"role": inv.role})
        await db.commit()
    response.status_code = 204
    return response


async def _open_invite(db: AsyncSession, token: str) -> Invite:
    inv = (await db.execute(select(Invite).where(Invite.token_hash == sha256_hex(token)))).scalar_one_or_none()
    if inv is None or _invite_state(inv, datetime.now(timezone.utc)) != "pending":
        raise ApiError(410, "INVITE_INVALID", "This invitation link is no longer valid. Ask for a new one.")
    return inv


@router.post("/auth/invite-preview", response_model=InvitePreview)
async def invite_preview(body: dict, request: Request, db: AsyncSession = Depends(get_db)):
    ratelimit.hit(("invite", ratelimit.client_ip(request)), 30, 60, "Too many attempts. Wait a minute.")
    token = body.get("token") if isinstance(body, dict) else None
    if not isinstance(token, str) or not 20 <= len(token) <= 200:
        raise ApiError(410, "INVITE_INVALID", "This invitation link is no longer valid. Ask for a new one.")
    inv = await _open_invite(db, token)
    ws = (await db.execute(select(Workspace).where(Workspace.id == inv.workspace_id))).scalar_one()
    return InvitePreview(workspace_name=ws.name, role=inv.role)


@router.post("/auth/accept-invite", response_model=SessionOut, status_code=201)
async def accept_invite(body: AcceptInviteIn, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    ratelimit.hit(("invite", ratelimit.client_ip(request)), 30, 60, "Too many attempts. Wait a minute.")
    inv = await _open_invite(db, body.token)
    email = body.email.lower()
    if (await db.execute(select(User.id).where(User.email == email))).first():
        raise ApiError(409, "EMAIL_TAKEN", "This email already has a BusinessAlive account; use a different email.")
    user_id = uuid.uuid4()
    db.add(User(id=user_id, email=email, password_hash=hash_password(body.password)))
    await db.flush()
    db.add(Membership(workspace_id=inv.workspace_id, user_id=user_id, role=inv.role))
    inv.accepted_at = datetime.now(timezone.utc)
    db.add(AuditEvent(workspace_id=inv.workspace_id, actor_user_id=user_id, actor_kind="user",
                      action="invite.accepted", target_type="invite", target_id=str(inv.id),
                      correlation_id=uuid.uuid4(), event_metadata={"role": inv.role}))
    await db.flush()
    session = await _start_session(db, user_id, response)
    return await _session_out(db, session)


# --- booking-system connection --------------------------------------------------------------------------
async def _integration(db: AsyncSession, ctx: TenantCtx) -> Integration:
    i = (await db.execute(select(Integration).where(Integration.workspace_id == ctx.workspace.id)
                          .order_by(Integration.adapter_key).limit(1))).scalar_one_or_none()
    if i is None:
        raise ApiError(404, "NOT_FOUND", "Integration not found")
    return i


@router.put("/workspaces/{workspace_id}/integration/connection", response_model=ConnectionOut)
async def connect_webhook(body: ConnectionIn, ctx: TenantCtx = Depends(tenant("owner", write=True)),
                          db: AsyncSession = Depends(get_db)):
    if ctx.workspace.demo:
        raise ApiError(403, "DEMO_WORKSPACE", "Demo workspaces use the built-in demo booking system.")
    try:
        url = await webhook.validate(body.webhook_url)
        health = await webhook.validate(body.health_url) if body.health_url else None
    except webhook.UnsafeUrl as e:
        raise ApiError(422, "UNSAFE_URL", str(e))
    i = await _integration(db, ctx)
    secret = None
    if i.kind != "webhook" or not i.secret_enc:
        secret = webhook.new_secret()
        i.secret_enc = webhook.seal(secret)
    i.kind, i.webhook_url, i.health_url = "webhook", url, health
    i.health, i.failure_streak, i.success_streak = "UNKNOWN", 0, 0
    i.next_probe_at = datetime.now(timezone.utc)
    audit(db, ctx, "integration.connected", "integration", str(i.id), {"kind": "webhook"})
    await db.commit()
    invalidate_slug_cache()
    return ConnectionOut(integration=integration_out(i, ctx.role), signing_secret=secret)


@router.post("/workspaces/{workspace_id}/integration/connection/rotate-secret", response_model=ConnectionOut)
async def rotate_secret(ctx: TenantCtx = Depends(tenant("owner", write=True)), db: AsyncSession = Depends(get_db)):
    i = await _integration(db, ctx)
    if i.kind != "webhook":
        raise ApiError(422, "NOT_CONNECTED", "Connect a webhook first.")
    secret = webhook.new_secret()
    i.secret_enc = webhook.seal(secret)
    audit(db, ctx, "integration.secret_rotated", "integration", str(i.id), {"kind": "webhook"})
    await db.commit()
    return ConnectionOut(integration=integration_out(i, ctx.role), signing_secret=secret)


@router.delete("/workspaces/{workspace_id}/integration/connection", response_model=ConnectionOut)
async def disconnect(ctx: TenantCtx = Depends(tenant("owner", write=True)), db: AsyncSession = Depends(get_db)):
    if ctx.workspace.demo:
        raise ApiError(403, "DEMO_WORKSPACE", "Demo workspaces use the built-in demo booking system.")
    i = await _integration(db, ctx)
    i.kind, i.webhook_url, i.health_url, i.secret_enc = "inbox", None, None, None
    i.health, i.failure_streak, i.success_streak = "UNKNOWN", 0, 0
    audit(db, ctx, "integration.disconnected", "integration", str(i.id), {"kind": "inbox"})
    await db.commit()
    return ConnectionOut(integration=integration_out(i, ctx.role))


@router.post("/workspaces/{workspace_id}/integration/connection/test", response_model=ConnectionTest)
async def test_connection(request: Request, ctx: TenantCtx = Depends(tenant("owner", "operator", write=True)),
                          db: AsyncSession = Depends(get_db)):
    ratelimit.hit(("conn-test", str(ctx.workspace.id)), 10, 60, "Too many tests. Wait a minute.")
    i = await _integration(db, ctx)
    if i.kind != "webhook":
        raise ApiError(422, "NOT_CONNECTED", "Connect your booking system first.")
    r = await webhook.probe(i.health_url or i.webhook_url, timeout=5)
    if r.error_code == "UNSAFE_URL":
        return ConnectionTest(ok=False, status_code=None, message="The address no longer resolves to a public server.")
    if r.outcome == "ACK":
        return ConnectionTest(ok=True, status_code=r.response_code,
                              message=f"Reachable: your server answered HTTP {r.response_code} in {r.latency_ms} ms.")
    reason = {"TIMEOUT": "it did not answer within 5 seconds", "CONNECT_ERROR": "the connection failed"}.get(
        r.error_code or "", f"it answered {r.error_code}")
    return ConnectionTest(ok=False, status_code=r.response_code, message=f"Not reachable: {reason}.")
