import { markSandboxEnded } from '../hooks/useSandboxEnded'

/** Fired when a signed-in workspace call answers 401 (session expired or revoked). */
export const SESSION_ENDED_EVENT = 'ba:session-ended'
export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8080'

export type Health = 'UNKNOWN' | 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'RECOVERING'
export type IntentStatus = 'PENDING' | 'DELIVERING' | 'RETRY_WAIT' | 'DELIVERED' | 'NEEDS_REVIEW' | 'REVIEWED'
export type Role = 'owner' | 'operator' | 'viewer'

export interface Session {
  user_id: string; workspace_id: string; role: Role; csrf_token: string
  email: string; workspace_name: string; workspace_slug: string; demo: boolean
  sandbox: boolean; expires_at: string | null
}
export interface PublicBusiness { name: string; slug: string; health: Health; enabled: boolean; services: string[]; notice_version: string }
export interface IntakeAck { reference: string; status: IntentStatus; received_at: string; message: string; receipt_token: string }
export interface Receipt { reference: string; status: IntentStatus; received_at: string; message: string }
export type ConnectionKind = 'demo_adapter' | 'webhook' | 'inbox'
export interface Integration { id: string; name: string; enabled: boolean; health: Health; last_probe_at: string | null;
  kind: ConnectionKind; webhook_url: string | null; health_url: string | null }
export interface ConnectionOut { integration: Integration; signing_secret: string | null }
export interface ConnectionTest { ok: boolean; status_code: number | null; message: string }
export interface Member { user_id: string; email: string; role: Role; you: boolean }
export interface Invite { id: string; role: Role; created_at: string; expires_at: string;
  state: 'pending' | 'accepted' | 'revoked' | 'expired'; link: string | null }
export interface Overview {
  health: Health; last_probe_at: string | null; accepted: number; delivered: number; pending: number
  needs_review: number; reviewed: number; oldest_pending_seconds: number | null; window_start: string; window_end: string
}
export interface IntentRow { id: string; kind: string; status: IntentStatus; created_at: string; attempts: number; primary_id: string | null;
  customer?: { name?: string; service?: string; preferred_date?: string; subject?: string; item_reference?: string } | null }
export interface Attempt { attempt_no: number; started_at: string; result: string; error_code: string | null }
export interface IntentDetail { record: IntentRow; attempts: Attempt[]; payload: Record<string, unknown> | null; last_error_code: string | null; review_reason: string | null }
export interface Page<T> { items: T[]; next_cursor: string | null }
export interface Incident { id: string; integration_id: string; status: string; opened_at: string; recovery_cutoff: string | null; closed_at: string | null }
export interface IncidentDetail { incident: Incident; metrics: Overview; events: { at: string; code: string; description: string }[] }
export interface AuditRow { id: string; action: string; actor_kind: string; target_type: string; target_id: string | null; correlation_id: string; occurred_at: string; metadata?: Record<string, unknown> }
export interface DemoState { offline: boolean; primary_count: number | null; mode: string; records: IntentRow[]; worker_crash_armed: boolean }
export type DemoMode = 'offline' | 'restore' | 'drop_next_response' | 'conflict_next' | 'slow_next' | 'worker_crash_next'
export interface WorkspaceSettings {
  name: string; slug: string; demo: boolean; sandbox: boolean; expires_at: string | null
  avg_request_value_cents: number | null; currency: string; alert_email: string | null; email_provider_configured: boolean
  services: string[]; plan: string
}
export interface ProofCheck { id: string; label: string; result: 'pass' | 'fail' | 'not_verifiable' }
export interface ProofReport {
  version: number; report_id: string; generated_at: string
  workspace: { slug: string; name: string; demo: boolean }
  scope: { type: 'incident' | 'window'; incident_id?: string; incident_status?: string; from: string; to: string }
  requests: { accepted: number; delivered: number; reviewed_not_delivered: number; still_pending: number; needs_review: number; unaccounted: number; delivery_attempts: number }
  primary: { verified_by: 'adapter' | 'not_available'; delivered_checked: number; records_found: number | null; duplicate_records: number | null; payload_hash_mismatches: number | null }
  recovery: Record<string, string | number | null>
  audit_chain: { events: number; head_seq: number; head_hash: string; intact: boolean }
  impact: { average_request_value_cents: number | null; currency: string; estimated_value_preserved_cents: number | null; note: string }
  checks: ProofCheck[]
  verdict: 'verified' | 'partially_verified' | 'issues_found'
  signing: { algorithm: string; key_id: string; canonicalization: string }
}
export interface ProofOut { id: string; report: ProofReport; signature: string; key_id: string; public_key: string; share_path: string }
export interface ProofSummary { id: string; created_at: string; scope_type: string; scope_id: string | null; verdict: string; accepted: number; key_id: string }
export interface ProofVerify { signature_valid: boolean; signed_by_this_server: boolean; report_on_record: boolean; chain_head_on_record: boolean; verdict: string | null; message: string }
export interface ChainStatus { events: number; head_seq: number; head_hash: string; intact: boolean; problems: Record<string, number> }
export interface Timeline {
  start: string; end: string
  probes: { at: string; healthy: boolean }[]
  transitions: { at: string; to: string; from: string | null }[]
  intents: { id: string; created_at: string; acknowledged_at: string | null; reviewed_at: string | null; status: IntentStatus }[]
  events: { at: string; code: string; description: string }[]
}
export interface InboxItem { id: string; kind: string; status: IntentStatus; created_at: string; attempts: number; last_error_code: string | null; customer: Record<string, string | number> }
export interface NotificationRow { id: string; kind: string; to_email: string; subject: string; status: string; attempts: number; last_error: string | null; created_at: string; sent_at: string | null }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}

// CSRF token comes from login/session responses and is held in memory only.
let csrfToken = ''

async function request<T>(path: string, init: RequestInit = {}, write = false): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) }
  if (init.body) headers['Content-Type'] = 'application/json'
  if (write && csrfToken) headers['X-CSRF-Token'] = csrfToken
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { credentials: 'include', ...init, headers })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach BusinessAlive. Check your connection and try again.')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    const err = body?.error ?? {}
    if (response.status === 410 && err.code === 'SANDBOX_EXPIRED' && path.startsWith('/api/v1/workspaces/')
        || response.status === 410 && path === '/api/v1/auth/session') markSandboxEnded()
    if (response.status === 401 && path.startsWith('/api/v1/workspaces/')) window.dispatchEvent(new Event(SESSION_ENDED_EVENT))
    throw new ApiError(response.status, err.code ?? 'UNKNOWN', err.message ?? 'Something went wrong.')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

const ws = (id: string) => `/api/v1/workspaces/${id}`

export const api = {
  async login(email: string, password: string) {
    const s = await request<Session>('/api/v1/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
    csrfToken = s.csrf_token
    return s
  },
  async getSession() {
    const s = await request<Session>('/api/v1/auth/session')
    csrfToken = s.csrf_token
    return s
  },
  async logout() {
    await request<void>('/api/v1/auth/logout', { method: 'POST' }, true)
    csrfToken = ''
  },

  getBusiness: (slug: string) => request<PublicBusiness>(`/api/v1/public/${encodeURIComponent(slug)}`),
  submitIntent: (slug: string, body: Record<string, unknown>, idempotencyKey: string) =>
    request<IntakeAck>(`/api/v1/public/${encodeURIComponent(slug)}/intents`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': idempotencyKey }, credentials: 'omit',
    }),
  lookupReceipt: (receipt_token: string) =>
    request<Receipt>('/api/v1/public/receipt', { method: 'POST', body: JSON.stringify({ receipt_token }), credentials: 'omit' }),

  getOverview: (id: string, window = '24h') => request<Overview>(`${ws(id)}/overview?window=${window}`),
  getIntegration: (id: string) => request<Integration>(`${ws(id)}/integration`),
  updateIntegration: (id: string, enabled: boolean) =>
    request<Integration>(`${ws(id)}/integration`, { method: 'PATCH', body: JSON.stringify({ enabled }) }, true),
  triggerProbe: (id: string) => request<Integration>(`${ws(id)}/integration/probe`, { method: 'POST' }, true),

  getIntents(id: string, p: { cursor?: string; status?: string; kind?: string; reference?: string; window?: string } = {}) {
    const q = new URLSearchParams()
    Object.entries(p).forEach(([k, v]) => { if (v) q.set(k, v) })
    return request<Page<IntentRow>>(`${ws(id)}/intents?${q}`)
  },
  getIntentDetail: (id: string, intentId: string) => request<IntentDetail>(`${ws(id)}/intents/${intentId}`),
  retryIntent: (id: string, intentId: string, reason: string) =>
    request<IntentRow>(`${ws(id)}/intents/${intentId}/retry`, { method: 'POST', body: JSON.stringify({ reason }) }, true),
  reviewIntent: (id: string, intentId: string, reason: string) =>
    request<IntentRow>(`${ws(id)}/intents/${intentId}/review`, { method: 'POST', body: JSON.stringify({ reason }) }, true),

  getIncidents: (id: string, cursor?: string) =>
    request<Page<Incident>>(`${ws(id)}/incidents${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  getIncident: (id: string, incidentId: string) => request<IncidentDetail>(`${ws(id)}/incidents/${incidentId}`),
  exportIncident: (id: string, incidentId: string) => request<unknown>(`${ws(id)}/incidents/${incidentId}/export`),

  getAudit: (id: string, cursor?: string) =>
    request<Page<AuditRow>>(`${ws(id)}/audit${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),

  async startSandbox() {
    const s = await request<Session>('/api/v1/sandbox', { method: 'POST', headers: { 'X-Requested-With': 'businessalive' } })
    csrfToken = s.csrf_token
    return s
  },
  getSettings: (id: string) => request<WorkspaceSettings>(`${ws(id)}/settings`),
  patchSettings: (id: string, body: Record<string, unknown>) =>
    request<WorkspaceSettings>(`${ws(id)}/settings`, { method: 'PATCH', body: JSON.stringify(body) }, true),
  createProof: (id: string, body: { incident_id?: string; window?: string }) =>
    request<ProofOut>(`${ws(id)}/proof`, { method: 'POST', body: JSON.stringify(body) }, true),
  listProofs: (id: string) => request<ProofSummary[]>(`${ws(id)}/proof`),
  getProof: (id: string, rid: string) => request<ProofOut>(`${ws(id)}/proof/${rid}`),
  verifyChain: (id: string) => request<ChainStatus>(`${ws(id)}/audit/verify`),
  publicProof: (rid: string) => request<ProofOut>(`/api/v1/public/proof/${rid}`, { credentials: 'omit' }),
  verifyProof: (report: unknown, signature: string) =>
    request<ProofVerify>('/api/v1/public/proof/verify', { method: 'POST', body: JSON.stringify({ report, signature }), credentials: 'omit' }),
  getTimeline: (id: string, incidentId: string) => request<Timeline>(`${ws(id)}/incidents/${incidentId}/timeline`),
  getInbox: (id: string) => request<InboxItem[]>(`${ws(id)}/inbox`),
  getNotifications: (id: string) => request<NotificationRow[]>(`${ws(id)}/notifications`),
  demoBurst: (id: string, count: number) =>
    request<IntentRow[]>(`${ws(id)}/demo/burst`, { method: 'POST', body: JSON.stringify({ count }) }, true),
  getDemo: (id: string) => request<DemoState>(`${ws(id)}/demo`),
  setDemoFault: (id: string, mode: DemoMode) =>
    request<DemoState>(`${ws(id)}/demo/fault`, { method: 'POST', body: JSON.stringify({ mode }) }, true),

  // --- accounts (ADR-0005) ---
  async signup(body: { email: string; password: string; business_name: string }) {
    const s = await request<Session>('/api/v1/auth/signup', { method: 'POST', body: JSON.stringify(body),
      headers: { 'X-Requested-With': 'businessalive' } })
    csrfToken = s.csrf_token
    return s
  },
  invitePreview: (token: string) =>
    request<{ workspace_name: string; role: Role }>('/api/v1/auth/invite-preview', { method: 'POST', body: JSON.stringify({ token }) }),
  async acceptInvite(body: { token: string; email: string; password: string }) {
    const s = await request<Session>('/api/v1/auth/accept-invite', { method: 'POST', body: JSON.stringify(body) })
    csrfToken = s.csrf_token
    return s
  },
  changePassword: (current_password: string, new_password: string) =>
    request<void>('/api/v1/auth/password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) }, true),
  getMembers: (id: string) => request<Member[]>(`${ws(id)}/members`),
  removeMember: (id: string, userId: string) => request<void>(`${ws(id)}/members/${userId}`, { method: 'DELETE' }, true),
  getInvites: (id: string) => request<Invite[]>(`${ws(id)}/invites`),
  createInvite: (id: string, role: Role) =>
    request<Invite>(`${ws(id)}/invites`, { method: 'POST', body: JSON.stringify({ role }) }, true),
  revokeInvite: (id: string, inviteId: string) => request<void>(`${ws(id)}/invites/${inviteId}`, { method: 'DELETE' }, true),
  connectWebhook: (id: string, webhook_url: string, health_url?: string) =>
    request<ConnectionOut>(`${ws(id)}/integration/connection`, { method: 'PUT',
      body: JSON.stringify(health_url ? { webhook_url, health_url } : { webhook_url }) }, true),
  disconnect: (id: string) => request<ConnectionOut>(`${ws(id)}/integration/connection`, { method: 'DELETE' }, true),
  rotateSecret: (id: string) =>
    request<ConnectionOut>(`${ws(id)}/integration/connection/rotate-secret`, { method: 'POST' }, true),
  testConnection: (id: string) =>
    request<ConnectionTest>(`${ws(id)}/integration/connection/test`, { method: 'POST' }, true),
}
