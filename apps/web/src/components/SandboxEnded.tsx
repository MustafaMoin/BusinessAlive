import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { clearSandboxEnded } from '../hooks/useSandboxEnded'
import { PublicHeader, SiteFooter } from './Brand'

/** Shown instead of the workspace once a judge sandbox has expired (API: 410 SANDBOX_EXPIRED). */
export default function SandboxEnded() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const restart = async () => {
    setBusy(true)
    setError('')
    try {
      const s = await api.startSandbox()
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      qc.setQueryData(['session'], s)
      clearSandboxEnded()
      navigate('/app/demo')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="verify-page" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" style={{ flex: 1, maxWidth: 720, width: '100%', margin: '0 auto', padding: '64px var(--gutter-mobile, 20px)' }}>
        <p className="eyebrow">Sandbox ended</p>
        <h1 style={{ margin: '8px 0 16px' }}>This sandbox has <em>expired.</em></h1>
        <p className="lede">
          Sandboxes last 24 hours and then stop taking requests and relaying them. Its synthetic data is no longer shown.
          Any signed proof report you made can still be checked on the verify page.
        </p>
        {error && <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>{error}</div>}
        <div className="ph-actions" style={{ marginTop: 24 }}>
          <button className="btn btn-ink" onClick={restart} disabled={busy}>{busy ? 'Preparing…' : 'Start a new sandbox'}</button>
          <Link className="btn btn-outline" to="/verify">Verify a report</Link>
          <Link className="btn btn-ghost" to="/">Home</Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
