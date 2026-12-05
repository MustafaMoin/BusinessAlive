import { formatDateTime } from '../lib/describe'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../hooks/useAuth'
import { api, IntentDetail, IntentRow } from '../api/client'
import OutageInbox from '../components/OutageInbox'
import { FileText, RefreshCw, Eye, AlertTriangle, X, ChevronLeft, ChevronRight } from 'lucide-react'

const STATUS_PILL: Record<string, [string, string]> = {
  PENDING: ['Waiting', 's-waiting'], DELIVERING: ['Sending', 's-waiting'], RETRY_WAIT: ['Retry scheduled', 's-waiting'],
  DELIVERED: ['Delivered', 's-delivered'], NEEDS_REVIEW: ['Needs review', 's-review'], REVIEWED: ['Reviewed', 's-reviewed'],
}
const formatDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

export default function Requests() {
  const { user, canOperate } = useAuth()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()  // filters live in the URL (no PII)
  const statusFilter = params.get('status') ?? ''
  const kindFilter = params.get('kind') ?? ''
  const windowFilter = params.get('window') ?? '7d'
  const reference = params.get('reference') ?? ''
  const [referenceDraft, setReferenceDraft] = useState(reference)
  const [cursor, setCursor] = useState<string>('')
  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v); else next.delete(k)
    setParams(next, { replace: true })
    setCursor('')
  }
  const [selectedIntent, setSelectedIntent] = useState<IntentDetail | null>(null)
  const [detailError, setDetailError] = useState('')
  const [actionModal, setActionModal] = useState<{ type: 'retry' | 'review'; intentId: string } | null>(null)
  const [actionReason, setActionReason] = useState('')
  
  const { data: intentsData, isLoading, isError, refetch } = useQuery({
    queryKey: ['intents', user?.workspace_id, statusFilter, kindFilter, windowFilter, reference, cursor],
    queryFn: () => api.getIntents(user!.workspace_id, {
      status: statusFilter || undefined, kind: kindFilter || undefined, window: windowFilter,
      reference: reference || undefined, cursor: cursor || undefined,
    }),
    enabled: !!user,
    refetchInterval: 5000,
  })

  const onActionDone = async (row: IntentRow) => {
    queryClient.invalidateQueries({ queryKey: ['intents'] })
    queryClient.invalidateQueries({ queryKey: ['overview'] })
    setActionModal(null)
    setActionReason('')
    // Re-fetch so the drawer shows the server's view (attempts, reason) after the action.
    try { setSelectedIntent(await api.getIntentDetail(user!.workspace_id, row.id)) } catch { setSelectedIntent(null) }
  }

  const retryMutation = useMutation({
    mutationFn: ({ intentId, reason }: { intentId: string; reason: string }) =>
      api.retryIntent(user!.workspace_id, intentId, reason),
    onSuccess: onActionDone,
  })

  const reviewMutation = useMutation({
    mutationFn: ({ intentId, reason }: { intentId: string; reason: string }) =>
      api.reviewIntent(user!.workspace_id, intentId, reason),
    onSuccess: onActionDone,
  })
  const actionError = (retryMutation.error || reviewMutation.error) as Error | null
  const openAction = (type: 'retry' | 'review', intentId: string) => {
    retryMutation.reset()
    reviewMutation.reset()
    setActionReason('')
    setActionModal({ type, intentId })
  }
  // Return focus to the row's View button when the drawer closes (WCAG 2.4.3).
  const opener = useRef<HTMLElement | null>(null)
  const closeDrawer = () => {
    setSelectedIntent(null)
    setTimeout(() => opener.current?.focus(), 0)
  }

  const viewDetail = async (intent: IntentRow) => {
    setDetailError('')
    opener.current = document.activeElement as HTMLElement | null
    try {
      setSelectedIntent(await api.getIntentDetail(user!.workspace_id, intent.id))
    } catch (e) {
      setDetailError((e as Error).message)
    }
  }
  
  const getStatusBadge = (status: string) => {
    const [label, cls] = STATUS_PILL[status] ?? [status, 's-reviewed']
    return <span className={`status-pill ${cls}`}>{label}</span>
  }
  
  const tab = canOperate && params.get('tab') === 'inbox' ? 'inbox' : 'ledger'
  const switchTab = (t: 'ledger' | 'inbox') => {
    const next = new URLSearchParams()
    if (t === 'inbox') next.set('tab', 'inbox')
    setParams(next, { replace: true })
    setCursor('')
  }
  const header = (
    <>
      <header className="ph">
        <div>
          <p className="eyebrow">Requests</p>
          <h1>Every request, <em>accounted for.</em></h1>
          <p className="lede">Each customer request saved by BusinessAlive, its delivery state and every attempt.</p>
        </div>
      </header>
      {canOperate && (
        <div className="tabs" role="tablist" aria-label="Request views">
          <button role="tab" className="tab" aria-selected={tab === 'ledger'} onClick={() => switchTab('ledger')}>All requests</button>
          <button role="tab" className="tab" aria-selected={tab === 'inbox'} onClick={() => switchTab('inbox')}>Outage inbox</button>
        </div>
      )}
    </>
  )
  if (tab === 'inbox') {
    return <div className="requests">{header}<OutageInbox workspaceId={user!.workspace_id} /></div>
  }
  return (
    <div className="requests">
      {header}
      
      {/* Filters */}
      <div className="filters-bar">
        <select 
          className="input select" 
          style={{ width: 'auto' }}
          value={statusFilter}
          onChange={(e) => setFilter('status', e.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="PENDING">Waiting</option>
          <option value="DELIVERING">Sending</option>
          <option value="RETRY_WAIT">Retry scheduled</option>
          <option value="DELIVERED">Delivered</option>
          <option value="NEEDS_REVIEW">Needs review</option>
          <option value="REVIEWED">Reviewed</option>
        </select>
        
        <select className="input select" style={{ width: 'auto' }} value={kindFilter}
                onChange={(e) => setFilter('kind', e.target.value)} aria-label="Filter by type">
          <option value="">All types</option>
          <option value="booking">Booking</option>
          <option value="inquiry">Inquiry</option>
          <option value="order">Order</option>
        </select>
        <select className="input select" style={{ width: 'auto' }} value={windowFilter}
                onChange={(e) => setFilter('window', e.target.value)} aria-label="Received within">
          <option value="1h">Last hour</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>
        <form role="search" className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setFilter('reference', referenceDraft.trim()) }}>
          <label className="sr-only" htmlFor="ref-search">Search by full reference</label>
          <input id="ref-search" className="input" style={{ width: 'min(280px, 55vw)' }} placeholder="Search by reference"
                 value={referenceDraft} onChange={(e) => setReferenceDraft(e.target.value)} />
          <button className="btn btn-outline" type="submit">Search</button>
          {reference && <button className="btn btn-ghost" type="button" onClick={() => { setReferenceDraft(''); setFilter('reference', '') }}>Clear</button>}
        </form>
        <div style={{ marginLeft: 'auto', color: 'var(--color-muted)', fontSize: '14px' }}>
          {cursor ? 'Older page' : 'Newest first'}
        </div>
      </div>

      {detailError && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          <AlertTriangle size={18} aria-hidden="true" /><span>{detailError}</span>
        </div>
      )}
      
      {/* Table */}
      {isLoading ? (
        <div className="flex items-center justify-center" style={{ padding: '64px' }} role="status">
          <div className="spinner" /><span className="sr-only">Loading requests</span>
        </div>
      ) : isError ? (
        <div className="alert alert-error" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>Could not load requests. <button className="btn btn-ghost" onClick={() => refetch()}>Retry</button></span>
        </div>
      ) : intentsData?.items.length === 0 ? (
        <div className="empty-state">
          <FileText size={48} className="empty-state-icon" />
          <h2 className="empty-state-title">No requests here</h2>
          <p className="empty-state-description">
            {statusFilter || kindFilter || reference ? 'Nothing matches these filters. Try a wider time range or clear the filters.'
              : 'Requests appear here as soon as customers use your request form.'}
          </p>
        </div>
      ) : (
        <div className="table-container stack" tabIndex={0} role="region" aria-label="Requests table">
          <table>
            <thead>
              <tr>
                {canOperate ? <th>Customer</th> : <th>Reference</th>}
                <th>{canOperate ? 'Service' : 'Type'}</th>
                {canOperate && <th>Preferred date</th>}
                <th>Status</th>
                <th>Received</th>
                <th><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody>
              {intentsData?.items.map((intent) => (
                <tr key={intent.id}>
                  {canOperate
                    ? <td data-label="Customer"><strong>{intent.customer?.name ?? '—'}</strong>
                        <span className="mono text-sm" style={{ display: 'block', color: 'var(--color-muted)' }}>{intent.id.slice(0, 8)}</span></td>
                    : <td data-label="Reference" className="mono">{intent.id.slice(0, 8)}</td>}
                  <td data-label={canOperate ? 'Service' : 'Type'} style={canOperate ? undefined : { textTransform: 'capitalize' }}>
                    {canOperate ? (intent.customer?.service ?? intent.customer?.subject ?? intent.customer?.item_reference ?? intent.kind) : intent.kind}
                  </td>
                  {canOperate && <td data-label="Preferred date">{intent.customer?.preferred_date ? formatDate(intent.customer.preferred_date) : '—'}</td>}
                  <td data-label="Status">{getStatusBadge(intent.status)}</td>
                  <td data-label="Received">{formatDateTime(intent.created_at)}</td>
                  <td data-label="Details">
                    <button className="btn btn-ghost" onClick={() => viewDetail(intent)}
                            aria-label={`View request ${intent.id.slice(0, 8)}`}>
                      <Eye size={16} aria-hidden="true" /><span className="mobile-only">View details</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      
      {/* Pagination */}
      {intentsData?.next_cursor && (
        <div className="pagination">
          <button 
            className="btn btn-outline"
            onClick={() => setCursor('')}
          >
            <ChevronLeft size={16} aria-hidden="true" /> Newest
          </button>
          <button 
            className="btn btn-outline"
            onClick={() => setCursor(intentsData.next_cursor ?? '')}
          >
            Older <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      
      {/* Detail Drawer */}
      {selectedIntent && (
        <div className="drawer-overlay" onClick={closeDrawer}>
          <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title"
               onClick={(e) => e.stopPropagation()}
               onKeyDown={(e) => { if (e.key === 'Escape' && !actionModal) closeDrawer() }}>
            <div className="drawer-header">
              <h2 id="drawer-title" style={{ fontSize: 20 }}>Request details</h2>
              <button className="modal-close" onClick={closeDrawer} aria-label="Close" autoFocus>
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="drawer-content">
              <div className="detail-row">
                <span className="detail-label">Reference</span>
                <span className="mono">{selectedIntent.record.id}</span>
              </div>
              <div className="detail-row">
                <span className="detail-label">Type</span>
                <span style={{ textTransform: 'capitalize' }}>{selectedIntent.record.kind}</span>
              </div>
              <div className="detail-row">
                <span className="detail-label">Status</span>
                {getStatusBadge(selectedIntent.record.status)}
              </div>
              <div className="detail-row">
                <span className="detail-label">Attempts</span>
                {selectedIntent.record.attempts}
              </div>
              <div className="detail-row">
                <span className="detail-label">Received</span>
                {formatDateTime(selectedIntent.record.created_at)}
              </div>
              {selectedIntent.record.primary_id && (
                <div className="detail-row">
                  <span className="detail-label">Booking system ref</span>
                  <span className="mono">{selectedIntent.record.primary_id}</span>
                </div>
              )}
              {selectedIntent.last_error_code && (
                <div className="detail-row">
                  <span className="detail-label">Last error</span>
                  <span className="mono">{selectedIntent.last_error_code}</span>
                </div>
              )}
              {selectedIntent.review_reason && (
                <div className="detail-row">
                  <span className="detail-label">Review reason</span>
                  <span>{selectedIntent.review_reason}</span>
                </div>
              )}
              
              <h3 style={{ marginTop: '24px', marginBottom: '12px', fontSize: 17 }}>Customer details</h3>
              {selectedIntent.payload ? (
                <dl className="payload-display">
                  {Object.entries(selectedIntent.payload).map(([k, v]) => (
                    <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{String(v)}</dd></div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm" style={{ color: 'var(--color-muted)' }}>Hidden for your role (viewer).</p>
              )}
              
              {selectedIntent.attempts.length > 0 && (
                <>
                  <h3 style={{ marginTop: '24px', marginBottom: '12px', fontSize: 17 }}>Delivery attempts</h3>
                  <ol className="attempts-list">
                    {selectedIntent.attempts.map((attempt) => (
                      <li key={`${attempt.attempt_no}-${attempt.started_at}`} className="attempt-item">
                        <div className="attempt-header">
                          <span>Attempt #{attempt.attempt_no}</span>
                          <span className={`badge badge-${attempt.result === 'ACK' ? 'success' : attempt.result === 'TRANSIENT' || attempt.result === 'STARTED' ? 'warning' : 'danger'}`}>
                            {attempt.result}
                          </span>
                        </div>
                        <div className="attempt-time">{formatDateTime(attempt.started_at)}</div>
                        {attempt.error_code && <div className="attempt-error">{attempt.error_code}</div>}
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </div>
            <div className="drawer-footer">
              {selectedIntent.record.status === 'NEEDS_REVIEW' && canOperate && (
                <>
                  <button 
                    className="btn btn-outline"
                    onClick={() => openAction('retry', selectedIntent.record.id)}
                  >
                    <RefreshCw size={16} aria-hidden="true" /> Retry delivery
                  </button>
                  <button 
                    className="btn btn-danger"
                    onClick={() => openAction('review', selectedIntent.record.id)}
                  >
                    <AlertTriangle size={16} aria-hidden="true" /> Mark reviewed
                  </button>
                </>
              )}
              {selectedIntent.record.status === 'NEEDS_REVIEW' && !canOperate && (
                <p className="text-sm" style={{ color: 'var(--color-muted)' }}>An owner or operator must resolve this request.</p>
              )}
            </div>
          </div>
        </div>
      )}
      
      {/* Action Modal */}
      {actionModal && (
        <div className="modal-overlay" onClick={() => setActionModal(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="action-title"
               onClick={(e) => e.stopPropagation()}
               onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setActionModal(null) } }}>
            <div className="modal-header">
              <h2 className="modal-title" id="action-title">
                {actionModal.type === 'retry' ? 'Retry request' : 'Mark as reviewed'}
              </h2>
              <button className="modal-close" onClick={() => setActionModal(null)} aria-label="Close">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ marginBottom: '16px' }}>
                {actionModal.type === 'retry' 
                  ? 'Sends the same request again (same reference and contents) with a fresh retry budget. The primary system will not create a duplicate.'
                  : 'Closes this request without passing it on. It will count as reviewed, not delivered, and the customer sees that it was reviewed.'}
              </p>
              {actionError && (
                <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>
                  <AlertTriangle size={18} aria-hidden="true" /><span>{actionError.message}</span>
                </div>
              )}
              <div className="form-group">
                <label className="label" htmlFor="action-reason">Reason (at least 3 characters, recorded in the audit log)</label>
                <textarea
                  id="action-reason"
                  maxLength={500}
                  className="input"
                  rows={3}
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Enter reason for this action..."
                  required
                  autoFocus
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-outline" onClick={() => setActionModal(null)}>
                Cancel
              </button>
              <button
                className={`btn ${actionModal.type === 'retry' ? 'btn-primary' : 'btn-danger'}`}
                onClick={() => {
                  const args = { intentId: actionModal.intentId, reason: actionReason.trim() }
                  if (actionModal.type === 'retry') retryMutation.mutate(args)
                  else reviewMutation.mutate(args)
                }}
                disabled={actionReason.trim().length < 3 || retryMutation.isPending || reviewMutation.isPending}
              >
                {actionModal.type === 'retry' ? 'Retry' : 'Mark reviewed'}
              </button>
            </div>
          </div>
        </div>
      )}
      
      <style>{`
        .filters-bar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 12px;
          margin-bottom: 24px;
        }
        
        .pagination {
          display: flex;
          justify-content: center;
          gap: 12px;
          margin-top: 24px;
        }
        
        .drawer-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.5);
          z-index: 50;
        }
        
        .detail-row {
          display: flex;
          justify-content: space-between;
          padding: 8px 0;
          border-bottom: 1px solid var(--color-border);
        }
        
        .detail-label {
          color: var(--color-muted);
          font-size: 14px;
        }
        
        .payload-display {
          background: var(--color-inspector);
          padding: 16px;
          border-radius: 8px;
          font-family: var(--font-mono);
          font-size: 13px;
          overflow-x: auto;
          white-space: pre-wrap;
        }
        
        .payload-display div { display: flex; gap: 12px; padding: 4px 0; }
        .payload-display dt { min-width: 120px; color: var(--color-muted); text-transform: capitalize; }
        .payload-display dd { margin: 0; word-break: break-word; }
        .attempts-list {
          list-style: none;
          padding: 0;
          margin: 0;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        
        .attempt-item {
          background: var(--color-inspector);
          padding: 12px;
          border-radius: 8px;
        }
        
        .attempt-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 4px;
        }
        
        .attempt-time {
          font-size: 12px;
          color: var(--color-muted);
        }
        
        .attempt-error {
          font-size: 12px;
          color: var(--color-danger);
          margin-top: 4px;
        }
      `}</style>
    </div>
  )
}