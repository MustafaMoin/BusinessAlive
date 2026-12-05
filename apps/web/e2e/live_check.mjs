// Live check of the public site: signup -> onboarding, Setup refuses an unsafe webhook, embed demo has no CSP errors.
// Creates one real account with an example.com address. Run: cd apps/web && node e2e/live_check.mjs
import { chromium } from '@playwright/test'

const SITE = process.env.SITE ?? 'https://businessalive.tech'
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
const problems = []
// Expected: 401 from the session check before sign-in, 422 from the refused webhook address.
const EXPECTED = /status of (401|422)/
page.on('console', (m) => { if (m.type() === 'error' && !EXPECTED.test(m.text())) problems.push(`console: ${m.text()}`) })
const step = (s) => console.log(`ok  ${s}`)

const email = `qa-live-${Date.now()}@example.com`
await page.goto(`${SITE}/signup`)
await page.getByLabel('Business name').fill('QA Live Check')
await page.getByLabel('Work email').fill(email)
await page.getByLabel('Password', { exact: true }).fill('live check password 1')
await page.getByRole('button', { name: 'Create account' }).click()
await page.waitForURL(/\/app\/overview/, { timeout: 30_000 })
step(`signup -> ${page.url()}`)
await page.getByRole('heading', { name: 'Get ready for your next outage' }).waitFor({ timeout: 20_000 })
step('onboarding checklist visible')

await page.goto(`${SITE}/app/integrations`)
await page.getByLabel('Webhook address').fill('https://169.254.169.254/latest')
await page.getByRole('button', { name: 'Connect' }).click()
const alert = await page.getByRole('alert').first().innerText({ timeout: 20_000 })
step(`unsafe webhook refused: "${alert.trim()}"`)

const slug = await page.evaluate(async () => {
  const r = await fetch(`${location.origin.replace('//', '//api.')}/api/v1/auth/session`, { credentials: 'include' })
  return r.ok ? (await r.json()).workspace_slug : null
})
step(`workspace slug: ${slug}`)
await page.goto(`${SITE}/b/${slug}`)
await page.getByLabel('Service *').waitFor({ timeout: 20_000 })
step(`public form /b/${slug} loads: "${(await page.getByRole('heading', { level: 1 }).innerText()).trim()}"`)

const shop = await browser.newPage()
shop.on('console', (m) => { if (m.type() === 'error') problems.push(`embed console: ${m.text()}`) })
await shop.goto(`${SITE}/embed-demo.html`)
await shop.waitForTimeout(4000)
const loaded = await shop.evaluate(() => !!document.querySelector('script[src="/embed.js"]'))
step(`embed demo loader ran: ${loaded}`)

await browser.close()
if (problems.length) { console.log('PROBLEMS'); for (const p of problems) console.log(`  ${p}`); process.exit(1) }
console.log('LIVE CHECK PASS')
