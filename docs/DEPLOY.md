# Deploying BusinessAlive to businessalive.tech
Status: **not deployed yet.** This is the plan and checklist. Every step that touches an account (Cloudflare, GitHub,
hosting, Resend) is done by the owner or with the owner's explicit go-ahead.

## Layout
| Address | What | Where |
|---|---|---|
| `https://businessalive.tech` | React app (landing, intake, dashboard, verify, `embed.js`) | Cloudflare Pages |
| `https://api.businessalive.tech` | Continuity API (`services/continuity`) | Container host |
| (no public address) | Worker (`services/worker`) | Same container host, separate process |
| (no public address) | Continuity Postgres | Managed Postgres |
| `https://primary.businessalive.tech` or private | Demo primary (`services/primary-demo`) + its own Postgres | **Different** host or region from the continuity side |

Cloudflare Pages serves static files only, so the Python services and databases need a container host
(for example Fly.io, Railway or Render; check their current free tiers and limits before choosing).

**Failure-domain honesty:** the product claim is that intake survives a primary outage. Only say "independent" in the
demo if the demo primary and its database run on a different provider or region from the continuity API and its
database. If everything runs in one place, describe it as a single-region demo.

The app and API are on the same site (`businessalive.tech`), so the session cookie (`SameSite=Lax`, host-only on
`api.`) is sent with the app's `credentials: 'include'` requests without third-party cookie issues.

## 1. DNS (Cloudflare)
1. Cloudflare dashboard → Add a site → `businessalive.tech` → Free plan.
2. At the registrar, replace the nameservers with the two Cloudflare gives. Wait until Cloudflare shows "Active".
3. SSL/TLS mode: **Full (strict)**.

## 2. Frontend (Cloudflare Pages)
- Connect the GitHub repo. Root directory `apps/web`, build command `npm run build`, output `dist`.
- Environment variable: `VITE_API_URL=https://api.businessalive.tech`.
- Custom domain: `businessalive.tech` (and optionally `www` → redirect).
- `public/_headers` sets security headers and a CSP whose `connect-src` is `https://api.businessalive.tech`.
  If the API address changes, change it there too.
- Client-side routes: Pages serves `index.html` for unknown paths when no `404.html` exists.

## 3. Backend (container host)
Build images from `services/continuity/Dockerfile`, `services/worker/Dockerfile` (context `services/`) and
`services/primary-demo/Dockerfile`. The API runs migrations on start (`python -m app.db.migrate`) and listens on `$PORT`.

Secrets go in the host's secret store, never in git. Generate each with
`python -c "import secrets;print(secrets.token_urlsafe(32))"`.

| Variable | API | Worker | Value |
|---|---|---|---|
| `DATABASE_URL` | ✓ | ✓ | continuity Postgres (not the primary's) |
| `DB_SCHEMA` | ✓ | ✓ | `ba` |
| `SECRET_KEY`, `RECEIPT_HMAC_SECRET` | ✓ | ✓ | new random values (not the local ones) |
| `PRIMARY_ADAPTER_URL`, `PRIMARY_ADAPTER_SECRET` | ✓ | ✓ | demo primary address + shared secret |
| `PUBLIC_APP_URL` | ✓ | ✓ | `https://businessalive.tech` |
| `CORS_ORIGINS` | ✓ | | `https://businessalive.tech` |
| `COOKIE_SECURE` | ✓ | | `true` (the API refuses to start without it when `PUBLIC_APP_URL` is https) |
| `FORWARDED_ALLOW_IPS` | ✓ | | the host's proxy address range, so rate limits see real client IPs |
| `DEMO_PASSWORD` | seed | | unique, 12+ characters (the seed refuses `demo123` for https) |
| `PROOF_SIGNING_KEY` | ✓ | | optional; otherwise derived from `SECRET_KEY` |
| `RESEND_API_KEY`, `ALERT_FROM_EMAIL` | | ✓ | after step 4; e.g. `alerts@businessalive.tech` |
| `ALERT_DEMO_RECIPIENTS` | | ✓ | addresses the public demo workspace may email |

Demo primary: `ADAPTER_SECRET` (same as `PRIMARY_ADAPTER_SECRET`), `PRIMARY_DATABASE_URL` (its own Postgres), `DEMO_MODE=true`.

Seed once: run `python -m app.seed` in the API container with `DEMO_PASSWORD` set.

## 4. Email (Resend)
Add `businessalive.tech` in Resend, copy its DNS records (SPF, DKIM, optional return-path) into Cloudflare DNS,
wait for "Verified", then set `RESEND_API_KEY` and `ALERT_FROM_EMAIL` on the worker. Sandboxes never send.

## 5. Check after deploy
```powershell
python scripts/smoke_lab.py --api https://api.businessalive.tech   # sandbox → outage → recovery → proof → verify
```
Then in a browser: landing → "Break it yourself" → mission → verify link in a private window.
Record the result in `IMPLEMENTATION_STATUS.md` with the date and output file.

## Rollback
Pages keeps previous deployments (promote an older one). Container hosts keep previous releases. Database migrations
are additive; take a database backup before applying a new one.
