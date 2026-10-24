// Pure CRM-052 selection/capture contract. No filesystem, process, browser or application effects.
export const privacyFrontendSuite = 'CRM052 frontend privacy mock-jsdom';
export const privacyFrontendCases = Object.freeze(Array.from({ length: 25 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`));
export const privacyFrontendModes = Object.freeze(['prebound-stop', 'builder-failure', 'builder-stop', 'units']);
export function frontendCheck(value, code = 'PRIVACY_FRONTEND_ASSERTION') { if (!value) throw new Error(code); }
export function frontendCaseFullName(id) {
  frontendCheck(privacyFrontendCases.includes(id), 'PRIVACY_FRONTEND_CASE_IDENTITY');
  return `${privacyFrontendSuite} > ${id}`;
}
export function frontendCanaries(nonce) {
  frontendCheck(typeof nonce === 'string' && /^[a-f0-9]{32}$/.test(nonce), 'PRIVACY_FRONTEND_NONCE');
  return Object.freeze({ email: `p${nonce}@example.invalid`, password: `Pw-${nonce}!`, username: `u${nonce.slice(0, 12)}`,
    body: `private-body-${nonce}`, access: `eyJ${nonce}.${nonce}.${nonce}`, refresh: `refresh-${nonce}`, verification: `verify-${nonce}` });
}
export class FrontendDiagnosticCapture {
  constructor(limit = 65536) {
    frontendCheck(Number.isSafeInteger(limit) && limit > 0 && limit <= 1048576, 'PRIVACY_FRONTEND_CAPTURE_LIMIT');
    this.limit = limit; this.bytes = 0; this.events = 0; this.invalid = false; this.parts = [];
  }
  text(text) {
    if (this.invalid) return;
    if (typeof text !== 'string' || text.length > this.limit - this.bytes) { this.invalid = true; return; }
    const size = new TextEncoder().encode(text).length;
    if (size > this.limit - this.bytes) { this.invalid = true; return; }
    this.bytes += size; this.parts.push(text);
  }
  value(value) {
    this.events++; let nodes = 0; const seen = new Set();
    const visit = (item, depth) => {
      if (this.invalid) return;
      if (depth > 8 || ++nodes > 1024) { this.invalid = true; return; }
      if (item === null || (typeof item !== 'object' && typeof item !== 'function')) { this.text(String(item)); return; }
      if (seen.has(item)) { this.invalid = true; return; } seen.add(item);
      // HttpHeaders keeps values behind a lazy initializer; capture actual original values, not just enumerable fields.
      if (typeof item.keys === 'function' && typeof item.getAll === 'function') {
        const keys = item.keys(); if (!Array.isArray(keys) || keys.length > 128) { this.invalid = true; return; }
        for (const key of keys) { this.text(key); visit(item.getAll(key), depth + 1); }
      } else {
        const keys = Object.getOwnPropertyNames(item); if (keys.length > 128) { this.invalid = true; return; }
        for (const key of keys) { this.text(key); visit(item[key], depth + 1); }
      }
      seen.delete(item);
    };
    try { visit(value, 0); } catch { this.invalid = true; }
  }
  utf8(bytes) {
    this.events++;
    try {
      if (!(bytes instanceof Uint8Array) || bytes.length > this.limit - this.bytes) { this.invalid = true; return; }
      this.text(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch { this.invalid = true; }
  }
  clean(values, requireEvent = true) {
    if (this.invalid || requireEvent && !this.events || !Array.isArray(values) || !values.length) return false;
    const text = this.parts.join('\n');
    return values.every(value => typeof value === 'string' && value.length >= 4 &&
      [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)].every(variant => !text.includes(variant)));
  }
}
export function validateFrontendReport(report, runId) {
  const keys = ['schema', 'layer', 'runId', 'reason', 'errors', 'captureSafe', 'cases'];
  frontendCheck(report && Object.keys(report).sort().join() === keys.sort().join() && report.schema === 1 &&
    report.layer === 'CRM052_FRONTEND_MOCK_JSDOM' && report.runId === runId && report.reason === 'passed' && report.errors === 0 &&
    report.captureSafe === true && Array.isArray(report.cases) && report.cases.length === privacyFrontendCases.length, 'PRIVACY_FRONTEND_REPORT_REJECTED');
  const ids = [];
  for (const row of report.cases) {
    frontendCheck(row && Object.keys(row).sort().join() === 'durationMs,id,identity,result' && privacyFrontendCases.includes(row.id) &&
      /^[a-f0-9]{64}$/.test(row.identity) && row.result === 'passed' && Number.isFinite(row.durationMs) && row.durationMs >= 0,
    'PRIVACY_FRONTEND_REPORT_REJECTED'); ids.push(row.id);
  }
  frontendCheck(new Set(ids).size === ids.length && ids.sort().join() === [...privacyFrontendCases].sort().join(), 'PRIVACY_FRONTEND_REPORT_REJECTED');
  return report;
}
export function projectFrontendChild(summary) {
  const fields = 'builderStopped,cancelled,captureSafe,failed,injectedFailure,lifecycle,native,passed,resourceClosed,scenario,scheduled,schema';
  if (!summary || Object.keys(summary).sort().join() !== fields || summary.schema !== 1 || !privacyFrontendModes.includes(summary.scenario) ||
    !['passed', 'resourceClosed', 'captureSafe', 'cancelled', 'failed', 'scheduled', 'builderStopped', 'injectedFailure'].every(key => typeof summary[key] === 'boolean')) return null;
  if (summary.native !== null && (!summary.native || Object.keys(summary.native).sort().join() !== 'closed,errors,processes,threads' ||
    typeof summary.native.closed !== 'boolean' || !['errors', 'processes', 'threads'].every(key => Number.isSafeInteger(summary.native[key]) && summary.native[key] >= 0 && summary.native[key] <= 128))) return null;
  if (summary.lifecycle !== null && !projectFrontendLifecycle(summary.lifecycle)) return null;
  return { ...summary, native: summary.native && { ...summary.native }, lifecycle: summary.lifecycle && { ...summary.lifecycle } };
}
export function projectFrontendLifecycle(value) {
  const fields = 'closeVerified,disposalFailed,iteratorClosed,jobClosed,jobOutputs,loggerErrors,outputs,producerFailed,started,terminalSuccess,vitestClosed,vitestCreated';
  if (!value || Object.keys(value).sort().join() !== fields ||
    !['closeVerified', 'disposalFailed', 'iteratorClosed', 'jobClosed', 'producerFailed', 'started', 'terminalSuccess'].every(key => typeof value[key] === 'boolean') ||
    !['jobOutputs', 'loggerErrors', 'outputs', 'vitestClosed', 'vitestCreated'].every(key => Number.isSafeInteger(value[key]) && value[key] >= 0 && value[key] <= 128)) return null;
  return { ...value };
}
export function validateFrontendChild(summary, scenario, exit) {
  frontendCheck(projectFrontendChild(summary) && summary.scenario === scenario && privacyFrontendModes.includes(scenario) && !exit.signal &&
    summary.resourceClosed && summary.captureSafe, 'PRIVACY_FRONTEND_CHILD_REJECTED');
  if (scenario === 'prebound-stop') {
    frontendCheck(exit.code === 130 && summary.cancelled && !summary.failed && !summary.scheduled && !summary.passed && summary.native === null && summary.lifecycle === null, 'PRIVACY_FRONTEND_CHILD_REJECTED');
  } else {
    const native = summary.native, lifecycle = summary.lifecycle;
    frontendCheck(summary.scheduled && summary.builderStopped && native && Object.keys(native).sort().join() === 'closed,errors,processes,threads' && native.closed === true &&
      ['errors', 'processes', 'threads'].every(key => Number.isSafeInteger(native[key]) && native[key] >= 0 && native[key] <= 128) && native.errors === 0, 'PRIVACY_FRONTEND_CHILD_REJECTED');
    frontendCheck(lifecycle?.closeVerified && lifecycle.iteratorClosed && lifecycle.jobClosed && !lifecycle.disposalFailed && !lifecycle.producerFailed && !lifecycle.loggerErrors &&
      lifecycle.vitestCreated === lifecycle.vitestClosed, 'PRIVACY_FRONTEND_CHILD_REJECTED');
    if (scenario === 'units') frontendCheck(exit.code === 0 && summary.passed && !summary.cancelled && !summary.failed && !summary.injectedFailure &&
      native.threads > 0 && native.processes > 0 && !native.errors && lifecycle.started && lifecycle.outputs > 0 && lifecycle.jobOutputs > 0 && lifecycle.terminalSuccess && lifecycle.vitestCreated > 0, 'PRIVACY_FRONTEND_CHILD_REJECTED');
    else if (scenario === 'builder-stop') frontendCheck(exit.code === 130 && summary.cancelled && !summary.failed && !summary.passed && !summary.injectedFailure, 'PRIVACY_FRONTEND_CHILD_REJECTED');
    else frontendCheck(exit.code === 1 && !summary.cancelled && !summary.failed && !summary.passed && summary.injectedFailure, 'PRIVACY_FRONTEND_CHILD_REJECTED');
  }
  return summary;
}
// Stop is awaited once, but is NOT a Vitest disposal proof; FrontendBuilderLifetime independently awaits the real owner.
export async function closeFrontendBuilder(run, state, timeoutMs = 15000) {
  if (!run) return;
  if (!state.promise) {
    let timer;
    state.promise = Promise.race([Promise.resolve().then(() => run.stop()), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('PRIVACY_FRONTEND_BUILDER_CLOSE_UNCONFIRMED')), timeoutMs);
    })]).finally(() => clearTimeout(timer));
  }
  return state.promise;
}
