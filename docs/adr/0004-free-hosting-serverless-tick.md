# ADR-0004: Free hosting with a scheduled worker tick (Cloudflare + Vercel + Supabase)
Status: accepted (2026-12-04)

## Context
The owner wants the public demo to cost nothing. The long-running worker (probes every 10 s, relay, recovery)
needs an always-on process. No free tier we checked provides one: Cloudflare Containers need Workers Paid, Render
and Railway free services sleep, Fly.io's free allowance does not cover three always-on machines, and Vercel Hobby
cron runs at most once a day.

## Decision
| Part | Host | Notes |
|---|---|---|
| Web app + `embed.js` | Cloudflare Worker static assets (`wrangler.jsonc`, `cloudflare/worker.js`) | Free |
| Scheduler | Cron trigger on the same Worker, every minute | Calls `POST /internal/tick` with `TICK_SECRET` |
| Continuity API | Vercel Hobby, root `services/` (`services/api/index.py`, `services/vercel.json`) | Python function |
| Worker | `Worker.run_once()` inside the tick | Same SQL, leases, fencing and idempotency as `run()` |
| Demo primary | Separate Vercel project, root `services/primary-demo` | Own schema `primary_demo` (`PRIMARY_DB_SCHEMA`); a separate Supabase project is supported but not used yet |
| Databases | Supabase: one project, continuity in schema `ba`, demo primary in schema `primary_demo` | Free; the two stores share one Postgres instance |

Docker Compose and the long-running worker stay the local and reference setup. Nothing in the protocol changed.

## Consequences
- Cadence: one cycle a minute. With the 3-check thresholds an outage is detected after about 3 minutes (10 s probes:
  about 30 s), recovery starts about 3 minutes after the primary is back, and the backlog is relayed within a
  minute after that. Lost-reply and worker-crash retries follow on the next ticks. Measured timings in proof reports
  stay truthful because they are read from stored rows.
- Production settings: `PROBE_INTERVAL_SECONDS=45` (each tick probes once) and `PROBE_STALE_SECONDS=180` (claims
  continue between ticks); `SERVERLESS=1`, small DB pools (`DB_POOL_SIZE=3`), `CLIENT_IP_HEADER=x-real-ip`.
- Serverless hosts may skip the ASGI lifespan, so both apps initialize their database on the first request.
- Everything runs on hosted providers, and the demo primary currently shares the Supabase instance (separate schema,
  separate Vercel project). The demo must not claim independent failure domains; the outage demo is a real fault on
  the demo primary, not a database failure.
- Rate limits (login, sandbox, signup, public intake) are kept in process memory, so on serverless each function
  instance counts separately and a cold start resets the count. They slow casual abuse but are not a hard global cap.
  A shared limiter (database or KV) is backlog.
- Vercel Hobby is for non-commercial use. Paid customers need Vercel Pro or another host before billing starts.

## Evidence
`tests/integration/test_serverless.py`: an outage recovered exactly once through `run_once()` ticks (one primary
record per request, incident CLOSED), and the tick endpoint rejects a missing or wrong secret.
