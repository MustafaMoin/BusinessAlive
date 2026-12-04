# Deploying BusinessAlive (free hosting, ADR-0004)
| Address | What | Host |
|---|---|---|
| `https://businessalive.tech` | Web app, `embed.js`, every-minute cron | Cloudflare Worker (`wrangler.jsonc`) |
| `https://api.businessalive.tech` | Continuity API + `/internal/tick` | Vercel project, root `services` |
| `https://<primary>.vercel.app` | Demo primary (adapter + fault controls) | Vercel project, root `services/primary-demo` |
| — | Continuity DB (schema `ba`) / primary DB | Supabase, two projects |

Secrets live only in the hosts' secret stores. Generate with `python -c "import secrets;print(secrets.token_urlsafe(32))"`.

## 1. Databases (Supabase)
Use the **Session pooler** connection string (Project → Connect). Vercel has no IPv6, and the direct host is IPv6-only.
Continuity: the existing project. Apply migrations once from a machine with its URL in `services/continuity/.env`:
`cd services/continuity; python -m app.db.migrate`. Primary: a new project; its tables are created on first request.

Both `vercel.json` files pin functions to `syd1`, next to the Supabase region (ap-southeast-2). Change both together if the database moves.

## 2. Demo primary (Vercel project 1)
Import the GitHub repo, **Root Directory `services/primary-demo`**, framework "Other". Environment variables:
`ADAPTER_SECRET`, `PRIMARY_DATABASE_URL` (primary project's session-pooler URL), `DEMO_MODE=true`, `DB_POOL_SIZE=2`.

## 3. Continuity API (Vercel project 2)
Import the same repo, **Root Directory `services`**, framework "Other". Environment variables:

| Variable | Value |
|---|---|
| `DATABASE_URL` | continuity project's session-pooler URL |
| `DB_SCHEMA` | `ba` |
| `SECRET_KEY`, `RECEIPT_HMAC_SECRET`, `TICK_SECRET` | new random values |
| `PRIMARY_ADAPTER_URL` | demo primary URL from step 2 |
| `PRIMARY_ADAPTER_SECRET` | same as `ADAPTER_SECRET` |
| `PUBLIC_APP_URL` | `https://businessalive.tech` |
| `CORS_ORIGINS` | `https://businessalive.tech` |
| `COOKIE_SECURE` | `true` |
| `CLIENT_IP_HEADER` | `x-real-ip` |
| `SERVERLESS` | `1` |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | `3` / `2` |
| `PROBE_INTERVAL_SECONDS` / `PROBE_STALE_SECONDS` / `PROBE_TIMEOUT_SECONDS` | `45` / `180` / `10` (serverless cold starts) |

Domains: add `api.businessalive.tech`; in Cloudflare DNS add the CNAME Vercel shows, **DNS only (grey cloud)**.

## 4. Web app + cron (Cloudflare)
Workers & Pages → `businessalive` → build command `cd apps/web && npm ci && npm run build`, build variable
`VITE_API_URL=https://api.businessalive.tech`. Settings → Variables and Secrets → secret `TICK_SECRET` (same value as
on Vercel). Domains & Routes → custom domain `businessalive.tech`.
The app and API share the site `businessalive.tech`, so the session cookie works. On `*.workers.dev` and
`*.vercel.app` addresses sign-in does not work (different sites); use the custom domains.

## 5. Seed and check
Seed the demo accounts with a new password (the seed refuses `demo123` for https and replaces an old password):
`$env:PUBLIC_APP_URL='https://businessalive.tech'; $env:DEMO_PASSWORD='<12+ chars>'; python -m app.seed` (in `services/continuity`).
Then: `python scripts/smoke_lab.py --api https://api.businessalive.tech`. Expect each step to take minutes (one cycle a minute).

## Rollback
Cloudflare and Vercel keep earlier deployments (promote one). Migrations are additive; back up the database first.
