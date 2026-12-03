import { defineConfig } from '@playwright/test'

// Uses the locally installed Chrome (no browser download). Requires the API, worker and primary to be running
// (see README); the Vite dev server is started automatically if it is not already up.
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3000', channel: 'chrome', headless: true, trace: 'off' },
  webServer: { command: 'npm run dev', url: 'http://localhost:3000', reuseExistingServer: true, timeout: 60_000 },
})
