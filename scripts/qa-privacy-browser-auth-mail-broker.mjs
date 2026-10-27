// Private, import-safe PUBLIC bridge. Transport references are supplied by the retained owner;
// an ACK/port/JSON flag is NOT evidence of socket, fixture or SQL/SMTP provenance.
import { types } from 'node:util';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';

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
  need(url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) > 0 && value === url.origin); return value;
}

/** One authenticated exchange, registration owner and in-flight slot. No listener/selector,
 * reconnect, retry, secret catalogue, full privacy seal or global PASS. Account stays RAM-only. */
export async function createPrivacyPublicAuthMailBroker(options) {
  let failed = false, busy = false, stopped = false, step = 0, inputs = 0, tokens = false, verified = false;
  const reject = () => { failed = true; throw new Error(code); };
  try {
    const cfg = exact(options, ['wire', 'binding', 'origin', 'capture', 'active']);
    const binding = exact(cfg.binding, ['run', 'resource', 'operation', 'session', 'nonce']);
    const wire = exact(cfg.wire, ['send', 'next', 'healthy']);
    need(Object.values(wire).every(value => typeof value === 'function') && typeof cfg.active === 'function');
    const origin = originOnly(cfg.origin);
    const gate = () => { need(!failed && !stopped && cfg.active() === true && wire.healthy.call(cfg.wire) === true); };
    // Validate the binding and SAME capture brand before authentication IO. This is the only remember owner.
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
    gate(); const auth = exact(await exchange(binding), ['schema', 'ok', 'caseId', 'source', 'account']); gate();
    need(auth.schema === 1 && auth.ok === true && auth.caseId === 'AUTH_MAIL' && auth.source === 'PUBLIC');
    const account = exact(auth.account, ['username', 'email', 'name', 'lastname', 'password']);
    need(Object.values(account).every(value => typeof value === 'string' && value.length >= 1 && value.length <= 256 && !/[\r\n\0]/.test(value))
      && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email) && account.password.length >= 8);
    const exclusive = async action => {
      let admitted = false;
      try { gate(); need(!busy); busy = admitted = true; const result = await action(); gate(); return result; }
      catch { reject(); } finally { if (admitted) busy = false; }
    };
    const remember = privateObject({
      remember: (kind, value) => exclusive(async () => {
        gate();
        if (inputs < 2) need(step === 0 && !tokens && kind === ['email', 'password'][inputs] && value === account[kind]);
        else need(step === 2 && tokens && !verified && kind === 'verification');
        const ack = await registration.remember(kind, value); gate();
        if (inputs < 2) inputs++; else verified = true;
        return ack;
      }),
      expectTokens() {
        try { gate(); need(!busy && step === 1 && inputs === 2 && !tokens); registration.expectTokens(); gate(); tokens = true; }
        catch { reject(); }
      },
    });
    const action = name => exclusive(async () => {
      gate(); need(name === ['pending', 'mail', 'confirmed', 'idempotent'][step] && inputs === 2
        && (step !== 1 || tokens) && (step < 2 || verified));
      const seq = step + 1;
      const raw = await exchange(Object.freeze({ ...binding, op: 'public-auth-mail', caseId: 'AUTH_MAIL', source: 'PUBLIC', seq, action: name })); gate();
      const ack = exact(raw, name === 'mail' ? ['schema', 'ok', 'seq', 'action', 'mail'] : ['schema', 'ok', 'seq', 'action']);
      need(ack.schema === 1 && ack.ok === true && ack.seq === seq && ack.action === name);
      let result = true;
      if (name === 'mail') {
        const mail = exact(ack.mail, ['to', 'url']);
        need(mail.to === account.email && typeof mail.url === 'string' && mail.url.length <= 1024);
        const link = new URL(mail.url), token = link.searchParams.get('token');
        need(/^[A-Za-z0-9_-]{32,256}$/.test(token || '') && mail.url === origin + '/verificar-email?token=' + token);
        result = mail; // Sole raw-token wire response. Never returned by status/diagnostics.
      }
      gate(); step++; return result;
    });
    return privateObject({ account, remember, broker: privateObject(Object.fromEntries(
      ['pending', 'mail', 'confirmed', 'idempotent'].map(name => [name, () => action(name)]))),
      stop() { stopped = true; },
      status: () => Object.freeze({ schema: 1, state: failed ? 'INVALID' : stopped ? 'STOPPED' : 'OPEN', actions: step, c3: 'INCOMPLETE' }),
    });
  } catch { reject(); }
}
