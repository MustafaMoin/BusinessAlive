import type { Health } from '../api/client'

interface Props {
  /** null = illustration only (landing page); no live state is implied. */
  health: Health | null
  pending?: number | null
  lastProbeAt?: string | null
  enabled?: boolean
}

const PRIMARY_LABEL: Record<Health, string> = {
  ONLINE: 'Connected',
  DEGRADED: 'Failing checks',
  OFFLINE: 'Unreachable',
  RECOVERING: 'Replaying backlog',
  UNKNOWN: 'Not yet confirmed',
}

/**
 * Durable-first path: customer layer -> intake gateway -> committed ledger -> worker -> primary.
 * Edge motion runs only when delivery is actually possible; stale/unknown/offline states stop motion
 * and are always described in text (title, desc and the caption below the SVG).
 */
export default function SignalTopology({ health, pending, lastProbeAt, enabled = true }: Props) {
  const live = health !== null
  const relayOk = live && enabled && (health === 'ONLINE' || health === 'RECOVERING' || health === 'DEGRADED')
  const primaryDown = live && (health === 'OFFLINE' || health === 'DEGRADED')
  const route = !live ? 'ILLUSTRATION' : !enabled ? 'DISABLED' : health === 'OFFLINE' ? 'HOLDING REQUESTS'
    : health === 'RECOVERING' ? 'REPLAYING' : health === 'UNKNOWN' ? 'RELAY PAUSED' : 'NORMAL ROUTE'
  const desc = !live
    ? 'Illustration: customer requests go to the BusinessAlive intake gateway, are committed to an independent ledger first, then a delivery worker passes them to the primary API.'
    : `Primary is ${health.toLowerCase()}. ${pending ?? 0} request(s) waiting in the ledger. ${relayOk ? 'Delivery worker is relaying.' : 'Delivery is paused; intake still saves requests.'}`

  return (
    <figure className="topology" data-state={live ? health : 'illustration'}>
      <div className="topology-head">
        <h2 className="topology-title">Continuity topology</h2>
        <span className={`route-tag${primaryDown || !enabled ? ' warn' : ''}`}>
          <span className="dot" aria-hidden="true" />{route}
        </span>
      </div>
      <svg viewBox="0 0 640 320" role="img" aria-labelledby="topo-title topo-desc" className="topology-svg">
        <title id="topo-title">Continuity topology</title>
        <desc id="topo-desc">{desc}</desc>
        {['Booking form', 'Website widget', 'Direct link'].map((label, i) => {
          const y = 40 + i * 100
          return (
            <g key={label}>
              <rect x="10" y={y} width="108" height="48" rx="3" className="node" />
              <text x="24" y={y + 29} className="node-text">{label}</text>
              <path d={`M118 ${y + 24} H150 V150 H200`} className="edge live" />
            </g>
          )
        })}
        <circle cx="245" cy="150" r="46" className="gateway" />
        <path d="M223 152h10l6-16 8 30 5-12h9" fill="none" stroke="#17221F" strokeWidth="3.5"
              strokeLinecap="round" strokeLinejoin="round" />
        <text x="245" y="220" textAnchor="middle" className="gw-label">BUSINESSALIVE</text>
        <text x="245" y="236" textAnchor="middle" className="gw-sub">INTAKE GATEWAY</text>

        <path d="M291 150 H340 V64 H400" className="edge live" />
        <rect x="400" y="36" width="140" height="56" rx="3" className="node accent" />
        <text x="414" y="56" className="node-kicker">01 / SAVED FIRST</text>
        <text x="414" y="78" className="node-text">Saved requests</text>
        {live && <text x="530" y="78" textAnchor="end" className="node-kicker">{pending ?? 0} waiting</text>}

        <path d="M470 92 V128" className={`edge ${relayOk ? 'live' : 'paused'}`} />
        <rect x="400" y="128" width="140" height="44" rx="3" className="node" />
        <text x="470" y="155" textAnchor="middle" className="node-text">Delivery</text>

        <path d="M470 172 V208" className={`edge ${relayOk ? 'live' : primaryDown ? 'down' : 'paused'}`} />
        <rect x="400" y="208" width="140" height="60" rx="3" className={`node ${primaryDown ? 'danger' : ''}`} />
        <text x="414" y="228" className="node-kicker">02 / DESTINATION</text>
        <text x="414" y="248" className="node-text">Your booking system</text>
        {live && <text x="414" y="262" className={`node-kicker ${primaryDown ? 'bad' : 'good'}`}>● {PRIMARY_LABEL[health]}</text>}
        <text x="10" y="314" className="layer">CUSTOMER LAYER</text>
        <text x="540" y="314" textAnchor="end" className="layer">BUSINESS LAYER</text>
      </svg>
      <ol className="topology-list" aria-hidden="true">
        <li>Customer request <span>Form · widget · link</span></li>
        <li className="good">BusinessAlive intake <span>Saves first</span></li>
        <li className="good">Saved requests <span>{live ? `${pending ?? 0} waiting` : 'Saved first'}</span></li>
        <li className={live && !relayOk ? 'bad' : 'good'}>Delivery <span>{!live ? 'Sends when your system is up' : relayOk ? 'Sending' : 'Paused'}</span></li>
        <li className={primaryDown ? 'bad' : live && health === 'ONLINE' ? 'good' : ''}>
          Your booking system <span>{live ? PRIMARY_LABEL[health] : 'Destination'}</span>
        </li>
      </ol>
      <figcaption className="topology-foot">
        <span>INDEPENDENT STORAGE ●</span>
        <span>
          {live
            ? `Last health check: ${lastProbeAt ? new Date(lastProbeAt).toLocaleTimeString() : 'none yet'}`
            : 'Diagram only, not live data'}
        </span>
      </figcaption>
    </figure>
  )
}
