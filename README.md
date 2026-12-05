# BusinessAlive

**Keep taking booking requests when your booking system is down, and prove that none were lost.**

Live: **https://businessalive.tech** (public beta, free) · API: `https://api.businessalive.tech` · Built with Kiro

When a small business's booking system fails, customers usually meet an error page and leave. BusinessAlive sits in
front of that system. It saves each customer request in its own store, passes it on **exactly once** when the system
is back, and closes the outage with a **digitally signed report** that anyone can check. It does not confirm
bookings, take payments or promise uptime, and it says so to the customer.

## Get started
- **Use it for your business:** sign up at https://businessalive.tech/signup. You get a live request form at once
  (`/b/<your-business>`), an inbox for saved requests, team invites, and a Setup page to connect your booking system
  with a signed webhook (spec in `docs/adr/0005-real-accounts-webhooks-team.md` and `/docs` in the app).
- **Try it without an account (2 minutes):**
1. Open **https://businessalive.tech** and press **Break it yourself**. You get a private sandbox with its own demo
   booking system for 24 hours.
2. In the **Recovery lab**, follow the 7-step mission:
   - press **Take your system offline**;
   - press **Send 10** (sample customers fill in the real booking form);
   - press **Restore primary**.
3. Watch the saved requests go through, then press **Generate signed proof** and open the verify link in a private
   window. Edit a number in the downloaded JSON and upload it at `/verify`: the page says **Not verified**.

On the free hosted demo the worker runs once a minute, so detecting the outage and the recovery takes about
3 minutes each (about 30 s on Docker, where it runs every 10 s). Demo accounts for the shared "Northline Studio"
workspace are shared privately on request.

## What it does
| Feature | What you see | Where it lives |
|---|---|---|
| Independent intake | Customer form at `/b/<business>` keeps working while the booking system is down; a receipt link shows honest status | `services/continuity/app/api/v1/public.py` |
| Exactly-once relay | Each request has a stable ID and content hash; leases, fencing and an idempotent adapter mean a retry never creates a second booking | `services/worker/worker.py` |
| Outage lifecycle | Health checks open an incident, a recovery cutoff, and close it only when the backlog is delivered or reviewed | worker + `Incidents` page |
| Signed proof reports | Measured from stored rows, sealed with the audit-log head, signed with Ed25519; public `/verify` page | `services/continuity/app/proof.py` |
| Tamper-evident audit log | Hash chain kept by a database trigger; updates, deletes and TRUNCATE are rejected | migrations `0002`, `0003` |
| Recovery lab (chaos) | 6 real failure modes: offline, lost reply, slow system, worker crash, refused request, rush of customers | `Demo` page + `primary-demo` |
| Outage time machine | Replays an incident from stored probes and timestamps | `/app/incidents/:id` |
| Outage inbox | Mobile list of waiting customers with a call-back link | `/app/requests?tab=inbox` |
| Impact estimate | Saved requests × the owner's own average value, labelled as an estimate | Settings + proof report |
| Embeddable notice | One script tag shows a "leave your request" bar on the merchant's site only while it is down | `apps/web/public/embed.js` |
| Accounts and team | Self-service signup, single-use invite links (7 days, hash stored), member removal, password change | `services/continuity/app/api/v1/accounts.py` |
| Webhook connector | Signed POST (HMAC-SHA256) with `Idempotency-Key`; https/public-address checks before every request | `services/continuity/app/core/webhook.py` |
| Roles and security | Owner / operator / viewer, CSRF, Argon2 passwords, rate limits, body size limits, tenant isolation | `services/continuity/app/api` |

## Why "Frankenstein"
BusinessAlive stitches unrelated parts into one living system. The web app and a per-minute cron run on Cloudflare,
the Python API and a serverless worker run on Vercel, Postgres runs on Supabase, and a separate demo "primary" acts as
the merchant's booking system. The same code also runs as a classic long-running stack in Docker Compose. One
protocol (stable IDs, payload hashes, leases, fencing) holds the pieces together.

## Architecture
```
Customer ──▶ businessalive.tech (Cloudflare Worker: React app, embed.js, cron every minute)
                 │ fetch                                     │ POST /internal/tick (secret)
                 ▼                                           ▼
          api.businessalive.tech (Vercel, FastAPI) ── one worker cycle per tick: probes, relay, recovery, alerts
                 │ saves first, then 202                     │ same request ID + payload hash, bearer secret
                 ▼                                           ▼
          Supabase Postgres (schema "ba")            Demo primary (Vercel) ── its own schema "primary_demo"
```
Locally the same services run in Docker Compose with two separate Postgres containers and a long-running worker.
Decisions are recorded in `docs/adr/` (ADR-0004 covers the free hosting trade-offs). The protocol is in
`docs/04-continuity-protocol.md`, contracts are in `contracts/`, and the deployment guide is `docs/DEPLOY.md`.

## Evidence
| Check | Result | Output |
|---|---|---|
| Backend tests (property + integration, real Postgres, real primary process killed and restarted) | 84 passed | `docs/evidence-pytest.txt` |
| Browser tests (axe WCAG 2.2 AA at 320–1440 px, 200% zoom, keyboard, full sandbox mission) | 173 of 174 passed in one run; the failure was the local signup rate limit, passed on rerun | `docs/evidence-ui.txt` |
| Live walkthrough: sandbox → outage → recovery → proof → verify → tamper rejected | PASS | `docs/evidence-lab-walkthrough.txt` |
| Platform audit (security, correctness, UI/UX) with fixes and open items | — | `docs/audit-2026-12-03.md` |

Full requirement-by-requirement status: [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).
How Kiro was used: [KIRO_USAGE.md](KIRO_USAGE.md) and the `.kiro/` directory (specs, steering, hooks).

## Run it yourself (Docker, recommended)
```powershell
copy .env.example .env.docker      # fill in the random values; generate each with:
python -c "import secrets;print(secrets.token_urlsafe(32))"
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker exec continuity-api python -m app.seed
```
Open http://localhost:3000. Locally the demo accounts are `owner@demo.businessalive.io`,
`operator@demo.businessalive.io` and `viewer@demo.businessalive.io`, password `demo123`. The public deployment uses a
different password, and the seed refuses `demo123` for https deployments.

<details><summary>Run without Docker (Windows / PowerShell)</summary>

Prerequisites: Python 3.12, Node 18+, a reachable Postgres.
1. Create `services/continuity/.env` and copy it to `services/worker/.env`:
   ```
   DATABASE_URL=postgresql+asyncpg://USER:PASSWORD@HOST:5432/DBNAME
   DB_SCHEMA=ba
   PRIMARY_ADAPTER_URL=http://127.0.0.1:8081
   PRIMARY_ADAPTER_SECRET=<random>
   SECRET_KEY=<random>
   RECEIPT_HMAC_SECRET=<random>
   ```
   and `services/primary-demo/.env` with `ADAPTER_SECRET=<same as PRIMARY_ADAPTER_SECRET>`,
   `PRIMARY_DATABASE_URL=sqlite+aiosqlite:///./primary_demo.db`, `DEMO_MODE=true`.
2. `pip install -r services/continuity/requirements.txt -r services/primary-demo/requirements.txt`, then
   `cd apps/web; npm install`.
3. `cd services/continuity; python -m app.db.migrate; python -m app.seed`
4. Start the primary (`uvicorn app.main:app --port 8081`), the API (`uvicorn app.main:app --port 8080`), the worker
   (`python worker.py`) and the web app (`npm run dev`).
</details>

## Tests
```powershell
pip install pytest pytest-asyncio hypothesis aiosqlite pyyaml
docker compose --env-file .env.docker --profile test up -d test-db
$env:TEST_DATABASE_URL='postgresql+asyncpg://test:test@127.0.0.1:55433/test'
python -m pytest -v                         # backend (~1 min)
cd apps/web; npx playwright test; cd ../..  # browser (needs the Docker stack on :3000, uses installed Chrome;
                                            # start it with SANDBOX_PER_IP_PER_HOUR=50 and SIGNUP_PER_IP_PER_HOUR=50 for repeat runs)
python scripts/smoke_lab.py                 # live walkthrough (add --api https://api.businessalive.tech for production)
python scripts/secret_scan.py               # no secrets in tracked files
```

## Honest scope
- Public beta. It does not guarantee uptime, and a saved request is not a confirmed booking. Billing is not built:
  every account is on the free plan and paid plans are marked planned. No email verification or password-reset email yet.
- It relays to booking systems that accept a signed webhook and treat a repeated `Idempotency-Key` as the same request.
  Without a connection, requests stay in the inbox for staff. Native connectors for specific platforms are not built.
- The free hosted demo checks once a minute, and its demo primary shares the Supabase instance (separate schema), so
  it does not claim independent failure domains. Email alerts need a verified sending domain and are off.
- Open items: `docs/audit-2026-12-03.md` (Open section) and `IMPLEMENTATION_STATUS.md`.

## License
MIT. See [LICENSE](LICENSE).
