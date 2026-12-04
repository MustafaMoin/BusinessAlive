import { describeAudit, formatDateTime } from '../lib/describe'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../hooks/useAuth'
import { api } from '../api/client'
import { Shield, ChevronLeft, ChevronRight, User, Bot, Settings } from 'lucide-react'

export default function Audit() {
  const { user } = useAuth()
  const [cursor, setCursor] = useState('')
  
  const { canOperate } = useAuth()
  const { data: auditData, isLoading, isError } = useQuery({
    queryKey: ['audit', user?.workspace_id, cursor],
    queryFn: () => api.getAudit(user!.workspace_id, cursor || undefined),
    enabled: !!user && canOperate,
  })

  if (!canOperate) {
    return (
      <div className="empty-state">
        <Shield size={48} className="empty-state-icon" aria-hidden="true" />
        <h1 className="empty-state-title">Audit log restricted</h1>
        <p className="empty-state-description">Only owners and operators can view the audit log.</p>
      </div>
    )
  }
  
  const getActorIcon = (kind: string) => {
    switch (kind) {
      case 'user': return <User size={14} />
      case 'worker': return <Bot size={14} />
      case 'system': return <Settings size={14} />
      default: return null
    }
  }
  
  return (
    <div className="audit">
      <div className="page-header">
        <h1 className="page-title">Audit log</h1>
        <p className="page-description">
          Append-only record of operator actions and worker incident events. The app never edits or deletes entries.
        </p>
      </div>
      
      {isLoading ? (
        <div className="flex items-center justify-center" style={{ padding: '64px' }}>
          <div className="spinner" />
        </div>
      ) : isError ? (
        <div className="alert alert-error" role="alert"><span>Could not load the audit log.</span></div>
      ) : !auditData?.items?.length ? (
        <div className="empty-state">
          <Shield size={48} className="empty-state-icon" />
          <h2 className="empty-state-title">No audit events</h2>
          <p className="empty-state-description">
            Actions will be logged here as they occur.
          </p>
        </div>
      ) : (
        <div className="table-container stack" tabIndex={0} role="region" aria-label="Audit events table">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Correlation</th>
              </tr>
            </thead>
            <tbody>
              {auditData?.items.map((event) => (
                <tr key={event.id}>
                  <td data-label="Time" className="mono">{formatDateTime(event.occurred_at)}</td>
                  <td data-label="Actor">
                    <div className="flex items-center gap-2">
                      {getActorIcon(event.actor_kind)}
                      <span>{event.actor_kind}</span>
                    </div>
                  </td>
                  <td data-label="Action">
                    <span title={event.action}>{describeAudit(event.action, event.metadata)}</span>
                  </td>
                  <td data-label="Target" className="mono text-sm">{event.target_type}: {event.target_id?.slice(0, 8) ?? '—'}</td>
                  <td data-label="Correlation" className="mono text-sm">{event.correlation_id?.slice(0, 8)}...</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      
      {auditData?.next_cursor && (
        <div className="pagination">
          <button 
            className="btn btn-outline"
            onClick={() => setCursor('')}
          >
            <ChevronLeft size={16} /> Newest
          </button>
          <button 
            className="btn btn-outline"
            onClick={() => setCursor(auditData.next_cursor ?? '')}
          >
            Next <ChevronRight size={16} />
          </button>
        </div>
      )}
      
      <style>{`
        .pagination {
          display: flex;
          justify-content: center;
          gap: 12px;
          margin-top: 24px;
        }
      `}</style>
    </div>
  )
}