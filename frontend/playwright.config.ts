import { defineConfig, devices } from '@playwright/test';
if (!process.env['CRM_QA_BROWSER_EXECUTABLE']) throw new Error('Use the local runner with an explicitly prepared browser');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: '../scripts/playwright-reporter.mjs',
  use: {
    baseURL: 'http://127.0.0.1:4200',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    launchOptions: { executablePath: process.env['CRM_QA_BROWSER_EXECUTABLE'] },
  },
  // Servers are owned, checked and stopped by scripts/qa.mjs; never reused by Playwright.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
