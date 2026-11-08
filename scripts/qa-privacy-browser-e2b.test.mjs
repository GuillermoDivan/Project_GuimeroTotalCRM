import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import { PassThrough } from 'node:stream';
import { PrivacyBrowserCapture, knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { createPrivacyBrowserRemember, createPrivacyBuildInputControl, createPrivacyApplicationDiagnostic, openPrivacyBrowserChannel, openPrivacyBuildInputChannel, openPrivacyPublicChannel, openPrivacyPublicChannelWithInvalid, openPrivacyAdminChannel, openPrivacySessionChannel, createPrivacyBrowserApplication, createPrivacyBrowserSetup, createPrivacyBrowserBuildRegistration, watchPrivacySetupControl, __privacyApplicationFile, __privacyCopyApplicationFiles, __privacyApplicationTree } from './qa-privacy-browser-e2b-worker.mjs';
import { openPrivacyUserSession, claimPrivacyUserSession } from './qa-privacy-browser-session-broker.mjs';
import { privateFrames, privacyBuildEnd, projectPrivacyApplicationDiagnostic } from './qa-business-browser-child.mjs';
import { createPrivacyApplicationBuild, privacyBuildWorkerMode, snapshotPrivacyBuildInputs, createPrivacyOutputObserver } from './qa-business-browser-build.mjs';
import { readFile, mkdir, writeFile, lstat, realpath, readdir, rm, link, symlink, open, copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { root, treeDigest } from './qa-runtime.mjs';
import { createPrivacyBrowserOriginals } from './qa-privacy-browser-child.mjs';
import http from 'node:http';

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
  const stats = { registrations: 0, terminals: 0, auth: 0, listenerClosed: false, registered: registered.promise,connections:0,actionFrames:[],registrationFrames:[] };
  const server = net.createServer({ allowHalfOpen: true }, peer => {
    peers.add(peer);stats.connections++;joins.push(new Promise(resolve => peer.once('close', () => { closed.add(peer); resolve(); })));
    peer.on('error', () => {}); peer.on('end', () => {
      if(mode==='admin-held-eof'){stats.releaseEof=()=>peer.end();return;}
      if(mode==='admin-extra-eof'){peer.end(packet({schema:1,ok:true}));return;}
      if (!['no-terminal-eof','setup-no-eof','public-invalid-no-eof','admin-no-eof'].includes(mode) && !peer.writableEnded) peer.end();
    });
    if (mode === 'reset') { peer.destroy(); return; }
    const frames = privateFrames(peer), counts = Object.fromEntries(keys.map(key => [key, 0]));
    jobs.push((async () => {
      for (;;) {
        const request = await frames.next(500);
        assert.ok(Object.keys(binding()).every(key => request[key] === binding()[key]), 'NODE_PEER_BINDING_MISMATCH');
        if (Object.keys(request).length === 5) { stats.auth++;
          if(mode==='public-partial'||mode==='admin-partial-auth'){
            const bytes=packet({schema:1,ok:true});peer.write(bytes.subarray(0,2));
            stats.completeAuth=()=>peer.write(bytes.subarray(2));stats.partialAuth=true;continue;
          }
          if(mode.startsWith('setup-')){
            await frames.send({schema:1,ok:true,caseId:'AUTH_MAIL',stage:'BOOTSTRAP_ONLY',apiOrigin:'http://127.0.0.1:45124'});
            if(mode==='setup-partial')peer.write(Buffer.from([0,0]));
            return; // Explicit Node peer emulating PF01, NOT a Java fixture or E2-B.
          }
          await frames.send({ schema: 1, ok: true });
          if(['admin-no-eof','admin-held-eof','admin-extra-eof'].includes(mode))return;
          continue;
        }
        if (request.op === 'register-known') {
          stats.registrations++;stats.registrationFrames.push({seq:request.seq,kind:request.kind,phase:request.phase}); registered.resolve(); counts[request.kind]++;
          if (mode === 'unexpected-eof') { peer.end(); return; }
          if (mode === 'no-register-ack') continue;
          if (mode === 'oversize') { peer.write(Buffer.from([0,0,16,1])); continue; }
          if (mode === 'bad-utf8') { peer.write(Buffer.from([0,0,0,1,255])); continue; }
          if (mode === 'source-overflow') { peer.write(Buffer.alloc(8193)); continue; }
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
        if((mode==='public-partial'||mode.startsWith('public-invalid'))&&request.op==='public-auth-mail'){
          stats.actions=(stats.actions??0)+1;stats.actionFrames.push({seq:request.seq,action:request.action});
          const ack={schema:1,ok:true,seq:request.seq,action:request.action};
          if(mode==='public-invalid-action-partial'&&request.action==='invalid-unchanged'){
            const bytes=packet(ack);peer.write(bytes.subarray(0,2));stats.partialAction=true;stats.completeAction=()=>peer.write(bytes.subarray(2));continue;
          }
          await frames.send(ack);if(mode==='public-invalid-no-eof')return;continue;
        }
        if(mode.startsWith('admin-')&&request.op==='admin-auth-mail'){
          stats.actions=(stats.actions??0)+1;stats.actionFrames.push({seq:request.seq,action:request.action});
          const ack={schema:1,ok:true,seq:request.seq,action:request.action};
          if(mode==='admin-partial-action'){
            const bytes=packet(ack);peer.write(bytes.subarray(0,2));stats.partialAction=true;stats.completeAction=()=>peer.write(bytes.subarray(2));continue;
          }
          await frames.send(ack);continue;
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
  const open = (extra = {},factory=openPrivacyBrowserChannel) => channel = factory({ binding: binding(), flow: 'AUTH_MAIL', port: server.address().port,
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

test('PUBLIC channel alone admits partial transaction ACK before next, ten-field actions and FIN without terminal ACK',{timeout:3000},async()=>{
  await withPeer('public-partial',async({open,stats})=>{const cap=open({},openPrivacyPublicChannel);await cap.ready;const wire=cap.wire();
    await wire.send(binding());while(!stats.partialAuth)await new Promise(resolve=>setImmediate(resolve));
    assert.ok(wire.healthy(),'PUBLIC_PARTIAL_TRANSACTION_MUST_NOT_FABRICATE_SOURCE_FAILURE');
    const incoming=wire.next(5000);stats.completeAuth();await incoming;
    await wire.send({...binding(),op:'public-auth-mail',caseId:'AUTH_MAIL',source:'PUBLIC',seq:1,action:'pending'});const ack=await wire.next(5000);
    assert.ok(ack.seq===1&&ack.action==='pending'&&stats.actions===1&&stats.auth===1&&stats.terminals===0);
    await cap.endIncomplete();await cap.awaitClosed();const state=cap.summary();
    assert.ok(state.socketClosed&&state.peerEnded&&state.writeFinished&&!state.terminalAck&&!state.complete&&state.source.ended&&!state.source.failed);
  });
});

test('PUBLIC action profile rejects extra fields wrong source seq/action bounds while legacy profiles still reject PUBLIC',{timeout:3000},async()=>{
  for(const delta of [{source:'ADMIN'},{seq:0},{seq:5},{seq:2},{action:'foreign'},{extra:true}]){
    await withPeer('ordinary',async({open,stats})=>{const cap=open({},openPrivacyPublicChannel);await cap.ready;
      await channelRejected(()=>cap.wire().send({...binding(),op:'public-auth-mail',caseId:'AUTH_MAIL',source:'PUBLIC',seq:1,action:'pending',...delta}));
      assert.ok(!stats.actions&&stats.auth===0&&stats.terminals===0);});
  }
  for(const factory of [openPrivacyBrowserChannel,openPrivacyBuildInputChannel])await withPeer('ordinary',async({open,stats})=>{
    const cap=open({},factory);await cap.ready;await channelRejected(()=>cap.wire().send({...binding(),op:'public-auth-mail',caseId:'AUTH_MAIL',source:'PUBLIC',seq:1,action:'pending'}));
    assert.ok(stats.auth===0&&stats.terminals===0);});
});

test('PUBLIC never uses browser-closed finish and joins its original close without a terminal ACK',{timeout:3000},async()=>{
  await withPeer('ordinary',async({open,stats})=>{const cap=open({},openPrivacyPublicChannel);await cap.ready;
    await channelRejected(()=>cap.finish());await cap.awaitClosed();assert.ok(stats.terminals===0&&cap.summary().socketClosed&&!cap.summary().terminalAck);});
});

const publicAction=(seq,action,extra={})=>({...binding(),op:'public-auth-mail',caseId:'AUTH_MAIL',source:'PUBLIC',seq,action,...extra});
async function publicPartialObserved(cap){
  const deadline=performance.now()+1000;
  while(cap.summary().source?.bufferedBytes!==2){
    assert.ok(cap.summary().code==='OK'&&performance.now()<deadline,'PUBLIC_PARTIAL_NOT_OBSERVED_ON_ORIGINAL_FRAMER');
    await new Promise(resolve=>setImmediate(resolve));
  }
}
test('PUBLIC WithInvalid five action grammar and existing register11 permit VERIFICATION2 on genuine framed TCP, never global completion',{timeout:3000},async()=>{
  let retained;
  await withPeer('public-invalid',async({open,stats})=>{
    const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;const wire=cap.wire(),capture=new PrivacyBrowserCapture();retained={cap,stats};
    await wire.send(binding());await wire.next(5000);
    const remember=createPrivacyBrowserRemember({wire,capture,binding:binding(),flow:'AUTH_MAIL'});
    await remember.remember('email',values.email);await remember.remember('password',values.password);
    for(const [seq,action]of [[1,'pending'],[2,'mail']]){await wire.send(publicAction(seq,action));const ack=await wire.next(5000);assert.ok(ack.seq===seq&&ack.action===action);}
    remember.expectTokens();await remember.remember('verification',values.verification);await remember.remember('verification','negative-fixture-verification-value');
    for(const [seq,action]of [[3,'invalid-unchanged'],[4,'confirmed'],[5,'idempotent']]){await wire.send(publicAction(seq,action));const ack=await wire.next(5000);assert.ok(ack.seq===seq&&ack.action===action);}
    assert.ok(stats.auth===1&&stats.registrations===4&&stats.actions===5&&stats.terminals===0);
    assert.ok(stats.actionFrames.map(f=>f.action+f.seq).join()==='pending1,mail2,invalid-unchanged3,confirmed4,idempotent5');
    assert.ok(remember.status().seq===4&&remember.status().counts.VERIFICATION===2&&!remember.status().complete&&!capture.secretSummary().sealed);
    await cap.endIncomplete();await cap.awaitClosed();const state=cap.summary();
    assert.ok(state.socketClosed&&state.writeFinished&&state.peerEnded&&state.source.ended&&!state.source.failed
      &&!state.source.queuedCount&&!state.source.bufferedBytes&&!state.source.pendingRead&&!state.complete&&!state.terminalAck);
  });
  assert.ok(retained.stats.listenerClosed&&retained.cap.summary().socketClosed);
});
test('PUBLIC WithInvalid and positive profiles reject crossed action seqs and malformed exact action10 frames before peer ingestion',{timeout:3000},async()=>{
  for(const delta of [{source:'ADMIN'},{caseId:'SESSION'},{seq:0},{seq:6},{seq:3.5},{seq:'3'},{seq:2},
    {action:'confirmed'},{seq:4,action:'idempotent'},{seq:5,action:'confirmed'},{action:'invalidUnchanged'},
    {extra:true},{phase:'TOKENS'},{nonce:'f'.repeat(43)}]){
    await withPeer('public-invalid',async({open,stats})=>{const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;
      await channelRejected(()=>cap.wire().send(publicAction(3,'invalid-unchanged',delta)));await cap.awaitClosed();
      assert.ok(stats.auth===0&&!stats.actions&&stats.registrations===0&&stats.terminals===0&&!cap.summary().complete);
    });
  }
  for(const factory of [openPrivacyPublicChannel,openPrivacyBrowserChannel,openPrivacyBuildInputChannel]){
    for(const [seq,action]of [[3,'invalid-unchanged'],[5,'idempotent']])await withPeer('public-invalid',async({open,stats})=>{
      const cap=open({},factory);await cap.ready;await channelRejected(()=>cap.wire().send(publicAction(seq,action)));
      assert.ok(!stats.actions&&stats.terminals===0&&!cap.summary().complete);
    });
  }
  await withPeer('public-invalid',async({open,stats})=>{const cap=open({},openPrivacyPublicChannel);await cap.ready;const wire=cap.wire();
    for(const [index,action]of ['pending','mail','confirmed','idempotent'].entries()){
      await wire.send(publicAction(index+1,action));const ack=await wire.next(5000);assert.ok(ack.seq===index+1&&ack.action===action);
    }
    assert.equal(stats.actions,4);await cap.endIncomplete();await cap.awaitClosed();assert.ok(!cap.summary().complete&&!cap.summary().terminalAck);
  });
});
test('PUBLIC WithInvalid source factory never accepts option selectors foreign flow or invalid observation bounds before any connection',async()=>{
  let created=0;const deps={createConnection(){created++;throw new Error('UNEXPECTED_PRIVATE_CONNECTION');}};
  for(const extra of [{profile:'invalid'},{withInvalid:true},{publicProfile:true},{flow:'SESSION'},{flow:'CONTACT_LIMIT'},
    {observationMs:0},{observationMs:5001},{observationMs:'150'}]){
    assert.throws(()=>openPrivacyPublicChannelWithInvalid({...channelOptions(),...extra},deps),error=>fixed(error,'PRIVACY_BROWSER_CHANNEL_ADMISSION'));
  }
  assert.equal(created,0);
});
test('PUBLIC WithInvalid preserves full JSON4096 boundary and rejects byte4097 escaped Unicode and malformed register11',{timeout:3000},async()=>{
  await withPeer('public-invalid',async({open,stats})=>{
    const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;const wire=cap.wire();
    const base={...binding(),op:'register-known',caseId:'AUTH_MAIL',phase:'TOKENS',seq:4,kind:'VERIFICATION',value:''};
    const length=4096-Buffer.byteLength(JSON.stringify(base)),accepted={...base,value:'x'.repeat(length)};
    assert.equal(Buffer.byteLength(JSON.stringify(accepted)),4096);await wire.send(accepted);const ack=await wire.next(5000);
    assert.ok(ack.seq===4&&ack.counts.VERIFICATION===1&&stats.registrations===1);
    await channelRejected(()=>wire.send({...base,value:'x'.repeat(length+1)}));await cap.awaitClosed();assert.equal(stats.registrations,1);
  });
  for(const delta of [{value:'\\'.repeat(2000)},{value:'\ud800'.repeat(8)},{value:'short'},{kind:'UNKNOWN'},
    {phase:'UNKNOWN'},{seq:257},{seq:'4'},{extra:true}]){
    await withPeer('public-invalid',async({open,stats})=>{const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;
      await channelRejected(()=>cap.wire().send({...binding(),op:'register-known',caseId:'AUTH_MAIL',phase:'TOKENS',seq:4,kind:'VERIFICATION',value:'fixture-verification-value',...delta}));
      assert.equal(stats.registrations,0);assert.equal(stats.terminals,0);
    });
  }
});
test('PUBLIC WithInvalid retains partial AUTH and invalid action ACK before next without poisoning original framer source',{timeout:3000},async()=>{
  await withPeer('public-partial',async({open,stats})=>{const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;const wire=cap.wire();
    await wire.send(binding());while(!stats.partialAuth)await new Promise(resolve=>setImmediate(resolve));
    await publicPartialObserved(cap);
    assert.ok(wire.healthy()&&cap.summary().source.bufferedBytes===2);const incoming=wire.next(5000);stats.completeAuth();await incoming;
    await cap.endIncomplete();await cap.awaitClosed();assert.ok(cap.summary().source.ended&&!cap.summary().complete&&!cap.summary().terminalAck);
  });
  await withPeer('public-invalid-action-partial',async({open,stats})=>{const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;const wire=cap.wire();
    await wire.send(binding());await wire.next(5000);
    for(const [seq,action]of [[1,'pending'],[2,'mail']]){await wire.send(publicAction(seq,action));await wire.next(5000);}
    await wire.send(publicAction(3,'invalid-unchanged'));while(!stats.partialAction)await new Promise(resolve=>setImmediate(resolve));
    await publicPartialObserved(cap);
    assert.ok(wire.healthy()&&cap.summary().transactionPending&&cap.summary().source.bufferedBytes===2);
    const incoming=wire.next(5000);stats.completeAction();const ack=await incoming;assert.ok(ack.seq===3&&ack.action==='invalid-unchanged');
    await cap.endIncomplete();await cap.awaitClosed();assert.ok(cap.summary().source.ended&&!cap.summary().source.failed&&stats.terminals===0&&!cap.summary().complete);
  });
});
test('PUBLIC WithInvalid inherited admission gates STOP before connection and before or after IO, with exact next budget',{timeout:3000},async()=>{
  for(const phase of ['connect-before','connect-after','send-before','send-after','next-after','next-budget']){
    let gates=0;await withPeer('public-invalid',async({open,stats})=>{
      const at=phase==='connect-before'?1:phase==='connect-after'?2:phase==='send-before'?3:phase==='send-after'?4:phase==='next-after'?6:0;
      const cap=open({admitPeer:async()=>++gates!==at},openPrivacyPublicChannelWithInvalid);
      if(phase.startsWith('connect-')){await channelRejected(()=>cap.ready);await cap.awaitClosed();assert.ok(!cap.summary().complete);
        if(phase==='connect-before')assert.ok(!cap.summary().attempted&&stats.connections===0);return;}
      await cap.ready;const wire=cap.wire();
      if(phase.startsWith('send-'))await channelRejected(()=>wire.send(binding()));
      else{await wire.send(binding());await channelRejected(()=>wire.next(phase==='next-budget'?1:5000));}
      await cap.awaitClosed();assert.ok(!cap.summary().complete&&!cap.summary().terminalAck&&stats.terminals===0);
    });
  }
});
test('PUBLIC WithInvalid forbids browser-closed finish and missing peer EOF cannot fabricate global ACK or physical EOF',{timeout:3000},async()=>{
  await withPeer('public-invalid',async({open,stats})=>{const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;
    await channelRejected(()=>cap.finish());await cap.awaitClosed();assert.ok(stats.terminals===0&&cap.summary().socketClosed&&!cap.summary().terminalAck&&!cap.summary().complete);
  });
  await withPeer('public-invalid-no-eof',async({open,stats})=>{const cap=open({},openPrivacyPublicChannelWithInvalid);await cap.ready;const wire=cap.wire();
    await wire.send(binding());await wire.next(5000);await wire.send(publicAction(1,'pending'));await wire.next(5000);
    await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();const state=cap.summary();
    assert.ok(state.socketClosed&&!state.peerEnded&&!state.source.ended&&!state.complete&&!state.terminalAck&&stats.terminals===0);
  });
});

const adminChannelActions=['inputs-complete','pending','mail','cooldown-unchanged','advance-resend-cooldown','replacement-mail','old-token-unchanged','confirmed','idempotent'];
const adminChannelAction=(seq,extra={})=>({...binding(),op:'admin-auth-mail',caseId:'AUTH_MAIL',source:'ADMIN',seq,action:adminChannelActions[seq-1],...extra});
const adminChannelRegister=extra=>({...binding(),op:'register-known',caseId:'AUTH_MAIL',phase:'TOKENS',seq:1,kind:'VERIFICATION',value:'admin-channel-fixture-verification',...extra});
async function channelObserved(condition){const deadline=performance.now()+1000;while(!condition()){
  assert.ok(performance.now()<deadline,'ADMIN_CHANNEL_FINITE_OBSERVATION');await new Promise(resolve=>setImmediate(resolve));}}

// Genuine Node TCP/privateFrames/Remember below; Java/backend/browser/CONTROL ownership gates are FAKE adapters.
test('ADMIN channel seventeen dispatches use genuine Remember eight registrations nine fixed actions and no terminal PASS',{timeout:5000},async()=>{
  let retained;await withPeer('admin-normal',async({open,stats})=>{
    let joined=false,checks=0;const cap=open({afterBrowserClosed:async()=>{checks++;return joined;}},openPrivacyAdminChannel);retained={cap,stats};
    assert.ok(JSON.stringify(cap)==='{}'&&!cap.summary().attempted);await cap.ready;const wire=cap.wire(),capture=new PrivacyBrowserCapture();
    await wire.send(binding());await wire.next(5000);
    const remember=createPrivacyBrowserRemember({wire,capture,binding:binding(),flow:'AUTH_MAIL'});
    const action=async seq=>{await wire.send(adminChannelAction(seq));const ack=await wire.next(5000);assert.ok(ack.seq===seq&&ack.action===adminChannelActions[seq-1],'ADMIN_FAKE_ACTION_ACK');};
    await remember.remember('email',values.email);await remember.remember('password',values.password);
    await remember.remember('email','created-admin-channel@example.invalid');await remember.remember('password','Created-admin-channel-password!');
    await action(1);remember.expectTokens();await remember.remember('access',values.access);await remember.remember('refresh',values.refresh);
    await action(2);await action(3);await remember.remember('verification',values.verification);
    await action(4);await action(5);await action(6);await remember.remember('verification','replacement-admin-channel-verification');
    await action(7);await action(8);await action(9);
    assert.ok(stats.auth===1&&stats.registrations===8&&stats.actions===9&&stats.terminals===0,'ADMIN_ONE_AUTH_SEVENTEEN_DISPATCHES');
    assert.ok(stats.registrationFrames.map(f=>f.seq).join()==='1,2,3,4,5,6,7,8'
      &&stats.registrationFrames.map(f=>f.kind).join()==='EMAIL,PASSWORD,EMAIL,PASSWORD,ACCESS,REFRESH,VERIFICATION,VERIFICATION'
      &&stats.registrationFrames.map(f=>f.phase).join()==='INPUTS,INPUTS,INPUTS,INPUTS,TOKENS,TOKENS,TOKENS,TOKENS','ADMIN_BROKER_PREFIX_FRAME_SHAPE');
    assert.ok(stats.actionFrames.every((f,i)=>f.seq===i+1&&f.action===adminChannelActions[i])&&checks===0,'ADMIN_EXACT_ACTION_MAP');
    assert.ok(capture.secretSummary().counts.body===0&&capture.secretSummary().values===8&&!capture.secretSummary().sealed
      &&remember.status().seq===8&&!remember.status().complete,'ADMIN_NO_BODY_OR_SIX_KIND_SEAL');
    joined=true;await cap.endIncomplete();await cap.awaitClosed();const s=cap.summary();
    assert.ok(checks===1&&s.socketClosed&&s.peerEnded&&s.writeFinished&&s.source.ended&&!s.source.failed&&!s.source.queuedCount
      &&!s.source.bufferedBytes&&!s.source.pendingRead&&!s.terminalAck&&!s.complete&&s.phase==='CLOSED_INCOMPLETE','ADMIN_ORIGINAL_FIN_EOF_CLOSE_NOT_AUTHORITY');
  });assert.ok(retained.stats.listenerClosed&&retained.cap.summary().socketClosed,'ADMIN_LISTENER_AND_PEER_JOINED');
});
test('ADMIN channel exact action10 grammar rejects source op literal seq case binding and extra fields before ingestion',{timeout:5000},async()=>{
  for(const extra of [{source:'PUBLIC'},{op:'public-auth-mail'},{caseId:'SESSION'},{seq:0},{seq:10},{seq:1.5},{seq:'1'},{seq:2},
    {action:'inputsComplete'},{action:'invalid-unchanged'},{action:'foreign'},{phase:'TOKENS'},{extra:true},{nonce:'f'.repeat(43)}]){
    await withPeer('admin-normal',async({open,stats})=>{const cap=open({},openPrivacyAdminChannel);await cap.ready;
      await channelRejected(()=>cap.wire().send(adminChannelAction(1,extra)));await cap.awaitClosed();
      assert.ok(!stats.actions&&stats.auth===0&&stats.registrations===0&&stats.terminals===0&&!cap.summary().complete,'ADMIN_MALFORMED_FRAME_NO_IO');});
  }
});
test('ADMIN channel source factory is isolated from PUBLIC positive negative generic and build milestone grammars',{timeout:5000},async()=>{
  for(const factory of [openPrivacyPublicChannel,openPrivacyPublicChannelWithInvalid,openPrivacyBrowserChannel,openPrivacyBuildInputChannel])
    await withPeer('admin-normal',async({open,stats})=>{const cap=open({},factory);await cap.ready;
      await channelRejected(()=>cap.wire().send(adminChannelAction(1)));assert.ok(!stats.actions&&stats.auth===0&&stats.terminals===0,'NO_LEGACY_ADMIN_EXPANSION');});
  for(const frame of [publicAction(1,'pending'),publicAction(3,'invalid-unchanged'),{...binding(),op:'inputs-complete',caseId:'AUTH_MAIL'},
    {...binding(),op:'browser-closed',caseId:'AUTH_MAIL'}])await withPeer('admin-normal',async({open,stats})=>{
    const cap=open({},openPrivacyAdminChannel);await cap.ready;await channelRejected(()=>cap.wire().send(frame));await cap.awaitClosed();
    assert.ok(!stats.actions&&stats.terminals===0&&stats.auth===0,'NO_ADMIN_BORROWED_PROFILE');});
});
test('ADMIN channel factory rejects profile selectors foreign origins flows getters and Proxy without connection effects',async()=>{
  let effects=0,reads=0;const dependencies={createConnection(){effects++;throw new Error('ADMIN_UNEXPECTED_CONNECTION');}};
  const base=channelOptions(),getter={...base};Object.defineProperty(getter,'admitPeer',{get(){reads++;throw new Error('ADMIN_UNEXPECTED_GETTER');}});
  for(const options of [getter,Object.create(base),new Proxy(base,{ownKeys(){reads++;throw new Error('ADMIN_UNEXPECTED_PROXY');}}),
    ...[{profile:'ADMIN'},{adminProfile:true},{source:'ADMIN'},{publicProfile:true},{origin:'http://127.0.0.1:45123'},
      {flow:'SESSION'},{flow:'CONTACT_LIMIT'},{admitPeer:true},{observationMs:0},{observationMs:5001},{port:8080},{port:4200},{port:65536}].map(extra=>({...base,...extra}))])
    assert.throws(()=>openPrivacyAdminChannel(options,dependencies),error=>fixed(error,'PRIVACY_BROWSER_CHANNEL_ADMISSION'));
  assert.ok(effects===0&&reads===0,'ADMIN_CLOSED_OPTIONS_BEFORE_EFFECTS');
});
test('ADMIN channel register11 preserves six-kind seq256 grammar and exact JSON4096 limit without broadening frames',{timeout:5000},async()=>{
  await withPeer('admin-normal',async({open,stats})=>{const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();
    const base=adminChannelRegister({seq:256,value:''}),length=4096-Buffer.byteLength(JSON.stringify(base));
    await wire.send({...base,value:'x'.repeat(length)});await wire.next(5000);assert.ok(stats.registrations===1,'ADMIN_JSON4096_ACCEPTED');
    await channelRejected(()=>wire.send({...base,value:'x'.repeat(length+1)}));await cap.awaitClosed();assert.ok(stats.registrations===1,'ADMIN_JSON4097_BEFORE_INGESTION');
  });
  for(const extra of [{seq:257},{seq:'1'},{phase:'UNKNOWN'},{caseId:'SESSION'},{kind:'UNKNOWN'},{value:'short'},
    {value:'\\'.repeat(2000)},{value:'\ud800'.repeat(8)},{source:'ADMIN'},{action:'pending'},{extra:true}])await withPeer('admin-normal',async({open,stats})=>{
    const cap=open({},openPrivacyAdminChannel);await cap.ready;await channelRejected(()=>cap.wire().send(adminChannelRegister(extra)));await cap.awaitClosed();
    assert.ok(stats.registrations===0&&stats.terminals===0,'ADMIN_REGISTER_CLOSED_BEFORE_IO');});
});
test('ADMIN channel partial AUTH and action ACK prefixes stay on the original framer healthy before next',{timeout:5000},async()=>{
  for(const mode of ['admin-partial-auth','admin-partial-action'])await withPeer(mode,async({open,stats})=>{
    const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();
    await wire.send(mode==='admin-partial-auth'?binding():adminChannelAction(7));
    await channelObserved(()=>mode==='admin-partial-auth'?stats.partialAuth:stats.partialAction);await publicPartialObserved(cap);
    assert.ok(wire.healthy()&&cap.summary().source.bufferedBytes===2&&cap.summary().transactionPending,'ADMIN_PARTIAL_NOT_FALSE_SOURCE_ERROR');
    const incoming=wire.next(5000);(mode==='admin-partial-auth'?stats.completeAuth:stats.completeAction)();await incoming;
    await cap.endIncomplete();await cap.awaitClosed();assert.ok(cap.summary().source.ended&&!cap.summary().source.failed&&!cap.summary().complete,'ADMIN_PARTIAL_REAL_EOF');
  });
});
test('ADMIN channel same peer admission gates deny before and after connect send next and exact next budget',{timeout:5000},async()=>{
  for(const stage of ['connect-before','connect-after','send-before','send-after','next-before','next-after','next-budget']){
    let gates=0;const at={'connect-before':1,'connect-after':2,'send-before':3,'send-after':4,'next-before':5,'next-after':6}[stage];
    await withPeer('admin-normal',async({open,stats})=>{const cap=open({admitPeer:async()=>++gates!==at},openPrivacyAdminChannel);
      if(stage.startsWith('connect-')){await channelRejected(()=>cap.ready);await cap.awaitClosed();
        if(stage==='connect-before')assert.ok(!cap.summary().attempted&&stats.connections===0,'ADMIN_ZERO_EFFECT_DENIAL');return;}
      await cap.ready;const wire=cap.wire();
      if(stage.startsWith('send-'))await channelRejected(()=>wire.send(binding()));
      else{await wire.send(binding());await channelRejected(()=>wire.next(stage==='next-budget'?1:5000));}
      await cap.awaitClosed();assert.ok(!cap.summary().terminalAck&&!cap.summary().complete&&stats.terminals===0,'ADMIN_NO_LATE_ADMISSION');
    });
  }
  for(const at of [3,4,5])await withPeer('admin-normal',async({open,stats})=>{let gates=0;
    const cap=open({admitPeer:async()=>++gates!==at},openPrivacyAdminChannel);await cap.ready;
    await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();
    assert.ok(!cap.summary().complete&&!cap.summary().terminalAck&&stats.terminals===0,'ADMIN_END_CONTROL_GATES_BEFORE_AND_AFTER_EOF');
    if(at===5)assert.ok(cap.summary().peerEnded&&cap.summary().writeFinished&&cap.summary().socketClosed,'ADMIN_LATE_STOP_NOT_FAKE_PHYSICAL_CLOSURE');
  });
});
test('ADMIN channel optimistic delayed post IO gate cannot accept stale send or ACK after original close',{timeout:5000},async()=>{
  for(const boundary of [4,6])await withPeer('admin-normal',async({open})=>{
    let gates=0;const reached=deferred(),release=deferred();const cap=open({admitPeer:async()=>{
      if(++gates===boundary){reached.resolve();await release.promise;}return true;}},openPrivacyAdminChannel);
    await cap.ready;const wire=cap.wire();if(boundary===6)await wire.send(binding());
    const pending=boundary===4?wire.send(binding()):wire.next(5000),observed=channelRejected(()=>pending);await reached.promise;
    await cap.close();release.resolve();await observed;await cap.awaitClosed();
    assert.ok(cap.summary().socketClosed&&!cap.summary().complete&&!cap.summary().terminalAck,'ADMIN_POST_AWAIT_STATE_CURRENT');
  });
});
test('ADMIN channel generic finish is forbidden and incomplete FIN waits its retained caller closure gate',{timeout:5000},async()=>{
  await withPeer('admin-normal',async({open,stats})=>{const cap=open({},openPrivacyAdminChannel);await cap.ready;
    await channelRejected(()=>cap.finish());await cap.awaitClosed();assert.ok(stats.terminals===0&&!cap.summary().terminalAck,'ADMIN_NO_BROWSER_CLOSED_TERMINAL');});
  await withPeer('admin-normal',async({open,stats,client})=>{let checks=0;const release=deferred(),reached=deferred();
    const cap=open({afterBrowserClosed:async()=>{checks++;reached.resolve();return release.promise;}},openPrivacyAdminChannel);await cap.ready;
    let done=false;const work=cap.endIncomplete().then(()=>{done=true;});await reached.promise;
    assert.ok(!done&&!client().writableEnded&&checks===1,'ADMIN_NO_FIN_BEFORE_CALLER_JOIN');release.resolve(true);await work;await cap.awaitClosed();
    assert.ok(done&&cap.summary().peerEnded&&stats.terminals===0&&!cap.summary().complete,'ADMIN_JOIN_NOT_GLOBAL_PASS');
  });
  await withPeer('admin-normal',async({open,client})=>{const cap=open({afterBrowserClosed:async()=>false},openPrivacyAdminChannel);await cap.ready;
    await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();assert.ok(client().destroyed&&!cap.summary().terminalAck,'ADMIN_CALLER_DENIAL_CANNOT_FINISH');});
  await withPeer('admin-normal',async({open,stats})=>{const reached=deferred(),release=deferred();
    const cap=open({afterBrowserClosed:async()=>{reached.resolve();return release.promise;}},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();
    const work=cap.endIncomplete(),observed=channelRejected(()=>work);await reached.promise;
    assert.ok(cap.summary().phase==='PREPARING_INCOMPLETE','ADMIN_END_SEALS_BEFORE_FIRST_AWAIT');
    await channelRejected(()=>wire.send(binding()));release.resolve(true);await observed;await cap.awaitClosed();
    assert.ok(stats.auth===0&&stats.terminals===0&&!cap.summary().complete,'ADMIN_NO_IO_DURING_CALLER_JOIN');
  });
});
test('ADMIN channel incomplete END joins both native FINs original source EOF and close rather than write finish alone',{timeout:5000},async()=>{
  await withPeer('admin-held-eof',async({open,stats})=>{const cap=open({observationMs:1000},openPrivacyAdminChannel);await cap.ready;
    const wire=cap.wire();await wire.send(binding());await wire.next(5000);let done=false;
    const first=cap.endIncomplete();assert.ok(first===cap.endIncomplete(),'ADMIN_SINGLE_EOF_WORK');const waiting=first.then(()=>{done=true;});
    await channelObserved(()=>stats.releaseEof&&cap.summary().writeFinished);
    assert.ok(!done&&!cap.summary().peerEnded&&!cap.summary().socketClosed&&!cap.summary().source.ended,'ADMIN_WRITE_FINISH_NOT_EOF');
    stats.releaseEof();await waiting;await cap.awaitClosed();assert.ok(done&&cap.summary().peerEnded&&cap.summary().socketClosed&&cap.summary().source.ended&&!cap.summary().terminalAck);
  });
});
test('ADMIN channel pending transaction or retained partial prefix cannot be cleared by incomplete END',{timeout:5000},async()=>{
  for(const mode of ['admin-normal','admin-partial-auth'])await withPeer(mode,async({open,stats})=>{
    const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();await wire.send(binding());
    if(mode==='admin-partial-auth'){await channelObserved(()=>stats.partialAuth);await publicPartialObserved(cap);}
    await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();
    assert.ok(!cap.summary().complete&&!cap.summary().terminalAck&&stats.terminals===0,'ADMIN_PENDING_NOT_END_SUCCESS');
  });
});
test('ADMIN channel duplicate oversized and trailing partial ACK retain bounded failed original source not privacy success',{timeout:5000},async()=>{
  for(const mode of ['duplicate-register','oversize','bad-utf8','source-overflow','trailing-partial','unexpected-eof'])await withPeer(mode,async({open,stats})=>{
    const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();await wire.send(adminChannelRegister());
    try{await wire.next(5000);}catch(error){assert.ok(fixed(error,'PRIVACY_BROWSER_CHANNEL_INVALID'),'ADMIN_FRAMER_FIXED_ERROR');}
    await cap.close();await cap.awaitClosed();const s=cap.summary();
    assert.ok(s.code!=='OK'&&!s.complete&&!s.terminalAck&&s.source.queuedCount<=2&&s.source.bufferedBytes<=8192
      &&stats.registrations===1&&stats.terminals===0,'ADMIN_ORIGINAL_SOURCE_STICKY_BOUNDED');
  });
});
test('ADMIN channel missing peer EOF and unreturned socket factory preserve UNKNOWN rather than fabricate native closure',{timeout:5000},async()=>{
  await withPeer('admin-no-eof',async({open})=>{const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();
    await wire.send(binding());await wire.next(5000);await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();const s=cap.summary();
    assert.ok(s.socketClosed&&!s.peerEnded&&!s.source.ended&&!s.complete&&!s.terminalAck,'ADMIN_MISSING_FIN_NOT_EOF');});
  let effects=0;const cap=openPrivacyAdminChannel(channelOptions(),{createConnection(){effects++;throw new Error('ADMIN_FAKE_UNRETURNED_FACTORY');}});
  await channelRejected(()=>cap.ready);await cap.close();assert.ok(effects===1&&cap.summary().creationUnknown&&cap.summary().pending
    &&!cap.summary().socketClosed&&!cap.summary().peerEnded&&!cap.summary().complete,'ADMIN_UNRETURNED_STAYS_UNKNOWN');
});
test('ADMIN channel extra EOF data postclose operations extra method args and late errors never mint a terminal ACK',{timeout:5000},async()=>{
  await withPeer('admin-extra-eof',async({open})=>{const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();
    await wire.send(binding());await wire.next(5000);await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();
    assert.ok(!cap.summary().complete&&!cap.summary().terminalAck&&cap.summary().source.queuedCount===1,'ADMIN_EOF_EXTRA_NOT_CLEAN_SOURCE');});
  for(const method of ['send','next','end'])await withPeer('admin-normal',async({open,stats})=>{const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();
    if(method==='send')await channelRejected(()=>wire.send(binding(),'extra'));
    else if(method==='next'){await wire.send(binding());await channelRejected(()=>wire.next(5000,'extra'));}
    else await channelRejected(()=>cap.endIncomplete('extra'));
    await cap.awaitClosed();assert.ok(stats.terminals===0&&!cap.summary().complete,'ADMIN_EXTRA_ARGUMENTS_CLOSED');});
  await withPeer('admin-normal',async({open,client})=>{const cap=open({},openPrivacyAdminChannel);await cap.ready;const wire=cap.wire();
    await cap.endIncomplete();await cap.awaitClosed();await channelRejected(()=>wire.send(binding()));await channelRejected(()=>wire.next(5000));
    client().emit('error',new Error('ADMIN_FAKE_LATE_ERROR'));assert.ok(cap.summary().hadError&&!cap.summary().complete&&!cap.summary().terminalAck,'ADMIN_NO_REOPEN_OR_LATE_PROMOTION');});
});

// SESSION tests: genuine Node TCP/framer/Remember/capture; Java/backend/SQL/SMTP/control admission are FAKE.
const sessionChannelActions=['inputs-complete','advance-access-expiry','old-refresh-rejected-unchanged','logout-refresh-rejected-unchanged'];
const sessionChannelAction=(seq,extra={})=>({...binding(),op:'session',caseId:'SESSION',source:'USER',seq,action:sessionChannelActions[seq-1],...extra});
const sessionChannelRegister=extra=>({...binding(),op:'register-known',caseId:'SESSION',phase:'TOKENS',seq:1,kind:'VERIFICATION',value:'session-channel-original-verification',...extra});
const sessionPeerClosures=[];
async function withSessionPeer(mode,action){
  const peers=new Set(),closed=new Set(),joins=[],jobs=[];let channel,client,clientClosed;
  const stats={auth:0,registrations:0,actions:0,terminals:0,connections:0,listenerClosed:false,registrationFrames:[],actionFrames:[]};
  const server=net.createServer({allowHalfOpen:true},peer=>{
    peers.add(peer);stats.connections++;joins.push(new Promise(resolve=>peer.once('close',()=>{closed.add(peer);resolve();})));peer.on('error',()=>{});
    peer.on('end',()=>{if(mode==='held-eof'){stats.releaseEof=()=>peer.end();return;}if(mode==='no-eof')return;
      if(mode==='extra-eof'){peer.end(packet({schema:1,ok:true}));return;}if(!peer.writableEnded)peer.end();});
    const frames=privateFrames(peer),counts=Object.fromEntries(keys.map(k=>[k,0]));
    jobs.push((async()=>{for(;;){const request=await frames.next(1000);assert.ok(Object.keys(binding()).every(k=>request[k]===binding()[k]),'SESSION_PEER_BOUND_ORIGINALS');
      let ack;if(Object.keys(request).length===5){stats.auth++;ack={schema:1,ok:true,caseId:'SESSION',source:'USER',account:{email:values.email,password:values.password},invalidPassword:'Session-channel-negative-password!',verification:values.verification,apiOrigin:'http://127.0.0.1:45891'};
        if(mode==='partial-auth'){const b=packet(ack);peer.write(b.subarray(0,2));stats.partialAuth=true;stats.completeAuth=()=>peer.write(b.subarray(2));continue;}}
      else if(request.op==='register-known'){stats.registrations++;stats.registrationFrames.push({seq:request.seq,kind:request.kind,phase:request.phase});counts[request.kind]++;ack={schema:1,ok:true,seq:request.seq,kind:request.kind,counts:{...counts}};
        if(mode==='no-register-ack')continue;if(mode==='oversize'){peer.write(Buffer.from([0,0,16,1]));continue;}
        if(mode==='bad-utf8'){peer.write(Buffer.from([0,0,0,1,255]));continue;}
        if(mode==='duplicate'){const b=packet(ack);peer.write(Buffer.concat([b,b]));continue;}
        if(mode==='trailing-partial'){peer.write(Buffer.concat([packet(ack),Buffer.from([0,0])]));continue;}}
      else{assert.ok(request.op==='session'&&request.caseId==='SESSION'&&request.source==='USER','SESSION_PEER_FIXED_ACTION');stats.actions++;stats.actionFrames.push({seq:request.seq,action:request.action});ack={schema:1,ok:true,seq:request.seq,action:request.action};
        if(mode==='partial-action'){const b=packet(ack);peer.write(b.subarray(0,2));stats.partialAction=true;stats.completeAction=()=>peer.write(b.subarray(2));continue;}}
      await frames.send(ack);
    }})().catch(error=>{if(error?.code==='ERR_ASSERTION'){stats.assertionFailed=true;peer.destroy();}else if(!peer.readableEnded)peer.destroy();}));
  });
  server.on('error',()=>{});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const open=(extra={})=>channel=openPrivacySessionChannel({binding:binding(),flow:'SESSION',port:server.address().port,admitPeer:async()=>true,afterBrowserClosed:async()=>true,observationMs:150,...extra},
    {createConnection(options){client=net.createConnection(options);clientClosed=new Promise(resolve=>client.once('close',resolve));return client;}});
  try{await action({open,stats,client:()=>client});}
  finally{if(channel)await channel.close();if(clientClosed)await clientClosed;for(const peer of peers)if(!closed.has(peer))peer.destroy();await Promise.all(joins);await Promise.all(jobs);
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));stats.listenerClosed=true;
    const verified=closed.size===peers.size&&!server.listening&&!stats.assertionFailed&&(!client||client.closed===true)&&(!channel||!channel.summary().socketObserved||channel.summary().socketClosed);
    sessionPeerClosures.push({listenerClosed:!server.listening,peers:peers.size,peersClosed:closed.size,clientObserved:!!client,clientClosed:!client||client.closed===true,verified});
    assert.ok(verified,'SESSION_ORIGINAL_TCP_REFS_CLEANUP');}
}
test('SESSION channel staged AUTH then late genuine capture uses nine registrations four actions thirteen dispatches over original TCP without terminal PASS',{timeout:5000},async()=>{
  let retained;await withSessionPeer('normal',async({open,stats})=>{
    let joined=false;const cap=open({afterBrowserClosed:async()=>joined});retained={cap,stats};await cap.ready;const wire=cap.wire(),b=binding();
    const session=await openPrivacyUserSession({wire,binding:b,origin:'http://127.0.0.1:45890',active:()=>true});const claim=claimPrivacyUserSession({session,wire,binding:b,origin:'http://127.0.0.1:45890',active:()=>true});
    const source=sourceFixture();try{const broker=await claim.attachCapture(source.capture);
      await broker.remember.remember('email',broker.account.email);await broker.remember.remember('password',broker.account.password);await broker.remember.remember('password',broker.invalidPassword);
      await broker.remember.remember('body',JSON.stringify({email:broker.account.email,password:broker.invalidPassword}));await broker.broker.inputsComplete();broker.remember.expectTokens();
      await broker.remember.remember('verification',broker.verification);await broker.remember.remember('access',values.access);await broker.remember.remember('refresh',values.refresh);await broker.broker.advanceAccessExpiry();
      await broker.remember.remember('access','session-channel-access-rotated-original');await broker.remember.remember('refresh','session-channel-refresh-rotated-original');await broker.broker.oldRefreshRejectedUnchanged();await broker.broker.logoutRefreshRejectedUnchanged();
      assert.ok(stats.auth===1&&stats.registrations===9&&stats.actions===4&&stats.terminals===0&&broker.status().registrations===9,'SESSION_AUTH_SEPARATE_THIRTEEN_DISPATCHES');
      assert.ok(stats.registrationFrames.every((f,i)=>f.seq===i+1&&f.phase===(i<4?'INPUTS':'TOKENS'))&&Object.values(source.capture.secretSummary().counts).every(n=>n>0)&&!source.capture.secretSummary().sealed,'SESSION_SAME_REGISTRY_OPEN_NOT_FULL6');
      joined=true;await cap.endIncomplete();await cap.awaitClosed();const s=cap.summary();assert.ok(s.code==='CLOSED_EARLY'&&s.scope==='OWN_NODE_CHANNEL_ONLY'&&s.peerEnded&&s.writeFinished&&s.socketClosed&&s.source.ended&&!s.source.pendingRead&&!s.terminalAck&&!s.complete,'SESSION_PHYSICAL_FIN_EOF_CLOSE_ONLY');
    }finally{await source.close();}
  });assert.ok(retained.stats.listenerClosed&&retained.cap.summary().socketClosed,'SESSION_ORIGINAL_LISTENER_CLOSED');
});
test('SESSION channel source factory has exact SESSION flow and rejects selectors getters Proxy functions and foreign options before connection',async()=>{
  let effects=0,reads=0;const deps={createConnection(){effects++;throw new Error('SESSION_UNEXPECTED_CREATE');}},base=channelOptions({flow:'SESSION'}),getter={...base};
  Object.defineProperty(getter,'admitPeer',{get(){reads++;throw new Error('PRIVATE_RAW');}});const fn=new Proxy(()=>true,{apply(){reads++;return true;}});
  for(const cfg of [getter,new Proxy(base,{ownKeys(){reads++;return[];}}),Object.create(base),...[{flow:'AUTH_MAIL'},{flow:'CONTACT_LIMIT'},{profile:'SESSION'},{sessionProfile:true},{mode:'SESSION'},{maxDispatches:13},{source:'USER'},{origin:'http://127.0.0.1:45890'},{port:8080},{port:4200},{observationMs:0},{observationMs:5001},{admitPeer:fn},{afterBrowserClosed:fn}].map(e=>({...base,...e}))])
    assert.throws(()=>openPrivacySessionChannel(cfg,deps),error=>fixed(error,'PRIVACY_BROWSER_CHANNEL_ADMISSION'));
  assert.ok(effects===0&&reads===0,'SESSION_NO_ADMISSION_EFFECTS');
});
test('SESSION channel exact action10 rejects wrong source op case seq name binding aliases and fields before peer ingestion',{timeout:5000},async()=>{
  for(const delta of [{source:'ADMIN'},{source:'PUBLIC'},{op:'admin-auth-mail'},{op:'public-auth-mail'},{caseId:'AUTH_MAIL'},{seq:0},{seq:5},{seq:1.5},{seq:'1'},{seq:2},{action:'advanceAccessExpiry'},{action:'pending'},{nonce:'x'.repeat(43)},{phase:'TOKENS'},{extra:true}])
    await withSessionPeer('normal',async({open,stats})=>{const cap=open();await cap.ready;await channelRejected(()=>cap.wire().send(sessionChannelAction(1,delta)));await cap.awaitClosed();assert.ok(stats.auth===0&&stats.actions===0&&stats.registrations===0,'SESSION_BAD_ACTION_NO_INGESTION');});
});
test('SESSION actions never become admissible on ADMIN PUBLIC negative generic or build factories including generic SESSION enum',{timeout:5000},async()=>{
  for(const factory of [openPrivacyAdminChannel,openPrivacyPublicChannel,openPrivacyPublicChannelWithInvalid,openPrivacyBrowserChannel,openPrivacyBuildInputChannel])
    await withPeer('ordinary',async({open,stats})=>{const cap=open({flow:factory===openPrivacyBrowserChannel?'SESSION':'AUTH_MAIL'},factory);await cap.ready;await channelRejected(()=>cap.wire().send(sessionChannelAction(1)));assert.ok(stats.auth===0&&!stats.actions&&stats.terminals===0,'SESSION_NO_OTHER_FACTORY_EXPANSION');});
});
test('SESSION channel rejects all crossed ADMIN PUBLIC milestone and browser closed frames without borrowing their grammar',{timeout:5000},async()=>{
  for(const frame of [adminChannelAction(1),publicAction(1,'pending'),publicAction(3,'invalid-unchanged'),{...binding(),op:'inputs-complete',caseId:'AUTH_MAIL'},{...binding(),op:'browser-closed',caseId:'SESSION'}])
    await withSessionPeer('normal',async({open,stats})=>{const cap=open();await cap.ready;await channelRejected(()=>cap.wire().send(frame));assert.ok(stats.auth===0&&stats.actions===0&&stats.terminals===0,'SESSION_NOT_BORROWED_FLOW');});
});
test('SESSION register11 retains exact JSON4096 UTF8 boundary seq256 and rejects overflow escaped values malformed kinds or extra action fields',{timeout:5000},async()=>{
  await withSessionPeer('normal',async({open,stats})=>{const cap=open();await cap.ready;const wire=cap.wire(),frame=sessionChannelRegister({seq:256,value:''});const n=4096-Buffer.byteLength(JSON.stringify(frame));
    await wire.send({...frame,value:'x'.repeat(n)});await wire.next(5000);assert.ok(stats.registrations===1);await channelRejected(()=>wire.send({...frame,value:'x'.repeat(n+1)}));});
  for(const delta of [{seq:257},{phase:'UNKNOWN'},{caseId:'AUTH_MAIL'},{kind:'UNKNOWN'},{value:'short'},{value:'\\'.repeat(2000)},{value:'\ud800'.repeat(8)},{source:'USER'},{action:'inputs-complete'},{extra:true}])
    await withSessionPeer('normal',async({open,stats})=>{const cap=open();await cap.ready;await channelRejected(()=>cap.wire().send(sessionChannelRegister(delta)));assert.ok(stats.registrations===0,'SESSION_BAD_REGISTER_NO_IO');});
});
test('SESSION partial AUTH and action ACK bytes remain on original healthy framer until exact next consumes the original reply',{timeout:5000},async()=>{
  for(const mode of ['partial-auth','partial-action'])await withSessionPeer(mode,async({open,stats})=>{const cap=open();await cap.ready;const wire=cap.wire();await wire.send(mode==='partial-auth'?binding():sessionChannelAction(2));
    await channelObserved(()=>mode==='partial-auth'?stats.partialAuth:stats.partialAction);await publicPartialObserved(cap);assert.ok(wire.healthy()&&cap.summary().source.bufferedBytes===2&&cap.summary().transactionPending);
    const incoming=wire.next(5000);(mode==='partial-auth'?stats.completeAuth:stats.completeAction)();await incoming;await cap.endIncomplete();await cap.awaitClosed();assert.ok(cap.summary().source.ended&&!cap.summary().source.failed&&!cap.summary().complete);
  });
});
test('SESSION source admission before after connect send next and exact next budget revoke without retry or terminal authority',{timeout:5000},async()=>{
  for(const boundary of ['connect-before','connect-after','send-before','send-after','next-before','next-after','next-budget']){let gates=0;const at={'connect-before':1,'connect-after':2,'send-before':3,'send-after':4,'next-before':5,'next-after':6}[boundary];
    await withSessionPeer('normal',async({open,stats})=>{const cap=open({admitPeer:async()=>++gates!==at});if(boundary.startsWith('connect-')){await channelRejected(()=>cap.ready);await cap.awaitClosed();if(boundary==='connect-before')assert.ok(!cap.summary().attempted&&stats.connections===0);return;}
      await cap.ready;const wire=cap.wire();if(boundary.startsWith('send-'))await channelRejected(()=>wire.send(binding()));else{await wire.send(binding());await channelRejected(()=>wire.next(boundary==='next-budget'?1:5000));}
      await cap.awaitClosed();assert.ok(!cap.summary().complete&&!cap.summary().terminalAck&&stats.terminals===0,'SESSION_SOURCE_GATE_NO_PASS');});
  }
});
test('SESSION optimistic post IO gate cannot accept stale send or ACK after its original socket was closed',{timeout:5000},async()=>{
  for(const boundary of [4,6])await withSessionPeer('normal',async({open})=>{let gates=0;const reached=deferred(),release=deferred();const cap=open({admitPeer:async()=>{if(++gates===boundary){reached.resolve();await release.promise;}return true;}});await cap.ready;const wire=cap.wire();if(boundary===6)await wire.send(binding());
    const pending=boundary===4?wire.send(binding()):wire.next(5000),observed=channelRejected(()=>pending);await reached.promise;await cap.close();release.resolve();await observed;await cap.awaitClosed();assert.ok(cap.summary().socketClosed&&!cap.summary().complete);
  });
});
test('SESSION incomplete FIN waits original caller closure and generic browser closed finish is forbidden',{timeout:5000},async()=>{
  await withSessionPeer('normal',async({open,stats})=>{const cap=open();await cap.ready;await channelRejected(()=>cap.finish());await cap.awaitClosed();assert.ok(stats.terminals===0&&!cap.summary().terminalAck);});
  await withSessionPeer('normal',async({open,client})=>{const reached=deferred(),release=deferred();let done=false;const cap=open({afterBrowserClosed:async()=>{reached.resolve();return release.promise;}});await cap.ready;
    const work=cap.endIncomplete().then(()=>{done=true;});await reached.promise;assert.ok(!done&&!client().writableEnded,'SESSION_NO_FIN_BEFORE_REAL_CALLER_JOIN');release.resolve(true);await work;await cap.awaitClosed();assert.ok(done&&cap.summary().peerEnded);
  });
});
test('SESSION endIncomplete single work needs both original FINs source EOF and native close not write finish alone',{timeout:5000},async()=>{
  await withSessionPeer('held-eof',async({open,stats})=>{const cap=open({observationMs:1000});await cap.ready;let done=false;const work=cap.endIncomplete();assert.ok(work===cap.endIncomplete());const observed=work.then(()=>{done=true;});
    await channelObserved(()=>stats.releaseEof&&cap.summary().writeFinished);assert.ok(!done&&!cap.summary().peerEnded&&!cap.summary().source.ended&&!cap.summary().socketClosed);stats.releaseEof();await observed;await cap.awaitClosed();assert.ok(done&&cap.summary().source.ended&&cap.summary().socketClosed&&!cap.summary().terminalAck&&!cap.summary().complete);
  });
});
test('SESSION pending transaction partial ACK duplicate oversized bad UTF8 and trailing prefix cannot be cleared into complete EOF',{timeout:5000},async()=>{
  await withSessionPeer('partial-auth',async({open,stats})=>{const cap=open();await cap.ready;await cap.wire().send(binding());await channelObserved(()=>stats.partialAuth);await publicPartialObserved(cap);await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();assert.ok(!cap.summary().terminalAck&&!cap.summary().complete);});
  for(const mode of ['duplicate','oversize','bad-utf8','trailing-partial'])await withSessionPeer(mode,async({open,stats})=>{const cap=open();await cap.ready;const wire=cap.wire();await wire.send(sessionChannelRegister());try{await wire.next(5000);}catch(error){assert.ok(fixed(error,'PRIVACY_BROWSER_CHANNEL_INVALID'));}
    await cap.close();await cap.awaitClosed();assert.ok(stats.registrations===1&&cap.summary().code!=='OK'&&!cap.summary().complete&&!cap.summary().terminalAck&&cap.summary().source.bufferedBytes<=8192);
  });
});
test('SESSION missing peer EOF or extra EOF data never fabricate clean source complete or terminal ACK',{timeout:5000},async()=>{
  for(const mode of ['no-eof','extra-eof'])await withSessionPeer(mode,async({open})=>{const cap=open({observationMs:75});await cap.ready;await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();const s=cap.summary();assert.ok(s.socketClosed&&!s.complete&&!s.terminalAck&&(mode==='no-eof'?!s.peerEnded:s.source.queuedCount===1));});
});
test('SESSION unreturned creator stays UNKNOWN and extra method args postclose or late errors never acquire closure authority',{timeout:5000},async()=>{
  let calls=0;const unknown=openPrivacySessionChannel(channelOptions({flow:'SESSION'}),{createConnection(){calls++;throw new Error('SESSION_UNRETURNED_FAKE');}});await channelRejected(()=>unknown.ready);await unknown.close();assert.ok(calls===1&&unknown.summary().creationUnknown&&unknown.summary().pending&&!unknown.summary().socketClosed&&!unknown.summary().complete);
  for(const which of ['send','next','end'])await withSessionPeer('normal',async({open})=>{const cap=open();await cap.ready;const wire=cap.wire();if(which==='send')await channelRejected(()=>wire.send(binding(),'extra'));else if(which==='next'){await wire.send(binding());await channelRejected(()=>wire.next(5000,'extra'));}else await channelRejected(()=>cap.endIncomplete('extra'));await cap.awaitClosed();assert.ok(!cap.summary().complete);});
  await withSessionPeer('normal',async({open,client})=>{const cap=open();await cap.ready;const wire=cap.wire();await cap.endIncomplete();await cap.awaitClosed();await channelRejected(()=>wire.send(binding()));client().emit('error',new Error('SESSION_LATE_FAKE_ERROR'));assert.ok(cap.summary().hadError&&!cap.summary().complete&&!cap.summary().terminalAck);});
});
test('SESSION preparation phase seals new IO while caller join is pending and denied join never yields EOF success',{timeout:5000},async()=>{
  await withSessionPeer('normal',async({open,stats})=>{const reached=deferred(),release=deferred();const cap=open({afterBrowserClosed:async()=>{reached.resolve();return release.promise;}});await cap.ready;const wire=cap.wire(),work=cap.endIncomplete(),observed=channelRejected(()=>work);await reached.promise;
    assert.ok(cap.summary().phase==='PREPARING_INCOMPLETE');await channelRejected(()=>wire.send(binding()));release.resolve(true);await observed;await cap.awaitClosed();assert.ok(stats.auth===0&&!cap.summary().complete);
  });
  await withSessionPeer('normal',async({open})=>{const cap=open({afterBrowserClosed:async()=>false});await cap.ready;await channelRejected(()=>cap.endIncomplete());await cap.awaitClosed();assert.ok(!cap.summary().complete&&!cap.summary().terminalAck);});
});
test('SESSION channel checks grammar only and does not invent broker Oracle phase counters or global source proof',{timeout:5000},async()=>{
  await withSessionPeer('normal',async({open,stats})=>{const cap=open();await cap.ready;const wire=cap.wire();for(const seq of [4,2,1,3]){await wire.send(sessionChannelAction(seq));await wire.next(5000);}assert.ok(stats.auth===0&&stats.actions===4&&stats.actionFrames.map(f=>f.seq).join()==='4,2,1,3');
    await cap.endIncomplete();await cap.awaitClosed();assert.ok(cap.summary().scope==='OWN_NODE_CHANNEL_ONLY'&&!cap.summary().complete&&!cap.summary().terminalAck);
  });assert.ok(sessionPeerClosures.every(v=>v.verified),'SESSION_ALL_OBSERVED_PEERS_AND_LISTENERS_CLOSED');
});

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
    const cases=[[],Array(2049).fill(['x',memoryFile()]),[['../outside.js',memoryFile()]], [['a\\b/c.js',memoryFile()]], [['C:alias',memoryFile()]],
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

// A7b2 small own FS + REAL HTTP. Builder below is an explicit Node fake, never Angular/Worker/Chromium execution.
async function withApplicationFixture(mode,action) {
  const base=path.join(root,'reports','privacy-browser');for(const folder of [path.join(root,'reports'),base]){try{await mkdir(folder);}catch(error){if(error.code!=='EEXIST')throw error;}}
  const runId=new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID(),runDir=path.join(base,runId);await mkdir(runDir);const identity=await lstat(runDir);
  const primary=path.join(runDir,'fixture-primary');await mkdir(primary);
  for(const folder of ['src','src/environments','public','node_modules','node_modules/pkg','node_modules/.cache','node_modules/.bin','node_modules/.vite'])await mkdir(path.join(primary,...folder.split('/')));
  for(const name of ['package.json','package-lock.json','tsconfig.json','tsconfig.app.json'])await writeFile(path.join(primary,name),'{}',{flag:'wx'});
  await writeFile(path.join(primary,'angular.json'),JSON.stringify({version:1,cli:{analytics:'primary-unchanged'},projects:{'gestion-crm':{}}}),{flag:'wx'});
  await writeFile(path.join(primary,'src/main.ts'),'export {};',{flag:'wx'});await writeFile(path.join(primary,'src/environments/environment.development.ts'),"export const environment={production:false,apiUrl:'http://localhost:8080/api'};",{flag:'wx'});
  await writeFile(path.join(primary,'public/asset.txt'),'fixture public asset',{flag:'wx'});await writeFile(path.join(primary,'node_modules/pkg/index.js'),'SDK input fixture',{flag:'wx'});
  await writeFile(path.join(primary,'node_modules/.cache/omitted'),'cache-not-copied',{flag:'wx'});await writeFile(path.join(primary,'.env.private'),'never-copy-this',{flag:'wx'});
  const originalMain=await readFile(path.join(primary,'src/main.ts'),'utf8'),originalEnv=await readFile(path.join(primary,'src/environments/environment.development.ts'),'utf8');
  const api=http.createServer((_req,res)=>{res.writeHead(503);res.end();});await new Promise((resolve,reject)=>{api.once('error',reject);api.listen(0,'127.0.0.1',resolve);});
  const eofReady=deferred(),workerCreated=deferred();
  const apiOrigin=`http://127.0.0.1:${api.address().port}`,state={workers:0,stops:0,worker:null,messages:0,receiptCalls:0,servers:[],releaseEof:null,eofReady:eofReady.promise,workerCreated:workerCreated.promise};
  const originals=createPrivacyBrowserOriginals();let app;
  const receipt=async()=>{state.receiptCalls++;return {actual:{lockSha256:createHash('sha256').update(await readFile(path.join(primary,'package-lock.json'))).digest('hex'),
    installationSha256:(await treeDigest(path.join(primary,'node_modules'),new Set(['.bin','.cache','.vite']))).sha256,installed:{'@angular/build':'21.2.7'},revision:'fixture'}};};
  class Builder extends EventEmitter {
    constructor(url,options){super();state.workers++;state.worker=this;workerCreated.resolve();this.stdout=new PassThrough();this.stderr=new PassThrough();this.finished=false;this.stopped=false;
      assert.ok(url.href.endsWith('/qa-business-browser-build.mjs')&&Object.keys(options.workerData).sort().join()==='directory,privacyBuild'
        &&options.workerData.privacyBuild===true&&options.stdout===true&&options.stderr===true&&options.execArgv.length===0
        &&!Object.keys(options.env).some(key=>/^(CRM_|NODE_OPTIONS|DEBUG|PWDEBUG|DOCKER)/.test(key)),'APPLICATION_WORKER_FREE_INPUT');
      if(mode==='factory-unknown')throw new Error('synthetic-private-worker-create');
      setImmediate(()=>{void (async()=>{
        const directory=options.workerData.directory;
        const outputs=[['dist/browser/index.html',mode==='connection-close'?'<html>'+'x'.repeat(699)+'</html>':'<html>fixture application</html>',0],['dist/browser/main.js',mode==='connection-close'?'x'.repeat(2097169):mode==='large'?'x'.repeat(2097152):'console.log("ordinary fixture");',0],
          ['dist/browser/styles.css','body{color:black}',0],['dist/browser/asset.txt','fixture public asset',0],['dist/prerendered-routes.json','{"routes":{}}',4]];
        for(const [name,text]of outputs){await mkdir(path.dirname(path.join(directory,...name.split('/'))),{recursive:true});await writeFile(path.join(directory,...name.split('/')),text);}
        if(mode==='extra')await writeFile(path.join(directory,'dist/browser/unexpected.txt'),'unapproved');
        if(mode==='cache'){await mkdir(path.join(directory,'.angular'));await writeFile(path.join(directory,'.angular/extra'),'unapproved');}
        if(mode==='primary-drift')await writeFile(path.join(primary,'src/main.ts'),'adversarial primary fixture mutation');
        if(mode==='sdk-drift')await writeFile(path.join(primary,'node_modules/pkg/index.js'),'adversarial sdk fixture mutation');
        if(mode==='copy-drift')await writeFile(path.join(directory,'node_modules/pkg/index.js'),'adversarial copy fixture mutation');
        if(mode==='output-link')await link(path.join(directory,'dist/browser/index.html'),path.join(directory,'dist/browser/index-copy.html'));
        if(mode==='copy-identity'){const file=path.join(directory,'node_modules/pkg/index.js');await rm(file);await writeFile(file,'SDK input fixture');}
        if(mode==='primary-identity'){const file=path.join(primary,'src/main.ts');await rm(file);await writeFile(file,originalMain);}
        const rows=outputs.map(([name,text,type])=>({path:name,type,size:Buffer.byteLength(text),sha256:createHash('sha256').update(text).digest('hex')})).sort((a,b)=>a.path<b.path?-1:1);
        const manifest={schema:1,version:'21.2.7',rows};manifest.fingerprint=createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
        const message={schema:1,scope:'PRIVACY_BUILD_ISOLATE_OBSERVED_ONLY',code:'OK',stopped:false,closed:true,complete:true,outputs:1,jobOutputs:1,loggerErrors:0,
          iteratorClosed:true,jobClosed:true,creationSettled:true,native:{processes:0,threads:0,unknown:0,closed:true,errors:0},producerManifest:manifest};
        if(mode==='bad-message')message.native.closed=false;
        if(mode!=='no-message'){state.messages++;this.emit('message',message);if(mode==='duplicate-message')this.emit('message',message);}
        this.stdout.end('ordinary build fixture');if(mode==='missing-eof'){let released=false;state.releaseEof=()=>{if(!released){released=true;this.stderr.end();}};eofReady.resolve();}else this.stderr.end();this.finished=true;this.emit('exit',0);
      })().catch(()=>{this.emit('error',new Error('APPLICATION_FAKE_BUILD_FAILED'));this.stdout.end();this.stderr.end();this.finished=true;this.emit('exit',1);});});
    }
    postMessage(value){assert.ok(value==='STOP','APPLICATION_FREE_WORKER_COMMAND');state.stops++;this.stopped=true;}
  }
  const create=(extra={},deps={})=>app=createPrivacyBrowserApplication({runId,originals,admitApplication:async()=>{const current=await lstat(runDir);return current.ino===identity.ino&&current.dev===identity.dev;},
    admitApi:async origin=>api.listening&&origin===apiOrigin,...extra},{frontend:primary,receipt,Worker:Builder,createServer:handler=>{const server=http.createServer(handler);state.servers.push(server);return server;},observationMs:50,...deps});
  try{await action({create,state,primary,runDir,runId,apiOrigin,originals,originalMain,originalEnv,receipt});}
  finally{
    state.releaseEof?.();if(app&&mode!=='close-files-unknown'){await app.close();if(mode!=='factory-unknown')await app.awaitClosed();}
    if(app&&mode==='close-files-unknown')assert.ok(!app.summary().closed&&state.worker?.finished&&state.worker.stdout.readableEnded&&state.worker.stderr.readableEnded,'UNKNOWN_OWNER_NOT_JOINED_BY_FIXTURE');
    for(const server of state.servers)assert.ok(!server.listening,'APPLICATION_LISTENER_STILL_LIVE');
    await new Promise((resolve,reject)=>api.close(error=>error?reject(error):resolve()));
    const current=await lstat(runDir);assert.ok(current.ino===identity.ino&&current.dev===identity.dev&&!current.isSymbolicLink(),'APPLICATION_FIXTURE_IDENTITY');
    await rm(runDir,{recursive:true,force:false}); // Only test fixture cleanup, after original own listeners/streams/Worker fake barriers.
  }
}
function applicationGet(origin,target='/',method='GET',headers={}) {
  return new Promise((resolve,reject)=>{const uri=new URL(origin),request=http.request({hostname:'127.0.0.1',port:uri.port,path:target,method,headers},response=>{
    let bytes=0;response.on('data',chunk=>{bytes+=chunk.length;});response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,bytes}));response.on('error',reject);
  });request.on('error',reject);request.end();});
}
async function applicationReject(work){let rejected=false;try{await work();}catch(error){rejected=error.message==='PRIVACY_APPLICATION_INVALID';}assert.ok(rejected,'APPLICATION_FAILURE_NOT_FIXED');}

test('A7b2 own HTTP is standby before build, then only producer files are served after actual A2 Worker exit and both EOF',async()=>{
  await withApplicationFixture('normal',async({create,state,primary,apiOrigin,originalEnv,originalMain})=>{
    const app=create();assert.ok(JSON.stringify(app)==='{}'&&state.servers.length===0,'APPLICATION_EFFECT_BEFORE_CAPABILITY');await app.ready;const origin=app.origin();
    assert.ok((await applicationGet(origin)).status===503&&!app.summary().servable,'APPLICATION_SERVED_BEFORE_BUILD');await app.build(apiOrigin);
    const html=await applicationGet(origin),css=await applicationGet(origin,'/styles.css'),js=await applicationGet(origin,'/main.js'),head=await applicationGet(origin,'/main.js','HEAD');
    assert.ok(html.status===200&&html.headers['content-type'].startsWith('text/html')&&css.headers['content-type'].startsWith('text/css')&&js.headers['content-type'].startsWith('text/javascript')
      &&head.status===200&&head.bytes===0&&Number(head.headers['content-length'])===js.bytes,'APPLICATION_MIME_OR_HEAD');
    assert.ok((await applicationGet(origin,'/iniciar-sesion')).status===200&&(await applicationGet(origin,'/unknown')).status===404,'APPLICATION_SPA_UNBOUNDED');
    const directory=path.join(path.dirname(primary),'application'),env=await readFile(path.join(directory,'src/environments/environment.development.ts'),'utf8');
    const angular=JSON.parse(await readFile(path.join(directory,'angular.json'),'utf8'));
    assert.ok(env.includes(apiOrigin+'/api')&&angular.cli.analytics===false&&angular.cli.cache.enabled===false
      &&await readFile(path.join(primary,'src/environments/environment.development.ts'),'utf8')===originalEnv&&await readFile(path.join(primary,'src/main.ts'),'utf8')===originalMain,'APPLICATION_PRIMARY_WRITTEN_OR_TRANSFORM_INVALID');
    assert.ok(await app.verify()&&app.summary().servable&&state.workers===1&&state.messages===1,'APPLICATION_VERIFIED_WITHOUT_PRODUCER');
    await app.close();assert.ok(app.summary().closed&&app.summary().verified&&!app.summary().servable&&app.summary().openFiles===0&&app.summary().openStreams===0&&app.summary().openSockets===0,'APPLICATION_PHYSICAL_CLOSE_UNVERIFIED');
  });
});

test('A7b2 raw path is rejected before normalization or SPA fallback, and SDK source cache range and method never open a file',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin})=>{
    const app=create();await app.ready;const origin=app.origin();await app.build(apiOrigin);
    for(const target of ['/../package.json','/%2e%2e/package.json','/%252e%252e/package.json','/a%5cb','/C:%5csecret','//absolute','/%ZZ'])
      assert.ok((await applicationGet(origin,target)).status===400,'APPLICATION_RAW_PATH_ACCEPTED');
    for(const target of ['/src/main.ts','/node_modules/pkg/index.js','/.angular/cache','/.env.private'])assert.ok((await applicationGet(origin,target)).status===404,'APPLICATION_PRIVATE_FILE_SERVED');
    assert.ok((await applicationGet(origin,'/','POST')).status===405&&(await applicationGet(origin,'/main.js','GET',{Range:'bytes=0-2'})).status===416&&app.summary().openFiles===0,'APPLICATION_REJECTED_REQUEST_OPENED_FD');
  });
});

test('A7b2 exact expected tree rejects generated extra cache and primary SDK or copied input drift without a retrospective allowlist',async()=>{
  for(const mode of ['extra','cache','primary-drift','sdk-drift','copy-drift','output-link','copy-identity','primary-identity'])await withApplicationFixture(mode,async({create,apiOrigin})=>{
    const app=create();await app.ready;await applicationReject(()=>app.build(apiOrigin));await app.close();
    assert.ok(!app.summary().servable&&!app.summary().verified,'APPLICATION_DRIFT_BECAME_GREEN');
  });
});

test('A7b2 missing false or duplicate producer metadata cannot pass even when fake Worker exits0 with both EOF',async()=>{
  for(const mode of ['bad-message','no-message','duplicate-message'])await withApplicationFixture(mode,async({create,apiOrigin})=>{
    const app=create();await app.ready;await applicationReject(()=>app.build(apiOrigin));await app.close();await app.verify();
    assert.ok(app.summary().closed&&!app.summary().verified&&!app.summary().servable,'APPLICATION_WORKER_EXIT_IS_ARTIFACT_AUTHORITY');
  });
});

test('A7b2 exit without second EOF remains pending after STOP/timeout; late actual EOF closes physically but does not recover success',async()=>{
  await withApplicationFixture('missing-eof',async({create,state,apiOrigin})=>{
    const app=create();await app.ready;const pending=app.build(apiOrigin).then(()=>false,error=>error.message==='PRIVACY_APPLICATION_INVALID');
    await Promise.race([state.eofReady,pending.then(()=>{throw new Error('APPLICATION_EXPECTED_PENDING_EOF');})]); // Actual fake source callback, not a closed flag/poll.
    const observed=await app.close();assert.ok(!observed.closed&&!observed.verified&&state.stops===0,'APPLICATION_MISSING_EOF_CLEANED');state.releaseEof();
    assert.ok(await pending&&!await app.verify()&&app.summary().closed&&!app.summary().servable,'APPLICATION_LATE_EOF_ERASED_FAILURE');
  });
});

test('A7b2 private gates and one-shot/fresh-directory failures produce no late Worker or adoption',async()=>{
  await withApplicationFixture('normal',async({create,state,apiOrigin})=>{const app=create({admitApi:async()=>false});await app.ready;await applicationReject(()=>app.build(apiOrigin));await app.close();assert.ok(state.workers===0&&state.receiptCalls===0,'APPLICATION_API_REGEX_GRANTED_NETWORK_PERMISSION');});
  await withApplicationFixture('normal',async({create,state,apiOrigin})=>{const gate=deferred(),entered=deferred(),app=create({admitApi:()=>{entered.resolve();return gate.promise;}});await app.ready;const pending=app.build(apiOrigin).catch(()=>{});
    try{await Promise.race([entered.promise,pending.then(()=>{throw new Error('APPLICATION_API_GATE_NOT_ENTERED');})]);const observed=await app.close();
      assert.ok(!observed.closed&&state.workers===0,'APPLICATION_PENDING_API_GATE_BOOTSTRAPPED');}finally{gate.resolve(true);}await pending;await app.verify();assert.ok(state.workers===0,'APPLICATION_LATE_GATE_STARTED_WORKER');});
  await withApplicationFixture('normal',async({create,state,apiOrigin})=>{let entered=false;const app=create({admitApi:()=>{entered=true;return true;}});await app.ready;
    const pending=app.build(apiOrigin).catch(()=>{});await app.close();await pending;assert.ok(!entered&&state.workers===0&&state.receiptCalls===0,'APPLICATION_EARLY_CLOSE_ENTERED_API_GATE');});
  await withApplicationFixture('normal',async({create,runDir})=>{await mkdir(path.join(runDir,'application'));const app=create();await applicationReject(()=>app.ready);await app.close();assert.ok(!app.summary().created&&!app.summary().servable,'APPLICATION_DIRECTORY_ADOPTED');});
  await withApplicationFixture('normal',async({create,apiOrigin,state})=>{const app=create();await app.ready;await app.build(apiOrigin);await applicationReject(()=>app.build(apiOrigin));await app.close();assert.ok(state.workers===1&&!app.summary().servable,'APPLICATION_SECOND_BUILD_RESTARTED');});
  await withApplicationFixture('factory-unknown',async({create,apiOrigin,state})=>{const app=create();await app.ready;void app.build(apiOrigin).catch(()=>{});await state.workerCreated;
    // This controlled fake constructor creates no OS resource. Its no-return state remains UNKNOWN to the actual A2 collector.
    const observed=await app.close();assert.ok(!observed.closed&&!observed.verified&&!observed.servable,'APPLICATION_UNKNOWN_WORKER_BECAME_CLOSED');});
  await withApplicationFixture('factory-unknown',async({create,state})=>{const app=create({}, {createServer(){throw new Error('synthetic-unreturned-server');}});
    await applicationReject(()=>app.ready);const observed=await app.close();assert.ok(!observed.closed&&state.workers===0&&!observed.verified,'APPLICATION_UNKNOWN_SERVER_BECAME_CLOSED');});
});

test('A7b2 closing a REAL HTTP file stream waits the original stream FD request socket and listener, without deleting evidence',async()=>{
  await withApplicationFixture('large',async({create,apiOrigin,runDir})=>{
    const app=create();await app.ready;const origin=app.origin();await app.build(apiOrigin);
    await new Promise((resolve,reject)=>{const uri=new URL(origin),request=http.get({hostname:'127.0.0.1',port:uri.port,path:'/main.js'},response=>{
      response.once('data',()=>{void app.close().then(resolve,reject);});response.on('error',()=>{});response.resume();});request.on('error',()=>{});});
    await app.verify();assert.ok(app.summary().closed&&app.summary().openFiles===0&&app.summary().openStreams===0&&app.summary().openSockets===0
      &&(await lstat(path.join(runDir,'application/dist/browser/main.js'))).size===2097152,'APPLICATION_STREAM_CLOSE_OR_EVIDENCE_REMOVED');
  });
});

// AR66-F1: private IO refs wrap genuine small Node files/FDs. No fabricated stat size/identity, no SDK execution.
function applicationFileRace(target,{at='observe',occurrence=1,closeFailure=false}={}) {
  const state={observations:0,changed:false,reads:0,allocations:0,requested:0,accepted:0,closes:0,physicalClosed:false,handle:null,active:false,sameInode:false};
  const grow=async()=>{const before=await lstat(target,{bigint:true});await writeFile(target,'-grown-small-fixture',{flag:'a'});const after=await lstat(target,{bigint:true});
    state.changed=true;state.sameInode=before.dev===after.dev&&before.ino===after.ino&&after.size>before.size;};
  const io={
    async lstat(file,options){if(file===target&&++state.observations===occurrence&&at==='observe')await grow();return lstat(file,options);},
    async open(file,flags){const handle=await open(file,flags);if(file!==target||state.observations!==occurrence)return handle;
      if(at==='alias'){const before=await handle.stat({bigint:true});await link(target,target+'.alias');const after=await handle.stat({bigint:true});
        state.changed=true;state.sameInode=before.dev===after.dev&&before.ino===after.ino&&after.nlink===2n;}
      state.active=true;state.handle=handle;state.accepted=Number((await handle.stat({bigint:true})).size);
      return {stat:options=>handle.stat(options),async read(buffer,offset,length,position){state.reads++;state.requested+=length;
        assert.ok(position>=0&&position+length<=state.accepted,'APPLICATION_READ_OUTSIDE_ACCEPTED_FD');
        const result=await handle.read(buffer,offset,length,position);if(at==='read'&&!state.changed)await grow();return result;},
        async close(){state.closes++;if(closeFailure)throw new Error('APPLICATION_TEST_CLOSE_UNCONFIRMED');
          await handle.close();state.physicalClosed=true;state.active=false;}};},
    allocate(size,file){if(file===target&&state.active){state.allocations++;assert.ok(size<=Math.min(65536,state.accepted),'APPLICATION_ALLOCATION_BEFORE_FD_QUOTA');}return Buffer.allocUnsafe(size);}
  };
  return {state,io};
}
async function applicationFdClosed(handle){let closed=false;try{await handle.stat();}catch(error){closed=error.code==='EBADF';}assert.ok(closed,'APPLICATION_FD_CLOSE_NOT_PHYSICAL');}

test('AR66-F1 source observation copied quota manifest quota JSON decode and FD alias reject BEFORE allocation or read',async()=>{
  for(const kind of ['source-observation','copied-quota','manifest-quota','config-decode','fd-alias'])await withApplicationFixture('normal',async({create,primary,runDir,apiOrigin,state})=>{
    const target=kind==='source-observation'?path.join(primary,'src/main.ts'):path.join(runDir,'application',
      kind==='manifest-quota'?'dist/browser/index.html':kind==='config-decode'?'angular.json':'src/main.ts');
    const race=applicationFileRace(target,{occurrence:kind==='config-decode'?2:1,at:kind==='fd-alias'?'alias':'observe'}),app=create({}, {fileIo:race.io});await app.ready;
    await applicationReject(()=>app.build(apiOrigin));await app.close();
    assert.ok(race.state.changed&&race.state.sameInode&&race.state.accepted>0&&race.state.reads===0&&race.state.allocations===0
      &&race.state.closes===1&&race.state.physicalClosed&&app.summary().openFiles===0&&!app.summary().servable&&!app.summary().verified,'APPLICATION_GROWTH_CONSUMED_UNADMITTED_IO');
    assert.ok(kind==='manifest-quota'?state.workers===1:state.workers===0,'APPLICATION_GROWTH_FAILED_AT_WRONG_STAGE');await applicationFdClosed(race.state.handle);
  });
});

test('AR66-F1 growth DURING bounded reading cannot change accepted FD offsets or pass the real post-stat and close',async()=>{
  await withApplicationFixture('normal',async({create,runDir,apiOrigin})=>{
    const race=applicationFileRace(path.join(runDir,'application/src/main.ts'),{at:'read'}),app=create({}, {fileIo:race.io});await app.ready;
    await applicationReject(()=>app.build(apiOrigin));await app.close();
    assert.ok(race.state.sameInode&&race.state.changed&&race.state.reads===1&&race.state.requested===race.state.accepted
      &&race.state.allocations===1&&race.state.physicalClosed&&app.summary().openFiles===0&&!app.summary().verified&&!app.summary().servable,'APPLICATION_READ_GROWTH_ACCEPTED');
    await applicationFdClosed(race.state.handle);
  });
});

test('AR66-F1 rejected FD with unconfirmed close retains its prefix and cannot report physically closed or green',async()=>{
  // Reuse the explicit UNKNOWN fixture teardown path: no Worker constructor is reached, and QA closes the actual fixture FD itself.
  await withApplicationFixture('factory-unknown',async({create,runDir,apiOrigin,state})=>{
    const race=applicationFileRace(path.join(runDir,'application/src/main.ts'),{closeFailure:true}),app=create({}, {fileIo:race.io});await app.ready;
    try{await applicationReject(()=>app.build(apiOrigin));const result=await app.close();
      assert.ok(race.state.changed&&race.state.reads===0&&race.state.allocations===0&&race.state.closes===1&&!race.state.physicalClosed
        &&result.openFiles===1&&!result.closed&&!result.verified&&!result.servable&&state.workers===0,'APPLICATION_UNCONFIRMED_FD_RELEASED');
      assert.ok((await race.state.handle.stat({bigint:true})).isFile(),'APPLICATION_CLOSE_FAILURE_FAKE_FD');
    }finally{if(race.state.handle)await race.state.handle.close();}
    await applicationFdClosed(race.state.handle);assert.ok(app.summary().openFiles===1&&!app.summary().closed,'APPLICATION_EXTERNAL_CLEANUP_FABRICATED_OWNER_CLOSE');
  });
});

test('QA80-F1 HTTP EOF keeps the SAME FD for poststat and one close; post-read drift and admitted read abort remain negative',async()=>{
  for(const outcome of ['normal','post-read-drift','abort'])await withApplicationFixture(outcome==='abort'?'large':'normal',async({create,runDir,apiOrigin})=>{
    const target=path.join(runDir,'application/dist/browser/main.js'),entered=deferred(),release=deferred(),fdClosed=deferred();let app;
    const observed={handle:null,stats:0,closes:0,bytes:0,streamReads:0,liveAtClose:false};
    const fileIo={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags){const handle=await open(file,flags);
      if(file!==target||observed.handle||!app?.summary().servable)return handle;
      observed.handle=handle;const size=Number((await handle.stat({bigint:true})).size);
      return {async stat(options){const stat=await handle.stat(options);observed.stats++;return stat;},
        async read(buffer,offset,length,position){const streaming=observed.bytes>=size;
          assert.ok(position>=0&&position+length<=size,'APPLICATION_HTTP_READ_EXCEEDED_FD');const result=await handle.read(buffer,offset,length,position);observed.bytes+=result.bytesRead;
          if(streaming&&++observed.streamReads===1){entered.resolve();if(outcome==='post-read-drift')await writeFile(target,'-drift',{flag:'a'});if(outcome==='abort')await release.promise;}
          return result;},
        async close(){observed.closes++;try{observed.liveAtClose=(await handle.stat()).isFile();}catch{observed.liveAtClose=false;}
          await handle.close();fdClosed.resolve();}};}};
    app=create({}, {fileIo});await app.ready;const origin=app.origin();await app.build(apiOrigin);
    if(outcome==='abort'){
      const uri=new URL(origin),client=http.get({hostname:'127.0.0.1',port:uri.port,path:'/main.js'},response=>{response.on('error',()=>{});response.resume();});
      client.on('error',()=>{});const clientClosed=new Promise(resolve=>client.once('close',resolve));
      try{await Promise.race([entered.promise,clientClosed.then(()=>{throw new Error('APPLICATION_HTTP_READ_NOT_ADMITTED');})]);client.destroy();await clientClosed;
        const closing=await app.close();assert.ok(!closing.closed&&closing.openFiles===1&&!closing.verified&&!closing.servable,'APPLICATION_HTTP_PENDING_READ_FD_RELEASED');
      }finally{client.destroy();release.resolve();}
      assert.ok(!await app.verify(),'APPLICATION_HTTP_ABORT_BECAME_VERIFIED');
    }else{
      const response=await applicationGet(origin,'/main.js').catch(()=>null);await fdClosed.promise;
      if(outcome==='normal')assert.ok(response?.status===200&&response.headers['content-type'].startsWith('text/javascript')
        &&response.bytes===Number(response.headers['content-length'])&&observed.stats===3&&await app.verify(),'APPLICATION_HTTP_NORMAL_POSTSTAT_FAILED');
      else assert.ok(observed.stats===3&&app.summary().code!=='OK'&&!app.summary().verified&&!app.summary().servable,'APPLICATION_HTTP_POSTSTAT_DRIFT_HIDDEN');
    }
    await fdClosed.promise;assert.ok(observed.closes===1&&observed.liveAtClose&&observed.streamReads>0,'APPLICATION_HTTP_FD_EARLY_OR_DOUBLE_CLOSE');await applicationFdClosed(observed.handle);
    await app.close();await app.verify();assert.ok(app.summary().closed&&app.summary().openFiles===0&&app.summary().openStreams===0&&app.summary().openSockets===0,'APPLICATION_HTTP_PHYSICAL_CLOSE_PENDING');
    if(outcome!=='normal')assert.ok(app.summary().code!=='OK'&&!app.summary().verified,'APPLICATION_HTTP_NEGATIVE_ERASED');
  });
});

// Negative instrumentation only: native Error DATA descriptors and small SDK-loader fakes, no Angular import/build.
function telemetryError(Constructor=TypeError,stack=`${values.password}\n    at load (${new URL('./qa-business-browser-build.mjs',import.meta.url).href}:173:12)`,code='ENOENT') {
  const error=Constructor===AggregateError?new AggregateError([],values.password):new Constructor(values.password);
  Object.defineProperty(error,'stack',{value:stack,configurable:true});Object.defineProperty(error,'code',{value:code,configurable:true});return error;
}
function telemetrySafe(value){const text=JSON.stringify(value);assert.ok(!Object.values(values).some(secret=>text.includes(secret))&&!text.includes(JSON.stringify(root).slice(1,-1))
  &&!text.includes('message')&&!text.includes('stack')&&!text.includes('cause')&&Buffer.byteLength(text)<8192,'BUILD_TELEMETRY_RAW_OR_UNBOUNDED');return text;}

test('negative build telemetry preserves actual loader/job/generator failure stages and separates first warning from exception',async()=>{
  for(const phase of ['VERIFY','INSTALL_GUARD','SDK_RESOLVE','DISPATCHER','WORKSPACE','JOB','GENERATOR']){
    const error=telemetryError(),f=applicationBuildFixture({execute:async function*({diagnostic}){yield* diagnostic.wrapGenerator(async function*(){throw error;})();}});
    if(phase==='VERIFY')f.dependencies.verifyDirectory=async()=>{throw error;};
    else if(phase==='INSTALL_GUARD')f.dependencies.synchronize=()=>{throw error;};
    else if(!['GENERATOR','JOB'].includes(phase))f.dependencies.loadSdk=async(_life,diagnostic)=>{diagnostic.stage(phase);diagnostic.logger({level:'warn',message:values.password});throw error;};
    else if(phase==='JOB')f.dependencies.loadSdk=async()=>({async schedule(){return {output:{subscribe(observer){queueMicrotask(()=>observer.error(error));return {unsubscribe(){}};}},stop:async()=>{}};}});
    const cap=f.create();await cap.settlement;const result=cap.producerResult(),trace=result.diagnostics;telemetrySafe(trace);
    assert.ok(JSON.stringify(cap)==='{}'&&result.complete===false&&trace.schema===1&&trace.exception.stage===phase&&trace.exception.errorClass==='TypeError'
      &&trace.exception.errorCode==='ENOENT'&&trace.exception.frames.length===1&&trace.exception.frames[0].path==='scripts/qa-business-browser-build.mjs'
      &&trace.exception.frames[0].line===173&&trace.exception.frames[0].column===12,'BUILD_TELEMETRY_PHASE_OR_LOCATION_LOST');
    if(['SDK_RESOLVE','DISPATCHER','WORKSPACE'].includes(phase))assert.ok(trace.incident.stage==='LOGGER'&&trace.incident.level==='warn','BUILD_WARNING_MASKED_EXCEPTION');
  }
  await withProducerInputs(async({directory})=>{
    const sdkFile=path.join(directory,'node_modules/sdk.js');await writeFile(sdkFile,'export {};');const inputs=await snapshotPrivacyBuildInputs(directory);
    const stack=[values.access,...Array.from({length:8},(_,i)=>`    at resolve (${sdkFile}:${i+1}:2)`),`    at secret (${root}/../${values.password}:7:9)`].join('\n');
    const f=applicationBuildFixture();f.dependencies.verifyDirectory=async()=>{};f.dependencies.loadSdk=async(_life,diagnostic)=>{diagnostic.stage('INPUT_SNAPSHOT');diagnostic.bindInputs(inputs);diagnostic.stage('SDK_RESOLVE');throw telemetryError(RangeError,stack,'EACCES');};
    const cap=createPrivacyApplicationBuild({directory,privacyBuild:true},f.dependencies);await cap.settlement;const trace=cap.producerResult().diagnostics;telemetrySafe(trace);
    assert.ok(trace.exception.errorClass==='RangeError'&&trace.exception.errorCode==='EACCES'&&trace.exception.frames.length===4
      &&trace.exception.frames.every(row=>row.path==='node_modules/sdk.js'&&row.line>=1&&row.line<=4&&row.column===2),'BUILD_TELEMETRY_UNVERIFIED_PATH_OR_FRAMES');
  });
});

test('negative telemetry never invokes proxy/getter/toJSON/toString/cause and unsupported Error metadata stays UNKNOWN',async()=>{
  let touches=0;const touch=()=>{touches++;throw new Error('BUILD_TELEMETRY_CALLBACK_INVOKED');};
  const accessor=telemetryError(Error);for(const key of ['message','stack','code','cause','name'])Object.defineProperty(accessor,key,{get:touch,configurable:true});
  accessor.toJSON=touch;accessor.toString=touch;
  const stackObject=telemetryError(SyntaxError,undefined,values.access);Object.defineProperty(stackObject,'stack',{value:{toJSON:touch,toString:touch},configurable:true});
  const proxy=new Proxy(telemetryError(),{get:touch,getOwnPropertyDescriptor:touch,getPrototypeOf:touch,ownKeys:touch});
  const forged=Object.create(Error.prototype);Object.defineProperty(forged,'stack',{get:touch});
  const outside=telemetryError(AggregateError,`${values.access}\n    at outside (C:/unverified/${values.password}:1:2)\n    at relative (../qa-business-browser-build.mjs:3:4)`,values.access);
  for(const [error,kind] of [[accessor,'Error'],[stackObject,'SyntaxError'],[proxy,'UNKNOWN'],[forged,'UNKNOWN'],[outside,'AggregateError']]){
    const f=applicationBuildFixture();f.dependencies.loadSdk=async()=>{throw error;};const cap=f.create();await cap.settlement;const result=cap.producerResult();telemetrySafe(result.diagnostics);
    assert.ok(result.diagnostics.exception.errorClass===kind&&result.diagnostics.exception.errorCode==='UNKNOWN'&&result.diagnostics.exception.frames.length===0
      &&!result.complete&&touches===0,'BUILD_TELEMETRY_UNSAFE_ERROR_ACCESS');
  }
});

test('positive producer message retains EXACT schema; diagnostics cannot close UNKNOWN or turn negative into acceptance',async()=>{
  await withProducerInputs(async({directory,inputs})=>{
    const producer=observeProducer(directory,inputs),f=applicationBuildFixture({execute:async function*({diagnostic}){diagnostic.logger({level:'warn'});
      await producer.module.emitFilesToDisk([['index.html',memoryFile('ordinary-output')]],()=>Promise.resolve());yield {success:true};}}),load=f.dependencies.loadSdk;
    f.dependencies.verifyDirectory=async()=>{};f.dependencies.loadSdk=async(life,diagnostic)=>{diagnostic.bindInputs(inputs);diagnostic.bindObserver(producer.observer);return load(life,diagnostic);};
    const cap=createPrivacyApplicationBuild({directory,privacyBuild:true},f.dependencies);await cap.settlement;const result=cap.producerResult();
    assert.ok(result.complete&&Object.keys(result).sort().join(',')===['schema','scope','code','stopped','closed','complete','outputs','jobOutputs','loggerErrors','iteratorClosed','jobClosed','creationSettled','native','producerManifest'].sort().join(',')
      &&!Object.hasOwn(result,'diagnostics')&&cap.diagnostics().incident.level==='warn','BUILD_POSITIVE_SCHEMA_OR_WARNING_SEMANTICS_CHANGED');
  });
  const f=applicationBuildFixture({observationMs:5,throwSpawn:true,execute:async function*({cp}){cp.spawn('owned',[],{});yield {success:true};}}),cap=f.create();await cap.ready;await cap.close();
  const result=cap.producerResult();telemetrySafe(result.diagnostics);assert.ok(!result.complete&&!result.closed&&result.native.unknown===1
    &&result.diagnostics.exception.stage==='NATIVE'&&result.code!=='OK','BUILD_TELEMETRY_FABRICATED_UNKNOWN_CLOSE');
});

test('QA82-F2 actual TypeScript app inputs exclude ONLY the admitted native test while the explicit privacy runner still selects it',async()=>{
  // Pure config/AST parsing by the installed compiler. No createProgram, emit, Angular, Vitest import or worker execution.
  const {createRequire}=await import('node:module'),frontend=path.join(root,'frontend'),require=createRequire(path.join(frontend,'package.json'));
  assert.ok(require.resolve('typescript').startsWith(path.join(frontend,'node_modules')+path.sep),'APP_BOUNDARY_TYPESCRIPT_FALLBACK');const ts=require('typescript');
  const native='src/app/diagnostic-privacy.native.ts',legacy='src/app/app.spec.ts';
  const parse=name=>{const file=path.join(frontend,name),read=ts.readConfigFile(file,ts.sys.readFile);assert.ok(!read.error,'APP_BOUNDARY_CONFIG_READ');
    const result=ts.parseJsonConfigFileContent(read.config,ts.sys,frontend,undefined,file);assert.ok(result.errors.length===0,'APP_BOUNDARY_CONFIG_PARSE');return {raw:read.config,result};};
  const app=parse('tsconfig.app.json'),privacy=parse('tsconfig.privacy.json'),spec=parse('tsconfig.spec.json');
  const names=result=>new Set(result.fileNames.map(file=>path.relative(frontend,file).replaceAll(path.sep,'/'))),appFiles=names(app.result),privacyFiles=names(privacy.result);
  assert.ok(app.raw.include.length===1&&app.raw.include[0]==='src/**/*.ts'&&app.raw.exclude.length===2
    &&app.raw.exclude.includes('src/**/*.spec.ts')&&app.raw.exclude.includes(native),'APP_BOUNDARY_EXCLUSION_NOT_EXACT');
  assert.ok(['src/main.ts','src/app/app.ts','src/app/interceptors/auth.interceptor.ts'].every(file=>appFiles.has(file))
    &&!appFiles.has(native)&&!appFiles.has(legacy)&&![...appFiles].some(file=>file.endsWith('.spec.ts')),'APP_BOUNDARY_RUNTIME_OR_TEST_SELECTION');
  assert.ok(app.result.options.types?.length===1&&app.result.options.types[0]==='node'&&typeof app.result.options.outDir==='string'&&path.resolve(app.result.options.outDir)===path.join(frontend,'out-tsc/app')
    &&spec.result.options.types?.includes('vitest/globals')&&privacy.result.options.types?.includes('vitest/globals')&&privacyFiles.has(native),'APP_BOUNDARY_GLOBALS_OR_NATIVE_PROFILE_CHANGED');
  const without=ts.parseJsonConfigFileContent({...app.raw,exclude:app.raw.exclude.filter(file=>file!==native)},ts.sys,frontend,undefined,path.join(frontend,'tsconfig.app.json'));
  assert.ok(without.errors.length===0&&names(without).has(native)&&!names(without).has(legacy),'APP_BOUNDARY_CONTROL_DID_NOT_REPRODUCE_INPUT');
  const property=(object,name)=>object.properties.find(node=>ts.isPropertyAssignment(node)&&(ts.isIdentifier(node.name)||ts.isStringLiteral(node.name))&&node.name.text===name)?.initializer;
  const string=node=>node&&ts.isStringLiteral(node)?node.text:undefined;
  const worker=ts.createSourceFile('qa-privacy-frontend-worker.mjs',await readFile(new URL('./qa-privacy-frontend-worker.mjs',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),selections=[];
  const visit=node=>{if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.name.text==='scheduleTarget'
      &&node.arguments[1]&&ts.isObjectLiteralExpression(node.arguments[1]))selections.push(node.arguments[1]);ts.forEachChild(node,visit);};visit(worker);
  assert.ok(selections.length===1,'APP_BOUNDARY_PRIVACY_TARGET_AMBIGUOUS');const options=selections[0],include=property(options,'include'),configName=string(property(options,'runnerConfig'));
  assert.ok(string(property(options,'runner'))==='vitest'&&string(property(options,'tsConfig'))==='tsconfig.privacy.json'
    &&include&&ts.isArrayLiteralExpression(include)&&include.elements.length===1&&string(include.elements[0])===native
    &&configName==='vitest.privacy.config.ts','APP_BOUNDARY_NATIVE_RUNNER_SELECTION_CHANGED');
  const vite=ts.createSourceFile(configName,await readFile(path.join(frontend,configName),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
  const exported=vite.statements.find(node=>ts.isExportAssignment(node)),expression=exported?.expression;
  assert.ok(expression&&ts.isCallExpression(expression)&&ts.isIdentifier(expression.expression)&&expression.expression.text==='defineConfig'
    &&expression.arguments[0]&&ts.isObjectLiteralExpression(expression.arguments[0]),'APP_BOUNDARY_PRIVACY_VITE_SHAPE');
  const test=property(expression.arguments[0],'test');assert.ok(test&&ts.isObjectLiteralExpression(test)&&!test.properties.some(node=>ts.isSpreadAssignment(node))
    &&!property(test,'include')&&!property(test,'exclude'),'APP_BOUNDARY_VITE_OVERRIDES_NATIVE_SELECTION');
});

// QA83-F2: source-shaped SDK21.2.7 factories -> FullResult data records, not an import/repro of Angular.
test('QA83-F2 native SDK keys derive POSIX evidence while source-shaped OutputFiles and dispatcher identities stay intact',async()=>{
  await withProducerInputs(async({directory,asset,inputs})=>{
    let unusedGetter=0;
    const factory=(name,data,type,converted=false)=>{let contents=typeof data==='string'?null:data,text=typeof data==='string'?data:null,hash=null;
      const file={path:name,type,get contents(){return contents??=new TextEncoder().encode(text);},set contents(value){contents=value;text=null;},
        get text(){unusedGetter++;return text??=new TextDecoder().decode(this.contents);},get size(){unusedGetter++;return this.contents.byteLength;},
        get hash(){return hash??=createHash('sha256').update(this.contents).digest('hex');},clone(){return factory(this.path,this.contents,this.type,converted);}};
      if(converted)Object.defineProperty(file,'hash',{value:'sdk-esbuild-hash-data',enumerable:true,configurable:true});return file;};
    const nested=path.relative(directory,path.join(directory,'media/fonts/regular.woff2'));
    const outputs=[factory('main.js','ordinary application',0),factory(nested,new Uint8Array([1,2,3]),1,true),factory('prerendered-routes.json','{}',4)];
    const full={files:{}};full.files['asset.txt']={type:0,inputPath:asset,origin:'disk'};
    for(const file of outputs)full.files[file.path]={type:file.type,contents:file.contents,origin:'memory',hash:file.hash};
    const rows=Object.entries(full.files),receiver={};let returned,calls=0;const callback=()=>Promise.resolve();
    const p=observeProducer(directory,inputs,function(actual,write){calls++;assert.ok(actual===rows&&write===callback&&this===receiver
      &&actual.every((row,i)=>row===rows[i]&&row[1]===full.files[row[0]]),'OUTPUT_NATIVE_DISPATCH_IDENTITIES');returned=Promise.all(actual.map(write));return returned;});
    const result=p.module.emitFilesToDisk.call(receiver,rows,callback);assert.ok(result===returned&&calls===1,'OUTPUT_NATIVE_PROMISE_REPLACED');await result;await p.observer.settlement;
    const manifest=p.observer.manifest(),media=manifest.rows.find(row=>row.path==='dist/browser/media/fonts/regular.woff2');
    assert.ok(media?.type===1&&media.size===3&&media.sha256===createHash('sha256').update(new Uint8Array([1,2,3])).digest('hex')
      &&outputs[1].path===nested&&rows[2][0]===nested&&manifest.rows.some(row=>row.path==='dist/browser/main.js')
      &&manifest.rows.some(row=>row.path==='dist/prerendered-routes.json')&&unusedGetter===0,'OUTPUT_SOURCE_FACTORY_MAPPING_CHANGED');
    assert.ok(Object.getPrototypeOf(full.files[nested])===Object.prototype&&Reflect.ownKeys(full.files[nested]).length===4
      &&['origin','type','contents','hash'].every(key=>'value'in Object.getOwnPropertyDescriptor(full.files[nested],key)),'OUTPUT_SOURCE_FULL_RESULT_NOT_DATA');
    p.observer.restore(()=>true);
    const raw=observeProducer(directory,inputs);producerReject(()=>raw.module.emitFilesToDisk([['main.js',outputs[0]]],callback));
    assert.ok(raw.observer.failure().reason==='FILE_RECORD'&&unusedGetter===0,'OUTPUT_RAW_FACTORY_GETTERS_ADMITTED');raw.observer.restore(()=>true);
  });
});

test('QA83-F2 exact output guard reasons reject before dispatch without key material and keep the FIRST bounded row context',async()=>{
  await withProducerInputs(async({directory,inputs})=>{
    let touched=0;const getter=Object.defineProperty(memoryFile(),'contents',{get(){touched++;return Buffer.from(values.password);}});
    const proxy=new Proxy(memoryFile(),{get(){touched++;throw new Error('OUTPUT_PROXY_CALLBACK');},getOwnPropertyDescriptor(){touched++;throw new Error('OUTPUT_PROXY_CALLBACK');}});
    const cases=[{rows:[],reason:'OUTPUT_ROWS_SHAPE',index:null,type:'UNKNOWN',count:null},
      {rows:Array(2049).fill(['x',memoryFile()]),reason:'OUTPUT_ROWS_SHAPE',index:null,type:'UNKNOWN',count:null},
      {rows:[['x',memoryFile(),'extra']],reason:'OUTPUT_ROWS_SHAPE',index:0,type:'UNKNOWN',count:1},
      {rows:[['x'.repeat(1025),memoryFile()]],reason:'PATH_BOUND',index:0,type:'UNKNOWN',count:1},
      {rows:[['x'.repeat(1020),memoryFile()]],reason:'PATH_BOUND',index:0,type:0,count:1},
      {rows:[['x',getter]],reason:'FILE_RECORD',index:0,type:0,count:1},{rows:[['x',proxy]],reason:'FILE_RECORD',index:0,type:'UNKNOWN',count:1},
      {rows:[['x',memoryFile('x',2)]],reason:'FILE_TYPE',index:0,type:2,count:1},
      {rows:[['x',{...memoryFile(),contents:values.password}]],reason:'MEMORY_CONTENTS',index:0,type:0,count:1},
      {rows:[['x',{...memoryFile(),hash:()=>values.access}]],reason:'FILE_RECORD',index:0,type:0,count:1},
      {rows:[['x',{origin:'disk',type:0,inputPath:values.password}]],reason:'DISK_INPUT',index:0,type:0,count:1},
      {rows:[['A.js',memoryFile()],['a.js',memoryFile()]],reason:'ALIAS',index:1,type:0,count:2}];
    for(const key of ['\\\\host\\x','\\root','C:\\x','C:relative','media\\..\\x','media\\%2e%2e\\x','media\\\\fonts\\x','media\\font.\\x',
      '/absolute','//host/x','media/../x','media/%2e%2e/x','bad\ud800','a\\b/c.js',values.password+'%'])cases.push({rows:[[key,memoryFile()]],reason:'OUTPUT_KEY',index:0,type:'UNKNOWN',count:1});
    if(process.platform==='win32')for(const rows of [[['media\\fonts\\x.woff2',memoryFile('x',1)],['media/fonts/x.woff2',memoryFile('x',1)]],
      [['browser\\main.js',memoryFile('x',4)],['main.js',memoryFile()]]])cases.push({rows,reason:'ALIAS',index:1,type:rows[1][1].type,count:2});
    for(const item of cases){let calls=0,notified;const sdkModule={emitFilesToDisk:function(files,callback){calls++;return Promise.all(files.map(callback));}};
      const observer=createPrivacyOutputObserver({directory,inputs,sdkModule,version:'21.2.7',onFailure(_error,reason){notified=reason;}});
      producerReject(()=>sdkModule.emitFilesToDisk(item.rows,()=>Promise.resolve()));const reason=observer.failure();
      assert.ok(calls===0&&reason===notified&&reason.reason===item.reason&&reason.rowIndex===item.index&&reason.type===item.type&&reason.count===item.count
        &&Reflect.ownKeys(reason).length===4&&Object.isFrozen(reason)&&!JSON.stringify(reason).includes(values.password),'OUTPUT_GUARD_REASON_OR_CONTEXT_WRONG');
      producerReject(()=>observer.restore(()=>false));assert.ok(observer.failure()===reason,'OUTPUT_FIRST_REASON_REPLACED');observer.restore(()=>true);
    }assert.ok(touched===0,'OUTPUT_GUARD_CALLED_GETTER_OR_PROXY');
  });
});

test('QA83-F2 bounded fingerprint reason reaches ONLY the negative producer and never resolves a dispatcher UNKNOWN',async()=>{
  await withProducerInputs(async({directory,inputs})=>{
    let module,observer,calls=0;const f=applicationBuildFixture({execute:async function*(){module.emitFilesToDisk([['../'+values.password,memoryFile()]],()=>Promise.resolve());yield {success:true};}}),load=f.dependencies.loadSdk;
    f.dependencies.verifyDirectory=async()=>{};f.dependencies.loadSdk=async(life,diagnostic)=>{diagnostic.bindInputs(inputs);
      module={emitFilesToDisk:function(files,callback){calls++;return Promise.all(files.map(callback));}};
      observer=createPrivacyOutputObserver({directory,inputs,sdkModule:module,version:'21.2.7',onFailure:diagnostic.outputFailed});diagnostic.bindObserver(observer);return load(life,diagnostic);};
    const cap=createPrivacyApplicationBuild({directory,privacyBuild:true},f.dependencies);await cap.settlement;const negative=cap.producerResult(),detail=negative.diagnostics.outputGuard;
    telemetrySafe(negative.diagnostics);assert.ok(!negative.complete&&negative.closed&&negative.code==='OUTPUT_MANIFEST'&&negative.producerManifest===null&&calls===0
      &&detail===observer.failure()&&detail.reason==='OUTPUT_KEY'&&detail.rowIndex===0&&detail.type==='UNKNOWN'&&detail.count===1,'OUTPUT_NEGATIVE_REASON_LOST_OR_PASSED');
    const unknown=observeProducer(directory,inputs,function(files,callback){return undefined;});producerReject(()=>unknown.module.emitFilesToDisk([['x',memoryFile()]],()=>Promise.resolve()));
    const first=unknown.observer.failure();producerReject(()=>unknown.observer.restore(()=>true));assert.ok(first.reason==='OUTPUT_DISPATCH'&&first.rowIndex===null&&first.count===1
      &&unknown.observer.failure()===first&&unknown.observer.status().pending&&!unknown.observer.status().restored,'OUTPUT_REASON_FORGAVE_UNKNOWN'); // Fake creator made no IO; no actual closure claimed.
  });
});

// QA84-F2: real own Node HTTP peers deliberately do NOT reuse sockets. Still no SDK import/build.
function closedAgentGet(origin,target='/',method='GET') {
  return new Promise((resolve,reject)=>{let ended=false,closed=false,result;const hash=createHash('sha256'),uri=new URL(origin);
    const finish=()=>{if(ended&&closed)resolve(result);};
    const request=http.request({hostname:'127.0.0.1',port:uri.port,path:target,method,agent:false},response=>{
      let bytes=0;response.on('data',chunk=>{bytes+=chunk.length;hash.update(chunk);});response.on('error',()=>reject(new Error('HTTP_TEST_RESPONSE_ERROR')));response.once('aborted',()=>reject(new Error('HTTP_TEST_TRUNCATED')));
      response.on('end',()=>{ended=true;result={status:response.statusCode,headers:response.headers,bytes,sha256:hash.digest('hex'),connectionClosed:true};finish();});
    });request.once('close',()=>{closed=true;finish();});request.on('error',()=>reject(new Error('HTTP_TEST_REQUEST_ERROR')));request.end();
  });
}

test('QA84-F2 agent:false GET712 then HEAD CSS JS and repeated complete connection closes never poison the owner',async()=>{
  await withApplicationFixture('connection-close',async({create,apiOrigin,runDir})=>{
    const app=create();await app.ready;const origin=app.origin();await app.build(apiOrigin);
    for(let round=0;round<2;round++)for(const [target,method,mime]of [['/','GET','text/html'],['/','HEAD','text/html'],['/styles.css','GET','text/css'],['/main.js','GET','text/javascript'],['/main.js','HEAD','text/javascript']]){
      const relative=target==='/'?'index.html':target.slice(1),bytes=await readFile(path.join(runDir,'application/dist/browser',relative));
      const response=await closedAgentGet(origin,target,method);assert.ok(response.connectionClosed&&response.status===200&&response.headers['content-type'].startsWith(mime)
        &&response.headers['cache-control']==='no-store'&&Number(response.headers['content-length'])===bytes.length&&response.bytes===(method==='HEAD'?0:bytes.length)
        &&(method==='HEAD'||response.sha256===createHash('sha256').update(bytes).digest('hex')),'HTTP_AGENT_FALSE_COMPLETE_RESPONSE');
      if(target==='/')assert.ok(bytes.length===712,'HTTP_AGENT_FALSE_FIXTURE_SIZE');
      assert.ok(app.summary().code==='OK'&&app.summary().servable&&!Object.hasOwn(app.summary(),'httpDiagnostic'),'HTTP_COMPLETE_CLOSE_POISONED_OWNER');
    }
    assert.ok(await app.verify(),'HTTP_AGENT_FALSE_SOURCE_VERIFY');await app.close();assert.ok(app.summary().closed&&app.summary().verified
      &&app.summary().openFiles===0&&app.summary().openStreams===0&&app.summary().openSockets===0,'HTTP_AGENT_FALSE_PHYSICAL_CLOSE');
  });
});

test('QA84-F2 real incomplete peer abort waits its admitted read and FD; read error and revoked gate remain sticky with bounded diagnostics',async()=>{
  for(const fault of ['abort','read','gate'])await withApplicationFixture('connection-close',async({create,runDir,apiOrigin})=>{
    let app,admitted=true;const blocked=deferred(),release=deferred(),fdClosed=deferred(),partial=deferred();
    const target=path.join(runDir,'application/dist/browser/main.js'),state={handle:null,totalRead:0,streamReads:0,closes:0,received:0};
    const fileIo={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags){const handle=await open(file,flags);
      if(file!==target||state.handle||!app?.summary().servable)return handle;state.handle=handle;const size=Number((await handle.stat({bigint:true})).size);
      return {stat:options=>handle.stat(options),async read(buffer,offset,length,position){
        if(fault==='read')throw Object.assign(new Error(values.password),{code:'EIO'});
        const streaming=state.totalRead>=size,result=await handle.read(buffer,offset,length,position);state.totalRead+=result.bytesRead;
        if(streaming&&++state.streamReads===2){blocked.resolve();await release.promise;}return result;},
        async close(){state.closes++;await handle.close();fdClosed.resolve();}};}};
    app=create({admitApi:async()=>admitted},{fileIo});await app.ready;const origin=app.origin();await app.build(apiOrigin);
    if(fault==='abort'){
      const uri=new URL(origin),client=http.get({hostname:'127.0.0.1',port:uri.port,path:'/main.js',agent:false},response=>{
        response.on('error',()=>{});response.once('data',chunk=>{state.received+=chunk.length;response.pause();partial.resolve();void blocked.promise.then(()=>client.destroy());});response.resume();});
      client.on('error',()=>{});const clientClosed=new Promise(resolve=>client.once('close',resolve));
      try{await Promise.all([blocked.promise,partial.promise,clientClosed]);const observing=await app.close();
        assert.ok(state.received>0&&state.received<2097169&&!observing.closed&&observing.openFiles===1&&!observing.verified,'HTTP_ABORT_ADMITTED_FD_RELEASED');
      }finally{client.destroy();release.resolve();}
      assert.ok(!await app.verify(),'HTTP_ABORT_VERIFIED');
    }else{if(fault==='gate')admitted=false;await closedAgentGet(origin,'/main.js').catch(()=>null);if(fault==='read')await fdClosed.promise;await app.close();}
    await app.close();await app.verify();if(state.handle){await fdClosed.promise;await applicationFdClosed(state.handle);assert.ok(state.closes===1,'HTTP_ERROR_FD_DOUBLE_CLOSE');}
    const summary=app.summary(),diagnostic=summary.httpDiagnostic,text=JSON.stringify(diagnostic);
    assert.ok(summary.closed&&summary.code!=='OK'&&!summary.verified&&!summary.servable&&summary.openFiles===0&&summary.openStreams===0&&summary.openSockets===0
      &&diagnostic&&text.length<1024&&!Object.values(values).some(value=>text.includes(value))&&!text.includes('main.js'),'HTTP_ERROR_DIAGNOSTIC_OR_CLOSE');
    assert.ok(diagnostic.expectedBytes===2097169&&diagnostic.sentBytes>=0&&diagnostic.sentBytes<diagnostic.expectedBytes,'HTTP_ERROR_BYTE_ACCOUNTING');
    if(fault==='abort')assert.ok(diagnostic.stage==='RESPONSE'&&diagnostic.aborted&&diagnostic.streamClose&&!diagnostic.streamEnd&&diagnostic.responseClose&&!diagnostic.responseFinish,'HTTP_ABORT_TERMINALS_FORGIVEN');
    if(fault==='read')assert.ok(diagnostic.stage==='PRE_READ'&&diagnostic.errorCode==='EIO','HTTP_READ_SOURCE_ERROR_LOST');
    if(fault==='gate')assert.ok(diagnostic.stage==='GATE'&&state.handle===null,'HTTP_REVOKED_GATE_OPENED_FILE');
  });
});

// A8a control receiver/channel below are labelled private fakes; standby application HTTP is genuine own Node, never SDK/Java.
function setupReferences(runId,originals){const peer=deferred(),bootstrap=deferred(),state={allowed:true,stopped:false,channels:0,auth:0,channelClosed:false};
  const options={runId,operation:'11111111-1111-4111-8111-111111111111',nodeResource:'22222222-2222-4222-8222-222222222222',jvmResource:'33333333-3333-4333-8333-333333333333',originals,
    receiver:{controlHash:'a'.repeat(64),bootstrapAllowed:async()=>state.allowed,stopped:async()=>state.stopped,close:async()=>{}},
    wire:{send:async value=>bootstrap.resolve(value),next:()=>peer.promise,healthy:()=>true}};
  const deliver=extra=>peer.resolve({schema:1,run:runId,operation:options.operation,nodeResource:options.nodeResource,jvmResource:options.jvmResource,caseId:'AUTH_MAIL',stage:'BOOTSTRAP_ONLY',port:45123,session:'44444444-4444-4444-8444-444444444444',...extra});
  const channel=answer=>cfg=>{state.channels++;assert.ok(cfg.binding.resource===options.jvmResource&&cfg.binding.resource!==options.nodeResource&&cfg.binding.nonce.length===43,'SETUP_BINDING_NAMESPACE');
    return {ready:Promise.resolve(),wire:()=>({send:async value=>{state.auth++;assert.ok(Object.keys(value).length===5&&value.nonce===cfg.binding.nonce,'SETUP_AUTH_NOT_FIVE');},next:async()=>answer}),
      endIncomplete:async()=>{}, // Fake intentionally does NOT assert physical EOF; the previous negative oracle stays unchanged.
      close:async()=>{state.channelClosed=true;},summary:()=>({socketClosed:state.channelClosed,peerEnded:false,writeFinished:state.channelClosed})};};
  return {options,state,peer,bootstrap:bootstrap.promise,deliver,channel};
}
test('A8a standalone Node standby before private bootstrap and after single setup never builds or fakes A5 EOF/flow PASS',async()=>{
  await withApplicationFixture('normal',async({runId,originals})=>{const refs=setupReferences(runId,originals),cap=createPrivacyBrowserSetup(refs.options,
      {createChannel:refs.channel({schema:1,ok:true,caseId:'AUTH_MAIL',stage:'BOOTSTRAP_ONLY',apiOrigin:'http://127.0.0.1:45124'})});
    try{assert.ok(JSON.stringify(cap)==='{}','SETUP_CAP_JSON_AUTHORITY');await cap.ready;const boot=await refs.bootstrap;
      assert.ok(/^[A-Za-z0-9_-]{43}$/.test(boot.nonce)&&boot.caseId==='AUTH_MAIL'&&boot.stage==='BOOTSTRAP_ONLY'&&boot.nodeResource!==boot.jvmResource,'SETUP_PRIVATE_BOOTSTRAP');
      refs.deliver();const summary=await cap.done;assert.ok(summary.setupObserved&&summary.standbyObserved&&summary.closed&&summary.applicationClosed&&summary.channelClosed
        &&!summary.channelEof&&!summary.controlPassed&&!summary.passed&&summary.stage==='FLOW_NOT_IMPLEMENTED'&&refs.state.auth===1&&!originals.summary().builderAttempted,'SETUP_FAKE_EOF_OR_BUILD');
    }finally{refs.deliver();await cap.close();}
  });
});
test('A8a wrong peer stage resource case or live FD gate rejects before TCP; bad single setup cannot become accepted',async()=>{
  for(const fault of ['resource','stage','gate','case','answer'])await withApplicationFixture('normal',async({runId,originals})=>{
    const refs=setupReferences(runId,originals),cap=createPrivacyBrowserSetup(refs.options,{createChannel:refs.channel({schema:1,ok:true,caseId:'AUTH_MAIL',stage:'TOKENS',apiOrigin:'http://127.0.0.1:45124'})});
    try{await cap.ready;if(fault==='gate')refs.state.allowed=false;
      refs.deliver(fault==='resource'?{jvmResource:refs.options.nodeResource}:fault==='stage'?{stage:'TOKENS'}:fault==='case'?{caseId:'SESSION'}:{});
      const s=await cap.done;assert.ok(s.closed&&!s.setupObserved&&!s.controlPassed&&!s.passed&&refs.state.channels===(fault==='answer'?1:0),'SETUP_FOREIGN_PEER_ADMITTED');
    }finally{refs.deliver();await cap.close();}
  });
});
test('A8a denied receiver is zero factory effects; close before peer seals late admission and an unreturned factory stays UNKNOWN',async()=>{
  const runId='20261025090000000-11111111-1111-4111-8111-111111111111',refs=setupReferences(runId,createPrivacyBrowserOriginals());let calls=0;refs.state.allowed=false;
  const denied=createPrivacyBrowserSetup(refs.options,{createApplication(){calls++;throw new Error('SETUP_TEST_FACTORY');}});await denied.done;
  assert.ok(calls===0&&denied.summary().closed&&!denied.summary().controlPassed,'SETUP_DENIED_FACTORY_EFFECT');
  refs.state.allowed=true;const unknown=createPrivacyBrowserSetup(refs.options,{createApplication(){calls++;throw new Error('SETUP_TEST_UNRETURNED');}});await unknown.done;
  assert.ok(calls===1&&!unknown.summary().closed&&!unknown.summary().passed,'SETUP_UNKNOWN_CREATOR_BECAME_CLOSED');
  await withApplicationFixture('normal',async({runId,originals})=>{const pending=setupReferences(runId,originals),cap=createPrivacyBrowserSetup(pending.options);await cap.ready;
    await cap.close();pending.deliver();await cap.done;assert.ok(cap.summary().closed&&!cap.summary().setupObserved&&pending.state.channels===0,'SETUP_LATE_PEER_STARTED_CHANNEL');});
});
test('AR74-F2 actual entry poller has ONE pending read/callback across repeated ticks and seals late stop authority before FD close',async()=>{
  const stopped=deferred(),allowed=deferred();let reads=0,checks=0,stops=0,scheduled=0,task=null;
  const receiver={stopped:()=>{reads++;return stopped.promise;},bootstrapAllowed:()=>{checks++;return allowed.promise;}};
  const schedule=(callback,ms)=>{assert.ok(ms===100&&task===null,'SETUP_POLLER_TIMER_QUEUE');scheduled++;task=callback;return callback;},cancel=callback=>{if(task===callback)task=null;};
  const cap=watchPrivacySetupControl(receiver,async()=>{stops++;},{schedule,cancel}),tick=task;task=null;tick();for(let n=0;n<40;n++)tick();
  assert.ok(reads===1&&checks===0&&scheduled===1&&task===null&&cap.summary().pending&&!cap.summary().scheduled,'SETUP_PENDING_POLL_ENQUEUED_WORK');
  stopped.resolve(false);await new Promise(resolve=>setImmediate(resolve));for(let n=0;n<40;n++)tick();
  assert.ok(reads===1&&checks===1&&scheduled===1&&cap.summary().pending,'SETUP_PENDING_SECOND_READ_MULTIPLIED');
  let joined=false;const close=cap.close().then(()=>{joined=true;});await Promise.resolve();assert.ok(!joined&&cap.summary().sealed&&cap.summary().pending,'SETUP_PENDING_IO_FABRICATED_CLOSED');
  allowed.resolve(false);await close;tick();assert.ok(stops===0&&reads===1&&checks===1&&scheduled===1&&!cap.summary().pending&&!cap.summary().scheduled,'SETUP_LATE_RESULT_ACTED_AFTER_SEAL');
  assert.ok(!Object.hasOwn(cap.summary(),'fdClosed')&&!Object.hasOwn(cap.summary(),'sourceEof'),'SETUP_POLL_METADATA_CLAIMED_SOURCE_EOF');
  const held=deferred(),entered=deferred();task=null;stops=0;
  const active=watchPrivacySetupControl({stopped:async()=>true,bootstrapAllowed:async()=>{throw new Error('SETUP_UNEXPECTED_READ');}},async()=>{stops++;entered.resolve();await held.promise;},{schedule,cancel});
  const fire=task;task=null;fire();await entered.promise;for(let n=0;n<40;n++)fire();let done=false;const finishing=active.close().then(()=>{done=true;});await Promise.resolve();
  assert.ok(stops===1&&!done&&active.summary().pending&&active.summary().stopObserved&&!active.summary().scheduled,'SETUP_STOP_CALLBACK_ABANDONED');
  held.resolve();await finishing;assert.ok(done&&stops===1&&!active.summary().pending&&!active.summary().scheduled,'SETUP_STOP_DRAIN_NOT_REAL');
  const lateError=deferred();let lateActions=0;task=null;
  const failing=watchPrivacySetupControl({stopped:()=>lateError.promise,bootstrapAllowed:async()=>true},async()=>{lateActions++;},{schedule,cancel});
  const faultTick=task;task=null;faultTick();const sealed=failing.close();lateError.reject(new Error('SETUP_FAKE_READ_FAILURE'));await sealed;
  assert.ok(failing.summary().readFailed&&failing.summary().sealed&&!failing.summary().pending&&lateActions===0,'SETUP_SEAL_ERASED_IO_FAILURE_OR_REGRANTED_AUTHORITY');
});

test('PF01 setup half-close observes real Node TCP FIN EOF and close without browser terminal ACK or full completion',async()=>{
  await withPeer('setup-normal',async({open,stats})=>{
    let browserChecks=0;const channel=open({afterBrowserClosed:async()=>{browserChecks++;return false;}});await channel.ready;
    await channel.wire().send(binding());const reply=await channel.wire().next(5000);
    assert.ok(reply.stage==='BOOTSTRAP_ONLY','SETUP_TCP_SINGLE_REPLY');
    const first=channel.endIncomplete();assert.ok(first===channel.endIncomplete(),'SETUP_EOF_NOT_IDEMPOTENT');await first;
    const s=channel.summary();assert.ok(s.peerEnded&&s.writeFinished&&s.socketClosed&&!s.hadError&&s.source.ended&&!s.source.failed
      &&s.source.queuedCount===0&&s.source.bufferedBytes===0&&!s.source.pendingRead&&!s.terminalAck&&!s.complete&&s.code==='CLOSED_EARLY'
      &&s.phase==='CLOSED_INCOMPLETE'&&stats.auth===1&&stats.terminals===0&&stats.registrations===0&&browserChecks===0,'SETUP_EOF_FABRICATED_FLOW_COMPLETION');
    await channel.close();assert.ok(!channel.summary().complete&&!channel.summary().terminalAck,'SETUP_CLEANUP_UPGRADED_TO_BROWSER_PASS');
  });
});
test('PF01 setup partial frame missing peer FIN and pending transaction reject without manufacturing EOF or terminal ACK',async()=>{
  for(const mode of ['setup-partial','setup-no-eof'])await withPeer(mode,async({open,stats})=>{
    const channel=open();await channel.ready;await channel.wire().send(binding());
    if(mode==='setup-partial'){
      // A full reply can resolve before a later TCP data event carries the partial prefix.
      // Both read outcomes are valid; rejection is mandatory AFTER that actual prefix is observed.
      try{await channel.wire().next(5000);}catch(error){assert.ok(fixed(error,'PRIVACY_BROWSER_CHANNEL_INVALID'),'SETUP_PARTIAL_READ_ERROR_NOT_FIXED');}
      const deadline=performance.now()+1000;
      while(channel.summary().code==='OK'&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
      const observed=channel.summary();assert.ok(observed.source?.bufferedBytes===2&&observed.code!=='OK','SETUP_PARTIAL_PREFIX_NOT_OBSERVED');
    }else await channel.wire().next(5000);
    await channelRejected(()=>channel.endIncomplete());const s=channel.summary();
    assert.ok(!s.complete&&!s.terminalAck&&stats.terminals===0&&(mode!=='setup-no-eof'||!s.peerEnded),'SETUP_UNOBSERVED_EOF_ACCEPTED');
  });
  await withPeer('setup-normal',async({open,stats})=>{
    const channel=open();await channel.ready;await channel.wire().send(binding());
    await channelRejected(()=>channel.endIncomplete());assert.ok(!channel.summary().complete&&!channel.summary().terminalAck&&stats.terminals===0,'SETUP_PENDING_TRANSACTION_BYPASSED');
  });
});

test('PF01 setup composes actual Node standby HTTP and TCP EOF with explicit fake control refs and never builds or passes AUTH_MAIL',async()=>{
  await withApplicationFixture('normal',async({runId,originals,apiOrigin})=>{
    const refs=setupReferences(runId,originals),peers=new Set(),closed=[],jobs=[];let auth=0,unexpected=false,cap;
    const session='44444444-4444-4444-8444-444444444444';
    const server=net.createServer({allowHalfOpen:true},peer=>{
      peers.add(peer);closed.push(new Promise(resolve=>peer.once('close',resolve)));peer.on('error',()=>{});
      peer.on('end',()=>{if(!peer.writableEnded)peer.end();});const frames=privateFrames(peer);
      jobs.push((async()=>{
        const frame=await frames.next(1000),expected={run:runId,operation:refs.options.operation,resource:refs.options.jvmResource,session,nonce:cap.nonceRef()};
        assert.ok(Object.keys(frame).length===5&&Object.keys(expected).every(key=>frame[key]===expected[key]),'SETUP_NODE_PEER_AUTH');auth++;
        await frames.send({schema:1,ok:true,caseId:'AUTH_MAIL',stage:'BOOTSTRAP_ONLY',apiOrigin});
      })().catch(()=>{unexpected=true;peer.destroy();}));
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    try{
      cap=createPrivacyBrowserSetup(refs.options);await cap.ready;const boot=await refs.bootstrap;
      assert.ok((await applicationGet(boot.origin)).status===503,'SETUP_COMPOSED_STANDBY_MISSING');
      refs.deliver({port:server.address().port,session});const result=await cap.done;
      assert.ok(result.setupObserved&&result.standbyObserved&&result.applicationClosed&&result.channelClosed&&result.channelEof&&result.channelFinished&&result.closed
        &&result.controlPassed&&result.expectedIncomplete&&!result.passed&&result.code==='OK'&&result.stage==='FLOW_NOT_IMPLEMENTED'
        &&auth===1&&!unexpected&&!originals.summary().builderAttempted,'SETUP_COMPOSITION_FABRICATED_FLOW_OR_CLOSURE');
    }finally{
      refs.deliver();await cap?.close();for(const peer of peers)if(!peer.destroyed)peer.destroy();await Promise.all(closed);await Promise.all(jobs);
      await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
      assert.ok(!server.listening&&!unexpected,'SETUP_NODE_PEER_NOT_CLOSED');
    }
  });
});

// A8b: genuine application owner/FS/HTTP and registry; builder Worker/SDK + Java wire are EXPLICIT FAKES.
function buildInputWire(transform=ack=>ack) {
  const f=wireFixture(),next=f.wire.next;
  f.wire.next=async timeout=>{
    if(f.state.last.op!=='inputs-complete')return next(timeout);
    assert.ok(timeout===5000&&Object.keys(f.state.last).length===7,'BUILD_MILESTONE_SHAPE_OR_DEADLINE');
    if(f.state.phaseWait)await f.state.phaseWait;
    return transform({schema:1,ok:true,caseId:'AUTH_MAIL',phase:'TOKENS'});
  };return f;
}
async function buildInputs(cap){for(const kind of ['email','password','body'])await cap.input(kind,values[kind]);}
async function buildInputRejected(work){let failed=false;try{await work();}catch(error){failed=fixed(error,'PRIVACY_BUILD_INPUTS_INVALID');}assert.ok(failed,'BUILD_INPUT_FAILURE_NOT_FIXED');}
test('A8b same owner probe compares actual bounded GET hash and HEAD length with its verified producer index, not caller metadata',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,primary,runId})=>{
    const app=create();await app.ready;await app.build(apiOrigin);
    const expected=await readFile(path.join(path.dirname(primary),'application/dist/browser/index.html'));
    const result=await app.probeIndex();
    assert.ok(Object.isFrozen(result)&&result.scope==='OWN_INDEX_GET_HEAD_ONLY'&&result.size===expected.length
      &&result.sha256===createHash('sha256').update(expected).digest('hex')&&app.summary().requests===2,'BUILD_INDEX_EXPECTATION_NOT_OWNER_BOUND');
    assert.ok(await app.verify()&&app.summary().openFiles===0&&app.summary().openStreams===0,'BUILD_PROBE_FD_NOT_CLOSED');
    assert.throws(()=>createPrivacyBuildInputControl({wire:buildInputWire().wire,capture:new PrivacyBrowserCapture(),binding:{...binding(),run:runId},application:{...app}}),
      error=>fixed(error,'PRIVACY_BUILD_INPUTS_ADMISSION'),'BUILD_FAKE_APPLICATION_PROOF_ACCEPTED');
  });
});
test('A8b index probe rejects forged body header length MIME cache and aborted response even with status200, then closes its own clients',async()=>{
  for(const mode of ['body-hash','head-size','mime','cache','aborted'])await withApplicationFixture('normal',async({create,apiOrigin,state})=>{
    let intercept=false;
    const app=create({}, {createServer:handler=>{
      const server=http.createServer((req,res)=>{
        if(!intercept){handler(req,res);return;}
        const text='<html>fixture application</html>',body=mode==='body-hash'?'x'.repeat(Buffer.byteLength(text)):text;
        res.writeHead(200,{'Content-Type':mode==='mime'?'text/plain':'text/html; charset=utf-8','Cache-Control':mode==='cache'?'public':'no-store',
          'Content-Length':Buffer.byteLength(text)+(mode==='head-size'&&req.method==='HEAD'?1:0)});
        if(mode==='aborted'){res.write('short');res.socket.destroy();}else res.end(body);
      });state.servers.push(server);return server;
    }});await app.ready;await app.build(apiOrigin);intercept=true;
    await applicationReject(()=>app.probeIndex());await app.close();await app.verify();
    assert.ok(app.summary().code!=='OK'&&app.summary().closed&&app.summary().openFiles===0&&app.summary().openSockets===0,'BUILD_PROBE_ERROR_OR_CLIENT_CLOSE_ERASED');
  });
});
test('A8b phase control uses one real registry reference, three private INPUTS then local owner probes and exact authenticated milestone ACK, never C3 PASS',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,state,runId})=>{
    const app=create();await app.ready;
    const capture=new PrivacyBrowserCapture(),wire=buildInputWire(),phaseAck=deferred(),sent=deferred();wire.state.phaseWait=phaseAck.promise;
    wire.state.send=frame=>{if(frame.op==='inputs-complete')sent.resolve();};
    const control=createPrivacyBuildInputControl({wire:wire.wire,capture,binding:{...binding(),run:runId},application:app});
    await buildInputs(control);assert.ok(capture.secretSummary().values===3&&!capture.secretSummary().sealed&&!capture.captureSummary().sourceComplete,'BUILD_FAKE_C2_OR_SIX_KINDS');
    await app.build(apiOrigin);const pending=control.completeInputs();await sent.promise;
    assert.ok(control.status().phase==='INPUTS'&&control.status().pending&&wire.state.sends===4&&state.workers===1,'BUILD_PHASE_BEFORE_ACK_OR_DUPLICATE_BUILDER');
    phaseAck.resolve();await pending;
    const status=control.status();assert.ok(status.phase==='TOKENS'&&status.inputs===3&&status.tokenRegistrations===0&&status.c3==='INCOMPLETE'
      &&!status.passed&&!status.controlPassed&&capture.secretSummary().values===3&&!capture.secretSummary().sealed,'BUILD_INFRA_BECAME_PRIVACY_PASS');
    for(const kind of ['email','password','body'])assert.ok(!JSON.stringify(status).includes(values[kind]),'BUILD_REPORT_EXPOSED_INPUT');
    await buildInputRejected(()=>control.input('access',values.access));assert.ok(wire.state.sends===4,'BUILD_TOKEN_AFTER_MILESTONE_SENT');
  });
});
test('A8b source-fixed input ordering milestone readiness exact ACK and retained pending work reject without late phase admission',async()=>{
  for(const mode of ['wrong-kind','early-hito','no-build','bad-ack','ack-schema','ack-case','ack-phase','ack-getter','closed-owner','stopped','concurrent','revoked-after-probe'])await withApplicationFixture('normal',async({create,apiOrigin,runId})=>{
    let apiAllowed=true,touched=false;const app=create({admitApi:async origin=>apiAllowed&&origin===apiOrigin});await app.ready;const capture=new PrivacyBrowserCapture(),wire=buildInputWire(ack=>{
      if(mode==='bad-ack')return {...ack,extra:true};if(mode==='ack-schema')return {...ack,schema:'1'};
      if(mode==='ack-case')return {...ack,caseId:'SESSION'};if(mode==='ack-phase')return {...ack,phase:'INPUTS'};
      if(mode==='ack-getter')Object.defineProperty(ack,'ok',{get(){touched=true;return true;}});return ack;
    });
    const control=createPrivacyBuildInputControl({wire:wire.wire,capture,binding:{...binding(),run:runId},application:app});
    if(mode==='wrong-kind')await buildInputRejected(()=>control.input('access',values.access));
    else if(mode==='early-hito')await buildInputRejected(()=>control.completeInputs());
    else if(mode==='concurrent'){
      const held=deferred(),started=deferred();wire.state.send=async()=>{started.resolve();await held.promise;};
      const pending=control.input('email',values.email);const observed=pending.then(()=>false,error=>fixed(error,'PRIVACY_BUILD_INPUTS_INVALID'));
      await started.promise;await buildInputRejected(()=>control.input('password',values.password));
      assert.ok(control.status().pending,'BUILD_CONCURRENT_REJECTION_LOST_RETAINED_WORK');held.resolve();assert.ok(await observed,'BUILD_LATE_INPUT_REOPENED_CONTROL');
    }else{
      await buildInputs(control);if(mode!=='no-build')await app.build(apiOrigin);
      if(mode==='closed-owner')await app.close();if(mode==='stopped')control.stop();
      if(mode==='revoked-after-probe'){
        const held=deferred(),sent=deferred();wire.state.phaseWait=held.promise;wire.state.send=frame=>{if(frame.op==='inputs-complete')sent.resolve();};
        const pending=control.completeInputs();const observed=buildInputRejected(()=>pending);await sent.promise;apiAllowed=false;held.resolve();await observed;
      }else await buildInputRejected(()=>control.completeInputs());
    }
    const status=control.status();assert.ok(status.phase==='INPUTS'&&status.tokenRegistrations===0&&!status.passed&&!status.controlPassed&&status.c3==='INCOMPLETE'&&!touched,'BUILD_REJECTED_PHASE_OR_C3_ACCEPTED');
  });
});

test('AR77-F1 genuine application from another run rejects before registry wire probe or milestone effects',async()=>{
  await withApplicationFixture('normal',async({create,runId,state})=>{
    const app=create();await app.ready; // Genuine capability/owner, not a clone or JSON summary.
    const capture=new PrivacyBrowserCapture(),wire=buildInputWire();
    const foreignRun=runId.slice(0,-1)+(runId.endsWith('0')?'1':'0');
    assert.ok(foreignRun!==runId,'BUILD_FOREIGN_RUN_FIXTURE_NOT_DISTINCT');
    assert.throws(()=>createPrivacyBuildInputControl({wire:wire.wire,capture,binding:{...binding(),run:foreignRun},application:app}),
      error=>fixed(error,'PRIVACY_BUILD_INPUTS_ADMISSION'),'BUILD_FOREIGN_GENUINE_OWNER_ACCEPTED');
    const registry=capture.secretSummary(),owner=app.summary();
    assert.ok(registry.values===0&&Object.values(registry.counts).every(count=>count===0)
      &&wire.state.sends===0&&wire.state.receives===0&&wire.state.healthCalls===0,'BUILD_FOREIGN_RUN_REGISTER_OR_WIRE_EFFECT');
    assert.ok(owner.code==='OK'&&owner.ready&&!owner.buildAttempted&&!owner.workerAttempted&&owner.requests===0
      &&state.workers===0,'BUILD_FOREIGN_RUN_PROBE_BUILD_OR_MILESTONE_EFFECT');
  });
});

// Joint Node composition SUT. TCP peer simulates Java; receiver/IPC and SDK Worker are explicit fakes, never native PF02.
async function jointBuildFixture(fault,action){
  await withApplicationFixture('normal',async({create,runId,originals,apiOrigin,state})=>{
    const refs=setupReferences(runId,originals),peers=new Set(),closes=[],jobs=[],counts=Object.fromEntries(keys.map(key=>[key,0]));
    let cap,registrations=0,milestones=0,peerEof=false,unexpected=false;
    const server=net.createServer({allowHalfOpen:true},peer=>{
      peers.add(peer);closes.push(new Promise(resolve=>peer.once('close',resolve)));peer.on('error',()=>{});
      const ended=new Promise(resolve=>{peer.once('end',()=>{peerEof=true;if(!peer.writableEnded)peer.end();resolve();});peer.once('close',resolve);}),frames=privateFrames(peer);
      const send=async value=>{if(fault!=='fragmented-ack')return frames.send(value);
        const bytes=Buffer.from(JSON.stringify(value)),header=Buffer.alloc(4),cut=Math.floor(bytes.length/2);header.writeUInt32BE(bytes.length);
        peer.write(Buffer.concat([header,bytes.subarray(0,cut)]));await new Promise(resolve=>setImmediate(resolve));
        return new Promise((resolve,reject)=>peer.write(bytes.subarray(cut),error=>error?reject(error):resolve()));};
      jobs.push((async()=>{
        const auth=await frames.next(1000),nonce=cap.nonceRef();
        assert.ok(Object.keys(auth).length===5&&auth.run===runId&&auth.resource===refs.options.jvmResource&&auth.nonce===nonce,'JOINT_AUTH_NAMESPACE');
        await send({schema:1,ok:true,caseId:'AUTH_MAIL',stage:fault==='setup-stage'?'BOOTSTRAP_ONLY':'BUILD_REGISTER_INPUTS',apiOrigin});
        if(fault==='setup-stage'){await ended;return;}
        for(const [index,kind]of ['EMAIL','PASSWORD','BODY'].entries()){
          const frame=await frames.next(1000);assert.ok(Object.keys(frame).length===11&&frame.run===runId&&frame.phase==='INPUTS'
            &&frame.op==='register-known'&&frame.seq===index+1&&frame.kind===kind&&typeof frame.value==='string','JOINT_INPUT_FRAME');
          registrations++;counts[kind]++;await send({schema:1,ok:true,seq:frame.seq,kind,counts:{...counts}});
        }
        const milestone=await frames.next(5000);assert.ok(Object.keys(milestone).length===7&&milestone.op==='inputs-complete'
          &&milestone.caseId==='AUTH_MAIL'&&milestone.run===runId&&state.workers===1,'JOINT_MILESTONE_NOT_AFTER_BUILD');milestones++;
        await send({schema:1,ok:true,caseId:'AUTH_MAIL',phase:fault==='phase-ack'?'INPUTS':'TOKENS'});await ended;
      })().catch(()=>{unexpected=true;peer.destroy();}));
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    try{
      cap=createPrivacyBrowserBuildRegistration(refs.options,{createApplication:options=>create(options,fault==='receipt-error'?{receipt:async()=>{throw Object.assign(new Error('PRIVATE_RECEIPT_ERROR_NOT_EXPORTED'),{code:'EIO'});}}:{})});await cap.ready;const boot=await refs.bootstrap;
      assert.ok(boot.stage==='BUILD_REGISTER_INPUTS'&&(await applicationGet(boot.origin)).status===503,'JOINT_BOOTSTRAP_NOT_STANDBY');
      refs.deliver({stage:'BUILD_REGISTER_INPUTS',port:server.address().port});
      await action({cap,originals,state,counts,finish:async()=>{const result=await cap.done;await Promise.all(jobs);return {result,registrations,milestones,peerEof,unexpected};}});
    }finally{
      refs.deliver();await cap?.close();for(const peer of peers)if(!peer.destroyed)peer.destroy();await Promise.all(closes);await Promise.all(jobs);
      await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));assert.ok(!server.listening,'JOINT_PEER_LISTENER_NOT_CLOSED');
    }
  });
}
test('PF02 joint Node component composes standby authenticated API three inputs one build owner GET HEAD milestone and real incomplete EOF, never privacy PASS',async()=>{
  for(const fault of ['normal','fragmented-ack'])await jointBuildFixture(fault,async({cap,originals,state,finish})=>{
    const {result:s,registrations,milestones,peerEof,unexpected}=await finish();
    assert.ok(s.code==='OK'&&s.setupObserved&&s.standbyObserved&&s.buildObserved&&s.phaseObserved&&s.inputs===3&&registrations===3&&milestones===1
      &&s.closed&&s.applicationClosed&&s.channelClosed&&s.channelEof&&s.channelFinished&&s.channelSourceClosed&&peerEof&&!unexpected&&state.workers===1,'JOINT_COMPONENT_INCOMPLETE');
    assert.ok(!s.passed&&!s.controlPassed&&s.result==='INCOMPLETE_PRIVACY'&&s.c3==='INCOMPLETE'&&!s.c3SourceComplete&&!s.c3KindsComplete
      &&s.tokenRegistrations===0&&s.functionalRegistrations===0&&!('sourceSafe'in s)&&!('transportVerified'in s),'JOINT_PARTIAL_C3_BECAME_PASS');
    for(const name of ['stdout','stderr'])originals.endWrapper(name);
    assert.ok(originals.checkBootstrapNonce(cap.nonceRef())&&originals.summary().builderComplete,'JOINT_ORIGINALS_NOT_CLOSED');
  });
});
test('PF02 joint component rejects wrong setup or phase ACK rather than treating known failure as expected C3 incompleteness',async()=>{
  for(const fault of ['setup-stage','phase-ack'])await jointBuildFixture(fault,async({finish,state})=>{
    const {result:s,registrations,milestones}=await finish();
    assert.ok(s.code!=='OK'&&!s.phaseObserved&&!s.passed&&!s.controlPassed&&s.c3==='INCOMPLETE'&&s.closed,'JOINT_KNOWN_FAILURE_FORGIVEN');
    assert.ok(fault==='setup-stage'?registrations===0&&milestones===0&&state.workers===0:registrations===3&&milestones===1&&state.workers===1,'JOINT_LATE_ADMISSION_AFTER_REJECTION');
  });
});
test('PF02 joint originals retain a nonce emitted by the fake builder and deny its check after real stream closure',async()=>{
  await jointBuildFixture('normal',async({cap,originals,state,finish})=>{
    await state.workerCreated;state.worker.stderr.write(cap.nonceRef());await finish();
    for(const name of ['stdout','stderr'])originals.endWrapper(name);
    assert.ok(!originals.checkBootstrapNonce(cap.nonceRef())&&!originals.healthy(),'JOINT_BUILDER_NONCE_NOT_CHECKED');
  });
});

test('QA90-F1 negative diagnostic retains actual pending await prefix first error and bounded counters without raw or getter access',async()=>{
  let time=10,touched=false;const d=createPrivacyApplicationDiagnostic(()=>time),held=deferred(),scope=d.scope('COPY_FILES');
  const pending=scope.wait('READ',()=>held.promise);scope.read(64);time=35;d.record('CLOSE_REQUESTED');
  const prefix=d.snapshot();assert.ok(prefix.stage==='COPY_FILES'&&prefix.operation==='READ'&&prefix.pending&&prefix.operationMs===25&&prefix.bytesRead===64
    &&prefix.trigger==='CLOSE_REQUESTED'&&prefix.errorCode==='UNKNOWN'&&prefix.waitMsByStage.COPY_FILES===25,'DIAG_PENDING_PREFIX_LOST');
  held.resolve();await pending;d.record('ERROR',Object.assign(new Error('PRIVATE_LATE_ERROR'),{code:'EIO'}));assert.equal(d.snapshot(),prefix);
  const e=createPrivacyApplicationDiagnostic(()=>time);await assert.rejects(e.wait('SOURCE_SNAPSHOT','TREE',async()=>{throw Object.assign(new Error('PRIVATE_ORIGINAL_ERROR'),{code:'EACCES'});}));
  const first=e.snapshot();e.record('ERROR',Object.assign(new Error('PRIVATE_SECOND_ERROR'),{code:'ENOSPC'}));
  assert.ok(first.errorCode==='EACCES'&&e.snapshot()===first&&!JSON.stringify(first).includes('PRIVATE'),'DIAG_ERROR_NOT_FIRST_OR_EXPOSED_RAW');
  const getter=createPrivacyApplicationDiagnostic(),error=new Error('PRIVATE_GETTER');Object.defineProperty(error,'code',{get(){touched=true;return 'EIO';}});getter.record('ERROR',error);
  assert.ok(!touched&&getter.snapshot().errorCode==='UNKNOWN','DIAG_ERROR_GETTER_CALLED');
  for(const changed of [{...first,path:'private'},{...first,stage:'FREE_STAGE'},{...first,bytesRead:214748364801},{...first,errorCode:'PRIVATE_ERROR'}])assert.throws(()=>projectPrivacyApplicationDiagnostic(changed));
});
test('QA90-F1 app receipt failure reaches strict Node END diagnostic, never a completed copy build or expected C3-only success',async()=>{
  await jointBuildFixture('receipt-error',async({finish,state})=>{
    const {result:s}=await finish(),diagnostic=s.applicationDiagnostic;
    assert.ok(s.code!=='OK'&&s.closed&&!s.buildObserved&&state.workers===0&&diagnostic.stage==='RECEIPT'&&diagnostic.operation==='RECEIPT'
      &&diagnostic.errorCode==='EIO'&&diagnostic.sourceFiles===0&&diagnostic.copiedFiles===0,'DIAG_RECEIPT_FAILURE_PREFIX_NOT_PROJECTED');
    const end=privacyBuildEnd({...s,originalsVerified:false,fdClosed:false});assert.ok(end.applicationDiagnostic.errorCode==='EIO'&&!end.passed&&!end.controlPassed,'DIAG_END_BECAME_PASS');
    assert.ok(Buffer.byteLength(JSON.stringify(end))<4096&&!JSON.stringify(end).includes('PRIVATE'),'DIAG_END_NOT_BOUNDED_OR_RAW');
  });
});

// Real, small fixture FS/HTTP; journal IO barriers wrap the SUT's own FD. No SDK/Java/Native execution.
function applicationJournalIo({holdWrite=false,holdClose=false,writeFailure=false,closeFailure=false}={}){
  const writing=deferred(),releaseWrite=deferred(),releaseClose=deferred(),closing=deferred(),settled=deferred();
  const state={opens:0,writes:0,syncs:0,closes:0,handle:null,physicalClosed:false,writing:writing.promise,closing:closing.promise,settled:settled.promise,
    release:()=>releaseWrite.resolve(),releaseClose:()=>releaseClose.resolve()};
  const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags,mode){
    if(path.basename(file)!=='application-diagnostic.json')return open(file,flags,mode);
    state.opens++;assert.equal(flags,'wx');assert.equal(mode,0o600);const handle=state.handle=await open(file,flags,mode);
    return {stat:options=>handle.stat(options),async writeFile(text,encoding){state.writes++;writing.resolve();if(holdWrite)await releaseWrite.promise;
      if(writeFailure)throw Object.assign(new Error(values.password),{code:'ENOSPC',cause:new Error(values.body)});
       return handle.writeFile(text,encoding);},async sync(){state.syncs++;await handle.sync();},async close(){state.closes++;closing.resolve();if(holdClose)await releaseClose.promise;
        if(closeFailure){settled.resolve();throw Object.assign(new Error(values.email),{code:'EACCES'});}
        await handle.close();state.physicalClosed=true;settled.resolve();}};
  }};
  return {io,state};
}
async function readApplicationJournal(runDir){
  const file=path.join(runDir,'application-diagnostic.json'),text=await readFile(file,'utf8'),value=JSON.parse(text),stat=await lstat(file);
  assert.ok(Buffer.byteLength(text)<=4096&&stat.isFile()&&!stat.isSymbolicLink(),'JOURNAL_NOT_BOUNDED_REGULAR');
  if(process.platform!=='win32')assert.equal(stat.mode&0o777,0o600);
  assert.deepEqual(Object.keys(value).sort(),['applicationDiagnostic','schema','scope']);assert.equal(value.schema,1);
  assert.equal(value.scope,'PARTIAL_APPLICATION_DIAGNOSTIC_NOT_RESULT');
  assert.deepEqual(value.applicationDiagnostic,projectPrivacyApplicationDiagnostic(value.applicationDiagnostic));
  for(const secret of [...Object.values(values),'PRIVATE_FIRST_ERROR',runDir,binding().nonce])assert.ok(!text.includes(secret),'JOURNAL_PRIVATE_DATA');
  for(const key of ['passed','closed','result','cleanup','path','url','nonce','message','stack','cause'])assert.ok(!Object.hasOwn(value,key),'JOURNAL_FINAL_AUTHORITY_OR_RAW');
  assert.deepEqual((await readdir(runDir)).sort(),['application','application-diagnostic.json','application-tmp','fixture-primary']);
  return {text,value};
}
test('partial journal persists first EIO before the original source FD close and lifecycle settle, then never rewrites',async()=>{
  await withApplicationFixture('normal',async({create,primary,runDir,apiOrigin,state:owner})=>{
    const journal=applicationJournalIo(),sourceClose=deferred(),releaseSource=deferred();let sourceHandle;
    const io={...journal.io,async open(file,flags,mode){const handle=await journal.io.open(file,flags,mode);
      if(file!==path.join(primary,'src/main.ts'))return handle;sourceHandle=handle;
      return {stat:options=>handle.stat(options),async read(){throw Object.assign(new Error('PRIVATE_FIRST_ERROR'),{code:'EIO'});},
        async close(){sourceClose.resolve();await releaseSource.promise;await handle.close();}};}};
    const app=create({}, {fileIo:io});await app.ready;
    await assert.rejects(readFile(path.join(runDir,'application-diagnostic.json')),error=>error.code==='ENOENT');
    let buildSettled=false;const build=applicationReject(()=>app.build(apiOrigin)).finally(()=>{buildSettled=true;});
    try{
      await sourceClose.promise;await journal.state.settled;
      const first=await readApplicationJournal(runDir),prefix=first.value.applicationDiagnostic;
      assert.ok(prefix.trigger==='ERROR'&&prefix.stage==='SOURCE_SNAPSHOT'&&prefix.operation==='READ'&&prefix.pending&&prefix.errorCode==='EIO');
      assert.ok(!buildSettled&&!app.summary().closed&&app.summary().openFiles===1&&owner.workers===0,'JOURNAL_WAITED_FOR_LIFECYCLE');
      assert.deepEqual(prefix,app.summary().applicationDiagnostic);assert.ok((await sourceHandle.stat()).isFile());
      releaseSource.resolve();await build;await app.close();await app.verify(); // A second VERIFY error cannot replace the first observation.
      assert.equal((await readApplicationJournal(runDir)).text,first.text);assert.equal(journal.state.opens,1);assert.equal(journal.state.writes,1);
      assert.equal(journal.state.syncs,1);assert.equal(journal.state.closes,1);assert.ok(journal.state.physicalClosed&&app.summary().closed);
    }finally{releaseSource.resolve();await build;}
  });
});
test('partial CLOSE_REQUESTED journal is durable while receipt remains pending; later EIO cannot turn it into a final result or rewrite it',async()=>{
  await withApplicationFixture('normal',async({create,runDir,apiOrigin})=>{
    const receipt=deferred(),entered=deferred(),journal=applicationJournalIo();
    const app=create({}, {fileIo:journal.io,receipt:()=>{entered.resolve();return receipt.promise;}});await app.ready;
    const build=applicationReject(()=>app.build(apiOrigin));await entered.promise;
    const close=app.close();
    try{
      await journal.state.settled;const first=await readApplicationJournal(runDir),prefix=first.value.applicationDiagnostic;
      assert.ok(prefix.trigger==='CLOSE_REQUESTED'&&prefix.stage==='RECEIPT'&&prefix.operation==='RECEIPT'&&prefix.pending&&prefix.errorCode==='UNKNOWN');
      assert.ok(!app.summary().closed&&!app.summary().verified,'JOURNAL_FABRICATED_PENDING_RESOURCE_CLOSE');
      receipt.reject(Object.assign(new Error('PRIVATE_FIRST_ERROR'),{code:'EIO'}));await build;await close;await app.verify();
      assert.equal((await readApplicationJournal(runDir)).text,first.text);assert.equal(journal.state.opens,1);assert.equal(journal.state.writes,1);
      assert.ok(app.summary().closed&&app.summary().code!=='OK'&&!app.summary().servable);
    }finally{receipt.resolve({actual:{}});await build;await close;await app.verify();}
  });
});
test('journal write failure is observed without replacing original EIO; physical close joins its own IO and never retries or invents FD closure',async()=>{
  for(const closeFailure of [false,true])await withApplicationFixture(closeFailure?'factory-unknown':'normal',async({create,runDir,apiOrigin})=>{
    const journal=applicationJournalIo({holdWrite:true,writeFailure:true,closeFailure});
    const app=create({}, {fileIo:journal.io,receipt:async()=>{throw Object.assign(new Error('PRIVATE_FIRST_ERROR'),{code:'EIO'});}});await app.ready;
    const build=applicationReject(()=>app.build(apiOrigin));
    try{
      await journal.state.writing;await build;
      assert.ok(!app.summary().closed&&app.summary().applicationDiagnosticJournal.state==='PENDING','JOURNAL_PENDING_WRITE_NOT_JOINED');
      journal.state.release();await journal.state.settled;await app.close();await app.verify();
      const s=app.summary();assert.equal(s.applicationDiagnostic.errorCode,'EIO');assert.equal(s.applicationDiagnosticJournal.state,'FAILED');
      assert.equal(s.applicationDiagnosticJournal.errorCode,'ENOSPC');assert.equal(s.code,'BUILD');
      assert.ok(!s.verified&&!s.servable&&s.closed===!closeFailure&&s.applicationDiagnosticJournal.closed===!closeFailure);
      assert.equal(journal.state.opens,1);assert.equal(journal.state.writes,1);assert.equal(journal.state.syncs,0);assert.equal(journal.state.closes,1);
      assert.equal(await readFile(path.join(runDir,'application-diagnostic.json'),'utf8'),''); // Failed provisional artifact is not blessed/repaired.
      if(closeFailure)assert.ok((await journal.state.handle.stat()).isFile(),'JOURNAL_CLOSE_FAILURE_LOST_OWN_REF');
      assert.ok(!JSON.stringify(s).includes('PRIVATE_FIRST_ERROR')&&!JSON.stringify(s).includes(values.password));
    }finally{journal.state.release();await build;await journal.state.settled;if(!journal.state.physicalClosed&&journal.state.handle)await journal.state.handle.close();}
    await applicationFdClosed(journal.state.handle);
    if(closeFailure)assert.ok(!app.summary().closed,'JOURNAL_EXTERNAL_FIXTURE_CLOSE_ADOPTED');
  });
});
test('nonempty successful app build and physical close create no negative journal or empty snapshot',async()=>{
  await withApplicationFixture('normal',async({create,runDir,apiOrigin})=>{
    const journal=applicationJournalIo(),app=create({}, {fileIo:journal.io});await app.ready;await app.build(apiOrigin);
    assert.ok(app.summary().copiedFiles>0&&app.summary().outputFiles>0&&await app.verify());await app.close();
    assert.ok(app.summary().closed&&app.summary().code==='OK'&&!Object.hasOwn(app.summary(),'applicationDiagnosticJournal'));
    assert.equal(journal.state.opens,0);assert.equal(journal.state.writes,0);
    await assert.rejects(readFile(path.join(runDir,'application-diagnostic.json')),error=>error.code==='ENOENT');
  });
});
test('partial journal wx refusal never adopts or overwrites an existing fixture file and preserves the original error',async()=>{
  await withApplicationFixture('normal',async({create,runDir,apiOrigin})=>{
    const file=path.join(runDir,'application-diagnostic.json'),original='own preexisting fixture, not diagnostic evidence';
    await writeFile(file,original,{flag:'wx',mode:0o600});const journal=applicationJournalIo();
    const app=create({}, {fileIo:journal.io,receipt:async()=>{throw Object.assign(new Error('PRIVATE_FIRST_ERROR'),{code:'EIO'});}});await app.ready;
    await applicationReject(()=>app.build(apiOrigin));await app.close();await app.verify();const s=app.summary();
    assert.equal(await readFile(file,'utf8'),original);assert.equal(s.applicationDiagnostic.errorCode,'EIO');
    assert.deepEqual(s.applicationDiagnosticJournal,{state:'FAILED',closed:true,errorCode:'EEXIST'});
    assert.ok(s.code!=='OK'&&s.closed&&!s.verified&&!s.servable);
    assert.equal(journal.state.opens,1);assert.equal(journal.state.writes,0);assert.equal(journal.state.closes,0);assert.equal(journal.state.handle,null);
  });
});
test('bounded close observation is not cached as physical settlement after the same retained journal finally closes',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin})=>{
    const journal=applicationJournalIo({holdWrite:true});
    const app=create({}, {fileIo:journal.io,receipt:async()=>{throw Object.assign(new Error('PRIVATE_FIRST_ERROR'),{code:'EIO'});}});await app.ready;
    const build=applicationReject(()=>app.build(apiOrigin));
    try{
      await journal.state.writing;await build;const pending=await app.close();
      assert.ok(!pending.closed&&pending.applicationDiagnosticJournal.state==='PENDING'&&!pending.verified,'JOURNAL_TIMEOUT_FABRICATED_SETTLEMENT');
      journal.state.release();assert.equal(await app.verify(),false); // Existing private owner barrier, not sleep/poll/a larger deadline.
      const settled=await app.close();assert.ok(settled.closed&&settled.applicationDiagnosticJournal.state==='WRITTEN'&&!settled.verified&&!settled.servable);
      assert.equal(settled.applicationDiagnostic.errorCode,'EIO');assert.equal(settled.code,'BUILD');
      assert.equal(journal.state.opens,1);assert.equal(journal.state.writes,1);assert.equal(journal.state.closes,1);
    }finally{journal.state.release();await build;await app.verify();}
  });
});

// Direct SAME file-owner SUT; real small fixture files/FDs. Trace only observes lifecycle or injects the labelled unlink race.
function applicationOpenTrace(handles,afterStep=async()=>{}){
  const state={opens:0,closes:0,resolves:0,bytesRead:0,files:0,slot:null,openError:null};
  const trace={read:bytes=>{state.bytesRead+=bytes;},file:()=>{state.files++;},async wait(operation,action){
    if(operation==='OPEN'){state.opens++;state.slot=[...handles][0];const resolve=state.slot.resolve;
      state.slot.resolve=()=>{state.resolves++;resolve();};}
    if(operation==='CLOSE_FD')state.closes++;
    try{const result=await action();await afterStep(operation,result);return result;}
    catch(error){if(operation==='OPEN')state.openError=error;throw error;}
  }};return {state,trace};
}
test('native open rejection after a real unlink race settles only NOT_CREATED, propagates the same error and never closes or retries',async()=>{
  await withApplicationFixture('normal',async({primary})=>{
    const file=path.join(primary,'src/main.ts'),handles=new Set();let stats=0,openerReads=0,substituteCalls=0;
    const f=applicationOpenTrace(handles,async operation=>{if(operation==='STAT'&&++stats===2)await rm(file);});
    // Getter is an explicit private-seam adversary: capture once, invoke that very builtin, never compare a later property value.
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),get open(){openerReads++;return openerReads===1?open:async()=>{substituteCalls++;throw new Error('NOT_THE_CAPTURED_OPENER');};}};
    await assert.rejects(__privacyApplicationFile(file,handles,{},io,f.trace),error=>error===f.state.openError&&error.code==='ENOENT');
    const slot=f.state.slot;
    assert.equal(openerReads,1);assert.equal(substituteCalls,0);assert.equal(f.state.opens,1);assert.equal(f.state.closes,0);assert.equal(f.state.resolves,1);
    assert.equal(handles.size,0);assert.equal(slot.handle,null);assert.equal(slot.closed,false);assert.equal(slot.notCreated,true);await slot.done;
  });
});
test('native opener returning a genuine FD still requires its original close on success and on a later quota rejection',async()=>{
  for(const mode of ['success','quota'])await withApplicationFixture('normal',async({primary})=>{
    const file=path.join(primary,'src/main.ts'),handles=new Set(),f=applicationOpenTrace(handles),bytes=await readFile(file);
    if(mode==='quota')await assert.rejects(__privacyApplicationFile(file,handles,{expectedSize:0},undefined,f.trace),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));
    else{const row=await __privacyApplicationFile(file,handles,{},undefined,f.trace);assert.equal(row.size,bytes.length);assert.equal(row.sha256,createHash('sha256').update(bytes).digest('hex'));}
    const slot=f.state.slot;assert.ok(slot.handle&&slot.closed&&!slot.notCreated);await applicationFdClosed(slot.handle);
    assert.equal(f.state.opens,1);assert.equal(f.state.closes,1);assert.equal(f.state.resolves,1);assert.equal(handles.size,0);await slot.done;
  });
});
test('custom factory creating an FD then throwing without returning it stays UNKNOWN even with genuine ENOENT or EIO Error codes',async()=>{
  for(const code of ['ENOENT','EIO'])await withApplicationFixture('normal',async({primary})=>{
    const file=path.join(primary,'src/main.ts'),handles=new Set(),f=applicationOpenTrace(handles),original=Object.assign(new Error('PRIVATE_FACTORY_ERROR'),{code});let leaked,opens=0;
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(...args){opens++;leaked=await open(...args);throw original;}};
    try{
      await assert.rejects(__privacyApplicationFile(file,handles,{},io,f.trace),error=>error===original);
      const slot=f.state.slot;let settled=false;void slot.done.then(()=>{settled=true;});await Promise.resolve();
      assert.ok(handles.has(slot)&&slot.handle===null&&!slot.closed&&!slot.notCreated&&!settled);assert.ok((await leaked.stat()).isFile());
      assert.equal(opens,1);assert.equal(f.state.opens,1);assert.equal(f.state.closes,0);assert.equal(f.state.resolves,0);
      await leaked.close();await applicationFdClosed(leaked);await Promise.resolve();
      assert.ok(handles.has(slot)&&!slot.closed&&!settled,'FACTORY_EXTERNAL_CLOSE_ADOPTED');
    }finally{if(leaked)try{await leaked.stat();await leaked.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  });
});
test('observed handle read error closes once; close error retains the same FD barrier without retry or external-close adoption',async()=>{
  for(const fault of ['read','close'])await withApplicationFixture('normal',async({primary})=>{
    const file=path.join(primary,'src/main.ts'),handles=new Set(),f=applicationOpenTrace(handles),original=Object.assign(new Error('PRIVATE_FD_ERROR'),{code:'EIO'});let handle,opens=0,closes=0;
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(...args){opens++;handle=await open(...args);
      return {stat:options=>handle.stat(options),read:(...args)=>{if(fault==='read')throw original;return handle.read(...args);},async close(){closes++;if(fault==='close')throw original;await handle.close();}};}};
    try{
      await assert.rejects(__privacyApplicationFile(file,handles,{},io,f.trace),error=>error===original);
      const slot=f.state.slot;let settled=false;void slot.done.then(()=>{settled=true;});await Promise.resolve();
      assert.equal(opens,1);assert.equal(closes,1);assert.equal(f.state.opens,1);assert.equal(f.state.closes,1);assert.ok(slot.handle&&!slot.notCreated);
      if(fault==='read'){assert.ok(slot.closed&&settled);assert.equal(handles.size,0);assert.equal(f.state.resolves,1);await slot.done;await applicationFdClosed(handle);}
      else{assert.ok(handles.has(slot)&&!slot.closed&&!settled);assert.equal(f.state.resolves,0);assert.ok((await handle.stat()).isFile());
        await handle.close();await applicationFdClosed(handle);await Promise.resolve();assert.ok(handles.has(slot)&&!slot.closed&&!settled,'FD_EXTERNAL_CLOSE_ADOPTED');assert.equal(closes,1);}
    }finally{if(handle)try{await handle.stat();await handle.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  });
});

// COPY_FILES SUT only: real small own FS; gates/IO delays/errors are explicit private Node fakes, never SDK/Native PF02.
async function withCopyFilesFixture(action,count=8){
  await withApplicationFixture('normal',async({runDir})=>{
    const source=path.join(runDir,'pool-source'),target=path.join(runDir,'pool-target'),files=new Map(),handles=new Set();await mkdir(source);await mkdir(target);
    for(let index=0;index<count;index++){const name=`f${index}.bin`,bytes=Buffer.from('pool-fixture-'+index+'-'.repeat(index));await writeFile(path.join(source,name),bytes,{flag:'wx'});
      files.set(name,{size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),identity:await lstat(path.join(source,name),{bigint:true})});}
    await action({source,target,files,handles});
  });
}
test('COPY_FILES uses one global pool4, handles out-of-order completions and returns original expected order with unchanged hashes and sizes',async()=>{
  await withCopyFilesFixture(async({source,target,files,handles})=>{
    const releases=Array.from({length:8},deferred),copied=Array.from({length:8},deferred),four=deferred(),completed=[];let active=0,max=0,calls=0;
    const copy=async(from,to,flags)=>{const index=Number(path.basename(from).slice(1,-4));calls++;max=Math.max(max,++active);if(calls===4)four.resolve();
      try{await releases[index].promise;assert.equal(flags,constants.COPYFILE_EXCL);await copyFile(from,to,flags);completed.push(index);copied[index].resolve();}finally{active--;}};
    const diagnostic=createPrivacyApplicationDiagnostic(),work=__privacyCopyApplicationFiles(files,source,target,handles,diagnostic,async()=>{},()=>true,undefined,copy);void work.catch(()=>{});
    try{
      await four.promise;assert.equal(calls,4);assert.equal(max,4);
      for(const index of [3,2,1,0]){releases[index].resolve();await copied[index].promise;}
      assert.deepEqual(completed,[3,2,1,0]);for(const release of releases)release.resolve();const rows=await work;
      assert.deepEqual(rows.map(([name])=>name),[...files.keys()]);assert.equal(calls,8);assert.equal(max,4);assert.equal(handles.size,0);
      for(const [name,row]of rows){const wanted=files.get(name);assert.equal(row.size,wanted.size);assert.equal(row.sha256,wanted.sha256);
        assert.equal(createHash('sha256').update(await readFile(path.join(source,name))).digest('hex'),wanted.sha256);
        assert.equal(createHash('sha256').update(await readFile(path.join(target,name))).digest('hex'),wanted.sha256);}
      diagnostic.record('CLOSE_REQUESTED');assert.equal(diagnostic.snapshot().copiedFiles,8);assert.equal(diagnostic.snapshot().copiedBytes,[...files.values()].reduce((sum,row)=>sum+row.size,0));
    }finally{for(const release of releases)release.resolve();await work.catch(()=>{});}
  });
});
test('COPY_FILES first peer error stops new copies, drains admitted FDs and retains an unconfirmed close without adopting external cleanup',async()=>{
  for(const unknownClose of [false,true])await withCopyFilesFixture(async({source,target,files,handles})=>{
    const reads=Array.from({length:4},deferred),fourReads=deferred(),negative=deferred(),native=new Map(),closes=new Map();let copying=0,held=0,settled=false;
    const original=Object.assign(new Error('PRIVATE_POOL_READ'),{code:'EIO'}),diagnostic=createPrivacyApplicationDiagnostic(undefined,()=>negative.resolve());
    const io={lstat,allocate:size=>{assert.ok(size<=65536);return Buffer.allocUnsafe(size);},async open(file,flags){const index=Number(path.basename(file).slice(1,-4)),handle=await open(file,flags);native.set(index,handle);
      return {stat:options=>handle.stat(options),async read(...args){if(++held===4)fourReads.resolve();await reads[index].promise;return handle.read(...args);},
        async close(){closes.set(index,(closes.get(index)??0)+1);if(unknownClose&&index===1)throw Object.assign(new Error('PRIVATE_POOL_CLOSE'),{code:'EACCES'});await handle.close();}};}};
    const work=__privacyCopyApplicationFiles(files,source,target,handles,diagnostic,async()=>{},()=>true,io,async(...args)=>{copying++;return copyFile(...args);});void work.then(()=>{settled=true;},()=>{settled=true;});
    try{
      await fourReads.promise;reads[0].reject(original);await negative.promise;const prefix=diagnostic.snapshot();
      assert.ok(prefix.operation==='READ'&&prefix.stage==='COPY_FILES'&&prefix.errorCode==='EIO'&&prefix.pending);assert.equal(copying,4);assert.ok(!settled,'POOL_DID_NOT_DRAIN_ADMITTED_IO');
      for(const read of reads)read.resolve();await assert.rejects(work,error=>error===original);assert.equal(copying,4);assert.equal(diagnostic.snapshot(),prefix);
      assert.equal(closes.size,4);for(const count of closes.values())assert.equal(count,1);assert.equal(handles.size,unknownClose?1:0);
      if(unknownClose){const slot=[...handles][0];let done=false;void slot.done.then(()=>{done=true;});await native.get(1).close();await applicationFdClosed(native.get(1));await Promise.resolve();
        assert.ok(handles.has(slot)&&!slot.closed&&!done,'POOL_UNKNOWN_CLOSE_ADOPTED');}
      else for(const handle of native.values())await applicationFdClosed(handle);
    }finally{for(const read of reads)read.resolve();await work.catch(()=>{});for(const handle of native.values())try{await handle.stat();await handle.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  });
});
test('COPY_FILES cancellation during admitted gates permits no late copy and does not admit the rest of the queue',async()=>{
  await withCopyFilesFixture(async({source,target,files,handles})=>{
    const four=deferred(),release=deferred(),diagnostic=createPrivacyApplicationDiagnostic();let active=true,gates=0,copies=0;
    const work=__privacyCopyApplicationFiles(files,source,target,handles,diagnostic,async()=>{if(++gates===4)four.resolve();await release.promise;},()=>active,undefined,async(...args)=>{copies++;return copyFile(...args);});void work.catch(()=>{});
    try{await four.promise;diagnostic.record('CLOSE_REQUESTED');const prefix=diagnostic.snapshot();active=false;release.resolve();
      await assert.rejects(work,error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));assert.equal(gates,4);assert.equal(copies,0);assert.equal(handles.size,0);
      assert.ok(prefix.trigger==='CLOSE_REQUESTED'&&prefix.operation==='GATE'&&prefix.pending);assert.equal(diagnostic.snapshot(),prefix);
    }finally{active=false;release.resolve();await work.catch(()=>{});}
  });
});
test('COPY_FILES rejects aggregate byte or file N+1 quota before any job gate copy or allocation, not four separate source budgets',async()=>{
  // Synthetic metadata solely to exercise preflight; never claims these rows were admitted by a native source snapshot.
  const bytes=new Map([['a',{size:2147483648}],['b',{size:1}]]),count=new Map();for(let n=0;n<=100000;n++)count.set(String(n),{size:0});
  for(const files of [bytes,count]){let effects=0;const handles=new Set(),io={open:async()=>{effects++;throw new Error();},lstat:async()=>{effects++;throw new Error();},allocate:()=>{effects++;throw new Error();}};
    await assert.rejects(__privacyCopyApplicationFiles(files,'unused','unused',handles,createPrivacyApplicationDiagnostic(),async()=>{effects++;},()=>true,io,async()=>{effects++;}),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));
    assert.equal(effects,0);assert.equal(handles.size,0);}
});
test('diagnostic forks retain real ancestor and failing-job frame or oldest pending leaf, with per-stage union wall time and one immutable publication',async()=>{
  for(const trigger of ['ERROR','CLOSE_REQUESTED']){
    let time=0,published=0,a,b;const holdA=deferred(),holdB=deferred(),original=Object.assign(new Error('PRIVATE_FORK_ERROR'),{code:'EIO'}),d=createPrivacyApplicationDiagnostic(()=>time,()=>{published++;});
    const outer=d.wait('SOURCE_SNAPSHOT','TREE',async()=>{const first=d.fork(),second=d.fork();time=5;a=first.wait('COPY_FILES','READ',()=>holdA.promise);
      time=10;b=second.wait('COPY_FILES','STAT',()=>holdB.promise);return Promise.allSettled([a,b]);});
    try{time=20;if(trigger==='ERROR'){holdA.reject(original);await assert.rejects(a,error=>error===original);}else d.record('CLOSE_REQUESTED');
      const prefix=d.snapshot();assert.ok(prefix.trigger===trigger&&prefix.stage==='COPY_FILES'&&prefix.operation==='READ'&&prefix.pending);
      assert.equal(prefix.elapsedMs,20);assert.equal(prefix.operationMs,15);assert.equal(prefix.waitMsByStage.COPY_FILES,15);assert.equal(prefix.waitMsByStage.SOURCE_SNAPSHOT,20);
      assert.equal(prefix.errorCode,trigger==='ERROR'?'EIO':'UNKNOWN');assert.deepEqual(projectPrivacyApplicationDiagnostic(prefix),prefix);
      time=30;holdA.resolve();holdB.resolve();await outer;d.record('ERROR',Object.assign(new Error('PRIVATE_LATE_FORK'),{code:'ENOSPC'}));assert.equal(d.snapshot(),prefix);assert.equal(published,1);
    }finally{holdA.resolve();holdB.resolve();await outer;}
  }
});

// Finite SMALL native fixture oracle for the old unsorted DFS result only; no duplicated security/admission algorithm.
async function finiteTreeRows(directory){
  const files=new Map(),dirs=new Set(['']),dirIds=new Map();let entries=0,bytes=0;
  const walk=async(folder,relative)=>{const stat=await lstat(folder);dirIds.set(relative,{dev:stat.dev,ino:stat.ino});
    for(const entry of await readdir(folder,{withFileTypes:true})){entries++;const name=relative?relative+'/'+entry.name:entry.name,file=path.join(folder,entry.name);
      if(entry.isDirectory()){dirs.add(name);await walk(file,name);}else{const data=await readFile(file);bytes+=data.length;files.set(name,{size:data.length,sha256:createHash('sha256').update(data).digest('hex')});}}
  };await walk(directory,'');return {files,dirs,dirIds,entries,bytes};
}
async function withTreeFilesFixture(action){
  await withApplicationFixture('normal',async({runDir,primary})=>{
    const directory=path.join(runDir,'tree-source');await mkdir(directory);
    for(const folder of ['','z','a','a/deep']){if(folder)await mkdir(path.join(directory,...folder.split('/')));
      for(let n=0;n<5;n++)await writeFile(path.join(directory,...folder.split('/').filter(Boolean),`f${n}.bin`),'tree-'+folder+'-'+n,{flag:'wx'});}
    await action({directory,runDir,primary,handles:new Set()});
  });
}
test('Tree16 is ONE global traversal window across directories; reversed file completions retain native unsorted DFS maps IDs bytes and entries',async()=>{
  await withTreeFilesFixture(async({directory,handles})=>{
    const baseline=await finiteTreeRows(directory),release=Array.from({length:20},deferred),closed=Array.from({length:20},deferred),sixteen=deferred(),completed=[];
    let opens=0,live=0,max=0;const native=[];
    const io={lstat,allocate:size=>{assert.ok(size<=65536);return Buffer.allocUnsafe(size);},async open(file,flags){const index=opens++,handle=await open(file,flags);native.push(handle);max=Math.max(max,++live);if(live===16)sixteen.resolve();
      return {stat:options=>handle.stat(options),async read(...args){await release[index].promise;return handle.read(...args);},async close(){await handle.close();live--;completed.push(index);closed[index].resolve();}};}};
    const d=createPrivacyApplicationDiagnostic(),work=d.wait('PREPARED_VERIFY','TREE',()=>__privacyApplicationTree(directory,handles,false,100000,2147483648,baseline.files,io,d.scope('PREPARED_VERIFY')));void work.catch(()=>{});
    try{
      await sixteen.promise;assert.equal(opens,16);assert.equal(max,16);assert.equal(handles.size,16);
      for(let n=15;n>=0;n--){release[n].resolve();await closed[n].promise;}assert.deepEqual(completed,Array.from({length:16},(_,n)=>15-n));
      for(const r of release)r.resolve();const tree=await work;
      assert.deepEqual([...tree.files].map(([name,row])=>[name,{size:row.size,sha256:row.sha256}]),[...baseline.files]);
      assert.deepEqual([...tree.dirs],[...baseline.dirs]);assert.deepEqual([...tree.dirIds],[...baseline.dirIds]);assert.equal(tree.bytes,baseline.bytes);assert.equal(tree.entries,baseline.entries);
      assert.equal(opens,20);assert.equal(max,16);assert.equal(live,0);assert.equal(handles.size,0);
      const again=await __privacyApplicationTree(directory,handles,false,tree.entries,tree.bytes,tree.files);assert.deepEqual([...again.files.keys()],[...tree.files.keys()]); // Fresh post-close traversal is not sealed.
    }finally{for(const r of release)r.resolve();await work.catch(()=>{});for(const handle of native)try{await handle.stat();await handle.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  });
});
test('Tree16 primary filters preserve old root-entry accounting and exact admitted DFS order without sorting readdir',async()=>{
  await withTreeFilesFixture(async({primary,handles})=>{
    await writeFile(path.join(primary,'ignored-root.bin'),'excluded input',{flag:'wx'});const baseline=await finiteTreeRows(primary);
    const names=new Set(['angular.json','package.json','package-lock.json','tsconfig.json','tsconfig.app.json','src/main.ts','src/environments/environment.development.ts','public/asset.txt','node_modules/pkg/index.js']);
    const dirs=new Set(['','src','src/environments','public','node_modules','node_modules/pkg']),tree=await __privacyApplicationTree(primary,handles,true);
    const wanted=[...baseline.files].filter(([name])=>names.has(name));assert.deepEqual([...tree.files].map(([name,row])=>[name,{size:row.size,sha256:row.sha256}]),wanted);
    assert.deepEqual([...tree.dirs],[...baseline.dirs].filter(name=>dirs.has(name)));assert.deepEqual([...tree.dirIds],[...baseline.dirIds].filter(([name])=>dirs.has(name)));
    assert.equal(tree.entries,15);assert.equal(tree.bytes,wanted.reduce((sum,[,row])=>sum+row.size,0));assert.equal(handles.size,0);
  });
});
test('Tree16 global quotas and unexpected path reject before extra file IO; depth symlink hardlink and global casefold aliases remain negative',async()=>{
  await withTreeFilesFixture(async({directory,runDir,handles})=>{
    for(const [entries,bytes,expected]of [[0,2147483648,undefined],[100000,0,undefined],[100000,2147483648,new Map()]]){
      let opens=0,allocations=0;const io={lstat,allocate:size=>{allocations++;return Buffer.allocUnsafe(size);},async open(...args){opens++;return open(...args);}};
      await assert.rejects(__privacyApplicationTree(directory,handles,false,entries,bytes,expected,io),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));
      assert.equal(opens,0);assert.equal(allocations,0);assert.equal(handles.size,0);
    }
    const baseline=await finiteTreeRows(directory),first=[...baseline.files][0];let allocations=0,opens=0;
    const io={lstat,allocate:size=>{allocations++;return Buffer.allocUnsafe(size);},async open(...args){opens++;return open(...args);}};
    await assert.rejects(__privacyApplicationTree(directory,handles,false,100000,first[1].size,undefined,io),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));
    assert.ok(opens<=1&&allocations<=1);assert.equal(handles.size,0); // N+1 authentic observed bytes, not sixteen independent budgets.
    const deep=path.join(runDir,'tree-depth');await mkdir(deep);let folder=deep;for(let n=0;n<65;n++){folder=path.join(folder,'d');await mkdir(folder);}
    await assert.rejects(__privacyApplicationTree(deep,handles),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));assert.equal(handles.size,0);
    const linked=path.join(runDir,'tree-linked'),target=path.join(runDir,'tree-link-target');await mkdir(linked);await mkdir(target);await symlink(target,path.join(linked,'link'),'junction');
    await assert.rejects(__privacyApplicationTree(linked,handles),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));assert.equal(handles.size,0);
    const hard=path.join(runDir,'tree-hard');await mkdir(hard);await writeFile(path.join(hard,'a'),'own hardlink');await link(path.join(hard,'a'),path.join(hard,'b'));
    await assert.rejects(__privacyApplicationTree(hard,handles),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));assert.equal(handles.size,0);
    // Distinct native Unicode names, SAME JS casefold, including on case-insensitive NTFS (no host case-sensitivity setting).
    const aliases=path.join(runDir,'tree-aliases');await mkdir(aliases);const upper='\u0130.txt',lower='i\u0307.txt';assert.equal(upper.toLowerCase(),lower.toLowerCase());
    await writeFile(path.join(aliases,upper),'alias1',{flag:'wx'});await writeFile(path.join(aliases,lower),'alias2',{flag:'wx'});
    assert.notEqual((await lstat(path.join(aliases,upper),{bigint:true})).ino,(await lstat(path.join(aliases,lower),{bigint:true})).ino);
    await assert.rejects(__privacyApplicationTree(aliases,handles),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));assert.equal(handles.size,0);
  });
});
test('Tree16 failure or cancellation drains all admitted FDs, stops late admission and preserves an UNKNOWN close plus the correct diagnostic fork',async()=>{
  for(const fault of ['read','close-unknown','cancel'])await withTreeFilesFixture(async({directory,handles})=>{
    const release=Array.from({length:16},deferred),sixteen=deferred(),negative=deferred(),native=[],closes=[];let opens=0,reads=0,settled=false,active=true;
    const original=Object.assign(new Error('PRIVATE_TREE_READ'),{code:'EIO'}),d=createPrivacyApplicationDiagnostic(undefined,()=>negative.resolve());
    const io={lstat,allocate:size=>{assert.ok(size<=65536);return Buffer.allocUnsafe(size);},async open(file,flags){const index=opens++,handle=await open(file,flags);native[index]=handle;
      return {stat:options=>handle.stat(options),async read(...args){if(++reads===16)sixteen.resolve();await release[index].promise;return handle.read(...args);},
        async close(){closes[index]=(closes[index]??0)+1;if(fault==='close-unknown'&&index===1)throw Object.assign(new Error('PRIVATE_TREE_CLOSE'),{code:'EACCES'});await handle.close();}};}};
    const work=d.wait('PREPARED_VERIFY','TREE',()=>__privacyApplicationTree(directory,handles,false,100000,2147483648,undefined,io,d.scope('PREPARED_VERIFY'),()=>active));void work.then(()=>{settled=true;},()=>{settled=true;});
    try{
      await sixteen.promise;if(fault==='cancel'){d.record('CLOSE_REQUESTED');active=false;}else release[0].reject(original);await negative.promise;const prefix=d.snapshot();
      assert.ok(prefix.stage==='PREPARED_VERIFY'&&prefix.operation==='READ'&&prefix.pending);assert.ok(!settled);assert.equal(opens,16);
      for(const r of release)r.resolve();await assert.rejects(work,error=>fault==='cancel'?fixed(error,'PRIVACY_APPLICATION_INVALID'):error===original);
      assert.equal(opens,16);assert.equal(closes.length,16);for(const count of closes)assert.equal(count,1);assert.equal(d.snapshot(),prefix);assert.deepEqual(projectPrivacyApplicationDiagnostic(prefix),prefix);
      assert.equal(prefix.errorCode,fault==='cancel'?'UNKNOWN':'EIO');assert.equal(handles.size,fault==='close-unknown'?1:0);
      if(fault==='close-unknown'){const slot=[...handles][0];let done=false;void slot.done.then(()=>{done=true;});await native[1].close();await applicationFdClosed(native[1]);await Promise.resolve();assert.ok(handles.has(slot)&&!slot.closed&&!done,'TREE_EXTERNAL_CLOSE_ADOPTED');}
      else for(const handle of native)await applicationFdClosed(handle);
    }finally{active=false;for(const r of release)r.resolve();await work.catch(()=>{});for(const handle of native)try{await handle.stat();await handle.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  });
});
test('allocation context belongs to the admitted file FD, not another still-active peer; scratch and text allocations remain attributed',async()=>{
  await withApplicationFixture('normal',async({primary})=>{
    const target=path.join(primary,'src/main.ts'),peer=path.join(primary,'public/asset.txt'),race=applicationFileRace(target,{at:'read'});
    const entered=deferred(),release=deferred(),handles=new Set(),events=[];let targetSettled=false;
    const io={...race.io,async open(file,flags){const handle=await race.io.open(file,flags);if(file!==target)return handle;
      return {...handle,async read(...args){entered.resolve();await release.promise;return handle.read(...args);}};},
      allocate(size,file){events.push({size,file,targetActive:race.state.active,openFiles:handles.size});return race.io.allocate(size,file);}};
    const work=__privacyApplicationFile(target,handles,{},io);void work.then(()=>{targetSettled=true;},()=>{targetSettled=true;});
    try{
      await entered.promise;const peerBytes=await readFile(peer);assert.ok(peerBytes.length>race.state.accepted);
      const row=await __privacyApplicationFile(peer,handles,{text:true},io);
      assert.equal(row.text,peerBytes.toString('utf8'));assert.equal(row.sha256,createHash('sha256').update(peerBytes).digest('hex'));
      assert.ok(!targetSettled&&race.state.active);assert.equal(handles.size,1);assert.equal(race.state.allocations,1);
      assert.deepEqual(events.map(event=>event.file),[target,peer,peer]);assert.equal(events[0].size,race.state.accepted);
      for(const event of events.slice(1)){assert.equal(event.size,peerBytes.length);assert.ok(event.targetActive&&event.openFiles===2);}
      release.resolve();await assert.rejects(work,error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));
      assert.ok(race.state.sameInode&&race.state.changed&&race.state.reads===1&&race.state.requested===race.state.accepted
        &&race.state.allocations===1&&race.state.closes===1&&race.state.physicalClosed&&!race.state.active);
      assert.equal(handles.size,0);await applicationFdClosed(race.state.handle);assert.equal(events.length,3);
    }finally{release.resolve();await work.catch(()=>{});}
  });
});

// Genuine app/FS/HTTP owners; SDK Worker is the existing explicit fake. No Native PF02/SDK execution here.
test('one retained full owner close joins physical work final crypto verification and journal without re-running IO; explicit verify still detects later drift',async()=>{
  await withApplicationFixture('normal',async({create,primary,runDir,apiOrigin,state})=>{
    let measuring=false,journals=0;const counts=new Map(),source=path.join(primary,'node_modules/pkg/index.js'),copy=path.join(runDir,'application/node_modules/pkg/index.js');
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags,mode){if(measuring){if(flags==='wx')journals++;else counts.set(file,(counts.get(file)??0)+1);}return open(file,flags,mode);}};
    const app=create({}, {fileIo:io});await app.ready;await app.build(apiOrigin);const before=state.receiptCalls;measuring=true;
    const complete=app.awaitClosed();assert.equal(app.awaitClosed(),complete);assert.equal(app.awaitClosed(),complete);assert.equal(JSON.stringify(app),'{}');
    await Promise.all([complete,app.awaitClosed(),app.awaitClosed()]);const after=Object.fromEntries(counts);
    assert.ok(app.summary().closed&&app.summary().verified&&app.summary().code==='OK'&&!app.summary().servable);
    assert.equal(state.receiptCalls,before+1);assert.equal(counts.get(source),1);assert.equal(counts.get(copy),1);assert.equal(journals,0);
    await app.close();await app.close();await app.awaitClosed();assert.deepEqual(Object.fromEntries(counts),after);assert.equal(state.receiptCalls,before+1);
    await writeFile(source,'explicit later fixture drift');assert.equal(await app.verify(),false); // Requested NEW proof, not a cached closed snapshot.
    assert.ok(app.summary().closed&&!app.summary().verified&&app.summary().code!=='OK');assert.equal(counts.get(source),2);assert.equal(counts.get(copy),2);assert.equal(journals,1);
    const negative=Object.fromEntries(counts),receiptAfterDrift=state.receiptCalls;assert.equal(app.awaitClosed(),complete);await app.awaitClosed();const view=await app.close();
    assert.ok(!view.verified&&view.code!=='OK');assert.deepEqual(Object.fromEntries(counts),negative);assert.equal(state.receiptCalls,receiptAfterDrift);assert.equal(journals,1);
  });
});
test('RAW close already settled does not time out a retained final verification FD; all observers still await the same complete proof',async()=>{
  await withApplicationFixture('normal',async({create,runDir,apiOrigin,state})=>{
    const target=path.join(runDir,'application/dist/browser/index.html'),held=deferred(),release=deferred();let closingPhase=false,opens=0,closes=0,joined=false;
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags,mode){const handle=await open(file,flags,mode);if(file!==target||!closingPhase)return handle;opens++;
      return {stat:options=>handle.stat(options),async read(...args){held.resolve();await release.promise;return handle.read(...args);},async close(){closes++;await handle.close();}};}};
    const app=create({}, {fileIo:io});await app.ready;await app.build(apiOrigin);const receipts=state.receiptCalls;closingPhase=true;
    let views=0;const firstView=app.close(),complete=app.awaitClosed();void firstView.then(()=>{views++;});void complete.then(()=>{joined=true;});
    try{
      await held.promise;assert.ok(state.servers.every(server=>!server.listening));assert.ok(!joined&&!app.summary().closed&&app.summary().openFiles>=1);
      const secondView=app.close();void secondView.then(()=>{views++;});
      await new Promise(resolve=>setTimeout(resolve,75)); // Hold a real post-physical FD beyond the UNCHANGED 50ms RAW observer.
      assert.ok(!joined&&views===0&&!app.summary().closed&&app.summary().code==='OK'&&!app.summary().servable);
      assert.equal(app.awaitClosed(),complete);assert.equal(app.awaitClosed(),complete);assert.equal(opens,1);assert.equal(closes,0);assert.equal(state.receiptCalls,receipts);
      release.resolve();const [first,second]=await Promise.all([firstView,secondView,complete,app.awaitClosed()]);const settled=await app.close();
      assert.ok(joined&&views===2&&first.closed&&second.closed&&settled.closed&&settled.verified&&settled.code==='OK'&&settled.openFiles===0);assert.equal(opens,1);assert.equal(closes,1);assert.equal(state.receiptCalls,receipts+1);
      await app.close();await app.awaitClosed();assert.equal(opens,1);assert.equal(state.receiptCalls,receipts+1);
    }finally{release.resolve();await complete;}
  });
});
test('setup joins its genuine owner twice without duplicating the final receipt or turning nominal incomplete C3 into privacy PASS',async()=>{
  await jointBuildFixture('normal',async({cap,state,finish})=>{
    const {result:s}=await finish();
    // Initial receipt, pre-worker, post-worker, post GET+HEAD proof, ONE mandatory final close verification.
    assert.equal(state.receiptCalls,5);assert.ok(s.closed&&s.applicationClosed&&s.buildObserved&&s.code==='OK');
    assert.ok(!s.passed&&!s.controlPassed&&s.c3==='INCOMPLETE'&&!s.c3SourceComplete&&!s.c3KindsComplete&&s.result==='INCOMPLETE_PRIVACY');
    await cap.close();await cap.close();assert.equal(state.receiptCalls,5);
  });
});
test('a supplied fake app method or closed metadata cannot substitute for the same-owner private full-close barrier',async()=>{
  await withApplicationFixture('normal',async({runId,originals})=>{
    const refs=setupReferences(runId,originals);let fakeBarrierReads=0,closes=0;
    const fake={ready:Promise.resolve(),origin:()=> 'http://127.0.0.1:45124',close:async()=>{closes++;},summary:()=>({closed:true,buildAttempted:true,verified:true,code:'OK'})};
    Object.defineProperty(fake,'awaitClosed',{get(){fakeBarrierReads++;return async()=>{};}}); // Explicit fake: no actual owner/HTTP resource is claimed.
    const cap=createPrivacyBrowserSetup(refs.options,{createApplication:()=>fake,probe:async()=>{}});
    try{await cap.ready;await cap.close();refs.deliver();await cap.done;const s=cap.summary();
      assert.ok(!s.closed&&!s.applicationClosed&&!s.controlPassed&&!s.passed&&s.code==='SETUP');assert.equal(fakeBarrierReads,0);assert.equal(closes,2);
    }finally{refs.deliver();await cap.close();}
  });
});
test('first negative gate after full owner settlement stays failed in memory without reopening journal IO or full verification',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,runId,runDir,state})=>{
    let sealed=false,ioCalls=0;const io={async lstat(...args){if(sealed)ioCalls++;return lstat(...args);},
      allocate:size=>{if(sealed)ioCalls++;return Buffer.allocUnsafe(size);},async open(...args){if(sealed)ioCalls++;return open(...args);}};
    const app=create({}, {fileIo:io});await app.ready;const wire=buildInputWire(),capture=new PrivacyBrowserCapture();
    const control=createPrivacyBuildInputControl({wire:wire.wire,capture,binding:{...binding(),run:runId},application:app});await buildInputs(control);await app.build(apiOrigin);
    const complete=app.awaitClosed();await complete;assert.ok(app.summary().closed&&app.summary().code==='OK'&&app.summary().verified);
    assert.ok(!Object.hasOwn(app.summary(),'applicationDiagnostic'));const receipts=state.receiptCalls,workers=state.workers,requests=app.summary().requests;sealed=true;
    await buildInputRejected(()=>control.completeInputs());const failure=app.summary(),prefix=failure.applicationDiagnostic;
    assert.ok(prefix&&prefix.trigger==='ERROR');assert.deepEqual(projectPrivacyApplicationDiagnostic(prefix),prefix);
    assert.ok(failure.closed&&failure.code==='HTTP_PROBE'&&!failure.verified&&!failure.servable);
    assert.ok(!Object.hasOwn(failure,'applicationDiagnosticJournal'),'CLOSED_SCOPE_ADMITTED_LAZY_JOURNAL');assert.equal(ioCalls,0);
    assert.equal(app.awaitClosed(),complete);await app.close();await app.awaitClosed();await applicationReject(()=>app.probeIndex());
    await new Promise(resolve=>setImmediate(resolve)); // One genuine turn to observe queued fail/join callbacks, not a longer timeout.
    assert.equal(ioCalls,0);assert.equal(state.receiptCalls,receipts);assert.equal(state.workers,workers);assert.equal(app.summary().requests,requests);
    assert.equal(app.summary().applicationDiagnostic,prefix);assert.ok(!Object.hasOwn(app.summary(),'applicationDiagnosticJournal'));
    assert.ok(!control.status().passed&&!control.status().controlPassed&&control.status().phase==='INPUTS');
    await assert.rejects(readFile(path.join(runDir,'application-diagnostic.json')),error=>error.code==='ENOENT');
  });
});

test('copy owner profile16 admits sixteen of 32 jobs only, preserves ordinal results and enforces the SAME aggregate quotas before any effect',async()=>{
  await withCopyFilesFixture(async({source,target,files,handles})=>{
    const release=Array.from({length:32},deferred),copied=Array.from({length:32},deferred),sixteen=deferred(),completed=[];let calls=0,gates=0,live=0,max=0;
    const copy=async(from,to,flags)=>{const index=Number(path.basename(from).slice(1,-4));calls++;max=Math.max(max,++live);if(calls===16)sixteen.resolve();
      try{await release[index].promise;assert.equal(flags,constants.COPYFILE_EXCL);await copyFile(from,to,flags);completed.push(index);copied[index].resolve();}finally{live--;}};
    const d=createPrivacyApplicationDiagnostic(),work=__privacyCopyApplicationFiles(files,source,target,handles,d,async()=>{gates++;},()=>true,undefined,copy,16);void work.catch(()=>{});
    try{
      await sixteen.promise;assert.equal(gates,16);assert.equal(calls,16);assert.equal(max,16); // No 17th admission while all sixteen are held.
      for(let n=15;n>=0;n--){release[n].resolve();await copied[n].promise;}assert.deepEqual(completed,Array.from({length:16},(_,n)=>15-n));
      for(const r of release)r.resolve();const rows=await work;assert.deepEqual(rows.map(([name])=>name),[...files.keys()]);assert.equal(calls,32);assert.equal(max,16);assert.equal(handles.size,0);
      for(const [name,row]of rows){const expected=files.get(name);assert.equal(row.size,expected.size);assert.equal(row.sha256,expected.sha256);
        for(const directory of [source,target])assert.equal(createHash('sha256').update(await readFile(path.join(directory,name))).digest('hex'),expected.sha256);}
      d.record('CLOSE_REQUESTED');assert.equal(d.snapshot().copiedFiles,32);assert.equal(d.snapshot().copiedBytes,[...files.values()].reduce((sum,row)=>sum+row.size,0));
    }finally{for(const r of release)r.resolve();await work.catch(()=>{});}
  },32);
  // Explicit synthetic metadata for preflight, never asserted as native source evidence.
  const bytes=new Map([['a',{size:2147483648}],['b',{size:1}]]),count=new Map();for(let n=0;n<=100000;n++)count.set(String(n),{size:0});
  for(const [files,profile]of [[bytes,16],[count,16],...[0,8,17,32,'16',NaN,{}].map(profile=>[new Map(),profile])]){
    let effects=0;const io={lstat:async()=>{effects++;throw new Error();},open:async()=>{effects++;throw new Error();},allocate:()=>{effects++;throw new Error();}};
    await assert.rejects(__privacyCopyApplicationFiles(files,'unused','unused',new Set(),createPrivacyApplicationDiagnostic(),async()=>{effects++;},()=>true,io,async()=>{effects++;},profile),error=>fixed(error,'PRIVACY_APPLICATION_INVALID'));
    assert.equal(effects,0);
  }
});
test('genuine appowner source selects copy16 before the fake SDK Worker, with at most sixteen observed FDs and 64KiB scratch per admitted job',async()=>{
  await withApplicationFixture('normal',async({create,primary,runDir,apiOrigin,state})=>{
    for(let n=0;n<32;n++)await writeFile(path.join(primary,'node_modules/pkg',`payload-${n}.bin`),'x'.repeat(1024+n),{flag:'wx'});
    const prefix=path.join(runDir,'application')+path.sep,held=deferred(),release=deferred(),scratch=new Map();let holding=true,opens=0,reads=0,live=0,max=0,bufferBytes=0,maxBufferBytes=0,closes=0;
    const io={lstat,allocate(size,file){if(holding&&file.startsWith(prefix)){assert.ok(size<=65536);assert.ok(!scratch.has(file));scratch.set(file,size);bufferBytes+=size;maxBufferBytes=Math.max(maxBufferBytes,bufferBytes);}return Buffer.allocUnsafe(size);},
      async open(file,flags,mode){const handle=await open(file,flags,mode);if(!holding||!file.startsWith(prefix)||flags!=='r')return handle;opens++;max=Math.max(max,++live);
        return {stat:options=>handle.stat(options),async read(...args){if(++reads===16)held.resolve();await release.promise;return handle.read(...args);},async close(){closes++;await handle.close();live--;bufferBytes-=scratch.get(file)??0;scratch.delete(file);}};}};
    const app=create({}, {fileIo:io});await app.ready;const build=app.build(apiOrigin);void build.catch(()=>{});
    try{await held.promise;assert.equal(state.workers,0);assert.equal(state.receiptCalls,1);assert.equal(opens,16);assert.equal(live,16);assert.equal(max,16);assert.equal(scratch.size,16);
      assert.equal(app.summary().openFiles,16);assert.ok(maxBufferBytes<=16*65536);assert.ok(!app.summary().servable&&!app.summary().verified);
      holding=false;release.resolve();await build;await app.awaitClosed();assert.equal(state.workers,1);assert.equal(closes,16);assert.equal(live,0);assert.equal(bufferBytes,0);
      assert.ok(app.summary().closed&&app.summary().verified&&app.summary().code==='OK'&&app.summary().openFiles===0);
    }finally{holding=false;release.resolve();await build.catch(()=>{});}
  });
});
test('copy16 first error or cancellation stops all new copies, drains admitted original FDs and retains UNKNOWN close without retry or external adoption',async()=>{
  for(const fault of ['read','close-unknown','cancel'])await withCopyFilesFixture(async({source,target,files,handles})=>{
    const release=Array.from({length:16},deferred),held=deferred(),negative=deferred(),native=new Map(),closes=new Map();let copies=0,reads=0,active=true,settled=false;
    const original=Object.assign(new Error('PRIVATE_COPY16_READ'),{code:'EIO'}),d=createPrivacyApplicationDiagnostic(undefined,()=>negative.resolve());
    const io={lstat,allocate:size=>{assert.ok(size<=65536);return Buffer.allocUnsafe(size);},async open(file,flags){const index=Number(path.basename(file).slice(1,-4)),handle=await open(file,flags);native.set(index,handle);
      return {stat:options=>handle.stat(options),async read(...args){if(++reads===16)held.resolve();await release[index].promise;return handle.read(...args);},
        async close(){closes.set(index,(closes.get(index)??0)+1);if(fault==='close-unknown'&&index===1)throw Object.assign(new Error('PRIVATE_COPY16_CLOSE'),{code:'EACCES'});await handle.close();}};}};
    const work=__privacyCopyApplicationFiles(files,source,target,handles,d,async()=>{},()=>active,io,async(...args)=>{copies++;return copyFile(...args);},16);void work.then(()=>{settled=true;},()=>{settled=true;});
    try{await held.promise;assert.equal(copies,16);if(fault==='cancel'){d.record('CLOSE_REQUESTED');active=false;}else release[0].reject(original);await negative.promise;const prefix=d.snapshot();
      assert.ok(!settled&&prefix.stage==='COPY_FILES'&&prefix.operation==='READ'&&prefix.pending);for(const r of release)r.resolve();
      await assert.rejects(work,error=>fault==='cancel'?fixed(error,'PRIVACY_APPLICATION_INVALID'):error===original);assert.equal(copies,16);assert.equal(closes.size,16);for(const count of closes.values())assert.equal(count,1);
      assert.equal(handles.size,fault==='close-unknown'?1:0);assert.equal(d.snapshot(),prefix);assert.equal(prefix.errorCode,fault==='cancel'?'UNKNOWN':'EIO');
      if(fault==='close-unknown'){const slot=[...handles][0];let done=false;void slot.done.then(()=>{done=true;});await native.get(1).close();await applicationFdClosed(native.get(1));await Promise.resolve();assert.ok(handles.has(slot)&&!slot.closed&&!done,'COPY16_EXTERNAL_CLOSE_ADOPTED');}
      else for(const handle of native.values())await applicationFdClosed(handle);
    }finally{active=false;for(const r of release)r.resolve();await work.catch(()=>{});for(const handle of native.values())try{await handle.stat();await handle.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  },32);
});
test('RAW source FD pending beyond the unchanged physical observer really times out and remains sticky after its genuine close and full settlement',async()=>{
  await withApplicationFixture('normal',async({create,primary,apiOrigin,state})=>{
    const target=path.join(primary,'src/main.ts'),held=deferred(),release=deferred();let handle,opens=0,reads=0,closes=0,joined=false;
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags,mode){const fd=await open(file,flags,mode);if(file!==target)return fd;handle=fd;opens++;
      return {stat:options=>fd.stat(options),async read(...args){reads++;held.resolve();await release.promise;return fd.read(...args);},async close(){closes++;await fd.close();}};}};
    const app=create({}, {fileIo:io});await app.ready;const build=applicationReject(()=>app.build(apiOrigin));
    try{
      await held.promise;assert.equal(app.summary().code,'OK');assert.ok((await handle.stat()).isFile());
      const observing=app.close(),complete=app.awaitClosed();void complete.then(()=>{joined=true;});const pending=await observing;
      assert.ok(!joined&&!pending.closed&&!pending.verified&&!pending.servable&&pending.code==='CLOSE_TIMEOUT'&&pending.openFiles>=1);
      assert.equal(app.awaitClosed(),complete);assert.equal(opens,1);assert.equal(reads,1);assert.equal(closes,0);assert.equal(state.workers,0);
      release.resolve();await build;await complete;const final=await app.close();
      assert.ok(joined&&final.closed&&!final.verified&&!final.servable&&final.code==='CLOSE_TIMEOUT'&&final.openFiles===0);
      assert.equal(opens,1);assert.equal(reads,1);assert.equal(closes,1);assert.equal(state.workers,0);await applicationFdClosed(handle);
      assert.equal(app.awaitClosed(),complete);await app.close();assert.equal(opens,1);assert.equal(closes,1);
    }finally{release.resolve();await build;await app.awaitClosed();}
  });
});

test('application diagnostic accepts closed legacy16 or current20 waits without rewriting legacy history and rejects incomplete or hostile forms',()=>{
  const d=createPrivacyApplicationDiagnostic();d.record('CLOSE_REQUESTED');const current=d.snapshot(),names=Object.keys(current.waitMsByStage),legacyNames=names.slice(0,16);
  assert.equal(names.length,20);assert.deepEqual(names.slice(16),['CLOSE_DRAIN','CLOSE_VERIFY','CLOSE_FILES','CLOSE_JOURNAL']);
  const old={...current,stage:'PREPARE',waitMsByStage:Object.fromEntries(legacyNames.map(k=>[k,0]))},parsed=projectPrivacyApplicationDiagnostic(old);
  assert.deepEqual(Object.keys(parsed.waitMsByStage),legacyNames);assert.ok(!Object.hasOwn(parsed.waitMsByStage,'CLOSE_DRAIN'));assert.ok(Object.isFrozen(parsed.waitMsByStage));
  for(const stage of names.slice(16)){assert.equal(projectPrivacyApplicationDiagnostic({...current,stage}).stage,stage);assert.throws(()=>projectPrivacyApplicationDiagnostic({...old,stage}));}
  for(const waits of [{...current.waitMsByStage,extra:0},Object.fromEntries(Object.entries(current.waitMsByStage).filter(([k])=>k!=='CLOSE_FILES')),
    {...old.waitMsByStage,CLOSE_DRAIN:0},{...old.waitMsByStage,CLOSE_FILES:0},[],()=>{}])assert.throws(()=>projectPrivacyApplicationDiagnostic({...current,waitMsByStage:waits}));
  let reads=0;const trap=()=>{reads++;throw new Error('PRIVATE_DIAGNOSTIC');};
  for(const waits of [new Proxy(current.waitMsByStage,{ownKeys:trap,getPrototypeOf:trap}),Object.create(current.waitMsByStage),Object.defineProperty({...current.waitMsByStage},'CLOSE_VERIFY',{get:trap})])
    assert.throws(()=>projectPrivacyApplicationDiagnostic({...current,waitMsByStage:waits}));
  for(const stage of ['CLOSE_SECRET','CLOSE_FILES/PRIVATE','CLOSE_JOURNAL ',new Error('PRIVATE_DIAGNOSTIC')])assert.throws(()=>projectPrivacyApplicationDiagnostic({...current,stage}));
  assert.equal(reads,0);
});
test('application diagnostic four close frames retain their original pending work and select oldest actual nested leaf not a stage dictionary',async()=>{
  for(const stage of ['CLOSE_DRAIN','CLOSE_VERIFY','CLOSE_FILES','CLOSE_JOURNAL']){let now=10;const d=createPrivacyApplicationDiagnostic(()=>now),held=deferred();
    const original=d.wait(stage,stage==='CLOSE_VERIFY'?'VERIFY':stage==='CLOSE_DRAIN'?'SETTLE':'CLOSE_FD',()=>held.promise);now=30;d.record('CLOSE_REQUESTED');
    const first=d.snapshot();assert.ok(first.stage===stage&&first.pending&&first.operationMs===20&&first.waitMsByStage[stage]===20);held.resolve();await original;
    d.record('ERROR',Object.assign(new Error(values.password),{code:'EIO'}));assert.equal(d.snapshot(),first);}
  let now=0;const d=createPrivacyApplicationDiagnostic(()=>now),close=d.fork(),held=deferred();
  const original=close.wait('CLOSE_VERIFY','VERIFY',()=>close.wait('RECEIPT_RECHECK','RECEIPT',()=>held.promise));now=25;d.record('CLOSE_REQUESTED');
  assert.equal(d.snapshot().stage,'RECEIPT_RECHECK');assert.equal(d.snapshot().operation,'RECEIPT');assert.ok(d.snapshot().pending);held.resolve();await original;
});
test('application capturePendingDiagnostic has no arguments and refuses unopened or sealed close without opening journal or starting IO',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,state})=>{const journal=applicationJournalIo(),app=create({}, {fileIo:journal.io});
    assert.throws(()=>app.capturePendingDiagnostic(),e=>fixed(e,'PRIVACY_APPLICATION_DIAGNOSTIC_UNAVAILABLE'));await app.ready;await app.build(apiOrigin);
    let reads=0;const value=new Proxy({},{get(){reads++;throw new Error('PRIVATE');}});
    assert.throws(()=>app.capturePendingDiagnostic(value),e=>fixed(e,'PRIVACY_APPLICATION_DIAGNOSTIC_INVALID'));assert.equal(reads,0);assert.equal(journal.state.opens,0);
    await app.awaitClosed();const receipts=state.receiptCalls;assert.throws(()=>app.capturePendingDiagnostic(),e=>fixed(e,'PRIVACY_APPLICATION_DIAGNOSTIC_UNAVAILABLE'));
    app.summary();await app.close();assert.equal(journal.state.opens,0);assert.equal(state.receiptCalls,receipts);assert.ok(!Object.hasOwn(app.summary(),'applicationDiagnostic'));
  });
});
test('application pending CLOSE_DRAIN snapshot uses one retained reentrant close and one durable immutable journal',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,state,runDir})=>{const release=deferred(),closing=deferred(),journal=applicationJournalIo(),nested=[];let app,requested=false;
    const serverFactory=handler=>{const server=http.createServer(handler),close=server.close;state.servers.push(server);server.close=function(...args){
      if(!requested){requested=true;nested.push(app.awaitClosed());closing.resolve();void release.promise.then(()=>Reflect.apply(close,server,args));}return server;};return server;};
    app=create({}, {createServer:serverFactory,fileIo:journal.io});await app.ready;await app.build(apiOrigin);const receipts=state.receiptCalls,complete=app.awaitClosed();
    try{await closing.promise;assert.equal(nested[0],complete);const prefix=app.capturePendingDiagnostic();assert.ok(prefix.stage==='CLOSE_DRAIN'&&prefix.operation==='SETTLE'&&prefix.pending);
      assert.equal(app.capturePendingDiagnostic(),prefix);assert.equal(app.awaitClosed(),complete);await journal.state.settled;const first=await readApplicationJournal(runDir);
      assert.deepEqual(first.value.applicationDiagnostic,prefix);assert.ok(!app.summary().closed&&journal.state.physicalClosed);release.resolve();await complete;
      assert.equal((await readApplicationJournal(runDir)).text,first.text);assert.equal(journal.state.opens,1);assert.equal(journal.state.writes,1);assert.equal(journal.state.closes,1);assert.equal(state.receiptCalls,receipts+1);
      assert.ok(app.summary().closed&&app.summary().verified);assert.throws(()=>app.capturePendingDiagnostic(),e=>fixed(e,'PRIVACY_APPLICATION_DIAGNOSTIC_UNAVAILABLE'));
    }finally{release.resolve();await complete;}
  });
});
test('application pending postphysical CLOSE_VERIFY retains original FD READ leaf and capture never abandons it or queries a closed functional gate',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,state,runDir})=>{const held=deferred(),othersDrained=deferred(),release=deferred(),journal=applicationJournalIo();let post=false,allowed=true,gateCalls=0,handle,closes=0,expectedFiles=0,opened=0,otherClosed=0;
    const directory=path.join(runDir,'application')+path.sep,target=path.join(runDir,'application/dist/browser/index.html');
    const checkDrain=()=>{if(opened===expectedFiles&&otherClosed===expectedFiles-1)othersDrained.resolve();};
    const io={...journal.io,async open(file,flags,mode){const fd=await journal.io.open(file,flags,mode);if(!post||flags!=='r'||!file.startsWith(directory))return fd;opened++;checkDrain();const selected=file===target;if(selected)handle=fd;
      return {stat:opts=>fd.stat(opts),async read(...args){if(selected){held.resolve();await release.promise;}return fd.read(...args);},async close(){if(selected)closes++;await fd.close();if(!selected){otherClosed++;checkDrain();}}};}};
    const app=create({admitApplication:async()=>{gateCalls++;return allowed;}},{fileIo:io});await app.ready;await app.build(apiOrigin);expectedFiles=app.summary().copiedFiles+app.summary().outputFiles;post=true;const complete=app.awaitClosed();
    try{await held.promise;await othersDrained.promise;await tickForApplication();const before=gateCalls;allowed=false;const prefix=app.capturePendingDiagnostic();assert.ok(prefix.stage==='OUTPUT_VERIFY'&&prefix.operation==='READ'&&prefix.pending&&Object.hasOwn(prefix.waitMsByStage,'CLOSE_VERIFY'),`CLOSE_VERIFY_LEAF_${prefix.stage}_${prefix.operation}_${prefix.pending?'PENDING':'SETTLED'}`);
      await journal.state.settled;assert.ok(!app.summary().closed&&app.summary().openFiles>=1&&state.servers.every(s=>!s.listening));assert.equal(gateCalls,before);assert.equal(closes,0);
      release.resolve();await complete;await applicationFdClosed(handle);assert.equal(closes,1);assert.ok(app.summary().closed&&app.summary().verified);assert.equal(app.summary().applicationDiagnostic,prefix);assert.equal(gateCalls,before);
    }finally{release.resolve();await complete;}
  });
});
test('application CLOSE_FILES retains UNKNOWN verification FD even after external physical close and never replaces the first ERROR',async()=>{
  await withApplicationFixture('close-files-unknown',async({create,apiOrigin,runDir})=>{const failed=deferred(),journal=applicationJournalIo();let post=false,handle,closes=0;
    const target=path.join(runDir,'application/dist/browser/index.html'),io={...journal.io,async open(file,flags,mode){const fd=await journal.io.open(file,flags,mode);if(!post||file!==target)return fd;handle=fd;
      return {stat:opts=>fd.stat(opts),read:(...args)=>fd.read(...args),async close(){closes++;failed.resolve();throw Object.assign(new Error(values.password),{code:'EACCES'});}};}};
    const app=create({}, {fileIo:io});await app.ready;await app.build(apiOrigin);post=true;const complete=app.awaitClosed();let done=false;void complete.then(()=>{done=true;});
    try{await failed.promise;await journal.state.settled;await tickForApplication();const first=app.capturePendingDiagnostic();assert.ok(first.trigger==='ERROR'&&first.operation==='CLOSE_FD'&&first.errorCode==='EACCES');
      assert.ok(!done&&!app.summary().closed&&app.summary().openFiles===1);await handle.close();await applicationFdClosed(handle);await tickForApplication();
      assert.ok(!done&&!app.summary().closed&&app.summary().openFiles===1);assert.equal(closes,1);assert.equal(app.capturePendingDiagnostic(),first);assert.equal(journal.state.opens,1);
    }finally{try{await handle.stat();await handle.close();}catch(e){if(e.code!=='EBADF')throw e;}}
  });
});
const tickForApplication=()=>new Promise(resolve=>setImmediate(resolve));
test('application CLOSE_JOURNAL awaits the original journal FD close and preserves the earlier pending prefix without a rewrite',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,runDir})=>{const journal=applicationJournalIo({holdClose:true}),app=create({}, {fileIo:journal.io});await app.ready;await app.build(apiOrigin);
    const complete=app.awaitClosed(),first=app.capturePendingDiagnostic();let done=false;void complete.then(()=>{done=true;});
    try{await journal.state.closing;await tickForApplication();assert.ok(!done&&!app.summary().closed&&app.summary().openFiles===0&&app.summary().openSockets===0&&!journal.state.physicalClosed);
      assert.equal(app.capturePendingDiagnostic(),first);assert.equal(app.awaitClosed(),complete);journal.state.releaseClose();await complete;
      assert.ok(app.summary().closed&&journal.state.physicalClosed);assert.equal(journal.state.opens,1);assert.equal(journal.state.writes,1);assert.equal(journal.state.closes,1);assert.deepEqual((await readApplicationJournal(runDir)).value.applicationDiagnostic,first);
    }finally{journal.state.releaseClose();await complete;}
  });
});
test('application journal close failure never grants closed after a captured pending diagnostic or adopts external teardown',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin})=>{const journal=applicationJournalIo({closeFailure:true}),app=create({}, {fileIo:journal.io});await app.ready;await app.build(apiOrigin);
    const complete=app.awaitClosed(),first=app.capturePendingDiagnostic();await journal.state.settled;await complete;
    assert.ok(!app.summary().closed&&!app.summary().verified&&app.summary().applicationDiagnosticJournal.closed===false);assert.equal(app.summary().applicationDiagnostic,first);
    await journal.state.handle.close();await applicationFdClosed(journal.state.handle);assert.ok(!app.summary().closed);assert.equal(journal.state.closes,1);assert.equal(journal.state.opens,1);
    assert.throws(()=>app.capturePendingDiagnostic(),e=>fixed(e,'PRIVACY_APPLICATION_DIAGNOSTIC_UNAVAILABLE'));
  });
});
test('application CLOSE_VERIFY reports original pending receipt leaf not a synthesized close label and reentrant publisher joins the same full proof',async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,receipt,runDir})=>{const entered=deferred(),release=deferred(),journal=applicationJournalIo();let post=false,app,complete,reentrant;
    const io={...journal.io,async open(file,flags,mode){if(path.basename(file)==='application-diagnostic.json')reentrant=app.awaitClosed();return journal.io.open(file,flags,mode);}};
    app=create({}, {fileIo:io,receipt:async(...args)=>{if(post){entered.resolve();await release.promise;}return receipt(...args);}});await app.ready;await app.build(apiOrigin);post=true;complete=app.awaitClosed();
    try{await entered.promise;const first=app.capturePendingDiagnostic();await journal.state.settled;assert.equal(reentrant,complete);assert.ok(first.stage==='RECEIPT_RECHECK'&&first.operation==='RECEIPT'&&first.pending);assert.equal(app.capturePendingDiagnostic(),first);
      release.resolve();await complete;assert.ok(app.summary().closed&&app.summary().verified);assert.deepEqual((await readApplicationJournal(runDir)).value.applicationDiagnostic,first);assert.equal(journal.state.writes,1);
    }finally{release.resolve();await complete;}
  });
});

// Tiny owned filesystem fixture only: unlike withApplicationFixture, starts NO server, Worker, app or SDK.
async function qa323TreeFixture(action){
  const base=path.join(root,'reports/qa323-application-build-cost-20261108/scratch');await mkdir(base,{recursive:true});const directory=path.join(base,randomUUID());await mkdir(directory);const identity=await lstat(directory);
  try{for(let i=0;i<20;i++)await writeFile(path.join(directory,`f${String(i).padStart(2,'0')}.bin`),'qa323-small-'+i,{flag:'wx'});await action({directory,handles:new Set()});}
  finally{const current=await lstat(directory);assert.equal(current.dev,identity.dev);assert.equal(current.ino,identity.ino);assert.equal(current.isSymbolicLink(),false);await rm(directory,{recursive:true,force:false});}
}
test('QA323 one slow original file metadata admission no longer serializes the free Tree16 lanes and fresh physical rows retain DFS order', {timeout:15000},async()=>{
  await qa323TreeFixture(async({directory,handles})=>{
    const baseline=await finiteTreeRows(directory),entered=deferred(),release=deferred();let baseStats=0,heads=0,metadataLive=0,metadataMax=0,opens=0,closes=0,fdLive=0,fdMax=0;
    const head=async action=>{const first=++heads===1;metadataMax=Math.max(metadataMax,++metadataLive);try{if(first){entered.resolve();await release.promise;}return await action();}finally{metadataLive--;}};
    const trace={async wait(op,action){if(op==='STAT'&&++baseStats===3)return head(action);return action();},fork(){let first=true;return {async wait(op,action){const atHead=first;first=false;return atHead&&op==='STAT'?head(action):action();},read(){},file(){first=true;}};}};
    const native=[],io={lstat,allocate:size=>{assert.ok(size<=65536);return Buffer.allocUnsafe(size);},async open(...args){const fd=await open(...args);native.push(fd);opens++;fdMax=Math.max(fdMax,++fdLive);return {stat:opts=>fd.stat(opts),read:(...values)=>fd.read(...values),async close(){await fd.close();closes++;fdLive--;}};}};
    const work=__privacyApplicationTree(directory,handles,false,100000,2147483648,baseline.files,io,trace);void work.catch(()=>{});let issuedBeforeRelease;
    try{await entered.promise;await tickForApplication();issuedBeforeRelease=heads;release.resolve();const tree=await work;
      assert.deepEqual([...tree.files].map(([name,row])=>[name,{size:row.size,sha256:row.sha256}]),[...baseline.files]);assert.deepEqual([...tree.dirs],[...baseline.dirs]);assert.deepEqual([...tree.dirIds],[...baseline.dirIds]);assert.equal(tree.bytes,baseline.bytes);assert.equal(tree.entries,baseline.entries);
      assert.ok(metadataMax<=16&&fdMax<=16);assert.equal(opens,20);assert.equal(closes,20);assert.equal(fdLive,0);assert.equal(handles.size,0);for(const fd of native)await applicationFdClosed(fd);
      if(issuedBeforeRelease<=1)throw new Error('QA323_SERIAL_FILE_STAT_HEAD_OF_LINE');
      assert.equal(heads,20); // Every original native file admission remains; no metadata is cached or skipped.
    }finally{release.resolve();await work.catch(()=>{});for(const fd of native)try{await fd.stat();await fd.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  });
});
test('QA323 metadata lanes retain global quota fresh reads type rejection cancellation and every original late or unknown FD close', {timeout:15000},async()=>{
  await qa323TreeFixture(async({directory,handles})=>{
    for(const [entries,bytes,expected]of [[0,2147483648,undefined],[100000,0,undefined],[100000,2147483648,new Map()]]){let opens=0,allocations=0;const io={lstat,allocate:size=>{allocations++;return Buffer.allocUnsafe(size);},async open(...args){opens++;return open(...args);}};
      await assert.rejects(__privacyApplicationTree(directory,handles,false,entries,bytes,expected,io),e=>fixed(e,'PRIVACY_APPLICATION_INVALID'));assert.equal(opens,0);assert.equal(allocations,0);assert.equal(handles.size,0);}
    const baseline=await finiteTreeRows(directory),one=[...baseline.files][0][1].size;let allocations=0,opens=0;const io={lstat,allocate:size=>{allocations++;return Buffer.allocUnsafe(size);},async open(...args){opens++;return open(...args);}};
    await assert.rejects(__privacyApplicationTree(directory,handles,false,100000,one,undefined,io),e=>fixed(e,'PRIVACY_APPLICATION_INVALID'));assert.ok(opens<=1&&allocations<=1);assert.equal(handles.size,0);
    let reads=0,closed=0;const freshIo={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(...args){const fd=await open(...args);return {stat:opts=>fd.stat(opts),read(...args){reads++;return fd.read(...args);},async close(){closed++;await fd.close();}};}};
    const first=await __privacyApplicationTree(directory,handles,false,100000,2147483648,undefined,freshIo),name=[...first.files.keys()][0];await writeFile(path.join(directory,name),Buffer.alloc(first.files.get(name).size,120));
    const second=await __privacyApplicationTree(directory,handles,false,first.entries,first.bytes,first.files,freshIo);assert.notEqual(second.files.get(name).sha256,first.files.get(name).sha256);assert.equal(reads,40);assert.equal(closed,40);assert.equal(handles.size,0);
    await mkdir(path.join(directory,'src'));await writeFile(path.join(directory,'src/main.ts'),'input');await mkdir(path.join(directory,'node_modules/pkg'),{recursive:true});await writeFile(path.join(directory,'node_modules/pkg/index.js'),'dependency');
    const primary=await __privacyApplicationTree(directory,handles,true);assert.deepEqual([...primary.files.keys()].sort(),['node_modules/pkg/index.js','src/main.ts']);assert.equal(handles.size,0); // No dependency omission/cache shortcut.
  });
  for(const at of ['observe','read'])await qa323TreeFixture(async({directory,handles})=>{const target=path.join(directory,'f00.bin'),race=applicationFileRace(target,{at});
    await assert.rejects(__privacyApplicationTree(directory,handles,false,100000,2147483648,undefined,race.io),e=>fixed(e,'PRIVACY_APPLICATION_INVALID'));assert.ok(race.state.changed&&race.state.sameInode&&race.state.physicalClosed);assert.equal(race.state.closes,1);assert.equal(race.state.allocations,at==='read'?1:0);assert.equal(handles.size,0);await applicationFdClosed(race.state.handle);
  });
  for(const fault of ['stale-type','reparse'])await qa323TreeFixture(async({directory,handles})=>{
    if(fault==='reparse'){const target=path.join(directory,'target');await mkdir(target);await symlink(target,path.join(directory,'linked'),'junction');}
    let changed=false;const trace={async wait(op,action){const result=await action();if(fault==='stale-type'&&op==='TREE'&&!changed){changed=true;const file=path.join(directory,'f00.bin');await rm(file);await mkdir(file);}return result;}};
    await assert.rejects(__privacyApplicationTree(directory,handles,false,100000,2147483648,undefined,undefined,trace),e=>fixed(e,'PRIVACY_APPLICATION_INVALID'));assert.equal(handles.size,0);
  });
  await qa323TreeFixture(async({directory,handles})=>{const entered=deferred(),release=deferred();let heads=0,active=true,opens=0;
    const trace={wait:(_op,action)=>action(),fork(){let first=true;return {async wait(op,action){const head=first&&op==='STAT';first=false;if(head){if(++heads===16)entered.resolve();await release.promise;}return action();},read(){},file(){}};}};
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(...args){opens++;return open(...args);}},work=__privacyApplicationTree(directory,handles,false,100000,2147483648,undefined,io,trace,()=>active);void work.catch(()=>{});
    try{await entered.promise;assert.equal(heads,16);assert.equal(opens,0);active=false;release.resolve();await assert.rejects(work,e=>fixed(e,'PRIVACY_APPLICATION_INVALID'));assert.equal(opens,0);assert.equal(handles.size,0);}finally{active=false;release.resolve();await work.catch(()=>{});}
  });
  for(const fault of ['late-close','unknown-close'])await qa323TreeFixture(async({directory,handles})=>{
    const readGate=deferred(),allReads=deferred(),closeGate=deferred(),firstClose=deferred(),othersClosed=deferred(),native=[],wrappers=[];let reads=0,opens=0,closes=0,physicalClosed=0,active=true,settled=false;
    const original=new Error('QA323_CLOSE_UNCONFIRMED'),io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(...args){const index=opens++,fd=await open(...args);native[index]=fd;return wrappers[index]={stat:opts=>fd.stat(opts),async read(...args){if(++reads===16)allReads.resolve();await readGate.promise;return fd.read(...args);},async close(){closes++;if(index===0){firstClose.resolve();if(fault==='unknown-close')throw original;await closeGate.promise;}await fd.close();if(++physicalClosed===15)othersClosed.resolve();}};}};
    const work=__privacyApplicationTree(directory,handles,false,100000,2147483648,undefined,io,undefined,()=>active);void work.then(()=>{settled=true;},()=>{settled=true;});
    try{await allReads.promise;assert.equal(opens,16);const otherSlots=[...handles].filter(slot=>slot.handle!==wrappers[0]);assert.equal(otherSlots.length,15);active=false;readGate.resolve();await firstClose.promise;await othersClosed.promise;await Promise.all(otherSlots.map(slot=>slot.done));
      if(fault==='late-close'){assert.equal(settled,false);assert.equal(handles.size,1);closeGate.resolve();await assert.rejects(work,e=>fixed(e,'PRIVACY_APPLICATION_INVALID'));assert.equal(handles.size,0);}
      else{await assert.rejects(work);assert.equal(handles.size,1);const slot=[...handles][0];let joined=false;void slot.done.then(()=>{joined=true;});await native[0].close();await applicationFdClosed(native[0]);await tickForApplication();assert.ok(handles.has(slot)&&!slot.closed&&!joined,'QA323_EXTERNAL_CLOSE_NOT_ADOPTED');}
      assert.equal(opens,16);assert.equal(closes,16);for(const fd of native)await applicationFdClosed(fd);
    }finally{active=false;readGate.resolve();closeGate.resolve();await work.catch(()=>{});for(const fd of native)try{await fd.stat();await fd.close();}catch(error){if(error.code!=='EBADF')throw error;}}
  });
});
test('QA330 authorized index probe joins GET HEAD before its sole full post scan and admits the shared proof only after that original scan settles', {timeout:15000},async()=>{
  await withApplicationFixture('normal',async({create,apiOrigin,primary,runDir,state,runId,originals})=>{
    const target=path.join(primary,'src/main.ts'),copyTarget=path.join(runDir,'application/src/main.ts'),held=deferred(),release=deferred(),native=[];let probing=false,primaryOpens=0,copyOpens=0,settled=false,selected;
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags,mode){const fd=await open(file,flags,mode);native.push(fd);if(probing&&file===copyTarget)copyOpens++;const hold=probing&&file===target&&++primaryOpens===1;if(!hold)return fd;selected=fd;
      return {stat:opts=>fd.stat(opts),async read(...args){held.resolve();await release.promise;return fd.read(...args);},close:()=>fd.close()};}};
    const app=create({}, {fileIo:io});await app.ready;await app.build(apiOrigin);const receipts=state.receiptCalls;assert.equal(receipts,3);probing=true;const probe=app.probeIndex();void probe.then(()=>{settled=true;},()=>{settled=true;});
    const {__privacyPublicApplicationReference}=await import('./qa-privacy-browser-e2b-worker.mjs'),reference=__privacyPublicApplicationReference(app,runId,originals);assert.equal(app.probeIndex(),probe);assert.equal(reference.probe(),probe);
    try{await held.promise;assert.equal(app.summary().requests,2);assert.equal(primaryOpens,1);assert.equal(copyOpens,1);assert.equal(state.receiptCalls,receipts);assert.equal(settled,false);assert.ok((await selected.stat()).isFile());assert.equal(app.summary().openStreams,0);assert.equal(app.summary().openSockets,0);
      await applicationReject(()=>reference.check());assert.equal(settled,false);assert.equal(app.summary().code,'OK');assert.equal(reference.probe(),probe);assert.deepEqual([primaryOpens,copyOpens,state.receiptCalls],[1,1,receipts]);release.resolve();const result=await probe;
      assert.equal(result.scope,'OWN_INDEX_GET_HEAD_ONLY');assert.equal(app.summary().requests,2);assert.equal(primaryOpens,1);assert.equal(copyOpens,1);assert.equal(state.receiptCalls,receipts+1);const before=[primaryOpens,copyOpens,state.receiptCalls];for(let n=0;n<3;n++){assert.equal(await reference.check(),true);assert.equal(reference.probe(),probe);assert.equal(app.probeIndex(),probe);app.summary();}assert.deepEqual([primaryOpens,copyOpens,state.receiptCalls],before);
      probing=false;await app.awaitClosed();assert.equal(state.receiptCalls,receipts+2);const summary=app.summary();assert.ok(summary.closed&&summary.code==='OK'&&summary.openFiles===0&&summary.openStreams===0&&summary.openSockets===0);for(const fd of native)await applicationFdClosed(fd);
    }finally{release.resolve();await probe.catch(()=>{});probing=false;await app.awaitClosed();}
  });
});
test('QA330 authorized pre GET cut permits HTTP before persistent drift rejection but the full post cut same file HTTP checks and cancelled FD drain stay mandatory', {timeout:15000},async()=>{
  for(const fault of ['source-before-GET','output-before-GET','receipt-before-GET','scratch-before-GET','index-before-GET','after-HEAD','cancel-after-HEAD'])await withApplicationFixture('normal',async({create,apiOrigin,primary,runDir,state,receipt})=>{
    const target=path.join(primary,'src/main.ts'),held=deferred(),release=deferred(),native=[];let probing=false,primaryOpens=0,settled=false,closes=0;
    const io={lstat,allocate:size=>Buffer.allocUnsafe(size),async open(file,flags,mode){const fd=await open(file,flags,mode);native.push(fd);const hold=probing&&file===target&&++primaryOpens===1&&['after-HEAD','cancel-after-HEAD'].includes(fault);if(!hold)return fd;
      return {stat:opts=>fd.stat(opts),async read(...args){held.resolve();await release.promise;return fd.read(...args);},async close(){closes++;await fd.close();}};}};
    let receiptMutated=false;const app=create({}, {fileIo:io,receipt:async(...args)=>{const value=await receipt(...args);return receiptMutated?{...value,actual:{...value.actual,revision:'fixture-drift'}}:value;}});await app.ready;await app.build(apiOrigin);
    if(fault==='source-before-GET')await writeFile(target,'changed source after build');
    if(fault==='output-before-GET')await writeFile(path.join(runDir,'application/src/main.ts'),'changed copy after build');
    if(fault==='receipt-before-GET')receiptMutated=true;
    if(fault==='scratch-before-GET')await writeFile(path.join(runDir,'application-tmp/unexpected'),'scratch drift',{flag:'wx'});
    if(fault==='index-before-GET'){const file=path.join(runDir,'application/dist/browser/index.html'),bytes=await readFile(file);bytes[0]^=1;await writeFile(file,bytes);}
    probing=true;const probe=app.probeIndex();void probe.then(()=>{settled=true;},()=>{settled=true;});let close;
    try{if(['after-HEAD','cancel-after-HEAD'].includes(fault)){await held.promise;assert.equal(app.summary().requests,2);assert.equal(primaryOpens,1);assert.equal(settled,false);assert.equal(closes,0);if(fault==='after-HEAD')await writeFile(target,'-mutation-during-admitted-read',{flag:'a'});else{close=app.awaitClosed();assert.equal(app.awaitClosed(),close);await tickForApplication();assert.equal(settled,false);assert.equal(closes,0);assert.equal(app.summary().closed,false);}release.resolve();}
      await assert.rejects(probe,e=>fixed(e,'PRIVACY_APPLICATION_INVALID'));assert.equal(app.summary().requests,fault==='index-before-GET'?1:2);if(['after-HEAD','cancel-after-HEAD'].includes(fault))assert.equal(closes,1);if(fault==='index-before-GET')assert.equal(app.summary().code,'HTTP_FILE');probing=false;await(close??app.awaitClosed());const summary=app.summary();assert.ok(summary.closed&&summary.code!=='OK'&&!summary.verified&&!summary.servable&&summary.openFiles===0&&summary.openStreams===0&&summary.openSockets===0);for(const fd of native)await applicationFdClosed(fd);
    }finally{release.resolve();await probe.catch(()=>{});probing=false;await app.awaitClosed();}
  });
});
