import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { FlaskConical } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { api, type DemoMode } from '../api/client'

const SCENARIOS: { mode: DemoMode | 'burst'; title: string; body: string; proves: string }[] = [
  { mode: 'offline', title: 'Take the primary offline', body: 'Health checks and deliveries get 503 until you restore it.', proves: 'Intake keeps saving; nothing is sent to a dead system.' },
  { mode: 'burst', title: 'Send 10 customers', body: 'Ten synthetic bookings through the real public intake path.', proves: 'Every request is committed and gets a receipt.' },
  { mode: 'drop_next_response', title: 'Lose the next reply', body: 'The primary saves the next request, then its answer is lost.', proves: 'The retry uses the same ID: one record, not two.' },
  { mode: 'slow_next', title: 'Make the primary slow', body: 'The next answer arrives after the worker’s 8 s timeout.', proves: 'Timeouts are retried safely; the record still exists once.' },
  { mode: 'worker_crash_next', title: 'Crash the worker', body: 'The worker dies right after claiming its next delivery.', proves: 'The 30 s lease expires and another attempt finishes the job.' },
  { mode: 'conflict_next', title: 'Business rejects one', body: 'The primary answers 409 to the next request.', proves: 'It is held for a person to review, original intact.' },
]

export default function Demo() {
  const { user, canOperate } = useAuth()
  const ws = user?.workspace_id ?? ''
  const qc = useQueryClient()
  const navigate = useNavigate()
  const enabled = !!user?.demo && canOperate

  const demo = useQuery({ queryKey: ['demo', ws], queryFn: () => api.getDemo(ws), enabled, refetchInterval: (q) => (q.state.error ? false : 2500) })
  const overview = useQuery({ queryKey: ['overview', ws, '24h'], queryFn: () => api.getOverview(ws, '24h'), enabled, refetchInterval: (q) => (q.state.error ? false : 2500) })
  const incidents = useQuery({ queryKey: ['incidents', ws, ''], queryFn: () => api.getIncidents(ws), enabled, refetchInterval: (q) => (q.state.error ? false : 4000) })
  const proofs = useQuery({ queryKey: ['proofs', ws], queryFn: () => api.listProofs(ws), enabled, refetchInterval: (q) => (q.state.error ? false : 8000) })

  const refresh = () => ['demo', 'overview', 'intents', 'incidents'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
  const fault = useMutation({ mutationFn: (m: DemoMode) => api.setDemoFault(ws, m), onSuccess: (d) => { qc.setQueryData(['demo', ws], d); refresh() } })
  const burst = useMutation({ mutationFn: () => api.demoBurst(ws, 10), onSuccess: refresh })
  const proof = useMutation({
    mutationFn: (incidentId: string) => api.createProof(ws, { incident_id: incidentId }),
    onSuccess: (p) => navigate(`/app/proof?report=${p.id}`),
  })

  if (!user?.demo || !canOperate) {
    return (
      <div className="empty-state">
        <FlaskConical size={48} className="empty-state-icon" aria-hidden="true" />
        <h1 className="empty-state-title">Recovery Lab unavailable</h1>
        <p className="empty-state-description">
          {user?.demo ? 'Only owners and operators can use demo controls.' : 'Demo controls exist only in synthetic demo workspaces.'}
        </p>
      </div>
    )
  }

  const d = demo.data
  const o = overview.data
  const latest = incidents.data?.items[0]
  const health = o?.health ?? 'UNKNOWN'
  const closed = latest?.closed_at
  const proofDone = !!(closed && proofs.data?.some((p) => p.scope_id === latest!.id))
  const steps = [
    { t: 'Primary is healthy', h: 'Three good health checks in a row: about 30 s when checks run every 10 s, about 3 min on the free hosted demo (one check a minute).', done: health === 'ONLINE' || !!latest },
    { t: 'Take the primary offline', h: 'Use the first scenario below.', done: d?.mode === 'offline' || !!latest },
    { t: 'BusinessAlive detects the outage', h: 'Three failed checks in a row open an incident (about 3 min on the hosted demo).', done: !!latest },
    { t: 'Customers arrive while it is down', h: 'Send 10 customers, or use the public form yourself.', done: !!latest && ((o?.pending ?? 0) > 0 || !!closed) },
    { t: 'Restore the primary', h: '“Restore primary” clears every fault.', done: !!latest && d?.mode === 'normal' && (latest.status !== 'OPEN' || health !== 'OFFLINE') },
    { t: 'Watch the backlog replay', h: 'Each saved request is delivered once; the incident closes.', done: !!closed },
    { t: 'Get your signed proof', h: 'Measured, sealed and signed. Share the verify link.', done: proofDone },
  ]
  const nowIdx = steps.findIndex((s) => !s.done)

  const run = (m: DemoMode | 'burst') => (m === 'burst' ? burst.mutate() : fault.mutate(m))
  const armed = (m: string) => (m === 'worker_crash_next' ? !!d?.worker_crash_armed : d?.mode === m)
  const busy = fault.isPending || burst.isPending
  const err = (fault.error || burst.error || proof.error) as Error | null

  return (
    <div>
      <header className="ph">
        <div>
          <p className="eyebrow">Recovery Lab</p>
          <h1>Break it. <em>Watch it hold.</em></h1>
          <p className="lede">Every control acts on a real, isolated demo primary and the real worker. Nothing on this page is animated or simulated in the browser.</p>
        </div>
        <div className="ph-actions">
          <a className="btn btn-outline" href={`/b/${user.workspace_slug}`} target="_blank" rel="noreferrer">Open customer form ↗</a>
          <button className="btn btn-ink" onClick={() => fault.mutate('restore')} disabled={busy}>Restore primary</button>
        </div>
      </header>

      {err && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>{err.message}</div>}
      {(demo.isError || overview.isError || incidents.isError) && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          Live state could not be loaded: {((demo.error || overview.error || incidents.error) as Error).message}{' '}
          <button className="btn btn-ghost" onClick={() => { demo.refetch(); overview.refetch(); incidents.refetch(); proofs.refetch() }}>Try again</button>
        </div>
      )}

      <div className="lab-grid">
        <section className="panel-dark" aria-labelledby="mission-title">
          <p className="kicker">Guided mission</p>
          <h2 id="mission-title" style={{ fontSize: 22, margin: '6px 0 12px' }}>
            {nowIdx === -1 ? 'Mission complete.' : `Step ${nowIdx + 1} of ${steps.length}`}
          </h2>
          <ol className="mission">
            {steps.map((s, i) => (
              <li key={s.t} className={s.done ? 'done' : i === nowIdx ? 'now' : ''} aria-current={i === nowIdx ? 'step' : undefined}>
                <span className="dot" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
                <div><strong>{s.t}</strong><span className="hint">{s.done ? 'Done' : s.h}</span>
                  <span className="sr-only">{s.done ? ' (done)' : i === nowIdx ? ' (current step)' : ''}</span></div>
              </li>
            ))}
          </ol>
          {closed && !proofDone && (
            <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => proof.mutate(latest!.id)} disabled={proof.isPending}>
              {proof.isPending ? 'Signing…' : 'Generate signed proof'}
            </button>
          )}
          {latest && <p style={{ marginTop: 16 }}><Link to={`/app/incidents/${latest.id}`} style={{ color: 'var(--color-signal)' }}>Replay this incident in the time machine →</Link></p>}
        </section>

        <section className="panel" aria-labelledby="live-title">
          <h2 id="live-title" className="kicker" style={{ marginBottom: 12 }}>Live state</h2>
          <dl className="stat-grid" aria-live="polite">
            {([
              ['Primary health', health.toLowerCase()],
              ['Waiting in ledger', o?.pending ?? '—'],
              ['Delivered (24 h)', o?.delivered ?? '—'],
              ['Records in primary', d?.primary_count ?? '—'],
            ] as const).map(([k, v]) => (
              <div className="stat" key={k} style={{ display: 'flex', flexDirection: 'column-reverse' }}>
                <dt className="stat-l">{k}</dt><dd className="stat-n" style={{ margin: 0 }}>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm" style={{ marginTop: 12 }}>
            Primary mode: <strong>{d?.mode === 'unreachable' ? 'process not reachable' : d?.mode?.replace(/_/g, ' ') ?? '…'}</strong>
            {d?.worker_crash_armed && <> · <strong>worker crash armed</strong></>}
            {o?.last_probe_at && <> · last check {new Date(o.last_probe_at).toLocaleTimeString()}</>}
          </p>
        </section>
      </div>

      <section aria-labelledby="scen-title" style={{ marginTop: 40 }}>
        <div className="ruled-head"><h2 id="scen-title">Failure scenarios</h2><span className="eyebrow">Each change is audited</span></div>
        <ul className="scen-grid">
          {SCENARIOS.map((s) => (
            <li key={s.mode} className={`scenario${armed(s.mode) ? ' armed' : ''}`}>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
              <p><strong>Proves:</strong> {s.proves}</p>
              <button className={`btn ${armed(s.mode) ? 'btn-ink' : 'btn-outline'}`} onClick={() => run(s.mode)} disabled={busy}
                      aria-pressed={s.mode === 'burst' ? undefined : armed(s.mode)}>
                {armed(s.mode) ? 'Active' : s.mode === 'burst' ? (burst.isPending ? 'Sending…' : 'Send 10') : 'Run'}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ledger-title" style={{ marginTop: 40 }}>
        <div className="ruled-head"><h2 id="ledger-title">Recent requests</h2><Link to="/app/requests">Open ledger</Link></div>
        {!d?.records.length ? (
          <p style={{ padding: '16px 0' }}>No requests yet. Send customers above or use <a href={`/b/${user.workspace_slug}`}>the public form</a>.</p>
        ) : (
          <div className="table-container stack" tabIndex={0} role="region" aria-label="Recent requests table">
            <table>
              <thead><tr><th>Reference</th><th>Status</th><th>Attempts</th><th>Primary ID</th><th>Received</th></tr></thead>
              <tbody>
                {d.records.slice(0, 8).map((r) => (
                  <tr key={r.id}>
                    <td data-label="Reference" className="mono">{r.id.slice(0, 8)}</td>
                    <td data-label="Status"><span className={`status-text status-${r.status}`}>{r.status.replace('_', ' ').toLowerCase()}</span></td>
                    <td data-label="Attempts">{r.attempts}</td>
                    <td data-label="Primary ID" className="mono">{r.primary_id?.slice(0, 8) ?? '—'}</td>
                    <td data-label="Received">{new Date(r.created_at).toLocaleTimeString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <style>{`
        .lab-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 24px; align-items: start; }
        .scen-grid { list-style: none; padding: 0; margin: 16px 0 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
        @media (max-width: 1024px) { .scen-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        @media (max-width: 900px) { .lab-grid { grid-template-columns: 1fr; } }
        @media (max-width: 600px) { .scen-grid { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  )
}
