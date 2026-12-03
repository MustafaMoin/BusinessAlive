"""Baseline continuity schema translated from contracts/continuity.sql.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-03
"""
from alembic import op

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None

STATEMENTS = [
    """CREATE TABLE users (id uuid PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text NOT NULL,
       created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE workspaces (id uuid PRIMARY KEY, slug text NOT NULL UNIQUE, name text NOT NULL,
       demo boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE memberships (workspace_id uuid REFERENCES workspaces(id), user_id uuid REFERENCES users(id),
       role text NOT NULL CHECK (role IN ('owner','operator','viewer')), PRIMARY KEY (workspace_id, user_id))""",
    """CREATE TABLE sessions (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
       csrf_hash text NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz)""",
    """CREATE TABLE integrations (
       id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), adapter_key text NOT NULL,
       secret_ref text NOT NULL, enabled boolean NOT NULL DEFAULT true,
       health text NOT NULL DEFAULT 'UNKNOWN' CHECK (health IN ('UNKNOWN','ONLINE','DEGRADED','OFFLINE','RECOVERING')),
       failure_streak int NOT NULL DEFAULT 0 CHECK (failure_streak >= 0),
       success_streak int NOT NULL DEFAULT 0 CHECK (success_streak >= 0),
       last_probe_at timestamptz, next_probe_at timestamptz NOT NULL DEFAULT now(),
       probe_lease_token uuid, probe_lease_until timestamptz,
       UNIQUE (workspace_id, id), UNIQUE (workspace_id, adapter_key))""",
    """CREATE TABLE intents (
       id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), integration_id uuid NOT NULL,
       client_key uuid NOT NULL, kind text NOT NULL CHECK (kind IN ('booking','inquiry','order')),
       payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
       payload_hash text NOT NULL CHECK (length(payload_hash) = 64),
       receipt_hash text NOT NULL UNIQUE CHECK (length(receipt_hash) = 64),
       receipt_key_version int NOT NULL, receipt_expires_at timestamptz NOT NULL,
       status text NOT NULL DEFAULT 'PENDING'
         CHECK (status IN ('PENDING','DELIVERING','RETRY_WAIT','DELIVERED','NEEDS_REVIEW','REVIEWED')),
       attempts int NOT NULL DEFAULT 0 CHECK (attempts >= 0), next_attempt_at timestamptz NOT NULL DEFAULT now(),
       lease_token uuid, lease_until timestamptz, primary_id text, acknowledged_at timestamptz,
       reviewed_at timestamptz, review_reason text, last_error_code text,
       created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
       UNIQUE (workspace_id, client_key), UNIQUE (workspace_id, id),
       FOREIGN KEY (workspace_id, integration_id) REFERENCES integrations(workspace_id, id),
       CHECK (status <> 'DELIVERED' OR (primary_id IS NOT NULL AND acknowledged_at IS NOT NULL)),
       CHECK (status <> 'DELIVERING' OR (lease_token IS NOT NULL AND lease_until IS NOT NULL)),
       CHECK (status <> 'REVIEWED' OR (reviewed_at IS NOT NULL AND review_reason IS NOT NULL)))""",
    "CREATE INDEX due_intents ON intents (integration_id, next_attempt_at) WHERE status IN ('PENDING','RETRY_WAIT')",
    "CREATE INDEX expired_leases ON intents (lease_until) WHERE status = 'DELIVERING'",
    "CREATE INDEX workspace_intents ON intents (workspace_id, created_at DESC, id)",
    """CREATE TABLE delivery_attempts (
       id uuid PRIMARY KEY, workspace_id uuid NOT NULL, intent_id uuid NOT NULL, lease_token uuid NOT NULL UNIQUE,
       attempt_no int NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
       result text NOT NULL CHECK (result IN ('STARTED','ACK','TRANSIENT','PERMANENT','UNKNOWN')),
       response_code int, error_code text,
       FOREIGN KEY (workspace_id, intent_id) REFERENCES intents(workspace_id, id))""",
    """CREATE TABLE probes (
       id uuid PRIMARY KEY, workspace_id uuid NOT NULL, integration_id uuid NOT NULL,
       observed_at timestamptz NOT NULL DEFAULT now(), healthy boolean NOT NULL,
       latency_ms int CHECK (latency_ms >= 0), result_code text NOT NULL,
       FOREIGN KEY (workspace_id, integration_id) REFERENCES integrations(workspace_id, id))""",
    "CREATE INDEX recent_probes ON probes (integration_id, observed_at DESC)",
    """CREATE TABLE incidents (
       id uuid PRIMARY KEY, workspace_id uuid NOT NULL, integration_id uuid NOT NULL,
       opened_at timestamptz NOT NULL DEFAULT now(), recovery_cutoff timestamptz, closed_at timestamptz,
       status text NOT NULL CHECK (status IN ('OPEN','RECOVERING','CLOSED','CLOSED_WITH_REVIEW')),
       FOREIGN KEY (workspace_id, integration_id) REFERENCES integrations(workspace_id, id),
       CHECK ((status IN ('OPEN','RECOVERING') AND closed_at IS NULL)
           OR (status IN ('CLOSED','CLOSED_WITH_REVIEW') AND closed_at IS NOT NULL)))""",
    "CREATE UNIQUE INDEX one_open_incident ON incidents (integration_id) WHERE closed_at IS NULL",
    """CREATE TABLE audit_events (
       id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), actor_user_id uuid REFERENCES users(id),
       actor_kind text NOT NULL CHECK (actor_kind IN ('user','worker','system')), action text NOT NULL,
       target_type text NOT NULL, target_id text, correlation_id uuid NOT NULL,
       metadata jsonb NOT NULL DEFAULT '{}'::jsonb, occurred_at timestamptz NOT NULL DEFAULT now())""",
    "CREATE INDEX audit_by_tenant ON audit_events (workspace_id, occurred_at DESC)",
]

TABLES = ["audit_events", "incidents", "probes", "delivery_attempts", "intents", "integrations",
          "sessions", "memberships", "workspaces", "users"]


def upgrade() -> None:
    for stmt in STATEMENTS:
        op.execute(stmt)


def downgrade() -> None:
    for table in TABLES:
        op.execute(f"DROP TABLE IF EXISTS {table} CASCADE")
