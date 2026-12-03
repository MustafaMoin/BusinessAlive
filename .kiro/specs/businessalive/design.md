# Design — BusinessAlive P0

Canonical design: `docs/03-architecture.md`, `docs/04-continuity-protocol.md`, `docs/05-ui-ux.md`, `contracts/`. The files are starting specifications, not proof of implementation. Validate and update together in Kiro.

## Architecture
React/TypeScript web + FastAPI continuity + continuity PostgreSQL + independent relay/probe worker + primary demo adapter and separate PostgreSQL. Stable independent public intake endpoint; no direct primary request before durable commit. Same-origin browser API, explicit supported integration. Separate failure domains for hosted claim.

## Correctness properties
1. Commit-before-ack: successful receipt implies durable intent.
2. Intake idempotency: same key/payload maps to one ID; conflicting payload cannot overwrite.
3. Downstream idempotency: each unique external intent ID has at most one primary record, even if retry after ambiguous response.
4. Lease fencing: only current claim token can finalize.
5. Accounted backlog: accepted = delivered + reviewed + pending + needs review within same scope/window.
6. Tenant isolation: every resource access constrained by authorized workspace.
7. Safety: no booking confirmation or payment promise, no success if independent storage unavailable.

## Test strategy
Hypothesis generated state sequences, real PostgreSQL transaction concurrency tests, actual primary process failure, commit-after-response-loss fault, worker restart, Playwright public and admin flows, security and accessibility. See `docs/07-testing.md`. Store evidence; update implementation status with actual commands and results.

## UI implementation v2
The approved Continuity Studio is the design baseline. All 12 P0 routes, component behavior and API bindings are mapped in docs/05-ui-ux.md and docs/14-design-implementation.md. Keep durable-first topology, status provenance, RBAC and all correctness properties. The HTML design is a simulation; implement real data and test all states.
