// Import-safe ADMIN UI core only. Borrowed references never prove fixture/browser/registry ownership.
// Caller installs original capture BEFORE entry and supplies its SAME six-kind Remember capability.
import { types } from 'node:util';

const privateCodes = new WeakMap();
const fail = code => { const error = new Error('ADMIN_AUTH_MAIL_' + code); privateCodes.set(error, code); return error; };
const need = (value, code = 'INVALID') => { if (!value) throw fail(code); };
// Only errors minted here retain their code. Never inspect a thrown message/stack/cause/getter/Proxy.
const codeOf = (error, fallback = 'INVALID') => privateCodes.get(error) ?? fallback;
const fields = ['username', 'password', 'name', 'lastname', 'email'];
const hooks = ['inputsComplete', 'pending', 'mail', 'cooldownUnchanged', 'advanceResendCooldown',
  'replacementMail', 'oldTokenUnchanged', 'confirmed', 'idempotent'];
const paths = ['/api/auth/login', '/api/users', '/api/auth/logout', '/api/auth/resend-verification', '/api/auth/verify-email'];
const resendMessage = 'Si la cuenta puede confirmarse, recibirás un nuevo correo.';
const confirmedMessage = 'Correo confirmado. Ya podés iniciar sesión.';
const oldMessage = 'El enlace de confirmación no es válido o ya venció';
function data(value, keys, code = 'INVALID') {
  need(value && typeof value === 'object' && !types.isProxy(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), code);
  const names = Reflect.ownKeys(value), copy = Object.create(null);
  need(names.length <= 32 && names.every(key => typeof key === 'string')
    && (!keys || names.length === keys.length && names.every(key => keys.includes(key))), code);
  for (const key of names) {
    const d = Object.getOwnPropertyDescriptor(value, key); need(d && 'value' in d, code); copy[key] = d.value;
  }
  return copy;
}
function originOnly(value) {
  need(typeof value === 'string' && value.length <= 64);
  const url = new URL(value);
  need(url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) >= 1024
    && Number(url.port) <= 65535 && ![8080, 4200].includes(Number(url.port)) && value === url.origin);
  return value;
}
function inputs(value, keys) {
  const copy = data(value, keys);
  for (const key of keys) need(typeof copy[key] === 'string' && copy[key].isWellFormed()
    && copy[key].length >= (key === 'password' ? 8 : key === 'email' ? 8 : 3)
    && copy[key].length <= (key === 'email' || key === 'password' ? 50 : 20) && !/[\r\n\0]/.test(copy[key]));
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(copy.email)); return copy;
}

/** Hooks are future source-fixed Java/SQL6/SMTP closures, NOT implemented or certified here.
 * mail retains the pre-cooldown baseline; replacementMail retains the replaced baseline.
 * advanceResendCooldown has NO argument: only the private fixture may advance its Clock by61s.
 * A fake true is no SQL/SMTP evidence. No seal/evaluate/PUBLIC3 inspection or external cleanup.
 */
export async function runPrivacyBrowserAdminAuthMail(options) {
  let page, origin, apiOrigin, admin, account, remember, broker, active, adminBody;
  let adminBodyMatched = false; // Observed ORIGINAL Request.postData(), never inferred from preregistration.
  let attached = false, stopped = false, observerFailed = false, transaction = null, primaryFailure;
  const requests = new Map(), seenResponses = new WeakSet(); // Original identities, not a secret catalogue.
  const counts = { browser: 0, options: 0, responses: 0, functional: 0, assertions: 0 };
  const gate = () => {
    try { if (active() !== true) stopped = true; } catch { stopped = true; }
    need(!stopped, 'STOPPED'); need(!observerFailed, 'HTTP');
  };
  const step = async (action, fallback = 'INVALID') => {
    gate(); let value;
    try { value = await action(); } catch (error) { throw fail(codeOf(error, fallback)); }
    gate(); return value;
  };
  const inspect = value => {
    need(typeof value === 'string' && value.length <= 4096, 'HTTP');
    const url = new URL(value);
    return { origin: url.origin, path: url.pathname, dirty: !!(url.username || url.password || url.hash), query: url.search };
  };
  const observerFailure = () => { observerFailed = true; transaction?.finish(null); };
  const onRequest = request => {
    try {
      gate(); const url = inspect(request.url());
      if (paths.includes(url.path)) need(url.origin === apiOrigin, 'HTTP');
      if (url.origin !== apiOrigin || !url.path.startsWith('/api/')) return;
      need(!url.dirty && !requests.has(request) && requests.size < 200, 'HTTP');
      const method = request.method();
      if (method === 'OPTIONS') need(++counts.options <= 100, 'HTTP');
      else {
        need(++counts.browser <= 100 && (method === 'GET' || method === 'POST'), 'HTTP');
        if (method === 'POST') {
          need(transaction && url.path === transaction.path && !url.query && !transaction.request, 'HTTP');
          transaction.request = request;
          if (transaction.adminLogin) {
            need(!adminBodyMatched && typeof request.postData === 'function', 'HTTP');
            const original = request.postData(); gate();
            need(typeof original === 'string' && original === adminBody, 'HTTP');
            adminBodyMatched = true;
          }
        }
      }
      requests.set(request, { path: url.path, method, slot: method === 'POST' ? transaction : null });
    } catch { observerFailure(); }
  };
  const onResponse = response => {
    try {
      gate(); const url = inspect(response.url());
      if (paths.includes(url.path)) need(url.origin === apiOrigin, 'HTTP');
      if (url.origin !== apiOrigin || !url.path.startsWith('/api/')) return;
      const request = response.request(), observed = requests.get(request);
      need(!url.dirty && !seenResponses.has(response) && observed && !observed.response
        && observed.path === url.path && request.method() === observed.method, 'HTTP');
      seenResponses.add(response); observed.response = true; need(++counts.responses <= 200, 'HTTP');
      if (observed.method === 'OPTIONS') return; // Count original preflight; never use it as a POST oracle.
      if (observed.method === 'GET') { need(response.status() < 400, 'HTTP'); return; }
      need(transaction && observed.slot === transaction && transaction.request === request
        && transaction.path === url.path && !url.query && !transaction.response, 'HTTP');
      need(!transaction.adminLogin || adminBodyMatched, 'HTTP');
      transaction.response = response; transaction.finish(response);
    } catch { observerFailure(); }
  };
  const register = async (kind, value) => {
    need(typeof value === 'string' && value.length >= 8 && value.length <= 4096 && value.isWellFormed(), 'REGISTRATION');
    const ack = data(await step(() => remember.remember(kind, value), 'REGISTRATION'), undefined, 'REGISTRATION');
    need(ack.schema === 1 && ack.ok === true, 'REGISTRATION');
  };
  const recordTokens = async body => {
    let invalid = false;
    for (const key of ['access', 'refresh']) if (Object.hasOwn(body, key)) {
      if (typeof body[key] !== 'string') invalid = true;
      else await register(key, body[key]);
    }
    need(!invalid, 'RESPONSE');
  };
  const responseAction = async (path, status, action, fallback) => {
    gate(); need(paths.includes(path) && !transaction, 'HTTP');
    let resolve, timer, settled = false;
    const pending = new Promise(done => { resolve = done; });
    const slot = { path, adminLogin: path === '/api/auth/login' && status === 200 && counts.functional === 0,
      request: null, response: null, finish(value) {
      if (!settled) { settled = true; clearTimeout(timer); resolve(value); }
    } };
    transaction = slot; timer = setTimeout(() => slot.finish(null), 15000);
    try {
      // Bound the ORIGINAL action, retain/await it even if the response timer expires. No race/abandonment.
      let actionFailure;
      try { await step(action, fallback); } catch (error) { actionFailure = error; }
      if (actionFailure && !slot.response) throw actionFailure;
      const response = await step(() => pending, 'HTTP'); need(response, 'HTTP');
      let body = Object.create(null);
      if (status !== 204 || response.status() !== 204) {
        body = data(await step(() => response.json(), 'RESPONSE'), undefined, 'RESPONSE');
        // Even an unexpected status/denial carrying auth fields must register originals BEFORE interpretation.
        await recordTokens(body);
      }
      if (actionFailure) throw actionFailure;
      need(response.status() === status, 'STATUS'); need(!slot.adminLogin || adminBodyMatched, 'HTTP'); counts.functional++; return body;
    } finally { slot.finish(null); clearTimeout(timer); await pending; transaction = null; }
  };
  const hook = async name => {
    need(await step(() => broker[name](), 'BROKER') === true, 'BROKER'); counts.assertions++;
  };
  const fill = async (scope, key, value) => step(() => scope.locator(`[formcontrolname="${key}"]`).fill(value, { timeout: 15000 }), 'FORM');
  const button = (scope, name) => step(() => {
    need(['Iniciar Sesión', 'Nuevo Usuario', 'Crear Usuario', 'Cerrar sesión', 'Reenviar correo de confirmación'].includes(name), 'SUBMIT');
    // CSS-generated icon content may enter accessible names, but is NOT DOM full text.
    // Keep SDK strict uniqueness/actionability; no count snapshot, first(), force or fallback.
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return scope.getByRole('button').filter({ hasText: new RegExp('^\\s*' + literal + '\\s*$') }).click({ timeout: 15000 });
  }, 'SUBMIT');
  const goto = url => step(() => page.goto(url, { timeout: 15000 }), 'NAVIGATION');
  const urlIs = url => step(() => page.waitForURL(url, { timeout: 15000 }), 'NAVIGATION');
  const noTokens = body => need(!Object.hasOwn(body, 'access') && !Object.hasOwn(body, 'refresh'), 'RESPONSE');
  const message = (body, expected) => {
    data(body, ['message'], 'RESPONSE'); need(body.message === expected, 'RESPONSE');
  };
  const denial = (body, status, code, text) => {
    data(body, ['status', 'code', 'message', 'errors'], 'DENIAL');
    data(body.errors, [], 'DENIAL');
    need(body.status === status && body.code === code && body.message === text, 'DENIAL');
  };
  const mail = async name => {
    const assigned = data(await step(() => broker[name](), 'MAIL'), ['to', 'url'], 'MAIL');
    need(assigned.to === account.email && typeof assigned.url === 'string' && assigned.url.length <= 1024, 'MAIL');
    const link = new URL(assigned.url), token = link.searchParams.get('token');
    need(link.origin === origin && /^[A-Za-z0-9_-]{32,256}$/.test(token || '')
      && assigned.url === origin + '/verificar-email?token=' + token, 'LINK');
    await register('verification', token); return { url: assigned.url, token };
  };
  const success = async () => step(() => page.getByRole('heading', { name: 'Email confirmado', exact: true })
    .waitFor({ state: 'visible', timeout: 15000 }), 'DOM');
  const resend = async () => {
    const body = await responseAction('/api/auth/resend-verification', 200,
      () => button(page, 'Reenviar correo de confirmación'), 'SUBMIT');
    message(body, resendMessage);
    await step(() => page.locator('.auth-card [role="status"] .small').waitFor({ state: 'visible', timeout: 15000 }), 'DOM');
    need(await step(() => page.locator('.auth-card [role="status"] .small').textContent({ timeout: 15000 }), 'DOM') === resendMessage, 'DOM');
  };
  try {
    ({ page, origin, apiOrigin, admin, account, remember, broker, active } = data(options,
      ['page', 'origin', 'apiOrigin', 'admin', 'account', 'remember', 'broker', 'active']));
    need(typeof active === 'function'); gate(); origin = originOnly(origin); apiOrigin = originOnly(apiOrigin);
    need(origin !== apiOrigin); admin = inputs(admin, ['email', 'password']); account = inputs(account, fields);
    need(admin.email !== account.email);
    adminBody = JSON.stringify({ email: admin.email, password: admin.password }); // Exact AuthService payload order; bounded validated strings.
    need(page && ['on', 'off', 'goto', 'waitForURL', 'locator', 'getByRole'].every(key => typeof page[key] === 'function')
      && remember && ['remember', 'expectTokens'].every(key => typeof remember[key] === 'function')
      && broker && hooks.every(key => typeof broker[key] === 'function'));
    gate(); attached = true; page.on('request', onRequest); gate(); page.on('response', onResponse);
    for (const who of [admin, account]) { await register('email', who.email); await register('password', who.password); }
    await register('body', adminBody);
    await hook('inputsComplete'); await step(() => remember.expectTokens(), 'REGISTRATION');
    await goto(origin + '/iniciar-sesion'); await fill(page, 'email', admin.email); await fill(page, 'password', admin.password);
    const login = await responseAction('/api/auth/login', 200, () => button(page, 'Iniciar Sesión'), 'SUBMIT');
    data(login, ['access', 'refresh', 'role'], 'RESPONSE');
    need(typeof login.access === 'string' && typeof login.refresh === 'string' && login.role === 'ADMIN', 'DENIAL');
    await urlIs(origin + '/dashboard/usuarios'); await button(page, 'Nuevo Usuario');
    const form = page.getByRole('dialog', { name: 'Crear Usuario', exact: true }); gate();
    await step(() => form.waitFor({ state: 'visible', timeout: 15000 }), 'DOM');
    for (const key of fields) await fill(form, key, account[key]); // No role or confirmPassword in create DTO.
    const created = await responseAction('/api/users', 201, () => button(form, 'Crear Usuario'), 'SUBMIT');
    data(created, ['id', 'name', 'lastname', 'username', 'email', 'role', 'enabled', 'createdAt', 'updatedAt'], 'RESPONSE');
    need(created.role === 'USER' && created.enabled === true && typeof created.id === 'string' && created.id.length > 0
      && ['name', 'lastname', 'username', 'email'].every(key => created[key] === account[key]), 'CREATION');
    await step(() => form.waitFor({ state: 'hidden', timeout: 15000 }), 'DOM'); await hook('pending');
    await responseAction('/api/auth/logout', 204, () => button(page, 'Cerrar sesión'), 'SUBMIT');
    await urlIs(origin + '/iniciar-sesion'); await fill(page, 'email', account.email); await fill(page, 'password', account.password);
    const pending = await responseAction('/api/auth/login', 403, () => button(page, 'Iniciar Sesión'), 'SUBMIT');
    noTokens(pending); denial(pending, 403, 'EMAIL_NOT_VERIFIED', 'La dirección de email todavía no fue confirmada');
    const original = await mail('mail');
    await resend(); await hook('cooldownUnchanged'); await hook('advanceResendCooldown');
    await resend(); const replacement = await mail('replacementMail'); need(replacement.token !== original.token, 'LINK');
    const old = await responseAction('/api/auth/verify-email', 400, () => goto(original.url), 'NAVIGATION');
    noTokens(old); denial(old, 400, 'EMAIL_VERIFICATION_FAILED', oldMessage);
    await step(() => page.locator('.verify-card.verify-error').waitFor({ state: 'visible', timeout: 15000 }), 'DOM');
    need(await step(() => page.locator('.verify-card.verify-error p').textContent({ timeout: 15000 }), 'DOM') === oldMessage, 'DOM');
    need(await step(() => page.locator('.verify-success').count(), 'DOM') === 0, 'DOM');
    need(await step(() => page.getByRole('heading', { name: 'Email confirmado', exact: true, includeHidden: true }).count(), 'DOM') === 0, 'DOM');
    await hook('oldTokenUnchanged');
    message(await responseAction('/api/auth/verify-email', 200, () => goto(replacement.url), 'NAVIGATION'), confirmedMessage);
    await success(); await hook('confirmed');
    message(await responseAction('/api/auth/verify-email', 200, () => goto(replacement.url), 'NAVIGATION'), confirmedMessage);
    await success(); await hook('idempotent'); gate();
    need(adminBodyMatched && counts.functional === 9, 'HTTP');
  } catch (error) { primaryFailure = fail(codeOf(error)); throw primaryFailure; }
  finally {
    transaction?.finish(null);
    if (attached) {
      let failed = false;
      try { await page.off('request', onRequest); } catch { failed = true; }
      try { await page.off('response', onResponse); } catch { failed = true; }
      if (failed) {
        if (primaryFailure) Object.defineProperty(primaryFailure, 'cleanupCode', { value: 'ADMIN_AUTH_MAIL_DETACH', enumerable: true });
        else throw fail('DETACH');
      }
      // An awaited detach may expose one last original callback/STOP. Do not return a stale nominal result.
      if (!primaryFailure) gate();
    }
  }
  // Snapshot only after BOTH original listener removals and the final gate. No late valid traffic is omitted.
  return Object.freeze({ schema: 1, flow: 'AUTH_MAIL', caseId: 'ADMIN', state: 'ADMIN_RESEND_SEQUENCE_OBSERVED',
    counts: Object.freeze({ ...counts, auxiliary: null }), c3: 'INCOMPLETE' });
}
