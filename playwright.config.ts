import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './fixtures/env';

// PW_CHANNEL=chrome uses the locally installed Google Chrome instead of the
// bundled Chromium (no `npx playwright install` needed).
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      // Read-only smoke tests plus UI tests whose mutating calls are mocked.
      // Safe to run against a live workspace: see fixtures/test.ts.
      name: 'default',
      testIgnore: /e2e\//,
      retries: process.env.CI ? 1 : 0,
      use: { ...devices['Desktop Chrome'], channel },
    },
    {
      // Real end-to-end flows: creates an app, drives the AI agent, deploys.
      // Slow, costs AI credits, changes the workspace (and cleans up after).
      name: 'e2e',
      testMatch: /e2e\/.*\.spec\.ts/,
      fullyParallel: false,
      workers: 1,
      retries: Number(process.env.E2E_RETRIES ?? 0),
      timeout: Number(process.env.E2E_TIMEOUT_MIN ?? 90) * 60_000,
      expect: { timeout: 30_000 },
      use: {
        ...devices['Desktop Chrome'],
        channel,
        viewport: { width: 1600, height: 1000 },
        // Off by default: saving the trace waits for the TruACP chat's
        // never-ending streamed responses, so the test hangs after it passed.
        // E2E_TRACE=1 turns it on for debugging a run that fails earlier.
        trace: process.env.E2E_TRACE === '1' ? 'on' : 'off',
        // Screenshots of pages embedding the launched Vite app hang in the
        // driver (Playwright's timeouts do not fire).
        screenshot: 'off',
        actionTimeout: 30_000,
        navigationTimeout: 120_000,
      },
    },
  ],
});
