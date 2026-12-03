import { Link, NavLink } from 'react-router-dom'

/** Original pulse mark from design/brand-mark.svg. Decorative next to the visible wordmark. */
export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="32" fill="#17221F" />
      <circle cx="32" cy="32" r="24" fill="none" stroke="#D6FA7D" strokeOpacity=".3" />
      <path d="M12 34h13l7-18 8 32 6-14h7" fill="none" stroke="#D6FA7D" strokeWidth="3.5"
            strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Wordmark({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="wordmark" aria-label="BusinessAlive home">
      <BrandMark />
      <span>businessalive</span>
    </Link>
  )
}

/** Header for public pages (landing, docs, login). */
export function PublicHeader() {
  const links = [
    { to: '/', label: 'Landing', end: true },
    { to: '/docs', label: 'Documentation' },
    { to: '/login', label: 'Login' },
    { to: '/app/overview', label: 'Continuity studio' },
  ]
  return (
    <header className="topbar">
      <Wordmark />
      <nav className="topnav" aria-label="Main">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `topnav-link${isActive ? ' active' : ''}`}>
            {l.label}
          </NavLink>
        ))}
      </nav>
      <span className="topbar-spacer" />
    </header>
  )
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <span>BUSINESSALIVE / BUILT FOR CONTINUITY</span>
      <span>P0 demo · synthetic data · not an SLA-backed service</span>
    </footer>
  )
}
