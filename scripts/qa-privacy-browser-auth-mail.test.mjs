import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runPrivacyBrowserPublicAuthMail } from './qa-privacy-browser-auth-mail.mjs';

// Explicit adapters only. No browser/API/MySQL/SMTP/capture or Java ownership is claimed here.
const origin = 'http://127.0.0.1:43117', apiOrigin = 'http://127.0.0.1:43118';
const account = Object.freeze({ username: 'PublicFixture', name: 'Public', lastname: 'Fixture',
  email: 'private-public@example.invalid', password: 'Private-password-2037!' });
const verification = 'V'.repeat(48);
const privateLink = origin + '/verificar-email?token=' + verification;
const rawError = () => new Error(account.email + account.password + privateLink);
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function fixture(options = {}) {
  const events = [], emitter = new EventEmitter(), registered = new Set();
  let running = true, verifyCalls = 0, requestSerial = 0, currentRoute = '', snapshot = null, lateResponse;
  // A tiny fake graph is ONLY an oracle seam, never proof of real SQL/idempotence.
  const graph = { role: 'USER', enabled: true, confirmed: false, consumed: 0 };
  const response = (path, status, body = {}) => {
    const request = { url: () => apiOrigin + path, method: () => 'POST', serial: ++requestSerial };
    emitter.emit('request', request);
    const observed = { url: () => (options.responseOrigin || apiOrigin) + path,
      request: () => options.outOfOrder ? { ...request } : request,
      status: () => status, json: async () => { events.push('denied-body'); return body; } };
    lateResponse = () => emitter.emit('response', observed);
    if (!options.suppressResponse) lateResponse(); return observed;
  };
  const page = {
    on(event, listener) { events.push('on:' + event); emitter.on(event, listener); },
    off(event, listener) { events.push('off:' + event); emitter.off(event, listener); },
    async goto(url) {
      events.push('goto');
      const path = new URL(url).pathname; currentRoute = path;
      if (path === '/verificar-email') {
        events.push('verify'); assert.ok(registered.has('verification'), 'TOKEN_NOT_REGISTERED');
        verifyCalls++; graph.confirmed = true; graph.consumed = 1;
        response('/api/auth/verify-email', options.verifyStatus ?? 200);
        if (options.mutateRepeat && verifyCalls === 2) graph.consumed++;
      }
      if (options.goto) await options.goto(path);
    },
    locator(selector) {
      assert.match(selector, /^\[formcontrolname="(?:username|email|name|lastname|password|confirmPassword)"\]$/, 'FIXED_SELECTOR');
      return { async fill(value) {
        assert.ok(registered.has('email') && registered.has('password'), 'INPUTS_NOT_REGISTERED');
        assert.ok(Object.values(account).includes(value), 'NOT_ACCOUNT_INPUT'); events.push('fill');
        if (options.fill) await options.fill();
      } };
    },
    getByRole(role, selector) {
      if (role === 'heading') {
        assert.equal(selector.name, 'Email confirmado', 'FIXED_HEADING');
        return { async waitFor() { events.push('heading'); if (options.heading) await options.heading(); } };
      }
      assert.equal(role, 'button', 'FIXED_ROLE');
      assert.ok(selector.name instanceof RegExp, 'FIXED_BUTTON');
      return { async click() {
        events.push('click');
        if (currentRoute === '/registrarse') {
          response('/api/auth/register', options.registerStatus ?? 201);
        } else {
          assert.equal(currentRoute, '/iniciar-sesion', 'FIXED_ROUTE');
          // Real browser preflight is separately counted, not a made-up fixture request count.
          emitter.emit('request', { url: () => apiOrigin + '/api/auth/login', method: () => 'OPTIONS' });
          response('/api/auth/login', options.loginStatus ?? 403, options.denial ?? { code: 'EMAIL_NOT_VERIFIED' });
        }
        if (options.click) await options.click();
      } };
    },
  };
  const remember = {
    async remember(kind, value) {
      assert.ok(value === (kind === 'email' ? account.email : kind === 'password' ? account.password : verification), 'REAL_VALUE');
      events.push('remember:' + kind); if (options.remember) await options.remember(kind);
      registered.add(kind); return { schema: 1, ok: true };
    },
    expectTokens() { events.push('tokens'); },
  };
  const broker = {
    async pending() { events.push('pending'); return graph.role === 'USER' && graph.enabled && !graph.confirmed; },
    async mail() { events.push('mail'); if (options.mail) return options.mail(); return { to: account.email, url: privateLink }; },
    async confirmed() { events.push('confirmed'); snapshot = JSON.stringify(graph); return graph.confirmed && graph.consumed === 1; },
    async idempotent() { events.push('idempotent'); return snapshot !== null && snapshot === JSON.stringify(graph); },
  };
  return { events, emitter, page, remember, broker, stop: () => { running = false; }, emitLate: () => lateResponse(),
    run: (overrides = {}) => runPrivacyBrowserPublicAuthMail({ page, origin, apiOrigin, account, remember, broker,
      active: () => running, ...overrides }) };
}
async function rejected(f, overrides = {}, expected) {
  let caught;
  try { await f.run(overrides); } catch (error) { caught = error; }
  assert.ok(caught instanceof Error, 'EXPECTED_REJECTION');
  assert.match(caught.message, /^AUTH_MAIL_[A-Z_]+$/, 'FIXED_ERROR');
  if (expected) assert.equal(caught.message, expected, 'EXPECTED_CODE');
  const projection = JSON.stringify({ message: caught.message, stack: caught.stack, cause: caught.cause });
  for (const secret of [account.email, account.password, privateLink, verification]) assert.equal(projection.includes(secret), false, 'NO_SECRET');
  assert.equal(f.emitter.listenerCount('request'), 0, 'REQUEST_DETACHED');
  assert.equal(f.emitter.listenerCount('response'), 0, 'RESPONSE_DETACHED');
  return caught;
}

test('on attaching then throwing detaches both handlers before any timer, UI or broker effect', async t => {
  const originalTimeout = globalThis.setTimeout; let timers = 0;
  t.mock.method(globalThis, 'setTimeout', (...args) => { timers++; return originalTimeout(...args); });
  for (const failOn of ['request', 'response']) for (const cleanupFails of [false, true]) {
    const f = fixture(), originalOn = f.page.on, originalOff = f.page.off;
    f.page.on = (event, listener) => { originalOn(event, listener); if (event === failOn) throw rawError(); };
    f.page.off = (event, listener) => { originalOff(event, listener); if (cleanupFails) throw rawError(); };
    const error = await rejected(f, {}, 'AUTH_MAIL_INVALID');
    assert.equal(error.cleanupCode, cleanupFails ? 'AUTH_MAIL_DETACH' : undefined, 'CLEANUP_CLASSIFIED_PRIMARY_RETAINED');
    assert.deepEqual(f.events.filter(event => event.startsWith('off:')), ['off:request', 'off:response'], 'BOTH_CLEANUPS_ATTEMPTED');
    assert.ok(f.events.every(event => event.startsWith('on:') || event.startsWith('off:')), 'NO_REGISTRY_UI_BROKER_OR_REQUEST_EFFECT');
    assert.equal(timers, 0, 'NO_TIMER_CREATED');
  }
});

test('PUBLIC complete sequence uses the same runner and authentic account before UI effects', async () => {
  const f = fixture(), result = await f.run();
  assert.deepEqual(result, { schema: 1, flow: 'AUTH_MAIL', caseId: 'PUBLIC', state: 'PUBLIC_SEQUENCE_OBSERVED',
    counts: { browser: 4, options: 1, responses: 4, assertions: 3, auxiliary: null }, c3: 'INCOMPLETE' });
  for (const secret of [account.email, account.password, privateLink, verification]) assert.equal(JSON.stringify(result).includes(secret), false, 'NO_SECRET');
  assert.ok(f.events.indexOf('on:response') < f.events.indexOf('goto'), 'LISTENER_BEFORE_IO');
  assert.ok(f.events.indexOf('remember:email') < f.events.indexOf('fill'), 'EMAIL_BEFORE_INPUT');
  assert.ok(f.events.indexOf('remember:password') < f.events.indexOf('fill'), 'PASSWORD_BEFORE_INPUT');
  assert.ok(f.events.indexOf('remember:verification') < f.events.indexOf('verify'), 'TOKEN_BEFORE_GOTO');
  assert.ok(f.events.indexOf('denied-body') < f.events.indexOf('tokens'), 'DENIAL_BEFORE_TOKENS');
  assert.deepEqual(f.events.filter(event => ['pending', 'mail', 'confirmed', 'idempotent'].includes(event)),
    ['pending', 'mail', 'confirmed', 'idempotent']);
  assert.equal(f.events.filter(event => event === 'verify').length, 2, 'REPEAT_UI');
  assert.equal(f.emitter.listenerCount('request') + f.emitter.listenerCount('response'), 0, 'DETACHED');
});

test('401 is not the required pending-user 403; status boundaries never advance broker', async () => {
  for (const options of [{ loginStatus: 401 }, { registerStatus: 200 }, { verifyStatus: 201 }]) {
    const f = fixture(options); await rejected(f, {}, 'AUTH_MAIL_STATUS');
    assert.equal(f.events.includes('idempotent'), false, 'NO_FALSE_COMPLETION');
    if (options.loginStatus) assert.equal(f.events.includes('mail'), false, 'NO_MAIL_AFTER_401');
  }
});

test('denial requires EMAIL_NOT_VERIFIED and no access or refresh fields', async () => {
  for (const denial of [{ code: 'ACCESS_DENIED' }, { code: 'EMAIL_NOT_VERIFIED', access: account.password },
    { code: 'EMAIL_NOT_VERIFIED', refresh: verification }]) {
    const f = fixture({ denial }); await rejected(f, {}, 'AUTH_MAIL_DENIAL');
    assert.equal(f.events.includes('tokens') || f.events.includes('mail'), false, 'NO_TOKEN_COVERAGE_FROM_DENIAL');
  }
});

test('assigned MIME recipient and canonical origin/path/token only; no URL capability from broker', async () => {
  const invalid = [
    { to: 'other@example.invalid', url: privateLink },
    { to: account.email, url: 'http://localhost:43117/verificar-email?token=' + verification },
    { to: account.email, url: origin + '/api/auth/verify-email?token=' + verification },
    { to: account.email, url: origin + '/verificar-email?token=short' },
    { to: account.email, url: privateLink + '&caseId=PUBLIC' },
    { to: account.email, url: privateLink + '#fragment' },
    { to: account.email, url: origin + '/verificar-email?token=' + verification + '&token=' + verification },
    { to: account.email, url: origin + '/verificar-email?token=' + '%56'.repeat(48) },
  ];
  for (const mail of invalid) {
    const f = fixture({ mail: async () => mail }); await rejected(f);
    assert.equal(f.events.includes('remember:verification') || f.events.includes('verify'), false, 'NO_UNADMITTED_TOKEN_EFFECT');
  }
});

test('non-loopback origins and noncanonical base paths are rejected before IO', async () => {
  for (const value of ['https://example.invalid', origin + '/', origin + '/api', 'http://user@127.0.0.1:43117', 'file:///tmp']) {
    const f = fixture(); await rejected(f, { origin: value }); assert.equal(f.events.length, 0, 'NO_IO');
  }
});

test('out-of-order response identity and wrong API host fail closed with listener teardown', async () => {
  for (const options of [{ outOfOrder: true }, { responseOrigin: 'http://127.0.0.1:43119' }]) {
    const f = fixture(options); await rejected(f, {}, 'AUTH_MAIL_HTTP');
    assert.equal(f.events.includes('pending'), false, 'NO_BROKER_AFTER_BAD_RESPONSE');
  }
});

test('a 200 repeat is not the idempotence oracle: changed snapshot rejects', async () => {
  const f = fixture({ mutateRepeat: true }); await rejected(f, {}, 'AUTH_MAIL_BROKER');
  assert.equal(f.events.filter(event => event === 'verify').length, 2, 'BOTH_RESPONSES_200');
});

test('STOP after registration ACK or fill forbids every later UI/bridge effect', async () => {
  let f = fixture({ remember: async () => f.stop() });
  await rejected(f, {}, 'AUTH_MAIL_STOPPED'); assert.equal(f.events.includes('goto'), false, 'NO_LATE_GOTO');
  f = fixture({ fill: async () => f.stop() });
  await rejected(f, {}, 'AUTH_MAIL_STOPPED'); assert.equal(f.events.includes('click'), false, 'NO_LATE_CLICK');
});

test('STOP before entry or while awaiting the heading cannot claim confirmation', async () => {
  let f = fixture(); f.stop(); await rejected(f, {}, 'AUTH_MAIL_STOPPED');
  assert.equal(f.events.length, 0, 'NO_ENTRY_EFFECT');
  f = fixture({ heading: async () => f.stop() }); await rejected(f, {}, 'AUTH_MAIL_STOPPED');
  assert.equal(f.events.includes('confirmed') || f.events.includes('idempotent'), false, 'NO_FALSE_CONFIRMATION');
});

test('STOP during awaited mail and confirmation registration prevents late navigation/ACK progression', async () => {
  for (const phase of ['mail', 'verification']) {
    const hold = deferred(), reached = deferred(); let f;
    f = fixture({ mail: phase === 'mail' ? async () => { reached.resolve(); return hold.promise; } : undefined,
      remember: phase === 'verification' ? async kind => { if (kind === 'verification') { reached.resolve(); await hold.promise; } } : undefined });
    const work = rejected(f, {}, 'AUTH_MAIL_STOPPED'); await reached.promise; f.stop();
    hold.resolve({ to: account.email, url: privateLink }); await work;
    assert.equal(f.events.includes('verify') || f.events.includes('confirmed'), false, 'NO_LATE_CONFIRM');
  }
});

test('late response after STOP cannot certify registration or advance pending hook', async () => {
  const reached = deferred(), f = fixture({ suppressResponse: true, click: async () => { reached.resolve(); } });
  const work = rejected(f, {}, 'AUTH_MAIL_STOPPED'); await reached.promise; f.stop(); f.emitLate(); await work;
  assert.equal(f.events.includes('pending'), false, 'NO_FALSE_PENDING');
  // A detached response cannot create additional effects.
  f.emitter.emit('response', { url: () => privateLink });
  assert.equal(f.events.includes('pending'), false, 'NO_LATE_EFFECT');
});

test('async action failure and listener error are observed, with fixed errors and no unhandled rejection', async () => {
  const unhandled = [], handler = () => { unhandled.push(true); }; process.on('unhandledRejection', handler);
  try {
    for (const suppressResponse of [true, false]) {
      const f = fixture({ suppressResponse, click: async () => { throw rawError(); } }); await rejected(f);
    }
    const broken = fixture({ click: async () => { broken.emitter.emit('response', { url: () => { throw rawError(); } }); } });
    await rejected(broken, {}, 'AUTH_MAIL_HTTP');
    await new Promise(resolve => setImmediate(resolve)); assert.equal(unhandled.length, 0, 'NO_UNHANDLED');
  } finally { process.off('unhandledRejection', handler); }
});

test('a missing registration ACK rejects before any form effect', async () => {
  const f = fixture(); f.remember.remember = async () => ({ schema: 1, ok: false });
  await rejected(f, {}, 'AUTH_MAIL_REGISTRATION'); assert.equal(f.events.includes('goto'), false, 'NO_FORM_EFFECT');
});

test('failed heading or private bridge rejects without false idempotence completion or secret diagnostics', async () => {
  const f = fixture({ heading: async () => { throw rawError(); } }); await rejected(f);
  assert.equal(f.events.includes('confirmed') || f.events.includes('idempotent'), false, 'NO_FALSE_DB_PROOF');
  const g = fixture(); g.broker.pending = async () => { throw rawError(); }; await rejected(g);
  assert.equal(g.events.includes('mail'), false, 'NO_MAIL');
});
