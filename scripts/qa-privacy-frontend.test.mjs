import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { options } from './qa.mjs';
import { BROWSER_FIXTURES_PAUSED, FIXTURE_PHASE, requireRunnerPhase } from './qa-process-ownership.mjs';
import { browserProbe } from './qa-browser-probe.mjs';
import { OriginalOutputCapture } from './qa-runtime.mjs';
import { projectVitestCases } from './vitest-reporter.mjs';
import { projectPrivacyFrontendCases } from './qa-privacy-frontend-reporter.mjs';
import { installFrontendNativeGuard } from './qa-privacy-frontend-native.mjs';
import { FrontendDiagnosticCapture, frontendCanaries, privacyFrontendCases, privacyFrontendSuite, frontendCaseFullName, validateFrontendReport, validateFrontendChild, projectFrontendChild, closeFrontendBuilder } from './qa-privacy-frontend-contract.mjs';
import { FrontendBuilderLifetime, FrontendFailureInjection, FrontendReservationOwner } from './qa-privacy-frontend-lifecycle.mjs';

const nonce = 'a'.repeat(32), values = Object.values(frontendCanaries(nonce));
const digest = value => createHash('sha256').update(value).digest('hex');
const report = () => ({ schema: 1, layer: 'CRM052_FRONTEND_MOCK_JSDOM', runId: 'fixture-run', reason: 'passed', errors: 0, captureSafe: true,
  cases: privacyFrontendCases.map(id => ({ id, identity: digest(frontendCaseFullName(id)), result: 'passed', durationMs: 1 })) });
test('native-only source is an explicit include, not a legacy implicit spec or a skipped test', async () => {
  const config = JSON.parse(await readFile(new URL('../frontend/tsconfig.privacy.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.include, ['src/**/*.d.ts', 'src/app/diagnostic-privacy.native.ts']);
  const worker = await readFile(new URL('./qa-privacy-frontend-worker.mjs', import.meta.url), 'utf8');
  assert.equal(worker.includes("include: ['src/app/diagnostic-privacy.native.ts']"), true);
  assert.equal(worker.includes("tsConfig: 'tsconfig.privacy.json'"), true);
});
test('frontend entry has no free selectors/tools/skip/unhold flags; legacy phase stays held', async () => {
  assert.equal(options(['privacy-frontend']).command, 'privacy-frontend');
  for (const flag of ['--selector', '--downloads', '--java-home', '--docker-api', '--skip', '--unhold']) assert.throws(() => options(['privacy-frontend', flag, 'value']));
  assert.equal(FIXTURE_PHASE, 'backend-default'); assert.equal(BROWSER_FIXTURES_PAUSED, true);
  for (const layer of ['frontend', 'e2e-mock', 'e2e-h2', 'all', 'privacy-frontend']) assert.throws(() => requireRunnerPhase(layer), /held/);
  let effects = 0; const effect = async () => { effects++; };
  await assert.rejects(browserProbe({ paused: true, adapters: { initialize: effect, launch: effect, close: effect, write: effect } }), /held/);
  assert.equal(effects, 0);
});
test('capture positive inspects original non-enumerable errors, causes, headers and URLs; no raw assertion export', () => {
  for (const value of values) {
    const capture = new FrontendDiagnosticCapture(); const error = new Error('fixed');
    Object.defineProperty(error, 'cause', { value, enumerable: false }); capture.value({ error, headers: { keys: () => ['X'], getAll: () => [value] }, url: `http://loopback/?q=${encodeURIComponent(value)}` });
    assert.equal(capture.invalid, false); assert.equal(capture.clean(values), false);
  }
});
test('negative control requires actual observed data, not an empty or invalid buffer', () => {
  const capture = new FrontendDiagnosticCapture(); assert.equal(capture.clean(values), false);
  capture.value(['PRIVACY_FRONTEND_NEGATIVE']); assert.equal(capture.clean(values), true);
});
test('overflow, UTF8, cycles and throwing accessors never certify a prefix', () => {
  const overflow = new FrontendDiagnosticCapture(4); overflow.value('long string'); assert.equal(overflow.clean(values), false);
  const utf8 = new FrontendDiagnosticCapture(); utf8.utf8(new Uint8Array([0xc3])); assert.equal(utf8.clean(values), false);
  const cycle = {}; cycle.self = cycle; const cyclic = new FrontendDiagnosticCapture(); cyclic.value(cycle); assert.equal(cyclic.clean(values), false);
  const throwing = new FrontendDiagnosticCapture(); throwing.value({ get message() { throw new Error('private'); } }); assert.equal(throwing.clean(values), false);
});
test('original output EOF/UTF8/overflow contract is retained before protocol projections', () => {
  const capture = new OriginalOutputCapture(16); capture.write('stdout', Buffer.from('safe')); assert.equal(capture.verified(), false);
  capture.end('stdout'); capture.end('stderr'); assert.equal(capture.verified(), true);
  const bad = new OriginalOutputCapture(16); assert.throws(() => bad.write('stdout', Buffer.from([0xff]))); assert.equal(bad.verified(), false);
  const large = new OriginalOutputCapture(1); assert.throws(() => large.write('stderr', Buffer.from('too big'))); assert.equal(large.verified(), false);
});
test('closed finite report accepts only the complete mock-jsdom inventory', () => {
  assert.equal(validateFrontendReport(report(), 'fixture-run').cases.length, 25);
  for (const mutate of [r => { r.cases = []; }, r => { r.cases[0].result = 'skipped'; }, r => { r.cases[0].result = 'failed'; },
    r => { r.cases[0].id = 'F02'; }, r => { r.cases[0].raw = 'private'; }, r => { r.captureSafe = false; }, r => { r.errors = 1; },
    r => { r.reason = 'interrupted'; }, r => { r.layer = 'REAL_BROWSER_MYSQL'; }, r => { r.runId = 'foreign'; }]) {
    const changed = report(); mutate(changed); assert.throws(() => validateFrontendReport(changed, 'fixture-run'), /REJECTED/);
  }
});
test('existing safe reporter projection contains no assertion errors, titles or native messages', () => {
  const modules = [{ children: { allTests: () => [{ fullName: `${privacyFrontendSuite} F01`, result: () => ({ state: 'failed', errors: [{ message: values[0] }] }), diagnostic: () => ({ duration: 1 }) }] } }];
  const projected = projectVitestCases(modules); assert.deepEqual(Object.keys(projected[0]).sort(), ['durationMs', 'identity', 'result']);
  assert.equal(JSON.stringify(projected).includes(values[0]), false);
});
test('QA54-F2: reporter matches exact native full names and parent identities for all 25 cases, rejecting foreign or incomplete inventories', () => {
  const tests = privacyFrontendCases.map(id => ({ name: id, fullName: `${privacyFrontendSuite} > ${id}`,
    result: () => ({ state: 'passed' }), diagnostic: () => ({ duration: 1 }) }));
  const project = rows => projectPrivacyFrontendCases([{ children: { allTests: () => rows } }]);
  const cases = project(tests);
  assert.deepEqual(cases.map(row => row.id), [...privacyFrontendCases]);
  assert.equal(cases.every(row => row.identity === digest(frontendCaseFullName(row.id))), true);
  assert.equal(cases[5].identity, '23129c7d8a96fe82203f19bc284e156bb6e23b687c21c69ba90cfca8bb64071f');
  assert.equal(cases[6].identity, 'dade57896166a497430ae75d5e1b6103ecacef7f167bd824fcdd886e708768d8');
  validateFrontendReport({ ...report(), cases }, 'fixture-run');
  for (const mutate of [rows => rows.pop(), rows => rows.push({ ...rows[0] }), rows => { rows[1] = { ...rows[0] }; },
    rows => { rows[0].fullName = `Foreign > F01`; }, rows => { rows[0].fullName = `${privacyFrontendSuite} F01`; },
    rows => { rows[0].fullName = `${privacyFrontendSuite} > nested > F01`; }, rows => { rows[0].name = 'F26'; },
    rows => { rows[0].result = () => ({ state: 'failed', errors: [{ message: values[0] }] }); }]) {
    const changed = tests.map(row => ({ ...row })); mutate(changed); const rejected = project(changed);
    assert.throws(() => validateFrontendReport({ ...report(), cases: rejected }, 'fixture-run'), /REJECTED/);
    assert.equal(JSON.stringify(rejected).includes(values[0]), false);
  }
  assert.throws(() => frontendCaseFullName('INVALID'), /CASE_IDENTITY/);
});
test('builder shutdown is awaited exactly once under competing cancellation/failure paths', async () => {
  let calls = 0, finish; const run = { stop: () => { calls++; return new Promise(resolve => { finish = resolve; }); } }, state = {};
  const first = closeFrontendBuilder(run, state); const second = closeFrontendBuilder(run, state);
  await Promise.resolve(); assert.equal(calls, 1); finish(); await Promise.all([first, second]); assert.equal(calls, 1);
});
test('failed or timed-out builder close stays failed and never becomes a CLOSED proof', async () => {
  const state = {}; let calls = 0; const run = { stop: async () => { calls++; throw new Error('fixture close'); } };
  await assert.rejects(closeFrontendBuilder(run, state)); await assert.rejects(closeFrontendBuilder(run, state)); assert.equal(calls, 1);
  await assert.rejects(closeFrontendBuilder({ stop: () => new Promise(() => {}) }, {}, 5), /UNCONFIRMED/);
});
function nativeFixture() {
  const handles = [], threadHandles = []; let synchronizations = 0, forbiddenEffects = 0;
  class Worker extends EventEmitter { constructor() { super(); threadHandles.push(this); } }
  const childProcess = { spawn() { const handle = new EventEmitter(); handles.push(handle); return handle; } };
  for (const key of ['exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) childProcess[key] = () => { forbiddenEffects++; };
  const threads = { Worker }, spawn = childProcess.spawn;
  const guard = installFrontendNativeGuard(childProcess, threads, () => { synchronizations++; });
  return { childProcess, threads, spawn, guard, handles, threadHandles, effects: () => forbiddenEffects, synchronizations: () => synchronizations };
}
test('native auxiliary guard tracks creation-returned handles and rejects unregistered launch forms before effects', async () => {
  const f = nativeFixture();
  try {
    const process = f.childProcess.spawn(); const thread = new f.threads.Worker();
    assert.equal(f.guard.summary().closed, false);
    for (const key of ['exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) assert.throws(() => f.childProcess[key](), /UNREGISTERED/);
    assert.equal(f.effects(), 0); process.emit('exit', 0); thread.emit('exit', 0);
    const draining = f.guard.drain(100); process.emit('close', 0); const summary = await draining;
    assert.equal(summary.closed, true); assert.equal(summary.processes, 1); assert.equal(summary.threads, 1);
    assert.throws(() => f.childProcess.spawn(), /ADMISSION/);
  } finally { f.guard.restore(); }
  assert.equal(f.childProcess.spawn, f.spawn); assert.equal(f.synchronizations(), 2);
});
test('QA53-F1: privacy resolver avoids Windows realpath shell discovery without weakening the native launch guard', async () => {
  const config = await readFile(new URL('../frontend/vitest.privacy.config.ts', import.meta.url), 'utf8');
  assert.match(config, /resolve:\s*\{\s*preserveSymlinks:\s*true\s*\}/);
  const require = createRequire(new URL('../frontend/package.json', import.meta.url));
  const { resolveConfig } = require('vite'); // Installed configuration API only, no server/test execution.
  const resolved = await resolveConfig({ configFile: false, logLevel: 'silent', resolve: { preserveSymlinks: true } }, 'serve');
  assert.equal(resolved.resolve.preserveSymlinks, true);
  const fixture = nativeFixture();
  try { assert.throws(() => fixture.childProcess.exec('net use'), /UNREGISTERED/); assert.equal(fixture.effects(), 0); }
  finally { fixture.guard.restore(); }
});
test('exit without process stream-close remains unconfirmed; no PID, terminate or signal fallback', async () => {
  const f = nativeFixture(); try { const process = f.childProcess.spawn(); process.emit('exit', 0); await assert.rejects(f.guard.drain(1), /UNCONFIRMED/); assert.equal(f.guard.summary().closed, false); }
  finally { f.guard.restore(); }
});
const child = (scenario = 'units') => ({ schema: 1, scenario, passed: scenario === 'units', resourceClosed: true, captureSafe: true,
  cancelled: ['prebound-stop', 'builder-stop'].includes(scenario), failed: false, scheduled: scenario !== 'prebound-stop', builderStopped: scenario !== 'prebound-stop',
  injectedFailure: scenario === 'builder-failure', native: scenario === 'prebound-stop' ? null : { processes: 1, threads: 1, closed: true, errors: 0 },
  lifecycle: scenario === 'prebound-stop' ? null : { closeVerified: true, disposalFailed: false, iteratorClosed: true, jobClosed: true, jobOutputs: 1,
    loggerErrors: 0, outputs: 1, producerFailed: false, started: true, terminalSuccess: true, vitestClosed: 1, vitestCreated: 1 } });
test('failed actor metadata is retained safely without treating it as a conforming outcome', () => {
  const failed = child(); failed.captureSafe = false;
  assert.equal(projectFrontendChild(failed).captureSafe, false);
  assert.throws(() => validateFrontendChild(failed, 'units', { code: 0, signal: null }));
  failed.private = values[0]; assert.equal(projectFrontendChild(failed), null);
});
test('normal units and expected native controls remain distinct namespaces and exit conditions', () => {
  for (const [scenario, code] of [['units', 0], ['prebound-stop', 130], ['builder-stop', 130], ['builder-failure', 1]])
    assert.equal(validateFrontendChild(child(scenario), scenario, { code, signal: null }).scenario, scenario);
});
test('native summary refuses missing drain/unknown payload/wrong exit/capture failure/empty outcome', () => {
  for (const mutate of [s => { s.resourceClosed = false; }, s => { s.captureSafe = false; }, s => { s.native.closed = false; }, s => { s.scheduled = false; },
    s => { s.native.private = 'raw'; }, s => { s.extra = true; }, s => { s.native.errors = 1; }, s => { s.passed = false; }]) {
    const changed = child(); mutate(changed); assert.throws(() => validateFrontendChild(changed, 'units', { code: 0, signal: null }), /REJECTED/);
  }
  assert.throws(() => validateFrontendChild(child(), 'units', { code: 1, signal: null }));
  assert.throws(() => validateFrontendChild(child(), 'units', { code: 0, signal: 'SIGTERM' }));
});
function deferredValue() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function observedJob(lifetime) {
  let observer; lifetime.observeJob({ subscribe(value) { observer = value; return { unsubscribe() {} }; } });
  return { output: value => observer.next(value), error: error => observer.error(error), complete: () => observer.complete() };
}
test('QA51-F1: sealed pre-entry producer stays silent through the installed Architect iterable/defaultIfEmpty adapter until STOP', async () => {
  // Installed JS adapter only, not a native BuilderRun/Vitest campaign or a substitute builder.
  const require = createRequire(new URL('../frontend/package.json', import.meta.url));
  const { fromAsyncIterable } = require('@angular-devkit/architect');
  const { defaultIfEmpty, firstValueFrom, Subject, takeUntil } = require('rxjs');
  const empty = { async *[Symbol.asyncIterator]() {} };
  assert.equal((await firstValueFrom(fromAsyncIterable(empty).pipe(defaultIfEmpty({ success: false })))).success, false);
  for (const scenario of ['builder-failure', 'builder-stop']) {
    const lifetime = new FrontendBuilderLifetime(); let bootstraps = 0;
    lifetime.seal();
    const iterator = lifetime.wrapExecute(() => { bootstraps++; throw new Error('must not bootstrap'); })();
    const pending = iterator.next();
    const terminal = new Subject(); // Explicit seam for job.stop completing its output, not a real native BuilderRun.
    const output = fromAsyncIterable(iterator).pipe(defaultIfEmpty({ success: false }), takeUntil(terminal));
    const subscription = lifetime.observeJob(output);
    // Let the empty-adapter completion queue run; final shutdown proof below awaits the actual return/next promise.
    await new Promise(setImmediate);
    assert.equal(lifetime.snapshot().jobOutputs, 0); assert.equal(lifetime.snapshot().jobClosed, false);
    await closeFrontendBuilder({ stop: async () => { terminal.next(); terminal.complete(); } }, {});
    assert.equal((await pending).done, true); await lifetime.awaitClosed(1000);
    assert.equal(subscription.closed, true);
    assert.equal(bootstraps, 0); assert.equal(lifetime.snapshot().producerFailed, false);
    assert.equal(lifetime.snapshot().started, false); assert.equal(lifetime.snapshot().vitestCreated, 0);
    const summary = child(scenario); summary.lifecycle = lifetime.snapshot();
    assert.equal(validateFrontendChild(summary, scenario, { code: scenario === 'builder-stop' ? 130 : 1, signal: null }).scenario, scenario);
  }
});
test('QA51-F1: expected worker failure is exact raised identity once, never a matching message or an arbitrary exception', () => {
  const injection = new FrontendFailureInjection(), unrelated = new Error('PRIVACY_FRONTEND_INJECTED_BUILDER_FAILURE');
  assert.equal(injection.consume(unrelated), false); assert.equal(injection.observed, false);
  let raised; try { injection.raise(); } catch (error) { raised = error; }
  assert.equal(injection.consume(unrelated), false); assert.equal(injection.consume(raised), true);
  assert.equal(injection.observed, true); assert.equal(injection.consume(raised), false);
  assert.equal(injection.consume(new Error('additional')), false); assert.throws(() => injection.raise(), /DUPLICATE_INJECTION/);
});
test('QA51-F1: expected injection never allows an extra job output/error, iterator failure, late output or logger error', async () => {
  for (const extra of ['output', 'job-error', 'iterator-error', 'late-output', 'logger']) {
    const injection = new FrontendFailureInjection(); let raised;
    try { injection.raise(); } catch (error) { raised = error; }
    assert.equal(injection.consume(raised), true);
    const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime);
    if (extra === 'iterator-error') {
      const iterator = lifetime.wrapExecute(async function* () { throw new Error('unexpected producer'); })();
      await assert.rejects(iterator.next()); job.complete();
    } else if (extra === 'late-output') {
      const iterator = lifetime.wrapExecute(async function* () { try { yield { success: true }; } finally { yield { success: false }; } })();
      await iterator.next(); job.output({ success: true }); job.complete(); lifetime.seal(); await iterator.return();
    } else {
      lifetime.seal();
      if (extra === 'output') job.output({ success: false });
      if (extra === 'job-error') job.error(new Error('unexpected job')); else job.complete();
      if (extra === 'logger') lifetime.logger('error');
    }
    await lifetime.awaitClosed(1000);
    const summary = child('builder-failure'); summary.injectedFailure = injection.observed; summary.lifecycle = lifetime.snapshot();
    assert.equal(summary.lifecycle.producerFailed || summary.lifecycle.loggerErrors > 0, true);
    assert.throws(() => validateFrontendChild(summary, 'builder-failure', { code: 1, signal: null }), /REJECTED/);
  }
});
test('QA51-F1: worker protocol carries explicit injection and child retains any unexpected primary failure', async () => {
  const worker = await readFile(new URL('./qa-privacy-frontend-worker.mjs', import.meta.url), 'utf8');
  const childSource = await readFile(new URL('./qa-privacy-frontend-child.mjs', import.meta.url), 'utf8');
  assert.equal(worker.includes('injectedFailure: injection.observed'), true);
  assert.equal(worker.includes('if (!injection.consume(error)) primary = true'), true);
  assert.equal(childSource.includes('failure || !!drain?.failed ||'), true);
  const summary = child('builder-failure'); summary.failed = true;
  assert.throws(() => validateFrontendChild(summary, 'builder-failure', { code: 1, signal: null }), /REJECTED/);
});
test('QA52-F1: installed scheduleTarget/BuilderRun STOP reaches a real entered handler and observes its own output terminal', async () => {
  // Finite in-memory control builder via native Architect, not application/Vitest and not a fake STOP Subject.
  const require = createRequire(new URL('../frontend/package.json', import.meta.url));
  const { Architect, createBuilder } = require('@angular-devkit/architect');
  const { TestingArchitectHost } = require('@angular-devkit/architect/testing');
  for (const scenario of ['builder-failure', 'builder-stop', 'schema-error']) {
    const lifetime = new FrontendBuilderLifetime(); let bootstraps = 0;
    const host = new TestingArchitectHost(), target = { project: 'qa52', target: 'control' };
    host.addBuilder('qa52:control', createBuilder(lifetime.wrapExecute(async function* () { bootstraps++; yield { success: true }; })),
      'Finite QA52 control only', { type: 'object', additionalProperties: false });
    host.addTarget(target, 'qa52:control');
    const run = await new Architect(host).scheduleTarget(target, scenario === 'schema-error' ? { unexpected: true } : {});
    const subscription = lifetime.observeJob(run.output);
    try {
      lifetime.seal(); await lifetime.awaitStopReady(1000);
      assert.equal(lifetime.snapshot().closeVerified, false); // Readiness is not a CLOSED proof.
      await closeFrontendBuilder(run, {}); await lifetime.awaitClosed(1000);
      const state = lifetime.snapshot();
      assert.equal(bootstraps, 0); assert.equal(state.started, false); assert.equal(state.outputs, 0); assert.equal(state.jobOutputs, 0);
      assert.equal(subscription.closed, true); assert.equal(state.jobClosed, true); assert.equal(state.closeVerified, true);
      assert.equal(state.producerFailed, scenario === 'schema-error');
      const summary = child(scenario === 'schema-error' ? 'builder-failure' : scenario); summary.lifecycle = state;
      if (scenario === 'schema-error') assert.throws(() => validateFrontendChild(summary, 'builder-failure', { code: 1, signal: null }), /REJECTED/);
      else validateFrontendChild(summary, scenario, { code: scenario === 'builder-stop' ? 130 : 1, signal: null });
    } finally { subscription.unsubscribe(); lifetime.restore(); }
  }
});
test('QA52-F1: stop readiness never invents entry or terminal, times out closed=false, and preserves a pre-entry error', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime); lifetime.seal();
  await assert.rejects(lifetime.awaitStopReady(1), /STOP_NOT_READY/);
  assert.equal(lifetime.snapshot().jobClosed, false); assert.equal(lifetime.snapshot().closeVerified, false);
  job.error(new Error('unexpected pre-entry failure'));
  await lifetime.awaitStopReady(1000);
  assert.equal(lifetime.snapshot().producerFailed, true); assert.equal(lifetime.snapshot().closeVerified, false);
  const summary = child('builder-failure'); summary.lifecycle = lifetime.snapshot();
  assert.throws(() => validateFrontendChild(summary, 'builder-failure', { code: 1, signal: null }), /REJECTED/);
});
test('AR37-F1: resolved stop does not settle a real owned close promise that is still pending', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime), closing = deferredValue(), began = deferredValue(); let closes = 0;
  const instance = { logger: { error() {} }, close: async () => { closes++; began.resolve(); await closing.promise; } };
  const iterator = lifetime.wrapExecute(async function* () { lifetime.bindVitest(instance); try { yield { success: true }; } finally { await instance.close(); await instance.close(); } })();
  await iterator.next(); job.output({ success: true }); job.complete(); lifetime.seal();
  await closeFrontendBuilder({ stop: async () => undefined }, {});
  const returning = iterator.return(); await began.promise;
  const closed = lifetime.awaitClosed(1000);
  assert.equal(lifetime.snapshot().closeVerified, false); assert.equal(lifetime.snapshot().vitestClosed, 0);
  closing.resolve(); await returning; await closed; assert.equal(lifetime.snapshot().closeVerified, true); assert.equal(closes, 1); lifetime.restore();
});
test('AR37-F1: rejected actual close is retained after stop resolved and cannot be CLEANed into acceptance', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime);
  const instance = { logger: { error() {} }, close: async () => { throw new Error('non-canary disposal failure'); } };
  const iterator = lifetime.wrapExecute(async function* () { lifetime.bindVitest(instance); try { yield { success: true }; } finally { await instance.close(); } })();
  await iterator.next(); job.output({ success: true }); job.complete(); lifetime.seal();
  await closeFrontendBuilder({ stop: async () => undefined }, {});
  await assert.rejects(iterator.return()); await assert.rejects(lifetime.awaitClosed(1000));
  assert.equal(lifetime.snapshot().disposalFailed, true); assert.equal(lifetime.snapshot().closeVerified, false);
  const summary = child(); summary.lifecycle = lifetime.snapshot(); summary.captureSafe = true;
  assert.throws(() => validateFrontendChild(summary, 'units', { code: 0, signal: null })); lifetime.restore();
});
test('AR37-F1: return drains a late failure yielded by disposal, not just the first result of return()', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime);
  const iterator = lifetime.wrapExecute(async function* () { try { yield { success: true }; } finally { yield { success: false }; } })();
  await iterator.next(); job.output({ success: true }); job.complete(); lifetime.seal(); await iterator.return(); await lifetime.awaitClosed(1000);
  assert.equal(lifetime.snapshot().outputs, 2); assert.equal(lifetime.snapshot().producerFailed, true); assert.equal(lifetime.snapshot().terminalSuccess, false);
  const summary = child(); summary.lifecycle = lifetime.snapshot(); assert.throws(() => validateFrontendChild(summary, 'units', { code: 0, signal: null }));
});
test('AR37-F1: multiple outputs cannot erase an intervening failure with a later success', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime);
  const iterator = lifetime.wrapExecute(async function* () { yield { success: true }; yield { success: false }; yield { success: true }; })();
  for (let result = await iterator.next(); !result.done; result = await iterator.next()) job.output(result.value);
  job.complete(); lifetime.seal(); await lifetime.awaitClosed(1000);
  assert.equal(lifetime.snapshot().outputs, 3); assert.equal(lifetime.snapshot().jobOutputs, 3);
  assert.equal(lifetime.snapshot().terminalSuccess, true); assert.equal(lifetime.snapshot().producerFailed, true);
});
test('AR37-F1: a non-canary logger error after job completion remains a lifecycle failure', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime); let forwarded = 0;
  const iterator = lifetime.wrapExecute(async function* (_options, context) { try { yield { success: true }; } finally { context.logger.error('late disposal error'); } })(null, { logger: { error() { forwarded++; } } });
  await iterator.next(); job.output({ success: true }); job.complete(); lifetime.seal(); await iterator.return(); await lifetime.awaitClosed(1000);
  assert.equal(forwarded, 1); assert.equal(lifetime.snapshot().loggerErrors, 1);
  const summary = child(); summary.lifecycle = { ...summary.lifecycle, loggerErrors: 1 }; summary.captureSafe = true;
  assert.throws(() => validateFrontendChild(summary, 'units', { code: 0, signal: null }));
});
test('AR37-F1 residual: native close swallows a teardown rejection, logs its own error, and resolves; conformity still fails', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime), forwarded = [];
  const failure = new Error('non-canary global teardown');
  const logger = { error(...args) { forwarded.push({ receiver: this, args }); return 'native-return'; } };
  const instance = { logger, async close() {
    for (const outcome of await Promise.allSettled([Promise.reject(failure)])) if (outcome.status === 'rejected') this.logger.error('error during close', outcome.reason);
  } };
  const iterator = lifetime.wrapExecute(async function* () { lifetime.bindVitest(instance); try { yield { success: true }; } finally { await instance.close(); } })();
  await iterator.next(); job.output({ success: true }); job.complete(); lifetime.seal();
  await closeFrontendBuilder({ stop: async () => undefined }, {}); await iterator.return(); // Both promises really resolve in this pure seam.
  await assert.rejects(lifetime.awaitClosed(1000), /DISPOSAL_FAILED/);
  assert.equal(forwarded.length, 1); assert.equal(forwarded[0].receiver === logger && forwarded[0].args[1] === failure, true);
  assert.equal(lifetime.vitestLoggerOriginal.events, 1); assert.equal(lifetime.diagnosticsClean(values), true); // Non-canary is not a lifecycle allowance.
  assert.equal(lifetime.snapshot().loggerErrors, 1); assert.equal(lifetime.snapshot().disposalFailed, true);
  assert.equal(lifetime.snapshot().vitestClosed, 0); assert.equal(lifetime.snapshot().closeVerified, false);
  const summary = child(); summary.lifecycle = lifetime.snapshot(); summary.captureSafe = true; summary.native.closed = true;
  assert.throws(() => validateFrontendChild(summary, 'units', { code: 0, signal: null })); lifetime.restore();
});
test('AR37-F1 residual: logger hook captures original arguments without changing receiver, return, exception or inherited property', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime), forwarded = [], answer = Symbol('native return'), thrown = new Error('native logger throw');
  const prototype = { error(...args) { forwarded.push({ receiver: this, args }); if (this.failure) throw this.failure; return this.answer; } };
  const logger = Object.create(prototype), original = prototype.error;
  const instance = { logger, async close() {} }, closeDescriptor = Object.getOwnPropertyDescriptor(instance, 'close');
  const iterator = lifetime.wrapExecute(async function* () { lifetime.bindVitest(instance); try { yield { success: true }; } finally { await instance.close(); } })();
  await iterator.next();
  const reason = new Error('fixed'); Object.defineProperty(reason, 'cause', { value: values[0], enumerable: false });
  const headers = { keys: () => ['X-Fixture'], getAll: () => [values[1]] }, receiver = { answer };
  const returned = logger.error.call(receiver, 'fixed', reason, headers, `http://loopback/?q=${values[2]}`);
  assert.equal(returned === answer && forwarded[0].receiver === receiver && forwarded[0].args[1] === reason && forwarded[0].args[2] === headers, true);
  let caught; try { logger.error.call({ failure: thrown }, 'fixed', reason); } catch (error) { caught = error; }
  assert.equal(caught === thrown, true); assert.equal(lifetime.vitestLoggerOriginal.invalid, false); assert.equal(lifetime.diagnosticsClean(values), false);
  job.output({ success: true }); job.complete(); lifetime.seal(); await iterator.return(); await assert.rejects(lifetime.awaitClosed(1000)); lifetime.restore();
  assert.equal(Object.getOwnPropertyDescriptor(logger, 'error') === undefined && logger.error === original && prototype.error === original, true);
  const restored = Object.getOwnPropertyDescriptor(instance, 'close');
  assert.equal(restored.value === closeDescriptor.value && restored.enumerable === closeDescriptor.enumerable && restored.writable === closeDescriptor.writable && restored.configurable === closeDescriptor.configurable, true);
});
test('AR37-F1 residual: instance errors during initialization, execution and close remain sticky; own descriptor is restored exactly', async () => {
  const lifetime = new FrontendBuilderLifetime(), job = observedJob(lifetime); let calls = 0;
  const original = function() { calls++; return 17; }, logger = {};
  Object.defineProperty(logger, 'error', { value: original, enumerable: false, writable: false, configurable: true });
  const instance = { logger, async close() { this.logger.error('close'); } };
  const iterator = lifetime.wrapExecute(async function* () {
    lifetime.bindVitest(instance); assert.equal(logger.error('initialization'), 17);
    try { yield { success: true }; logger.error('execution'); yield { success: true }; } finally { await instance.close(); }
  })();
  await iterator.next(); job.output({ success: true }); await iterator.next(); job.output({ success: true }); job.complete(); lifetime.seal();
  await iterator.return(); await assert.rejects(lifetime.awaitClosed(1000));
  assert.equal(calls, 3); assert.equal(lifetime.snapshot().loggerErrors, 3); assert.equal(lifetime.snapshot().closeVerified, false);
  lifetime.restore(); const descriptor = Object.getOwnPropertyDescriptor(logger, 'error');
  assert.equal(descriptor.value === original && descriptor.enumerable === false && descriptor.writable === false && descriptor.configurable === true, true);
});
test('AR37-F2: FD stat rejection closes the created handle once, reports ownership and never unlinks without identity', async () => {
  const owner = new FrontendReservationOwner(); let closes = 0, removals = 0;
  const failure = new Error('stat fixture');
  await assert.rejects(owner.acquire(async () => ({ stat: async () => { throw failure; }, close: async () => { closes++; } }), 'fixture.lock'), error => error === failure);
  await assert.rejects(owner.release(true, async () => { removals++; }), /RETAINED/);
  assert.equal(closes, 1); assert.equal(removals, 0);
  assert.deepEqual(owner.snapshot(), { created: true, conflict: false, identityKnown: false, fdClosed: true, removalVerified: false, retainedOrUncertain: true });
});
test('AR37-F2: EEXIST never creates/adopts/closes/unlinks the foreign reservation', async () => {
  const owner = new FrontendReservationOwner(); let removals = 0;
  await assert.rejects(owner.acquire(async () => { throw Object.assign(new Error('conflict'), { code: 'EEXIST' }); }, 'fixture.lock'));
  await owner.release(true, async () => { removals++; }); await owner.close();
  assert.equal(removals, 0); assert.equal(owner.snapshot().created, false); assert.equal(owner.snapshot().conflict, true); assert.equal(owner.snapshot().fdClosed, false);
});
test('AR37-F2: failure in initialization after owned acquisition still gets identity-checked release and FD closure', async () => {
  const owner = new FrontendReservationOwner(), identity = { dev: 1, ino: 2 }; let closes = 0, removals = 0;
  const handle = await owner.acquire(async () => ({ stat: async () => identity, writeFile: async () => { throw new Error('init fixture'); }, close: async () => { closes++; } }), 'fixture.lock');
  try { await assert.rejects(handle.writeFile()); }
  finally { await owner.release(true, async (fd, observed) => { assert.equal(observed, identity); removals++; await fd.close(); }); await owner.close(); }
  assert.equal(removals, 1); assert.equal(closes, 1); assert.equal(owner.snapshot().removalVerified, true);
});
