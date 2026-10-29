// Private, import-safe PUBLIC bridge. Transport references are supplied by the retained owner;
// an ACK/port/JSON flag is NOT evidence of socket, fixture or SQL/SMTP provenance.
import { types } from 'node:util';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

const sessionProofs = new WeakMap(), authWireClaims = new WeakSet();
const secretSummary = PrivacyBrowserCapture.prototype.secretSummary;
const captureSummary = PrivacyBrowserCapture.prototype.captureSummary;

const code = 'PRIVACY_PUBLIC_BRIDGE_REJECTED';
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
  need(typeof value === 'string' && value.length <= 64); const url = new URL(value);
  need(url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) >= 1024
    && ![8080, 4200].includes(Number(url.port)) && value === url.origin); return value;
}

function admitBinding(value) {
  const binding = exact(value, ['run', 'resource', 'operation', 'session', 'nonce']);
  need(typeof binding.run === 'string' && binding.run.length === 54 && /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(binding.run)
    && ['resource', 'operation', 'session'].every(key => typeof binding[key] === 'string'
      && binding[key].length === 36 && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(binding[key]))
    && typeof binding.nonce === 'string' && binding.nonce.length === 43 && /^[A-Za-z0-9_-]{43}$/.test(binding.nonce));
  return binding;
}
function admitCapture(capture) {
  need(capture && !types.isProxy(capture) && Object.getPrototypeOf(capture) === PrivacyBrowserCapture.prototype
    && !Object.hasOwn(capture, 'secretSummary') && PrivacyBrowserCapture.prototype.secretSummary === secretSummary);
  const secrets = secretSummary.call(capture), source = captureSummary.call(capture);
  need(secrets.code === 'OK' && !secrets.sealed && source.code === 'OK');
}

/** Prebuild authentication ONLY: one original wire/binding/origin, no capture/Remember/registration.
 * API origin comes exclusively from this exact PUBLIC ACK, not caller metadata. Capabilities serialize {}.
 * This proof does not mint socket/JVM/SQL/SMTP ownership; the fixed caller must retain their admission. */
export async function openPrivacyPublicAuthMailSession(options) {
  let failed = false, stopped = false;
  try {
    const cfg = exact(options, ['wire', 'binding', 'origin', 'active']);
    const binding = admitBinding(cfg.binding), wire = exact(cfg.wire, ['send', 'next', 'healthy']);
    const origin = originOnly(cfg.origin);
    need(typeof cfg.active === 'function' && Object.values(wire).every(value => typeof value === 'function'));
    const gate = () => {
      try {
        need(!failed && !stopped && cfg.active() === true && wire.healthy.call(cfg.wire) === true);
        const current = admitBinding(cfg.binding), transport = exact(cfg.wire, ['send', 'next', 'healthy']);
        need(Object.keys(binding).every(key => current[key] === binding[key])
          && Object.keys(wire).every(key => transport[key] === wire[key]));
      } catch { failed = true; throw new Error(code); }
    };
    gate(); need(!authWireClaims.has(cfg.wire)); authWireClaims.add(cfg.wire); // Retain attempt before first await; never retry auth.
    await wire.send.call(cfg.wire, binding); gate();
    const auth = exact(await wire.next.call(cfg.wire, 5000), ['schema', 'ok', 'caseId', 'source', 'account', 'apiOrigin']); gate();
    need(auth.schema === 1 && auth.ok === true && auth.caseId === 'AUTH_MAIL' && auth.source === 'PUBLIC');
    const account = exact(auth.account, ['username', 'email', 'name', 'lastname', 'password']);
    need(Object.values(account).every(value => typeof value === 'string' && value.length >= 1 && value.length <= 256
      && value.isWellFormed() && !/[\r\n\0]/.test(value))
      && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email) && account.password.length >= 8);
    const apiOrigin = originOnly(auth.apiOrigin); need(apiOrigin !== origin); gate();
    const proof = { wire: cfg.wire, binding: cfg.binding, origin, account, apiOrigin, gate, consumed: false };
    const session = privateObject({ apiOrigin() { gate(); return apiOrigin; }, stop() { stopped = true; },
      status: () => Object.freeze({ schema: 1, state: failed ? 'INVALID' : stopped ? 'STOPPED' : proof.consumed ? 'CONSUMED' : 'PREPARED', c3: 'INCOMPLETE' }) });
    sessionProofs.set(session, proof); return session;
  } catch { failed = true; throw new Error(code); }
}

/** One authenticated exchange, registration owner and in-flight slot. No listener/selector,
 * reconnect, retry, secret catalogue, full privacy seal or global PASS. Account stays RAM-only. */
export function createPrivacyPublicAuthMailBroker(options) { return createBroker(options); }
/** Source-fixed negative checkpoint profile, not selected by options/IPC/env/CLI. AUTH remains the single common session. */
export function createPrivacyPublicAuthMailBrokerWithInvalid(options) { return createBroker(options,undefined,true); }

/** One finite private handoff: consume proof before browser/files creation, attach its sole capture later. */
export function claimPrivacyPublicAuthMailSession(options) {
  return claimSession(options,false);
}
export function claimPrivacyPublicAuthMailSessionWithInvalid(options) {
  return claimSession(options,true);
}
function claimSession(options,withInvalid) {
  try {
    const cfg=exact(options,['session','wire','binding','origin','active']),proof=sessionProofs.get(cfg.session);
    need(proof&&!proof.consumed&&proof.wire===cfg.wire&&proof.binding===cfg.binding&&proof.origin===cfg.origin&&typeof cfg.active==='function');
    proof.gate();proof.consumed=true;need(cfg.active()===true);let attached=false,stopped=false;
    const gate=()=>{try{need(!stopped&&cfg.active()===true);proof.gate();}catch{stopped=true;throw new Error(code);}};
    return privateObject({apiOrigin(){gate();return proof.apiOrigin;},stop(){stopped=true;},
      attachCapture(capture){gate();need(!attached);attached=true;
        return createBroker({session:cfg.session,wire:cfg.wire,binding:cfg.binding,origin:cfg.origin,active:()=>{gate();return true;},capture},proof,withInvalid);}});
  }catch{throw new Error(code);}
}
async function createBroker(options,reservedProof,withInvalid=false) {
  let failed = false, busy = false, stopped = false, step = 0, inputs = 0, tokens = false, verified = 0, assignedVerification;
  const reject = () => { failed = true; throw new Error(code); };
  try {
    const prepared = options && !types.isProxy(options) && Object.hasOwn(options, 'session');
    const cfg = exact(options, ['wire', 'binding', 'origin', 'capture', 'active', ...(prepared ? ['session'] : [])]);
    const binding = exact(cfg.binding, ['run', 'resource', 'operation', 'session', 'nonce']);
    const wire = exact(cfg.wire, ['send', 'next', 'healthy']);
    need(Object.values(wire).every(value => typeof value === 'function') && typeof cfg.active === 'function');
    const origin = originOnly(cfg.origin);
    admitCapture(cfg.capture); // Preserve existing rejection before auth IO, without constructing a Remember early.
    const session = prepared ? cfg.session : await openPrivacyPublicAuthMailSession({ wire: cfg.wire, binding: cfg.binding, origin, active: cfg.active });
    const proof = sessionProofs.get(session);
    need(proof && (reservedProof===proof || !proof.consumed) && proof.wire === cfg.wire && proof.binding === cfg.binding && proof.origin === origin);
    proof.gate(); proof.consumed = true; need(cfg.active() === true); // Atomic, non-retryable admission BEFORE the sole Remember.
    const gate = () => { try { need(!failed && !stopped && cfg.active() === true && wire.healthy.call(cfg.wire) === true); proof.gate(); }
      catch { failed = true; throw new Error(code); } };
    gate();
    // The sole registration owner is created only now, on the SAME posterior browser capture.
    const guardedWire = {
      async send(frame) { gate(); await wire.send.call(cfg.wire, frame); gate(); },
      async next(timeout) { gate(); const value = await wire.next.call(cfg.wire, timeout); gate(); return value; },
      healthy() { gate(); return true; },
    };
    const registration = createPrivacyBrowserRemember({ wire: guardedWire, capture: cfg.capture, binding, flow: 'AUTH_MAIL' });
    const exchange = async frame => {
      gate(); need(Buffer.byteLength(JSON.stringify(frame)) <= 4096);
      await guardedWire.send(frame); gate(); const ack = await guardedWire.next(5000); gate(); return ack;
    };
    const account = proof.account;
    const actions=withInvalid?['pending','mail','invalid-unchanged','confirmed','idempotent']:['pending','mail','confirmed','idempotent'];
    const tokenFromAssignedLink=value=>{
      need(typeof value==='string'&&value.length<=1024);const link=new URL(value),token=link.searchParams.get('token');
      need(/^[A-Za-z0-9_-]{32,256}$/.test(token||'')&&value===origin+'/verificar-email?token='+token);return token;
    };
    const exclusive = async action => {
      let admitted = false;
      try { gate(); need(!busy); busy = admitted = true; const result = await action(); gate(); return result; }
      catch { reject(); } finally { if (admitted) busy = false; }
    };
    const remember = privateObject({
      remember: (kind, value) => exclusive(async () => {
        gate();
        if (inputs < 2) need(step === 0 && !tokens && kind === ['email', 'password'][inputs] && value === account[kind]);
        else need(step === 2 && tokens && verified < (withInvalid?2:1) && kind === 'verification'
          &&(!withInvalid||assignedVerification&&value===assignedVerification[verified]));
        const ack = await registration.remember(kind, value); gate();
        if (inputs < 2) inputs++; else verified++;
        return ack;
      }),
      expectTokens() {
        try { gate(); need(!busy && step === 1 && inputs === 2 && !tokens); registration.expectTokens(); gate(); tokens = true; }
        catch { reject(); }
      },
    });
    const action = name => exclusive(async () => {
      gate(); need(name === actions[step] && inputs === 2
        && (step !== 1 || tokens) && (step < 2 || verified === (withInvalid?2:1)));
      const seq = step + 1;
      const raw = await exchange(Object.freeze({ ...binding, op: 'public-auth-mail', caseId: 'AUTH_MAIL', source: 'PUBLIC', seq, action: name })); gate();
      const ack = exact(raw, name === 'mail' ? ['schema', 'ok', 'seq', 'action', 'mail'] : ['schema', 'ok', 'seq', 'action']);
      need(ack.schema === 1 && ack.ok === true && ack.seq === seq && ack.action === name);
      let result = true;
      if (name === 'mail') {
        const mail = exact(ack.mail, ['to', 'url', ...(withInvalid?['invalidUrl']:[])]);
        need(mail.to === account.email);const validToken=tokenFromAssignedLink(mail.url);
        if(withInvalid){const invalidToken=tokenFromAssignedLink(mail.invalidUrl);need(invalidToken!==validToken);
          assignedVerification=Object.freeze([validToken,invalidToken]);} // Assigned by the fixture ACK; never minted or expanded into a catalogue here.
        result = mail; // Sole raw-token wire response. Never returned by status/diagnostics.
      }
      gate(); step++; return result;
    });
    return privateObject({ account, remember, apiOrigin() { gate(); return proof.apiOrigin; }, broker: privateObject(Object.fromEntries(
      actions.map(name => [name==='invalid-unchanged'?'invalidUnchanged':name, () => action(name)]))),
      stop() { stopped = true; },
      status: () => Object.freeze({ schema: 1, state: failed ? 'INVALID' : stopped ? 'STOPPED' : 'OPEN', actions: step, c3: 'INCOMPLETE' }),
    });
  } catch { reject(); }
}
