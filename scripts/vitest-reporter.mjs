import { createHash } from 'node:crypto';
import { json } from './qa-runtime.mjs';

export default class SafeVitestReporter {
  async onTestRunEnd(modules, errors, reason) {
    const cases = modules.flatMap(module => [...module.children.allTests()].map(test => ({
      identity: createHash('sha256').update(test.fullName).digest('hex'),
      result: test.result().state,
      durationMs: test.diagnostic()?.duration ?? 0,
    })));
    const output = process.env.CRM_QA_REPORT_FILE;
    if (!output) throw new Error('Use the local validation runner for safe reports');
    await json(output, { layer: 'frontend', runId: process.env.CRM_QA_RUN_ID, reason, errors: errors.length, cases });
  }
}
