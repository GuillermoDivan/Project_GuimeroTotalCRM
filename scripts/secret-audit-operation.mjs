import { spawn } from 'node:child_process';
import { open, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export const limits = Object.freeze({ commandMs: 30000, engineMs: 120000, totalMs: 600000,
  outputBytes: 16 * 1024 * 1024, objectBytes: 16 * 1024 * 1024, inputBytes: 96000, totalBytes: 256 * 1024 * 1024 });
export const codes = new Set(('INVALID_MODE UNSUPPORTED_RUNTIME PIN_MISMATCH CONFIG_MISMATCH LICENSE_MISMATCH PATH_REJECTED LINK_REJECTED FILE_CHANGED FILE_NOT_REGULAR FILE_MISSING FILE_TOO_LARGE DESTINATION_NOT_PRIVATE DESTINATION_TRACKED DESTINATION_NOT_IGNORED REPORT_RESERVATION_FAILED PERSIST_FAILED SPAWN_FAILED PROCESS_IO_FAILED PROCESS_TIMEOUT PROCESS_OUTPUT_LIMIT PROCESS_EXIT PROCESS_CLOSURE_UNVERIFIED CANCELLED TOTAL_BUDGET TOTAL_BYTES_LIMIT UTF8_INVALID BINARY_CONTENT ARCHIVE_CONTENT ENCODED_LAYER_UNASSESSED ENGINE_JSON_INVALID ENGINE_REDACTION_FAILED ENGINE_DIAGNOSTIC_UNCLASSIFIED ENGINE_PARTIAL UNKNOWN_RULE ENGINE_EXIT_MISMATCH ENGINE_COORDINATES_INVALID PRIVACY_PROBE_FAILED GIT_IDENTITY_FAILED GIT_FORMAT_UNSUPPORTED GIT_INVENTORY_INVALID GIT_SHALLOW GIT_PROMISOR GIT_REPLACEMENTS GIT_GRAFTS GIT_ALTERNATES GIT_SNAPSHOT_CHANGED GIT_MISSING_OBJECT GIT_BATCH_INVALID GIT_OBJECT_HASH_MISMATCH GIT_TREE_INVALID GITLINK_NOT_SCANNED INDEX_UNMERGED SOURCE_UNSTABLE RECEIPT_REJECTED UNEXPECTED_FAILURE').split(' '));
export class AuditFault extends Error { constructor(code) { super(codes.has(code) ? code : 'UNEXPECTED_FAILURE'); this.code = this.message; } }
export const safeCode = e => e instanceof AuditFault ? e.code : 'UNEXPECTED_FAILURE';
const require = (ok, code) => { if (!ok) throw new AuditFault(code); };
const integer = n => Number.isSafeInteger(n) && n >= 0;
export function environment() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SystemRoot|WINDIR|PATH|PATHEXT|OS)$/i.test(k)));
  return Object.assign(env, { GOMAXPROCS: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
}
const active = new Set();
export function cancelOwned() { for (const owner of active) owner.stop('CANCELLED'); }

// One coordinator per invocation, including controls, cat-file and the serial engine.
// Quotas describe retained logical representations, not V8/OS RSS or physical erasure.
export class OperationOwner {
  constructor({ caps = {}, factory = spawn, synthetic = false, now = () => performance.now(), closureMs = 5000 } = {}) {
    require(factory === spawn || synthetic, 'INVALID_MODE');
    this.caps = { B: limits.totalBytes, M: limits.totalBytes, R: limits.outputBytes, time: limits.totalMs, ...caps };
    for (const [k, n] of Object.entries(this.caps)) require(integer(n) && n > 0 && n <= ({ B: limits.totalBytes, M: limits.totalBytes, R: limits.outputBytes, time: limits.totalMs })[k], 'TOTAL_BYTES_LIMIT');
    require(integer(closureMs) && closureMs > 0 && closureMs <= 5000, 'INVALID_MODE');
    this.factory = factory; this.now = now; this.began = now(); this.closureMs = closureMs;
    this.B = 0; this.M = 0; this.R = 0; this.C = 0; this.peakM = 0; this.peakR = 0; this.inputHeld = 0;
    this.children = new Map(); this.pending = new Set(); this.fileHandles = new Map(); this.stopListeners = new Set();
    this.records = []; this.holds = []; this.buffers = new WeakMap();
    this.error = null; this.disposed = false; this.activation = 'PREPARING'; this.parseHeld = 0; this.peakChildren = 0;
    this.stopped = new Promise(resolve => { this.resolveStop = resolve; });
    this.timer = setTimeout(() => this.stop('TOTAL_BUDGET'), this.caps.time); this.timer.unref(); active.add(this);
  }
  guard(recovery = false) {
    require(!this.disposed, 'PROCESS_CLOSURE_UNVERIFIED');
    if (!recovery && this.activation === 'PREPARING') {
      if (!this.error && this.now() - this.began > this.caps.time) this.stop('TOTAL_BUDGET');
      if (this.error) throw new AuditFault(this.error);
    }
  }
  stop(code) {
    if (this.activation !== 'PREPARING') { this.lateSignal = true; return; }
    this.error ??= codes.has(code) ? code : 'UNEXPECTED_FAILURE'; this.resolveStop();
    for (const listener of this.stopListeners) listener.notify();
    for (const [child] of this.children) {
      try { child.kill(); } catch { this.uncertain = true; }
      for (const s of [child.stdin, child.stdout, child.stderr]) try { s.destroy(); } catch { this.uncertain = true; }
    }
  }
  fail(code) { this.stop(code); throw new AuditFault(this.error ?? code); }
  account(n, recovery = false) {
    this.guard(recovery); require(integer(n), 'TOTAL_BYTES_LIMIT');
    if (this.B + n > this.caps.B) this.fail('TOTAL_BYTES_LIMIT'); this.B += n;
  }
  content(n) { this.guard(); if (!integer(n) || this.C + n > limits.totalBytes) this.fail('TOTAL_BYTES_LIMIT'); this.C += n; }
  canLease(n, raw = false) { return integer(n) && this.M + n <= this.caps.M && (!raw || this.R + n <= this.caps.R); }
  lease(n, raw = false, recovery = false) {
    this.guard(recovery);
    if (!this.canLease(n, raw)) this.fail(raw ? 'PROCESS_OUTPUT_LIMIT' : 'TOTAL_BYTES_LIMIT');
    this.M += n; if (raw) this.R += n; this.peakM = Math.max(this.peakM, this.M); this.peakR = Math.max(this.peakR, this.R);
    let held = true; return () => { if (held) { held = false; this.M -= n; if (raw) this.R -= n; } };
  }
  retain(n, recovery = false) { const release = this.lease(n, false, recovery); this.holds.push(release); return release; }
  buffer(n, raw = false, recovery = false) {
    const release = this.lease(n, raw, recovery); let b;
    try { b = Buffer.alloc(n); } catch { release(); this.fail('TOTAL_BYTES_LIMIT'); }
    this.buffers.set(b, release); return b;
  }
  release(b) { if (!b) return; b.fill(0); this.buffers.get(b)?.(); this.buffers.delete(b); }
  // Only active waits subscribe. Removing a listener does not settle its I/O.
  subscribeStop(callback) {
    const release = this.lease(256), listener = { callback }; let subscribed = true;
    const unsubscribe = () => { if (subscribed) { subscribed = false; this.stopListeners.delete(listener); listener.callback = null; release(); } };
    listener.notify = () => { const fn = listener.callback; unsubscribe(); fn?.(); };
    this.stopListeners.add(listener); return unsubscribe;
  }
  // A losing race is still owned. Its credit/references survive until settlement.
  async wait(promise, { recovery = false, ms = limits.commandMs } = {}) {
    this.guard(recovery); const release = this.lease(1024, false, recovery);
    const entry = { done: null }; this.pending.add(entry); let timer, unsubscribe;
    const settled = Promise.resolve(promise).finally(() => { this.pending.delete(entry); release(); });
    entry.done = settled.catch(() => {});
    try {
      const cancellation = recovery ? [] : [new Promise((_, reject) => {
        unsubscribe = this.subscribeStop(() => reject(new AuditFault(this.error)));
      })];
      const value = await Promise.race([settled, ...cancellation,
        new Promise((_, reject) => { timer = setTimeout(() => { this.stop('PROCESS_TIMEOUT'); reject(new AuditFault('PROCESS_TIMEOUT')); }, Math.min(ms, Math.max(1, this.caps.time - (this.now() - this.began)))); })]);
      this.guard(recovery); return value;
    } finally { clearTimeout(timer); unsubscribe?.(); }
  }
  async observeAll() {
    if (!this.observation) this.observation = (async () => {
      let timer; const entries = [...this.children.values()].map(e => e.closedPromise)
        .concat([...this.pending].map(e => e.done), [...this.fileHandles.values()].map(e => e.closedPromise));
      try { await Promise.race([Promise.all(entries), new Promise(resolve => { timer = setTimeout(resolve, this.closureMs); })]); }
      finally { clearTimeout(timer); }
      if (this.children.size || this.pending.size || this.fileHandles.size || this.uncertain) {
        this.error = 'PROCESS_CLOSURE_UNVERIFIED';
        for (const [child] of this.children) child.unref?.();
      }
    })();
    await this.observation;
  }
  async drain(stream) {
    let cleanup, cancel;
    const p = new Promise((resolve, reject) => {
      const done = () => { cleanup(); resolve(); }, bad = () => { cleanup(); reject(new AuditFault('PROCESS_IO_FAILED')); };
      cleanup = () => { stream.off('drain', done); stream.off('close', bad); stream.off('error', bad); };
      stream.once('drain', done); stream.once('close', bad); stream.once('error', bad);
      cancel = bad;
    });
    // STOP may reject p during wait admission, before wait attaches its handler.
    // Observe that rejection early; still await the original p, never a fulfilled fallback.
    p.catch(() => {});
    let unsubscribe;
    try { unsubscribe = this.subscribeStop(cancel); await this.wait(p); }
    finally { unsubscribe?.(); cleanup(); }
  }
  ownFile(handle, release) {
    // The credit was reserved before open, including an open that finished late.
    let resolve; const entry = { handle, closeObserved: false, closedPromise: new Promise(r => { resolve = r; }) };
    entry.observeClose = () => {
      if (entry.closeObserved) return;
      entry.closeObserved = true; const owned = entry.handle;
      this.fileHandles.delete(owned); owned.off?.('close', entry.observeClose); entry.handle = null; release(); resolve();
    };
    this.fileHandles.set(handle, entry); handle.once?.('close', entry.observeClose);
    return entry;
  }
  async read(file, { cap = limits.objectBytes, digestOnly = false, recovery = false, io = { open, lstat }, resolvePath = async () => file } = {}) {
    this.guard(recovery); let handle, fileEntry, fileCredit, bytes, scratch, success = false;
    const stamp = s => `${s.dev}/${s.ino}/${s.size}/${s.mtimeMs}/${s.ctimeMs}`;
    // The work promise owns its buffers/handle even if the caller stops waiting.
    const work = (async () => {
      try {
        const before = await io.lstat(await resolvePath()); this.guard(recovery);
        require(before.isFile(), 'FILE_NOT_REGULAR'); require(integer(before.size) && before.size <= (digestOnly ? limits.totalBytes : cap), 'FILE_TOO_LARGE');
        if (this.B + before.size > this.caps.B) this.fail('TOTAL_BYTES_LIMIT');
        fileCredit = this.lease(1024, false, recovery);
        handle = await io.open(file, 'r'); fileEntry = this.ownFile(handle, fileCredit); this.guard(recovery);
        require(stamp(await handle.stat()) === stamp(before), 'FILE_CHANGED'); this.guard(recovery);
        if (!digestOnly) bytes = this.buffer(before.size, false, recovery);
        scratch = this.buffer(Math.max(1, Math.min(65536, before.size)), false, recovery); const hash = createHash('sha256');
        for (let at = 0; at < before.size;) {
          const { bytesRead } = await handle.read(scratch, 0, Math.min(scratch.length, before.size - at), at); this.guard(recovery);
          require(integer(bytesRead) && bytesRead > 0 && bytesRead <= Math.min(scratch.length, before.size - at), 'FILE_CHANGED');
          this.account(bytesRead, recovery); hash.update(scratch.subarray(0, bytesRead)); if (bytes) scratch.copy(bytes, at, 0, bytesRead); at += bytesRead;
        }
        const extra = await handle.read(scratch, 0, 1, before.size); this.guard(recovery); this.account(extra.bytesRead, recovery);
        require(extra.bytesRead === 0 && stamp(await handle.stat()) === stamp(before) && stamp(await io.lstat(await resolvePath())) === stamp(before), 'FILE_CHANGED');
        this.guard(recovery); const sha256 = hash.digest('hex'); success = true;
        return { bytes, sha256, size: before.size, metadata: createHash('sha256').update(stamp(before)).digest('hex') };
      } finally {
        this.release(scratch);
        if (fileEntry) {
          try { await handle.close(); fileEntry.observeClose(); }
          catch { this.uncertain = true; this.stop('PROCESS_CLOSURE_UNVERIFIED'); }
        } else fileCredit?.();
        if (!success || this.error || this.disposed) this.release(bytes);
      }
    })();
    try { return await this.wait(work, { recovery, ms: limits.totalMs }); }
    catch (e) { if (e instanceof AuditFault) throw e; throw new AuditFault(e.code === 'ENOENT' ? 'FILE_MISSING' : 'PATH_REJECTED'); }
  }
  openChild(exe, args, { cwd, label = 'PROBE', input, timeout = limits.commandMs, cap = limits.outputBytes, streaming = false, onRecord = () => {} } = {}) {
    this.guard();
    const types = [...this.children.values()].map(e => e.kind), kind = streaming ? 'STREAM' : label;
    if ((kind === 'ENGINE' && types.some(t => t !== 'STREAM')) || (kind === 'STREAM' && types.length) || (!['STREAM', 'ENGINE'].includes(kind) && types.length)) this.fail('PROCESS_CLOSURE_UNVERIFIED');
    require(integer(cap) && cap <= limits.outputBytes && integer(timeout) && timeout > 0, 'PROCESS_OUTPUT_LIMIT');
    if (label === 'ENGINE') require(Buffer.isBuffer(input) && input.length <= limits.inputBytes, 'FILE_TOO_LARGE');
    let copy, recordRelease, child;
    try {
      if (input) { this.account(input.length); copy = this.buffer(input.length); input.copy(copy); }
      recordRelease = this.lease(1024);
      child = this.factory(exe, args, { cwd, env: environment(), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { this.release(copy); recordRelease?.(); this.stop(e instanceof AuditFault ? e.code : 'SPAWN_FAILED'); throw new AuditFault(this.error); }
    let closeResolve;
    const entry = { child, kind, copy, closed: false, sealed: false, disposed: false, output: [], errors: [], cap,
      closedPromise: new Promise(resolve => { closeResolve = resolve; }),
      loans: new Set(), record: { label: streaming ? 'GIT' : label, durationMs: 0, exit: null, stdoutBytes: 0, stderrBytes: 0, closed: false, errorCode: null, sentBytes: 0, eof: false } };
    const began = this.now(); this.children.set(child, entry); this.peakChildren = Math.max(this.peakChildren, this.children.size);
    if (label === 'ENGINE') this.inputHeld += input.length;
    let recordReleased = false;
    const releaseRecord = () => { if (entry.closed && !recordReleased) { recordReleased = true; recordRelease(); } };
    this.holds.push(releaseRecord);
    entry.releaseInput = () => { if (entry.copy) { if (label === 'ENGINE') this.inputHeld -= entry.copy.length; this.release(entry.copy); entry.copy = null; } };
    const stop = code => this.stop(code);
    child.on('error', () => stop('SPAWN_FAILED'));
    for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', () => stop('PROCESS_IO_FAILED'));
    child.on('close', status => {
      entry.closed = true; this.children.delete(child); clearTimeout(entry.timer);
      if (!entry.sealed) { entry.record.closed = true; entry.record.exit = integer(status) && status <= 255 ? status : null; entry.record.durationMs = this.now() - began; }
      entry.releaseInput(); if (this.disposed) releaseRecord(); closeResolve();
      for (const loan of entry.loans) loan.finish(new AuditFault('PROCESS_IO_FAILED'));
    });
    const append = (list, data, stderr) => {
      if (this.error || entry.sealed) return;
      try {
        this.account(data.length); const sum = entry.record.stdoutBytes + entry.record.stderrBytes + data.length;
        if (sum > cap) this.fail('PROCESS_OUTPUT_LIMIT');
        const b = this.buffer(data.length, true); data.copy(b); list.push(b);
        if (stderr) entry.record.stderrBytes += data.length; else entry.record.stdoutBytes += data.length;
      } catch (e) { stop(safeCode(e)); }
    };
    if (!streaming) child.stdout.on('data', b => append(entry.output, b, false));
    child.stderr.on('data', b => {
      if (!streaming) { append(entry.errors, b, true); return; }
      if (entry.sealed || !b.length) return;
      // Count physical receipt before fatal STOP; never retain/reflect raw stderr.
      entry.record.stderrBytes += b.length;
      try { this.account(b.length, true); } catch (e) { stop(safeCode(e)); }
      stop('PROCESS_IO_FAILED');
    });
    entry.timer = setTimeout(() => stop('PROCESS_TIMEOUT'), Math.min(timeout, label === 'ENGINE' ? limits.engineMs : streaming ? limits.totalMs : limits.commandMs, Math.max(1, this.caps.time - (this.now() - this.began))));
    entry.seal = () => { if (!entry.sealed) { entry.sealed = true; entry.record.errorCode = this.error; if (!entry.closed) entry.record.durationMs = this.now() - began;
      Object.freeze(entry.record); this.records.push(entry.record); onRecord(entry.record); } };
    entry.dispose = () => { for (const b of entry.output.concat(entry.errors)) this.release(b); entry.output.length = entry.errors.length = 0;
      if (entry.closed) entry.releaseInput(); entry.disposed = true; };
    return entry;
  }
  async send(entry, bytes = entry.copy, end = true, chunkBytes = 65536) {
    for (let at = 0; bytes && at < bytes.length; at += chunkBytes) {
      this.guard(); const part = bytes.subarray(at, at + chunkBytes);
      let payload = part, loan;
      if (bytes !== entry.copy) { this.account(part.length); payload = this.buffer(part.length); part.copy(payload); }
      const written = new Promise((resolve, reject) => {
        let finished = false;
        loan = { finish: error => { if (finished) return; finished = true; entry.loans.delete(loan);
          if (payload !== part) this.release(payload); if (error) reject(new AuditFault('PROCESS_IO_FAILED')); else resolve(); } };
        entry.loans.add(loan);
      });
      // Install rejection handling before a synchronous mock callback/close.
      written.catch(() => {});
      const ok = entry.child.stdin.write(payload, error => loan.finish(error)); entry.record.sentBytes += part.length;
      if (!ok) await this.drain(entry.child.stdin);
      await this.wait(written); this.guard();
    }
    if (end) { this.guard(); entry.child.stdin.end(); entry.record.eof = true; }
  }
  async capture(exe, args, options = {}) {
    const e = this.openChild(exe, args, options); let stdout, stderr, success = false;
    try {
      await this.send(e, e.copy, true, options.chunkBytes);
      await this.wait(e.closedPromise, { ms: options.timeout ?? limits.commandMs });
      stdout = this.buffer(e.record.stdoutBytes, true); stderr = this.buffer(e.record.stderrBytes, true);
      let at = 0; for (const b of e.output) { b.copy(stdout, at); at += b.length; }
      at = 0; for (const b of e.errors) { b.copy(stderr, at); at += b.length; }
      e.dispose(); success = true;
      return { stdout, stderr, exit: e.record.exit, closed: true, record: e.record, dispose: () => { this.release(stdout); this.release(stderr); } };
    } catch (err) { this.stop(safeCode(err)); await this.observeAll(); throw new AuditFault(this.error); }
    finally { e.seal(); e.dispose(); if (!success) { this.release(stdout); this.release(stderr); } }
  }
  beginActivation() { this.guard(); this.activation = 'REQUESTED'; clearTimeout(this.timer); }
  endActivation(success) { this.activation = success ? 'COMMITTED' : 'PREPARING'; if (!success) this.stop('PERSIST_FAILED'); }
  snapshot() { return { B: this.B, C: this.C, M: this.M, R: this.R, peakM: this.peakM, peakR: this.peakR,
    children: this.children.size, pending: this.pending.size, handles: this.fileHandles.size,
    inputHeld: this.inputHeld, peakChildren: this.peakChildren, memoryQuotaNotRSS: true }; }
  dispose() { clearTimeout(this.timer); active.delete(this);
    if (this.stopListeners.size) this.stop('PROCESS_CLOSURE_UNVERIFIED');
    this.disposed = true; for (const release of this.holds) release(); this.holds.length = 0;
    // Unobserved file entries keep their reference/credit; no blind close retry.
  }
}

// Exact UTF-8 size of JSON.stringify(value, null, 2)+'\n', without making that string.
// Only plain safe data, no getters/toJSON/prototypes/cycles, depth <=128.
export function jsonSize(value, cap = limits.outputBytes) {
  let size = 1; const stack = new Set();
  const add = n => { size += n; require(size <= cap, 'PROCESS_OUTPUT_LIMIT'); };
  const string = s => { add(2); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i);
    if (c === 34 || c === 92 || [8, 9, 10, 12, 13].includes(c)) add(2);
    else if (c < 32) add(6);
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) { add(4); i++; }
    else add(c >= 0xd800 && c <= 0xdfff ? 6 : c < 128 ? 1 : c < 2048 ? 2 : 3);
  } };
  const visit = (v, depth) => {
    require(depth <= 128, 'PROCESS_OUTPUT_LIMIT');
    if (v === null || v === undefined) { add(4); return; }
    if (typeof v === 'string') { string(v); return; }
    if (typeof v === 'number') { require(Number.isFinite(v), 'PERSIST_FAILED'); add(String(v).length); return; }
    if (typeof v === 'boolean') { add(v ? 4 : 5); return; }
    require(typeof v === 'object' && !Buffer.isBuffer(v) && !stack.has(v) && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype), 'PERSIST_FAILED');
    require(!Object.hasOwn(v, 'toJSON'), 'PERSIST_FAILED');
    stack.add(v); const array = Array.isArray(v); add(2); let count = 0;
    const keys = array ? null : Object.keys(v);
    const length = array ? v.length : keys.length;
    require(length <= cap, 'PROCESS_OUTPUT_LIMIT');
    for (let i = 0; i < length; i++) {
      const key = array ? String(i) : keys[i];
      const d = Object.getOwnPropertyDescriptor(v, key) ?? { value: null }; require(Object.hasOwn(d, 'value'), 'PERSIST_FAILED');
      if (!array && d.value === undefined) continue;
      add((count++ ? 2 : 1) + 2 * (depth + 1)); if (!array) { string(key); add(2); } visit(d.value, depth + 1);
    }
    if (count) add(1 + 2 * depth); stack.delete(v);
  };
  visit(value, 0); return size;
}
export function serialize(owner, value, { cap = limits.outputBytes, stringify = JSON.stringify } = {}) {
  const size = jsonSize(value, cap), release = owner.lease(4 * size + 1024, false, true);
  try { const bytes = Buffer.from(stringify(value, null, 2) + '\n'); require(bytes.length === size && size <= cap, 'PERSIST_FAILED');
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), dispose: () => { bytes.fill(0); release(); } };
  } catch (e) { release(); throw e; }
}
export function parseBytes(owner, bytes, parse = JSON.parse) {
  owner.retain(8 * bytes.length + 32 * 1024 * 1024);
  return parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
