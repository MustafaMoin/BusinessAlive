import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api } from '../api/client'

const PERMISSIONS: Record<string, string[]> = {
  owner: ['View health, requests and incidents', 'See customer details', 'Retry and review requests',
    'Enable or disable the integration', 'Edit workspace settings', 'Use the Recovery Lab (demo)',
    'Read the audit log', 'Generate signed proof reports', 'Export incident reports'],
  operator: ['View health, requests and incidents', 'See customer details', 'Retry and review requests',
    'Use the Recovery Lab (demo)', 'Read the audit log', 'Generate signed proof reports', 'Export incident reports'],
  viewer: ['View health, requests, incidents and proof reports (customer details hidden)'],
}

const POLICY = [
  ['Health check', 'Every 10 s, 3 s timeout'],
  ['Mark offline', 'After 3 failed checks in a row'],
  ['Start recovery', 'After 3 successful checks in a row'],
  ['Delivery retries', '2, 4, 8, 16, 32 s, then every 60 s (with jitter), up to 8 attempts'],
  ['Delivery lease', '30 s; an 8 s timeout per call; at most 4 in flight per integration'],
  ['Receipt validity', '30 days'],
]
const NOTE_PILL: Record<string, string> = { sent: 'pill-good', pending: 'pill-warn', failed: 'pill-bad', skipped: 'pill-quiet' }

export default function Settings() {
  const { user, logout, isOwner, canOperate } = useAuth()
  const ws = user?.workspace_id ?? ''
  const navigate = useNavigate()
  const qc = useQueryClient()
  const settings = useQuery({ queryKey: ['settings', ws], queryFn: () => api.getSettings(ws), enabled: !!ws })
  const notes = useQuery({ queryKey: ['notifications', ws], queryFn: () => api.getNotifications(ws), enabled: !!ws && canOperate, refetchInterval: 10000 })
  const [value, setValue] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [email, setEmail] = useState('')
  const [saved, setSaved] = useState('')

  useEffect(() => {
    const s = settings.data
    if (!s) return
    setValue(s.avg_request_value_cents === null ? '' : (s.avg_request_value_cents / 100).toString())
    setCurrency(s.currency)
    setEmail(s.alert_email ?? '')
  }, [settings.data])

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { currency }
      if (value.trim() !== '') body.avg_request_value_cents = Math.round(Number(value) * 100)
      if (email.trim()) body.alert_email = email.trim()
      else if (settings.data?.alert_email) body.clear_alert_email = true
      return api.patchSettings(ws, body)
    },
    onSuccess: (s) => { qc.setQueryData(['settings', ws], s); setSaved('Saved. The change is recorded in the audit log.') },
    onError: () => setSaved(''),
  })
  const valueInvalid = value.trim() !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)
  const s = settings.data

  return (
    <div className="settings">
      <header className="ph">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Workspace and <em>account.</em></h1>
        </div>
      </header>

      <div className="settings-grid">
        <section aria-labelledby="ws-title">
          <div className="ruled-head"><h2 id="ws-title">Workspace</h2></div>
          <dl className="kv">
            <div><dt>Name</dt><dd>{user?.workspace_name}</dd></div>
            <div><dt>Public form</dt><dd><code>/b/{user?.workspace_slug}</code></dd></div>
            <div><dt>Type</dt><dd>{s?.sandbox ? 'Private sandbox (synthetic, expires)' : user?.demo ? 'Demo (synthetic data, fault controls)' : 'Standard'}</dd></div>
            {s?.expires_at && <div><dt>Expires</dt><dd>{new Date(s.expires_at).toLocaleString()}</dd></div>}
          </dl>
        </section>

        <section aria-labelledby="acct-title">
          <div className="ruled-head"><h2 id="acct-title">Your account</h2></div>
          <dl className="kv">
            <div><dt>Signed in as</dt><dd>{user?.sandbox ? 'Sandbox owner' : user?.email}</dd></div>
            <div><dt>Role</dt><dd style={{ textTransform: 'capitalize' }}>{user?.role}</dd></div>
            <div><dt>Session</dt><dd>HttpOnly cookie, up to 8 hours</dd></div>
          </dl>
          <h3 className="eyebrow" style={{ margin: '20px 0 8px' }}>What your role can do</h3>
          <ul className="perm-list">{(PERMISSIONS[user?.role ?? 'viewer'] ?? []).map((p) => <li key={p}>{p}</li>)}</ul>
          <button className="btn btn-outline" style={{ marginTop: 20 }} onClick={async () => { await logout(); navigate('/login') }}>Sign out</button>
        </section>

        <section aria-labelledby="impact-title" className="panel" style={{ gridColumn: '1 / -1' }}>
          <h2 id="impact-title" style={{ fontSize: 20 }}>Impact and alerts</h2>
          <p className="text-sm" style={{ marginTop: 4 }}>
            The average value turns saved requests into an estimate on proof reports. It is your own number and is always labelled as an estimate.
          </p>
          {settings.isError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>
              Could not load the current settings, so they cannot be edited right now.{' '}
              <button className="btn btn-ghost" onClick={() => settings.refetch()}>Try again</button>
            </div>
          )}
          <form className="settings-form" onSubmit={(e) => { e.preventDefault(); setSaved(''); if (!valueInvalid && s) save.mutate() }} noValidate>
            <div className="form-group">
              <label className="label" htmlFor="avg">Average value of one request</label>
              <input id="avg" className={`input ${valueInvalid ? 'input-error' : ''}`} inputMode="decimal" value={value}
                     onChange={(e) => setValue(e.target.value)} disabled={!isOwner || !s} placeholder="e.g. 45.00"
                     aria-invalid={valueInvalid} aria-describedby={valueInvalid ? 'avg-err' : undefined} />
              {valueInvalid && <div id="avg-err" className="error-message">Enter a number of zero or more.</div>}
            </div>
            <div className="form-group">
              <label className="label" htmlFor="cur">Currency</label>
              <select id="cur" className="input select" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={!isOwner || !s}>
                {['USD', 'EUR', 'GBP', 'PKR', 'INR', 'AED', 'SAR', 'CAD', 'AUD'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="label" htmlFor="alert">Alert email</label>
              <input id="alert" type="email" autoComplete="email" className="input" value={email}
                     onChange={(e) => setEmail(e.target.value)} disabled={!isOwner || !s} placeholder="owner@yourbusiness.com" />
              <p className="text-sm" style={{ marginTop: 6 }}>
                {s?.sandbox ? 'Sandboxes never send real email; alerts are listed below instead.'
                  : s?.email_provider_configured ? 'Emails are sent when an outage starts, when recovery begins and when it completes.'
                  : 'No email provider is configured on this server yet, so alerts are recorded below but not sent.'}
              </p>
            </div>
            {isOwner ? (
              <button className="btn btn-ink" type="submit" disabled={save.isPending || valueInvalid || !s}>{save.isPending ? 'Saving…' : 'Save'}</button>
            ) : <p className="text-sm">Only the owner can change these.</p>}
            <p role="status" className="text-sm" style={{ marginTop: 8 }}>{saved}</p>
            {save.isError && <div className="alert alert-error" role="alert">{(save.error as Error).message}</div>}
          </form>
        </section>

        {canOperate && (
          <section aria-labelledby="out-title" style={{ gridColumn: '1 / -1' }}>
            <div className="ruled-head"><h2 id="out-title">Alert outbox</h2><span className="eyebrow">Latest 50</span></div>
            {!notes.data?.length ? <p style={{ padding: '16px 0' }}>No alerts yet. They appear when an incident opens, recovers or closes.</p> : (
              <ul className="ruled-list">
                {notes.data.map((n) => (
                  <li key={n.id} style={{ gridTemplateColumns: '120px 1fr' }}>
                    <time dateTime={n.created_at}>{new Date(n.created_at).toLocaleString()}</time>
                    <div>
                      <span className={`pill ${NOTE_PILL[n.status] ?? 'pill-quiet'}`}>{n.status}</span>{' '}
                      <strong>{n.subject.replace('[BusinessAlive] ', '')}</strong>
                      <p className="text-sm">to {n.to_email}{n.last_error ? ` · ${n.last_error}` : ''}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section aria-labelledby="policy-title" style={{ gridColumn: '1 / -1' }}>
          <div className="ruled-head"><h2 id="policy-title">Continuity policy</h2><span className="eyebrow">Default values · read-only</span></div>
          <dl className="kv">{POLICY.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </section>
      </div>

      <style>{`
        .settings-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; }
        @media (max-width: 768px) { .settings-grid { grid-template-columns: 1fr; } }
        .settings-form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 20px; margin-top: 20px; align-items: start; }
        .settings-form > button, .settings-form > p, .settings-form > .alert { grid-column: 1 / -1; justify-self: start; }
        @media (max-width: 900px) { .settings-form { grid-template-columns: 1fr; } }
        .kv { margin: 0; }
        .kv > div { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--color-border); flex-wrap: wrap; }
        .kv dt { color: var(--color-muted); font-size: 14px; }
        .kv dd { margin: 0; font-weight: 500; text-align: right; }
        .kv code { font-family: var(--font-mono); }
        .perm-list { padding-left: 18px; display: grid; gap: 4px; color: var(--color-muted); }
      `}</style>
    </div>
  )
}
