import { formatDateTime } from '../lib/describe'
import { useState } from 'react'
import type { ProofOut, ProofVerify } from '../api/client'

const fmtDur = (s: unknown) => {
  if (typeof s !== 'number') return '—'
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`
  const m = Math.floor(s / 60)
  return `${m}m ${Math.round(s % 60)}s`
}
const fmtTime = (iso: unknown) => (typeof iso === 'string' ? formatDateTime(iso) : '—')
const money = (cents: number | null, cur: string) =>
  cents === null ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(cents / 100)

const VERDICT: Record<string, [string, string]> = {
  verified: ['Continuity', 'verified.'],
  partially_verified: ['Partly', 'verified.'],
  issues_found: ['Issues', 'found.'],
}

/** untrusted: the report came from a link or file, so its own verdict is shown only after the server confirms
 * the signature and the record. Otherwise the headline says it is not verified. */
export default function ProofView({ proof, verification, untrusted = false }:
  { proof: ProofOut; verification?: ProofVerify | null; untrusted?: boolean }) {
  const r = proof.report
  const authentic = !!verification && verification.signature_valid && verification.report_on_record
  const [a, b] = untrusted && !authentic ? ['Not', 'verified.'] : VERDICT[r.verdict] ?? ['Report', '']
  const [copied, setCopied] = useState('')
  const copyLink = async () => {
    const link = `${window.location.origin}${proof.share_path}`
    try {
      await navigator.clipboard.writeText(link)
      setCopied('Link copied')
    } catch {
      setCopied(`Copy failed. Link: ${link}`)
    }
  }
  const dup = r.primary.duplicate_records
  const stats: [string, string | number][] = [
    ['Requests saved', r.requests.accepted],
    ['Delivered to primary', r.requests.delivered],
    ['Missing', r.requests.unaccounted],
    ['Duplicate records', dup ?? '—'],
    ['Reviewed, not delivered', r.requests.reviewed_not_delivered],
    ['Still waiting', r.requests.still_pending + r.requests.needs_review],
  ]
  const timing: [string, string][] = [
    ['Outage observed', fmtDur(r.recovery.outage_observed_seconds)],
    ['Detection after first failed check', fmtDur(r.recovery.detection_seconds)],
    ['Backlog drained in', fmtDur(r.recovery.drain_seconds)],
    ['Median request wait', fmtDur(r.recovery.p50_request_lag_seconds)],
    ['Longest request wait', fmtDur(r.recovery.max_request_lag_seconds)],
  ]

  const download = () => {
    const blob = new Blob([JSON.stringify({ report: r, signature: proof.signature, public_key: proof.public_key }, null, 2)],
      { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const el = document.createElement('a')
    el.href = url
    el.download = `businessalive-proof-${r.report_id.slice(0, 8)}.json`
    el.click()
    URL.revokeObjectURL(url)
  }

  return (
    <article className="proof" aria-labelledby={`verdict-${r.report_id}`}>
      <section className="panel-dark proof-head">
        <div className="proof-meta">
          <span className="kicker">BusinessAlive / Resilience report · {r.workspace.name}</span>
          <span className="kicker">{r.scope.type === 'incident' ? 'Incident' : 'Time window'} · {fmtTime(r.scope.from)} → {fmtTime(r.scope.to)}</span>
        </div>
        <h2 id={`verdict-${r.report_id}`} className="verdict">{a} <em>{b}</em></h2>
        {verification && (
          <p role="status" className={`proof-verify ${authentic ? 'ok' : 'bad'}`}>
            {authentic ? '✓ ' : '✕ '}{verification.message}
          </p>
        )}
        {untrusted && !verification && (
          <p role="status" className="proof-verify bad">✕ This report could not be checked against the server, so its contents are unconfirmed.</p>
        )}
        {untrusted && !authentic && (
          <p className="text-sm" style={{ marginTop: 8, color: 'var(--color-dark-muted, #b8c4bb)' }}>
            The figures below are what the report claims. Do not rely on them.
          </p>
        )}
        <dl className="stat-grid" style={{ marginTop: 28 }}>
          {stats.map(([l, n]) => (
            <div className="stat" key={l} style={{ display: 'flex', flexDirection: 'column-reverse' }}>
              <dt className="stat-l">{l}</dt><dd className="stat-n" style={{ margin: 0 }}>{n}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid-2" style={{ marginTop: 24 }}>
        <section className="panel" aria-labelledby={`checks-${r.report_id}`}>
          <h3 id={`checks-${r.report_id}`} className="proof-h">Checks</h3>
          <ul className="checks">
            {r.checks.map((c) => (
              <li key={c.id} className={c.result === 'pass' ? 'check-pass' : c.result === 'fail' ? 'check-fail' : 'check-na'}>
                <span className="check-mark" aria-hidden="true">{c.result === 'pass' ? '✓' : c.result === 'fail' ? '✕' : '–'}</span>
                <span>{c.label}</span>
                <span className={`pill ${c.result === 'pass' ? 'pill-good' : c.result === 'fail' ? 'pill-bad' : 'pill-quiet'}`}>
                  {c.result === 'not_verifiable' ? 'not verifiable' : c.result}
                </span>
              </li>
            ))}
          </ul>
          {r.primary.verified_by === 'not_available' && (
            <p className="text-sm" style={{ marginTop: 12 }}>
              This booking system cannot be looked up request by request, so those checks are marked not verifiable instead of assumed.
            </p>
          )}
        </section>

        <section className="panel" aria-labelledby={`timing-${r.report_id}`}>
          <h3 id={`timing-${r.report_id}`} className="proof-h">Recovery timing</h3>
          <dl className="kv">
            {timing.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="tabular">{v}</dd></div>)}
          </dl>
          <h3 className="proof-h" style={{ marginTop: 24 }}>Estimated value preserved</h3>
          <p className="stat-n" style={{ marginTop: 8 }}>{money(r.impact.estimated_value_preserved_cents, r.impact.currency)}</p>
          <p className="text-sm">{r.impact.average_request_value_cents === null
            ? 'Set an average request value in Settings to see an estimate.'
            : `${r.requests.accepted} saved requests × ${money(r.impact.average_request_value_cents, r.impact.currency)} (average set in workspace settings). Estimate only, not earned revenue.`}</p>
        </section>
      </div>

      <section className="panel-sage" style={{ marginTop: 24 }} aria-labelledby={`seal-${r.report_id}`}>
        <h3 id={`seal-${r.report_id}`} className="proof-h">Seal</h3>
        <dl className="kv">
          <div><dt>Audit log</dt><dd>{r.audit_chain.events} entries · {r.audit_chain.intact ? 'intact' : 'BROKEN'}</dd></div>
          <div><dt>{untrusted && !authentic ? 'Claims to be signed with' : 'Signed by'}</dt><dd>{untrusted && !authentic ? `key ${r.signing.key_id} (not confirmed)` : `BusinessAlive · key ${r.signing.key_id}`}</dd></div>
        </dl>
        <details className="tech-details">
          <summary>Technical details</summary>
          <dl className="kv">
            <div><dt>Chain head</dt><dd className="mono hash">{r.audit_chain.head_hash}</dd></div>
            <div><dt>Signature value</dt><dd className="mono hash">{proof.signature}</dd></div>
            <div><dt>Report ID</dt><dd className="mono hash">{r.report_id}</dd></div>
          </dl>
        </details>
        <div className="ph-actions no-print" style={{ marginTop: 16 }}>
          <button className="btn btn-ink" onClick={download}>Download signed JSON</button>
          <button className="btn btn-outline" onClick={() => window.print()}>Print or save as PDF</button>
          <button className="btn btn-outline" onClick={copyLink}>
            Copy verification link
          </button>
        </div>
        <p role="status" className="text-sm no-print" style={{ marginTop: 8, minHeight: 20, overflowWrap: 'anywhere' }}>{copied}</p>
      </section>

      <style>{`
        .proof-head { padding: 32px; }
        .proof-meta { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
        .proof-h { font-size: 17px; margin-bottom: 6px; }
        .proof-verify { margin-top: 16px; font-weight: 600; }
        .proof-verify.ok { color: var(--color-signal); }
        .proof-verify.bad { color: var(--color-dark-danger); }
        .kv { margin: 0; }
        .kv > div { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--color-border); }
        .kv dt { color: var(--color-muted); font-size: 14px; flex-shrink: 0; }
        .kv dd { margin: 0; text-align: right; font-weight: 500; min-width: 0; }
        .hash { word-break: break-all; font-size: 12px; }
        @media (max-width: 600px) { .proof-head { padding: 22px 18px; } .kv > div { flex-direction: column; gap: 2px; } .kv dd { text-align: left; } }
      `}</style>
    </article>
  )
}
