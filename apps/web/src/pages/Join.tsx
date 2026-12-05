import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { PublicHeader, SiteFooter, usePageTitle } from '../components/Brand'

const ROLE_TEXT: Record<string, string> = {
  owner: 'an owner (full control)', operator: 'an operator (handle requests and outages)', viewer: 'a viewer (read-only, no customer details)',
}

/** Team invitation landing: /join#<token>. The token stays in the URL fragment, so it never reaches server logs. */
export default function Join() {
  usePageTitle('Join your team')
  const token = decodeURIComponent(window.location.hash.slice(1))
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<{ workspace_name: string; role: string } | null>(null)
  const [invalid, setInvalid] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) { setInvalid('This invitation link is incomplete. Open the full link you were sent.'); return }
    api.invitePreview(token).then(setPreview).catch((e) => setInvalid((e as Error).message))
  }, [token])

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setError('')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter a valid email address.'); return }
    if (password.length < 10) { setError('Use a password of at least 10 characters.'); return }
    setBusy(true)
    try {
      const s = await api.acceptInvite({ token, email: email.trim(), password })
      qc.setQueryData(['session'], s)
      history.replaceState(null, '', '/join')
      navigate('/app/overview')
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="auth-main">
        <section>
          <p className="eyebrow">Team invitation</p>
          <h1 className="editorial-title" style={{ fontSize: 'clamp(38px, 5.5vw, 64px)' }}>
            {preview ? <>Join <em>{preview.workspace_name}.</em></> : <>Join your <em>team.</em></>}
          </h1>
          {preview && <p className="lede" style={{ marginTop: 20 }}>You are invited as {ROLE_TEXT[preview.role] ?? preview.role}.</p>}
        </section>
        <section className="auth-card" aria-labelledby="join-title">
          <h2 id="join-title">Create your login</h2>
          {invalid ? (
            <div className="alert alert-error" role="alert">{invalid}</div>
          ) : !preview ? (
            <div className="spinner" aria-label="Checking the invitation" />
          ) : (
            <form onSubmit={submit} noValidate>
              {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>{error}</div>}
              <div className="form-group">
                <label className="label" htmlFor="join-email">Your email</label>
                <input id="join-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="form-group">
                <label className="label" htmlFor="join-password">Choose a password</label>
                <input id="join-password" className="input" type="password" autoComplete="new-password" value={password}
                       onChange={(e) => setPassword(e.target.value)} aria-describedby="join-pw-hint" />
                <p id="join-pw-hint" className="field-hint">At least 10 characters.</p>
              </div>
              <button type="submit" className="btn btn-ink" style={{ width: '100%' }} disabled={busy}>{busy ? 'Joining…' : 'Join team'}</button>
            </form>
          )}
          <p style={{ marginTop: 20 }}>Already have an account? <Link to="/login">Sign in</Link></p>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
