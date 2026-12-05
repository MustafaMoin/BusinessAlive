import { Link } from 'react-router-dom'
import { PublicHeader, SiteFooter, usePageTitle } from '../components/Brand'

const PLANS = [
  { name: 'Free', price: '$0', unit: '', tag: 'Available now', featured: true, cta: { to: '/signup', label: 'Start free' },
    items: ['1 business', 'Backup request form and status links', 'Outage inbox', 'Webhook delivery to your system',
      'Signed outage reports', 'Team: owner, operator, viewer', 'Everything during the public beta'] },
  { name: 'Starter', price: '$15', unit: '/ month', tag: 'Planned', items: ['Everything in Free', 'Email outage alerts',
      'Branded request form', 'Priority email support'] },
  { name: 'Pro', price: '$39', unit: '/ location / month', tag: 'Planned', items: ['Everything in Starter',
      'Ready-made booking-platform connectors', 'SMS alerts', 'Multiple locations'] },
  { name: 'Agency', price: '$129', unit: '/ month', tag: 'Planned', items: ['10 client businesses',
      'Client-branded reports', 'One login for all clients'] },
]

export default function Pricing() {
  usePageTitle('Pricing')
  return (
    <div className="landing">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="mk-main">
        <div className="mk-section-head">
          <p className="eyebrow">Pricing</p>
          <h1 className="editorial-title" style={{ fontSize: 'clamp(40px, 6vw, 72px)' }}>Free while we <em>build it with you.</em></h1>
          <p className="lede">
            BusinessAlive is in public beta. The Free plan includes everything that exists today. Paid plans below are
            planned and not yet for sale; nobody is charged without choosing one.
          </p>
        </div>
        <div className="plans">
          {PLANS.map((p) => (
            <section key={p.name} className={`plan${p.featured ? ' featured' : ''}`} aria-labelledby={`plan-${p.name}`}>
              <span className="plan-tag">{p.tag}</span>
              <h2 id={`plan-${p.name}`}>{p.name}</h2>
              <p className="price">{p.price} <small>{p.unit}</small></p>
              <ul>{p.items.map((i) => <li key={i}>{i}</li>)}</ul>
              {p.cta ? <Link to={p.cta.to} className="btn btn-ink">{p.cta.label}</Link>
                : <span className="btn btn-outline" aria-disabled="true" style={{ opacity: 0.7, cursor: 'default' }}>Coming soon</span>}
            </section>
          ))}
        </div>
        <section className="mk-section faq" aria-label="Pricing questions">
          <details><summary>Is the Free plan really free?</summary><p>Yes. There is no card on file and no trial clock. When paid plans launch you will be asked before anything changes.</p></details>
          <details><summary>Are saved requests ever dropped because of a limit?</summary><p>No. A request that reaches BusinessAlive is saved. Plans will differ in features, not in whether your customers are heard.</p></details>
          <details><summary>Do you take payments for my bookings?</summary><p>No. BusinessAlive saves and delivers booking requests. It does not take payments or deposits.</p></details>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
