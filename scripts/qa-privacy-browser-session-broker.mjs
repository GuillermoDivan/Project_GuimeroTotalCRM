// Import-safe SESSION bridge only. Borrowed transport/data never prove Java, fixture, SQL or SMTP ownership.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

const proofs = new WeakMap(), wireClaims = new WeakSet(), captureClaims = new WeakSet();
const intrinsic = Object.freeze(Object.fromEntries(['secretSummary', 'captureSummary', 'registerSecret', 'sealSecrets']
  .map(key => [key, PrivacyBrowserCapture.prototype[key]])));
const code = 'PRIVACY_SESSION_BRIDGE_REJECTED';
const need = value => { if (!value) throw new Error(code); };
function exact(value, keys) {
  need(value && typeof value === 'object' && !types.isProxy(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
  const names = Reflect.ownKeys(value), result = Object.create(null);
  need(names.length === keys.length && names.every(k => keys.includes(k)));
  for (const k of keys) { const d = Object.getOwnPropertyDescriptor(value, k); need(d && 'value' in d); result[k] = d.value; }
  return Object.freeze(result);
}
const privateObject = values => { const result = {}; for (const [k, v] of Object.entries(values)) Object.defineProperty(result, k, { value: v }); return Object.freeze(result); };
function originOnly(value) {
  need(typeof value === 'string' && value.length <= 64); const u = new URL(value), p = Number(u.port);
  need(u.protocol === 'http:' && u.hostname === '127.0.0.1' && p >= 1024 && p <= 65535 && ![8080, 4200].includes(p) && value === u.origin); return value;
}
function bindingOf(value) {
  const b = exact(value, ['run', 'resource', 'operation', 'session', 'nonce']);
  need(typeof b.run === 'string' && /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b.run)
    && ['resource', 'operation', 'session'].every(k => typeof b[k] === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b[k]))
    && typeof b.nonce === 'string' && /^[A-Za-z0-9_-]{43}$/.test(b.nonce)); return b;
}
function input(value, maximum) {
  need(typeof value === 'string' && value.isWellFormed() && value.length >= 8 && value.length <= maximum && value.trim() !== '' && !/[\r\n\0]/.test(value)); return value;
}
function captureState(capture) {
  need(capture && !types.isProxy(capture) && Object.getPrototypeOf(capture) === PrivacyBrowserCapture.prototype);
  for (const k of Object.keys(intrinsic)) need(!Object.hasOwn(capture, k) && Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype, k)?.value === intrinsic[k]);
  const s = intrinsic.secretSummary.call(capture), source = intrinsic.captureSummary.call(capture);
  need(s.code === 'OK' && s.state === 'OPEN' && !s.sealed && source.code === 'OK'); return s;
}
const bounded = frame => { need(Buffer.byteLength(JSON.stringify(frame), 'utf8') <= 4096); return frame; };

function authOptions(options) {
  const cfg = exact(options, ['wire', 'binding', 'origin', 'active']), binding = bindingOf(cfg.binding), origin = originOnly(cfg.origin);
  const wire = exact(cfg.wire, ['send', 'next', 'healthy']);
  need(typeof cfg.active === 'function' && !types.isProxy(cfg.active) && Object.values(wire).every(v => typeof v === 'function' && !types.isProxy(v)));
  return { cfg, binding, origin, wire };
}
/** AUTH only, no capture or Remember. Private proof is not an OS/FD/fixture authority. */
export function openPrivacyUserSession(options) { return openSession(options, null); }
async function openSession(options, reservation) {
  let proof;
  try {
    const { cfg, binding, origin, wire } = authOptions(options);
    need(!wireClaims.has(cfg.wire)); wireClaims.add(cfg.wire); // BEFORE await AND any external gate callback.
    proof = { wire: cfg.wire, binding: cfg.binding, origin, reservation, failed: false, stopped: false, consumed: false, attached: false, checking: false };
    const reject = () => { proof.failed = true; throw new Error(code); };
    const gate = () => {
      let admitted = false;
      try {
        need(!proof.failed && !proof.stopped && !proof.checking); proof.checking = admitted = true;
        if (cfg.active() !== true) proof.stopped = true; need(!proof.failed && !proof.stopped);
        need(wire.healthy.call(cfg.wire) === true && !proof.failed && !proof.stopped);
        const current = bindingOf(cfg.binding), methods = exact(cfg.wire, ['send', 'next', 'healthy']);
        need(Object.keys(binding).every(k => binding[k] === current[k]) && Object.keys(wire).every(k => wire[k] === methods[k]));
        if (reservation && !proof.attached) need(captureClaims.has(reservation.capture) && captureState(reservation.capture).values === 0);
      } catch { reject(); } finally { if (admitted) proof.checking = false; }
    };
    proof.gate = gate; gate(); await wire.send.call(cfg.wire, bounded(binding)); gate();
    const raw = await wire.next.call(cfg.wire, 5000); gate();
    const reply = exact(raw, ['schema', 'ok', 'caseId', 'source', 'account', 'invalidPassword', 'verification', 'apiOrigin']);
    need(reply.schema === 1 && reply.ok === true && reply.caseId === 'SESSION' && reply.source === 'USER');
    const account = exact(reply.account, ['email', 'password']); input(account.email, 150); input(account.password, 50);
    need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email)); const invalidPassword = input(reply.invalidPassword, 50);
    need(invalidPassword !== account.password && typeof reply.verification === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(reply.verification));
    const apiOrigin = originOnly(reply.apiOrigin); need(origin !== apiOrigin); bounded({ ...reply, account }); gate();
    Object.assign(proof, { account, invalidPassword, verification: reply.verification, apiOrigin });
    const session = privateObject({
      apiOrigin(...args) { try { need(args.length === 0); gate(); return apiOrigin; } catch { reject(); } },
      stop(...args) { if (args.length !== 0) reject(); proof.stopped = true; },
      status(...args) { if (args.length !== 0) reject(); if (!proof.failed && !proof.stopped) { try { gate(); } catch {} }
        return Object.freeze({ schema: 1, state: proof.failed ? 'INVALID' : proof.stopped ? 'STOPPED' : proof.consumed ? 'CONSUMED' : 'PREPARED', c3: 'INCOMPLETE' }); },
    });
    proofs.set(session, proof); return session;
  } catch { if (proof) proof.failed = true; throw new Error(code); }
}
/** Consume ORIGINAL AUTH proof once, before creating resources; attach the later browser's SAME genuine capture. */
export function claimPrivacyUserSession(options) {
  let proof;
  try {
    const cfg = exact(options, ['session', 'wire', 'binding', 'origin', 'active']); proof = proofs.get(cfg.session);
    need(proof && !proof.consumed && proof.wire === cfg.wire && proof.binding === cfg.binding && proof.origin === cfg.origin
      && typeof cfg.active === 'function' && !types.isProxy(cfg.active));
    proof.consumed = true; let attachmentAttempted = false, checking = false;
    const reject = () => { proof.failed = true; throw new Error(code); };
    const gate = () => { let admitted = false;
      try { need(!checking); checking = admitted = true; proof.gate(); need(cfg.active() === true); proof.gate(); }
      catch { reject(); } finally { if (admitted) checking = false; } };
    gate();
    return privateObject({
      apiOrigin(...args) { try { need(args.length === 0); gate(); return proof.apiOrigin; } catch { reject(); } },
      stop(...args) { if (args.length !== 0) reject(); proof.stopped = true; },
      async attachCapture(...args) {
        try {
          need(!attachmentAttempted && args.length === 1); attachmentAttempted = true;
          const capture = args[0]; need(captureState(capture).values === 0);
          if (proof.reservation) need(capture === proof.reservation.capture && captureClaims.has(capture));
          else { need(!captureClaims.has(capture)); captureClaims.add(capture); }
          gate(); const broker = await createBroker(capture, proof, gate); gate(); proof.attached = true; gate(); return broker;
        } catch { reject(); }
      },
    });
  } catch { if (proof) proof.failed = true; throw new Error(code); }
}
/** Compatible direct API. Capture reservation stays BEFORE AUTH, including different-wire racing creators. */
export async function createPrivacySessionBroker(options) {
  let session;
  try {
    const cfg = exact(options, ['wire', 'binding', 'origin', 'capture', 'active']);
    const auth = { wire: cfg.wire, binding: cfg.binding, origin: cfg.origin, active: cfg.active }; authOptions(auth);
    need(!wireClaims.has(cfg.wire) && !captureClaims.has(cfg.capture) && captureState(cfg.capture).values === 0);
    captureClaims.add(cfg.capture); const reservation = Object.freeze({ capture: cfg.capture });
    session = await openSession(auth, reservation);
    const claim = claimPrivacyUserSession({ session, ...auth }); return await claim.attachCapture(cfg.capture);
  } catch { if (session) proofs.get(session).failed = true; throw new Error(code); }
}
/** One genuine Remember/Map after AUTH, no second AUTH or registry. Nine registers/four actions remain unchanged. */
function createBroker(capture, proof, admitted) {
  let failed = false, stopped = false, busy = false, inputs = 0, verified = false, auth = 0, step = 0, tokens = false, registering = null;
  let access1, refresh1, access2, refresh2;
  const reject = () => { failed = proof.failed = true; throw new Error(code); };
  try {
    const cfg = { wire: proof.wire, binding: proof.binding, capture }, binding = bindingOf(cfg.binding);
    const wire = exact(cfg.wire, ['send', 'next', 'healthy']);
    const gate = () => {
      try {
        need(!failed && !stopped); admitted(); need(!failed && !stopped); captureState(cfg.capture);
      } catch { reject(); }
    };
    gate(); need(captureState(cfg.capture).values === 0);
    const { account, invalidPassword, verification, apiOrigin } = proof;
    const negativeBody = JSON.stringify({ email: account.email, password: invalidPassword });
    const captureCounts = staged => {
      const n = inputs + (staged && inputs < 4 ? 1 : 0), candidate = staged && inputs === 4 ? registering : null;
      const v = verified || candidate?.kind === 'verification';
      const a1 = auth >= 1 ? access1 : candidate?.kind === 'access' && auth === 0 ? candidate.value : undefined;
      const r1 = auth >= 2 ? refresh1 : candidate?.kind === 'refresh' && auth === 1 ? candidate.value : undefined;
      const a2 = auth >= 3 ? access2 : candidate?.kind === 'access' && auth === 2 ? candidate.value : undefined;
      const r2 = auth >= 4 ? refresh2 : candidate?.kind === 'refresh' && auth === 3 ? candidate.value : undefined;
      const c = captureState(cfg.capture).counts;
      need(c.email === (n >= 1 ? 1 : 0) && c.password === Math.min(2, Math.max(0, n - 1)) && c.body === (n === 4 ? 1 : 0)
        && c.verification === (v ? 1 : 0) && c.access === (a1 === undefined ? 0 : 1 + (a2 !== undefined && a2 !== a1 ? 1 : 0))
        && c.refresh === (r1 === undefined ? 0 : 1 + (r2 !== undefined && r2 !== r1 ? 1 : 0)));
    };
    const guardedWire = {
      async send(frame) { gate(); captureCounts(!!registering); bounded(frame); await wire.send.call(cfg.wire, frame); gate(); captureCounts(!!registering); },
      async next(timeout) { gate(); captureCounts(!!registering); const value = await wire.next.call(cfg.wire, timeout); gate(); captureCounts(!!registering); return value; },
      healthy() { gate(); return true; },
    };
    const registration = createPrivacyBrowserRemember({ wire: guardedWire, capture: cfg.capture, binding, flow: 'SESSION' });
    const exclusive = async work => {
      let admitted = false;
      try { need(!failed && !stopped && !busy); busy = admitted = true; gate(); captureCounts(false); const value = await work(); gate(); captureCounts(false); return value; }
      catch { reject(); } finally { if (admitted) busy = false; }
    };
    const remember = privateObject({
      remember: (...args) => exclusive(async () => {
        need(args.length === 2); const [kind, value] = args;
        if (inputs < 4) {
          need(step === 0 && !tokens && kind === ['email', 'password', 'password', 'body'][inputs]
            && value === (inputs === 0 ? account.email : inputs === 1 ? account.password : inputs === 2 ? invalidPassword : negativeBody));
        } else if (!verified) need(tokens && step === 1 && kind === 'verification' && value === verification);
        else need(tokens && (auth < 2 && step === 1 || auth >= 2 && auth < 4 && step === 2) && kind === (auth % 2 === 0 ? 'access' : 'refresh'));
        // No JWT/pair/role/status prefilter: genuine Remember validates primitive/frame and retains admitted originals.
        registering = { kind, value };
        try {
          const ack = await registration.remember(kind, value); gate(); captureCounts(true);
          if (inputs < 4) inputs++;
          else if (!verified) verified = true;
          else { if (auth === 0) access1 = value; else if (auth === 1) refresh1 = value; else if (auth === 2) access2 = value; else refresh2 = value; auth++; }
          return ack;
        } finally { registering = null; }
      }),
      expectTokens(...args) {
        try { gate(); need(args.length === 0 && !busy && step === 1 && inputs === 4 && !tokens && !verified && auth === 0);
          captureCounts(false); registration.expectTokens(); gate(); tokens = true;
        } catch { reject(); }
      },
    });
    const actions = ['inputs-complete', 'advance-access-expiry', 'old-refresh-rejected-unchanged', 'logout-refresh-rejected-unchanged'];
    const names = ['inputsComplete', 'advanceAccessExpiry', 'oldRefreshRejectedUnchanged', 'logoutRefreshRejectedUnchanged'];
    const action = (name, args) => exclusive(async () => {
      need(args.length === 0 && actions[step] === name && inputs === 4
        && (step === 0 ? !tokens && !verified && auth === 0 : tokens && verified && auth === (step === 1 ? 2 : 4)));
      // Rotation is a nominal ACTION condition, never a pre-registration filter that erases repeated originals.
      if (step >= 2) need(access2 !== access1 && refresh2 !== refresh1);
      const seq = step + 1, frame = Object.freeze({ ...binding, op: 'session', caseId: 'SESSION', source: 'USER', seq, action: name });
      await guardedWire.send(frame); gate(); const raw = await guardedWire.next(5000); gate();
      const ack = exact(raw, ['schema', 'ok', 'seq', 'action']); need(ack.schema === 1 && ack.ok === true && ack.seq === seq && ack.action === name);
      gate(); step++; return true;
    });
    const cap = privateObject({ account, invalidPassword, verification, remember,
      broker: privateObject(Object.fromEntries(names.map((name, i) => [name, (...args) => action(actions[i], args)]))),
      apiOrigin(...args) { try { need(args.length === 0); gate(); return apiOrigin; } catch { reject(); } },
      stop(...args) { if (args.length !== 0) reject(); stopped = proof.stopped = true; },
      status(...args) {
        if (args.length !== 0) reject();
        if (!failed && !stopped) { try { gate(); if (!busy) captureCounts(false); } catch { failed = true; } }
        return Object.freeze({ schema: 1, scope: 'SESSION_BROKER_ONLY', state: failed ? 'INVALID' : stopped ? 'STOPPED' : step === 4 ? 'OBSERVED' : 'OPEN',
          actions: step, registrations: inputs + (verified ? 1 : 0) + auth, phase: tokens ? 'TOKENS' : 'INPUTS', busy,
          c3: 'INCOMPLETE', passed: false, controlPassed: false, privacyVerified: false });
      },
    });
    gate(); captureCounts(false); return cap;
  } catch { reject(); }
}
