import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { OriginalOutputCapture, owned, root, cache, shaFile, environment, hash as createTestHash } from './qa-runtime.mjs';
import { installPrivacyBrowserNativeGuard, preparePrivacyBrowserFiles, openOwnedPrivacyBrowser, observePrivacyBrowserNativeSink, retainPrivacyBrowserLifetime,
  createPrivacyBrowserOriginals, admitPrivacyBrowserFixture } from './qa-privacy-browser-child.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, lstat, realpath, open, rename, symlink, link, rm, writeFile } from 'node:fs/promises';
import * as workerThreads from 'node:worker_threads';
import { samePhysicalPath } from './qa-path-identity.mjs';
import { privacyBrowserControlScope, privacyBrowserControls, projectPrivacyBrowserBootstrap, privacyBrowserCanaries, projectPrivacyBrowserControlEnd, startPrivacyBrowserControlActor,
  privacyBrowserControlOutcome, privacyBrowserControlExit, privacyBrowserFailureMatches, projectPrivacyBrowserReceiptBytes, privacyBrowserSourceMatches, privacyBrowserCampaignComplete, runPrivacyBrowserControls } from './qa-privacy-browser.mjs';
import { DirectResources } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { main as qaMain } from './qa.mjs';
import { finalizeRun, cancellationState } from './qa-finalizer.mjs';
import { FrontendReservationOwner as ReservationOwner } from './qa-privacy-frontend-lifecycle.mjs';
import { PrivacyBrowserCapture, knownSecretVariants } from './qa-privacy-browser-capture.mjs';

// fixture() uses explicit Node fakes, no native effects. Separate REAL Node/FS/Worker controls below are labelled.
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

// Node-FS REAL fixtures when QA executes these tests. Preparation/parse does NOT execute any filesystem fixture.
async function withBrowserFiles(action) {
  let fixtureDir, identity;
  try {
    const base = path.join(root, 'reports', 'privacy-browser'); await owned(base);
    for (const location of [path.join(root, 'reports'), base]) {
      try { await mkdir(location); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      const stat = await lstat(location); assert.ok(stat.isDirectory() && !stat.isSymbolicLink() && samePhysicalPath(location, await realpath(location)), 'FILES_TEST_NAMESPACE');
    }
    fixtureDir = path.join(base, 'qa-fs-' + randomUUID()); await mkdir(fixtureDir);
    identity = await lstat(fixtureDir, { bigint: true });
    assert.ok(!identity.isSymbolicLink() && identity.isDirectory() && samePhysicalPath(fixtureDir, await realpath(fixtureDir)), 'FILES_TEST_CREATION_IDENTITY');
    await action({ fixtureDir, actorDir: path.join(fixtureDir, 'actor-' + randomUUID()) });
  } catch (error) {
    if (error.code === 'ERR_ASSERTION') throw error; throw new Error('PRIVACY_BROWSER_FILES_TEST_IO'); // No native error/path in TAP.
  } finally {
    if (identity) {
      try {
        const current = await lstat(fixtureDir, { bigint: true });
        if (current.isSymbolicLink() || !current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino
            || !samePhysicalPath(fixtureDir, await realpath(fixtureDir))) throw new Error();
        await rm(fixtureDir, { recursive: true, force: false }); // TEST-only cleanup by fixture identity; helper has no delete API.
      } catch { throw new Error('PRIVACY_BROWSER_FILES_TEST_CLEANUP_UNVERIFIED'); }
    }
  }
}
async function emptyFile(location) { const handle = await open(location, 'wx'); await handle.close(); }

test('Node-FS exclusive actor creation returns a private live capability and an exact empty C4 observation', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir), state = files.summary(), paths = files.paths();
    assert.ok(state.state === 'READY' && state.createdDirs === 3 && state.confirmedDirs === 3 && Object.isFrozen(files)
      && Object.isFrozen(paths) && JSON.stringify(files) === '{}', 'FILES_CREATION_CAPABILITY');
    assert.ok(paths.actorDir === actorDir && paths.artifactsDir === path.join(actorDir, 'artifacts') && paths.tmpDir === path.join(actorDir, 'tmp'), 'FILES_INTERNAL_PARAMETERS');
    const first = files.enumerate(), second = files.enumerate(), frame = await first;
    assert.ok(first === second && frame.schema === 1 && frame.complete && frame.scopes[0] === 0 && frame.scopes[1] === 0
      && frame.unexpectedFiles === 0 && frame.links === 0 && frame.identityChanges === 0, 'FILES_EMPTY_FRAME');
    assert.ok(Object.keys(frame).sort().join() === 'complete,identityChanges,links,schema,scopes,unexpectedFiles'
      && Object.isFrozen(frame) && Object.isFrozen(frame.scopes), 'FILES_OPEN_FRAME_SHAPE');
    const ended = files.summary();
    assert.ok(ended.openDirs === 0 && ended.openedDirs === ended.closedDirs && ended.peakOpenDirs <= 9
      && !('artifactSafe' in ended) && !('resourcesClosed' in ended) && !JSON.stringify(ended).includes(actorDir), 'FILES_DIR_CLOSE_OR_RAW_SUMMARY');
  });
});

test('Node-FS existing actors and outside or missing parents reject without adoption or recursive creation', async () => {
  await withBrowserFiles(async ({ actorDir, fixtureDir }) => {
    await mkdir(actorDir); const original = await lstat(actorDir, { bigint: true });
    const existing = await preparePrivacyBrowserFiles(actorDir), rejectedFrame = await existing.enumerate();
    const current = await lstat(actorDir, { bigint: true }); let pathsRejected = false;
    try { existing.paths(); } catch (error) { pathsRejected = error.message === 'PRIVACY_BROWSER_FILES_NOT_READY'; }
    assert.ok(!rejectedFrame.complete && existing.summary().createdDirs === 0 && pathsRejected
      && current.dev === original.dev && current.ino === original.ino, 'FILES_EXISTING_ACTOR_ADOPTED');
    const outside = path.join(root, 'reports', 'qa-outside-' + randomUUID());
    const denied = await preparePrivacyBrowserFiles(outside); let absent = false;
    try { await lstat(outside); } catch (error) { absent = error.code === 'ENOENT'; }
    assert.ok(absent && denied.summary().creationAttempts === 0 && !(await denied.enumerate()).complete, 'FILES_OUTSIDE_EFFECT');
    const missing = path.join(path.dirname(fixtureDir), randomUUID(), 'actor-' + randomUUID());
    const noParent = await preparePrivacyBrowserFiles(missing);
    assert.ok(noParent.summary().createdDirs === 0 && !(await noParent.enumerate()).complete, 'FILES_PARENT_MAGIC');
  });
});

test('Node-FS counts every arbitrary file in artifacts or other actor outputs without reading contents or clearing evidence', async () => {
  await withBrowserFiles(async ({ actorDir, fixtureDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir), paths = files.paths();
    const nested = path.join(paths.artifactsDir, 'nested'); await mkdir(nested);
    const arbitrary = path.join(nested, 'arbitrary.not-media'); await emptyFile(arbitrary);
    await emptyFile(path.join(paths.tmpDir, 'profile-residue')); await emptyFile(path.join(actorDir, 'unknown-output.bin'));
    const frame = await files.enumerate();
    assert.ok(frame.complete && frame.scopes[0] === 1 && frame.scopes[1] === 2 && frame.unexpectedFiles === 2, 'FILES_EXTENSION_OR_OUTPUT_ALLOWLIST');
    await rename(arbitrary, path.join(fixtureDir, 'moved-evidence'));
    assert.ok(await files.enumerate() === frame && frame.scopes[0] === 1 && !JSON.stringify(frame).includes('arbitrary.not-media'), 'FILES_CACHE_ERASED_FOUND');
    assert.ok((await lstat(path.join(fixtureDir, 'moved-evidence'))).isFile() && files.summary().openDirs === 0, 'FILES_HELPER_DELETED_EVIDENCE');
  });
});

test('Node-FS never follows a symlink or Windows junction and rejects a hardlinked regular file', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir), paths = files.paths();
    await symlink(paths.artifactsDir, path.join(paths.tmpDir, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
    const frame = await files.enumerate();
    assert.ok(!frame.complete && frame.links > 0 && files.summary().openDirs === 0 && files.summary().openedDirs === files.summary().closedDirs, 'FILES_LINK_FOLLOWED_OR_HANDLE_LEAK');
  });
  await withBrowserFiles(async ({ actorDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir), paths = files.paths(), source = path.join(paths.tmpDir, 'source');
    await emptyFile(source); await link(source, path.join(paths.artifactsDir, 'hardlink'));
    const frame = await files.enumerate();
    assert.ok(!frame.complete && frame.links > 0 && (await lstat(source, { bigint: true })).nlink > 1n, 'FILES_HARDLINK_ACCEPTED');
  });
});

test('Node-FS directory identity swap or missing creation prefix yields incomplete without adopting the replacement', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir), paths = files.paths();
    const before = await lstat(paths.artifactsDir, { bigint: true }); await rename(paths.artifactsDir, paths.artifactsDir + '-original'); await mkdir(paths.artifactsDir);
    const replacement = await lstat(paths.artifactsDir, { bigint: true }), frame = await files.enumerate();
    assert.ok((replacement.dev !== before.dev || replacement.ino !== before.ino) && !frame.complete && frame.identityChanges > 0
      && files.summary().state === 'INCOMPLETE', 'FILES_REPLACEMENT_ADOPTED');
  });
  await withBrowserFiles(async ({ actorDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir), paths = files.paths(); await rename(paths.tmpDir, paths.tmpDir + '-missing');
    assert.ok(!(await files.enumerate()).complete && files.summary().code !== 'OK', 'FILES_MISSING_PREFIX_ACCEPTED');
  });
});

test('Node-FS depth excess unwinds every real Dir handle within the nine-handle bound', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir), paths = files.paths(); let directory = paths.tmpDir;
    for (let depth = 0; depth < 8; depth++) { directory = path.join(directory, 'level'); await mkdir(directory); }
    const frame = await files.enumerate(), state = files.summary();
    assert.ok(!frame.complete && state.code === 'DEPTH_LIMIT' && state.peakOpenDirs === 9 && state.openDirs === 0
      && state.openedDirs === state.closedDirs && state.uncertainDirs === 0, 'FILES_DEPTH_OR_DIR_CLOSE_BOUND');
  });
});

// N2: real private FS/OriginalOutputCapture with fake module/client APIs. Chromium is NEVER launched by these fixtures.
const deferredOwner = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function ownerFixture(actorDir, hooks = {}) {
  const f = fixture({ spawnAction: child => { if (hooks.unknown) throw new Error('synthetic-native-creation-unknown'); child.stdout.write(Buffer.from('synthetic-owner-startup')); } });
  const files = await preparePrivacyBrowserFiles(actorDir), counts = { load: 0, launch: 0, connect: 0, context: 0, page: 0, contextClose: 0, browserClose: 0, serverClose: 0 };
  f.runtimeProcess.env = { TEMP: 'original-temp', TMP: 'original-tmp', KEEP: 'untouched' };
  Object.defineProperty(f.runtimeProcess.env, 'TMP', { value: 'original-tmp', writable: false, configurable: true, enumerable: false });
  const originalEnv = Object.getOwnPropertyDescriptors(f.runtimeProcess.env); let connected = false, launchOptions, contextOptions;
  class Context extends EventEmitter {
    pages() { return hooks.fail === 'attach' ? [{}] : []; }
    async newPage() { counts.page++; hooks.pageStarted?.resolve(); if (hooks.fail === 'page') throw new Error('synthetic-private-page'); await hooks.pageGate?.promise; return page; }
    async close() { counts.contextClose++; hooks.contextCloseStarted?.resolve(); await hooks.contextCloseGate?.promise; this.emit('close'); }
  }
  const context = new Context(), page = { syntheticPage: true };
  const browser = {
    async newContext(options) { counts.context++; contextOptions = options; hooks.contextStarted?.resolve(); if (hooks.fail === 'context') throw new Error('synthetic-private-context'); await hooks.contextGate?.promise; return context; },
    async close() { counts.browserClose++; connected = false; if (hooks.fail === 'browserClose') throw new Error('synthetic-private-browser-close'); },
    isConnected: () => connected,
  };
  const server = { process: () => hooks.fail === 'identity' ? {} : f.child, wsEndpoint: () => 'ws://127.0.0.1:12345/synthetic-private-endpoint',
    async close() { counts.serverClose++; if (hooks.blockKill) { try { f.childProcess.execFile('taskkill', ['/T', '/F']); } catch { /* library swallows, N0 must remember */ } } await finish(f); } };
  const library = { chromium: {
    async launchServer(options) { counts.launch++; launchOptions = options;
      f.childProcess.spawn(options.executablePath, ['--remote-debugging-pipe'], { shell: undefined, env: options.env, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
      hooks.launchStarted?.resolve(); await hooks.launchGate?.promise; return server; },
    async connect() { counts.connect++; if (hooks.fail === 'connect') throw new Error('synthetic-private-connect'); connected = true; return browser; },
  } };
  const config = { files, outputCapture: f.capture, executable: f.executable, executableSha256: '0'.repeat(64), env: { PATH: 'synthetic-own-tools' },
    origin: 'http://127.0.0.1:12345', stopGate: async () => hooks.stop !== true, observationMs: hooks.observationMs ?? 500 };
  const deps = { childProcess: f.childProcess, workerThreads: f.workerThreads, runtimeProcess: f.runtimeProcess, syncExports: f.syncExports,
    verifyExecutable: async () => hooks.badBinary !== true,
    loadPlaywright: async () => { counts.load++;
      assert.ok(f.effects.sync === 1 && f.runtimeProcess.env.TEMP === files.paths().tmpDir && f.runtimeProcess.env.TMPDIR === files.paths().tmpDir, 'OWNER_LIBRARY_IMPORTED_BEFORE_GUARD_OR_TEMP'); return library; } };
  return { f, files, counts, config, deps, originalEnv, context, browser, server, page, launchOptions: () => launchOptions, contextOptions: () => contextOptions };
}
async function ownerOpeningRejected(owner) { let failed = false; try { await owner.ready; } catch (error) { failed = error.message === 'PRIVACY_BROWSER_OWNER_OPENING' && error.cause === undefined; }
  assert.ok(failed, 'OWNER_READY_FAILURE_NOT_SANITIZED'); }

test('N2 capability precedes every creation and real fake-spawn observers, temp bindings, close and artifact barriers compose by reference', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const h = await ownerFixture(actorDir), owner = openOwnedPrivacyBrowser(h.config, h.deps);
    assert.ok(h.f.effects.spawn === 0 && h.counts.load === 0 && Object.isFrozen(owner) && JSON.stringify(owner) === '{}', 'OWNER_CAPABILITY_TOO_LATE');
    rejected(() => owner.page(), 'PRIVACY_BROWSER_OWNER_NOT_READY'); await owner.ready;
    assert.ok(owner.page() === h.page && h.counts.page === 1 && h.f.effects.spawn === 1 && owner.summary().guard.handleObserved
      && h.launchOptions().env.TEMP === h.files.paths().tmpDir && h.contextOptions().acceptDownloads === false, 'OWNER_READY_REFERENCES');
    assert.ok(h.files.summary().state === 'READY' && !h.f.capture.channels.stdout.ended, 'OWNER_PREMATURE_ENUM_OR_CAPTURE_END');
    const first = owner.close(), second = owner.close(); assert.ok(first === second, 'OWNER_CLOSE_NOT_SINGLE_PROMISE'); await first;
    const state = owner.summary();
    assert.ok(state.state === 'CLOSED' && state.closeSettled && state.environmentRestored && state.guard.restored && state.guard.observedSettled
      && h.counts.contextClose === 1 && h.counts.browserClose === 1 && h.counts.serverClose === 1 && !h.browser.isConnected(), 'OWNER_PREFIX_NOT_CLOSED');
    assert.ok(h.f.runtimeProcess.env.TEMP === 'original-temp' && h.f.runtimeProcess.env.TMP === 'original-tmp' && !Object.hasOwn(h.f.runtimeProcess.env, 'TMPDIR')
      && originalDescriptors(h.f) && !h.f.capture.channels.stdout.ended && h.f.capture.bytes > 0, 'OWNER_RESTORE_OR_GLOBAL_EOF');
    assert.ok(Object.entries(h.originalEnv).every(([key, before]) => { const after = Object.getOwnPropertyDescriptor(h.f.runtimeProcess.env, key);
      return after.value === before.value && after.writable === before.writable && after.enumerable === before.enumerable && after.configurable === before.configurable; }), 'OWNER_ENV_DESCRIPTOR_FLAGS');
    assert.ok(!('resourcesClosed' in state) && !JSON.stringify(state).includes('synthetic-private-endpoint'), 'OWNER_GLOBAL_OR_RAW_SUMMARY');
    const frame = await owner.checkArtifacts();
    assert.ok(frame.artifactSafe && frame.observed && h.files.summary().state === 'ENUMERATED', 'OWNER_ARTIFACT_BARRIER');
    for (const kind of ['email', 'password', 'body', 'access', 'refresh', 'verification']) owner.capture().registerSecret(kind, 'synthetic-owned-' + kind);
    assert.ok(owner.capture().sealSecrets().complete && owner.capture().evaluate().state === 'EMPTY', 'OWNER_LATE_SECRET_REGISTRATION');
  });
});

test('N2 failures in identity, connect, context, attach or page retain and close every actually returned prefix', async () => {
  for (const fail of ['identity', 'connect', 'context', 'attach', 'page']) await withBrowserFiles(async ({ actorDir }) => {
    const h = await ownerFixture(actorDir, { fail }), owner = openOwnedPrivacyBrowser(h.config, h.deps);
    await ownerOpeningRejected(owner); await owner.close();
    const state = owner.summary();
    assert.ok(state.code !== 'OK' && state.closeSettled && state.environmentRestored && state.guard.restored && state.guard.observedSettled
      && h.counts.serverClose === 1 && h.counts.browserClose === (['identity', 'connect'].includes(fail) ? 0 : 1), 'OWNER_FAILED_PREFIX_LOST');
    assert.ok(h.counts.contextClose === (['attach', 'page'].includes(fail) ? 1 : 0) && !(await owner.checkArtifacts()).artifactSafe
      && h.files.summary().state === 'READY', 'OWNER_FAILED_PREFIX_ENUMERATED');
  });
});

test('N2 stop during launch, context or page creation retains late returns and seals all later creation', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const h = await ownerFixture(actorDir), owner = openOwnedPrivacyBrowser(h.config, h.deps), closing = owner.close();
    await ownerOpeningRejected(owner); await closing;
    assert.ok(h.f.effects.spawn === 0 && h.counts.load === 0 && h.f.effects.sync === 0 && owner.summary().closeSettled, 'OWNER_IMMEDIATE_CLOSE_CREATED_RESOURCE');
  });
  for (const stage of ['launch', 'context', 'page']) await withBrowserFiles(async ({ actorDir }) => {
    const started = deferredOwner(), gate = deferredOwner(), hooks = { [stage + 'Started']: started, [stage + 'Gate']: gate };
    const h = await ownerFixture(actorDir, hooks), owner = openOwnedPrivacyBrowser(h.config, h.deps);
    try {
      await Promise.race([started.promise, owner.ready.catch(() => {})]);
      assert.ok(h.counts[stage] === 1, 'OWNER_STAGE_NOT_REACHED');
      const closing = owner.close(); gate.resolve(); await ownerOpeningRejected(owner); await closing;
      assert.ok(h.counts.serverClose === 1 && h.counts.browserClose === (stage === 'launch' ? 0 : 1)
        && h.counts.contextClose === (stage === 'launch' ? 0 : 1) && h.counts.page === (stage === 'page' ? 1 : 0)
        && owner.summary().closeSettled && owner.summary().environmentRestored, 'OWNER_LATE_OBJECT_ABANDONED_OR_NEW_CREATION');
    } finally { gate.resolve(); await owner.close(); }
  });
});

test('N2 independent cleanup survives rejected browser close and absorbed N2 kills, while unknown native creation stays quarantined', async () => {
  for (const mode of ['browserClose', 'blocked', 'unknown']) await withBrowserFiles(async ({ actorDir }) => {
    const h = await ownerFixture(actorDir, { fail: mode === 'browserClose' ? mode : undefined, blockKill: mode === 'blocked', unknown: mode === 'unknown', observationMs: mode === 'unknown' ? 20 : 500 });
    const owner = openOwnedPrivacyBrowser(h.config, h.deps);
    if (mode === 'unknown') await ownerOpeningRejected(owner); else await owner.ready;
    await owner.close(); const state = owner.summary();
    assert.ok(state.state === 'INCOMPLETE' && !(await owner.checkArtifacts()).artifactSafe && h.files.summary().state === 'READY', 'OWNER_FAILURE_ACCEPTED');
    if (mode === 'unknown') {
      assert.ok(!state.closeSettled && !state.environmentRestored && !state.guard.restored && state.guard.creationState === 'UNKNOWN'
        && h.f.effects.kill === 0, 'OWNER_UNKNOWN_CREATION_RELEASED'); // Private fake refs only; never force-uninstall.
    } else assert.ok(h.counts.serverClose === 1 && state.closeSettled && state.environmentRestored && state.guard.restored
      && h.f.effects.kill === 0 && (mode !== 'blocked' || state.guard.blockedAttempts > 0), 'OWNER_CLEANUP_NOT_INDEPENDENT');
  });
});

test('N2 rejects untrusted config and binary admission before effects and never blindly overwrites a foreign temp descriptor', async () => {
  for (const mode of ['getter', 'binary', 'environment', 'deadline', 'output-getter', 'stop', 'files']) await withBrowserFiles(async ({ actorDir }) => {
    const h = await ownerFixture(actorDir, { badBinary: mode === 'binary', stop: mode === 'stop' }); let read = false;
    if (mode === 'getter') Object.defineProperty(h.config, 'executable', { get() { read = true; throw new Error('synthetic-private-config'); } });
    if (mode === 'environment') h.config.env = { NODE_OPTIONS: 'synthetic-injection' };
    if (mode === 'deadline') h.config.observationMs = { valueOf() { read = true; return 1; } };
    if (mode === 'output-getter') Object.defineProperty(h.config.outputCapture, 'limit', { get() { read = true; return 8 * 1024 * 1024; } });
    if (mode === 'files') { const location = h.files.paths().artifactsDir; await rename(location, location + '-old'); await mkdir(location); }
    const owner = openOwnedPrivacyBrowser(h.config, h.deps); await ownerOpeningRejected(owner); await owner.close();
    assert.ok(!read && h.counts.load === 0 && h.f.effects.spawn === 0 && h.f.effects.sync === 0 && h.f.runtimeProcess.env.TEMP === 'original-temp', 'OWNER_ADMISSION_AFTER_EFFECT');
  });
  await withBrowserFiles(async ({ actorDir }) => {
    const h = await ownerFixture(actorDir), owner = openOwnedPrivacyBrowser(h.config, h.deps); await owner.ready;
    h.f.runtimeProcess.env.TEMP = 'foreign-temp'; await owner.close();
    assert.ok(h.f.runtimeProcess.env.TEMP === 'foreign-temp' && !owner.summary().environmentRestored && owner.summary().code === 'ENV_CHANGED'
      && h.f.runtimeProcess.env.TMP === 'original-tmp' && !Object.hasOwn(h.f.runtimeProcess.env, 'TMPDIR'), 'OWNER_FOREIGN_ENV_OVERWRITTEN');
  });
});

test('N2 observation timeout keeps context work, guard and temp bindings until actual late settlement without artifact enumeration', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const gate = deferredOwner(), started = deferredOwner(), h = await ownerFixture(actorDir, { contextCloseGate: gate, contextCloseStarted: started, observationMs: 20 });
    const owner = openOwnedPrivacyBrowser(h.config, h.deps); await owner.ready;
    const closing = owner.close(); await started.promise; await closing;
    assert.ok(!owner.summary().closeSettled && !owner.summary().guard.restored && !owner.summary().environmentRestored
      && h.f.runtimeProcess.env.TEMP === h.files.paths().tmpDir && h.files.summary().state === 'READY', 'OWNER_TIMEOUT_RELEASED_PREFIX');
    gate.resolve(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
    assert.ok(owner.summary().closeSettled && owner.summary().environmentRestored && owner.summary().guard.restored
      && owner.summary().code !== 'OK' && h.counts.contextClose === 1 && !(await owner.checkArtifacts()).artifactSafe, 'OWNER_LATE_SETTLEMENT_RETAGGED');
  });
});

test('N2 keeps N0 and temporary env while C2 still owns a real pending fake-handle disposal after context close', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const h = await ownerFixture(actorDir, { observationMs: 20 }), owner = openOwnedPrivacyBrowser(h.config, h.deps);
    await owner.ready; const gate = deferredOwner(), started = deferredOwner(); let ownedDisposals = 0, borrowedDisposals = 0;
    const borrowed = { async evaluateHandle(fn) { const material = await fn('ordinary-diagnostic'); return {
      async evaluate(snapshot, budget) { return snapshot(material, budget); },
      async dispose() { ownedDisposals++; started.resolve(); await gate.promise; },
    }; }, async dispose() { borrowedDisposals++; } };
    h.context.emit('console', { args: () => [borrowed], text: () => 'ordinary-diagnostic', type: () => 'log',
      location: () => ({ url: 'http://127.0.0.1/diagnostic', line: 0, column: 0 }) });
    try {
      await started.promise; await owner.close();
      assert.ok(owner.capture().captureSummary().pending === 1 && !owner.summary().guard.restored && !owner.summary().environmentRestored
        && !owner.summary().closeSettled && h.files.summary().state === 'READY', 'OWNER_PENDING_CAPTURE_RELEASED');
    } finally { gate.resolve(); }
    for (let tick = 0; tick < 20 && !owner.summary().closeSettled; tick++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(owner.summary().closeSettled && owner.summary().guard.restored && owner.summary().environmentRestored && owner.summary().code !== 'OK'
      && ownedDisposals === 1 && borrowedDisposals === 0 && !(await owner.checkArtifacts()).artifactSafe, 'OWNER_CAPTURE_SETTLEMENT_RETAGGED');
  });
});

test('N2 actual executable fence rejects browsers dotdot escape before hash/import/spawn and keeps a canonical in-subtree binding', async () => {
  await withBrowserFiles(async ({ fixtureDir }) => {
    const browserRoot = path.join(cache, 'browsers'); await owned(browserRoot);
    for (const location of [cache, browserRoot]) {
      try { await mkdir(location); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      const stat = await lstat(location);
      assert.ok(stat.isDirectory() && !stat.isSymbolicLink() && samePhysicalPath(location, await realpath(location)), 'EXECUTABLE_TEST_NAMESPACE');
    }
    const binaryDir = path.join(browserRoot, 'qa-fence-' + randomUUID()); let identity;
    try {
      await mkdir(binaryDir); identity = await lstat(binaryDir, { bigint: true });
      assert.ok(identity.isDirectory() && !identity.isSymbolicLink() && samePhysicalPath(binaryDir, await realpath(binaryDir)), 'EXECUTABLE_TEST_CREATION_IDENTITY');
      const inside = path.join(binaryDir, 'small-reference.bin'), outside = path.join(fixtureDir, 'outside-reference.bin');
      await emptyFile(inside); await emptyFile(outside); const hash = await shaFile(outside);
      assert.ok(await shaFile(inside) === hash, 'EXECUTABLE_TEST_MATCHING_HASH');
      const escape = browserRoot + path.sep + '..' + path.sep + '..' + path.sep + 'privacy-browser' + path.sep + path.basename(fixtureDir) + path.sep + 'outside-reference.bin';
      assert.ok(path.resolve(escape) === outside, 'EXECUTABLE_TEST_ESCAPE_NOT_EXERCISED');
      for (const executable of [escape, outside, browserRoot, path.dirname(browserRoot), path.relative(root, inside),
        binaryDir + path.sep + '.' + path.sep + 'small-reference.bin', null, 1, {}, inside]) {
        const h = await ownerFixture(path.join(fixtureDir, 'actor-' + randomUUID())); let hashes = 0, hashedCanonical = false;
        h.config.executable = executable; h.config.executableSha256 = hash;
        delete h.deps.verifyExecutable; // Exercise the REAL default frontier, never a boolean replacement verifier.
        h.deps.hashExecutable = async location => { hashes++; hashedCanonical = location === inside; return shaFile(location); };
        const owner = openOwnedPrivacyBrowser(h.config, h.deps);
        try {
          if (executable === inside) {
            await owner.ready; await owner.close();
            assert.ok(hashes === 1 && hashedCanonical && h.counts.load === 1 && h.f.effects.spawn === 1
              && h.f.calls.args[0] === inside && owner.summary().code === 'OK', 'EXECUTABLE_CANONICAL_BINDING_REJECTED_OR_CHANGED');
          } else {
            await ownerOpeningRejected(owner); await owner.close();
            assert.ok(hashes === 0 && h.counts.load === 0 && h.f.effects.spawn === 0 && h.f.effects.sync === 0, 'EXECUTABLE_ESCAPE_REACHED_HASH_OR_EFFECT');
          }
        } finally { await owner.close(); }
      }
    } finally {
      if (identity) {
        const current = await lstat(binaryDir, { bigint: true });
        assert.ok(current.isDirectory() && !current.isSymbolicLink() && current.dev === identity.dev && current.ino === identity.ino
          && samePhysicalPath(binaryDir, await realpath(binaryDir)), 'EXECUTABLE_TEST_CLEANUP_IDENTITY');
        await rm(binaryDir, { recursive: true, force: false }); // TEST-owned tiny fixture only, never a cached Chromium installation.
      }
    }
  });
});

// N3a pure data oracles, no FD/receipt/native ownership is created by valid JSON.
const bootstrapData = () => ({ schema: 1, runId: '20261023123456789-12345678-1234-1234-1234-123456789abc',
  actorId: 'abcdefab-1234-1234-1234-abcdefabcdef', scenario: 'console-negative', nonce: 'ab'.repeat(16),
  sourceSha256: '01'.repeat(32), receiptSha256: '23'.repeat(32) });
function rejectedBootstrap(value) {
  let error; try { projectPrivacyBrowserBootstrap(value); } catch (failure) { error = failure; }
  assert.ok(error instanceof Error && error.message === 'PRIVACY_BROWSER_BOOTSTRAP_INVALID' && error.cause === undefined, 'BOOTSTRAP_UNSAFE_REJECTION');
}

test('N3a controls are exactly ten immutable identities and scope is not E2-B or a runtime result', () => {
  assert.ok(privacyBrowserControls.length === 10 && new Set(privacyBrowserControls).size === 10 && Object.isFrozen(privacyBrowserControls), 'BOOTSTRAP_CONTROL_INVENTORY');
  assert.ok(privacyBrowserControls.join(',') === 'prebound-stop,invalid-config,console-negative,console-positive,weberror-negative,weberror-positive,requestfailed-negative,requestfailed-positive,failure,cancel'
    && privacyBrowserControlScope === 'NATIVE_BROWSER_CONTROL_NOT_E2B' && !privacyBrowserControls.includes('console') && !privacyBrowserControls.includes('CONSOLE-NEGATIVE'), 'BOOTSTRAP_CONTROL_ALIAS_OR_SCOPE');
});

test('N3a projects only seven bounded primitive fields, frozen and roundtrippable as data but never a capability', () => {
  for (const scenario of privacyBrowserControls) {
    const input = Object.assign(Object.create(null), bootstrapData(), { scenario }), result = projectPrivacyBrowserBootstrap(input);
    assert.ok(Object.isFrozen(result) && Object.getPrototypeOf(result) === null && Object.keys(result).length === 7
      && Object.keys(input).every(key => result[key] === input[key]) && Buffer.byteLength(JSON.stringify(result), 'utf8') <= 4096, 'BOOTSTRAP_VALID_DATA');
    const json = JSON.parse(JSON.stringify(result)), again = projectPrivacyBrowserBootstrap(json);
    assert.ok(again.actorId === result.actorId && !('launch' in json) && !('close' in json) && !('actorDir' in json) && !('fd' in json), 'BOOTSTRAP_JSON_MINTED_AUTHORITY');
  }
});

test('N3a rejects shapes, accessors, proxies and serialization hooks without invoking input code', () => {
  let touched = false;
  const getter = Object.defineProperty(bootstrapData(), 'scenario', { get() { touched = true; throw new Error('synthetic-private-getter'); } });
  const hook = { ...bootstrapData(), toJSON() { touched = true; return bootstrapData(); } };
  const proxy = new Proxy(bootstrapData(), { get() { touched = true; throw new Error('synthetic-private-get'); },
    ownKeys() { touched = true; throw new Error('synthetic-private-keys'); }, getPrototypeOf() { touched = true; throw new Error('synthetic-private-prototype'); } });
  const missing = bootstrapData(); delete missing.nonce;
  const revocable = Proxy.revocable(bootstrapData(), {}); revocable.revoke();
  for (const input of [null, [], 'synthetic-json', missing, getter, hook, proxy, revocable.proxy,
    Object.assign(Object.create({ inherited: true }), bootstrapData()), { ...bootstrapData(), [Symbol('synthetic')]: 1 },
    { ...bootstrapData(), sourceSha256: { toString() { touched = true; return '0'.repeat(64); } } }]) rejectedBootstrap(input);
  assert.ok(!touched, 'BOOTSTRAP_INPUT_HOOK_EXECUTED');
});

test('N3a rejects nonfinite/schema/grammar/large fields and free routes before any fake launch effect', () => {
  const good = bootstrapData(); let launches = 0;
  const bad = [{ ...good, schema: NaN }, { ...good, schema: Infinity }, { ...good, schema: '1' }, { ...good, actorId: good.actorId.toUpperCase() },
    { ...good, runId: '\u0017' + good.runId }, { ...good, runId: good.runId.slice(1) }, { ...good, actorId: 'synthetic-invalid' },
    { ...good, nonce: 'prefix-' + good.nonce }, { ...good, nonce: 'A'.repeat(32) }, { ...good, sourceSha256: 'g'.repeat(64) },
    { ...good, receiptSha256: 'A'.repeat(64) }, { ...good, sourceSha256: 'x'.repeat(10000) }, { ...good, scenario: 'console-negative ' },
    ...['path', 'executable', 'env', 'script', 'selector', 'port'].map(key => ({ ...good, [key]: 'synthetic-free-route' }))];
  for (const input of bad) {
    rejectedBootstrap(input);
    try { projectPrivacyBrowserBootstrap(input); launches++; } catch { /* admission precedes a fake effect; no raw assertion data */ }
  }
  assert.ok(launches === 0, 'BOOTSTRAP_EFFECT_BEFORE_VALIDATION');
});

test('N3a canaries have exactly six finite fictitious RAM-only classes and invalid nonce never coerces or exports detail', () => {
  const values = privacyBrowserCanaries('ab'.repeat(16));
  assert.ok(Object.isFrozen(values) && Object.getPrototypeOf(values) === null && Object.keys(values).sort().join() === 'access,body,email,password,refresh,verification'
    && new Set(Object.values(values)).size === 6 && Object.values(values).every(value => typeof value === 'string' && value.length > 0 && value.length <= 128 && value.isWellFormed()), 'BOOTSTRAP_CANARY_SHAPE');
  let touched = false;
  for (const nonce of [null, undefined, 0, '', 'ab', 'A'.repeat(32), 'x'.repeat(10000), { toString() { touched = true; return 'ab'.repeat(16); } }]) {
    let error; try { privacyBrowserCanaries(nonce); } catch (failure) { error = failure; }
    assert.ok(error instanceof Error && error.message === 'PRIVACY_BROWSER_CANARIES_INVALID' && error.cause === undefined, 'BOOTSTRAP_CANARY_REJECTION');
  }
  assert.ok(!touched, 'BOOTSTRAP_CANARY_COERCED');
});

const earlyEnd = (bootstrap, overrides = {}) => ({ schema: 1, scope: privacyBrowserControlScope, layer: 'NODE_FD_TRANSPORT_ONLY',
  runId: bootstrap.runId, actorId: bootstrap.actorId, scenario: bootstrap.scenario,
  status: bootstrap.scenario === 'prebound-stop' ? 'EXPECTED_STOP' : bootstrap.scenario === 'invalid-config' ? 'EXPECTED_REJECTION' : 'NOT_IMPLEMENTED',
  code: bootstrap.scenario === 'prebound-stop' ? 'PREBOUND_STOP' : bootstrap.scenario === 'invalid-config' ? 'INVALID_OPTIONS' : 'NOT_IMPLEMENTED',
  cancelled: bootstrap.scenario === 'prebound-stop', browserLaunches: 0, networkServers: 0, capture: null, artifacts: null, outputSafe: true, fdClosed: true, ...overrides });
async function withControlRun(action) {
  let directory, identity, actor;
  try {
    const base = path.join(root, 'reports', 'privacy-browser'); await owned(base);
    for (const location of [path.join(root, 'reports'), base]) { try { await mkdir(location); } catch (error) { if (error.code !== 'EEXIST') throw error; } }
    const runId = new Date().toISOString().replace(/\D/g, '') + '-' + randomUUID(); directory = path.join(base, runId);
    await mkdir(directory); identity = await lstat(directory, { bigint: true });
    assert.ok(identity.isDirectory() && !identity.isSymbolicLink() && samePhysicalPath(directory, await realpath(directory)), 'CONTROL_TEST_RUN_IDENTITY');
    await action({ directory, runId, track: value => { actor = value; } });
  } catch (error) { if (error.code === 'ERR_ASSERTION') throw error; throw new Error('PRIVACY_BROWSER_CONTROL_TEST_IO'); }
  finally {
    if (actor) { await actor.close(); await actor.dispose(); assert.ok(actor.evidence().disposed, 'CONTROL_TEST_NOT_DISPOSED'); }
    if (identity) { try { const current = await lstat(directory, { bigint: true });
      if (current.isSymbolicLink() || !current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino || !samePhysicalPath(directory, await realpath(directory))) throw new Error();
      await rm(directory, { recursive: true, force: false });
    } catch { throw new Error('CONTROL_TEST_CLEANUP_UNVERIFIED'); } }
  }
}

test('N3b END projection is finite, layer-specific and never labels null browser evidence CLEAN', () => {
  for (const scenario of privacyBrowserControls) {
    const input = earlyEnd({ ...bootstrapData(), scenario }), result = projectPrivacyBrowserControlEnd(input);
    assert.ok(Object.isFrozen(result) && result.capture === null && result.artifacts === null && result.browserLaunches === 0
      && result.networkServers === 0 && result.layer === 'NODE_FD_TRANSPORT_ONLY' && !('passed' in result), 'CONTROL_END_BROWSER_AUTHORITY');
  }
  const valid = earlyEnd({ ...bootstrapData(), scenario: 'invalid-config' });
  for (const input of [{ ...valid, scope: 'E2B' }, { ...valid, capture: { state: 'CLEAN' } }, { ...valid, fdClosed: false }, { ...valid, status: 'PASS' },
    { ...valid, browserLaunches: NaN }, { ...valid, code: 'synthetic-private-message' }, { ...valid, pid: 123 }, { ...valid, status: 'EXPECTED_STOP', code: 'PREBOUND_STOP', cancelled: true }]) {
    let error; try { projectPrivacyBrowserControlEnd(input); } catch (failure) { error = failure; }
    assert.ok(error instanceof Error && error.message === 'PRIVACY_BROWSER_END_INVALID' && error.cause === undefined, 'CONTROL_END_OPEN_OR_WRONG_OUTCOME');
  }
});

test('N3b invalid bootstrap is rejected before even prepare or a fake Node launch', async () => {
  let effects = 0; const controller = { prepare() { effects++; }, launch() { effects++; } };
  let error; try { await startPrivacyBrowserControlActor({ controller, directory: 'synthetic', env: {}, bootstrap: { ...bootstrapData(), executable: 'forbidden' } }); } catch (failure) { error = failure; }
  assert.ok(error?.message === 'PRIVACY_BROWSER_BOOTSTRAP_INVALID' && effects === 0, 'CONTROL_BOOTSTRAP_AFTER_EFFECT');
});

test('Node-FD REAL early controls bind the original control FD, close and EOF then dispose without actor files or Chrome', async () => {
  for (const scenario of ['prebound-stop', 'invalid-config']) await withControlRun(async ({ directory, runId, track }) => {
    const controller = new DirectResources({ runId, guard: owned, checkoutRoot: root });
    const bootstrap = { ...bootstrapData(), runId, actorId: randomUUID(), scenario };
    const actor = await startPrivacyBrowserControlActor({ controller, directory, env: environment(undefined, runId), bootstrap }); track(actor);
    const result = await actor.done; await actor.dispose(); const resource = controller.summary().resources[0];
    assert.ok(result.transportComplete && result.expectedEarlyOutcome && result.disposed && result.exitCode === (scenario === 'prebound-stop' ? 130 : 1)
      && resource.verified && resource.bindings === 1 && resource.closures === 1 && resource.disposed, 'CONTROL_REAL_FD_TRANSPORT');
    assert.ok(result.end.fdClosed && result.end.outputSafe && result.end.capture === null && result.end.artifacts === null
      && result.end.browserLaunches === 0 && result.end.networkServers === 0 && JSON.stringify(actor) === '{}', 'CONTROL_ZERO_BROWSER_MISCLASSIFIED');
    let absent = false; try { await lstat(path.join(directory, 'actor-' + bootstrap.actorId)); } catch (error) { absent = error.code === 'ENOENT'; }
    assert.ok(absent, 'CONTROL_EARLY_CREATED_BROWSER_ACTOR');
  });
});

test('private IPC is bounded and rejects oversize, queued extras and receive timeout without native process effects', async () => {
  const endpoint = () => Object.assign(new EventEmitter(), { connected: true, send(_value, done) { done(); }, disconnect() { this.connected = false; this.emit('disconnect'); } });
  const oversized = endpoint(), invalid = privateMessages(oversized), waiting = invalid.next(5);
  oversized.emit('message', { material: 'x'.repeat(4097) }); let rejected = false;
  try { await waiting; } catch (error) { rejected = error.message === 'BUSINESS_PRIVATE_MESSAGE_REJECTED'; }
  assert.ok(rejected && !oversized.connected && !invalid.healthy(), 'CONTROL_IPC_OVERSIZE');
  const queued = endpoint(), queue = privateMessages(queued); for (let count = 0; count < 3; count++) queued.emit('message', { schema: 1 });
  assert.ok(!queue.healthy() && !queued.connected, 'CONTROL_IPC_EXTRA_QUEUE');
  const idle = endpoint(); let timed = false; try { await privateMessages(idle).next(1); } catch (error) { timed = error.message === 'BUSINESS_PRIVATE_CHANNEL_TIMEOUT'; }
  assert.ok(timed, 'CONTROL_IPC_RECEIVE_TIMEOUT'); idle.disconnect();
});

class FakeControlController extends DirectResources {
  constructor(runId, mode) { super({ runId, guard: owned, checkoutRoot: root }); this.mode = mode; this.kills = 0; }
  async launch(capability, _create, install) {
    return super.launch(capability, () => {
      const child = Object.assign(new EventEmitter(), { pid: 31337, connected: true, stdout: new PassThrough(), stderr: new PassThrough() });
      this.child = child;
      child.kill = () => { this.kills++; throw new Error('FAKE_SIGNAL_NOT_ALLOWED'); };
      child.disconnect = () => { child.connected = false; child.emit('disconnect'); };
      child.send = (bootstrap, done) => {
        if (this.mode === 'send-timeout') { done(new Error('synthetic-send-timeout')); return; }
        if (this.mode.startsWith('install-')) { done(); return; } // Tests retain the live fake prefix until explicit close/EOF.
        done(); const control = this.binding(capability);
        queueMicrotask(() => {
          const ack = phase => `CRM_QA_CONTROL run=${bootstrap.runId} resource=${control.CRM_QA_CONTROL_RESOURCE} controlHash=${control.CRM_QA_CONTROL_HASH} receiver=${child.pid} phase=${phase}\n`;
          child.stdout.write(ack('BOUND'));
          if (this.mode === 'unknown') child.stdout.write('SYNTHETIC_UNKNOWN_PROTOCOL\n');
          if (this.mode === 'utf8') child.stdout.write(Buffer.from([0xc3, 0x28]));
          if (this.mode === 'overflow') child.stdout.write(Buffer.alloc(8 * 1024 * 1024 + 1));
          if (this.mode === 'early-close') { child.stdout.emit('close'); return; }
          if (this.mode !== 'missing-closed') child.stdout.write(ack('CLOSED'));
          child.stdout.write('CRM_QA_PRIVACY_BROWSER_END ' + JSON.stringify(earlyEnd(bootstrap)) + '\n');
          this.finish(this.mode === 'wrong-exit' ? 0 : 1);
        });
      };
      return child;
    }, install);
  }
  finish(code = 1) { this.child.stdout.end(); this.child.stderr.end(); this.child.emit('exit', code, null);
    setImmediate(() => { this.child.emit('close', code, null); this.child.disconnect(); }); }
}

test('parent fake transport rejects raw output, UTF8, overflow, missing CLOSED and wrong exit before accepting any END data', async () => {
  for (const mode of ['unknown', 'utf8', 'overflow', 'missing-closed', 'wrong-exit']) await withControlRun(async ({ directory, runId, track }) => {
    const controller = new FakeControlController(runId, mode), bootstrap = { ...bootstrapData(), runId, actorId: randomUUID(), scenario: 'invalid-config' };
    const actor = await startPrivacyBrowserControlActor({ controller, directory, env: environment(undefined, runId), bootstrap }); track(actor);
    const result = await actor.done;
    assert.ok(!result.transportComplete && !result.expectedEarlyOutcome && result.code !== 'OK' && controller.kills === 0 && result.disposed, 'CONTROL_BAD_TRANSPORT_ACCEPTED');
  });
});

test('parent fake interrupted EOF or send timeout retains the FD until actual fake close and EOF, with only cooperative STOP', async () => {
  for (const mode of ['early-close', 'send-timeout']) await withControlRun(async ({ directory, runId, track }) => {
    const controller = new FakeControlController(runId, mode), bootstrap = { ...bootstrapData(), runId, actorId: randomUUID(), scenario: 'invalid-config' };
    const actor = await startPrivacyBrowserControlActor({ controller, directory, env: environment(undefined, runId), bootstrap }); track(actor);
    try { await tick(); const before = actor.evidence();
      assert.ok(!before.disposed && !before.transportComplete && controller.summary().resources[0].disposed === false && controller.kills === 0, 'CONTROL_TIMEOUT_OR_EOF_FAKE_CLOSED');
      await actor.stop(); assert.ok(!actor.evidence().disposed, 'CONTROL_STOP_IS_DISPOSAL');
    } finally { controller.finish(); }
    const result = await actor.done;
    assert.ok(result.disposed && !result.transportComplete && !result.expectedEarlyOutcome && controller.kills === 0, 'CONTROL_LATE_FINISH_RETAGGED');
  });
});

class ReaderFaultController extends FakeControlController {
  constructor(runId, mode) { super(runId, mode); this.disposeCalls = 0; this.stderrAttempts = 0; }
  async dispose(capability) { this.disposeCalls++; return super.dispose(capability); }
  async launch(capability, create, install) {
    return super.launch(capability, create, (child, acknowledge) => {
      const stdoutOn = child.stdout.on, stdoutOnce = child.stdout.once, childOnce = child.once, stderrOn = child.stderr.on;
      stdoutOn.call(child.stdout, 'data', () => {}); // Independent test consumer keeps the actual PassThrough flowing, not a manufactured EOF.
      let failed = false; const thisMode = this.mode;
      child.stdout.on = function(event, callback) { if (!failed && event === 'data' && this === child.stdout && thisMode === 'install-data') { failed = true; throw new Error('synthetic-private-reader'); } return stdoutOn.call(this, event, callback); };
      child.stdout.once = function(event, callback) { if (!failed && event === 'end' && thisMode === 'install-end') { failed = true; throw new Error('synthetic-private-eof-hook'); } return stdoutOnce.call(this, event, callback); };
      child.once = function(event, callback) { if (!failed && event === 'close' && thisMode === 'install-close') { failed = true; throw new Error('synthetic-private-close-hook'); } return childOnce.call(this, event, callback); };
      child.stderr.on = (event, callback) => { this.stderrAttempts++; return stderrOn.call(child.stderr, event, callback); };
      install(child, acknowledge); // Old N3b escaped here and DirectResources disposed the FD BEFORE fake close/EOF.
    });
  }
}

test('parent reader installation failure never triggers launch rollback or releases the FD before actual fake close and readable EOF', async () => {
  for (const mode of ['install-data', 'install-close', 'install-end']) await withControlRun(async ({ directory, runId, track }) => {
    const controller = new ReaderFaultController(runId, mode), bootstrap = { ...bootstrapData(), runId, actorId: randomUUID(), scenario: 'invalid-config' };
    const actor = await startPrivacyBrowserControlActor({ controller, directory, env: environment(undefined, runId), bootstrap }); track(actor);
    try {
      await tick(); const before = actor.evidence();
      assert.ok(before.code === 'OBSERVER_INSTALL' && !before.childClosed && !before.stdoutEof && !before.stderrEof && !before.disposed
        && controller.disposeCalls === 0 && controller.summary().resources[0].disposed === false && controller.stderrAttempts > 0, 'CONTROL_INSTALL_FAILURE_PREMATURE_RELEASE');
      assert.ok(controller.child.listenerCount('exit') > 0 && controller.child.stderr.listenerCount('data') > 0 && controller.kills === 0, 'CONTROL_OTHER_OBSERVERS_SKIPPED');
    } finally { controller.finish(); }
    const result = await actor.done;
    assert.ok(result.childClosed && result.stdoutEof && result.stderrEof && result.disposed && controller.disposeCalls === 1
      && result.code === 'OBSERVER_INSTALL' && !result.transportComplete && !result.expectedEarlyOutcome && controller.kills === 0, 'CONTROL_READER_FAILURE_RETAGGED_OR_HUNG');
  });
});

// N4 metadata and native-stimulus API seams ONLY. No Chromium may be activated by this Node test bundle.
function nativeEndFixture(scenario) {
  const positive = scenario.endsWith('-positive'), target = scenario.startsWith('weberror') ? 'weberror' : scenario.startsWith('requestfailed') ? 'requestfailed' : 'console';
  return { ...earlyEnd({ ...bootstrapData(), scenario }), layer: 'NATIVE_CHROMIUM_CONTROL',
    status: scenario === 'failure' ? 'EXPECTED_FAILURE' : scenario === 'cancel' ? 'EXPECTED_CANCEL' : positive ? 'EXPECTED_LEAK' : 'CLEAN_CONTROL',
    code: scenario === 'failure' ? 'INJECTED_FAILURE' : scenario === 'cancel' ? 'BOUND_CANCEL' : 'OBSERVED', cancelled: scenario === 'cancel', browserLaunches: 1, networkServers: 1,
    capture: { state: positive ? 'LEAK' : 'CLEAN', captureSafe: !positive, sourceComplete: true, events: 1, bytes: 512, secretsComplete: true,
      sinks: Object.fromEntries(['console','weberror','requestfailed'].map(key => [key, { state: key === target ? positive ? 'LEAK' : 'CLEAN' : 'EMPTY', count: key === target ? 1 : 0 }])) },
    artifacts: { state: 'EMPTY', artifactSafe: true, observed: true, files: 0, unexpectedFiles: 0, links: 0, identityChanges: 0 },
    owner: { closed: true, environmentRestored: true, guardOK: true, processSettled: true, stdoutEof: true, stderrEof: true, httpClosed: true,
      sourceBound: true, receiptBound: true, emitted: true, observed: true, sharedUsable: target === 'console', injected: scenario === 'failure', ready: scenario === 'cancel', stopObserved: scenario === 'cancel' } };
}

test('N4 native END outcomes preserve positive LEAK/false and require all physical observations, never just expected flags', () => {
  for (const scenario of privacyBrowserControls.slice(2)) {
    const end = nativeEndFixture(scenario), projected = projectPrivacyBrowserControlEnd(end), exit = privacyBrowserControlExit(projected);
    assert.ok(Object.isFrozen(projected) && privacyBrowserControlOutcome(projected, exit, scenario === 'cancel' ? 1 : 0, scenario === 'cancel'), 'NATIVE_END_EXPECTED_SHAPE');
    if (scenario.endsWith('-positive')) assert.ok(projected.capture.state === 'LEAK' && projected.capture.captureSafe === false, 'NATIVE_LEAK_RELABELED_CLEAN');
    for (const field of ['closed','environmentRestored','guardOK','processSettled','stdoutEof','stderrEof','httpClosed','sourceBound','receiptBound','emitted','observed']) {
      assert.ok(!privacyBrowserControlOutcome({ ...end, owner: { ...end.owner, [field]: false } }, exit, scenario === 'cancel' ? 1 : 0, scenario === 'cancel'), 'NATIVE_END_MISSING_REAL_BARRIER');
    }
    assert.ok(!privacyBrowserControlOutcome({ ...end, artifacts: { ...end.artifacts, state: 'FOUND', files: 1, artifactSafe: false } }, exit, 1, true), 'NATIVE_END_ARTIFACT_IGNORED');
    assert.ok(!privacyBrowserControlOutcome(end, exit === 0 ? 1 : 0, 1, true), 'NATIVE_END_EXIT_RELAXED');
  }
  const negative = nativeEndFixture('console-negative');
  assert.ok(!privacyBrowserControlOutcome({ ...negative, capture: { ...negative.capture, state: 'LEAK', captureSafe: false } }, 0), 'NATIVE_NEGATIVE_LEAK_FORGIVEN');
});

test('N4 cancel needs parent READY once and accepted bound STOP; failure needs exact private error identity', () => {
  const cancel = nativeEndFixture('cancel');
  assert.ok(!privacyBrowserControlOutcome(cancel, 130, 0, true) && !privacyBrowserControlOutcome(cancel, 130, 2, true)
    && !privacyBrowserControlOutcome(cancel, 130, 1, false), 'NATIVE_CANCEL_FROM_EXIT_OR_EXTERNAL_SIGNAL');
  const error = new Error('synthetic-identity');
  assert.ok(privacyBrowserFailureMatches(error, error) && !privacyBrowserFailureMatches(new Error('synthetic-identity'), error)
    && !privacyBrowserFailureMatches({}, {}) && !privacyBrowserControlOutcome({ ...nativeEndFixture('failure'), owner: { ...nativeEndFixture('failure').owner, injected: false } }, 1), 'NATIVE_FAILURE_IDENTITY_FORGIVEN');
});

test('N4 receipt bytes hash precedes parse and source snapshot requires exact current hash with all tooling anchors, dirty allowed', () => {
  const receipt = { schema: 2, node: '24.14.1', npm: '11.11.0', lockSha256: '1'.repeat(64), installationSha256: '2'.repeat(64),
    browser: { executable: 'browsers/own-reference', executableSha256: '3'.repeat(64) } };
  const bytes = Buffer.from(JSON.stringify(receipt));
  assert.ok(projectPrivacyBrowserReceiptBytes(bytes, createTestHash(bytes)).schema === 2, 'NATIVE_RECEIPT_VALID_BYTES');
  for (const [input, expected] of [[Buffer.from('{invalid-json'), '0'.repeat(64)], [bytes, '0'.repeat(64)], [Buffer.alloc(65537), '0'.repeat(64)]]) {
    let error; try { projectPrivacyBrowserReceiptBytes(input, expected); } catch (failure) { error = failure; }
    assert.ok(error?.message === 'PRIVACY_BROWSER_RECEIPT_BINDING' && error.cause === undefined, 'NATIVE_RECEIPT_HASH_NOT_BOUND');
  }
  const source = { sha256: 'a'.repeat(64), dirty: true, files: ['qa-privacy-browser.mjs','qa-privacy-browser-child.mjs','qa-privacy-browser.test.mjs','qa-privacy-browser-capture.mjs'].map(file => ({ file: 'scripts/' + file })) };
  assert.ok(privacyBrowserSourceMatches(source, source.sha256) && !privacyBrowserSourceMatches(source, 'b'.repeat(64))
    && !privacyBrowserSourceMatches({ ...source, files: source.files.slice(1) }, source.sha256), 'NATIVE_SOURCE_INCOMPLETE_OR_WRONG_HASH');
});

test('N4 campaign requires exactly ten ordered unique live actor outcomes, no zero, partial, duplicate or skipped acceptance', () => {
  const actors = privacyBrowserControls.map(scenario => ({ scenario, transportComplete: true, expectedControlOutcome: true }));
  assert.ok(privacyBrowserCampaignComplete(actors) && !privacyBrowserCampaignComplete([]) && !privacyBrowserCampaignComplete(actors.slice(0, 9))
    && !privacyBrowserCampaignComplete([...actors.slice(0, 9), actors[0]]) && !privacyBrowserCampaignComplete(actors.map((actor, index) => index === 8 ? { ...actor, transportComplete: false } : actor)), 'NATIVE_CAMPAIGN_PLACEHOLDER_ACCEPTED');
});

test('N4 CLI and public campaign reject any argument before admission or launch', async () => {
  for (const args of [['privacy-browser-controls','--unhold'], ['privacy-browser-controls','--downloads'], ['privacy-browser-controls','--selector','console-negative']]) {
    let rejected = false; try { await qaMain(args); } catch (error) { rejected = error.message === 'privacy-browser-controls accepts no arguments or flags'; }
    assert.ok(rejected, 'NATIVE_CLI_FREE_FLAGS_ACCEPTED');
  }
  let rejected = false; try { await runPrivacyBrowserControls({ fake: true }); } catch (error) { rejected = error.message === 'PRIVACY_BROWSER_CONTROLS_NO_ARGS'; }
  assert.ok(rejected, 'NATIVE_CAMPAIGN_FREE_ARGUMENT_ACCEPTED');
});

test('N4 native stimulus seam waits actual fake event, drains own handles before borrowed use and returns tokens only as private functional data', async () => {
  const canaries = privacyBrowserCanaries('ab'.repeat(16));
  for (const sink of ['console','weberror','requestfailed']) {
    const context = new EventEmitter(), page = new EventEmitter(); let drained = false, borrowedUses = 0, failures = 0;
    const wait = (emitter, name, predicate = () => true) => new Promise(resolve => { const listener = value => { if (predicate(value)) { emitter.off(name, listener); resolve(value); } }; emitter.on(name, listener); });
    context.waitForEvent = (name, predicate) => wait(context, name, predicate); page.waitForEvent = (name, predicate) => wait(page, name, predicate);
    page.context = () => context; page.goto = async () => {};
    page.evaluate = async (_fn, value) => { if (typeof value === 'string') { failures++; page.emit('requestfailed', { url: () => value }); return; }
      return { access: value.access, refresh: value.refresh, verification: value.verification }; };
    page.addScriptTag = async () => { if (sink === 'weberror') context.emit('weberror', {}); else { const borrowed = { evaluate: async fn => { assert.ok(drained, 'NATIVE_BORROWED_BEFORE_OWN_DISPOSAL'); borrowedUses++; return fn(new Error('ordinary')); } };
      const message = { args: () => ['ordinary', borrowed] }; context.emit('console', message); page.emit('console', message); } };
    const owner = { page: () => page, drain: async () => { drained = true; } }, fixture = { origin: 'http://127.0.0.1:12345', failureObserved: () => failures === 1 };
    const result = await observePrivacyBrowserNativeSink({ owner, fixture, canaries, sink, positive: false });
    assert.ok(result.emitted && result.observed && drained && result.tokens.access === canaries.access && (sink !== 'console' || result.sharedUsable && borrowedUses === 1), 'NATIVE_STIMULUS_SEAM_INCOMPLETE');
  }
});

test('N4 reused finalizer releases a proven reservation before final write and does not convert missing cleanup to PASS', async () => {
  const owner = new ReservationOwner(), order = [], handle = { stat: async () => ({ dev: 1, ino: 2 }), close: async () => { order.push('fd-close'); } };
  await owner.acquire(async () => handle, 'private-seam'); const manifest = { result: 'INCOMPLETO' };
  const code = await finalizeRun({ manifest, state: cancellationState(), originalExitCode: 0, cleanup: async () => ({ verified: true }), privacy: async () => ({ verified: true }),
    release: () => owner.release(true, async binding => { order.push('remove'); await binding.close(); }),
    persist: async () => { assert.ok(owner.snapshot().removalVerified && owner.snapshot().fdClosed, 'NATIVE_PERSIST_BEFORE_RELEASE'); order.push('persist'); }, dispose: () => {} });
  assert.ok(code === 0 && order.join(',') === 'remove,fd-close,persist', 'NATIVE_FINALIZATION_ORDER');
  const incomplete = { result: 'INCOMPLETO' };
  const failed = await finalizeRun({ manifest: incomplete, state: cancellationState(), originalExitCode: 0, cleanup: async () => ({ verified: false }), privacy: async () => ({ verified: true }),
    release: async () => {}, persist: async () => {}, dispose: () => {} });
  assert.ok(failed !== 0 && incomplete.result === 'INCOMPLETO', 'NATIVE_FINALIZER_MISSING_CLEANUP_ACCEPTED');
});

test('N4 native END projects only exact nested bounded data, never accessors, raw metadata or proxy authority', () => {
  const valid = nativeEndFixture('console-positive'); let touched = false;
  const accessor = { ...valid.owner }; Object.defineProperty(accessor, 'closed', { get() { touched = true; return true; } });
  for (const input of [{ ...valid, owner: accessor }, { ...valid, owner: { ...valid.owner, raw: 'synthetic' } },
    { ...valid, capture: { ...valid.capture, events: 769 } }, { ...valid, artifacts: { ...valid.artifacts, files: 10001 } },
    { ...valid, capture: { ...valid.capture, sinks: { ...valid.capture.sinks, console: { state: 'LEAK', count: 257 } } } },
    { ...valid, owner: new Proxy(valid.owner, { ownKeys() { touched = true; return []; } }) }]) {
    let rejected = false; try { projectPrivacyBrowserControlEnd(input); } catch (error) { rejected = error.message === 'PRIVACY_BROWSER_END_INVALID'; }
    assert.ok(rejected, 'NATIVE_END_OPEN_NESTED_DATA');
  }
  assert.ok(!touched && JSON.stringify(projectPrivacyBrowserControlEnd(valid)).length < 4096, 'NATIVE_END_GETTER_OR_UNBOUNDED');
});

test('N4 direct lifetime retains a referenced timer while work is pending, then releases it on fulfilment or rejection', async () => {
  const timers = () => process.getActiveResourcesInfo().filter(name => name === 'Timeout').length;
  const before = timers(); let settle;
  const work = new Promise(resolve => { settle = resolve; }), held = retainPrivacyBrowserLifetime(work);
  try { assert.ok(timers() === before + 1, 'NATIVE_ENTRY_UNREFERENCED_PENDING_PROMISE'); } finally { settle(7); }
  assert.ok(await held === 7 && timers() === before, 'NATIVE_ENTRY_TIMER_NOT_RELEASED');
  const error = new Error('synthetic-lifetime-failure'); let caught;
  try { await retainPrivacyBrowserLifetime(Promise.reject(error)); } catch (failure) { caught = failure; }
  assert.ok(caught === error && timers() === before, 'NATIVE_ENTRY_REJECTION_OR_TIMER_LOST');
});

class NativeControlController extends FakeControlController {
  stop(capability) { return this.stopWork ??= super.stop(capability); }
  launch(capability, create, install) {
    return super.launch(capability, create, (child, acknowledge) => {
      install(child, acknowledge);
      child.send = (bootstrap, done) => {
        done(); const binding = this.binding(capability);
        void Promise.resolve().then(async () => {
          const ack = phase => `CRM_QA_CONTROL run=${bootstrap.runId} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=${child.pid} phase=${phase}\n`;
          child.stdout.write(ack('BOUND'));
          for (let index = 0; index < Number(this.mode); index++) child.stdout.write(`CRM_QA_PRIVACY_BROWSER_READY run=${bootstrap.runId} actor=${bootstrap.actorId}\n`);
          if (this.stopWork) await this.stopWork;
          child.stdout.write(ack('CLOSED'));
          child.stdout.write('CRM_QA_PRIVACY_BROWSER_END ' + JSON.stringify({ ...nativeEndFixture('cancel'), runId: bootstrap.runId, actorId: bootstrap.actorId }) + '\n');
          this.finish(130);
        }).catch(() => this.finish(1));
      };
    });
  }
}
test('N4 parent fake native cancel accepts one bound READY/STOP and rejects missing or duplicate READY without Chrome', async () => {
  for (const count of [0, 1, 2]) await withControlRun(async ({ directory, runId, track }) => {
    const controller = new NativeControlController(runId, String(count)), bootstrap = { ...bootstrapData(), runId, actorId: randomUUID(), scenario: 'cancel' };
    const actor = await startPrivacyBrowserControlActor({ controller, directory, env: environment(undefined, runId), bootstrap }); track(actor);
    const result = await actor.done;
    assert.ok(result.expectedControlOutcome === (count === 1) && result.disposed && result.childClosed && result.stdoutEof && result.stderrEof && controller.kills === 0,
      'NATIVE_CANCEL_PROTOCOL_NOT_BOUND');
  });
});

function producerFixture() {
  const originals = createPrivacyBrowserOriginals(), f = fixture();
  const guard = installPrivacyBrowserNativeGuard({ ...f.input, capture: originals.browserCapture() });
  f.launch();
  return { originals, f, guard, close: async () => {
    await finish(f); const state = guard.restore();
    for (const channel of ['stdout', 'stderr']) { try { originals.endWrapper(channel); } catch { /* Check remains sticky below. */ } }
    return state;
  } };
}

test('AR54-F1 split canary and nonce are detected in each physical producer/channel despite interleaved ordinary diagnostics', async () => {
  const nonce = 'bc'.repeat(16), canary = privacyBrowserCanaries(nonce).access;
  for (const token of [canary, nonce]) for (const producer of ['wrapper', 'browser']) for (const channel of ['stdout', 'stderr']) {
    const p = producerFixture(), half = Math.floor(token.length / 2);
    const put = (source, value) => source === 'wrapper' ? p.originals.writeWrapper(channel, value) : p.f.child[channel].write(Buffer.from(value));
    put(producer, token.slice(0, half)); put(producer === 'wrapper' ? 'browser' : 'wrapper', 'ordinary-diagnostic'); put(producer, token.slice(half));
    const physical = await p.close();
    assert.ok(physical.restored && physical.observedSettled && physical.code === 'OK', 'ORIGINALS_TEST_PHYSICAL_CLOSE');
    assert.ok(!p.originals.check(nonce) && !p.originals.healthy() && !p.originals.check(), 'ORIGINALS_INTERLEAVED_SECRET_OR_NONCE_MISSED');
  }
});

test('AR54-F1 independent UTF8 decoders preserve four valid streams that would be invalid if their bytes were interleaved', async () => {
  const p = producerFixture();
  for (const channel of ['stdout', 'stderr']) {
    p.f.child[channel].write(Buffer.from([0xc3])); p.originals.writeWrapper(channel, Buffer.from([0xe2]));
    p.f.child[channel].write(Buffer.from([0xb1])); p.originals.writeWrapper(channel, Buffer.from([0x82, 0xac]));
  }
  const physical = await p.close(), state = p.originals.summary();
  assert.ok(physical.restored && physical.code === 'OK' && p.originals.check('bd'.repeat(16)) && state.bytes === 10
    && state.wrapperStdoutEof && state.wrapperStderrEof && state.browserStdoutEof && state.browserStderrEof, 'ORIGINALS_UTF8_PRODUCERS_MERGED');
  assert.ok(Object.getPrototypeOf(p.originals.browserCapture()) === OriginalOutputCapture.prototype
    && !Object.hasOwn(p.originals.browserCapture(), 'write'), 'ORIGINALS_BROWSER_CAPTURE_API_CHANGED');
});

test('AR54-F1 one global 8MiB admission rejects before either producer copies an overflowing chunk and cannot bless a prefix', async () => {
  for (const overflowProducer of ['wrapper', 'browser']) {
    const p = producerFixture(), chunk = Buffer.alloc(4 * 1024 * 1024, 0x78);
    p.originals.writeWrapper('stdout', chunk); p.f.child.stderr.write(chunk);
    const before = p.originals.summary();
    if (overflowProducer === 'wrapper') rejected(() => p.originals.writeWrapper('stderr', 'x'), 'PRIVACY_BROWSER_ORIGINALS_INCOMPLETE');
    else p.f.child.stdout.write(Buffer.from('x')); // Guard catches the callback error; ledger failure must survive that catch.
    const after = p.originals.summary(); await p.close();
    assert.ok(before.bytes === 8 * 1024 * 1024 && after.bytes === before.bytes && after.wrapperBytes === before.wrapperBytes
      && after.browserBytes === before.browserBytes && after.failed && !p.originals.check('be'.repeat(16)), 'ORIGINALS_GLOBAL_OVERFLOW_RETAINED_OR_PREFIX_CLEAN');
    assert.ok(p.guard.summary().observedSettled && p.guard.summary().restored && p.f.effects.kill === 0, 'ORIGINALS_OVERFLOW_FORCED_CLEANUP');
  }
  const empty = createPrivacyBrowserOriginals(); empty.writeWrapper('stdout', Buffer.alloc(8 * 1024 * 1024, 0x78));
  rejected(() => empty.writeWrapper('stdout', 'x'), 'PRIVACY_BROWSER_ORIGINALS_INCOMPLETE');
  assert.ok(empty.summary().browserBytes === 0 && !empty.check('bf'.repeat(16)), 'ORIGINALS_EMPTY_BROWSER_ERASED_WRAPPER_FAILURE');
});

test('AR54-F1 per-producer EOF is required and a late EOF cannot erase an incomplete original observation', async () => {
  const p = producerFixture(); p.originals.endWrapper('stdout'); p.originals.endWrapper('stderr');
  p.f.child.stdout.end(); p.f.child.emit('exit', 0, null); p.f.child.emit('close', 0, null); await tick();
  const before = p.originals.summary();
  assert.ok(before.wrapperStdoutEof && before.wrapperStderrEof && before.browserStdoutEof && !before.browserStderrEof
    && !p.originals.check('ca'.repeat(16)), 'ORIGINALS_MISSING_PHYSICAL_EOF_ACCEPTED');
  p.f.child.stderr.end(); await tick(); p.guard.restore();
  assert.ok(!p.originals.check() && p.guard.summary().observedSettled, 'ORIGINALS_LATE_EOF_CLEARED_INCOMPLETE');
  const wrapperMissing = producerFixture(); await finish(wrapperMissing.f); wrapperMissing.guard.restore(); wrapperMissing.originals.endWrapper('stdout');
  assert.ok(!wrapperMissing.originals.check('cb'.repeat(16)) && !wrapperMissing.originals.summary().wrapperStderrEof, 'ORIGINALS_BROWSER_EOF_SUBSTITUTED_WRAPPER_EOF');
});

test('AR54-F1 swallowed UTF8/write failures remain unsafe independently of physical owner closure', async () => {
  for (const producer of ['wrapper', 'browser']) {
    const p = producerFixture();
    if (producer === 'wrapper') { try { p.originals.writeWrapper('stderr', Buffer.from([0xc3, 0x28])); } catch { /* Simulate wrapper callback catch. */ } }
    else p.f.child.stderr.write(Buffer.from([0xc3, 0x28]));
    await p.close();
    assert.ok(p.guard.summary().restored && p.guard.summary().observedSettled && !p.originals.check('cc'.repeat(16))
      && p.originals.summary().failed, 'ORIGINALS_SWALLOWED_ERROR_ACCEPTED');
  }
});

test('AR54-F2 actual N4 file gate rejects collision, retained prefix drift and forged READY before HTTP factory/listen or browser', async () => {
  for (const mode of ['collision', 'verify-false', 'forged']) await withBrowserFiles(async ({ actorDir, fixtureDir }) => {
    let files, identity, factory = 0, listen = 0, browser = 0, retained;
    if (mode === 'collision') { await mkdir(actorDir); identity = await lstat(actorDir); files = await preparePrivacyBrowserFiles(actorDir); }
    else if (mode === 'verify-false') {
      files = await preparePrivacyBrowserFiles(actorDir); identity = await lstat(actorDir);
      assert.ok(files.summary().state === 'READY', 'FILES_GATE_FIXTURE_NOT_READY');
      await rename(files.paths().tmpDir, path.join(fixtureDir, 'retained-prefix')); await mkdir(path.join(actorDir, 'tmp'));
    } else files = { summary: () => ({ state: 'READY' }), verify: async () => true };
    let rejected = false;
    try {
      await admitPrivacyBrowserFixture(files, () => { factory++; return { ready: Promise.resolve().then(() => { listen++; }) }; }, value => { retained = value; });
      await retained.ready; browser++;
    } catch (error) { rejected = error.message === 'PRIVACY_BROWSER_FILES_ADMISSION' && error.cause === undefined; }
    assert.ok(rejected && factory === 0 && listen === 0 && browser === 0 && retained === undefined, 'FILES_GATE_NETWORK_OR_BROWSER_AFTER_REJECTION');
    if (identity) { const current = await lstat(actorDir); assert.ok(current.dev === identity.dev && current.ino === identity.ino, 'FILES_GATE_DELETED_OR_ADOPTED_PREFIX'); }
    if (mode === 'verify-false') assert.ok((await lstat(path.join(fixtureDir, 'retained-prefix'))).isDirectory() && files.summary().state === 'INCOMPLETE', 'FILES_GATE_DRIFT_IGNORED_OR_PREFIX_REMOVED');
  });
});

test('AR54-F2 genuine physically verified READY retains the fixture before its fake listen microtask', async () => {
  await withBrowserFiles(async ({ actorDir }) => {
    const files = await preparePrivacyBrowserFiles(actorDir); let retained, factories = 0, listens = 0;
    await admitPrivacyBrowserFixture(files, () => { factories++; return { ready: Promise.resolve().then(() => {
      assert.ok(retained !== undefined, 'FILES_GATE_LISTEN_BEFORE_RETENTION'); listens++;
    }) }; }, value => { retained = value; });
    await retained.ready;
    assert.ok(factories === 1 && listens === 1 && files.summary().state === 'READY', 'FILES_GATE_GENUINE_READY_REJECTED');
  });
});

// A1 explicit Node fakes, not runtime credentials or a browser/app integration test.
const registryRuntimeValues = { email: 'registry-user@example.invalid', password: 'Fixture-Pw!+/#', body: 'Fixture-private-body',
  access: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLWEifQ.ZnV0dXJlLXJ1bnRpbWUtc2lnbmF0dXJl',
  refresh: '9wRn4gT_v3rC5ZsX2nL6yQK8hE1oI0pB', verification: '26c02ffe-32c6-499f-a738-31f3e86e346c' };
async function registryForOriginals({ seal = true, omit, diagnostic = 'ordinary-context-diagnostic' } = {}) {
  const registry = new PrivacyBrowserCapture(), context = new EventEmitter();
  context.pages = () => []; context.close = async () => { context.emit('close'); };
  const attachment = registry.attach(context);
  context.emit('console', { args: () => [], text: () => diagnostic, type: () => 'log',
    location: () => ({ url: 'http://127.0.0.1/ordinary', line: 0, column: 0 }) });
  await attachment.close();
  for (const [kind, value] of Object.entries(registryRuntimeValues)) if (kind !== omit) registry.registerSecret(kind, value);
  if (seal) registry.sealSecrets(); return registry;
}

test('A1 collector matches runtime registry values and variants captured earlier in all four split interleaved physical streams', async () => {
  for (const value of [registryRuntimeValues.access, registryRuntimeValues.refresh, registryRuntimeValues.verification]) {
    for (const variant of knownSecretVariants(value)) for (const producer of ['wrapper', 'browser']) for (const channel of ['stdout', 'stderr']) {
      const p = producerFixture(), half = Math.floor(variant.length / 2);
      const put = (source, text) => source === 'wrapper' ? p.originals.writeWrapper(channel, text) : p.f.child[channel].write(Buffer.from(text));
      put(producer, variant.slice(0, half)); put(producer === 'wrapper' ? 'browser' : 'wrapper', 'ordinary-other-producer'); put(producer, variant.slice(half));
      await p.close(); const registry = await registryForOriginals(); // Register only AFTER these originals were captured and closed.
      assert.ok(p.originals.check('db'.repeat(16)) && !p.originals.checkRegistry(registry) && !p.originals.healthy(), 'ORIGINALS_REAL_VALUE_HIDDEN_BY_NONCE_OR_INTERLEAVING');
    }
  }
});

test('A1 collector uses genuine private-field registry intrinsic, never a forged proxy callback or overridden public matcher', async () => {
  const genuine = await registryForOriginals(); let called = false;
  const overridden = await registryForOriginals(); Object.defineProperty(overridden, 'matchOriginal', { get() { called = true; return () => 'NOMATCH'; } });
  const prototypeFake = Object.create(PrivacyBrowserCapture.prototype); prototypeFake.matchOriginal = () => { called = true; return 'NOMATCH'; };
  const proxy = new Proxy(genuine, { get() { called = true; return () => 'NOMATCH'; } });
  for (const registry of [undefined, { matchOriginal() { called = true; return 'NOMATCH'; } }, prototypeFake, proxy, overridden]) {
    const p = producerFixture(); p.originals.writeWrapper('stdout', registryRuntimeValues.refresh); await p.close();
    assert.ok(!p.originals.checkRegistry(registry) && !p.originals.check('dc'.repeat(16)), 'ORIGINALS_FAKE_REGISTRY_BYPASS');
  }
  assert.ok(!called, 'ORIGINALS_CALLED_UNTRUSTED_MATCHER');
});

test('A1 genuine nonempty NOMATCH remains independent of C3 positive LEAK, but invalidation revokes collector state without clean cache', async () => {
  const registry = await registryForOriginals({ diagnostic: registryRuntimeValues.access }), p = producerFixture();
  p.originals.writeWrapper('stderr', 'ordinary-wrapper-diagnostic'); p.f.child.stdout.write(Buffer.from('ordinary-browser-diagnostic')); await p.close();
  assert.ok(registry.evaluate().state === 'LEAK' && !registry.evaluate().captureSafe && p.originals.checkRegistry(registry), 'ORIGINALS_C3_LEAK_CONFUSED_WITH_STDIO');
  registry.registerSecret('access', 'late-private-token');
  assert.ok(!p.originals.checkRegistry(registry) && !p.originals.check('dd'.repeat(16)), 'ORIGINALS_CACHED_CLEAN_AFTER_REGISTRY_INVALID');
  for (const invalid of [await registryForOriginals({ seal: false }), await registryForOriginals({ omit: 'verification' }), new PrivacyBrowserCapture()]) {
    const other = producerFixture(); await other.close();
    assert.ok(!other.originals.checkRegistry(invalid), 'ORIGINALS_EMPTY_STDIO_ERASED_INVALID_REGISTRY');
  }
});

test('A1 registry comparison cannot bypass global 8MiB admission or missing physical EOF', async () => {
  const registry = await registryForOriginals(), overflow = producerFixture();
  overflow.originals.writeWrapper('stdout', Buffer.alloc(8 * 1024 * 1024, 0x78)); overflow.f.child.stderr.write(Buffer.from('x')); await overflow.close();
  assert.ok(overflow.originals.summary().bytes === 8 * 1024 * 1024 && !overflow.originals.checkRegistry(registry), 'ORIGINALS_REGISTRY_MULTIPLIED_RAW_BUDGET');
  const pending = producerFixture(); pending.originals.endWrapper('stdout'); pending.originals.endWrapper('stderr'); pending.f.child.stdout.end();
  pending.f.child.emit('exit', 0, null); pending.f.child.emit('close', 0, null); await tick();
  try { assert.ok(!pending.originals.checkRegistry(registry), 'ORIGINALS_REGISTRY_ACCEPTED_MISSING_EOF'); }
  finally { pending.f.child.stderr.end(); await tick(); pending.guard.restore(); }
  assert.ok(!pending.originals.checkRegistry(registry), 'ORIGINALS_REGISTRY_ERASED_INCOMPLETE');
});

// A2 Worker transport, not an Angular build. Fakes keep their exact refs and transparent real Node Readables.
function builderWorkerFake() {
  const worker = new EventEmitter(); worker.stdout = new PassThrough(); worker.stderr = new PassThrough();
  worker.signals = 0; worker.terminate = () => { worker.signals++; throw new Error('BUILDER_TEST_FORCED_STOP'); };
  return worker;
}
async function endBuilder(worker, code = 0) { worker.stdout.end(); worker.stderr.end(); worker.emit('exit', code); await tick(); }
function endWrapper(originals) { for (const channel of ['stdout', 'stderr']) { try { originals.endWrapper(channel); } catch { /* Sticky failure is asserted below. */ } } }

test('A2 builder capability precedes creation, retains exact Worker and installs all readers before ready; stopped message is not settlement', async () => {
  const originals = createPrivacyBrowserOriginals(), worker = builderWorkerFake(); let calls = 0, settled = false;
  const cap = originals.startBuilder(() => { calls++; return worker; });
  assert.ok(calls === 0 && cap.workerRef() === null && JSON.stringify(cap) === '{}', 'BUILDER_CREATED_BEFORE_CAPABILITY');
  await cap.ready; void cap.settlement.then(() => { settled = true; });
  assert.ok(calls === 1 && cap.workerRef() === worker && ['error', 'exit'].every(name => worker.listenerCount(name) > 0)
    && ['stdout','stderr'].every(channel => ['data','error','end','close'].every(name => worker[channel].listenerCount(name) > 0)), 'BUILDER_READERS_OR_IDENTITY');
  worker.emit('message', { stopped: true }); await tick(); assert.ok(!settled && cap.summary().pending, 'BUILDER_MESSAGE_IS_EXIT');
  worker.emit('exit', 0); worker.stdout.end(); await tick();
  assert.ok(!settled && cap.summary().exited && cap.summary().stdoutEof && !cap.summary().stderrEof, 'BUILDER_EXIT_IS_ALL_EOF');
  worker.stderr.end(); await cap.settlement; endWrapper(originals);
  assert.ok(cap.summary().sourceComplete && originals.check('da'.repeat(16)) && worker.signals === 0 && !('resourcesClosed' in cap.summary()), 'BUILDER_ZERO_OUTPUT_SOURCE_OR_AUTHORITY');
});

test('A2 six physical UTF8 streams remain isolated with builder before N0 and interleaved wrapper diagnostics', async () => {
  const originals = createPrivacyBrowserOriginals(), worker = builderWorkerFake(), cap = originals.startBuilder(() => worker); await cap.ready;
  for (const channel of ['stdout', 'stderr']) {
    worker[channel].write(Buffer.from([0xc3])); originals.writeWrapper(channel, Buffer.from([0xe2]));
    worker[channel].write(Buffer.from([0xb1])); originals.writeWrapper(channel, Buffer.from([0x82, 0xac]));
  }
  await endBuilder(worker); await cap.settlement;
  const f = fixture(), guard = installPrivacyBrowserNativeGuard({ ...f.input, capture: originals.browserCapture() }); f.launch();
  for (const channel of ['stdout','stderr']) {
    f.child[channel].write(Buffer.from([0xc3])); originals.writeWrapper(channel, Buffer.from([0xe2]));
    f.child[channel].write(Buffer.from([0xb1])); originals.writeWrapper(channel, Buffer.from([0x82, 0xac]));
  }
  await finish(f); guard.restore(); endWrapper(originals); const state = originals.summary();
  assert.ok(state.bytes === 20 && state.builderComplete && state.builderBytes === 4 && originals.checkRegistry(await registryForOriginals())
    && worker.signals === 0 && f.effects.kill === 0, 'BUILDER_UTF8_OR_SHARED_LEDGER_MIXED');
});

test('A2 late real-shaped secret and nonce comparisons inspect each of six streams across split frames, never a wrapper-forwarded builder', async () => {
  for (const probe of ['registry', 'nonce']) for (const producer of ['builder', 'wrapper', 'browser']) for (const channel of ['stdout', 'stderr']) {
    const value = probe === 'nonce' ? privacyBrowserCanaries('de'.repeat(16)).refresh : registryRuntimeValues.refresh, half = Math.floor(value.length / 2);
    const originals = createPrivacyBrowserOriginals(), worker = builderWorkerFake(), cap = originals.startBuilder(() => worker); await cap.ready;
    if (producer === 'builder') { worker[channel].write(Buffer.from(value.slice(0, half))); originals.writeWrapper(channel, 'ordinary-wrapper'); worker[channel].write(Buffer.from(value.slice(half))); }
    if (producer === 'wrapper') { originals.writeWrapper(channel, value.slice(0, half)); worker[channel].write(Buffer.from('ordinary-builder')); originals.writeWrapper(channel, value.slice(half)); }
    await endBuilder(worker); await cap.settlement;
    const f = fixture(), guard = installPrivacyBrowserNativeGuard({ ...f.input, capture: originals.browserCapture() }); f.launch();
    if (producer === 'browser') { f.child[channel].write(Buffer.from(value.slice(0, half))); originals.writeWrapper(channel, 'ordinary-wrapper'); f.child[channel].write(Buffer.from(value.slice(half))); }
    await finish(f); guard.restore(); endWrapper(originals);
    if (probe === 'nonce') assert.ok(!originals.check('de'.repeat(16)), 'BUILDER_NONCE_CHECK_OMITTED_SOURCE');
    else assert.ok(!originals.checkRegistry(await registryForOriginals()), 'BUILDER_REGISTRY_CHECK_OMITTED_SOURCE');
  }
});

test('A2 raw admission sums builder browser and wrapper after builder exit, rejects overflow before copy without fresh quota', async () => {
  const originals = createPrivacyBrowserOriginals(), worker = builderWorkerFake(), cap = originals.startBuilder(() => worker); await cap.ready;
  worker.stdout.write(Buffer.alloc(3 * 1024 * 1024, 0x78)); await endBuilder(worker); await cap.settlement;
  const f = fixture(), guard = installPrivacyBrowserNativeGuard({ ...f.input, capture: originals.browserCapture() }); f.launch();
  f.child.stderr.write(Buffer.alloc(3 * 1024 * 1024, 0x78)); originals.writeWrapper('stdout', Buffer.alloc(2 * 1024 * 1024, 0x78));
  const before = originals.summary(); f.child.stdout.write(Buffer.from('x')); const after = originals.summary();
  await finish(f); guard.restore(); endWrapper(originals);
  assert.ok(before.bytes === 8 * 1024 * 1024 && after.bytes === before.bytes && after.builderBytes === 3 * 1024 * 1024
    && after.browserBytes === before.browserBytes && !originals.checkRegistry(await registryForOriginals()) && worker.signals === 0, 'BUILDER_MULTIPLIED_RAW_BUDGET_OR_CLEAN_PREFIX');
});

test('A2 Worker errors nonzero exit UTF8 stream error and missing EOF revoke source cleanliness, not physical observations or late failures', async () => {
  for (const mode of ['error', 'nonzero', 'utf8', 'stream-error', 'missing-eof', 'late-error']) {
    const originals = createPrivacyBrowserOriginals(), worker = builderWorkerFake(), cap = originals.startBuilder(() => worker); await cap.ready;
    let settled = false; void cap.settlement.then(() => { settled = true; });
    if (mode === 'error') worker.emit('error', new Error('synthetic-private-worker'));
    if (mode === 'utf8') worker.stderr.write(Buffer.from([0xc3, 0x28]));
    if (mode === 'stream-error') worker.stdout.emit('error', new Error('synthetic-private-stream'));
    if (mode === 'missing-eof') {
      worker.emit('exit', 0); worker.stdout.end(); worker.emit('message', { stopped: true }); await tick();
      assert.ok(!settled && cap.summary().pending && cap.workerRef() === worker && worker.signals === 0, 'BUILDER_TIMEOUT_OBSERVATION_RELEASED_PENDING');
      endWrapper(originals); assert.ok(!originals.check('df'.repeat(16)), 'BUILDER_EARLY_CLEAN_PREFIX'); worker.stderr.end();
    } else await endBuilder(worker, mode === 'nonzero' ? 1 : 0);
    await cap.settlement; endWrapper(originals);
    if (mode === 'late-error') {
      assert.ok(originals.checkRegistry(await registryForOriginals()), 'BUILDER_NEGATIVE_CONTROL'); worker.emit('error', new Error('synthetic-late-private-error'));
    }
    assert.ok(!originals.checkRegistry(await registryForOriginals()) && !cap.summary().sourceComplete && worker.signals === 0, 'BUILDER_FAILED_SOURCE_RELABELED_CLEAN');
  }
});

test('A2 duplicate builder and creation after N0 before spawn after restore or after capture close reject with zero new factory effects', async () => {
  const originals = createPrivacyBrowserOriginals(), worker = builderWorkerFake(); let calls = 0;
  const cap = originals.startBuilder(() => { calls++; return worker; });
  rejected(() => originals.startBuilder(() => { calls++; return worker; }), 'PRIVACY_BROWSER_BUILDER_ADMISSION');
  await cap.ready; await endBuilder(worker); await cap.settlement;
  assert.ok(calls === 1, 'BUILDER_DUPLICATE_FACTORY_CALLED');
  const native = createPrivacyBrowserOriginals(), f = fixture(), guard = installPrivacyBrowserNativeGuard({ ...f.input, capture: native.browserCapture() });
  rejected(() => native.startBuilder(() => { calls++; return worker; }), 'PRIVACY_BROWSER_BUILDER_ADMISSION');
  guard.restore(); rejected(() => native.startBuilder(() => { calls++; return worker; }), 'PRIVACY_BROWSER_BUILDER_ADMISSION');
  const attempted = createPrivacyBrowserOriginals(), spawned = fixture(), spawnedGuard = installPrivacyBrowserNativeGuard({ ...spawned.input, capture: attempted.browserCapture() }); spawned.launch();
  rejected(() => attempted.startBuilder(() => { calls++; return worker; }), 'PRIVACY_BROWSER_BUILDER_ADMISSION');
  await finish(spawned); spawnedGuard.restore();
  const closed = createPrivacyBrowserOriginals(); endWrapper(closed);
  rejected(() => closed.startBuilder(() => { calls++; return worker; }), 'PRIVACY_BROWSER_BUILDER_ADMISSION');
  const pending = createPrivacyBrowserOriginals(), pendingWorker = builderWorkerFake(), pendingCap = pending.startBuilder(() => pendingWorker); await pendingCap.ready;
  const beforeNative = fixture(); rejected(() => installPrivacyBrowserNativeGuard({ ...beforeNative.input, capture: pending.browserCapture() }), 'PRIVACY_BROWSER_NATIVE_INSTALL');
  await endBuilder(pendingWorker); await pendingCap.settlement;
  assert.ok(calls === 1 && f.effects.worker === 0 && f.effects.spawn === 0 && beforeNative.effects.spawn === 0 && pendingWorker.signals === 0, 'BUILDER_NATIVE_PHASE_BYPASS');
});

test('A2 factory throw stays UNKNOWN and observer installation faults retain the exact Worker without premature settlement or cleanup', async () => {
  const unknown = createPrivacyBrowserOriginals(); let calls = 0, settled = false;
  const cap = unknown.startBuilder(() => { calls++; throw new Error('synthetic-private-create'); }); await cap.ready;
  void cap.settlement.then(() => { settled = true; }); await tick();
  assert.ok(calls === 1 && cap.summary().creationUnknown && cap.summary().pending && !settled && cap.workerRef() === null && !unknown.check('ea'.repeat(16)), 'BUILDER_THROW_FABRICATED_ZERO_EFFECT');
  for (const fault of ['data', 'exit']) {
    const originals = createPrivacyBrowserOriginals(), worker = builderWorkerFake();
    const target = fault === 'data' ? worker.stdout : worker, method = fault === 'data' ? 'on' : 'once', original = target[method];
    target[method] = function(name, listener) { if (name === fault) throw new Error('synthetic-install-fault'); return original.call(this, name, listener); };
    const owned = originals.startBuilder(() => worker); await owned.ready; let done = false; void owned.settlement.then(() => { done = true; });
    assert.ok(owned.workerRef() === worker && owned.summary().code === 'OBSERVER' && worker.stderr.listenerCount('data') > 0, 'BUILDER_OBSERVER_LOST_PREFIX_OR_OTHER_READERS');
    if (fault === 'data') worker.stdout.resume(); await endBuilder(worker); await tick();
    assert.ok(done === (fault === 'data') && !owned.summary().sourceComplete && !originals.checkRegistry(await registryForOriginals()) && worker.signals === 0, 'BUILDER_OBSERVER_ERROR_PREMATURE_CLEANUP');
  }
});

test('A2 REAL Node Worker controlled source exits naturally with both EOF, split Unicode and retrospective private marker; no Angular or Chrome', async () => {
  await withBrowserFiles(async ({ fixtureDir }) => {
    const file = path.join(fixtureDir, 'controlled-worker.mjs'), originals = createPrivacyBrowserOriginals(); let cap;
    const source = "import { parentPort } from 'node:worker_threads';\nprocess.stdout.write(Buffer.from([0xc3])); process.stderr.write(Buffer.from([0xe2]));\nsetImmediate(() => { process.stdout.write(Buffer.from([0xb1])); process.stderr.write(Buffer.from([0x82,0xac])); process.stdout.write('9wRn4gT_v3rC5ZsX2nL6yQK8hE1oI0pB'); parentPort.close(); });\n";
    await writeFile(file, source, { flag: 'wx' });
    try {
      cap = originals.startBuilder(() => new workerThreads.Worker(file, { stdout: true, stderr: true }));
      await cap.ready; await cap.settlement; endWrapper(originals);
      assert.ok(cap.summary().exited && cap.summary().exitCode === 0 && cap.summary().stdoutEof && cap.summary().stderrEof && cap.summary().sourceComplete,
        'BUILDER_REAL_EXIT_EOF_UNVERIFIED');
      assert.ok(!originals.checkRegistry(await registryForOriginals()), 'BUILDER_REAL_RETROSPECTIVE_MARKER_MISSED');
    } finally {
      if (cap) { await cap.settlement; const state = cap.summary();
        assert.ok(state.exited && state.stdoutEof && state.stderrEof, 'BUILDER_REAL_FIXTURE_CLEANUP_BEFORE_SETTLEMENT'); }
    } // Outer fixture identity guard removes files only after this actual Worker barrier; no terminate/process.exit.
  });
});

// A8b Originals bootstrap43: SAME collector/variants, explicit fake Worker and genuine Node Readables; no SDK or C3 fixture.
const bootstrap43='Ab-_'.repeat(10)+'XYZ';
test('A8b bootstrap43 detects every known variant in wrapper or builder original across chunk boundaries and remains sticky',async()=>{
  for(const producer of ['wrapper','builder'])for(const channel of ['stdout','stderr'])for(const variant of knownSecretVariants(bootstrap43)){
    const originals=createPrivacyBrowserOriginals(),worker=builderWorkerFake(),cap=originals.startBuilder(()=>worker);await cap.ready;
    originals.writeWrapper('stdout','ordinary wrapper');originals.writeWrapper('stderr','ordinary wrapper stderr');
    worker.stdout.write('ordinary builder');worker.stderr.write('ordinary builder stderr');
    const prefix='x'.repeat(65536-7),cut=Math.floor(variant.length/2),write=bytes=>producer==='wrapper'?originals.writeWrapper(channel,bytes):worker[channel].write(bytes);
    write(Buffer.from(prefix+variant.slice(0,cut)));write(Buffer.from(variant.slice(cut)));
    await endBuilder(worker);await cap.settlement;endWrapper(originals);
    assert.ok(!originals.checkBootstrapNonce(bootstrap43)&&!originals.healthy()&&!originals.check(),'BOOTSTRAP43_ORIGINAL_VARIANT_MISSED');
    assert.ok(worker.signals===0,'BOOTSTRAP43_FORCED_STOP');
  }
});
test('A8b bootstrap43 negative nonempty UTF8 originals preserve nonce32 contract and reject invalid discriminant UTF8 or missing EOF',async()=>{
  for(const mode of ['negative','bad-wrapper-utf8','bad-builder-utf8','missing-eof','bad-nonce']){
    const originals=createPrivacyBrowserOriginals(),worker=builderWorkerFake(),cap=originals.startBuilder(()=>worker);await cap.ready;
    originals.writeWrapper('stdout',Buffer.from('ordinary ñ wrapper'));originals.writeWrapper('stderr','ordinary wrapper stderr');
    worker.stdout.write('ordinary builder');worker.stderr.write('ordinary builder stderr');
    if(mode==='bad-wrapper-utf8')try{originals.writeWrapper('stdout',Buffer.from([0xc3,0x28]));}catch{/* Expected sticky decoder failure, never raw diagnostics. */}
    if(mode==='bad-builder-utf8')worker.stdout.write(Buffer.from([0xc3,0x28]));
    if(mode==='missing-eof'){
      worker.stdout.end();worker.emit('exit',0);await tick();endWrapper(originals);
      assert.ok(!originals.checkBootstrapNonce(bootstrap43)&&cap.summary().pending,'BOOTSTRAP43_MISSING_EOF_ACCEPTED');worker.stderr.end();
    }else await endBuilder(worker);
    await cap.settlement;endWrapper(originals);
    const passed=originals.checkBootstrapNonce(mode==='bad-nonce'?'n'.repeat(32):bootstrap43);
    assert.ok(passed===(mode==='negative')&&originals.summary().bytes>0,'BOOTSTRAP43_EMPTY_OR_INVALID_SOURCE_ACCEPTED');
    if(mode==='negative')assert.ok(originals.check('fa'.repeat(16)),'BOOTSTRAP43_CHANGED_NONCE32_CHECK');
    else assert.ok(!originals.checkBootstrapNonce(bootstrap43),'BOOTSTRAP43_LATE_EOF_OR_RECHECK_ERASED_FAILURE');
  }
});
test('A8b bootstrap43 uses the existing combined eight MiB admission boundary for builder and wrapper, never a new lane quota',async()=>{
  for(const overflow of [false,true]){
    const originals=createPrivacyBrowserOriginals(),worker=builderWorkerFake(),cap=originals.startBuilder(()=>worker);await cap.ready;
    originals.writeWrapper('stdout',Buffer.alloc(4*1024*1024,0x78));worker.stdout.write(Buffer.alloc(4*1024*1024,0x79));
    if(overflow)worker.stderr.write('z');await endBuilder(worker);await cap.settlement;endWrapper(originals);
    assert.ok(originals.summary().bytes===8*1024*1024&&originals.checkBootstrapNonce(bootstrap43)===!overflow,'BOOTSTRAP43_RAW_QUOTA_MULTIPLIED_OR_TRUNCATED');
  }
});
