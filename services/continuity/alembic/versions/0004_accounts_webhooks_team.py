"""Real accounts (ADR-0005): self-serve workspaces, booking-system connection kinds, team invites, business profile.

- integrations.kind: 'demo_adapter' (the demo primary, existing rows), 'webhook' (the owner's own HTTPS endpoint,
  signed requests), 'inbox' (not connected yet: requests are saved and handled from the outage inbox).
- integrations.webhook_url / health_url / secret_enc (signing secret, encrypted with a key derived from SECRET_KEY).
- workspaces.services (the booking form's service list) and workspaces.plan.
- invites: single-use team invitation links (only the token hash is stored).

Revision ID: 0004_accounts_webhooks_team
Revises: 0003_audit_truncate_guard
"""
from alembic import op

revision = "0004_accounts_webhooks_team"
down_revision = "0003_audit_truncate_guard"
branch_labels = None
depends_on = None

UP = [
    """ALTER TABLE integrations
         ADD COLUMN kind text NOT NULL DEFAULT 'demo_adapter',
         ADD COLUMN webhook_url text,
         ADD COLUMN health_url text,
         ADD COLUMN secret_enc text,
         ADD CONSTRAINT integrations_kind_ck CHECK (kind IN ('demo_adapter', 'webhook', 'inbox')),
         ADD CONSTRAINT integrations_webhook_ck CHECK (kind <> 'webhook' OR (webhook_url IS NOT NULL AND secret_enc IS NOT NULL))""",
    """ALTER TABLE workspaces
         ADD COLUMN services jsonb,
         ADD COLUMN plan text NOT NULL DEFAULT 'free'""",
    """CREATE TABLE invites (
         id uuid PRIMARY KEY,
         workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
         role text NOT NULL CHECK (role IN ('owner', 'operator', 'viewer')),
         token_hash text NOT NULL UNIQUE,
         created_by uuid REFERENCES users(id),
         created_at timestamptz NOT NULL DEFAULT now(),
         expires_at timestamptz NOT NULL,
         accepted_at timestamptz,
         revoked_at timestamptz)""",
    "CREATE INDEX invites_workspace ON invites (workspace_id, created_at DESC)",
]
DOWN = [
    "DROP TABLE IF EXISTS invites",
    "ALTER TABLE workspaces DROP COLUMN IF EXISTS plan, DROP COLUMN IF EXISTS services",
    """ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_webhook_ck,
         DROP CONSTRAINT IF EXISTS integrations_kind_ck, DROP COLUMN IF EXISTS secret_enc,
         DROP COLUMN IF EXISTS health_url, DROP COLUMN IF EXISTS webhook_url, DROP COLUMN IF EXISTS kind""",
]


def upgrade() -> None:
    for s in UP:
        op.execute(s)


def downgrade() -> None:
    for s in DOWN:
        op.execute(s)
