// Import-safe register-known client only. No worker entry, socket, launch, application or resource authority.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

const kinds = Object.freeze(['email', 'password', 'body', 'access', 'refresh', 'verification']);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const run = /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const intrinsic = Object.freeze(Object.fromEntries(['secretSummary', 'captureSummary', 'registerSecret', 'sealSecrets']
  .map(key => [key, PrivacyBrowserCapture.prototype[key]])));
function data(value, keys) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error();
  const names = Reflect.ownKeys(value); if (names.length !== keys.length || names.some(key => !keys.includes(key))) throw new Error();
  const copy = Object.create(null);
  for (const key of keys) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw new Error(); copy[key] = field.value; }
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
    binding = data(cfg.binding, ['run', 'resource', 'operation', 'session', 'nonce']);
    if (typeof binding.run !== 'string' || binding.run.length !== 54 || !run.test(binding.run)
      || ['resource','operation','session'].some(key => typeof binding[key] !== 'string' || binding[key].length !== 36 || !uuid.test(binding[key]))
      || typeof binding.nonce !== 'string' || binding.nonce.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(binding.nonce)) throw new Error();
    Object.freeze(binding); healthy();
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
