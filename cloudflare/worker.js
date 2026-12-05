// BusinessAlive web Worker (ADR-0004).
// fetch: serves the built React app (static assets; unknown paths get index.html).
// scheduled: every minute, asks the continuity API to run one worker cycle (probes, relay, recovery, alerts).
// TICK_SECRET is a Cloudflare secret (dashboard: Settings > Variables and Secrets), never in git.
export default {
  async fetch(request, env) {
    // One canonical host: www.businessalive.tech -> businessalive.tech (path and query kept).
    const url = new URL(request.url)
    if (url.hostname === 'www.businessalive.tech') {
      url.hostname = 'businessalive.tech'
      return Response.redirect(url.toString(), 301)
    }
    return env.ASSETS.fetch(request)
  },

  async scheduled(event, env, ctx) {
    if (!env.TICK_URL || !env.TICK_SECRET) {
      console.log('tick skipped: TICK_URL or TICK_SECRET not set')
      return
    }
    ctx.waitUntil((async () => {
      try {
        const r = await fetch(env.TICK_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.TICK_SECRET}` },
        })
        console.log(`tick ${r.status} ${(await r.text()).slice(0, 200)}`)
      } catch (e) {
        console.log(`tick failed: ${e}`)
      }
    })())
  },
}
