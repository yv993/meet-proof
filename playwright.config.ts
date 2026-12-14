import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// Test-only env (may hold the SECRET key for creating fixtures). The app itself never sees it.
if (existsSync('.env.test.local')) process.loadEnvFile('.env.test.local');

const film = process.env.FILM === '1';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: film ? 180_000 : 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4500',
    // Locally we drive the installed Edge; CI installs Playwright's own Chromium.
    channel: process.env.PW_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run start',
    url: 'http://localhost:4500',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
