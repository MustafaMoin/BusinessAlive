# 05 · UI/UX specification — Continuity Studio (v2.0)

## Canonical design direction
Replace the v1 dashboard visual system with the approved Signature UI direction: editorial enterprise typography, ivory paper, deep forest infrastructure canvas, signal lime, thin ruled surfaces and an asymmetric topology/inspector composition. Use the original pulse-in-circle mark, no registered trademark symbol unless legally registered. No permanent sidebar, repeated KPI cards, generic AI gradients, glass, template illustrations, fake customers or decorative charts. Distinctive character comes from an operational topology, editorial headlines, disciplined spacing and information hierarchy. Production workflows remain compact and task-focused. `design/command-center-reference.html` is the canonical twelve-screen interactive visual prototype, not a backend implementation. `design/tokens.json` and `design/tokens.css` are the normative style values. `design/brand-mark.svg` is original vector artwork.

## Visual system
- Obsidian #17221F (text), Ivory #F4F3ED (background), Deep Forest #182C25 (network), Signal Lime #D6FA7D (dark-canvas signal and filled action), Sage #E8EADF (inspector), muted #52645A. Dark ink text on lime; never lime text on ivory. Danger #A0352B and warning #875309 on light; use #F0A29A and #F3C98A on dark. Use status text and icon as well as color. Verify contrast in rendered combinations.
- System sans / optional licensed self-hosted Inter, Georgia italic for selective editorial emphasis only, monospace for timestamps and references. Display 48–80px on landing, 36–60px on overview; workflow headings 28–40px; body 14–16px, labels 11–12px. Avoid tracking that damages readability. No remote dependencies for intake.
- Spacing 4/8/12/16/20/24/32/48/64/80. 1px fine rules; 4px control radius, 8px overlays. Flat surfaces; shadow only when needed for layers. Main navigation horizontal, grouped overflow menu on smaller displays, one clear workspace identity. Max content width 1480px, 32–48px desktop gutters, 16px phone gutters. At 360px stack canvas/inspector, expose navigation in an accessible menu and scroll tables inside their containers, not the page. 44px touch targets.
- Motion 150–220ms for state transitions; restrained moving dashes on verified active topology edges only; static text and status remain visible. Pause on stale/unknown or hidden tab; prefers-reduced-motion disables animation. Do not animate fake telemetry or use motion as sole indication.

## Information architecture and routes
| Route | Screen and exact purpose | Priority |
|---|---|---|
| `/` | Marketing landing: headline, interactive-looking but honest workflow diagram, how it works, supported integration, trust limits, CTA to demo and login | P0 |
| `/login` | Split brand/secure sign-in, demo credentials instructions, generic errors | P0 |
| `/app/overview` | Command center: state, route diagram, queue, latest incident, event timeline | P0 |
| `/app/integrations` | Configured adapter, endpoint label, last check, health test, owner enable/disable | P0 |
| `/app/requests` | Filterable requests table, detail drawer with delivery attempts and retry/review | P0 |
| `/app/incidents` | Incident history, timeline, recovery cutoff, report export | P0 |
| `/app/audit` | Actor, action, time, target, correlation ID; filtered audit | P0 |
| `/app/demo` | Restricted demo controls, clear isolation badge, live primary record count, reset instructions | P0 |
| `/app/settings` | Workspace, user profile, logout, integration policy summary; actual settings only | P0 |
| `/b/:slug` | Independent customer intake page, business branding and form | P0 |
| `/receipt` | Opaque token loaded from URL fragment and POSTed to lookup endpoint; safe receipt state | P0 |
| `/docs` | Integration guide, supported scope, demo limitations | P0 |
| `/app/team`, `/app/billing`, `/app/alerts`, `/app/reports` | Fully functional after P1 implementation; hide from P0 nav | P1 |

## Screen-level composition (all 12 P0 routes)
### 01 — Landing `/`
Editorial masthead with original mark, Product/How it works/Security anchor links, Docs, Sign in and Demo. Oversize “Business, uninterrupted.” headline with italic accent, a large original network illustration and mechanism-led three-step proof strip (capture, deliver, recover). Use supported booking-request scope, no invented statistics, logos, guarantees or customer testimonials. Primary CTA opens working demo via authenticated flow; secondary opens integration guide. Footer includes actual privacy/scope information. No generic gradient hero.

### 02 — Login `/login`
Two-column desktop: forest brand panel with signal illustration and short product promise; ivory form area with explicit labels, show/hide password, generic error, busy state and keyboard focus. At phone width show concise brand above form. P0 uses seeded demo accounts; no fake signup/reset flows. Commercial account recovery and signup belong to P1.

### 03 — Documentation `/docs`
Editorial documentation index, compact anchor navigation and reading column, version and capability notice, inline diagram, copyable examples only if accurate, exact adapter and idempotency instructions. Clearly distinguish sample API calls and deployed endpoints. No misleading universal integration claims.

### 04 — Continuity command center `/app/overview`
Horizontal workspace header with accessible route navigation and environment indicator. Editorial title and last probe; main asymmetrical canvas (roughly 65/35): deep forest live topology on left, sage operational inspector on right. The topology reads customer intake → gateway → independently committed ledger → worker → primary adapter. In the compact signature visual, label the origin route “after durable commit”; do not draw a direct gateway bypass. In production use actual state and timestamps from API, no animation until state known. Inspector uses ruled metric rows: accepted, delivered, pending, needs review, reviewed, with same time window and definition; show unknown as unavailable, not zero. Show oldest pending age, last ack, current health and incident state separately. Under canvas show request manifest and system chronicle in two editorial columns; link to detailed views. Demo controls only within isolated demo role/session; never expose outage trigger for a real workspace. On recovery show backlog pending separately from healthy probe. No false confirmation or exactly-once claim.

### Requests and detail
Filters status, type, time range, reference; reset button, cursor next/prev (stack previous cursors). Row keyboard focus opens detail drawer with reference, safe payload for permitted role, current status, source and created time, chronological attempts, primary ID, correlation ID. Retry button only for eligible review/transient failed item and role; confirmation dialog requires reason. Review button requires reason and “not delivered” warning. Show rejected request errors distinctly from service health.

### Integrations
One supported adapter dossier, provider name, connection status, last probe and masked adapter reference. “Run health check” returns actual result, updates latest probe with scheduler coordination; “Disable relay” explains intake availability policy (disabled integration blocks new intake and pauses relay). No arbitrary URL or secret text display. Owner-only mutation. Docs link illustrates signed service contract, test credentials stored server-side.

### Incidents / audit
Chronological incident list with time, duration, state and cutoff counts. Detail shows sequence of probes/state transitions, pending/delivered/reviewed, measured recovery lag. Export redacted report. Audit table exposes safe metadata, actor and action; no raw request payload. Empty state “No incidents recorded” rather than filler chart.

### Public intake and receipt
Independent route on continuity origin. Calm light canvas, business name, service choice, requested date, name/email/note, consent and submit. Offline banner: “We're accepting requests while the business system is temporarily unavailable. Your booking is not confirmed yet.” Online banner optional. Preserve form while retrying. On committed response show unique reference and “Request received — awaiting confirmation”; status link uses opaque token (no PII in URL). Show delivered as “Sent to the business — awaiting confirmation.” If unknown or storage failure, never falsely say received. Request form does not depend on third-party scripts/fonts.

### Demo console
Top environment label “Synthetic data · demo only”. Two side-by-side areas: health controls and primary record ledger. Actions: simulate adapter offline/restore, commit-then-drop-once, inject conflict, refresh; role gated and per demo workspace. Show actual process-stop commands in local docs, not a dangerous web shell. Indicate whether simulated adapter response or real process stopped. Reset only through dedicated demo script or isolated workspace with explicit confirmation; no production reset.

### 10 — Settings `/app/settings`
Quiet editorial workspace profile with ruled key/value rows, actual session role, integration-policy readout, security guidance and logout. Render only supported editable fields/actions. No imaginary billing, team, toggles or notification controls in P0.

### Composition detail for remaining views
- 05 integrations: adapter dossier, topology context, probe evidence timeline, enable/disable confirmation for owner; clearly distinguish configured, disabled and unavailable.
- 06 requests: manifest typography, readable filters and status text, detail drawer with delivery attempts and provenance; only eligible authorized actions.
- 07 incidents: incident timeline with explicit recovery cutoff, counts and review state; selectable evidence detail and real redacted export.
- 08 audit: restrained forensic chronicle, monotonic timestamps and safe metadata, real filters and pagination; no raw secrets or PII.
- 09 demo: “Recovery lab” with actual mode indicator (adapter fault vs process stop), scenario controls, primary record count and test evidence; keep isolated from production.
- 11 intake: independent minimal customer-facing form, business-specific branding rather than admin navigation, clear pending language and stable receipt.
- 12 receipt: single prominent request reference, three-stage status (received, sent, business confirmation separate), safe status polling/refresh, no PII and no implied reservation.

## Component states and behavior
| Component | Required states |
|---|---|
| Health badge | unknown, online, degraded, offline, recovering; icon + text |
| Metric | skeleton, value, zero, unavailable (—), stale timestamp |
| Table | loading, empty, filtered empty, error/retry, paginated, stale |
| Form | idle, validating, submitting, invalid, success, retry with same key, disabled |
| Button | normal, hover, focus-visible, pressed, disabled, loading, success/error toast only after server response |
| Drawer/modal | keyboard focus trap, Escape, return focus, no destructive default |
| Alert | info/warn/error/success; aria-live polite; urgent error assertive when appropriate |
| Route | unauthorized, forbidden, not found, unexpected error, offline/network unavailable |

## UI acceptance checks
Use actual seeded data and live state transitions. Screenshot 1440/1024/768/360, test keyboard-only, screen-reader labels, reduced motion, 200% zoom, color contrast WCAG 2.2 AA target, no layout shift during data load. Provide original design assets and third-party licenses if any. Never mark compliance certified solely from axe.


## Design handoff and implementation gates
- Build reusable TopNav, EditorialHeading, SignalTopology, StatusLabel, InspectorRow, ManifestTable, Chronicle, DetailDrawer, FormField, ReceiptStepper and empty/error/skeleton primitives. Use semantic HTML, not screenshot-as-UI. Bind to runtime APIs and server-authorized capabilities. The prototype's sample counts and controls are explicitly illustrative, never copy them as production data.
- Preserve the twelve existing P0 routes and all 22 functional requirements. The reference uses local hash navigation only; production uses documented routes and opaque receipt tokens. P1/P2 screen inventory is specified in docs/14-design-implementation.md; these are backlog, not active P0 navigation.
- Implement the real vertical slice before cosmetic enhancements; do not replace recovery correctness with visuals. Run design checks for every P0 route and provide screenshots and actual test evidence. No claim of WCAG certification or full production readiness from a static prototype.
