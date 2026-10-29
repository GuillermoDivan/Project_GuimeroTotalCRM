// Import-safe, source-fixed PUBLIC adapter. No runtime selector or application activation on import.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { types } from 'node:util';
import { DirectResources, openControlReceiver } from './qa-process-effects.mjs';
import { privateMessages, privacyPublicBootstrap, privacyPublicEndWithInvalid, privacySetupJvmBinding } from './qa-business-browser-child.mjs';
import { OriginalOutputCapture, owned, root, shaFile } from './qa-runtime.mjs';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';

const entry = fileURLToPath(new URL('./qa-privacy-browser-public-entry.mjs', import.meta.url));
const receiptFile = path.join(root, 'reports', 'tool-cache', 'frontend-receipt.json');
const prefix = 'CRM_QA_PRIVACY_PUBLIC_END ';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const rejected = () => new Error('PRIVACY_PUBLIC_CHILD_REJECTED');
const need = value => { if (!value) throw rejected(); };
function exact(value, keys) {
  need(value && typeof value === 'object' && !types.isProxy(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
  const names = Reflect.ownKeys(value); need(names.length === keys.length && names.every(key => keys.includes(key)));
  const result = Object.create(null);
  for (const key of keys) { const field = Object.getOwnPropertyDescriptor(value, key); need(field && 'value' in field); result[key] = field.value; }
  return result;
}
const native = Object.freeze({ spawn, owned, shaFile, actorUUID: randomUUID, receiver: openControlReceiver,
  epoch: () => Date.now(), now: () => performance.now(), schedule: setTimeout, cancel: clearTimeout });
export function startPrivacyBrowserPublicChild(options) { return start(options, native); }
/** Explicit private Node-test refs only. Never selected from options, IPC, environment or CLI. */
export function __startPrivacyBrowserPublicChild(options, dependencies) { return start(options, exact(dependencies, Object.keys(native))); }
function start(options, dep) {
  const cfg = exact(options, ['controller', 'directory', 'env', 'run', 'operation', 'jvmCapability', 'deadlineEpoch']);
  const controller = cfg.controller, methods = DirectResources.prototype;
  need(!types.isProxy(controller) && controller instanceof DirectResources && controller.runId === cfg.run
    && typeof cfg.run === 'string' && /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cfg.run)
    && uuid(cfg.operation) && cfg.directory === path.join(root, 'reports', 'privacy-browser', cfg.run)
    && Object.values(dep).every(value => typeof value === 'function'));
  // Capture the parent end ONCE, synchronously, before any await/file/process effect.
  const epoch = dep.epoch(), started = dep.now(), remaining = cfg.deadlineEpoch - epoch;
  need(Number.isSafeInteger(cfg.deadlineEpoch) && Number.isFinite(started) && Number.isFinite(epoch) && remaining > 0 && remaining <= 600000);
  const deadline = started + remaining;
  const jvmBinding = privacySetupJvmBinding(controller, cfg.jvmCapability, 'PREPARED');
  const jvmResource = jvmBinding.CRM_QA_CONTROL_RESOURCE, capture = new OriginalOutputCapture(8388608);
  // Closed env allowlist, snapshotted before effects; caller data cannot select entry/script/profile/deadline.
  need(cfg.env && typeof cfg.env === 'object' && !types.isProxy(cfg.env));
  const env = Object.create(null);
  for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'LANG']) {
    const field = Object.getOwnPropertyDescriptor(cfg.env, key);
    if (field) { need('value' in field && typeof field.value === 'string'); env[key] = field.value; }
  }
  env.CRM_QA_RUN_ID = cfg.run; env.CRM_QA_BUSINESS_OPERATION = cfg.operation;
  let code = 'OK', stopping = false, peerSent = false, peerPending = false, attempted = false, preparing = false;
  let capability, nodeBinding, child, launched, wire, bootstrap, terminal;
  const observerSlot = () => ({ invoked: false, returned: false, ref: null, closer: null, closeWork: null, closed: false, closeFailed: false });
  const jvmObserver = observerSlot(), nodeObserver = observerSlot(), observerSlots = [jvmObserver, nodeObserver];
  let stdoutEof = false, stderrEof = false, exited = false, closed = false, exitCode = null, exitSignal = null;
  let boundSeen = false, closedSeen = false, buffer = '', timer, closeWork, disposeWork, observed, disposed = false, lastNow = started;
  let resolvePhysical, signalStop;
  const physical = new Promise(resolve => { resolvePhysical = resolve; });
  const stopSignal = new Promise(resolve => { signalStop = resolve; });
  const unknown = new Promise(() => {});
  const fail = value => { if (code === 'OK') code = value; };
  const observerCreationUnknown = () => observerSlots.some(slot => slot.invoked && (!slot.returned || !slot.ref || typeof slot.closer !== 'function'));
  const creationUnknown = () => preparing || attempted && !child || observerCreationUnknown();
  const requestObserverClose = slot => {
    if (!slot.ref || typeof slot.closer !== 'function') return;
    if (!slot.closeWork) {
      slot.closeWork = Promise.resolve().then(() => Reflect.apply(slot.closer, slot.ref, [])).then(() => { slot.closed = true; }, () => {
        slot.closeFailed = true; fail('OBSERVER_CLOSE'); throw rejected();
      });
      void slot.closeWork.catch(() => {}); // Keep the same rejected/pending closer; no retry and no raw error export.
    }
    return slot.closeWork;
  };
  const requestObserverCloses = () => { for (const slot of observerSlots) requestObserverClose(slot); };
  const openObserver = async (slot, binding) => {
    slot.invoked = true; // UNKNOWN before the factory can create a reader FD, even if it never returns.
    slot.ref = await dep.receiver(binding.CRM_QA_STOP_FILE, cfg.run, binding.CRM_QA_CONTROL_RESOURCE, binding.CRM_QA_CONTROL_HASH, dep.owned);
    slot.returned = true; slot.closer = slot.ref?.close; // Retain original reference and closer before another await/gate.
    need(typeof slot.closer === 'function');
    if (stopping) requestObserverClose(slot); // A late returned sibling is still closed independently of unknown factories.
  };
  const bindingRow = () => capability ? methods.summary.call(controller).resources.find(row => row.resourceId === nodeBinding.CRM_QA_CONTROL_RESOURCE) : null;
  const active = () => {
    const now = dep.now();
    if (!Number.isFinite(now) || now < lastNow || now >= deadline) { fail('DEADLINE'); return false; }
    lastNow = now;
    return !stopping && code === 'OK';
  };
  const currentJvm = phase => {
    const binding = privacySetupJvmBinding(controller, cfg.jvmCapability, phase);
    need(['CRM_QA_STOP_FILE', 'CRM_QA_CONTROL_RESOURCE', 'CRM_QA_CONTROL_HASH'].every(key => binding[key] === jvmBinding[key]));
  };
  const checkpoint = async (phase = 'PREPARED') => {
    need(active()); currentJvm(phase);
    for (const slot of observerSlots) if (slot.returned) {
      const observer = slot.ref;
      const allowed = await observer.bootstrapAllowed(); need(active()); currentJvm(phase); need(allowed === true);
      const stopped = await observer.stopped(); need(active()); currentJvm(phase); need(stopped === false);
    }
  };
  const snapshotReceipt = async () => {
    await checkpoint(); const file = await dep.owned(receiptFile); await checkpoint();
    const hash = await dep.shaFile(file); await checkpoint();
    need(typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)); return hash;
  };
  const observeWait = work => Promise.race([work, stopSignal.then(() => { throw rejected(); })]);
  const notify = () => { if (exited && closed && stdoutEof && stderrEof) resolvePhysical(); };
  const listen = (target, event, action, once = false) => {
    try { need(target && typeof target.on === 'function'); target[once ? 'once' : 'on'](event, action); }
    catch { fail('OBSERVER'); } // Never throw through DirectResources.install and trigger an early FD disposal.
  };
  const install = (original, acknowledge) => {
    child = original; // Exact returned reference, before any observers/await.
    try { wire = privateMessages(child); } catch { fail('IPC'); }
    listen(child, 'error', () => { fail('PROCESS'); void close().catch(() => {}); });
    listen(child, 'exit', (value, signal) => {
      exited = true; exitCode = value; exitSignal = signal;
      if (value !== 0 || signal !== null) fail('EXIT'); notify();
    }, true);
    listen(child, 'close', (value, signal) => {
      closed = true; if (!exited || value !== exitCode || signal !== exitSignal) fail('TERMINALS'); notify();
    }, true);
    for (const channel of ['stdout', 'stderr']) {
      const stream = child[channel];
      listen(stream, 'error', () => { fail('OUTPUT'); void close().catch(() => {}); });
      listen(stream, 'close', () => { if (!(channel === 'stdout' ? stdoutEof : stderrEof)) fail('EOF'); }, true);
      listen(stream, 'end', () => {
        if (channel === 'stdout') stdoutEof = true; else stderrEof = true;
        try { need(capture.end(channel) === ''); } catch { fail('OUTPUT'); } notify();
      }, true);
      listen(stream, 'data', bytes => {
        try {
          const text = capture.write(channel, bytes); // Fatal streaming UTF8 + shared raw-byte quota BEFORE parsing.
          if (channel === 'stderr') { need(bytes.length === 0); return; }
          buffer += text; need(buffer.length <= 16384);
          for (let end; (end = buffer.indexOf('\n')) >= 0;) {
            const line = buffer.slice(0, end).replace(/\r$/, ''); buffer = buffer.slice(end + 1);
            if (line.startsWith('CRM_QA_CONTROL ')) {
              const match = line.match(/^CRM_QA_CONTROL run=([a-zA-Z0-9-]+) resource=([a-zA-Z0-9-]+) controlHash=([a-f0-9]{64}) receiver=([1-9][0-9]*) phase=(BOUND|CLOSED)$/);
              need(match && match[1] === cfg.run && match[2] === nodeBinding.CRM_QA_CONTROL_RESOURCE
                && match[3] === nodeBinding.CRM_QA_CONTROL_HASH && Number.isSafeInteger(child.pid) && +match[4] === child.pid);
              need(match[5] === 'BOUND' ? !boundSeen && !closedSeen : boundSeen && !closedSeen);
              need(acknowledge(line) === true);
              if (match[5] === 'BOUND') boundSeen = true; else closedSeen = true;
            } else {
              need(boundSeen && closedSeen && line.startsWith(prefix) && !terminal);
              terminal = privacyPublicEndWithInvalid(JSON.parse(line.slice(prefix.length)));
            }
          }
        } catch { fail('SOURCE'); void close().catch(() => {}); }
      });
    }
  };
  const requestStop = async () => { if (capability && child) {
    try { await methods.stop.call(controller, capability); } catch { fail('STOP'); }
  } };
  const ready = Promise.resolve().then(async () => {
    try {
      await checkpoint(); await dep.owned(cfg.directory); await checkpoint();
      await openObserver(jvmObserver, jvmBinding);
      await checkpoint();
      const receiptSha256 = await snapshotReceipt(); await checkpoint();
      const actorId = dep.actorUUID(); need(uuid(actorId));
      await checkpoint();
      preparing = true;
      capability = await methods.prepare.call(controller, path.join(cfg.directory, 'privacy-public-node-control.ctl')); preparing = false;
      nodeBinding = methods.binding.call(controller, capability); need(nodeBinding.CRM_QA_CONTROL_RESOURCE !== jvmResource);
      await checkpoint();
      await openObserver(nodeObserver, nodeBinding);
      await checkpoint();
      // Recheck only the small fixed receipt, not the SDK installation. Entry validates the same hash itself.
      need(await snapshotReceipt() === receiptSha256); await checkpoint();
      need(bindingRow()?.phase === 'PREPARED' && !bindingRow().disposed && !bindingRow().failed);
      const launchWork = methods.launch.call(controller, capability, binding => {
        attempted = true; // FIRST instruction: shared creatorInvoked already crossed its private boundary, even if our gate denies spawn.
        need(active()); currentJvm('PREPARED');
        child = dep.spawn(process.execPath, [entry], { cwd: root, env: { ...env, ...binding }, windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe', 'ipc'], serialization: 'json' });
        return child;
      }, install);
      launched = await launchWork; void launched.done.catch(() => { fail('PROCESS'); void close().catch(() => {}); });
      await checkpoint(); need(wire && child === launched.child);
      await observeWait(wire.send({ schema: 1, run: cfg.run, operation: cfg.operation, nodeResource: nodeBinding.CRM_QA_CONTROL_RESOURCE,
        jvmResource, caseId: 'AUTH_MAIL', stage: 'PUBLIC_AUTH_MAIL', deadlineEpoch: cfg.deadlineEpoch, receiptSha256, actorId }));
      await checkpoint();
      const value = await observeWait(wire.next(Math.max(1, Math.floor(deadline - dep.now()))));
      await checkpoint();
      bootstrap = privacyPublicBootstrap(value, { run: cfg.run, operation: cfg.operation, nodeResource: nodeBinding.CRM_QA_CONTROL_RESOURCE,
        jvmResource, deadlineEpoch: cfg.deadlineEpoch });
      need(boundSeen && !closedSeen && bindingRow()?.phase === 'BOUND' && wire.healthy() === true); return bootstrap;
    } catch { fail('PREPARATION'); throw rejected(); }
  });
  void ready.catch(() => { void close().catch(() => {}); });
  const done = ready.catch(() => null).then(async () => {
    if (creationUnknown()) await unknown;
    if (child) await physical; // A rejected launch.done/close-only event is NOT an exit+close+EOF barrier.
    if (code === 'OK') active(); // Terminal callbacks cannot outrun a delayed deadline timer into acceptance.
    let safe = false;
    try { safe = !!bootstrap && capture.verified() && knownSecretVariants(bootstrap.nonce).every(value =>
      !capture.text('stdout').includes(value) && !capture.text('stderr').includes(value)); } catch { fail('SOURCE'); }
    const row = bindingRow();
    const transportVerified = code === 'OK' && safe && !buffer && wire?.healthy() === true && peerSent && boundSeen && closedSeen
      && exited && closed && exitCode === 0 && exitSignal === null && row?.verified === true && !row.disposed;
    dep.cancel(timer);
    observed = Object.freeze({ passed: false, controlPassed: false, privacyVerified: false, transportVerified: !!transportVerified,
      publicSequenceObserved: !!(transportVerified && terminal?.publicSequenceObserved === true),
      exit: child ? Object.freeze({ code: Number.isInteger(exitCode) && exitCode >= 0 && exitCode <= 255 ? exitCode : null,
        signal: exitSignal === null ? null : 'SIGNAL' }) : null, summary: terminal ?? null });
    return observed;
  });
  void done.catch(() => {});
  const handoffPeer = async (value, jvmCapability) => {
    try {
      await ready; need(active() && !peerSent && !peerPending && jvmCapability === cfg.jvmCapability);
      peerPending = true;
      const peer = exact(value, ['run', 'operation', 'resource', 'port', 'session']);
      await checkpoint('BOUND');
      need(peer.run === cfg.run && peer.operation === cfg.operation && peer.resource === jvmResource && uuid(peer.session)
        && Number.isInteger(peer.port) && peer.port >= 1024 && peer.port <= 65535 && ![8080, 4200].includes(peer.port)
        && boundSeen && !closedSeen && bindingRow()?.phase === 'BOUND' && wire.healthy() === true);
      need(active()); currentJvm('BOUND');
      await observeWait(wire.send({ schema: 1, run: cfg.run, operation: cfg.operation, nodeResource: bootstrap.nodeResource,
        jvmResource, caseId: 'AUTH_MAIL', stage: 'PUBLIC_AUTH_MAIL', port: peer.port, session: peer.session }));
      await checkpoint('BOUND'); peerSent = true;
    } catch { fail('PEER'); void close().catch(() => {}); throw rejected(); }
  };
  function close() {
    if (observed) return Promise.resolve(observed);
    if (closeWork) return closeWork;
    stopping = true; fail('STOPPED'); signalStop();
    const stoppingRoot = requestStop(); requestObserverCloses(); // Initiate independent known siblings BEFORE joining any uncertain operation.
    return closeWork ??= (async () => {
      await ready.catch(() => {}); requestObserverCloses();
      await Promise.all([stoppingRoot, requestStop()]); return done;
    })();
  }
  const dispose = () => disposeWork ??= (async () => {
    await done;
    if (creationUnknown()) await unknown;
    const row = bindingRow();
    // Failed control/transport verification is not a live root. Keep every original physical barrier;
    // the genuine shared owner still decides whether this exact capability/FD can be disposed.
    if (capability) need(row && (!attempted || exited && closed && stdoutEof && stderrEof));
    // Known sibling observer closers are initiated together; neither disposes the parent's JVM capability.
    requestObserverCloses(); await Promise.all(observerSlots.map(slot => slot.closeWork));
    if (capability) await methods.dispose.call(controller, capability);
    disposed = true;
  })().catch(() => { fail('DISPOSE'); throw rejected(); });
  const observerSummary = slot => Object.freeze({ invoked: slot.invoked, returned: slot.returned, closeStarted: !!slot.closeWork,
    closed: slot.closed, closeFailed: slot.closeFailed });
  const summary = () => Object.freeze({ schema: 1, scope: 'OWNED_PUBLIC_AUTH_MAIL_PARTIAL', stage: 'PUBLIC_AUTH_MAIL', code,
    passed: false, controlPassed: false, privacyVerified: false, attempted, childObserved: !!child, creationUnknown: !!creationUnknown(),
    peerSent, stopping, exited, closed, stdoutEof, stderrEof, boundObserved: boundSeen, fdClosedObserved: closedSeen,
    terminalObserved: !!terminal, outputBytes: capture.bytes, disposed,
    observers: Object.freeze({ jvm: observerSummary(jvmObserver), node: observerSummary(nodeObserver) }) });
  // Only a local monotonic remaining interval; never Date.now()+600000 at launch/handoff.
  try { timer = dep.schedule(() => { fail('DEADLINE'); void close().catch(() => {}); }, Math.max(1, Math.ceil(deadline - dep.now()))); }
  catch { fail('SCHEDULER'); stopping = true; signalStop(); }
  const cap = {};
  Object.defineProperties(cap, { ready: { value: ready }, done: { value: done }, bootstrap: { value: () => {
    need(bootstrap && !stopping && code === 'OK'); return bootstrap;
  } }, handoffPeer: { value: handoffPeer }, close: { value: close }, dispose: { value: dispose }, summary: { value: summary } });
  return Object.freeze(cap);
}
