"""Session authentication: login, session, logout (FR-02)."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SESSION_COOKIE, csrf_for, csrf_protected, current_session
from app.core.auth import DUMMY_PASSWORD_HASH, generate_token, sha256_hex, verify_password
from app.core import ratelimit
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db import get_db
from app.models import Membership, Session, User, Workspace
from app.models.schemas import LoginRequest, SessionOut

router = APIRouter(prefix="/auth", tags=["auth"])


async def _session_out(db: AsyncSession, session: Session) -> SessionOut:
    row = (await db.execute(
        select(User, Workspace, Membership.role)
        .join(Membership, Membership.user_id == User.id)
        .join(Workspace, Workspace.id == Membership.workspace_id)
        .where(User.id == session.user_id)
        .order_by(Workspace.created_at)
    )).first()
    if row is None:
        raise ApiError(403, "NO_WORKSPACE", "This account has no workspace")
    user, ws, role = row
    if ws.sandbox and ws.expires_at and ws.expires_at <= datetime.now(timezone.utc):
        raise ApiError(410, "SANDBOX_EXPIRED", "This sandbox has expired. Start a new one from the home page.")
    return SessionOut(user_id=user.id, workspace_id=ws.id, role=role, csrf_token=csrf_for(session.token_hash),
                      email=user.email, workspace_name=ws.name, workspace_slug=ws.slug, demo=ws.demo,
                      sandbox=ws.sandbox, expires_at=ws.expires_at)


@router.post("/login", response_model=SessionOut)
async def login(body: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    # Online guessing and Argon2 CPU exhaustion: limit per (IP, account) and per IP.
    ip = ratelimit.client_ip(request)
    msg = "Too many sign-in attempts. Please wait a minute and try again."
    ratelimit.hit(("login", ip, body.email.lower()), settings.login_rate_per_minute, 60, msg)
    ratelimit.hit(("login-ip", ip), settings.login_rate_per_minute * 3, 60, msg)
    user = (await db.execute(select(User).where(User.email == body.email.lower()))).scalar_one_or_none()
    ok = verify_password(body.password, user.password_hash if user else DUMMY_PASSWORD_HASH)
    if not user or not ok:
        raise ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect")

    token = generate_token()
    token_hash = sha256_hex(token)
    session = Session(
        token_hash=token_hash,
        user_id=user.id,
        csrf_hash=sha256_hex(csrf_for(token_hash)),
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=settings.session_max_age_seconds),
    )
    db.add(session)
    await db.commit()

    response.set_cookie(SESSION_COOKIE, token, httponly=True, samesite="lax", secure=settings.cookie_secure,
                        max_age=settings.session_max_age_seconds, path="/")
    return await _session_out(db, session)


@router.get("/session", response_model=SessionOut)
async def get_session(session: Session = Depends(current_session), db: AsyncSession = Depends(get_db)):
    return await _session_out(db, session)


@router.post("/logout", status_code=204)
async def logout(response: Response, session: Session = Depends(csrf_protected),
                 db: AsyncSession = Depends(get_db)):
    session.revoked_at = datetime.now(timezone.utc)
    await db.merge(session)
    await db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.status_code = 204
    return response
