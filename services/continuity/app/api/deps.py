"""Session, tenant authorization and CSRF dependencies."""
import base64
import hashlib
import hmac
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from fastapi import Cookie, Depends, Header, Path
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import sha256_hex
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db import get_db
from app.models import Membership, Session, User, Workspace

SESSION_COOKIE = "ba_session"


def csrf_for(token_hash: str) -> str:
    """CSRF token derived from the session (never stored in plaintext; recomputable for /session)."""
    key = get_settings().secret_key.encode("utf-8")
    mac = hmac.new(key, f"csrf:{token_hash}".encode("utf-8"), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac).rstrip(b"=").decode("ascii")


async def current_session(
    ba_session: Optional[str] = Cookie(default=None),
    db: AsyncSession = Depends(get_db),
) -> Session:
    if not ba_session:
        raise ApiError(401, "UNAUTHENTICATED", "Sign in required")
    row = (await db.execute(select(Session).where(and_(
        Session.token_hash == sha256_hex(ba_session),
        Session.revoked_at.is_(None),
        Session.expires_at > datetime.now(timezone.utc),
    )))).scalar_one_or_none()
    if row is None:
        raise ApiError(401, "UNAUTHENTICATED", "Session expired or invalid")
    return row


def verify_csrf(session: Session, header_value: Optional[str]) -> None:
    if not header_value or not hmac.compare_digest(sha256_hex(header_value), session.csrf_hash):
        raise ApiError(403, "CSRF_FAILED", "Missing or invalid CSRF token")


async def csrf_protected(
    session: Session = Depends(current_session),
    x_csrf_token: Optional[str] = Header(default=None),
) -> Session:
    verify_csrf(session, x_csrf_token)
    return session


@dataclass
class TenantCtx:
    user: User
    workspace: Workspace
    role: str
    session: Session


async def _tenant(workspace_id: uuid.UUID, session: Session, db: AsyncSession) -> TenantCtx:
    row = (await db.execute(
        select(User, Workspace, Membership.role)
        .join(Membership, Membership.user_id == User.id)
        .join(Workspace, Workspace.id == Membership.workspace_id)
        .where(and_(User.id == session.user_id, Membership.workspace_id == workspace_id))
    )).first()
    if row is None:
        # 404 rather than 403 so other tenants' workspace IDs are not confirmed.
        raise ApiError(404, "NOT_FOUND", "Workspace not found")
    user, workspace, role = row
    if workspace.sandbox and workspace.expires_at and workspace.expires_at <= datetime.now(timezone.utc):
        raise ApiError(410, "SANDBOX_EXPIRED", "This sandbox has expired. Start a new one from the home page.")
    return TenantCtx(user=user, workspace=workspace, role=role, session=session)


def tenant(*roles: str, write: bool = False):
    """Dependency factory: membership required; optional role list; write=True also checks CSRF."""
    allowed = set(roles) if roles else {"owner", "operator", "viewer"}

    async def dep(
        workspace_id: uuid.UUID = Path(...),
        session: Session = Depends(current_session),
        x_csrf_token: Optional[str] = Header(default=None),
        db: AsyncSession = Depends(get_db),
    ) -> TenantCtx:
        ctx = await _tenant(workspace_id, session, db)
        if write:
            verify_csrf(session, x_csrf_token)
        if ctx.role not in allowed:
            raise ApiError(403, "FORBIDDEN", "Your role cannot perform this action")
        return ctx

    return dep
