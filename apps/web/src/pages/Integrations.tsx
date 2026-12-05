import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../hooks/useAuth'
import { api, API_BASE, type ConnectionTest, type Integration } from '../api/client'
import { formatDateTime } from '../lib/describe'

const HEALTH_TEXT: Record<string, [string, string]> = {
  ONLINE: ['Online', 's-delivered'], DEGRADED: ['Unsteady', 's-waiting'], OFFLINE: ['Offline', 's-review'],
  RECOVERING: ['Recovering', 's-waiting'], UNKNOWN: ['Waiting for first checks', 's-reviewed'],
}

function useCopy() {
  const [copied, setCopied] = useState('')
  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key) } catch { setCopied('') }
  }
  return { copied, copy }
}

function HealthPill({ i }: { i: Integration }) {
  if (i.kind === 'inbox') return <span className="status-pill s-reviewed">Not connected</span>
  const [label, cls] = HEALTH_TEXT[i.health] ?? HEALTH_TEXT.UNKNOWN
  return <span className={`status-pill ${cls}`}>{label}</span>
}

function ConnectForm({ ws, current, onDone }: { ws: string; current?: Integration; onDone: (secret: string | null) => void }) {
  const [url, setUrl] = useState(current?.webhook_url ?? '')
  const [health, setHealth] = useState(current?.health_url ?? '')
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: () => api.connectWebhook(ws, url.trim(), health.trim() || undefined),
    onSuccess: (r) => { qc.setQueryData(['integration', ws], r.integration); onDone(r.signing_secret) },
  })
  return (
    <form onSubmit={(e) => { e.preventDefault(); m.mutate() }} noValidate style={{ marginTop: 16 }}>
      <div className="form-group">
        <label className="label" htmlFor="hook-url">Webhook address</label>
        <input id="hook-url" className="input" inputMode="url" placeholder="https://your-booking-system.com/businessalive"
               value={url} onChange={(e) => setUrl(e.target.value)} aria-describedby="hook-url-hint" />
        <p id="hook-url-hint" className="field-hint">Must be public HTTPS. Each saved request is sent here as a signed POST.</p>
      </div>
      <div className="form-group">
        <label className="label" htmlFor="health-url">Health check address (optional)</label>
        <input id="health-url" className="input" inputMode="url" placeholder="https://your-booking-system.com/health"
               value={health} onChange={(e) => setHealth(e.target.value)} aria-describedby="health-url-hint" />
        <p id="health-url-hint" className="field-hint">Checked regularly to detect outages. Without it, the webhook address is checked: any answer below 500 counts as up.</p>
      </div>
      {m.isError && <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>{(m.error as Error).message}</div>}
      <button className="btn btn-ink" type="submit" disabled={m.isPending || url.trim().length < 10}>
        {m.isPending ? 'Checking the address…' : current?.kind === 'webhook' ? 'Save address' : 'Connect'}
      </button>
    </form>
  )
}

function SecretOnce({ secret }: { secret: string }) {
  const { copied, copy } = useCopy()
  return (
    <div className="panel-sage" style={{ marginTop: 16 }} role="status">
      <h3 style={{ fontSize: 17 }}>Your signing secret</h3>
      <p className="text-sm" style={{ margin: '6px 0 10px' }}>
        Copy it now and store it in your booking system’s settings. It will not be shown again; you can create a new one at any time.
      </p>
      <div className="secret-box">{secret}</div>
      <button className="btn btn-outline" style={{ marginTop: 10 }} onClick={() => copy('secret', secret)}>
        {copied === 'secret' ? 'Copied' : 'Copy secret'}
      </button>
    </div>
  )
}

export default function Integrations() {
  const { user, canOperate, isOwner } = useAuth()
  const ws = user?.workspace_id ?? ''
  const qc = useQueryClient()
  const { copied, copy } = useCopy()
  const [secret, setSecret] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [test, setTest] = useState<ConnectionTest | null>(null)

  const q = useQuery({ queryKey: ['integration', ws], queryFn: () => api.getIntegration(ws), enabled: !!ws,
    refetchInterval: (s) => (s.state.error ? false : 10000) })
  const i = q.data
  const toggle = useMutation({ mutationFn: (enabled: boolean) => api.updateIntegration(ws, enabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['integration'] }) })
  const probe = useMutation({ mutationFn: () => api.triggerProbe(ws), onSuccess: () => qc.invalidateQueries({ queryKey: ['integration'] }) })
  const testM = useMutation({ mutationFn: () => api.testConnection(ws), onSuccess: setTest })
  const rotate = useMutation({ mutationFn: () => api.rotateSecret(ws), onSuccess: (r) => setSecret(r.signing_secret) })
  const disconnect = useMutation({ mutationFn: () => api.disconnect(ws),
    onSuccess: (r) => { qc.setQueryData(['integration', ws], r.integration); setSecret(null); setTest(null) } })
  const formUrl = `${window.location.origin}/b/${user?.workspace_slug}`
  const snippet = `<script src="${window.location.origin}/embed.js"\n  data-slug="${user?.workspace_slug}" data-api="${API_BASE}"\n  data-intake="${window.location.origin}" async></script>`
  const err = (toggle.error || probe.error || testM.error || rotate.error || disconnect.error) as Error | null

  return (
    <div>
      <header className="ph">
        <div>
          <p className="eyebrow">Setup</p>
          <h1>Connect your <em>booking system.</em></h1>
          <p className="lede">Choose where saved requests go, share your request form, and add the outage notice to your website.</p>
        </div>
      </header>

      {q.isLoading ? <div className="sk" style={{ height: 220 }} role="status" aria-label="Loading" /> : q.isError ? (
        <div className="alert alert-error" role="alert">
          Could not load your connection. <button className="btn btn-ghost" onClick={() => q.refetch()}>Try again</button>
        </div>
      ) : i ? (
        <section className="panel" aria-labelledby="conn-title">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <h2 id="conn-title" style={{ fontSize: 20 }}>1. Booking system connection</h2>
            <HealthPill i={i} />
          </div>

          {i.kind === 'demo_adapter' && (
            <p className="text-sm" style={{ marginTop: 8 }}>
              This demo workspace delivers to a built-in demo booking system. Use the Recovery lab to take it offline and back.
            </p>
          )}

          {i.kind === 'inbox' && (
            <>
              <p style={{ marginTop: 8 }}>
                Not connected yet. Your request form already works: every request is saved and listed in the outage inbox for
                your team to handle. Connect a webhook to have BusinessAlive deliver requests to your booking system automatically.
              </p>
              {isOwner ? <ConnectForm ws={ws} onDone={setSecret} /> : <p className="text-sm" style={{ marginTop: 8 }}>Only an owner can connect a booking system.</p>}
            </>
          )}

          {i.kind === 'webhook' && (
            <>
              <dl className="kv" style={{ marginTop: 12 }}>
                <div><dt>Webhook address</dt><dd style={{ overflowWrap: 'anywhere' }}>{i.webhook_url}</dd></div>
                <div><dt>Health check</dt><dd style={{ overflowWrap: 'anywhere' }}>{i.health_url ?? 'Uses the webhook address'}</dd></div>
                <div><dt>Last check</dt><dd>{i.last_probe_at ? formatDateTime(i.last_probe_at) : 'Not yet'}</dd></div>
              </dl>
              {canOperate && (
                <div className="ph-actions" style={{ marginTop: 16 }}>
                  <button className="btn btn-outline" onClick={() => testM.mutate()} disabled={testM.isPending}>
                    {testM.isPending ? 'Testing…' : 'Test connection'}
                  </button>
                  <button className="btn btn-outline" onClick={() => probe.mutate()} disabled={probe.isPending}>Run a health check now</button>
                  {isOwner && <button className="btn btn-outline" onClick={() => setEditing(!editing)}>{editing ? 'Cancel' : 'Change address'}</button>}
                  {isOwner && <button className="btn btn-outline" onClick={() => rotate.mutate()} disabled={rotate.isPending}>New signing secret</button>}
                  {isOwner && <button className="btn btn-ghost" style={{ color: 'var(--color-danger)' }}
                    onClick={() => { if (confirm('Disconnect? Requests will be saved to the inbox and not delivered until you connect again.')) disconnect.mutate() }}>
                    Disconnect</button>}
                </div>
              )}
              {test && (
                <p role="status" className={`alert ${test.ok ? '' : 'alert-error'}`} style={{ marginTop: 12, background: test.ok ? 'var(--color-inspector)' : undefined }}>
                  {test.message}
                </p>
              )}
              {editing && isOwner && <ConnectForm ws={ws} current={i} onDone={(s) => { setEditing(false); if (s) setSecret(s) }} />}
              <details style={{ marginTop: 20 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 44, display: 'flex', alignItems: 'center' }}>
                  What your booking system receives
                </summary>
                <ol className="connect-steps text-sm" style={{ marginTop: 8 }}>
                  <li>A POST with JSON: <code>id</code>, <code>kind</code>, <code>received_at</code>, <code>payload_hash</code> and <code>data</code> (the customer’s details).</li>
                  <li><code>Idempotency-Key</code> is the request ID. If you receive the same ID twice, return the same answer and do not create a second booking.</li>
                  <li>Check <code>BusinessAlive-Signature: t=…,v1=…</code>: HMAC-SHA256 of <code>t + "." + body</code> with your signing secret.</li>
                  <li>Reply 2xx when saved (optionally <code>{'{"id": "your-booking-id"}'}</code>). 5xx, 429 or a timeout is retried; other 4xx is held for review.</li>
                </ol>
              </details>
            </>
          )}
          {secret && <SecretOnce secret={secret} />}

          {isOwner && i.kind !== 'demo_adapter' && (
            <div style={{ marginTop: 20, borderTop: '1px solid var(--color-border)', paddingTop: 16 }}>
              <label className="checkbox-label" htmlFor="intake-on">
                <input id="intake-on" type="checkbox" checked={i.enabled} onChange={(e) => toggle.mutate(e.target.checked)} disabled={toggle.isPending} />
                <span>Accept new requests on my form</span>
              </label>
            </div>
          )}
          {i.kind === 'demo_adapter' && isOwner && (
            <button className={`btn ${i.enabled ? 'btn-outline' : 'btn-primary'}`} style={{ marginTop: 16 }}
                    onClick={() => toggle.mutate(!i.enabled)} disabled={toggle.isPending}>
              {i.enabled ? 'Pause the request form' : 'Resume the request form'}
            </button>
          )}
          {err && <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>{err.message}</div>}
        </section>
      ) : null}

      <section className="panel" style={{ marginTop: 24 }} aria-labelledby="form-title">
        <h2 id="form-title" style={{ fontSize: 20 }}>2. Your request form</h2>
        <p className="text-sm" style={{ marginTop: 6 }}>Share this link anywhere: your website, Google profile, Instagram bio or a QR code at the front desk.</p>
        <div className="secret-box" style={{ marginTop: 12 }}>{formUrl}</div>
        <div className="ph-actions" style={{ marginTop: 10 }}>
          <button className="btn btn-outline" onClick={() => copy('form', formUrl)}>{copied === 'form' ? 'Copied' : 'Copy link'}</button>
          <a className="btn btn-ghost" href={formUrl} target="_blank" rel="noreferrer">Open form ↗</a>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 24 }} aria-labelledby="embed-title">
        <h2 id="embed-title" style={{ fontSize: 20 }}>3. Outage notice on your website</h2>
        <p className="text-sm" style={{ marginTop: 6 }}>
          Paste this before <code>&lt;/body&gt;</code>. While your booking system is down, visitors see a notice with a link to your
          request form. Add <code>data-target="#your-widget"</code> to hide a broken booking widget at the same time. No cookies.
        </p>
        <pre className="snippet" tabIndex={0} aria-label="Embed snippet" style={{ marginTop: 12 }}>{snippet}</pre>
        <div className="ph-actions" style={{ marginTop: 10 }}>
          <button className="btn btn-outline" onClick={() => copy('snippet', snippet)}>{copied === 'snippet' ? 'Copied' : 'Copy snippet'}</button>
          <a className="btn btn-ghost" href={`/embed-demo.html?slug=${encodeURIComponent(user?.workspace_slug ?? '')}&api=${encodeURIComponent(API_BASE)}`}
             target="_blank" rel="noreferrer">Preview on a sample shop ↗</a>
        </div>
        <p role="status" className="sr-only">{copied ? 'Copied to clipboard' : ''}</p>
      </section>
    </div>
  )
}
