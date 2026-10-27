import test from 'node:test';
import assert from 'node:assert/strict';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { createPrivacyPublicAuthMailBroker } from './qa-privacy-browser-auth-mail-broker.mjs';

// FAKE wire/auth peer/Oracle only. No TCP, browser, SQL or SMTP result is asserted here.
const binding = () => ({ run: '20261024180000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222',
  operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'n'.repeat(43) });
const account = Object.freeze({ username: 'bridge-fixture', email: 'bridge@example.invalid', name: 'Prueba', lastname: 'Usuario', password: 'Bridge-password!' });
const origin = 'http://127.0.0.1:14567', token = 'v'.repeat(43);
const need = (value, label = 'BRIDGE_CONTROL_FAILED') => assert.ok(value, label);
const rejected = work => assert.rejects(work, error => error instanceof Error && error.message === 'PRIVACY_PUBLIC_BRIDGE_REJECTED' && !error.cause);
function fixture(transform = ack => ack) {
  const capture = new PrivacyBrowserCapture(), state = { alive: true, frames: [], reads: 0, last: null, beforeReply: null };
  const counts = Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(key => [key, 0]));
  const wire = {
    async send(frame) { state.last = frame; state.frames.push(frame); },
    async next(timeout) {
      need(timeout === 5000); state.reads++; const frame = state.last; let ack;
      if (!frame.op) ack = { schema: 1, ok: true, caseId: 'AUTH_MAIL', source: 'PUBLIC', account };
      else if (frame.op === 'register-known') {
        counts[frame.kind]++; ack = { schema: 1, ok: true, seq: frame.seq, kind: frame.kind, counts: { ...counts } };
      } else {
        ack = { schema: 1, ok: true, seq: frame.seq, action: frame.action };
        if (frame.action === 'mail') ack.mail = { to: account.email, url: origin + '/verificar-email?token=' + token };
      }
      if (state.beforeReply) await state.beforeReply(); return transform(ack, frame);
    },
    healthy() { return true; },
  };
  const options = { wire, capture, binding: binding(), origin, active: () => state.alive };
  return { state, options, capture, open: () => createPrivacyPublicAuthMailBroker(options) };
}
async function inputs(cap) { await cap.remember.remember('email', account.email); await cap.remember.remember('password', account.password); }
async function pending(cap) { await inputs(cap); need(await cap.broker.pending() === true); cap.remember.expectTokens(); }
async function confirmed(cap) { await pending(cap); await cap.broker.mail(); await cap.remember.remember('verification', token); need(await cap.broker.confirmed() === true); }

test('PUBLIC four actions and genuine remember registry share one private wire, separate exact sequences, no seal', async () => {
  const f = fixture(), cap = await f.open(); need(JSON.stringify(cap) === '{}' && JSON.stringify(cap.broker) === '{}' && JSON.stringify(cap.remember) === '{}');
  await confirmed(cap); need(await cap.broker.idempotent() === true);
  const actions = f.state.frames.filter(frame => frame.op === 'public-auth-mail');
  need(actions.length === 4 && actions.every((frame, index) => frame.seq === index + 1 && frame.source === 'PUBLIC'
    && frame.caseId === 'AUTH_MAIL' && Object.keys(frame).length === 10 && Buffer.byteLength(JSON.stringify(frame)) <= 4096));
  need(actions.map(frame => frame.action).join() === 'pending,mail,confirmed,idempotent');
  const registrations = f.state.frames.filter(frame => frame.op === 'register-known');
  need(registrations.map(frame => frame.seq).join() === '1,2,3' && registrations.map(frame => frame.phase).join() === 'INPUTS,INPUTS,TOKENS');
  need(registrations.every((frame, index) => frame.kind === ['EMAIL', 'PASSWORD', 'VERIFICATION'][index]
    && frame.value === [account.email, account.password, token][index]), 'PUBLIC_ASSIGNED_REGISTRATION_VALUES');
  const secrets = f.capture.secretSummary(), source = f.capture.captureSummary();
  need(secrets.code === 'OK' && secrets.state === 'OPEN' && secrets.values === 3 && !secrets.complete
    && ['email', 'password', 'verification'].every(kind => secrets.counts[kind] === 1)
    && ['body', 'access', 'refresh'].every(kind => secrets.counts[kind] === 0), 'PUBLIC_SAME_CAPTURE_REGISTRATION_COUNTS');
  need(source.state === 'NEW' && !source.sourceComplete && !secrets.sealed,
    'PUBLIC_SOURCE_UNFINISHED_AND_SECRET_KINDS_MISSING');
  need([account.email, account.password, token].every(value => f.capture.matchOriginal(value) === 'INCOMPLETE'),
    'PUBLIC_PARTIAL_CAPTURE_MATCHER_MUST_REMAIN_INCOMPLETE');
  need(!f.capture.secretSummary().sealed && cap.status().c3 === 'INCOMPLETE' && cap.status().actions === 4);
  need(!JSON.stringify(cap.status()).includes(token) && !JSON.stringify(cap.status()).includes(account.email));
});

test('auth must finish with exact strict ACK before any capability is returned', async () => {
  for (const transform of [ack => ({ ...ack, extra: true }), ack => ({ ...ack, ok: 1 }), ack => ({ ...ack, source: 'ADMIN' }),
    ack => ({ ...ack, account: { ...account, extra: 'ignored' } }), () => null]) {
    const f = fixture(transform); await rejected(f.open); need(f.state.frames.length === 1);
  }
  const f = fixture(); f.options.binding.nonce = '!'.repeat(43); await rejected(f.open); need(f.state.frames.length === 0);
});

test('strict ACK/mail To/canonical origin/seq/unknown fields fail sticky without retry', async () => {
  for (const change of [ack => ({ ...ack, seq: 1 }), ack => ({ ...ack, ok: 'true' }), ack => ({ ...ack, extra: true }),
    ack => ({ ...ack, mail: { ...ack.mail, to: 'foreign@example.invalid' } }),
    ack => ({ ...ack, mail: { ...ack.mail, url: 'http://127.0.0.1:14568/verificar-email?token=' + token } }),
    ack => ({ ...ack, mail: { ...ack.mail, url: origin + '/verificar-email?token=' + token + '&extra=1' } }),
    ack => ({ ...ack, mail: { ...ack.mail, extra: true } }), () => null]) {
    const f = fixture((ack, frame) => frame.action === 'mail' ? change(ack) : ack), cap = await f.open();
    await pending(cap); await rejected(() => cap.broker.mail()); const sent = f.state.frames.length;
    await rejected(() => cap.broker.mail()); need(f.state.frames.length === sent && cap.status().state === 'INVALID');
  }
});

test('registration phases, replay and premature confirmed cannot emit an extra action', async () => {
  for (const action of [cap => cap.broker.pending(), cap => cap.remember.remember('password', account.password),
    cap => cap.remember.remember('verification', token), cap => cap.broker.confirmed()]) {
    const f = fixture(), cap = await f.open(); await rejected(() => action(cap)); need(f.state.frames.length === 1);
  }
  const f = fixture(), cap = await f.open(); await inputs(cap); await cap.broker.pending();
  const sent = f.state.frames.length; await rejected(() => cap.broker.pending()); need(f.state.frames.length === sent);
  const g = fixture(), other = await g.open(); await pending(other); await other.broker.mail();
  const before = g.state.frames.length; await rejected(() => other.broker.confirmed()); need(g.state.frames.length === before);
});

test('STOP/deadline equivalent gate after response forbids ACK acceptance or later sends', async () => {
  const f = fixture(), cap = await f.open(); await inputs(cap);
  f.state.beforeReply = () => { f.state.alive = false; };
  await rejected(() => cap.broker.pending()); need(cap.status().actions === 0);
  const sent = f.state.frames.length; await rejected(() => cap.broker.mail()); need(f.state.frames.length === sent);
  const g = fixture(), other = await g.open(); other.stop(); await rejected(() => other.remember.remember('email', account.email)); need(g.state.frames.length === 1);
});

test('registration in flight and broker cannot collide; rejection poisons the outstanding late response', async () => {
  const f = fixture(), cap = await f.open(); let release;
  const waiting = new Promise(resolve => { release = resolve; }); f.state.beforeReply = () => waiting;
  const first = cap.remember.remember('email', account.email); const observed = rejected(() => first);
  await rejected(() => cap.broker.pending()); release(); await observed;
  need(f.state.frames.length === 2 && cap.status().state === 'INVALID');
});
