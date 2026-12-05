import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { useAuth } from '../hooks/useAuth'
import { PublicHeader, SiteFooter, usePageTitle } from '../components/Brand'

export default function Signup() {
  usePageTitle('Create your account')
  const { isAuthenticated } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [form, setForm] = useState({ business_name: '', email: '', password: '' })
  const [show, setShow] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  if (isAuthenticated) return <Navigate to="/app/overview" replace />

  const validate = () => {
    const e: Record<string, string> = {}
    if (form.business_name.trim().length < 2) e.business_name = 'Enter your business name.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email address.'
    if (form.password.length < 10) e.password = 'Use at least 10 characters.'
    setErrors(e)
    const first = Object.keys(e)[0]
    if (first) document.getElementById(first)?.focus()
    return !first
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!validate()) return
    setBusy(true)
    try {
      const s = await api.signup({ business_name: form.business_name.trim(), email: form.email.trim(), password: form.password })
      qc.setQueryData(['session'], s)
      navigate('/app/overview?welcome=1')
    } catch (e) {
      setErrors({ submit: (e as Error).message })
      setBusy(false)
    }
  }
  const field = (id: keyof typeof form) => ({
    id, value: form[id], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [id]: e.target.value }),
    'aria-invalid': !!errors[id], 'aria-describedby': errors[id] ? `${id}-err` : `${id}-hint`,
    className: `input ${errors[id] ? 'input-error' : ''}`,
  })

  return (
    <div className="auth-page">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="auth-main">
        <section>
          <p className="eyebrow">Start free</p>
          <h1 className="editorial-title" style={{ fontSize: 'clamp(38px, 5.5vw, 64px)' }}>Be ready before <em>the next outage.</em></h1>
          <ul className="auth-points">
            <li>Your backup request form is live as soon as you sign up.</li>
            <li>Connect your booking system with a signed webhook, or handle requests from the inbox.</li>
            <li>Invite your team. Free during the public beta, no card.</li>
          </ul>
        </section>
        <section className="auth-card" aria-labelledby="signup-title">
          <h2 id="signup-title">Create your account</h2>
          {errors.submit && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>{errors.submit}</div>}
          <form onSubmit={submit} noValidate>
            <div className="form-group">
              <label className="label" htmlFor="business_name">Business name</label>
              <input {...field('business_name')} autoComplete="organization" maxLength={80} />
              {errors.business_name ? <div id="business_name-err" className="error-message">{errors.business_name}</div>
                : <p id="business_name-hint" className="field-hint">Shown to your customers on the request form.</p>}
            </div>
            <div className="form-group">
              <label className="label" htmlFor="email">Work email</label>
              <input {...field('email')} type="email" autoComplete="email" inputMode="email" maxLength={254} />
              {errors.email ? <div id="email-err" className="error-message">{errors.email}</div> : <span id="email-hint" hidden />}
            </div>
            <div className="form-group">
              <label className="label" htmlFor="password">Password</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input {...field('password')} type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={256} style={{ flex: 1 }} />
                <button type="button" className="btn btn-outline" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
              </div>
              {errors.password ? <div id="password-err" className="error-message">{errors.password}</div>
                : <p id="password-hint" className="field-hint">At least 10 characters.</p>}
            </div>
            <button type="submit" className="btn btn-ink" style={{ width: '100%' }} disabled={busy}>
              {busy ? 'Creating your account…' : 'Create account'}
            </button>
            <p className="field-hint" style={{ marginTop: 12 }}>
              By creating an account you agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy policy</Link>.
            </p>
          </form>
          <p style={{ marginTop: 20 }}>Already have an account? <Link to="/login">Sign in</Link></p>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
