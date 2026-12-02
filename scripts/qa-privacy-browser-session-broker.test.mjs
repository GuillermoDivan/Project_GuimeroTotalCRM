import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createPrivacySessionBroker, openPrivacyUserSession, claimPrivacyUserSession } from './qa-privacy-browser-session-broker.mjs';
import { runPrivacyBrowserSession } from './qa-privacy-browser-session.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

// Broker/SESSION core/Remember/capture are genuine. Page/Angular/HTTP/Java/wire/Clock/SQL/SMTP are FAKE.
// Never print assertion operands, original frames/credentials/tokens/native errors to TAP or evidence.
const check = (value, label = 'SESSION_BROKER_FAKE_CONTRACT') => assert.ok(value, label);
const origin = 'http://127.0.0.1:45457', apiOrigin = 'http://127.0.0.1:45458';
const account = Object.freeze({ email: 'session-broker@example.invalid', password: 'Session-broker-good-password!' }), invalidPassword = 'Session-broker-negative-password!';
const verification = 'V'.repeat(48), a1 = 'original-fake-ui-session-access-one', r1 = 'original-fake-ui-session-refresh-one', a2 = 'original-fake-ui-session-access-two', r2 = 'original-fake-ui-session-refresh-two';
const body = JSON.stringify({ email: account.email, password: invalidPassword }), kinds = ['EMAIL', 'PASSWORD', 'BODY', 'ACCESS', 'REFRESH', 'VERIFICATION'];
const actions = ['inputs-complete', 'advance-access-expiry', 'old-refresh-rejected-unchanged', 'logout-refresh-rejected-unchanged'];
const names = ['inputsComplete', 'advanceAccessExpiry', 'oldRefreshRejectedUnchanged', 'logoutRefreshRejectedUnchanged'];
const material = [...Object.values(account), invalidPassword, verification, a1, r1, a2, r2, body, 'PRIVATE_RAW'];
const rawError = () => new Error(material.join(' '));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const binding = () => ({ run: '20261030040000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222', operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'Q'.repeat(43) });
const fixtures = [];
afterEach(async () => { for (const f of fixtures.splice(0)) { for (const restore of f.restore) restore(); if (f.attachment) { await f.attachment.close(); check(f.capture.captureSummary().sourceComplete, 'FAKE_CAPTURE_SOURCE_CLOSED'); } } });
function fixture(config = {}) {
  const state = { alive: true, healthy: true, frames: [], replies: 0, last: null, phase: 'INPUTS', registerSeq: 0, actionSeq: 0, events: [], oracle: null, onSend: null, beforeReply: null };
  const counts = Object.fromEntries(kinds.map(k => [k, 0])), assigned = config.account ?? account, negative = config.invalidPassword ?? invalidPassword, verif = config.verification ?? verification;
  const originalBinding = binding();
  const wire = { async send(frame) { state.last = frame; state.frames.push(frame); state.events.push('send'); if (state.onSend) await state.onSend(frame); },
    async next(timeout) {
      check(timeout === 5000, 'EXISTING_FINITE_ACK_READ'); state.replies++; const frame = state.last; let ack;
      if (!frame.op) {
        check(Object.keys(frame).sort().join() === Object.keys(originalBinding).sort().join() && Object.keys(originalBinding).every(k => originalBinding[k] === frame[k]), 'EXACT_AUTH_BINDING');
        ack = { schema: 1, ok: true, caseId: 'SESSION', source: 'USER', account: assigned, invalidPassword: negative, verification: verif, apiOrigin };
      } else if (frame.op === 'register-known') {
        check(Object.keys(frame).sort().join() === [...Object.keys(originalBinding), 'op', 'caseId', 'phase', 'seq', 'kind', 'value'].sort().join(), 'CLOSED_REGISTRATION_FRAME');
        check(Object.keys(originalBinding).every(k => originalBinding[k] === frame[k]) && frame.caseId === 'SESSION' && frame.phase === state.phase && frame.seq === ++state.registerSeq && kinds.includes(frame.kind), 'INDEPENDENT_REGISTER_SEQUENCE_AND_PHASE');
        counts[frame.kind]++; ack = { schema: 1, ok: true, seq: frame.seq, kind: frame.kind, counts: { ...counts } };
      } else {
        check(Object.keys(frame).sort().join() === [...Object.keys(originalBinding), 'op', 'caseId', 'source', 'seq', 'action'].sort().join(), 'CLOSED_ACTION_FRAME');
        check(Object.keys(originalBinding).every(k => originalBinding[k] === frame[k]) && frame.op === 'session' && frame.caseId === 'SESSION' && frame.source === 'USER'
          && frame.seq === ++state.actionSeq && frame.action === actions[frame.seq - 1], 'INDEPENDENT_ACTION_SEQUENCE');
        if (state.oracle) await state.oracle(frame.action);
        if (frame.action === 'inputs-complete') state.phase = 'TOKENS';
        ack = { schema: 1, ok: true, seq: frame.seq, action: frame.action };
      }
      if (state.beforeReply) await state.beforeReply(frame);
      if (config.transform) ack = config.transform(ack, frame); state.events.push('reply'); return ack;
    }, healthy: () => state.healthy };
  const options = { wire, binding: originalBinding, origin, capture: undefined, active: () => state.alive };
  const authOptions = () => ({ wire, binding: originalBinding, origin, active: options.active });
  const f = { state, capture: undefined, context: undefined, attachment: undefined, options, restore: [],
    open: overrides => createPrivacySessionBroker({ ...options, ...overrides }),
    session: overrides => openPrivacyUserSession({ ...authOptions(), ...overrides }),
    claim: (session, overrides) => claimPrivacyUserSession({ session, ...authOptions(), ...overrides }),
    makeCapture() { check(!f.capture, 'ONE_LATE_BROWSER_CAPTURE_IN_FAKE_OWNER');
      f.capture = new PrivacyBrowserCapture(); f.context = new EventEmitter(); f.context.pages = () => []; f.context.close = async () => f.context.emit('close'); f.attachment = f.capture.attach(f.context); options.capture = f.capture;
      f.context.emit('console', { args: () => [], text: () => 'ordinary session broker diagnostic', type: () => 'log', location: () => ({ url: '', line: 0, column: 0 }) }); return f.capture;
    } };
  if (!config.deferCapture) f.makeCapture(); fixtures.push(f); return f;
}
function sequence(cap, tokens = [a1, r1, a2, r2]) {
  return [() => cap.remember.remember('email', cap.account.email), () => cap.remember.remember('password', cap.account.password),
    () => cap.remember.remember('password', cap.invalidPassword), () => cap.remember.remember('body', JSON.stringify({ email: cap.account.email, password: cap.invalidPassword })),
    async () => { await cap.broker.inputsComplete(); cap.remember.expectTokens(); }, () => cap.remember.remember('verification', cap.verification),
    () => cap.remember.remember('access', tokens[0]), () => cap.remember.remember('refresh', tokens[1]), () => cap.broker.advanceAccessExpiry(),
    () => cap.remember.remember('access', tokens[2]), () => cap.remember.remember('refresh', tokens[3]), () => cap.broker.oldRefreshRejectedUnchanged(), () => cap.broker.logoutRefreshRejectedUnchanged()];
}
async function prefix(cap, n = 13, tokens) { for (const work of sequence(cap, tokens).slice(0, n)) await work(); }
async function rejected(work) { let error; try { await work(); } catch (e) { error = e; }
  check(error instanceof Error && error.message === 'PRIVACY_SESSION_BRIDGE_REJECTED' && !error.cause, 'FINITE_BROKER_CODE_ONLY');
  check(material.every(v => !JSON.stringify({ message: error.message, stack: error.stack }).includes(v)), 'NO_PRIVATE_DIAGNOSTIC'); return error;
}
async function sticky(f, cap, work) { await rejected(work); const sent = f.state.frames.length; await rejected(() => cap.broker.logoutRefreshRejectedUnchanged());
  check(f.state.frames.length === sent && cap.status().state === 'INVALID', 'FIRST_FAULT_STICKY_NO_MORE_WIRE_IO'); }

function pageModel(f, config = {}) {
  const http = new EventEmitter(), events = [], p = { alive: true, route: '', email: '', password: '', login: 0, expired: false, completed: {}, requests: [], responses: [], aux: [], searches: 0 };
  const emit = (name, verb, path, status, value, auth = null, payload = null) => {
    const selected = config.phase === name; if (selected && Object.hasOwn(config, 'status')) status = config.status; if (selected && Object.hasOwn(config, 'body')) value = config.body;
    const request = { url: () => (selected && config.foreign ? origin : apiOrigin) + path, method: () => verb, headers: () => auth ? { authorization: auth } : {},
      postData: () => selected && Object.hasOwn(config, 'postData') ? config.postData : payload };
    p.requests.push({ name, request }); http.emit('request', request);
    const response = { url: request.url, request: () => selected && config.clone ? { ...request } : request, status: () => status,
      async json() { events.push('json:' + name); return value; }, async finished() { events.push('finished:' + name); p.completed[name] = true; return null; } };
    p.responses.push({ name, response }); http.emit('response', response); return status;
  };
  const deny = message => ({ status: 401, code: 'AUTHENTICATION_FAILED', message, errors: {} });
  const click = async (name, options) => {
    check(options.timeout === 15000 && Object.keys(options).length === 1, 'STRICT_ORIGINAL_SDK_CLICK'); events.push('click:' + name);
    if (name === 'Iniciar Sesión') {
      check(p.route === '/iniciar-sesion' && p.email === account.email); p.login++;
      if (p.login === 1) { check(p.password === invalidPassword); emit('negative', 'POST', '/api/auth/login', 401, deny('Autenticación inválida'), null, body); }
      else { check(p.password === account.password); const status = emit('login', 'POST', '/api/auth/login', 200, { access: a1, refresh: r1, role: 'USER' }, null, JSON.stringify(account));
        if (status === 200) { p.route = '/dashboard/clientes'; emit('companies', 'GET', '/api/companies?page=0&size=1000', 200, { content: [] }, 'Bearer ' + a1); emit('clients', 'GET', '/api/clients?page=0&size=10', 200, { content: [] }, 'Bearer ' + a1); } }
    } else { check(name === 'Cerrar sesión'); emit('logout', 'POST', '/api/auth/logout', 204, {}, null, JSON.stringify({ refresh: r2 })); p.route = '/iniciar-sesion'; }
  };
  const page = { on: (name, fn) => { events.push('on:' + name); http.on(name, fn); }, off: (name, fn) => { events.push('off:' + name); http.off(name, fn); },
    async goto(url, options) { check(url === origin + '/iniciar-sesion' && options.timeout === 15000); p.route = '/iniciar-sesion'; },
    async waitForURL(url, options) { check(url === origin + p.route && options.timeout === 15000, 'OBSERVED_FAKE_ROUTE'); },
    locator(selector) { if (selector.startsWith('[formcontrolname=')) return { async fill(value, options) { check(options.timeout === 15000); if (selector.includes('email')) p.email = value; else p.password = value; } };
      check(selector === '.auth-card [role="alert"] .small'); return { async waitFor() {}, async textContent() { return 'Autenticación inválida'; } }; },
    getByRole(role, options) {
      if (role === 'heading') { check(options.name === 'Clientes' && options.exact === true); return { async waitFor() { check(p.route === '/dashboard/clientes'); } }; }
      check(role === 'button' && options === undefined); return { filter(value) { const regex = value.hasText;
        check(regex instanceof RegExp && regex.source.startsWith('^\\s*') && regex.source.endsWith('\\s*$'), 'DOM_ANCHORED_LABEL_NOT_ACCESSIBLE_GLYPH');
        const names = ['Iniciar Sesión', 'Cerrar sesión'].filter(n => regex.test('\n ' + n.replaceAll(' ', ' \n ') + ' ')); check(names.length === 1); return { click: options => click(names[0], options) }; } };
    },
    getByPlaceholder(label, options) { check(label === 'Buscar por cliente o responsable...' && options.exact === true); return { async fill(value, options) {
      check(value === 'SessionProbe' && options.timeout === 15000 && p.expired && p.completed.companies && p.completed.clients && ++p.searches === 1, 'ONLY_ONE_SEARCH_AFTER_CLOCK_AND_INITIAL_BODIES');
      const path = '/api/clients/search?query=SessionProbe&page=0&size=10'; emit('expired', 'GET', path, 401, deny('Autenticación requerida'), 'Bearer ' + a1);
      const status = emit('refresh', 'POST', '/api/auth/refresh', 200, { access: a2, refresh: r2, role: 'USER' }, null, JSON.stringify({ refresh: r1 }));
      if (status === 200) emit('retry', 'GET', path, 200, { content: [] }, 'Bearer ' + a2);
    } }; },
  };
  f.state.oracle = action => { events.push('oracle:' + action);
    if (action === 'advance-access-expiry') { check(p.completed.companies && p.completed.clients); p.expired = true; }
    if (action === 'old-refresh-rejected-unchanged') p.aux.push('OLD_REFRESH_REJECTED_FAKE');
    if (action === 'logout-refresh-rejected-unchanged') { check(p.route === '/iniciar-sesion'); p.aux.push('LOGOUT_REFRESH_REJECTED_FAKE'); }
  };
  return { p, page, http, events, async run(cap) { return runPrivacyBrowserSession({ page, origin, apiOrigin: cap.apiOrigin(), account: cap.account, invalidPassword: cap.invalidPassword, verification: cap.verification,
    remember: cap.remember, broker: cap.broker, active: () => p.alive && f.state.alive }); } };
}

test('SESSION broker import is inert with exactly direct open claim exports and no runtime ownership or early privacy evaluation', async () => {
  const mod = await import('./qa-privacy-browser-session-broker.mjs?inert'); check(Object.keys(mod).sort().join() === 'claimPrivacyUserSession,createPrivacySessionBroker,openPrivacyUserSession');
  const source = await readFile(new URL('./qa-privacy-browser-session-broker.mjs', import.meta.url), 'utf8'); check(!/process\.|spawn|createServer|createConnection|writeFile|console\.|\.seal\(|\.evaluate\(|localStorage/.test(source));
});
test('SESSION broker nominal AUTH separate thirteen dispatches nine registrations four actions independent sequences remain OPEN capture', async () => {
  const f = fixture(), cap = await f.open(); await prefix(cap); const s = cap.status();
  check(f.state.frames.length === 14 && f.state.registerSeq === 9 && f.state.actionSeq === 4 && s.actions === 4 && s.registrations === 9 && s.phase === 'TOKENS' && s.state === 'OBSERVED' && !s.busy);
  check(s.scope === 'SESSION_BROKER_ONLY' && s.c3 === 'INCOMPLETE' && !s.passed && !s.controlPassed && !s.privacyVerified && Object.isFrozen(s));
  const regs = f.state.frames.filter(row => row.op === 'register-known'); check(regs.map(row => row.kind).join() === 'EMAIL,PASSWORD,PASSWORD,BODY,VERIFICATION,ACCESS,REFRESH,ACCESS,REFRESH'
    && regs.every((row, i) => row.seq === i + 1 && row.phase === (i < 4 ? 'INPUTS' : 'TOKENS')) && regs[3].value === body && regs[4].value === verification);
  const c = f.capture.secretSummary(); check(c.counts.email === 1 && c.counts.password === 2 && c.counts.body === 1 && c.counts.verification === 1 && c.counts.access === 2 && c.counts.refresh === 2 && !c.sealed && !c.complete);
});
test('SESSION capability is frozen private shape compatible with core but status carries metadata not values or END', async () => {
  const f = fixture(), cap = await f.open(); check(Object.isFrozen(cap) && Object.isFrozen(cap.remember) && Object.isFrozen(cap.broker) && Object.isFrozen(cap.account)
    && JSON.stringify(cap) === '{}' && JSON.stringify(cap.remember) === '{}' && JSON.stringify(cap.broker) === '{}' && cap.apiOrigin() === apiOrigin);
  check(Object.getOwnPropertyNames(cap).sort().join() === 'account,apiOrigin,broker,invalidPassword,remember,status,stop,verification'
    && material.every(value => !JSON.stringify(cap.status()).includes(value)) && !Object.hasOwn(cap.status(), 'closed'));
});
test('SESSION AUTH exact schema case source assigned fields reject false missing extras roles or malformed verification', async () => {
  for (const change of [r => ({ ...r, ok: false }), r => ({ ...r, caseId: 'AUTH_MAIL' }), r => ({ ...r, source: 'ADMIN' }), r => ({ ...r, extra: true }), r => ({ ...r, verification: 'short' }), r => ({ ...r, account: { ...account, role: 'USER' } }), r => { const { verification, ...other } = r; return other; }]) {
    const f = fixture({ transform: (reply, frame) => !frame.op ? change(reply) : reply }); await rejected(() => f.open()); check(f.state.frames.length === 1);
  }
});
test('SESSION binding and option shapes are closed immutable by identity before wire IO', async () => {
  for (const overrides of [{ profile: 'SESSION' }, { origin: origin + '/' }, { binding: { ...binding(), source: 'USER' } }, { binding: { ...binding(), nonce: 'short' } }, { binding: { ...binding(), session: 'wrong' } }]) {
    const f = fixture(); await rejected(() => f.open(overrides)); check(f.state.frames.length === 0);
  }
});
test('SESSION AUTH credentials negative password and API origin follow existing DTO bounds without optional selectors', async () => {
  for (const change of [r => ({ ...r, invalidPassword: account.password }), r => ({ ...r, invalidPassword: 'x'.repeat(51) }), r => ({ ...r, account: { ...account, email: 'invalid' } }), r => ({ ...r, apiOrigin: origin }), r => ({ ...r, apiOrigin: 'http://127.0.0.1:8080' })]) {
    await rejected(() => fixture({ transform: (r, f) => f.op ? r : change(r) }).open());
  }
});
test('SESSION four INPUTS enforce exact order assigned values and no BODY from good login or extra arguments', async () => {
  for (let i = 0; i < 4; i++) { const f = fixture(), cap = await f.open(); await prefix(cap, i); await sticky(f, cap, () => cap.remember.remember(i === 0 ? 'password' : 'email', 'wrong-assigned-private-input')); }
  const f = fixture(), cap = await f.open(); await prefix(cap, 3); await sticky(f, cap, () => cap.remember.remember('body', JSON.stringify(account)));
  const extra = fixture(), c = await extra.open(); await sticky(extra, c, () => c.remember.remember('email', account.email, 'INPUTS'));
});
test('SESSION BODY vectors retain JSON email password order Unicode quotes backslash control escaping for future Java parity', async () => {
  for (const [email, negative] of [['ñ@example.invalid', 'Bad-quote"slash\\pwd'], ['u@example.invalid', 'Bad-tab\tback\bform\fpwd'], ['emoji@example.invalid', 'Bad-😀-\u001f-pwd']]) {
    const f = fixture({ account: { ...account, email }, invalidPassword: negative }), cap = await f.open(); await prefix(cap, 4);
    const original = f.state.frames.at(-1).value; check(original === JSON.stringify({ email, password: negative }) && original.startsWith('{"email":') && !original.includes('"role"'), 'ORDERED_FUNCTIONAL_NEGATIVE_BODY_VECTOR');
  }
});
test('SESSION genuine registration ACK sequence kind six counts ok and exact fields gate every original before later progression', async () => {
  const mutations = [a => ({ ...a, seq: a.seq + 1 }), a => ({ ...a, kind: 'OTHER' }), a => ({ ...a, counts: { ...a.counts, BODY: a.counts.BODY + 1 } }), a => ({ ...a, ok: false }), a => ({ ...a, extra: true })];
  for (const target of [1, 4, 5, 6, 7, 8, 9]) for (const mutation of mutations) {
    const f = fixture({ transform: (reply, frame) => frame.op === 'register-known' && frame.seq === target ? mutation(reply) : reply }), cap = await f.open();
    await rejected(() => prefix(cap)); check(cap.status().state === 'INVALID' && !f.capture.secretSummary().sealed && f.state.registerSeq === target);
  }
});
test('SESSION inputsComplete ACK precedes one expectTokens transition and never admits verification early or twice', async () => {
  const f = fixture(), cap = await f.open(); await prefix(cap, 4); await cap.broker.inputsComplete(); cap.remember.expectTokens(); await sticky(f, cap, () => cap.remember.expectTokens());
  const early = fixture(), c = await early.open(); await prefix(c, 4); await sticky(early, c, () => c.remember.expectTokens());
  const missing = fixture(), m = await missing.open(); await prefix(m, 4); await sticky(missing, m, () => m.remember.remember('verification', verification));
});
test('SESSION VERIFICATION is exact original AUTH assignment and required before any ACCESS string registration', async () => {
  for (const [kind, value] of [['verification', 'W'.repeat(48)], ['access', a1]]) { const f = fixture(), cap = await f.open(); await prefix(cap, 5); await sticky(f, cap, () => cap.remember.remember(kind, value)); }
});
test('SESSION auth prefix may stop after one opaque original string without pair role JWT prefilter or nominal action', async () => {
  const f = fixture(), cap = await f.open(); await prefix(cap, 6); const opaque = 'not-a-jwt-but-original-string'; await cap.remember.remember('access', opaque);
  check(f.state.registerSeq === 6 && f.capture.secretSummary().counts.access === 1 && f.state.frames.at(-1).value === opaque);
  await sticky(f, cap, () => cap.broker.advanceAccessExpiry());
});
test('SESSION repeated rotation originals are registered ACKed without erasure but nominal action denies identical access or refresh', async () => {
  for (const tokens of [[a1, r1, a1, r2], [a1, r1, a2, r1], [a1, r1, a1, r1]]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, 11, tokens);
    check(f.state.registerSeq === 9 && cap.status().registrations === 9 && f.state.actionSeq === 2, 'REPEATED_ORIGINALS_ACKED_BEFORE_NOMINAL_ROTATION_CHECK');
    await sticky(f, cap, () => cap.broker.oldRefreshRejectedUnchanged());
  }
});
test('SESSION actions are once-only source-fixed hooks without free token SQL route Clock duration or out-of-order calls', async () => {
  for (let i = 0; i < 4; i++) { const f = fixture(), cap = await f.open(); await sticky(f, cap, () => cap.broker[names[i]](i === 1 ? 7261 : 'PRIVATE_RAW')); }
  const f = fixture(), cap = await f.open(); await prefix(cap, 8); await sticky(f, cap, () => cap.broker.logoutRefreshRejectedUnchanged());
});
test('SESSION action ACK exact seq action schema ok fields are independent of registration counters', async () => {
  for (const target of [1, 2, 3, 4]) for (const mutation of [a => ({ ...a, seq: 99 }), a => ({ ...a, action: 'other' }), a => ({ ...a, ok: false }), a => ({ ...a, schema: 2 }), a => ({ ...a, token: 'PRIVATE_RAW' })]) {
    const f = fixture({ transform: (reply, frame) => frame.op === 'session' && frame.seq === target ? mutation(reply) : reply }), cap = await f.open(); await rejected(() => prefix(cap)); check(cap.status().state === 'INVALID' && f.state.actionSeq === target);
  }
});
test('SESSION exclusive busy rejects reentrancy while retaining original pending ACK until it settles', async () => {
  const f = fixture(), cap = await f.open(), hold = deferred(), entered = deferred(); let done = false;
  f.state.beforeReply = async frame => { if (frame.kind === 'EMAIL') { entered.resolve(); await hold.promise; } };
  const work = rejected(() => cap.remember.remember('email', account.email)).then(() => { done = true; });
  try { await entered.promise; await rejected(() => cap.remember.remember('password', account.password)); check(!done && cap.status().busy && f.state.frames.length === 2);
    hold.resolve(); await work; check(!cap.status().busy && f.capture.secretSummary().counts.email === 1);
  } finally { hold.resolve(); await work; }
});
test('SESSION wire and capture claims reserve before AUTH await and duplicate or racing creators never send a second AUTH', async () => {
  const f = fixture(), hold = deferred(), entered = deferred(); f.state.onSend = async frame => { if (!frame.op) { entered.resolve(); await hold.promise; } };
  const work = f.open(); try { await entered.promise; await rejected(() => f.open());
    let sends = 0; await rejected(() => f.open({ wire: { send: async () => { sends++; }, next: async () => ({}), healthy: () => true } }));
    check(sends === 0 && f.state.frames.length === 1); hold.resolve(); const cap = await work; await prefix(cap); await rejected(() => f.open());
  } finally { hold.resolve(); await work; }
});
test('SESSION mutations of original binding wire methods or health during send reply and idle revoke all future IO', async () => {
  for (const mutate of [f => { f.options.binding.nonce = 'R'.repeat(43); }, f => { f.options.wire.next = async () => ({}); }, f => { f.state.healthy = false; }]) {
    const f = fixture(), cap = await f.open(); mutate(f); await sticky(f, cap, () => cap.remember.remember('email', account.email));
  }
  const f = fixture(), cap = await f.open(); f.state.beforeReply = frame => { if (frame.kind === 'BODY') f.options.binding.operation = '55555555-5555-4555-8555-555555555555'; }; await rejected(() => prefix(cap)); check(cap.status().state === 'INVALID');
});
test('SESSION capture genuine intrinsics and exact staged unique kind counts reject overrides injection or prepopulated registries', async () => {
  const pre = fixture(); pre.capture.registerSecret('email', account.email); await rejected(() => pre.open()); check(pre.state.frames.length === 0);
  for (const key of ['secretSummary', 'captureSummary', 'registerSecret', 'sealSecrets']) {
    const f = fixture(), cap = await f.open(); Object.defineProperty(f.capture, key, { value: () => ({}), configurable: true });
    f.restore.push(() => { delete f.capture[key]; }); await sticky(f, cap, () => cap.remember.remember('email', account.email)); delete f.capture[key];
  }
  const injected = fixture(), c = await injected.open(); injected.capture.registerSecret('body', 'injected-private-body'); await sticky(injected, c, () => c.remember.remember('email', account.email));
});
test('SESSION STOP during pending original registration send waits settlement and never starts next ACK read', async () => {
  const f = fixture(), cap = await f.open(), hold = deferred(), entered = deferred(); let done = false;
  f.state.onSend = async frame => { if (frame.kind === 'EMAIL') { entered.resolve(); await hold.promise; } };
  const work = rejected(() => cap.remember.remember('email', account.email)).then(() => { done = true; });
  try { await entered.promise; cap.stop(); await tick(); check(!done && cap.status().busy && f.state.replies === 1); hold.resolve(); await work;
    check(f.state.replies === 1 && f.capture.secretSummary().counts.email === 1); } finally { hold.resolve(); await work; }
});
test('SESSION STOP during pending original next ACK retains operation until settlement and denies later actions without forgetting capture', async () => {
  const f = fixture(), cap = await f.open(), hold = deferred(), entered = deferred(); let done = false;
  f.state.beforeReply = async frame => { if (frame.kind === 'EMAIL') { entered.resolve(); await hold.promise; } };
  const work = rejected(() => cap.remember.remember('email', account.email)).then(() => { done = true; });
  try { await entered.promise; f.state.alive = false; await tick(); check(!done); hold.resolve(); await work; await rejected(() => cap.broker.inputsComplete());
    check(f.capture.secretSummary().counts.email === 1 && f.state.frames.length === 2); } finally { hold.resolve(); await work; }
});
test('SESSION AUTH pending original send or reply STOP is terminal once settled without retry or replacement proof', async () => {
  for (const at of ['send', 'reply']) { const f = fixture(), hold = deferred(), entered = deferred(); let done = false;
    f.state[at === 'send' ? 'onSend' : 'beforeReply'] = async frame => { if (!frame.op) { entered.resolve(); await hold.promise; } };
    const work = rejected(() => f.open()).then(() => { done = true; });
    try { await entered.promise; f.state.alive = false; await tick(); check(!done); hold.resolve(); await work; check(f.state.frames.length === 1); await rejected(() => f.open()); }
    finally { hold.resolve(); await work; }
  }
});
test('SESSION native thrown errors or malicious error Proxy never expose messages causes raw frames or execute error accessors', async () => {
  let reads = 0; const trap = () => { reads++; throw rawError(); }, proxy = new Proxy({}, { get: trap, ownKeys: trap, getPrototypeOf: trap });
  for (const thrown of [rawError(), proxy]) { const f = fixture(); f.state.onSend = () => { throw thrown; }; await rejected(() => f.open()); }
  const f = fixture(), cap = await f.open(); f.state.beforeReply = () => { throw proxy; }; await sticky(f, cap, () => cap.remember.remember('email', account.email)); check(reads === 0);
});
test('SESSION getters Proxy AUTH account data binding transport and capture are rejected without untrusted property reads', async () => {
  // Async transport Promise resolution probes then before broker admission; this is not a broker metadata read.
  let reads = 0; const trap = () => { reads++; throw rawError(); }, proxy = new Proxy({}, { get: (_target, key) => key === 'then' ? undefined : trap(), ownKeys: trap, getPrototypeOf: trap });
  for (const key of ['binding', 'wire', 'capture']) await rejected(() => fixture().open({ [key]: proxy }));
  const f = fixture({ transform: (reply, frame) => frame.op ? reply : proxy }); await rejected(() => f.open());
  const getter = { ...account }; Object.defineProperty(getter, 'password', { get: trap, enumerable: true }); await rejected(() => fixture({ account: getter }).open());
  const wire = { next: async () => ({}), healthy: () => true }; Object.defineProperty(wire, 'send', { get: trap, enumerable: true }); await rejected(() => fixture().open({ wire })); check(reads === 0);
});
test('SESSION genuine Remember enforces primitive escaped UTF8 frame bound before capturing or sending invalid auth value', async () => {
  for (const value of [null, 123, new String(a1), '\ud800'.repeat(8), '😀'.repeat(1000), 'x'.repeat(4096)]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, 6); const sent = f.state.frames.length; await sticky(f, cap, () => cap.remember.remember('access', value));
    check(f.state.frames.length === sent && f.capture.secretSummary().counts.access === 0, 'NO_FRAME_OR_CAPTURE_EFFECT_ON_INVALID_PRIMITIVE_OR_FRAME');
  }
});
test('SESSION broker and genuine existing core compose nominally with FAKE Page HTTP Java Clock SQL SMTP no socket or real AUX', async () => {
  const f = fixture(), cap = await f.open(), p = pageModel(f), result = await p.run(cap);
  check(result.state === 'SESSION_SEQUENCE_OBSERVED' && result.counts.functional === 6 && result.counts.assertions === 4 && result.counts.browser === 8 && result.counts.responses === 8 && result.counts.auxiliary === null);
  check(f.state.frames.length === 14 && cap.status().state === 'OBSERVED' && p.p.aux.length === 2 && p.p.searches === 1 && p.http.listenerCount('request') + p.http.listenerCount('response') === 0);
  check(result.c3 === 'INCOMPLETE' && !result.passed && !result.controlPassed && !result.privacyVerified && !f.capture.secretSummary().sealed);
});
test('SESSION core unexpected auth status or role retains admitted originals ACKed prefix through broker before denial without nominal action', async () => {
  for (const phase of ['negative', 'login', 'refresh']) for (const status of [403, 429]) {
    const f = fixture(), cap = await f.open(), p = pageModel(f, { phase, status, body: { access: phase === 'refresh' ? a2 : a1, refresh: phase === 'refresh' ? r2 : r1, role: 'OTHER' } });
    let error; try { await p.run(cap); } catch (e) { error = e; }
    check(error instanceof Error && error.message === 'SESSION_STATUS' && cap.status().registrations === (phase === 'refresh' ? 9 : 7)
      && cap.status().actions === (phase === 'refresh' ? 2 : 1) && p.http.listenerCount('request') + p.http.listenerCount('response') === 0, 'AUTH_ORIGINAL_PREFIX_ACKED_NO_NEXT_NOMINAL_HOOK');
  }
});
test('SESSION composition still demands original negative Request postData not just preregistered BODY or foreign response metadata', async () => {
  for (const config of [{ phase: 'negative', postData: body + ' ' }, { phase: 'negative', postData: JSON.stringify(account) }, { phase: 'login', clone: true }, { phase: 'refresh', foreign: true }]) {
    const f = fixture(), cap = await f.open(), p = pageModel(f, config); let error; try { await p.run(cap); } catch (e) { error = e; }
    check(error instanceof Error && error.message === 'SESSION_HTTP' && cap.status().state !== 'OBSERVED' && p.http.listenerCount('request') + p.http.listenerCount('response') === 0);
  }
});
test('SESSION contract source pins preserve Java registration frames writer parity TTL source and core four hooks without executing Java', async () => {
  const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
  const [protocol, bridge, core, jwt, props] = await Promise.all(['backend/src/test/java/com/Guimero/GestionTotal/BusinessBrowserProtocol.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyAdminAuthMailBridge.java', 'scripts/qa-privacy-browser-session.mjs',
    'backend/src/main/java/com/Guimero/GestionTotal/Security/JwtService.java', 'backend/src/main/resources/application.properties'].map(read));
  check(protocol.includes('enum PrivacyFlow { AUTH_MAIL, SESSION, CONTACT_LIMIT }') && protocol.includes('"op","caseId","phase","seq","kind","value"') && protocol.includes('registry.register(kind, value)'));
  check(bridge.includes('import com.fasterxml.jackson.core.json.JsonWriteFeature;') && bridge.includes('JSON.writer().without(JsonWriteFeature.WRITE_HEX_UPPER_CASE).writeValueAsString(login)') && core.includes('counts.assertions===4') && core.includes("await register('body',negativeBody)"));
  check(jwt.includes('now.plusMillis(expiration)') && props.includes('access-token-expiration=7200000') && props.includes('refresh-token-expiration=172800000'));
});
test('SESSION staging opens AUTH without any capture Remember or exposed credentials and returns only private PREPARED metadata', async () => {
  const f = fixture({ deferCapture: true }), session = await f.session();
  check(!f.capture && !f.attachment && f.state.frames.length === 1 && f.state.registerSeq === 0 && session.apiOrigin() === apiOrigin);
  check(Object.isFrozen(session) && JSON.stringify(session) === '{}' && Object.getOwnPropertyNames(session).sort().join() === 'apiOrigin,status,stop');
  check(session.status().state === 'PREPARED' && session.status().c3 === 'INCOMPLETE' && material.every(v => !JSON.stringify(session.status()).includes(v)));
});
test('SESSION staging reserves original wire before AUTH await rejects duplicate attempts and detects binding mutation before ACK read', async () => {
  const f = fixture({ deferCapture: true }), hold = deferred(), entered = deferred(); f.state.onSend = async () => { entered.resolve(); await hold.promise; };
  const work = rejected(() => f.session());
  try { await entered.promise; await rejected(() => f.session()); f.options.binding.nonce = 'R'.repeat(43); hold.resolve(); await work;
    check(f.state.frames.length === 1 && f.state.replies === 0 && !f.capture); } finally { hold.resolve(); await work; }
});
test('SESSION claim requires original WeakMap capability wire binding origin identity and cannot clone or consume twice', async () => {
  for (const make of [() => ({ session: {} }), f => ({ wire: { ...f.options.wire } }), f => ({ binding: { ...f.options.binding } }), () => ({ origin: origin + '/' })]) {
    const f = fixture({ deferCapture: true }), session = await f.session(); await rejected(() => f.claim(session, make(f))); check(!f.capture && f.state.frames.length === 1);
  }
  const f = fixture({ deferCapture: true }), session = await f.session(), claim = f.claim(session); await rejected(() => f.claim(session)); await rejected(() => claim.apiOrigin());
  check(session.status().state === 'INVALID' && f.state.frames.length === 1);
});
test('SESSION claim consumes proof before source callback and exposes only private apiOrigin stop attachCapture', async () => {
  const f = fixture({ deferCapture: true }), session = await f.session(); let observed;
  const claim = f.claim(session, { active: () => { observed = session.status().state; return true; } });
  check(observed === 'CONSUMED' && Object.isFrozen(claim) && JSON.stringify(claim) === '{}' && Object.getOwnPropertyNames(claim).sort().join() === 'apiOrigin,attachCapture,stop');
  check(claim.apiOrigin() === apiOrigin && !f.capture && f.state.registerSeq === 0);
  const reentrant = fixture({ deferCapture: true }), original = await reentrant.session(); let cycle = false, calls = 0, guarded;
  guarded = reentrant.claim(original, { active: () => { calls++; if (cycle) { try { guarded.apiOrigin(); } catch {} } return true; } });
  const before = calls; cycle = true; await rejected(() => guarded.apiOrigin());
  check(calls === before + 1 && original.status().state === 'INVALID' && reentrant.state.frames.length === 1, 'ABSORBED_REENTRY_NEVER_INVOKES_NEXT_ACTIVITY');
});
test('SESSION attachment reservation precedes its await and repeated attach cannot create another Remember or reauthenticate', async () => {
  const f = fixture({ deferCapture: true }), session = await f.session(), claim = f.claim(session), capture = f.makeCapture();
  const first = rejected(() => claim.attachCapture(capture)); await rejected(() => claim.attachCapture(capture)); await first;
  check(f.state.frames.length === 1 && f.state.registerSeq === 0 && f.capture.secretSummary().values === 0 && session.status().state === 'INVALID');
});
test('SESSION attach rejects forged nonfresh or overridden genuine captures and never permits a replacement after failure', async () => {
  for (const mode of ['clone', 'proxy', 'nonempty', 'override']) {
    const f = fixture({ deferCapture: true }), session = await f.session(), claim = f.claim(session), cap = f.makeCapture(); let supplied = cap;
    if (mode === 'clone') supplied = Object.create(cap); if (mode === 'proxy') supplied = new Proxy({}, {});
    if (mode === 'nonempty') cap.registerSecret('email', account.email);
    if (mode === 'override') { Object.defineProperty(cap, 'captureSummary', { value: () => ({}), configurable: true }); f.restore.push(() => { delete cap.captureSummary; }); }
    await rejected(() => claim.attachCapture(supplied)); if (mode === 'override') delete cap.captureSummary;
    await rejected(() => claim.attachCapture(cap)); check(f.state.frames.length === 1 && f.state.registerSeq === 0);
  }
});
test('SESSION staged capture cannot be stolen by another direct wire and direct pre AUTH capture race remains exclusive', async () => {
  const f = fixture({ deferCapture: true }), session = await f.session(), claim = f.claim(session), capture = f.makeCapture(), cap = await claim.attachCapture(capture);
  const other = fixture(); await rejected(() => other.open({ capture })); check(other.state.frames.length === 0); await prefix(cap); check(cap.status().state === 'OBSERVED');
  const direct = fixture(), hold = deferred(), entered = deferred(); direct.state.onSend = async frame => { if (!frame.op) { entered.resolve(); await hold.promise; } };
  const work = direct.open(); try { await entered.promise; const race = fixture(); await rejected(() => race.open({ capture: direct.capture })); check(race.state.frames.length === 0);
    hold.resolve(); await prefix(await work); } finally { hold.resolve(); await work; }
});
test('SESSION staged AUTH before late capture composes same genuine core six four and identical thirteen dispatch protocol as direct API', async () => {
  const staged = fixture({ deferCapture: true }), session = await staged.session(), claim = staged.claim(session); check(!staged.capture);
  const capture = staged.makeCapture(), cap = await claim.attachCapture(capture), page = pageModel(staged), result = await page.run(cap);
  check(capture === staged.capture && result.counts.functional === 6 && result.counts.assertions === 4 && cap.status().registrations === 9 && staged.state.frames.length === 14 && !capture.secretSummary().sealed);
  const direct = fixture(), directCap = await direct.open(); await prefix(directCap);
  check(JSON.stringify(staged.state.frames) === JSON.stringify(direct.state.frames), 'SAME_AUTH_PLUS_THIRTEEN_EXACT_FRAME_SEQUENCE_NO_PHASE_DRIFT');
});
test('SESSION staged STOP during original AUTH ACK waits settlement without a capture then old proof cannot reactivate', async () => {
  const f = fixture({ deferCapture: true }), hold = deferred(), entered = deferred(); let done = false;
  f.state.beforeReply = async () => { entered.resolve(); await hold.promise; };
  const work = rejected(() => f.session()).then(() => { done = true; });
  try { await entered.promise; f.state.alive = false; await tick(); check(!done && !f.capture); hold.resolve(); await work; f.state.alive = true; await rejected(() => f.session()); check(f.state.frames.length === 1); }
  finally { hold.resolve(); await work; }
  const stopped = fixture({ deferCapture: true }), session = await stopped.session(); session.stop(); check(session.status().state === 'STOPPED'); await rejected(() => stopped.claim(session));
});
test('SESSION STOP during attachment microtask settles creation without registering inputs or allowing UI and keeps claim consumed', async () => {
  const f = fixture({ deferCapture: true }), session = await f.session(); let stopOnAttach = false, claim;
  claim = f.claim(session, { active: () => { if (stopOnAttach) queueMicrotask(() => claim.stop()); return true; } }); stopOnAttach = true;
  const capture = f.makeCapture(); let done = false; const work = rejected(() => claim.attachCapture(capture)).then(() => { done = true; });
  check(!done); await work; stopOnAttach = false; await rejected(() => claim.apiOrigin()); await rejected(() => f.claim(session));
  check(done && capture.secretSummary().values === 0 && f.state.frames.length === 1 && session.status().state === 'INVALID');
});
test('SESSION staging enforces anti getter Proxy functions and retains pre registration sink data without sealing or claiming source completeness', async () => {
  let reads = 0; const trap = () => { reads++; throw rawError(); }, proxy = new Proxy(() => true, { apply: trap, get: trap });
  const bad = fixture({ deferCapture: true }); await rejected(() => bad.session({ active: proxy })); check(bad.state.frames.length === 0);
  const wire = { next: async () => ({}), healthy: () => true, send: proxy }; await rejected(() => fixture({ deferCapture: true }).session({ wire }));
  const f = fixture({ deferCapture: true }), session = await f.session(); await rejected(() => f.claim(session, { active: proxy })); check(reads === 0);
  const retained = fixture({ deferCapture: true }), s = await retained.session(), claim = retained.claim(s), capture = retained.makeCapture();
  retained.context.emit('console', { args: () => [], text: () => account.email, type: () => 'error', location: () => ({ url: '', line: 0, column: 0 }) });
  const cap = await claim.attachCapture(capture); await prefix(cap); const summary = capture.captureSummary();
  check(summary.events.console.count === 2 && summary.sourceComplete === false && capture.secretSummary().counts.email === 1 && !capture.secretSummary().sealed && !capture.secretSummary().complete, 'RETAINED_ORIGINAL_RAM_NOT_SEALED_OR_SOURCE_VERIFIED');
});
