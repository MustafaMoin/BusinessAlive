"""Audit chain hardening: TRUNCATE bypasses row-level triggers, so add a statement-level guard.

Limits that remain (documented in ADR-0003): a database role that owns the table can still disable triggers.
Production should run migrations with an owner role and give the runtime role only INSERT/SELECT on
audit_events; chain heads embedded in signed proof reports anchor history that was already published.

Revision ID: 0003_audit_truncate_guard
Revises: 0002_proof_sandbox_alerts
"""
from alembic import op

revision = "0003_audit_truncate_guard"
down_revision = "0002_proof_sandbox_alerts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_events "
               "FOR EACH STATEMENT EXECUTE FUNCTION ba_audit_append_only()")


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS audit_no_truncate ON audit_events")
