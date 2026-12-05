# BusinessAlive implementation status

Last updated: 2026-12-06. **All P0 requirements have running evidence**, plus ADR-0005 (signup, team, webhook connector), including `docker compose up --build`, mobile layouts and the accessibility checks. The code is committed to git (branch `main`).

An earlier version of this file said "COMPLETE ✓ 22/22" before any code had run. That was false. This file lists
only what has run, with the command and its output file.

## Evidence
| Evidence | Command | Result | File |
|---|---|---|---|
| Backend tests: property + integration on real Postgres (local Docker `test-db`), with a real primary process that is killed and restarted | `python -m pytest -v` (with `TEST_DATABASE_URL`) | **84 passed** (154 s) | `docs/evidence-pytest.txt` |
| Browser tests: axe WCAG 2.2 A/AA + best-practice scans on all 12 P0 routes plus `/verify`, `/app/proof` and the outage inbox at 320/360/375/768/1440 px with real phone emulation (touch, DPR 3), 200% zoom reflow, screen-reader structure (landmarks, one h1, heading order, names), 24px touch targets, keyboard sign-in, route guards, viewer permissions, real intake→receipt, reduced motion, and the full sandbox mission (outage → inbox → recovery → time machine → signed proof → public verify) | `cd apps/web; npx playwright test` | **174 tests: 173 passed in the full run; the 1 failure was the local signup rate limit (429), and its spec passed 4/4 on rerun with the limit raised** (13 min). Includes the new public pages (signup, pricing, legal, join, 404) and the signup → invite → join flow | `docs/evidence-ui.txt` |
| Live outage walkthrough (API + worker + primary running) | `python scripts/smoke.py` | **PASS**: offline detected, 3 requests held, recovered, incident CLOSED, primary gained exactly 4 records for 4 requests | `docs/evidence-live-walkthrough.txt` |
| Intake benchmark, NFR-03 | `python scripts/bench.py intake` | 600/600 accepted. p50 313 ms, **p95 1347 ms** (target 500: not met) | `docs/evidence-bench-intake.txt` |
| Recovery benchmark, NFR-05 | `python scripts/bench.py recovery` | 100 queued intents delivered **22.0 s** after recovery detection (target 60 s: met) | `docs/evidence-bench-recovery.txt` |
| Runtime OpenAPI vs contract | `python scripts/openapi_diff.py` | 22/22 contract operations present, no missing fields; 28 additive operations (ADR-0002, ADR-0003, ADR-0005); full runtime spec in `contracts/openapi.runtime.json` | `docs/evidence-openapi-diff.md` |
| **Docker Compose stack** (7 containers, two separate Postgres instances) | `docker compose --env-file .env.docker up --build -d` + seed + `scripts/smoke.py` | **PASS**: all containers healthy, web→API proxy works, outage walkthrough passed in 75 s | `docs/evidence-docker-walkthrough.txt` |
| Intake benchmark on Docker (local DB) | `bench intake` | 600/600 accepted, **p95 59 ms** (target 500: met) | `docs/evidence-docker-bench-intake.txt` |
| ADR-0003 live walkthrough on Docker: sandbox → outage → 10 burst + 1 public-form request saved → restore → incident closed in ~33 s → audit chain intact → proof `verified` (5/5 checks) → public verify authentic → tampered report rejected | `python scripts/smoke_lab.py` | **PASS** | `docs/evidence-lab-walkthrough.txt` |
| Frontend type-check + build | `cd apps/web; npm run build` | passes | — |

The continuity database is a hosted Supabase instance with about **300 ms round trip** from this machine. That
latency is the floor for every committed request and dominates all timings above.

## Requirements
| ID | Status | Evidence / notes |
|---|---|---|
| FR-01 Landing | Verified | v2 editorial hero, SignalTopology diagram labelled "Diagram only, not live data", mechanism strip, honest scope. axe-clean at 3 widths. |
| FR-02 Login/logout | Verified | Argon2id, generic error, 401 on protected API, logout revokes the session, CSRF on all writes. Keyboard sign-in tested in browser. |
| FR-03 Tenant/role isolation | Verified | Cross-tenant direct-ID access returns 404. Role matrix enforced server-side. Viewer payload is null. UI hides controls the role cannot use. |
| FR-04 Integration config | Verified | Owner-only enable/disable, owner/operator probe request, both audited. Owner-set webhook addresses only after the public-HTTPS checks in ADR-0005. |
| FR-05 Health/state | Verified | Protocol state machine (property-tested). Stale probe → UNKNOWN pauses relay (integration test). Per-tenant probe and fault scope. |
| FR-06 Independent intake | Verified | Single autocommit INSERT: a 202 means committed. Store unreachable → 503. Commit lost → 503, same-key retry returns the original. Primary killed → intake continues. |
| FR-07 Public form | Verified | Booking form, inline errors, one stable key per draft, "not a booking confirmation" copy. Exercised end to end in the browser. Inquiry/order: API schemas only. |
| FR-08 Idempotent intake | Verified | 10 concurrent same-key posts → 1 row. Changed payload → 409. |
| FR-09 Receipt | Verified | HMAC token (hash stored). No PII. `no-store`. Rate limited. Token kept in URL fragment (asserted in browser test). |
| FR-10 Durable relay | Verified | Atomic claim with SKIP LOCKED, leases, fencing, expired-lease reclaim, backoff, max attempts, ≤4 in flight per integration. |
| FR-11 Primary adapter | Verified | Unique (tenant, external ID). Hash recomputed independently (parity property-tested). Duplicate returns the same primary ID. |
| FR-12 Reconciliation | Verified | Ack must match ID + hash. Lost response after commit → one primary record. |
| FR-13 Queue/detail | Verified | Status, type, window and reference filters kept in the URL. Cursor paging. Drawer dialog. Retry/review with reason and audit. |
| FR-14 Incident lifecycle | Verified | Opens once. Cutoff at RECOVERING. Closes only after backlog reconciled. CLOSED_WITH_REVIEW label. |
| FR-15 Overview metrics | Verified | Live topology + sage inspector + manifest + chronicle, all from the API. Reconciliation invariant tested. |
| FR-16 Audit | Verified | User actions, demo faults, health transitions, incident lifecycle, exports. The app never updates or deletes audit rows. DB-role grant hardening not applied (Supabase `postgres` role). |
| FR-17 Demo control | Verified | Demo workspace + owner/operator + CSRF. Server-side proxy. Per-tenant faults. Real process kill in tests. |
| FR-18 Conflict resolution | Verified | Retry (same ID/hash) or reviewed-with-reason. Payload never changed. |
| FR-19 Export | Verified | JSON and CSV, PII-free, formula-injection guarded (tested). |
| FR-20 Accessibility/responsive | Verified (automated) | axe: 0 serious/critical violations on 12 routes × 3 widths. No horizontal overflow. Skip link, keyboard menu with Escape and focus return, reduced motion. 200% zoom reflow and screen-reader structure are tested automatically on every route. Phones get a step-list topology and stacked request cards. Screenshots: `docs/screens/`. **Limit: this is not a human listening test with NVDA/JAWS.** |
| FR-21 Optional AI | Not built (optional) | — |
| FR-22 Evidence/onboarding | Verified | README run guide, seed, smoke, bench, adapter contract in `/docs`, ADRs, this file. |

## Free hosting (ADR-0004, live)
Web app on Cloudflare (build succeeded), API and demo primary on Vercel, worker as a per-minute tick, Supabase databases. Live (2026-12-05): `https://api.businessalive.tech` (Vercel, syd1, TLS issued) returns ready; `businessalive-primary.vercel.app` healthy; manual ticks moved Northline from UNKNOWN to ONLINE after 3 checks. Cloudflare cron ticks every minute (health checks advance on their own). `https://www.businessalive.tech` serves the app. **Hosted walkthrough PASS** (`python scripts/smoke_lab.py --api https://api.businessalive.tech`, 511 s: outage detected in ~3 min, 11 requests saved, recovered, proof verified 5/5, tamper rejected; `docs/evidence-hosted-walkthrough.txt`). Browser check on www: sandbox sign-in survives reload, intake form loads. `https://businessalive.tech` (apex) serves the app; judge account sign-in works there, the published `demo123` is rejected (401). Repository is public with MIT detected by GitHub.

**2026-12-05 deploy of ADR-0005:** migration 0004 applied to Supabase (version `0004_accounts_webhooks_team`), API and primary redeployed, frontend built by Cloudflare. Live browser check PASS (`apps/web/e2e/live_check.mjs`, `docs/evidence-live-signup.txt`): signup, onboarding, unsafe webhook refused, new form loads, embed demo runs under the strict CSP; www redirects to the apex (301). **Hosted walkthrough FAIL**: the Cloudflare cron stopped calling `/internal/tick` at 2026-12-04 21:02:40 UTC, so no health checks or relays run on the hosted site (`docs/evidence-hosted-walkthrough-2026-12-05-fail.txt`). Needs the owner to check the Worker's cron trigger and `TICK_SECRET` in the Cloudflare dashboard.

## Submission
Done in the repo: README (judge guide), `KIRO_USAGE.md`, `.kiro` hooks, `docs/submission/` (Devpost text, video script, blog/social drafts), captioned demo video recorder `apps/web/e2e/record_demo.mjs` (2:32). Owner actions: upload the video to YouTube (Public), publish blog/LinkedIn (optional bonus), fill and submit Devpost. Guide: `docs/DEPLOY.md`.

## Deployment readiness
Domain `businessalive.tech` is registered by the owner. Plan and checklist: `docs/DEPLOY.md`. Done in code: non-root containers, `$PORT` support, nginx forwards client IPs and sets security headers, Cloudflare Pages `_headers` with CSP, the API refuses https without `COOKIE_SECURE=true`, the seed refuses `demo123` for https (`tests/property/test_deploy_guards.py`). Not done: DNS, hosting, Resend, GitHub push.

## Platform audit
Three independent reviews (security, correctness, UI/UX) and the fixes are in `docs/audit-2026-12-03.md`, with the open items.

## ADR-0003 features (beyond P0)
| Feature | Status | Evidence / notes |
|---|---|---|
| Tamper-evident audit chain | Verified | DB trigger hash chain, UPDATE/DELETE rejected; tampering detected (test_audit_chain_is_append_only_and_detects_tampering). |
| Signed proof report + public verify | Verified | Ed25519; real outage report verifies, tampering fails (integration + 3 property tests, live walkthrough, browser). Found and fixed: integral floats broke the signature after a browser round trip. |
| Judge sandbox | Verified | Isolated, expires (410), rate limited, worker skips expired (test_sandbox_is_isolated_and_expires). |
| Chaos lab: slow primary, worker crash, burst | Verified | One primary record each (test_chaos_*). |
| Outage time machine | Verified | /app/incidents/:id, timeline from stored rows (test_alerts_timeline_and_inbox, browser axe). |
| Impact estimate | Verified | Owner-only setting, labelled estimate (test_impact_settings_and_roles). |
| Embed snippet | Verified (API) | CORS-open status without PII (test_public_status_for_embed_is_cors_open). public/embed-demo.html checked by hand only. |
| Email alerts | Outbox verified; **sending not verified** | Rows written on open/close; sandbox skipped. Resend delivery needs a verified domain + API key (not configured). |
| Outage inbox | Verified | /app/requests?tab=inbox, owner/operator only, mobile cards (browser test with 10 waiting). |

## ADR-0005: real accounts (beyond P0, approved by the owner)
| Feature | Status | Evidence / notes |
|---|---|---|
| Self-service signup | Verified locally | New inbox-only, non-demo workspace; duplicate email 409; per-IP limit (`test_signup_creates_a_real_unconnected_workspace`, `accounts.spec.ts`). **Not yet live**: migration 0004 and redeploy pending. |
| Team invites and members | Verified locally | Single-use, 7 days, hash stored, roles, removal ends sessions (`test_team_invites_roles_and_removal`, browser join flow). |
| Password change | Verified locally | Other sessions end (`test_password_change_signs_out_other_sessions`). No reset email (no sending domain). |
| Webhook connector | Verified locally | Signed delivery exactly once against a test receiver (`test_webhook_connection_delivers_signed_requests_exactly_once`); address rules and the published signature check (`tests/property/test_webhook_safety.py`). DNS re-resolution window remains (ADR-0005). |
| Shared outage window | Verified | Counts agree on detail, timeline and proof (`test_incident_counts_agree_everywhere`). |
| Product UI | Verified locally | Landing, pricing (paid plans marked planned), privacy/terms/security/contact, Setup, team settings, onboarding, phone menu, 404; all in the axe, overflow, zoom and screen-reader matrix. Legal pages are drafts, not reviewed by a lawyer. |
| Billing | Not built | Needs the owner's Stripe account. |

## Non-functional
| ID | Result |
|---|---|
| NFR-01 | Verified (commit-before-202, store-down 503, lost-commit retry). |
| NFR-02 | Verified (concurrent intake, lost response, stale lease). |
| NFR-03 | **Met on Docker (local Postgres): p95 59 ms.** On remote Supabase: p95 1347 ms (not met). p50 313 ms is one DB round trip. The tail comes from TLS connection setup and pool contention against a ~300 ms remote database. Expect it to be met with a same-region database (Docker or co-located hosting); that is not yet measured. |
| NFR-04 | Observed 31–48 s from fault to OFFLINE (target ~33 s). Each probe adds DB round trips on top of the 10 s cadence. |
| NFR-05 | **Met:** 100 intents in 22.0 s after recovery detection (4.55/s). |
| NFR-06 | Verified (direct-ID tests). No RLS yet. |
| NFR-07 | Secrets in gitignored `.env` only. Argon2id. HttpOnly cookie (`COOKIE_SECURE=true` needed behind TLS). Per-process rate limit. |
| NFR-08 | Automated axe pass. Manual WCAG review not done. |
| NFR-09 | Request ID on every response. Validation errors never echo input. |
| NFR-10 | Alembic migration, idempotent seed, restart-safe leases. |

## Needs the owner
1. ~~Rotate the Supabase password~~ Done by the owner.
2. ~~Run docker compose~~ Done: builds and passes the walkthrough. Secrets for it are in the gitignored `.env.docker`.
3. ~~Git~~ Done: local repository on branch `main`, secrets excluded (checked). Not pushed anywhere; commits use your global git identity.
4. Optional: remove the old hand-made tables in Supabase schema `public` from early experiments. The app uses schema `ba` only.

## Scale notes
- The API keeps a pool of 10 connections plus 4 overflow (`DB_POOL_SIZE`, `DB_MAX_OVERFLOW`); the worker keeps the same. Keep total connections under the database limit (about 60 on Supabase free). A test run once hit "too many connections" while the dev stack was also running; tests now use a smaller pool.
- The rate limiter and the 5 s slug cache are per process; on serverless each instance counts separately (ADR-0004).
