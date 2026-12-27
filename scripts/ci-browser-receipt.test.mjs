import test from 'node:test';
import assert from 'node:assert/strict';
import * as receipts from './ci-receipts.mjs';
import { createHash } from 'node:crypto';
import { browserAuditPassed } from './ci-validation.mjs';

test('local browser validation requires both inventories, an audit and confirmed cleanup', () => {
  const check = (layer, tests) => ({
    cleanup: true, exportable: true,
    row: { layer, required: true, status: 'PASSED', reason: 'NONE', exitCode: 0, tests, failed: 0, skipped: 0,
      identitySha256: Array.from({ length: tests }, (_, i) => createHash('sha256').update(layer + i).digest('hex')) },
  });
  const checks = [check('e2e-mock', 9), check('e2e-h2', 2), check('secret-scan', 0)];
  assert.equal(browserAuditPassed(checks), true);
  assert.equal(browserAuditPassed(checks.slice(0, 2)), false);
  assert.equal(browserAuditPassed([checks[0], checks[0], checks[2]]), false);
  for (const mutate of [
    value => { value[0].cleanup = false; },
    value => { value[0].row.skipped = 1; },
    value => { value[1].row.identitySha256.fill('a'.repeat(64)); },
    value => { value[2].exportable = false; },
    value => { value[2].row.status = 'INCOMPLETE'; },
    value => { value[2].row.failed = 1; },
  ]) {
    const value = structuredClone(checks);
    mutate(value);
    assert.equal(browserAuditPassed(value), false);
  }
});

const run = '20261202000000000-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ids = ['a'.repeat(64), 'b'.repeat(64)];
const browser = { executableSha256: 'c'.repeat(64), executableId: 'd'.repeat(64) };
const report = () => ({ layer: 'e2e-h2', runId: run, status: 'passed', errors: 0, browser: { ...browser },
  cases: ids.map(identity => ({ identity, project: 'chromium', outcome: 'expected', expected: 'passed',
    attempts: [{ status: 'passed', retry: 0, durationMs: 1 }] })) });

test('admits browser cases only when bound to the expected source and executable', () => {
  assert.equal(typeof receipts.browserTestReceipt, 'function');
  assert.deepEqual(receipts.browserTestReceipt(report(), 'e2e-h2', run, ids, browser),
    { tests: 2, failed: 0, skipped: 0, identitySha256: ids });
});

test('rejects changed runs, browsers, inventories and retries', () => {
  const wrongRun = report(); wrongRun.runId = 'other';
  const wrongBrowser = report(); wrongBrowser.browser.executableId = 'e'.repeat(64);
  const wrongCase = report(); wrongCase.cases[1].identity = ids[0];
  const retried = report(); retried.cases[0].attempts[0].retry = 1;
  const extra = report(); extra.cases[0].unexpected = true;
  const skipped = report(); skipped.cases[0].attempts[0].status = 'skipped';
  const repeated = report(); repeated.cases[0].attempts.push({ ...repeated.cases[0].attempts[0] });
  const wrongProject = report(); wrongProject.cases[0].project = 'firefox';
  const absent = report(); absent.cases.pop();
  const interrupted = report(); interrupted.status = 'interrupted';
  for (const value of [wrongRun, wrongBrowser, wrongCase, retried, extra, skipped, repeated, wrongProject, absent, interrupted])
    assert.throws(() => receipts.browserTestReceipt(value, 'e2e-h2', run, ids, browser));
});

test('requires the owned browser fixture to close its listeners and registered resources', () => {
  const resource = { resourceId: 'fixture', phase: 'CLOSED', controlHash: null, exited: true,
    streamClosed: true, pid: 123, exitCode: 0, signal: null, disposed: true, bindings: 1, closures: 1,
    failed: false, verified: true };
  const cleanup = { verified: true, processAbsence: true, inventoryComplete: true, orderedPoolClose: 'NOT_APPLICABLE',
    poolContexts: [], registeredResourcesClosed: true, resources: [resource], diagnosticScope: 'registered-direct-resources-only',
    listenerCheck: 'CLOSED', poolClose: 'NOT_APPLICABLE', dockerCheck: 'NOT_APPLICABLE', forced: false, residue: [] };
  const runtime = { identities: ['CRM_QA_FRONTEND port=4200', `CRM_QA_FRONTEND_SOURCE run=${run} pid=123 port=4200`],
    processes: [{ executable: 'node', pid: 123, code: 0, signal: null, finishedAt: '2026-12-02T00:00:00.000Z' }] };
  assert.equal(typeof receipts.browserFixtureCleanup, 'function');
  assert.doesNotThrow(() => receipts.browserFixtureCleanup(cleanup, 'e2e-mock', runtime, run));
  for (const change of [c => { c.listenerCheck = 'UNCONFIRMED'; }, c => { c.resources[0].streamClosed = false; },
    c => { c.forced = true; }, c => { c.residue.push('unknown'); }]) {
    const invalid = structuredClone(cleanup); change(invalid);
    assert.throws(() => receipts.browserFixtureCleanup(invalid, 'e2e-mock', runtime, run));
  }
});

test('requires a closed owned H2 pool for the H2 browser fixture', () => {
  const resource = { resourceId: 'fixture', phase: 'CLOSED', controlHash: null, exited: true,
    streamClosed: true, pid: 123, exitCode: 0, signal: null, disposed: true, bindings: 1, closures: 1,
    failed: false, verified: true };
  const context = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const cleanup = { verified: true, processAbsence: true, inventoryComplete: true, orderedPoolClose: true,
    poolContexts: [{ pid: 123, context, closed: true }], registeredResourcesClosed: true,
    resources: [resource, { ...resource, resourceId: 'angular', pid: 124 }],
    diagnosticScope: 'registered-direct-resources-only', listenerCheck: 'CLOSED', poolClose: true,
    dockerCheck: 'NOT_APPLICABLE', forced: false, residue: [] };
  const runtime = { identities: [`CRM_QA_READY run=${run} pid=123 java=21 profile=ddos-e2e db=H2`,
    `CRM_QA_CONTEXT run=${run} pid=123 context=${context} phase=registered`,
    `CRM_QA_CLOSED run=${run} pid=123 context=${context} pools=closed`, 'CRM_QA_FRONTEND port=4200',
    `CRM_QA_FRONTEND_SOURCE run=${run} pid=124 port=4200`],
    processes: [{ executable: 'java', pid: 123, code: 0, signal: null, finishedAt: '2026-12-02T00:00:00.000Z' },
      { executable: 'node', pid: 124, code: 0, signal: null, finishedAt: '2026-12-02T00:00:00.000Z' }] };
  assert.doesNotThrow(() => receipts.browserFixtureCleanup(cleanup, 'e2e-h2', runtime, run));
  const abnormal = structuredClone(runtime), early = structuredClone(cleanup);
  abnormal.processes[1].code = 1; early.resources[1].exitCode = 1;
  assert.throws(() => receipts.browserFixtureCleanup(early, 'e2e-h2', abnormal, run));
  assert.throws(() => receipts.browserFixtureCleanup(cleanup, 'e2e-h2', abnormal, run));
  early.resources[1].exitCode = 0; early.resources[1].closures = 0;
  assert.throws(() => receipts.browserFixtureCleanup(early, 'e2e-h2', runtime, run));
  const refresh = structuredClone(runtime); refresh.identities.push(refresh.identities[4]);
  assert.doesNotThrow(() => receipts.browserFixtureCleanup(cleanup, 'e2e-h2', refresh, run));
  refresh.identities[5] = `CRM_QA_FRONTEND_SOURCE run=${run} pid=999 port=4200`;
  assert.throws(() => receipts.browserFixtureCleanup(cleanup, 'e2e-h2', refresh, run));
  const unclosed = structuredClone(runtime); unclosed.identities.splice(2, 1);
  assert.throws(() => receipts.browserFixtureCleanup(cleanup, 'e2e-h2', unclosed, run));
  const missing = structuredClone(cleanup); missing.resources.pop();
  assert.throws(() => receipts.browserFixtureCleanup(missing, 'e2e-h2', runtime, run));
  const spoofed = structuredClone(runtime); spoofed.identities[4] = `CRM_QA_FRONTEND_SOURCE run=${run} pid=123 port=4200`;
  assert.throws(() => receipts.browserFixtureCleanup(cleanup, 'e2e-h2', spoofed, run));
});

test('browser layer metadata distinguishes mock from the H2 fixture', () => {
  assert.equal(typeof receipts.browserLayerReceipt, 'function');
  assert.doesNotThrow(() => receipts.browserLayerReceipt({ result: 'PASS', tests: 2,
    backend: 'runtime21-own-H2-noop-mail' }, 'e2e-h2'));
  assert.throws(() => receipts.browserLayerReceipt({ result: 'PASS', tests: 2,
    backend: 'not-used-mock-API' }, 'e2e-h2'));
  assert.throws(() => receipts.browserLayerReceipt({ result: 'PASS', tests: 0,
    backend: 'runtime21-own-H2-noop-mail' }, 'e2e-h2'));
});

test('browser descriptor binds the expected cache-relative executable to its identity', () => {
  const executable = 'browsers/chromium/chrome';
  const descriptor = { playwright: '1.0', chromium: '1.0', executable, executableSha256: browser.executableSha256,
    executableId: createHash('sha256').update(executable).digest('hex') };
  assert.equal(typeof receipts.browserDescriptorReceipt, 'function');
  assert.deepEqual(receipts.browserDescriptorReceipt(descriptor),
    { executableSha256: descriptor.executableSha256, executableId: descriptor.executableId });
  assert.throws(() => receipts.browserDescriptorReceipt({ ...descriptor, executableId: 'e'.repeat(64) }));
  assert.throws(() => receipts.browserDescriptorReceipt({ ...descriptor, executable: 'browsers/../other' }));
});

test('derives the exact unique H2 case inventory from its source', () => {
  const source = "test('one', async () => {});\ntest('two', async () => {});";
  const expected = ['one', 'two'].map(value => createHash('sha256').update(value).digest('hex')).sort();
  assert.equal(typeof receipts.browserSourceCases, 'function');
  assert.deepEqual(receipts.browserSourceCases(source, 'e2e-h2'), expected);
  assert.throws(() => receipts.browserSourceCases("test('same', () => {}); test('same', () => {});", 'e2e-h2'));
  assert.throws(() => receipts.browserSourceCases("test('one', () => {});", 'e2e-h2'));
});

test('browser outcome requires source, browser, parent and fixture evidence together', () => {
  const source = Array.from({ length: 9 }, (_, i) => `test('case ${i}', () => {});`).join('\n');
  const expected = receipts.browserSourceCases(source, 'e2e-mock');
  const executable = 'browsers/chromium/chrome';
  const descriptor = { playwright: '1.0', chromium: '1.0', executable, executableSha256: browser.executableSha256,
    executableId: createHash('sha256').update(executable).digest('hex') };
  const result = { layer: 'e2e-mock', runId: run, status: 'passed', errors: 0,
    browser: receipts.browserDescriptorReceipt(descriptor), cases: expected.map(identity => ({ identity,
      project: 'chromium', outcome: 'expected', expected: 'passed', attempts: [{ status: 'passed', retry: 0, durationMs: 1 }] })) };
  const resource = { resourceId: 'angular', phase: 'CLOSED', controlHash: null, exited: true, streamClosed: true,
    pid: 124, exitCode: 0, signal: null, disposed: true, bindings: 1, closures: 1, failed: false, verified: true };
  const fixture = { verified: true, processAbsence: true, inventoryComplete: true, orderedPoolClose: 'NOT_APPLICABLE',
    poolContexts: [], registeredResourcesClosed: true, resources: [resource], diagnosticScope: 'registered-direct-resources-only',
    listenerCheck: 'CLOSED', poolClose: 'NOT_APPLICABLE', dockerCheck: 'NOT_APPLICABLE', forced: false, residue: [] };
  const runtime = { identities: ['CRM_QA_FRONTEND port=4200', `CRM_QA_FRONTEND_SOURCE run=${run} pid=124 port=4200`],
    processes: [{ executable: 'node', pid: 124, code: 0, signal: null, finishedAt: '2026-12-02T00:00:00.000Z' }] };
  const manifest = { result: 'PASS', originalExitCode: 0, reportFailures: [], lockSha256: ids[0], installationSha256: ids[1],
    cleanup: { verified: true }, privacy: { verified: true }, browser: descriptor,
    layers: { 'e2e-mock': { result: 'PASS', tests: 9, backend: 'not-used-mock-API' } } };
  assert.equal(typeof receipts.browserOutcome, 'function');
  assert.equal(receipts.browserOutcome(manifest, result, fixture, runtime, source, 'e2e-mock', run, ids[0]).tests, 9);
  const invalid = structuredClone(fixture); invalid.listenerCheck = 'UNCONFIRMED';
  assert.throws(() => receipts.browserOutcome(manifest, result, invalid, runtime, source, 'e2e-mock', run, ids[0]));
});
