// Import-safe PUBLIC CONTACT_LIMIT core. Borrowed Page/hooks do not establish source or fixture ownership.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import { performance } from 'node:perf_hooks';

const codes = new WeakMap();
const fail = code => { const e = new Error('CONTACT_LIMIT_' + code); codes.set(e, code); return e; };
const need = (value, code = 'INVALID') => { if (!value) throw fail(code); };
const codeOf = (error, fallback = 'INVALID') => codes.get(error) ?? fallback;
const fields = ['name', 'email', 'company', 'subject', 'message'];
const hooks = ['inputsComplete', 'firstCreatedExact', 'rejectedUnchanged', 'secondCreatedExact'];
const path = '/api/contact-message', uiTick = 1000;
const successText = '¡Gracias por contactarnos! Nos pondremos en contacto contigo pronto.';
function data(value, keys, code = 'INVALID') {
  need(value && typeof value === 'object' && !types.isProxy(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)), code);
  const names = Reflect.ownKeys(value), copy = Object.create(null);
  need(names.length <= 32 && names.every(k => typeof k === 'string') && (!keys || names.length === keys.length && names.every(k => keys.includes(k))), code);
  for (const k of names) { const d = Object.getOwnPropertyDescriptor(value, k); need(d && 'value' in d, code); copy[k] = d.value; } return copy;
}
function method(value, key, code = 'INVALID') {
  for (let v = value, depth = 0; v && depth < 16; depth++) {
    need((typeof v === 'object' || typeof v === 'function') && !types.isProxy(v), code);
    const d = Object.getOwnPropertyDescriptor(v, key);
    if (d) { need('value' in d && typeof d.value === 'function' && !types.isProxy(d.value), code); return d.value; }
    v = Object.getPrototypeOf(v);
  } throw fail(code);
}
const call = (value, key, args = [], code = 'INVALID') => Reflect.apply(method(value, key, code), value, args);
function originOnly(value) {
  need(typeof value === 'string' && value.length <= 64); const u = new URL(value), p = Number(u.port);
  need(value === u.origin && u.protocol === 'http:' && u.hostname === '127.0.0.1' && p >= 1024 && p <= 65535 && ![8080, 4200].includes(p)); return value;
}
function dateTime(value) {
  need(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?$/.test(value), 'RESPONSE');
  const [y, m, d, h, n, s] = value.slice(0, 19).split(/[-T:]/).map(Number), date = new Date(0);
  date.setUTCFullYear(y, m - 1, d); date.setUTCHours(h, n, s, 0);
  need(date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    && date.getUTCHours() === h && date.getUTCMinutes() === n && date.getUTCSeconds() === s, 'RESPONSE');
}

/** Future caller verifies owned contact-email capacity1/window3s before creation, not through this API.
 * Public contact contributes EMAIL/BODY only; other genuine INPUTS belong to the owner beforehand.
 * Three no-argument assertion hooks will bind SQL6/SMTP; true fakes prove no such data here.
 * No seal/evaluate/full6, fixture configuration, auth source, B4 error Toast stimulus or R10. */
export async function runPrivacyBrowserContactLimit(options) {
  let page, origin, apiOrigin, contact, remember, broker, active, body, expected, rememberFn, expectFn, brokerFns, on, off;
  let attached = false, stopped = false, observerCode = null, primary, phase = 'INPUTS', slot = null, eventWait = null, timerWait = null;
  let retryAfter, rejectedAt, lastNow = -Infinity, firstId;
  const requests = new Map(), responses = new WeakSet();
  const counts = { browser: 0, posts: 0, options: 0, responses: 0, postResponses: 0, functional: 0, assertions: 0, phaseControls: 0, ownRegistrations: 0, bodyObservations: 0 };
  const cancelWaits = () => { eventWait?.finish(false); timerWait?.finish(false); };
  const controlGate = () => { try { if (active() !== true) stopped = true; } catch { stopped = true; } if (stopped) cancelWaits(); need(!stopped, 'STOPPED'); };
  const gate = () => { controlGate(); need(!observerCode, observerCode ?? 'HTTP'); };
  const bad = error => { observerCode ??= codeOf(error, 'HTTP'); cancelWaits(); };
  const step = async (fn, fallback = 'INVALID') => { gate(); let v; try { v = await fn(); } catch (e) { throw fail(codeOf(e, fallback)); } gate(); return v; };
  const sdk = (v, key, args = [], code = 'DOM') => step(() => call(v, key, args, code), code);
  const now = () => { const n = performance.now(); need(Number.isFinite(n) && n >= 0 && n >= lastNow, 'CLOCK'); lastNow = n; return n; };
  const inspect = value => { need(typeof value === 'string' && value.length <= 4096, 'HTTP'); const u = new URL(value);
    need(!u.username && !u.password && !u.hash, 'HTTP'); if (u.pathname.startsWith('/api/')) need(u.origin === apiOrigin, 'HTTP'); return u; };
  const onRequest = request => { try {
    gate(); const url = call(request, 'url', [], 'HTTP'), u = inspect(url); if (u.origin !== apiOrigin || !u.pathname.startsWith('/api/')) return;
    need(!requests.has(request) && requests.size < 200, 'HTTP'); const verb = call(request, 'method', [], 'HTTP');
    const row = { request, url, verb, response: null, status: null, index: null };
    if (verb === 'OPTIONS') need(++counts.options <= 100, 'HTTP');
    else {
      need(++counts.browser <= 100, 'HTTP'); if (verb === 'POST') counts.posts++;
      need(phase !== 'COOLDOWN' && verb === 'POST' && u.pathname === path && !u.search
        && slot && slot.armed && !slot.row && slot.phase === phase, 'HTTP');
      const h = data(call(request, 'headers', [], 'HTTP'), undefined, 'HTTP');
      need(!Object.keys(h).some(k => k.toLowerCase() === 'authorization'), 'HTTP');
      const original = call(request, 'postData', [], 'HTTP'); gate(); need(typeof original === 'string' && original === body, 'HTTP');
      row.index = slot.index; slot.row = row; counts.bodyObservations++;
    }
    requests.set(request, row);
  } catch (e) { bad(e); } };
  const onResponse = response => { try {
    gate(); const url = call(response, 'url', [], 'HTTP'), u = inspect(url); if (u.origin !== apiOrigin || !u.pathname.startsWith('/api/')) return;
    const request = call(response, 'request', [], 'HTTP'), row = requests.get(request);
    need(row && row.url === url && row.verb === call(request, 'method', [], 'HTTP') && !row.response && !responses.has(response), 'HTTP');
    responses.add(response); row.response = response; need(++counts.responses <= 200, 'HTTP'); row.status = call(response, 'status', [], 'HTTP');
    if (row.verb === 'OPTIONS') { need(Number.isInteger(row.status) && row.status >= 200 && row.status < 400, 'HTTP'); return; }
    counts.postResponses++;
    if (row.index === 2 && row.status === 429) {
      phase = 'COOLDOWN'; rejectedAt = now(); // ORIGINAL response receipt, before headers/JSON/SDK awaits.
      const h = data(call(response, 'headers', [], 'HEADER'), undefined, 'HEADER');
      const names = Object.keys(h).filter(k => k.toLowerCase() === 'retry-after');
      need(names.length === 1 && names[0] === 'retry-after' && typeof h[names[0]] === 'string' && /^[1-3]$/.test(h[names[0]]), 'HEADER');
      retryAfter = Number(h[names[0]]);
    }
    need(row.status === (row.index === 2 ? 429 : 201), 'STATUS'); eventWait?.finish(true);
  } catch (e) { bad(e); } };
  const register = async (kind, value) => {
    const ack = data(await step(() => Reflect.apply(rememberFn, remember, [kind, value]), 'REGISTRATION'), undefined, 'REGISTRATION');
    need(ack.schema === 1 && ack.ok === true, 'REGISTRATION'); counts.ownRegistrations++;
  };
  const hook = async name => { need(await step(() => Reflect.apply(brokerFns[name], broker, []), 'BROKER') === true, 'BROKER');
    if (name === 'inputsComplete') counts.phaseControls++; else counts.assertions++; };
  const locator = (v, selector) => call(v, 'locator', [selector]);
  const submit = form => call(call(form, 'getByRole', ['button']), 'filter', [{ hasText: /^\s*Enviar\s+Mensaje\s*$/ }]);
  const click = form => { gate(); slot.armed = true; return call(submit(form), 'click', [{ timeout: 15000 }], 'SUBMIT'); };
  const post = async (index, form) => {
    gate(); need(!slot, 'HTTP'); slot = { index, phase, armed: false, row: null };
    let resolve, handle, settled = false; const pending = new Promise(done => { resolve = done; });
    const wait = { finish(ok) { if (!settled) { settled = true; clearTimeout(handle); resolve(ok); } } }; eventWait = wait;
    try {
      handle = setTimeout(() => wait.finish(false), 15000);
      // Never race/abandon the original SDK action, even if the response waiter times out first.
      await step(() => click(form), 'SUBMIT'); const complete = await step(() => pending, 'HTTP');
      need(complete && slot.row?.response, 'HTTP');
      need(await sdk(slot.row.response, 'finished', [], 'HTTP') === null, 'HTTP');
      const b = data(await sdk(slot.row.response, 'json', [], 'RESPONSE'), undefined, 'RESPONSE'); counts.functional++; return b;
    } finally { wait.finish(false); clearTimeout(handle); await pending; eventWait = null; slot = null; }
  };
  const waitUntil = async target => {
    gate();
    while (true) {
      gate(); const remaining = target - now(); if (remaining <= 0) return;
      let resolve, handle, settled = false; const pending = new Promise(done => { resolve = done; });
      const wait = { finish(ok) { if (!settled) { settled = true; clearTimeout(handle); resolve(ok); } } }; timerWait = wait;
      try {
        handle = setTimeout(() => { if (settled) return; try { gate(); wait.finish(true); } catch (e) { bad(e); } }, remaining);
        const ok = await pending; gate(); need(ok, 'TIMER');
      } finally { wait.finish(false); await pending; if (timerWait === wait) timerWait = null; }
      // Only an early wakeup rearms; the target is never renewed by an attempt or callback.
    }
  };
  const fill = async form => { for (const k of fields) await sdk(locator(form, '#' + k), 'fill', [contact[k], { timeout: 15000 }], 'FORM'); };
  const formIs = async (form, reset) => { for (const k of fields) need(await sdk(locator(form, '#' + k), 'inputValue', [{ timeout: 15000 }]) === (reset ? '' : contact[k]), 'DOM'); };
  const text = async (v, expectedText) => {
    await sdk(v, 'waitFor', [{ state: 'visible', timeout: 15000 }]); const result = await sdk(v, 'textContent', [{ timeout: 15000 }]);
    need(typeof result === 'string' && result.trim() === expectedText, 'DOM');
  };
  const success = async form => { await text(locator(page, 'app-contact > app-toast .toast-body'), successText); await formIs(form, true); };
  const dto = value => { const b = data(value, ['id', ...fields, 'createdAt'], 'RESPONSE');
    need(typeof b.id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b.id) && fields.every(k => b[k] === expected[k]), 'RESPONSE');
    dateTime(b.createdAt); return b.id;
  };
  try {
    ({ page, origin, apiOrigin, contact, remember, broker, active } = data(options, ['page', 'origin', 'apiOrigin', 'contact', 'remember', 'broker', 'active']));
    need(typeof active === 'function' && !types.isProxy(active)); gate(); origin = originOnly(origin); apiOrigin = originOnly(apiOrigin); need(origin !== apiOrigin);
    contact = data(contact, fields);
    for (const [k, min, max] of [['name', 3, 50], ['email', 8, 50], ['company', 1, 50], ['subject', 3, 150], ['message', 1, 5000]]) {
      const v = contact[k]; need(typeof v === 'string' && v.isWellFormed() && v.trim().length >= min && v.length <= max && !v.includes('\0'));
      if (k !== 'message') need(!/[\r\n]/.test(v));
    }
    need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email));
    expected = Object.fromEntries(fields.map(k => [k, k === 'email' ? contact[k] : contact[k].trim()])); body = JSON.stringify(expected);
    need(Buffer.byteLength(body, 'utf8') <= 4096, 'REGISTRATION');
    on = method(page, 'on'); off = method(page, 'off'); for (const k of ['goto', 'locator']) method(page, k);
    rememberFn = method(remember, 'remember'); expectFn = method(remember, 'expectTokens'); brokerFns = Object.fromEntries(hooks.map(k => [k, method(broker, k)]));
    attached = true; Reflect.apply(on, page, ['request', onRequest]); gate(); Reflect.apply(on, page, ['response', onResponse]);
    await register('email', contact.email); await register('body', body); await hook('inputsComplete'); await step(() => Reflect.apply(expectFn, remember, []), 'REGISTRATION');
    phase = 'FIRST'; await sdk(page, 'goto', [origin + '/#contacto', { timeout: 15000 }], 'NAVIGATION'); const form = locator(page, '#contacto');
    await fill(form); firstId = dto(await post(1, form)); await success(form); await hook('firstCreatedExact');
    phase = 'REJECT'; await fill(form); const rejected = data(await post(2, form), ['status', 'code', 'message', 'errors'], 'RESPONSE'); data(rejected.errors, [], 'RESPONSE');
    need(rejected.status === 429 && rejected.code === 'RATE_LIMIT_EXCEEDED' && rejected.message === 'Demasiadas solicitudes. Reintenta mas tarde.', 'RESPONSE');
    need(phase === 'COOLDOWN' && retryAfter >= 1 && retryAfter <= 3, 'HEADER');
    await formIs(form, false);
    need(await sdk(submit(form), 'isDisabled', [{ timeout: 15000 }]) === true, 'DOM'); // DOM literal also excludes Enviando/submitting.
    await text(locator(page, 'app-root > app-toast .toast-body'), `Demasiadas solicitudes. Esperá ${retryAfter} segundos antes de volver a intentar manualmente.`);
    await hook('rejectedUnchanged');
    const deadline = rejectedAt + retryAfter * 1000, quietTarget = deadline + uiTick;
    await waitUntil(deadline); await waitUntil(quietTarget); // Continuous listeners/COOLDOWN: no automatic POST at/after expiry.
    need(counts.posts === 2 && counts.postResponses === 2 && now() >= quietTarget, 'HTTP');
    await formIs(form, false); need(await sdk(submit(form), 'isEnabled', [{ timeout: 15000 }]) === true, 'DOM');
    gate(); need(counts.posts === 2 && counts.postResponses === 2 && now() >= quietTarget, 'HTTP'); phase = 'MANUAL';
    const secondId = dto(await post(3, form)); need(secondId !== firstId, 'RESPONSE'); await success(form); await hook('secondCreatedExact');
    phase = 'DONE'; gate(); need(counts.functional === 3 && counts.posts === 3 && counts.postResponses === 3 && counts.bodyObservations === 3
      && counts.assertions === 3 && counts.phaseControls === 1 && counts.ownRegistrations === 2, 'HTTP');
  } catch (e) { primary = fail(codeOf(e)); throw primary; }
  finally {
    cancelWaits();
    if (attached) {
      let failed = false;
      try { await Reflect.apply(off, page, ['request', onRequest]); } catch { failed = true; }
      try { await Reflect.apply(off, page, ['response', onResponse]); } catch { failed = true; }
      if (failed) { if (primary) Object.defineProperty(primary, 'cleanupCode', { value: 'CONTACT_LIMIT_DETACH', enumerable: true }); else throw fail('DETACH'); }
      if (!primary) gate();
    }
  }
  return Object.freeze({ schema: 1, flow: 'CONTACT_LIMIT', caseId: 'PUBLIC', state: 'CONTACT_LIMIT_SEQUENCE_OBSERVED',
    counts: Object.freeze({ ...counts, auxiliary: null }), retryAfterSeconds: retryAfter, quietObservationMs: uiTick,
    contactLimitSequenceObserved: true, c3: 'INCOMPLETE', passed: false, controlPassed: false, privacyVerified: false });
}
