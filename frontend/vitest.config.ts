import path from 'node:path';
import { defineConfig } from 'vitest/config';

const run = process.env['CRM_QA_RUN_ID'];
const qaReport = process.env['CRM_QA_REPORT_FILE'];
const qaDir = run && /^\d{17}-[a-f0-9-]{36}$/.test(run)
  ? path.resolve(import.meta.dirname, '../reports/test-runs', run, 'frontend')
  : undefined;
if (qaReport && (!qaDir || qaReport !== path.join(qaDir, 'tests.json'))) {
  throw new Error('Unexpected test report directory');
}

export default defineConfig({
  test: {
    ...(process.env['CRM_QA_REPORT_FILE'] ? { reporters: ['../scripts/vitest-reporter.mjs'] } : {}),
    coverage: {
      provider: 'v8',
      ...(qaReport && qaDir ? { reportsDirectory: path.join(qaDir, 'coverage') } : {}),
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        statements: 81,
        branches: 81,
        lines: 81,
      },
    },
  },
});
