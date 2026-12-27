import { createHash } from 'node:crypto';
import { json, owned, shaFile, cache, hash } from './qa-runtime.mjs';
import path from 'node:path';

export default class SafePlaywrightReporter {
  onBegin(config, suite) {
    this.tests = suite.allTests(); this.errors = 0;
    this.binding = this.verifyBrowser(config).then(() => true, () => false);
  }
  async verifyBrowser(config) {
    const executable = await owned(process.env.CRM_QA_BROWSER_EXECUTABLE || '');
    if (!executable.startsWith(path.join(cache, 'browsers') + path.sep) || config.projects.some(project => project.use.launchOptions?.executablePath !== executable)) throw new Error('Browser launch binding missing');
    const sha256 = await shaFile(executable);
    if (sha256 !== process.env.CRM_QA_BROWSER_SHA256) throw new Error('Browser launch binary differs from prepared binding');
    this.browser = { executableSha256: sha256, executableId: hash(path.relative(cache, executable).replaceAll(path.sep, '/')) };
  }
  onTestEnd(test, result) {
    if (result.status !== 'passed') {
      const locations = result.errors.flatMap(error => [...(error.stack || '').matchAll(/rate-limit\.spec\.ts:(\d+):(\d+)/g)].map(match => ({ line: +match[1], column: +match[2] })));
      const allowed = new Set(['toBe', 'toEqual', 'toBeVisible', 'toBeDisabled', 'toBeEnabled', 'toHaveCount', 'toBeGreaterThan', 'toMatch', 'toMatchObject', 'toHaveText', 'toHaveURL']);
      const matcher = result.errors.map(error => error.message?.match(/\.(to[A-Za-z]+)\(/)?.[1]).filter(value => allowed.has(value));
      result.qaDiagnostics = { locations, matcher };
      console.error(`[INCIDENCIA] Browser case ${result.status}; matcher=${matcher.join(',') || 'unknown'} source-lines=${locations.map(item => item.line).join(',') || 'unknown'}; payload withheld.`);
    }
  }
  onError() { this.errors++; console.error('[INCIDENCIA] Playwright error; raw error/HTTP payload withheld. Layer will fail.'); }
  async onEnd(result) {
    if (!(await this.binding)) {
      this.errors++;
      return { status: 'failed' };
    }
    const cases = this.tests.map(test => ({
      identity: createHash('sha256').update(test.title).digest('hex'),
      project: test.parent.project()?.name ?? 'chromium',
      outcome: test.outcome(), expected: test.expectedStatus,
      attempts: test.results.map(attempt => ({ status: attempt.status, retry: attempt.retry, durationMs: attempt.duration, diagnostics: attempt.qaDiagnostics })),
    }));
    const output = process.env.CRM_QA_REPORT_FILE;
    if (!output) throw new Error('Use the local validation runner for safe reports');
    await json(output, { layer: process.env.CRM_QA_LAYER, runId: process.env.CRM_QA_RUN_ID, status: result.status, errors: this.errors, browser: this.browser, cases });
  }
}
