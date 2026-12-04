# Implementation tasks (status from IMPLEMENTATION_STATUS.md evidence)

- [x] 1. Review specs, inspect repo, record ADRs and create status/evidence files.
- [x] 2. Scaffold React/TypeScript, FastAPI services, compose, separate PostgreSQL stores and migrations.
- [x] 3. Build primary adapter with unique external ID/hash and scoped auth. Test duplicate and conflicting payload.
- [x] 4. Implement public intake, receipt lookup, commit-before-ack, concurrent idempotency and validation.
- [x] 5. Implement worker leasing, retry/backoff, lost-response recovery and lease fencing. Run PBT and real DB tests.
- [x] 6. Implement health probes and incident lifecycle with cutoff reconciliation. Test actual process outage and restore.
- [x] 7. Add sessions, CSRF, tenant roles, audit and rate limits. Test cross-tenant denials.
- [x] 8. Implement integration, queue, details, operator retry/review and metrics/report APIs.
- [x] 9. Build all 12 P0 routes in the v2 Continuity Studio design, with reusable typography, top navigation, topology, inspector, manifests, forms, permission checks and all API-backed states. Run visual and functional acceptance checks in docs/14-design-implementation.md.
- [x] 10. Add isolated demo controls and primary read-only ledger. Verify demo role limits.
- [x] 11. Add actual Kiro hook for targeted tests, record meaningful Kiro activity. No fabricated evidence. (`.kiro/hooks/`: secret scan on save, property tests on protocol save; KIRO_USAGE.md rewritten from evidence.)
- [x] 12. Execute full acceptance matrix, benchmark, accessibility, secret scan, fix issues. (56 backend + 114 browser tests, `scripts/secret_scan.py`, audit in docs/audit-2026-12-03.md.)
- [ ] 13. Deploy to verified test environment, document limits, run independent smoke test. (Vercel API + primary live and ticking; custom domains and hosted smoke test pending.)
- [ ] 14. Prepare public repository/license, actual demo video, Devpost copy and final checklist. (Devpost copy, video script and blog/social drafts in docs/submission/; repo visibility, video recording and submission are owner actions.)

## ADR-0003 (beyond P0, approved by the owner)
- [x] 15. Tamper-evident audit chain (DB trigger, append-only) with SQL re-verification. Evidence: test_proof_and_lab.py.
- [x] 16. Ed25519-signed proof report, public key, public verify page; property test for browser round trip and tampering.
- [x] 17. Judge sandbox (isolated, 24 h TTL, rate limited, expiry enforced by API and worker).
- [x] 18. Chaos lab: slow primary, worker crash after claim, 1–25 customer burst; guided mission UI.
- [x] 19. Outage time machine, outage inbox, impact estimate settings.
- [x] 20. Embed status endpoint + embed.js; alert outbox with Resend sender (sending itself unverified: no domain/key yet).
- [x] 21. Browser test of the full sandbox mission and axe on all new routes (113 Playwright tests pass).
- [x] 22. Deep audit of the whole platform and fixes (docs/audit-2026-12-03.md; open items listed there).
Do not mark tasks checked until actual evidence passes. P1/P2 remain backlog.
