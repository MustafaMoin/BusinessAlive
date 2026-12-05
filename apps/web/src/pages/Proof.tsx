import { formatDateTime } from '../lib/describe'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api } from '../api/client'
import ProofView from '../components/ProofView'

const VERDICT_PILL: Record<string, string> = { verified: 'pill-good', partially_verified: 'pill-warn', issues_found: 'pill-bad' }

export default function Proof() {
  const { user, canOperate } = useAuth()
  const ws = user?.workspace_id ?? ''
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const selected = params.get('report')
  const [scope, setScope] = useState('')

  const incidents = useQuery({ queryKey: ['incidents', ws, ''], queryFn: () => api.getIncidents(ws), enabled: !!ws })
  const list = useQuery({ queryKey: ['proofs', ws], queryFn: () => api.listProofs(ws), enabled: !!ws })
  const report = useQuery({ queryKey: ['proof', ws, selected], queryFn: () => api.getProof(ws, selected!), enabled: !!selected })
  const chain = useQuery({ queryKey: ['chain', ws], queryFn: () => api.verifyChain(ws), enabled: !!ws && canOperate })

  useEffect(() => {
    if (!scope && incidents.data) setScope(incidents.data.items[0] ? `incident:${incidents.data.items[0].id}` : 'window:24h')
  }, [incidents.data, scope])
  useEffect(() => {
    if (!selected && list.data?.[0]) setParams({ report: list.data[0].id }, { replace: true })
  }, [list.data, selected, setParams])

  const generate = useMutation({
    mutationFn: () => {
      const [t, v] = scope.split(':')
      return api.createProof(ws, t === 'incident' ? { incident_id: v } : { window: v })
    },
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['proofs'] })
      qc.invalidateQueries({ queryKey: ['chain'] })
      qc.setQueryData(['proof', ws, p.id], p)
      setParams({ report: p.id })
    },
  })

  return (
    <div>
      <header className="ph">
        <div>
          <p className="eyebrow">Reports</p>
          <h1>Signed, <em>verifiable</em> evidence.</h1>
          <p className="lede">Measured from your own records, sealed in a tamper-evident audit chain, and signed. Change one number and it no longer verifies.</p>
        </div>
        {canOperate && (
          <form className="ph-actions" onSubmit={(e) => { e.preventDefault(); generate.mutate() }}>
            <label className="sr-only" htmlFor="proof-scope">Report scope</label>
            <select id="proof-scope" className="input select" style={{ width: 'auto', minWidth: 240 }} value={scope}
                    onChange={(e) => setScope(e.target.value)}>
              {incidents.data?.items.slice(0, 10).map((i) => (
                <option key={i.id} value={`incident:${i.id}`}>
                  Incident {formatDateTime(i.opened_at)} · {i.status.toLowerCase().replace(/_/g, ' ')}
                </option>
              ))}
              <option value="window:1h">Last hour</option>
              <option value="window:24h">Last 24 hours</option>
              <option value="window:7d">Last 7 days</option>
            </select>
            <button className="btn btn-ink" type="submit" disabled={generate.isPending || !scope}>
              {generate.isPending ? 'Measuring and signing…' : 'Generate signed report'}
            </button>
          </form>
        )}
      </header>

      {generate.isError && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>{(generate.error as Error).message}</div>}

      <div className="proof-layout">
        <aside aria-labelledby="history-title">
          <div className="ruled-head"><h2 id="history-title">Reports</h2></div>
          {list.isLoading ? <div className="sk" style={{ height: 120, marginTop: 12 }} /> : list.isError ? (
            <p role="alert" style={{ padding: '16px 0' }}>Could not load reports. <button className="btn btn-ghost" onClick={() => list.refetch()}>Try again</button></p>
          ) : !list.data?.length ? (
            <p style={{ padding: '16px 0' }}>No reports yet. {canOperate ? 'Generate one after an incident closes.' : 'An owner or operator can generate one.'}</p>
          ) : (
            <ul className="report-list">
              {list.data.map((p) => (
                <li key={p.id}>
                  <button className={`report-item${selected === p.id ? ' active' : ''}`} aria-current={selected === p.id}
                          onClick={() => setParams({ report: p.id })}>
                    <span className={`pill ${VERDICT_PILL[p.verdict] ?? 'pill-quiet'}`}>{p.verdict.replace('_', ' ')}</span>
                    <span>{p.scope_type === 'incident' ? 'Incident' : 'Window'} · {p.accepted} requests</span>
                    <time className="kicker" dateTime={p.created_at}>{formatDateTime(p.created_at)}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {chain.data && (
            <div className={`chain-box ${chain.data.intact ? 'ok' : 'bad'}`} role="status">
              <strong>Audit chain {chain.data.intact ? 'intact' : 'BROKEN'}</strong>
              <span className="text-sm">Audit log intact ({chain.data.events} entries)</span>
            </div>
          )}
        </aside>
        <section aria-label="Selected report" style={{ minWidth: 0 }}>
          {report.isLoading ? <div className="sk" style={{ height: 420 }} /> : report.data ? <ProofView proof={report.data} /> : report.isError ? (
            <div className="alert alert-error" role="alert">
              This report could not be loaded: {(report.error as Error).message}
            </div>
          ) : (
            <div className="panel-sage"><p>Pick a resolved outage above and press <strong>Generate signed report</strong>. You get a link anyone can check.</p></div>
          )}
        </section>
      </div>

      <style>{`
        .proof-layout { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 32px; align-items: start; }
        .report-list { list-style: none; padding: 0; margin: 0; }
        .report-item { width: 100%; text-align: left; display: grid; gap: 6px; padding: 14px 10px; background: none; border: none;
          border-bottom: 1px solid var(--color-border); font: inherit; cursor: pointer; color: var(--color-ink); min-height: 44px; }
        .report-item.active { background: var(--color-inspector); }
        .report-item .pill { justify-self: start; }
        .chain-box { margin-top: 20px; padding: 14px; border-radius: 8px; display: grid; gap: 4px; border: 1px solid; }
        .chain-box.ok { border-color: var(--color-success); color: var(--color-success); }
        .chain-box.bad { border-color: var(--color-danger); color: var(--color-danger); }
        @media (max-width: 900px) { .proof-layout { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  )
}
