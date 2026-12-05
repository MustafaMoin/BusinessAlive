import { Link } from 'react-router-dom'
import { PublicHeader, SiteFooter, usePageTitle } from '../components/Brand'

export default function NotFound() {
  usePageTitle('Page not found')
  return (
    <div className="landing">
      <a href="#main" className="skip-link">Skip to content</a>
      <PublicHeader />
      <main id="main" className="notfound">
        <div>
          <p className="code">404</p>
          <h1 style={{ fontSize: 'clamp(32px, 5vw, 52px)', margin: '8px 0 12px' }}>This page does not exist.</h1>
          <p className="lede" style={{ margin: '0 auto 24px' }}>The link may be old or mistyped.</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/" className="btn btn-ink">Go to the home page</Link>
            <Link to="/app/overview" className="btn btn-outline">Open your workspace</Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
