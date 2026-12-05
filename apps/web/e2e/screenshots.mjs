// Capture review screenshots: node e2e/screenshots.mjs  (stack must be running). Output: docs/screens/
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const out = '../../docs/screens'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const shots = [
  ['/', 'landing'], ['/b/northline', 'intake'], ['/app/overview', 'overview'], ['/app/requests', 'requests'],
  ['/app/requests?tab=inbox', 'inbox'], ['/app/incidents', 'incidents'], ['/app/demo', 'lab'], ['/app/proof', 'proof'],
  ['/app/settings', 'settings'], ['/verify', 'verify'], ['/pricing', 'pricing'], ['/signup', 'signup'],
  ['/app/integrations', 'setup'], ['/security', 'security'],
  // PROOF_ID=<report id> node e2e/screenshots.mjs  adds a filled public verification page
  ...(process.env.PROOF_ID ? [['/verify/' + process.env.PROOF_ID, 'verify-report']] : []),
]
for (const [w, h, label, mobile] of [[375, 812, 'mobile', true], [1440, 1000, 'desktop', false]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 })
  const page = await ctx.newPage()
  await page.goto('http://localhost:3000/login')
  await page.getByLabel('Email').fill('owner@demo.businessalive.io')
  await page.getByLabel('Password', { exact: true }).fill('demo123')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(/overview/)
  for (const [route, name] of shots) {
    await page.goto('http://localhost:3000' + route)
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${out}/${name}-${label}.png`, fullPage: true })
  }
  await ctx.close()
}
await browser.close()
console.log('saved to docs/screens')
