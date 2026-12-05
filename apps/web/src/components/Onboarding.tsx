import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api/client'

/** Getting-started checklist for a real (non-demo) workspace; every step reads live state, nothing is faked. */
export default function Onboarding({ ws, slug, isOwner }: { ws: string; slug: string; isOwner: boolean }) {
  const integ = useQuery({ queryKey: ['integration', ws], queryFn: () => api.getIntegration(ws), enabled: !!ws })
  const settings = useQuery({ queryKey: ['settings', ws], queryFn: () => api.getSettings(ws), enabled: !!ws })
  const intents = useQuery({ queryKey: ['intents', ws, 'any'], queryFn: () => api.getIntents(ws, { window: '30d' }), enabled: !!ws })
  const members = useQuery({ queryKey: ['members', ws], queryFn: () => api.getMembers(ws), enabled: !!ws })
  if (!integ.data || !settings.data) return null
  const s = settings.data
  const steps = [
    { done: s.services.length > 0 && !(s.services.length === 1 && s.services[0] === 'Appointment'),
      title: 'Add your services', hint: 'Customers choose one on your request form.', to: '/app/settings', cta: 'Edit profile' },
    { done: (intents.data?.items.length ?? 0) > 0, title: 'Try your request form',
      hint: 'Send yourself a test request to see what customers see.', href: `/b/${slug}`, cta: 'Open form' },
    { done: integ.data.kind === 'webhook', title: 'Connect your booking system',
      hint: 'Deliver saved requests automatically with a signed webhook.', to: '/app/integrations', cta: 'Connect' },
    { done: !!s.alert_email, title: 'Set an alert email', hint: 'Know when an outage starts and ends.', to: '/app/settings', cta: 'Add email' },
    { done: (members.data?.length ?? 1) > 1, title: 'Invite your team',
      hint: 'Give front-desk staff operator access.', to: '/app/settings#team', cta: 'Invite' },
  ]
  const left = steps.filter((x) => !x.done).length
  if (left === 0) return null
  return (
    <section className="panel onboard" aria-labelledby="onboard-title">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <h2 id="onboard-title" style={{ fontSize: 20 }}>Get ready for your next outage</h2>
        <span className="text-sm">{steps.length - left} of {steps.length} done</span>
      </div>
      <ol>
        {steps.map((x) => (
          <li key={x.title} className={x.done ? 'done' : ''}>
            <span className="tick" aria-hidden="true">{x.done ? '✓' : ''}</span>
            <div><strong>{x.title}</strong><span className="text-sm">{x.hint}</span>
              <span className="sr-only">{x.done ? ' (done)' : ' (to do)'}</span></div>
            {!x.done && (isOwner || x.cta === 'Open form') && (
              x.href ? <a className="btn btn-outline" href={x.href} target="_blank" rel="noreferrer">{x.cta}</a>
                : <Link className="btn btn-outline" to={x.to!}>{x.cta}</Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
