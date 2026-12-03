const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8080'

export type Health = 'UNKNOWN' | 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'RECOVERING'
export type IntentStatus = 'PENDING' | 'DELIVERING' | 'RETRY_WAIT' | 'DELIVERED' | 'NEEDS_REVIEW' | 'REVIEWED'
export type Role = 'owner' | 'operator' | 'viewer'

export interface Session {
  user_id: string; workspace_id: string; role: Role; csrf_token: string
  email: string; workspace_name: string; workspace_slug: string; demo: boolean
}
export interface PublicBusiness { name: string; slug: string; health: Health; enabled: boolean; services: string[]; notice_version: string }
export interface IntakeAck { reference: string; status: IntentStatus; received_at: string; message: string; receipt_token: string }
export interface Receipt { reference: string; status: IntentStatus; received_at: string; message: string }
export interface Integration { id: string; name: string; enabled: boolean; health: Health; last_probe_at: string | null }
export interface Overview {
  health: Health; last_probe_at: string | null; accepted: number; delivered: number; pending: number
  needs_review: number; reviewed: number; oldest_pending_seconds: number | null; window_start: string; window_end: string
}
export interface IntentRow { id: string; kind: string; status: IntentStatus; created_at: string; attempts: number; primary_id: string | null }
export interface Attempt { attempt_no: number; started_at: string; result: string; error_code: string | null }
export interface IntentDetail { record: IntentRow; attempts: Attempt[]; payload: Record<string, unknown> | null; last_error_code: string | null; review_reason: string | null }
export interface Page<T> { items: T[]; next_cursor: string | null }
export interface Incident { id: string; integration_id: string; status: string; opened_at: string; recovery_cutoff: string | null; closed_at: string | null }
export interface IncidentDetail { incident: Incident; metrics: Overview; events: { at: string; code: string; description: string }[] }
export interface AuditRow { id: string; action: string; actor_kind: string; target_type: string; target_id: string | null; correlation_id: string; occurred_at: string }
export interface DemoState { offline: boolean; primary_count: number | null; mode: string; records: IntentRow[] }
export type DemoMode = 'offline' | 'restore' | 'drop_next_response' | 'conflict_next'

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

  getDemo: (id: string) => request<DemoState>(`${ws(id)}/demo`),
  setDemoFault: (id: string, mode: DemoMode) =>
    request<DemoState>(`${ws(id)}/demo/fault`, { method: 'POST', body: JSON.stringify({ mode }) }, true),
}
