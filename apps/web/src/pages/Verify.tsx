import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, type ProofOut, type ProofVerify } from '../api/client'
import { PublicHeader, SiteFooter } from '../components/Brand'
import ProofView from '../components/ProofView'

/** Public verification. With an ID it loads the shared report and checks it; otherwise accepts a downloaded file. */
export default function Verify() {
  const { reportId } = useParams<{ reportId?: string }>()
  const [proof, setProof] = useState<ProofOut | null>(null)
  const [result, setResult] = useState<ProofVerify | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const check = async (p: ProofOut) => {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      setProof(p)
      setResult(await api.verifyProof(p.report, p.signature))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!reportId) return
    setBusy(true)
    api.publicProof(reportId).then(check).catch((e) => { setError((e as Error).message); setBusy(false) })
  }, [reportId])

  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      let j: any
      try { j = JSON.parse(await f.text()) } catch { throw new Error('This file is not a BusinessAlive signed report (it is not valid JSON).') }
      if (!j.report || !j.signature) throw new Error('This file is not a BusinessAlive signed report.')
      await check({ id: j.report.report_id, report: j.report, signature: j.signature, key_id: j.report.signing?.key_id,
                    public_key: j.public_key ?? '', share_path: `/verify/${j.report.report_id}` })
    } catch (e) {
      setError((e as Error).message || 'Could not read the file.')
    }
  }

  return (
    <div className="verify-page">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="verify-main">
        <header className="ph">
          <div>
            <p className="eyebrow">Independent verification</p>
            <h1>Is this report <em>genuine?</em></h1>
            <p className="lede">Checks that this report was signed by BusinessAlive and has not been changed. Reports never contain customer details.</p>
          </div>
        </header>

        {!reportId && (
          <section className="panel" aria-labelledby="upload-title" style={{ marginBottom: 24 }}>
            <h2 id="upload-title" style={{ fontSize: 18, marginBottom: 8 }}>Check a downloaded report</h2>
            <label className="label" htmlFor="proof-file">Signed report file (.json)</label>
            <input id="proof-file" type="file" accept="application/json,.json" className="input" onChange={(e) => onFile(e.target.files?.[0])} />
          </section>
        )}

        {busy && <div className="sk" style={{ height: 300 }} role="status" aria-label="Verifying" />}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {proof && !busy && <ProofView proof={proof} verification={result} untrusted />}
      </main>
      <SiteFooter />
      <style>{`
        .verify-page { min-height: 100vh; display: flex; flex-direction: column; }
        .verify-main { flex: 1; max-width: 1200px; width: 100%; margin: 0 auto; padding: 40px var(--gutter-desktop) 64px; }
        @media (max-width: 768px) { .verify-main { padding: 24px var(--gutter-mobile) 48px; } }
      `}</style>
    </div>
  )
}
