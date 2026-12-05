import { PublicHeader, SiteFooter } from '../components/Brand'

const SECTIONS = [
  ['overview', 'Overview'], ['scope', 'Scope'], ['webhook', 'Webhook connector'], ['adapter', 'Adapter contract'], ['intake', 'Public intake API'],
  ['receipt', 'Receipts'], ['lifecycle', 'Request lifecycle'], ['demo', 'Demo walkthrough'], ['limits', 'Limitations'],
]

const INTAKE = `POST /api/v1/public/{slug}/intents
Idempotency-Key: 7d2f0a3e-5c1b-4b8e-9a51-2f6c0e9d4a10   # one UUID per draft; reuse it on retry

{
  "kind": "booking",
  "name": "Asha Rao",
  "email": "asha@example.com",
  "service": "UX design workshop",
  "preferred_date": "2026-12-20",
  "note": "Afternoon if possible",
  "consent": true,
  "notice_version": "2026-12-v1"
}

202 Accepted   (sent only after the request is committed)
{
  "reference": "592281cb-817f-48a4-addc-e49882fa7cef",
  "status": "PENDING",
  "received_at": "2026-12-03T03:01:39Z",
  "message": "Saved. Waiting to be passed to the business.",
  "receipt_token": "v1.tLUZxYpB…"
}`

const ADAPTER = `POST /internal/v1/intents
Authorization: Bearer <per-integration adapter secret>

{
  "tenant_key": "<workspace id>",
  "integration_id": "<uuid>",
  "external_intent_id": "<intent uuid, identical on every retry>",
  "payload_hash": "<sha256 hex of canonical {integration_id, payload}>",
  "payload": { "kind": "booking", ... }
}

2xx  { "external_intent_id": "<same>", "primary_id": "<stable id>", "payload_hash": "<same>" }
409  same external_intent_id seen with a different hash, or a business rejection  -> held for review
5xx / 429 / timeout                                                                  -> retried later, same ID`

const WEBHOOK = `POST https://your-booking-system.com/businessalive
Content-Type: application/json
Idempotency-Key: 592281cb-817f-48a4-addc-e49882fa7cef      # the request ID, identical on every retry
BusinessAlive-Signature: t=1765000000,v1=5f2c...e81a        # HMAC-SHA256 of "<t>.<raw body>" with your signing secret

{
  "id": "592281cb-817f-48a4-addc-e49882fa7cef",
  "type": "request.received",
  "kind": "booking",
  "received_at": "2026-12-03T03:01:39Z",
  "payload_hash": "<sha256 hex>",
  "data": { "name": "Asha Rao", "email": "asha@example.com", "service": "Consultation", "preferred_date": "2026-12-20", ... }
}

2xx                     delivered (an "id" or "booking_id" in your JSON reply is kept as your reference)
408 / 429 / 5xx / timeout  retried later with the same Idempotency-Key
other 4xx               not retried; the request waits in the inbox for your team`

const VERIFY = `import hmac, hashlib, time

def verify(raw_body: bytes, header: str, secret: str, tolerance=300) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(","))
    t, sig = int(parts["t"]), parts["v1"]
    if abs(time.time() - t) > tolerance:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)`

const HASH = `canonical = {"integration_id": str(integration_id), "payload": normalize(payload)}
# normalize: strings NFC + trimmed, keys sorted, no floats
sha256(json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))`

export default function Docs() {
  return (
    <div className="docs">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <div className="docs-container">
        <nav className="docs-sidebar" aria-label="On this page">
          <p className="eyebrow" style={{ marginBottom: 12 }}>Contents</p>
          <ul>
            {SECTIONS.map(([id, label]) => <li key={id}><a href={`#${id}`} className="docs-nav-link">{label}</a></li>)}
          </ul>
        </nav>

        <main id="main" className="docs-content">
          <section id="overview">
            <p className="eyebrow">Documentation</p>
            <h1 className="editorial-title" style={{ fontSize: 'clamp(36px, 5vw, 60px)', margin: '12px 0 20px' }}>
              Record first. <em>Deliver second.</em>
            </h1>
            <p className="lede">
              The public form posts to BusinessAlive, which commits the request to its own Postgres store before answering.
              A separate worker checks the primary system's health and passes each saved request to it once it answers,
              using the same request ID every time.
            </p>
          </section>

          <section id="scope">
            <h2>Scope</h2>
            <ul>
              <li>Supports booking requests in the UI. Inquiry and order schemas exist in the API.</li>
              <li>"Delivered" means the primary system stored the request. It is not a confirmed booking.</li>
              <li>No payments, no DNS or website failover, no uptime guarantee.</li>
            </ul>
          </section>

          <section id="webhook">
            <h2>Webhook connector</h2>
            <p>Connect your booking system on the Setup page. BusinessAlive sends each saved request to your webhook address as a signed POST, and checks the health address (or the webhook address) to detect outages. While your system is down, requests wait and are sent once it answers again.</p>
            <pre className="code-block" tabIndex={0} aria-label="Webhook request and responses">{WEBHOOK}</pre>
            <h3>Verify the signature</h3>
            <p>Use the raw request body, before any JSON parsing. The signing secret is shown once on the Setup page; you can create a new one there at any time.</p>
            <pre className="code-block" tabIndex={0} aria-label="Signature check in Python">{VERIFY}</pre>
            <h3>Rules your endpoint must follow</h3>
            <ol>
              <li>Treat a repeated <code>Idempotency-Key</code> as the same request: store it once and return the same answer.</li>
              <li>Answer 2xx only after you have stored the request.</li>
              <li>Addresses must be public HTTPS on port 443 or 8443. Redirects are not followed, and replies over 64 KB are cut off.</li>
            </ol>
          </section>

          <section id="adapter">
            <h2>Adapter contract</h2>
            <p>The adapter is the protocol used by the demo booking system in the Recovery lab. Your primary system needs one idempotent endpoint and a health check. The address is fixed in server configuration; BusinessAlive only checks the address you configure.</p>
            <pre className="code-block" tabIndex={0} aria-label="Adapter request and responses">{ADAPTER}</pre>
            <p><code>GET /internal/v1/health</code> must answer <code>200 {'{"status":"ok"}'}</code>. Anything else (non-200, timeout over 3 s, bad body) counts as unhealthy.</p>
            <h3>Rules your adapter must follow</h3>
            <ol>
              <li>Store the request and a unique key on <code>(tenant_key, external_intent_id)</code> in one transaction.</li>
              <li>On a repeat of the same ID and hash, return the original <code>primary_id</code>. Do not create a second record.</li>
              <li>Recompute the hash yourself and reject a mismatch.</li>
              <li>Answer only after your commit. Do not trigger external side effects (emails, charges) outside your own idempotency.</li>
            </ol>
            <h3>Canonical hash</h3>
            <pre className="code-block" tabIndex={0} aria-label="Hash algorithm">{HASH}</pre>
          </section>

          <section id="intake">
            <h2>Public intake API</h2>
            <pre className="code-block" tabIndex={0} aria-label="Intake request and response">{INTAKE}</pre>
            <p>Same key and same details return the original reference and receipt. Same key with different details returns <code>409 IDEMPOTENCY_CONFLICT</code>. If the continuity store is unavailable, the API returns <code>503</code> and nothing is confirmed.</p>
          </section>

          <section id="receipt">
            <h2>Receipts</h2>
            <p>The receipt token is an HMAC of the request ID; only its hash is stored. <code>POST /api/v1/public/receipt</code> returns the reference, status, time and a plain message, never customer details. The status page keeps the token in the URL fragment so it is not sent in server logs.</p>
          </section>

          <section id="lifecycle">
            <h2>Request lifecycle</h2>
            <dl className="kv">
              {[
                ['PENDING', 'Saved; waiting for a healthy primary.'],
                ['DELIVERING', 'A worker holds a 30 s lease and is sending it.'],
                ['RETRY_WAIT', 'Last attempt failed temporarily; retry scheduled with backoff.'],
                ['DELIVERED', 'Primary stored it and returned a primary ID.'],
                ['NEEDS_REVIEW', 'Rejected by the primary or out of attempts; an operator decides.'],
                ['REVIEWED', 'Closed by an operator with a reason. Counted separately from delivered.'],
              ].map(([k, v]) => <div key={k}><dt><code>{k}</code></dt><dd>{v}</dd></div>)}
            </dl>
          </section>

          <section id="demo">
            <h2>Demo walkthrough</h2>
            <ol>
              <li>Sign in as the demo owner or operator.</li>
              <li>Open the public form at <code>/b/northline</code> in another tab and submit a request.</li>
              <li>In Recovery Lab, take the primary offline. Within about 30 s health shows OFFLINE and an incident opens.</li>
              <li>Submit more requests. They are saved and wait in Requests.</li>
              <li>Restore the primary. After three good checks it replays the backlog and the incident closes.</li>
            </ol>
          </section>

          <section id="limits">
            <h2>Limitations</h2>
            <ul>
              <li>One connection per workspace. Outage thresholds are fixed and cannot be edited yet.</li>
              <li>No native connectors for specific booking platforms yet; use the webhook.</li>
              <li>Rate limiting is per API process.</li>
              <li>Both stores running on one machine is not independent hosting. Real separation needs separate infrastructure.</li>
              <li>If both BusinessAlive and the primary are down, requests cannot be saved, and the form says so.</li>
            </ul>
          </section>
        </main>
      </div>
      <SiteFooter />

      <style>{`
        .docs { min-height: 100vh; display: flex; flex-direction: column; }
        .docs-container { flex: 1; display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 56px;
          max-width: 1200px; width: 100%; margin: 0 auto; padding: 40px var(--gutter-desktop) 64px; }
        .docs-sidebar { position: sticky; top: 24px; height: fit-content; }
        .docs-sidebar ul { list-style: none; padding: 0; border-left: 1px solid var(--color-border); }
        .docs-nav-link { display: flex; align-items: center; min-height: 36px; padding: 0 12px; font-size: 14px; color: var(--color-muted); }
        .docs-nav-link:hover { color: var(--color-ink); }
        .docs-content { min-width: 0; }
        .docs-content section { padding: 28px 0; border-top: 1px solid var(--color-border); }
        .docs-content section:first-child { border-top: none; padding-top: 0; }
        .docs-content h2 { font-size: 26px; margin-bottom: 12px; }
        .docs-content h3 { font-size: 17px; margin: 20px 0 8px; }
        .docs-content p, .docs-content li { color: var(--color-muted); max-width: 72ch; }
        .docs-content ul, .docs-content ol { padding-left: 22px; display: grid; gap: 6px; }
        .docs-content code { font-family: var(--font-mono); font-size: 13px; color: var(--color-ink); }
        .code-block { background: var(--color-forest); color: var(--color-dark-text); padding: 18px; margin: 12px 0;
          font-family: var(--font-mono); font-size: 13px; overflow-x: auto; white-space: pre; }
        .kv > div { display: grid; grid-template-columns: 150px 1fr; gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--color-border); }
        .kv dd { margin: 0; color: var(--color-muted); }
        @media (max-width: 768px) {
          .docs-container { grid-template-columns: minmax(0, 1fr); padding: 24px var(--gutter-mobile) 48px; gap: 16px; }
          .docs-sidebar { position: static; }
          .kv > div { grid-template-columns: 1fr; gap: 4px; }
        }
      `}</style>
    </div>
  )
}
