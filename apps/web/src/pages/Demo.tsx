import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { FlaskConical, AlertTriangle, Square, RefreshCw, CheckCircle, GitMerge } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { api, DemoMode } from '../api/client'

const CONTROLS: { mode: DemoMode; label: string; help: string; icon: typeof Square }[] = [
  { mode: 'restore', label: 'Restore primary', help: 'Clear all simulated faults.', icon: CheckCircle },
  { mode: 'offline', label: 'Take primary offline', help: 'Health checks and deliveries get 503 until restored.', icon: Square },
  { mode: 'drop_next_response', label: 'Lose next response', help: 'Primary saves the next request, then the reply is lost. The retry must not duplicate it.', icon: RefreshCw },
  { mode: 'conflict_next', label: 'Reject next request', help: 'Primary answers 409 once; the request goes to review.', icon: GitMerge },
]

export default function Demo() {
  const { user, canOperate } = useAuth()
  const qc = useQueryClient()
  const enabled = !!user?.demo && canOperate

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['demo', user?.workspace_id],
    queryFn: () => api.getDemo(user!.workspace_id),
    enabled,
    refetchInterval: 3000,
  })

  const fault = useMutation({
    mutationFn: (mode: DemoMode) => api.setDemoFault(user!.workspace_id, mode),
    onSuccess: (d) => {
      qc.setQueryData(['demo', user?.workspace_id], d)
      qc.invalidateQueries({ queryKey: ['overview'] })
    },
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

  return (
    <div className="demo">
      <div className="page-header">
        <h1 className="page-title">Recovery Lab</h1>
        <p className="page-description">
          Break the isolated demo primary on purpose, then watch requests wait and replay. These controls act on the
          real demo primary service; they do not fake any numbers.
        </p>
      </div>

      <div className="alert alert-warning" style={{ marginBottom: 32 }}>
        <AlertTriangle size={18} aria-hidden="true" />
        <span><strong>Synthetic demo only.</strong> Every change is recorded in the audit log.</span>
      </div>

      <section className="card" style={{ marginBottom: 24 }} aria-labelledby="controls-title">
        <h2 id="controls-title" style={{ marginBottom: 16, fontSize: 20 }}>Primary system controls</h2>
        <div className="fault-grid">
          {CONTROLS.map((c) => (
            <div key={c.mode} className="fault-item">
              <button
                className={`btn ${data?.mode === c.mode || (c.mode === 'restore' && data?.mode === 'normal') ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => fault.mutate(c.mode)}
                disabled={fault.isPending}
                aria-describedby={`help-${c.mode}`}
              >
                <c.icon size={16} aria-hidden="true" /> {c.label}
              </button>
              <p id={`help-${c.mode}`} className="text-sm" style={{ color: 'var(--color-muted)', marginTop: 6 }}>{c.help}</p>
            </div>
          ))}
        </div>
        {fault.isError && (
          <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>
            <AlertTriangle size={18} aria-hidden="true" /><span>{(fault.error as Error).message}</span>
          </div>
        )}
        <p style={{ marginTop: 16, fontSize: 14 }} role="status" aria-live="polite">
          Primary mode: <strong>{isLoading ? '…' : data?.mode === 'unreachable' ? 'process not reachable' : data?.mode}</strong>
          {' · '}records in primary store: <strong>{data?.primary_count ?? '—'}</strong>
        </p>
      </section>

      <section className="card" aria-labelledby="ledger-title">
        <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
          <h2 id="ledger-title" style={{ fontSize: 20 }}>Recent requests (continuity store)</h2>
          <button className="btn btn-outline" onClick={() => refetch()}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
        </div>
        {isError ? (
          <p role="alert">Could not load demo state.</p>
        ) : !data?.records.length ? (
          <p style={{ color: 'var(--color-muted)', textAlign: 'center', padding: 32 }}>
            No requests yet. Submit one at <Link to={`/b/${user.workspace_slug}`}>/b/{user.workspace_slug}</Link>.
          </p>
        ) : (
          <div className="table-container stack" tabIndex={0} role="region" aria-label="Recent requests table">
            <table>
              <thead><tr><th>Reference</th><th>Status</th><th>Attempts</th><th>Primary ID</th><th>Received</th></tr></thead>
              <tbody>
                {data.records.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Reference" className="mono">{r.id.slice(0, 8)}</td>
                    <td data-label="Status">{r.status}</td>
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
        .fault-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
      `}</style>
    </div>
  )
}
