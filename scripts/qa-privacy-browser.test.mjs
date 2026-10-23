import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { OriginalOutputCapture } from './qa-runtime.mjs';
import { installPrivacyBrowserNativeGuard } from './qa-privacy-browser-child.mjs';

// Native modules/process/streams below are explicit Node fakes. No real spawn, Worker, signal or browser.
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture({ limit = 8 * 1024 * 1024, spawnAction } = {}) {
  const effects = { spawn: 0, other: 0, kill: 0, worker: 0, sync: 0 }, calls = {};
  class FakeChild extends EventEmitter {
    stdout = new PassThrough(); stderr = new PassThrough();
    stdio = [null, this.stdout, this.stderr, new PassThrough(), new PassThrough()];
    kill() { effects.kill++; return true; }
  }
  const child = new FakeChild(), capture = new OriginalOutputCapture(limit);
  const childProcess = { ChildProcess: FakeChild, spawn(...args) {
    effects.spawn++; calls.receiver = this; calls.args = args; spawnAction?.(child); return child;
  } };
  for (const key of ['exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) childProcess[key] = function() { effects.other++; };
  const workerThreads = { Worker: class { constructor() { effects.worker++; } } }, runtimeProcess = { kill() { effects.kill++; } };
  const original = [ ...['spawn', 'exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync'].map(key => [childProcess, key]),
    [FakeChild.prototype, 'kill'], [workerThreads, 'Worker'], [runtimeProcess, 'kill'] ].map(([object, key]) => [object, key, Object.getOwnPropertyDescriptor(object, key)]);
  const input = { childProcess, workerThreads, runtimeProcess, capture, executable: 'own-receipt-chromium', syncExports: () => { effects.sync++; } };
  return { ...input, input, child, effects, calls, original, launch: () => childProcess.spawn(input.executable, ['--remote-debugging-pipe'], { shell: false, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] }) };
}
function rejected(action, code = 'PRIVACY_BROWSER_NATIVE_REJECTED') {
  let failure; try { action(); } catch (error) { failure = error; }
  assert.ok(failure instanceof Error && failure.message === code && failure.cause === undefined, 'NATIVE_REJECTION_NOT_SANITIZED');
}
async function finish(fixture) {
  fixture.child.stdout.end(); fixture.child.stderr.end(); fixture.child.emit('exit', 0, null); fixture.child.emit('close', 0, null); await tick();
}
function originalDescriptors(fixture) {
  return fixture.original.every(([object, key, before]) => {
    const after = Object.getOwnPropertyDescriptor(object, key);
    return after.value === before.value && after.writable === before.writable && after.configurable === before.configurable && after.enumerable === before.enumerable;
  });
}

test('guard installs without launch and captures startup originals before returning the exact native process', async () => {
  const f = fixture({ spawnAction: child => { child.stdout.write(Buffer.from('synthetic-startup-original')); child.stderr.write(Buffer.from('synthetic-startup-stderr')); } });
  const guard = installPrivacyBrowserNativeGuard(f.input), receiver = {}, vector = ['--remote-debugging-pipe', '--synthetic-token=private-fixture'];
  const stdio = ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'], options = { stdio, shell: undefined };
  assert.ok(f.effects.spawn === 0 && f.effects.sync === 1 && guard.observedProcess() === null, 'NATIVE_INITIALIZER_LAUNCHED');
  const returned = f.childProcess.spawn.call(receiver, f.executable, vector, options);
  assert.ok(returned === f.child && guard.observedProcess() === returned && f.calls.receiver === receiver
    && f.calls.args[1] === vector && f.calls.args[2] === options && f.calls.args[2].stdio === stdio, 'NATIVE_RETURN_OR_ARGUMENT_REWRITTEN');
  assert.ok(returned.stdout.listenerCount('data') === 1 && returned.stderr.listenerCount('data') === 1
    && returned.listenerCount('error') > 0 && returned.listenerCount('exit') > 0 && returned.listenerCount('close') > 0, 'NATIVE_STARTUP_OBSERVER_LATE');
  assert.ok(returned.stdio[3].listenerCount('data') === 0 && returned.stdio[4].listenerCount('data') === 0, 'NATIVE_TRANSPORT_PIPE_TOUCHED');
  const foreign = () => {}; returned.stdout.on('data', foreign); await finish(f);
  const state = guard.summary();
  assert.ok(state.observedSettled && state.stdoutBytes > 0 && state.stderrBytes > 0 && !('pid' in state) && !('resourcesClosed' in state), 'NATIVE_SETTLEMENT_OR_AUTHORITY');
  assert.ok(JSON.stringify(guard) === '{}' && !JSON.stringify(state).includes('private-fixture'), 'NATIVE_RAW_OR_JSON_AUTHORITY');
  assert.ok(!f.capture.channels.stdout.ended && !f.capture.channels.stderr.ended, 'NATIVE_ENDED_GLOBAL_CAPTURE');
  assert.ok(guard.restore().restored && guard.restore().restored && f.effects.sync === 2 && originalDescriptors(f)
    && !Object.hasOwn(f.child, 'kill') && returned.stdout.listeners('data').includes(foreign), 'NATIVE_DESCRIPTOR_RESTORE');
  f.capture.end('stdout'); f.capture.end('stderr');
  assert.ok(f.capture.verified() && f.capture.text('stdout').includes('synthetic-startup-original')
    && f.capture.text('stderr').includes('synthetic-startup-stderr'), 'NATIVE_ORIGINAL_STARTUP_MISSING');
});

test('every disallowed process form, Worker and signal is blocked before effect and stays sticky if swallowed', () => {
  const f = fixture(), guard = installPrivacyBrowserNativeGuard(f.input);
  for (const key of ['exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) rejected(() => f.childProcess[key]('taskkill', ['/T', '/F']));
  rejected(() => new f.workerThreads.Worker('synthetic-source')); rejected(() => f.runtimeProcess.kill(123, 'SIGKILL')); rejected(() => f.child.kill());
  try { f.childProcess.execFile('taskkill', ['/T', '/F']); } catch { /* swallowed by a fake library, not forgotten by guard */ }
  assert.ok(f.effects.spawn === 0 && f.effects.other === 0 && f.effects.kill === 0 && f.effects.worker === 0
    && guard.summary().code === 'NATIVE_BLOCKED' && guard.summary().blockedAttempts > 0, 'NATIVE_BLOCK_OCCURRED_AFTER_EFFECT');
  const wrapper = f.childProcess.spawn;
  rejected(() => installPrivacyBrowserNativeGuard(f.input), 'PRIVACY_BROWSER_NATIVE_INSTALL');
  rejected(() => installPrivacyBrowserNativeGuard(f.input), 'PRIVACY_BROWSER_NATIVE_INSTALL');
  assert.ok(f.childProcess.spawn === wrapper && f.effects.sync === 1, 'NATIVE_DUPLICATE_INSTALL_CHANGED_OWNER');
  const restored = guard.restore();
  assert.ok(restored.restored && !restored.handleObserved && !restored.observedSettled && restored.spawnAttempts === 0, 'NATIVE_ZERO_SPAWN_INVENTED_CLOSE');
});

test('spawn rejects wrong executable, shell, signal, missing capture pipes and malformed vectors before native effect', () => {
  let read = false;
  const getter = Object.defineProperty({}, 'shell', { get() { read = true; throw new Error('synthetic-private-options'); } });
  const argvGetter = Object.defineProperty([], '0', { get() { read = true; return 'synthetic'; } });
  const cases = [ ['other-executable', [], {}], ['own-receipt-chromium', [], { shell: true }], ['own-receipt-chromium', [], { shell: 'synthetic-shell' }],
    ['own-receipt-chromium', [], getter], ['own-receipt-chromium', argvGetter, {}], ['own-receipt-chromium', [1], {}],
    ['own-receipt-chromium', ['x'.repeat(32769)], {}], ['own-receipt-chromium', new Array(257), {}],
    ['own-receipt-chromium', [], { stdio: 'inherit' }], ['own-receipt-chromium', [], { stdio: ['pipe', 'ignore', 'pipe'] }],
    ['own-receipt-chromium', [], { signal: undefined }], ['own-receipt-chromium', [], { timeout: 1 }], ['own-receipt-chromium', [], { killSignal: 'SIGKILL' }] ];
  for (const args of cases) {
    const f = fixture(), guard = installPrivacyBrowserNativeGuard(f.input); rejected(() => f.childProcess.spawn(...args));
    assert.ok(f.effects.spawn === 0 && guard.observedProcess() === null && guard.summary().code === 'SPAWN_REJECTED', 'NATIVE_INVALID_SPAWN_ADMITTED');
    assert.ok(guard.restore().restored, 'NATIVE_REFUSED_LAUNCH_CANNOT_RESTORE');
  }
  assert.ok(!read, 'NATIVE_OPTION_GETTER_READ');
  const f = fixture(); let logged = false;
  rejected(() => installPrivacyBrowserNativeGuard({ ...f.input, capture: { write() { logged = true; } } }), 'PRIVACY_BROWSER_NATIVE_INSTALL');
  assert.ok(!logged && f.effects.spawn === 0 && f.effects.sync === 0 && originalDescriptors(f), 'NATIVE_LOGGER_OR_INVALID_INSTALL_EFFECT');
});

test('exit, close and each EOF are independent barriers and restoration never kills a pending process', async () => {
  const f = fixture(), guard = installPrivacyBrowserNativeGuard(f.input), handle = f.launch();
  const server = { process: () => handle }, foreign = { process: () => ({ pid: 123 }) };
  assert.ok(server.process() === guard.observedProcess() && foreign.process() !== guard.observedProcess(), 'NATIVE_SERVER_IDENTITY_FROM_PID');
  handle.emit('exit', 0, null);
  assert.ok(guard.summary().exited && !guard.summary().closed && !guard.summary().observedSettled, 'NATIVE_EXIT_EQUALS_CLOSE');
  handle.emit('close', 0, null); handle.stdout.end(); await tick();
  assert.ok(!guard.summary().observedSettled && !guard.restore().restored && f.effects.kill === 0, 'NATIVE_MISSING_EOF_RESTORED');
  rejected(() => handle.kill('SIGKILL')); rejected(() => f.runtimeProcess.kill(123));
  handle.stderr.end(); await tick();
  assert.ok(guard.summary().observedSettled && guard.restore().restored && guard.summary().code === 'RESTORE_PENDING'
    && f.effects.kill === 0, 'NATIVE_PENDING_FAILURE_ERASED_OR_SIGNAL_USED');
});

test('browser UTF8 is checked per stream, overflow and original capture write errors remain sticky without ending global capture', async () => {
  const valid = fixture(), guard = installPrivacyBrowserNativeGuard(valid.input); valid.launch();
  valid.child.stdout.write(Buffer.from([0xc3])); valid.child.stdout.write(Buffer.from([0xb1])); await finish(valid);
  assert.ok(guard.summary().code === 'OK' && guard.summary().observedSettled && !valid.capture.channels.stdout.ended, 'NATIVE_SPLIT_UTF8_OR_GLOBAL_END');
  guard.restore(); valid.capture.end('stdout'); valid.capture.end('stderr');
  assert.ok(valid.capture.text('stdout').includes('ñ'), 'NATIVE_UTF8_ORIGINAL_LOST');
  for (const kind of ['tail', 'invalid', 'overflow', 'write']) {
    const f = fixture({ limit: kind === 'overflow' ? 4 : 1024 }), observed = installPrivacyBrowserNativeGuard(f.input); f.launch();
    if (kind === 'write') Object.freeze(f.capture.channels.stdout.chunks);
    f.child.stdout.write(kind === 'tail' ? Buffer.from([0xc3]) : kind === 'invalid' ? Buffer.from([0xc3, 0x28]) : Buffer.from('synthetic'));
    await finish(f); const state = observed.summary();
    assert.ok(state.code !== 'OK' && state.observedSettled && !f.capture.channels.stdout.ended && !f.capture.channels.stderr.ended, 'NATIVE_BAD_OUTPUT_PREFIX_ACCEPTED');
    assert.ok(observed.restore().restored && observed.summary().code === state.code, 'NATIVE_OUTPUT_FAILURE_NOT_STICKY');
  }
});

test('native spawn failure has no fabricated handle or closure, and observer failure retains the returned process prefix', async () => {
  const failed = fixture({ spawnAction: () => { throw new Error('synthetic-private-startup'); } }), guard = installPrivacyBrowserNativeGuard(failed.input);
  rejected(() => failed.launch()); const state = guard.summary();
  assert.ok(state.spawnAttempts === 1 && !state.handleObserved && !state.exited && !state.closed && !state.observedSettled
    && guard.observedProcess() === null && !guard.restore().restored, 'NATIVE_SPAWN_THROW_INVENTED_CLOSURE');
  const f = fixture(), nativeOn = f.child.stdout.on;
  f.child.stdout.on = function(event, callback) { if (event === 'data') throw new Error('synthetic-private-hook'); return nativeOn.call(this, event, callback); };
  const observer = installPrivacyBrowserNativeGuard(f.input); rejected(() => f.launch());
  assert.ok(observer.observedProcess() === f.child && observer.summary().code === 'OBSERVER' && !observer.restore().restored, 'NATIVE_OBSERVER_FAILURE_LOST_PREFIX');
  f.child.stdout.resume(); await finish(f);
  assert.ok(observer.summary().observedSettled && observer.restore().restored && observer.summary().code === 'OBSERVER', 'NATIVE_OBSERVER_FAILURE_RETAGGED');
});

test('zero-effect rejection can restore but crossing the native boundary without a handle stays UNKNOWN with N2 intact', () => {
  const refused = fixture(), refusedGuard = installPrivacyBrowserNativeGuard(refused.input);
  rejected(() => refused.childProcess.spawn('wrong-executable', [], {}));
  const zero = refusedGuard.restore();
  assert.ok(refused.effects.spawn === 0 && !zero.effectiveCreationAttempted && zero.creationState === 'NOT_ATTEMPTED'
    && zero.restored && originalDescriptors(refused), 'NATIVE_ZERO_ATTEMPT_RESTORE_REFUSED');
  let guard, boundary;
  const uncertain = fixture({ spawnAction: () => { boundary = guard.summary(); throw new Error('synthetic-private-uncertain-creation'); } });
  guard = installPrivacyBrowserNativeGuard(uncertain.input);
  const execHook = uncertain.childProcess.exec, killHook = uncertain.runtimeProcess.kill;
  rejected(() => uncertain.launch());
  assert.ok(boundary.effectiveCreationAttempted && boundary.creationState === 'UNKNOWN' && !boundary.handleObserved, 'NATIVE_CREATION_MARKED_AFTER_RETURN');
  const result = guard.restore();
  assert.ok(!result.restored && result.effectiveCreationAttempted && result.creationState === 'UNKNOWN' && !result.observedSettled
    && result.code === 'SPAWN_ERROR' && uncertain.childProcess.exec === execHook && uncertain.runtimeProcess.kill === killHook
    && uncertain.effects.sync === 1, 'NATIVE_UNKNOWN_CREATION_UNINSTALLED_GUARD');
  for (const key of ['exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) rejected(() => uncertain.childProcess[key]('taskkill', ['/T', '/F']));
  rejected(() => new uncertain.workerThreads.Worker('synthetic')); rejected(() => uncertain.runtimeProcess.kill(123, 'SIGKILL')); rejected(() => uncertain.child.kill());
  rejected(() => installPrivacyBrowserNativeGuard(uncertain.input), 'PRIVACY_BROWSER_NATIVE_INSTALL');
  assert.ok(uncertain.effects.spawn === 1 && uncertain.effects.other === 0 && uncertain.effects.worker === 0 && uncertain.effects.kill === 0
    && !guard.restore().restored && guard.summary().code === 'SPAWN_ERROR' && guard.observedProcess() === null, 'NATIVE_UNKNOWN_CREATION_BARRIERS_LOST');
  // Discard only these private fakes; no force-uninstall, PID adoption or claim that the original had zero OS effects.
});

test('error and premature stream close never imply settlement, and foreign descriptors are not overwritten', async () => {
  const f = fixture(), guard = installPrivacyBrowserNativeGuard(f.input); f.launch();
  f.child.emit('error', new Error('synthetic-private-event')); f.child.stderr.destroy(); await tick();
  f.child.stdout.end(); f.child.emit('exit'); f.child.emit('close'); await tick();
  assert.ok(guard.summary().errorEvents === 1 && !guard.summary().stderrEof && !guard.summary().observedSettled
    && !guard.restore().restored && f.effects.kill === 0, 'NATIVE_ERROR_OR_STREAM_CLOSE_IS_EOF');
  const changed = fixture(), owner = installPrivacyBrowserNativeGuard(changed.input), wrapper = changed.childProcess.exec;
  const foreign = () => {}; Object.defineProperty(changed.childProcess, 'exec', { ...Object.getOwnPropertyDescriptor(changed.childProcess, 'exec'), value: foreign });
  assert.ok(!owner.restore().restored && changed.childProcess.exec === foreign && owner.summary().code === 'GUARD_CHANGED', 'NATIVE_FOREIGN_DESCRIPTOR_OVERWRITTEN');
  Object.defineProperty(changed.childProcess, 'exec', { ...Object.getOwnPropertyDescriptor(changed.childProcess, 'exec'), value: wrapper });
  assert.ok(owner.restore().restored && owner.restore().restored && originalDescriptors(changed) && owner.summary().code === 'GUARD_CHANGED', 'NATIVE_RESTORE_IDEMPOTENCE_OR_STICKY');
});
