// Import-safe PUBLIC UI core. Private references are dependencies, NOT evidence of ownership.
// The caller retains browser/capture/channel lifetimes and must supply the SAME remember registry.
import { types } from 'node:util';

const failure = code => new Error(code); // Never forward native errors, values, URLs or causes.
const codes = ['AUTH_MAIL_INVALID', 'AUTH_MAIL_STOPPED', 'AUTH_MAIL_HTTP', 'AUTH_MAIL_STATUS', 'AUTH_MAIL_BROKER', 'AUTH_MAIL_REGISTRATION',
  'AUTH_MAIL_DENIAL', 'AUTH_MAIL_MAIL', 'AUTH_MAIL_LINK', 'AUTH_MAIL_NEGATIVE_RESPONSE', 'AUTH_MAIL_NEGATIVE_UI',
  'AUTH_MAIL_REGISTER_NAVIGATION', 'AUTH_MAIL_REGISTER_FORM', 'AUTH_MAIL_REGISTER_SUBMIT',
  'AUTH_MAIL_LOGIN_NAVIGATION', 'AUTH_MAIL_LOGIN_FORM', 'AUTH_MAIL_LOGIN_SUBMIT', 'AUTH_MAIL_LOGIN_RESPONSE',
  'AUTH_MAIL_INVALID_NAVIGATION', 'AUTH_MAIL_INVALID_RESPONSE', 'AUTH_MAIL_INVALID_DOM',
  'AUTH_MAIL_CONFIRM_NAVIGATION', 'AUTH_MAIL_CONFIRM_DOM', 'AUTH_MAIL_REPEAT_NAVIGATION', 'AUTH_MAIL_REPEAT_DOM'];
function safeCode(error, fallback = 'AUTH_MAIL_INVALID') {
  try {
    // Never execute error getters or Proxy traps, even for an otherwise known-looking message.
    if (error && !types.isProxy(error)) {
      const descriptor = Object.getOwnPropertyDescriptor(error, 'message');
      if (descriptor && 'value' in descriptor && codes.includes(descriptor.value)) return descriptor.value;
    }
  } catch { /* Untrusted thrown values are not diagnostic sources. */ }
  return fallback;
}
const need = (condition, code = 'AUTH_MAIL_INVALID') => { if (!condition) throw failure(code); };
const fields = ['username', 'email', 'name', 'lastname', 'password'];
const apiPaths = ['/api/auth/register', '/api/auth/login', '/api/auth/verify-email'];
const invalidMessage = 'El enlace de confirmación no es válido o ya venció';
function loopback(value) {
  need(typeof value === 'string');
  const url = new URL(value);
  need(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port
    && Number(url.port) >= 1 && Number(url.port) <= 65535 && value === url.origin);
  return value;
}
function accountData(value) {
  need(value && typeof value === 'object');
  const copy = Object.create(null);
  for (const key of fields) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    need(field && 'value' in field && typeof field.value === 'string' && field.value.length >= 1
      && field.value.length <= 256 && !/[\r\n\0]/.test(field.value));
    copy[key] = field.value;
  }
  need(copy.email.length >= 8 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(copy.email) && copy.password.length >= 8);
  return copy;
}

/** Finite bridge closures: pending asserts USER/enabled/unconfirmed; mail consumes assigned MIME
 * and checks its token against SQL; confirmed asserts consumed token and RETAINS a real graph;
 * idempotent compares that graph after the repeated UI confirmation. No SQL/aliases from callers.
 * These hooks are NOT implemented by this module. A true return is no independent DB/SMTP proof.
 * active is synchronous and monotonic; STOP during an await forbids every subsequent effect.
 */
export async function runPrivacyBrowserPublicAuthMail(options) { return runPublicAuthMail(options, false); }
/** Prepared PUBLIC+B1 core only. Source-selected, not a mode supplied through options/env/CLI/IPC. */
export async function runPrivacyBrowserPublicAuthMailWithInvalid(options) { return runPublicAuthMail(options, true); }
async function runPublicAuthMail({ page, origin, apiOrigin, account, remember, broker, active }, withInvalid) {
  let attached = false, transaction = null, observerFailed = false, primaryFailure = null;
  const counts = { browser: 0, options: 0, responses: 0, assertions: 0 };
  const gate = () => { need(active() === true, 'AUTH_MAIL_STOPPED'); need(!observerFailed, 'AUTH_MAIL_HTTP'); };
  const step = async (action, fallback) => {
    gate(); let value;
    try { value = await action(); } catch (error) { throw failure(safeCode(error, fallback)); }
    gate(); return value;
  };
  const inspect = value => {
    const url = new URL(value);
    return { origin: url.origin, path: url.pathname, query: url.search, hash: url.hash,
      credentials: !!(url.username || url.password) };
  };
  const requestListener = request => {
    try {
      gate(); const url = inspect(request.url());
      if (transaction && url.path === transaction.path) need(url.origin === apiOrigin);
      if (url.origin !== apiOrigin || !url.path.startsWith('/api/')) return;
      const method = request.method();
      if (method === 'OPTIONS') { need(++counts.options <= 100); return; }
      need(++counts.browser <= 100);
      if (transaction && url.path === transaction.path) {
        need(!url.credentials && !url.query && !url.hash && method === 'POST' && !transaction.request);
        transaction.request = request;
      }
    } catch { observerFailed = true; transaction?.finish(null); }
  };
  // One listener before any IO. Responses must belong to the exact request observed AFTER arming.
  const responseListener = response => {
    try {
      gate(); const url = inspect(response.url());
      if (transaction && url.path === transaction.path) need(url.origin === apiOrigin);
      if (url.origin !== apiOrigin || !url.path.startsWith('/api/')) return;
      need(++counts.responses <= 100);
      if (!transaction || url.path !== transaction.path) return;
      if (withInvalid && response.request().method() === 'OPTIONS') return; // Count the original response, never mistake preflight for the POST oracle.
      need(!url.credentials && !url.query && !url.hash && response.request().method() === 'POST'
        && transaction.request && response.request() === transaction.request);
      if (withInvalid) { need(!transaction.responseSeen); transaction.responseSeen = true; }
      transaction.finish(response);
    } catch { observerFailed = true; transaction?.finish(null); }
  };
  const responseAction = async (path, status, action, fallback) => {
    gate(); need(apiPaths.includes(path) && !transaction);
    let resolve, timer, settled = false;
    const pending = new Promise(done => { resolve = done; });
    const slot = { path, request: null, finish: value => {
      if (!settled) { settled = true; clearTimeout(timer); resolve(value); }
    } };
    transaction = slot;
    timer = setTimeout(() => slot.finish(null), 15000);
    try {
      // Both promises are observed even when click/goto rejects before the response.
      await step(action, fallback);
      const response = await step(() => pending);
      need(response && response.status() === status, 'AUTH_MAIL_STATUS');
      return response;
    } finally {
      slot.finish(null); clearTimeout(timer); await pending; transaction = null;
    }
  };
  const fill = async (field, value, fallback) => step(() => page.locator(`[formcontrolname="${field}"]`).fill(value), fallback);
  const register = async (kind, value) => {
    const ack = await step(() => remember.remember(kind, value));
    need(ack && ack.schema === 1 && ack.ok === true, 'AUTH_MAIL_REGISTRATION');
  };
  const assertBroker = async action => {
    need(await step(action) === true, 'AUTH_MAIL_BROKER'); counts.assertions++;
  };
  const tokenFromLink = value => {
    need(typeof value === 'string' && value.length <= 1024, 'AUTH_MAIL_LINK');
    const link = new URL(value), token = link.searchParams.get('token');
    need(link.origin === origin && !link.username && !link.password && link.pathname === '/verificar-email'
      && !link.hash && [...link.searchParams.keys()].length === 1 && /^[A-Za-z0-9_-]{32,256}$/.test(token || '')
      && value === origin + '/verificar-email?token=' + token, 'AUTH_MAIL_LINK');
    return token;
  };
  try {
    need(typeof active === 'function'); gate();
    origin = loopback(origin); apiOrigin = loopback(apiOrigin); account = accountData(account);
    need(page && ['on', 'off', 'goto', 'locator', 'getByRole'].every(key => typeof page[key] === 'function')
      && remember && typeof remember.remember === 'function' && typeof remember.expectTokens === 'function'
      && broker && ['pending', 'mail', 'confirmed', 'idempotent', ...(withInvalid ? ['invalidUnchanged'] : [])].every(key => typeof broker[key] === 'function'));
    // Admit cleanup BEFORE a creator that may attach the handler and then throw.
    gate(); attached = true; page.on('request', requestListener);
    gate(); page.on('response', responseListener);
    // Authentic account values, acknowledged in both registries BEFORE entering the UI.
    await register('email', account.email);
    await register('password', account.password);
    await step(() => page.goto(origin + '/registrarse'), 'AUTH_MAIL_REGISTER_NAVIGATION');
    for (const key of fields) await fill(key, account[key], 'AUTH_MAIL_REGISTER_FORM');
    await fill('confirmPassword', account.password, 'AUTH_MAIL_REGISTER_FORM');
    // The response timer cannot settle an awaited Playwright action. Bound the original click too;
    // keep awaiting it (no race/abandonment), with the same existing 15s observation budget.
    await responseAction('/api/auth/register', 201, () => page.getByRole('button', { name: /Crear Cuenta/ }).click({ timeout: 15000 }), 'AUTH_MAIL_REGISTER_SUBMIT');
    await assertBroker(() => broker.pending());
    await step(() => page.goto(origin + '/iniciar-sesion'), 'AUTH_MAIL_LOGIN_NAVIGATION');
    await fill('email', account.email, 'AUTH_MAIL_LOGIN_FORM'); await fill('password', account.password, 'AUTH_MAIL_LOGIN_FORM');
    const denied = await responseAction('/api/auth/login', 403,
      () => page.getByRole('button', { name: /Iniciar Sesión/ }).click(), 'AUTH_MAIL_LOGIN_SUBMIT');
    const body = await step(() => denied.json(), 'AUTH_MAIL_LOGIN_RESPONSE');
    need(body && body.code === 'EMAIL_NOT_VERIFIED' && !Object.hasOwn(body, 'access') && !Object.hasOwn(body, 'refresh'), 'AUTH_MAIL_DENIAL');
    gate(); remember.expectTokens(); gate();
    const mail = await step(() => broker.mail());
    need(mail && typeof mail.to === 'string' && mail.to === account.email && typeof mail.url === 'string'
      && mail.url.length <= 1024, 'AUTH_MAIL_MAIL');
    const token = tokenFromLink(mail.url);
    const invalidToken = withInvalid ? tokenFromLink(mail.invalidUrl) : null;
    if (withInvalid) need(invalidToken !== token, 'AUTH_MAIL_LINK');
    await register('verification', token);
    if (withInvalid) {
      await register('verification', invalidToken); // Both assigned values, in order, acknowledged before either token is navigated.
      const deniedVerification = await responseAction('/api/auth/verify-email', 400, () => page.goto(mail.invalidUrl), 'AUTH_MAIL_INVALID_NAVIGATION');
      const denial = await step(() => deniedVerification.json(), 'AUTH_MAIL_INVALID_RESPONSE');
      need(denial && Object.keys(denial).sort().join() === 'code,errors,message,status' && denial.status === 400
        && denial.code === 'EMAIL_VERIFICATION_FAILED' && denial.message === invalidMessage
        && denial.errors && typeof denial.errors === 'object' && !Array.isArray(denial.errors) && Object.keys(denial.errors).length === 0,
      'AUTH_MAIL_NEGATIVE_RESPONSE');
      await step(() => page.locator('.verify-card.verify-error').waitFor({ state: 'visible', timeout: 15000 }), 'AUTH_MAIL_INVALID_DOM');
      need(await step(() => page.locator('.verify-card.verify-error p').textContent({ timeout: 15000 }), 'AUTH_MAIL_INVALID_DOM') === invalidMessage, 'AUTH_MAIL_NEGATIVE_UI');
      need(await step(() => page.locator('.verify-success').count(), 'AUTH_MAIL_INVALID_DOM') === 0, 'AUTH_MAIL_NEGATIVE_UI');
      need(await step(() => page.getByRole('heading', { name: 'Email confirmado', exact: true, includeHidden: true }).count(), 'AUTH_MAIL_INVALID_DOM') === 0,
        'AUTH_MAIL_NEGATIVE_UI');
      await assertBroker(() => broker.invalidUnchanged()); // No valid navigation until the private SQL/SMTP checkpoint succeeds.
    }
    await responseAction('/api/auth/verify-email', 200, () => page.goto(mail.url), 'AUTH_MAIL_CONFIRM_NAVIGATION');
    await step(() => page.getByRole('heading', { name: 'Email confirmado', exact: true }).waitFor({ state: 'visible', timeout: 15000 }), 'AUTH_MAIL_CONFIRM_DOM');
    await assertBroker(() => broker.confirmed());
    await responseAction('/api/auth/verify-email', 200, () => page.goto(mail.url), 'AUTH_MAIL_REPEAT_NAVIGATION');
    await step(() => page.getByRole('heading', { name: 'Email confirmado', exact: true }).waitFor({ state: 'visible', timeout: 15000 }), 'AUTH_MAIL_REPEAT_DOM');
    await assertBroker(() => broker.idempotent());
    gate();
    return Object.freeze({ schema: 1, flow: 'AUTH_MAIL', caseId: 'PUBLIC', state: withInvalid ? 'PUBLIC_INVALID_VERIFICATION_SEQUENCE_OBSERVED' : 'PUBLIC_SEQUENCE_OBSERVED',
      counts: Object.freeze({ ...counts, auxiliary: null }), c3: 'INCOMPLETE' });
  } catch (error) {
    // Only our fixed codes survive. No Playwright assertion dumps or native stack/cause forwarding.
    primaryFailure = failure(safeCode(error)); throw primaryFailure;
  } finally {
    transaction?.finish(null);
    if (attached) {
      // Removal is cleanup, including after STOP. Never close/dispose the external owner.
      let failed = false;
      try { page.off('request', requestListener); } catch { failed = true; }
      try { page.off('response', responseListener); } catch { failed = true; }
      if (failed) {
        if (primaryFailure) Object.defineProperty(primaryFailure, 'cleanupCode', { value: 'AUTH_MAIL_DETACH', enumerable: true });
        else throw failure('AUTH_MAIL_DETACH');
      }
    }
  }
}
