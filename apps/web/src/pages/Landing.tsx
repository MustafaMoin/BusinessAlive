import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { api, API_BASE } from '../api/client'
import { PublicHeader, SiteFooter, usePageTitle } from '../components/Brand'
import SignalTopology from '../components/SignalTopology'

const STEPS = [
  ['Customers keep booking', 'The moment your booking system stops answering, your website shows a simple request form. Every request is saved before the customer sees “received”.'],
  ['You see who is waiting', 'You get an alert, and the outage inbox lists every customer with their service, date and a call-back link, on your phone or desktop.'],
  ['Each request goes through once', 'When your system is back, BusinessAlive sends every saved request to it automatically. Retries never create a second booking.'],
]

const FEATURES = [
  ['Saved before we reply', 'A request only counts as received after it is stored. If saving fails, the customer is told to try again.'],
  ['No double bookings', 'Every request keeps one ID from start to finish, so a retry after a lost reply is recognised, not repeated.'],
  ['Honest with customers', 'Customers get a status link that says “saved, not yet confirmed” until your team confirms it.'],
  ['Outage inbox', 'Who is waiting, for what and when, with a call-back link. Built for a phone in the middle of a busy day.'],
  ['One line on your site', 'A small script shows a “leave your request” bar only while your booking system is down.'],
  ['Signed outage reports', 'Every outage ends with a report of what was saved and delivered, digitally signed so anyone can check it.'],
  ['Connects to your system', 'Requests are delivered to your booking system as signed webhooks with a stable idempotency key.'],
  ['Team and roles', 'Invite staff as owner, operator or viewer. Viewers never see customer details.'],
  ['Tamper-evident audit log', 'Every action and every outage is recorded in a log that cannot be edited afterwards.'],
]

const AUDIENCES = [
  ['Clinics and studios', 'Physio, dental, beauty and wellness practices where a missed booking is a missed appointment.'],
  ['Salons, gyms and classes', 'Busy booking pages where a one-hour outage at peak time means dozens of lost requests.'],
  ['Agencies and developers', 'Teams that build booking sites for clients and want a safety net they can prove works.'],
]

const FAILURES = [
  ['Your system goes offline', 'Requests keep being saved; nothing is sent to a system that is down.'],
  ['A reply gets lost', 'Your system saved the booking but its answer never arrived. The retry still creates one booking.'],
  ['Your system is slow', 'The answer arrives too late. Same result: one booking.'],
  ['Delivery stops halfway', 'Another attempt finishes the job without sending anything twice.'],
  ['Your system refuses one', 'The request waits for a person to review it, unchanged.'],
  ['A rush of customers', 'Many requests arrive during the outage and all go through, in order, when it is back.'],
]

const FAQ = [
  ['What booking systems does it work with?',
    'Any system that can receive a webhook: your own booking backend, a developer-built site, or an automation tool. Each request arrives as a signed HTTPS POST with an idempotency key. Ready-made connectors for popular booking platforms are on the roadmap; until then, “Not connected” workspaces still save every request for you to handle from the inbox.'],
  ['Does BusinessAlive confirm bookings?',
    'No. It saves the request and passes it on. The customer is told clearly that the request is received, not confirmed, and your team confirms it as usual.'],
  ['What do my customers see?',
    'A short form with your business name and services, then a status link that shows “saved”, “being passed on” or “passed to the business”. No account is needed.'],
  ['What if BusinessAlive itself has a problem?',
    'The customer is never told a request is saved unless it is. If storage fails, the form says so and asks them to try again; nothing is pretended.'],
  ['Where is customer data kept?',
    'In BusinessAlive’s own database, separate from your booking system, encrypted in transit. Reports and the public verify page never contain customer details. See Security and Privacy.'],
  ['How much does it cost?',
    'Free during the public beta. Planned paid plans are on the pricing page; nobody is charged without choosing a plan.'],
]

const SNIPPET = `<script src="${window.location.origin}/embed.js"
  data-slug="your-business" data-api="${API_BASE}" async></script>`

export default function Landing() {
  usePageTitle('')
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
      <main id="main" className="mk-main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">Outage backup for online booking</p>
            <h1 id="hero-title" className="editorial-title">
              Your booking system went down. <em>Your bookings didn’t.</em>
            </h1>
            <p className="lede">
              When your booking page fails, BusinessAlive keeps a simple request form open, saves every customer
              request, shows you who is waiting, and passes each one to your system exactly once when it is back.
            </p>
            <div className="hero-actions">
              <Link to="/signup" className="btn btn-ink">Start free</Link>
              <button className="btn btn-outline" onClick={startSandbox} disabled={starting} aria-describedby="sandbox-note">
                {starting ? 'Preparing your sandbox…' : 'Break it yourself'}
              </button>
            </div>
            <p id="sandbox-note" className="text-sm hero-note">
              Free during the beta, no card. Or try a private 24-hour sandbox with a demo booking system, no sign-up.
            </p>
            {error && <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
          </div>
          <SignalTopology health={null} />
        </section>

        <section className="mk-section" aria-labelledby="how-title">
          <div className="mk-section-head">
            <p className="eyebrow">How it works</p>
            <h2 id="how-title">What happens during an outage.</h2>
          </div>
          <ol className="steps3">
            {STEPS.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}
          </ol>
        </section>

        <section className="mk-section" aria-labelledby="who-title">
          <div className="mk-section-head">
            <p className="eyebrow">Who it is for</p>
            <h2 id="who-title">For businesses that live on bookings.</h2>
          </div>
          <div className="who-grid">
            {AUDIENCES.map(([t, d]) => <div className="who-card" key={t}><h3>{t}</h3><p>{d}</p></div>)}
          </div>
        </section>

        <section className="mk-section" aria-labelledby="feat-title">
          <div className="mk-section-head">
            <p className="eyebrow">Features</p>
            <h2 id="feat-title">Everything you need when things break.</h2>
          </div>
          <ul className="feature-grid">
            {FEATURES.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}
          </ul>
        </section>

        <section className="band panel-dark mk-section" aria-labelledby="proof-title">
          <div className="band-copy">
            <p className="kicker">Signed outage reports</p>
            <h2 id="proof-title" className="verdict">The proof, <em>not the promise.</em></h2>
            <p>
              After every outage BusinessAlive measures what happened from its own records, seals its audit log and
              digitally signs the report. Share the link with your team, a client or an insurer. Change one number
              and the check fails.
            </p>
            <Link to="/verify" className="btn btn-primary" style={{ marginTop: 16 }}>Check a report</Link>
          </div>
          <ul className="checks band-checks" aria-label="What every report checks">
            {['No request was changed after it was saved', 'Nothing left waiting: every request delivered or reviewed',
              'No booking was created twice', 'Every delivered request matches what the customer sent',
              'The audit log is intact from start to end'].map((c) => (
              <li key={c} className="check-pass"><span className="check-mark" aria-hidden="true">✓</span><span>{c}</span><span /></li>
            ))}
          </ul>
        </section>

        <section className="mk-section" aria-labelledby="break-title">
          <div className="mk-section-head">
            <p className="eyebrow">See it for yourself</p>
            <h2 id="break-title">Break it on purpose.</h2>
            <p className="lede">Open a private sandbox with its own demo booking system and trigger real failures. Nothing is animated or simulated.</p>
          </div>
          <ol className="chaos-grid">
            {FAILURES.map(([t, d], i) => (
              <li key={t}>
                <span className="kicker">{String(i + 1).padStart(2, '0')}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
          <button className="btn btn-ink" style={{ marginTop: 24 }} onClick={startSandbox} disabled={starting}>
            {starting ? 'Preparing your sandbox…' : 'Open a free sandbox'}
          </button>
        </section>

        <section className="embed grid-2 mk-section" aria-labelledby="embed-title">
          <div>
            <p className="eyebrow">Five-minute setup</p>
            <h2 id="embed-title">One line on your booking page.</h2>
            <p className="lede" style={{ marginTop: 12 }}>
              While your booking system is down, visitors see a clear note and a link to your request form. While it is
              up, the snippet stays invisible.
            </p>
            <a href="/embed-demo.html" className="btn btn-outline" style={{ marginTop: 16 }}>See it on a sample shop</a>
          </div>
          <pre className="snippet" tabIndex={0} aria-label="Embed snippet">{SNIPPET}</pre>
        </section>

        <section className="mk-section" aria-labelledby="faq-title">
          <div className="mk-section-head">
            <p className="eyebrow">Questions</p>
            <h2 id="faq-title">Straight answers.</h2>
          </div>
          <div className="faq">
            {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </section>

        <section className="cta-band panel-dark" aria-labelledby="cta-title">
          <div>
            <h2 id="cta-title">Be ready before the next outage.</h2>
            <p>Set up in minutes. Free during the public beta.</p>
          </div>
          <div className="hero-actions">
            <Link to="/signup" className="btn btn-primary">Start free</Link>
            <Link to="/pricing" className="btn btn-ghost" style={{ color: 'var(--color-dark-text)' }}>See pricing</Link>
          </div>
        </section>
      </main>
      <SiteFooter />

      <style>{`
        .landing { min-height: 100vh; display: flex; flex-direction: column; }
        .hero { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); gap: 48px; align-items: center; }
        .hero-copy .eyebrow { margin-bottom: 24px; }
        .hero-copy .lede { margin: 28px 0 28px; }
        .hero-actions { display: flex; gap: 8px; flex-wrap: wrap; }
        .hero-note { margin-top: 12px; }
        .band { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 48px; padding: 48px; }
        .band-copy p { margin-top: 18px; }
        .band-checks li { border-color: #355246; color: var(--color-dark-text); }
        .chaos-grid { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(3, 1fr);
          border-top: 1px solid var(--color-ink); }
        .chaos-grid li { padding: 24px 24px 28px 0; border-bottom: 1px solid var(--color-border); }
        .chaos-grid h3 { font-size: 19px; margin: 8px 0 8px; }
        .chaos-grid p { font-size: 14px; }
        .embed { align-items: center; }
        .embed h2 { font-size: clamp(30px, 4vw, 46px); letter-spacing: -0.04em; margin-top: 10px; }
        @media (max-width: 1024px) {
          .hero, .band { grid-template-columns: 1fr; }
          .chaos-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 768px) {
          .chaos-grid { grid-template-columns: 1fr; }
          .band { padding: 28px 20px; }
        }
      `}</style>
    </div>
  )
}
