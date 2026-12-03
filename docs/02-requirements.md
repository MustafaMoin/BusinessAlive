# 02 · Software requirements specification (SRS)

Priority P0 = must build for submission. P1/P2 in commercial roadmap. All acceptance criteria are proposed and must be tested.

## Actors and permission matrix
| Operation | Public visitor | Viewer | Operator | Owner | Worker service |
|---|---|---|---|---|---|
| Submit public intent / get own opaque receipt | Yes | Yes | Yes | Yes | No |
| View workspace health and masked intent metadata | No | Yes | Yes | Yes | scoped |
| View necessary customer details | No | No | Yes | Yes | scoped |
| Retry eligible failed intent | No | No | Yes | Yes | Yes |
| Change integration / policy | No | No | No | Yes | No |
| Demo outage toggle (demo only) | No | No | Yes | Yes | No |
| Review/close conflict | No | No | Yes | Yes | No |
| Audit read | No | masked | Yes | Yes | append only |
| Manage members (P1) | No | No | No | Yes | No |

All dashboard operations require a tenant membership check on the server, not only frontend route protection. Public slug scopes submission, never grants access to workspace data. Internal primary adapter uses per-integration service credential.

## P0 functional requirements
| ID | Requirement | Acceptance criterion |
|---|---|---|
| FR-01 | Landing page and navigation | Landing explains capture/recover, honest scope, links demo/login/docs; responsive and accessible. |
| FR-02 | Session login/logout | Seeded demo owner/operator/viewer authenticate; invalid login generic error; logout invalidates session; protected routes return 401. |
| FR-03 | Tenant and role isolation | Each read/write checks tenant and action permission; two seeded tenants prove no cross-tenant access by ID. |
| FR-04 | Integration configuration | Owner can inspect, enable/disable preconfigured allowlisted demo adapter and run health test; changes audited. Arbitrary URLs disabled P0. |
| FR-05 | Health and state | Probe every 10s by default; timeout 3s; three consecutive failures mark OFFLINE, three successes mark RECOVERING; retry worker checks health; stale probe shows UNKNOWN. |
| FR-06 | Independent intake | Valid request persisted atomically with initial attempt state and receipt token hash before 202; survives primary loss; continuity store failure returns 503. |
| FR-07 | Input and public experience | Booking request form (name, email, service, preferred date, optional note, consent); no actual availability promise; invalid fields show inline errors. Shared inquiry/order intent types have explicit schemas. |
| FR-08 | Idempotent intake | Stable client UUID key; concurrent same key/same normalized payload returns original intent and usable receipt; different payload same key returns 409; no duplicates. |
| FR-09 | Receipt | Opaque receipt token exposes only request reference, timestamps, intent status, safe copy; not customer details; rate limited; no cache. |
| FR-10 | Durable relay | Worker claims eligible records with expiring lease, delivers to primary using intent ID, retries transient failures with backoff; restart safe. |
| FR-11 | Primary adapter | Primary commits record under unique external intent ID, stores payload hash, returns stable primary ID; same ID/different payload conflict; no duplicate side effect. |
| FR-12 | Reconciliation | Successful ack recorded after primary commit, including primary ID; if response lost retry same ID; conflicting/permanent failures held for operator review. |
| FR-13 | Queue and detail | Real filters by status, age, type, search by internal reference; cursor pagination; operator may retry eligible dead-letter entry only; reason and audit recorded. |
| FR-14 | Incident lifecycle | Persistent incident opens at offline threshold; recovery is separate from health; close only after stable health and backlog accepted before recovery cutoff accounted for (delivered or explicitly reviewed). |
| FR-15 | Overview metrics | Counts from DB, with clearly labeled time range; queue oldest age, latest probe, delivery rate; no fake chart values or invented savings. |
| FR-16 | Audit | Append actor, action, target, tenant, timestamp, correlation ID and safe metadata for administrative changes, transitions, review and retries. |
| FR-17 | Demo control | Authenticated isolated demo only: stop/restore primary process or simulated adapter failure, commit-then-drop-response, conflict injection; disclose mode. Public deployment may use controlled adapter fault if actual process control unavailable. No shell access via HTTP. |
| FR-18 | Conflict resolution | Operator inspect reason, confirm primary state, retry eligible fixed issue using same ID, or mark reviewed with reason (not delivered); preserve original request. No blind payload overwrite. |
| FR-19 | Export and incident report | Owner/operator export redacted CSV/JSON incident report, timestamps, request counts, unresolved/reviewed states; prevent CSV injection. |
| FR-20 | Accessibility and responsiveness | All P0 pages keyboard-operable, visible focus, semantic labels, text status alongside color, widths 360/768/1440, reduced-motion support. |
| FR-21 | Optional intelligence | Deterministic incident summary by default; optional LLM receives redacted metrics only; output labeled advisory; no write authority; failure does not affect intake. |
| FR-22 | Evidence and onboarding | README, seed, local setup, primary adapter guide, actual test report, known limitations, public demo instructions and meaningful Kiro evidence. |

## Non-functional requirements / targets
| ID | Target | Verification |
|---|---|---|
| NFR-01 | Durable 202 only after DB commit | failure injection, DB unavailable test |
| NFR-02 | At-least-once relay; one primary effect conditional on adapter | concurrent duplicate and lost-response tests |
| NFR-03 | Local benchmark target p95 intake <500ms at 10 requests/s for 60s; primary independent | record hardware, workload, results; no SLA claim |
| NFR-04 | Detection target within ~33s for persistent failure, based on configured cadence and timeout; measure actual | timestamps in health and incident logs |
| NFR-05 | Recovery target 100 queued intents within 60s after recovery detection for local demo under healthy primary; measure | controlled workload, actual reported throughput |
| NFR-06 | Tenant isolation and RBAC server-enforced | direct API attacks on test tenant IDs |
| NFR-07 | TLS hosted, secrets server side, strong password hashing, secure cookies, rate limiting | config review and tests |
| NFR-08 | Keyboard and WCAG 2.2 AA target, not certification | axe and manual keyboard/zoom checks |
| NFR-09 | Observe correlation ID, structured logs, health and queue metrics; no raw PII in logs | log review and alert exercise |
| NFR-10 | Reproducible migrations, seed and restart without lost committed requests | clean setup and persistence tests |
| NFR-11 | Retention configurable; P0 synthetic only; minimize PII | data map and deletion/export policy |
| NFR-12 | No critical known unresolved release-blocking defects | QA signoff with actual evidence |

## Error and copy rules
HTTP errors return `{error:{code,message,request_id}}`; validation includes safe field messages. Use 400 malformed/unknown payload, 401 missing session, 403 role denied, 404 unavailable resource/tenant, 409 key or state conflict, 422 invalid fields, 429 rate limit, 503 continuity unavailable. Never label pending as confirmed. Public receipt copy: “Request received. The business will confirm availability separately.” During failure of continuity store: “We could not save your request. Please try again. No confirmation has been issued.”
