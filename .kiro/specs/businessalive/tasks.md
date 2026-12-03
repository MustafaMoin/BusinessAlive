# Implementation tasks (all unstarted)

- [ ] 1. Review specs, inspect repo, record ADRs and create status/evidence files.
- [ ] 2. Scaffold React/TypeScript, FastAPI services, compose, separate PostgreSQL stores and migrations.
- [ ] 3. Build primary adapter with unique external ID/hash and scoped auth. Test duplicate and conflicting payload.
- [ ] 4. Implement public intake, receipt lookup, commit-before-ack, concurrent idempotency and validation.
- [ ] 5. Implement worker leasing, retry/backoff, lost-response recovery and lease fencing. Run PBT and real DB tests.
- [ ] 6. Implement health probes and incident lifecycle with cutoff reconciliation. Test actual process outage and restore.
- [ ] 7. Add sessions, CSRF, tenant roles, audit and rate limits. Test cross-tenant denials.
- [ ] 8. Implement integration, queue, details, operator retry/review and metrics/report APIs.
- [ ] 9. Build all 12 P0 routes in the v2 Continuity Studio design, with reusable typography, top navigation, topology, inspector, manifests, forms, permission checks and all API-backed states. Run visual and functional acceptance checks in docs/14-design-implementation.md.
- [ ] 10. Add isolated demo controls and primary read-only ledger. Verify demo role limits.
- [ ] 11. Add actual Kiro hook for targeted tests, record meaningful Kiro activity. No fabricated evidence.
- [ ] 12. Execute full acceptance matrix, benchmark, accessibility, secret scan, fix issues.
- [ ] 13. Deploy to verified test environment, document limits, run independent smoke test.
- [ ] 14. Prepare public repository/license, actual demo video, Devpost copy and final checklist.

Do not mark tasks checked until actual evidence passes. P1/P2 remain backlog.
