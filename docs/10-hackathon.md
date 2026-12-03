# 10 · Kiroween 2026 submission and demonstration plan

## Verified rules and constraints
Official submission deadline December 4, 2026 2 PM PST = December 5 3 AM PKT. Build a new working application during the submission window; category Frankenstein combines technologies into a coherent unusual product. Kiro use must be meaningful; insufficient use can disqualify. Public GitHub source, license and root `.kiro` folder (not ignored), working test access, English project write-up and publicly visible YouTube demo video (under three minutes) required. Keep free judge access available through the judging period, currently scheduled to end January 29, 2027 at 1 PM Pacific. See official rules link for current wording. Credit form was recorded by the user; credits are not approved until organizer confirmation. Identity verification may be required. Do not delay P0 for credits. Do not claim student bonus unless current eligibility verified.

## Focus and time budget (planning estimates, not commitments)
- First 8–12 working hours: repo, Kiro specs, two DBs, store-first vertical slice, actual outage and recovery.
- Next 8–12 working hours: authentic dashboard, login/RBAC, public form, queue, incident timeline, conflict/retry.
- Next 6–10 working hours: PBT, integration tests, browser QA, design refinement, deployment and demo rehearsal.
- Reserve final 4–6 hours: video, README, license, source disclosure, Devpost submission and verification. Target submission December 4 at 11 PM PKT (four-hour buffer). Drop P1 scope if behind, not safety gates. Working demo over broad feature list.

## Demo script (under 3 minutes; upload publicly on YouTube)
0:00–0:20 — A business website can be reachable while booking backend is down; lost requests have real costs. Explain supported integration, no booking confirmation promise.
0:20–0:45 — Show healthy dashboard and submit a synthetic request. Show one primary record and durable receipt.
0:45–1:20 — Stop actual primary container locally (or clearly label deployed adapter fault), show failed probe transitions; submit two requests on independent intake. Show pending and receipt; primary unavailable.
1:20–1:55 — Restore primary; show RECOVERING, queue drains and exactly one downstream record per intent. Show commit-then-drop retry proof if time permits; do not fake timestamps or speed.
1:55–2:25 — Show incident report, measured recovery and security/tenant limits. Explain what is not supported (payment, confirmed bookings, arbitrary sites).
2:25–2:55 — Show Kiro spec, actual hooks/steering and tests, one bug caught and fixed; conclusion and working demo URL.
Use actual recorded results, compress idle waiting with visible time cut, English narration/captions. No simulated results described as actual.

## Kiro usage evidence
Start with requirements/design/tasks files in `.kiro/specs/businessalive`. Use Kiro to review and refine, implement at least core protocol/test features, generate property-based tests and investigate failures. Configure an actual hook through Kiro UI to run a targeted test on relevant file/task changes; inspect its generated config, commit it and record actual behavior. Steering files product/tech/design are supplied starting point, not evidence by themselves. Log date, task, Kiro feature, commit, test result and screenshot if useful in `KIRO_USAGE.md`. Do not invent usage or edit timestamps. Other tools may assist; official rules do not explicitly ban them, but Kiro must be central and all contributions accurately disclosed.

## Submission copy starter (edit to match actual build)
**Inspiration:** Businesses lose customer intent when connected systems fail. BusinessAlive is designed to capture eligible requests independently and reconcile them after recovery.
**What it does:** A continuity gateway accepts requests into its own durable ledger, detects primary outages, and relays pending records with idempotent delivery after recovery.
**How built:** Independent web intake, separate PostgreSQL stores, FastAPI worker, React command center and deterministic recovery protocol. State exactly what was implemented and how Kiro was used.
**Challenges:** Ambiguous downstream commit, duplicate retry and honest customer status. Include only actual challenges and test evidence.
**Next:** More vetted connectors, independent hosting redundancy, pilot customers and production security review.

## Checklist
Public GitHub repo with full working source, detectable open-source license approved by owner, third-party attribution, `.kiro` tracked, clean secret scan, setup docs, deployed working URL or allowed test build, restricted judge login if private, public YouTube demo video under three minutes, actual Kiro write-up, category Frankenstein, no misleading stats/guarantees, final Devpost confirmation. Official rules govern; verify eligibility and exact field requirements before submitting.
