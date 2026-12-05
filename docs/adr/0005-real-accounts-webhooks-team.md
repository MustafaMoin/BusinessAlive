# ADR-0005: Real accounts, webhook connector and team invites
Status: accepted (2026-12-06)

## Context
Until now every workspace was seeded (demo) or a 24-hour sandbox, and the only primary system was the demo merchant.
A business could not sign up, connect its own booking system or add staff, so BusinessAlive could only be shown, not
used. The QA and product audits listed this as the main gap between the demo and a product.

## Decision
1. **Signup** (`POST /v1/auth/signup`): creates a user, a workspace (owner role), a public request form and an
   integration of kind `inbox`. It signs the user in. The email must be unused (409 `EMAIL_TAKEN`) and the password at
   least 10 characters. Limited per IP per hour (`SIGNUP_PER_IP_PER_HOUR`, default 5). It can be turned off with
   `SIGNUP_ENABLED=false`. New workspaces are not demo workspaces: no Recovery lab and no fault controls.
2. **Integration kinds** (`integrations.kind`): `demo_adapter` (the existing demo primary), `webhook` and `inbox`.
   With `inbox`, requests are saved and handled from the Requests inbox. The worker never probes or relays them.
3. **Webhook connector** (`PUT/DELETE /v1/workspaces/{id}/integration/connection`, `/rotate-secret`, `/test`), owner only:
   - Each saved request is sent as `POST` with JSON `{id, type: "request.received", kind, received_at, payload_hash, data}`,
     the header `Idempotency-Key: <request id>` and `BusinessAlive-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "t.body")>`.
     The receiver must treat a repeated `Idempotency-Key` as the same request; that keeps delivery exactly-once in effect.
   - 2xx means delivered (the `id` or `booking_id` in the reply is kept as the primary reference). 408, 429, 5xx,
     timeouts and connection errors are retried. Other 4xx answers are permanent and go to the inbox for a person.
   - Outages are detected by probing the optional health address, or the webhook address itself (any answer below 500
     counts as up).
   - The signing secret is shown once. It is stored encrypted with Fernet, using a key derived from `SECRET_KEY` with HKDF.
   - Outbound safety (no arbitrary URL probing): https only, no credentials in the URL, ports 443 and 8443 only, every
     resolved address must be public (no private, loopback, link-local, multicast or reserved ranges). The address is
     checked again before every request. Redirects are not followed and replies are capped at 64 KB.
4. **Team** (`/v1/workspaces/{id}/members`, `/invites`; `/v1/auth/invite-preview`, `/v1/auth/accept-invite`): owners
   create single-use invite links (`/join#<token>`, valid 7 days, at most 20 open). Only the SHA-256 of the token is
   stored, and the token sits in the URL fragment so it does not reach server logs. Owners can revoke invites and remove
   other members (not themselves). Removing a member ends their sessions.
5. **Account**: `POST /v1/auth/password` changes the password and ends the user's other sessions. Owners can edit the
   business name and the list of services shown on the form.
6. **Incident window**: one shared definition (`incident_window()`), from the first failed check to the recovery
   cutoff (or close, or now). It is used by the outage page, the timeline and the proof report so their counts agree.

## Alternatives rejected
- Native connectors for specific booking platforms (Square, Calendly, Fresha and others): each needs partner access
  and its own mapping. The signed webhook covers custom and no-code systems first.
- Email-based invites: they need a verified sending domain. Copyable links work without one.

## Consequences and limits
- There is no email verification and no password reset email yet, because no sending domain is configured.
  Someone who forgets their password needs an owner to invite them again.
- The address check and the connection resolve DNS separately, so a DNS-rebinding attacker has a short window. The
  ports and https-only rules limit what such a request can reach. Pinning the resolved IP for the connection is backlog.
- Billing is not implemented. Every workspace is on the free plan; paid plans are shown as planned.
- Rate limits are per process (see ADR-0004).

## Evidence
`tests/integration/test_accounts.py`: signup creates an unconnected inbox workspace; the business profile drives the
form; invite lifecycle, roles and member removal; password change signs out other sessions; a webhook connection
delivers signed requests exactly once; impossible dates and blank names are rejected; outage counts agree on every
view; customer details are shown to staff only. `tests/property/test_webhook_safety.py`: address rules and signatures.
`apps/web/e2e/accounts.spec.ts`: signup, onboarding, webhook address refusal, invite, join, single use.
