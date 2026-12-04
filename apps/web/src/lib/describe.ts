/** Plain-language labels for audit actions (the raw codes stay in exports and the API). */
const AUDIT: Record<string, string> = {
  'integration.health_changed': 'Booking system status changed',
  'integration.enabled_changed': 'Integration switched on or off',
  'integration.probe_requested': 'Health check requested',
  'incident.opened': 'Outage detected',
  'incident.outage_resumed': 'Outage continued during recovery',
  'incident.recovering': 'Booking system back; sending saved requests',
  'incident.closed': 'Outage resolved',
  'incident.exported': 'Outage report downloaded',
  'intent.retry_requested': 'Request sent again by a team member',
  'intent.marked_reviewed': 'Request marked as reviewed',
  'demo.fault_set': 'Demo outage control used',
  'demo.burst': 'Sample customers sent',
  'proof.generated': 'Signed proof report created',
  'sandbox.created': 'Sandbox created',
  'workspace.settings_changed': 'Workspace settings changed',
}

export function describeAudit(action: string): string {
  if (AUDIT[action]) return AUDIT[action]
  const s = action.replace(/[._]/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const DATE = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** "3 Dec 2026, 8:06 PM": unambiguous across locales, no seconds. */
export function formatDateTime(iso: string | null | undefined): string {
  return iso ? DATE.format(new Date(iso)) : '—'
}
