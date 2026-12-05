import { formatDateTime } from '../lib/describe'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useAuth } from '../hooks/useAuth'
import { api, type Timeline } from '../api/client'

const STATUS_PILL: Record<string, string> = { OPEN: 'pill-bad', RECOVERING: 'pill-warn', CLOSED: 'pill-good', CLOSED_WITH_REVIEW: 'pill-quiet' }
const HEALTH_FILL: Record<string, string> = {
  ONLINE: '#D6FA7D', DEGRADED: '#F3C98A', OFFLINE: '#F0A29A', RECOVERING: '#9fd3b0', UNKNOWN: '#6b8478',
}
const ms = (s: string) => new Date(s).getTime()
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function stateAt(tl: Timeline, t: number) {
  let health = 'UNKNOWN'
  for (const tr of tl.transitions) if (ms(tr.at) <= t) health = tr.to
  if (!tl.transitions.length || ms(tl.transitions[0].at) > t) {
    const p = [...tl.probes].reverse().find((x) => ms(x.at) <= t)
    health = tl.transitions[0]?.from ?? (p ? (p.healthy ? 'ONLINE' : 'DEGRADED') : 'UNKNOWN')
  }
  let saved = 0, delivered = 0, reviewed = 0
  for (const i of tl.intents) {
    if (ms(i.created_at) > t) continue
    saved++
    if (i.acknowledged_at && ms(i.acknowledged_at) <= t) delivered++
    else if (i.reviewed_at && ms(i.reviewed_at) <= t) reviewed++
  }
  return { health, saved, delivered, reviewed, waiting: saved - delivered - reviewed }
}

function Track({ tl, t }: { tl: Timeline; t: number }) {
  const a = ms(tl.start), b = ms(tl.end), W = 1000
  const x = (v: number) => ((v - a) / Math.max(1, b - a)) * W
  const segs: { from: number; to: number; h: string }[] = []
  let cur = { from: a, h: tl.transitions[0]?.from ?? 'ONLINE' }
  for (const tr of tl.transitions) {
    segs.push({ from: cur.from, to: ms(tr.at), h: cur.h })
    cur = { from: ms(tr.at), h: tr.to }
  }
  segs.push({ from: cur.from, to: b, h: cur.h })
  return (
    <svg className="tm-track" viewBox={`0 0 ${W} 96`} preserveAspectRatio="none" aria-hidden="true">
      {segs.map((s, i) => <rect key={i} x={x(s.from)} y={8} width={Math.max(1, x(s.to) - x(s.from))} height={18} fill={HEALTH_FILL[s.h] ?? '#6b8478'} />)}
      {tl.probes.map((p, i) => <rect key={`p${i}`} x={x(ms(p.at)) - 1} y={30} width={2} height={6} fill={p.healthy ? '#B5C6B3' : '#F0A29A'} />)}
      {tl.intents.map((i) => <circle key={`c${i.id}`} cx={x(ms(i.created_at))} cy={54} r={4} fill="#F2F5ED" />)}
      {tl.intents.filter((i) => i.acknowledged_at).map((i) => (
        <g key={`d${i.id}`}>
          <line x1={x(ms(i.created_at))} y1={58} x2={x(ms(i.acknowledged_at!))} y2={78} stroke="#4d6a5c" strokeWidth={1} />
          <rect x={x(ms(i.acknowledged_at!)) - 2} y={76} width={4} height={10} fill="#D6FA7D" />
        </g>
      ))}
      <line x1={x(t)} y1={0} x2={x(t)} y2={96} stroke="#fff" strokeWidth={2} />
    </svg>
  )
}

export default function IncidentDetail() {
  const { incidentId = '' } = useParams()
  const { user, canOperate } = useAuth()
  const ws = user?.workspace_id ?? ''
  const navigate = useNavigate()
  // Poll only while the incident is still open; a closed incident's history does not change.
  const detail = useQuery({ queryKey: ['incident', ws, incidentId], queryFn: () => api.getIncident(ws, incidentId), enabled: !!ws,
    retry: (n, e) => ![404, 422].includes((e as { status?: number }).status ?? 0) && n < 2,
    refetchInterval: (q) => (q.state.data?.incident.closed_at || q.state.error ? false : 10000) })
  const closed = !!detail.data?.incident.closed_at
  const tlq = useQuery({ queryKey: ['timeline', ws, incidentId], queryFn: () => api.getTimeline(ws, incidentId), enabled: !!ws && !detail.isError,
    retry: (n, e) => ![404, 422].includes((e as { status?: number }).status ?? 0) && n < 2,
    refetchInterval: (q) => (closed || q.state.error ? false : 10000) })
  const tl = tlq.data
  const [t, setT] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)

  const range = useMemo(() => (tl ? [ms(tl.start), ms(tl.end)] : [0, 1]), [tl])
  const cur = t ?? range[1]
  useEffect(() => {
    if (!playing) return
    const step = (range[1] - range[0]) / 120
    const id = setInterval(() => setT((v) => {
      const n = (v ?? range[0]) + step
      if (n >= range[1]) { setPlaying(false); return range[1] }
      return n
    }), 80)
    return () => clearInterval(id)
  }, [playing, range])

  const proof = useMutation({
    mutationFn: () => api.createProof(ws, { incident_id: incidentId }),
    onSuccess: (p) => navigate(`/app/proof?report=${p.id}`),
  })

  const s = tl ? stateAt(tl, cur) : null
  const events = useMemo(() => {
    if (!tl) return []
    const e = [...tl.events.map((x) => ({ at: x.at, title: x.code.replace(/_/g, ' ').toLowerCase(), sub: x.description })),
      ...tl.transitions.map((x) => ({ at: x.at, title: `health → ${x.to.toLowerCase()}`, sub: x.from ? `from ${x.from.toLowerCase()}` : '' }))]
    return e.sort((a, b) => ms(a.at) - ms(b.at))
  }, [tl])
  const inc = detail.data?.incident
  const status = (detail.error as { status?: number } | null)?.status
  if (status === 404 || status === 422) {
    return (
      <div className="empty-state">
        <h1 className="empty-state-title">Outage not found</h1>
        <p className="empty-state-description">This outage does not exist in your workspace. The link may be old or mistyped.</p>
        <Link className="btn btn-ink" to="/app/incidents">See all outages</Link>
      </div>
    )
  }

  return (
    <div>
      <p><Link to="/app/incidents">← All outages</Link></p>
      <header className="ph">
        <div>
          <p className="eyebrow">Outage time machine</p>
          <h1>Replay the <em>outage.</em></h1>
          {inc && <p className="lede">Opened {formatDateTime(inc.opened_at)} · <span className={`pill ${STATUS_PILL[inc.status] ?? 'pill-quiet'}`}>{inc.status.replace(/_/g, ' ').toLowerCase()}</span></p>}
        </div>
        {canOperate && inc && (
          <div className="ph-actions">
            <button className="btn btn-ink" onClick={() => proof.mutate()} disabled={proof.isPending}>
              {proof.isPending ? 'Signing…' : 'Generate signed proof'}
            </button>
          </div>
        )}
      </header>
      {proof.isError && <div className="alert alert-error" role="alert">{(proof.error as Error).message}</div>}

      {tlq.isLoading ? <div className="sk" style={{ height: 260 }} /> : tlq.isError || !tl ? (
        <div className="alert alert-error" role="alert">Could not load the timeline. <button className="btn btn-ghost" onClick={() => tlq.refetch()}>Try again</button></div>
      ) : (
        <>
          <section className="panel-dark" aria-labelledby="tm-title">
            <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 12 }}>
              <h2 id="tm-title" style={{ fontSize: 20 }}>At {clock(cur)}</h2>
              <div className="flex gap-2">
                <button className="btn btn-primary" onClick={() => { if (cur >= range[1]) setT(range[0]); setPlaying(!playing) }}
                        aria-pressed={playing}>{playing ? 'Pause' : 'Play replay'}</button>
                <button className="btn btn-outline" style={{ color: 'var(--color-dark-text)', borderColor: '#4d6a5c' }}
                        onClick={() => { setPlaying(false); setT(null) }}>Now</button>
              </div>
            </div>
            <Track tl={tl} t={cur} />
            <label className="sr-only" htmlFor="tm-range">Replay position</label>
            <input id="tm-range" type="range" className="tm-range" min={range[0]} max={range[1]} step={1000} value={cur}
                   onChange={(e) => { setPlaying(false); setT(Number(e.target.value)) }}
                   aria-valuetext={`${clock(cur)}: health ${s?.health.toLowerCase()}, ${s?.waiting} waiting`} />
            <div className="flex justify-between kicker" style={{ color: 'var(--color-dark-muted)' }}>
              <span>{clock(range[0])}</span><span>{clock(range[1])}</span>
            </div>
            {s && (
              <dl className="tm-readout" aria-live={playing ? 'off' : 'polite'}>
                {([['Primary', s.health.toLowerCase()], ['Saved', s.saved], ['Waiting', s.waiting], ['Delivered', s.delivered], ['Reviewed', s.reviewed]] as const).map(([k, v]) => (
                  <div className="stat" key={k} style={{ display: 'flex', flexDirection: 'column-reverse' }}>
                    <dt className="stat-l">{k}</dt><dd className="stat-n" style={{ margin: 0, fontSize: 28 }}>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="text-sm" style={{ marginTop: 12 }}>
              Band: primary health. Ticks: health checks (red = failed). Dots: requests saved. Lime bars: when each was delivered.
            </p>
          </section>

          <div className="grid-2" style={{ marginTop: 32 }}>
            <section aria-labelledby="log-title">
              <div className="ruled-head"><h2 id="log-title">Chronicle</h2><span className="eyebrow">Click to jump</span></div>
              <ol className="ruled-list">
                {events.map((e, i) => (
                  <li key={i}>
                    <time dateTime={e.at}>{clock(ms(e.at))}</time>
                    <button className="link-btn" onClick={() => { setPlaying(false); setT(ms(e.at)) }}>
                      <strong style={{ textTransform: 'capitalize' }}>{e.title}</strong><span className="text-sm">{e.sub}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
            {detail.data && (
              <section aria-labelledby="backlog-title">
                <div className="ruled-head"><h2 id="backlog-title">Backlog for this incident</h2></div>
                <dl className="stat-grid">
                  {(['accepted', 'delivered', 'pending', 'needs_review', 'reviewed'] as const).map((k) => (
                    <div className="stat" key={k} style={{ display: 'flex', flexDirection: 'column-reverse' }}>
                      <dt className="stat-l" style={{ textTransform: 'capitalize' }}>{k.replace('_', ' ')}</dt>
                      <dd className="stat-n" style={{ margin: 0 }}>{detail.data.metrics[k]}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-sm" style={{ marginTop: 12 }}>Times are when BusinessAlive observed each change, not necessarily when the outage really began.</p>
              </section>
            )}
          </div>
        </>
      )}
      <style>{`
        .link-btn { background: none; border: none; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer;
          display: grid; gap: 2px; min-height: 44px; }
        .link-btn:hover strong { text-decoration: underline; }
      `}</style>
    </div>
  )
}
