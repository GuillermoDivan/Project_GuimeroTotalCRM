import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    pool: 'threads', maxWorkers: 1, fileParallelism: false, isolate: true,
    retry: 0, reporters: ['../scripts/qa-privacy-frontend-reporter.mjs'],
    coverage: { enabled: false }, // Focal only. The existing full-layer thresholds/config remain unchanged.
    browser: { enabled: false },
  },
});
