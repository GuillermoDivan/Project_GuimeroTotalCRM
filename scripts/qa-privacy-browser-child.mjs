// Import-safe N0 guard only. No CLI entry, launcher, Playwright import, filesystem owner or process creation here.
import { syncBuiltinESMExports } from 'node:module';
import { Buffer } from 'node:buffer';
import { OriginalOutputCapture, owned, root } from './qa-runtime.mjs';
import path from 'node:path';
import { mkdir, lstat, realpath, opendir } from 'node:fs/promises';
import { samePhysicalPath } from './qa-path-identity.mjs';

const activeGuards = new WeakSet();
export function installPrivacyBrowserNativeGuard({ childProcess, workerThreads, runtimeProcess, capture, executable, syncExports = syncBuiltinESMExports }) {
  const slots = [], readers = [];
  let code = 'OK', blockedAttempts = 0, record = null, restored = false, finished = false, claimed = false;
  const captureWrite = OriginalOutputCapture.prototype.write;
  const fail = value => { if (code === 'OK') code = value; };
  const reject = value => { fail(value); blockedAttempts = Math.min(1024, blockedAttempts + 1); throw new Error('PRIVACY_BROWSER_NATIVE_REJECTED'); };
  const settled = () => !!record?.handle && record.exited && record.closed && record.eof.stdout && record.eof.stderr;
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
    listen(handle, 'exit', () => { record.exited = true; });
    listen(handle, 'close', () => { record.closed = true; });
    for (const channel of ['stdout', 'stderr']) {
      const stream = handle[channel], decoder = new TextDecoder('utf-8', { fatal: true });
      if (!stream || typeof stream.on !== 'function') { fail('OBSERVER'); continue; }
      listen(stream, 'error', () => fail('OUTPUT_ERROR'));
      listen(stream, 'end', () => { record.eof[channel] = true; try { decoder.decode(); } catch { fail('OUTPUT_UTF8'); } });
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
  return Object.freeze({ observedProcess: () => record?.handle ?? null, summary, restore: () => {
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
  return Object.freeze({ paths: () => {
    if (!ready || code !== 'OK') throw new Error('PRIVACY_BROWSER_FILES_NOT_READY');
    return Object.freeze({ ...locations }); // Internal RAW parameters only, never evidence or authority reconstructed from JSON.
  }, enumerate, summary });
}
