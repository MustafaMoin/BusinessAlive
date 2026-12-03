# BusinessAlive

> Keep business moving when primary systems fail.

BusinessAlive saves customer requests in its own store when a business's primary booking system is down, then passes
them to that system once it recovers. Each request reaches the primary exactly once, keyed by a stable ID. It does
not guarantee bookings, uptime, or payments. Verified status and open blockers are in
[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

## How it works
```
Customer browser ──▶ Continuity API ──▶ Continuity Postgres (schema "ba")
   (/b/:slug)        saves first, then 202        │
                                                   ▼
                                    Worker: health probes, leased relay,
                                    retries with backoff, incident lifecycle
                                                   │  bearer secret, same intent ID + payload hash
                                                   ▼
                                    Primary demo adapter ──▶ its own store (SQLite locally / Postgres in Docker)
```
The protocol is in `docs/04-continuity-protocol.md`. Contracts are in `contracts/`. Design decisions are in `docs/adr/`.

## Run locally without Docker (Windows / PowerShell)
Prerequisites: Python 3.12, Node 18+, and a Postgres database you can reach (local or hosted, e.g. Supabase).

1. **Env files** (all gitignored). Create `services/continuity/.env`, then copy it to `services/worker/.env`:
   ```
   DATABASE_URL=postgresql+asyncpg://USER:PASSWORD@HOST:5432/DBNAME
   DB_SCHEMA=ba
   PRIMARY_ADAPTER_URL=http://127.0.0.1:8081
   PRIMARY_ADAPTER_SECRET=<random>
   SECRET_KEY=<random>
   RECEIPT_HMAC_SECRET=<random>
   ```
   Then create `services/primary-demo/.env`:
   ```
   ADAPTER_SECRET=<same value as PRIMARY_ADAPTER_SECRET>
   PRIMARY_DATABASE_URL=sqlite+aiosqlite:///./primary_demo.db
   DEMO_MODE=true
   ```
   Generate each random value with `python -c "import secrets;print(secrets.token_urlsafe(32))"`.
2. **Install**:
   ```powershell
   pip install -r services/continuity/requirements.txt -r services/primary-demo/requirements.txt
   cd apps/web; npm install; cd ../..
   ```
3. **Migrate and seed** (idempotent): `python scripts/seed.py`
4. **Start four terminals**:
   ```powershell
   cd services/primary-demo; python -m uvicorn app.main:app --port 8081 --env-file .env
   cd services/continuity;   python -m uvicorn app.main:app --port 8080
   cd services/worker;       python worker.py
   cd apps/web;              npm run dev        # http://localhost:3000
   ```
5. **Check it end to end**: `python scripts/smoke.py` (takes about 4 minutes; it takes the demo primary offline and back).

## Run with Docker (verified)
```powershell
# .env.docker holds the compose secrets (keys listed in .env.example); create it once, it is gitignored
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker exec continuity-api python -m app.seed
```

## Demo accounts (synthetic data only)
| Role | Email | Password |
|---|---|---|
| Owner | owner@demo.businessalive.io | demo123 |
| Operator | operator@demo.businessalive.io | demo123 |
| Viewer | viewer@demo.businessalive.io | demo123 |

Public form: `http://localhost:3000/b/northline`. Recovery Lab (owner/operator): `/app/demo`.

## Tests and measurements
```powershell
pip install pytest pytest-asyncio hypothesis aiosqlite pyyaml
docker compose --env-file .env.docker --profile test up -d test-db   # throwaway local test database
$env:TEST_DATABASE_URL='postgresql+asyncpg://test:test@127.0.0.1:55433/test'
python -m pytest -v                        # backend: property + integration (~2 min on the local test-db)
cd apps/web; npx playwright test; cd ../.. # browser: axe + 360/768/1440 + keyboard + flows (needs stack running, uses installed Chrome)
python scripts/smoke.py                    # live outage → recovery walkthrough (seeded northline workspace)
python scripts/smoke_lab.py                # sandbox → outage → recovery → signed proof → public verify (no seed needed)
python scripts/bench.py intake             # NFR-03 (start the API with $env:INTAKE_RATE_PER_MINUTE='5000')
python scripts/bench.py recovery           # NFR-05 (uses its own synthetic "bench" workspace)
python scripts/openapi_diff.py             # runtime API vs contracts/openapi.yaml
```
Property tests need nothing external. Integration tests read `DATABASE_URL` from `services/continuity/.env` (or
`TEST_DATABASE_URL`), create and drop a throwaway `ba_test_*` schema, and start and kill a real primary-demo process.
Results from the last run are in `docs/evidence-*`.

## Routes
Public: `/`, `/login`, `/docs`, `/b/:slug`, `/receipt`, `/verify`, `/verify/:reportId`. Signed in: `/app/overview`,
`/app/integrations`, `/app/requests` (`?tab=inbox` for the outage inbox), `/app/incidents`, `/app/incidents/:id` (time machine),
`/app/audit`, `/app/demo` (Recovery Lab), `/app/proof`, `/app/settings`.

## Beyond P0 (ADR-0003)
Signed proof reports anyone can verify, a tamper-evident audit chain, a one-click judge sandbox (`Break it yourself` on the
landing page), six chaos scenarios, an outage time machine, an owner-entered impact estimate, an embeddable outage notice
(`public/embed.js`, sample at `/embed-demo.html`) and email alerts through Resend (off until `RESEND_API_KEY` and
`ALERT_FROM_EMAIL` are set). See `docs/adr/0003-proof-sandbox-chaos-alerts.md`.

## Scope and disclaimer
P0 hackathon build with synthetic data. It is not production-ready and not an SLA-backed product. P1/P2 items are
in `docs/09-commercial-roadmap.md`.

## License
MIT. See LICENSE.
