import test from 'node:test';
import assert from 'node:assert/strict';
import { testCounters, source, direct, nativeOutcome, legacyManifest } from './ci-receipts.mjs';
import { digest } from './ci-contract.mjs';

const report = () => ({
  layer: 'backend-default', tests: 2, failures: 0, errors: 0, skipped: 0, valid: true,
  cases: [
    { class: 'com.Guimero.GestionTotal.ExampleTest', name: 'first', result: 'PASS' },
    { class: 'com.Guimero.GestionTotal.ExampleTest', name: 'second', result: 'PASS' },
  ],
});

test('backend receipts reconcile each case with counters and unique identities', () => {
  const observed = testCounters(report());
  assert.equal(observed.tests, 2);
  assert.equal(observed.failed, 0);
  assert.equal(observed.identitySha256.length, 2);
  const consistentFailure = report();
  consistentFailure.cases[1].result = 'FAIL';
  consistentFailure.failures = 1;
  consistentFailure.valid = false;
  assert.equal(testCounters(consistentFailure).failed, 1);
  for (const result of ['FAIL', 'ERROR', 'SKIPPED']) {
    const changed = report(); changed.cases[1].result = result;
    assert.throws(() => testCounters(changed));
  }
  for (const mutate of [
    value => { value.tests = 1; },
    value => { value.cases[1].name = value.cases[0].name; },
    value => { value.cases[1].unexpected = 'private'; },
    value => { value.valid = false; },
  ]) {
    const changed = report(); mutate(changed);
    assert.throws(() => testCounters(changed));
  }
});

test('source and direct-resource receipts reject unexpected nested fields', () => {
  const files = [{ file: 'src/example', sha256: 'a'.repeat(64) }];
  const origin = { head: 'a'.repeat(40), dirty: false, inventory: 'public-git-files-including-uncommitted',
    sha256: digest(JSON.stringify(files)), files };
  assert.doesNotThrow(() => source(origin));
  const changedFiles = [{ ...files[0], unexpected: 'private' }];
  assert.throws(() => source({ ...origin, files: changedFiles, sha256: digest(JSON.stringify(changedFiles)) }));
  const child = { resourceId: 'test', phase: 'CLOSED', controlHash: null, exited: true,
    streamClosed: true, pid: 123, exitCode: 0, signal: null, disposed: true,
    bindings: 1, closures: 1, failed: false, verified: true };
  const resources = { registeredResourcesClosed: true, resources: [child], diagnosticScope: 'registered-direct-resources-only' };
  assert.doesNotThrow(() => direct(resources));
  assert.throws(() => direct({ ...resources, resources: [{ ...child, unexpected: 'private' }] }));
});

test('native receipts bind selectors, cases and successful closure', () => {
  const files = [{ file: 'src/example', sha256: 'a'.repeat(64) }];
  const origin = { head: 'a'.repeat(40), dirty: false, inventory: 'public-git-files-including-uncommitted',
    sha256: digest(JSON.stringify(files)), files };
  const selector = 'business-api';
  const value = { schema: 1, run: 'run', selector, passed: true, result: 'PASS',
    summary: { schema: 1, selector, tests: 2, failed: 0, skipped: 0, complete: true, resourcesClosed: true,
      captureSafe: true, cancelled: false, stage: 'DONE', expectedStatus: 200, observedStatus: 200,
      failureCode: '', failureLine: 0, failureCategory: 0, failureType: '', failureBean: '',
      cases: { BA01: 'PASS', BA02: 'PASS' }, passed: true },
    exit: { code: 0, signal: null }, unknownOutput: false, stderrBytes: 0, timedOut: false,
    nativeFailure: false, cancelled: false, stable: true, source: origin, compiled: ['b'.repeat(64)],
    scope: selector, expectedCancellation: false, nativeOriginalExitCode: 0, races: [],
    negativeDatabaseObservations: [], captureFailures: [], routes: [], browserCase: null, browser: null,
    dockerRoute: { endpointKind: 'local', routeHost: '127.0.0.1', socketOverride: null, runnerId: null },
    controls: null, admission: null,
    direct: { registeredResourcesClosed: true, resources: [{ resourceId: 'test', phase: 'CLOSED',
      controlHash: 'c'.repeat(64), exited: true, streamClosed: true, pid: 123, exitCode: 0, signal: null,
      disposed: true, bindings: 1, closures: 1, failed: false, verified: true }],
      diagnosticScope: 'registered-direct-resources-only' },
    cleanup: { verified: true }, dockerCleanup: { verified: true, forced: false, remainingVolumes: 0,
      remainingNetworks: 0, observedResources: 0, observedAuxiliaries: 0 }, privacy: { verified: true },
    elapsedMs: 1, exitCode: 0, originalExitCode: 0, reportFailures: [], finishedAt: 'now' };
  assert.equal(nativeOutcome(value, selector, ['BA01', 'BA02']).passed, true);
  for (const mutate of [
    v => { v.selector = 'different'; },
    v => { v.summary.selector = 'different'; },
    v => { v.summary.cases.BA02 = 'FAIL'; },
    v => { v.summary.cases.BA02 = 'MISSING'; },
    v => { delete v.summary.cases.BA02; v.summary.cases.BA03 = 'PASS'; },
    v => { v.summary.failed = 1; },
    v => { v.summary.unexpected = 'private'; },
    v => { v.privacy.verified = false; },
    v => { v.direct.resources = []; },
    v => { v.cleanup.unexpected = 'private'; },
  ]) {
    const changed = structuredClone(value); mutate(changed);
    assert.throws(() => nativeOutcome(changed, selector, ['BA01', 'BA02']));
  }
});

test('legacy manifests reject extra fields in nested evidence', () => {
  const files = [{ file: 'src/example', sha256: 'a'.repeat(64) }];
  const child = { resourceId: 'test', phase: 'CLOSED', controlHash: null, exited: true,
    streamClosed: true, pid: 123, exitCode: 0, signal: null, disposed: true,
    bindings: 1, closures: 1, failed: false, verified: true };
  const manifest = { schema: 1, runId: 'run', startedAt: 'start', finishedAt: 'end', os: 'linux', arch: 'x64',
    command: 'backend', dockerApiOverride: null,
    layers: Object.fromEntries(['backend-default', 'mysql-it', 'frontend', 'e2e-mock', 'e2e-h2']
      .map(layer => [layer, { result: 'NO SOLICITADO' }])), result: 'INCOMPLETO',
    source: { head: 'a'.repeat(40), dirty: false, inventory: 'public-git-files-including-uncommitted',
      sha256: digest(JSON.stringify(files)), files },
    cleanup: { verified: true, processAbsence: true, inventoryComplete: true, orderedPoolClose: 'NOT_APPLICABLE',
      poolContexts: [], registeredResourcesClosed: true, resources: [child], diagnosticScope: 'registered-direct-resources-only',
      listenerCheck: 'NOT_APPLICABLE', poolClose: 'NOT_APPLICABLE', dockerCheck: 'NOT_APPLICABLE', forced: false, residue: [] },
    privacy: { checkedFiles: 1, policy: 'allowlisted-summary-no-raw-fixture-payload', verified: true },
    incidents: [], runtimeIdentities: [], processes: [], exitCode: 1, originalExitCode: 1, reportFailures: [] };
  assert.doesNotThrow(() => legacyManifest(manifest));
  const passingLayer = structuredClone(manifest);
  passingLayer.layers['backend-default'] = { result: 'PASS', tests: 2, originalExitCode: 0 };
  assert.doesNotThrow(() => legacyManifest(passingLayer));
  passingLayer.layers['backend-default'].unexpected = 'private';
  assert.throws(() => legacyManifest(passingLayer));
  for (const mutate of [
    value => { value.cleanup.unexpected = 'private'; },
    value => { value.cleanup.resources[0].unexpected = 'private'; },
    value => { value.privacy.unexpected = 'private'; },
    value => { value.layers['backend-default'].unexpected = 'private'; },
  ]) {
    const changed = structuredClone(manifest); mutate(changed);
    assert.throws(() => legacyManifest(changed));
  }
});
