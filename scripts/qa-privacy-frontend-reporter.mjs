import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { projectVitestCases } from './vitest-reporter.mjs';
import { FrontendDiagnosticCapture, frontendCanaries, privacyFrontendCases, frontendCaseFullName } from './qa-privacy-frontend-contract.mjs';

export function projectPrivacyFrontendCases(modules) {
  const tests = modules.flatMap(module => [...module.children.allTests()]);
  const projected = projectVitestCases(modules);
  return tests.map((test, i) => ({ ...projected[i], id: privacyFrontendCases.includes(test.name) &&
    test.fullName === frontendCaseFullName(test.name) ? test.name : 'INVALID' }));
}

export default class PrivacyFrontendReporter {
  constructor() { this.original = new FrontendDiagnosticCapture(1048576); }
  onInit(vitest) {
    const lifetime = globalThis[Symbol.for('crm052.frontend.builder.lifetime')];
    if (!lifetime || typeof lifetime.bindVitest !== 'function') throw new Error('PRIVACY_FRONTEND_VITEST_OWNER_MISSING');
    lifetime.bindVitest(vitest); // Public Reporter API gives the actual created Vitest object, not a report flag.
  }
  onUserConsoleLog(log) { this.original.value(log.content); } // RAM before any export; no forwarding to a default reporter.
  async onTestRunEnd(modules, errors, reason) {
    const key = Symbol.for('crm052.frontend.reporter');
    const previous = globalThis[key];
    if (previous) { previous.calls++; previous.complete = false; previous.invalid = true; throw new Error('PRIVACY_FRONTEND_DUPLICATE_REPORT'); }
    const state = globalThis[key] = { calls: 1, complete: false, invalid: false };
    const cases = projectPrivacyFrontendCases(modules);
    const values = Object.values(frontendCanaries(process.env.CRM_QA_PRIVACY_NONCE));
    const captureSafe = !errors.length && cases.length === privacyFrontendCases.length && cases.every(row => row.result === 'passed' && row.id !== 'INVALID')
      && new Set(cases.map(row => row.id)).size === privacyFrontendCases.length
      && this.original.clean(values, false);
    const report = { schema: 1, layer: 'CRM052_FRONTEND_MOCK_JSDOM', runId: process.env.CRM_QA_RUN_ID,
      reason: ['passed', 'failed', 'interrupted'].includes(reason) ? reason : 'failed', errors: errors.length, captureSafe, cases };
    const file = process.env.CRM_QA_REPORT_FILE, workspace = process.env.CRM_QA_PRIVACY_WORKSPACE;
    if (!file || !workspace || path.dirname(file) !== path.join(workspace, 'reports') || !/^units-[a-f0-9-]+\.json$/.test(path.basename(file)))
      throw new Error('PRIVACY_FRONTEND_REPORT_DESTINATION');
    await writeFile(file, JSON.stringify(report) + '\n', { flag: 'wx', mode: 0o600 });
    state.complete = true; // Live callback evidence in this Angular worker, not a launch/stop capability or a JSON authority flag.
  }
}
