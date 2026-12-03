# 07 · QA strategy, verification and acceptance matrix

Tests are planned, not executed. Implementation agent must attach actual logs and screenshots. Use real PostgreSQL integration tests; mocks may test isolated units but cannot replace critical outage E2E.

| Test | Requirements | Given / When / Then |
|---|---|---|
| T01 | FR-01/20 | Open all routes at 360, 768, 1440; no overflow; navigation works |
| T02 | FR-02 | Valid/invalid login, logout; session invalidated; protected endpoint 401 |
| T03 | FR-03/NFR-06 | Tenant A tries tenant B intent/incident/integration; no data or modification; viewer cannot retry |
| T04 | FR-04 | Owner toggles enabled, audit recorded; disabled adapter blocks new intake and pauses relay; operator denied |
| T05 | FR-05 | Stop primary service, 3 failures → offline; restore, 3 successes → recovering; stale data → unknown |
| T06 | FR-06/07 | Healthy valid form returns 202 only after persisted intent; invalid email/date/note → 422; no actual booking claim |
| T07 | FR-06/NFR-01 | Stop continuity DB; submit → 503 or network failure with no success copy; restart and retry same key |
| T08 | FR-08 | 20 concurrent identical keys/payloads → one intent and same usable receipt; changed payload → 409 |
| T09 | FR-09 | Valid opaque receipt reveals no PII; expired/unknown token generic 404; rate limit and no-store |
| T10 | FR-10/12 | Stop actual primary process; submit 10 unique requests, all stored; restore; 10 primary effects and delivered |
| T11 | FR-11/12 | Primary commits then drops response; retry same ID; one primary row, stable ack |
| T12 | FR-10 | Kill worker after claim and after downstream commit; lease expires; restart; no missing or duplicate records |
| T13 | FR-10 | Simulate timeout/429/5xx; bounded retry and backoff; no busy loop or exhausted attempts while paused |
| T14 | FR-12/18 | Different hash conflict or permanent rejection → needs review; retry restricted with same ID; reviewed not counted delivered |
| T15 | FR-14 | Offline opens only one incident; recovery cutoff fixed; unresolved review prevents closure; reviewed closure distinct |
| T16 | FR-13/15 | Filter/paginate requests; counts reconcile; no fake metrics; loading/error/empty states |
| T17 | FR-16/19 | Audit and export correct tenant, no sensitive fields or CSV formula execution |
| T18 | FR-17 | Non-demo mode fault endpoints unavailable; viewer denied; tenant A controls cannot affect tenant B |
| T19 | FR-20/NFR-08 | axe, keyboard, focus trap, 200% zoom, contrast, reduced motion |
| T20 | FR-21 | Model unavailable/invalid output; summary fallback and core unaffected; no PII sent |
| T21 | NFR-03/05 | 10 req/s for 60s; 100 queued recovery; measure p95, elapsed time, failures and environment |
| T22 | NFR-10 | Fresh compose install, migrate, seed, restart volumes; all data durable |
| T23 | NFR-07/09 | Secret scan, CSRF, rate limits, injection, logs redacted, API errors safe |
| T24 | FR-22 | Fresh reviewer runs README, visits live demo, checks repository license and .kiro usage evidence |
| T25 | FR-10/12 | Stale worker lease ack after new lease cannot overwrite current result |
| T26 | FR-11 | Same downstream ID with different hash returns conflict; existing primary row unchanged |
| T27 | FR-05/14 | Flapping health, repeated outages, recovery cutoff with new inflow; no duplicate incident |
| T28 | FR-06/08 | Client loses 202 response after commit; same key retry returns original receipt and record |

## UI v2 supplementary checks
Apply UI-01–UI-08 in docs/14-design-implementation.md in addition to, not instead of, T01/T19. Verify topology matches the durable-first protocol and actual state; verify demo controls remain isolated. Design-only screenshots are not runtime evidence.

## Property-based tests (Kiro + Hypothesis)
PBT-01: for arbitrary valid sequences of retries, worker crashes and response loss, primary unique row count per key <=1. PBT-02: same client key and canonical payload always yields same intent ID; changed payload never silently replaces it. PBT-03: state transition function cannot acknowledge before durable commit; delivered state requires primary ack. PBT-04: metrics partition accepted intents into mutually exclusive states. PBT-05: expired lease holder cannot mutate newer lease. Model deterministic clock and generated event sequences; supplement with real DB integration. Record failures and fixes genuinely.

## Test execution plan
`pytest` unit/property/integration, `npm run test` frontend, `npm run build`, `npx playwright test` E2E; adapt exact commands to repo and document. Use a separate test DB and fake data. CI checks lint, types, unit, integration and E2E where practical. Generate JUnit/JSON logs, Playwright screenshots/traces, benchmark results, manual QA report. Never mark a mock as proof of live cloud failover.

## Release decision
All P0 critical tests T02–T15, T18, T22, T23, T25, T26, T28 pass; no critical security defects. Other failed tests explicitly triaged; no claim of full completion if required functionality fails. Attach test evidence, commit hash, environment and date. P1/P2 tests to expand with real connectors, backups, load and security review.
