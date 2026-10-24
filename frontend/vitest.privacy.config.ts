import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { preserveSymlinks: true }, // The owned copy rejects links; avoid Vite's Windows `net use` discovery without allowing shell launches.
  test: {
    environment: 'jsdom',
    pool: 'threads', maxWorkers: 1, fileParallelism: false, isolate: true,
    retry: 0, reporters: ['../scripts/qa-privacy-frontend-reporter.mjs'],
    coverage: { enabled: false }, // Focal only. The existing full-layer thresholds/config remain unchanged.
    browser: { enabled: false },
  },
});
