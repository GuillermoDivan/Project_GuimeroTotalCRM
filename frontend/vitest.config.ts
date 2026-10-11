import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    ...(process.env['CRM_QA_REPORT_FILE'] ? { reporters: ['../scripts/vitest-reporter.mjs'] } : {}),
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        statements: 81,
        branches: 81,
        lines: 81,
      },
    },
  },
});
