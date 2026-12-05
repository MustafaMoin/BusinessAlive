# How Kiro was used to build BusinessAlive

BusinessAlive was built in the **Kiro IDE** with the Kiro agent, from a product handoff (docs, contracts, design
tokens) to a deployed, tested platform. This file lists only usage that left evidence in this repository.

## 1. Specs: requirements → design → tasks (`.kiro/specs/businessalive/`)
- `requirements.md` holds the EARS-style requirements (intake, idempotent relay, recovery, security, UX). During the
  build Kiro added **Requirement 5, verifiable continuity** (signed proof, tamper-evident audit, sandbox isolation,
  honest impact estimates) when that scope was approved.
- `tasks.md` is the implementation plan. Kiro checks a task only after its acceptance evidence exists; task 12
  (final checks) stayed open until the audit ran. Tasks 15–22 were added for the proof engine, sandbox, chaos lab and
  the platform audit.
- `design.md` is the architecture the code follows: separate continuity and primary stores, worker leases and
  fencing, stable request IDs and payload hashes.

## 2. Steering (`.kiro/steering/` and `AGENTS.md`)
Steering files are loaded into every Kiro session and shaped decisions all the way through:
- `product.md` (never claim guaranteed uptime or confirmed bookings) is why receipts say "this is not a booking
  confirmation" and impact numbers say "estimate only".
- `tech.md` (never acknowledge before commit; stable IDs, payload hash, expiring leases, fencing) is why intake is a
  single autocommit INSERT before the 202, and why the worker re-checks status on the locked row.
- `design.md` (v2 Continuity Studio, no fake analytics, 360 px support) drove the forest/lime/sage UI and the
  accessibility test suite.
- `AGENTS.md` (no fabricated completion; evidence for every claim) is why `IMPLEMENTATION_STATUS.md` lists the command,
  result and output file for each requirement, and why an earlier false "100% complete" claim was retracted.

## 3. Agent hooks (`.kiro/hooks/`)
- `secret-scan-on-save.json`: on every file save, `scripts/secret_scan.py` checks all tracked files for database
  URLs with passwords, Supabase hosts, API keys and private keys. It was added before the repository went public.
- `property-tests-on-protocol-save.json`: when a protocol-critical file is saved (payload hash, proof signing,
  worker, primary canonical form), the Hypothesis property tests run (20 tests, about 15 s, no database needed).

## 4. Agentic implementation with verification
Kiro wrote and changed the code, then ran it rather than assuming it worked:
- **Backend:** FastAPI continuity API, Alembic migrations, relay worker, demo primary. 56 pytest tests (property +
  integration on real Postgres, with a real primary process that is killed and restarted).
- **Frontend:** React/TypeScript app. 114 Playwright tests: axe WCAG 2.2 AA scans at 320–1440 px, 200% zoom, keyboard
  use, and a full sandbox mission through the UI (outage → inbox → recovery → signed proof → public verify).
- **Live runs:** `scripts/smoke.py` and `scripts/smoke_lab.py` against Docker Compose and the hosted stack.
- **Bugs found this way:** a signature that broke after a browser round trip (JavaScript writes `30.0` as `30`), a
  claim race in the worker, and a delivery timeout that could outlive its lease. Each fix has a regression test.

## 5. Independent review with sub-agents
Kiro sub-agents ran separate, read-only reviews in a clean context:
- a security review of the API (rate limits, CSRF on sandbox creation, body size limits, audit-log TRUNCATE);
- a correctness review of the worker and proof measurements;
- two UI/UX reviews from the owner's and customer's point of view.

The findings and fixes are in `docs/audit-2026-12-03.md`; open items are listed there too.

## 6. Research and deployment
Kiro checked current hosting limits with web search (Cloudflare Containers, Vercel Hobby cron, Render/Railway sleep,
Neon compute hours). That research led to **ADR-0004**: a free stack where a Cloudflare cron calls a serverless worker
tick on Vercel every minute. Kiro also deployed the Vercel projects with the Vercel CLI after the owner logged in.
Secrets were generated locally and never shown in chat or committed.

## 7. Architecture decisions recorded with Kiro
`docs/adr/0001`–`0005`: local stores and schema, API contract deviations, the proof/sandbox/chaos features, free
hosting with a scheduled tick, and real accounts with a webhook connector and team invites.

## 8. Product audit and the move from demo to product
After the hackathon deadline was missed, the owner asked for a QA-style audit. Kiro ran four sub-agent reviews (QA,
UX, product/market, code) and reported the findings before changing anything. The owner approved three phases: bug
fixes, product UI and real features. Kiro then wrote ADR-0005, added Requirement 6 and tasks 23–26 to the spec, built
the backend with integration and property tests first, then the UI with Playwright tests (`apps/web/e2e/accounts.spec.ts`).

## What Kiro did not do
- It did not create accounts, buy anything or change DNS. The owner did those in their own dashboards.
- Optional AI features (FR-21) were not built.
