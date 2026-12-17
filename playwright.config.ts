import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  globalSetup: './tests/setup.ts',
  timeout: 30_000,
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:4182',
    channel: process.env.PLAYWRIGHT_BUNDLED ? undefined : 'chrome',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 900 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
})

