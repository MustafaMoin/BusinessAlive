import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api } from '../api/client'

const PERMISSIONS: Record<string, string[]> = {
  owner: ['View health, requests and incidents', 'See customer details', 'Retry and review requests',
    'Enable or disable the integration', 'Use the Recovery Lab (demo)', 'Read the audit log', 'Export incident reports'],
  operator: ['View health, requests and incidents', 'See customer details', 'Retry and review requests',
    'Use the Recovery Lab (demo)', 'Read the audit log', 'Export incident reports'],
  viewer: ['View health, requests and incidents (customer details hidden)'],
}

// Read-only readout of the policy the worker runs with (docs/04-continuity-protocol.md). Not editable in P0.
const POLICY = [
  ['Health check', 'Every 10 s, 3 s timeout'],
  ['Mark offline', 'After 3 failed checks in a row'],
  ['Start recovery', 'After 3 successful checks in a row'],
  ['Delivery retries', '2, 4, 8, 16, 32 s, then every 60 s (with jitter), up to 8 attempts'],
  ['Delivery lease', '30 s; an 8 s timeout per call'],
  ['Receipt validity', '30 days'],
]

export default function Settings() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const integration = useQuery({
    queryKey: ['integration', user?.workspace_id],
    queryFn: () => api.getIntegration(user!.workspace_id),
    enabled: !!user,
  })

  return (
    <div className="settings">
      <div className="page-header">
        <p className="eyebrow">Settings</p>
        <h1 className="page-title">Workspace and account</h1>
        <p className="page-description">Read-only in this release. Team management and policy editing are planned later.</p>
      </div>

      <div className="settings-grid">
        <section aria-labelledby="ws-title">
          <div className="ruled-head"><h2 id="ws-title">Workspace</h2></div>
          <dl className="kv">
            <div><dt>Name</dt><dd>{user?.workspace_name}</dd></div>
            <div><dt>Public form</dt><dd><code>/b/{user?.workspace_slug}</code></dd></div>
            <div><dt>Type</dt><dd>{user?.demo ? 'Demo (synthetic data, fault controls enabled)' : 'Standard'}</dd></div>
            <div><dt>Integration</dt><dd>
              {integration.isLoading ? '…' : integration.isError ? 'Could not load'
                : `${integration.data?.name}: ${integration.data?.enabled ? 'enabled' : 'disabled'}, ${integration.data?.health}`}
            </dd></div>
          </dl>
        </section>

        <section aria-labelledby="acct-title">
          <div className="ruled-head"><h2 id="acct-title">Your account</h2></div>
          <dl className="kv">
            <div><dt>Email</dt><dd>{user?.email}</dd></div>
            <div><dt>Role</dt><dd style={{ textTransform: 'capitalize' }}>{user?.role}</dd></div>
            <div><dt>Session</dt><dd>HttpOnly cookie, expires after 8 hours</dd></div>
          </dl>
          <h3 className="eyebrow" style={{ margin: '20px 0 8px' }}>What your role can do</h3>
          <ul className="perm-list">
            {(PERMISSIONS[user?.role ?? 'viewer'] ?? []).map((p) => <li key={p}>{p}</li>)}
          </ul>
          <button className="btn btn-outline" style={{ marginTop: 20 }}
                  onClick={async () => { await logout(); navigate('/login') }}>
            Sign out
          </button>
        </section>

        <section aria-labelledby="policy-title" style={{ gridColumn: '1 / -1' }}>
          <div className="ruled-head"><h2 id="policy-title">Continuity policy</h2><span className="eyebrow">Read-only</span></div>
          <dl className="kv">
            {POLICY.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </section>
      </div>

      <style>{`
        .settings-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; }
        @media (max-width: 768px) { .settings-grid { grid-template-columns: 1fr; } }
        .kv { margin: 0; }
        .kv > div { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--color-border); flex-wrap: wrap; }
        .kv dt { color: var(--color-muted); font-size: 14px; }
        .kv dd { margin: 0; font-weight: 500; text-align: right; }
        .kv code { font-family: var(--font-mono); }
        .perm-list { padding-left: 18px; display: grid; gap: 4px; color: var(--color-muted); }
      `}</style>
    </div>
  )
}
