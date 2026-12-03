import { useQuery } from '@tanstack/react-query'
import { api, InboxItem } from '../api/client'

const STATUS_LABEL: Record<string, [string, string]> = {
  PENDING: ['Waiting for your system', 'pill-warn'],
  DELIVERING: ['Delivering now', 'pill-warn'],
  RETRY_WAIT: ['Retry scheduled', 'pill-warn'],
  NEEDS_REVIEW: ['Needs your review', 'pill-bad'],
}

function ago(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

/** Mobile-first list of requests that have not reached the primary system yet, with callback details. */
export default function OutageInbox({ workspaceId }: { workspaceId: string }) {
  const q = useQuery({ queryKey: ['inbox', workspaceId], queryFn: () => api.getInbox(workspaceId), refetchInterval: 5000 })
  if (q.isLoading) return <div className="flex items-center justify-center" style={{ padding: 32 }}><div className="spinner" aria-label="Loading inbox" /></div>
  if (q.isError) return (
    <div className="alert alert-error" role="alert">
      Could not load the outage inbox: {(q.error as Error).message}{' '}
      <button className="btn btn-secondary" onClick={() => q.refetch()}>Try again</button>
    </div>
  )
  const items = q.data ?? []
  if (!items.length) return (
    <div className="empty-state">
      <p className="empty-state-title">Nothing waiting</p>
      <p className="empty-state-description">Every saved request has reached your system or been reviewed.</p>
    </div>
  )
  return (
    <section aria-labelledby="inbox-h">
      <h2 id="inbox-h" className="sr-only">Requests waiting for delivery</h2>
      <p className="text-muted" style={{ marginBottom: 16 }}>
        {items.length} request{items.length === 1 ? '' : 's'} not yet in your system. Waiting items retry automatically when
        it recovers; items marked “Needs your review” will not. You can contact customers now if you prefer.
      </p>
      <ul className="inbox-list">
        {items.map((it) => <InboxCard key={it.id} item={it} />)}
      </ul>
    </section>
  )
}

function InboxCard({ item }: { item: InboxItem }) {
  const [label, pill] = STATUS_LABEL[item.status] ?? [item.status, 'pill-quiet']
  const c = item.customer
  const email = typeof c.email === 'string' ? c.email : ''
  const what = [c.service, c.subject, c.item_reference].filter(Boolean).join(' · ') || item.kind
  return (
    <li className="inbox-card">
      <div className="inbox-card-top">
        <strong>{String(c.name ?? 'Customer')}</strong>
        <span className={`pill ${pill}`}>{label}</span>
      </div>
      <p className="inbox-what">{String(what)}{c.preferred_date ? ` · ${c.preferred_date}` : ''}{c.quantity ? ` · qty ${c.quantity}` : ''}</p>
      {c.note ? <p className="inbox-note">“{String(c.note)}”</p> : null}
      <p className="inbox-meta">
        <time dateTime={item.created_at}>Saved {ago(item.created_at)}</time>
        {item.attempts > 0 && <> · {item.attempts} delivery attempt{item.attempts === 1 ? '' : 's'}</>}
        {item.last_error_code && <> · last error {item.last_error_code}</>}
      </p>
      {email && (
        <a className="btn btn-secondary inbox-action" href={`mailto:${encodeURIComponent(email)}`}>
          Email {email}
        </a>
      )}
    </li>
  )
}
