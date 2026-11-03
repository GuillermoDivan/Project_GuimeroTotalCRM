// Import-safe CONTACT core. Page/Remember/hooks are borrowed; no runtime or fixture is activated here.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';

const codes = new WeakMap();
const fail = code => { const error = new Error('CONTACT_' + code); codes.set(error, code); return error; };
const need = (value, code = 'INVALID') => { if (!value) throw fail(code); };
const codeOf = (error, fallback = 'INVALID') => codes.get(error) ?? fallback;
const hooks = ['inputsComplete', 'createdExact', 'adminReadsUnchanged', 'userDeniedUnchanged'];
const fields = ['name', 'email', 'company', 'subject', 'message'];
const contactPath = '/api/contact-message';
const searchLabel = 'Buscar por nombre, email, empresa, asunto o mensaje...';
const successMessage = '¡Gracias por contactarnos! Nos pondremos en contacto contigo pronto.';
const errorMessage = 'No se pudieron cargar los mensajes de contacto.';
function data(value, keys, code = 'INVALID') {
  need(value && typeof value === 'object' && !types.isProxy(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), code);
  const names = Reflect.ownKeys(value), copy = Object.create(null);
  need(names.length <= 32 && names.every(k => typeof k === 'string')
    && (!keys || names.length === keys.length && names.every(k => keys.includes(k))), code);
  for (const k of names) { const d = Object.getOwnPropertyDescriptor(value, k); need(d && 'value' in d, code); copy[k] = d.value; }
  return copy;
}
// SDK methods may live on prototypes. Inspect data descriptors only; never invoke accessors or Proxy traps.
function method(value, key, code = 'INVALID') {
  for (let v = value, depth = 0; v && depth < 16; depth++) {
    need((typeof v === 'object' || typeof v === 'function') && !types.isProxy(v), code);
    const d = Object.getOwnPropertyDescriptor(v, key);
    if (d) { need('value' in d && typeof d.value === 'function' && !types.isProxy(d.value), code); return d.value; }
    v = Object.getPrototypeOf(v);
  }
  throw fail(code);
}
const call = (value, key, args = [], code = 'INVALID') => Reflect.apply(method(value, key, code), value, args);
function originOnly(value) {
  need(typeof value === 'string' && value.length <= 64); const u = new URL(value), port = Number(u.port);
  need(u.protocol === 'http:' && u.hostname === '127.0.0.1' && port >= 1024 && port <= 65535
    && ![8080, 4200].includes(port) && value === u.origin); return value;
}
function input(value, min, max) {
  need(typeof value === 'string' && value.isWellFormed() && value.length >= min && value.length <= max
    && value.trim().length >= min && !/[\r\n\0]/.test(value)); return value;
}
function credentials(value) {
  const v = data(value, ['email', 'password']); input(v.email, 8, 50); input(v.password, 8, 50);
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)); return v;
}
function params(url, expected) {
  const entries = [...url.searchParams];
  return entries.length === Object.keys(expected).length && new Set(entries.map(([k]) => k)).size === entries.length
    && entries.every(([k, v]) => Object.hasOwn(expected, k) && expected[k] === v);
}
function array(value) {
  need(Array.isArray(value) && !types.isProxy(value) && Object.getPrototypeOf(value) === Array.prototype, 'RESPONSE');
  const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  need(Number.isInteger(length) && length >= 0 && length <= 20 && Reflect.ownKeys(value).length === length + 1, 'RESPONSE');
  return Array.from({ length }, (_, i) => { const d = Object.getOwnPropertyDescriptor(value, String(i)); need(d && 'value' in d, 'RESPONSE'); return d.value; });
}
function time(value) {
  need(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?$/.test(value), 'RESPONSE');
  const [y, m, d, h, n, s] = value.slice(0, 19).split(/[-T:]/).map(Number);
  const date = new Date(0); date.setUTCFullYear(y, m - 1, d); date.setUTCHours(h, n, s, 0);
  need(date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    && date.getUTCHours() === h && date.getUTCMinutes() === n && date.getUTCSeconds() === s, 'RESPONSE');
  return BigInt(date.getTime()) * 1000000n + BigInt((value.split('.')[1] ?? '').padEnd(9, '0'));
}

/** Future no-argument hooks bind original USER access through shared Remember, SQL6 and SMTP.
 * A fake true proves none of those sources. Verification belongs to the confirmed USER's setup MIME,
 * NOT contact mail. Caller attaches original capture before entry. Registry stays OPEN. Legacy excludes
 * error/Toast; WithError adds only its fixed observation. Neither grants B5, ownership, global privacy or R10. */
export async function runPrivacyBrowserContact(options) { return runContact(options, false); }
export async function runPrivacyBrowserContactWithError(options) { return runContact(options, true); }
async function runContact(options, withError) {
  let page, origin, apiOrigin, contact, admin, user, verification, remember, broker, active, expected, body;
  let attached = false, stopped = false, observerCode = null, foreignSource = false, primary, phase = 'INPUTS';
  let on, off, rememberFn, expectFn, brokerFns, waiter = null, slot = null, bodyMatched = false;
  let created, persistedTime, adminAccess, adminRefresh, userAccess;
  let armIntent = false, restoreState = null, errorRow = null, errorObserved = false, consoleAttached = false, consoleErrors = 0;
  const requests = new Map(), responses = new WeakSet(), loads = { admin: {}, user: {}, guard: {} };
  const counts = { browser: 0, options: 0, responses: 0, functional: 0, assertions: 0, phaseControls: 0 };
  const controlGate = () => { try { if (active() !== true) stopped = true; } catch { stopped = true; } need(!stopped, 'STOPPED'); };
  const gate = () => { controlGate(); need(!observerCode, observerCode ?? 'HTTP'); };
  const preserveGate = () => { controlGate(); need(!foreignSource, 'HTTP'); };
  const step = async (fn, fallback = 'INVALID') => { gate(); let v; try { v = await fn(); } catch (e) { throw fail(codeOf(e, fallback)); } gate(); return v; };
  const preserveStep = async (fn, fallback) => { preserveGate(); let v; try { v = await fn(); } catch (e) { throw fail(codeOf(e, fallback)); } preserveGate(); return v; };
  const sdk = (v, key, args, code) => step(() => call(v, key, args, code), code);
  const signal = () => { if (observerCode) waiter?.finish(false); else if (waiter?.predicate()) waiter.finish(true); };
  const bad = e => { observerCode ??= codeOf(e, 'HTTP'); signal(); };
  const source = value => { if (!value) foreignSource = true; need(value, 'HTTP'); };
  const inspect = value => { need(typeof value === 'string' && value.length <= 4096, 'HTTP'); const u = new URL(value);
    need(!u.username && !u.password && !u.hash, 'HTTP'); if (u.pathname.startsWith('/api/')) source(u.origin === apiOrigin); return u; };
  const headers = request => { const h = data(call(request, 'headers', [], 'HTTP'), undefined, 'HTTP');
    need(!Object.keys(h).some(k => k.toLowerCase() === 'authorization' && k !== 'authorization'), 'HTTP');
    need(h.authorization === undefined || typeof h.authorization === 'string' && h.authorization.length <= 4200 && h.authorization.isWellFormed(), 'HTTP'); return h.authorization ?? null; };
  const bodyIs = (request, value) => { const original = call(request, 'postData', [], 'HTTP'); gate(); need(typeof original === 'string' && original === value, 'HTTP'); };
  const initial = u => {
    if (u.pathname === '/api/users' && params(u, { page: '0', size: '10' })) return ['admin', 'users'];
    const group = phase === 'GUARD' ? 'guard' : 'user';
    if (u.pathname === '/api/companies' && params(u, { page: '0', size: '1000' })) return [group, 'companies'];
    if (u.pathname === '/api/clients' && params(u, { page: '0', size: '10' })) return [group, 'clients'];
    return null;
  };
  const onRequest = request => { try {
    controlGate(); const url = call(request, 'url', [], 'HTTP'), u = inspect(url); if (u.origin !== apiOrigin || !u.pathname.startsWith('/api/')) return; gate();
    source(!requests.has(request) && requests.size < 200); const verb = call(request, 'method', [], 'HTTP');
    const row = { request, url, verb, kind: 'options', response: null };
    if (verb === 'OPTIONS') need(++counts.options <= 100, 'HTTP');
    else {
      need(++counts.browser <= 100 && ['GET', 'POST'].includes(verb), 'HTTP'); row.auth = headers(request);
      if (verb === 'POST' || u.pathname === contactPath || u.pathname.startsWith(contactPath + '/')) {
        need(slot && slot.verb === verb && slot.path === u.pathname && !slot.row && params(u, slot.params), 'HTTP');
        row.kind = slot.kind; slot.row = row;
        if (verb === 'POST') {
          need(row.auth === null, 'HTTP'); bodyIs(request, slot.body);
          if (row.kind === 'contact') { need(!bodyMatched, 'HTTP'); bodyMatched = true; }
        } else { need(row.auth === 'Bearer ' + adminAccess, 'HTTP'); if (withError && row.kind === 'error-search') need(call(request, 'postData', [], 'HTTP') === null, 'HTTP'); }
      } else {
        const key = initial(u); need(key, 'HTTP'); const [group, name] = key;
        need(!loads[group][name], 'HTTP');
        if (group === 'admin') need(['ADMIN_LOGIN', 'ADMIN_INITIAL'].includes(phase) && slot?.row?.status === 200 && slot.kind === 'admin-login', 'HTTP');
        else if (group === 'user') need(['USER_LOGIN', 'USER_INITIAL'].includes(phase) && slot?.row?.status === 200 && slot.kind === 'user-login', 'HTTP');
        else need(phase === 'GUARD' && row.auth === 'Bearer ' + userAccess, 'HTTP');
        row.kind = 'initial'; loads[group][name] = row;
      }
    }
    requests.set(request, row);
    if (withError && row.kind === 'error-search') errorRow = row;
  } catch (e) { bad(e); } };
  const onResponse = response => { try {
    if (withError && errorRow && call(response, 'request', [], 'HTTP') === errorRow.request) {
      const u = inspect(call(response, 'url', [], 'HTTP')); source(u.origin === apiOrigin && errorRow.url === u.href && errorRow.verb === call(errorRow.request, 'method', [], 'HTTP'));
      need(!responses.has(response) && !errorRow.response, 'HTTP'); responses.add(response); need(++counts.responses <= 200, 'HTTP');
      errorRow.response = response; errorRow.status = call(response, 'status', [], 'HTTP');
      errorRow.finishAttempted = true;
      try { errorRow.finishedOriginal = call(response, 'finished', [], 'HTTP'); errorRow.finishJoin = Promise.resolve(errorRow.finishedOriginal).then(value => value === null, () => false); }
      catch { errorRow.finishJoin = Promise.resolve(false); }
      controlGate(); gate(); need(errorRow.status === 500, 'STATUS'); signal(); return;
    }
    controlGate(); const url = call(response, 'url', [], 'HTTP'), u = inspect(url); if (u.origin !== apiOrigin || !u.pathname.startsWith('/api/')) return;
    const request = call(response, 'request', [], 'HTTP'), row = requests.get(request);
    source(row && row.url === url && row.verb === call(request, 'method', [], 'HTTP')); gate();
    need(!responses.has(response) && !row.response, 'HTTP'); responses.add(response); need(++counts.responses <= 200, 'HTTP');
    row.response = response; row.status = call(response, 'status', [], 'HTTP');
    if (row.kind === 'options') need(Number.isInteger(row.status) && row.status >= 200 && row.status < 400, 'HTTP');
    else {
      row.trustedAuth = ['admin-login', 'user-login', 'logout'].includes(row.kind);
      need(row.kind !== 'contact' || bodyMatched, 'HTTP');
      need(row.status === (row.kind === 'contact' ? 201 : row.kind === 'logout' ? 204 : 200), row.kind === 'initial' ? 'HTTP' : 'STATUS');
    }
    signal();
  } catch (e) { bad(e); } };
  const onConsole = message => { try {
    if (call(message, 'type', [], 'CONSOLE') === 'error' && call(message, 'text', [], 'CONSOLE') === errorMessage) {
      need(phase === 'ERROR_SEARCH' && errorRow?.status === 500 && ++consoleErrors === 1, 'CONSOLE'); signal();
    }
  } catch (e) { bad(e); } };
  const register = async (kind, value, runStep = step) => {
    need(typeof value === 'string' && value.length >= 8 && value.length <= 4096 && value.isWellFormed(), 'REGISTRATION');
    const ack = data(await runStep(() => Reflect.apply(rememberFn, remember, [kind, value]), 'REGISTRATION'), undefined, 'REGISTRATION');
    need(ack.schema === 1 && ack.ok === true, 'REGISTRATION');
  };
  const preserveAuth = async row => {
    need(row?.trustedAuth, 'HTTP'); const b = data(await preserveStep(() => call(row.response, 'json', [], 'RESPONSE'), 'RESPONSE'), undefined, 'RESPONSE');
    let invalid = false;
    for (const k of ['access', 'refresh']) if (Object.hasOwn(b, k)) {
      if (typeof b[k] !== 'string' || b[k].length < 8 || b[k].length > 4096 || !b[k].isWellFormed()) invalid = true;
      else await register(k, b[k], preserveStep);
    }
    need(!invalid, 'RESPONSE'); return b;
  };
  const finished = row => row === errorRow && withError ? step(async () => need(await row.finishJoin === true, 'HTTP'), 'HTTP')
    : sdk(row.response, 'finished', [], 'HTTP').then(v => need(v === null, 'HTTP'));
  const drainErrorBody = async () => !errorRow?.finishAttempted || await errorRow.finishJoin === true;
  const watchAction = async (predicate, action, fallback) => {
    gate(); need(!waiter, 'HTTP'); let resolve, timer, settled = false;
    const pending = new Promise(done => { resolve = done; });
    const current = { predicate, finish(value) { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } } };
    waiter = current; timer = setTimeout(() => current.finish(false), 15000);
    try {
      let error; try { await step(action, fallback); } catch (e) { error = fail(codeOf(e, fallback)); }
      signal(); if (error && !predicate()) current.finish(false);
      const complete = await preserveStep(() => pending, 'HTTP'); error ??= observerCode ? fail(observerCode) : undefined;
      return { complete, error };
    } finally { current.finish(false); clearTimeout(timer); await pending; if (waiter === current) waiter = null; }
  };
  const transaction = async (kind, verb, path, query, payload, action, fallback) => {
    need(!slot, 'HTTP'); slot = { kind, verb, path, params: query, body: payload, row: null };
    try {
      const outcome = await watchAction(() => !!slot.row?.response, action, fallback); let b;
      if (slot.row?.trustedAuth && !(kind === 'logout' && slot.row.status === 204)) b = await preserveAuth(slot.row);
      if (outcome.error) throw outcome.error; gate(); need(outcome.complete && slot.row?.response, 'HTTP');
      await finished(slot.row);
      if (b === undefined && kind !== 'logout') b = data(await sdk(slot.row.response, 'json', [], 'RESPONSE'), undefined, 'RESPONSE');
      counts.functional++; return b;
    } finally { if (!['admin-login', 'user-login'].includes(kind)) slot = null; }
  };
  const hook = async name => { need(await step(() => Reflect.apply(brokerFns[name], broker, []), 'BROKER') === true, 'BROKER');
    if (name === 'inputsComplete' || name === 'armSearchFailure') counts.phaseControls++; else counts.assertions++; };
  const restoreFault = () => {
    if (!armIntent) return Promise.resolve();
    if (restoreState) return restoreState.joined;
    const retained = restoreState = { original: null, returned: false, joined: null, failed: false, restored: false };
    retained.joined = (async () => { try {
      retained.original = Reflect.apply(brokerFns.restoreAndAssertUnchanged, broker, []); retained.returned = true;
      need(await retained.original === true, 'RESTORE'); retained.restored = true; counts.assertions++;
    } catch { retained.failed = true; throw fail('RESTORE'); } })();
    void retained.joined.catch(() => {}); return retained.joined;
  };
  const locator = (v, selector) => call(v, 'locator', [selector]);
  const role = (v, name, options) => call(v, 'getByRole', options === undefined ? [name] : [name, options]);
  const button = (scope, name) => step(() => {
    need(['Enviar Mensaje', 'Iniciar Sesión', 'Leer mensaje', 'Cerrar', 'Cerrar sesión'].includes(name), 'SUBMIT');
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const target = call(role(scope, 'button'), 'filter', [{ hasText: new RegExp('^\\s*' + literal + '\\s*$') }]);
    return call(target, 'click', [{ timeout: 15000 }], 'SUBMIT');
  }, 'SUBMIT');
  const visible = v => sdk(v, 'waitFor', [{ state: 'visible', timeout: 15000 }], 'DOM');
  const text = async (v, expectedText, trim = false) => { const value = await sdk(v, 'textContent', [{ timeout: 15000 }], 'DOM');
    need(typeof value === 'string' && (trim ? value.trim() : value) === expectedText, 'DOM'); };
  const goto = path => sdk(page, 'goto', [origin + path, { timeout: 15000 }], 'NAVIGATION');
  const urlIs = path => sdk(page, 'waitForURL', [origin + path, { timeout: 15000 }], 'NAVIGATION');
  const dto = (value, isCreated = false) => {
    const b = data(value, ['id', ...fields, 'createdAt'], 'RESPONSE');
    need(typeof b.id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(b.id)
      && fields.every(k => b[k] === expected[k]), 'RESPONSE'); const stamp = time(b.createdAt);
    if (!isCreated) {
      need(b.id === created.id && (stamp - time(created.createdAt) < 1000n && stamp - time(created.createdAt) > -1000n), 'RESPONSE');
      if (persistedTime === undefined) persistedTime = b.createdAt; else need(b.createdAt === persistedTime, 'RESPONSE');
    }
    return b;
  };
  const pageBody = (value, search) => {
    const b = data(value, ['content', 'page', 'size', 'totalElements', 'totalPages'], 'RESPONSE'), rows = array(b.content);
    need(b.page === 0 && b.size === 10 && Number.isInteger(b.totalElements) && b.totalElements >= 1 && b.totalElements <= 20
      && b.totalPages === Math.ceil(b.totalElements / 10) && rows.length === Math.min(10, b.totalElements), 'RESPONSE');
    if (search) need(rows.length === 1 && b.totalElements === 1, 'RESPONSE');
    let matched = 0; const ids = new Set();
    for (const row of rows) { const b = data(row, ['id', ...fields, 'createdAt'], 'RESPONSE');
      need(typeof b.id === 'string' && !ids.has(b.id), 'RESPONSE'); ids.add(b.id);
      if (b.id === created.id) { dto(b); matched++; } }
    need(matched === 1, 'RESPONSE');
  };
  const initialLoads = async (group, access) => {
    const keys = group === 'admin' ? ['users'] : ['companies', 'clients'];
    const observed = await watchAction(() => keys.every(k => !!loads[group][k]?.response), async () => {}, 'HTTP');
    if (observed.error) throw observed.error; need(observed.complete, 'HTTP');
    for (const k of keys) { const row = loads[group][k]; need(row.auth === 'Bearer ' + access, 'HTTP'); await finished(row); }
    slot = null;
  };
  const login = async (who, name) => {
    phase = name === 'admin' ? 'ADMIN_LOGIN' : 'USER_LOGIN'; await goto('/iniciar-sesion');
    for (const k of ['email', 'password']) await sdk(locator(page, `[formcontrolname="${k}"]`), 'fill', [who[k], { timeout: 15000 }], 'FORM');
    const b = await transaction(name + '-login', 'POST', '/api/auth/login', {}, JSON.stringify({ email: who.email, password: who.password }), () => button(page, 'Iniciar Sesión'), 'SUBMIT');
    data(b, ['access', 'refresh', 'role'], 'RESPONSE'); need(typeof b.access === 'string' && typeof b.refresh === 'string' && b.role === (name === 'admin' ? 'ADMIN' : 'USER'), 'DENIAL');
    if (name === 'admin') { adminAccess = b.access; adminRefresh = b.refresh; } else userAccess = b.access;
    phase = name === 'admin' ? 'ADMIN_INITIAL' : 'USER_INITIAL'; await urlIs('/dashboard/' + (name === 'admin' ? 'usuarios' : 'clientes'));
    await initialLoads(name, b.access);
  };
  const errorSearch = async () => {
    const rows = locator(page, 'app-contact-list-view tbody tr'), placeholders = locator(page, 'app-contact-list-view tbody .placeholder-wave');
    need(await sdk(placeholders, 'count', [], 'DOM') === 0, 'DOM');
    const before = array(await sdk(rows, 'allTextContents', [], 'DOM'));
    need(before.length === 1 && before.every(v => typeof v === 'string' && v.length <= 16384 && v.isWellFormed()), 'DOM');
    const query = 'qa052-error-' + expected.subject; need(query !== expected.subject && query.trim() === query, 'FORM');
    consoleAttached = true; Reflect.apply(on, page, ['console', onConsole]);
    let failure;
    try {
      phase = 'ERROR_ARM'; armIntent = true; await hook('armSearchFailure'); phase = 'ERROR_SEARCH';
      const b = data(await transaction('error-search', 'GET', contactPath + '/search', { query, page: '0', size: '10' }, null,
        () => sdk(call(page, 'getByPlaceholder', [searchLabel, { exact: true }]), 'fill', [query, { timeout: 15000 }], 'FORM'), 'FORM'),
        ['status', 'code', 'message', 'errors'], 'RESPONSE');
      need(b.status === 500 && b.code === 'INTERNAL_ERROR' && b.message === 'Ocurrió un error inesperado' && Object.keys(data(b.errors, [], 'RESPONSE')).length === 0, 'RESPONSE');
      const toast = locator(page, 'app-contact-list-view > app-toast .toast.text-bg-danger[role="alert"]');
      await visible(toast); await text(locator(toast, '.toast-body'), errorMessage, true);
      await sdk(locator(page, 'app-contact-list-view tbody:has(.placeholder-wave)'), 'waitFor', [{ state: 'hidden', timeout: 15000 }], 'DOM');
      need(await sdk(placeholders, 'count', [], 'DOM') === 0, 'DOM');
      const after = array(await sdk(rows, 'allTextContents', [], 'DOM')); need(after.length === before.length && after.every((v, i) => v === before[i]), 'DOM');
      const consoleSeen = await watchAction(() => consoleErrors === 1, async () => {}, 'CONSOLE');
      if (consoleSeen.error) throw consoleSeen.error; need(consoleSeen.complete && consoleErrors === 1, 'CONSOLE');
    } catch (e) { failure = fail(codeOf(e)); }
    finally {
      try { need(await drainErrorBody(), 'HTTP'); } catch { failure ??= fail('HTTP'); }
      phase = 'ERROR_RESTORE'; try { await restoreFault(); } catch { failure ??= fail('RESTORE'); }
    }
    if (failure) throw failure; gate(); need(restoreState?.restored === true, 'RESTORE'); errorObserved = true;
  };
  try {
    ({ page, origin, apiOrigin, contact, admin, user, verification, remember, broker, active } = data(options,
      ['page', 'origin', 'apiOrigin', 'contact', 'admin', 'user', 'verification', 'remember', 'broker', 'active']));
    need(typeof active === 'function' && !types.isProxy(active)); gate(); origin = originOnly(origin); apiOrigin = originOnly(apiOrigin); need(origin !== apiOrigin);
    contact = data(contact, fields); admin = credentials(admin); user = credentials(user);
    for (const [k, min, max] of [['name', 3, 50], ['email', 8, 50], ['company', 1, 50], ['subject', 3, 150]]) input(contact[k], min, max);
    need(typeof contact.message === 'string' && contact.message.isWellFormed() && contact.message.trim().length > 0
      && contact.message.length <= 5000 && !contact.message.includes('\0'));
    need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email) && new Set([contact.email, admin.email, user.email]).size === 3);
    need(typeof verification === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(verification));
    expected = Object.fromEntries(fields.map(k => [k, k === 'email' ? contact[k] : contact[k].trim()]));
    body = JSON.stringify(expected); need(Buffer.byteLength(body, 'utf8') <= 4096, 'REGISTRATION');
    on = method(page, 'on'); off = method(page, 'off'); for (const k of ['goto', 'waitForURL', 'locator', 'getByRole', 'getByPlaceholder']) method(page, k);
    rememberFn = method(remember, 'remember'); expectFn = method(remember, 'expectTokens'); brokerFns = Object.fromEntries(hooks.map(k => [k, method(broker, k)]));
    if (withError) for (const name of ['armSearchFailure', 'restoreAndAssertUnchanged']) brokerFns[name] = method(broker, name);
    attached = true; Reflect.apply(on, page, ['request', onRequest]); gate(); Reflect.apply(on, page, ['response', onResponse]);
    for (const [kind, value] of [['email', contact.email], ['email', admin.email], ['password', admin.password], ['email', user.email], ['password', user.password], ['body', body]]) await register(kind, value);
    await hook('inputsComplete'); await step(() => Reflect.apply(expectFn, remember, []), 'REGISTRATION'); await register('verification', verification);
    phase = 'CONTACT'; await goto('/#contacto'); const form = locator(page, '#contacto');
    for (const k of fields) await sdk(locator(form, '#' + k), 'fill', [contact[k], { timeout: 15000 }], 'FORM');
    created = dto(await transaction('contact', 'POST', contactPath, {}, body, () => button(form, 'Enviar Mensaje'), 'SUBMIT'), true);
    const toast = locator(page, 'app-contact > app-toast .toast-body'); await visible(toast); await text(toast, successMessage, true);
    for (const k of fields) need(await sdk(locator(form, '#' + k), 'inputValue', [{ timeout: 15000 }], 'DOM') === '', 'DOM');
    await hook('createdExact'); await login(admin, 'admin');
    phase = 'COLLECTION'; pageBody(await transaction('collection', 'GET', contactPath, { page: '0', size: '10' }, null, () => goto('/dashboard/contactos'), 'NAVIGATION'), false);
    await visible(role(page, 'heading', { name: 'Mensajes de contacto', exact: true })); phase = 'SEARCH';
    pageBody(await transaction('search', 'GET', contactPath + '/search', { query: expected.subject, page: '0', size: '10' }, null,
      () => sdk(call(page, 'getByPlaceholder', [searchLabel, { exact: true }]), 'fill', [expected.subject, { timeout: 15000 }], 'FORM'), 'FORM'), true);
    phase = 'READ'; const row = call(locator(page, 'app-contact-list-view tbody tr'), 'filter', [{ hasText: expected.subject }]); await visible(row);
    await button(row, 'Leer mensaje'); const modal = role(page, 'dialog', { name: 'Detalle del mensaje', exact: true }); await visible(modal);
    await text(locator(modal, '.contact-detail h5'), expected.subject);
    for (const [label, key] of [['Consultante', 'name'], ['Email', 'email'], ['Empresa', 'company']]) {
      const cell = call(locator(modal, '.contact-detail .row > div'), 'filter', [{ hasText: label }]); await text(locator(cell, 'p'), expected[key]);
    }
    await text(locator(modal, '.message-content'), expected.message); await button(modal, 'Cerrar'); await sdk(modal, 'waitFor', [{ state: 'hidden', timeout: 15000 }], 'DOM');
    await hook('adminReadsUnchanged'); if (withError) await errorSearch(); phase = 'LOGOUT';
    await transaction('logout', 'POST', '/api/auth/logout', {}, JSON.stringify({ refresh: adminRefresh }), () => button(page, 'Cerrar sesión'), 'SUBMIT');
    await urlIs('/iniciar-sesion'); await login(user, 'user'); phase = 'GUARD'; await goto('/dashboard/contactos'); await urlIs('/dashboard/clientes'); await initialLoads('guard', userAccess);
    await visible(role(page, 'heading', { name: 'Clientes', exact: true }));
    need(await sdk(role(page, 'link', { name: 'Contactos', exact: true }), 'count', [], 'DOM') === 0, 'DOM');
    await hook('userDeniedUnchanged'); phase = 'DONE'; gate(); need(bodyMatched && counts.functional === (withError ? 7 : 6) && counts.assertions === (withError ? 4 : 3) && counts.phaseControls === (withError ? 2 : 1), 'HTTP');
  } catch (e) { primary = fail(codeOf(e)); throw primary; }
  finally {
    let restoreFailed = false, bodyFailed = false;
    if (withError && armIntent) try { await restoreFault(); } catch { restoreFailed = true; }
    if (withError) try { need(await drainErrorBody(), 'HTTP'); } catch { bodyFailed = true; }
    waiter?.finish(false);
    if (attached) {
      let failed = false;
      try { await Reflect.apply(off, page, ['request', onRequest]); } catch { failed = true; }
      if (withError) try { need(await drainErrorBody(), 'HTTP'); } catch { bodyFailed = true; }
      try { await Reflect.apply(off, page, ['response', onResponse]); } catch { failed = true; }
      if (withError) try { need(await drainErrorBody(), 'HTTP'); } catch { bodyFailed = true; }
      if (consoleAttached) try { await Reflect.apply(off, page, ['console', onConsole]); } catch { failed = true; }
      if (failed || restoreFailed || bodyFailed) { if (primary) Object.defineProperty(primary, 'cleanupCode', { value: restoreFailed ? failed ? 'CONTACT_RESTORE_AND_DETACH' : 'CONTACT_RESTORE' : failed ? 'CONTACT_DETACH' : 'CONTACT_HTTP', enumerable: true }); else throw fail(restoreFailed ? 'RESTORE' : failed ? 'DETACH' : 'HTTP'); }
      if (!primary) gate();
    }
  }
  return Object.freeze({ schema: 1, flow: 'CONTACT', caseId: withError ? 'PUBLIC_ADMIN_USER_ERROR' : 'PUBLIC_ADMIN_USER', state: withError ? 'CONTACT_ERROR_SEQUENCE_OBSERVED' : 'CONTACT_SEQUENCE_OBSERVED',
    counts: Object.freeze({ ...counts, auxiliary: null }), c3: 'INCOMPLETE', passed: false, controlPassed: false, privacyVerified: false,
    errorToastRealObserved: withError && errorObserved && restoreState?.restored === true, contactLimitObserved: false });
}
