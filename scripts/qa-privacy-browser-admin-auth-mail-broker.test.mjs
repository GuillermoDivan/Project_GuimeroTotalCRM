import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { runPrivacyBrowserAdminAuthMail } from './qa-privacy-browser-admin-auth-mail.mjs';
import { openPrivacyAdminAuthMailSession, claimPrivacyAdminAuthMailSession, createPrivacyAdminAuthMailBroker } from './qa-privacy-browser-admin-auth-mail-broker.mjs';

// All transport/DOM/backend/clock/SQL/SMTP below are explicit FAKE adapters. Remember and capture are genuine.
// Synthetic values and frames stay RAM-only. Never use assertion expected/actual dumps for private material.
const check = (value, label = 'ADMIN_BROKER_CONTRACT') => assert.ok(value, label);
const origin = 'http://127.0.0.1:43117', apiOrigin = 'http://127.0.0.1:43118';
const admin = Object.freeze({ email: 'fixture-admin@example.invalid', password: 'Fixture-admin-2037!' });
const adminBody = JSON.stringify({ email: admin.email, password: admin.password });
const account = Object.freeze({ username: 'AssignedFixture', password: 'Fixture-created-2037!', name: 'Assigned', lastname: 'Fixture', email: 'fixture-created@example.invalid' });
const access = 'actual-fake-UI-access-2037', refresh = 'actual-fake-UI-refresh-2037';
const oldToken = 'O'.repeat(48), newToken = 'N'.repeat(48);
const link = token => origin + '/verificar-email?token=' + token;
const material = [origin, apiOrigin, ...Object.values(admin), adminBody, ...Object.values(account), access, refresh, oldToken, newToken];
const rawError = () => new Error(material.join(' '));
const binding = () => ({ run: '20261029190000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222',
  operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'Q'.repeat(43) });
const kinds = ['EMAIL', 'PASSWORD', 'BODY', 'ACCESS', 'REFRESH', 'VERIFICATION'];
const actions = ['inputs-complete', 'pending', 'mail', 'cooldown-unchanged', 'advance-resend-cooldown', 'replacement-mail', 'old-token-unchanged', 'confirmed', 'idempotent'];
const names = ['inputsComplete', 'pending', 'mail', 'cooldownUnchanged', 'advanceResendCooldown', 'replacementMail', 'oldTokenUnchanged', 'confirmed', 'idempotent'];
const rejected = work => assert.rejects(work, error => {
  check(error instanceof Error && error.message === 'PRIVACY_ADMIN_BRIDGE_REJECTED' && error.cause === undefined, 'FIXED_ERROR_ONLY');
  check(material.every(value => !JSON.stringify({ message: error.message, stack: error.stack }).includes(value)), 'NO_PRIVATE_DIAGNOSTIC'); return true;
});
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture(transform = value => value) {
  const capture = new PrivacyBrowserCapture(), counts = Object.fromEntries(kinds.map(k => [k, 0]));
  const state = { alive: true, healthy: true, frames: [], reads: 0, last: null, afterSend: null, beforeReply: null, oracle: null, phase: 'INPUTS' };
  const wire = {
    async send(frame) { state.last = frame; state.frames.push(frame); if (state.afterSend) await state.afterSend(frame); },
    async next(timeout) {
      check(timeout === 5000, 'NO_READ_DEADLINE_RENEWAL'); state.reads++; const frame = state.last; let ack;
      if (!frame.op) ack = { schema: 1, ok: true, caseId: 'AUTH_MAIL', source: 'ADMIN', admin, account, apiOrigin };
      else if (frame.op === 'register-known') {
        check(frame.phase === state.phase, 'PEER_PHASE_CURRENT');
        counts[frame.kind]++; ack = { schema: 1, ok: true, seq: frame.seq, kind: frame.kind, counts: { ...counts } };
      } else {
        check(frame.op === 'admin-auth-mail', 'SOURCE_FIXED_OP');
        if (state.oracle) await state.oracle(frame.action);
        if (frame.action === 'inputs-complete') { check(counts.EMAIL === 2 && counts.PASSWORD === 2 && counts.BODY === 1, 'FIVE_INPUT_ACKS_AT_PEER'); state.phase = 'TOKENS'; }
        ack = { schema: 1, ok: true, seq: frame.seq, action: frame.action };
        if (frame.action === 'mail' || frame.action === 'replacement-mail') ack.mail = { to: account.email, url: link(frame.action === 'mail' ? oldToken : newToken) };
      }
      if (state.beforeReply) await state.beforeReply(frame); return transform(ack, frame);
    },
    healthy() { return state.healthy; },
  };
  const options = { wire, capture, binding: binding(), origin, active: () => state.alive };
  return { state, capture, options, open: () => createPrivacyAdminAuthMailBroker(options),
    session: () => openPrivacyAdminAuthMailSession({ wire, binding: options.binding, origin, active: options.active }),
    claim: session => claimPrivacyAdminAuthMailSession({ session, wire, binding: options.binding, origin, active: options.active }) };
}
function sequence(cap) {
  return [() => cap.remember.remember('email', admin.email), () => cap.remember.remember('password', admin.password),
    () => cap.remember.remember('email', account.email), () => cap.remember.remember('password', account.password),
    () => cap.remember.remember('body', adminBody),
    async () => { await cap.broker.inputsComplete(); cap.remember.expectTokens(); },
    () => cap.remember.remember('access', access), () => cap.remember.remember('refresh', refresh),
    () => cap.broker.pending(), () => cap.broker.mail(), () => cap.remember.remember('verification', oldToken),
    () => cap.broker.cooldownUnchanged(), () => cap.broker.advanceResendCooldown(), () => cap.broker.replacementMail(),
    () => cap.remember.remember('verification', newToken), () => cap.broker.oldTokenUnchanged(),
    () => cap.broker.confirmed(), () => cap.broker.idempotent()];
}
async function prefix(cap, n = 18) { for (const work of sequence(cap).slice(0, n)) await work(); }
async function sticky(f, cap, work) {
  await rejected(work); const sent = f.state.frames.length;
  await rejected(() => cap.broker.idempotent()); check(f.state.frames.length === sent && cap.status().state === 'INVALID', 'FIRST_FAULT_STICKY');
}

test('ADMIN broker import is inert with only three source-fixed exports', async () => {
  const module = await import('./qa-privacy-browser-admin-auth-mail-broker.mjs?inert');
  check(Object.keys(module).sort().join() === 'claimPrivacyAdminAuthMailSession,createPrivacyAdminAuthMailBroker,openPrivacyAdminAuthMailSession', 'ONLY_FIXED_EXPORTS');
  const source = await readFile(new URL('./qa-privacy-browser-admin-auth-mail-broker.mjs', import.meta.url), 'utf8');
  check(!/process\.|spawn|createServer|createConnection|writeFile|console\.|\.seal\(|\.evaluate\(|inspectPublic|matchPublic/.test(source), 'NO_ACTIVATION_OR_EVALUATION');
});
test('one AUTH then eighteen dispatches preserve nine genuine registrations nine actions and exact independent sequences', async () => {
  const f = fixture(), cap = await f.open(); await prefix(cap);
  check(f.state.frames.length === 19 && f.state.reads === 19 && f.state.frames.filter(f => !f.op).length === 1, 'AUTH_SEPARATE_EIGHTEEN_DISPATCHES');
  const registers = f.state.frames.filter(f => f.op === 'register-known'), calls = f.state.frames.filter(f => f.op === 'admin-auth-mail');
  check(registers.map(f => f.seq).join() === '1,2,3,4,5,6,7,8,9' && registers.map(f => f.kind).join() === 'EMAIL,PASSWORD,EMAIL,PASSWORD,BODY,ACCESS,REFRESH,VERIFICATION,VERIFICATION', 'ACTUAL_REGISTRATION_SEQUENCE');
  check(registers.map(f => f.phase).join() === 'INPUTS,INPUTS,INPUTS,INPUTS,INPUTS,TOKENS,TOKENS,TOKENS,TOKENS', 'EXACT_PHASES');
  check(registers.every((f, i) => f.value === [admin.email, admin.password, account.email, account.password, adminBody, access, refresh, oldToken, newToken][i]), 'ACTUAL_ASSIGNED_VALUES_ONLY');
  check(calls.every((frame, i) => frame.seq === i + 1 && frame.action === actions[i] && frame.source === 'ADMIN' && frame.caseId === 'AUTH_MAIL'
    && Object.keys(frame).length === 10 && Object.keys(f.options.binding).every(k => frame[k] === f.options.binding[k])), 'EXACT_ACTION_FRAMES');
  check(f.state.frames.every(frame => Buffer.byteLength(JSON.stringify(frame), 'utf8') <= 4096), 'ALL_FRAMES_BOUNDED');
  const summary = f.capture.secretSummary();
  check(summary.values === 9 && summary.counts.email === 2 && summary.counts.password === 2 && summary.counts.access === 1
    && summary.counts.refresh === 1 && summary.counts.verification === 2 && summary.counts.body === 1 && summary.state === 'OPEN' && !summary.complete && !summary.sealed, 'GENUINE_SIX_POPULATED_CLASSES_WITH_FUNCTIONAL_BODY');
  check(cap.status().actions === 9 && cap.status().registrations === 9 && cap.status().phase === 'TOKENS' && cap.status().state === 'OBSERVED'
    && cap.status().c3 === 'INCOMPLETE' && !f.capture.captureSummary().sourceComplete, 'PROGRESS_NOT_GLOBAL_ACCEPTANCE');
  for (const value of [cap, cap.remember, cap.broker]) check(JSON.stringify(value) === '{}' && Object.isFrozen(value), 'PRIVATE_CAPABILITY');
  check(material.every(value => !JSON.stringify(cap.status()).includes(value)), 'STATUS_WITHOUT_VALUES');
});
test('prebuild AUTH claim and posterior capture have one non-retryable registry and no early registration', async () => {
  const f = fixture(), session = await f.session(), claim = f.claim(session), later = new PrivacyBrowserCapture();
  check(session.status().state === 'CONSUMED' && f.state.frames.length === 1 && f.capture.secretSummary().values === 0, 'CONSUMED_BEFORE_CAPTURE');
  check(JSON.stringify(session) === '{}' && JSON.stringify(claim) === '{}' && claim.apiOrigin() === apiOrigin, 'PRIVATE_PREPARED_HANDOFF');
  const cap = await claim.attachCapture(later); await prefix(cap);
  check(later.secretSummary().values === 9 && f.capture.secretSummary().values === 0 && f.state.frames.length === 19, 'SAME_LATER_MAP_ONLY');
  await rejected(async () => claim.attachCapture(new PrivacyBrowserCapture())); await rejected(() => cap.broker.idempotent());
});
test('cloned session capabilities copied references prototypes and proxies cannot mint a proof', async () => {
  const f = fixture(), session = await f.session();
  for (const forged of [{}, { ...session }, JSON.parse(JSON.stringify(session)), Object.create(session), new Proxy(session, {}),
    Object.freeze({ apiOrigin: session.apiOrigin, stop: session.stop, status: session.status })]) await rejected(async () => f.claim(forged));
  check(session.status().state === 'PREPARED' && f.state.frames.length === 1, 'GENUINE_PROOF_UNBURNED');
  const cap = await f.claim(session).attachCapture(f.capture); await prefix(cap);
});
test('claim requires original wire binding and origin not equivalent metadata', async () => {
  const f = fixture(), session = await f.session(), cfg = { session, wire: f.options.wire, binding: f.options.binding, origin, active: f.options.active };
  for (const delta of [{ wire: { ...cfg.wire } }, { binding: { ...cfg.binding } }, { origin: apiOrigin }, { source: 'ADMIN' }])
    await rejected(async () => claimPrivacyAdminAuthMailSession({ ...cfg, ...delta }));
  check(session.status().state === 'PREPARED'); const cap = await f.claim(session).attachCapture(f.capture); await prefix(cap);
});
test('session consumption is atomic across simultaneous broker attempts without reauth or seq reset', async () => {
  const f = fixture(), session = await f.session(), results = await Promise.allSettled([1, 2].map(() => createPrivacyAdminAuthMailBroker({ ...f.options, session })));
  check(results.filter(r => r.status === 'fulfilled').length === 1 && results.filter(r => r.status === 'rejected').length === 1, 'ONE_CONSUMER');
  const cap = results.find(r => r.status === 'fulfilled').value; await prefix(cap); await rejected(() => createPrivacyAdminAuthMailBroker({ ...f.options, session }));
  check(f.state.frames.length === 19, 'NO_REAUTH_OR_REPLAY');
});
test('one wire AUTH attempt is reserved before await and failed AUTH cannot retry', async () => {
  const f = fixture(), reached = deferred(), release = deferred(); f.state.beforeReply = async () => { reached.resolve(); await release.promise; };
  const work = f.session(); await reached.promise; await rejected(f.session); check(f.state.frames.length === 1); release.resolve(); await work; await rejected(f.open);
  const g = fixture(() => null); await rejected(g.session); await rejected(g.session); check(g.state.frames.length === 1, 'FAILED_AUTH_BURNS_WIRE');
});
test('closed admission data rejects extras getters proxies foreign prototypes and selectors without IO', async () => {
  const f = fixture(), cfg = { wire: f.options.wire, binding: f.options.binding, origin, active: f.options.active }; let reads = 0;
  const getter = { ...cfg }; Object.defineProperty(getter, 'wire', { get() { reads++; throw rawError(); } });
  for (const value of [{ ...cfg, mode: 'ADMIN' }, { ...cfg, apiOrigin }, { ...cfg, profile: true }, getter, Object.create(cfg), new Proxy(cfg, { ownKeys() { reads++; throw rawError(); } })])
    await rejected(() => openPrivacyAdminAuthMailSession(value));
  check(reads === 0 && f.state.frames.length === 0, 'NO_UNTRUSTED_GETTERS');
});
test('every malformed exact binding is rejected before authentication effects', async () => {
  for (const key of Object.keys(binding())) { const f = fixture(); f.options.binding[key] = 'invalid'; await rejected(f.session); check(f.state.frames.length === 0); }
  for (const value of [{ ...binding(), extra: true }, new Proxy(binding(), {}), Object.create(binding())]) {
    const f = fixture(); f.options.binding = value; await rejected(f.session); check(f.state.frames.length === 0);
  }
});
test('AUTH ACK is exact ADMIN schema and cannot introduce foreign source missing fields or implicit flags', async () => {
  for (const change of [ack => ({ ...ack, source: 'PUBLIC' }), ack => ({ ...ack, ok: 1 }), ack => ({ ...ack, schema: '1' }),
    ack => ({ ...ack, caseId: 'ADMIN' }), ack => ({ ...ack, extra: true }), ack => { const copy = { ...ack }; delete copy.admin; return copy; }, () => null]) {
    const f = fixture(change); await rejected(f.open); check(f.state.frames.length === 1 && f.capture.secretSummary().values === 0);
  }
});
test('AUTH credentials enforce exact core UI bounds canonical email and distinct assigned accounts', async () => {
  const changes = [ack => ({ ...ack, admin: { ...admin, extra: true } }), ack => ({ ...ack, admin: { ...admin, email: account.email } }),
    ack => ({ ...ack, admin: { ...admin, password: 'short' } }), ack => ({ ...ack, account: { ...account, role: 'ADMIN' } }),
    ...['username', 'name', 'lastname'].flatMap(key => ['ab', 'z'.repeat(21)].map(value => ack => ({ ...ack, account: { ...account, [key]: value } }))),
    ...['email', 'password'].flatMap(key => ['x'.repeat(51), 'bad\nline', '\ud800'].map(value => ack => ({ ...ack, account: { ...account, [key]: value } })))];
  for (const change of changes) { const f = fixture(change); await rejected(f.session); check(f.state.frames.length === 1); }
});
test('frontend and ACK API origins require distinct bounded canonical ephemeral IPv4 loopback without fallback', async () => {
  for (const value of [origin, 'http://localhost:43118', 'https://127.0.0.1:43118', apiOrigin + '/', apiOrigin + '/api', apiOrigin + '?x=1',
    'http://user@127.0.0.1:43118', 'http://127.0.0.1:8080', 'http://127.0.0.1:4200', 'http://127.0.0.1:1023', 'http://127.0.0.1:65536', null]) {
    const f = fixture(ack => ({ ...ack, apiOrigin: value })); await rejected(f.session);
  }
  const f = fixture(); f.options.origin = apiOrigin + '/'; await rejected(f.open); check(f.state.frames.length === 0);
});
test('capture brand empty registry and captured intrinsics are checked without getters before AUTH', async () => {
  let reads = 0;
  for (const capture of [{}, Object.create(PrivacyBrowserCapture.prototype), new Proxy(new PrivacyBrowserCapture(), {})]) {
    const f = fixture(); f.options.capture = capture; await rejected(f.open); check(f.state.frames.length === 0);
  }
  const f = fixture(); Object.defineProperty(f.capture, 'secretSummary', { get() { reads++; throw rawError(); } }); await rejected(f.open); check(reads === 0 && f.state.frames.length === 0);
  const g = fixture(); g.capture.registerSecret('email', admin.email); await rejected(g.open); check(g.state.frames.length === 0, 'NO_SECOND_REGISTRY');
});
test('capture can be claimed only once even before any value exists', async () => {
  const f = fixture(), cap = await f.open(), g = fixture(); g.options.capture = f.capture;
  await rejected(g.open); check(g.state.frames.length === 0); await prefix(cap);
});
test('four input values and kinds are oracle-bound before any registration send', async () => {
  for (let n = 0; n < 4; n++) {
    const f = fixture(), cap = await f.open(); await prefix(cap, n); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.remember.remember(n % 2 ? 'password' : 'email', 'foreign-input-value'));
    check(f.state.frames.length === before && f.capture.secretSummary().values === n, 'WRONG_INPUT_NOT_REGISTERED');
  }
  const f = fixture(), cap = await f.open(); await sticky(f, cap, () => cap.remember.remember('password', admin.password)); check(f.state.frames.length === 1);
});
test('inputsComplete requires five input ACKs and synchronous expectTokens exactly once after its ACK', async () => {
  for (let n = 0; n < 5; n++) { const f = fixture(), cap = await f.open(); await prefix(cap, n); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.broker.inputsComplete()); check(f.state.frames.length === before); }
  const f = fixture(), cap = await f.open(); await prefix(cap, 5); await rejected(async () => cap.remember.expectTokens()); check(cap.status().state === 'INVALID');
  const g = fixture(), other = await g.open(); await prefix(other, 6); await rejected(async () => other.remember.expectTokens()); check(other.status().state === 'INVALID');
  const h = fixture(), third = await h.open(); await prefix(third, 5); await third.broker.inputsComplete();
  await sticky(h, third, () => third.remember.remember('access', access)); check(h.state.frames.length === 7, 'NO_TOKEN_BEFORE_LOCAL_PHASE');
});
test('pending requires ACCESS then REFRESH actual ACKs no preissued expected JWT or extra registration', async () => {
  for (const n of [6, 7]) { const f = fixture(), cap = await f.open(); await prefix(cap, n); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.broker.pending()); check(f.state.frames.length === before); }
  const f = fixture(), cap = await f.open(); await prefix(cap, 6); await sticky(f, cap, () => cap.remember.remember('refresh', refresh));
  const g = fixture(), other = await g.open(); await prefix(other, 8); const before = g.state.frames.length;
  await sticky(g, other, () => other.remember.remember('access', access)); check(g.state.frames.length === before && g.capture.secretSummary().values === 7);
});
test('actual UI token strings need no JWT preissue and genuine frame limit admits bounded large originals', async () => {
  const f = fixture(), cap = await f.open(); await prefix(cap, 6);
  const originalAccess = 'z'.repeat(3500), originalRefresh = 'r'.repeat(3400);
  await cap.remember.remember('access', originalAccess); await cap.remember.remember('refresh', originalRefresh); await cap.broker.pending();
  const registrations = f.state.frames.filter(frame => frame.op === 'register-known');
  check(registrations[5].value === originalAccess && registrations[6].value === originalRefresh
    && registrations.every(frame => Buffer.byteLength(JSON.stringify(frame)) <= 4096) && cap.status().registrations === 7, 'REAL_STRINGS_NOT_EXPECTED_JWT_CATALOGUE');
});
test('shared assigned password remains legal with five INPUT ACK counts but capture exact-kind deduplication', async () => {
  const f = fixture((ack, frame) => !frame.op ? { ...ack, account: { ...account, password: admin.password } } : ack), cap = await f.open();
  for (const who of [cap.admin, cap.account]) { await cap.remember.remember('email', who.email); await cap.remember.remember('password', who.password); }
  await cap.remember.remember('body', adminBody);
  await cap.broker.inputsComplete(); cap.remember.expectTokens(); await cap.remember.remember('access', access); await cap.remember.remember('refresh', refresh); await cap.broker.pending();
  check(cap.status().registrations === 7 && f.capture.secretSummary().counts.password === 1 && f.capture.secretSummary().counts.email === 2
    && f.capture.secretSummary().counts.body === 1, 'ACK_COUNTS_NOT_DISTINCT_VALUE_COUNTS');
});
test('every genuine registration ACK validates actual sequence kind and all six exact counters', async () => {
  for (let target = 1; target <= 9; target++) for (const change of [ack => ({ ...ack, seq: target + 1 }), ack => ({ ...ack, kind: ack.kind === 'BODY' ? 'EMAIL' : 'BODY' }),
    ack => ({ ...ack, counts: { ...ack.counts, BODY: ack.counts.BODY + 1 } }), ack => ({ ...ack, counts: { ...ack.counts, ACCESS: '1' } }),
    ack => { const counts = { ...ack.counts }; delete counts.VERIFICATION; return { ...ack, counts }; }, ack => ({ ...ack, extra: true })]) {
    const f = fixture((ack, frame) => frame.op === 'register-known' && frame.seq === target ? change(ack) : ack), cap = await f.open();
    await rejected(() => prefix(cap)); const sent = f.state.frames.length;
    check(f.capture.secretSummary().values === target && cap.status().registrations === target - 1, 'GENUINE_ATTEMPT_RETAINED_ACK_NOT_ACCEPTED');
    await rejected(() => cap.broker.idempotent()); check(f.state.frames.length === sent && cap.status().state === 'INVALID');
  }
});
test('all nine action ACKs require exact schema seq action and no extra fields and never recover', async () => {
  for (const target of actions) for (const change of [ack => ({ ...ack, seq: 0 }), ack => ({ ...ack, ok: 'true' }),
    ack => ({ ...ack, action: 'pending-other' }), ack => ({ ...ack, extra: true }), ack => ({ ...ack, schema: 2 }), () => null]) {
    const f = fixture((ack, frame) => frame.action === target ? change(ack) : ack), cap = await f.open();
    await rejected(() => prefix(cap)); const sent = f.state.frames.length; await rejected(() => cap.broker.idempotent());
    check(f.state.frames.length === sent && cap.status().actions === actions.indexOf(target), 'ACTION_NOT_COMMITTED_WITH_BAD_ACK');
  }
});
test('old token must be assigned by mail then ACKed before cooldown and new assigned then ACKed before rejection checkpoint', async () => {
  for (const [n, hook] of [[9, 'cooldownUnchanged'], [10, 'cooldownUnchanged'], [13, 'oldTokenUnchanged'], [14, 'oldTokenUnchanged']]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, n); const sent = f.state.frames.length;
    await sticky(f, cap, () => cap.broker[hook]()); check(f.state.frames.length === sent);
  }
  for (const [n, value] of [[10, newToken], [10, 'X'.repeat(48)], [14, oldToken], [14, 'X'.repeat(48)]]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, n); const sent = f.state.frames.length;
    await sticky(f, cap, () => cap.remember.remember('verification', value)); check(f.state.frames.length === sent);
  }
});
test('mail ACKs exact recipient canonical single-token links and distinct replacement are mandatory', async () => {
  for (const target of ['mail', 'replacement-mail']) for (const change of [mail => ({ ...mail, to: admin.email }), mail => ({ ...mail, extra: true }),
    mail => ({ ...mail, url: mail.url + '&extra=1' }), mail => ({ ...mail, url: mail.url + '#fragment' }),
    mail => ({ ...mail, url: mail.url.replace(origin, apiOrigin) }), mail => ({ ...mail, url: '/verificar-email?token=' + oldToken }),
    mail => ({ ...mail, url: link('short') }), mail => ({ ...mail, url: link(oldToken) + '&token=' + newToken }),
    mail => ({ ...mail, url: link('%4f' + oldToken.slice(1)) })]) {
    const f = fixture((ack, frame) => frame.action === target ? { ...ack, mail: change(ack.mail) } : ack), cap = await f.open();
    await rejected(() => prefix(cap)); const sent = f.state.frames.length; await rejected(() => cap.broker.confirmed()); check(f.state.frames.length === sent);
  }
  const f = fixture((ack, frame) => frame.action === 'replacement-mail' ? { ...ack, mail: { to: account.email, url: link(oldToken) } } : ack), cap = await f.open();
  await rejected(() => prefix(cap)); check(cap.status().actions === 5, 'DISTINCT_REPLACEMENT_REQUIRED');
});
test('retained mail and AUTH data are frozen copies immune to later fake peer mutation', async () => {
  let authAck, mailAck; const f = fixture((ack, frame) => { if (!frame.op) authAck = ack; if (frame.action === 'mail') mailAck = ack.mail; return ack; });
  const cap = await f.open(); authAck.admin = {}; authAck.account = {}; await prefix(cap, 9); const mail = await cap.broker.mail();
  mailAck.url = link(newToken); check(Object.isFrozen(mail) && mail.url === link(oldToken) && Object.isFrozen(cap.admin) && Object.isFrozen(cap.account));
  await cap.remember.remember('verification', oldToken); for (const work of sequence(cap).slice(11)) await work();
});
test('replay skipped actions and foreign register kinds fail closed before another send', async () => {
  for (const [n, hook] of [[6, 'inputsComplete'], [9, 'pending'], [11, 'advanceResendCooldown'], [13, 'confirmed'], [15, 'confirmed'], [16, 'idempotent'], [18, 'idempotent']]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, n); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.broker[hook]()); check(f.state.frames.length === before);
  }
  for (const kind of ['body', 'BODY', 'verification', {}, new String('access')]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, 6); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.remember.remember(kind, access)); check(f.state.frames.length === before);
  }
});
test('all action hooks including Clock reject arguments rather than accepting configurable duration or SQL', async () => {
  const dispatchIndex = [5, 8, 9, 11, 12, 13, 15, 16, 17];
  for (let i = 0; i < names.length; i++) {
    const f = fixture(), cap = await f.open(); await prefix(cap, dispatchIndex[i]); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.broker[names[i]](61)); check(f.state.frames.length === before);
  }
  const f = fixture(), cap = await f.open(); await sticky(f, cap, () => cap.remember.remember('email', admin.email, 'extra')); check(f.state.frames.length === 1);
});
test('oversize escaped malformed Unicode and hostile auth tokens cannot register or emit an overlarge frame', async () => {
  let reads = 0; const hostile = { toString() { reads++; throw rawError(); } };
  for (const value of ['z'.repeat(4097), 'z'.repeat(4096), '☕'.repeat(1600), '"'.repeat(2100), '\ud800'.repeat(20), 'short', hostile, null]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, 6); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.remember.remember('access', value)); check(f.state.frames.length === before && f.capture.secretSummary().values === 5, 'REJECT_BEFORE_CAPTURE_AND_IO');
  }
  check(reads === 0, 'NO_TOKEN_COERCION');
});
test('concurrent registration and action poison the pending ACK without a queue retry or second send', async () => {
  const f = fixture(), cap = await f.open(), reached = deferred(), release = deferred();
  f.state.beforeReply = async () => { reached.resolve(); await release.promise; };
  const work = cap.remember.remember('email', admin.email), observed = rejected(() => work); await reached.promise;
  await rejected(() => cap.broker.inputsComplete()); release.resolve(); await observed;
  check(f.state.frames.length === 2 && f.capture.secretSummary().values === 1 && cap.status().registrations === 0, 'PENDING_ACK_NEVER_PROMOTED');
});
test('STOP health and CONTROL deadline gates at every send and read forbid stale postawait commit', async () => {
  for (let n = 0; n < 18; n++) for (const boundary of ['send', 'read', 'health', 'eof']) {
    const f = fixture(), cap = await f.open(); await prefix(cap, n); const before = cap.status(), reads = f.state.reads;
    if (boundary === 'send') f.state.afterSend = () => { f.state.alive = false; };
    else f.state.beforeReply = () => { if (boundary === 'eof') throw rawError(); if (boundary === 'health') f.state.healthy = false; else f.state.alive = false; };
    await rejected(() => sequence(cap)[n]()); f.state.alive = f.state.healthy = true; f.state.beforeReply = f.state.afterSend = null;
    const sent = f.state.frames.length; await rejected(() => cap.broker.idempotent());
    check(f.state.frames.length === sent && cap.status().actions === before.actions && cap.status().registrations === before.registrations
      && f.state.reads === reads + (boundary === 'send' ? 0 : 1), 'NO_STALE_ACK_OR_GATE_RENEWAL');
  }
});
test('AUTH STOP at send read and prepared claim remains sticky when callbacks later turn optimistic', async () => {
  for (const boundary of ['send', 'read']) {
    const f = fixture(); f.state[boundary === 'send' ? 'afterSend' : 'beforeReply'] = () => { f.state.alive = false; };
    await rejected(f.session); check(f.state.frames.length === 1 && f.state.reads === (boundary === 'send' ? 0 : 1));
    f.state.alive = true; await rejected(f.session);
  }
  const f = fixture(), session = await f.session(), claim = f.claim(session); claim.stop();
  await rejected(() => claim.attachCapture(f.capture)); await rejected(() => claim.attachCapture(f.capture)); check(f.capture.secretSummary().values === 0);
});
test('binding wire or original activity mutations invalidate consumed proof permanently despite optimistic claimant', async () => {
  for (const mode of ['binding', 'wire', 'active']) {
    const f = fixture(), session = await f.session(), claim = claimPrivacyAdminAuthMailSession({ session, wire: f.options.wire, binding: f.options.binding, origin, active: () => true });
    const object = mode === 'binding' ? f.options.binding : f.options.wire, key = mode === 'binding' ? 'nonce' : 'next', before = object[key];
    if (mode === 'active') f.state.alive = false; else object[key] = mode === 'binding' ? 'B'.repeat(43) : async () => ({});
    await rejected(() => claim.attachCapture(f.capture)); object[key] = before; f.state.alive = true;
    await rejected(() => claim.attachCapture(f.capture)); check(f.state.frames.length === 1 && f.capture.secretSummary().values === 0);
  }
});
test('registration intrinsics and global same-capture counters reject tampering before later wire action', async () => {
  for (const mode of ['extra-email', 'body', 'prototype']) {
    const f = fixture(), cap = await f.open(); await prefix(cap, 8); const sent = f.state.frames.length;
    const original = Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype, 'registerSecret');
    try {
      if (mode === 'prototype') Object.defineProperty(PrivacyBrowserCapture.prototype, 'registerSecret', { ...original, value() { throw rawError(); } });
      else f.capture.registerSecret(mode === 'body' ? 'body' : 'email', 'foreign-extra-capture-value');
      await sticky(f, cap, () => cap.broker.pending()); check(f.state.frames.length === sent);
    } finally { Object.defineProperty(PrivacyBrowserCapture.prototype, 'registerSecret', original); }
  }
});
test('foreign same-capture registration during send is detected before another read or action', async () => {
  const f = fixture(), cap = await f.open(), reads = f.state.reads;
  f.state.afterSend = () => { f.capture.registerSecret('email', 'foreign-extra@example.invalid'); };
  await sticky(f, cap, () => cap.remember.remember('email', admin.email));
  check(f.state.reads === reads && cap.status().registrations === 0 && f.capture.secretSummary().counts.email === 2, 'ORIGINAL_ATTEMPT_RETAINED_NO_BAD_CAPTURE_ACK');
});
test('hostile ACK nested account mail and counter descriptors never execute getters proxies or thrown error accessors', async () => {
  let reads = 0;
  for (const stage of ['auth', 'account', 'mail', 'counts', 'thrown']) {
    const f = fixture((ack, frame) => {
      const hostile = {}; Object.defineProperty(hostile, 'private', { get() { reads++; throw rawError(); }, enumerable: true });
      // Native Promise assimilation belongs to the FAKE async transport, before SUT receives its value.
      const proxy = new Proxy(hostile, { ownKeys() { reads++; throw rawError(); }, get(_, key) { if (key === 'then') return undefined; reads++; throw rawError(); } });
      if (stage === 'auth' && !frame.op) return proxy;
      if (stage === 'account' && !frame.op) return { ...ack, account: hostile };
      if (stage === 'mail' && frame.action === 'mail') return { ...ack, mail: proxy };
      if (stage === 'counts' && frame.op === 'register-known') return { ...ack, counts: hostile };
      if (stage === 'thrown' && frame.action === 'pending') throw proxy;
      return ack;
    });
    if (['auth', 'account'].includes(stage)) await rejected(f.open); else { const cap = await f.open(); await rejected(() => prefix(cap)); check(cap.status().state === 'INVALID'); }
  }
  check(reads === 0, 'NO_HOSTILE_ACCESS');
});

// Small original-reference DOM/HTTP adapter for REAL core + REAL broker + REAL Remember + REAL capture composition.
// The graph and assertions are fake backend oracles, not SQL/SMTP acceptance.
function domFixture(f, options = {}) {
  const events = new EventEmitter(), graph = { created: false, verified: false, consumed: 0, mails: 0, clock: 0, token: oldToken };
  let route = '', email = '', modal = false, dom = '', resend = 0, verifies = 0, baseline, confirmed;
  const snapshot = () => JSON.stringify({ ...graph, clock: 0 });
  const denial = (status, code, message) => ({ status, code, message, errors: {} });
  const oldMessage = 'El enlace de confirmación no es válido o ya venció', resendMessage = 'Si la cuenta puede confirmarse, recibirás un nuevo correo.';
  const response = (path, status, body) => {
    const request = { url: () => apiOrigin + path, method: () => 'POST',
      postData: () => Object.hasOwn(options, 'postData') ? options.postData : email === admin.email ? adminBody : null }; events.emit('request', request);
    events.emit('response', { url: request.url, request: () => request, status: () => status, json: async () => body });
  };
  const button = name => ({ async click() {
    if (name === 'Iniciar Sesión') {
      if (email === admin.email) { route = '/dashboard/usuarios'; response('/api/auth/login', 200, { access, refresh, role: 'ADMIN' }); }
      else response('/api/auth/login', 403, { ...denial(403, 'EMAIL_NOT_VERIFIED', 'La dirección de email todavía no fue confirmada'), ...(options.extraTokens ? { access, refresh } : {}) });
    } else if (name === 'Nuevo Usuario') { check(f.capture.secretSummary().counts.refresh === 1, 'ACTUAL_AUTH_ACKS_BEFORE_MODAL'); modal = true; }
    else if (name === 'Crear Usuario') {
      modal = false; graph.created = true; graph.mails = 1; const { password, ...fields } = account;
      response('/api/users', 201, { id: 'fake-user-id', ...fields, role: 'USER', enabled: true, createdAt: null, updatedAt: null });
    } else if (name === 'Cerrar sesión') { route = '/iniciar-sesion'; response('/api/auth/logout', 204, {}); }
    else if (name === 'Reenviar correo de confirmación') {
      resend++; if (resend === 2) { check(graph.clock === 61); graph.token = newToken; graph.mails++; }
      if (options.cooldownMutates && resend === 1) graph.mails++;
      response('/api/auth/resend-verification', options.rateLimit ? 429 : 200, { message: resendMessage });
    } else check(false, 'CLOSED_DOM_BUTTON');
  } });
  const buttonLocator = (role, settings, names) => { check(role === 'button' && settings === undefined, 'ROLE_ONLY_NO_ACCESSIBLE_NAME'); return { filter(value) {
    check(Object.keys(value).join() === 'hasText' && value.hasText instanceof RegExp && value.hasText.flags === ''
      && value.hasText.source.startsWith('^\\s*') && value.hasText.source.endsWith('\\s*$'), 'ANCHORED_LITERAL_DOM_FILTER');
    const matches = names.filter(name => value.hasText.test('\n ' + name.replaceAll(' ', ' \n ') + ' '));
    check(matches.length === 1 && !value.hasText.test('No ' + matches[0]) && !value.hasText.test(matches[0] + ' extra'), 'ONLY_SOURCE_FULL_LABEL');
    return { async click(args) { check(matches.length === 1 && args.timeout === 15000, 'SDK_STRICT_CLICK_BOUND'); await button(matches[0]).click(args); } };
  } }; };
  const locator = selector => ({ async fill(value) { check(f.capture.secretSummary().counts.email === 2 && f.capture.secretSummary().counts.body === 1 && f.state.phase === 'TOKENS', 'INPUTS_BEFORE_UI');
    if (selector.includes('email')) email = value; }, async waitFor() {}, async textContent() { return selector.includes('status') ? resendMessage : oldMessage; }, async count() { return dom === 'success' ? 1 : 0; } });
  const form = { locator, getByRole: (role, cfg) => buttonLocator(role, cfg, ['Crear Usuario']), async waitFor(cfg) { check(modal === (cfg.state === 'visible'), 'MODAL_STATE'); } };
  const page = { on: (name, fn) => events.on(name, fn), off: (name, fn) => events.off(name, fn), locator,
    getByRole(role, cfg) { return role === 'dialog' ? form : role === 'heading' ? { async waitFor() { check(dom === 'success'); }, async count() { return dom === 'success' ? 1 : 0; } } : buttonLocator(role, cfg, ['Iniciar Sesión', 'Nuevo Usuario', 'Cerrar sesión', 'Reenviar correo de confirmación']); },
    async goto(value) {
      route = new URL(value).pathname;
      if (route === '/verificar-email') {
        const token = new URL(value).searchParams.get('token'); verifies++;
        check(f.capture.secretSummary().counts.verification === 2, 'BOTH_ASSIGNED_ACKS_BEFORE_NAVIGATION');
        if (verifies === 1) { check(token === oldToken && graph.token === newToken); dom = 'error'; if (options.oldMutates) graph.verified = true;
          response('/api/auth/verify-email', 400, denial(400, 'EMAIL_VERIFICATION_FAILED', oldMessage)); }
        else { check(token === newToken); dom = 'success'; graph.verified = true; graph.consumed = 1; if (options.repeatMutates && verifies === 3) graph.consumed++;
          response('/api/auth/verify-email', 200, { message: 'Correo confirmado. Ya podés iniciar sesión.' }); }
      }
    }, async waitForURL(value) { check(value === origin + route, 'ACTUAL_FAKE_ROUTE'); },
  };
  f.state.oracle = async action => {
    if (action === 'pending') check(graph.created && !graph.verified && graph.mails === 1, 'FAKE_PENDING_ORACLE');
    else if (action === 'mail') baseline = snapshot();
    else if (action === 'cooldown-unchanged' || action === 'old-token-unchanged') check(baseline === snapshot(), 'FAKE_UNCHANGED_ORACLE');
    else if (action === 'advance-resend-cooldown') graph.clock += 61;
    else if (action === 'replacement-mail') { check(graph.mails === 2 && graph.token === newToken); baseline = snapshot(); }
    else if (action === 'confirmed') { check(graph.verified && graph.consumed === 1); confirmed = snapshot(); }
    else if (action === 'idempotent') check(confirmed === snapshot(), 'FAKE_IDEMPOTENT_ORACLE');
  };
  return { page, graph, events, run: cap => runPrivacyBrowserAdminAuthMail({ page, origin, apiOrigin: cap.apiOrigin(), admin: cap.admin, account: cap.account,
    remember: cap.remember, broker: cap.broker, active: f.options.active }) };
}
test('actual ADMIN core composes with broker genuine Remember and capture through eighteen fake peer dispatches', async () => {
  const f = fixture(), dom = domFixture(f), cap = await f.open(), result = await dom.run(cap);
  check(result.state === 'ADMIN_RESEND_SEQUENCE_OBSERVED' && result.counts.functional === 9 && result.counts.assertions === 7 && result.c3 === 'INCOMPLETE');
  check(f.state.frames.length === 19 && cap.status().actions === 9 && f.capture.secretSummary().values === 9 && f.capture.secretSummary().counts.body === 1, 'COMPOSED_REAL_COMPONENTS');
  check(dom.graph.mails === 2 && dom.graph.consumed === 1 && dom.events.listenerCount('request') + dom.events.listenerCount('response') === 0, 'FAKE_ORACLES_AND_DETACH');
});
test('composed core extra tokens from pending403 cannot expand genuine registration count or invoke mail', async () => {
  const f = fixture(), dom = domFixture(f, { extraTokens: true }), cap = await f.open();
  await assert.rejects(() => dom.run(cap), error => error.message === 'ADMIN_AUTH_MAIL_REGISTRATION' && error.cause === undefined);
  check(cap.status().state === 'INVALID' && cap.status().registrations === 7 && f.capture.secretSummary().values === 7
    && !f.state.frames.some(frame => frame.action === 'mail'), 'NO_FOREIGN_OR_ADDITIONAL_TOKEN_ACCEPTANCE');
  check(dom.events.listenerCount('request') + dom.events.listenerCount('response') === 0, 'FAILURE_DETACH');
});
test('composed cooldown old rejection and idempotence fake backend mutations reject without later action or retry', async () => {
  for (const option of ['cooldownMutates', 'oldMutates', 'repeatMutates', 'rateLimit']) {
    const f = fixture(), dom = domFixture(f, { [option]: true }), cap = await f.open();
    await assert.rejects(() => dom.run(cap), error => error.message === (option === 'rateLimit' ? 'ADMIN_AUTH_MAIL_STATUS' : 'ADMIN_AUTH_MAIL_BROKER') && error.cause === undefined);
    check(cap.status().actions < 9 && !f.capture.secretSummary().sealed && dom.events.listenerCount('request') + dom.events.listenerCount('response') === 0, 'FAIL_CLOSED_COMPOSITION');
    if (option === 'cooldownMutates' || option === 'rateLimit') check(!f.state.frames.some(frame => frame.action === 'advance-resend-cooldown'), 'NO_CLOCK_OR_RETRY_AFTER_REJECTION');
  }
});
test('functional BODY old four-input prefix cannot complete INPUTS or reach TOKENS', async () => {
  const f = fixture(), cap = await f.open(); await prefix(cap, 4); const before = f.state.frames.length;
  await sticky(f, cap, () => cap.broker.inputsComplete()); check(f.state.frames.length === before && cap.status().registrations === 4, 'OLD_FOUR_PREFIX_REJECTED');
});
test('functional BODY fifth input accepts only canonical assigned ADMIN login data before genuine registration IO', async () => {
  for (const [kind, value] of [['body', 'arbitrary-fixture-body'], ['body', JSON.stringify({ password: admin.password, email: admin.email })],
    ['body', adminBody + ' '], ['body', new String(adminBody)], ['access', access]]) {
    const f = fixture(), cap = await f.open(); await prefix(cap, 4); const before = f.state.frames.length;
    await sticky(f, cap, () => cap.remember.remember(kind, value)); check(f.state.frames.length === before && f.capture.secretSummary().counts.body === 0, 'WRONG_BODY_NEVER_REGISTERED');
  }
});
test('functional BODY rejected fifth ACK retains the genuine original in the same Map without phase or rollback', async () => {
  const f = fixture((ack, frame) => frame.op === 'register-known' && frame.seq === 5 ? { ...ack, counts: { ...ack.counts, BODY: 0 } } : ack), cap = await f.open();
  await rejected(() => prefix(cap, 5)); const before = f.state.frames.length;
  check(f.capture.secretSummary().counts.body === 1 && f.capture.secretSummary().values === 5 && cap.status().registrations === 4
    && f.capture.matchOriginal(adminBody) === 'INCOMPLETE', 'ORIGINAL_BODY_RETAINED_NOT_FAKE_NOMATCH');
  await rejected(() => cap.broker.inputsComplete()); check(f.state.frames.length === before && f.state.phase === 'INPUTS', 'NO_PHASE_WITHOUT_BODY_ACK');
});
test('functional BODY rejects a foreign same-capture value before the assigned fifth registration or any later IO', async () => {
  const f = fixture(), cap = await f.open(); await prefix(cap, 4); f.capture.registerSecret('body', 'foreign-fixture-body'); const before = f.state.frames.length;
  await sticky(f, cap, () => cap.remember.remember('body', adminBody)); check(f.state.frames.length === before && cap.status().registrations === 4, 'NO_FOREIGN_BODY_ADMISSION');
  const g = fixture(ack => ({ ...ack, body: adminBody })); await rejected(g.open); check(g.capture.secretSummary().values === 0, 'AUTH_DOES_NOT_ACCEPT_FREE_BODY_FIELD');
});
test('functional BODY is derived from exact assigned Unicode credentials with genuine JSON UTF8 registration cost', async () => {
  const assigned = { ...admin, password: 'Unicode-contraseña-☕!' };
  const f = fixture((ack, frame) => !frame.op ? { ...ack, admin: assigned } : ack), cap = await f.open();
  for (const who of [cap.admin, cap.account]) { await cap.remember.remember('email', who.email); await cap.remember.remember('password', who.password); }
  const body = JSON.stringify({ email: assigned.email, password: assigned.password });
  await cap.remember.remember('body', body); await cap.broker.inputsComplete(); cap.remember.expectTokens();
  const frame = f.state.frames.find(frame => frame.kind === 'BODY');
  check(frame.seq === 5 && frame.phase === 'INPUTS' && frame.value === body && Buffer.byteLength(JSON.stringify(frame)) < 4096
    && f.capture.secretSummary().counts.body === 1 && f.state.phase === 'TOKENS', 'ASSIGNED_UNICODE_BODY_EXACT_AND_BOUNDED');
});
test('functional BODY preregistration alone cannot make composed core nominal when original postData differs', async () => {
  const f = fixture(), dom = domFixture(f, { postData: adminBody + ' ' }), cap = await f.open();
  await assert.rejects(() => dom.run(cap), error => error.message === 'ADMIN_AUTH_MAIL_HTTP' && error.cause === undefined);
  check(f.capture.secretSummary().counts.body === 1 && f.capture.secretSummary().values === 5 && cap.status().registrations === 5
    && cap.status().actions === 1 && !f.state.frames.some(frame => frame.kind === 'ACCESS') && !dom.graph.created, 'NO_OBSERVATION_FROM_EXPECTED_BODY_ONLY');
  check(f.capture.matchOriginal(adminBody) === 'INCOMPLETE' && !f.capture.secretSummary().sealed
    && dom.events.listenerCount('request') + dom.events.listenerCount('response') === 0, 'RETAINED_BODY_NOT_C3_ACCEPTANCE');
});
