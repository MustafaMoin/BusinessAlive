# 04 · Core continuity and reconciliation protocol

## Health state machine
UNKNOWN (startup or probe stale >35s) → ONLINE after 3 successful probes. ONLINE → DEGRADED on first failure; OFFLINE after 3 consecutive failures. DEGRADED returns ONLINE after success if never reached OFFLINE. OFFLINE → RECOVERING after 3 consecutive successes. RECOVERING → ONLINE after cutoff backlog accounted for; failures return OFFLINE, reopen/retain incident. UNKNOWN pauses automatic relay until a successful current health policy permits it; intake continues. Health probes run every 10s, each bounded by 3s, never overlap per integration. Primary 503, timeout, connection refusal, bad response shape and dependency-not-ready count unhealthy. Primary business rejection (e.g. unavailable booking) is not a health outage. Worker writes latest probe and transitions transactionally; use one probe lease per integration. UI shows last probe time, not fake uptime. Offline incident opens once (unique partial index).

## Intent lifecycle
`PENDING` (durable) → `DELIVERING` (leased) → `DELIVERED` (ack). Transient failure → `RETRY_WAIT` → `DELIVERING`. Permanent error / attempts exhausted → `NEEDS_REVIEW`. Operator may requeue eligible review → `PENDING`; or mark `REVIEWED` with reason. `REVIEWED` is not delivered. Expired lease returns eligible without changing intent identity. No deletion of unaccounted requests. A stale worker must not overwrite newer lease result. Use unique claim token and conditional updates.

## 1. Intake algorithm (FR-06/08)
1. Validate slug, enabled integration, kind and bounded body; sanitize notes as plain text. Rate limit. Normalize values (trim strings, canonical sorted JSON, UTF-8, UTC dates as defined, no floating values). Hash a canonical object {integration_id, payload} using SHA-256; normalize strings with NFC and trim, serialize sorted keys with compact separators, UTF-8, ensure_ascii=false; payload includes kind. No floats. Primary recomputes the same hash using supplied integration_id and payload. Browser creates UUID once before POST; preserve on retry. Request key is not a secret.
2. Generate a new random UUID for intent. To return same receipt on duplicate without storing plaintext, derive opaque receipt token deterministically from intent UUID using a server-only versioned HMAC key, store its SHA-256 hash and key version; keep old key while receipts valid. Token can be `base64url(HMAC(key, intent_id))` without UUID exposure. Unique hash index. Receipt TTL proposed 30 days for synthetic demo. Never log token.
3. Begin transaction; INSERT intent with workspace and unique client key. On conflict lock/read existing row, compare hash, return same intent and derived token for identical payload; different hash → 409. Concurrent submissions handled by DB constraint, not read-before-write alone. Do not send to primary in request handler.
4. Commit before returning HTTP 202. If commit uncertainty, return safe 503 or let client retry same key. Browser does not generate a new key unless user explicitly starts a new request. Return request reference, current status and receipt token; no PII. Same-key replay returns current status, not necessarily PENDING.
5. If continuity DB fails, do not show success. Preserve non-sensitive draft in memory, offer retry. Avoid persistent browser storage of PII by default; retain only key and opaque receipt token for session if necessary. No offline browser guarantee.

## 2. Relay algorithm (FR-10/11/12)
```
while running:
  in short DB transaction:
    claim eligible due intent for healthy/recovering integration
    SELECT ... FOR UPDATE SKIP LOCKED
    set DELIVERING, lease_token=random, lease_until=now+30s
    increment attempt_count; insert started attempt
  commit
  call fixed primary adapter outside transaction (timeout <= 8s)
    use original intent_id, tenant_key, integration_id, canonical hash, immutable payload
  in short transaction, update only if lease_token still matches:
    valid 2xx ack with matching intent ID/hash -> DELIVERED + primary_id
    timeout/429/5xx/network -> RETRY_WAIT or NEEDS_REVIEW at max attempts
    409 different hash or permanent 4xx -> NEEDS_REVIEW
    malformed ack -> RETRY_WAIT with bounded retries
    finalize attempt and release lease
```
Worker starts only if DB ready. Expired DELIVERING rows eligible for reclaim; record expired attempt as unknown. Lease 30s > bounded call 8s; optionally renew for later connectors. Never hold DB locks during network I/O. Claim also checks integration enabled and fresh health. Recheck state at call; a health race is safe because retry is idempotent. At most 4 concurrent calls per integration P0, global bounded pool. Backoff 2s, 4s, 8s, 16s, 32s, then cap 60s plus jitter; max 8 attempts (outage-paused time does not consume attempts). Respect bounded Retry-After. Operator retry resets retry budget with audit but same ID/hash. Set next_attempt_at for due tasks. Worker restart must recover expired leases. At-least-once delivery, not exactly-once network transport.

## 3. Primary adapter transaction
Authenticate worker using scoped bearer secret; derive allowed tenant from server config and validate payload. In one primary DB transaction INSERT primary_requests with unique `(tenant_key, external_intent_id)` and hash; on duplicate compare stored hash. Return stable primary ID and hash only after commit. No extra email/charge/booking side effects in P0; future external side effects require independent idempotency/outbox. Return 409 if different hash. Fault mode “commit then drop response” deliberately fails response after DB commit in isolated demo; next request returns same ID. Never intentionally corrupt production data.

## 4. Incident and conflict semantics
At first offline threshold open incident with timestamps and current integration. At first transition to RECOVERING save cutoff timestamp; on renewed outage before closure, extend cutoff on next recovery and record a new recovery event; backlog measured by intents created <= cutoff, not infinite live inflow. Close only when healthy and all cutoff intents DELIVERED or REVIEWED; label incident `closed_with_review` if any reviewed, never imply successful delivery. New post-cutoff failures remain visible and can open subsequent incident if offline. `NEEDS_REVIEW` holds recovery completion until operator decision; reason visible. For booking preference conflicts, keep intent and inform operator; no promise of slot. For ambiguous primary state, use same key retry or supported read-by-external-ID; do not create a fresh key. For payload correction, create new explicit linked intent only in P1 with audit and customer confirmation. P0 review does not mutate payload.

## 5. Data capture and status examples
- Healthy: request saved first → receipt → worker sends → delivered. UI still says awaiting business confirmation.
- Primary offline: request saved → receipt pending → no relay while offline → worker resumes after health recovery.
- Primary commit but response lost: same ID retried → duplicate recognized → one primary record → delivered.
- Continuity DB unavailable: request not acknowledged; retry same client key. If initial commit succeeded despite lost response, same key finds existing record.
- Both systems down: no guarantee; display honest failure. Multi-region continuity is later scope.

## 6. Reconciliation metrics
`accepted_count` counts committed intents, `delivered_count` status DELIVERED, `reviewed_count` status REVIEWED, `pending_count` PENDING/DELIVERING/RETRY_WAIT, `needs_review_count` distinct, `oldest_pending_seconds` calculated on pending or needs_review. For same filter/window, accepted = delivered + reviewed + pending + needs_review. Delivery rate = delivered / accepted, no division on zero; display “—”. Recovery lag = ack_at - received_at. Display observed detection time (first failed probe to offline transition), not actual unobserved outage onset. No dollar value except explicit assumption. All metrics tenant-scoped and time-window consistent.
