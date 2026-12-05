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
- [x] 13. Deploy to verified test environment, document limits, run independent smoke test. (Cloudflare + Vercel + Supabase live; hosted smoke_lab PASS, docs/evidence-hosted-walkthrough.txt.)
- [ ] 14. Prepare public repository/license, actual demo video, Devpost copy and final checklist. (Devpost copy, video script and blog/social drafts in docs/submission/; repo public, video recorded. The Kiroween 2026 entry was not submitted before the deadline; kept for the next event.)

## ADR-0003 (beyond P0, approved by the owner)
- [x] 15. Tamper-evident audit chain (DB trigger, append-only) with SQL re-verification. Evidence: test_proof_and_lab.py.
- [x] 16. Ed25519-signed proof report, public key, public verify page; property test for browser round trip and tampering.
- [x] 17. Judge sandbox (isolated, 24 h TTL, rate limited, expiry enforced by API and worker).
- [x] 18. Chaos lab: slow primary, worker crash after claim, 1–25 customer burst; guided mission UI.
- [x] 19. Outage time machine, outage inbox, impact estimate settings.
- [x] 20. Embed status endpoint + embed.js; alert outbox with Resend sender (sending itself unverified: no domain/key yet).
- [x] 21. Browser test of the full sandbox mission and axe on all new routes (113 Playwright tests pass).
- [x] 22. Deep audit of the whole platform and fixes (docs/audit-2026-12-03.md; open items listed there).
## ADR-0005 (real product, approved by the owner)
- [x] 23. QA fixes: shared incident window, date/name validation, customer column for staff, session expiry handling, 404 page.
- [x] 24. Signup, invites, members, password change; webhook connector with SSRF guard and signed delivery (test_accounts.py, test_webhook_safety.py).
- [x] 25. Product UI: landing, pricing (free now, paid plans marked planned), legal pages, Setup page, team settings, onboarding, mobile menu (accounts.spec.ts).
- [ ] 26. Apply migration 0004 to the hosted database, redeploy, and run the hosted smoke test and a live signup.
Do not mark tasks checked until actual evidence passes. P1/P2 remain backlog.
