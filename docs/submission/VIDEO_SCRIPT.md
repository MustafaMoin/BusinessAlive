# Demo video script (under 3 minutes)
**Title:** BusinessAlive — Keep Businesses Running When Systems Fail | Kiroween 2026
**Visibility:** Public on YouTube (not Unlisted).

Tip: record the live part on Docker (`docker compose up`), where checks run every 10 s, so the outage and recovery
fit in about a minute. Say so on screen ("local run, checks every 10 s; the hosted demo checks every minute").
Hide browser bookmarks and any tab that shows personal details (registrar, email).

| Time | Show | Say (about) |
|---|---|---|
| 0:00–0:20 | Landing page hero | "When a salon's booking system goes down, customers leave. BusinessAlive keeps taking their requests, delivers each one exactly once when the system is back, and proves it." |
| 0:20–0:45 | Overview: topology, numbers, Recent activity; then Requests | "Everything here is read from the database: saved, waiting, delivered. No fake charts." |
| 0:45–1:45 | Recovery lab: Take your system offline → Send 10 → customer form on a phone-sized window → Outage inbox → Restore primary → requests turn Delivered, incident closes | "The booking system is really down. Customers still get a receipt that says saved, not confirmed. When it's back, each request goes through once." Optionally run "Lose the next reply" and show one record. |
| 1:45–2:10 | Generate signed proof → verify link in a private window → upload an edited file → "Not verified"; flash `docs/evidence-ui.txt` (114 passed) | "The report is signed. Change one number and verification fails. 56 backend and 114 browser tests back every claim." |
| 2:10–2:45 | `.kiro/specs/tasks.md`, `.kiro/steering/tech.md`, `.kiro/hooks/`, `KIRO_USAGE.md`, one Kiro chat where a test caught a bug | "Kiro specs drove the plan, steering enforced 'never acknowledge before commit', hooks scan for secrets and run property tests, and sub-agents audited the code." |
| 2:45–2:55 | Landing "Honest scope" | "BusinessAlive: when systems fail, business stays alive." |
