import { open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { PROCESS_RUNNERS_PAUSED } from './qa-process-ownership.mjs';

export function requireProcessEffectsActive(paused = PROCESS_RUNNERS_PAUSED) {
  if (paused) throw Object.assign(new Error('Process effects held pending independent safety review'), { code: 'PROCESS_SAFETY_REVIEW_REQUIRED' });
}
const digest = value => createHash('sha256').update(value).digest('hex');
const id = /^[a-zA-Z0-9-]{1,100}$/;
export function controlHeader(run, resource, nonce) {
  if (![run, resource, nonce].every(value => id.test(value))) throw new Error('Invalid control binding');
  return `CRMCTRL1 INIT ${run} ${resource} ${nonce}\n`;
}
export function controlStopped(text, header) {
  if (!text.startsWith(header)) throw new Error('Control binding changed');
  const [, , run, resource, nonce] = header.trim().split(' ');
  const lines = text.slice(header.length).split('\n'); lines.pop(); // An unterminated frame never acts.
  for (const line of lines) {
    if (line !== `CRMCTRL1 STOP_RESOURCE ${run} ${resource} ${nonce}` && line !== `CRMCTRL1 STOP_RUN ${run} ${resource} ${nonce}`) throw new Error('Invalid control frame');
  }
  return lines.length > 0;
}
async function writeAll(fd, bytes, position) {
  for (let offset = 0; offset < bytes.length;) {
    const { bytesWritten } = await fd.write(bytes, offset, bytes.length - offset, position + offset);
    if (!Number.isInteger(bytesWritten) || bytesWritten <= 0) throw new Error('Incomplete control write');
    offset += bytesWritten;
  }
  await fd.sync();
}
async function readControl(fd) {
  const size = Number((await fd.stat({ bigint: true })).size);
  if (!Number.isSafeInteger(size) || size > 65536) throw new Error('Invalid control size');
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await fd.read(bytes, offset, size - offset, offset);
    if (!bytesRead) throw new Error('Incomplete control read');
    offset += bytesRead;
  }
  return bytes.toString('utf8');
}
// Only this factory can mint action capabilities. No public handle/token/boolean proof is accepted.
export class DirectResources {
  #bindings = new WeakMap(); #records = new Set();
  constructor({ runId, guard, checkoutRoot, paused = () => PROCESS_RUNNERS_PAUSED, openFile = open }) {
    if (!id.test(runId)) throw new Error('Invalid run identity');
    this.runId = runId; this.guard = guard; this.checkoutRoot = checkoutRoot; this.paused = paused; this.openFile = openFile;
  }
  async prepare(file, controlled = true) {
    const capability = Object.freeze({});
    const record = { capability, resource: randomUUID(), phase: 'PREPARED', controlled, child: null, exited: false,
      streamClosed: false, bound: new Set(), closed: new Set(), failed: false, fd: null, io: Promise.resolve(), ioPending: 0, stopSent: false,
      preparing: true, creatorInvoked: false, launching: false, disposing: false, disposed: false, closePromise: null };
    this.#bindings.set(capability, record); this.#records.add(record); // Before any create/start/await.
    try {
      if (controlled) {
        await this.guard(file);
        if (this.checkoutRoot) record.checkoutRoot = await realpath(this.checkoutRoot);
        record.file = file;
        record.fd = await this.openFile(file, 'wx+', 0o600);
        record.origin = await record.fd.stat({ bigint: true }); // FROM FD, not a pathname after creation.
        record.header = controlHeader(this.runId, record.resource, randomUUID());
        record.controlHash = digest(record.header); record.position = Buffer.byteLength(record.header);
        await writeAll(record.fd, Buffer.from(record.header), 0);
      }
      record.preparing = false; return capability;
    } catch (error) { record.preparing = false; record.failed = true; record.phase = 'FAILED'; await this.dispose(capability).catch(() => {}); throw error; }
  }
  binding(capability) {
    const record = this.#bindings.get(capability);
    if (!record) throw new Error('Unregistered capability');
    return record.controlled ? { CRM_QA_STOP_FILE: record.file, CRM_QA_CONTROL_RESOURCE: record.resource,
      CRM_QA_CONTROL_HASH: record.controlHash, ...(record.checkoutRoot ? { CRM_QA_CHECKOUT_ROOT: record.checkoutRoot } : {}) } : {};
  }
  owns(capability) { return this.#bindings.has(capability); }
  async prime(capability, variant) {
    const record = this.#bindings.get(capability);
    if (!record || record.phase !== 'PREPARED' || record.preparing || record.disposing || record.disposed || !record.fd || !['stop', 'partial', 'wrong'].includes(variant)) throw new Error('Invalid prepared control test');
    const [, , run, resource, nonce] = record.header.trim().split(' ');
    const frame = `CRMCTRL1 STOP_RESOURCE ${run} ${resource} ${variant === 'wrong' ? 'wrong-binding' : nonce}${variant === 'partial' ? '' : '\n'}`;
    record.ioPending++;
    const request = record.io.then(async () => { await writeAll(record.fd, Buffer.from(frame), record.position);
      if (variant === 'stop') record.stopSent = true; }); // A queued request is consumed before bootstrap.
    record.io = request.then(() => { record.ioPending--; }, () => { record.ioPending--; record.failed = true; record.ioFailed = true; record.phase = 'UNCONFIRMED'; });
    await request;
    // Partial data is overwritten, not interpreted as a STOP, by a later complete request.
  }
  async launch(capability, create, install = () => {}) {
    const record = this.#bindings.get(capability);
    if (!record || record.phase !== 'PREPARED' || record.preparing || record.launching || record.creatorInvoked
        || record.disposing || record.disposed || record.ioPending || record.controlled && !record.fd) throw new Error('Invalid launch capability');
    record.launching = true;
    try {
      requireProcessEffectsActive(this.paused());
      const binding = this.binding(capability);
      if (record.disposing || record.disposed || record.ioPending) throw new Error('Invalid launch capability');
      record.phase = 'SPAWNING'; record.creatorInvoked = true; // UNKNOWN immediately BEFORE invoking the creator.
      record.child = create(binding); // FIRST statement on return retains the original, never metadata/PID discovery.
      const child = record.child; let resolveDone, rejectDone, observerFailure;
      record.done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
      record.done.catch(() => {}); // Observed even if reader/hook installation fails.
      const notify = () => { if (record.exited && record.streamClosed) {
        record.phase = record.failed ? 'FAILED' : 'CLOSED'; resolveDone({ code: record.code, signal: record.signal });
      } };
      const observe = (event, callback, once = true) => {
        try { child[once ? 'once' : 'on'](event, callback); }
        catch (error) { observerFailure ??= error; record.failed = true; rejectDone(error); }
      };
      observe('error', () => { record.failed = true; record.phase = 'FAILED'; rejectDone(new Error('Direct root startup failed')); }, false);
      observe('exit', (code, signal) => { if (!record.exited) { record.exited = true; record.code = code; record.signal = signal; } notify(); });
      observe('close', () => { record.streamClosed = true; notify(); }); // close NEVER manufactures exit.
      observe('spawn', () => { if (!record.stopSent && !record.exited && !record.streamClosed && !record.failed) record.phase = 'RUNNING'; });
      if (observerFailure) throw observerFailure;
      install(child, line => this.acknowledge(capability, line));
      return { child, capability, done: record.done };
    } catch (error) {
      record.failed = true; record.phase = 'UNCONFIRMED';
      const secondary = failure => { record.cleanupFailure ??= failure;
        if (failure !== error) try { error.cleanupFailure ??= failure; } catch { /* Preserve even primitive/frozen primaries. */ } };
      // Start cooperative cleanup, observe rejection, but never wait for uncertain IO before returning the primary.
      if (record.child && !record.exited && !record.streamClosed && record.controlled) {
        try { void Promise.resolve(this.stop(capability)).catch(secondary); } catch (failure) { secondary(failure); }
      }
      if (!record.creatorInvoked) { // A genuine pre-creator hold may release only the preparation prefix.
        record.launching = false;
        try { void Promise.resolve(this.dispose(capability)).catch(secondary); } catch (failure) { secondary(failure); }
      }
      throw error;
    } finally { record.launching = false; }
  }
  acknowledge(capability, line) {
    const record = this.#bindings.get(capability);
    if (!record || !record.child || !record.controlled || record.streamClosed) return false;
    const match = line.match(/^CRM_QA_CONTROL run=([a-zA-Z0-9-]+) resource=([a-zA-Z0-9-]+) controlHash=([a-f0-9]{64}) receiver=(\d+) phase=(BOUND|CLOSED)$/);
    if (!match || match[1] !== this.runId || match[2] !== record.resource || match[3] !== record.controlHash) return false;
    if (match[5] === 'BOUND') { record.bound.add(match[4]); if (!record.stopSent) record.phase = 'BOUND'; }
    else { if (!record.bound.has(match[4])) { record.failed = true; return false; } record.closed.add(match[4]); }
    return true;
  }
  async stop(capability) {
    if (this.paused()) return { accepted: false, reason: 'HOLD' };
    const record = this.#bindings.get(capability);
    if (!record || !record.child || record.exited || record.streamClosed || record.disposing || record.disposed || !record.controlled || !record.fd || record.ioFailed) return { accepted: false, reason: 'UNREGISTERED_OR_EXITED' };
    record.ioPending++;
    const request = record.io.then(async () => {
      if (record.exited || record.streamClosed || !record.fd || record.ioFailed) return { accepted: false, reason: 'EXITED_OR_DISPOSED' };
      if (record.stopSent) return { accepted: true, reason: 'ALREADY_REQUESTED' };
      const current = await record.fd.stat({ bigint: true });
      if (current.dev !== record.origin.dev || current.ino !== record.origin.ino) throw new Error('Control FD identity changed');
      if (record.exited || record.streamClosed) return { accepted: false, reason: 'EXITED' };
      const [, , run, resource, nonce] = record.header.trim().split(' ');
      const frame = Buffer.from(`CRMCTRL1 STOP_RESOURCE ${run} ${resource} ${nonce}\n`);
      await writeAll(record.fd, frame, record.position);
      record.position += frame.length; record.stopSent = true; record.phase = 'STOP_REQUESTED';
      return { accepted: true, reason: 'OWNED_FD_REQUEST_COMPLETE' };
    });
    record.io = request.then(() => { record.ioPending--; }, () => { record.ioPending--; record.failed = true; record.ioFailed = true; record.phase = 'UNCONFIRMED'; });
    return request;
  }
  async dispose(capability) {
    const record = this.#bindings.get(capability); if (!record) return;
    if (record.closePromise) return record.closePromise;
    const eligible = () => !record.preparing && !record.launching && (!record.creatorInvoked || !!record.child && record.exited && record.streamClosed);
    if (!eligible()) throw new Error('DIRECT_RESOURCE_LIFETIME_PENDING'); // Prompt denial; no cached rejection prevents a later genuine terminal.
    record.disposing = true; // Synchronous exclusion of future launch/STOP before waiting for admitted IO.
    record.closePromise = (async () => {
      await record.io;
      if (!eligible()) throw new Error('DIRECT_RESOURCE_LIFETIME_PENDING');
      const fd = record.fd;
      if (fd) await fd.close(); // One invocation only; a rejection keeps the original reference and promise.
      record.fd = null; record.disposed = true;
    })().catch(error => { record.failed = true; record.phase = 'UNCONFIRMED'; throw error; });
    return record.closePromise;
  }
  capabilities() { return [...this.#records].map(record => record.capability); }
  summary() {
    const resources = [...this.#records].map(record => ({ resourceId: record.resource, phase: record.phase,
      controlHash: record.controlHash ?? null, exited: record.exited, streamClosed: record.streamClosed,
      pid: record.child?.pid ?? null,
      exitCode: record.code ?? null, signal: record.signal ?? null,
      disposed: record.disposed,
      bindings: record.bound.size, closures: record.closed.size, failed: record.failed,
      verified: !!record.child && record.exited && record.streamClosed && !record.failed
        && (!record.controlled || record.bound.size > 0 && record.bound.size === record.closed.size) }));
    return { registeredResourcesClosed: resources.every(record => record.verified), resources, diagnosticScope: 'registered-direct-resources-only' };
  }
}
export async function openControlReceiver(file, run, resource, controlHash, guard) {
  await guard(file);
  const fd = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const text = await readControl(fd), end = text.indexOf('\n');
    if (end < 0) throw new Error('Incomplete INIT');
    const header = text.slice(0, end + 1), parts = header.trim().split(' ');
    if (parts.length !== 5 || header !== controlHeader(run, resource, parts[4]) || digest(header) !== controlHash) throw new Error('Unbound control receiver');
    controlStopped(text, header);
    return { controlHash, stopped: async () => controlStopped(await readControl(fd), header), bootstrapAllowed: async () => (await readControl(fd)) === header, close: () => fd.close() };
  } catch (error) { await fd.close(); throw error; }
}
export function guardedProcessLaunch(paused, effect) { requireProcessEffectsActive(paused); return effect(); }
