import { formatDateTime } from '../lib/describe'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../hooks/useAuth'
import { api, API_BASE } from '../api/client'

function EmbedCard({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false)
  const origin = window.location.origin
  const snippet = `<script src="${origin}/embed.js"\n  data-slug="${slug}" data-api="${API_BASE}"\n  data-intake="${origin}" async></script>`
  return (
    <section className="panel" style={{ marginTop: 24 }} aria-labelledby="embed-title">
      <h2 id="embed-title" style={{ fontSize: 20 }}>Protect your booking page</h2>
      <p className="text-sm" style={{ marginTop: 6 }}>
        Paste this before <code>&lt;/body&gt;</code> on your own site. While BusinessAlive sees your booking system as down,
        visitors get a clear notice and a link to your continuity form. Add <code>data-target="#your-widget"</code> to hide
        a broken booking widget at the same time. It reads only public status and sets no cookies.
      </p>
      <pre className="snippet" tabIndex={0} aria-label="Embed snippet" style={{ marginTop: 16 }}>{snippet}</pre>
      <div className="ph-actions" style={{ marginTop: 12 }}>
        <button className="btn btn-ink" onClick={async () => { await navigator.clipboard?.writeText(snippet); setCopied(true) }}>
          {copied ? 'Copied' : 'Copy snippet'}
        </button>
        <a className="btn btn-outline" href={`/embed-demo.html?slug=${encodeURIComponent(slug)}&api=${encodeURIComponent(API_BASE)}`}
           target="_blank" rel="noreferrer">Preview on a sample shop ↗</a>
      </div>
      <p role="status" className="sr-only">{copied ? 'Snippet copied to clipboard' : ''}</p>
    </section>
  )
}
import { Plug, AlertCircle, CheckCircle, RefreshCw } from 'lucide-react'

const HEALTH_CLASS: Record<string, string> = {
  ONLINE: 'health-online', OFFLINE: 'health-offline', DEGRADED: 'health-degraded',
  RECOVERING: 'health-recovering', UNKNOWN: 'health-unknown',
}

export default function Integrations() {
  const { user, canOperate, isOwner } = useAuth()
  const queryClient = useQueryClient()

  const { data: integration, isLoading, isError, refetch } = useQuery({
    queryKey: ['integration', user?.workspace_id],
    queryFn: () => api.getIntegration(user!.workspace_id),
    enabled: !!user,
    refetchInterval: 5000,
  })

  const toggleMutation = useMutation({
    mutationFn: (enabled: boolean) => api.updateIntegration(user!.workspace_id, enabled),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['integration'] }),
  })

  const probeMutation = useMutation({
    mutationFn: () => api.triggerProbe(user!.workspace_id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['integration'] }),
  })

  return (
    <div className="integrations">
      <div className="page-header">
        <h1 className="page-title">Integrations</h1>
        <p className="page-description">
          The primary system connection and its health checks. The adapter address is fixed in server configuration.
        </p>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center" style={{ padding: '64px' }} role="status">
          <div className="spinner" /><span className="sr-only">Loading integration</span>
        </div>
      ) : isError ? (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>Could not load the integration. <button className="btn btn-ghost" onClick={() => refetch()}>Retry</button></span>
        </div>
      ) : integration ? (
        <div className="card">
          <div className="integration-header">
            <div className="flex items-center gap-4">
              <div className="integration-icon" aria-hidden="true">
                <Plug size={24} />
              </div>
              <div>
                <h2>{integration.name}</h2>
                <p className="text-sm" style={{ color: 'var(--color-muted)' }}>Primary system adapter</p>
              </div>
            </div>

            <div className={`health-badge ${HEALTH_CLASS[integration.health] ?? 'health-unknown'}`} role="status">
              {integration.health === 'ONLINE' && <CheckCircle size={16} aria-hidden="true" />}
              {integration.health === 'OFFLINE' && <AlertCircle size={16} aria-hidden="true" />}
              {integration.health === 'UNKNOWN' && <Plug size={16} aria-hidden="true" />}
              {integration.health}
            </div>
          </div>

          <dl className="integration-stats">
            <div className="stat">
              <dt className="stat-label">Status</dt>
              <dd className="stat-value">{integration.enabled ? 'Enabled' : 'Disabled'}</dd>
            </div>
            <div className="stat">
              <dt className="stat-label">Last health check</dt>
              <dd className="stat-value">
                {integration.last_probe_at ? formatDateTime(integration.last_probe_at) : 'None yet'}
              </dd>
            </div>
            <div className="stat">
              <dt className="stat-label">Check interval</dt>
              <dd className="stat-value">Every 10 s, 3 s timeout</dd>
            </div>
          </dl>

          <div className="integration-actions">
            {canOperate && (
              <button className="btn btn-outline" onClick={() => probeMutation.mutate()} disabled={probeMutation.isPending}>
                <RefreshCw size={16} aria-hidden="true" className={probeMutation.isPending ? 'spinning' : ''} />
                Check now
              </button>
            )}
            {isOwner && (
              <button
                className={`btn ${integration.enabled ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => toggleMutation.mutate(!integration.enabled)}
                disabled={toggleMutation.isPending}
              >
                {integration.enabled ? 'Disable intake and relay' : 'Enable intake and relay'}
              </button>
            )}
          </div>
          {(probeMutation.isError || toggleMutation.isError) && (
            <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>
              <AlertCircle size={18} aria-hidden="true" />
              <span>{((probeMutation.error || toggleMutation.error) as Error).message}</span>
            </div>
          )}
          {probeMutation.isSuccess && (
            <p className="text-sm" role="status" style={{ marginTop: 12 }}>
              Health check scheduled; the worker runs it within a few seconds.
            </p>
          )}

          <div className="alert alert-info" style={{ marginTop: '24px' }}>
            <AlertCircle size={18} aria-hidden="true" />
            <span>
              While disabled, the public form refuses new requests and nothing is sent to the primary system.
              Already saved requests stay saved. {!isOwner && 'Only the owner can change this.'}
            </span>
          </div>
        </div>
      ) : null}

      {integration && <EmbedCard slug={user!.workspace_slug} />}

      {!isLoading && !isError && !integration && (
        <div className="empty-state">
          <Plug size={48} className="empty-state-icon" aria-hidden="true" />
          <h2 className="empty-state-title">No integration configured</h2>
          <p className="empty-state-description">Contact your administrator to set up a primary system integration.</p>
        </div>
      )}

      <style>{`
        .integration-header { display: flex; align-items: center; justify-content: space-between; gap: 16px;
          flex-wrap: wrap; margin-bottom: 32px; }
        .integration-header h2 { font-size: 22px; word-break: break-word; }
        .integration-icon { width: 48px; height: 48px; background: var(--color-inspector); border-radius: 12px;
          display: flex; align-items: center; justify-content: center; color: var(--color-ink); flex-shrink: 0; }
        .integration-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin: 0 0 24px;
          padding: 24px; background: var(--color-inspector); border-radius: 8px; }
        @media (max-width: 768px) { .integration-stats { grid-template-columns: 1fr; gap: 16px; padding: 16px; } }
        .stat { display: flex; flex-direction: column; gap: 4px; }
        .stat-label { font-size: 12px; color: var(--color-muted); text-transform: uppercase; letter-spacing: 0.05em; }
        .stat-value { font-size: 16px; font-weight: 500; margin: 0; }
        .integration-actions { display: flex; gap: 12px; flex-wrap: wrap; }
        .spinning { animation: spin 1s linear infinite; }
      `}</style>
    </div>
  )
}
