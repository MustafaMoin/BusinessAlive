import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { SiteFooter, Wordmark } from './Brand'

export default function Layout() {
  const { user, logout, canOperate } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)

  useEffect(() => setMenuOpen(false), [location.pathname])

  const navItems = [
    { to: '/app/overview', label: 'Continuity studio', show: true },
    { to: '/app/integrations', label: 'Integrations', show: true },
    { to: '/app/requests', label: 'Request ledger', show: true },
    { to: '/app/incidents', label: 'Incidents', show: true },
    { to: '/app/audit', label: 'Audit trail', show: canOperate },
    { to: '/app/demo', label: 'Recovery lab', show: !!user?.demo && canOperate },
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
        <div style={{ position: 'relative' }} onKeyDown={(e) => { if (e.key === 'Escape' && menuOpen) closeMenu() }}>
          <button ref={menuButton} className="ws-chip" onClick={() => setMenuOpen(!menuOpen)}
                  aria-expanded={menuOpen} aria-controls="ws-menu">
            <span className="ws-name">{user?.workspace_name}</span>
            <span className="ws-initials" aria-hidden="true">{initials || '··'}</span>
            <span className="sr-only">Account menu</span>
          </button>
          {menuOpen && (
            <div id="ws-menu" className="modal" style={{ position: 'absolute', top: '100%', right: 0, marginTop: 8,
              minWidth: 240, padding: 8, zIndex: 100, border: '1px solid var(--color-border)' }}>
              <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--color-border)' }}>
                <div style={{ fontWeight: 500 }}>{user?.email}</div>
                <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>{user?.workspace_name} · {user?.role}</div>
              </div>
              <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'flex-start', color: 'var(--color-danger)' }}
                      onClick={async () => { await logout(); navigate('/login') }} autoFocus>
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="main" id="main" tabIndex={-1}>
        {user?.demo && (
          <div className="demo-strip" role="note">
            <strong>DEMO WORKSPACE</strong> · Synthetic data · Live backend
          </div>
        )}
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
