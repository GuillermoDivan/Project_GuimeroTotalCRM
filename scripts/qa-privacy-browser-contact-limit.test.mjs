import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';
import { runPrivacyBrowserContactLimit } from './qa-privacy-browser-contact-limit.mjs';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

// Core/Remember/capture genuine; Page/DOM/Angular/HTTP/monotonic clock/timers/Java/SQL/SMTP/wire FAKE.
// Advancing this mock clock proves NO real three-second wait or native product/limiter behavior.
const check = (value, label = 'LIMIT_FAKE_CONTRACT') => assert.ok(value, label);
const origin = 'http://127.0.0.1:45347', apiOrigin = 'http://127.0.0.1:45348';
const contact = Object.freeze({ name: '  Visitante ñ  ', email: 'Limit.Case@example.invalid', company: '  Empresa Uno  ', subject: '  ConsultaLimitUnica  ', message: '  Mensaje íntegro\nSegunda línea  ' });
const expected = Object.fromEntries(Object.entries(contact).map(([k, v]) => [k, k === 'email' ? v : v.trim()])), body = JSON.stringify(expected);
const first = { id: '11111111-1111-4111-8111-111111111111', ...expected, createdAt: '2026-10-30T15:00:00.123456789' };
const second = { ...first, id: '22222222-2222-4222-8222-222222222222', createdAt: '2026-10-30T15:00:04.123456789' };
const denial = { status: 429, code: 'RATE_LIMIT_EXCEEDED', message: 'Demasiadas solicitudes. Reintenta mas tarde.', errors: {} };
const values = [...Object.values(contact), ...Object.values(expected), body, 'fixture-other-functional-input', 'PRIVATE_RAW'];
const rawError = () => new Error(values.join(' ')), deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const binding = () => ({ run: '20261030030000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222', operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'Q'.repeat(43) });
const fixtures = [];
afterEach(async () => { for (const f of fixtures.splice(0)) f.restore(); for (const f of closing.splice(0)) { await f.attachment.close(); check(f.capture.captureSummary().sourceComplete, 'FAKE_SOURCE_CAPTURE_CLOSED'); } });
const closing = [];

function fixture(t, config = {}) {
  const events = [], http = new EventEmitter(), context = new EventEmitter(), capture = new PrivacyBrowserCapture();
  context.pages = () => []; context.close = async () => context.emit('close'); const attachment = capture.attach(context);
  context.emit('console', { args: () => [], text: () => 'ordinary limit diagnostic', type: () => 'log', location: () => ({ url: '', line: 0, column: 0 }) });
  const state = { alive: true, now: 100, route: '', form: {}, frames: [], requests: [], responses: [], hooks: [], clicks: 0, options: 0, timers: [], clockReads: 0, expectTokens: 0 };
  const mark = async name => { events.push(name); if (config.touch) await config.touch(name); };
  const emit = (name, verb, status, responseBody, postData = body, responseHeaders = { 'retry-after': '3' }) => {
    const selected = config.phase === name;
    const request = { url: () => (selected && config.foreign ? origin : apiOrigin) + (selected && config.url ? config.url : '/api/contact-message'),
      method: () => selected && config.method ? config.method : verb,
      headers: () => selected && Object.hasOwn(config, 'requestHeaders') ? config.requestHeaders : {},
      postData: () => { if (selected && config.postDataThrows) throw config.postDataThrows; return selected && Object.hasOwn(config, 'postData') ? config.postData : postData; } };
    if (selected && config.missingPostData) delete request.postData;
    if (selected && Object.hasOwn(config, 'status')) status = config.status;
    if (selected && Object.hasOwn(config, 'body')) responseBody = config.body;
    if (selected && Object.hasOwn(config, 'headers')) responseHeaders = config.headers;
    state.requests.push({ name, request, at: state.now }); http.emit('request', request);
    const response = { url: request.url, request: () => selected && config.clone ? { ...request } : request, status: () => status,
      headers: () => { events.push('headers:' + name); if (config.headerTouch && selected) config.headerTouch(state); return responseHeaders; },
      async json() { await mark('json:' + name); if (selected && config.jsonWait) await config.jsonWait.promise; return responseBody; },
      async finished() { await mark('finished:' + name); if (selected && config.finishedWait) await config.finishedWait.promise; return selected && config.finishedError ? rawError() : null; } };
    if (selected && config.missingResponseHeaders) delete response.headers;
    const send = () => http.emit('response', response); state.responses.push({ name, response, send });
    if (!(selected && config.suppress)) { send(); if (selected && config.duplicate) send(); }
    return { request, response, send, status };
  };
  const extra = (verb = 'POST', respond = false) => {
    if (respond) return emit('extra', verb, verb === 'OPTIONS' ? 204 : 201, first);
    const request = { url: () => apiOrigin + '/api/contact-message', method: () => verb, headers: () => ({}), postData: () => body };
    state.requests.push({ name: 'silent-extra', request, at: state.now }); http.emit('request', request); return { request };
  };
  const input = k => ({ async fill(value, settings) { check(settings.timeout === 15000 && value === contact[k]); state.form[k] = value; await mark('fill:' + k); },
    async inputValue(settings) { check(settings.timeout === 15000); await mark('value:' + k); return config.changedField === k && state.clicks >= 2 ? 'wrong' : state.form[k]; } });
  const submit = { async click(settings) {
    check(Object.keys(settings).join() === 'timeout' && settings.timeout === 15000 && !config.ambiguousButton, 'STRICT_ORIGINAL_CLICK_WITHOUT_FORCE');
    check(state.route === '/#contacto' && Object.keys(contact).every(k => state.form[k] === contact[k]), 'ASSIGNED_FORM_VALUES_ACTUALLY_FILLED');
    const index = ++state.clicks, name = ['first', 'rejected', 'second'][index - 1]; check(name, 'NO_MORE_THAN_THREE_MANUAL_CLICKS');
    if (index === 3) check(state.now >= 1100 + 1000 * Number(config.phase === 'rejected' && /^[1-3]$/.test(config.headers?.['retry-after'] ?? '') ? config.headers['retry-after'] : '3'), 'NO_MANUAL_CLICK_BEFORE_HEADER_DEADLINE_AND_TICK');
    events.push('click:' + name); const row = emit(name, 'POST', index === 2 ? 429 : 201, index === 2 ? denial : index === 1 ? first : second);
    if (index !== 2 && row.status === 201 && config.reset !== false) state.form = Object.fromEntries(Object.keys(contact).map(k => [k, '']));
    if (config.extraDuringAction === index) extra('POST');
    await mark('action:' + name);
  },
  async isDisabled(settings) { check(settings.timeout === 15000 && state.clicks === 2, 'ONLY_DISABLED_INSPECTION_NO_CLICK_WAIT'); await mark('disabled'); return config.disabledBefore !== false; },
  async isEnabled(settings) { check(settings.timeout === 15000 && state.clicks === 2); await mark('enabled'); return config.enabledAfter !== false; } };
  const buttons = { filter(options) {
    const regex = options.hasText; check(Object.keys(options).join() === 'hasText' && regex instanceof RegExp && regex.flags === '' && regex.source === '^\\s*Enviar\\s+Mensaje\\s*$'
      && regex.test(' \nEnviar \nMensaje ') && !regex.test('Enviando...') && !regex.test('No Enviar Mensaje') && !regex.test('Enviar Mensaje extra'), 'ANCHORED_DOM_LABEL_NOT_GLYPH_ACCESSIBLE_NAME'); return submit;
  } };
  const form = { locator(selector) { check(/^#(name|email|company|subject|message)$/.test(selector)); return input(selector.slice(1)); },
    getByRole(role, options) { check(role === 'button' && options === undefined, 'ROLE_ONLY_STRICT_UNIQUE'); return buttons; } };
  const toast = global => ({ async waitFor(settings) { check(settings.state === 'visible' && settings.timeout === 15000); await mark(global ? 'global:visible' : 'success:visible'); },
    async textContent(settings) { check(settings.timeout === 15000); await mark(global ? 'global:text' : 'success:text'); return '\n ' + (global
      ? config.globalToast ?? 'Demasiadas solicitudes. Esperá 3 segundos antes de volver a intentar manualmente.'
      : config.successToast ?? '¡Gracias por contactarnos! Nos pondremos en contacto contigo pronto.') + ' \n'; } });
  const page = { on(name, fn) { events.push('on:' + name); http.on(name, fn); }, off(name, fn) { events.push('off:' + name); http.off(name, fn); },
    async goto(url, settings) { check(url === origin + '/#contacto' && settings.timeout === 15000); state.route = '/#contacto'; await mark('goto'); if (config.options) extra('OPTIONS', true); },
    locator(selector) { if (selector === '#contacto') return form; if (selector === 'app-contact > app-toast .toast-body') return toast(false);
      check(selector === 'app-root > app-toast .toast-body', 'GLOBAL_TOAST_IS_NOT_LOCAL_CONTACT_TOAST'); return toast(true); } };
  let last; const counts = Object.fromEntries(['EMAIL', 'PASSWORD', 'BODY', 'ACCESS', 'REFRESH', 'VERIFICATION'].map(k => [k, 0]));
  const wire = { async send(frame) { last = frame; state.frames.push(frame); await mark('register:' + frame.kind); }, async next(timeout) {
    check(timeout === 5000); if (config.ackWait && last.seq === config.ackWaitAt) await config.ackWait.promise;
    counts[last.kind]++; const ack = { schema: 1, ok: true, seq: last.seq, kind: last.kind, counts: { ...counts } }; await mark('ack:' + last.kind); return config.badAck === last.seq ? { ...ack, seq: 99 } : ack;
  }, healthy: () => true };
  const genuineRemember = createPrivacyBrowserRemember({ wire, capture, binding: binding(), flow: 'CONTACT_LIMIT' });
  const remember = { remember: (kind, value) => genuineRemember.remember(kind, value), expectTokens() { state.expectTokens++; return genuineRemember.expectTokens(); } };
  const broker = Object.fromEntries(['inputsComplete', 'firstCreatedExact', 'rejectedUnchanged', 'secondCreatedExact'].map((name, i) => [name, async (...args) => {
    check(args.length === 0, 'NO_FREE_DURATION_OR_DATA_ARGUMENTS'); state.hooks.push(name); await mark('hook:' + name);
    if (name === 'inputsComplete') check(genuineRemember.status().phase === 'INPUTS' && state.expectTokens === 0);
    else check(state.clicks === i && state.expectTokens === 1, 'HOOK_PHASE_SOURCE_MODEL');
    if (config.rejectHook === name) throw rawError(); return config.falseHook !== name;
  }]));
  const pending = new Map(); let early = false, restored = false;
  const clockMock = t.mock.method(performance, 'now', () => { state.clockReads++; return config.clockValue === undefined ? state.now : config.clockValue; });
  const timeoutMock = t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    check(Number.isFinite(ms) && ms > 0 && ms <= 15000, 'FINITE_OWNED_TIMER'); const handle = {}, record = { fn, ms, handle, cleared: false, fired: false };
    pending.set(handle, record); state.timers.push(record);
    if (ms !== 15000 && config.autoTimers !== false) queueMicrotask(() => {
      if (!pending.has(handle)) return; const elapsed = config.earlyWake && !early ? (early = true, ms / 2) : ms;
      state.now += elapsed; record.fired = true;
      if (config.autoPostAt === state.timers.filter(r => r.ms !== 15000).indexOf(record) + 1) extra('POST');
      if (config.beforeFire) config.beforeFire(state, record);
      fn();
    }); return handle;
  });
  const clearMock = t.mock.method(globalThis, 'clearTimeout', handle => { const record = pending.get(handle); if (record) { record.cleared = true; pending.delete(handle); } });
  const restore = () => { if (!restored) { restored = true; clockMock.mock.restore(); timeoutMock.mock.restore(); clearMock.mock.restore(); } };
  const f = { page, state, events, http, capture, attachment, remember, genuineRemember, broker, pending, extra, restore, stop() { state.alive = false; },
    fire(record, elapsed = record.ms) { state.now += elapsed; record.fired = true; record.fn(); },
    async run(overrides = {}) { try { return await runPrivacyBrowserContactLimit({ page, origin, apiOrigin, contact, remember, broker, active: () => state.alive, ...overrides }); } finally { restore(); } } };
  fixtures.push(f); closing.push(f); return f;
}
async function rejects(f, overrides = {}, code) {
  let e; try { await f.run(overrides); } catch (error) { e = error; }
  check(e instanceof Error && /^CONTACT_LIMIT_[A-Z_]+$/.test(e.message) && !e.cause, 'FINITE_CODE_ONLY');
  if (code) check(e.message === 'CONTACT_LIMIT_' + code, 'EXPECTED_PRIVATE_CODE');
  check(values.every(v => !JSON.stringify({ message: e.message, stack: e.stack, cause: e.cause }).includes(v)), 'NO_RAW_ERROR_OR_SECRET');
  check(f.http.listenerCount('request') + f.http.listenerCount('response') === 0 && f.pending.size === 0, 'BOTH_LISTENERS_AND_ALL_TIMER_HANDLES_SETTLED'); return e;
}

test('CONTACT_LIMIT import is inert source-fixed public export with no runtime activation new clock API or privacy evaluation', async () => {
  const mod = await import('./qa-privacy-browser-contact-limit.mjs?inert'); check(Object.keys(mod).join() === 'runPrivacyBrowserContactLimit');
  const source = await readFile(new URL('./qa-privacy-browser-contact-limit.mjs', import.meta.url), 'utf8');
  check(!/Date\.now|process\.|spawn|createServer|writeFile|console\.|\.seal\(|\.evaluate\(|Promise\.race|localStorage/.test(source));
});
test('CONTACT_LIMIT nominal FAKE time three manual POSTs two own INPUTS OPEN not full6 with three assertions and one phase control', async t => {
  const f = fixture(t), r = await f.run();
  check(r.schema === 1 && r.flow === 'CONTACT_LIMIT' && r.caseId === 'PUBLIC' && r.state === 'CONTACT_LIMIT_SEQUENCE_OBSERVED' && r.contactLimitSequenceObserved
    && r.counts.browser === 3 && r.counts.posts === 3 && r.counts.postResponses === 3 && r.counts.responses === 3 && r.counts.functional === 3
    && r.counts.assertions === 3 && r.counts.phaseControls === 1 && r.counts.ownRegistrations === 2 && r.counts.bodyObservations === 3 && r.counts.auxiliary === null);
  check(r.retryAfterSeconds === 3 && r.quietObservationMs === 1000 && r.c3 === 'INCOMPLETE' && !r.passed && !r.controlPassed && !r.privacyVerified && Object.isFrozen(r) && Object.isFrozen(r.counts));
  check(values.every(v => !JSON.stringify(r).includes(v)) && f.pending.size === 0 && f.state.clicks === 3 && f.state.now === 4100);
  check(f.state.frames.length === 2 && f.state.frames[0].kind === 'EMAIL' && f.state.frames[1].kind === 'BODY' && f.state.frames[1].value === body
    && f.state.frames.every((row, i) => row.seq === i + 1 && row.phase === 'INPUTS') && f.state.expectTokens === 1);
  check(f.events.slice(0, 2).join() === 'on:request,on:response' && f.state.hooks.join() === 'inputsComplete,firstCreatedExact,rejectedUnchanged,secondCreatedExact');
  const s = f.capture.secretSummary(); check(s.counts.email === 1 && s.counts.body === 1 && s.counts.password === 0 && s.counts.access === 0 && s.counts.refresh === 0 && s.counts.verification === 0 && !s.sealed && !s.complete);
});
test('CONTACT_LIMIT shared registry prior genuine INPUTS are not mistaken for this helpers two registrations or fabricated full6', async t => {
  const f = fixture(t); await f.genuineRemember.remember('password', 'fixture-other-functional-input'); const r = await f.run();
  check(r.counts.ownRegistrations === 2 && f.state.frames.length === 3 && f.state.frames[0].kind === 'PASSWORD' && f.state.frames.slice(1).every(row => row.phase === 'INPUTS') && !f.capture.secretSummary().complete);
});
test('CONTACT_LIMIT every POST requires exact original primitive BODY order whitespace case Unicode and cannot accept only preregistration', async t => {
  for (const phase of ['first', 'rejected', 'second']) for (const postData of [null, body + ' ', JSON.stringify({ ...expected, email: expected.email.toLowerCase() }), JSON.stringify({ email: expected.email, name: expected.name, company: expected.company, subject: expected.subject, message: expected.message }), body.replace('í', 'i'), new String(body), new Proxy({}, {})]) {
    const f = fixture(t, { phase, postData }); await rejects(f, {}, 'HTTP'); check(!f.state.hooks.includes('secondCreatedExact'));
  }
  await rejects(fixture(t, { phase: 'rejected', missingPostData: true }), {}, 'HTTP');
});
test('CONTACT_LIMIT DTOs require seven exact normalized fields unique creation ids and valid calendar not SQL nanosecond equality', async t => {
  for (const phase of ['first', 'second']) for (const patch of [{ email: expected.email.toLowerCase() }, { name: contact.name }, { company: null }, { extra: true }, { id: 'wrong' }, { createdAt: '2026-02-31T10:00:00' }]) {
    await rejects(fixture(t, { phase, body: { ...(phase === 'first' ? first : second), ...patch } }), {}, 'RESPONSE');
  }
  await rejects(fixture(t, { phase: 'second', body: first }), {}, 'RESPONSE');
});
test('CONTACT_LIMIT original RetryAfter canonical delta one to three required no missing date zero duplicates collision or arbitrary wait', async t => {
  for (const headers of [{}, { 'retry-after': '0' }, { 'retry-after': '4' }, { 'retry-after': '1.5' }, { 'retry-after': '03' }, { 'retry-after': ' 3' }, { 'retry-after': '3, 3' }, { 'retry-after': 'Fri, 30 Oct 2026 15:00:00 GMT' }, { 'retry-after': '3', 'Retry-After': '3' }, { 'Retry-After': '3' }, { 'retry-after': 3 }]) {
    const f = fixture(t, { phase: 'rejected', headers }); await rejects(f, {}, 'HEADER'); check(f.state.clicks === 2 && !f.state.hooks.includes('rejectedUnchanged'));
  }
  await rejects(fixture(t, { phase: 'rejected', missingResponseHeaders: true }), {}, 'HEADER');
  for (const seconds of ['1', '2']) {
    const f = fixture(t, { phase: 'rejected', headers: { 'retry-after': seconds }, globalToast: `Demasiadas solicitudes. Esperá ${seconds} segundos antes de volver a intentar manualmente.` });
    const r = await f.run(); check(r.retryAfterSeconds === Number(seconds) && f.state.now === 1100 + 1000 * Number(seconds));
  }
});
test('CONTACT_LIMIT header receipt monotonic timestamp precedes original SDK headers or JSON work rather than starting a fresh deadline', async t => {
  const f = fixture(t, { phase: 'rejected', headerTouch: state => { state.now += 500; } }); await f.run();
  check(f.state.now === 4100 && f.state.timers.filter(row => row.ms !== 15000)[0].ms === 2500, 'ORIGINAL_RESPONSE_TIME_NOT_LATER_HEADER_TIME');
});
test('CONTACT_LIMIT real denial envelope exact status code literal errors and source not local HttpErrorResponse or free message', async t => {
  for (const patch of [{ status: 400 }, { code: 'OTHER' }, { message: 'Esperá antes de volver a intentar.' }, { errors: { email: ['invalid'] } }, { extra: true }]) {
    const f = fixture(t, { phase: 'rejected', body: { ...denial, ...patch } }); await rejects(f, {}, 'RESPONSE'); check(!f.state.hooks.includes('rejectedUnchanged'));
  }
});
test('CONTACT_LIMIT second201 or other unexpected status fails stimulus without retry priming hidden login or third click', async t => {
  for (const status of [200, 201, 400, 401, 403, 500]) { const f = fixture(t, { phase: 'rejected', status }); await rejects(f, {}, 'STATUS'); check(f.state.clicks === 2 && !f.state.hooks.includes('rejectedUnchanged')); }
  for (const phase of ['first', 'second']) await rejects(fixture(t, { phase, status: 429 }), {}, 'STATUS');
});
test('CONTACT_LIMIT original response identity origin method path query duplicate and any extra GET or auth POST are terminal', async t => {
  for (const phase of ['first', 'rejected', 'second']) for (const key of ['clone', 'foreign', 'duplicate']) await rejects(fixture(t, { phase, [key]: true }), {}, 'HTTP');
  for (const delta of [{ method: 'GET' }, { url: '/api/contact-message?extra=1' }, { url: '/api/auth/login' }]) await rejects(fixture(t, { phase: 'first', ...delta }), {}, 'HTTP');
  for (const requestHeaders of [{ authorization: 'Bearer PRIVATE_RAW' }, { Authorization: 'Bearer PRIVATE_RAW' }, { authorization: undefined }]) await rejects(fixture(t, { phase: 'first', requestHeaders }), {}, 'HTTP');
});
test('CONTACT_LIMIT OPTIONS counted separately without substituting POST and final metadata includes late original preflight response', async t => {
  const f = fixture(t, { options: true }), r = await f.run(); check(r.counts.options === 1 && r.counts.browser === 3 && r.counts.responses === 4 && r.counts.functional === 3);
  const late = fixture(t, { phase: 'extra', suppress: true }), hook = late.broker.secondCreatedExact, off = late.page.off; let row;
  late.broker.secondCreatedExact = async () => { const ok = await hook(); row = late.extra('OPTIONS', true); return ok; };
  late.page.off = async (name, fn) => { off(name, fn); if (name === 'request') { await Promise.resolve(); row.send(); } };
  const result = await late.run(); check(result.counts.options === 1 && result.counts.responses === 4 && result.counts.posts === 3);
});
test('CONTACT_LIMIT counter guard catches POST without response during initial cooldown and after deadline before manual gate', async t => {
  for (const autoPostAt of [1, 2]) { const f = fixture(t, { autoPostAt }); await rejects(f, {}, 'HTTP'); check(f.state.clicks === 2 && !f.state.hooks.includes('secondCreatedExact')); }
  let f; f = fixture(t, { touch: async name => { if (name === 'hook:rejectedUnchanged') f.extra('POST'); } }); await rejects(f, {}, 'HTTP'); check(f.state.clicks === 2);
});
test('CONTACT_LIMIT POST arriving while enabled inspection awaits still denies nominal before manual click', async t => {
  let f; f = fixture(t, { touch: async name => { if (name === 'enabled') f.extra('POST'); } }); await rejects(f, {}, 'HTTP'); check(f.state.clicks === 2);
});
test('CONTACT_LIMIT early timer only rearms same target then observes one UI tick no renewed deadline or arbitrary sleep', async t => {
  const f = fixture(t, { earlyWake: true }); await f.run(); check(f.state.now === 4100 && f.state.timers.filter(row => row.ms !== 15000).map(row => row.ms).join() === '3000,1500,1000');
});
test('CONTACT_LIMIT late disabled UI or changed retained form is failure without auto waiting or retrying click', async t => {
  for (const config of [{ enabledAfter: false }, { disabledBefore: false }, { changedField: 'email' }]) { const f = fixture(t, config); await rejects(f, {}, 'DOM'); check(f.state.clicks === 2); }
});
test('CONTACT_LIMIT global header-derived Toast is not local success error or countdown and each success requires form reset', async t => {
  for (const config of [{ globalToast: 'Demasiadas solicitudes. Esperá 2 segundos antes de volver a intentar manualmente.' }, { globalToast: 'No se pudo enviar el mensaje. Intentá nuevamente más tarde.' }, { successToast: 'Gracias' }, { reset: false }]) await rejects(fixture(t, config), {}, 'DOM');
});
test('CONTACT_LIMIT no-argument phase control and three assertion hooks reject false or thrown values without claiming SQL SMTP', async t => {
  for (const name of ['inputsComplete', 'firstCreatedExact', 'rejectedUnchanged', 'secondCreatedExact']) for (const key of ['falseHook', 'rejectHook']) {
    const f = fixture(t, { [key]: name }); await rejects(f, {}, 'BROKER'); check(f.state.hooks.at(-1) === name);
  }
});
test('CONTACT_LIMIT two genuine INPUTS ACKs gate subsequent phase UI and preserve registry OPEN on rejection', async t => {
  for (const badAck of [1, 2]) { const f = fixture(t, { badAck }); await rejects(f, {}, 'REGISTRATION'); check(f.state.frames.length === badAck && !f.state.clicks && !f.capture.secretSummary().sealed); }
});
test('CONTACT_LIMIT STOP during original ACK JSON SDK or hook prevents further work but retains pending originals', async t => {
  for (const point of ['register:EMAIL', 'hook:inputsComplete', 'action:first', 'json:rejected', 'hook:rejectedUnchanged', 'hook:secondCreatedExact']) {
    let f; f = fixture(t, { touch: async name => { if (name === point) f.stop(); } }); await rejects(f, {}, 'STOPPED');
  }
  for (const at of ['ack', 'json']) {
    const wait = deferred(), f = fixture(t, at === 'ack' ? { ackWait: wait, ackWaitAt: 2 } : { phase: 'rejected', jsonWait: wait }); let done = false;
    const work = rejects(f, {}, 'STOPPED').then(() => { done = true; });
    try { while (at === 'ack' ? f.state.frames.length < 2 : !f.events.includes('json:rejected')) await tick(); f.stop(); await tick(); check(!done, 'ORIGINAL_ACK_OR_JSON_NOT_ABANDONED'); wait.resolve(); await work; } finally { wait.resolve(); }
  }
});
test('CONTACT_LIMIT STOP noticed during timer wait cancels handle settles promise and ignores callbacks after cancellation', async t => {
  const f = fixture(t, { autoTimers: false }); let done = false; const work = rejects(f, {}, 'STOPPED').then(() => { done = true; });
  while (!f.state.timers.some(row => row.ms !== 15000)) await tick(); const timer = f.state.timers.find(row => row.ms !== 15000);
  f.stop(); f.extra('OPTIONS', true); await work; check(done && timer.cleared && f.state.clicks === 2 && f.pending.size === 0);
  const count = f.state.timers.length; timer.fn(); await tick(); check(f.state.timers.length === count && f.state.clicks === 2, 'LATE_TIMER_HAS_NO_EFFECT');
});
test('CONTACT_LIMIT timer wake alone observes STOP without another Page event and never enables a third action', async t => {
  const f = fixture(t, { autoTimers: false }), work = rejects(f, {}, 'STOPPED');
  while (!f.state.timers.some(row => row.ms !== 15000)) await tick(); const timer = f.state.timers.find(row => row.ms !== 15000); f.stop(); f.fire(timer); await work; check(f.state.clicks === 2 && f.pending.size === 0);
});
test('CONTACT_LIMIT response timer expiry never abandons original pending SDK action nor manufactures a POST response', async t => {
  const release = deferred(), entered = deferred(), f = fixture(t, { phase: 'rejected', suppress: true, touch: async name => { if (name === 'action:rejected') { entered.resolve(); await release.promise; } } });
  let done = false; const work = rejects(f, {}, 'HTTP').then(() => { done = true; });
  try { await entered.promise; f.state.timers.filter(row => row.ms === 15000).at(-1).fn(); await tick(); check(!done, 'SDK_PENDING_RETAINED_AFTER_RESPONSE_TIMEOUT'); release.resolve(); await work; } finally { release.resolve(); await work; }
});
test('CONTACT_LIMIT getters Proxy invalid headers bodies capabilities and thrown native exceptions never become raw diagnostics', async t => {
  let reads = 0; const trap = () => { reads++; throw rawError(); }, proxy = new Proxy({}, { get: trap, ownKeys: trap, getPrototypeOf: trap });
  for (const key of ['page', 'contact', 'remember', 'broker']) await rejects(fixture(t), { [key]: proxy });
  const hdr = {}; Object.defineProperty(hdr, 'retry-after', { get: trap, enumerable: true }); await rejects(fixture(t, { phase: 'rejected', headers: hdr }), {}, 'HEADER');
  const dto = { ...first }; Object.defineProperty(dto, 'email', { get: trap, enumerable: true }); await rejects(fixture(t, { phase: 'first', body: dto }), {}, 'RESPONSE');
  const page = {}; Object.defineProperty(page, 'on', { get: trap }); await rejects(fixture(t), { page });
  await rejects(fixture(t, { phase: 'first', postDataThrows: proxy }), {}, 'HTTP');
  await rejects(fixture(t, { touch: async name => { if (name === 'hook:rejectedUnchanged') throw proxy; } }), {}, 'BROKER'); check(reads === 0);
});
test('CONTACT_LIMIT admission rejects free time configuration roles or unsafe payload before listeners and real monotonic reader rejects invalid numbers', async t => {
  for (const delta of [{ clock: () => 1 }, { window: 3 }, { limit: 1 }, { duration: 3 }, { origin: origin + '/' }, { apiOrigin: origin }, { contact: { ...contact, company: ' ' } }, { contact: { ...contact, role: 'ADMIN' } }]) {
    const f = fixture(t); await rejects(f, delta); check(f.events.length === 0);
  }
  const f = fixture(t); delete f.broker.rejectedUnchanged; await rejects(f); check(f.events.length === 0);
  for (const clockValue of [NaN, Infinity, -1]) await rejects(fixture(t, { clockValue }), {}, 'CLOCK');
  await rejects(fixture(t, { beforeFire: (state, record) => { state.now -= record.ms + 1; } }), {}, 'CLOCK');
  await rejects(fixture(t), { contact: { ...contact, message: '😀'.repeat(1200) } }, 'REGISTRATION');
});
test('CONTACT_LIMIT both detach attempts preserve primary plus cleanup and final callback STOP or replay revokes prior nominal', async t => {
  const f = fixture(t, { phase: 'second', status: 500 }), off = f.page.off; f.page.off = async (name, fn) => { off(name, fn); throw rawError(); };
  const error = await rejects(f); check(error.cleanupCode === 'CONTACT_LIMIT_DETACH' && f.events.includes('off:request') && f.events.includes('off:response'));
  for (const mode of ['STOP', 'REPLAY', 'POST']) {
    const f = fixture(t), off = f.page.off; f.page.off = async (name, fn) => { if (name === 'request' && mode === 'POST') f.extra(); off(name, fn);
      if (name === 'request') { if (mode === 'STOP') f.stop(); else if (mode === 'REPLAY') f.state.responses.find(row => row.name === 'rejected').send(); } };
    await rejects(f, {}, mode === 'STOP' ? 'STOPPED' : 'HTTP');
  }
});
test('CONTACT_LIMIT current SDK header finished enabled disabled signatures and functional source semantics are text pins not native execution', async () => {
  const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
  const [types, form, html, limits, interceptor, app, writer, exception] = await Promise.all([
    'frontend/node_modules/playwright-core/types/types.d.ts', 'frontend/src/app/pages/landing/contact/contact.ts', 'frontend/src/app/pages/landing/contact/contact.html',
    'frontend/src/app/services/rate-limit.service.ts', 'frontend/src/app/interceptors/rate-limit.interceptor.ts', 'frontend/src/app/app.html',
    'backend/src/main/java/com/Guimero/GestionTotal/Security/RateLimiting/RateLimitResponseWriter.java', 'backend/src/main/java/com/Guimero/GestionTotal/Security/RateLimiting/RateLimitExceededException.java'].map(read));
  check(types.includes('headers(): { [key: string]: string; };') && types.includes('finished(): Promise<null|Error>;') && types.includes('isDisabled(options?: {') && types.includes('isEnabled(options?: {'));
  check(form.includes('email: this.formData.email,') && form.includes('f.resetForm()') && form.includes('if (error.status === 429) return') && html.includes('limits.remainingOperation(\'contact\') > 0'));
  check(limits.includes('Date.now()') && limits.includes('}, 1000)') && limits.includes("return 'contact'") && limits.includes('manualmente.') && interceptor.includes('if (blocked) return throwError'));
  check(/<app-toast\s+\[isOpen\]\s*=\s*"toast\.isOpen\(\)"/.test(app) && writer.includes('setHeader("Retry-After"') && exception.includes('Demasiadas solicitudes. Reintenta mas tarde.'));
});
