# 14 · Design implementation map — v2.0

This specification supplements, not replaces, the P0 protocol and requirements. Use the local interactive reference to see visual hierarchy and page transitions. Its controls change local illustrative state only. Real route guards, validation, network and backend functionality must be implemented separately.

## Screen-to-API map (P0: twelve routes)
The workspace paths below are relative to `/api/v1/workspaces/{workspace_id}`. Follow the exact methods, schemas and permissions in `contracts/openapi.yaml`; this table is not a substitute for that contract.

| Screen | Main bindings | Components and completion criteria |
|---|---|---|
| Landing `/` | static copy and real links | EditorialHero, MechanismDiagram, proof strip; demo CTA leads to login, docs anchor works, no fabricated telemetry |
| Login `/login` | `/api/v1/auth/login`, `/session`, `/logout` under auth prefix | CredentialForm, status and errors; secure session, no local-storage credentials; seeded demo instructions |
| Docs `/docs` | versioned repository docs | DocsIndex, CodeExample, scope notice, exact supported adapter contract; navigation and copy work |
| Overview `/app/overview` | `/overview`, `/integration`, `/intents`, `/incidents` | SignalTopology, OperationalInspector, Manifest, Chronicle; timestamps, health vs backlog, consistent partition, no direct gateway bypass |
| Integrations `/app/integrations` | `/integration`, `/integration/probe` | AdapterDossier, ProbeEvidence, owner enable/disable with explicit consequence; masked secrets |
| Requests `/app/requests` | `/intents`, `/intents/{intent_id}`, `/retry`, `/review` under intent detail | FilterBar, ManifestTable, DetailDrawer, eligible action confirmation; cursor paging, retry reason, status distinction |
| Incidents `/app/incidents` | `/incidents`, `/incidents/{incident_id}`, `/export` under detail | IncidentTimeline, RecoveryCutoff, evidence inspector, redacted export |
| Audit `/app/audit` | `/audit` | ChronicleTable, permitted metadata, filters and pagination; no PII |
| Demo `/app/demo` | `/demo`, `/demo/fault`, `/overview` | RecoveryLab, isolated role check, actual fault mode and results, primary record count; no production toggle |
| Settings `/app/settings` | `/api/v1/auth/session`, `/api/v1/auth/logout`, `/integration` | WorkspaceDetails, role, policy readout and logout; no unsupported edits |
| Intake `/b/:slug` | `/api/v1/public/{slug}`, `/api/v1/public/{slug}/intents` | BrandedIntake, status banner, field validation, stable key across retry, durable 202 only; no reservation promise |
| Receipt `/receipt` | `/api/v1/public/receipt` | ReceiptStepper, opaque token from fragment, safe state, refresh; no PII in URL or display |

## Component engineering
- CSS tokens from `design/tokens.css`; TypeScript theme types from `tokens.json`. System fonts first, optional self-hosted licensed fonts; no external fonts/scripts for intake. Use the brand SVG and accessible text label. No registered-mark symbol.
- SignalTopology: SVG with viewBox, accessible title/description and nearby textual state. Data edges derive from API: receipt → gateway → committed ledger → worker → primary. Keep durable-first order even when drawing compact visual. Unknown/stale state stops motion and displays timestamp. Recovery after origin healthy is not complete until cutoff reconciled. Do not report a preserved request before persistence is acknowledged.
- OperationalInspector: flat rows with 14px labels, tabular 28–36px values and explanatory caption. Accepted = delivered + pending + needs review + reviewed within same scoped window. Show missing as em dash; no fabricated count. Actual queue/age and latest ack accessible without chart.
- ManifestTable: semantic table, explicit headers, status text, scroll within container; row action button opens accessible drawer, not pointer-only row. Confirm actions with reason, server response and re-fetch. Keep filters reflected in URL where appropriate, no PII.
- Chronicle: monotonic event order, UTC source timestamps displayed in chosen local zone with timezone; no invented timestamps. Use neutral lines and restrained markers.
- FormField/ReceiptStepper: accessible label, hint, error, autocomplete; preserve draft on retry without exposing PII in logs/storage. Pending is not confirmed. Receipt tokens handled per protocol, never in query strings or analytics.
- TopNav: accessible current page, route groups on smaller screens, 44px hit areas, visible focus; no false active P1 items. Role-based menus reflect permissions but server is final authority.

## Additional commercial route inventory (proposed, not in P0)
Existing P1 routes `/app/team`, `/app/billing`, `/app/alerts`, `/app/reports` remain. Following inventory maps the existing commercial modules to future screens; route count is an implementation planning decision, not a new hackathon requirement. Consolidate only with documented ADR.

| Proposed route | Phase | Design and actual behavior |
|---|---|---|
| `/signup` | P1 | Editorial account form, verification state; rate-limited account creation |
| `/verify-email` | P1 | Expiring token workflow, safe messages, resend rules |
| `/forgot-password` | P1 | Enumeration-safe request form |
| `/reset-password` | P1 | Token validation, password policy, session revocation |
| `/pricing` | P1 | Clear plan comparison and usage limits, only approved pricing |
| `/onboarding` | P1 | Stepwise ownership, credentials, contract test, publish only after successful test |
| `/app/team` | P1 | Membership manifest, scoped role changes, invite/revoke evidence |
| `/app/billing` | P1 | Verified provider subscription, invoices, limits; no card collection in own backend |
| `/app/alerts` | P1 | Rule builder, channel verification, outbox delivery history |
| `/app/reports` | P1 | Measured continuity evidence, filters, redacted export, no invented savings |
| `/app/forms` | P1 | Branded form preview, controlled schema and version history |
| `/app/domains` | P1 | Domain ownership and TLS verification, safe publish state |
| `/app/reconciliation` | P1 | Correction proposals, before/after evidence, approval and audit |
| `/app/privacy` | P1 | Retention, export/deletion workflow, unresolved request safeguards |
| `/app/agency` | P1 | Authorized workspace portfolio, no cross-tenant data leakage |
| `/support` | P1 | Help index and authenticated request workflow |
| `/status` | P1 | Independent service state and incident notices, no customer PII |
| `/app/security` | P2 | SSO/SCIM, service accounts and policy; verified role controls |
| `/app/resilience` | P2 | Failure-domain topology, recovery drill history and measured RPO/RTO |
| `/app/connectors` | P2 | Validated connector catalog, capability evidence, supported versions |

## UI-specific verification (supplements core 28 tests)
| ID | Acceptance check |
|---|---|
| UI-01 | All 12 P0 real routes reachable by permitted role; unauthorized deep links rejected; no P1/P2 dead controls. |
| UI-02 | Compare actual app to v2 reference at 1440, 1024, 768, 360; no page overflow, readable topology and forms. |
| UI-03 | Actual health transitions online, offline, recovering, unknown and disabled accurately display text, timestamps and edge state. |
| UI-04 | All counts derive from API and reconcile; no false receipt, no fake charts, reviewed separate from delivered. |
| UI-05 | Keyboard, focus, modal return, contrast, 200% zoom, reduced motion, screen-reader labels; log manual/automated results. |
| UI-06 | API error, stale, loading, empty, retry and forbidden states exercised for each applicable screen. |
| UI-07 | Demo controls isolated and real response handled; no public production outage toggle; actual outage proof recorded separately. |
| UI-08 | Independent customer intake/receipt works without remote visual assets, during primary outage, and fails safely when continuity storage fails. |

## Handoff evidence
Prototype review may confirm layout and local state only. Production acceptance requires actual API-backed screenshots and execution logs. The 12 P0 routes remain the release target; the 20 proposed additional P1/P2 routes are a planning inventory (32 total including P0), not a claim of completion. Commercial expansion requires original commercial gates, funding and owner approval.
