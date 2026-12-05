import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { useAuth } from '../hooks/useAuth'
import { PublicHeader, SiteFooter, usePageTitle } from '../components/Brand'

// Seeded demo accounts are listed only on a developer machine (local password demo123).
const LOCAL = ['localhost', '127.0.0.1'].includes(window.location.hostname)
const DEMO = [
  { role: 'Owner', email: 'owner@demo.businessalive.io' },
  { role: 'Operator', email: 'operator@demo.businessalive.io' },
  { role: 'Viewer', email: 'viewer@demo.businessalive.io' },
]

export default function Login() {
  usePageTitle('Sign in')
  const [params] = useSearchParams()
  const expired = params.get('expired') === '1'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [starting, setStarting] = useState(false)
  const errorRef = useRef<HTMLDivElement>(null)
  const { login, isAuthenticated } = useAuth()
  const qc = useQueryClient()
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

  const sandbox = async () => {
    setStarting(true)
    try {
      const s = await api.startSandbox()
      qc.setQueryData(['session'], s)
      navigate('/app/demo')
    } catch (e) {
      setError((e as Error).message)
      setStarting(false)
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
            Welcome <em>back.</em>
          </h1>
          <p className="lede" style={{ marginTop: 24 }}>
            See who is waiting, what was delivered, and how your last outage went.
          </p>
          <div className="try-card">
            <h2>Just looking?</h2>
            <p>Open a private 24-hour sandbox with a demo booking system. No account needed.</p>
            <button type="button" className="btn btn-primary" onClick={sandbox} disabled={starting}>
              {starting ? 'Preparing your sandbox…' : 'Break it yourself'}
            </button>
          </div>
          {LOCAL && (
            <div className="demo-accounts">
              <h2 className="eyebrow" style={{ color: 'var(--color-signal)' }}>Local demo accounts · password demo123</h2>
              <ul>
                {DEMO.map((d) => (
                  <li key={d.role}>
                    <button type="button" className="demo-fill" onClick={() => { setEmail(d.email); setPassword('demo123') }}>
                      <strong>{d.role}</strong> <code>{d.email}</code>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="login-form" aria-labelledby="signin-title">
          <h2 id="signin-title">Sign in</h2>
          {expired && !error && (
            <div className="alert" role="status" style={{ margin: '16px 0', background: 'var(--color-inspector)' }}>
              Your session ended. Please sign in again.
            </div>
          )}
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
            New to BusinessAlive? <Link to="/signup">Create a free account</Link>
          </p>
          <p className="text-sm" style={{ marginTop: 8 }}>
            Forgot your password? Ask your workspace owner, or email <a href="mailto:hello@businessalive.tech">hello@businessalive.tech</a>.
          </p>
        </section>
      </main>
      <SiteFooter />
      <style>{`
        .login-page { min-height: 100vh; display: flex; flex-direction: column; }
        .login-main { flex: 1; display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(300px, 420px); gap: 56px;
          max-width: var(--max-width); width: 100%; margin: 0 auto; padding: 48px var(--gutter-desktop); align-items: start; }
        .login-copy .eyebrow { margin-bottom: 20px; }
        .try-card { margin-top: 40px; background: var(--color-forest); color: var(--color-dark-text); padding: 24px; border-radius: 8px; max-width: 560px; }
        .try-card h2 { font-size: 20px; color: var(--color-dark-text); }
        .try-card p { color: var(--color-dark-muted); margin: 6px 0 16px; }
        .demo-accounts { margin-top: 16px; background: var(--color-forest); color: var(--color-dark-text); padding: 24px; border-radius: 8px; max-width: 560px; }
        .demo-accounts ul { list-style: none; padding: 0; margin: 12px 0 0; }
        .demo-accounts li { border-top: 1px solid #355246; padding: 4px 0; }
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
