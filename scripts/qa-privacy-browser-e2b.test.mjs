import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import { PassThrough } from 'node:stream';
import { PrivacyBrowserCapture, knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { createPrivacyBrowserRemember, openPrivacyBrowserChannel } from './qa-privacy-browser-e2b-worker.mjs';
import { privateFrames } from './qa-business-browser-child.mjs';
import { createPrivacyApplicationBuild, privacyBuildWorkerMode, snapshotPrivacyBuildInputs, createPrivacyOutputObserver } from './qa-business-browser-build.mjs';
import { readFile, mkdir, writeFile, lstat, realpath, rm, link } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { root } from './qa-runtime.mjs';

// A4 section uses Node protocol/C2 fakes. A5 REAL Node TCP controls are labelled below; no Java/app/real credentials.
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

// A5 REAL Node TCP transport when QA runs this bundle; peer below simulates Java protocol, never Java/app ownership.
const packet = value => { const bytes = Buffer.from(JSON.stringify(value)), head = Buffer.alloc(4); head.writeUInt32BE(bytes.length); return Buffer.concat([head, bytes]); };
const channelRejected = async work => { let error; try { await work(); } catch (failure) { error = failure; }
  assert.ok(fixed(error, 'PRIVACY_BROWSER_CHANNEL_INVALID'), 'CHANNEL_FAILURE_NOT_FIXED'); };
async function withPeer(mode, action) {
  const peers = new Set(), closed = new Set(), joins = [], jobs = [], registered = deferred();
  const stats = { registrations: 0, terminals: 0, auth: 0, listenerClosed: false, registered: registered.promise };
  const server = net.createServer({ allowHalfOpen: true }, peer => {
    peers.add(peer); joins.push(new Promise(resolve => peer.once('close', () => { closed.add(peer); resolve(); })));
    peer.on('error', () => {}); peer.on('end', () => { if (mode !== 'no-terminal-eof' && !peer.writableEnded) peer.end(); });
    if (mode === 'reset') { peer.destroy(); return; }
    const frames = privateFrames(peer), counts = Object.fromEntries(keys.map(key => [key, 0]));
    jobs.push((async () => {
      for (;;) {
        const request = await frames.next(500);
        assert.ok(Object.keys(binding()).every(key => request[key] === binding()[key]), 'NODE_PEER_BINDING_MISMATCH');
        if (Object.keys(request).length === 5) { stats.auth++; await frames.send({ schema: 1, ok: true }); continue; }
        if (request.op === 'register-known') {
          stats.registrations++; registered.resolve(); counts[request.kind]++;
          if (mode === 'unexpected-eof') { peer.end(); return; }
          if (mode === 'no-register-ack') continue;
          if (mode === 'oversize') { peer.write(Buffer.from([0,0,16,1])); continue; }
          const ack = { schema: 1, ok: true, seq: request.seq, kind: request.kind, counts: { ...counts } };
          if (mode === 'bad-count') ack.counts[request.kind]++;
          const bytes = packet(ack);
          if (mode === 'idle-ack') stats.unsolicited = () => peer.write(bytes);
          if (mode === 'duplicate-register') peer.write(Buffer.concat([bytes, bytes]));
          else if (mode === 'trailing-partial') peer.write(Buffer.concat([bytes, Buffer.from([0,0])]));
          else if (mode === 'partial') { peer.write(bytes.subarray(0,2)); await new Promise(resolve => setImmediate(resolve)); peer.write(bytes.subarray(2)); }
          else peer.write(bytes);
          continue;
        }
        assert.ok(request.op === 'browser-closed' && Object.keys(request).length === 7, 'NODE_PEER_UNCLOSED_TERMINAL'); stats.terminals++;
        if (mode === 'no-terminal-ack') continue;
        const ack = { schema: 1, ok: true, caseId: mode === 'bad-terminal' ? 'FOREIGN' : request.caseId, closed: true };
        if (mode === 'duplicate-terminal') peer.write(Buffer.concat([packet(ack), packet(ack)])); else await frames.send(ack);
        if (mode !== 'no-terminal-eof') peer.end(); return;
      }
    })().catch(error => { if (error?.code === 'ERR_ASSERTION') stats.assertionFailed = true; peer.destroy(); }));
  });
  server.on('error', () => {});
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let channel, client, clientClosed;
  const open = (extra = {}) => channel = openPrivacyBrowserChannel({ binding: binding(), flow: 'AUTH_MAIL', port: server.address().port,
    admitPeer: async () => true, afterBrowserClosed: async () => true, observationMs: 150, ...extra }, {
    createConnection(options) { client = net.createConnection(options); clientClosed = new Promise(resolve => client.once('close', resolve)); return client; },
  });
  try { await action({ open, stats, client: () => client }); }
  finally {
    if (channel) await channel.close(); if (clientClosed) await clientClosed;
    for (const peer of peers) if (!closed.has(peer)) peer.destroy();
    await Promise.all(joins); await Promise.all(jobs);
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); stats.listenerClosed = true;
    assert.ok(closed.size === peers.size && !server.listening && !stats.assertionFailed
      && (!channel || !channel.summary().socketObserved || channel.summary().socketClosed), 'NODE_TCP_FIXTURE_CLEANUP_UNVERIFIED');
  }
}

test('A5 privateFrames snapshot exposes actual queue buffer EOF and pending read without changing legacy healthy semantics', async () => {
  const stream = new PassThrough(), frames = privateFrames(stream), initial = frames.sourceStatus();
  assert.ok(Object.isFrozen(initial) && Object.keys(initial).sort().join() === 'bufferedBytes,ended,failed,pendingRead,queuedCount,schema', 'FRAMER_SNAPSHOT_OPEN_FIELDS');
  stream.write(packet({ ok: true })); assert.ok(frames.sourceStatus().queuedCount === 1 && frames.healthy(), 'FRAMER_LEGACY_QUEUE_SEMANTICS_CHANGED');
  await frames.next(100); const waiting = frames.next(100); assert.ok(frames.sourceStatus().pendingRead, 'FRAMER_PENDING_NOT_OBSERVED');
  const bytes = packet({ ok: true }); stream.write(bytes.subarray(0,2));
  assert.ok(frames.sourceStatus().bufferedBytes === 2, 'FRAMER_PARTIAL_BUFFER_NOT_OBSERVED'); stream.write(bytes.subarray(2)); await waiting;
  await new Promise(resolve => { stream.once('end', resolve); stream.end(); });
  assert.ok(frames.sourceStatus().ended && frames.healthy(), 'FRAMER_LEGACY_EOF_SEMANTICS_CHANGED');
});

test('A5 REAL Node peer transfers six typed registrations, C2 positive or negative, terminal ACK and all original socket barriers', async () => {
  for (const positive of [false, true]) await withPeer('normal', async ({ open, stats }) => {
    const source = sourceFixture(positive); let remember;
    const owner = open({ afterBrowserClosed: async () => source.closes() === 1 && remember.status().complete });
    assert.ok(JSON.stringify(owner) === '{}' && !owner.summary().attempted, 'CHANNEL_CREATED_BEFORE_CAPABILITY'); await owner.ready;
    const wire = owner.wire(); assert.ok(Object.keys(wire).sort().join() === 'healthy,next,send', 'CHANNEL_FRAMER_STATUS_EXPOSED_TO_REMEMBER');
    await wire.send(binding()); const auth = await wire.next(5000); assert.ok(auth.schema === 1 && auth.ok === true, 'NODE_FAKE_PEER_SETUP_ACK');
    remember = createPrivacyBrowserRemember({ wire, capture: source.capture, binding: binding(), flow: 'AUTH_MAIL' });
    await all(remember); await source.close(); remember.seal();
    const first = owner.finish(), second = owner.finish(); assert.ok(first === second, 'CHANNEL_FINISH_NOT_UNIFIED'); await first;
    const s = owner.summary();
    assert.ok(s.complete && s.connected && s.writeFinished && s.peerEnded && s.socketClosed && !s.hadError && s.terminalAck
      && s.source.ended && !s.source.failed && s.source.queuedCount === 0 && s.source.bufferedBytes === 0 && !s.source.pendingRead
      && remember.status().complete && stats.registrations === 6 && stats.terminals === 1 && stats.auth === 1, 'CHANNEL_PHYSICAL_FINISH_NOT_PROVEN');
    assert.ok(source.capture.evaluate().state === (positive ? 'LEAK' : 'CLEAN') && !('authenticated' in s) && !('port' in s), 'CHANNEL_NODE_PROOF_RELABELLED_JAVA_OR_E2B');
  });
});

test('A5 REAL peer duplicate ACK partial extras EOF bad count and oversized frames fail; terminal errors or absent EOF never become complete', async () => {
  for (const mode of ['duplicate-register','trailing-partial','unexpected-eof','bad-count','oversize','idle-ack','no-terminal-ack','no-terminal-eof','bad-terminal','duplicate-terminal','reset']) {
    await withPeer(mode, async ({ open, stats, client }) => {
      const owner = open();
      if (mode === 'reset') { try { await owner.ready; } catch { /* Ready may precede the real peer reset. */ } await owner.close(); assert.ok(!owner.summary().complete, 'CHANNEL_RESET_ACCEPTED'); return; }
      await owner.ready;
      const source = sourceFixture(), remember = createPrivacyBrowserRemember({ wire: owner.wire(), capture: source.capture, binding: binding(), flow: 'AUTH_MAIL' });
      if (mode === 'idle-ack') {
        await remember.remember('email', values.email); const closed = new Promise(resolve => client().once('close', resolve)); stats.unsolicited(); await closed;
        assert.ok(owner.summary().code === 'SOURCE' && remember.status().code === 'INVALID' && stats.terminals === 0, 'CHANNEL_IDLE_ACK_NOT_REJECTED'); return;
      }
      if (['duplicate-register','trailing-partial','unexpected-eof','bad-count','oversize'].includes(mode)) {
        await rejected(() => remember.remember('email', values.email)); await owner.close();
        assert.ok(!remember.status().complete && !owner.summary().complete && stats.terminals === 0, 'CHANNEL_BAD_ACK_ACCEPTED_OR_TERMINAL_SENT');
      } else {
        await all(remember); await source.close(); remember.seal(); await channelRejected(() => owner.finish());
        assert.ok(!owner.summary().complete && stats.terminals === 1, 'CHANNEL_BAD_TERMINAL_ACCEPTED');
      }
    });
  }
});

test('A5 afterBrowserClosed false and an in-flight registration both prevent any terminal send on REAL own sockets', async () => {
  await withPeer('normal', async ({ open, stats }) => { const owner = open({ afterBrowserClosed: async () => false }); await owner.ready;
    await channelRejected(() => owner.finish()); assert.ok(stats.terminals === 0 && !owner.summary().terminalAck, 'CHANNEL_BROWSER_GATE_IGNORED'); });
  await withPeer('no-register-ack', async ({ open, stats }) => {
    const owner = open(); await owner.ready; const source = sourceFixture(), remember = createPrivacyBrowserRemember({ wire: owner.wire(), capture: source.capture, binding: binding(), flow: 'AUTH_MAIL' });
    const pending = remember.remember('email', values.email).then(() => false, error => fixed(error)); await stats.registered;
    await channelRejected(() => owner.finish()); assert.ok(await pending && stats.terminals === 0, 'CHANNEL_FINISH_DURING_TRANSACTION');
  });
});

test('A5 REAL fragmented ACKs are valid in-flight, clean expected EOF preserves sealed registration, and late errors revoke current completion', async () => {
  await withPeer('partial', async ({ open, client }) => {
    const source = sourceFixture(), owner = open({ observationMs: 500 }); await owner.ready;
    const remember = createPrivacyBrowserRemember({ wire: owner.wire(), capture: source.capture, binding: binding(), flow: 'AUTH_MAIL' });
    await all(remember); await source.close(); remember.seal(); await owner.finish();
    assert.ok(owner.summary().complete && remember.status().complete, 'CHANNEL_PARTIAL_OR_EXPECTED_EOF_INVALIDATED_SEAL');
    client().emit('error', new Error('synthetic-late-private-channel'));
    assert.ok(!owner.summary().complete && !remember.status().complete && owner.summary().hadError, 'CHANNEL_CACHED_CLEAN_AFTER_LATE_ERROR');
  });
});

function socketFake(fault) {
  const socket = new EventEmitter(); socket.writableEnded = false; socket.destroyed = false; const on = socket.on;
  let thrown = false;
  socket.on = function(event, listener) { if (!thrown && event === fault) { thrown = true; throw new Error('synthetic-observer-install'); } return on.call(this, event, listener); };
  socket.end = () => { socket.writableEnded = true; queueMicrotask(() => socket.emit('finish')); return socket; };
  socket.destroy = () => { socket.destroyed = true; queueMicrotask(() => socket.emit('close', false)); return socket; };
  socket.write = (_bytes, done) => { done?.(); return true; }; return socket;
}
const channelOptions = extra => ({ binding: binding(), flow: 'AUTH_MAIL', port: 45123, admitPeer: async () => true, afterBrowserClosed: async () => true, observationMs: 20, ...extra });

test('A5 admission reference precedes any factory; denial early cancellation and malformed config are zero-attempt, factory throw remains UNKNOWN', async () => {
  let calls = 0, gates = 0;
  const denied = openPrivacyBrowserChannel(channelOptions({ admitPeer: async () => { gates++; return false; } }), { createConnection() { calls++; return socketFake(); } });
  assert.ok(gates === 0 && calls === 0 && JSON.stringify(denied) === '{}', 'CHANNEL_GATE_BEFORE_CAPABILITY'); await channelRejected(() => denied.ready);
  assert.ok(gates === 1 && calls === 0 && !denied.summary().attempted, 'CHANNEL_NETWORK_AFTER_DENIED_GATE');
  let liveGates = 0; const socket = socketFake();
  const revoked = openPrivacyBrowserChannel(channelOptions({ admitPeer: async () => ++liveGates === 1 }), {
    createConnection() { queueMicrotask(() => socket.emit('connect')); return socket; },
  });
  await channelRejected(() => revoked.ready);
  assert.ok(liveGates === 2 && revoked.summary().connected && revoked.summary().socketClosed && !revoked.summary().complete, 'CHANNEL_GATE_NOT_RECHECKED_AFTER_CONNECT');
  const gate = deferred(), early = openPrivacyBrowserChannel(channelOptions({ admitPeer: () => gate.promise }), { createConnection() { calls++; return socketFake(); } });
  await early.close(); gate.resolve(true); await channelRejected(() => early.ready); assert.ok(calls === 0 && !early.summary().attempted, 'CHANNEL_CREATE_AFTER_CLOSE');
  const unknown = openPrivacyBrowserChannel(channelOptions(), { createConnection() { calls++; throw new Error('synthetic-private-creation'); } });
  await channelRejected(() => unknown.ready); await unknown.close();
  assert.ok(calls === 1 && unknown.summary().creationUnknown && unknown.summary().pending && !unknown.summary().socketClosed, 'CHANNEL_THROW_FABRICATED_ZERO_EFFECT');
  let accepted = false; try { openPrivacyBrowserChannel(channelOptions({ admitPeer: true })); accepted = true; } catch { /* Data is not the peer capability. */ }
  assert.ok(!accepted, 'CHANNEL_JSON_GATE_GRANTED_AUTHORITY');
});

test('A5 observer install failures retain the exact fake socket, attempt other observers and never manufacture EOF or close on timeout', async () => {
  for (const fault of ['connect','data','close']) {
    const socket = socketFake(fault); let same = false;
    const owner = openPrivacyBrowserChannel(channelOptions(), { createConnection(options) { same = options.host === '127.0.0.1' && options.allowHalfOpen === true; return socket; } });
    await channelRejected(() => owner.ready); await owner.close(); const s = owner.summary();
    assert.ok(same && s.socketObserved && s.code === 'OBSERVER' && socket.destroyed && !s.peerEnded && !s.complete
      && s.socketClosed === (fault !== 'close'), 'CHANNEL_OBSERVER_ROLLBACK_OR_FALSE_EOF');
  }
});

test('A5 close cleanup of REAL socket is independent and never substitutes terminal ACK or after-browser proof', async () => {
  await withPeer('normal', async ({ open, stats }) => {
    const owner = open(); await owner.ready; const first = owner.close(); assert.ok(first === owner.close(), 'CHANNEL_CLOSE_NOT_UNIFIED'); await first;
    assert.ok(owner.summary().socketClosed && !owner.summary().terminalAck && !owner.summary().complete && stats.terminals === 0, 'CHANNEL_EARLY_CLOSE_BECAME_FINISH');
  });
});

// A7a SDK scheduler/native objects below are explicit Node fakes. No Angular import, real spawn or build.
function applicationBuildFixture(options={}) {
  const state={verified:0,loaded:0,schedules:0,executes:0,stops:0,sdkStops:0,spawn:0,workers:0,signals:0,text:[],handles:[],threads:[]};
  const entered=deferred(),start=deferred();let iterator,observer,stopping=false;
  class Worker extends EventEmitter { constructor(){super();state.workers++;if(options.throwThread)throw new Error('synthetic-private-thread');state.threads.push(this);} }
  const cp={spawn(){state.spawn++;if(options.throwSpawn)throw new Error('synthetic-private-process');const handle=new EventEmitter();
    handle.kill=()=>{state.signals++;};if(options.errorHook){const once=handle.once;handle.once=function(event,callback){if(event==='error')throw new Error('synthetic-install');return once.call(this,event,callback);};}
    state.handles.push(handle);return handle;}};
  for(const key of ['exec','execFile','fork','spawnSync','execSync','execFileSync'])cp[key]=()=>{throw new Error('UNEXPECTED_FAKE_EFFECT');};
  const closeNative=()=>{for(const handle of state.handles)handle.emit('close',0);for(const thread of state.threads)thread.emit('exit',0);};
  const sdk={stop(){state.sdkStops++;if(options.sdkStop){return options.sdkStop({state,closeNative});}if(options.autoNative!==false)closeNative();return Promise.resolve();}};
  const directory=path.join(root,'reports','privacy-browser','20261024180000000-11111111-1111-4111-8111-111111111111','application');
  const dependencies={observationMs:options.observationMs??1000,childProcess:cp,workerThreads:{Worker},synchronize(){},
    verifyDirectory:async value=>{assert.ok(value===directory,'BUILD_DIRECTORY_REF');state.verified++;},
    diagnostic:text=>{state.text.push(text);},onFailure(){},loadedEsbuild:()=>state.loaded?(options.loaded??[sdk]):[],
    async loadSdk(lifetime,diagnostic){state.loaded++;state.lifetime=lifetime;state.diagnostic=diagnostic;
      const execute=options.execute??(async function*(){yield {success:true};});
      const wrapped=lifetime.wrapExecute(async function*(...args){state.executes++;yield* execute({state,cp,threads:dependencies.workerThreads,diagnostic},...args);});
      return {async schedule(){state.schedules++;if(options.schedule)await options.schedule();
        const run={output:{subscribe(next){observer=next;
          const enter=async()=>{iterator=wrapped({}, {logger:{error:text=>{diagnostic.failed();diagnostic.text(text);}}});entered.resolve();
            try{for(;;){const result=await iterator.next();if(result.done){observer.complete();break;}if(!stopping)observer.next(result.value);else break;}}
            catch{observer.error();}};
          if(options.queued)void start.promise.then(enter);else queueMicrotask(enter);
          return {unsubscribe(){}};}},stop(){state.stops++;stopping=true;const closing=iterator?.return();void closing?.catch(()=>{});observer.complete();
          if(options.stopThrows)throw new Error('synthetic-private-stop');return Promise.resolve();}};
        return run;}};
    }};
  const create=()=>createPrivacyApplicationBuild({directory,privacyBuild:true},dependencies);
  return {state,cp,dependencies,directory,create,entered:entered.promise,start:()=>start.resolve(),closeNative};
}

test('A7a worker is import-safe outside parentPort and discriminant invalid shape never falls back or calls SDK', async () => {
  const f=applicationBuildFixture();assert.ok(f.state.loaded===0&&f.state.spawn===0&&f.state.workers===0,'BUILD_IMPORT_EFFECT');
  assert.ok(privacyBuildWorkerMode({directory:f.directory})==='BUSINESS'&&privacyBuildWorkerMode({directory:f.directory,privacyBuild:true})==='PRIVACY','BUILD_BRANCH_DISCRIMINANT');
  for(const config of [{directory:f.directory,privacyBuild:false},{directory:f.directory,privacyBuild:true,nonce:'not-allowed'},{directory:f.directory,privacyBuild:'true'},{directory:'relative',privacyBuild:true}]){
    let rejected=false;try{createPrivacyApplicationBuild(config,f.dependencies);}catch(error){rejected=error.message==='PRIVACY_APPLICATION_BUILD_INVALID';}assert.ok(rejected,'BUILD_INVALID_FLAG_FALLBACK');
  }
  assert.ok(f.state.verified===0&&f.state.loaded===0,'BUILD_ADMISSION_AFTER_SDK');
  const source=(await readFile(new URL('./qa-business-browser-build.mjs',import.meta.url),'utf8')).replaceAll('\r\n','\n');
  const marker='async function runBusinessBuild() {\n',begin=source.indexOf(marker)+marker.length,end=source.indexOf('\n}\n\nif(parentPort)',begin);
  const body=source.slice(begin,end)+'\n';
  assert.ok(createHash('sha256').update(body).digest('hex')==='6e138ca31d9bf2d98cd14f8b976ca544fecc710d6e9793193117be043bd394ca','BUILD_BUSINESS_BODY_CHANGED');
  assert.ok(source.includes('const hold=setInterval(')&&source.indexOf('await build.settlement;')<source.indexOf('parentPort.postMessage({...state,complete,producerManifest})'),'BUILD_UNKNOWN_ENTRY_MAKES_EOF');
});

test('A7a early STOP has no SDK effects and queued handler STOP does not bootstrap a late generator', async () => {
  const early=applicationBuildFixture(),one=early.create();const close=one.close();await one.settlement;await close;
  assert.ok(one.summary().closed&&!one.summary().complete&&early.state.loaded===0&&early.state.schedules===0,'BUILD_PRECALL_STOP_EFFECT');
  const queued=applicationBuildFixture({queued:true}),two=queued.create();await two.ready;const stopped=two.close();queued.start();await two.settlement;await stopped;
  assert.ok(two.summary().closed&&!two.summary().complete&&queued.state.executes===0&&queued.state.stops===1&&queued.state.lifetime.snapshot().vitestCreated===0,'BUILD_QUEUED_STOP_LATE_BOOTSTRAP');
});

test('A7a observes all real iterator outputs, late false and original logger errors, with zero Vitest valid for build', async () => {
  for(const mode of ['success','late-false','logger']){
    const f=applicationBuildFixture({execute:async function*(_refs,_options,context){try{yield {success:true};}finally{
      if(mode==='late-false')yield {success:false};if(mode==='logger')context.logger.error(values.access);
    }}}),cap=f.create();await cap.settlement;const result=cap.summary();
    assert.ok(result.closed&&result.complete===(mode==='success')&&f.state.stops===1&&f.state.lifetime.snapshot().vitestCreated===0,'BUILD_OUTPUT_OR_VITEST_GATE');
    if(mode==='late-false')assert.ok(result.outputs===2&&!result.complete,'BUILD_LATE_FALSE_FORGIVEN');
    if(mode==='logger')assert.ok(f.state.text.includes(values.access)&&!JSON.stringify(result).includes(values.access)&&result.loggerErrors>0,'BUILD_LOGGER_ORIGINAL_DISCARDED_OR_EXPORTED');
  }
});

test('A7a esbuild stop resolution is not CP close or Worker exit; late native closure remains failed after observation timeout', async () => {
  for(const kind of ['process','thread']){
    const f=applicationBuildFixture({observationMs:5,autoNative:false,execute:async function*({cp,threads}){if(kind==='process')cp.spawn('owned',[],{});else new threads.Worker('owned');yield {success:true};}}),cap=f.create();
    await cap.ready;await f.entered;const observed=await cap.close();
    assert.ok(!observed.closed&&!observed.complete&&f.state.sdkStops===1&&f.state.signals===0,'BUILD_STOP_MESSAGE_IS_NATIVE_CLOSE');
    f.closeNative();await cap.settlement;
    assert.ok(cap.summary().closed&&!cap.summary().complete&&cap.summary().native.closed,'BUILD_TIMEOUT_ERASED_BY_LATE_CLOSE');
  }
});

test('A7a fulfilled stop and job terminal cannot replace the actual producer finally/return terminal', async () => {
  const gate=deferred(),inside=deferred();
  const f=applicationBuildFixture({observationMs:5,execute:async function*(){try{yield {success:true};}finally{inside.resolve();await gate.promise;yield {success:false};}}}),cap=f.create();
  await cap.ready;await inside.promise;const observed=await cap.close();
  try{assert.ok(!observed.closed&&!observed.iteratorClosed&&f.state.stops===1&&f.state.sdkStops===1,'BUILD_JOB_STOP_IS_PRODUCER_TERMINAL');}
  finally{gate.resolve();}await cap.settlement;
  assert.ok(cap.summary().closed&&!cap.summary().complete&&cap.summary().iteratorClosed,'BUILD_LATE_PRODUCER_CLOSE_FORGIVEN');
});

test('A7a independent loaded SDK closers run after stop failure and known errored native references can actually settle', async () => {
  let first=0,second=0;const native={};
  const loaded=[{stop(){first++;throw new Error('synthetic-first-sdk');}},{stop(){second++;native.close();}}];
  const f=applicationBuildFixture({stopThrows:true,loaded,execute:async function*({cp}){const handle=cp.spawn('owned',[],{});native.close=()=>handle.emit('close',0);yield {success:true};}}),cap=f.create();
  await cap.settlement;assert.ok(first===1&&second===1&&f.state.stops===1&&cap.summary().closed&&!cap.summary().complete,'BUILD_INDEPENDENT_CLOSERS_SKIPPED');
  const errored=applicationBuildFixture({errorHook:true,observationMs:5,execute:async function*({cp}){cp.spawn('owned',[],{});yield {success:true};}}),other=errored.create();
  await other.settlement;assert.ok(other.summary().closed&&!other.summary().complete&&other.summary().native.errors>0,'BUILD_KNOWN_OBSERVER_ERROR_RETAINED_FOREVER_OR_PASSED');
});

test('A7a no-return CP or Worker factory keeps UNKNOWN even when the shared guard marks its errored record closed', async () => {
  for(const kind of ['process','thread']){
    const f=applicationBuildFixture({observationMs:5,throwSpawn:kind==='process',throwThread:kind==='thread',execute:async function*({cp,threads}){
      if(kind==='process')cp.spawn('owned',[],{});else new threads.Worker('owned');yield {success:true};}}),cap=f.create();
    await cap.ready;const observed=await cap.close();let settled=false;void cap.settlement.then(()=>{settled=true;});await new Promise(resolve=>setImmediate(resolve));
    assert.ok(observed.native.unknown===1&&!cap.summary().closed&&!cap.summary().complete&&!settled&&f.state.signals===0,'BUILD_UNKNOWN_FACTORY_FABRICATED_CLOSE');
  }
});

test('A7a pending schedule return remains retained, attempts independent cleanup, and never gains clean status on late resolution', async () => {
  const gate=deferred(),f=applicationBuildFixture({observationMs:5,schedule:()=>gate.promise}),cap=f.create();
  // load/schedule are microtasks; this is a fake observation, not a cleanup permission or an IO clock guarantee.
  await new Promise(resolve=>setImmediate(resolve));const observed=await cap.close();
  try{assert.ok(!observed.closed&&f.state.schedules===1&&f.state.sdkStops===1,'BUILD_PENDING_SCHEDULE_LOST_PREFIX_OR_SKIPPED_SDK');}
  finally{gate.resolve();}await cap.settlement;
  assert.ok(cap.summary().closed&&!cap.summary().complete&&f.state.executes===0&&f.state.stops===1,'BUILD_LATE_SCHEDULE_CLEANED_TO_PASS');
});

// A7b1: small OWN Node-FS input fixtures and a fake dispatcher. No SDK import/Angular/native helper build.
const memoryFile=(text='generated-original',type=0)=>({origin:'memory',type,contents:Buffer.from(text),hash:'SDK_HASH_IS_NOT_PROOF'});
async function withProducerInputs(action) {
  const base=path.join(root,'reports','privacy-browser');for(const folder of [path.join(root,'reports'),base]){
    try{await mkdir(folder);}catch(error){if(error.code!=='EEXIST')throw error;}
    const stat=await lstat(folder);assert.ok(stat.isDirectory()&&!stat.isSymbolicLink(),'PRODUCER_TEST_NAMESPACE');
  }
  const runDir=path.join(base,new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID());await mkdir(runDir);const identity=await lstat(runDir);
  const directory=path.join(runDir,'application');await mkdir(directory);
  try{
    for(const name of ['src','public','node_modules'])await mkdir(path.join(directory,name));
    for(const name of ['angular.json','package.json','package-lock.json','tsconfig.json','tsconfig.app.json'])await writeFile(path.join(directory,name),'{}',{flag:'wx'});
    const asset=path.join(directory,'public','asset.txt');await writeFile(asset,'verified-copy-asset',{flag:'wx'});
    const inputs=await snapshotPrivacyBuildInputs(directory);await action({directory,asset,inputs});
  }catch(error){if(error.code==='ERR_ASSERTION')throw error;throw new Error('PRODUCER_TEST_IO_INCOMPLETE');}
  finally{const current=await lstat(runDir);assert.ok(current.dev===identity.dev&&current.ino===identity.ino&&!current.isSymbolicLink()&&await realpath(runDir)===runDir,'PRODUCER_TEST_CLEANUP_IDENTITY');
    await rm(runDir,{recursive:true,force:false});}
}
function observeProducer(directory,inputs,emit=function(files,callback){return Promise.all(files.map(file=>callback(file)));}) {
  const module={emitFilesToDisk:emit};let failures=0;
  const observer=createPrivacyOutputObserver({directory,inputs,sdkModule:module,version:'21.2.7',onFailure:()=>{failures++;}});
  return {module,observer,original:emit,failures:()=>failures};
}
function producerReject(action) {let error;try{action();}catch(failure){error=failure;}assert.ok(error?.message==='PRIVACY_APPLICATION_BUILD_INVALID'&&error.cause===undefined,'PRODUCER_REJECTION_NOT_FIXED');}

test('A7b1 captures full memory disk and Root rows before SDK callbacks, preserving exact dispatcher args this and Promise',async()=>{
  await withProducerInputs(async({directory,asset,inputs})=>{
    const memory=memoryFile(),before=createHash('sha256').update(memory.contents).digest('hex'),receiver={};let calls=0,same=false,returned;
    const files=[['index.html',memory],['asset.txt',{origin:'disk',type:0,inputPath:asset}],['media/icon.svg',memoryFile('<svg/>',1)],['prerendered-routes.json',memoryFile('{"routes":{}}',4)]];
    const callback=async entry=>{if(entry===files[0])memory.contents.fill(0x78); // Buggy FAKE writer mutation AFTER recorded producer bytes.
      const file=path.join(directory,entry[1].type===4?'dist':'dist/browser',entry[0]);await mkdir(path.dirname(file),{recursive:true});
      await writeFile(file,entry[1].origin==='memory'?entry[1].contents:await readFile(entry[1].inputPath));};
    const p=observeProducer(directory,inputs,function(actual,write){calls++;same=this===receiver&&actual===files&&write===callback&&actual[0]===files[0]&&actual[0][1]===memory;
      returned=Promise.all(actual.map(entry=>write(entry)));return returned;});
    const result=p.module.emitFilesToDisk.call(receiver,files,callback);assert.ok(result===returned&&same&&calls===1,'PRODUCER_DISPATCH_IDENTITIES_CHANGED');await result;
    await p.observer.settlement;const manifest=p.observer.manifest();
    assert.ok(manifest.schema===1&&manifest.version==='21.2.7'&&manifest.rows.length===4&&manifest.rows.some(row=>row.path==='dist/browser/index.html'&&row.sha256===before)
      &&manifest.rows.some(row=>row.path==='dist/prerendered-routes.json'&&row.type===4)&&manifest.rows.some(row=>row.path==='dist/browser/asset.txt'&&row.size===19), 'PRODUCER_ROWS_MAPPING_OR_PREHASH');
    assert.ok(!JSON.stringify(manifest).includes('verified-copy-asset')&&!JSON.stringify(manifest).includes(memory.hash)&&Buffer.byteLength(JSON.stringify(manifest))<=1048576,'PRODUCER_CONTENTS_EXPORTED');
    assert.ok(createHash('sha256').update(await readFile(path.join(directory,'dist/browser/index.html'))).digest('hex')!==before,'PRODUCER_FINGERPRINT_WAS_DERIVED_FROM_POSTWRITE_FS');
    const {fingerprint,...base}=manifest;assert.ok(fingerprint===createHash('sha256').update(JSON.stringify(base)).digest('hex'),'PRODUCER_MANIFEST_FINGERPRINT');
    p.observer.restore(()=>true);assert.ok(p.module.emitFilesToDisk===p.original&&p.observer.status().valid&&p.observer.status().restored,'PRODUCER_RESTORE_DESCRIPTOR');
  });
});

test('A7b1 exact row shapes path aliases case collisions origins types and quotas reject ALL before the first dispatch',async()=>{
  await withProducerInputs(async({directory,inputs})=>{
    let touched=false;
    const getter=Object.defineProperty(memoryFile(),'contents',{get(){touched=true;return Buffer.from('not-read');}});
    const proxy=new Proxy(memoryFile(),{getOwnPropertyDescriptor(){touched=true;throw new Error('synthetic-hook');}});
    const cases=[[],Array(2049).fill(['x',memoryFile()]),[['../outside.js',memoryFile()]], [['a\\b.js',memoryFile()]], [['C:alias',memoryFile()]],
      [['%2e%2e/a',memoryFile()]], [['x',memoryFile('bad',2)]], [['x',{...memoryFile(),origin:'other'}]], [['x',{...memoryFile(),extra:true}]],
      [['x',getter]], [['x',proxy]], [['a',memoryFile()],['A',memoryFile()]], [['browser/index.html',memoryFile('root',4)],['index.html',memoryFile()]],
      [['x',{...memoryFile(),contents:Buffer.alloc(33554433)}]], [['x',{...memoryFile(),contents:'not-bytes'}]], [['x'.repeat(1025),memoryFile()]], [['x',memoryFile(),'extra']]];
    for(const rows of cases){let calls=0;const p=observeProducer(directory,inputs,function(files,callback){calls++;return Promise.all(files.map(callback));});
      producerReject(()=>p.module.emitFilesToDisk(rows,()=>Promise.resolve()));assert.ok(calls===0&&!p.observer.status().valid,'PRODUCER_INVALID_ROW_DISPATCHED');p.observer.restore(()=>true);}
    assert.ok(!touched,'PRODUCER_INPUT_GETTER_OR_PROXY_CALLED');
    const bytes=Buffer.alloc(33554432),rows=Array.from({length:9},(_,index)=>['part'+index,{origin:'memory',type:0,contents:bytes,hash:'unused'}]);
    let calls=0;const p=observeProducer(directory,inputs,function(files,callback){calls++;return Promise.all(files.map(callback));});
    producerReject(()=>p.module.emitFilesToDisk(rows,()=>Promise.resolve()));assert.ok(calls===0,'PRODUCER_TOTAL_BYTES_MULTIPLIED');p.observer.restore(()=>true);
    const metadata=observeProducer(directory,inputs,function(files,callback){calls++;return Promise.resolve();});
    producerReject(()=>metadata.module.emitFilesToDisk(Array.from({length:2048},(_,index)=>['a'.repeat(500)+index,memoryFile('x')]),()=>Promise.resolve()));
    assert.ok(calls===0,'PRODUCER_METADATA_BUDGET_MULTIPLIED');metadata.observer.restore(()=>true);
  });
});

test('A7b1 disk evidence is preexisting genuine copy metadata with stable hash identity and nlink, not a new output path',async()=>{
  await withProducerInputs(async({directory,asset,inputs})=>{
    for(const mode of ['forged','foreign','drift','link']){
      let calls=0;
      if(mode==='forged'){producerReject(()=>createPrivacyOutputObserver({directory,inputs:{status:()=>({files:1})},sdkModule:{emitFilesToDisk:function(a,b){}},version:'21.2.7',onFailure(){}}));continue;}
      if(mode==='drift')await writeFile(asset,'mutated-copy-asset');
      if(mode==='link')await link(asset,path.join(directory,'public','linked.txt'));
      const p=observeProducer(directory,inputs,function(files,callback){calls++;return Promise.all(files.map(callback));});
      const source=mode==='foreign'?path.join(root,'frontend','package.json'):asset;
      producerReject(()=>p.module.emitFilesToDisk([['asset.txt',{origin:'disk',type:0,inputPath:source}]],()=>Promise.resolve()));
      assert.ok(calls===0&&!p.observer.status().valid,'PRODUCER_DISK_INPUT_WAS_ADOPTED');p.observer.restore(()=>true);
    }
  });
});

test('A7b1 one-shot/reentry and unreturned or pending dispatcher retain failure and never restore an unconfirmed prefix',async()=>{
  await withProducerInputs(async({directory,inputs})=>{
    const rows=[['index.html',memoryFile()]],gate=deferred();let calls=0;
    const p=observeProducer(directory,inputs,function(files,callback){calls++;return gate.promise;});
    const work=p.module.emitFilesToDisk(rows,()=>Promise.resolve());producerReject(()=>p.module.emitFilesToDisk(rows,()=>Promise.resolve()));
    producerReject(()=>p.observer.restore(()=>true));assert.ok(calls===1&&p.observer.status().pending&&!p.observer.status().restored,'PRODUCER_PENDING_RESTORED');
    gate.resolve();await work;await p.observer.settlement;p.observer.restore(()=>true);assert.ok(!p.observer.status().valid,'PRODUCER_LATE_RECOVERY_CLEANED_FAILURE');
    const missing=observeProducer(directory,inputs,function(files,callback){return undefined;});
    producerReject(()=>missing.module.emitFilesToDisk(rows,()=>Promise.resolve()));producerReject(()=>missing.observer.restore(()=>true));
    assert.ok(missing.observer.status().pending&&!missing.observer.status().restored,'PRODUCER_NO_RETURN_IS_ZERO_EFFECT'); // Fake dispatcher made no FS calls; no actual IO cleanup claim.
    let nested,originalCalls=0;nested=observeProducer(directory,inputs,function(files,callback){originalCalls++;producerReject(()=>nested.module.emitFilesToDisk(files,callback));return Promise.resolve();});
    await nested.module.emitFilesToDisk(rows,()=>Promise.resolve());await nested.observer.settlement;nested.observer.restore(()=>true);
    assert.ok(originalCalls===1&&!nested.observer.status().valid,'PRODUCER_REENTRY_REPLACED_MANIFEST');
  });
});

test('A7b1 module data descriptor version callbacks and real closure barrier are mandatory, foreign changes never overwritten',async()=>{
  await withProducerInputs(async({directory,inputs})=>{
    let touched=false;const getter=Object.defineProperty({},'emitFilesToDisk',{get(){touched=true;return function(a,b){};}});
    producerReject(()=>createPrivacyOutputObserver({directory,inputs,sdkModule:getter,version:'21.2.7',onFailure(){}}));
    producerReject(()=>createPrivacyOutputObserver({directory,inputs,sdkModule:{emitFilesToDisk:function(a,b){}},version:'21.2.8',onFailure(){}}));
    const p=observeProducer(directory,inputs),installed=p.module.emitFilesToDisk;producerReject(()=>p.observer.restore(()=>false));
    assert.ok(p.module.emitFilesToDisk===installed&&!p.observer.status().restored&&!touched,'PRODUCER_PREMATURE_RESTORE');p.observer.restore(()=>true);
    const foreign=observeProducer(directory,inputs),replacement=function(a,b){return Promise.resolve();};foreign.module.emitFilesToDisk=replacement;
    producerReject(()=>foreign.observer.restore(()=>true));assert.ok(foreign.module.emitFilesToDisk===replacement&&!foreign.observer.status().restored,'PRODUCER_FOREIGN_SLOT_OVERWRITTEN');
    const callback=observeProducer(directory,inputs);producerReject(()=>callback.module.emitFilesToDisk([['index.html',memoryFile()]],null));
    assert.ok(!callback.observer.status().dispatchSettled,'PRODUCER_INVALID_CALLBACK_DISPATCHED');callback.observer.restore(()=>true);
  });
});

test('A7b1 pre-build snapshot rejects generated/cache/env leftovers and publication remains separate from builder-only completion',async()=>{
  await withProducerInputs(async({directory,inputs})=>{
    await writeFile(path.join(directory,'stats.json'),'{}');let rejected=false;try{await snapshotPrivacyBuildInputs(directory);}catch{rejected=true;}assert.ok(rejected,'PRODUCER_SNAPSHOT_ACCEPTED_OUTPUT');
    let calls=0;const p=observeProducer(directory,inputs,function(files,callback){calls++;return Promise.resolve();});
    producerReject(()=>p.module.emitFilesToDisk([['index.html',memoryFile()]],()=>Promise.resolve()));assert.ok(calls===0,'PRODUCER_PREEMISSION_EXTRA_ALLOWED');p.observer.restore(()=>true);
    await rm(path.join(directory,'stats.json'));await mkdir(path.join(directory,'.angular'));rejected=false;
    try{await snapshotPrivacyBuildInputs(directory);}catch{rejected=true;}assert.ok(rejected,'PRODUCER_SNAPSHOT_ACCEPTED_CACHE');
  });
  const f=applicationBuildFixture(),build=f.create();await build.settlement;
  assert.ok(build.summary().complete&&build.outputManifest()===null,'PRODUCER_BUILDER_ONLY_FALSE_ARTIFACT_EVIDENCE');
});
