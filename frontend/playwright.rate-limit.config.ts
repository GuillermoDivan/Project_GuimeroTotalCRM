import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

export default defineConfig({
  testDir: './e2e-rate-limit',
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4200', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    { command: 'mvnw.cmd spring-boot:test-run "-Dspring-boot.run.main-class=com.Guimero.GestionTotal.RateLimitE2EServer"',
      cwd: path.resolve(__dirname, '../backend'), url: 'http://127.0.0.1:8080/api/auth/login',
      ignoreHTTPSErrors: false, reuseExistingServer: false, timeout: 120000 },
    { command: 'npm start -- --host 127.0.0.1', url: 'http://127.0.0.1:4200', reuseExistingServer: false, timeout: 120000 },
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
