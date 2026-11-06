import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { runPrivacyBrowserContact, runPrivacyBrowserContactWithError } from './qa-privacy-browser-contact.mjs';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

// Core, Remember and capture are genuine. Page/DOM/Angular/HTTP/Java/SQL/SMTP/wire are ALL FAKE.
// No assertion prints secret operands, raw DTOs, headers, URLs or foreign exceptions to TAP.
const check = (v, label = 'CONTACT_FAKE_CONTRACT') => assert.ok(v, label);
const origin = 'http://127.0.0.1:45237', apiOrigin = 'http://127.0.0.1:45238';
const contact = Object.freeze({ name: '  Visitante Unicode ñ  ', email: 'Visitor.Case@example.invalid', company: '  Empresa Uno  ', subject: '  ConsultaUnica  ', message: '  Mensaje íntegro\nSegunda línea  ' });
const admin = Object.freeze({ email: 'contact-admin@example.invalid', password: 'Contact-admin-password!' });
const user = Object.freeze({ email: 'contact-user@example.invalid', password: 'Contact-user-password!' });
const verification = 'V'.repeat(48), a1 = 'contact-original-admin-access', r1 = 'contact-original-admin-refresh', a2 = 'contact-original-user-access', r2 = 'contact-original-user-refresh';
const normalized = Object.fromEntries(Object.entries(contact).map(([k, v]) => [k, k === 'email' ? v : v.trim()]));
const body = JSON.stringify(normalized), id = '55555555-5555-4555-8555-555555555555';
const created = { id, ...normalized, createdAt: '2026-10-30T14:00:00.123456789' }, persisted = { ...created, createdAt: '2026-10-30T14:00:00.123456' };
const secrets = [...Object.values(contact), ...Object.values(normalized), ...Object.values(admin), ...Object.values(user), verification, a1, r1, a2, r2, body];
const rawError = () => new Error(secrets.join(' ')), deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const binding = () => ({ run: '20261030020000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222', operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'Q'.repeat(43) });
const pageBody = rows => ({ content: rows, page: 0, size: 10, totalElements: rows.length, totalPages: Math.ceil(rows.length / 10) });
const attachments = [];
afterEach(async () => { for (const f of attachments.splice(0)) { await f.attachment.close(); check(f.capture.captureSummary().sourceComplete, 'FAKE_CAPTURE_ATTACHMENT_CLOSED'); } });

function fixture(config = {}, contactInput = contact) {
  const contact = contactInput;
  const events = [], http = new EventEmitter(), context = new EventEmitter(), capture = new PrivacyBrowserCapture();
  context.pages = () => []; context.close = async () => context.emit('close'); const attachment = capture.attach(context);
  context.emit('console', { args: () => [], text: () => 'ordinary CONTACT diagnostic', type: () => 'log', location: () => ({ url: '', line: 0, column: 0 }) });
  const state = { alive: true, route: '', actor: null, form: {}, email: '', password: '', modal: false, frames: [], requests: [], responses: [], hookCalls: [], completed: {}, search: 0, expectTokens: 0 };
  const mark = async name => { events.push(name); if (config.touch) await config.touch(name); };
  const emit = (name, method, path, status, responseBody, auth = null, postData = null) => {
    const selected = config.phase === name;
    if (selected && Object.hasOwn(config, 'status')) status = config.status;
    if (selected && Object.hasOwn(config, 'body')) responseBody = config.body;
    const request = { url: () => (selected && config.wrongOrigin ? origin : apiOrigin) + (selected && config.url ? config.url : path),
      method: () => selected && config.method ? config.method : method,
      headers: () => selected && Object.hasOwn(config, 'headers') ? config.headers : auth ? { authorization: auth } : {},
      postData: () => { if (selected && config.postDataThrows) throw config.postDataThrows; return selected && Object.hasOwn(config, 'postData') ? config.postData : postData; } };
    if (selected && config.missingPostData) delete request.postData;
    if (selected && config.missingHeaders) delete request.headers;
    state.requests.push({ name, request }); http.emit('request', request);
    const response = { url: request.url, request: () => selected && config.clone ? { ...request } : request, status: () => status,
      async json() { await mark('json:' + name); if (selected && config.jsonWait) await config.jsonWait.promise; return responseBody; },
      async finished() { await mark('finished:' + name); if (config.finishedWait && name === config.finishedPhase) await config.finishedWait.promise;
        state.completed[name] = true; return selected && config.finishedError ? rawError() : null; } };
    const send = () => http.emit('response', response); state.responses.push({ name, response, send });
    if (!(selected && config.suppress)) { send(); if (selected && config.duplicate) send(); }
    return { request, response, send, status };
  };
  const traffic = (method = 'OPTIONS', path = '/api/contact-message', status = 204) => emit('extra', method, path, status, {});
  const loads = group => {
    if (group === 'admin') emit('admin-users', 'GET', '/api/users?page=0&size=10', 200, pageBody([]), 'Bearer ' + a1);
    else { emit(group + '-companies', 'GET', '/api/companies?page=0&size=1000', 200, pageBody([]), 'Bearer ' + a2);
      emit(group + '-clients', 'GET', '/api/clients?page=0&size=10', 200, pageBody([]), 'Bearer ' + a2); }
  };
  const click = async (scope, name, settings) => {
    check(Object.keys(settings).join() === 'timeout' && settings.timeout === 15000, 'STRICT_UNIQUE_ORIGINAL_CLICK'); check(!config.ambiguousButton, 'SDK_STRICT_UNIQUE');
    await mark('click:' + name);
    if (name === 'Enviar Mensaje') {
      check(scope === 'form' && state.route === '/#contacto' && Object.keys(state.form).length === 5, 'SCOPED_REAL_FORM_MODEL');
      check(Object.keys(state.form).every(k => state.form[k] === contact[k]), 'ASSIGNED_UI_FIELDS_NOT_PREFILLED');
      const row = emit('contact', 'POST', '/api/contact-message', 201, created, null, body);
      if (config.extraPost) emit('replay', 'POST', '/api/contact-message', 201, created, null, body);
      if (row.status === 201 && config.reset !== false) state.form = Object.fromEntries(Object.keys(contact).map(k => [k, '']));
      await mark('action:contact');
    } else if (name === 'Iniciar Sesión') {
      check(scope === 'page' && state.route === '/iniciar-sesion', 'ACTUAL_LOGIN_UI_MODEL');
      const who = state.email === admin.email ? admin : user, group = who === admin ? 'admin' : 'user';
      check(state.email === who.email && state.password === who.password, 'ASSIGNED_CREDENTIALS_ACTUALLY_FILLED');
      const row = emit(group + '-login', 'POST', '/api/auth/login', 200, { access: group === 'admin' ? a1 : a2, refresh: group === 'admin' ? r1 : r2, role: group === 'admin' ? 'ADMIN' : 'USER' }, null, JSON.stringify(who));
      if (row.status === 200) { state.actor = group; state.route = '/dashboard/' + (group === 'admin' ? 'usuarios' : 'clientes'); loads(group); }
      await mark('action:' + group + '-login');
    } else if (name === 'Cerrar sesión') {
      check(scope === 'page' && state.actor === 'admin'); emit('logout', 'POST', '/api/auth/logout', 204, {}, null, JSON.stringify({ refresh: r1 }));
      state.actor = null; state.route = '/iniciar-sesion'; await mark('action:logout');
    } else if (name === 'Leer mensaje') {
      check(scope === 'row' && state.search === 1, 'MODAL_FROM_SEARCH_ROW'); state.modal = true;
      if (config.modalFetch) emit('detail', 'GET', '/api/contact-message/' + id, 200, persisted, 'Bearer ' + a1);
      await mark('modal:open');
    } else { check(scope === 'modal' && name === 'Cerrar'); state.modal = false; await mark('modal:close'); }
  };
  const scope = name => ({
    locator(selector) { return locate(name, selector); },
    getByRole(role, options) { return byRole(name, role, options); },
    filter(options) { check(Object.keys(options).join() === 'hasText');
      if (name === 'buttons:page' || name === 'buttons:form' || name === 'buttons:row' || name === 'buttons:modal') {
        const regex = options.hasText; check(regex instanceof RegExp && regex.flags === '' && regex.source.startsWith('^\\s*') && regex.source.endsWith('\\s*$'), 'ANCHORED_DOM_LITERAL');
        const names = ['Enviar Mensaje', 'Iniciar Sesión', 'Leer mensaje', 'Cerrar', 'Cerrar sesión'].filter(n => regex.test('\n ' + n.replaceAll(' ', ' \n ') + ' '));
        check(names.length === 1 && !regex.test('No ' + names[0]) && !regex.test(names[0] + ' extra'), 'NO_GLYPH_ACCESSIBLE_EXACT_FALLBACK');
        return { click: settings => click(name.slice(8), names[0], settings) };
      }
      if (name === 'rows') { check(options.hasText === normalized.subject); return scope('row'); }
      check(name === 'cells' && ['Consultante', 'Email', 'Empresa'].includes(options.hasText)); return scope('cell:' + options.hasText);
    },
    async waitFor(settings) { check(settings.timeout === 15000 && ['visible', 'hidden'].includes(settings.state));
      if (name === 'modal') check(state.modal === (settings.state === 'visible'), 'ACTUAL_MODAL_STATE');
      await mark('visible:' + name); },
    async textContent(settings) { check(settings.timeout === 15000); await mark('text:' + name);
      const map = { toast: '\n ' + (config.toastText ?? '¡Gracias por contactarnos! Nos pondremos en contacto contigo pronto.') + ' \n',
        subject: normalized.subject, 'cell-text:Consultante': normalized.name, 'cell-text:Email': normalized.email, 'cell-text:Empresa': normalized.company, message: normalized.message };
      check(Object.hasOwn(map, name), 'EXACT_RENDERED_FIELD'); return config.cell === name ? 'wrong' : map[name]; },
    async count() { check(name === 'contact-link'); await mark('count:contact-link'); return config.contactLink ? 1 : 0; }
  });
  const locate = (parent, selector) => {
    if (parent === 'page' && selector === '#contacto') return scope('form');
    if (parent === 'form' && selector.startsWith('#')) { const k = selector.slice(1); check(Object.hasOwn(contact, k)); return {
      async fill(value, settings) { check(settings.timeout === 15000 && value === contact[k]); check(state.frames.length === 7, 'SIX_INPUTS_AND_MIME_VERIFICATION_ACKED_BEFORE_UI'); state.form[k] = value; await mark('fill:contact'); },
      async inputValue(settings) { check(settings.timeout === 15000); await mark('reset:' + k); return state.form[k]; }
    }; }
    if (parent === 'page' && selector === 'app-contact > app-toast .toast-body') return scope('toast');
    if (parent === 'page' && selector.startsWith('[formcontrolname=')) return { async fill(value, settings) {
      check(settings.timeout === 15000); const k = selector.includes('email') ? 'email' : 'password'; state[k] = value; await mark('fill:credentials'); } };
    if (parent === 'page' && selector === 'app-contact-list-view tbody tr') return scope('rows');
    if (parent === 'modal' && selector === '.contact-detail h5') return scope('subject');
    if (parent === 'modal' && selector === '.contact-detail .row > div') return scope('cells');
    if (parent.startsWith('cell:') && selector === 'p') return scope('cell-text:' + parent.slice(5));
    check(parent === 'modal' && selector === '.message-content', 'SOURCE_BOUND_SELECTOR'); return scope('message');
  };
  const byRole = (parent, role, options) => {
    if (role === 'button') { check(options === undefined, 'NO_ACCESSIBLE_EXACT_ICON_NAME'); return scope('buttons:' + parent); }
    check(parent === 'page' && options.exact === true);
    if (role === 'heading') { check(['Mensajes de contacto', 'Clientes'].includes(options.name)); return scope('heading:' + options.name); }
    if (role === 'link') { check(options.name === 'Contactos'); return scope('contact-link'); }
    check(role === 'dialog' && options.name === 'Detalle del mensaje'); return scope('modal');
  };
  const page = { on(name, fn) { events.push('on:' + name); http.on(name, fn); }, off(name, fn) { events.push('off:' + name); http.off(name, fn); },
    async goto(url, settings) { check(settings.timeout === 15000 && url.startsWith(origin)); const path = url.slice(origin.length); await mark('goto:' + path);
      state.route = path;
      if (path === '/dashboard/contactos') {
        if (state.actor === 'admin') { check(state.completed['admin-users'], 'WAIT_ADMIN_INITIAL_BODY'); emit('collection', 'GET', '/api/contact-message?page=0&size=10', 200, pageBody([persisted]), 'Bearer ' + a1); }
        else { check(state.actor === 'user' && state.completed['user-companies'] && state.completed['user-clients'], 'WAIT_USER_INITIAL_BODIES');
          state.route = '/dashboard/clientes'; loads('guard'); if (config.guardFetch) emit('guard-contact', 'GET', '/api/contact-message', 403, {}, 'Bearer ' + a2); }
      }
      if (config.preflight && path === '/#contacto') traffic();
    },
    async waitForURL(url, settings) { check(settings.timeout === 15000 && url === origin + state.route, 'ORIGINAL_OBSERVED_UI_ROUTE'); await mark('url:' + state.route); },
    locator(selector) { return locate('page', selector); }, getByRole(role, options) { return byRole('page', role, options); },
    getByPlaceholder(label, options) { check(label === 'Buscar por nombre, email, empresa, asunto o mensaje...' && options.exact === true); return { async fill(value, settings) {
      check(value === normalized.subject && settings.timeout === 15000 && ++state.search === 1, 'ONE_ACTUAL_SEARCH');
      emit('search', 'GET', '/api/contact-message/search?query=' + encodeURIComponent(value) + '&page=0&size=10', 200, pageBody([persisted]), 'Bearer ' + a1); await mark('action:search');
    } }; }
  };
  let last; const counters = Object.fromEntries(['EMAIL', 'PASSWORD', 'BODY', 'ACCESS', 'REFRESH', 'VERIFICATION'].map(k => [k, 0]));
  const wire = { async send(frame) { last = frame; state.frames.push(frame); await mark('register:' + frame.kind); },
    async next(timeout) { check(timeout === 5000); if (config.registerWait && last.seq === config.registerWaitAt) await config.registerWait.promise;
      counters[last.kind]++; let ack = { schema: 1, ok: true, seq: last.seq, kind: last.kind, counts: { ...counters } };
      if (config.ack) ack = config.ack(ack, last); await mark('ack:' + last.kind); return ack; }, healthy: () => true };
  const genuineRemember = createPrivacyBrowserRemember({ wire, capture, binding: binding(), flow: 'CONTACT_LIMIT' });
  const remember = { remember: (kind, value) => genuineRemember.remember(kind, value), expectTokens() { state.expectTokens++; return genuineRemember.expectTokens(); } };
  const broker = Object.fromEntries(['inputsComplete', 'createdExact', 'adminReadsUnchanged', 'userDeniedUnchanged'].map((name, i) => [name, async (...args) => {
    check(args.length === 0, 'NO_FREE_HOOK_ARGS_OR_TOKEN_JSON'); state.hookCalls.push(name); await mark('hook:' + name);
    check(state.frames.length === [6, 7, 9, 11][i], 'REGISTRATION_ACKS_BEFORE_ASSERTION');
    if (name === 'inputsComplete') check(genuineRemember.status().phase === 'INPUTS' && state.expectTokens === 0);
    if (name === 'userDeniedUnchanged') check(state.frames.at(-2).value === a2 && state.frames.at(-1).value === r2, 'USER_ORIGINAL_IN_SHARED_REMEMBER_NOT_HOOK_ARGUMENT');
    if (config.rejectHook === name) throw rawError(); return config.falseHook !== name;
  }]));
  const f = { page, state, events, http, capture, attachment, remember, genuineRemember, broker, traffic, emit, mark, context, stop() { state.alive = false; },
    run(overrides = {}) { return runPrivacyBrowserContact({ page, origin, apiOrigin, contact, admin, user, verification, remember, broker, active: () => state.alive, ...overrides }); } };
  attachments.push(f); return f;
}
async function rejects(f, overrides = {}, expected) {
  let error; try { await f.run(overrides); } catch (e) { error = e; }
  check(error instanceof Error && /^CONTACT_[A-Z_]+$/.test(error.message) && !error.cause, 'FINITE_PRIVATE_ERROR');
  if (expected) check(error.message === 'CONTACT_' + expected, 'EXPECTED_FINITE_CODE');
  check(secrets.every(v => !JSON.stringify({ message: error.message, stack: error.stack, cause: error.cause }).includes(v)), 'NO_PRIVATE_DIAGNOSTIC_DATA');
  check(f.http.listenerCount('request') + f.http.listenerCount('response') === 0, 'BOTH_LISTENERS_DETACHED'); return error;
}

test('CONTACT import is inert one source-fixed export with no runtime activation or early privacy evaluation', async () => {
  const module = await import('./qa-privacy-browser-contact.mjs?inert'); check(Object.keys(module).join() === 'runPrivacyBrowserContact,runPrivacyBrowserContactWithError');
  const source = await readFile(new URL('./qa-privacy-browser-contact.mjs', import.meta.url), 'utf8');
  check(!/process\.|spawn|createServer|writeFile|console\.|\.seal\(|\.sealSecrets\(|\.evaluate\(|localStorage/.test(source), 'NO_ACTIVATION_OR_BORROWED_OWNERSHIP');
});
test('CONTACT nominal six functional eleven browser eleven registrations three assertion groups and one phase control remain partial', async () => {
  const f = fixture(), result = await f.run();
  check(result.schema === 1 && result.flow === 'CONTACT' && result.caseId === 'PUBLIC_ADMIN_USER' && result.state === 'CONTACT_SEQUENCE_OBSERVED'
    && result.counts.functional === 6 && result.counts.browser === 11 && result.counts.responses === 11 && result.counts.options === 0 && result.counts.assertions === 3 && result.counts.phaseControls === 1 && result.counts.auxiliary === null);
  check(result.c3 === 'INCOMPLETE' && !result.passed && !result.controlPassed && !result.privacyVerified && !result.errorToastRealObserved && !result.contactLimitObserved);
  check(Object.isFrozen(result) && Object.isFrozen(result.counts) && secrets.every(v => !JSON.stringify(result).includes(v)));
  check(f.state.frames.length === 11 && f.state.frames.map(r => r.kind).join() === 'EMAIL,EMAIL,PASSWORD,EMAIL,PASSWORD,BODY,VERIFICATION,ACCESS,REFRESH,ACCESS,REFRESH');
  check(f.state.frames.every((r, i) => r.seq === i + 1 && r.phase === (i < 6 ? 'INPUTS' : 'TOKENS')) && f.state.expectTokens === 1 && f.state.frames[5].value === body && f.state.frames[6].value === verification);
  check(f.events.slice(0, 2).join() === 'on:request,on:response' && f.state.hookCalls.join() === 'inputsComplete,createdExact,adminReadsUnchanged,userDeniedUnchanged');
  check(f.state.requests.filter(r => r.request.method() === 'POST').length === 4 && !f.state.requests.some(r => r.name === 'detail' || r.name === 'guard-contact'));
  const s = f.capture.secretSummary(); check(s.counts.email === 3 && s.counts.password === 2 && s.counts.body === 1 && s.counts.verification === 1 && s.counts.access === 2 && s.counts.refresh === 2 && !s.sealed && !s.complete);
});
test('CONTACT BODY requires exact primitive original order whitespace email case Unicode not preregistration aliases or login payload', async () => {
  for (const postData of [null, body + ' ', JSON.stringify({ email: normalized.email, name: normalized.name, company: normalized.company, subject: normalized.subject, message: normalized.message }),
    body.replace(normalized.email, normalized.email.toLowerCase()), body.replace('í', 'i'), JSON.stringify(admin), new String(body), new Proxy({}, {})]) {
    const f = fixture({ phase: 'contact', postData }); await rejects(f, {}, 'HTTP'); check(f.state.frames.length === 7 && !f.state.hookCalls.includes('createdExact'));
  }
  await rejects(fixture({ phase: 'contact', missingPostData: true }), {}, 'HTTP');
});
test('CONTACT exact DTO fields normalized email id and calendar timestamp reject false creation before SQL or mail hook', async () => {
  for (const patch of [{ email: normalized.email.toLowerCase() }, { name: contact.name }, { company: null }, { id: 'wrong' }, { createdAt: '2026-02-31T14:00:00' }, { createdAt: '2026-10-30T24:00:00' }, { extra: true }]) {
    const f = fixture({ phase: 'contact', body: { ...created, ...patch } }); await rejects(f, {}, 'RESPONSE'); check(!f.state.hookCalls.includes('createdExact'));
  }
});
test('CONTACT success Toast and reset are exact scoped DOM observations not error Toast or SMTP delivery evidence', async () => {
  for (const config of [{ toastText: 'Gracias' }, { toastText: 'No se pudo enviar el mensaje. Intentá nuevamente más tarde.' }, { reset: false }]) {
    const f = fixture(config); await rejects(f, {}, 'DOM'); check(!f.state.hookCalls.includes('createdExact'));
  }
});
test('CONTACT page envelopes require unique source row query page size totals and persisted microsecond precision without nanosecond equality', async () => {
  const f = fixture(); await f.run(); check(f.state.hookCalls.includes('adminReadsUnchanged'));
  for (const phase of ['collection', 'search']) for (const response of [pageBody([]), { ...pageBody([persisted]), page: 1 }, { ...pageBody([persisted]), size: 20 }, pageBody([persisted, persisted]), pageBody([{ ...persisted, id: '66666666-6666-4666-8666-666666666666' }]), pageBody([{ ...persisted, createdAt: '2026-10-30T14:00:00.123455' }])]) {
    const f = fixture({ phase, body: response }); await rejects(f, {}, 'RESPONSE'); check(!f.state.hookCalls.includes('adminReadsUnchanged'));
  }
  await rejects(fixture({ phase: 'search', body: pageBody([{ ...persisted, createdAt: '2026-10-30T14:00:00.123456001' }]) }), {}, 'RESPONSE');
});
test('CONTACT original sources require reference identity origin method complete query no duplicates or extra public POST', async () => {
  for (const phase of ['contact', 'admin-login', 'admin-users', 'collection', 'search', 'logout', 'user-login', 'user-companies', 'user-clients', 'guard-companies', 'guard-clients'])
    for (const key of ['clone', 'wrongOrigin', 'duplicate']) await rejects(fixture({ phase, [key]: true }), {}, 'HTTP');
  for (const [phase, delta] of [['contact', { method: 'PUT' }], ['collection', { url: '/api/contact-message?page=0&size=10&size=10' }], ['search', { url: '/api/contact-message/search?query=Other&page=0&size=10' }], ['search', { method: 'POST' }]]) await rejects(fixture({ phase, ...delta }), {}, 'HTTP');
  const f = fixture({ extraPost: true }); await rejects(f, {}, 'HTTP'); check(!f.state.hookCalls.includes('createdExact'));
});
test('CONTACT public POST no Bearer and original login logout payloads cannot be replaced by token aliases', async () => {
  for (const phase of ['contact', 'admin-login', 'logout', 'user-login']) await rejects(fixture({ phase, headers: { authorization: 'Bearer ' + a1 } }), {}, 'HTTP');
  for (const phase of ['admin-login', 'logout', 'user-login']) await rejects(fixture({ phase, postData: JSON.stringify({ refresh: r2 }) }), {}, 'HTTP');
  for (const phase of ['collection', 'search', 'admin-users', 'user-companies', 'guard-clients']) await rejects(fixture({ phase, headers: {} }), {}, 'HTTP');
});
test('CONTACT initial dashboard bodies must settle before next navigation not just status or route', async () => {
  for (const name of ['admin-users', 'user-companies', 'user-clients', 'guard-companies', 'guard-clients']) {
    const wait = deferred(), f = fixture({ finishedWait: wait, finishedPhase: name }); let done = false;
    const work = f.run().then(v => { done = true; return v; });
    try { while (!f.events.includes('finished:' + name)) await tick(); await tick(); check(!done && !f.state.hookCalls.includes('userDeniedUnchanged'), 'ORIGINAL_BODY_NOT_ABANDONED'); wait.resolve(); await work; } finally { wait.resolve(); }
  }
});
test('CONTACT unrelated GET OPTIONS or heading cannot substitute missing initial response and API extras are counted separately', async () => {
  const f = fixture({ phase: 'admin-users', suppress: true, preflight: true }); let done = false;
  const work = f.run().then(v => { done = true; return v; });
  while (!f.events.includes('url:/dashboard/usuarios')) await tick(); await tick(); check(!done && !f.events.includes('goto:/dashboard/contactos'));
  f.state.responses.find(r => r.name === 'admin-users').send(); const result = await work; check(result.counts.browser === 11 && result.counts.options === 1 && result.counts.responses === 12 && result.counts.functional === 6);
  let bad; bad = fixture({ touch: async name => { if (name === 'hook:createdExact') bad.traffic('GET', '/api/unrelated', 200); } }); await rejects(bad, {}, 'HTTP');
});
test('CONTACT modal displays complete assigned fields from row and USER guard never pretends to observe backend403', async () => {
  for (const cell of ['subject', 'cell-text:Consultante', 'cell-text:Email', 'cell-text:Empresa', 'message']) { const f = fixture({ cell }); await rejects(f, {}, 'DOM'); check(!f.state.hookCalls.includes('adminReadsUnchanged')); }
  await rejects(fixture({ modalFetch: true }), {}, 'HTTP'); await rejects(fixture({ guardFetch: true }), {}, 'HTTP'); await rejects(fixture({ contactLink: true }), {}, 'DOM');
});
test('CONTACT unexpected429 and every wrong status are sticky terminal without cooldown retry or next business assertion', async () => {
  for (const phase of ['contact', 'admin-login', 'admin-users', 'collection', 'search', 'logout', 'user-login', 'user-companies', 'guard-clients']) {
    const f = fixture({ phase, status: 429 }); await rejects(f); check(!f.state.hookCalls.includes('userDeniedUnchanged') && f.state.search <= 1);
  }
  for (const [phase, status] of [['contact', 200], ['collection', 201], ['search', 403], ['logout', 200], ['admin-login', 401], ['user-login', 403]]) await rejects(fixture({ phase, status }));
});
test('CONTACT four no-argument hooks separate phase from assertions false or rejected hooks never certify Java SQL SMTP', async () => {
  for (const name of ['inputsComplete', 'createdExact', 'adminReadsUnchanged', 'userDeniedUnchanged']) for (const key of ['falseHook', 'rejectHook']) {
    const f = fixture({ [key]: name }); await rejects(f, {}, 'BROKER'); check(f.state.hookCalls.at(-1) === name);
  }
});
test('CONTACT eleven genuine ACKs gate phase and subsequent UI with no seal rollback or fabricated source', async () => {
  for (let target = 1; target <= 11; target++) {
    const f = fixture({ ack: (ack, frame) => frame.seq === target ? { ...ack, seq: target + 1 } : ack }); await rejects(f, {}, 'REGISTRATION');
    check(f.capture.secretSummary().values === target && !f.capture.secretSummary().sealed, 'REGISTERED_ORIGINAL_RETAINED_ON_REJECTED_ACK');
    if (target <= 7) check(!f.events.includes('goto:/#contacto')); if (target >= 8) check(!f.state.hookCalls.includes('userDeniedUnchanged'));
  }
});
test('CONTACT admitted auth originals survive unexpected status role or fields before terminal denial without further UI', async () => {
  for (const phase of ['admin-login', 'user-login']) for (const status of [401, 403, 429]) {
    const f = fixture({ phase, status }); await rejects(f, {}, 'STATUS'); const count = phase === 'admin-login' ? 1 : 2;
    check(f.capture.secretSummary().counts.access === count && f.capture.secretSummary().counts.refresh === count, 'AUTH_STRINGS_ACKED_BEFORE_STATUS_DENIAL');
    check(!f.state.hookCalls.includes(phase === 'admin-login' ? 'adminReadsUnchanged' : 'userDeniedUnchanged'));
  }
  for (const phase of ['admin-login', 'user-login']) for (const patch of [{ role: 'OTHER' }, { extra: true }, { refresh: 123 }]) {
    const f = fixture({ phase, body: { access: phase === 'admin-login' ? a1 : a2, refresh: phase === 'admin-login' ? r1 : r2, role: phase === 'admin-login' ? 'ADMIN' : 'USER', ...patch } });
    await rejects(f); check(f.capture.secretSummary().counts.access === (phase === 'admin-login' ? 1 : 2));
  }
});
test('CONTACT trusted auth JSON and ACK stay retained across later replay fault but harness never resumes', async () => {
  for (const phase of ['admin-login', 'user-login']) for (const at of ['json', 'ack']) {
    const wait = deferred(), target = phase === 'admin-login' ? 8 : 10;
    const f = fixture(at === 'json' ? { phase, jsonWait: wait } : { registerWait: wait, registerWaitAt: target }); let done = false;
    const work = rejects(f, {}, 'HTTP').then(() => { done = true; });
    try { while (at === 'json' ? !f.events.includes('json:' + phase) : f.state.frames.length < target) await tick();
      f.state.responses.find(r => r.name === phase).send(); await tick(); check(!done, 'JSON_OR_ACK_NOT_ABANDONED'); wait.resolve(); await work;
      check(f.capture.secretSummary().counts.access === (phase === 'admin-login' ? 1 : 2) && f.capture.secretSummary().counts.refresh === (phase === 'admin-login' ? 1 : 2));
    } finally { wait.resolve(); }
  }
});
test('CONTACT foreign response identity or control STOP never grants new auth preservation IO', async () => {
  for (const phase of ['admin-login', 'user-login']) for (const key of ['clone', 'wrongOrigin']) {
    const f = fixture({ phase, status: 403, [key]: true }); await rejects(f, {}, 'HTTP'); check(f.capture.secretSummary().counts.access === (phase === 'admin-login' ? 0 : 1));
  }
  for (const phase of ['admin-login', 'user-login']) { let f; f = fixture({ phase, status: 429, touch: async name => { if (name === 'action:' + phase) f.stop(); } });
    await rejects(f, {}, 'STOPPED'); check(!f.events.includes('json:' + phase)); }
  const wait = deferred(), f = fixture({ phase: 'admin-login', status: 429, jsonWait: wait }), work = rejects(f, {}, 'STOPPED');
  try { while (!f.events.includes('json:admin-login')) await tick(); f.stop(); wait.resolve(); await work; check(f.state.frames.length === 7); } finally { wait.resolve(); }
  for (const at of ['json', 'ack']) for (const status of [200, 403]) {
    const wait = deferred(), f = fixture(at === 'json' ? { phase: 'admin-login', status, jsonWait: wait } : { phase: 'admin-login', status, registerWait: wait, registerWaitAt: 8 });
    const work = rejects(f, {}, 'HTTP');
    try { while (at === 'json' ? !f.events.includes('json:admin-login') : f.state.frames.length < 8) await tick();
      const original = f.state.responses.find(r => r.name === 'admin-login').response;
      f.http.emit('response', { ...original, url: () => origin + '/api/auth/login' }); wait.resolve(); await work;
      check(f.state.frames.length === (at === 'json' ? 7 : 8) && f.capture.secretSummary().counts.refresh === 0, 'FOREIGN_SOURCE_PREVENTS_ANY_NEW_PRESERVATION_REGISTRATION');
    } finally { wait.resolve(); }
  }
});
test('CONTACT STOP remains sticky across input phase form body hooks initial loads and final assertions', async () => {
  for (const point of ['register:EMAIL', 'hook:inputsComplete', 'fill:contact', 'json:contact', 'hook:createdExact', 'finished:admin-users', 'json:search', 'hook:adminReadsUnchanged', 'finished:user-companies', 'hook:userDeniedUnchanged']) {
    let f; f = fixture({ touch: async name => { if (name === point) f.stop(); } }); await rejects(f, {}, 'STOPPED');
  }
});
test('CONTACT STOP waits original pending registration ACK without abandoning it or starting subsequent work', async () => {
  const wait = deferred(), f = fixture({ registerWait: wait, registerWaitAt: 8 }); let done = false;
  const work = rejects(f, {}, 'STOPPED').then(() => { done = true; });
  try { while (f.state.frames.length < 8) await tick(); f.stop(); await tick(); check(!done && !f.state.hookCalls.includes('adminReadsUnchanged')); wait.resolve(); await work;
    check(f.state.frames.length === 8, 'NO_REFRESH_REGISTRATION_AFTER_STOP_DURING_ACCESS_ACK'); } finally { wait.resolve(); }
});
test('CONTACT response timer never abandons original SDK action even after observed response and timeout', async t => {
  const timers = [], entered = deferred(), release = deferred(); let done = false;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { check(ms === 15000); timers.push(fn); return {}; }); t.mock.method(globalThis, 'clearTimeout', () => {});
  const f = fixture({ phase: 'contact', suppress: true, touch: async name => { if (name === 'action:contact') { entered.resolve(); await release.promise; } } });
  const work = rejects(f, {}, 'HTTP').then(() => { done = true; });
  try { await entered.promise; timers.at(-1)(); await tick(); check(!done && !f.state.hookCalls.includes('createdExact'), 'ORIGINAL_SDK_ACTION_RETAINED'); release.resolve(); await work; }
  finally { release.resolve(); try { await work; } finally { t.mock.restoreAll(); } }
});
test('CONTACT getters Proxy capability and foreign errors never execute untrusted accessors or reveal raw diagnostic material', async () => {
  let reads = 0; const trap = () => { reads++; throw rawError(); }, proxy = new Proxy({}, { get: trap, ownKeys: trap, getPrototypeOf: trap });
  for (const key of ['contact', 'admin', 'user', 'broker', 'page', 'remember']) await rejects(fixture(), { [key]: proxy });
  const unsafePage = {}; Object.defineProperty(unsafePage, 'on', { get: trap }); await rejects(fixture(), { page: unsafePage });
  const responseBody = { ...created }; Object.defineProperty(responseBody, 'email', { get: trap, enumerable: true }); await rejects(fixture({ phase: 'contact', body: responseBody }), {}, 'RESPONSE');
  const hdr = {}; Object.defineProperty(hdr, 'authorization', { get: trap, enumerable: true }); await rejects(fixture({ phase: 'contact', headers: hdr }), {}, 'HTTP');
  await rejects(fixture({ phase: 'contact', postDataThrows: proxy }), {}, 'HTTP');
  const f = fixture({ touch: async name => { if (name === 'action:search') throw proxy; } }); await rejects(f, {}, 'FORM'); check(reads === 0, 'NO_UNTRUSTED_GETTER_OR_PROXY_READ');
});
test('CONTACT closed admission rejects extra roles flags invalid bounds and UTF8 frame overflow before any UI', async () => {
  for (const delta of [{ flow: 'CONTACT' }, { origin: origin + '/' }, { apiOrigin: origin }, { contact: { ...contact, company: ' ' } }, { contact: { ...contact, name: 'ab' } }, { admin: { ...admin, role: 'ADMIN' } }, { verification: 'short' }, { user: admin }]) {
    const f = fixture(); await rejects(f, delta); check(f.events.length === 0, 'ADMISSION_BEFORE_LISTENERS');
  }
  const f = fixture(); delete f.broker.createdExact; await rejects(f); check(f.events.length === 0);
  const huge = fixture(); await rejects(huge, { contact: { ...contact, message: '😀'.repeat(1200) } }, 'REGISTRATION'); check(huge.events.length === 0);
});
test('CONTACT both detach attempts preserve primary plus cleanup code and counts include original late response only after off', async () => {
  const f = fixture({ phase: 'extra', suppress: true }), originalHook = f.broker.userDeniedUnchanged, off = f.page.off; let late;
  f.broker.userDeniedUnchanged = async () => { const ok = await originalHook(); late = f.traffic(); return ok; };
  f.page.off = async (name, fn) => { off(name, fn); if (name === 'request') { await Promise.resolve(); late.send(); } };
  const result = await f.run(); check(result.counts.options === 1 && result.counts.responses === 12 && result.counts.browser === 11, 'POST_DETACH_COUNTS_NOT_STALE');
  const bad = fixture({ phase: 'logout', status: 500 }), remove = bad.page.off; bad.page.off = async (name, fn) => { remove(name, fn); throw rawError(); };
  const error = await rejects(bad); check(error.cleanupCode === 'CONTACT_DETACH' && bad.events.includes('off:request') && bad.events.includes('off:response'));
  const detached = fixture(), removeOnly = detached.page.off; detached.page.off = async (name, fn) => { removeOnly(name, fn); throw rawError(); }; await rejects(detached, {}, 'DETACH');
});
test('CONTACT late STOP replay or unexpected traffic during detach denies stale nominal after completed sequence', async () => {
  for (const mode of ['STOP', 'REPLAY', 'FOREIGN']) { const f = fixture(), off = f.page.off;
    f.page.off = async (name, fn) => { if (name === 'request' && mode === 'FOREIGN') f.traffic('GET', '/api/unrelated', 200); off(name, fn);
      if (name === 'request') { if (mode === 'STOP') f.stop(); else if (mode === 'REPLAY') f.state.responses.find(r => r.name === 'search').send(); } };
    await rejects(f, {}, mode === 'STOP' ? 'STOPPED' : 'HTTP');
  }
});
test('CONTACT source pins confirm Angular payload public exemption modal from row guard Toast and backend MIME contract without SUT execution', async () => {
  const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
  const [form, html, list, listHtml, service, auth, guard, controller, dto, notification, fixtureSource] = await Promise.all([
    'frontend/src/app/pages/landing/contact/contact.ts', 'frontend/src/app/pages/landing/contact/contact.html',
    'frontend/src/app/pages/user-dashboard/contact/contact-list-view/contact-list-view.ts', 'frontend/src/app/pages/user-dashboard/contact/contact-list-view/contact-list-view.html',
    'frontend/src/app/services/contact/contact-service.ts', 'frontend/src/app/interceptors/auth.interceptor.ts', 'frontend/src/app/guards/admin.guard.ts',
    'backend/src/main/java/com/Guimero/GestionTotal/Controllers/ContactController.java', 'backend/src/main/java/com/Guimero/GestionTotal/Dtos/Contact/CreateContactDTO.java',
    'backend/src/main/java/com/Guimero/GestionTotal/Services/ContactNotificationService.java', 'backend/src/test/java/com/Guimero/GestionTotal/BusinessAcceptanceFixture.java'].map(read));
  check(form.includes('name: this.formData.name.trim()') && form.includes('email: this.formData.email,') && form.includes('company: this.formData.company?.trim() || undefined') && form.includes('f.resetForm()') && form.includes('¡Gracias por contactarnos! Nos pondremos en contacto contigo pronto.'));
  check(html.includes('id="contacto"') && html.includes('limits.remainingOperation(\'contact\') > 0') && html.includes('Enviar Mensaje'));
  check(html.indexOf('</section>') < html.indexOf('<app-toast'), 'LOCAL_TOAST_IS_SIBLING_OF_CONTACT_SECTION');
  check(list.includes('timer(250)') && list.includes('viewContact(contact: Contact)') && list.includes('this.selectedContact.set(contact)') && listHtml.includes('Detalle del mensaje') && listHtml.includes('Leer mensaje') && service.includes('params: { query, page, size }'));
  check(auth.includes("'/api/contact-message'") && guard.includes("router.parseUrl('/dashboard/clientes')") && controller.includes('HttpStatus.CREATED') && controller.includes("hasRole('ADMIN')") && dto.includes('@Size(max = 5000)'));
  check(notification.includes('message.setTo(recipient)') && notification.includes('message.setReplyTo(contact.getEmail())') && notification.includes('contact.getEmail(),') && fixtureSource.includes('recipient@example.invalid'));
});

// QA281 reuses the original CONTACT/Remember/capture fixture. Only the new branch's Page/SQL hooks are FAKE.
const errorToast = 'No se pudieron cargar los mensajes de contacto.';
const errorEnvelope = () => ({ status: 500, code: 'INTERNAL_ERROR', message: 'Ocurrió un error inesperado', errors: {} });
async function until281(predicate) { const end = performance.now() + 5000; while (!predicate()) { check(performance.now() < end, 'QA281_FINITE_OBSERVATION'); await tick(); } }
function errorFixture(config = {}) {
  const f = fixture({ phase: 'error-search', ...config }, config.normalizedInputs ? normalized : contact), locate = f.page.locator, placeholder = f.page.getByPlaceholder;
  f.state.armCalls = 0; f.state.restoreCalls = 0; f.state.errorRequested = false;
  const rowsBefore = [normalized.subject + '\n' + normalized.name + '\n' + normalized.email + '\n' + normalized.company];
  f.broker.armSearchFailure = async (...args) => {
    check(args.length === 0 && f.state.frames.length === 9 && f.state.completed.search && f.state.completed['admin-users'], 'QA281_SOURCE_FIXED_ARM_AFTER_ORIGINALS');
    f.state.armCalls++; f.state.fault = true; f.state.hookCalls.push('armSearchFailure'); await f.mark('hook:armSearchFailure');
    if (config.armWait) await config.armWait.promise; if (config.armReject) throw rawError(); return config.armFalse !== true;
  };
  f.broker.restoreAndAssertUnchanged = (...args) => {
    check(args.length === 0 && f.state.armCalls === 1, 'QA281_SOURCE_FIXED_RESTORE'); f.state.restoreCalls++; f.state.restoreAlive = f.state.alive;
    f.state.hookCalls.push('restoreAndAssertUnchanged');
    const original = (async () => { await f.mark('hook:restoreAndAssertUnchanged'); if (config.restoreWait) await config.restoreWait.promise;
      if (config.restoreReject) throw config.restoreError ?? rawError(); if (config.restoreFalse) return false;
      f.state.fault = false; await f.mark('restore:returned'); return true; })();
    f.state.restoreOriginal = original; return original;
  };
  f.page.getByPlaceholder = (label, options) => {
    const first = placeholder(label, options);
    return { async fill(value, settings) {
      if (value === normalized.subject) return first.fill(value, settings);
      check(value === 'qa052-error-' + normalized.subject && settings.timeout === 15000 && f.state.search === 1 && f.state.fault && f.state.actor === 'admin', 'QA281_DISTINCT_SOURCE_QUERY_ADMIN');
      f.state.search++; f.state.errorRequested = true;
      f.emit('error-search', 'GET', '/api/contact-message/search?query=' + encodeURIComponent(value) + '&page=0&size=10', 500, errorEnvelope(), 'Bearer ' + a1);
      const message = { type: () => 'error', text: () => errorToast, args: () => [], location: () => ({ url: '', line: 0, column: 0 }) };
      if (!config.manualConsole) { f.http.emit('console', message); f.context.emit('console', message); if (config.duplicateConsole) f.http.emit('console', message); }
      await f.mark('action:error-search');
    } };
  };
  f.page.locator = selector => {
    if (selector === 'app-contact-list-view tbody tr') return { ...locate(selector), async allTextContents() {
      await f.mark(f.state.errorRequested ? 'error:rows-after' : 'error:rows-before'); return f.state.errorRequested && config.rowsChanged ? ['different-row'] : [...rowsBefore];
    } };
    if (selector === 'app-contact-list-view tbody .placeholder-wave') return { async count() { await f.mark('error:placeholder-count'); return f.state.errorRequested && config.loading ? 1 : 0; } };
    if (selector === 'app-contact-list-view tbody:has(.placeholder-wave)') return { async waitFor(settings) {
      check(settings.state === 'hidden' && settings.timeout === 15000); await f.mark('error:loading-hidden'); if (config.loading) throw rawError();
    } };
    if (selector === 'app-contact-list-view > app-toast .toast.text-bg-danger[role="alert"]') return {
      async waitFor(settings) { check(settings.state === 'visible' && settings.timeout === 15000); await f.mark('error:toast-visible'); if (config.globalToastOnly) throw rawError(); },
      locator(child) { check(child === '.toast-body'); return { async textContent(settings) { check(settings.timeout === 15000); await f.mark('error:toast-text'); return config.errorToastText ?? '\n ' + errorToast + ' \n'; } }; }
    };
    return locate(selector);
  };
  f.runError = (overrides = {}) => runPrivacyBrowserContactWithError({ page: f.page, origin, apiOrigin, contact, admin, user, verification, remember: f.remember, broker: f.broker, active: () => f.state.alive, ...overrides });
  return f;
}
async function rejects281(f, expected) {
  let error; try { await f.runError(); } catch (e) { error = e; }
  check(error instanceof Error && /^CONTACT_[A-Z_]+$/.test(error.message) && !error.cause, 'QA281_FINITE_ERROR');
  if (expected) check(error.message === 'CONTACT_' + expected, 'QA281_EXPECTED_CODE');
  check(secrets.every(v => !JSON.stringify({ message: error.message, stack: error.stack, cleanupCode: error.cleanupCode }).includes(v)), 'QA281_NO_RAW');
  check(['request', 'response', 'console'].every(k => f.http.listenerCount(k) === 0), 'QA281_ALL_DETACHED'); return error;
}
// QA293 reuses the existing strict Page/HTTP/DOM error fixture; importing does not run selected-out tests.
export function contactBrokerModelFixture() {
  const f = errorFixture({ normalizedInputs: true });
  return { ...f, binding: binding(), source: { origin, apiOrigin, contact: normalized, admin, user, verification } };
}
const noLogout281 = f => check(!f.events.includes('click:Cerrar sesión') && !f.state.hookCalls.includes('userDeniedUnchanged'), 'QA281_NO_POST_FAILURE_UI');

test('QA281 nominal fixed error variant observes original500 local Toast preserved rows restoration and exact partial counters', async () => {
  const f = errorFixture(), result = await f.runError();
  check(result.caseId === 'PUBLIC_ADMIN_USER_ERROR' && result.state === 'CONTACT_ERROR_SEQUENCE_OBSERVED' && result.errorToastRealObserved
    && result.counts.functional === 7 && result.counts.browser === 12 && result.counts.responses === 12 && result.counts.assertions === 4 && result.counts.phaseControls === 2 && result.counts.auxiliary === null);
  check(!result.passed && !result.controlPassed && !result.privacyVerified && result.c3 === 'INCOMPLETE' && !result.contactLimitObserved && Object.isFrozen(result.counts));
  check(f.state.hookCalls.join() === 'inputsComplete,createdExact,adminReadsUnchanged,armSearchFailure,restoreAndAssertUnchanged,userDeniedUnchanged');
  check(f.events.indexOf('finished:search') < f.events.indexOf('hook:armSearchFailure') && f.events.indexOf('error:rows-after') < f.events.indexOf('hook:restoreAndAssertUnchanged') && f.events.indexOf('restore:returned') < f.events.indexOf('click:Cerrar sesión'));
  check(f.state.armCalls === 1 && f.state.restoreCalls === 1 && f.state.completed['error-search'] && f.state.frames.length === 11 && f.state.frames[5].value === body && f.state.search === 2);
  const summary = f.capture.secretSummary(); check(summary.counts.body === 1 && summary.counts.email === 3 && summary.counts.password === 2 && summary.counts.access === 2 && summary.counts.refresh === 2 && summary.counts.verification === 1 && !summary.sealed);
  check(['request', 'response', 'console'].every(k => f.http.listenerCount(k) === 0));
  const late = errorFixture(), off = late.page.off; let response;
  const hook = late.broker.userDeniedUnchanged; late.broker.userDeniedUnchanged = async () => { const ok = await hook(); response = late.traffic().response; return ok; };
  late.page.off = async (kind, fn) => { if (kind === 'request') { off(kind, fn); late.http.emit('response', { ...response }); } else off(kind, fn); };
  await rejects281(late, 'HTTP'); // A duplicate late response cannot turn the already observed500 into nominal.
});
test('QA281 wrong status envelope foreign references auth query duplicate and extra traffic deny while always restoring', async () => {
  const modes = [...[200, 204, 401, 403, 429].map(status => ({ status })), ...[{ status: 400 }, { code: 'OTHER' }, { message: 'other' }, { errors: { field: 'private' } }, { extra: true }].map(patch => ({ body: { ...errorEnvelope(), ...patch } })),
    { clone: true }, { wrongOrigin: true }, { duplicate: true }, { headers: {} }, { method: 'POST' }, { postData: 'not-null' }, { url: '/api/contact-message/search?query=Other&page=0&size=10' }];
  for (const config of modes) { const f = errorFixture(config); await rejects281(f); check(f.state.armCalls === 1 && f.state.restoreCalls === 1); noLogout281(f); }
  let f; f = errorFixture({ touch: async name => { if (name === 'action:error-search') f.traffic('POST', '/api/auth/refresh', 200); } }); await rejects281(f, 'HTTP'); check(f.state.restoreCalls === 1); noLogout281(f);
});
test('QA281 incorrect global Toast changed rows loading and repeated error console never certify the error phase', async () => {
  for (const config of [{ errorToastText: 'other' }, { globalToastOnly: true }, { rowsChanged: true }, { loading: true }, { duplicateConsole: true }]) {
    const f = errorFixture(config); await rejects281(f); check(f.state.restoreCalls === 1); noLogout281(f);
  }
});
test('QA281 STOP SDK and rejected arm ACK enter the same ungated restore once without further UI', async () => {
  for (const point of ['hook:armSearchFailure', 'finished:error-search', 'action:error-search', 'error:toast-text', 'error:loading-hidden']) {
    let f; f = errorFixture({ touch: async name => { if (name === point) f.stop(); } }); await rejects281(f, 'STOPPED'); check(f.state.restoreCalls === 1 && f.state.restoreAlive === false); noLogout281(f);
  }
  for (const config of [{ armFalse: true }, { touch: async name => { if (name === 'action:error-search') throw rawError(); } }]) {
    const f = errorFixture(config); await rejects281(f); check(f.state.restoreCalls === 1); noLogout281(f);
  }
});
test('QA281 effective arm rejection and pending SDK or finished originals remain joined before restore and every detach attempt', async () => {
  const restore = deferred(), f = errorFixture({ armReject: true, restoreWait: restore }), off = f.page.off; let done = false;
  f.page.off = async (kind, fn) => { off(kind, fn); throw rawError(); }; const work = rejects281(f, 'BROKER').then(e => { done = true; return e; });
  try { await until281(() => f.state.restoreCalls === 1); f.stop(); await tick(); check(!done && !f.events.some(e => e.startsWith('off:')), 'QA281_RESTORE_ORIGINAL_NOT_ABANDONED'); restore.resolve(); const e = await work;
    check(e.cleanupCode === 'CONTACT_DETACH' && f.state.restoreCalls === 1 && ['request', 'response', 'console'].every(k => f.events.includes('off:' + k))); noLogout281(f);
  } finally { restore.resolve(); await work; }
  const action = deferred(), entered = deferred(), finish = deferred(); let pending;
  pending = errorFixture({ finishedWait: finish, finishedPhase: 'error-search', touch: async name => { if (name === 'action:error-search') { entered.resolve(); await action.promise; } } });
  let ended = false; const joined = rejects281(pending, 'STOPPED').then(() => { ended = true; });
  try { await entered.promise; pending.stop(); await tick(); check(!ended && pending.state.restoreCalls === 0); action.resolve(); await tick(); await tick(); check(!ended && pending.state.restoreCalls === 0, 'QA281_FINISHED_ORIGINAL_NOT_ABANDONED'); finish.resolve(); await joined; check(pending.state.restoreCalls === 1); noLogout281(pending); }
  finally { action.resolve(); finish.resolve(); await joined; }
});
test('QA281 pending or failed restore prevents nominal and post UI even with late callbacks and preserves finite cleanup failure', async () => {
  for (const kind of ['false', 'reject']) { const wait = deferred(); let reads = 0; const opaque = new Proxy(new Error(), { get() { reads++; throw rawError(); } });
    const f = errorFixture({ restoreWait: wait, restoreFalse: kind === 'false', restoreReject: kind === 'reject', restoreError: opaque }), off = f.page.off;
    if (kind === 'reject') f.page.off = async (name, fn) => { off(name, fn); throw rawError(); };
    let done = false; const work = rejects281(f, 'RESTORE').then(e => { done = true; return e; });
    try { await until281(() => f.state.restoreCalls === 1); f.state.responses.find(r => r.name === 'error-search').send(); await tick(); check(!done && !f.events.some(e => e.startsWith('off:'))); noLogout281(f);
      wait.resolve(); const error = await work; check(error.cleanupCode === (kind === 'reject' ? 'CONTACT_RESTORE_AND_DETACH' : 'CONTACT_RESTORE') && f.state.restoreCalls === 1 && reads === 0 && f.state.fault); noLogout281(f);
    } finally { wait.resolve(); await work; }
  }
  for (const at of ['restore', 'off-request']) {
    const restore = deferred(), bodyFinished = deferred(), f = errorFixture({ suppress: true, manualConsole: true, restoreWait: restore, finishedWait: bodyFinished, finishedPhase: 'error-search', touch: async name => { if (name === 'action:error-search') throw rawError(); } });
    const off = f.page.off; if (at === 'off-request') f.page.off = async (name, fn) => { off(name, fn); if (name === 'request') f.state.responses.find(r => r.name === 'error-search').send(); };
    let done = false; const work = rejects281(f, 'FORM').then(() => { done = true; });
    try { await until281(() => f.state.restoreCalls === 1); if (at === 'restore') f.state.responses.find(r => r.name === 'error-search').send(); restore.resolve(); await until281(() => f.events.includes('finished:error-search')); await tick();
      check(!done && !f.events.includes('off:response'), 'QA281_LATE_FIRST_FINISHED_ORIGINAL_RETAINED'); if (at === 'restore') check(!f.events.includes('off:request')); noLogout281(f);
      bodyFinished.resolve(); await work; check(f.events.filter(v => v === 'finished:error-search').length === 1 && f.state.restoreCalls === 1); noLogout281(f);
    } finally { restore.resolve(); bodyFinished.resolve(); await work; }
  }
});
