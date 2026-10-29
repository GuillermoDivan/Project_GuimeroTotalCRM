// Import-safe, source-fixed ADMIN bridge. ACK data NEVER grants socket/JVM/SQL/SMTP ownership.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

const proofs = new WeakMap(), authClaims = new WeakSet(), captureClaims = new WeakSet();
const intrinsic = Object.freeze(Object.fromEntries(['secretSummary', 'captureSummary', 'registerSecret', 'sealSecrets']
  .map(key => [key, PrivacyBrowserCapture.prototype[key]])));
const code = 'PRIVACY_ADMIN_BRIDGE_REJECTED';
const need = value => { if (!value) throw new Error(code); };
function exact(value, keys) {
  need(value && typeof value === 'object' && !types.isProxy(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
  const names = Reflect.ownKeys(value); need(names.length === keys.length && names.every(key => keys.includes(key)));
  const copy = Object.create(null);
  for (const key of keys) { const d = Object.getOwnPropertyDescriptor(value, key); need(d && 'value' in d); copy[key] = d.value; }
  return Object.freeze(copy);
}
const privateObject = values => {
  const result = {}; for (const [key, value] of Object.entries(values)) Object.defineProperty(result, key, { value });
  return Object.freeze(result);
};
function originOnly(value) {
  need(typeof value === 'string' && value.length <= 64); const url = new URL(value), port = Number(url.port);
  need(url.protocol === 'http:' && url.hostname === '127.0.0.1' && port >= 1024 && port <= 65535
    && ![8080, 4200].includes(port) && value === url.origin); return value;
}
function admitBinding(value) {
  const binding = exact(value, ['run', 'resource', 'operation', 'session', 'nonce']);
  need(typeof binding.run === 'string' && binding.run.length === 54 && /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(binding.run)
    && ['resource', 'operation', 'session'].every(key => typeof binding[key] === 'string' && binding[key].length === 36
      && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(binding[key]))
    && typeof binding.nonce === 'string' && /^[A-Za-z0-9_-]{43}$/.test(binding.nonce)); return binding;
}
function credentials(value, keys) {
  const copy = exact(value, keys);
  for (const key of keys) need(typeof copy[key] === 'string' && copy[key].isWellFormed()
    && copy[key].length >= (key === 'password' || key === 'email' ? 8 : 3)
    && copy[key].length <= (key === 'password' || key === 'email' ? 50 : 20) && !/[\r\n\0]/.test(copy[key]));
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(copy.email)); return copy;
}
function captureState(capture) {
  need(capture && !types.isProxy(capture) && Object.getPrototypeOf(capture) === PrivacyBrowserCapture.prototype);
  for (const key of Object.keys(intrinsic)) need(!Object.hasOwn(capture, key)
    && Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype, key)?.value === intrinsic[key]);
  const secrets = intrinsic.secretSummary.call(capture), source = intrinsic.captureSummary.call(capture);
  need(secrets.code === 'OK' && secrets.state === 'OPEN' && !secrets.sealed && source.code === 'OK');
  return secrets;
}
const boundedFrame = frame => { need(Buffer.byteLength(JSON.stringify(frame), 'utf8') <= 4096); return frame; };

/** One AUTH attempt, reserved BEFORE await. No capture/registry, fallback API or transport acquisition. */
export async function openPrivacyAdminAuthMailSession(options) {
  let failed = false, stopped = false;
  try {
    const cfg = exact(options, ['wire', 'binding', 'origin', 'active']), binding = admitBinding(cfg.binding);
    const wire = exact(cfg.wire, ['send', 'next', 'healthy']), origin = originOnly(cfg.origin);
    need(typeof cfg.active === 'function' && Object.values(wire).every(value => typeof value === 'function'));
    const gate = () => {
      try {
        need(!failed && !stopped && cfg.active() === true && wire.healthy.call(cfg.wire) === true);
        const current = admitBinding(cfg.binding), transport = exact(cfg.wire, ['send', 'next', 'healthy']);
        need(Object.keys(binding).every(key => current[key] === binding[key])
          && Object.keys(wire).every(key => transport[key] === wire[key]));
      } catch { failed = true; throw new Error(code); }
    };
    gate(); need(!authClaims.has(cfg.wire)); authClaims.add(cfg.wire);
    await wire.send.call(cfg.wire, boundedFrame(binding)); gate();
    const raw = await wire.next.call(cfg.wire, 5000); gate();
    const auth = exact(raw, ['schema', 'ok', 'caseId', 'source', 'admin', 'account', 'apiOrigin']);
    need(auth.schema === 1 && auth.ok === true && auth.caseId === 'AUTH_MAIL' && auth.source === 'ADMIN');
    const admin = credentials(auth.admin, ['email', 'password']);
    const account = credentials(auth.account, ['username', 'password', 'name', 'lastname', 'email']);
    need(admin.email !== account.email); const apiOrigin = originOnly(auth.apiOrigin); need(apiOrigin !== origin); gate();
    const proof = { wire: cfg.wire, binding: cfg.binding, origin, admin, account, apiOrigin, gate, consumed: false };
    const session = privateObject({ apiOrigin() { gate(); return apiOrigin; }, stop() { stopped = true; },
      status() { if (!failed && !stopped) { try { gate(); } catch {} }
        return Object.freeze({ schema: 1, state: failed ? 'INVALID' : stopped ? 'STOPPED' : proof.consumed ? 'CONSUMED' : 'PREPARED', c3: 'INCOMPLETE' }); } });
    proofs.set(session, proof); return session;
  } catch { failed = true; throw new Error(code); }
}

/** Consume by ORIGINAL refs before resource creation; attach one posterior capture, never recreate/re-auth. */
export function claimPrivacyAdminAuthMailSession(options) {
  try {
    const cfg = exact(options, ['session', 'wire', 'binding', 'origin', 'active']), proof = proofs.get(cfg.session);
    need(proof && !proof.consumed && proof.wire === cfg.wire && proof.binding === cfg.binding
      && proof.origin === cfg.origin && typeof cfg.active === 'function');
    proof.gate(); proof.consumed = true; let attached = false, failed = false, stopped = false;
    const gate = () => { try { need(!failed && !stopped && cfg.active() === true); proof.gate(); }
      catch { failed = true; throw new Error(code); } };
    gate();
    return privateObject({ apiOrigin() { gate(); return proof.apiOrigin; }, stop() { stopped = true; },
      async attachCapture(...args) {
        try { gate(); need(!attached && args.length === 1); attached = true;
          const cap = await createBroker({ session: cfg.session, wire: cfg.wire, binding: cfg.binding, origin: cfg.origin,
            active: () => { gate(); return true; }, capture: args[0] }, proof); gate(); return cap;
        } catch { failed = true; throw new Error(code); }
      } });
  } catch { throw new Error(code); }
}

export function createPrivacyAdminAuthMailBroker(options) { return createBroker(options); }
async function createBroker(options, reservedProof) {
  let failed = false, stopped = false, busy = false, step = 0, inputs = 0, tokens = false, auth = 0, verified = 0;
  let oldToken, newToken, registering;
  const reject = () => { failed = true; throw new Error(code); };
  try {
    const prepared = options && !types.isProxy(options) && Object.hasOwn(options, 'session');
    const cfg = exact(options, ['wire', 'binding', 'origin', 'capture', 'active', ...(prepared ? ['session'] : [])]);
    const binding = admitBinding(cfg.binding), wire = exact(cfg.wire, ['send', 'next', 'healthy']), origin = originOnly(cfg.origin);
    need(typeof cfg.active === 'function' && Object.values(wire).every(value => typeof value === 'function'));
    need(captureState(cfg.capture).values === 0 && !captureClaims.has(cfg.capture));
    const session = prepared ? cfg.session : await openPrivacyAdminAuthMailSession({ wire: cfg.wire, binding: cfg.binding, origin, active: cfg.active });
    const proof = proofs.get(session);
    need(proof && (reservedProof === proof || !proof.consumed) && proof.wire === cfg.wire
      && proof.binding === cfg.binding && proof.origin === origin);
    proof.gate(); proof.consumed = true; need(cfg.active() === true);
    // A second creator may have awaited AUTH concurrently. Recheck and reserve before the sole Remember.
    need(captureState(cfg.capture).values === 0 && !captureClaims.has(cfg.capture)); captureClaims.add(cfg.capture);
    const gate = () => { try { need(!failed && !stopped && cfg.active() === true); proof.gate();
      const body = captureState(cfg.capture).counts.body;
      need(body === (inputs === 5 ? 1 : 0) || registering && inputs === 4 && body === 1); }
      catch { reject(); } };
    const { admin, account } = proof;
    const adminBody = JSON.stringify({ email: admin.email, password: admin.password }); // Functional payload, not a free peer/body field.
    const captureCounts = staged => {
      const n = inputs + (staged && inputs < 5 ? 1 : 0), credentials = Math.min(n, 4);
      const a = auth + (staged && inputs === 5 && auth < 2 ? 1 : 0);
      const v = verified + (staged && inputs === 5 && auth === 2 ? 1 : 0), counts = captureState(cfg.capture).counts;
      need(counts.email === Math.ceil(credentials / 2) && counts.password === (credentials >= 2 ? 1 : 0)
        + (credentials === 4 && account.password !== admin.password ? 1 : 0) && counts.body === (n === 5 ? 1 : 0)
        && counts.access === (a >= 1 ? 1 : 0) && counts.refresh === (a === 2 ? 1 : 0) && counts.verification === v);
    };
    const guardedWire = {
      async send(frame) { gate(); captureCounts(!!registering); boundedFrame(frame); await wire.send.call(cfg.wire, frame); gate(); captureCounts(!!registering); },
      async next(timeout) { gate(); captureCounts(!!registering); const value = await wire.next.call(cfg.wire, timeout); gate(); captureCounts(!!registering); return value; },
      healthy() { gate(); return true; },
    };
    const registration = createPrivacyBrowserRemember({ wire: guardedWire, capture: cfg.capture, binding, flow: 'AUTH_MAIL' });
    const exclusive = async work => {
      let admitted = false;
      try { gate(); need(!busy); busy = admitted = true; captureCounts(false); const result = await work(); gate(); captureCounts(false); return result; }
      catch { reject(); } finally { if (admitted) busy = false; }
    };
    const remember = privateObject({
      remember: (...args) => exclusive(async () => {
        need(args.length === 2); const [kind, value] = args;
        if (inputs < 5) need(step === 0 && !tokens && (inputs === 4 ? kind === 'body' && value === adminBody
          : kind === (inputs % 2 ? 'password' : 'email') && value === (inputs < 2 ? admin : account)[kind]));
        else if (auth < 2) need(step === 1 && tokens && kind === (auth === 0 ? 'access' : 'refresh'));
        else need(kind === 'verification' && tokens && (verified === 0 && step === 3 && value === oldToken
          || verified === 1 && step === 6 && value === newToken));
        // Genuine Remember enforces primitive/UTF8/escaped JSON <=4096 BEFORE registration or wire IO.
        registering = true;
        const ack = await registration.remember(kind, value); gate(); captureCounts(true);
        if (inputs < 5) inputs++; else if (auth < 2) auth++; else verified++;
        registering = false; return ack;
      }),
      expectTokens(...args) {
        try { gate(); need(args.length === 0 && !busy && step === 1 && inputs === 5 && !tokens);
          captureCounts(false); registration.expectTokens(); gate(); tokens = true;
        } catch { reject(); }
      },
    });
    const actions = ['inputs-complete', 'pending', 'mail', 'cooldown-unchanged', 'advance-resend-cooldown',
      'replacement-mail', 'old-token-unchanged', 'confirmed', 'idempotent'];
    const names = ['inputsComplete', 'pending', 'mail', 'cooldownUnchanged', 'advanceResendCooldown',
      'replacementMail', 'oldTokenUnchanged', 'confirmed', 'idempotent'];
    const assignedToken = value => {
      need(typeof value === 'string' && value.length <= 1024); const url = new URL(value), token = url.searchParams.get('token');
      need(/^[A-Za-z0-9_-]{32,256}$/.test(token || '') && value === origin + '/verificar-email?token=' + token); return token;
    };
    const action = (name, args) => exclusive(async () => {
      need(args.length === 0 && actions[step] === name && inputs === 5
        && (step === 0 ? !tokens && auth === 0 : tokens && auth === 2)
        && verified === (step < 3 ? 0 : step < 6 ? 1 : 2));
      const seq = step + 1, frame = Object.freeze({ ...binding, op: 'admin-auth-mail', caseId: 'AUTH_MAIL', source: 'ADMIN', seq, action: name });
      await guardedWire.send(frame); gate(); const raw = await guardedWire.next(5000); gate();
      const isMail = name === 'mail' || name === 'replacement-mail';
      const ack = exact(raw, ['schema', 'ok', 'seq', 'action', ...(isMail ? ['mail'] : [])]);
      need(ack.schema === 1 && ack.ok === true && ack.seq === seq && ack.action === name);
      let result = true;
      if (isMail) {
        const mail = exact(ack.mail, ['to', 'url']); need(mail.to === account.email); const token = assignedToken(mail.url);
        if (name === 'mail') oldToken = token; else { need(token !== oldToken); newToken = token; }
        result = mail; // Assigned links retained only in RAM; never in status/diagnostics.
      }
      gate(); step++; return result;
    });
    gate();
    return privateObject({ admin, account, remember, apiOrigin() { gate(); return proof.apiOrigin; },
      broker: privateObject(Object.fromEntries(names.map((name, index) => [name, (...args) => action(actions[index], args)]))),
      stop() { stopped = true; },
      status() { if (!failed && !stopped) { try { gate(); if (!busy) captureCounts(false); } catch { failed = true; } }
        return Object.freeze({ schema: 1, state: failed ? 'INVALID' : stopped ? 'STOPPED' : step === 9 ? 'OBSERVED' : 'OPEN',
          actions: step, registrations: inputs + auth + verified, phase: tokens ? 'TOKENS' : 'INPUTS', busy, c3: 'INCOMPLETE' }); },
    });
  } catch { reject(); }
}
