// Versioned PRIVATE producer schemas, distinct from the public summary schema.
// Unknown variants/keys at any described node are rejected, never projected best-effort.
import { requireThat as need, integer, sha, digest } from './ci-contract.mjs';
import { parseIdentity } from './qa-runtime.mjs';

const text = v => need(typeof v === 'string' && v.length <= 16384);
const bool = v => need(typeof v === 'boolean');
const count = v => need(integer(v));
const hash = v => need(sha(v));
const literal = expected => v => need(v === expected);
const oneOf = values => v => need(values.includes(v));
const nullable = check => v => { if (v !== null) check(v); };
const array = check => v => { need(Array.isArray(v) && v.length <= 100000); v.forEach(check); };
const empty = v => { need(Array.isArray(v) && v.length === 0); };
function object(value, required, optional = {}) {
  need(value && typeof value === 'object' && !Array.isArray(value));
  need(Object.keys(required).every(k => Object.hasOwn(value, k)));
  for (const [key, child] of Object.entries(value)) {
    const check = Object.hasOwn(required, key) ? required[key]
      : Object.hasOwn(optional, key) ? optional[key] : undefined;
    need(typeof check === 'function'); check(child);
  }
}
const obj = (required, optional) => v => object(v, required, optional);
const exit = obj({ code: nullable(count), signal: nullable(text) });
const resource = obj({ resourceId: text, phase: text, controlHash: nullable(hash), exited: bool,
  streamClosed: bool, pid: nullable(count), exitCode: nullable(count), signal: nullable(text),
  disposed: bool, bindings: count, closures: count, failed: bool, verified: bool });
export const direct = obj({ registeredResourcesClosed: bool, resources: array(resource),
  diagnosticScope: literal('registered-direct-resources-only') });
const scopeFields = { registeredResourcesClosed: bool, resources: array(resource), diagnosticScope: literal('registered-direct-resources-only') };
const pool = obj({ pid: count, context: text, closed: bool });
const poolState = oneOf([true, false, 'NOT_APPLICABLE']);
const cleanup = obj({ verified: bool, processAbsence: bool, inventoryComplete: bool,
  orderedPoolClose: poolState, poolContexts: array(pool), ...scopeFields, listenerCheck: oneOf(['NOT_APPLICABLE', 'CLOSED', 'UNCONFIRMED']),
  poolClose: poolState, dockerCheck: oneOf(['NOT_APPLICABLE', 'SEPARATE_ID_CHECK_REQUIRED']), forced: bool, residue: array(text) });
const finalFailures = array(obj({ phase: text, code: text }));
export function source(value) {
  object(value, { head: text, dirty: nullable(bool), inventory: oneOf(['public-git-files-including-uncommitted', 'clean-source-copy-without-git']),
    sha256: hash, files: array(obj({ file: text, sha256: hash })) });
  need(value.sha256 === digest(JSON.stringify(value.files)));
  need(new Set(value.files.map(f => f.file)).size === value.files.length);
}
const coverageCounter = obj({ missed: count, covered: count, ratio: v => need(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) });
const coverageCounters = obj({ INSTRUCTION: coverageCounter, LINE: coverageCounter, BRANCH: coverageCounter });
export const coverage = obj({ scope: literal('default-only-not-IT'), minimum: literal(.81), counters: coverageCounters });
const ordinaryLayer = value => {
  if (value.result === 'PASS') {
    object(value, { result: literal('PASS'), tests: count, originalExitCode: count }, { coverage: coverageCounters, defaultExecutedOnce: bool });
  } else object(value, { result: oneOf(['NO EJECUTADO', 'NO SOLICITADO', 'RUNNING', 'FAIL', 'CANCELLED', 'INCOMPLETO']) },
    { startedAt: text, exitCode: count, detail: literal('shared-Maven-invocation-failed-see-safe-default-report') });
};
const dockerResource = obj({ container: text, session: nullable(text), anonymousVolumes: array(text) });
const dockerCleanup = obj({ verified: bool, processAbsence: bool, inventoryComplete: bool,
  orderedPoolClose: poolState, exclusiveResourcesRemaining: array(text), observed: array(dockerResource) });
const database = obj({ version: text, container: text, scope: text, identity: text });
const privacyLayer = value => {
  if (value.result !== 'PASS') { ordinaryLayer(value); return; }
  object(value, { result: literal('PASS'), backend: literal('runtime21-own-MySQL-loopback-mail'), tests: count,
    requests: count, database, cases: array(obj({ identity: text, status: oneOf(['PASS', 'INCOMPLETE']) })),
    source: obj({ sha256: hash }), snapshot: obj({ files: array(obj({ file: text, sha256: hash })) }),
    privacy: obj({ verified: bool, counters: obj({ total: count }) }) });
};
export function legacyManifest(value) {
  const allLayers = { 'backend-default': ordinaryLayer, 'mysql-it': ordinaryLayer, frontend: frontendLayerReceipt,
    'e2e-mock': value => browserLayerReceipt(value, 'e2e-mock'),
    'e2e-h2': value => browserLayerReceipt(value, 'e2e-h2') };
  object(value, { schema: literal(1), runId: text, startedAt: text, finishedAt: text, os: text, arch: literal('x64'), command: text,
    dockerApiOverride: nullable(text), layers: obj(allLayers, { 'privacy-backend': privacyLayer }), result: oneOf(['PASS', 'FAIL', 'INCOMPLETO', 'CANCELLED']),
    source, cleanup, privacy: obj({ checkedFiles: count, policy: literal('allowlisted-summary-no-raw-fixture-payload'), verified: bool }),
    incidents: array(obj({ at: text, type: text }, { cause: text, counters: obj({ total: count }) })),
    runtimeIdentities: array(text), processes: array(obj({ executable: text, pid: count, code: nullable(count), signal: nullable(text), finishedAt: text })),
    exitCode: count, originalExitCode: count, reportFailures: finalFailures }, {
    phase: text, activeLayer: text, lockSha256: hash, installationSha256: hash, browser: browserDescriptorReceipt,
    node: obj({ node: text, npm: text }), java: obj({ java: text, javac: text }),
    maven: obj({ version: literal('3.9.16'), cache: text, archive: obj({ format: text, url: text, sha256: hash, sha512: text, source: text }) }),
    docker: obj({ daemon: literal('linux'), mysqlImage: literal('mysql:8.0.36'), minimumApi: text, daemonId: hash,
      endpointKind: text, routeHost: text }, { sha256: hash }), dockerCleanup,
    error: obj({ cause: text, phase: text, originalExitCode: nullable(count), signal: nullable(text), cleanupFailure: nullable(literal('RECORDED')) }),
  });
}
export function testCounters(report) {
  object(report, { layer: oneOf(['backend-default', 'mysql-it']), tests: count, failures: count,
    errors: count, skipped: count, valid: bool, cases: array(obj({ class: text, name: text, result: oneOf(['PASS', 'FAIL', 'ERROR', 'SKIPPED']) })) });
  need(report.tests > 0 && report.tests === report.cases.length);
  const identities = new Set(), counts = { PASS: 0, FAIL: 0, ERROR: 0, SKIPPED: 0 };
  for (const c of report.cases) {
    need(/^com\.Guimero\.GestionTotal\.[A-Za-z0-9_.$]+$/.test(c.class) && /^[A-Za-z0-9_]+$/.test(c.name));
    const id = `${c.class}#${c.name}`; need(!identities.has(id)); identities.add(id); counts[c.result]++;
  }
  need(counts.FAIL === report.failures && counts.ERROR === report.errors && counts.SKIPPED === report.skipped);
  need(report.valid === (counts.PASS === report.tests));
  return { tests: report.tests, failed: counts.FAIL + counts.ERROR, skipped: counts.SKIPPED,
    identitySha256: [...identities].map(digest) };
}
// The producer hashes each test's full name. This detects duplicate identities,
// but is not an independent inventory of all source test modules.
export function frontendTestReceipt(report, runId) {
  object(report, { layer: literal('frontend'), runId: text, reason: literal('passed'), errors: count,
    cases: array(obj({ identity: hash, result: literal('passed'), durationMs: value =>
      need(typeof value === 'number' && Number.isFinite(value) && value >= 0) })) });
  need(report.runId === runId && report.errors === 0 && report.cases.length > 0);
  const identities = report.cases.map(entry => entry.identity);
  need(new Set(identities).size === identities.length);
  return { tests: identities.length, failed: 0, skipped: 0, identitySha256: identities };
}
export function frontendCoverageReceipt(report) {
  const percentage = value => need(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100);
  const metric = value => {
    object(value, { total: count, covered: count, skipped: count, pct: percentage });
    need(value.covered <= value.total && value.skipped === 0);
    const expected = value.total === 0 ? 100 : Math.floor(10000 * value.covered / value.total) / 100;
    need(value.pct === expected);
  };
  const optionalBranchMetric = value => {
    if (value?.pct !== 'Unknown') return metric(value);
    object(value, { total: literal(0), covered: literal(0), skipped: literal(0), pct: literal('Unknown') });
  };
  object(report, { scope: literal('frontend-only'), minimum: literal(81),
    counters: obj({ statements: metric, branches: metric, functions: metric, lines: metric }, { branchesTrue: optionalBranchMetric }) });
  return ['statements', 'branches', 'lines'].map(key => {
    const item = report.counters[key]; need(item.total > 0 && item.pct >= 81);
    return Math.round(item.pct * 100);
  });
}
export function frontendLayerReceipt(value) {
  if (value.result !== 'PASS') return ordinaryLayer(value);
  object(value, { result: literal('PASS'), tests: count, buildExitCode: literal(0), coverage: counters =>
    frontendCoverageReceipt({ scope: 'frontend-only', minimum: 81, counters }) });
  need(value.tests > 0);
}
export function frontendOutcome(manifest, report, coverage, runId, expectedLock) {
  const layer = manifest.layers.frontend;
  frontendLayerReceipt(layer);
  need(sha(expectedLock) && manifest.lockSha256 === expectedLock && sha(manifest.installationSha256)
    && manifest.result === 'PASS' && manifest.originalExitCode === 0 && manifest.reportFailures.length === 0
    && manifest.cleanup.verified === true && manifest.privacy.verified === true);
  const result = frontendTestReceipt(report, runId), percentages = frontendCoverageReceipt(coverage);
  need(layer.result === 'PASS' && layer.tests === result.tests
    && JSON.stringify(layer.coverage) === JSON.stringify(coverage.counters));
  return { ...result, coverage: percentages };
}
export function browserTestReceipt(report, layer, runId, expectedIds, expectedBrowser) {
  need(['e2e-mock', 'e2e-h2'].includes(layer));
  const browser = obj({ executableSha256: hash, executableId: hash });
  const attempt = obj({ status: literal('passed'), retry: literal(0), durationMs: value =>
    need(typeof value === 'number' && Number.isFinite(value) && value >= 0) });
  object(report, { layer: literal(layer), runId: text, status: literal('passed'), errors: literal(0), browser,
    cases: array(obj({ identity: hash, project: literal('chromium'), outcome: literal('expected'),
      expected: literal('passed'), attempts: array(attempt) })) });
  browser(expectedBrowser);
  const expectedCount = layer === 'e2e-h2' ? 2 : 9;
  need(report.runId === runId && Array.isArray(expectedIds) && expectedIds.length === expectedCount
    && expectedIds.every(sha) && new Set(expectedIds).size === expectedCount
    && report.cases.length === expectedCount && report.cases.every(entry => entry.attempts.length === 1)
    && report.browser.executableSha256 === expectedBrowser.executableSha256
    && report.browser.executableId === expectedBrowser.executableId);
  const identities = report.cases.map(entry => entry.identity);
  need(new Set(identities).size === expectedCount
    && JSON.stringify([...identities].sort()) === JSON.stringify([...expectedIds].sort()));
  return { tests: expectedCount, failed: 0, skipped: 0, identitySha256: identities };
}
export function browserFixtureCleanup(value, layer, runtime, runId) {
  need(['e2e-mock', 'e2e-h2'].includes(layer));
  cleanup(value);
  need(value.verified && value.processAbsence && value.inventoryComplete && value.registeredResourcesClosed
    && value.listenerCheck === 'CLOSED'
    && value.dockerCheck === 'NOT_APPLICABLE' && !value.forced && value.residue.length === 0
    && value.resources.length > 0 && value.resources.every(item => item.verified && item.exited
      && item.streamClosed && item.disposed && !item.failed));
  object(runtime, { identities: array(text), processes: array(obj({ executable: text, pid: count,
    code: nullable(count), signal: nullable(text), finishedAt: text })) });
  const events = runtime.identities.map(line => { const event = parseIdentity(line); need(event); return event; });
  const pids = value.resources.map(item => item.pid);
  need(pids.every(pid => Number.isSafeInteger(pid) && pid > 0) && new Set(pids).size === pids.length
    && new Set(value.resources.map(item => item.resourceId)).size === value.resources.length
    && pids.length === (layer === 'e2e-h2' ? 2 : 1) && runtime.processes.length === pids.length
    && value.resources.every(resource => resource.phase === 'CLOSED' && resource.bindings === 1 && resource.closures === 1
      && resource.signal === null && runtime.processes.some(process => process.pid === resource.pid
        && process.code === resource.exitCode && process.signal === null))
    && events.some(event => event.type === 'CRM_QA_FRONTEND' && event.fields.port === '4200'));
  const frontendEvents = events.filter(event => event.type === 'CRM_QA_FRONTEND_SOURCE' && event.fields.run === runId);
  need(frontendEvents.length > 0 && frontendEvents.every(event => event.fields.pid === frontendEvents[0].fields.pid)
    && value.resources.some(resource => resource.pid === Number(frontendEvents[0].fields.pid) && resource.exitCode === 0));
  if (layer === 'e2e-mock') {
    need(value.orderedPoolClose === 'NOT_APPLICABLE' && value.poolClose === 'NOT_APPLICABLE'
      && value.poolContexts.length === 0);
    return;
  }
  const ready = events.filter(event => event.type === 'CRM_QA_READY' && event.fields.run === runId
    && event.fields.profile === 'ddos-e2e' && event.fields.db === 'H2');
  need(ready.length === 1 && pids.length >= 2 && value.orderedPoolClose === true && value.poolClose === true);
  const pid = Number(ready[0].fields.pid);
  need(frontendEvents.every(event => Number(event.fields.pid) !== pid)
    && value.resources.some(item => item.pid === pid && [0, 130].includes(item.exitCode))
    && value.poolContexts.length > 0 && value.poolContexts.every(context => context.pid === pid && context.closed));
  for (const context of value.poolContexts) {
    const matching = (event, type) => event.type === type && event.fields.run === runId
      && Number(event.fields.pid) === pid && event.fields.context === context.context;
    const opened = events.findIndex(event => matching(event, 'CRM_QA_CONTEXT'));
    const closed = events.findIndex(event => matching(event, 'CRM_QA_CLOSED'));
    need(opened >= 0 && closed > opened);
  }
}
export function browserLayerReceipt(value, layer) {
  need(['e2e-mock', 'e2e-h2'].includes(layer));
  if (value.result !== 'PASS') return ordinaryLayer(value);
  const h2 = layer === 'e2e-h2';
  object(value, { result: literal('PASS'), tests: literal(h2 ? 2 : 9),
    backend: literal(h2 ? 'runtime21-own-H2-noop-mail' : 'not-used-mock-API') });
}
export function browserDescriptorReceipt(value) {
  object(value, { playwright: text, chromium: text, executable: text, executableSha256: hash, executableId: hash });
  const parts = value.executable.split('/');
  need(parts.length >= 2 && parts[0] === 'browsers'
    && parts.every(part => part !== '' && part !== '.' && part !== '..' && !/[\\\x00-\x1f]/.test(part))
    && value.executableId === digest(value.executable));
  return { executableSha256: value.executableSha256, executableId: value.executableId };
}
export function browserSourceCases(sourceText, layer) {
  need(typeof sourceText === 'string' && ['e2e-mock', 'e2e-h2'].includes(layer));
  const identities = [...sourceText.matchAll(/test\(['"]([^'"\n]+)['"]/g)].map(match => digest(match[1])).sort();
  const expectedCount = layer === 'e2e-h2' ? 2 : 9;
  need(identities.length === expectedCount && new Set(identities).size === expectedCount);
  return identities;
}
export function browserOutcome(manifest, report, fixture, runtime, sourceText, layer, runId, expectedLock) {
  const layerReceipt = manifest.layers[layer];
  browserLayerReceipt(layerReceipt, layer);
  need(layerReceipt.result === 'PASS' && sha(expectedLock) && manifest.lockSha256 === expectedLock
    && sha(manifest.installationSha256) && manifest.result === 'PASS' && manifest.originalExitCode === 0
    && manifest.reportFailures.length === 0 && manifest.cleanup.verified && manifest.privacy.verified);
  const browser = browserDescriptorReceipt(manifest.browser), ids = browserSourceCases(sourceText, layer);
  const result = browserTestReceipt(report, layer, runId, ids, browser);
  need(result.tests === layerReceipt.tests);
  browserFixtureCleanup(fixture, layer, runtime, runId);
  return result;
}
const businessDockerCleanup = obj({ verified: bool, forced: bool, remainingVolumes: count, remainingNetworks: count,
  observedResources: count, observedAuxiliaries: count });
const browserSummary = obj({ schema: literal(1), caseId: text, passed: bool, resourcesClosed: bool, captureSafe: bool,
  cancelled: bool, requests: count, injectedFailure: bool, probeReached: bool, consoleEvents: count }, {
  installationSha256: hash, failureLine: count, browserProcess: obj({ pid: count, exitCode: nullable(count), signal: nullable(text) }),
});
const browser = obj({ exit, summary: browserSummary, probeAccepted: bool, transportVerified: bool, passed: bool });
const nativeSummary = obj({ schema: literal(1), selector: text, tests: count, failed: count, skipped: count, complete: bool,
  resourcesClosed: bool, captureSafe: bool, cancelled: bool, stage: text, expectedStatus: count, observedStatus: count,
  failureCode: text, failureLine: count, failureCategory: count, failureType: text, failureBean: text,
  cases: v => { need(v && typeof v === 'object' && !Array.isArray(v)); Object.values(v).forEach(oneOf(['PASS', 'FAIL', 'MISSING'])); }, passed: bool });
export function businessEvidence(value) {
  object(value, { schema: literal(1), run: text, selector: text, passed: bool, result: oneOf(['PASS', 'INCOMPLETO', 'CANCELLED']),
    summary: nativeSummary, exit, unknownOutput: bool, stderrBytes: count, timedOut: bool, nativeFailure: bool, cancelled: bool,
    stable: bool, source, compiled: array(hash), scope: text, expectedCancellation: bool, nativeOriginalExitCode: nullable(count),
    races: array(obj({ id: text, left: count, right: count, rows: count, orphans: count, state: count })),
    negativeDatabaseObservations: array(obj({ preserved: bool })), captureFailures: array(obj({ sink: text, state: text, kinds: count, sqlErrors: count })),
    routes: array(obj({ container: text, host: text, mapped: count, jdbc: count, relay: bool })), browserCase: nullable(text), browser: nullable(browser),
    dockerRoute: obj({ endpointKind: text, routeHost: text, socketOverride: nullable(text), runnerId: nullable(text) }),
    controls: nullable(obj({ run: text, sourceSha256: hash, passed: bool, stopRun: nullable(text), restartStopRun: nullable(text) })),
    admission: nullable(obj({ tests: count, passed: bool, scope: literal('NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP') })),
    direct, cleanup: obj({ verified: bool }), dockerCleanup: businessDockerCleanup, privacy: obj({ verified: bool }),
    elapsedMs: count, exitCode: count, originalExitCode: count, reportFailures: finalFailures, finishedAt: text });
}

export function nativeOutcome(e, selector, ids, { technicalCancellation = false, technicalBrowser = null } = {}) {
  businessEvidence(e);
  need(e.selector === selector && e.summary.selector === selector);
  need(Object.keys(e.summary.cases).join() === ids.join());
  const statuses = Object.values(e.summary.cases), failed = statuses.filter(s => s === 'FAIL').length;
  need(e.summary.tests === ids.length && e.summary.failed === failed && e.summary.skipped === 0);
  const allPass = statuses.every(s => s === 'PASS');
  let detailPass = e.summary.complete && e.summary.resourcesClosed && e.summary.captureSafe && allPass;
  if (technicalBrowser !== null) {
    need(['FAILURE', 'CANCEL'].includes(technicalBrowser) && !technicalCancellation && !e.expectedCancellation
      && e.scope === `BROWSER_${technicalBrowser}_CONTROL_NOT_BUSINESS_PASS` && !e.summary.cancelled
      && !e.summary.passed && e.summary.failed === 1 && statuses.every(s => s === 'FAIL') && e.exit.code === 1);
    const b = e.browser;
    need(b && b.transportVerified && !b.passed && !b.exit.signal && !b.summary.passed && b.summary.resourcesClosed && b.summary.captureSafe
      && b.summary.caseId === e.browserCase);
    need(technicalBrowser === 'FAILURE'
      ? b.exit.code === 1 && b.summary.injectedFailure && !b.summary.probeReached && !b.summary.cancelled
      : b.exit.code === 130 && !b.summary.injectedFailure && b.summary.probeReached && b.summary.cancelled && b.probeAccepted);
    detailPass = e.summary.complete && e.summary.resourcesClosed && e.summary.captureSafe;
  } else if (technicalCancellation) {
    // These are successful STOP controls, NOT successful business requests/native exit0.
    need(e.expectedCancellation && e.scope === 'NATIVE_CONTROL_EXPECTED_CANCEL_NOT_BUSINESS_PASS'
      && e.summary.cancelled && !e.summary.passed && e.exit.code === 130);
  } else {
    need(!e.expectedCancellation && e.scope === selector && !e.summary.cancelled);
    need(e.summary.passed === detailPass);
    if (e.browser !== null) need(e.browser.transportVerified && !e.browser.exit.signal
      && e.browser.passed === (e.browser.exit.code === 0 && e.browser.summary.passed && e.browser.summary.resourcesClosed
        && e.browser.summary.captureSafe && !e.browser.summary.cancelled));
    detailPass &&= e.browser === null || e.browser.passed && e.browser.summary.caseId === e.browserCase;
  }
  const transport = !e.exit.signal && e.exit.code === e.nativeOriginalExitCode && !e.unknownOutput && !e.stderrBytes
    && !e.timedOut && !e.nativeFailure && !e.cancelled && e.stable && !e.captureFailures.length && !e.reportFailures.length;
  const closed = e.cleanup.verified && e.direct.registeredResourcesClosed && e.direct.resources.length > 0
    && e.direct.resources.every(r => r.verified)
    && e.dockerCleanup.verified && !e.dockerCleanup.forced && e.privacy.verified;
  const candidate = detailPass && transport && closed && (technicalCancellation || technicalBrowser !== null || e.exit.code === 0);
  need(e.passed === (candidate && e.result === 'PASS' && e.exitCode === 0));
  if (e.passed) need(e.originalExitCode === 0);
  return { passed: e.passed, failed, missing: statuses.filter(s => s === 'MISSING').length, closed };
}
