import { describeAudit, formatDateTime } from '../lib/describe'
import Onboarding from '../components/Onboarding'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api } from '../api/client'
import SignalTopology from '../components/SignalTopology'

const HEADLINE: Record<string, string> = {
  ONLINE: 'Everything in its place.',
  DEGRADED: 'Your system is unsteady.',
  OFFLINE: 'Holding requests safely.',
  RECOVERING: 'Replaying the backlog.',
  UNKNOWN: 'Waiting for a healthy signal.',
}
const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending', DELIVERING: 'Delivering', RETRY_WAIT: 'Retry scheduled', DELIVERED: 'Delivered',
  NEEDS_REVIEW: 'Needs review', REVIEWED: 'Reviewed',
}

const fmtAge = (s: number | null) =>
  s === null ? '—' : s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' })

export default function Overview() {
  const { user, canOperate, isOwner } = useAuth()
  const [window, setWindow] = useState('24h')
  const ws = user?.workspace_id ?? ''

  const overview = useQuery({ queryKey: ['overview', ws, window], queryFn: () => api.getOverview(ws, window), enabled: !!ws, refetchInterval: 5000 })
  const integration = useQuery({ queryKey: ['integration', ws], queryFn: () => api.getIntegration(ws), enabled: !!ws, refetchInterval: 5000 })
  const intents = useQuery({ queryKey: ['intents', ws, 'latest'], queryFn: () => api.getIntents(ws, { window: '7d' }), enabled: !!ws, refetchInterval: 5000 })
  const chronicle = useQuery({
    queryKey: ['chronicle', ws, canOperate],
    queryFn: async () => canOperate
      ? (await api.getAudit(ws)).items.slice(0, 6).map((a) => ({ at: a.occurred_at, title: describeAudit(a.action, a.metadata), sub: a.actor_kind === 'user' ? 'By a team member' : 'Automatic' }))
      : (await api.getIncidents(ws)).items.slice(0, 6).map((i) => ({ at: i.opened_at, title: `Outage ${i.status === 'OPEN' ? 'in progress' : i.status === 'RECOVERING' ? 'recovering' : 'resolved'}`, sub: i.closed_at ? 'Resolved' : 'Open' })),
    enabled: !!ws,
    refetchInterval: 10000,
  })

  const o = overview.data
  const health = o?.health ?? integration.data?.health ?? 'UNKNOWN'
  const notConnected = integration.data?.kind === 'inbox'
  const rows = [
    { label: 'Requests accepted', hint: 'Saved by BusinessAlive', v: o?.accepted },
    { label: 'Awaiting delivery', hint: 'Pending, delivering or retry scheduled', v: o?.pending },
    { label: 'Delivered', hint: o && o.accepted > 0 ? `Confirmed by your booking system · ${Math.round((o.delivered / o.accepted) * 100)}%` : 'Confirmed by your booking system', v: o?.delivered },
    { label: 'Needs review', hint: 'Waiting on an operator', v: o?.needs_review },
    { label: 'Reviewed', hint: 'Not counted as delivered', v: o?.reviewed },
  ]

  return (
    <div className="studio">
      {user && !user.demo && canOperate && <Onboarding ws={ws} slug={user.workspace_slug} isOwner={isOwner} />}
      <div className="studio-head">
        <div>
          <p className="eyebrow">Overview</p>
          <h1 className="editorial-title" style={{ fontSize: 'clamp(40px, 6vw, 76px)', margin: '16px 0 18px' }}>
            {notConnected ? <>Requests are <em>being saved.</em></> : <>Business, <em>uninterrupted.</em></>}
          </h1>
          <p className="lede">{notConnected
            ? 'Your request form is live. Connect your booking system to deliver requests automatically.'
            : `Live status for ${user?.workspace_name}. Updates every 5 seconds.`}</p>
        </div>
        <div className="studio-readout">
          <p className="mono">BOOKING SYSTEM / {notConnected ? 'NOT CONNECTED' : health}</p>
          {!notConnected && <p className="mono">LAST CHECK / {o?.last_probe_at ? fmtTime(o.last_probe_at) : 'NONE'}</p>}
          <label>
            <span className="sr-only">Metrics window</span>
            <select className="input select" value={window} onChange={(e) => setWindow(e.target.value)} aria-label="Metrics window">
              <option value="1h">Last hour</option><option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
            </select>
          </label>
        </div>
      </div>

      {(overview.isError || integration.isError) && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          Could not refresh live state. Figures below may be out of date.{' '}
          <button className="btn btn-ghost" onClick={() => { overview.refetch(); integration.refetch() }}>Retry</button>
        </div>
      )}

      <div className="studio-grid">
        <SignalTopology health={health} pending={o?.pending ?? null} lastProbeAt={o?.last_probe_at ?? null}
                        enabled={integration.data?.enabled ?? true} />
        <section className="inspector" aria-labelledby="insp-title" aria-live="polite">
          <p className="eyebrow">System state · {window}</p>
          <h2 id="insp-title" style={{ fontSize: 30, fontWeight: 500, margin: '12px 0 20px' }}>{HEADLINE[health]}</h2>
          <dl style={{ margin: 0 }}>
            {rows.map((r) => (
              <div className="inspector-row" key={r.label}>
                <dt>{r.label}<small>{r.hint}</small></dt>
                <dd>{overview.isLoading || r.v === undefined ? '—' : r.v}</dd>
              </div>
            ))}
            <div className="inspector-row">
              <dt>Oldest waiting<small>Pending or needs review</small></dt>
              <dd style={{ fontSize: 24 }}>{fmtAge(o?.oldest_pending_seconds ?? null)}</dd>
            </div>
          </dl>
          <p className="eyebrow" style={{ marginTop: 20 }}>Operational note</p>
          <p className="text-sm" style={{ marginTop: 6 }}>
            Every saved request is either delivered, waiting, or with you for review.
          </p>
        </section>
      </div>

      <div className="studio-lists">
        <section aria-labelledby="manifest-title">
          <div className="ruled-head"><h2 id="manifest-title">Requests</h2><Link to="/app/requests" className="eyebrow">All requests</Link></div>
          {intents.isError ? <p role="alert">Could not load requests.</p> : !intents.data?.items.length ? (
            <p style={{ padding: '16px 0' }}>No requests in the last 7 days. Try the public form at <Link to={`/b/${user?.workspace_slug}`}>/b/{user?.workspace_slug}</Link>.</p>
          ) : (
            <table className="manifest">
              <thead><tr><th scope="col">Reference</th><th scope="col">Request</th><th scope="col">Delivery state</th></tr></thead>
              <tbody>
                {intents.data.items.slice(0, 5).map((r) => (
                  <tr key={r.id}>
                    <td className="mono">BA / {r.id.slice(0, 8)}</td>
                    <td style={{ textTransform: 'capitalize' }}>{r.kind}</td>
                    <td><span className={`status-text status-${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section aria-labelledby="chron-title">
          <div className="ruled-head"><h2 id="chron-title">Recent activity</h2><span className="eyebrow">{canOperate ? 'Audit log' : 'Incidents'}</span></div>
          {chronicle.isError ? <p role="alert">Could not load events.</p> : !chronicle.data?.length ? (
            <p style={{ padding: '16px 0' }}>No events recorded yet.</p>
          ) : (
            <ol className="ruled-list">
              {chronicle.data.map((e, i) => (
                <li key={e.at + i}>
                  <time dateTime={e.at}>{formatDateTime(e.at)}</time>
                  <div><strong>{e.title}</strong><p className="text-sm">{e.sub}</p></div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <style>{`
        .studio-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; flex-wrap: wrap; margin-bottom: 28px; }
        .studio-readout { text-align: right; display: grid; gap: 6px; justify-items: end; }
        .studio-readout .mono { color: var(--color-ink); letter-spacing: 0.04em; }
        .studio-lists { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 40px; }
        .manifest { border: none; }
        .manifest th { background: none; padding-left: 0; }
        .manifest td { padding-left: 0; }
        .manifest tr:hover td { background: none; }
        @media (max-width: 900px) {
          .studio-lists { grid-template-columns: 1fr; }
          .studio-readout { text-align: left; justify-items: start; }
        }
      `}</style>
    </div>
  )
}
