// Import-safe register-known client and own loopback channel; no worker entry/application/launch.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import net from 'node:net';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { privateFrames } from './qa-business-browser-child.mjs';

const kinds = Object.freeze(['email', 'password', 'body', 'access', 'refresh', 'verification']);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const run = /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const intrinsic = Object.freeze(Object.fromEntries(['secretSummary', 'captureSummary', 'registerSecret', 'sealSecrets']
  .map(key => [key, PrivacyBrowserCapture.prototype[key]])));
function data(value, keys, required = keys) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error();
  const names = Reflect.ownKeys(value); if (names.some(key => !keys.includes(key)) || required.some(key => !names.includes(key))) throw new Error();
  const copy = Object.create(null);
  for (const key of names) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw new Error(); copy[key] = field.value; }
  return copy;
}
// Exact JSON UTF8 cost without stringify/copy of a potentially >4KiB escaped value. All inputs are validated primitives.
function stringBytes(value) {
  let bytes = 2;
  for (const char of value) { const cp = char.codePointAt(0);
    bytes += cp === 34 || cp === 92 ? 2 : cp < 32 ? [8,9,10,12,13].includes(cp) ? 2 : 6 : cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
  }
  return bytes;
}
const invalid = code => new Error(code); // Fixed codes only; no native message, payload, stack/cause forwarding.
function projectBinding(value) {
  const binding = data(value, ['run', 'resource', 'operation', 'session', 'nonce']);
  if (typeof binding.run !== 'string' || binding.run.length !== 54 || !run.test(binding.run)
    || ['resource','operation','session'].some(key => typeof binding[key] !== 'string' || binding[key].length !== 36 || !uuid.test(binding[key]))
    || typeof binding.nonce !== 'string' || binding.nonce.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(binding.nonce)) throw new Error();
  return Object.freeze(binding);
}

/** Private refs compatible with privateFrames(ownedSocket); binding/ACK data never mint socket/control ownership. */
export function createPrivacyBrowserRemember(options) {
  let wire, transport, capture, binding, flow, failed = false, closed = false, inFlight = false, sequence = 0, phase = 'INPUTS';
  const counts = Object.fromEntries(kinds.map(kind => [kind.toUpperCase(), 0]));
  const reject = () => { failed = true; throw invalid('PRIVACY_BROWSER_REMEMBER_INVALID'); };
  const need = condition => { if (!condition) reject(); };
  const captureState = () => {
    // These intrinsics internally call secretSummary: reject its shadowing rather than invoke a getter/override.
    need(capture && !types.isProxy(capture) && Object.getPrototypeOf(capture) === PrivacyBrowserCapture.prototype
      && !Object.hasOwn(capture, 'secretSummary')
      && Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype, 'secretSummary')?.value === intrinsic.secretSummary);
    const secrets = intrinsic.secretSummary.call(capture), source = intrinsic.captureSummary.call(capture); // Private fields enforce brand.
    need(secrets.code === 'OK' && source.code === 'OK' && secrets.sealed === closed);
    return { secrets, source };
  };
  const healthy = () => { need(!failed); const state = captureState(); need(transport.healthy.call(wire) === true); return state; };
  const snapshot = () => Object.freeze({ ...counts });
  const status = () => {
    let complete = false;
    try { const { source, secrets } = inFlight ? captureState() : healthy(); complete = closed && !inFlight && source.sourceComplete && secrets.complete; } catch { failed = true; }
    return Object.freeze({ schema: 1, flow, phase, code: failed ? 'INVALID' : 'OK', state: failed ? 'INVALID' : closed ? 'SEALED' : inFlight ? 'PENDING' : 'OPEN',
      seq: sequence, inFlight, closed, sealed: closed, complete: !failed && complete, counts: snapshot() });
  };
  try {
    const cfg = data(options, ['wire', 'capture', 'binding', 'flow']); ({ wire, capture, flow } = cfg);
    transport = data(wire, ['send', 'next', 'healthy']);
    if (Object.values(transport).some(method => typeof method !== 'function') || !['AUTH_MAIL', 'SESSION', 'CONTACT_LIMIT'].includes(flow)) throw new Error();
    binding = projectBinding(cfg.binding); healthy();
  } catch { throw invalid('PRIVACY_BROWSER_REMEMBER_ADMISSION'); }

  const remember = async (kind, value) => {
    let admitted = false;
    try {
      need(!closed && !inFlight && sequence < 256); healthy();
      need(typeof kind === 'string' && kinds.includes(kind) && typeof value === 'string' && value.length >= 8 && value.length <= 4096
        && value.isWellFormed() && Buffer.byteLength(value, 'utf8') <= 4096);
      const javaKind = kind.toUpperCase(), next = sequence + 1;
      const frame = Object.freeze(Object.assign(Object.create(null), binding, { op: 'register-known', caseId: flow, phase, seq: next, kind: javaKind, value }));
      const fields = Object.keys(frame);
      need(2 + fields.length - 1 + fields.reduce((sum, key) => sum + stringBytes(key) + 1
        + (typeof frame[key] === 'string' ? stringBytes(frame[key]) : String(frame[key]).length), 0) <= 4096);
      inFlight = admitted = true;
      need(intrinsic.registerSecret.call(capture, kind, value).code === 'OK');
      await transport.send.call(wire, frame); need(!failed && !closed); // A partial reply may legitimately be buffered until next resolves.
      const ack = data(await transport.next.call(wire, 5000), ['schema', 'ok', 'seq', 'kind', 'counts']);
      healthy(); need(!closed && ack.schema === 1 && ack.ok === true && ack.seq === next && ack.kind === javaKind);
      const received = data(ack.counts, Object.keys(counts));
      need(Object.keys(counts).every(key => Number.isInteger(received[key]) && received[key] >= 0 && received[key] <= 256
        && received[key] === counts[key] + (key === javaKind ? 1 : 0)));
      counts[javaKind]++; sequence = next;
      return Object.freeze({ schema: 1, ok: true, seq: sequence, kind: javaKind, counts: snapshot() });
    } catch { reject(); } finally { if (admitted) inFlight = false; }
  };
  const expectTokens = () => { try { need(!closed && !inFlight && phase === 'INPUTS'); healthy(); phase = 'TOKENS'; } catch { reject(); } };
  const seal = () => {
    try {
      need(!closed && !inFlight && Object.values(counts).every(count => count > 0));
      const { source } = healthy(); need(source.sourceComplete && source.state === 'FROZEN' && source.pending === 0);
      need(intrinsic.sealSecrets.call(capture).complete === true); closed = true; return status();
    } catch { reject(); }
  };
  const capability = {};
  Object.defineProperties(capability, { remember: { value: remember }, expectTokens: { value: expectTokens }, seal: { value: seal }, status: { value: status } });
  return Object.freeze(capability); // JSON {}, no retained value catalogue, no forced resource closure.
}

/** One socket by original ref. TCP connect/terminal ACK are not authentication, Java ownership or application PASS. */
export function openPrivacyBrowserChannel(options, dependencies = {}) {
  let cfg, binding, createConnection;
  try {
    cfg = data(options, ['binding','flow','port','admitPeer','afterBrowserClosed','observationMs'], ['binding','flow','port','admitPeer','afterBrowserClosed']);
    binding = projectBinding(cfg.binding);
    const dep = data(dependencies, ['createConnection'], []); createConnection = dep.createConnection ?? (options => net.createConnection(options));
    if (!['AUTH_MAIL','SESSION','CONTACT_LIMIT'].includes(cfg.flow) || typeof cfg.admitPeer !== 'function' || typeof cfg.afterBrowserClosed !== 'function'
      || !Number.isInteger(cfg.port) || cfg.port < 1024 || cfg.port > 65535 || [8080,4200].includes(cfg.port) || typeof createConnection !== 'function') throw new Error();
    cfg.observationMs ??= 5000;
    if (!Number.isInteger(cfg.observationMs) || cfg.observationMs < 1 || cfg.observationMs > 5000) throw new Error();
  } catch { throw invalid('PRIVACY_BROWSER_CHANNEL_ADMISSION'); }
  let socket, frames, attempted = false, connected = false, writeFinished = false, peerEnded = false, socketClosed = false, hadError = false;
  let code = 'OK', phase = 'CONNECTING', transaction = false, reading = false, terminalReading = false, terminalFrame = false, terminalAck = false;
  let finishWork, closeWork, finishDeadline, connectDeadline, resolveConnect, resolveClose;
  const connect = new Promise(resolve => { resolveConnect = resolve; }), physicalClose = new Promise(resolve => { resolveClose = resolve; });
  const fail = value => { if (code === 'OK') code = value; };
  const need = condition => { if (!condition) throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); };
  const source = () => frames?.sourceStatus() ?? null;
  const cleanSource = ended => { const s = source(); return !!s && !s.failed && s.queuedCount === 0 && s.bufferedBytes === 0 && !s.pendingRead && s.ended === ended; };
  const complete = () => code === 'OK' && terminalAck && connected && writeFinished && peerEnded && socketClosed && !hadError && cleanSource(true);
  const summary = () => Object.freeze({ schema: 1, scope: 'OWN_NODE_CHANNEL_ONLY', code, phase, attempted, socketObserved: !!socket,
    creationUnknown: attempted && !socket, connected, writeFinished, peerEnded, socketClosed, hadError, terminalAck,
    pending: attempted && !socketClosed, transactionPending: transaction || reading, complete: complete(), source: source() });
  const observe = async (work, deadline) => {
    let timer;
    try {
      const remaining = deadline - performance.now(); need(remaining > 0);
      const result = await Promise.race([Promise.resolve(work), new Promise((_, reject) => { timer = setTimeout(() => reject(invalid('PRIVACY_BROWSER_CHANNEL_TIMEOUT')), remaining); })]);
      need(performance.now() <= deadline); return result;
    } finally { clearTimeout(timer); }
  };
  const close = () => closeWork ??= (async () => {
    if (complete()) return;
    const deadline = finishDeadline ?? (phase === 'CONNECTING' ? connectDeadline : null) ?? performance.now() + cfg.observationMs;
    fail('CLOSED_EARLY'); phase = 'CLOSING';
    if (!socket) return; // attempted+unreturned remains UNKNOWN, never a fabricated close/EOF.
    try { if (!socket.writableEnded) socket.end(); } catch { fail('CLOSE'); }
    try { if (!socketClosed) socket.destroy(); } catch { fail('CLOSE'); } // Only the retained own Socket, never host/PID authority.
    try { if (!socketClosed) await observe(physicalClose, deadline); } catch { fail('CLOSE_TIMEOUT'); }
    phase = 'CLOSED_INCOMPLETE';
  })();
  const stopOnFailure = value => { fail(value); void close().catch(() => { fail('CLOSE'); }); };
  const listen = (event, callback) => { try { socket.on(event, callback); } catch { fail('OBSERVER'); } };
  const inspect = () => {
    try {
      const s = source(); need(s && !s.failed);
      if (phase === 'FINISHING' && transaction && !s.bufferedBytes
        && (s.queuedCount === 1 || terminalReading && !s.pendingRead && !s.queuedCount)) terminalFrame = true;
      need(s.queuedCount <= (transaction ? 1 : 0) && (transaction || s.bufferedBytes === 0));
    } catch { stopOnFailure('SOURCE'); }
  };
  const healthy = () => {
    const s = source();
    const ok = code === 'OK' && connected && !!s && !s.failed && s.queuedCount <= (transaction ? 1 : 0)
      && (!s.bufferedBytes || reading) && (!s.ended || terminalAck || phase === 'FINISHING' && terminalFrame)
      && (!socketClosed || terminalAck || phase === 'FINISHING' && terminalFrame);
    if (!ok && code === 'OK' && phase !== 'CONNECTING') stopOnFailure('SOURCE'); return ok;
  };
  const ready = Promise.resolve().then(async () => {
    const deadline = connectDeadline = performance.now() + cfg.observationMs;
    try {
      need(code === 'OK' && phase === 'CONNECTING');
      need(await observe(Promise.resolve().then(() => cfg.admitPeer()), deadline) === true); need(code === 'OK' && phase === 'CONNECTING');
      attempted = true;
      socket = createConnection(Object.freeze({ host: '127.0.0.1', port: cfg.port, allowHalfOpen: true })); // FIRST native return instruction retains the original.
      listen('error', () => { hadError = true; resolveConnect(); stopOnFailure('SOCKET_ERROR'); });
      listen('connect', () => { connected = true; resolveConnect(); });
      listen('finish', () => { writeFinished = true; });
      listen('end', () => { peerEnded = true; if (!terminalAck && !(phase === 'FINISHING' && terminalFrame)) stopOnFailure('UNEXPECTED_EOF'); });
      listen('close', error => { socketClosed = true; hadError ||= error === true; resolveConnect(); resolveClose();
        if (!terminalAck && !(phase === 'FINISHING' && terminalFrame)) fail('UNEXPECTED_CLOSE'); });
      try { frames = privateFrames(socket); } catch { fail('OBSERVER'); } // Partial framer prefix never escapes to rollback/detach.
      listen('data', inspect); // Registered AFTER framer: inspect its actual bounded queue/buffer, not another parser.
      need(code === 'OK'); await observe(connect, deadline); need(code === 'OK' && connected && !socketClosed);
      need(await observe(Promise.resolve().then(() => cfg.admitPeer()), deadline) === true);
      need(code === 'OK' && connected && !socketClosed && cleanSource(false)); phase = 'OPEN';
    } catch { fail(attempted && !socket ? 'CREATE_UNKNOWN' : 'ADMISSION_OR_CONNECT'); await close(); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
  });
  void ready.catch(() => {});
  const facade = Object.freeze({
    send: async frame => {
      try {
        need(phase === 'OPEN' && !transaction && healthy());
        const names = ['run','resource','operation','session','nonce'];
        const projected = data(frame, names.concat(['op','caseId','phase','seq','kind','value']), names);
        need(names.every(key => projected[key] === binding[key]));
        if (Object.keys(projected).length !== 5) {
          need(Object.keys(projected).length === 11 && projected.op === 'register-known' && projected.caseId === cfg.flow
            && ['INPUTS','TOKENS'].includes(projected.phase) && Number.isInteger(projected.seq) && projected.seq >= 1 && projected.seq <= 256
            && kinds.some(kind => kind.toUpperCase() === projected.kind) && typeof projected.value === 'string'
            && projected.value.length >= 8 && projected.value.length <= 4096 && projected.value.isWellFormed() && Buffer.byteLength(projected.value) <= 4096);
        }
        need(2 + Object.keys(projected).length - 1 + Object.entries(projected).reduce((sum, [key, value]) => sum + stringBytes(key) + 1
          + (typeof value === 'string' ? stringBytes(value) : String(value).length), 0) <= 4096);
        transaction = true; await frames.send(Object.freeze(projected)); need(code === 'OK');
      }
      catch { stopOnFailure('TRANSACTION'); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
    },
    next: async timeout => {
      try { need(phase === 'OPEN' && transaction && !reading && timeout === 5000); reading = true;
        const value = await frames.next(5000); transaction = false; reading = false; need(healthy()); return value;
      } catch { reading = false; stopOnFailure('TRANSACTION'); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
    }, healthy,
  });
  const finish = () => finishWork ??= (async () => {
    finishDeadline = performance.now() + cfg.observationMs;
    try {
      need(phase === 'OPEN' && !transaction && !reading && healthy()); phase = 'FINISHING';
      need(await observe(Promise.resolve().then(() => cfg.afterBrowserClosed()), finishDeadline) === true); need(code === 'OK' && cleanSource(false));
      transaction = true;
      await observe(frames.send(Object.freeze(Object.assign(Object.create(null), binding, { op: 'browser-closed', caseId: cfg.flow }))), finishDeadline);
      need(code === 'OK'); terminalReading = reading = true;
      const ack = data(await observe(frames.next(Math.max(1, Math.floor(finishDeadline - performance.now()))), finishDeadline), ['schema','ok','caseId','closed']);
      need(code === 'OK' && ack.schema === 1 && ack.ok === true && ack.caseId === cfg.flow && ack.closed === true
        && (!peerEnded || terminalFrame)); terminalAck = true; transaction = reading = terminalReading = false;
      const s = source(); need(s && !s.failed && !s.queuedCount && !s.bufferedBytes && !s.pendingRead);
      if (!socket.writableEnded) socket.end();
      if (!socketClosed) await observe(physicalClose, finishDeadline);
      need(complete()); phase = 'CLOSED';
    } catch { fail('FINISH'); transaction = reading = terminalReading = false; await close(); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
  })();
  const capability = {};
  Object.defineProperties(capability, { ready: { value: ready }, wire: { value: () => {
    try { need(phase === 'OPEN' && healthy()); return facade; } catch { stopOnFailure('TRANSACTION'); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
  } },
    finish: { value: finish }, close: { value: close }, summary: { value: summary } });
  return Object.freeze(capability); // JSON {}; ready is actual TCP connect only. No Java handler/fixture implemented here.
}
