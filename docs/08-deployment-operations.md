# 08 · Deployment, DevOps and operations runbook

## Local build (implementation target)
Prereqs: Git, Docker + Compose, Node LTS, Python 3.12+ for non-container development. Pin actual versions in repo after testing. Create two Postgres services with separate volumes and credentials. Compose healthchecks and startup migrations; worker depends on continuity DB readiness, not primary readiness. Only web and optional demo primary UI exposed; DBs internal. Use `contracts/env.example` as variable inventory. Generate random secrets locally, never commit.

Proposed command workflow (developer must implement scripts and verify):
```
cp .env.example .env
# populate secrets and demo account password locally
docker compose up --build -d
docker compose ps
docker compose run --rm continuity-api alembic upgrade head
# run separate primary migration with its own config
# run idempotent seed script, then smoke test
docker compose stop primary-demo
# submit request through continuity web; observe PENDING
docker compose start primary-demo
# wait for measured health threshold; verify primary record + DELIVERED
```
Migrations may be separate init jobs; do not run concurrent schema migrations or point both at same DB. `docker compose down` preserves volumes; do not use `-v` except explicit test reset. Backup before destructive schema change. README must show actual tested commands and URLs, not this proposed pseudocode alone.

## Hosted deployment decision
P0 hosted: independently reachable continuity static/app origin + FastAPI + always-on worker + its PostgreSQL; primary demo API and its DB in separate service/failure domain. Choose available accounts and quotas; no provider purchase assumed. If free hosts sleep, use local video plus a working hosted demo with explicit wake-up limitations and controlled adapter fault mode. A static frontend alone cannot provide durable capture. Cloudflare Pages/Workers can later deliver independent intake; gateway compute and database still need durable connectivity. Do not assume free load-balancing, DNS failover or SLA. Set TLS, trusted host, CORS same-origin, secure cookies, secret environment values, DB SSL and least privileges. Configure public demo isolated tenancy/session, reset policy and quota. Keep worker active during judging or disclose how judges start it. Verify no real customer data.

## CI/CD and rollback
PR: format/lint/typecheck, unit/PBT, real DB tests, build, secret/dependency scan. Release: tag commit, run backward-compatible migrations, deploy API/worker before frontend when compatible, smoke test, record versions. Roll back code to previous compatible image, never blindly reverse data migrations. If new schema incompatible, stop relay safely, maintain intake only if commit schema safe, restore via tested plan. Keep accepted IDs stable through deployment. No real DNS changes without permission.

## Observability
JSON logs: request_id, tenant ID, integration ID, intent ID (not token), event, duration, result code. Track probe latency, health freshness, accepted/delivered/reviewed/pending, oldest pending, retry counts, dead letters, DB readiness and worker heartbeat. Alert proposed P1: primary OFFLINE, worker heartbeat stale >60s, oldest pending exceeds agreed threshold, continuity DB unavailable, review item. P0 dashboard uses DB facts; `/health/live` process only and `/health/ready` continuity DB check. Primary readiness checks its own DB. Monitoring service must not cause unsafe retries.

## Operator runbook
1. Confirm affected integration and last successful probe; note unknown vs offline. Check continuity readiness independently.
2. If primary unavailable, keep independent intake operating when enabled; advise customers requests are pending confirmation. Do not re-enter manually using new IDs.
3. When primary recovers, worker enters RECOVERING, replays due requests with same keys; review any conflict, check primary records and audit. Mark reviewed only with documented reason.
4. If continuity DB unavailable, stop claiming success; restore DB from backup only with recovery plan; reconcile acknowledged receipts with durable evidence. Never promise recovery of data not stored.
5. Close incident when cutoff backlog accounted for and health stable; export report, document root cause and measured recovery lag.

## Production service targets (not delivered P0)
Define RTO/RPO by failure domain and contract; target only after load, restore and disaster tests. RPO for acknowledged requests under primary-only failure is conditional on continuity DB remaining durable; no blanket zero-data-loss claim. P1 backup daily plus point-in-time recovery if provider supports it, quarterly restore drill; P2 multi-region redundancy and independent monitoring. Costs, uptime and vendor restrictions must be checked before release.
