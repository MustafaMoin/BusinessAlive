import { useEffect } from 'react'
import { Link, NavLink } from 'react-router-dom'

/** Original pulse mark (design/brand-mark.svg): ink disc, faint signal orbit, lime heartbeat. */
export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="brand-mark">
      <circle cx="32" cy="32" r="32" fill="#17221F" />
      <circle cx="32" cy="32" r="24" fill="none" stroke="#D6FA7D" strokeOpacity=".3" />
      <path d="M12 34h13l7-18 8 32 6-14h7" fill="none" stroke="#D6FA7D" strokeWidth="3.5"
            strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * Logotype: "business" set tight in the grotesk, "alive" in editorial italic, underlined by a lime
 * heartbeat that ends in a live dot. Text stays real text for screen readers and search.
 */
export function Logotype({ tone = 'light', size = 24 }: { tone?: 'light' | 'dark'; size?: number }) {
  return (
    <span className={`logotype logotype-${tone}`} style={{ fontSize: size }}>
      <span className="lt-business">business</span>
      <span className="lt-alive">
        alive
        <svg className="lt-pulse" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path d="M1 7h34l4-5 5 9 4-6 3 2h41" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="96" cy="7" r="2.6" />
        </svg>
      </span>
    </span>
  )
}

export function Wordmark({ to = '/', tone = 'light' }: { to?: string; tone?: 'light' | 'dark' }) {
  return (
    <Link to={to} className="wordmark" aria-label="BusinessAlive home">
      <BrandMark size={34} />
      <Logotype tone={tone} />
    </Link>
  )
}

/** Sets the document title for the current page ("Pricing · BusinessAlive"). */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · BusinessAlive` : 'BusinessAlive: keep taking bookings when your booking system is down'
    // Canonical URL for public pages always points at the apex host, without query or hash.
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (link) link.href = `https://businessalive.tech${window.location.pathname}`
  }, [title])
}

/** Header for public pages. */
export function PublicHeader() {
  const links = [
    { to: '/pricing', label: 'Pricing' },
    { to: '/docs', label: 'Docs' },
    { to: '/verify', label: 'Verify a report' },
    { to: '/login', label: 'Sign in' },
  ]
  return (
    <header className="topbar">
      <Wordmark />
      <nav className="topnav" aria-label="Main">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} className={({ isActive }) => `topnav-link${isActive ? ' active' : ''}`}>
            {l.label}
          </NavLink>
        ))}
      </nav>
      <span className="topbar-spacer" />
      <Link to="/signup" className="btn btn-ink topbar-cta">Start free</Link>
    </header>
  )
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-brand">
        <Logotype size={15} />
        <span>Keeps booking requests safe when your system is down.</span>
      </div>
      <nav className="site-footer-links" aria-label="Footer">
        <Link to="/pricing">Pricing</Link>
        <Link to="/docs">Docs</Link>
        <Link to="/verify">Verify a report</Link>
        <Link to="/security">Security</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
        <Link to="/contact">Contact</Link>
      </nav>
      <span className="site-footer-meta">© {new Date().getFullYear()} BusinessAlive · Public beta</span>
    </footer>
  )
}
