import { Link } from 'react-router-dom'
import { PublicHeader, SiteFooter } from '../components/Brand'
import SignalTopology from '../components/SignalTopology'

const MECHANISMS = [
  { n: '01', title: 'Capture first.', body: 'Independent intake stores each request before anything is sent to the primary system.' },
  { n: '02', title: 'Recover safely.', body: 'Each request keeps one stable ID, so retries after an outage cannot create duplicates on compatible systems.' },
  { n: '03', title: 'Know what happened.', body: 'See delivery state and incident history. Nothing is shown as booked until the business confirms it.' },
]

export default function Landing() {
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
              BusinessAlive saves customer requests when a connected booking system fails, then passes them on when it
              comes back. It does not confirm bookings, take payments, or promise uptime.
            </p>
            <div className="hero-actions">
              <Link to="/login" className="btn btn-ink">Explore recovery lab ↗</Link>
              <Link to="/docs#adapter" className="btn btn-outline">Integration guide</Link>
            </div>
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

        <section className="scope" aria-labelledby="scope-title">
          <h2 id="scope-title">Honest scope</h2>
          <ul>
            <li>Works for the systems that expose a duplicate-safe adapter (see the documentation).</li>
            <li>If BusinessAlive itself cannot save a request, the customer is told so. Nothing is pretended.</li>
            <li>This deployment is a hackathon demo with synthetic data, not an SLA-backed service.</li>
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
        .mechanisms { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; margin-top: 40px; }
        .mechanism { border-top: 1px solid var(--color-ink); padding-top: 32px; }
        .mechanism h2 { font-size: 26px; margin: 8px 0 16px; }
        .scope { margin-top: 56px; border-top: 1px solid var(--color-border); padding-top: 24px; }
        .scope h2 { font-size: 20px; margin-bottom: 12px; }
        .scope ul { padding-left: 18px; color: var(--color-muted); display: grid; gap: 6px; }
        @media (max-width: 1024px) { .hero { grid-template-columns: 1fr; } }
        @media (max-width: 768px) {
          .landing-main { padding: 24px var(--gutter-mobile) 48px; }
          .mechanisms { grid-template-columns: 1fr; }
        }
      `}</style>
    </div>
  )
}
