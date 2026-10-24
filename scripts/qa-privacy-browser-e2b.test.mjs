import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PrivacyBrowserCapture, knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';

// Transparent Node protocol/C2 fakes only. No Java, broker, TCP, browser, app or real credential claim.
const values = Object.freeze({ email: 'remember-user@example.invalid', password: 'Remember-fixture!+/#', body: 'Remember private body ñ',
  access: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJyZW1lbWJlciJ9.c2ludGhldGljLXNpZ25hdHVyZQ',
  refresh: '9wRn4gT_v3rC5ZsX2nL6yQK8hE1oI0pB', verification: '26c02ffe-32c6-499f-a738-31f3e86e346c' });
const keys = Object.keys(values).map(kind => kind.toUpperCase());
const binding = () => ({ run: '20261024180000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222',
  operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'n'.repeat(43) });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const fixed = (error, code = 'PRIVACY_BROWSER_REMEMBER_INVALID') => error instanceof Error && error.message === code && error.cause === undefined;
async function rejected(work) { let error; try { await work(); } catch (failure) { error = failure; } assert.ok(fixed(error), 'REMEMBER_REJECTION_NOT_FIXED'); }
function wireFixture(transform = ack => ack) {
  const state = { sends: 0, receives: 0, healthCalls: 0, healthy: true, partial: false, last: null, counts: Object.fromEntries(keys.map(key => [key, 0])) };
  const wire = {
    async send(frame) { state.sends++; state.last = frame; if (state.send) await state.send(frame); },
    async next(timeout) {
      state.receives++; assert.ok(timeout === 5000, 'REMEMBER_ACK_DEADLINE_CHANGED');
      state.counts[state.last.kind]++;
      return transform({ schema: 1, ok: true, seq: state.last.seq, kind: state.last.kind, counts: { ...state.counts } }, state);
    },
    healthy() { state.healthCalls++; if (state.healthError) throw new Error('synthetic-private-health'); return state.healthy && !state.partial; },
  };
  return { wire, state };
}
function sourceFixture(positive = false) {
  const capture = new PrivacyBrowserCapture(), context = new EventEmitter(); let closes = 0;
  context.pages = () => []; context.close = async () => { closes++; context.emit('close'); };
  const attachment = capture.attach(context);
  const text = positive ? Object.values(values).flatMap(value => knownSecretVariants(value)).join('|') : 'ordinary nonempty diagnostic';
  context.emit('console', { args: () => [], text: () => text, type: () => 'log', location: () => ({ url: 'http://127.0.0.1/ordinary', line: 0, column: 0 }) });
  return { capture, close: () => attachment.close(), closes: () => closes };
}
function session(source, fake = wireFixture(), flow = 'AUTH_MAIL') {
  return { remember: createPrivacyBrowserRemember({ wire: fake.wire, capture: source.capture, binding: binding(), flow }), fake };
}
async function all(cap) { for (const [kind, value] of Object.entries(values)) await cap.remember(kind, value); }

test('six late registrations use eleven typed fields and canonical ACKs, then genuine closed C2 permits positive LEAK or negative CLEAN', async () => {
  for (const positive of [false, true]) {
    const source = sourceFixture(positive); await source.close(); const { remember: cap, fake } = session(source);
    assert.ok(JSON.stringify(cap) === '{}' && !cap.status().complete && source.closes() === 1, 'REMEMBER_JSON_RESOURCE_AUTHORITY');
    let seq = 0;
    for (const [kind, value] of Object.entries(values)) {
      const ack = await cap.remember(kind, value); seq++;
      assert.ok(fake.state.last.value === value && fake.state.last.kind === kind.toUpperCase() && fake.state.last.seq === seq
        && fake.state.last.phase === 'INPUTS' && fake.state.last.op === 'register-known' && fake.state.last.caseId === 'AUTH_MAIL'
        && Object.keys(fake.state.last).length === 11 && Object.getPrototypeOf(fake.state.last) === null
        && Buffer.byteLength(JSON.stringify(fake.state.last)) <= 4096, 'REMEMBER_FRAME_BINDING');
      assert.ok(ack.seq === seq && ack.kind === kind.toUpperCase() && Object.keys(ack).sort().join() === 'counts,kind,ok,schema,seq'
        && !JSON.stringify(ack).includes(value) && !JSON.stringify(cap.status()).includes(value), 'REMEMBER_ACK_EXPOSED_VALUE');
    }
    assert.ok(cap.seal().complete && cap.status().seq === 6 && Object.values(cap.status().counts).every(count => count === 1), 'REMEMBER_SEAL_WITHOUT_ACKS');
    const result = source.capture.evaluate();
    assert.ok(result.state === (positive ? 'LEAK' : 'CLEAN') && result.captureSafe === !positive && fake.state.sends === 6, 'REMEMBER_RETROSPECTIVE_CAPTURE');
    for (const value of Object.values(values)) assert.ok(source.capture.matchOriginal(value) === 'MATCH', 'REMEMBER_REAL_SHAPED_REGISTRY_MISSING');
  }
});

test('fixture-controlled phases and three flow enums are local, while repeated requests count ACKs rather than C3 deduplicated patterns', async () => {
  for (const flow of ['AUTH_MAIL', 'SESSION', 'CONTACT_LIMIT']) {
    const source = sourceFixture(); await source.close(); const { remember: cap, fake } = session(source, wireFixture(), flow);
    await cap.remember('email', values.email); cap.expectTokens();
    await cap.remember('email', values.email);
    assert.ok(fake.state.last.phase === 'TOKENS' && fake.state.last.caseId === flow && cap.status().counts.EMAIL === 2
      && source.capture.secretSummary().counts.email === 1 && fake.state.sends === 2, 'REMEMBER_PHASE_OR_REQUEST_COUNT');
    await rejected(() => cap.expectTokens()); await rejected(() => cap.remember('access', values.access));
    assert.ok(!cap.status().complete && fake.state.sends === 2, 'REMEMBER_PHASE_COMMAND_NOT_STICKY');
  }
});

test('binding/config descriptors grammars nonce43 and genuine private capture brand reject before wire methods or getter hooks', () => {
  let touched = false;
  const source = sourceFixture(), fake = wireFixture(), base = { wire: fake.wire, capture: source.capture, binding: binding(), flow: 'AUTH_MAIL' };
  const getter = { ...binding() }; Object.defineProperty(getter, 'nonce', { get() { touched = true; return 'n'.repeat(43); } });
  const proxy = new Proxy(binding(), { ownKeys() { touched = true; return []; } });
  const wrong = [ { ...binding(), nonce: 'a'.repeat(32) }, { ...binding(), nonce: '!'.repeat(43) }, { ...binding(), resource: binding().resource.toUpperCase() + 'X' },
    { ...binding(), run: 'free-run' }, { ...binding(), extra: true }, getter, proxy, { ...binding(), toJSON() { touched = true; return binding(); } } ];
  const missing = binding(); delete missing.session; wrong.push(missing);
  for (const b of wrong) {
    let error; try { createPrivacyBrowserRemember({ ...base, binding: b }); } catch (failure) { error = failure; }
    assert.ok(fixed(error, 'PRIVACY_BROWSER_REMEMBER_ADMISSION'), 'REMEMBER_BINDING_ADMITTED');
  }
  for (const capture of [{}, Object.create(PrivacyBrowserCapture.prototype), new Proxy(source.capture, {})]) {
    let error; try { createPrivacyBrowserRemember({ ...base, capture }); } catch (failure) { error = failure; }
    assert.ok(fixed(error, 'PRIVACY_BROWSER_REMEMBER_ADMISSION'), 'REMEMBER_CAPTURE_FAKE_ADMITTED');
  }
  const shadowed = sourceFixture().capture; Object.defineProperty(shadowed, 'secretSummary', { get() { touched = true; return () => ({ code: 'OK' }); } });
  let error; try { createPrivacyBrowserRemember({ ...base, capture: shadowed }); } catch (failure) { error = failure; }
  assert.ok(fixed(error, 'PRIVACY_BROWSER_REMEMBER_ADMISSION') && !touched && fake.state.healthCalls === 0 && fake.state.sends === 0, 'REMEMBER_ADMISSION_HOOK_OR_WIRE_EFFECT');
});

test('genuine capture public register seal and source-summary overrides cannot replace intrinsic state or registration', async () => {
  const source = sourceFixture(true); await source.close(); let touched = false;
  for (const key of ['registerSecret','sealSecrets','captureSummary']) Object.defineProperty(source.capture, key, { get() { touched = true; return () => ({ code: 'OK', complete: true }); } });
  const { remember: cap } = session(source); await all(cap); cap.seal();
  assert.ok(!touched && cap.status().complete && source.capture.matchOriginal(values.refresh) === 'MATCH', 'REMEMBER_PUBLIC_OVERRIDE_BYPASS');
});

test('kind aliases types Unicode and exact escaped JSON frame overflow reject before local registry or wire ingestion', async () => {
  const bad = [ ['ACCESS', values.access], ['jwt', values.access], ['email', 7], ['body', 'short'], ['body', 'x'.repeat(4097)],
    ['body', 'é'.repeat(2049)], ['body', 'invalid-\ud800-value'], ['body', 'a\n'.repeat(1600)], ['body', 'x'.repeat(4096)] ];
  for (const [kind, value] of bad) {
    const source = sourceFixture(), { remember: cap, fake } = session(source);
    await rejected(() => cap.remember(kind, value));
    assert.ok(fake.state.sends === 0 && source.capture.secretSummary().values === 0 && cap.status().code === 'INVALID', 'REMEMBER_BAD_INPUT_WAS_INGESTED');
  }
  const source = sourceFixture(), { remember: cap, fake } = session(source);
  let size = 4096;
  while (Buffer.byteLength(JSON.stringify({ ...binding(), op: 'register-known', caseId: 'AUTH_MAIL', phase: 'INPUTS', seq: 1, kind: 'BODY', value: 'x'.repeat(size) })) > 4096) size--;
  await cap.remember('body', 'x'.repeat(size));
  assert.ok(Buffer.byteLength(JSON.stringify(fake.state.last)) === 4096 && cap.status().seq === 1, 'REMEMBER_EXACT_FRAME_BOUNDARY_REJECTED');
  const other = session(sourceFixture()); await rejected(() => other.remember.remember('body', 'x'.repeat(size + 1)));
});

test('ACK schema replay wrong order kind counts keys getters and proxy are exact data, not local success or callback authority', async () => {
  let touched = false;
  const transforms = [ a => ({ ...a, schema: 2 }), a => ({ ...a, ok: false }), a => ({ ...a, seq: 0 }), a => ({ ...a, seq: 2 }),
    a => ({ ...a, kind: 'refresh' }), a => ({ ...a, value: 'not-allowed' }), a => ({ ...a, counts: { ...a.counts, EMAIL: 0 } }),
    a => ({ ...a, counts: { ...a.counts, EMAIL: 257 } }), a => ({ ...a, counts: { ...a.counts, extra: 1 } }),
    a => Object.defineProperty({ ...a }, 'seq', { get() { touched = true; return 1; } }), a => new Proxy(a, { ownKeys() { touched = true; return []; } }),
    a => Object.assign(Object.create({ inherited: true }), a), a => ({ ...a, counts: { ...a.counts, EMAIL: '1' } }),
    a => ({ ...a, counts: Object.defineProperty({ ...a.counts }, 'EMAIL', { get() { touched = true; return 1; } }) }),
    () => null, a => { const copy = { ...a }; delete copy.ok; return copy; } ];
  for (const change of transforms) {
    const source = sourceFixture(), { remember: cap, fake } = session(source, wireFixture(change));
    await rejected(() => cap.remember('email', values.email)); await rejected(() => cap.remember('email', values.email));
    assert.ok(cap.status().seq === 0 && cap.status().counts.EMAIL === 0 && !cap.status().complete && fake.state.sends === 1
      && source.capture.secretSummary().counts.email === 1, 'REMEMBER_INVALID_ACK_ADVANCED_OR_REREGISTERED');
  }
  assert.ok(!touched, 'REMEMBER_ACK_GETTER_CALLED');
});

test('wire failures and EOF stay private and sticky; pending concurrency or seal cannot clear the original in-flight record', async () => {
  for (const mode of ['send','next','concurrent','seal']) {
    const source = sourceFixture(), gate = deferred(), fake = wireFixture(async a => { if (mode === 'next') throw new Error('synthetic-private-EOF'); return a; });
    fake.state.send = async () => { if (mode === 'send') throw new Error('synthetic-private-send'); if (mode === 'concurrent' || mode === 'seal') await gate.promise; };
    const { remember: cap } = session(source, fake), first = cap.remember('email', values.email);
    // Observe the rejection immediately; no unhandled derivative when the pending send later settles.
    const observed = first.then(() => false, error => fixed(error));
    if (mode === 'concurrent' || mode === 'seal') {
      try {
      assert.ok(cap.status().inFlight && !cap.status().complete, 'REMEMBER_PENDING_UNOBSERVED');
      if (mode === 'concurrent') await rejected(() => cap.remember('password', values.password)); else await rejected(() => cap.seal());
      assert.ok(cap.status().inFlight, 'REMEMBER_SECOND_CALL_RELEASED_FIRST');
      } finally { gate.resolve(); }
    }
    assert.ok(await observed && !cap.status().inFlight && cap.status().seq === 0 && !cap.status().complete, 'REMEMBER_WIRE_FAILURE_NOT_STICKY');
  }
  for (const action of ['expectTokens','seal']) {
    const source = sourceFixture(); await source.close(); const { remember: cap, fake } = session(source);
    if (action === 'seal') await all(cap); fake.state.healthError = true;
    await rejected(() => cap[action]()); assert.ok(!cap.status().complete, 'REMEMBER_SYNCHRONOUS_HEALTH_ERROR_EXPORTED');
  }
});

test('legitimate partial response while next waits is PENDING, not a premature failed health observation', async () => {
  const source = sourceFixture(), gate = deferred();
  const fake = wireFixture(async ack => { await gate.promise; fake.state.partial = false; return ack; });
  fake.state.send = async () => { fake.state.partial = true; };
  const { remember: cap } = session(source, fake), pending = cap.remember('email', values.email);
  await new Promise(resolve => setImmediate(resolve));
  try { assert.ok(cap.status().state === 'PENDING' && cap.status().code === 'OK' && !cap.status().complete, 'REMEMBER_PARTIAL_FRAME_FALSE_REJECTION'); }
  finally { gate.resolve(); }
  await pending; assert.ok(cap.status().seq === 1, 'REMEMBER_PARTIAL_FRAME_NOT_ACCEPTED_AFTER_BOUNDARY');
});

test('seal requires six acknowledged kinds and genuine C2 source closure, then late failures revoke completion without mutating registry through fake inputs', async () => {
  const early = session(sourceFixture()); await all(early.remember); await rejected(() => early.remember.seal());
  assert.ok(!early.remember.status().complete, 'REMEMBER_SEAL_BEFORE_SOURCE_CLOSE');
  const missingSource = sourceFixture(); await missingSource.close(); const missing = session(missingSource); await missing.remember.remember('email', values.email);
  await rejected(() => missing.remember.seal()); assert.ok(!missingSource.capture.secretSummary().sealed, 'REMEMBER_SEAL_MISSING_ACKS_MUTATED_REGISTRY');
  for (const late of ['register','wire','callback']) {
    const source = sourceFixture(); await source.close(); const { remember: cap, fake } = session(source); await all(cap); cap.seal();
    if (late === 'register') source.capture.registerSecret('access', 'late-private-token');
    if (late === 'wire') fake.state.healthy = false;
    if (late === 'callback') await rejected(() => cap.remember('access', values.access));
    assert.ok(!cap.status().complete && cap.status().code === 'INVALID', 'REMEMBER_CACHED_SEALED_SUCCESS');
  }
});

test('request sequence is bounded at 256 independently of C3 value deduplication, with no frame257 or replay ACK', async () => {
  const source = sourceFixture(), { remember: cap, fake } = session(source);
  for (let seq = 1; seq <= 256; seq++) await cap.remember('email', values.email);
  assert.ok(cap.status().seq === 256 && cap.status().counts.EMAIL === 256 && source.capture.secretSummary().values === 1, 'REMEMBER_REQUEST_COUNTS_DEDUPED');
  await rejected(() => cap.remember('email', values.email));
  assert.ok(fake.state.sends === 256 && !cap.status().complete, 'REMEMBER_SEQUENCE_OVERFLOW_SENT');
});
