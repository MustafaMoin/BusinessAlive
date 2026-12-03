"""Proof engine, sandbox workspaces, impact settings, chaos controls, alert outbox.

- audit_events becomes a per-workspace hash chain (seq, prev_hash, hash) maintained by a trigger, and is
  append-only (UPDATE/DELETE rejected by trigger). Verification recomputes hashes in SQL with the same function.
- workspaces: sandbox flag + expiry, owner-entered average request value (impact estimate), alert email.
- demo_controls: continuity-side chaos flag (simulate a worker crash after claiming a delivery).
- notifications: email alert outbox (sent via Resend only when configured; sandbox never sends).
- proof_reports: signed continuity reports.

Revision ID: 0002_proof_sandbox_alerts
Revises: 0001_baseline
"""
from alembic import op

revision = "0002_proof_sandbox_alerts"
down_revision = "0001_baseline"
branch_labels = None
depends_on = None

UP = [
    # --- tamper-evident audit chain ------------------------------------------------------
    "ALTER TABLE audit_events ADD COLUMN seq bigint, ADD COLUMN prev_hash text, ADD COLUMN hash text",
    r"""CREATE OR REPLACE FUNCTION ba_audit_hash(prev text, seq bigint, id uuid, ws uuid, actor text, action text,
            tt text, tid text, cid uuid, meta jsonb, at timestamptz) RETURNS text
        LANGUAGE sql IMMUTABLE AS $$
          SELECT encode(sha256(convert_to(concat_ws('|', prev, seq::text, id::text, ws::text, actor, action, tt,
                 coalesce(tid, ''), cid::text, meta::text,
                 to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')), 'UTF8')), 'hex')
        $$""",
    r"""CREATE OR REPLACE FUNCTION ba_audit_chain() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
        DECLARE last_seq bigint; last_hash text;
        BEGIN
          PERFORM pg_advisory_xact_lock(hashtextextended('ba_audit:' || NEW.workspace_id::text, 0));
          SELECT seq, hash INTO last_seq, last_hash FROM audit_events
            WHERE workspace_id = NEW.workspace_id AND seq IS NOT NULL ORDER BY seq DESC LIMIT 1;
          NEW.seq := coalesce(last_seq, 0) + 1;
          NEW.prev_hash := coalesce(last_hash, repeat('0', 64));
          NEW.hash := ba_audit_hash(NEW.prev_hash, NEW.seq, NEW.id, NEW.workspace_id, NEW.actor_kind, NEW.action,
                                    NEW.target_type, NEW.target_id, NEW.correlation_id, NEW.metadata, NEW.occurred_at);
          RETURN NEW;
        END $$""",
    # Backfill existing rows in order, per workspace.
    r"""DO $$
        DECLARE r record; prev text; n bigint; cur uuid;
        BEGIN
          cur := NULL;
          FOR r IN SELECT * FROM audit_events ORDER BY workspace_id, occurred_at, id LOOP
            IF cur IS DISTINCT FROM r.workspace_id THEN cur := r.workspace_id; prev := repeat('0', 64); n := 0; END IF;
            n := n + 1;
            UPDATE audit_events SET seq = n, prev_hash = prev,
              hash = ba_audit_hash(prev, n, r.id, r.workspace_id, r.actor_kind, r.action, r.target_type, r.target_id,
                                   r.correlation_id, r.metadata, r.occurred_at)
              WHERE id = r.id RETURNING hash INTO prev;
          END LOOP;
        END $$""",
    "ALTER TABLE audit_events ALTER COLUMN seq SET NOT NULL, ALTER COLUMN prev_hash SET NOT NULL, ALTER COLUMN hash SET NOT NULL",
    "CREATE UNIQUE INDEX audit_chain ON audit_events (workspace_id, seq)",
    "CREATE INDEX audit_hash ON audit_events (hash)",
    "CREATE TRIGGER audit_chain_ins BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION ba_audit_chain()",
    r"""CREATE OR REPLACE FUNCTION ba_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'audit_events is append-only'; END $$""",
    "CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION ba_audit_append_only()",
    # --- workspace settings / sandbox ----------------------------------------------------
    """ALTER TABLE workspaces
         ADD COLUMN sandbox boolean NOT NULL DEFAULT false,
         ADD COLUMN expires_at timestamptz,
         ADD COLUMN avg_request_value_cents int CHECK (avg_request_value_cents IS NULL OR avg_request_value_cents >= 0),
         ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
         ADD COLUMN alert_email text CHECK (alert_email IS NULL OR length(alert_email) <= 254)""",
    "CREATE INDEX sandbox_expiry ON workspaces (expires_at) WHERE sandbox",
    # --- chaos controls on the continuity side --------------------------------------------
    """CREATE TABLE demo_controls (workspace_id uuid PRIMARY KEY REFERENCES workspaces(id),
         crash_next boolean NOT NULL DEFAULT false)""",
    # --- alert outbox ----------------------------------------------------------------------
    """CREATE TABLE notifications (
         id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id), kind text NOT NULL,
         to_email text NOT NULL, subject text NOT NULL, body text NOT NULL,
         status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
         attempts int NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
         last_error text, provider_id text, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz)""",
    "CREATE INDEX notifications_due ON notifications (next_attempt_at) WHERE status = 'pending'",
    "CREATE INDEX notifications_ws ON notifications (workspace_id, created_at DESC)",
    # --- signed proof reports --------------------------------------------------------------
    """CREATE TABLE proof_reports (
         id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES workspaces(id),
         created_at timestamptz NOT NULL DEFAULT now(), scope_type text NOT NULL CHECK (scope_type IN ('incident','window')),
         scope_id uuid, report jsonb NOT NULL, signature text NOT NULL, key_id text NOT NULL)""",
    "CREATE INDEX proof_by_ws ON proof_reports (workspace_id, created_at DESC)",
]

DOWN = [
    "DROP TABLE IF EXISTS proof_reports", "DROP TABLE IF EXISTS notifications", "DROP TABLE IF EXISTS demo_controls",
    "ALTER TABLE workspaces DROP COLUMN IF EXISTS sandbox, DROP COLUMN IF EXISTS expires_at, "
    "DROP COLUMN IF EXISTS avg_request_value_cents, DROP COLUMN IF EXISTS currency, DROP COLUMN IF EXISTS alert_email",
    "DROP TRIGGER IF EXISTS audit_no_update ON audit_events", "DROP TRIGGER IF EXISTS audit_chain_ins ON audit_events",
    "DROP FUNCTION IF EXISTS ba_audit_append_only()", "DROP FUNCTION IF EXISTS ba_audit_chain()",
    "DROP INDEX IF EXISTS audit_chain", "DROP INDEX IF EXISTS audit_hash",
    "ALTER TABLE audit_events DROP COLUMN IF EXISTS seq, DROP COLUMN IF EXISTS prev_hash, DROP COLUMN IF EXISTS hash",
    "DROP FUNCTION IF EXISTS ba_audit_hash(text, bigint, uuid, uuid, text, text, text, text, uuid, jsonb, timestamptz)",
]


def upgrade() -> None:
    for s in UP:
        op.execute(s)


def downgrade() -> None:
    for s in DOWN:
        op.execute(s)
