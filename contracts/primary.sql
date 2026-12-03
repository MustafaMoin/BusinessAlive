-- Apply only to separate primary demo database; proposed baseline, not executed.
CREATE TABLE primary_requests (
 id uuid PRIMARY KEY, tenant_key text NOT NULL, external_intent_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('booking','inquiry','order')),
 payload jsonb NOT NULL, payload_hash text NOT NULL CHECK(length(payload_hash)=64),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_key,external_intent_id)
);
-- Demo fault state scoped to tenant; production adapter must not expose these controls.
CREATE TABLE demo_faults (
 tenant_key text PRIMARY KEY, offline boolean NOT NULL DEFAULT false,
 drop_next_response boolean NOT NULL DEFAULT false, conflict_next boolean NOT NULL DEFAULT false
);
