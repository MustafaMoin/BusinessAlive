// Records a captioned demo video of the real Recovery lab mission (no voice).
// Run against the local Docker stack (checks every 10 s): node e2e/record_demo.mjs  -> docs/submission/video/
import { chromium } from '@playwright/test'
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'

const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = '../../docs/submission/video'
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } } })
const page = await ctx.newPage()
const t0 = Date.now()
const sleep = (ms) => page.waitForTimeout(ms)

async function caption(text, ms = 3500) {
  await page.evaluate((t) => {
    let el = document.getElementById('demo-caption')
    if (!el) {
      el = document.createElement('div')
      el.id = 'demo-caption'
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;max-width:1000px;' +
        'background:rgba(23,34,31,.94);color:#F2F5ED;font:600 22px/1.35 system-ui,sans-serif;padding:14px 22px;border-radius:8px;' +
        'border-left:6px solid #D6FA7D;box-shadow:0 6px 24px rgba(0,0,0,.25);text-align:left'
      document.body.appendChild(el)
    }
    el.textContent = t
  }, text)
  console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${text}`)
  await sleep(ms)
}
const scroll = (sel) => page.locator(sel).first().scrollIntoViewIfNeeded().catch(() => {})
const stat = (label) => page.locator('.stat').filter({ has: page.getByText(label, { exact: true }) }).locator('dd')
const scenario = (title) => page.locator('.scenario').filter({ has: page.getByRole('heading', { name: title }) })

// 1. Intro
await page.goto(BASE + '/')
await caption('When a booking system goes down, customers leave. BusinessAlive keeps taking their requests.', 4500)
await page.mouse.wheel(0, 650); await sleep(800)
await caption('Each request is saved first, delivered exactly once when the system is back, and proven with a signed report.', 4500)
await page.mouse.wheel(0, -650)

// 2. Sandbox
await caption('"Break it yourself": a private sandbox with its own demo booking system. No sign-up.', 3000)
await page.getByRole('button', { name: /Break it yourself/ }).click()
await page.waitForURL(/\/app\/demo/, { timeout: 30_000 })
await caption('The Recovery lab: every control acts on a real system and a real worker. Nothing is animated.', 3500)
await stat('Primary health').filter({ hasText: 'online' }).waitFor({ timeout: 120_000 })
await caption('Health checks are passing: the booking system is online.', 2500)

// 3. Outage
await scroll('.scenario')
await scenario('Take your system offline').getByRole('button').click()
await caption('Now we take the booking system offline for real.', 3000)
await page.getByRole('link', { name: /Replay this outage/ }).waitFor({ timeout: 120_000 })
await caption('Three failed checks in a row: BusinessAlive opens an incident.', 3000)
await scenario('Send 10 customers').getByRole('button', { name: 'Send 10' }).click()
await stat('Waiting').filter({ hasText: '10' }).waitFor({ timeout: 30_000 })
await scroll('.stat-grid')
await caption('Ten customers book during the outage. All ten are saved, none are lost.', 3500)

// 4. Customer view and inbox
const slug = await page.locator('a', { hasText: 'Open customer form' }).getAttribute('href')
await page.goto(BASE + slug)
await caption('What a customer sees during the outage: the form still works, and it never promises a booking.', 4000)
await page.goto(BASE + '/app/requests?tab=inbox')
await caption('The owner sees who is waiting, with a call-back link, on desktop or phone.', 4000)

// 5. Recovery
await page.goto(BASE + '/app/demo')
await page.getByRole('button', { name: 'Restore primary' }).click()
await caption('Restore the booking system. BusinessAlive waits for three good checks, then delivers.', 3500)
await scroll('.stat-grid')
const gen = page.getByRole('button', { name: 'Generate signed proof' })
await gen.waitFor({ timeout: 180_000 })
await caption('All ten requests delivered, each exactly once. The incident is closed.', 3500)

// 6. Time machine
await page.goto(BASE + (await page.getByRole('link', { name: /Replay this outage/ }).getAttribute('href')))
await caption('The outage time machine replays the incident from stored data.', 3000)
const play = page.getByRole('button', { name: /Play/i })
if (await play.count()) { await play.first().click(); await sleep(4000) }

// 7. Proof + tamper check
await page.goto(BASE + '/app/demo')
await page.getByRole('button', { name: 'Generate signed proof' }).click()
await page.waitForURL(/\/app\/proof\?report=/, { timeout: 30_000 })
await caption('A proof report measured from the database, sealed with the audit log and signed with Ed25519.', 4500)
const reportId = new URL(page.url()).searchParams.get('report')
await page.context().clearCookies()
await page.goto(`${BASE}/verify/${reportId}`)
await page.getByRole('status').filter({ hasText: /Authentic/ }).waitFor({ timeout: 30_000 })
await caption('Anyone can verify it, without an account. Change one number and verification fails.', 4500)

// 8. Kiro + close
await page.goto('https://github.com/MustafaMoin/BusinessAlive/tree/main/.kiro')
await caption('Built with Kiro: specs, steering, and hooks (secret scan, property tests) are in the repository.', 5000)
await page.goto('https://github.com/MustafaMoin/BusinessAlive/blob/main/KIRO_USAGE.md')
await caption('56 backend and 114 browser tests, independent audits by Kiro sub-agents, all evidence in the repo.', 5000)
await page.goto(BASE + '/')
await caption('BusinessAlive: when systems fail, business stays alive.  businessalive.tech', 4000)

console.log(`total ${((Date.now() - t0) / 1000).toFixed(0)} s`)
await ctx.close()
await browser.close()
const file = readdirSync(OUT).find((f) => f.endsWith('.webm'))
const vids = readdirSync(OUT).filter((f) => f.endsWith('.webm'))
for (const v of vids) if (v !== file) rmSync(`${OUT}/${v}`)
renameSync(`${OUT}/${file}`, `${OUT}/businessalive-demo.webm`)
console.log('saved docs/submission/video/businessalive-demo.webm')
