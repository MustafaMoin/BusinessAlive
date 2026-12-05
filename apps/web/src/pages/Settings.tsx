import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../hooks/useAuth'
import { api, type Role } from '../api/client'
import { formatDateTime } from '../lib/describe'

const PERMISSIONS: Record<string, string[]> = {
  owner: ['Everything operators can do', 'Connect the booking system and change the request form', 'Invite and remove team members',
    'Change alerts and business details'],
  operator: ['See requests with customer details', 'Retry and review requests', 'Read the audit log',
    'Create signed outage reports and downloads'],
  viewer: ['See status, outages and reports (customer details hidden)'],
}
const POLICY = [
  ['Health checks', 'Automatic, a few seconds apart on a dedicated server; about once a minute on the hosted beta'],
  ['Outage detected', 'After 3 failed checks in a row'],
  ['Recovery starts', 'After 3 successful checks in a row'],
  ['Delivery retries', 'Quickly at first, then every minute, up to 8 attempts; then held for review'],
  ['Customer status links', 'Work for 30 days'],
]
const NOTE_PILL: Record<string, string> = { sent: 's-delivered', pending: 's-waiting', failed: 's-review', skipped: 's-reviewed' }
const ROLE_LABEL: Record<string, string> = { owner: 'Owner', operator: 'Operator', viewer: 'Viewer' }

function BusinessProfile({ ws, editable }: { ws: string; editable: boolean }) {
  const qc = useQueryClient()
  const s = useQuery({ queryKey: ['settings', ws], queryFn: () => api.getSettings(ws), enabled: !!ws }).data
  const [name, setName] = useState('')
  const [services, setServices] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { if (s) { setName(s.name); setServices(s.services.join('\n')) } }, [s])
  const save = useMutation({
    mutationFn: () => api.patchSettings(ws, { name: name.trim(), services: services.split('\n').map((x) => x.trim()).filter(Boolean) }),
    onSuccess: (r) => { qc.setQueryData(['settings', ws], r); qc.invalidateQueries({ queryKey: ['session'] }); setMsg('Saved. Your request form shows the new details.') },
  })
  const list = services.split('\n').map((x) => x.trim()).filter(Boolean)
  const invalid = name.trim().length < 2 || list.length === 0 || list.length > 20 || list.some((x) => x.length > 80)
  return (
    <section className="panel" aria-labelledby="biz-title" style={{ gridColumn: '1 / -1' }}>
      <h2 id="biz-title" style={{ fontSize: 20 }}>Business profile</h2>
      <p className="text-sm" style={{ marginTop: 4 }}>What customers see on your request form.</p>
      {!editable ? (
        <dl className="kv" style={{ marginTop: 12 }}>
          <div><dt>Business name</dt><dd>{s?.name}</dd></div>
          <div><dt>Services</dt><dd>{s?.services.join(', ')}</dd></div>
        </dl>
      ) : (
        <form className="settings-form" onSubmit={(e) => { e.preventDefault(); setMsg(''); if (!invalid) save.mutate() }} noValidate>
          <div className="form-group">
            <label className="label" htmlFor="biz-name">Business name</label>
            <input id="biz-name" className={`input ${name.trim().length < 2 ? 'input-error' : ''}`} value={name} maxLength={80}
                   onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="form-group" style={{ gridColumn: 'span 2' }}>
            <label className="label" htmlFor="biz-services">Services (one per line)</label>
            <textarea id="biz-services" className={`input ${invalid && list.length !== 0 ? '' : ''}`} rows={4} value={services}
                      onChange={(e) => setServices(e.target.value)} aria-describedby="biz-services-hint" />
            <p id="biz-services-hint" className="field-hint">Up to 20 services, each up to 80 characters. Customers choose one.</p>
          </div>
          <button className="btn btn-ink" type="submit" disabled={save.isPending || invalid}>{save.isPending ? 'Saving…' : 'Save profile'}</button>
          <p role="status" className="text-sm">{msg}</p>
          {save.isError && <div className="alert alert-error" role="alert">{(save.error as Error).message}</div>}
        </form>
      )}
    </section>
  )
}

function Team({ ws, isOwner }: { ws: string; isOwner: boolean }) {
  const qc = useQueryClient()
  const members = useQuery({ queryKey: ['members', ws], queryFn: () => api.getMembers(ws), enabled: !!ws })
  const invites = useQuery({ queryKey: ['invites', ws], queryFn: () => api.getInvites(ws), enabled: !!ws && isOwner })
  const [role, setRole] = useState<Role>('operator')
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const create = useMutation({ mutationFn: () => api.createInvite(ws, role),
    onSuccess: (i) => { setLink(i.link ?? ''); setCopied(false); qc.invalidateQueries({ queryKey: ['invites', ws] }) } })
  const revoke = useMutation({ mutationFn: (id: string) => api.revokeInvite(ws, id), onSuccess: () => qc.invalidateQueries({ queryKey: ['invites', ws] }) })
  const remove = useMutation({ mutationFn: (id: string) => api.removeMember(ws, id), onSuccess: () => qc.invalidateQueries({ queryKey: ['members', ws] }) })
  const err = (create.error || revoke.error || remove.error) as Error | null
  return (
    <section aria-labelledby="team-title" style={{ gridColumn: '1 / -1' }} id="team">
      <div className="ruled-head"><h2 id="team-title">Team</h2></div>
      {members.isError && <div className="alert alert-error" role="alert">Could not load the team.</div>}
      <ul className="ruled-list">
        {(members.data ?? []).map((m) => (
          <li key={m.user_id} style={{ gridTemplateColumns: '1fr auto', alignItems: 'center' }}>
            <div><strong style={{ overflowWrap: 'anywhere' }}>{m.email}</strong>{m.you && <span className="text-sm"> (you)</span>}
              <p className="text-sm">{ROLE_LABEL[m.role]}</p></div>
            {isOwner && !m.you && (
              <button className="btn btn-ghost" style={{ color: 'var(--color-danger)' }} disabled={remove.isPending}
                      onClick={() => { if (confirm(`Remove ${m.email}? They are signed out immediately.`)) remove.mutate(m.user_id) }}>
                Remove</button>
            )}
          </li>
        ))}
      </ul>
      {isOwner && (
        <div className="panel" style={{ marginTop: 16 }}>
          <h3 style={{ fontSize: 17 }}>Invite someone</h3>
          <p className="text-sm" style={{ margin: '4px 0 12px' }}>Create a single-use link (valid 7 days) and send it to them yourself.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="label" htmlFor="inv-role">Role</label>
              <select id="inv-role" className="input select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="operator">Operator: handles requests and outages</option>
                <option value="viewer">Viewer: read-only, no customer details</option>
                <option value="owner">Owner: full control</option>
              </select>
            </div>
            <button className="btn btn-ink" onClick={() => create.mutate()} disabled={create.isPending}>Create invite link</button>
          </div>
          {link && (
            <div style={{ marginTop: 12 }} role="status">
              <div className="secret-box">{link}</div>
              <button className="btn btn-outline" style={{ marginTop: 8 }}
                      onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true) } catch { /* shown above */ } }}>
                {copied ? 'Copied' : 'Copy link'}</button>
              <p className="field-hint">Shown once. Anyone with this link can join with this role until it is used or revoked.</p>
            </div>
          )}
          {!!invites.data?.filter((i) => i.state === 'pending').length && (
            <ul className="ruled-list" style={{ marginTop: 12 }} aria-label="Open invitations">
              {invites.data.filter((i) => i.state === 'pending').map((i) => (
                <li key={i.id} style={{ gridTemplateColumns: '1fr auto', alignItems: 'center' }}>
                  <span>{ROLE_LABEL[i.role]} invitation · expires {formatDateTime(i.expires_at)}</span>
                  <button className="btn btn-ghost" onClick={() => revoke.mutate(i.id)} disabled={revoke.isPending}>Revoke</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {err && <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>{err.message}</div>}
    </section>
  )
}

function ChangePassword() {
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [msg, setMsg] = useState('')
  const m = useMutation({ mutationFn: () => api.changePassword(cur, next),
    onSuccess: () => { setCur(''); setNext(''); setMsg('Password changed. Your other sessions were signed out.') } })
  return (
    <form onSubmit={(e) => { e.preventDefault(); setMsg(''); m.mutate() }} noValidate style={{ marginTop: 20 }}>
      <h3 className="eyebrow" style={{ marginBottom: 8 }}>Change password</h3>
      <div className="form-group">
        <label className="label" htmlFor="pw-cur">Current password</label>
        <input id="pw-cur" className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
      </div>
      <div className="form-group">
        <label className="label" htmlFor="pw-new">New password</label>
        <input id="pw-new" className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)}
               aria-describedby="pw-new-hint" />
        <p id="pw-new-hint" className="field-hint">At least 10 characters.</p>
      </div>
      <button className="btn btn-outline" type="submit" disabled={m.isPending || !cur || next.length < 10}>Change password</button>
      <p role="status" className="text-sm" style={{ marginTop: 8 }}>{msg}</p>
      {m.isError && <div className="alert alert-error" role="alert">{(m.error as Error).message}</div>}
    </form>
  )
}

export default function Settings() {
  const { user, logout, isOwner, canOperate } = useAuth()
  const ws = user?.workspace_id ?? ''
  const navigate = useNavigate()
  const qc = useQueryClient()
  const settings = useQuery({ queryKey: ['settings', ws], queryFn: () => api.getSettings(ws), enabled: !!ws })
  const notes = useQuery({ queryKey: ['notifications', ws], queryFn: () => api.getNotifications(ws), enabled: !!ws && canOperate,
    refetchInterval: (q) => (q.state.error ? false : 15000) })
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
  const num = Number(value)
  const valueError = value.trim() === '' ? '' : !Number.isFinite(num) || num < 0 ? 'Enter a number of zero or more.'
    : num > 1_000_000 ? 'Enter an amount up to 1,000,000.' : ''
  const s = settings.data
  const real = !!s && !s.demo && !s.sandbox

  return (
    <div className="settings">
      <header className="ph">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Business, team and <em>account.</em></h1>
        </div>
      </header>

      <div className="settings-grid">
        {s && <BusinessProfile ws={ws} editable={isOwner && real} />}

        <section aria-labelledby="acct-title">
          <div className="ruled-head"><h2 id="acct-title">Your account</h2></div>
          <dl className="kv">
            <div><dt>Signed in as</dt><dd style={{ overflowWrap: 'anywhere' }}>{user?.sandbox ? 'Sandbox owner' : user?.email}</dd></div>
            <div><dt>Role</dt><dd>{ROLE_LABEL[user?.role ?? 'viewer']}</dd></div>
            <div><dt>Session</dt><dd>Signs out after 8 hours</dd></div>
          </dl>
          <h3 className="eyebrow" style={{ margin: '20px 0 8px' }}>What your role can do</h3>
          <ul className="perm-list">{(PERMISSIONS[user?.role ?? 'viewer'] ?? []).map((p) => <li key={p}>{p}</li>)}</ul>
          {!user?.sandbox && <ChangePassword />}
          <button className="btn btn-outline" style={{ marginTop: 20 }} onClick={async () => { await logout(); navigate('/login') }}>Sign out</button>
        </section>

        <section aria-labelledby="plan-title">
          <div className="ruled-head"><h2 id="plan-title">Plan</h2></div>
          <dl className="kv">
            <div><dt>Workspace</dt><dd>{s?.sandbox ? 'Private sandbox (sample data)' : s?.demo ? 'Demo (sample data)' : 'Your business'}</dd></div>
            <div><dt>Plan</dt><dd>{s?.plan === 'free' || !s ? 'Free · public beta' : s.plan}</dd></div>
            {s?.expires_at && <div><dt>Expires</dt><dd>{formatDateTime(s.expires_at)}</dd></div>}
            <div><dt>Request form</dt><dd><a href={`/b/${user?.workspace_slug}`}>/b/{user?.workspace_slug}</a></dd></div>
          </dl>
          <p className="text-sm" style={{ marginTop: 12 }}>Paid plans are planned, not yet for sale. <Link to="/pricing">See pricing</Link></p>
        </section>

        {canOperate && !user?.sandbox && <Team ws={ws} isOwner={isOwner} />}

        <section aria-labelledby="impact-title" className="panel" style={{ gridColumn: '1 / -1' }}>
          <h2 id="impact-title" style={{ fontSize: 20 }}>Alerts and impact</h2>
          <p className="text-sm" style={{ marginTop: 4 }}>
            The average value turns saved requests into an estimate on outage reports. It is your own number and always labelled as an estimate.
          </p>
          {settings.isError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>
              Could not load the current settings, so they cannot be edited right now.{' '}
              <button className="btn btn-ghost" onClick={() => settings.refetch()}>Try again</button>
            </div>
          )}
          <form className="settings-form" onSubmit={(e) => { e.preventDefault(); setSaved(''); if (!valueError && s) save.mutate() }} noValidate>
            <div className="form-group">
              <label className="label" htmlFor="avg">Average value of one request</label>
              <input id="avg" className={`input ${valueError ? 'input-error' : ''}`} inputMode="decimal" value={value}
                     onChange={(e) => { setValue(e.target.value); setSaved('') }} disabled={!isOwner || !s} placeholder="e.g. 45.00"
                     aria-invalid={!!valueError} aria-describedby={valueError ? 'avg-err' : undefined} />
              {valueError && <div id="avg-err" className="error-message">{valueError}</div>}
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
                     onChange={(e) => { setEmail(e.target.value); setSaved('') }} disabled={!isOwner || !s} placeholder="owner@yourbusiness.com" />
              <p className="text-sm" style={{ marginTop: 6 }}>
                {s?.sandbox ? 'Sandboxes never send email; alerts are listed below instead.'
                  : s?.email_provider_configured ? 'You get an email when an outage starts, when recovery begins and when it ends.'
                  : 'Email sending is not switched on for this service yet, so alerts are listed below instead.'}
              </p>
            </div>
            {isOwner ? (
              <button className="btn btn-ink" type="submit" disabled={save.isPending || !!valueError || !s}>{save.isPending ? 'Saving…' : 'Save'}</button>
            ) : <p className="text-sm">Only an owner can change these.</p>}
            <p role="status" className="text-sm" style={{ marginTop: 8 }}>{saved}</p>
            {save.isError && <div className="alert alert-error" role="alert">{(save.error as Error).message}</div>}
          </form>
        </section>

        {canOperate && (
          <section aria-labelledby="out-title" style={{ gridColumn: '1 / -1' }}>
            <div className="ruled-head"><h2 id="out-title">Alert history</h2><span className="eyebrow">Latest 50</span></div>
            {notes.isError ? <p role="alert">Could not load alerts.</p> : !notes.data?.length ? (
              <p style={{ padding: '16px 0' }}>No alerts yet. They appear when an outage starts, recovers or ends.</p>
            ) : (
              <ul className="ruled-list">
                {notes.data.map((n) => (
                  <li key={n.id} style={{ gridTemplateColumns: '150px 1fr' }}>
                    <time dateTime={n.created_at}>{formatDateTime(n.created_at)}</time>
                    <div>
                      <span className={`status-pill ${NOTE_PILL[n.status] ?? 's-reviewed'}`}>{n.status === 'skipped' ? 'not sent' : n.status}</span>{' '}
                      <strong>{n.subject.replace('[BusinessAlive] ', '')}</strong>
                      <p className="text-sm">to {n.to_email}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section aria-labelledby="policy-title" style={{ gridColumn: '1 / -1' }}>
          <div className="ruled-head"><h2 id="policy-title">How outages are handled</h2></div>
          <dl className="kv">{POLICY.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </section>
      </div>

      <style>{`
        .settings-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; }
        @media (max-width: 768px) { .settings-grid { grid-template-columns: 1fr; } }
        .settings-form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 20px; margin-top: 20px; align-items: start; }
        .settings-form > button, .settings-form > p, .settings-form > .alert { grid-column: 1 / -1; justify-self: start; }
        @media (max-width: 900px) { .settings-form { grid-template-columns: 1fr; } .settings-form .form-group { grid-column: auto !important; } }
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
