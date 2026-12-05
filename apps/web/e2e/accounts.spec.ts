/**
 * Real accounts (ADR-0005): sign up -> onboarding -> webhook address validation -> team invite -> join -> sign out.
 * Runs against the local stack (real API and database); each run uses a fresh email address.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`

test('sign up, connect validation, invite a teammate and join', async ({ page, browser }) => {
  const email = `owner-${stamp()}@example.com`
  await page.goto('/signup')
  await page.getByLabel('Business name').fill('Harbor Physio')
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/app\/overview/)

  // New, non-demo workspace: onboarding checklist and no Recovery lab in the navigation.
  await expect(page.getByRole('heading', { name: 'Get ready for your next outage' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Recovery lab' })).toHaveCount(0)
  await expect(page.getByText('DEMO WORKSPACE')).toHaveCount(0)

  // Setup: a private or non-HTTPS webhook address is refused by the server with a clear message.
  await page.goto('/app/integrations')
  await page.getByLabel('Webhook address').fill('http://127.0.0.1:8080/hook')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('alert')).toContainText(/https/i)

  // Settings: create a single-use invite link for a viewer.
  await page.goto('/app/settings')
  await expect(page.getByRole('heading', { name: 'Team', exact: true })).toBeVisible()
  await page.getByLabel('Role').selectOption('viewer')
  await page.getByRole('button', { name: 'Create invite link' }).click()
  const link = (await page.locator('.secret-box').first().innerText()).trim()
  expect(link).toMatch(/\/join#/)
  await expect(page.getByRole('list', { name: 'Open invitations' }).getByRole('listitem')).toHaveCount(1)

  // A different browser session opens the link and joins as a viewer.
  const other = await browser.newContext()
  const guest = await other.newPage()
  await guest.goto(new URL(link).pathname + new URL(link).hash)
  await expect(guest.getByRole('heading', { name: 'Create your login' })).toBeVisible()
  const axe = await new AxeBuilder({ page: guest }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([])
  await guest.getByLabel('Your email').fill(`viewer-${stamp()}@example.com`)
  await guest.getByLabel('Choose a password').fill('another long password')
  await guest.getByRole('button', { name: 'Join team' }).click()
  await expect(guest).toHaveURL(/\/app\/overview/)
  // Viewers cannot see the audit log link.
  await expect(guest.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Audit log' })).toHaveCount(0)

  // The same link cannot be used twice.
  const third = await browser.newContext()
  const again = await third.newPage()
  await again.goto(new URL(link).pathname + new URL(link).hash)
  await expect(again.getByRole('alert')).toBeVisible()
  await other.close()
  await third.close()

  // The owner now sees two members and no open invitation.
  await page.reload()
  await expect(page.getByText(email)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Open invitations' })).toHaveCount(0)
})

test('join without a token explains the problem', async ({ page }) => {
  await page.goto('/join')
  await expect(page.getByRole('alert')).toBeVisible()
})

test('signup shows field errors and a duplicate email error', async ({ page }) => {
  await page.goto('/signup')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/signup/)
  await expect(page.locator('.error-message').first()).toBeVisible()
  await page.getByLabel('Business name').fill('Demo Clash')
  await page.getByLabel('Work email').fill('owner@demo.businessalive.io')
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/signup/)
})

test('unknown pages show a not-found page with a way home', async ({ page }) => {
  await page.goto('/definitely-not-here')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: /home|back/i }).first()).toBeVisible()
})
