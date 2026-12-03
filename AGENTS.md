# Master instructions for the implementation agent

You are the lead product engineer for BusinessAlive. Build the actual end-to-end web application from the specifications in this repository. Begin with P0. You may propose improvements, but record any change in an architecture decision record (ADR) and update requirements, contracts and tests together. Do not quietly broaden scope. Use the user's supplied repository, not a new unrelated project. Never claim something is implemented without running evidence.

## Execution rules
- Read README, all docs, contracts, design tokens, HTML reference, and Kiro spec. Inspect the existing repo and report a concise gap list before edits. Preserve existing work. Keep secrets out of git and browser bundles.
- Build a runnable vertical slice first: public booking request → durable independent storage → primary adapter → actual outage → pending queue → primary recovery → one primary record. Add UI and security progressively. Use actual backend calls, not fabricated results or static metrics.
- Implement P0 requirements and contracts; use migrations, typed validation, structured logs, idempotency, server-side authorization and independent credentials. SQL files are baseline reference; translate into Alembic migrations, don't apply both blindly. Generate OpenAPI from runtime and compare to supplied contract.
- Every phase must run tests and update `IMPLEMENTATION_STATUS.md`: requirement ID, files, command, actual result, known limitations, evidence path. Mark tasks complete only after the acceptance criteria pass. Failed tests remain visible. Do not skip tests or use mock fallback to disguise failed integration.
- Keep the `.kiro` directory tracked. Use Kiro meaningfully for specs, steering, implementation and property-based tests. Record real usage and commits, no fabricated tool history. Do not ignore official eligibility or license rules.
- No unauthorized scanning, live merchant changes, real payments, or production credentials. Demo fault controls only in an isolated environment with synthetic data and authenticated role. Public judge demo should be session-isolated or provide a restricted dedicated account.
- Design from the v2 Continuity Studio direction (docs/05-ui-ux.md and docs/14-design-implementation.md). Implement all 12 P0 routes; use horizontal navigation, forest topology, sage inspector, editorial typography and signal lime; never revive the v1 sidebar design. Prototype data must not ship as real telemetry. Design from the supplied visual direction; no generic AI dashboard, excessive gradients/glass cards, fake terminal text, decorative charts or template branding. Every visible control works or is clearly disabled and marked as later scope. No lorem ipsum.
- Do not deploy, purchase, configure real DNS, send emails or connect real accounts without explicit authorization. Provide commands and documented blockers. Deployment must use independently available resources if claiming real failure-domain separation.

## Required repository layout (implementation target)
```
apps/web/                  # React app, public intake and admin UI
services/continuity/       # FastAPI HTTP API, auth, durable intake
services/worker/           # relay, probes, reconciliation, retry scheduler
services/primary-demo/     # isolated demo merchant and idempotent adapter
packages/contracts/        # shared schemas / generated TS types
infra/                    # compose, deployment configs, migrations per DB
tests/                     # integration, property, e2e, accessibility
scripts/                   # seed, smoke, reset (demo only)
docs/                      # planning and implementation records
.kiro/                     # genuine specs, steering, hooks
```

## Definition of done
`docker compose up --build` starts the local system after documented setup. The same committed code can be deployed to a test environment. Critical P0 tests pass, including real primary process outage, commit-before-response loss, duplicate concurrent intake, restart recovery, cross-tenant isolation and backup storage failure. A full walkthrough and measured results are documented. The UI has real loading, error, empty, offline, and recovery states. Security limitations and P1/P2 deferrals are explicit. Do not market a demo as an SLA-backed enterprise product.

## First prompt to paste into Kiro / Codex / Claude Code
Read every file in this BusinessAlive handoff, including hidden .kiro files. Validate the requirements against the protocol and contracts. Build P0 in the task order, using the design reference and tokens. Start with an implementation plan and a runnable vertical slice; then implement, execute tests, fix failures and record actual evidence. Use real APIs and separate stores, not a frontend-only simulation. Keep P1/P2 as documented backlog. Before claiming done, run the release checklist and list every remaining blocker. Do not modify the scope, make external purchases, expose secrets or deploy to real accounts without approval.
