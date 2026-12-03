# 11 · Implementation plan and handover gates

| Phase | Deliverables | Exit gate |
|---|---|---|
| 0 | Repo skeleton, Git ignore, lockfiles, Compose, env, migrations, Kiro reviewed spec | clean build and DB readiness |
| 1 | Primary adapter, intake, receipt, durable store, lease worker | T06–T12, T26, T28 actual pass |
| 2 | Probe state, incident, retries, conflicts, recovery metrics | T05, T13–T15, T25/T27 pass |
| 3 | Auth, RBAC, public form, command center, queue, integration, incident/audit screens | T01–T04, T09, T16–T20 pass |
| 4 | Accessibility, security, benchmark, operational docs, deployment | T21–T24, all release gates |
| 5 | Submission materials, actual video, Kiro evidence, license, public demo | Devpost confirmation before deadline |
| 6 | P1 beta modules, discovery and paid pilots | separate signoff, no production claim until tested |
| 7 | P2 enterprise resilience/compliance | independent security and operational verification |

## Developer must deliver
- Source repo with maintainable code, migrations, reproducible setup, Docker config, `.env.example`, lockfiles, licenses, no secrets. OpenAPI generated from implementation, documented adapter contract, data model and ADRs.
- Fully functioning 12 web routes for P0 in the v2 Continuity Studio design; original SVG/icon assets or licensed assets; tokens and responsive layouts; screenshots of actual app. No unused fake buttons or mock metrics.
- Actual unit, property, integration, E2E, accessibility, security and benchmark evidence, requirement traceability, known issues. Test results dated with environment and commit hash.
- Deployment instructions and working test URL; backup/restore, monitoring, incident and rollback runbooks; separate demo credentials shared via allowed private field only. Data retention/privacy notices for scope.
- `IMPLEMENTATION_STATUS.md`, `KIRO_USAGE.md`, release notes, README, demo script/video, final submission writeup. Each phase must record what remains.

## Final acceptance checklist (unchecked until evidence exists)
- [ ] New working project, meaningful Kiro implementation and category fit.
- [ ] Separate stores and actual independent intake path; no fake UI.
- [ ] Primary outage, restore and ambiguous response verified; one primary record per accepted unique key in tested scenario.
- [ ] No confirmation on failed continuity storage; no false booking/payment confirmation.
- [ ] Tenant role checks, demo isolation, credentials protected, logs redacted.
- [ ] Real dashboard metrics, states and functional navigation; polished desktop/mobile UI and accessibility checks.
- [ ] Public source, license, `.kiro` directory, test evidence and runnable demo verified from fresh environment.
- [ ] All P0 gates passed or limitations clearly disclosed; P1/P2 not falsely claimed complete.
- [ ] Final submission received before deadline.
