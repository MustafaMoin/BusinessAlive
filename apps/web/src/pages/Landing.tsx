import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api, API_BASE } from '../api/client'
import { PublicHeader, SiteFooter } from '../components/Brand'
import SignalTopology from '../components/SignalTopology'

const MECHANISMS = [
  { n: '01', title: 'Capture first.', body: 'Independent intake stores each request before anything is sent to the primary system.' },
  { n: '02', title: 'Recover safely.', body: 'Each request keeps one stable ID, so retries after an outage cannot create duplicates on compatible systems.' },
  { n: '03', title: 'Prove it.', body: 'Every outage ends with a signed report built from your own data that anyone can verify.' },
]

const PROOF_CHECKS = [
  'Every saved request is unchanged since intake (content hash recomputed)',
  'Nothing left waiting: all requests delivered or explicitly reviewed',
  'The primary holds at most one record per request ID',
  'Every delivered request exists in the primary with the same content hash',
  'The tamper-evident audit chain verifies end to end',
]

const CHAOS = [
  ['Primary goes dark', 'Health checks fail three times; an incident opens; requests keep being saved.'],
  ['Reply lost after save', 'The primary stores the request but the answer never arrives. The retry must not duplicate it.'],
  ['Primary too slow', 'The answer arrives after the 8 s timeout. Same ID on retry, still one record.'],
  ['Worker dies mid-delivery', 'The lease expires, another attempt takes over, and the stale worker cannot overwrite it.'],
  ['Business says no', 'A 409 sends the request to a person for review, with the original kept intact.'],
  ['Rush of customers', 'Ten bookings land during the outage and replay in order when the primary is back.'],
]

// Real script and API addresses of this deployment; only the business slug is a placeholder.
const SNIPPET = `<script src="${window.location.origin}/embed.js"
  data-slug="your-business" data-api="${API_BASE}" async></script>`

export default function Landing() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')

  const startSandbox = async () => {
    setStarting(true)
    setError('')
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
    <div className="landing">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="landing-main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">Independent continuity infrastructure</p>
            <h1 id="hero-title" className="editorial-title">
              When systems stop, <em>business shouldn't.</em>
            </h1>
            <p className="lede">
              When a booking system fails, BusinessAlive keeps taking customer requests, passes each one on exactly
              once when the system is back, and hands you a signed report of what was saved, delivered or is still waiting. It does not
              confirm bookings, take payments, or promise uptime.
            </p>
            <div className="hero-actions">
              <button className="btn btn-ink" onClick={startSandbox} disabled={starting} aria-describedby="sandbox-note">
                {starting ? 'Preparing your sandbox…' : 'Break it yourself ↗'}
              </button>
              <Link to="/verify" className="btn btn-outline">Verify a proof report</Link>
              <Link to="/docs#adapter" className="btn btn-ghost">Integration guide</Link>
            </div>
            <p id="sandbox-note" className="text-sm hero-note">
              Free private sandbox, no sign-up: your own workspace and demo primary system for 24 hours.
            </p>
            {error && <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
          </div>
          <SignalTopology health={null} />
        </section>

        <section className="mechanisms" aria-label="How it works">
          {MECHANISMS.map((m) => (
            <article key={m.n} className="mechanism">
              <p className="eyebrow">{m.n} / Mechanism</p>
              <h2>{m.title}</h2>
              <p>{m.body}</p>
            </article>
          ))}
        </section>

        <section className="band panel-dark" aria-labelledby="proof-title">
          <div className="band-copy">
            <p className="kicker">Continuity Proof Engine</p>
            <h2 id="proof-title" className="verdict">The proof, <em>not the promise.</em></h2>
            <p>
              After every outage BusinessAlive measures what happened from its own store and the primary's records,
              seals the audit history in a hash chain, and signs the report with Ed25519. Change one number and
              verification fails. Anyone can check a report, with or without an account.
            </p>
            <Link to="/verify" className="btn btn-primary" style={{ marginTop: 16 }}>Check a report</Link>
          </div>
          <ul className="checks band-checks" aria-label="What every report checks">
            {PROOF_CHECKS.map((c) => (
              <li key={c} className="check-pass"><span className="check-mark" aria-hidden="true">✓</span><span>{c}</span><span /></li>
            ))}
          </ul>
        </section>

        <section className="chaos" aria-labelledby="chaos-title">
          <div className="section-head">
            <p className="eyebrow">Recovery Lab</p>
            <h2 id="chaos-title">Break it on purpose.</h2>
            <p className="lede">Six real failure modes against a real, isolated primary system. Nothing is animated or faked.</p>
          </div>
          <ol className="chaos-grid">
            {CHAOS.map(([t, d], i) => (
              <li key={t}>
                <span className="kicker">{String(i + 1).padStart(2, '0')}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="embed grid-2" aria-labelledby="embed-title">
          <div>
            <p className="eyebrow">Five-minute setup</p>
            <h2 id="embed-title">One line on your booking page.</h2>
            <p className="lede" style={{ marginTop: 12 }}>
              The snippet checks BusinessAlive's view of your booking system. While it is down, visitors see a clear
              note and a link to your continuity form. While it is up, the snippet stays invisible.
            </p>
            <a href="/embed-demo.html" className="btn btn-outline" style={{ marginTop: 16 }}>See it on a sample shop</a>
          </div>
          <pre className="snippet" tabIndex={0} aria-label="Embed snippet">{SNIPPET}</pre>
        </section>

        <section className="scope" aria-labelledby="scope-title">
          <h2 id="scope-title">Honest scope</h2>
          <ul>
            <li>Works with systems that expose a duplicate-safe adapter (see the documentation).</li>
            <li>If BusinessAlive itself cannot save a request, the customer is told so. Nothing is pretended.</li>
            <li>Impact figures are estimates from your own average value, labelled as such.</li>
            <li>This deployment is a hackathon build with synthetic data, not an SLA-backed service.</li>
          </ul>
        </section>
      </main>
      <SiteFooter />

      <style>{`
        .landing { min-height: 100vh; display: flex; flex-direction: column; }
        .landing-main { flex: 1; max-width: var(--max-width); width: 100%; margin: 0 auto; padding: 40px var(--gutter-desktop) 64px; }
        .hero { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); gap: 48px; align-items: center; }
        .hero-copy .eyebrow { margin-bottom: 24px; }
        .hero-copy .lede { margin: 28px 0 28px; }
        .hero-actions { display: flex; gap: 8px; flex-wrap: wrap; }
        .hero-note { margin-top: 12px; }
        .mechanisms { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; margin-top: 48px; }
        .mechanism { border-top: 1px solid var(--color-ink); padding-top: 28px; }
        .mechanism h2 { font-size: 26px; margin: 8px 0 14px; }
        .band { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 48px; margin-top: 72px; padding: 48px; }
        .band-copy p { margin-top: 18px; }
        .band-checks li { border-color: #355246; color: var(--color-dark-text); }
        .section-head { max-width: 760px; margin: 80px 0 28px; }
        .section-head h2, .embed h2 { font-size: clamp(30px, 4vw, 46px); letter-spacing: -0.04em; margin-top: 10px; }
        .chaos-grid { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(3, 1fr);
          border-top: 1px solid var(--color-ink); }
        .chaos-grid li { padding: 24px 24px 28px 0; border-bottom: 1px solid var(--color-border); }
        .chaos-grid h3 { font-size: 19px; margin: 8px 0 8px; }
        .chaos-grid p { font-size: 14px; }
        .embed { margin-top: 80px; align-items: center; }
        .scope { margin-top: 72px; border-top: 1px solid var(--color-border); padding-top: 24px; }
        .scope h2 { font-size: 20px; margin-bottom: 12px; }
        .scope ul { padding-left: 18px; color: var(--color-muted); display: grid; gap: 6px; }
        @media (max-width: 1024px) {
          .hero, .band { grid-template-columns: 1fr; }
          .chaos-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 768px) {
          .landing-main { padding: 24px var(--gutter-mobile) 48px; }
          .mechanisms, .chaos-grid { grid-template-columns: 1fr; }
          .band { padding: 28px 20px; margin-top: 48px; }
          .section-head { margin-top: 56px; }
          .embed { margin-top: 56px; }
        }
      `}</style>
    </div>
  )
}
