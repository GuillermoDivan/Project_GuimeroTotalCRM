// CONTACT-only adapter over the existing wire/Remember/capture. Borrowed data/ACKs never mint Root authority.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { runPrivacyBrowserContactWithError } from './qa-privacy-browser-contact.mjs';

const code = 'PRIVACY_CONTACT_BRIDGE_REJECTED', need = value => { if (!value) throw new Error(code); };
const claims = new WeakSet(), captures = new WeakSet();
const sessions = new WeakMap(); // AUTH references only, never an OS/FD/fixture/Root capability.
const captureMethods = Object.freeze(Object.fromEntries(['secretSummary', 'captureSummary', 'registerSecret'].map(k => [k, PrivacyBrowserCapture.prototype[k]])));
const actions = ['inputs-complete', 'created-exact', 'admin-reads-unchanged', 'arm-search-failure', 'restore-and-assert-unchanged', 'user-denied-unchanged'];
const names = ['inputsComplete', 'createdExact', 'adminReadsUnchanged', 'armSearchFailure', 'restoreAndAssertUnchanged', 'userDeniedUnchanged'];
function exact(value, keys) {
  need(value && typeof value === 'object' && !types.isProxy(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
  const all = Reflect.ownKeys(value), copy = Object.create(null); need(all.length === keys.length && all.every(k => keys.includes(k)));
  for (const key of keys) { const d = Object.getOwnPropertyDescriptor(value, key); need(d && 'value' in d); copy[key] = d.value; } return Object.freeze(copy);
}
function origin(value) { need(typeof value === 'string' && value.length <= 64); const u = new URL(value), p = Number(u.port); need(u.origin === value && u.hostname === '127.0.0.1' && u.protocol === 'http:' && p >= 1024 && p <= 65535 && ![8080, 4200].includes(p)); return value; }
function binding(value) { const b = exact(value, ['run', 'resource', 'operation', 'session', 'nonce']); need(typeof b.run === 'string' && /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b.run)
  && ['resource', 'operation', 'session'].every(k => typeof b[k] === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b[k])) && typeof b.nonce === 'string' && /^[A-Za-z0-9_-]{43}$/.test(b.nonce)); return b; }
const bounded = value => { need(Buffer.byteLength(JSON.stringify(value), 'utf8') <= 4096); return value; };
const privateObject = values => { const result = {}; for (const [k, v] of Object.entries(values)) Object.defineProperty(result, k, { value: v }); return Object.freeze(result); };
function input(v, max, multiline = false) { need(typeof v === 'string' && v.isWellFormed() && v.trim() !== '' && v.length <= max && !v.includes('\0') && (multiline || !/[\r\n]/.test(v))); return v; }
function credentials(v) { const d = exact(v, ['email', 'password']); input(d.email, 50); input(d.password, 50); need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)); return d; }

/** Source AUTH before app build/browser SDK. No Capture/Remember is constructed or adopted from reply DATA. */
export function openPrivacyContactSession(options) { return authenticateContact(options, null); }
async function authenticateContact(options, reservation) {
  let proof;
  try {
    const cfg = exact(options, ['wire', 'binding', 'origin', 'active']), b = binding(cfg.binding), frontend = origin(cfg.origin), wire = exact(cfg.wire, ['send', 'next', 'healthy']);
    need(typeof cfg.active === 'function' && !types.isProxy(cfg.active) && Object.values(wire).every(v => typeof v === 'function' && !types.isProxy(v)) && !claims.has(cfg.wire)); claims.add(cfg.wire);
    proof = { cfg, b, frontend, wire, reservation, consumed: false, attached: false, failed: false, stopped: false, checking: false };
    const gate = () => { let admitted = false; try {
      need(!proof.failed && !proof.stopped && !proof.checking); proof.checking = admitted = true;
      const now = binding(cfg.binding), methods = exact(cfg.wire, ['send', 'next', 'healthy']); need(Object.keys(b).every(k => b[k] === now[k]) && Object.keys(wire).every(k => wire[k] === methods[k]));
      need(cfg.active() === true && wire.healthy.call(cfg.wire) === true && !proof.failed && !proof.stopped);
    } catch { proof.failed = true; throw new Error(code); } finally { if (admitted) proof.checking = false; } };
    proof.gate = gate; gate(); await wire.send.call(cfg.wire, bounded(b)); gate();
    const reply = exact(await wire.next.call(cfg.wire, 5000), ['schema', 'ok', 'caseId', 'source', 'contact', 'admin', 'user', 'verification', 'apiOrigin']); gate();
    need(reply.schema === 1 && reply.ok === true && reply.caseId === 'CONTACT' && reply.source === 'PUBLIC_ADMIN_USER');
    const contact = exact(reply.contact, ['name', 'email', 'company', 'subject', 'message']); for (const [key, max] of [['name', 50], ['email', 50], ['company', 50], ['subject', 150], ['message', 5000]]) input(contact[key], max, key === 'message');
    need(['name', 'company', 'subject', 'message'].every(k => contact[k] === contact[k].trim())); const admin = credentials(reply.admin), user = credentials(reply.user);
    need(new Set([contact.email, admin.email, user.email]).size === 3 && typeof reply.verification === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(reply.verification)); const apiOrigin = origin(reply.apiOrigin); need(apiOrigin !== frontend); bounded(reply);
    Object.assign(proof, { contact, admin, user, verification: reply.verification, apiOrigin });
    const session = privateObject({ apiOrigin(...args) { need(args.length === 0); gate(); return apiOrigin; }, stop(...args) { need(args.length === 0); proof.stopped = true; } }); sessions.set(session, proof); return session;
  } catch { if (proof) proof.failed = true; throw new Error(code); }
}
/** Consume the ORIGINAL AUTH once; attach only the later owner's SAME fresh genuine capture. */
export function claimPrivacyContactSession(options) {
  let proof;
  try {
    const cfg = exact(options, ['session', 'wire', 'binding', 'origin', 'active']); proof = sessions.get(cfg.session);
    need(proof && !proof.consumed && proof.cfg.wire === cfg.wire && proof.cfg.binding === cfg.binding && proof.frontend === cfg.origin && typeof cfg.active === 'function' && !types.isProxy(cfg.active));
    proof.consumed = true; let attempted = false;
    const gate = () => { proof.gate(); need(cfg.active() === true); proof.gate(); };
    return privateObject({ apiOrigin(...args) { need(args.length === 0); gate(); return proof.apiOrigin; }, stop(...args) { need(args.length === 0); proof.stopped = true; },
      async attachCapture(...args) { try {
        need(args.length === 1 && !attempted); attempted = true; const capture = args[0];
        if (proof.reservation) need(capture === proof.reservation.capture && captures.has(capture)); else { need(!captures.has(capture)); captures.add(capture); }
        gate(); const broker = await createContactBrokerFromAuth({ wire: cfg.wire, binding: cfg.binding, origin: cfg.origin, capture, active: cfg.active }, proof); gate(); proof.attached = true; return broker;
      } catch { proof.failed = true; throw new Error(code); } }
    });
  } catch { if (proof) proof.failed = true; throw new Error(code); }
}

/** One AUTH before the original eleven registrations and six actions. No SDK, listener, clock or resource creator. */
export async function createPrivacyContactBroker(options) {
  const cfg = exact(options, ['wire', 'binding', 'origin', 'capture', 'active']);
  need(cfg.capture && !types.isProxy(cfg.capture) && Object.getPrototypeOf(cfg.capture) === PrivacyBrowserCapture.prototype && !captures.has(cfg.capture));
  for (const k of Object.keys(captureMethods)) need(!Object.hasOwn(cfg.capture, k) && PrivacyBrowserCapture.prototype[k] === captureMethods[k]);
  const secrets = captureMethods.secretSummary.call(cfg.capture), source = captureMethods.captureSummary.call(cfg.capture);
  need(secrets.values === 0 && secrets.code === 'OK' && secrets.state === 'OPEN' && !secrets.sealed && source.code === 'OK'); captures.add(cfg.capture);
  const auth = { wire: cfg.wire, binding: cfg.binding, origin: cfg.origin, active: cfg.active };
  const session = await authenticateContact(auth, Object.freeze({ capture: cfg.capture }));
  return claimPrivacyContactSession({ session, ...auth }).attachCapture(cfg.capture);
}
async function createContactBrokerFromAuth(options, proof) {
  let failed = false, stopped = false, busy = false, current = null, step = 0, inputs = 0, verified = 0, auth = 0, tokenPhase = false, armIntent = false, restoreState;
  let cfg, b, wire, remember, contact, admin, user, verification, apiOrigin, assigned;
  const authValues = [];
  const reject = () => { failed = proof.failed = true; throw new Error(code); };
  const identity = () => { const now = binding(cfg.binding), methods = exact(cfg.wire, ['send', 'next', 'healthy']); need(Object.keys(b).every(k => b[k] === now[k]) && Object.keys(wire).every(k => wire[k] === methods[k])); };
  const capture = () => {
    need(cfg.capture && !types.isProxy(cfg.capture) && Object.getPrototypeOf(cfg.capture) === PrivacyBrowserCapture.prototype);
    for (const k of Object.keys(captureMethods)) need(!Object.hasOwn(cfg.capture, k) && PrivacyBrowserCapture.prototype[k] === captureMethods[k]);
    const s = captureMethods.secretSummary.call(cfg.capture), c = captureMethods.captureSummary.call(cfg.capture); need(s.code === 'OK' && s.state === 'OPEN' && !s.sealed && c.code === 'OK'); return s;
  };
  const gate = () => { try { need(!failed && !stopped); identity(); proof.gate(); need(cfg.active() === true && wire.healthy.call(cfg.wire) === true); capture(); need(!failed && !stopped); } catch { reject(); } };
  const exclusive = work => {
    try { need(!busy); gate(); busy = true; const retained = current = { original: null, joined: null };
      retained.joined = (async () => { try { retained.original = work(); const value = await retained.original; gate(); return value; } catch { reject(); } finally { busy = false; } })();
      void retained.joined.catch(() => {}); return retained.joined;
    } catch { reject(); }
  };
  const exchange = async (frame, seq, action) => { gate(); await wire.send.call(cfg.wire, bounded(frame)); gate(); const ack = exact(await wire.next.call(cfg.wire, 5000), ['schema', 'ok', 'seq', 'action']); gate(); need(ack.schema === 1 && ack.ok === true && ack.seq === seq && ack.action === action); };
  try {
    cfg = exact(options, ['wire', 'binding', 'origin', 'capture', 'active']); b = binding(cfg.binding); const frontend = origin(cfg.origin); wire = exact(cfg.wire, ['send', 'next', 'healthy']);
    need(typeof cfg.active === 'function' && !types.isProxy(cfg.active) && Object.values(wire).every(v => typeof v === 'function' && !types.isProxy(v)));
    need(proof.cfg.wire === cfg.wire && proof.cfg.binding === cfg.binding && proof.frontend === frontend && captures.has(cfg.capture) && capture().values === 0); gate();
    ({ contact, admin, user, verification, apiOrigin } = proof);
    const body = JSON.stringify(Object.fromEntries(['name', 'email', 'company', 'subject', 'message'].map(k => [k, contact[k]])));
    assigned = [['email', contact.email], ['email', admin.email], ['password', admin.password], ['email', user.email], ['password', user.password], ['body', body]];
    const guardedWire = { async send(frame) { gate(); await wire.send.call(cfg.wire, bounded(frame)); gate(); }, async next(timeout) { gate(); const original = await wire.next.call(cfg.wire, timeout); gate(); return original; }, healthy() { gate(); return true; } };
    const registration = createPrivacyBrowserRemember({ wire: guardedWire, capture: cfg.capture, binding: b, flow: 'CONTACT_LIMIT' });
    remember = privateObject({
      remember: (...args) => exclusive(async () => {
        need(args.length === 2); const [kind, value] = args;
        if (inputs < 6) need(step === 0 && kind === assigned[inputs][0] && value === assigned[inputs][1]);
        else if (!verified) need(tokenPhase && step === 1 && kind === 'verification' && value === verification);
        else need(auth < 4 && (auth < 2 ? step === 2 : step === 5) && kind === (auth % 2 === 0 ? 'access' : 'refresh'));
        const original = await registration.remember(kind, value); // Genuine registry commits before nominal interpretation/ACK.
        gate(); if (inputs < 6) inputs++; else if (!verified) verified = 1; else { authValues.push(value); auth++; } return original;
      }),
      expectTokens(...args) { try { gate(); need(!busy && args.length === 0 && step === 1 && inputs === 6 && !tokenPhase && !verified); registration.expectTokens(); tokenPhase = true; } catch { reject(); } }
    });
    const restore = (...args) => {
      try { need(args.length === 0 && armIntent); } catch { reject(); }
      if (restoreState) return restoreState.joined;
      const retained = restoreState = { sendOriginal: null, nextOriginal: null, joined: null };
      retained.joined = (async () => { try {
        if (busy && current) await current.joined.catch(() => {}); identity();
        const frame = bounded({ ...b, op: 'contact', caseId: 'CONTACT', source: 'PUBLIC_ADMIN_USER', seq: 5, action: actions[4] });
        retained.sendOriginal = wire.send.call(cfg.wire, frame); await retained.sendOriginal;
        retained.nextOriginal = wire.next.call(cfg.wire, 5000); const ack = exact(await retained.nextOriginal, ['schema', 'ok', 'seq', 'action']); identity(); need(ack.schema === 1 && ack.ok === true && ack.seq === 5 && ack.action === actions[4]);
        if (!failed && !stopped && step === 4) step = 5; return true;
      } catch { reject(); } })(); void retained.joined.catch(() => {}); return retained.joined;
    };
    const broker = privateObject(Object.fromEntries(names.map((name, index) => [name, index === 4 ? restore : (...args) => exclusive(async () => {
      need(args.length === 0 && step === index && inputs === 6 && (index === 0 ? !verified && !tokenPhase && auth === 0 : verified === 1 && auth === (index === 1 ? 0 : index === 5 ? 4 : 2)));
      if (index === 5) need(authValues[0] !== authValues[2] && authValues[1] !== authValues[3]);
      if (index === 3) armIntent = true; // BEFORE send/ACK; even an effective arm followed by failure owes restore.
      await exchange({ ...b, op: 'contact', caseId: 'CONTACT', source: 'PUBLIC_ADMIN_USER', seq: index + 1, action: actions[index] }, index + 1, actions[index]); step++; return true;
    })])));
    return privateObject({ contact, admin, user, verification, remember, broker,
      apiOrigin(...args) { try { need(args.length === 0); gate(); return apiOrigin; } catch { reject(); } },
      stop(...args) { need(args.length === 0); stopped = true; },
      status(...args) { need(args.length === 0); return Object.freeze({ schema: 1, scope: 'CONTACT_BROKER_ONLY_NOT_ROOT_AUTHORITY', state: failed ? 'INVALID' : stopped ? 'STOPPED' : step === 6 ? 'OBSERVED' : 'OPEN', actions: step, registrations: inputs + verified + auth, busy, c3: 'INCOMPLETE', passed: false, controlPassed: false, privacyVerified: false }); }
    });
  } catch { reject(); }
}

/** Prepared Page adapter. Caller keeps channel/owner/capture lifetimes and physical closure; no SDK creation here. */
export async function runPreparedPrivacyBrowserContact(options) {
  const cfg = exact(options, ['page', 'wire', 'binding', 'origin', 'capture', 'active']);
  const source = await createPrivacyContactBroker({ wire: cfg.wire, binding: cfg.binding, origin: cfg.origin, capture: cfg.capture, active: cfg.active });
  return runPrivacyBrowserContactWithError({ page: cfg.page, origin: cfg.origin, apiOrigin: source.apiOrigin(), contact: source.contact, admin: source.admin, user: source.user,
    verification: source.verification, remember: source.remember, broker: source.broker, active: cfg.active });
}
