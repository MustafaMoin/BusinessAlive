import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api, API_BASE, Incident } from '../api/client'
import { AlertTriangle, Clock, CheckCircle, XCircle, Download, X } from 'lucide-react'

const STATUS: Record<string, { cls: string; label: string; icon: typeof Clock }> = {
  OPEN: { cls: 'badge-danger', label: 'Open', icon: AlertTriangle },
  RECOVERING: { cls: 'badge-warning', label: 'Recovering', icon: Clock },
  CLOSED: { cls: 'badge-success', label: 'Closed: backlog delivered', icon: CheckCircle },
  CLOSED_WITH_REVIEW: { cls: 'badge-neutral', label: 'Closed: some requests reviewed, not delivered', icon: XCircle },
}

export default function Incidents() {
  const { user, canOperate } = useAuth()
  const [cursor, setCursor] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [exportError, setExportError] = useState('')

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['incidents', user?.workspace_id, cursor],
    queryFn: () => api.getIncidents(user!.workspace_id, cursor || undefined),
    enabled: !!user,
    refetchInterval: 10000,
  })
  const detail = useQuery({
    queryKey: ['incident', user?.workspace_id, selected],
    queryFn: () => api.getIncident(user!.workspace_id, selected!),
    enabled: !!selected,
  })

  const download = async (inc: Incident) => {
    setExportError('')
    try {
      const report = await api.exportIncident(user!.workspace_id, inc.id)
      const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `incident-${inc.id}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setExportError((e as Error).message)
    }
  }

  return (
    <div className="incidents">
      <div className="page-header">
        <h1 className="page-title">Incidents</h1>
        <p className="page-description">
          Opened after three failed health checks in a row. Times show when BusinessAlive observed the outage, which can be later than when it began.
        </p>
      </div>
      {exportError && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}><span>{exportError}</span></div>}

      {isLoading ? (
        <div className="flex items-center justify-center" style={{ padding: 64 }} role="status"><div className="spinner" /></div>
      ) : isError ? (
        <div className="alert alert-error" role="alert">
          <span>Could not load incidents. <button className="btn btn-ghost" onClick={() => refetch()}>Retry</button></span>
        </div>
      ) : !data?.items.length ? (
        <div className="empty-state">
          <CheckCircle size={48} className="empty-state-icon" aria-hidden="true" />
          <h2 className="empty-state-title">No incidents recorded</h2>
          <p className="empty-state-description">Incidents appear here when the primary system stops answering health checks.</p>
        </div>
      ) : (
        <ul className="incidents-list">
          {data.items.map((inc) => {
            const s = STATUS[inc.status] ?? STATUS.OPEN
            return (
              <li key={inc.id} className="incident-card card">
                <div className="incident-header">
                  <span className={`badge ${s.cls}`}><s.icon size={14} aria-hidden="true" /> {s.label}</span>
                  <span className="mono text-sm" style={{ color: 'var(--color-muted)' }}>{inc.id.slice(0, 8)}</span>
                </div>
                <dl className="incident-timeline">
                  <div className="timeline-row"><dt>Opened</dt><dd>{new Date(inc.opened_at).toLocaleString()}</dd></div>
                  {inc.recovery_cutoff && <div className="timeline-row"><dt>Recovery cutoff</dt><dd>{new Date(inc.recovery_cutoff).toLocaleString()}</dd></div>}
                  {inc.closed_at && <div className="timeline-row"><dt>Closed</dt><dd>{new Date(inc.closed_at).toLocaleString()}</dd></div>}
                </dl>
                <div className="flex gap-2" style={{ marginTop: 12, flexWrap: 'wrap' }}>
                  <Link className="btn btn-ink" to={`/app/incidents/${inc.id}`}>Replay outage</Link>
                  <button className="btn btn-outline" onClick={() => setSelected(inc.id)}>Quick summary</button>
                  {canOperate && (
                    <>
                      <button className="btn btn-ghost" onClick={() => download(inc)}>
                        <Download size={16} aria-hidden="true" /> Export JSON
                      </button>
                      <a className="btn btn-ghost" href={`${API_BASE}/api/v1/workspaces/${user!.workspace_id}/incidents/${inc.id}/export?format=csv`}>Export CSV</a>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {data?.next_cursor && (
        <div className="pagination">
          <button className="btn btn-outline" onClick={() => setCursor('')}>Newest</button>
          <button className="btn btn-outline" onClick={() => setCursor(data.next_cursor ?? '')}>Older</button>
        </div>
      )}

      {selected && (
        <div className="drawer-overlay" onClick={() => setSelected(null)}>
          <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="inc-title" onClick={(e) => e.stopPropagation()}
               onKeyDown={(e) => { if (e.key === 'Escape') setSelected(null) }}>
            <div className="drawer-header">
              <h2 id="inc-title" style={{ fontSize: 20 }}>Incident timeline</h2>
              <button className="modal-close" aria-label="Close" autoFocus onClick={() => setSelected(null)}><X size={20} aria-hidden="true" /></button>
            </div>
            <div className="drawer-content">
              {detail.isLoading ? <div className="spinner" role="status" /> : detail.isError ? <p role="alert">Could not load incident.</p> : detail.data && (
                <>
                  <ol className="events">
                    {detail.data.events.map((e) => (
                      <li key={e.code + e.at}><strong>{new Date(e.at).toLocaleTimeString()}</strong> · {e.description}</li>
                    ))}
                  </ol>
                  <h3 style={{ margin: '24px 0 8px', fontSize: 17 }}>Requests received during this incident</h3>
                  <dl className="incident-timeline">
                    {(['accepted', 'delivered', 'pending', 'needs_review', 'reviewed'] as const).map((k) => (
                      <div className="timeline-row" key={k}><dt style={{ textTransform: 'capitalize' }}>{k.replace('_', ' ')}</dt><dd>{detail.data!.metrics[k]}</dd></div>
                    ))}
                  </dl>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <style>{`
        .incidents-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 16px; }
        .incident-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
        .incident-timeline { display: flex; flex-direction: column; gap: 8px; margin: 0; }
        .timeline-row { display: flex; justify-content: space-between; font-size: 14px; }
        .timeline-row dt { color: var(--color-muted); }
        .timeline-row dd { margin: 0; }
        .events { padding-left: 18px; display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
        .pagination { display: flex; justify-content: center; gap: 12px; margin-top: 24px; }
        .drawer-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 50; }
      `}</style>
    </div>
  )
}
