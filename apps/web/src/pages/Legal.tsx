import { Link, useLocation } from 'react-router-dom'
import { PublicHeader, SiteFooter, usePageTitle } from '../components/Brand'

/** One place for the public contact address used across the site. */
export const CONTACT_EMAIL = 'hello@businessalive.tech'
const UPDATED = 'Last updated 5 December 2026 · Public beta'

function Privacy() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="updated">{UPDATED}</p>
      <p>This policy explains what BusinessAlive stores, why, and for how long. It is written in plain language for the public beta.</p>
      <h2>Who is responsible</h2>
      <p>Each business using BusinessAlive decides why it collects its customers’ requests and is responsible for them. BusinessAlive processes those requests on the business’s behalf. For BusinessAlive accounts (owners and staff), BusinessAlive is responsible.</p>
      <h2>What we store</h2>
      <ul>
        <li><strong>Customer requests:</strong> the details a customer types into a business’s request form (name, email, service, preferred date, note) and when it was received.</li>
        <li><strong>Account data:</strong> staff email addresses, a hashed password (Argon2), role and sign-in sessions.</li>
        <li><strong>Operational records:</strong> health checks, delivery attempts, outage records and an audit log of actions.</li>
      </ul>
      <p>We do not take payments, store card details, sell data or use it for advertising.</p>
      <h2>Why</h2>
      <p>To save a customer’s request while the business’s booking system is unavailable, deliver it to that system, show its status to the customer, and give the business a record of what happened.</p>
      <h2>Retention</h2>
      <p>Customer status links stop working after 30 days. Free sandboxes and their sample data stop working after 24 hours. Businesses can ask us to delete their workspace and its data at any time through <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      <h2>Service providers</h2>
      <table>
        <thead><tr><th>Provider</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td>Cloudflare</td><td>Website delivery, DNS and the scheduler</td></tr>
          <tr><td>Vercel</td><td>Runs the BusinessAlive API</td></tr>
          <tr><td>Supabase</td><td>Database hosting</td></tr>
          <tr><td>Resend (only if email alerts are enabled)</td><td>Sends outage alert emails to the business</td></tr>
        </tbody>
      </table>
      <h2>Your rights</h2>
      <p>Customers can ask the business they contacted to access, correct or delete their request. Account holders can contact us directly. Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  )
}

function Terms() {
  return (
    <>
      <h1>Terms of service</h1>
      <p className="updated">{UPDATED}</p>
      <h2>The service</h2>
      <p>BusinessAlive provides a backup request form, storage of customer requests, delivery of those requests to a system you connect, status links and outage reports. It does not confirm bookings, take payments, or guarantee the availability of your own systems.</p>
      <h2>Public beta</h2>
      <p>The service is offered free during the public beta, “as is”, without an uptime commitment. Features may change. We will tell account owners before any paid plan applies to them.</p>
      <h2>Your responsibilities</h2>
      <ul>
        <li>Tell your customers how you use the details they submit, and only collect what you need.</li>
        <li>Only connect systems and addresses you control.</li>
        <li>Keep your password and your webhook signing secret private.</li>
        <li>Do not use the service to send spam, attack other systems or store special-category data (for example health records).</li>
      </ul>
      <h2>Ending your account</h2>
      <p>You can stop using the service at any time and ask us to delete your workspace. We may suspend accounts that abuse the service.</p>
      <h2>Liability</h2>
      <p>To the extent the law allows, BusinessAlive is not liable for indirect or consequential losses, including lost bookings, during the beta.</p>
      <h2>Contact</h2>
      <p><a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
    </>
  )
}

function Security() {
  return (
    <>
      <h1>Security</h1>
      <p className="updated">{UPDATED}</p>
      <p>How BusinessAlive protects requests and accounts, and the limits we are honest about.</p>
      <h2>Requests</h2>
      <ul>
        <li>A request is acknowledged only after it is committed to the database. If saving fails, the customer is told to try again.</li>
        <li>Each request has a stable ID and a content hash; deliveries carry an idempotency key so retries never create duplicates on a compatible system.</li>
        <li>Webhooks are signed with HMAC-SHA256 (<code>BusinessAlive-Signature</code>); signing secrets are stored encrypted.</li>
        <li>Webhook addresses must be public HTTPS; private and internal networks are refused, and redirects are not followed.</li>
      </ul>
      <h2>Accounts</h2>
      <ul>
        <li>Passwords are hashed with Argon2. Sessions are HttpOnly, Secure cookies with CSRF protection on every change.</li>
        <li>Roles are enforced on the server. Viewers never receive customer details.</li>
        <li>Sign-in, sign-up and public forms are rate limited; request bodies are size limited.</li>
      </ul>
      <h2>Records</h2>
      <ul>
        <li>The audit log is a hash chain kept by the database. Edits, deletions and truncation are rejected.</li>
        <li>Outage reports are signed with Ed25519 and can be checked by anyone at <Link to="/verify">/verify</Link>. Reports never contain customer details.</li>
      </ul>
      <h2>Known limits (beta)</h2>
      <ul>
        <li>The hosted service checks connected systems about once a minute, so detection takes a few minutes.</li>
        <li>Rate limits are kept per server instance.</li>
        <li>There is no independent security audit or certification yet.</li>
      </ul>
      <h2>Report a problem</h2>
      <p>Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Please do not test against other people’s workspaces.</p>
    </>
  )
}

function Contact() {
  return (
    <>
      <h1>Contact</h1>
      <p className="updated">We usually answer within two working days.</p>
      <ul>
        <li><strong>Questions, setup help, deletion requests:</strong> <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></li>
        <li><strong>Developers:</strong> the <Link to="/docs">documentation</Link> covers the webhook format and signing.</li>
        <li><strong>Check a report:</strong> <Link to="/verify">verify a signed outage report</Link>.</li>
      </ul>
    </>
  )
}

const PAGES: Record<string, [string, () => JSX.Element]> = {
  '/privacy': ['Privacy policy', Privacy], '/terms': ['Terms of service', Terms],
  '/security': ['Security', Security], '/contact': ['Contact', Contact],
}

export default function Legal() {
  const { pathname } = useLocation()
  const [title, Body] = PAGES[pathname] ?? PAGES['/contact']
  usePageTitle(title)
  return (
    <div className="landing">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="mk-main"><article className="prose"><Body /></article></main>
      <SiteFooter />
    </div>
  )
}
