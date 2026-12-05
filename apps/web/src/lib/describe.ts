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
  'workspace.created': 'Workspace created',
  'invite.created': 'Team invitation created',
  'invite.accepted': 'Team member joined',
  'invite.revoked': 'Team invitation revoked',
  'member.removed': 'Team member removed',
  'integration.connected': 'Booking system connected',
  'integration.disconnected': 'Booking system disconnected',
  'integration.secret_rotated': 'Webhook signing secret replaced',
  'user.password_changed': 'Password changed',
}

const HEALTH: Record<string, string> = { ONLINE: 'Booking system back online', OFFLINE: 'Booking system went offline',
  DEGRADED: 'Booking system became unsteady', RECOVERING: 'Booking system answering again; checking it is stable',
  UNKNOWN: 'Booking system status unknown' }
const MODES: Record<string, string> = { offline: 'Demo: booking system taken offline', restore: 'Demo: booking system restored',
  drop_next_response: 'Demo: next reply will be lost', conflict_next: 'Demo: next request will be refused',
  slow_next: 'Demo: next reply will be slow', worker_crash_next: 'Demo: next delivery will crash' }

export function describeAudit(action: string, meta?: Record<string, unknown>): string {
  if (action === 'integration.health_changed' && typeof meta?.to === 'string' && HEALTH[meta.to]) return HEALTH[meta.to]
  if (action === 'demo.fault_set' && typeof meta?.mode === 'string' && MODES[meta.mode]) return MODES[meta.mode]
  if (action === 'demo.burst' && typeof meta?.count === 'number') return `Demo: ${meta.count} sample customers sent`
  if (AUDIT[action]) return AUDIT[action]
  const s = action.replace(/[._]/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const DATE = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** "3 Dec 2026, 8:06 PM": unambiguous across locales, no seconds. */
export function formatDateTime(iso: string | null | undefined): string {
  return iso ? DATE.format(new Date(iso)) : '—'
}
