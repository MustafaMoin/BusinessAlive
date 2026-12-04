import { useRef, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, ApiError, IntakeAck } from '../api/client'
import { Shield, AlertTriangle, CheckCircle, Loader } from 'lucide-react'
import { Logotype } from '../components/Brand'

const EMPTY = { name: '', email: '', service: '', preferred_date: '', note: '', consent: false }

/** Header + main landmark + styles for every state of the public page (loading, error, form, saved). */
function Shell({ name, children }: { name?: string; children: React.ReactNode }) {
  return (
    <div className="intake-page">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="intake-header">
        <div className="intake-brand">
            <span>{name ?? 'Request form'}</span>
        </div>
      </header>
      <main id="main" className="intake-main">{children}</main>
      <footer className="intake-footer"><span>Requests are saved by</span> <Logotype size={13} /></footer>
      <style>{STYLES}</style>
    </div>
  )
}

export default function PublicIntake() {
  const { slug = '' } = useParams<{ slug: string }>()
  const [formData, setFormData] = useState(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitted, setSubmitted] = useState<IntakeAck | null>(null)
  const [conflict, setConflict] = useState(false)
  // One request key per draft, kept across retries so a lost response never creates a duplicate.
  const requestKey = useRef<string>(crypto.randomUUID())

  const businessQuery = useQuery({ queryKey: ['business', slug], queryFn: () => api.getBusiness(slug), retry: 1 })
  const business = businessQuery.data

  const submitMutation = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        kind: 'booking',
        name: formData.name.trim(),
        email: formData.email.trim(),
        service: formData.service,
        preferred_date: formData.preferred_date,
        consent: formData.consent,
        notice_version: business!.notice_version,
      }
      if (formData.note.trim()) body.note = formData.note.trim()
      return api.submitIntent(slug, body, requestKey.current)
    },
    onSuccess: (data) => {
      setSubmitted(data)
      setFormData(EMPTY) // drop PII from memory once saved
    },
    onError: (err: Error) => {
      if (err instanceof ApiError && err.code === 'IDEMPOTENCY_CONFLICT') setConflict(true)
      setErrors({ submit: err.message })
    },
  })

  const startNew = () => {
    requestKey.current = crypto.randomUUID()
    setConflict(false)
    setSubmitted(null)
    setErrors({})
  }

  const validate = () => {
    const e: Record<string, string> = {}
    if (!formData.name.trim()) e.name = 'Enter your name'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) e.email = 'Enter a valid email address'
    if (!formData.service) e.service = 'Choose a service'
    if (!formData.preferred_date) e.preferred_date = 'Choose a preferred date'
    if (!formData.consent) e.consent = 'Consent is required to save your request'
    setErrors(e)
    const first = Object.keys(e)[0]
    if (first) document.getElementById(first === 'consent' ? 'consent' : first)?.focus()
    return !first
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (validate()) submitMutation.mutate()
  }

  const field = (id: keyof typeof EMPTY) => ({
    id,
    'aria-invalid': !!errors[id],
    'aria-describedby': errors[id] ? `${id}-error` : undefined,
  })
  const err = (id: string) => errors[id] && <div className="error-message" id={`${id}-error`}>{errors[id]}</div>

  if (businessQuery.isLoading) {
    return (
      <Shell>
        <div className="intake-card" role="status" aria-live="polite">
          <h1 className="sr-only">Loading request form</h1>
          <div className="spinner" style={{ margin: '0 auto' }} />
        </div>
      </Shell>
    )
  }

  if (businessQuery.isError || !business) {
    const notFound = businessQuery.error instanceof ApiError && businessQuery.error.status === 404
    return (
      <Shell>
        <div className="intake-card" role="alert">
          <h1>{notFound ? 'Business not found' : 'Request form unavailable'}</h1>
          <p className="receipt-note">
            {notFound ? 'Check the link you were given.'
              : 'We could not load this form. Nothing has been submitted. Please try again shortly.'}
          </p>
          {!notFound && (
            <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => businessQuery.refetch()}>Try again</button>
          )}
        </div>
      </Shell>
    )
  }

  if (!business.enabled) {
    return (
      <Shell name={business.name}>
        <div className="intake-card" role="status">
          <h1>{business.name} is not taking requests here</h1>
          <p className="receipt-note">Please contact the business directly.</p>
        </div>
      </Shell>
    )
  }

  const primaryDown = business.health === 'OFFLINE' || business.health === 'DEGRADED' || business.health === 'RECOVERING'
  const today = new Date().toISOString().slice(0, 10)

  if (submitted) {
    return (
      <Shell name={business.name}>
        <div className="intake-card success">
          <div className="success-icon" aria-hidden="true"><CheckCircle size={40} /></div>
          <h1 tabIndex={-1} ref={(el) => el?.focus()}>Request saved</h1>
          <p className="receipt-note" role="status">
            {submitted.message} This is not a booking confirmation; the business will reply separately.
          </p>
          <div className="receipt-info">
            <div className="receipt-row"><span>Your reference (quote it if you contact the business)</span><code>{submitted.reference.slice(0, 8)}</code></div>
          </div>
          <Link to={`/receipt#${encodeURIComponent(submitted.receipt_token)}`} className="btn btn-primary"
                style={{ marginTop: 24, width: '100%' }}>
            Check status
          </Link>
          <button className="btn btn-outline" style={{ marginTop: 12, width: '100%' }} onClick={startNew}>
            Make another request
          </button>
          <p className="submit-note">
            Bookmark the status page to check on this request later. Anyone with that link can see its status.
          </p>
        </div>
      </Shell>
    )
  }

  return (
    <Shell name={business.name}>
      <div className="intake-card">
        <div className={`intake-banner${primaryDown ? ' down' : ''}`}>
          <Shield size={20} aria-hidden="true" />
          <span>
            {primaryDown
              ? "The business's own system is unavailable right now. Your request will be saved here and passed on when it is back."
              : `We'll save your request and pass it to ${business.name}.`}{' '}
            Submitting does not confirm a booking.
          </span>
        </div>

        <h1>Request an appointment</h1>

        <form onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label className="label" htmlFor="name">Full name *</label>
            <input {...field('name')} type="text" autoComplete="name" required
                   className={`input ${errors.name ? 'input-error' : ''}`} value={formData.name}
                   onChange={(e) => setFormData({ ...formData, name: e.target.value })} maxLength={100} />
            {err('name')}
          </div>

          <div className="form-group">
            <label className="label" htmlFor="email">Email *</label>
            <input {...field('email')} type="email" autoComplete="email" inputMode="email" required
                   className={`input ${errors.email ? 'input-error' : ''}`} value={formData.email}
                   onChange={(e) => setFormData({ ...formData, email: e.target.value })} maxLength={254} />
            {err('email')}
          </div>

          <div className="form-group">
            <label className="label" htmlFor="service">Service *</label>
            <select {...field('service')} required className={`input select ${errors.service ? 'input-error' : ''}`}
                    value={formData.service} onChange={(e) => setFormData({ ...formData, service: e.target.value })}>
              <option value="">Select a service</option>
              {business.services.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            {err('service')}
          </div>

          <div className="form-group">
            <label className="label" htmlFor="preferred_date">Preferred date *</label>
            <input {...field('preferred_date')} type="date" min={today} required
                   className={`input ${errors.preferred_date ? 'input-error' : ''}`} value={formData.preferred_date}
                   onChange={(e) => setFormData({ ...formData, preferred_date: e.target.value })} />
            {err('preferred_date')}
          </div>

          <div className="form-group">
            <label className="label" htmlFor="note">Notes (optional)</label>
            <textarea id="note" className="input" rows={3} maxLength={500} value={formData.note}
                      onChange={(e) => setFormData({ ...formData, note: e.target.value })}
                      placeholder="Anything the business should know" />
          </div>

          <div className="form-group">
            <label className="checkbox-label" htmlFor="consent">
              <input {...field('consent')} type="checkbox" checked={formData.consent}
                     onChange={(e) => setFormData({ ...formData, consent: e.target.checked })} />
              <span>{business.name} and BusinessAlive may use these details to handle this request. *</span>
            </label>
            {err('consent')}
          </div>

          {errors.submit && (
            <div className="alert alert-error" style={{ marginBottom: 16 }} role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>
                {errors.submit}
                {!conflict && ' Your details are still here; submitting again will not create a duplicate.'}
              </span>
            </div>
          )}
          {conflict && (
            <button type="button" className="btn btn-outline" style={{ width: '100%', marginBottom: 12 }} onClick={startNew}>
              Start a new request
            </button>
          )}

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={submitMutation.isPending}>
            {submitMutation.isPending ? <><Loader size={18} className="spinning" aria-hidden="true" /> Saving…</> : 'Send request'}
          </button>
        </form>
      </div>
    </Shell>
  )
}

const STYLES = `
  .intake-page { min-height: 100vh; background: var(--color-canvas); display: flex; flex-direction: column; }
  .intake-header { padding: 16px 24px; background: var(--color-panel); border-bottom: 1px solid var(--color-border); }
  .intake-brand { display: flex; align-items: center; gap: 12px; font-size: 20px; font-weight: 600; }
  .intake-main { flex: 1; display: flex; align-items: flex-start; justify-content: center; padding: 40px 16px; }
  .intake-card { background: var(--color-panel); border: 1px solid var(--color-border); border-radius: 8px;
    padding: 36px; width: 100%; max-width: 480px; }
  .intake-banner { display: flex; align-items: flex-start; gap: 12px; padding: 12px 16px; border-radius: 6px;
    background: var(--color-inspector); margin-bottom: 24px; font-size: 14px; color: var(--color-ink); }
  .intake-banner.down { background: rgba(135, 83, 9, 0.1); color: var(--color-warning); }
  .intake-banner svg { flex-shrink: 0; margin-top: 2px; }
  .intake-card h1 { font-size: 26px; margin-bottom: 24px; }
  .checkbox-label { display: flex; align-items: flex-start; gap: 12px; cursor: pointer; min-height: 44px; }
  .checkbox-label input { width: 24px; height: 24px; margin-top: 0; flex-shrink: 0; accent-color: var(--color-forest); }
  .checkbox-label span { font-size: 14px; color: var(--color-muted); }
  .success-icon { width: 64px; height: 64px; background: var(--color-signal); border-radius: 50%; display: flex;
    align-items: center; justify-content: center; margin: 0 auto 20px; color: var(--color-ink); }
  .intake-card.success h1 { text-align: center; margin-bottom: 8px; }
  .receipt-note { text-align: center; color: var(--color-muted); margin: 0 auto 24px; }
  .receipt-info { background: var(--color-inspector); padding: 16px; border-radius: 6px; }
  .receipt-row { display: flex; justify-content: space-between; font-size: 14px; }
  .receipt-row code { font-family: var(--font-mono); }
  .submit-note { text-align: center; font-size: 12px; color: var(--color-muted); margin: 16px auto 0; }
  .intake-footer { padding: 16px 24px; font-size: 13px; color: var(--color-ink); text-align: center;
    display: flex; gap: 6px; justify-content: center; align-items: baseline; }
  @media (max-width: 480px) {
    .intake-header { padding: 12px 16px; }
    .intake-brand { font-size: 17px; }
    .intake-main { padding: 16px 12px; }
    .intake-card { padding: 20px 16px; border-radius: 6px; }
    .intake-card h1 { font-size: 22px; margin-bottom: 18px; }
  }
`
