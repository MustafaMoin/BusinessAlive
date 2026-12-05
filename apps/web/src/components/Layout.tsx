import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { markSandboxEnded } from '../hooks/useSandboxEnded'
import { SiteFooter, Wordmark, usePageTitle } from './Brand'

function timeLeft(iso: string) {
  const ms = new Date(iso).getTime() - Date.now()
  if (ms <= 0) return 'expired'
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return h > 0 ? `${h} h ${m} min left` : `${m} min left`
}

const TITLES: Record<string, string> = {
  overview: 'Overview', requests: 'Requests', incidents: 'Outages', proof: 'Reports', demo: 'Recovery lab',
  integrations: 'Setup', audit: 'Audit log', settings: 'Settings',
}

export default function Layout() {
  const { user, logout, canOperate } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const section = location.pathname.split('/')[2] ?? 'overview'
  usePageTitle(TITLES[section] ?? 'Workspace')
  const [menuOpen, setMenuOpen] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const menuWrap = useRef<HTMLDivElement>(null)
  useEffect(() => {  // close the account menu on a click or tap outside it
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => { if (!menuWrap.current?.contains(e.target as Node)) setMenuOpen(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [menuOpen])

  useEffect(() => { setMenuOpen(false); setNavOpen(false) }, [location.pathname, location.search])
  // Live sandbox countdown; at zero the workspace is replaced by the 'sandbox ended' screen.
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!user?.sandbox || !user.expires_at) return
    const exp = new Date(user.expires_at).getTime()
    const id = window.setInterval(() => {
      if (Date.now() >= exp) markSandboxEnded()
      setTick((t) => t + 1)
    }, 30_000)
    return () => window.clearInterval(id)
  }, [user?.sandbox, user?.expires_at])

  const navItems = [
    { to: '/app/overview', label: 'Overview', show: true },
    { to: '/app/requests', label: 'Requests', show: true },
    { to: '/app/incidents', label: 'Outages', show: true },
    { to: '/app/proof', label: 'Reports', show: true },
    { to: '/app/demo', label: 'Recovery lab', show: !!user?.demo && canOperate },
    { to: '/app/integrations', label: 'Setup', show: true },
    { to: '/app/audit', label: 'Audit log', show: canOperate },
    { to: '/app/settings', label: 'Settings', show: true },
  ].filter((i) => i.show)

  const initials = (user?.workspace_name ?? '')
    .split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')

  const closeMenu = () => {
    setMenuOpen(false)
    menuButton.current?.focus()
  }

  return (
    <div className="layout">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="topbar">
        <Wordmark to="/app/overview" />
        <nav className="topnav" aria-label="Workspace">
          {navItems.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => `topnav-link${isActive ? ' active' : ''}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <span className="topbar-spacer" />
        <button className="menu-toggle" aria-expanded={navOpen} aria-controls="mobile-nav" onClick={() => setNavOpen(!navOpen)}
                onKeyDown={(e) => { if (e.key === 'Escape') setNavOpen(false) }}>
          <span aria-hidden="true">{navOpen ? '✕' : '☰'}</span> Menu
        </button>
        <div ref={menuWrap} style={{ position: 'relative' }} onKeyDown={(e) => { if (e.key === 'Escape' && menuOpen) closeMenu() }}>
          <button ref={menuButton} className="ws-chip" onClick={() => setMenuOpen(!menuOpen)}
                  aria-expanded={menuOpen} aria-controls="ws-menu">
            <span className="ws-name">{user?.workspace_name}</span>
            <span className="ws-initials" aria-hidden="true">{initials || '··'}</span>
            <span className="sr-only">Account menu</span>
          </button>
          {menuOpen && (
            <div id="ws-menu" className="modal" style={{ position: 'absolute', top: '100%', right: 0, marginTop: 8,
              minWidth: 250, padding: 8, zIndex: 100, border: '1px solid var(--color-border)' }}>
              <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--color-border)' }}>
                <div style={{ fontWeight: 500, wordBreak: 'break-all' }}>{user?.sandbox ? 'Sandbox owner' : user?.email}</div>
                <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>{user?.workspace_name} · {user?.role}</div>
              </div>
              {!user?.sandbox && (
                <Link className="btn btn-ghost" style={{ width: '100%', justifyContent: 'flex-start' }} to="/app/settings">
                  Account and team
                </Link>
              )}
              <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'flex-start', color: 'var(--color-danger)' }}
                      onClick={async () => { await logout(); navigate('/login') }} autoFocus>
                {user?.sandbox ? 'Leave sandbox (cannot be reopened)' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </header>
      {navOpen && (
        <nav id="mobile-nav" className="mobile-nav" aria-label="Workspace menu">
          {navItems.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => (isActive ? 'active' : '')}
                     onClick={() => setNavOpen(false)}>{item.label}</NavLink>
          ))}
        </nav>
      )}
      <main className="main" id="main" tabIndex={-1}>
        {user?.sandbox && user.expires_at ? (
          <div className="sandbox-strip" role="note">
            <span><strong>YOUR PRIVATE SANDBOX</strong> · sample data · real system · {timeLeft(user.expires_at)}</span>
            <Link to="/app/demo">Open the guided Recovery Lab →</Link>
          </div>
        ) : user?.demo ? (
          <div className="demo-strip" role="note">
            <strong>DEMO WORKSPACE</strong> · Sample data · real system
          </div>
        ) : null}
        <div className="container main-content">
          <Outlet />
        </div>
      </main>
      <SiteFooter />
      <style>{`
        .demo-strip { padding: 10px var(--gutter-desktop); background: var(--color-inspector);
          border-bottom: 1px solid var(--color-border); font-size: 12px; }
        @media (max-width: 900px) { .demo-strip { padding: 10px var(--gutter-mobile); } }
      `}</style>
    </div>
  )
}
