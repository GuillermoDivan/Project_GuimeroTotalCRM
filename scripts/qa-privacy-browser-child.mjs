// Import-safe N0 guard only. No CLI entry, launcher, Playwright import, filesystem owner or process creation here.
import { syncBuiltinESMExports, createRequire } from 'node:module';
import childProcessModule from 'node:child_process';
import workerThreadsModule from 'node:worker_threads';
import { Buffer } from 'node:buffer';
import { OriginalOutputCapture, owned, root, cache, frontend, shaFile } from './qa-runtime.mjs';
import path from 'node:path';
import { mkdir, lstat, realpath, opendir } from 'node:fs/promises';
import { samePhysicalPath } from './qa-path-identity.mjs';
import { requireProcessEffectsActive } from './qa-process-effects.mjs';
import { PrivacyBrowserCapture, assertPrivacyArtifactOptions } from './qa-privacy-browser-capture.mjs';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { fileURLToPath } from 'node:url';
import { openControlReceiver } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { projectPrivacyBrowserBootstrap, projectPrivacyBrowserControlEnd, privacyBrowserCanaries, privacyBrowserControlScope } from './qa-privacy-browser.mjs';

const activeGuards = new WeakSet();
const fileCapabilities = new WeakSet(), browserFileClaims = new WeakSet();
export function installPrivacyBrowserNativeGuard({ childProcess, workerThreads, runtimeProcess, capture, executable, syncExports = syncBuiltinESMExports }) {
  const slots = [], readers = [];
  let code = 'OK', blockedAttempts = 0, record = null, restored = false, finished = false, claimed = false;
  const captureWrite = OriginalOutputCapture.prototype.write;
  const fail = value => { if (code === 'OK') code = value; };
  const reject = value => { fail(value); blockedAttempts = Math.min(1024, blockedAttempts + 1); throw new Error('PRIVACY_BROWSER_NATIVE_REJECTED'); };
  const settled = () => !!record?.handle && record.exited && record.closed && record.eof.stdout && record.eof.stderr;
  let resolveSettlement;
  const settlement = new Promise(resolve => { resolveSettlement = resolve; });
  const notifySettlement = () => { if (settled()) resolveSettlement(); };
  const descriptorIs = (value, expected) => !!value && value.value === expected.value && value.writable === expected.writable
    && value.enumerable === expected.enumerable && value.configurable === expected.configurable && !('get' in value) && !('set' in value);
  const intact = () => slots.every(slot => descriptorIs(Object.getOwnPropertyDescriptor(slot.target, slot.key), slot.installed));
  const plan = (target, key, value, optional = false) => {
    const original = Object.getOwnPropertyDescriptor(target, key);
    if (original ? !('value' in original) || typeof original.value !== 'function' || !original.writable && !original.configurable : !optional) throw new Error();
    const slot = { target, key, original, installed: original ? { ...original, value } : { value, writable: true, configurable: true, enumerable: false } };
    slots.push(slot); return slot;
  };
  const apply = slot => Object.defineProperty(slot.target, slot.key, slot.installed);
  const undo = slot => { if (slot.original) Object.defineProperty(slot.target, slot.key, slot.original); else delete slot.target[slot.key]; };
  const blocked = function() { return reject('NATIVE_BLOCKED'); };
  const listen = (emitter, event, callback) => {
    readers.push({ emitter, event, callback }); // Retain even if a hook throws after partially installing itself.
    try { emitter.on(event, callback); } catch { fail('OBSERVER'); }
  };
  const summary = () => {
    try { if (!finished && !intact()) fail('GUARD_CHANGED'); } catch { fail('GUARD_CHANGED'); }
    try { if (capture.failed) fail('CAPTURE'); } catch { fail('CAPTURE'); }
    return Object.freeze({ schema: 1, scope: 'OBSERVED_BROWSER_PROCESS_ONLY', code,
      state: code !== 'OK' ? 'INCOMPLETE' : restored ? 'RESTORED' : settled() ? 'SETTLED' : record ? 'OBSERVING' : 'INSTALLED',
      spawnAttempts: record ? 1 : 0, blockedAttempts, handleObserved: !!record?.handle, exited: record?.exited ?? false,
      effectiveCreationAttempted: record?.effectiveCreationAttempted ?? false, creationState: !record ? 'NOT_ATTEMPTED' : record.handle ? 'OBSERVED' : 'UNKNOWN',
      closed: record?.closed ?? false, stdoutEof: record?.eof.stdout ?? false, stderrEof: record?.eof.stderr ?? false,
      stdoutBytes: record?.bytes.stdout ?? 0, stderrBytes: record?.bytes.stderr ?? 0, errorEvents: record?.errors ?? 0,
      observedSettled: settled(), restored }); // No resourcesClosed/global PASS or PID-based authority.
  };
  const observe = () => {
    const handle = record.handle;
    if (!handle || !(handle instanceof childConstructor) || typeof handle.on !== 'function') throw new Error();
    apply(plan(handle, 'kill', blocked, true));
    listen(handle, 'error', () => { record.errors = Math.min(255, record.errors + 1); fail('PROCESS_ERROR'); });
    listen(handle, 'exit', () => { record.exited = true; notifySettlement(); });
    listen(handle, 'close', () => { record.closed = true; notifySettlement(); });
    for (const channel of ['stdout', 'stderr']) {
      const stream = handle[channel], decoder = new TextDecoder('utf-8', { fatal: true });
      if (!stream || typeof stream.on !== 'function') { fail('OBSERVER'); continue; }
      listen(stream, 'error', () => fail('OUTPUT_ERROR'));
      listen(stream, 'end', () => { record.eof[channel] = true; try { decoder.decode(); } catch { fail('OUTPUT_UTF8'); } notifySettlement(); });
      listen(stream, 'close', () => { if (!record.eof[channel]) fail('OUTPUT_EOF'); });
      listen(stream, 'data', bytes => {
        try {
          if (!Buffer.isBuffer(bytes) || record.eof[channel] || capture.limit !== limit) throw new Error();
          record.bytes[channel] = Math.min(limit + 1, record.bytes[channel] + bytes.length);
          captureWrite.call(capture, channel, bytes); decoder.decode(bytes, { stream: true });
        } catch { fail('CAPTURE'); } // Originals stay RAM-only; reader exceptions never export their detail.
      });
    }
  };
  let limit, spawnSlot, childConstructor;
  const validSpawn = args => {
    try {
      if (finished || code !== 'OK' || record || capture.failed || capture.limit !== limit || !intact()) return false;
      const options = args[2], shell = options && Object.getOwnPropertyDescriptor(options, 'shell');
      const length = Array.isArray(args[1]) ? Object.getOwnPropertyDescriptor(args[1], 'length')?.value : -1;
      if (args.length !== 3 || args[0] !== executable || !Array.isArray(args[1]) || Object.getPrototypeOf(args[1]) !== Array.prototype
          || !Number.isSafeInteger(length) || length < 0 || length > 256 || !options || ![null, Object.prototype].includes(Object.getPrototypeOf(options))
          || shell && (!('value' in shell) || shell.value !== undefined && shell.value !== false)) return false; // undefined is Node's non-shell default.
      if (['signal', 'killSignal', 'timeout'].some(key => Object.hasOwn(options, key))) return false;
      const stdioField = Object.getOwnPropertyDescriptor(options, 'stdio'), stdio = stdioField?.value;
      if (stdioField && (!('value' in stdioField) || stdio !== undefined && stdio !== 'pipe' && (!Array.isArray(stdio)
          || ![3, 5].includes(Object.getOwnPropertyDescriptor(stdio, 'length')?.value)
          || Object.getOwnPropertyDescriptor(stdio, '1')?.value !== 'pipe' || Object.getOwnPropertyDescriptor(stdio, '2')?.value !== 'pipe'))) return false;
      let bytes = 0;
      for (let index = 0; index < length; index++) {
        const item = Object.getOwnPropertyDescriptor(args[1], String(index));
        if (!item || !('value' in item) || typeof item.value !== 'string' || item.value.length > Math.floor((65536 - bytes) / 2) || !item.value.isWellFormed()) return false;
        bytes += Math.max(2 * item.value.length, Buffer.byteLength(item.value, 'utf8')); if (bytes > 65536) return false;
      }
      return true;
    } catch { return false; }
  };
  try {
    if (!childProcess || !workerThreads || !runtimeProcess || activeGuards.has(childProcess) || typeof syncExports !== 'function'
        || Object.getPrototypeOf(capture) !== OriginalOutputCapture.prototype || Object.hasOwn(capture, 'write')
        || !Number.isSafeInteger(capture.limit) || capture.limit < 1 || capture.limit > 8 * 1024 * 1024
        || capture.failed !== false || capture.channels?.stdout?.ended !== false || capture.channels?.stderr?.ended !== false
        || typeof executable !== 'string' || !executable.length || executable.length > 32768 || !executable.isWellFormed()) throw new Error();
    limit = capture.limit;
    spawnSlot = plan(childProcess, 'spawn', function(...args) {
      if (!validSpawn(args)) return reject('SPAWN_REJECTED');
      record = { effectiveCreationAttempted: true, handle: null, exited: false, closed: false, eof: { stdout: false, stderr: false }, bytes: { stdout: 0, stderr: 0 }, errors: 0 }; // UNKNOWN BEFORE invoking native creation.
      try {
        record.handle = Reflect.apply(spawnSlot.original.value, this, args); // FIRST instruction on native return retains the exact reference.
      } catch { fail('SPAWN_ERROR'); throw new Error('PRIVACY_BROWSER_NATIVE_REJECTED'); }
      try { observe(); } catch { fail('OBSERVER'); }
      if (code !== 'OK') throw new Error('PRIVACY_BROWSER_NATIVE_REJECTED');
      return record.handle; // Library gets the native object unchanged only after all observer hooks were attempted.
    });
    for (const key of ['exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) plan(childProcess, key, blocked);
    childConstructor = Object.getOwnPropertyDescriptor(childProcess, 'ChildProcess')?.value;
    plan(childConstructor.prototype, 'kill', blocked); plan(workerThreads, 'Worker', blocked); plan(runtimeProcess, 'kill', blocked);
    activeGuards.add(childProcess); claimed = true; for (const slot of slots) apply(slot); syncExports();
  } catch {
    if (claimed) {
      for (const slot of slots) { try { if (descriptorIs(Object.getOwnPropertyDescriptor(slot.target, slot.key), slot.installed)) undo(slot); } catch { /* preserve foreign changes */ } }
      try { syncExports(); } catch { /* no raw setup failure */ } activeGuards.delete(childProcess);
    }
    throw new Error('PRIVACY_BROWSER_NATIVE_INSTALL');
  }
  return Object.freeze({ observedProcess: () => record?.handle ?? null, awaitSettlement: () => record?.effectiveCreationAttempted ? settlement : Promise.resolve(), summary, restore: () => {
    if (finished) return summary();
    if (record?.effectiveCreationAttempted && !settled()) { fail('RESTORE_PENDING'); return summary(); }
    try { if (!intact()) { fail('GUARD_CHANGED'); return summary(); } } catch { fail('GUARD_CHANGED'); return summary(); }
    restored = true;
    for (const slot of slots) { try { undo(slot); } catch { fail('RESTORE'); restored = false; } }
    try { syncExports(); } catch { fail('RESTORE_SYNC'); restored = false; }
    finished = true; activeGuards.delete(childProcess);
    for (const { emitter, event, callback } of readers) { try { emitter.off(event, callback); } catch { fail('RESTORE_READER'); restored = false; } }
    return summary(); // Global capture.end belongs to the owner after BOTH wrapper and browser EOF.
  } });
}

/** Exclusive creation + current physical identities, NOT a Windows directory-FD/OS containment capability.
 * enumerate() is readonly, one cached observation. Future browser owner must await REAL closers before its FIRST call.
 */
export async function preparePrivacyBrowserFiles(actorDir) {
  const base = path.join(root, 'reports', 'privacy-browser'), anchors = [], prefix = [], uncertainDirs = [], scopes = [0, 0];
  let code = 'OK', ready = false, enumeration, enumFinished = false, entries = 0, links = 0, identityChanges = 0, opened = 0, closed = 0, held = 0, peak = 0;
  const fail = value => { if (code === 'OK') code = value; };
  const stop = value => { fail(value); throw new Error('PRIVACY_BROWSER_FILES_INCOMPLETE'); };
  const locations = { actorDir, artifactsDir: null, tmpDir: null };
  const stamp = async (location, directory = false) => {
    const stat = await lstat(location, { bigint: true });
    if (stat.isSymbolicLink() || stat.isFile() && stat.nlink !== 1n) { links++; stop('LINK'); }
    if (stat.ino === 0n || directory && !stat.isDirectory() || !stat.isDirectory() && !stat.isFile()) stop('IDENTITY');
    const physical = await realpath(location);
    if (!samePhysicalPath(location, physical)) { identityChanges++; stop('IDENTITY'); }
    return { location, physical, stat };
  };
  const check = async (before, contents = false) => {
    const after = await stamp(before.location, before.stat.isDirectory());
    if (before.stat.dev !== after.stat.dev || before.stat.ino !== after.stat.ino || !samePhysicalPath(before.physical, after.physical)
        || contents && (before.stat.mtimeNs !== after.stat.mtimeNs || before.stat.ctimeNs !== after.stat.ctimeNs)) { identityChanges++; stop('IDENTITY'); }
  };
  const verify = async () => { for (const anchor of anchors) await check(anchor); for (const item of prefix) if (item.identity) await check(item.identity); };
  const walk = async (location, depth, artifactScope) => {
    const before = await stamp(location, true); let directory;
    try {
      directory = await opendir(location, { bufferSize: 32 }); opened++; held++; peak = Math.max(peak, held);
      await check(before);
      for (let entry; (entry = await directory.read()) !== null;) {
        if (++entries > 10000) stop('ENTRY_LIMIT');
        if (depth + 1 > 8) stop('DEPTH_LIMIT');
        const name = entry.name;
        if (typeof name !== 'string' || !name.isWellFormed() || name === '.' || name === '..' || path.basename(name) !== name || path.isAbsolute(name)) stop('ENTRY');
        await check(before); const child = path.join(location, name), identity = await stamp(child);
        if (identity.stat.isDirectory()) await walk(child, depth + 1, artifactScope || samePhysicalPath(child, locations.artifactsDir));
        else { scopes[artifactScope ? 0 : 1]++; await check(identity); }
        await check(before);
      }
    } finally {
      let closeFailed = false;
      if (directory) { try { await directory.close(); closed++; held--; } catch { uncertainDirs.push(directory); closeFailed = true; fail('DIR_CLOSE'); } }
      await check(before, true); // Compare directory content timestamps only within this enumeration, not against creation.
      if (closeFailed) stop('DIR_CLOSE'); // Keep uncertain references; do not open more siblings beyond the live-handle bound.
    }
  };
  try {
    if (typeof actorDir !== 'string' || actorDir.length > base.length + 130 || !actorDir.isWellFormed() || !path.isAbsolute(actorDir) || actorDir !== path.resolve(actorDir)) stop('PATH');
    const components = path.relative(base, actorDir).split(path.sep);
    const name = /^(?:(?:qa-fs|actor)-|\d{17}-)?[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    if (components.length < 1 || components.length > 2 || components.some(component => !name.test(component))) stop('PATH');
    await owned(actorDir); // Existing project's physical-root/ADS/ancestor guard, before any write.
    for (const location of [root, path.join(root, 'reports'), base]) anchors.push(await stamp(location, true));
    if (components.length === 2) anchors.push(await stamp(path.dirname(actorDir), true)); // Parent must already exist; never recursive/adopt actor.
    locations.artifactsDir = path.join(actorDir, 'artifacts'); locations.tmpDir = path.join(actorDir, 'tmp');
    for (const location of [actorDir, locations.artifactsDir, locations.tmpDir]) {
      await verify(); const item = { location, created: false, identity: null }; prefix.push(item); // Keep uncertain prefix before mkdir.
      await mkdir(location); item.created = true; item.identity = await stamp(location, true); await verify();
    }
    ready = true;
  } catch { fail('PREPARE'); } // Never delete/adopt a partial prefix or export the native error/path.
  const summary = () => Object.freeze({ schema: 1, state: code !== 'OK' ? 'INCOMPLETE' : enumeration ? enumFinished ? 'ENUMERATED' : 'ENUMERATING' : 'READY', code,
    creationAttempts: prefix.length, createdDirs: prefix.filter(item => item.created).length, confirmedDirs: prefix.filter(item => item.identity !== null).length,
    entries, openedDirs: opened, closedDirs: closed, openDirs: held, uncertainDirs: uncertainDirs.length, peakOpenDirs: peak });
  const enumerate = () => enumeration ??= (async () => {
    if (ready && code === 'OK') {
      try { await verify(); await walk(actorDir, 0, false); } catch { fail('ENUMERATION'); }
      try { await verify(); } catch { fail('IDENTITY'); }
    }
    enumFinished = true;
    return Object.freeze({ schema: 1, scopes: Object.freeze([...scopes]), unexpectedFiles: scopes[1], links, identityChanges,
      complete: ready && code === 'OK' && held === 0 });
  })();
  const capability = Object.freeze({ paths: () => {
    if (!ready || code !== 'OK') throw new Error('PRIVACY_BROWSER_FILES_NOT_READY');
    return Object.freeze({ ...locations }); // Internal RAW parameters only, never evidence or authority reconstructed from JSON.
  }, verify: async () => { try { if (!ready || code !== 'OK') return false; await verify(); return true; } catch { fail('IDENTITY'); return false; } }, enumerate, summary });
  fileCapabilities.add(capability); return capability;
}

/** Synchronous owner capability; creation starts in a microtask, never before the caller receives this reference.
 * dependencies are private Node-test refs only, never CLI/env switches. Defaults use the real installed APIs.
 */
export function openOwnedPrivacyBrowser(config, dependencies = {}) {
  let code = 'OK', stopping = false, openingSettled = false, opened = false, closeSettled = false, environmentRestored = true, observationMs = 15000;
  let files, output, guard, server, browser, context, attachment, page, contextWork, closeWork, closeResult, contextSlot;
  let cfg, dep, envRef; const envSlots = [], capture = new PrivacyBrowserCapture();
  const captureState = capture.captureSummary.bind(capture), attachCapture = capture.attach.bind(capture), inspectArtifacts = capture.checkPrivacyArtifacts.bind(capture);
  const fail = value => { if (code === 'OK') code = value; };
  const data = (value, allowed, required = allowed) => {
    if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error();
    const keys = Reflect.ownKeys(value), result = Object.create(null);
    if (keys.length > allowed.length || keys.some(key => typeof key !== 'string' || !allowed.includes(key))) throw new Error();
    for (const key of keys) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw new Error(); result[key] = field.value; }
    if (required.some(key => !Object.hasOwn(result, key))) throw new Error(); return result;
  };
  const sameDescriptor = (a, b) => !a || !b ? a === b : a.value === b.value && a.writable === b.writable && a.enumerable === b.enumerable && a.configurable === b.configurable;
  const summary = () => Object.freeze({ schema: 1, scope: 'OWN_BROWSER_REFERENCE_ONLY', code,
    state: code !== 'OK' ? 'INCOMPLETE' : closeSettled ? 'CLOSED' : stopping ? 'CLOSING' : opened ? 'READY' : 'OPENING',
    openingSettled, closeSettled, environmentRestored, serverObserved: !!server, browserObserved: !!browser, contextObserved: !!context, pageObserved: !!page,
    guard: guard?.summary() ?? null, files: files?.summary() ?? null, capture: captureState(), originalBytes: output?.bytes ?? 0 });
  const checkpoint = async () => {
    requireProcessEffectsActive();
    if (stopping) { fail('STOPPED'); throw new Error(); }
    if (await cfg.stopGate() !== true) { fail('STOPPED'); throw new Error(); }
    if (stopping || output.failed || guard && guard.summary().code !== 'OK') { fail(stopping ? 'STOPPED' : 'GUARD'); throw new Error(); }
  };
  const watch = async (promise, deadline) => {
    let timer; const observed = promise.then(value => value !== false, () => { fail('CLOSE'); return false; });
    try {
      const remaining = deadline - performance.now();
      if (remaining <= 0) { fail('CLOSE_TIMEOUT'); return false; }
      const result = await Promise.race([observed, new Promise(resolve => { timer = setTimeout(() => { fail('CLOSE_TIMEOUT'); resolve(false); }, remaining); })]);
      if (performance.now() > deadline) fail('CLOSE_TIMEOUT'); return result;
    } finally { clearTimeout(timer); } // Actual promises and resources remain retained after observer timeout.
  };
  const restoreEnvironment = () => {
    if (!envRef) return;
    environmentRestored = true;
    if (Object.getOwnPropertyDescriptor(dep.runtimeProcess, 'env')?.value !== envRef) { fail('ENV_CHANGED'); environmentRestored = false; return; }
    for (const slot of envSlots) {
      try { const current = Object.getOwnPropertyDescriptor(envRef, slot.key);
        if (sameDescriptor(current, slot.installed)) { if (slot.original) Object.defineProperty(envRef, slot.key, slot.original); else delete envRef[slot.key]; }
        else if (!sameDescriptor(current, slot.original)) { fail('ENV_CHANGED'); environmentRestored = false; }
      } catch { fail('ENV_RESTORE'); environmentRestored = false; }
    }
  };
  const ready = Promise.resolve().then(async () => {
    if (stopping) { fail('STOPPED'); throw new Error(); }
    cfg = data(config, ['files', 'outputCapture', 'executable', 'executableSha256', 'env', 'origin', 'stopGate', 'observationMs'],
      ['files', 'outputCapture', 'executable', 'executableSha256', 'env', 'origin', 'stopGate']);
    dep = { childProcess: childProcessModule, workerThreads: workerThreadsModule, runtimeProcess: process, syncExports: syncBuiltinESMExports,
      loadPlaywright: () => { const require = createRequire(path.join(frontend, 'package.json'));
        if (require.cache[require.resolve('playwright')] || require.cache[require.resolve('playwright-core')]) throw new Error('PRIVACY_BROWSER_ALREADY_IMPORTED');
        return require('playwright'); },
      hashExecutable: shaFile,
      verifyExecutable: async (executable, hash) => {
        if (typeof executable !== 'string' || !path.isAbsolute(executable) || executable !== path.resolve(executable)) return false;
        const canonical = await owned(executable), browserRoot = await owned(path.join(cache, 'browsers'));
        if (canonical !== executable) return false; // Reject ambiguity, do not normalize a different launch/N0 binding into acceptance.
        const relative = path.relative(browserRoot, canonical);
        if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return false;
        if (!samePhysicalPath(browserRoot, await realpath(browserRoot)) || !samePhysicalPath(canonical, await realpath(canonical))) return false;
        const stat = await lstat(canonical);
        return stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && await dep.hashExecutable(canonical) === hash;
      },
      ...data(dependencies, ['childProcess', 'workerThreads', 'runtimeProcess', 'syncExports', 'loadPlaywright', 'verifyExecutable', 'hashExecutable'], []) };
    if (!Object.hasOwn(cfg, 'observationMs')) cfg.observationMs = 15000;
    if (!fileCapabilities.has(cfg.files) || browserFileClaims.has(cfg.files) || cfg.files.summary().state !== 'READY' || typeof cfg.stopGate !== 'function'
        || typeof dep.loadPlaywright !== 'function' || typeof dep.verifyExecutable !== 'function' || typeof dep.hashExecutable !== 'function' || Object.getPrototypeOf(cfg.outputCapture) !== OriginalOutputCapture.prototype
        || Object.getOwnPropertyDescriptor(cfg.outputCapture, 'limit')?.value !== 8 * 1024 * 1024 || Object.hasOwn(cfg.outputCapture, 'write') || typeof cfg.executableSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(cfg.executableSha256)
        || !Number.isSafeInteger(cfg.observationMs) || cfg.observationMs < 1 || cfg.observationMs > 15000) throw new Error();
    files = cfg.files; output = cfg.outputCapture; observationMs = cfg.observationMs;
    browserFileClaims.add(files);
    const paths = files.paths();
    const envFields = data(cfg.env, 'PATH Path SystemRoot SYSTEMROOT WINDIR windir SystemDrive ComSpec COMSPEC TEMP TMP TMPDIR HOME USERPROFILE APPDATA LOCALAPPDATA LANG LC_ALL PLAYWRIGHT_BROWSERS_PATH'.split(' '), []);
    if (Object.values(envFields).some(value => typeof value !== 'string')) throw new Error();
    const env = Object.freeze({ ...envFields, TEMP: paths.tmpDir, TMP: paths.tmpDir, TMPDIR: paths.tmpDir });
    const launch = Object.freeze({ executablePath: cfg.executable, headless: true, artifactsDir: paths.artifactsDir, host: '127.0.0.1', port: 0, env, args: Object.freeze([]) });
    const options = Object.freeze({ baseURL: cfg.origin, acceptDownloads: false, serviceWorkers: 'block' });
    assertPrivacyArtifactOptions(launch, options); await checkpoint();
    if (await files.verify() !== true || await dep.verifyExecutable(cfg.executable, cfg.executableSha256) !== true) { fail('ADMISSION'); throw new Error(); }
    await checkpoint(); if (await files.verify() !== true) { fail('FILES'); throw new Error(); } await checkpoint();
    envRef = Object.getOwnPropertyDescriptor(dep.runtimeProcess, 'env')?.value;
    if (!envRef || typeof envRef !== 'object') throw new Error();
    for (const key of ['TEMP', 'TMP', 'TMPDIR']) {
      const original = Object.getOwnPropertyDescriptor(envRef, key);
      if (original && (!('value' in original) || !original.writable && !original.configurable)) throw new Error();
      envSlots.push({ key, original, installed: { value: paths.tmpDir, writable: true, configurable: true, enumerable: true } });
    }
    environmentRestored = false; for (const slot of envSlots) Object.defineProperty(envRef, slot.key, slot.installed);
    guard = installPrivacyBrowserNativeGuard({ childProcess: dep.childProcess, workerThreads: dep.workerThreads, runtimeProcess: dep.runtimeProcess,
      capture: output, executable: cfg.executable, syncExports: dep.syncExports });
    await checkpoint(); const library = await dep.loadPlaywright(); await checkpoint();
    if (await files.verify() !== true) { fail('FILES'); throw new Error(); } await checkpoint();
    server = await library.chromium.launchServer(launch); // Retain every native return before another await/checkpoint.
    if (!guard.observedProcess() || server.process() !== guard.observedProcess()) { fail('PROCESS_IDENTITY'); throw new Error(); }
    await checkpoint(); const endpoint = server.wsEndpoint(); if (typeof endpoint !== 'string' || endpoint.length > 4096) throw new Error(); const uri = new URL(endpoint);
    if (uri.protocol !== 'ws:' || uri.hostname !== '127.0.0.1' || !uri.port || Number(uri.port) < 1 || uri.username || uri.password) throw new Error();
    browser = await library.chromium.connect(endpoint); await checkpoint();
    context = await browser.newContext(options);
    const originalClose = context.close, originalSlot = Object.getOwnPropertyDescriptor(context, 'close');
    if (typeof originalClose !== 'function') throw new Error();
    const closeContext = function(...args) {
      if (!contextWork) { try { contextWork = Promise.resolve(Reflect.apply(originalClose, context, args)); }
        catch { contextWork = Promise.reject(new Error('PRIVACY_BROWSER_CONTEXT_CLOSE')); }
        void contextWork.catch(() => fail('CONTEXT_CLOSE')); }
      return contextWork;
    };
    contextSlot = { original: originalSlot, installed: { value: closeContext, writable: true, configurable: true, enumerable: false } };
    Object.defineProperty(context, 'close', contextSlot.installed); await checkpoint();
    attachment = attachCapture(context, observationMs); if (!attachment) { fail('ATTACH'); throw new Error(); }
    await checkpoint(); page = await context.newPage(); if (!page || typeof page !== 'object') throw new Error(); await checkpoint(); opened = true;
  }).then(() => { openingSettled = true; }, () => { openingSettled = true; fail('OPENING'); throw new Error('PRIVACY_BROWSER_OWNER_OPENING'); });
  const close = () => {
    stopping = true;
    if (!closeResult) {
      const deadline = performance.now() + observationMs, tasks = [];
      const attempt = async (action, failure) => { let work;
        try { work = Promise.resolve(action()).then(() => true, () => { fail(failure); return false; }); }
        catch { fail(failure); return; } tasks.push(work); await watch(work, deadline);
      };
      closeWork = (async () => {
        await ready.catch(() => {}); // NEVER clean or restore while creation can still return a late resource.
        if (attachment) await attempt(() => attachment.close(), 'ATTACHMENT_CLOSE');
        else if (context) await attempt(() => context.close(), 'CONTEXT_CLOSE');
        if (browser) await attempt(() => browser.close(), 'BROWSER_CLOSE');
        if (server) await attempt(() => server.close(), 'SERVER_CLOSE');
        await Promise.all(tasks); if (contextWork) await contextWork.catch(() => {});
        // C2 close/drain are bounded observations. Its live, self-created capture may still own unfinished disposals.
        while (captureState().pending > 0) await new Promise(resolve => setTimeout(resolve, 10));
        if (browser) { try { if (browser.isConnected()) fail('DISCONNECT'); } catch { fail('DISCONNECT'); } }
        if (guard) { await guard.awaitSettlement(); const state = guard.restore(); if (!state.restored || state.code !== 'OK') fail('GUARD'); if (!state.restored) return; }
        if (contextSlot) { try { const current = Object.getOwnPropertyDescriptor(context, 'close');
          if (!sameDescriptor(current, contextSlot.installed)) fail('CONTEXT_CHANGED');
          else if (contextSlot.original) Object.defineProperty(context, 'close', contextSlot.original); else delete context.close;
        } catch { fail('CONTEXT_RESTORE'); } }
        restoreEnvironment(); closeSettled = true;
        if (attachment && !captureState().sourceComplete) fail('SOURCE');
      })().catch(() => { fail('CLOSE'); });
      closeResult = watch(closeWork, deadline).then(() => summary(), () => { fail('CLOSE'); return summary(); });
    }
    return closeResult;
  };
  const enumerateAfterClose = async () => { await closeWork;
    if (!closeSettled || code !== 'OK' || !environmentRestored) throw new Error('PRIVACY_BROWSER_OWNER_INCOMPLETE');
    return files.enumerate();
  };
  void ready.catch(() => { void close(); }); // Retain failed prefixes and attempt cleanup even if caller only awaits ready.
  const capability = { page: () => { if (!opened || stopping || code !== 'OK') throw new Error('PRIVACY_BROWSER_OWNER_NOT_READY'); return page; },
    capture: () => capture, close, checkArtifacts: async () => { await close();
      if (!closeSettled || code !== 'OK' || !environmentRestored) return Object.freeze({ schema: 1, scope: 'OWN', state: 'INCOMPLETE', code, artifactSafe: false, observed: false,
        scopes: Object.freeze([]), unexpectedFiles: 0, links: 0, identityChanges: 0 });
      return inspectArtifacts(enumerateAfterClose);
    }, summary };
  Object.defineProperty(capability, 'ready', { value: ready, enumerable: false });
  return Object.freeze(capability);
}

// Direct Node-FD entry ONLY. N3b deliberately implements no receipt/actor-FS/browser/control-matrix body.
async function privacyBrowserNodeEntry() {
  const output = new OriginalOutputCapture(8 * 1024 * 1024), protocol = process.stdout.write.bind(process.stdout), slots = [];
  let receiver, config, input, messages = 0, code = null, fdClosed = false, outputSafe = false, status = 'INCOMPLETE', exitCode = 1;
  const fail = value => { if (code === null) code = value; };
  for (const channel of ['stdout', 'stderr']) {
    const stream = process[channel], original = Object.getOwnPropertyDescriptor(stream, 'write');
    const write = function(value, encoding, callback) {
      try { output.write(channel, Buffer.isBuffer(value) ? value : Buffer.from(value, typeof encoding === 'string' ? encoding : 'utf8')); } catch { fail('OUTPUT'); }
      const done = typeof encoding === 'function' ? encoding : callback; if (done) queueMicrotask(done); return !output.failed;
    };
    slots.push({ stream, original, write }); Object.defineProperty(stream, 'write', { value: write, configurable: true, writable: true });
  }
  const countMessage = () => { if (++messages !== 1) fail('IPC'); };
  process.on('message', countMessage); input = privateMessages(process); // BEFORE BOUND or waiting for bootstrap.
  const ack = phase => protocol(`CRM_QA_CONTROL run=${process.env.CRM_QA_RUN_ID} resource=${process.env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${process.pid} phase=${phase}\n`);
  try {
    if (process.argv.length !== 2 || Number(process.versions.node.split('.')[0]) !== 24 || !process.connected
        || process.env.CRM_QA_CHECKOUT_ROOT !== await realpath(root) || await realpath(process.cwd()) !== await realpath(root)) throw new Error();
    receiver = await openControlReceiver(process.env.CRM_QA_STOP_FILE, process.env.CRM_QA_RUN_ID, process.env.CRM_QA_CONTROL_RESOURCE, process.env.CRM_QA_CONTROL_HASH, owned);
    ack('BOUND');
    config = projectPrivacyBrowserBootstrap(await input.next(5000));
    if (config.runId !== process.env.CRM_QA_RUN_ID) { fail('CONTROL'); throw new Error(); }
    const stopped = await receiver.stopped();
    if (config.scenario === 'prebound-stop') {
      if (!stopped) { fail('CONTROL'); throw new Error(); }
      status = 'EXPECTED_STOP'; exitCode = 130;
    } else {
      if (stopped || !await receiver.bootstrapAllowed()) { fail('UNEXPECTED_STOP'); throw new Error(); }
      if (config.scenario === 'invalid-config') {
        const actorDir = path.join(root, 'reports', 'privacy-browser', config.runId, 'actor-' + config.actorId); // Derive only; NEVER mkdir here.
        const launch = { executablePath: 'not-launched', headless: true, artifactsDir: path.join(actorDir, 'artifacts'), host: '127.0.0.1', port: 0, env: {}, args: [] };
        const context = { baseURL: 'http://127.0.0.1:1', acceptDownloads: false, serviceWorkers: 'block' };
        assertPrivacyArtifactOptions(launch, context); let rejected = false;
        try { assertPrivacyArtifactOptions({ ...launch, recordVideo: false }, context); }
        catch (error) { rejected = error instanceof Error && error.message === 'PRIVACY_BROWSER_ARTIFACT_OPTIONS'; }
        if (!rejected) { fail('INVALID_OPTIONS_MISSED'); throw new Error(); }
        status = 'EXPECTED_REJECTION';
      } else status = 'NOT_IMPLEMENTED'; // Eight valid identities remain incomplete, not fabricated native rows.
    }
    await new Promise(resolve => setImmediate(resolve));
    if (messages !== 1 || !input.healthy()) fail('IPC');
    if (config.scenario !== 'prebound-stop' && await receiver.stopped()) fail('UNEXPECTED_STOP');
  } catch { fail(config ? 'CONTROL' : 'BOOTSTRAP'); }
  finally {
    if (process.connected) {
      const disconnected = new Promise(resolve => process.once('disconnect', resolve));
      try { process.disconnect(); await disconnected; } catch { fail('IPC'); }
    }
    if (messages !== 1 || !input.healthy()) fail('IPC'); process.off('message', countMessage);
    if (receiver) { try { await receiver.close(); fdClosed = true; } catch { fail('FD_CLOSE'); } }
    try {
      for (const slot of slots) if (slot.stream.write !== slot.write) throw new Error();
      output.end('stdout'); output.end('stderr'); if (!output.verified()) throw new Error();
      if (config) for (const channel of ['stdout', 'stderr']) { const text = output.text(channel);
        for (const value of [config.nonce, ...Object.values(privacyBrowserCanaries(config.nonce))]) for (const variant of knownSecretVariants(value)) if (text.includes(variant)) throw new Error(); }
      outputSafe = true;
    } catch { fail('OUTPUT'); }
    for (const slot of slots) { if (slot.stream.write === slot.write) { if (slot.original) Object.defineProperty(slot.stream, 'write', slot.original); else delete slot.stream.write; } }
    if (fdClosed) ack('CLOSED'); // Real original receiver FD close completed BEFORE the acknowledgement.
    if (config) {
      if (code !== null || !fdClosed || !outputSafe) { status = 'INCOMPLETE'; exitCode = 1; }
      const end = projectPrivacyBrowserControlEnd({ schema: 1, scope: privacyBrowserControlScope, layer: 'NODE_FD_TRANSPORT_ONLY', runId: config.runId,
        actorId: config.actorId, scenario: config.scenario, status, code: code ?? (status === 'EXPECTED_STOP' ? 'PREBOUND_STOP' : status === 'EXPECTED_REJECTION' ? 'INVALID_OPTIONS' : 'NOT_IMPLEMENTED'),
        cancelled: status === 'EXPECTED_STOP', browserLaunches: 0, networkServers: 0, capture: null, artifacts: null, outputSafe, fdClosed });
      protocol('CRM_QA_PRIVACY_BROWSER_END ' + JSON.stringify(end) + '\n');
    }
  }
  return exitCode;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void privacyBrowserNodeEntry().then(code => { process.exitCode = code; }, () => { process.exitCode = 1; });
}
