# ADR-0003: Proof engine, judge sandbox, chaos lab, outage time machine, impact estimate, embed and alerts
Status: accepted (2026-12-03)

## Context
P0 is complete (ADR-0001, ADR-0002). The next goal is to make the recovery claim easy to check by someone who does not trust us:
a judge, a merchant, or the merchant's customer. Every feature below works on the real stores, worker and demo primary. None of
them changes the intake, relay or idempotency protocol.

## Decisions
| # | Feature | Decision | Rejected alternative |
|---|---|---|---|
| 1 | Tamper-evident audit | `audit_events` gains `seq, prev_hash, hash`. A trigger (`ba_audit_chain`) links each event to the previous one per workspace with SHA-256 (`ba_audit_hash`). A second trigger rejects UPDATE and DELETE. `GET /audit/verify` recomputes every hash in SQL with the same function. | App-side hashing: two implementations could drift. |
| 1 | Signed proof report | `POST /proof` measures an incident or a time window from the continuity store and from the primary (`/internal/v1/demo/{tenant}/verify`, demo adapter only), then signs the report with Ed25519. Key: `PROOF_SIGNING_KEY`, or derived from `SECRET_KEY` with HKDF. Canonical form: JSON, sorted keys, compact separators, UTF-8, integral numbers written without a fraction (so a report that passed through a browser still verifies). Non-demo adapters get `not_verifiable` primary checks, never an assumed pass. | HMAC: third parties could not verify without the secret. |
| 1 | Public verify | `GET /public/proof/key`, `GET /public/proof/{id}`, `POST /public/proof/verify` (rate limited). Reports contain counts, timings and hashes only, no customer data. Report IDs are random UUIDs. | Login-only verification: defeats the purpose. |
| 2 | Judge sandbox | `POST /sandbox` creates a synthetic workspace (`sbx-xxxx`, 24 h TTL, own primary tenant and faults) and signs the visitor in as its owner. Limits: 5 per IP per hour (in-process), 200 active. After expiry the API answers 410 `SANDBOX_EXPIRED` and the worker skips it. The sandbox user has a random password and cannot log in with one. | Shared demo account: judges would see each other's faults. |
| 2 | Chaos lab | Added faults `slow_next` (primary sleeps 10 s, past the worker's 8 s timeout) and `worker_crash_next` (continuity-side flag; the worker claims a delivery and stops without finalizing, so the 30 s lease expires and another attempt finishes). `POST /demo/burst` sends 1–25 synthetic bookings through the real intake path. All demo controls require a demo workspace and owner/operator role and are audited. | Browser-side animation of failures. |
| 3 | Outage time machine | `GET /incidents/{id}/timeline`: probes, state changes, and each request's received/delivered times, read from stored rows. | Recorded video or replayed fake data. |
| 4 | Impact estimate | Owner enters an average request value and currency (`PATCH /settings`). Reports show `saved requests × average`, always labelled "estimate, not earned revenue". Sandboxes start at USD 45.00, editable. | Inferring revenue: we do not know it. |
| 5 | Embed snippet | `public/embed.js` polls `GET /public/{slug}/status` (CORS `*`, no credentials, no PII) and shows a notice bar with a link to the continuity form only while the primary is down. | Proxying the merchant's whole site (out of scope: no universal failover). |
| 5 | Outage alerts | `notifications` outbox written by the worker on incident open/close. A fourth worker loop sends via Resend (`Idempotency-Key` = notification id) only when `RESEND_API_KEY` and `ALERT_FROM_EMAIL` are set. Sandboxes never send. No SMS. Without a key, rows stay visible as `skipped` in Settings. | Sending from the API request path. |
| – | Outage inbox | `GET /inbox` (owner/operator): waiting or held requests with the customer details needed to call back. Shown at `/app/requests?tab=inbox`. | — |

## New operations (all additive; no contract operation changed)
`GET/PATCH /workspaces/{id}/settings`, `GET/POST /workspaces/{id}/proof`, `GET /workspaces/{id}/proof/{report_id}`,
`GET /workspaces/{id}/audit/verify`, `GET /workspaces/{id}/incidents/{incident_id}/timeline`, `GET /workspaces/{id}/inbox`,
`GET /workspaces/{id}/notifications`, `POST /workspaces/{id}/demo/burst`, `GET /public/{slug}/status`, `GET /public/proof/key`,
`POST /public/proof/verify`, `GET /public/proof/{report_id}`, `POST /sandbox`. Added response fields: session `sandbox, expires_at`;
demo state `worker_crash_armed`. `docs/evidence-openapi-diff.md` lists them; `contracts/openapi.yaml` stays the P0 baseline.

## New UI routes
`/verify`, `/verify/:reportId` (public), `/app/proof`, `/app/incidents/:incidentId` (time machine), `/app/requests?tab=inbox`.

## Consequences and limits
- Rate limits (intake, sandbox, proof verify) are in-process. Behind a reverse proxy, set uvicorn's `FORWARDED_ALLOW_IPS` to the
  proxy address, otherwise every visitor shares the proxy's bucket. Multiple API replicas need a shared limiter.
- Rotating `SECRET_KEY` (or `PROOF_SIGNING_KEY`) changes the key id; old reports then show "not signed by this server".
- Primary-side checks only exist for the demo adapter. A real merchant adapter needs a lookup-by-ID endpoint to get them.
- Email needs a verified sending domain in Resend. Not configured in this repository.

## Evidence
- `tests/integration/test_proof_and_lab.py` (8 tests), `tests/property/test_proof_properties.py` (3 tests).
- `python scripts/smoke_lab.py`: live sandbox → outage → 10 + 1 saved → recovery → proof `verified` → public verify → tamper rejected.
- `apps/web/e2e/ui.spec.ts` "sandbox mission" test: the same flow through the UI at 390 px with axe checks.
