# 03 · System design and technical architecture

## Logical topology
```mermaid
flowchart LR
  U[Customer browser] --> C[Independent continuity web/API]
  O[Operator browser] --> C
  C --> D[(Continuity PostgreSQL)]
  W[Probe and relay worker] <--> D
  W --> P[Primary merchant adapter]
  P --> M[(Independent primary PostgreSQL)]
  C --> S[Optional redacted summary]
```

The public intake page and API are served by the continuity deployment, not by the merchant origin. Primary can be down while the gateway still works. The merchant must integrate the stable intake URL before failure (link/iframe/redirect with consent; iframe optional later). If its website itself disappears, the independently distributed continuity URL can still be reached. Automatic original-domain routing is a separate P1 integration; do not claim it in P0. An outage of continuity itself is outside P0 fault tolerance; browser preserves draft temporarily and shows failure, not acceptance.

## Stack and service responsibilities
| Layer | Proposed choice and rationale |
|---|---|
| Web | React, TypeScript strict, Vite, React Router, TanStack Query, React Hook Form/Zod, custom CSS variables, Lucide icons; lightweight chart library only if needed |
| API | Python FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, HTTPX; typed DTOs, service/repository separation |
| Database | PostgreSQL 16+ supported release, separate instances/credentials for continuity and primary; row constraints, transactional writes, durable volumes |
| Worker | Python process, Postgres-backed queue, no Redis required P0; independent probe and relay loops; bounded concurrency |
| Primary demo | FastAPI with separate DB, idempotent ingest endpoint and read-only demo order/booking list |
| Auth | Server-side sessions with opaque random token hash in continuity DB; Argon2id password hashing; secure HttpOnly SameSite cookies in hosted mode; CSRF token + origin check for mutations |
| Deployment | Docker Compose local; hosted independent gateway/DB and primary/DB when available; reverse proxy TLS; no required paid service |
| Test | pytest, Hypothesis, Playwright, Vitest, axe, real Postgres integration; pin dependencies and lockfiles |

## Boundaries and records
Continuity DB is source of truth for accepted intents, receipts, leases, attempts, health and audit. Primary DB is source of truth for downstream business record existence. No cross-database transaction. An intent ID is generated once by continuity. Browser generates idempotency key before submit and keeps it through retries. Primary must deduplicate by `(tenant_key, external_intent_id)` and compare payload hash. The payload hash excludes transport-only fields and uses deterministic normalization. No automatic replay of arbitrary third-party POST APIs lacking idempotency. Store no card details or sensitive medical info.

## Data model
| Entity | Purpose / key constraints |
|---|---|
| users, workspaces, memberships, sessions | authentication, tenant, role, expiration |
| integrations | workspace-scoped adapter key, status, last health, secret reference (not raw secret) |
| intents | immutable normalized payload, unique workspace/client key, status, lease, attempt count, receipt token hash, primary ID |
| delivery_attempts | timestamp, result category, safe response metadata |
| probes | result and latency, timestamp, integration scope |
| incidents | open/close timestamps, recovery cutoff, status |
| audit_events | actor and correlation ID, target, redacted metadata |
| primary_requests | unique tenant + external intent ID, canonical hash and stable primary record ID |

See SQL baselines. Production should add tenant RLS defense-in-depth with tested policy, encryption/key management, backup policies and outbox exports. P0 tenant checks are explicit in every repository query. Do not treat a public slug as a security token.

## API and frontend integration
See `contracts/openapi.yaml`. All app paths relative to same-origin API except internal worker → primary. Use generated types or validate schemas against OpenAPI. UI polls overview and queue every 5s when foreground; use query invalidation after writes. No websockets required. API timestamps UTC ISO-8601; UI local time with timezone visible; store currency minor units only if future monetary fields. No payment in P0.

## Deployment failure domains
Local compose: `web` (static build/reverse proxy), `continuity-api`, `worker`, `continuity-db`, `primary-demo`, `primary-db`. Separate Docker networks where practical; only web port public, primary demo UI accessible through scoped demo proxy or dedicated URL. Docker process outage is real service failure but not proof of independent cloud-region/provider survival. Hosted pilot: gateway and its DB in failure domain A; primary and its DB in B; independent DNS/credentials, backup storage and monitoring. A shared account/region can still be common-mode risk. Do not purchase services automatically; verify quotas and whether workers sleep.

## ADRs (proposed)
- ADR-001: store-first relay instead of retrying direct primary submission; avoids ambiguous commit and improves auditability.
- ADR-002: relational queue with leases instead of broker for P0; fewer infrastructure components, upgrade to durable queue/CDC in P1 if needed.
- ADR-003: independent public URL before outage; no universal automatic DNS failover claims.
- ADR-004: intake requests, not guaranteed reservations/payments; protects against stale capacity/stock.
- ADR-005: AI optional and advisory; deterministic rules decide status/retry.
- ADR-006: original visual system rather than generic UI kit defaults; accessibility before decorative effects.
- ADR-007: supported adapter only; prohibit arbitrary network destinations in P0 to reduce SSRF and unsafe replay.
