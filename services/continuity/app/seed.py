"""Idempotent synthetic demo seed: `python -m app.seed` (run after `python -m app.db.migrate`)."""
import asyncio
import os
import uuid

from sqlalchemy.dialects.postgresql import insert as pg_insert

from app import db as dbmod
from app.core.auth import hash_password
from app.core.config import get_settings
from sqlalchemy import and_, func, update

from app.models import Integration, Membership, Session, User, Workspace

NORTHLINE_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
INTEGRATION_ID = uuid.UUID("33333333-3333-4333-8333-333333333333")
USERS = [
    (uuid.UUID("22222222-2222-4222-8222-222222222221"), "owner@demo.businessalive.io", "owner"),
    (uuid.UUID("22222222-2222-4222-8222-222222222222"), "operator@demo.businessalive.io", "operator"),
    (uuid.UUID("22222222-2222-4222-8222-222222222223"), "viewer@demo.businessalive.io", "viewer"),
]


DEFAULT_PASSWORD = "demo123"


def demo_password(public_app_url: str) -> str:
    """The well-known local password is refused for a public (https) deployment."""
    password = os.getenv("DEMO_PASSWORD", DEFAULT_PASSWORD)
    if public_app_url.startswith("https://") and (password == DEFAULT_PASSWORD or len(password) < 12):
        raise SystemExit("Refusing to seed: set DEMO_PASSWORD to a unique value of 12+ characters "
                         "for a public deployment (the default 'demo123' is published in the README).")
    return password


async def seed(password: str | None = None) -> None:
    password = password or os.getenv("DEMO_PASSWORD", DEFAULT_PASSWORD)
    async with dbmod.async_session_maker() as s:
        await s.execute(pg_insert(Workspace).values(id=NORTHLINE_ID, slug="northline", name="Northline Studio",
                                                    demo=True).on_conflict_do_nothing())
        for uid, email, role in USERS:
            # Upsert the password too, so re-seeding with a new DEMO_PASSWORD retires an old (published) one.
            stmt = pg_insert(User).values(id=uid, email=email, password_hash=hash_password(password))
            await s.execute(stmt.on_conflict_do_update(index_elements=[User.id],
                                                       set_={"password_hash": stmt.excluded.password_hash}))
            await s.execute(pg_insert(Membership).values(workspace_id=NORTHLINE_ID, user_id=uid, role=role)
                            .on_conflict_do_nothing())
        await s.execute(pg_insert(Integration).values(
            id=INTEGRATION_ID, workspace_id=NORTHLINE_ID, adapter_key="northline-primary",
            secret_ref="env:PRIMARY_ADAPTER_SECRET", enabled=True, health="UNKNOWN",
        ).on_conflict_do_nothing())
        # A new password must also end sessions opened with the old one.
        await s.execute(update(Session).where(and_(Session.user_id.in_([u[0] for u in USERS]),
                                                   Session.revoked_at.is_(None))).values(revoked_at=func.now()))
        await s.commit()


async def main() -> None:
    settings = get_settings()
    await dbmod.init_db(settings.database_url, settings.db_schema)
    try:
        await seed(demo_password(settings.public_app_url))
    finally:
        await dbmod.close_db()
    print("seeded workspace 'northline' with owner/operator/viewer demo accounts")


if __name__ == "__main__":
    asyncio.run(main())
