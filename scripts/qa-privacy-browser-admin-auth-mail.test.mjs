import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { runPrivacyBrowserAdminAuthMail } from './qa-privacy-browser-admin-auth-mail.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';

// Explicit Page/HTTP/broker/clock/SQL/SMTP adapters are FAKE. No browser/API/DB/mail/Java acceptance.
// Assertion messages and test titles are fixed. Private synthetic material stays in RAM, never expected/actual dumps.
const origin = 'http://127.0.0.1:43117', apiOrigin = 'http://127.0.0.1:43118';
const admin = Object.freeze({ email: 'private-admin@example.invalid', password: 'Private-admin-2037!' });
const adminBody = JSON.stringify({ email: admin.email, password: admin.password });
const account = Object.freeze({ username: 'AssignedFixture', password: 'Private-created-2037!', name: 'Assigned',
  lastname: 'Fixture', email: 'private-assigned@example.invalid' });
const access = 'private-access-2037-actual', refresh = 'private-refresh-2037-actual';
const oldToken = 'O'.repeat(48), newToken = 'N'.repeat(48);
const oldLink = origin + '/verificar-email?token=' + oldToken, newLink = origin + '/verificar-email?token=' + newToken;
const oldMessage = 'El enlace de confirmación no es válido o ya venció';
const resendMessage = 'Si la cuenta puede confirmarse, recibirás un nuevo correo.';
const confirmedMessage = 'Correo confirmado. Ya podés iniciar sesión.';
const secrets = [admin.email, admin.password, adminBody, account.email, account.password, access, refresh, oldToken, newToken, oldLink, newLink];
const rawError = () => new Error(secrets.join(' '));
const check = (condition, message = 'FAKE_CONTRACT') => assert.ok(condition, message);
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const denial = (status, code, message) => ({ status, code, message, errors: {} });
function fixture(options = {}) {
  const events = [], emitter = new EventEmitter(), registered = new Set(), emitted = [];
  let running = true, route = '', modalOpen = false, loginEmail = '', verifyCount = 0, resendCount = 0, serial = 0;
  let dom = '', phase = '', preCooldown, preOld, confirmed;
  // Tiny FAKE snapshot only: never real SQL6 or SMTP proof.
  const graph = { created: false, role: 'USER', enabled: true, verified: false, consumed: 0, token: oldToken, mails: 0, clock: 0 };
  const snapshot = () => JSON.stringify({ ...graph, clock: 0 }); // Clock advancement itself is not table/SMTP mutation.
  const mark = async event => { events.push(event); if (options.touch) await options.touch(event); };
  const traffic = (path, method = 'GET') => {
    const request = { url: () => apiOrigin + path, method: () => method };
    emitter.emit('request', request); emitter.emit('response', { url: request.url, request: () => request, status: () => 200 });
  };
  const response = (name, path, status, body) => {
    phase = name;
    if (options.phase === name) {
      if (Object.hasOwn(options, 'status')) status = options.status;
      if (Object.hasOwn(options, 'body')) body = options.body;
    }
    const request = { url: () => apiOrigin + path + (options.phase === name && options.query ? '?extra=1' : ''),
      method: () => options.phase === name && options.method ? options.method : 'POST', serial: ++serial };
    if (!(name === 'admin' && options.missingPostData)) request.postData = () => {
      events.push('postData:' + name);
      if (name === 'pending' && options.pendingPostData) return options.pendingPostData();
      if (name === 'admin' && Object.hasOwn(options, 'postData')) return typeof options.postData === 'function' ? options.postData() : options.postData;
      return name === 'admin' ? adminBody : null;
    };
    if (options.extraTraffic && name === 'cooldown') traffic(path, 'OPTIONS');
    emitter.emit('request', request);
    const observed = { url: () => (options.phase === name && options.wrongOrigin ? origin : apiOrigin) + path,
      request: () => options.phase === name && options.foreignIdentity ? { ...request } : request,
      status: () => status, async json() { await mark('json:' + name); return body; } };
    const send = () => emitter.emit('response', observed); emitted.push({ name, request, observed, send });
    if (!(options.phase === name && options.suppress)) {
      send(); if (options.phase === name && options.duplicate) send();
    }
    if (options.extraTraffic && ['admin', 'create'].includes(name)) traffic('/api/users?page=0&size=10');
  };
  const fill = (scope, selector) => ({ async fill(value, settings) {
    check(settings?.timeout === 15000, 'FIXED_FILL_BOUND');
    check(/^\[formcontrolname="(?:username|password|name|lastname|email)"\]$/.test(selector), 'FIVE_FIELDS_ONLY');
    check([admin.email, admin.password, ...Object.values(account)].includes(value), 'ASSIGNED_INPUT_ONLY');
    check(registered.size >= 5 && registered.has('body:' + adminBody) && events.includes('tokens'), 'INPUT_ACKS_AND_PHASE_BEFORE_UI');
    if (scope === 'page' && selector.includes('email')) loginEmail = value;
    await mark('fill:' + scope);
  } });
  const button = (scope, name) => ({ async click(settings) {
    check(settings?.timeout === 15000, 'FIXED_CLICK_BOUND');
    await mark('click:' + name);
    if (name === 'Iniciar Sesión') {
      check(route === '/iniciar-sesion', 'LOGIN_ROUTE');
      if (loginEmail === admin.email) {
        route = '/dashboard/usuarios'; response('admin', '/api/auth/login', 200, { access, refresh, role: 'ADMIN' });
      } else response('pending', '/api/auth/login', 403, denial(403, 'EMAIL_NOT_VERIFIED', 'La dirección de email todavía no fue confirmada'));
    } else if (name === 'Nuevo Usuario') {
      check(registered.has('access:' + access) && registered.has('refresh:' + refresh), 'AUTH_ACKS_BEFORE_CREATE'); modalOpen = true;
    } else if (name === 'Crear Usuario') {
      check(scope === 'modal' && modalOpen, 'MODAL_CREATE'); modalOpen = false; graph.created = true; graph.mails = 1;
      response('create', '/api/users', 201, { id: 'created-fixture-id', ...accountWithoutPassword(), role: 'USER', enabled: true,
        createdAt: '2026-10-29T20:00:00', updatedAt: null });
    } else if (name === 'Cerrar sesión') {
      check(registered.has('refresh:' + refresh), 'REFRESH_ACK_BEFORE_LOGOUT'); route = '/iniciar-sesion'; response('logout', '/api/auth/logout', 204, {});
    } else if (name === 'Reenviar correo de confirmación') {
      check(loginEmail === account.email && route === '/iniciar-sesion', 'ASSIGNED_RESEND'); resendCount++;
      const name = resendCount === 1 ? 'cooldown' : 'resend';
      if (resendCount === 2) { check(graph.clock === 61, 'FIXED_PRIVATE_CLOCK_STEP'); graph.token = newToken; graph.mails++; }
      if (options.cooldownMutates && resendCount === 1) graph.mails++;
      response(name, '/api/auth/resend-verification', 200, { message: resendMessage });
    } else check(false, 'CLOSED_BUTTON_SET');
    await mark('action:' + phase);
  } });
  // FAKE locator model: generated CSS content affects accessibleName, NOT DOM full text.
  const buttonLocator = (scope, settings) => {
    const names = scope === 'modal' ? ['Crear Usuario'] : ['Iniciar Sesión', 'Nuevo Usuario', 'Cerrar sesión', 'Reenviar correo de confirmación'];
    const rowsNow = () => { const rows = names.map(name => ({ name, text: options.buttonText?.[name] ?? '\n  ' + name.replaceAll(' ', ' \n ') + '  ',
      accessible: (options.generatedIcon && name !== 'Crear Usuario' ? String.fromCodePoint(0xe000) + ' ' : '') + (options.buttonText?.[name] ?? name) }));
      if (options.duplicateButton) { const row = rows.find(r => r.name === options.duplicateButton); if (row) rows.push({ ...row }); } return rows;
    };
    const selected = matcher => ({ async click(args) {
      if (options.beforeButtonClick) options.beforeButtonClick(); const matches = rowsNow().filter(matcher);
      check(matches.length === 1, 'FAKE_SDK_STRICT_UNIQUE_BUTTON'); check(options.disabledButton !== matches[0].name, 'FAKE_SDK_DISABLED_BUTTON');
      check(Object.keys(args).join() === 'timeout', 'NO_FORCE_OR_EXTRA_CLICK_OPTIONS');
      await button(scope, matches[0].name).click(args);
    } });
    if (settings !== undefined) {
      check(settings.exact === true && names.includes(settings.name), 'LEGACY_EXACT_ROLE_QUERY');
      return selected(row => row.accessible === settings.name);
    }
    return { filter(filter) {
      check(Object.keys(filter).join() === 'hasText' && filter.hasText instanceof RegExp && filter.hasText.flags === '', 'ONLY_LITERAL_DOM_REGEX');
      const regex = filter.hasText;
      check(regex.source.startsWith('^\\s*') && regex.source.endsWith('\\s*$'), 'FULL_DOM_TEXT_ANCHORS');
      const intended = names.filter(name => regex.test(name)); check(intended.length === 1, 'EXACT_SOURCE_LABEL');
      check(!regex.test('No ' + intended[0]) && !regex.test(intended[0] + ' extra'), 'NO_PREFIX_OR_SUFFIX_ALIAS');
      return selected(row => regex.test(row.text));
    } };
  };
  function accountWithoutPassword() { const { password, ...rest } = account; return rest; }
  const form = { locator: selector => fill('modal', selector), getByRole(role, settings) {
    check(role === 'button', 'FIXED_MODAL_BUTTON'); return buttonLocator('modal', settings);
  }, async waitFor(settings) {
    check(settings.timeout === 15000 && (settings.state === 'visible' ? modalOpen : !modalOpen), 'MODAL_STATE'); await mark('modal:' + settings.state);
  } };
  const page = {
    on(event, listener) { events.push('on:' + event); emitter.on(event, listener); },
    off(event, listener) { events.push('off:' + event); emitter.off(event, listener); },
    async goto(value, settings) {
      check(settings?.timeout === 15000, 'FIXED_GOTO_BOUND');
      route = new URL(value).pathname; await mark('goto:' + route);
      if (route === '/verificar-email') {
        const token = new URL(value).searchParams.get('token');
        check(registered.has('verification:' + token), 'TOKEN_ACK_BEFORE_GOTO'); verifyCount++;
        if (verifyCount === 1) {
          check(token === oldToken && graph.token === newToken, 'REPLACED_TOKEN_FIRST'); dom = 'error';
          if (options.oldMutates) graph.verified = true;
          response('old', '/api/auth/verify-email', 400, denial(400, 'EMAIL_VERIFICATION_FAILED', oldMessage));
        } else {
          check(token === newToken, 'NEW_TOKEN_CONFIRM_AND_REPEAT'); dom = 'success'; graph.verified = true; graph.consumed = 1;
          if (options.repeatMutates && verifyCount === 3) graph.consumed++;
          response(verifyCount === 2 ? 'new' : 'repeat', '/api/auth/verify-email', 200, { message: confirmedMessage });
        }
        await mark('action:' + phase);
      }
    },
    async waitForURL(value, settings) {
      check(value === origin + route && settings?.timeout === 15000, 'EXACT_ROUTE_OBSERVED'); await mark('url:' + route);
    },
    locator(selector) {
      if (selector.startsWith('[formcontrolname=')) return fill('page', selector);
      check(['.verify-card.verify-error', '.verify-card.verify-error p', '.verify-success', '.auth-card [role="status"] .small'].includes(selector), 'CLOSED_DOM_SELECTOR');
      return { async waitFor(settings) {
        check(settings?.timeout === 15000 && settings.state === 'visible', 'FIXED_DOM_BOUND');
        if (selector === '.verify-card.verify-error') check(dom === 'error' && !options.errorAbsent, 'ERROR_DOM_REQUIRED');
        await mark('dom:' + phase);
      }, async textContent(settings) {
        check(settings?.timeout === 15000, 'FIXED_TEXT_BOUND'); await mark('text:' + phase);
        return selector.includes('status') ? options.resendText ?? resendMessage : options.oldText ?? oldMessage;
      }, async count() { await mark('count:success'); return options.successVisible || dom === 'success' ? 1 : 0; } };
    },
    getByRole(role, settings) {
      if (role === 'dialog') { check(settings.name === 'Crear Usuario' && settings.exact === true, 'FIXED_DIALOG'); return form; }
      if (role === 'heading') {
        check(settings.name === 'Email confirmado' && settings.exact === true, 'FIXED_HEADING');
        return { async waitFor(bound) { check(bound.timeout === 15000 && dom === 'success', 'SUCCESS_DOM_REQUIRED'); await mark('heading:' + phase); },
          async count() { check(settings.includeHidden === true, 'HIDDEN_HEADING_COUNTED'); await mark('count:heading'); return options.headingVisible || dom === 'success' ? 1 : 0; } };
      }
      check(role === 'button', 'FIXED_BUTTON'); return buttonLocator('page', settings);
    },
  };
  const remember = {
    async remember(kind, value) {
      await mark('remember:' + kind);
      check(typeof value === 'string' && value.length >= 8, 'REGISTER_PRIMITIVE');
      if (kind === 'body') check(value === adminBody, 'ASSIGNED_FUNCTIONAL_BODY');
      if (kind === 'verification') check([oldToken, newToken].includes(value), 'ASSIGNED_VERIFICATION');
      if (options.ack) { const ack = await options.ack(kind, value); if (ack !== undefined) return ack; }
      registered.add(kind + ':' + value); events.push('ack:' + kind); return { schema: 1, ok: true };
    }, expectTokens() { events.push('tokens'); },
  };
  const broker = {
    async inputsComplete() { await mark('inputsComplete'); check(registered.size === 5, 'FIVE_INPUT_ACKS'); return true; },
    async pending() { await mark('pending'); return graph.created && graph.role === 'USER' && graph.enabled && !graph.verified; },
    async mail() { await mark('mail'); preCooldown = snapshot(); return options.mail ?? { to: account.email, url: oldLink }; },
    async cooldownUnchanged() { await mark('cooldownUnchanged'); return preCooldown === snapshot(); },
    async advanceResendCooldown(...args) { await mark('advanceResendCooldown'); check(args.length === 0, 'NO_CLOCK_ARGUMENT'); graph.clock += 61; return true; },
    async replacementMail() { await mark('replacementMail'); check(graph.mails === 2 && graph.token === newToken, 'FAKE_REPLACEMENT');
      preOld = snapshot(); return options.replacement ?? { to: account.email, url: newLink }; },
    async oldTokenUnchanged() { await mark('oldTokenUnchanged'); return preOld === snapshot(); },
    async confirmed() { await mark('confirmed'); confirmed = snapshot(); return graph.verified && graph.consumed === 1; },
    async idempotent() { await mark('idempotent'); return confirmed === snapshot(); },
  };
  return { page, remember, broker, events, emitter, emitted, graph, registered,
    stop() { running = false; }, resume() { running = true; },
    run(overrides = {}) { return runPrivacyBrowserAdminAuthMail({ page, origin, apiOrigin, admin, account, remember, broker, active: () => running, ...overrides }); } };
}
async function rejects(f, overrides, code) {
  let error;
  try { await f.run(overrides); } catch (caught) { error = caught; }
  check(error instanceof Error, 'REJECTION_REQUIRED');
  check(/^ADMIN_AUTH_MAIL_[A-Z_]+$/.test(error.message), 'CLOSED_ERROR');
  if (code) check(error.message === 'ADMIN_AUTH_MAIL_' + code, 'EXACT_ERROR_CODE');
  const projection = JSON.stringify({ message: error.message, stack: error.stack, cause: error.cause });
  check(secrets.every(value => !projection.includes(value)), 'NO_PRIVATE_ERROR_PROJECTION');
  check(error.cause === undefined && f.emitter.listenerCount('request') === 0 && f.emitter.listenerCount('response') === 0, 'BOTH_LISTENERS_DETACHED');
  return error;
}
const hooks = ['inputsComplete', 'pending', 'mail', 'cooldownUnchanged', 'advanceResendCooldown', 'replacementMail', 'oldTokenUnchanged', 'confirmed', 'idempotent'];

test('ADMIN core import is inert and exports only its prepared source-fixed sequence', async () => {
  const module = await import('./qa-privacy-browser-admin-auth-mail.mjs?import-safe');
  check(Object.keys(module).join() === 'runPrivacyBrowserAdminAuthMail', 'ONLY_CORE_EXPORT');
  const source = await readFile(new URL('./qa-privacy-browser-admin-auth-mail.mjs', import.meta.url), 'utf8');
  check(!/process\.|\.seal\(|\.evaluate\(|inspectPublic|matchPublic|spawn|createServer|writeFile|console\./.test(source), 'NO_ACTIVATION_OR_EARLY_EVALUATION');
});
test('nominal nine POST sequence acknowledges inputs auth and both assigned tokens before subsequent harness actions', async () => {
  const f = fixture(), result = await f.run();
  check(JSON.stringify(result) === JSON.stringify({ schema: 1, flow: 'AUTH_MAIL', caseId: 'ADMIN', state: 'ADMIN_RESEND_SEQUENCE_OBSERVED',
    counts: { browser: 9, options: 0, responses: 9, functional: 9, assertions: 7, auxiliary: null }, c3: 'INCOMPLETE' }), 'CLOSED_PARTIAL_RESULT');
  check(Object.isFrozen(result) && Object.isFrozen(result.counts) && secrets.every(value => !JSON.stringify(result).includes(value)), 'FROZEN_NONPRIVATE_RESULT');
  check(f.events.slice(0, 2).join() === 'on:request,on:response', 'LISTENERS_FIRST');
  check(f.events.filter(e => hooks.includes(e)).join() === hooks.join(), 'EXACT_HOOK_ORDER');
  check(f.events.indexOf('inputsComplete') < f.events.indexOf('tokens') && f.events.indexOf('tokens') < f.events.indexOf('goto:/iniciar-sesion'), 'SYNCHRONIZED_PHASE');
  check(f.events.indexOf('ack:refresh') < f.events.indexOf('click:Nuevo Usuario'), 'AUTH_ACKS_BEFORE_NEXT_ACTION');
  check(f.events.filter(e => e === 'ack:verification').length === 2 && f.events.filter(e => e === 'goto:/verificar-email').length === 3, 'TWO_ASSIGNED_TOKENS_THREE_NAVIGATIONS');
  check(f.emitter.listenerCount('request') + f.emitter.listenerCount('response') === 0, 'DETACHED_WITHOUT_OWNER_CLOSE');
});
test('real existing six-kind Remember and capture retain the matched functional BODY without seal or invented data', async () => {
  const f = fixture(), capture = new PrivacyBrowserCapture(), counts = Object.fromEntries(['EMAIL', 'PASSWORD', 'BODY', 'ACCESS', 'REFRESH', 'VERIFICATION'].map(k => [k, 0]));
  let frame;
  const wire = { async send(value) { frame = value; counts[value.kind]++; },
    async next() { return { schema: 1, ok: true, seq: frame.seq, kind: frame.kind, counts: { ...counts } }; }, healthy: () => true };
  const binding = { run: '20261029190000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222',
    operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'Q'.repeat(43) };
  const genuine = createPrivacyBrowserRemember({ wire, capture, binding, flow: 'AUTH_MAIL' });
  const original = f.remember.remember;
  const remember = { async remember(kind, value) { const ack = await genuine.remember(kind, value); await original(kind, value); return ack; },
    expectTokens() { genuine.expectTokens(); f.remember.expectTokens(); } };
  await f.run({ remember }); const summary = capture.secretSummary();
  check(summary.code === 'OK' && !summary.sealed && !summary.complete && summary.counts.body === 1
    && summary.counts.email === 2 && summary.counts.password === 2 && summary.counts.access === 1
    && summary.counts.refresh === 1 && summary.counts.verification === 2, 'GENUINE_FULL_REGISTRY_OPEN_NOT_PUBLIC3');
});
test('OPTIONS and extra dashboard GET requests retain separate actual counts not a fabricated total nine', async () => {
  const f = fixture({ extraTraffic: true }), { counts } = await f.run();
  check(counts.browser === 11 && counts.responses === 12 && counts.options === 1 && counts.functional === 9, 'ACTUAL_TRAFFIC_COUNTS');
});
test('create form never sends role or confirmPassword and creation response must remain USER enabled with assigned fields', async () => {
  const base = { id: 'id', name: account.name, lastname: account.lastname, username: account.username, email: account.email,
    role: 'USER', enabled: true, createdAt: null, updatedAt: null };
  for (const body of [{ ...base, role: 'ADMIN' }, { ...base, role: 'user' }, { ...base, enabled: false },
    { ...base, enabled: 1 }, { ...base, email: admin.email }, { ...base, emailVerified: false }]) {
    const f = fixture({ phase: 'create', body }); await rejects(f); check(!f.events.includes('pending'), 'NO_SQL_HOOK_AFTER_BAD_RESPONSE');
  }
});
test('pending response cannot issue tokens and unexpected authentic token fields are acknowledged before rejection', async () => {
  const f = fixture({ phase: 'pending', body: { ...denial(403, 'EMAIL_NOT_VERIFIED', 'La dirección de email todavía no fue confirmada'), access, refresh } });
  await rejects(f, {}, 'RESPONSE');
  check(f.events.filter(e => e === 'ack:access').length === 2 && f.events.filter(e => e === 'ack:refresh').length === 2 && !f.events.includes('mail'), 'UNEXPECTED_TOKENS_RETAINED_BEFORE_DENIAL');
});
test('every functional status is exact and unexpected 429 is terminal without retry or later manual clicks', async () => {
  for (const [phase, status] of [['admin', 401], ['create', 200], ['logout', 200], ['pending', 401], ['cooldown', 429],
    ['resend', 429], ['old', 200], ['new', 400], ['repeat', '200']]) {
    const f = fixture({ phase, status }); await rejects(f);
    check(!f.events.includes('idempotent'), 'NO_FALSE_COMPLETION');
    if (status === 429) check(f.events.filter(e => e === 'click:Reenviar correo de confirmación').length === (phase === 'cooldown' ? 1 : 2), 'NO_RETRY_EXTRA_CLICK');
  }
});
test('ADMIN role and both emitted tokens are required with ACKs before a dashboard or modal observation', async () => {
  for (const body of [{ access, refresh, role: 'USER' }, { access, role: 'ADMIN' }, { access, refresh: '', role: 'ADMIN' },
    { access, refresh, role: 'admin' }, { access: 5, refresh, role: 'ADMIN' }]) {
    const f = fixture({ phase: 'admin', body }); await rejects(f); check(!f.events.includes('click:Nuevo Usuario'), 'NO_CREATE_WITHOUT_AUTH');
  }
});
test('resend requires exact generic response and visible UI message not a cooldown429 interpretation', async () => {
  for (const options of [{ phase: 'cooldown', body: { message: 'sent' } }, { phase: 'resend', body: { message: resendMessage, token: oldToken } },
    { resendText: 'sent' }]) {
    const f = fixture(options); await rejects(f); check(!f.events.includes('oldTokenUnchanged'), 'NO_OLD_TOKEN_AFTER_BAD_RESEND');
  }
});
test('assigned MIME links require canonical recipient origin and distinct old replacement token', async () => {
  for (const mail of [{ to: admin.email, url: oldLink }, { to: account.email, url: '/verificar-email?token=' + oldToken },
    { to: account.email, url: oldLink + '&extra=1' }, { to: account.email, url: oldLink + '#hash' },
    { to: account.email, url: apiOrigin + '/verificar-email?token=' + oldToken }]) {
    const f = fixture({ mail }); await rejects(f); check(!f.events.includes('click:Reenviar correo de confirmación'), 'NO_RESEND_AFTER_BAD_ASSIGNMENT');
  }
  const f = fixture({ replacement: { to: account.email, url: oldLink } }); await rejects(f, {}, 'LINK');
  check(!f.events.includes('goto:/verificar-email'), 'NO_SAME_TOKEN_ACCEPTED_AS_REPLACEMENT');
});
test('cooldown old rejection and repeat require independent fake invariance hooks not just HTTP200 or400', async () => {
  for (const options of [{ cooldownMutates: true }, { oldMutates: true }, { repeatMutates: true }]) {
    const f = fixture(options); await rejects(f, {}, 'BROKER');
    if (options.cooldownMutates) check(!f.events.includes('advanceResendCooldown'), 'NO_CLOCK_AFTER_MUTATION');
    if (options.oldMutates) check(!f.events.includes('confirmed'), 'NO_VALID_CONFIRM_AFTER_MUTATION');
  }
});
test('every required broker hook is admitted before effects and failure or nonboolean ACK seals later progression', async () => {
  for (const name of hooks) {
    const missing = fixture(); delete missing.broker[name]; await rejects(missing); check(missing.events.length === 0, 'NO_EFFECT_WITHOUT_HOOK');
    const throws = fixture(); throws.broker[name] = async () => { throw rawError(); }; await rejects(throws, {}, name.includes('Mail') || name === 'mail' ? 'MAIL' : 'BROKER');
    check(!throws.events.includes('idempotent'), 'NO_HOOK_COMPLETION_ON_THROW');
    if (!['mail', 'replacementMail'].includes(name)) {
      const f = fixture(); f.broker[name] = async () => 1; await rejects(f, {}, 'BROKER');
    }
  }
});
test('registration ACK refusal at each input auth and verification boundary forbids later actions', async () => {
  for (let target = 1; target <= 9; target++) {
    let seen = 0;
    const f = fixture({ ack: async () => ++seen === target ? { schema: 1, ok: false } : undefined });
    await rejects(f, {}, 'REGISTRATION'); check(!f.events.includes('idempotent'), 'NO_COMPLETION_WITHOUT_ALL_ACKS');
    if (target <= 5) check(!f.events.some(e => e.startsWith('goto:')), 'NO_UI_WITHOUT_INPUT_ACKS');
    if (target === 6 || target === 7) check(!f.events.includes('click:Nuevo Usuario'), 'NO_NEXT_ACTION_WITHOUT_AUTH_ACKS');
    if (target === 9) check(!f.events.includes('goto:/verificar-email'), 'NO_OLD_GOTO_WITHOUT_REPLACEMENT_ACK');
  }
});
test('old HTTP envelope error DOM and hidden success absence are all required before the SQL SMTP unchanged hook', async () => {
  for (const options of [{ phase: 'old', body: denial(400, 'INVALID_TOKEN', oldMessage) }, { phase: 'old', body: { ...denial(400, 'EMAIL_VERIFICATION_FAILED', oldMessage), errors: [] } },
    { errorAbsent: true }, { oldText: 'fallback' }, { successVisible: true }, { headingVisible: true }]) {
    const f = fixture(options); await rejects(f); check(!f.events.includes('oldTokenUnchanged') && !f.events.includes('confirmed'), 'NO_INVARIANCE_AFTER_BAD_ERROR');
  }
});
test('request response correlation rejects clones duplicates wrong origin query and wrong method in each reused path', async () => {
  for (const phase of ['admin', 'create', 'pending', 'cooldown', 'resend', 'old', 'new', 'repeat'])
    for (const mutation of ['foreignIdentity', 'duplicate', 'wrongOrigin', 'query']) {
      const f = fixture({ phase, [mutation]: true }); await rejects(f, {}, 'HTTP'); check(!f.events.includes('idempotent'), 'NO_STALE_RESPONSE_ACCEPTANCE');
    }
  const f = fixture({ phase: 'create', method: 'PUT' }); await rejects(f, {}, 'HTTP');
});
test('response replay from an earlier completed transaction cannot satisfy a later POST on the same path', async () => {
  let f; f = fixture({ touch: async event => {
    if (event === 'click:Reenviar correo de confirmación' && f.events.filter(e => e === event).length === 2)
      f.emitted.find(e => e.name === 'cooldown').send();
  } }); await rejects(f, {}, 'HTTP'); check(!f.events.includes('replacementMail'), 'NO_REPLAY_ORACLE');
});
test('unarmed and out of order functional POST is rejected even if another action is in progress', async () => {
  let f; f = fixture({ touch: async event => {
    if (event === 'goto:/iniciar-sesion') f.emitter.emit('request', { url: () => apiOrigin + '/api/users', method: () => 'POST' });
  } }); await rejects(f, {}, 'HTTP'); check(!f.events.includes('pending'), 'NO_UNARMED_WRITE_ACCEPTED');
});
test('STOP is monotonic before entry and at awaited input auth mail clock old and success boundaries', async () => {
  const stopped = fixture(); stopped.stop(); await rejects(stopped, {}, 'STOPPED'); check(stopped.events.length === 0, 'NO_ENTRY_EFFECT');
  for (const boundary of ['remember:email', 'remember:body', 'fill:page', 'json:admin', 'url:/dashboard/usuarios', 'pending', 'mail',
    'cooldownUnchanged', 'advanceResendCooldown', 'replacementMail', 'json:old', 'dom:old', 'oldTokenUnchanged', 'heading:new', 'confirmed', 'idempotent']) {
    let f; f = fixture({ touch: async event => { if (event === boundary) f.stop(); } }); await rejects(f, {}, 'STOPPED');
    if (boundary !== 'idempotent') check(!f.events.includes('idempotent'), 'NO_LATE_COMPLETION_AFTER_STOP');
  }
});
test('in flight original registration ACK is awaited through STOP without late token navigation', async () => {
  const reached = deferred(), release = deferred(); let f, finished = false;
  f = fixture({ ack: async (kind, value) => { if (kind === 'verification' && value === newToken) { reached.resolve(); await release.promise; } } });
  const work = rejects(f, {}, 'STOPPED').then(() => { finished = true; }); await reached.promise; f.stop();
  await Promise.resolve(); check(!finished && !f.events.includes('goto:/verificar-email'), 'ORIGINAL_PENDING_NOT_ABANDONED');
  release.resolve(); await work;
});
test('action timeout observation retains original action until it settles with no timer renewal or orphan', async t => {
  const timers = [], reached = deferred(), release = deferred(); let finished = false;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { check(ms === 15000, 'ONE_FIXED_RESPONSE_BUDGET'); timers.push(fn); return {}; });
  t.mock.method(globalThis, 'clearTimeout', () => {});
  const f = fixture({ phase: 'admin', suppress: true, touch: async event => { if (event === 'action:admin') { reached.resolve(); await release.promise; } } });
  const work = rejects(f, {}, 'HTTP').then(() => { finished = true; }); await reached.promise;
  check(timers.length === 1, 'ONE_TIMER_NO_RENEWAL'); timers[0](); await Promise.resolve();
  check(!finished, 'NO_RACE_ABANDONMENT'); release.resolve(); await work;
});
test('late response after STOP and a flipped active callback cannot resume the sequence', async () => {
  const reached = deferred(), release = deferred(); let f;
  f = fixture({ phase: 'old', suppress: true, touch: async event => { if (event === 'action:old') { reached.resolve(); await release.promise; } } });
  const work = rejects(f, {}, 'STOPPED'); await reached.promise; f.stop(); f.emitted.find(e => e.name === 'old').send(); f.resume(); release.resolve(); await work;
  check(!f.events.includes('oldTokenUnchanged'), 'STOP_STICKY_AFTER_CALLBACK_FLIP');
});
test('native action rejection preserves only the finite boundary even if it spoofs a recognized message', async () => {
  for (const boundary of ['goto:/iniciar-sesion', 'fill:page', 'click:Iniciar Sesión', 'json:admin', 'dom:old', 'heading:new']) {
    const hostile = new Error('ADMIN_AUTH_MAIL_STATUS'); hostile.cause = rawError();
    const f = fixture({ touch: async event => { if (event === boundary) throw hostile; } }); await rejects(f);
    check(!f.events.includes('idempotent'), 'NO_NATIVE_ERROR_PROMOTION');
  }
});
test('thrown Proxy and message stack cause getters are never inspected or exposed by the core', async () => {
  for (const proxy of [false, true]) {
    let reads = 0; const value = {};
    for (const key of ['message', 'stack', 'cause']) Object.defineProperty(value, key, { get() { reads++; throw rawError(); } });
    const thrown = proxy ? new Proxy(value, { get() { reads++; throw rawError(); }, getOwnPropertyDescriptor() { reads++; throw rawError(); } }) : value;
    const f = fixture({ touch: async event => { if (event === 'mail') throw thrown; } });
    await rejects(f, {}, 'MAIL'); check(reads === 0, 'THROWN_DATA_NEVER_READ');
  }
});
test('hostile account mail JSON and ACK descriptors are rejected without executing accessors or coercion', async () => {
  let reads = 0; const hostile = {};
  Object.defineProperty(hostile, 'email', { get() { reads++; throw rawError(); }, enumerable: true });
  let f = fixture(); await rejects(f, { account: hostile }); check(f.events.length === 0, 'NO_UI_FOR_HOSTILE_ACCOUNT');
  const getterBody = { refresh, role: 'ADMIN' }; Object.defineProperty(getterBody, 'access', { get() { reads++; throw rawError(); }, enumerable: true });
  f = fixture({ phase: 'admin', body: getterBody }); await rejects(f, {}, 'RESPONSE');
  const getterAck = { schema: 1 }; Object.defineProperty(getterAck, 'ok', { get() { reads++; throw rawError(); }, enumerable: true });
  f = fixture({ ack: async () => getterAck }); await rejects(f, {}, 'REGISTRATION');
  const mail = { to: account.email }; Object.defineProperty(mail, 'url', { get() { reads++; throw rawError(); }, enumerable: true });
  f = fixture({ mail }); await rejects(f, {}, 'MAIL'); check(reads === 0, 'NO_UNTRUSTED_ACCESSORS');
});
test('noncanonical origins options and account role expansion reject before effects', async () => {
  for (const overrides of [{ origin: origin + '/' }, { apiOrigin: 'https://example.invalid' }, { apiOrigin: origin },
    { origin: 'http://user@127.0.0.1:43117' }, { account: { ...account, role: 'ADMIN' } }, { mode: 'PUBLIC' }]) {
    const f = fixture(); await rejects(f, overrides); check(f.events.length === 0, 'NO_EFFECTS_FROM_INVALID_INPUT');
  }
});
test('attaching then throwing and async detach failures always attempt both listener removals with primary preserved', async () => {
  for (const event of ['request', 'response']) {
    const f = fixture(), on = f.page.on; f.page.on = (name, handler) => { on(name, handler); if (event === name) throw rawError(); };
    await rejects(f, {}, 'INVALID'); check(f.events.filter(e => e.startsWith('off:')).join() === 'off:request,off:response', 'BOTH_REMOVALS');
  }
  const f = fixture({ phase: 'cooldown', status: 429 }), off = f.page.off;
  f.page.off = async (name, handler) => { off(name, handler); throw rawError(); };
  const error = await rejects(f, {}, 'STATUS'); check(error.cleanupCode === 'ADMIN_AUTH_MAIL_DETACH', 'PRIMARY_PLUS_CLEANUP_FIXED');
  const g = fixture(), cleanOff = g.page.off; g.page.off = async (name, handler) => { cleanOff(name, handler); throw rawError(); };
  await rejects(g, {}, 'DETACH');
});
test('response observed before an action rejection still registers emitted auth values and never advances the harness', async () => {
  const f = fixture({ touch: async event => { if (event === 'action:admin') throw rawError(); } });
  await rejects(f, {}, 'SUBMIT');
  check(f.registered.has('access:' + access) && f.registered.has('refresh:' + refresh) && !f.events.includes('click:Nuevo Usuario'), 'REGISTER_EMITTED_AUTH_BEFORE_ACTION_FAILURE');
});
test('nominal return is withheld when duplicate original response or STOP is observed during awaited detach', async () => {
  for (const stop of [false, true]) {
    const f = fixture(), off = f.page.off;
    f.page.off = async (name, listener) => {
      off(name, listener);
      if (name === 'request') {
        await Promise.resolve();
        if (stop) f.stop(); else f.emitted.find(e => e.name === 'repeat').send();
      }
    };
    await rejects(f, {}, stop ? 'STOPPED' : 'HTTP');
  }
});
test('original and replacement assignments cannot be interchanged and old confirmation cannot precede the replacement ACK', async () => {
  const f = fixture({ mail: { to: account.email, url: newLink }, replacement: { to: account.email, url: oldLink } });
  await rejects(f, {}, 'NAVIGATION'); check(!f.events.includes('oldTokenUnchanged') && !f.events.includes('confirmed'), 'SWAPPED_ASSIGNMENT_NOT_ACCEPTED');
  const reached = deferred(), release = deferred();
  const g = fixture({ ack: async (kind, value) => { if (kind === 'verification' && value === newToken) { reached.resolve(); await release.promise; } } });
  const work = g.run(); await reached.promise; check(!g.events.includes('goto:/verificar-email'), 'WAIT_REPLACEMENT_ACK_BEFORE_ANY_TOKEN_USE');
  release.resolve(); await work;
});
test('source binding preserves current routes five-field create role guards templates and original HTTP contracts', async () => {
  const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
  const [routes, login, users, form, formHtml, navbar, verify, auth, userController, creation, emailService, authService] = await Promise.all([
    'frontend/src/app/app.routes.ts', 'frontend/src/app/pages/auth/login/login.html',
    'frontend/src/app/pages/user-dashboard/user/users-view/users-view.html', 'frontend/src/app/pages/user-dashboard/user/user-form/user-form.ts',
    'frontend/src/app/pages/user-dashboard/user/user-form/user-form.html', 'frontend/src/app/pages/user-dashboard/user-navbar/user-navbar.html',
    'frontend/src/app/pages/auth/verify-email/verify-email.html',
    'backend/src/main/java/com/Guimero/GestionTotal/Controllers/AuthController.java',
    'backend/src/main/java/com/Guimero/GestionTotal/Controllers/UserController.java',
    'backend/src/main/java/com/Guimero/GestionTotal/Services/UserService.java',
    'backend/src/main/java/com/Guimero/GestionTotal/Services/EmailVerificationService.java',
    'frontend/src/app/services/auth/auth.service.ts',
  ].map(read));
  check(["path: 'iniciar-sesion'", "path: 'verificar-email'", "path: 'usuarios'", 'canActivate: [adminGuard]'].every(v => routes.includes(v)), 'CURRENT_ROUTES_GUARD');
  check(login.includes('Reenviar correo de confirmación') && login.includes('Iniciar Sesión') && login.includes('role="status"'), 'CURRENT_LOGIN_SELECTORS');
  check(users.includes('Nuevo Usuario') && users.includes("'Crear Usuario'") && formHtml.includes("'Crear Usuario'"), 'CURRENT_CREATE_SELECTORS');
  const match = form.match(/this\s*\.\s*userService\s*\.\s*createUser\s*\(\s*\{([^{}]*)\}\s*\)\s*\.\s*pipe\s*\(/);
  const fields = match ? match[1].split(',').map(field => field.trim()) : [];
  if (fields.at(-1) === '') fields.pop();
  check(match && fields.length === 5 && ['name', 'lastname', 'username', 'password', 'email'].every(k =>
    fields.filter(field => new RegExp(`^${k}\\s*:\\s*data\\s*\\.\\s*${k}$`).test(field)).length === 1), 'CURRENT_FIVE_FIELD_PAYLOAD');
  check(navbar.includes('Cerrar sesión') && verify.includes('Email confirmado') && verify.includes('verify-success') && verify.includes('verify-error'), 'CURRENT_LOGOUT_VERIFY_SELECTORS');
  check(userController.includes("hasRole('ADMIN')") && userController.includes('CreationOrigin.ADMIN') && userController.includes('HttpStatus.CREATED')
    && creation.includes('user.setRole(RoleEnum.USER)') && creation.includes('user.setEnabled(true)') && creation.includes('user.setEmailVerified(false)'), 'CURRENT_NO_ESCALATION');
  check(auth.includes(resendMessage) && auth.includes(confirmedMessage) && emailService.includes('resend-cooldown:60000')
    && emailService.includes('getConsumedAt() != null') && emailService.includes('tokenRepository.delete(token)'), 'CURRENT_EMAIL_STATUS_POLICY');
  check(/this\.http\.post<LoginResponse>\(`\$\{this\.baseUrl\}\/login`, \{ email, password \}\)/.test(authService), 'CURRENT_FUNCTIONAL_LOGIN_BODY_ORDER');
});
function detachTraffic(f, mode) {
  const pending = ['GET', 'OPTIONS'].map(method => ({ url: () => apiOrigin + (method === 'GET' ? '/api/users?page=0' : '/api/auth/resend-verification'), method: () => method }));
  const idempotent = f.broker.idempotent, off = f.page.off;
  f.broker.idempotent = async () => {
    const result = await idempotent();
    for (const request of pending) f.emitter.emit('request', request);
    return result;
  };
  f.page.off = async (name, handler) => {
    off(name, handler);
    if (name === 'request') {
      check(f.emitter.listenerCount('response') === 1, 'ORIGINAL_RESPONSE_LISTENER_STILL_ATTACHED');
      for (const request of pending) f.emitter.emit('response', { url: request.url, request: () => request, status: () => 200 });
      if (mode === 'STOP') f.stop();
      if (mode === 'DETACH') throw rawError();
    }
  };
}
test('valid original GET and OPTIONS responses during first detach are included in the final frozen counts', async () => {
  const f = fixture(); detachTraffic(f);
  const result = await f.run();
  check(JSON.stringify(result.counts) === JSON.stringify({ browser: 10, options: 1, responses: 11, functional: 9, assertions: 7, auxiliary: null }), 'DETACH_ORIGINAL_COUNTS_NOT_STALE');
  check(Object.isFrozen(result) && Object.isFrozen(result.counts) && result.state === 'ADMIN_RESEND_SEQUENCE_OBSERVED' && result.c3 === 'INCOMPLETE', 'SAME_FROZEN_PARTIAL_SHAPE');
  check(f.emitter.listenerCount('request') + f.emitter.listenerCount('response') === 0, 'BOTH_DETACHED_BEFORE_RESULT');
});
test('valid late traffic cannot produce a nominal result if first detach fails or final STOP gate rejects', async () => {
  for (const mode of ['DETACH', 'STOP']) {
    const f = fixture(); detachTraffic(f, mode);
    await rejects(f, {}, mode === 'DETACH' ? 'DETACH' : 'STOPPED');
    check(f.events.filter(event => event.startsWith('off:')).join() === 'off:request,off:response', 'BOTH_DETACHES_ATTEMPTED_WITH_LATE_TRAFFIC');
  }
});
test('functional BODY is acknowledged as fifth INPUTS then compared to the original ADMIN request before response interpretation', async () => {
  const f = fixture(); await f.run();
  check(f.events.filter(e => e.startsWith('ack:')).join() === 'ack:email,ack:password,ack:email,ack:password,ack:body,ack:access,ack:refresh,ack:verification,ack:verification', 'NINE_REAL_REGISTRATION_ACKS');
  check(f.registered.has('body:' + adminBody) && f.events.indexOf('ack:body') < f.events.indexOf('inputsComplete')
    && f.events.indexOf('postData:admin') < f.events.indexOf('json:admin'), 'BODY_REGISTERED_AND_ORIGINAL_OBSERVED');
});
test('functional BODY rejects unequal JSON strings aliases reordered keys extras whitespace and nonprimitive original data', async () => {
  for (const postData of [null, undefined, '', adminBody + ' ', JSON.stringify({ password: admin.password, email: admin.email }),
    JSON.stringify({ email: account.email, password: admin.password }), JSON.stringify({ Email: admin.email, password: admin.password }),
    JSON.stringify({ email: admin.email, password: admin.password, role: 'ADMIN' }), adminBody.replace('email', '\\u0065mail'),
    { email: admin.email, password: admin.password }, new String(adminBody), () => Promise.resolve(adminBody)]) {
    const f = fixture({ postData }); await rejects(f, {}, 'HTTP');
    check(!f.events.includes('json:admin') && !f.events.includes('click:Nuevo Usuario'), 'NO_RESPONSE_ACCEPTANCE_WITHOUT_ORIGINAL_BODY');
  }
});
test('functional BODY missing or throwing postData rejects without coercing Proxy return or exposing thrown diagnostics', async () => {
  let reads = 0; const proxy = new Proxy({}, { get() { reads++; throw rawError(); } });
  for (const options of [{ missingPostData: true }, { postData: () => { throw rawError(); } }, { postData: () => proxy }]) {
    const f = fixture(options); await rejects(f, {}, 'HTTP'); check(!f.events.includes('json:admin'), 'NO_MISSING_ORIGINAL_SUBSTITUTION');
  }
  check(reads === 0, 'NO_ORIGINAL_DATA_COERCION');
});
test('functional BODY checks only the first ADMIN transaction and never demands ADMIN data from pending login403', async () => {
  const f = fixture({ pendingPostData: () => { throw rawError(); } }); const result = await f.run();
  check(f.events.filter(e => e === 'postData:admin').length === 1 && !f.events.includes('postData:pending')
    && result.counts.functional === 9 && result.counts.assertions === 7, 'FIRST_ORIGINAL_BODY_ONLY_METRICS_UNCHANGED');
});
test('functional BODY original request observation rechecks STOP synchronously and cannot resume through an optimistic caller', async () => {
  let f; f = fixture({ postData: () => { f.stop(); return adminBody; }, touch: async event => { if (event === 'action:admin') f.resume(); } });
  await rejects(f, {}, 'STOPPED'); check(!f.events.includes('json:admin') && !f.events.includes('click:Nuevo Usuario'), 'NO_LATE_BODY_OR_RESPONSE_ACCEPTANCE');
});
test('B2 DOM locator accepts actual-label text despite FAKE generated accessible-name prefix and preserves full flow', async () => {
  const f = fixture({ generatedIcon: true }); const result = await f.run();
  check(result.state === 'ADMIN_RESEND_SEQUENCE_OBSERVED' && result.counts.functional === 9 && result.counts.assertions === 7, 'DOM_LABEL_NOT_PSEUDO_ACCESSIBLE_NAME');
  check(f.events.includes('postData:admin') && f.events.includes('idempotent') && f.emitter.listenerCount('request') + f.emitter.listenerCount('response') === 0, 'BODY_AND_DETACH_UNCHANGED');
});
test('B2 DOM locator rejects prefix suffix aliases duplicate loading and disabled targets without sending the next request', async () => {
  for (const text of ['No Iniciar Sesión', 'Iniciar Sesión extra', 'Iniciar Sesion', 'iniciar sesión', 'Iniciando sesión...']) {
    const f = fixture({ buttonText: { 'Iniciar Sesión': text } }); await rejects(f, {}, 'SUBMIT');
    check(!f.events.includes('json:admin') && !f.events.includes('click:Nuevo Usuario'), 'NO_WRONG_LABEL_REQUEST');
  }
  for (const options of [{ duplicateButton: 'Iniciar Sesión' }, { disabledButton: 'Iniciar Sesión' }]) {
    const f = fixture(options); await rejects(f, {}, 'SUBMIT'); check(!f.events.includes('json:admin'), 'SDK_STRICT_OR_DISABLED_REJECTS');
  }
  const dynamic = { buttonText: {}, beforeButtonClick() { dynamic.buttonText['Iniciar Sesión'] = 'Iniciando sesión...'; } };
  const changed = fixture(dynamic); await rejects(changed, {}, 'SUBMIT'); check(!changed.events.includes('json:admin'), 'NO_STALE_LOCATOR_SNAPSHOT_AUTHORITY');
  const source = await readFile(new URL('./qa-privacy-browser-admin-auth-mail.mjs', import.meta.url), 'utf8');
  const helper = source.slice(source.indexOf('const button ='), source.indexOf('const goto ='));
  check(helper.includes("scope.getByRole('button').filter({ hasText:") && !/\.first\(|force\s*:|\.count\(/.test(helper), 'SDK_UNIQUENESS_NOT_FIRST_FORCE_OR_COUNT');
});
