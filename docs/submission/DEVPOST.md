# Devpost submission text (copy into the form)

**Project name:** BusinessAlive
**Tagline:** Keep taking booking requests when your booking system is down, and prove none were lost.
**Category:** Frankenstein
**Live site:** https://businessalive.tech
**Repository:** https://github.com/MustafaMoin/BusinessAlive
**Video:** <YouTube URL, Public>

---

## Inspiration
When a salon's or clinic's booking system goes down, customers meet an error page and book elsewhere. The business
usually only learns about it later, and has no record of who tried. Most "uptime" tools tell you the site is down;
none of them keep the customer's request.

## What it does
BusinessAlive sits in front of a business's booking system.
- **Saves first.** While the system is down, customers can still fill in a booking request. BusinessAlive commits it
  to its own database before answering, and gives the customer an honest receipt: "saved, not a confirmed booking".
- **Delivers exactly once.** When the system is back, a worker sends each saved request with a stable ID and a
  content hash. Leases, fencing and an idempotent adapter mean retries, lost replies and worker crashes never create a
  second booking.
- **Proves it.** Every outage ends with a report measured from stored records, sealed with the head of a
  tamper-evident audit log and signed with Ed25519. Anyone can check it at `/verify`; changing one number makes it fail.
- **Lets you break it.** "Break it yourself" creates a private sandbox with its own demo booking system. The Recovery
  lab has six real failure modes: offline, lost reply, slow system, worker crash, refused request, rush of customers.
- Plus: an outage time machine, a mobile outage inbox with call-back links, an owner-entered impact estimate labelled
  as an estimate, an embeddable "leave your request" bar for the merchant's own site, roles (owner/operator/viewer),
  and WCAG 2.2 AA checks on every page.

## How we built it
React + TypeScript front end; FastAPI + SQLAlchemy + Alembic back end; Postgres. A separate demo "primary" service
plays the merchant's booking system with its own store.
- **Hosting (Frankenstein):** the web app and a per-minute cron run on Cloudflare Workers. The API and a serverless
  worker tick run on Vercel. Postgres is on Supabase. The same code also runs as a long-running stack in Docker Compose.
- **Correctness:** intake is a single autocommit INSERT (a 202 means committed). The worker claims with
  `FOR UPDATE SKIP LOCKED`, re-checks status on the locked row, and finalizes only with its own lease token.
- **Proof:** a Postgres trigger chains audit events with SHA-256 and rejects UPDATE, DELETE and TRUNCATE. Reports are
  canonical JSON signed with Ed25519.

## How Kiro was used
- **Specs:** requirements, design and tasks in `.kiro/specs/`. Tasks were checked only when evidence existed, and a
  new requirement (verifiable continuity) was added when that scope was approved.
- **Steering:** product, tech and design steering plus `AGENTS.md` were loaded in every session. They enforced
  "never acknowledge before commit", "no fabricated completion" and the v2 design system. Steering is the reason
  receipts never promise a booking.
- **Hooks:** a secret scan runs on every save before the repo went public, and the Hypothesis property tests run when
  a protocol file changes.
- **Agentic build and verification:** Kiro wrote the code and ran it: 56 backend tests on real Postgres with a real
  primary process killed and restarted, 114 Playwright tests including a full sandbox mission, and live walkthroughs.
  Running the code caught real bugs, e.g. a signature that broke after a browser round trip and a worker claim race.
- **Sub-agents:** independent read-only security, correctness and UX reviews; findings and fixes are in
  `docs/audit-2026-12-03.md`.
- **Research:** web search on current free-tier limits led to ADR-0004 (free hosting with a scheduled tick).
Details: `KIRO_USAGE.md`.

## Challenges
- Making "exactly once" real across a lost reply, a slow system and a crashed worker, and proving it with tests
  rather than claims.
- Free hosting has no always-on process. We turned the worker into a per-minute tick and documented the cost:
  detection takes about 3 minutes instead of about 30 seconds.
- Signing JSON that survives a browser round trip.

## Accomplishments
A judge can break a real system and watch it recover in a few clicks, then verify a signed report without an account.
Every claim in the README links to a test or an output file.

## What we learned
Honest wording is a feature. "Saved, not confirmed" and "estimate only" build more trust than a green checkmark.

## What's next
Adapters for common booking platforms, verified email and SMS alerts, per-region failover, and AI-assisted
call-back drafts (read-only).

## Built with
react, typescript, vite, python, fastapi, sqlalchemy, postgresql, supabase, cloudflare-workers, vercel, docker,
playwright, hypothesis, ed25519, kiro

---

## Testing instructions for judges (public field)
No login is needed: open https://businessalive.tech → **Break it yourself** → follow the 7-step mission in the
Recovery lab. On the free hosting, detection and recovery each take about 3 minutes. After recovery press
**Generate signed proof**, then open the verify link in a private window.

## Demo credentials (private field only — copy the values from `businessalive-secrets.txt`, never commit them)
- Owner: `owner@demo.businessalive.io` / `<DEMO_PASSWORD>`
- Operator: `operator@demo.businessalive.io` / `<DEMO_PASSWORD>`
- Viewer (read-only, customer details hidden): `viewer@demo.businessalive.io` / `<DEMO_PASSWORD>`
