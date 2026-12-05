// Renders the social preview card (public/og-image.png, 1200x630) from design tokens.
// Run: cd apps/web && node e2e/og_image.mjs
import { chromium } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'og-image.png')
const html = `<!doctype html><html><head><style>
  body { margin: 0; width: 1200px; height: 630px; background: #F4F3ED; color: #17221F; font-family: Inter, system-ui, sans-serif; }
  .wrap { display: grid; grid-template-columns: 1fr 420px; height: 100%; }
  .left { padding: 64px 56px; display: flex; flex-direction: column; justify-content: space-between; }
  .brand { display: flex; align-items: center; gap: 14px; font-weight: 700; font-size: 30px; letter-spacing: -.02em; }
  h1 { font-family: Georgia, serif; font-weight: 400; font-size: 64px; line-height: 1.04; margin: 0; letter-spacing: -.02em; }
  p { font-size: 26px; line-height: 1.4; color: #52645A; margin: 0; }
  .right { background: #182C25; color: #F2F5ED; padding: 64px 44px; display: flex; flex-direction: column; justify-content: center; gap: 26px; }
  .step { display: flex; gap: 16px; align-items: baseline; font-size: 26px; border-top: 1px solid #2f4a3f; padding-top: 18px; }
  .step b { color: #D6FA7D; font-family: ui-monospace, Consolas, monospace; font-size: 20px; }
  .url { font-size: 22px; color: #52645A; }
</style></head><body><div class="wrap">
  <div class="left">
    <div class="brand"><svg width="44" height="44" viewBox="0 0 40 40" fill="none"><circle cx="20" cy="20" r="18" stroke="#182C25" stroke-width="2"/><circle cx="20" cy="20" r="8" fill="#D6FA7D"/><path d="M20 6V20M20 20L26 26M20 20L14 26" stroke="#182C25" stroke-width="2" stroke-linecap="round"/></svg>BusinessAlive</div>
    <div><h1>Keep taking booking requests when your booking system is down.</h1></div>
    <div class="url">businessalive.tech</div>
  </div>
  <div class="right">
    <div class="step"><b>01</b><span>Requests are saved while your system is down</span></div>
    <div class="step"><b>02</b><span>Each one is passed on once, when it is back</span></div>
    <div class="step"><b>03</b><span>A signed report anyone can check</span></div>
  </div>
</div></body></html>`

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.setContent(html)
await page.screenshot({ path: out })
await browser.close()
console.log(`wrote ${out}`)
