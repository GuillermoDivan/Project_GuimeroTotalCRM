// Versioned PRIVATE producer schemas, distinct from the public summary schema.
// Unknown variants/keys at any described node are rejected, never projected best-effort.
import { requireThat as need, integer, sha, digest } from './ci-contract.mjs';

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
  const allLayers = { 'backend-default': ordinaryLayer, 'mysql-it': ordinaryLayer, frontend: ordinaryLayer,
    'e2e-mock': ordinaryLayer, 'e2e-h2': ordinaryLayer };
  object(value, { schema: literal(1), runId: text, startedAt: text, finishedAt: text, os: text, arch: literal('x64'), command: text,
    dockerApiOverride: nullable(text), layers: obj(allLayers, { 'privacy-backend': privacyLayer }), result: oneOf(['PASS', 'FAIL', 'INCOMPLETO', 'CANCELLED']),
    source, cleanup, privacy: obj({ checkedFiles: count, policy: literal('allowlisted-summary-no-raw-fixture-payload'), verified: bool }),
    incidents: array(obj({ at: text, type: text }, { cause: text, counters: obj({ total: count }) })),
    runtimeIdentities: array(text), processes: array(obj({ executable: text, pid: count, code: nullable(count), signal: nullable(text), finishedAt: text })),
    exitCode: count, originalExitCode: count, reportFailures: finalFailures }, {
    phase: text, activeLayer: text, node: obj({ node: text, npm: text }), java: obj({ java: text, javac: text }),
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
  const closed = e.cleanup.verified && e.direct.registeredResourcesClosed && e.direct.resources.every(r => r.verified)
    && e.dockerCleanup.verified && !e.dockerCleanup.forced && e.privacy.verified;
  const candidate = detailPass && transport && closed && (technicalCancellation || technicalBrowser !== null || e.exit.code === 0);
  need(e.passed === (candidate && e.result === 'PASS' && e.exitCode === 0));
  if (e.passed) need(e.originalExitCode === 0);
  return { passed: e.passed, failed, missing: statuses.filter(s => s === 'MISSING').length, closed };
}
