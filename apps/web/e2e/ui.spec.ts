/**
 * UI verification (docs/14 UI-01, UI-02, UI-05, UI-08; FR-20): axe WCAG 2.x A/AA scan, no horizontal overflow at
 * 360/768/1440, keyboard sign-in, route guards, role-based navigation, real intake + receipt, reduced motion.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const WIDTHS = [360, 768, 1440]
const NEW_PUBLIC = ['/signup', '/pricing', '/privacy', '/terms', '/security', '/contact', '/join', '/no-such-page']
const ALL_ROUTES = [...NEW_PUBLIC, '/', '/docs', '/login', '/b/northline', '/receipt', '/verify', '/app/overview', '/app/integrations',
  '/app/requests', '/app/requests?tab=inbox', '/app/incidents', '/app/audit', '/app/demo', '/app/proof', '/app/settings']
const PUBLIC_ROUTES = ['/', '/docs', '/login', '/b/northline', '/receipt', '/verify', ...NEW_PUBLIC]
const APP_ROUTES = ['/app/overview', '/app/integrations', '/app/requests', '/app/requests?tab=inbox', '/app/incidents', '/app/audit',
  '/app/demo', '/app/proof', '/app/settings']
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo123'
const API = process.env.API_URL ?? 'http://localhost:8080'
/** A preferred date the intake form accepts (it rejects past dates). */
const futureDate = (days = 14) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

async function signIn(page: Page, email = 'owner@demo.businessalive.io') {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/app\/overview/)
}

async function audit(page: Page, label: string) {
  // Pages poll the API, so "network idle" never happens; wait for spinners to clear instead.
  await expect(page.locator('.spinner')).toHaveCount(0, { timeout: 20_000 }).catch(() => {})
  await page.waitForTimeout(500)
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const summary = serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
  expect(summary, `${label} axe serious/critical violations`).toEqual([])
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, `${label} horizontal overflow (px)`).toBeLessThanOrEqual(1)
}

for (const width of WIDTHS) {
  test.describe(`width ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } })

    for (const route of PUBLIC_ROUTES) {
      test(`public ${route} passes axe and fits`, async ({ page }) => {
        await page.goto(route)
        await expect(page.locator('h1').first()).toBeVisible()
        await audit(page, `${route} @${width}`)
      })
    }

    for (const route of APP_ROUTES) {
      test(`workspace ${route} passes axe and fits`, async ({ page }) => {
        await signIn(page)
        await page.goto(route)
        await expect(page.locator('h1').first()).toBeVisible()
        await audit(page, `${route} @${width}`)
      })
    }
  })
}

// Real phone emulation (touch, mobile viewport meta, high DPR) at the narrowest common sizes.
for (const phone of [{ name: '320px small phone', width: 320, height: 640 }, { name: '375px phone', width: 375, height: 812 }]) {
  test.describe(`mobile ${phone.name}`, () => {
    test.use({ viewport: { width: phone.width, height: phone.height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })
    for (const route of ALL_ROUTES) {
      test(`${route} fits, passes axe, controls are tappable`, async ({ page }) => {
        if (route.startsWith('/app')) await signIn(page)
        await page.goto(route)
        await expect(page.locator('h1').first()).toBeVisible()
        await audit(page, `${route} @${phone.name}`)
        // Every visible button/link/input is at least 24x24 CSS px (WCAG 2.5.8) and inside the screen.
        const bad = await page.evaluate(() => {
          const out: string[] = []
          document.querySelectorAll('a, button, input, select, textarea').forEach((el) => {
            const r = (el as HTMLElement).getBoundingClientRect()
            const st = getComputedStyle(el)
            if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || el.closest('.sr-only, .skip-link')) return
            if (el.closest('[role="region"][tabindex], .code-block, .table-container, .topnav')) return // scroll containers
            if (r.right > window.innerWidth + 1) out.push(`offscreen: ${el.tagName} ${(el.textContent || '').trim().slice(0, 30)}`)
            if (el.tagName !== 'A' || !el.closest('p, li, dd')) {
              if (r.width < 24 || r.height < 24) out.push(`small ${Math.round(r.width)}x${Math.round(r.height)}: ${el.tagName} ${(el.textContent || (el as HTMLInputElement).name || '').trim().slice(0, 30)}`)
            }
          })
          return out
        })
        expect(bad, `${route} mobile control problems`).toEqual([])
      })
    }
  })
}

// 200% browser zoom on a 1440px window = 720 CSS px wide at DPR 2 (WCAG 1.4.4 / 1.4.10 reflow).
test.describe('200% zoom (1440px window)', () => {
  test.use({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 })
  for (const route of ALL_ROUTES) {
    test(`${route} reflows without horizontal scroll or clipped text`, async ({ page }) => {
      if (route.startsWith('/app')) await signIn(page)
      await page.goto(route)
      await expect(page.locator('h1').first()).toBeVisible()
      await audit(page, `${route} @200%`)
      const clipped = await page.evaluate(() => [...document.querySelectorAll('h1, h2, h3, p, label, dt, dd, button')]
        .filter((el) => !el.closest('.sr-only'))  // visually hidden on purpose, read by screen readers
        .filter((el) => {
          const st = getComputedStyle(el)
          return el.scrollWidth > el.clientWidth + 2 && st.overflow === 'hidden' && st.textOverflow !== 'ellipsis'
        }).map((el) => (el.textContent || '').trim().slice(0, 40)))
      expect(clipped, `${route} clipped text at 200%`).toEqual([])
    })
  }
})

// What a screen reader announces: landmarks, one h1, ordered headings, named controls and regions.
test.describe('screen-reader structure', () => {
  for (const route of ALL_ROUTES) {
    test(`${route} has landmarks, headings and names`, async ({ page }) => {
      if (route.startsWith('/app')) await signIn(page)
      await page.goto(route)
      await expect(page.locator('h1').first()).toBeVisible()
      await expect(page.locator('.spinner')).toHaveCount(0, { timeout: 20_000 }).catch(() => {})
      const r = await new AxeBuilder({ page }).withTags(['best-practice']).analyze()
      const issues = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical' || v.impact === 'moderate')
        .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
      expect(issues, `${route} best-practice a11y issues`).toEqual([])
      await expect(page.getByRole('main')).toHaveCount(1)
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      await expect(page.getByRole('banner')).toHaveCount(1)
      const levels = await page.locator('h1, h2, h3, h4').evaluateAll((els) => els.map((e) => Number(e.tagName[1])))
      for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1], `${route} heading jump ${levels.join(',')}`).toBeLessThanOrEqual(1)
      const title = await page.title()
      expect(title.length, 'document title').toBeGreaterThan(0)
    })
  }
})

test('mobile: workspace navigation scrolls and every item is reachable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await signIn(page)
  // On phones the workspace links sit behind the Menu button; each item opens its page and closes the menu.
  const toggle = page.getByRole('button', { name: 'Menu', exact: true })
  for (const label of ['Overview', 'Requests', 'Outages', 'Reports', 'Recovery lab', 'Setup', 'Audit log', 'Settings']) {
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const link = page.getByRole('navigation', { name: 'Workspace menu' }).getByRole('link', { name: label, exact: true })
    await link.click()
    await expect(page.getByRole('navigation', { name: 'Workspace menu' })).toHaveCount(0)
    await expect(page.locator('h1').first()).toBeVisible()
  }
  // Escape closes the menu without navigating.
  await toggle.click()
  await toggle.press('Escape')
  await expect(page.getByRole('navigation', { name: 'Workspace menu' })).toHaveCount(0)
})

test('mobile: request drawer and reason dialog fit and work by touch', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await signIn(page, 'operator@demo.businessalive.io')
  // Make sure there is at least one request to open.
  await page.goto('/b/northline')
  await page.getByLabel('Full name *').fill('Mobile Drawer')
  await page.getByLabel('Email *').fill('mobile@example.com')
  await page.getByLabel('Service *').selectOption({ index: 1 })
  await page.getByLabel('Preferred date *').fill(futureDate())
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByRole('heading', { name: 'Request saved' })).toBeVisible()
  await page.goto('/app/requests')
  const view = page.getByRole('button', { name: /View request/ }).first()
  await expect(view).toBeVisible()
  await view.click()
  const drawer = page.getByRole('dialog', { name: 'Request details' })
  await expect(drawer).toBeVisible()
  const box = await drawer.boundingBox()
  expect(box!.width).toBeLessThanOrEqual(360)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
})

test('keyboard only: skip link, sign in, reach the studio', async ({ page }) => {
  await page.goto('/login')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.getByLabel('Email').focus()
  await page.keyboard.type('owner@demo.businessalive.io')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
  await page.keyboard.type(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/app\/overview/)
  // Account menu opens by keyboard and closes with Escape, returning focus to its button.
  const menu = page.getByRole('button', { name: /Account menu/ })
  await menu.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
})

test('unauthenticated deep links are sent to login', async ({ page }) => {
  for (const route of ['/app/requests', '/app/audit', '/app/demo']) {
    await page.goto(route)
    await expect(page).toHaveURL(/\/login$/)
  }
})

test('viewer sees no audit or recovery lab controls', async ({ page }) => {
  await signIn(page, 'viewer@demo.businessalive.io')
  const nav = page.getByRole('navigation', { name: 'Workspace' })
  await expect(nav.getByRole('link', { name: 'Requests', exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Audit log' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Recovery lab' })).toHaveCount(0)
  await page.goto('/app/demo')
  await expect(page.getByText('Only owners and operators can use demo controls.')).toBeVisible()
})

test('public intake saves a request and the receipt shows honest status', async ({ page }) => {
  await page.goto('/b/northline')
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByText('Enter your name')).toBeVisible()  // inline validation, nothing sent
  await page.getByLabel('Full name *').fill('E2E Customer')
  await page.getByLabel('Email *').fill('e2e@example.com')
  await page.getByLabel('Service *').selectOption({ index: 1 })
  await page.getByLabel('Preferred date *').fill(futureDate(10))
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByRole('heading', { name: 'Request saved' })).toBeVisible()
  await expect(page.getByText(/not a booking confirmation/)).toBeVisible()
  await page.getByRole('link', { name: 'Check status' }).click()
  await expect(page).toHaveURL(/\/receipt#v1\./)          // token in fragment, never in the query string
  expect(page.url()).not.toContain('e2e@example.com')
  await expect(page.getByText('Reference')).toBeVisible()
  await expect(page.getByText('e2e@example.com')).toHaveCount(0)
})

test('reduced motion stops topology animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const iterations = await page.locator('.topology-svg .edge').first().evaluate((el) => getComputedStyle(el).animationIterationCount)
  expect(['1', '0']).toContain(iterations)
})

// ADR-0003 end to end through the real UI, worker and demo primary: judge sandbox -> outage -> customers ->
// outage inbox -> restore -> replay -> time machine -> signed proof -> public verification. Takes ~2 minutes.
test('sandbox mission: outage, inbox, recovery, signed proof, public verify', async ({ page }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: /Break it yourself/ }).click()
  await expect(page).toHaveURL(/\/app\/demo/, { timeout: 15_000 })
  await expect(page.locator('.sandbox-strip')).toContainText('YOUR PRIVATE SANDBOX')
  const stat = (label: string) => page.locator('.stat').filter({ has: page.getByText(label, { exact: true }) }).locator('dd')
  await expect(stat('Primary health')).toHaveText('online', { timeout: 90_000 })
  const scenario = (title: string) => page.locator('.scenario').filter({ has: page.getByRole('heading', { name: title }) })
  await scenario('Take your system offline').getByRole('button').click()
  const replay = page.getByRole('link', { name: /Replay this outage/ })
  await expect(replay).toBeVisible({ timeout: 90_000 })
  const incidentHref = await replay.getAttribute('href')
  await scenario('Send 10 customers').getByRole('button', { name: 'Send 10' }).click()
  await expect(stat('Waiting')).toHaveText('10', { timeout: 20_000 })

  await page.goto('/app/requests?tab=inbox')
  await expect(page.getByRole('tab', { name: 'Outage inbox' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.inbox-card')).toHaveCount(10)
  await audit(page, 'outage inbox @390 with data')

  await page.goto('/app/demo')
  await page.getByRole('button', { name: 'Restore primary' }).click()
  const gen = page.getByRole('button', { name: 'Generate signed proof' })
  await expect(gen).toBeVisible({ timeout: 150_000 })

  await page.goto(incidentHref!)
  await expect(page.locator('h1').first()).toBeVisible()
  await audit(page, 'time machine @390')

  await page.goto('/app/demo')
  await page.getByRole('button', { name: 'Generate signed proof' }).click()
  await expect(page).toHaveURL(/\/app\/proof\?report=/, { timeout: 20_000 })
  await expect(page.getByRole('heading', { level: 2, name: /Continuity verified/ })).toBeVisible({ timeout: 20_000 })
  await audit(page, 'proof @390 with report')
  const reportId = new URL(page.url()).searchParams.get('report')!

  await page.context().clearCookies()  // the verify page is public: no session needed
  await page.goto(`/verify/${reportId}`)
  await expect(page.getByRole('status').filter({ hasText: /Authentic/ })).toBeVisible({ timeout: 20_000 })
  await audit(page, 'public verify @390')

  // A downloaded report edited by hand: the page must not repeat its "verified" claim.
  const shared = await (await page.request.get(`${API}/api/v1/public/proof/${reportId}`)).json()
  const tampered = { report: { ...shared.report, requests: { ...shared.report.requests, accepted: 999 } },
                     signature: shared.signature, public_key: shared.public_key }
  await page.goto('/verify')
  await page.getByLabel('Signed report file (.json)').setInputFiles({
    name: 'edited.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tampered)) })
  await expect(page.getByRole('heading', { level: 2, name: /Not verified/ })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('heading', { name: /Continuity verified/ })).toHaveCount(0)
})

test('expired sandbox shows one clear screen and can start a new one', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Break it yourself/ }).click()
  await expect(page).toHaveURL(/\/app\/demo/, { timeout: 15_000 })
  // Simulate the server-side expiry the API reports after 24 h (410 SANDBOX_EXPIRED on workspace calls).
  await page.route('**/api/v1/workspaces/**', (r) => r.fulfill({ status: 410, contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'SANDBOX_EXPIRED', message: 'This sandbox has expired.' } }) }))
  await page.goto('/app/overview')
  await expect(page.getByRole('heading', { level: 1, name: /This sandbox has expired/ })).toBeVisible({ timeout: 15_000 })
  await audit(page, 'sandbox ended')
  await page.unroute('**/api/v1/workspaces/**')
  await page.getByRole('button', { name: 'Start a new sandbox' }).click()
  await expect(page).toHaveURL(/\/app\/demo/, { timeout: 15_000 })
  await expect(page.locator('.sandbox-strip')).toContainText('YOUR PRIVATE SANDBOX')
})
