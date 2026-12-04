import { formatDateTime } from '../lib/describe'
import { useLocation, useSearchParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { Wordmark } from '../components/Brand'
import { CheckCircle, Clock, RefreshCw, AlertCircle, Loader, FileText } from 'lucide-react'

const FINAL = ['DELIVERED', 'REVIEWED']

function ReceiptHeader() {
  return (
    <header className="receipt-header">
      <Wordmark />
    </header>
  )
}

export default function Receipt() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  // Token lives in the URL fragment so it is never sent to servers in logs or Referer headers.
  const token = decodeURIComponent(location.hash.replace(/^#/, '')) || searchParams.get('token')
  
  const { data: receipt, isLoading, error } = useQuery({
    queryKey: ['receipt', token],
    queryFn: () => api.lookupReceipt(token!),
    enabled: !!token,
    retry: 1,
    refetchInterval: (q) => (q.state.data && FINAL.includes(q.state.data.status) ? false : 5000),
  })
  const polling = !receipt || !FINAL.includes(receipt.status)
  
  const getStatusDisplay = (status: string) => {
    switch (status) {
      case 'PENDING':
        return {
          icon: Clock,
          label: 'Saved',
          description: 'Your request has been saved and is waiting to be sent to the business.',
          badge: 'badge-warning'
        }
      case 'DELIVERING':
        return {
          icon: RefreshCw,
          label: 'Sending to the business',
          description: 'Your request is being sent to the business now.',
          badge: 'badge-warning'
        }
      case 'RETRY_WAIT':
        return {
          icon: Clock,
          label: 'Waiting for the business',
          description: 'The business\'s system is not answering yet. Your request is safe and will be sent automatically.',
          badge: 'badge-warning'
        }
      case 'DELIVERED':
        return {
          icon: CheckCircle,
          label: 'Passed to the business',
          description: 'The business has your request. This is not a booking confirmation; they will contact you.',
          badge: 'badge-success'
        }
      case 'NEEDS_REVIEW':
        return {
          icon: AlertCircle,
          label: 'Waiting for review',
          description: 'Your request is saved. A team member needs to look at it before it can be passed on.',
          badge: 'badge-danger'
        }
      case 'REVIEWED':
        return {
          icon: FileText,
          label: 'Reviewed',
          description: 'The business team reviewed this request. It was not passed on automatically; contact them if you have not heard back.',
          badge: 'badge-neutral'
        }
      default:
        return {
          icon: Clock,
          label: status,
          description: 'We cannot show the exact status right now. Your request is still saved.',
          badge: 'badge-neutral'
        }
    }
  }
  
  if (!token) {
    return (
      <div className="receipt-page">
        <ReceiptHeader />
        <main className="receipt-main">
        <div className="receipt-card">
          <h1>Check request status</h1>
          <p className="text-muted">
            You need a receipt token to check your request status. 
            This was provided when you submitted your request.
          </p>
          <Link to="/" className="btn btn-primary" style={{ marginTop: '24px' }}>
            Go to Home
          </Link>
        </div>
        </main>
      </div>
    )
  }
  
  if (isLoading) {
    return (
      <div className="receipt-page">
        <ReceiptHeader />
        <main className="receipt-main" role="status">
          <h1 className="sr-only">Looking up your request</h1>
          <Loader size={32} className="spinning" aria-hidden="true" />
          <p>Looking up your request...</p>
        </main>
      </div>
    )
  }
  
  if (error) {
    return (
      <div className="receipt-page">
        <ReceiptHeader />
        <main className="receipt-main">
        <div className="receipt-card error" role="alert">
          <AlertCircle size={48} aria-hidden="true" />
          <h1>Receipt not found</h1>
          <p className="text-muted">
            We couldn't find a request with that receipt token. 
            Please check your link or try again.
          </p>
          <Link to="/" className="btn btn-primary" style={{ marginTop: '24px' }}>
            Go to Home
          </Link>
        </div>
        </main>
      </div>
    )
  }
  
  const statusDisplay = getStatusDisplay(receipt?.status || 'UNKNOWN')
  const StatusIcon = statusDisplay.icon
  
  return (
    <div className="receipt-page">
      <ReceiptHeader />
      
      <main className="receipt-main">
        <div className="receipt-card">
          <div className={`status-icon ${receipt?.status?.toLowerCase()}`}>
            <StatusIcon size={48} />
          </div>
          
          <span className={`badge ${statusDisplay.badge}`}>
            {statusDisplay.label}
          </span>
          
          <h1>Your request</h1>
          <p className="status-description" role="status" aria-live="polite">{statusDisplay.description}</p>
          
          <ol className="status-timeline" aria-label="Progress">
            <li className="timeline-step complete">
              <CheckCircle size={16} aria-hidden="true" />
              <span>Saved</span>
            </li>
            <li className={`timeline-step ${receipt?.status === 'DELIVERED' ? 'complete' : ''}`}>
              <CheckCircle size={16} aria-hidden="true" />
              <span>Passed to business</span>
            </li>
          </ol>
          
          {receipt && (
            <div className="receipt-details">
              <div className="detail-row">
                <span>Reference</span>
                <code>{receipt.reference.slice(0, 8)}</code>
              </div>
              <div className="detail-row">
                <span>Received</span>
                <span>{formatDateTime(receipt.received_at)}</span>
              </div>
            </div>
          )}
          
          {polling && (
            <p className="auto-refresh-note">
              This page will automatically refresh to show updated status.
            </p>
          )}
        </div>
      </main>
      
      <style>{`
        .receipt-page {
          min-height: 100vh;
          background: var(--color-canvas);
          display: flex;
          flex-direction: column;
        }
        
        .receipt-page.loading {
          align-items: center;
          justify-content: center;
          gap: 16px;
          color: var(--color-muted);
        }
        
        .receipt-header {
          padding: 24px;
          background: var(--color-panel);
          border-bottom: 1px solid var(--color-border);
        }
        
        .receipt-brand {
          display: flex;
          align-items: center;
          gap: 12px;
          font-size: 18px;
          font-weight: 600;
          color: var(--color-ink);
        }
        
        .receipt-main {
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 48px 16px;
        }
        
        .receipt-card {
          background: var(--color-panel);
          border-radius: 16px;
          padding: 40px;
          width: 100%;
          max-width: 480px;
          text-align: center;
          box-shadow: 0 4px 24px rgba(0, 0, 0, 0.08);
        }
        
        .receipt-card.error {
          color: var(--color-danger);
        }
        
        .status-icon {
          width: 80px;
          height: 80px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto 24px;
        }
        
        .status-icon.pending, .status-icon.delivering, .status-icon.retry_wait {
          background: rgba(135, 83, 9, 0.1);
          color: var(--color-warning);
        }
        
        .status-icon.delivered {
          background: rgba(56, 99, 44, 0.1);
          color: var(--color-success);
        }
        
        .status-icon.needs_review, .status-icon.reviewed {
          background: rgba(160, 53, 43, 0.1);
          color: var(--color-danger);
        }
        
        .receipt-card h1 {
          font-size: 24px;
          margin: 16px 0 8px;
        }
        
        .status-description {
          color: var(--color-muted);
          margin-bottom: 24px;
        }
        
        .status-timeline {
          list-style: none;
          display: flex;
          justify-content: center;
          gap: 32px;
          margin-bottom: 32px;
          padding: 24px 0;
          border-top: 1px solid var(--color-border);
          border-bottom: 1px solid var(--color-border);
        }
        
        .timeline-step {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          color: var(--color-muted);
        }
        
        .timeline-step.complete {
          color: var(--color-success);
        }
        
        .receipt-details {
          background: var(--color-inspector);
          padding: 16px;
          border-radius: 8px;
          text-align: left;
        }
        
        .detail-row {
          display: flex;
          justify-content: space-between;
          padding: 8px 0;
          font-size: 14px;
        }
        
        .detail-row span:first-child {
          color: var(--color-muted);
        }
        
        .detail-row code {
          font-family: var(--font-mono);
        }
        
        .auto-refresh-note {
          margin-top: 16px;
          font-size: 12px;
          color: var(--color-muted);
        }
      `}</style>
    </div>
  )
}