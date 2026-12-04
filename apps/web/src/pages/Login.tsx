import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { PublicHeader, SiteFooter } from '../components/Brand'

const DEMO = [
  { role: 'Owner', email: 'owner@demo.businessalive.io', note: 'All actions, including enabling and disabling the integration' },
  { role: 'Operator', email: 'operator@demo.businessalive.io', note: 'Retry and review requests, use the Recovery Lab' },
  { role: 'Viewer', email: 'viewer@demo.businessalive.io', note: 'Read-only; customer details hidden' },
]

// The local default password is only shown on a developer machine; public demos use their own.
const LOCAL = ['localhost', '127.0.0.1'].includes(window.location.hostname)

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const errorRef = useRef<HTMLDivElement>(null)
  const { login, isAuthenticated } = useAuth()
  const navigate = useNavigate()

  useEffect(() => { if (error) errorRef.current?.focus() }, [error])

  if (isAuthenticated) return <Navigate to="/app/overview" replace />

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsLoading(true)
    try {
      await login(email.trim(), password)
      navigate('/app/overview')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="login-page">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="login-main">
        <section className="login-copy">
          <p className="eyebrow">BusinessAlive</p>
          <h1 className="editorial-title" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>
            Sign in to <em>watch it hold.</em>
          </h1>
          <p className="lede" style={{ marginTop: 24 }}>
            Your sign-in is kept in a secure cookie, never in browser storage.
          </p>
          <div className="demo-accounts">
            <h2 className="eyebrow" style={{ color: 'var(--color-signal)' }}>Demo accounts{LOCAL ? ' · password demo123' : ''}</h2>
            {!LOCAL && <p className="demo-hint">Judges: the password is in the private testing field of the Devpost submission. No account needed to try it: <Link to="/">Break it yourself</Link> opens a private sandbox.</p>}
            <ul>
              {DEMO.map((d) => (
                <li key={d.role}>
                  <button type="button" className="demo-fill" onClick={() => { setEmail(d.email); if (LOCAL) setPassword('demo123') }}>
                    <strong>{d.role}</strong> <code>{d.email}</code>
                  </button>
                  <span>{d.note}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="login-form" aria-labelledby="signin-title">
          <h2 id="signin-title">Sign in</h2>
          {error && (
            <div ref={errorRef} tabIndex={-1} className="alert alert-error" role="alert" style={{ margin: '16px 0' }}>
              {error}
            </div>
          )}
          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label className="label" htmlFor="email">Email</label>
              <input id="email" type="email" className="input" autoComplete="username" required
                     value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error} />
            </div>
            <div className="form-group">
              <label className="label" htmlFor="password">Password</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input id="password" type={showPassword ? 'text' : 'password'} className="input" required
                       autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
                       aria-invalid={!!error} />
                <button type="button" className="btn btn-outline" onClick={() => setShowPassword(!showPassword)}
                        aria-pressed={showPassword} aria-controls="password">
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-ink" style={{ width: '100%' }} disabled={isLoading || !email || !password}>
              {isLoading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <p className="text-sm" style={{ marginTop: 24 }}>
            New here? Read the <Link to="/docs">documentation</Link>.
          </p>
        </section>
      </main>
      <SiteFooter />
      <style>{`
        .login-page { min-height: 100vh; display: flex; flex-direction: column; }
        .login-main { flex: 1; display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(300px, 420px); gap: 56px;
          max-width: var(--max-width); width: 100%; margin: 0 auto; padding: 48px var(--gutter-desktop); align-items: start; }
        .login-copy .eyebrow { margin-bottom: 20px; }
        .demo-accounts { margin-top: 40px; background: var(--color-forest); color: var(--color-dark-text); padding: 24px; }
        .demo-accounts ul { list-style: none; padding: 0; margin: 12px 0 0; }
        .demo-accounts li { border-top: 1px solid #355246; padding: 10px 0; display: grid; gap: 2px; }
        .demo-accounts li span { font-size: 12px; color: var(--color-dark-muted); }
        .demo-fill { background: none; border: none; color: var(--color-dark-text); text-align: left; padding: 6px 0;
          font: inherit; cursor: pointer; min-height: var(--touch-target); display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
        .demo-fill code { font-family: var(--font-mono); color: var(--color-signal); }
        .login-form { border-top: 1px solid var(--color-ink); padding-top: 24px; }
        .login-form h2 { font-size: 28px; margin-bottom: 16px; }
        @media (max-width: 900px) {
          .login-main { grid-template-columns: 1fr; padding: 24px var(--gutter-mobile); gap: 32px; }
          .login-form { order: -1; }
        }
      `}</style>
    </div>
  )
}
