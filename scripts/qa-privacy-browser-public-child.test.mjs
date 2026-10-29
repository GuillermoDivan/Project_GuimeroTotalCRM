import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DirectResources } from './qa-process-effects.mjs';
import { root } from './qa-runtime.mjs';
import { startPrivacyBrowserPublicChild, __startPrivacyBrowserPublicChild } from './qa-privacy-browser-public-child.mjs';
import { __createPrivacySetupParent, __privacyPublicNodeObserved } from './qa-business-runtime.mjs';
import { cancellationState } from './qa-finalizer.mjs';

// Explicit FAKE spawn/FD/clock/receivers/receipt hash/actor UUID only. Genuine IPC, parsers and capture algorithms.
// No real entry, app, Java, browser, SDK, SQL, SMTP, filesystem writes or process effects.
const run = '20261028100000000-11111111-1111-4111-8111-111111111111';
const operation = '22222222-2222-4222-8222-222222222222';
const session = '33333333-3333-4333-8333-333333333333';
const actor = '44444444-4444-4444-8444-444444444444', receiptHash = 'a'.repeat(64);
const digest = value => createHash('sha256').update(value).digest('hex');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function terminal(delta = {}) {
  return { schema: 1, scope: 'OWNED_PUBLIC_AUTH_MAIL_PARTIAL', caseId: 'AUTH_MAIL', stage: 'PUBLIC_AUTH_MAIL',
    result: 'INCOMPLETE_PRIVACY', code: 'OK', c3: 'INCOMPLETE', passed: false, controlPassed: false, privacyVerified: false,
    sequenceObserved: true, publicSequenceObserved: true, standbyProbes: 1, indexProbeObserved: true,
    counts: { browser: 5, options: 2, responses: 7, assertions: 4, auxiliary: null }, helperJavaHttp: null,
    appJoined: true, browserJoined: true, channelJoined: true, closed: true, appCreating: false, channelCreating: false,
    ownerCreating: false, channelEof: true, channelFinished: true, originalsVerified: true, fdClosed: true, ...delta };
}
function fakeChild(pid) {
  const child = new EventEmitter(); Object.assign(child, { pid, stdout: new EventEmitter(), stderr: new EventEmitter(), connected: true });
  child.disconnect = () => { child.connected = false; child.emit('disconnect'); };
  child.once('close', () => child.disconnect()); return child;
}
async function harness(settings = {}) {
  let now = 100, epoch = 1000000, spawned = 0, prepared = 0, observerClosed = 0, actorCalls = 0, scheduleWork;
  const files = new Map(), sent = [], observers = [], readerFds = [], launchArgs = [], hashFiles = [], ownedFiles = [];
  const controller = new DirectResources({ runId: run, paused: () => false, guard: async file => { await settings.prepareGate?.(file); }, openFile: async file => {
    prepared++; const ino = BigInt(prepared), fd = { text: '', closed: false, closeCalls: 0, stat: async () => ({ dev: 1n, ino, size: BigInt(Buffer.byteLength(fd.text)) }),
      write: async (bytes, offset, length, position) => { fd.text = fd.text.slice(0, position) + bytes.subarray(offset, offset + length).toString(); return { bytesWritten: length }; },
      sync: async () => {}, close: async () => { fd.closeCalls++; fd.closed = true; } }; files.set(file, fd); return fd;
  } });
  const directory = path.join(root, 'reports', 'privacy-browser', run);
  const jvmCapability = await controller.prepare(path.join(directory, 'public-jvm-control.ctl'));
  const jvmBinding = controller.binding(jvmCapability);
  const original = fakeChild(7891), jvm = fakeChild(7892);
  const announcement = (binding, pid, phase) => `CRM_QA_CONTROL run=${run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=${pid} phase=${phase}`;
  let init, bootstrap;
  original.send = (message, callback) => {
    sent.push(message);
    if (!init) {
      init = message;
      if(settings.disconnectBeforeBound){callback();queueMicrotask(()=>original.disconnect());return;}
      const binding = controller.summary().resources.find(row => row.pid === original.pid);
      const fields = { CRM_QA_CONTROL_RESOURCE: binding.resourceId, CRM_QA_CONTROL_HASH: binding.controlHash };
      original.stdout.emit('data', Buffer.from(announcement(fields, settings.wrongPid ? 9999 : original.pid, 'BOUND') + '\n'));
      const { receiptSha256, actorId, ...identities } = message;
      bootstrap = { ...identities, nonce: 'n'.repeat(43), origin: 'http://127.0.0.1:45123', ...settings.bootstrap };
      if (!settings.noBootstrap) queueMicrotask(() => original.emit('message', bootstrap));
    }
    settings.onSend?.(message); callback();
  };
  const deps = { spawn: (...args) => { spawned++; launchArgs.push(args); settings.onSpawn?.(); if (settings.spawnThrows) throw new Error('PRIVATE_NATIVE_DETAIL'); return original; },
    owned: async value => { ownedFiles.push(value); if (settings.owned) await settings.owned(value); return value; },
    shaFile: async file => { assert.equal(spawned, 0); hashFiles.push(file); return settings.hash ? settings.hash(file, hashFiles.length) : receiptHash; },
    actorUUID: () => { actorCalls++; return settings.actorUUID ? settings.actorUUID() : actor; },
    receiver: async (file, expectedRun, resource, hash) => {
      const fd = files.get(file); assert.ok(fd && expectedRun === run && hash === digest(fd.text.split('\n')[0] + '\n'));
      const readerFd = { closed: false }; readerFds.push(readerFd); // Distinct FAKE reader FD, not the control FD owned by DirectResources.
      if (settings.receiverRejectAt === readerFds.length) throw Object.assign(new Error('PRIVATE_READER_CREATED_WITHOUT_RETURN'), { code: 'ENOENT' });
      const observer = { closed: false, bootstrapAllowed: async () => {
        if (settings.gate) await settings.gate(file);
        return fd.text.split('\n').length === 2;
      }, stopped: async () => fd.text.includes('STOP_RESOURCE'), close: async () => {
        observerClosed++; if (settings.observerCloseFails) throw new Error('PRIVATE_CLOSE_DETAIL');
        if (settings.observerCloseWait) await settings.observerCloseWait();
        observer.closed = true; readerFd.closed = true; } };
      observers.push(observer); await settings.receiverWait?.(readerFds.length); return observer;
    }, epoch: () => epoch, now: () => now, schedule: (action, delay) => { scheduleWork = { action, delay, cancelled: false }; return scheduleWork; },
    cancel: timer => { if (timer) timer.cancelled = true; } };
  const options = { controller, directory, env: { PATH: 'FAKE_PATH', NODE_OPTIONS: 'not forwarded', CRM_QA_PROFILE: 'not forwarded' },
    run, operation, jvmCapability, deadlineEpoch: epoch + 600000 };
  const start = (delta = {}) => __startPrivacyBrowserPublicChild({ ...options, ...delta }, deps);
  let jvmLaunch;
  const bindJvm = async () => {
    jvmLaunch = await controller.launch(jvmCapability, () => jvm);
    assert.ok(controller.acknowledge(jvmCapability, announcement(jvmBinding, jvm.pid, 'BOUND')));
  };
  const peer = () => ({ run, operation, resource: jvmBinding.CRM_QA_CONTROL_RESOURCE, port: 45124, session });
  const nodeBinding = () => { const row = controller.summary().resources.find(value => value.pid === original.pid);
    return { CRM_QA_CONTROL_RESOURCE: row.resourceId, CRM_QA_CONTROL_HASH: row.controlHash }; };
  const finish = (value = terminal(), flags = {}) => {
    if (!flags.noAck) original.stdout.emit('data', Buffer.from(announcement(nodeBinding(), original.pid, 'CLOSED') + '\n'));
    if (!flags.noTerminal) original.stdout.emit('data', Buffer.from('CRM_QA_PRIVACY_PUBLIC_END ' + JSON.stringify(value) + '\n'));
    if (!flags.noEof) { if(!flags.noStdoutEof)original.stdout.emit('end');if(!flags.noStderrEof)original.stderr.emit('end'); }
    if (!flags.noExit) original.emit('exit', flags.exitCode ?? 0, null);
    if (!flags.noClose) original.emit('close', flags.exitCode ?? 0, null);
  };
  const cleanupJvm = async () => {
    if (jvmLaunch) { controller.acknowledge(jvmCapability, announcement(jvmBinding, jvm.pid, 'CLOSED'));
      jvm.emit('exit', 0, null); jvm.emit('close', 0, null); await jvmLaunch.done; }
    await controller.dispose(jvmCapability);
  };
  return { start, options, deps, controller, jvmCapability, original, jvm, sent, observers, readerFds, files, launchArgs, hashFiles, ownedFiles, bindJvm, peer, finish,
    nodeBinding, cleanupJvm, setNow: value => { now = value; }, setEpoch: value => { epoch = value; }, timer: () => scheduleWork,
    counts: () => ({ spawned, prepared, observerClosed, actorCalls }), bootstrap: () => bootstrap, announcement };
}
const isRejected = value => assert.rejects(value, { message: 'PRIVACY_PUBLIC_CHILD_REJECTED' });
async function admitted(settings) { const h = await harness(settings), cap = h.start(); await cap.ready; await h.bindJvm(); await cap.handoffPeer(h.peer(), h.jvmCapability); return { h, cap }; }
test('PUBLIC active adapter rejects observed legacy3/min4 END even with authentic original control and physical terminals',async()=>{
  const {h,cap}=await admitted();h.finish(terminal({counts:{browser:4,options:2,responses:4,assertions:3,auxiliary:null}}));
  const result=await cap.done;assert.ok(!result.transportVerified&&!result.publicSequenceObserved&&result.summary===null);
  await cap.dispose();assert.equal(cap.summary().disposed,true);await h.cleanupJvm();
});

test('PUBLIC failed pre-BOUND root disposes its physical Node control once without verifying transport or disposing borrowed JVM',async()=>{
  const h=await harness({disconnectBeforeBound:true}),cap=h.start();await isRejected(cap.ready);
  const nodeCap=h.controller.capabilities().find(value=>value!==h.jvmCapability),fd=h.files.get(h.controller.binding(nodeCap).CRM_QA_STOP_FILE);
  let disposed=false;const disposing=cap.dispose().then(()=>{disposed=true;});void disposing.catch(()=>{});await tick();assert.equal(disposed,false);assert.equal(fd.closed,false);
  h.finish(terminal(),{noAck:true,noTerminal:true,exitCode:1});const result=await cap.done;
  assert.ok(!result.transportVerified&&!result.publicSequenceObserved&&!result.passed&&!result.controlPassed&&!result.privacyVerified);
  const row=h.controller.summary().resources.find(value=>value.pid===h.original.pid);assert.ok(row.exited&&row.streamClosed&&!row.verified);
  await disposing;await cap.dispose();assert.equal(fd.closed,true);assert.equal(fd.closeCalls,1);assert.equal(cap.summary().disposed,true);
  assert.equal(h.counts().observerClosed,2);assert.equal(h.controller.summary().resources.find(value=>value.resourceId===h.controller.binding(h.jvmCapability).CRM_QA_CONTROL_RESOURCE).disposed,false);
  assert.equal((await cap.done).publicSequenceObserved,false);await h.cleanupJvm();
});
test('PUBLIC parent rollback finishes and disarms only after failed Node original terminals and mandatory sibling dispositions',async()=>{
  const h=await harness({disconnectBeforeBound:true}),signals=new EventEmitter(),state=cancellationState();let cap,argsClosed=0,disarmed=false,settled=false;
  const parent=__createPrivacySetupParent({controller:h.controller,capability:h.jvmCapability,state,selector:'privacy-browser-public-auth-mail',
    argumentFile:{close:async()=>{argsClosed++;}},startNode:deadlineEpoch=>(cap=h.start({deadlineEpoch})),nodeObservation:__privacyPublicNodeObserved,changed:()=>{},incident:()=>{}},
    {signals,now:()=>1000000,monotonicNow:()=>100,setTimeout:()=>({fakeTimer:true}),clearTimeout:()=>{disarmed=true;}});
  await assert.rejects(parent.prepareNode());const work=parent.rollback().then(()=>{settled=true;});await tick();
  assert.equal(argsClosed,1);assert.equal(h.controller.summary().resources.find(value=>value.resourceId===h.controller.binding(h.jvmCapability).CRM_QA_CONTROL_RESOURCE).disposed,true);
  assert.equal(settled,false);assert.equal(disarmed,false);assert.equal(signals.listenerCount('SIGINT'),1);
  h.finish(terminal(),{noAck:true,noTerminal:true,exitCode:1});await work;
  assert.equal(parent.failed,true);assert.equal(settled,true);assert.equal(disarmed,true);assert.equal(signals.listenerCount('SIGINT'),0);assert.equal(signals.listenerCount('SIGTERM'),0);
  const nodeCap=h.controller.capabilities().find(value=>value!==h.jvmCapability),fd=h.files.get(h.controller.binding(nodeCap).CRM_QA_STOP_FILE);
  assert.equal(fd.closed,true);assert.equal(fd.closeCalls,1);assert.equal((await cap.done).transportVerified,false);assert.equal((await cap.done).publicSequenceObserved,false);
});

test('PUBLIC adapter imports safely and exposes no CLI/runtime selector', async () => {
  assert.equal(typeof startPrivacyBrowserPublicChild, 'function');
  const source = await readFile(new URL('./qa-privacy-browser-public-child.mjs', import.meta.url), 'utf8');
  assert.ok(!source.includes('process.argv') && !source.includes('process.env') && !source.includes('process.kill') && !source.includes('.kill('));
});
test('PUBLIC capability precedes effects; fixed entry/env and exact bootstrap/peer retain parent end', async () => {
  const h = await harness(), cap = h.start(); assert.equal(h.counts().spawned, 0); assert.equal(h.counts().prepared, 1);
  assert.equal(JSON.stringify(cap), '{}'); assert.ok(Object.isFrozen(cap));
  const bootstrap = await cap.ready;
  assert.equal(bootstrap.deadlineEpoch, h.options.deadlineEpoch); assert.ok(Object.isFrozen(bootstrap));
  assert.equal(Object.keys(h.sent[0]).sort().join(), 'actorId,caseId,deadlineEpoch,jvmResource,nodeResource,operation,receiptSha256,run,schema,stage');
  assert.equal(h.sent[0].actorId, actor); assert.equal(h.sent[0].receiptSha256, receiptHash);
  assert.equal(h.counts().actorCalls, 1);
  const receiptFile = path.join(root, 'reports', 'tool-cache', 'frontend-receipt.json');
  assert.deepEqual(h.hashFiles, [receiptFile, receiptFile]); assert.ok(h.ownedFiles.filter(file => file === receiptFile).length === 2);
  assert.equal(Object.keys(bootstrap).sort().join(), 'caseId,deadlineEpoch,jvmResource,nodeResource,nonce,operation,origin,run,schema,stage');
  assert.ok(bootstrap.nodeResource !== bootstrap.jvmResource);
  const [executable, args, launch] = h.launchArgs[0]; assert.equal(executable, process.execPath);
  assert.deepEqual(args, [path.join(root, 'scripts', 'qa-privacy-browser-public-entry.mjs')]);
  assert.equal(launch.env.NODE_OPTIONS, undefined); assert.equal(launch.env.CRM_QA_PROFILE, undefined);
  await h.bindJvm(); await cap.handoffPeer(h.peer(), h.jvmCapability);
  assert.equal(Object.keys(h.sent[1]).sort().join(), 'caseId,jvmResource,nodeResource,operation,port,run,schema,session,stage');
  h.finish(); const result = await cap.done;
  assert.ok(result.transportVerified && result.publicSequenceObserved && !result.passed && !result.controlPassed && !result.privacyVerified);
  assert.ok(!JSON.stringify(cap.summary()).includes('nnnn') && !JSON.stringify(result).includes('nnnn'));
  await cap.close(); await cap.dispose(); assert.equal(h.counts().observerClosed, 2); assert.equal(cap.summary().code, 'OK');
  assert.equal(h.controller.summary().resources.find(row => row.resourceId === bootstrap.jvmResource).disposed, false);
  await h.cleanupJvm();
});
test('PUBLIC admission rejects old/copied/unowned JVM capabilities and malformed deadline/identities before effects', async () => {
  const h = await harness();
  for (const delta of [{ jvmCapability: {} }, { deadlineEpoch: 1000000 }, { deadlineEpoch: 1600001 }, { deadlineEpoch: '1600000' },
    { directory: h.options.directory + '/x' }, { operation: 'wrong' }, { extra: true }, { actorId: actor }, { receiptSha256: receiptHash }]) assert.throws(() => h.start(delta));
  await h.controller.dispose(h.jvmCapability); assert.throws(() => h.start());
  assert.equal(h.counts().spawned, 0);
});
test('PUBLIC native UUID is minted once; receipt and actor env/CLI-style fields cannot replace fixed inputs', async () => {
  const h = await harness(); let calls = 0, touched = 0;
  h.deps.actorUUID = () => { calls++; return randomUUID(); };
  for (const key of ['actorId', 'receiptSha256', 'CRM_QA_ACTOR_ID', 'CRM_QA_RECEIPT_SHA256'])
    Object.defineProperty(h.options.env, key, { get: () => { touched++; throw new Error('PRIVATE_ENV_DETAIL'); } });
  const cap = h.start(); await cap.ready;
  assert.match(h.sent[0].actorId, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  assert.equal(calls, 1); assert.equal(touched, 0); assert.equal(h.sent[0].receiptSha256, receiptHash);
  assert.equal(h.launchArgs[0][2].env.CRM_QA_ACTOR_ID, undefined);
  assert.equal(h.launchArgs[0][2].env.CRM_QA_RECEIPT_SHA256, undefined);
  await h.bindJvm(); await cap.handoffPeer(h.peer(), h.jvmCapability); h.finish(); await cap.done; await cap.dispose();
  assert.equal(calls, 1); await h.cleanupJvm();
});
test('PUBLIC changed or invalid fixed receipt is rejected before spawn without renewing deadline', async () => {
  for (const variant of ['changed', 'invalid', 'error']) {
    const h = await harness({ hash: (file, ordinal) => {
      if (variant === 'error') throw new Error('PRIVATE_RECEIPT_DETAIL');
      return variant === 'changed' ? (ordinal === 1 ? receiptHash : 'b'.repeat(64)) : 'invalid';
    } }), cap = h.start();
    await isRejected(cap.ready); const outcome = await cap.done; await cap.dispose();
    assert.equal(h.counts().spawned, 0); assert.equal(h.sent.length, 0); assert.equal(outcome.publicSequenceObserved, false);
    assert.equal(h.counts().actorCalls, variant === 'changed' ? 1 : 0); assert.equal(h.timer().delay, 600000);
    assert.ok(!JSON.stringify({ state: cap.summary(), outcome }).includes('PRIVATE_RECEIPT_DETAIL')); await h.cleanupJvm();
  }
});
test('PUBLIC STOP/expiry during either receipt hash denies UUID or spawn after the awaited IO', async () => {
  for (const ordinal of [1, 2]) for (const reason of ['stop', 'expiry']) {
    const wait = deferred(), entered = deferred(), h = await harness({ hash: async (file, count) => {
      if (count === ordinal) { entered.resolve(); await wait.promise; } return receiptHash;
    } }), cap = h.start(); await entered.promise;
    if (reason === 'stop') void cap.close(); else h.setNow(600101);
    wait.resolve(); await isRejected(cap.ready); const outcome = await cap.done; await cap.dispose();
    assert.equal(h.counts().spawned, 0); assert.equal(h.sent.length, 0);
    assert.equal(h.counts().actorCalls, ordinal === 1 ? 0 : 1); assert.equal(outcome.publicSequenceObserved, false);
    assert.equal(h.hashFiles.length, ordinal); await h.cleanupJvm();
  }
});
test('PUBLIC STOP after owned receipt path IO prevents hashing and UUID effects', async () => {
  const wait = deferred(), entered = deferred(), h = await harness({ owned: async file => {
    if (file.endsWith('frontend-receipt.json')) { entered.resolve(); await wait.promise; }
  } }), cap = h.start(); await entered.promise; void cap.close(); wait.resolve();
  await isRejected(cap.ready); await cap.done; await cap.dispose();
  assert.equal(h.hashFiles.length, 0); assert.equal(h.counts().actorCalls, 0); assert.equal(h.counts().spawned, 0); await h.cleanupJvm();
});
test('PUBLIC invalid privately minted UUID is rejected instead of accepting caller actor metadata', async () => {
  const h = await harness({ actorUUID: () => 'invalid' }), cap = h.start();
  await isRejected(cap.ready); await cap.done; await cap.dispose();
  assert.equal(h.counts().actorCalls, 1); assert.equal(h.counts().spawned, 0); assert.equal(h.sent.length, 0); await h.cleanupJvm();
});
test('PUBLIC STOP while owned await pending blocks prepare and spawn; close remains cooperative', async () => {
  const wait = deferred(), h = await harness({ owned: () => wait.promise }), cap = h.start(); await tick();
  const closing = cap.close(); wait.resolve(); await isRejected(cap.ready); await closing; await cap.dispose();
  assert.equal(h.counts().prepared, 1); assert.equal(h.counts().spawned, 0); await h.cleanupJvm();
});
test('PUBLIC queued JVM STOP denies downstream effects even while row is PREPARED', async () => {
  const h = await harness(); await h.controller.prime(h.jvmCapability, 'stop'); const cap = h.start();
  await isRejected(cap.ready); await cap.done; await cap.dispose(); assert.equal(h.counts().spawned, 0); await h.cleanupJvm();
});
test('PUBLIC late prepared Node prefix is retained until return and cannot spawn after STOP', async () => {
  const wait = deferred(), h = await harness({ prepareGate: file => file.endsWith('privacy-public-node-control.ctl') ? wait.promise : undefined });
  const cap = h.start(); await tick(); const closing = cap.close(); let settled = false;
  void cap.done.then(() => { settled = true; }); await tick(); assert.equal(settled, false);
  assert.equal(cap.summary().creationUnknown, true); assert.equal(h.counts().spawned, 0);
  wait.resolve(); await isRejected(cap.ready); await closing; await cap.dispose(); await h.cleanupJvm();
});
test('PUBLIC disposed JVM during asynchronous preparation denies Node spawn', async () => {
  const wait = deferred(), h = await harness({ owned: () => wait.promise }), cap = h.start(); await tick();
  await h.controller.dispose(h.jvmCapability); wait.resolve(); await isRejected(cap.ready); await cap.done; await cap.dispose();
  assert.equal(h.counts().spawned, 0);
});
test('PUBLIC consumes preparation time; wallclock regression cannot renew the retained monotonic end', async () => {
  const wait = deferred(), h = await harness({ owned: () => wait.promise }), cap = h.start(); await tick();
  h.setEpoch(-999999); h.setNow(600101); wait.resolve(); await isRejected(cap.ready); await cap.done; await cap.dispose();
  assert.equal(h.counts().spawned, 0); assert.equal(h.timer().delay, 600000); await h.cleanupJvm();
});
test('PUBLIC monotonic regression after await denies creation', async () => {
  const wait = deferred(), h = await harness({ owned: () => wait.promise }), cap = h.start(); await tick();
  h.setNow(99); wait.resolve(); await isRejected(cap.ready); await cap.done; await cap.dispose();
  assert.equal(h.counts().spawned, 0); await h.cleanupJvm();
});
test('PUBLIC handoff requires live original BOUND JVM and exact peer, not JSON ownership', async () => {
  for (const variant of ['prepared', 'disposed', 'clone', 'extra', 'deadline', 'expired', 'stopped']) {
    const h = await harness(), cap = h.start(); await cap.ready;
    if (variant !== 'prepared') await h.bindJvm();
    if (variant === 'disposed') { h.jvm.emit('exit', 0, null); h.jvm.emit('close', 0, null); await h.controller.dispose(h.jvmCapability); }
    if (variant === 'expired') h.setNow(600101);
    if (variant === 'stopped') await h.controller.stop(h.jvmCapability);
    const value = { ...h.peer(), ...(variant === 'extra' ? { extra: true } : variant === 'deadline' ? { deadlineEpoch: h.options.deadlineEpoch } : {}) };
    await isRejected(cap.handoffPeer(value, variant === 'clone' ? {} : h.jvmCapability));
    assert.equal(h.sent.length, 1); h.finish(); const result = await cap.done; assert.equal(result.publicSequenceObserved, false);
    await cap.dispose(); await h.cleanupJvm();
  }
});
test('PUBLIC bootstrap rejects profile/identity/deadline drift and wrong PID original FD announcement', async () => {
  for (const settings of [{ bootstrap: { deadlineEpoch: 1600001 } }, { bootstrap: { stage: 'BUILD_REGISTER_INPUTS' } },
    { bootstrap: { nonce: 'n'.repeat(32) } }, { bootstrap: { extra: true } }, { wrongPid: true }]) {
    const h = await harness(settings), cap = h.start(); await isRejected(cap.ready);
    h.finish(); const result = await cap.done; assert.equal(result.publicSequenceObserved, false);
    await cap.dispose();assert.equal((await cap.done).publicSequenceObserved,false);await h.cleanupJvm();
  }
});
test('PUBLIC exit0/C3 nominal alone never observes sequence; terminal required', async () => {
  const { h, cap } = await admitted(); h.finish(terminal(), { noTerminal: true });
  const result = await cap.done; assert.equal(result.publicSequenceObserved, false); assert.equal(result.summary, null);
  await cap.dispose(); await h.cleanupJvm();
});
test('PUBLIC expired terminal denies observation even before deadline callback is delivered', async () => {
  const { h, cap } = await admitted(); h.setNow(600101); h.finish();
  const result = await cap.done; assert.equal(result.transportVerified, false); assert.equal(result.publicSequenceObserved, false);
  assert.equal(cap.summary().code, 'DEADLINE'); await cap.dispose(); await h.cleanupJvm();
});
test('PUBLIC rejects nonce leaks, unknown output, malformed UTF8, stderr and duplicate terminal without raw evidence', async () => {
  for (const variant of ['nonce', 'unknown', 'utf8', 'stderr', 'duplicate']) {
    const { h, cap } = await admitted();
    if (variant === 'nonce') h.original.stdout.emit('data', Buffer.from('n'.repeat(43) + '\n'));
    if (variant === 'unknown') h.original.stdout.emit('data', Buffer.from('UNKNOWN_PRIVATE_DETAIL\n'));
    if (variant === 'utf8') h.original.stdout.emit('data', Buffer.from([0xc3, 0x28]));
    if (variant === 'stderr') h.original.stderr.emit('data', Buffer.from('PRIVATE_STDERR'));
    if (variant === 'duplicate') { h.original.stdout.emit('data', Buffer.from(h.announcement(h.nodeBinding(), h.original.pid, 'CLOSED') + '\n'));
      h.original.stdout.emit('data', Buffer.from('CRM_QA_PRIVACY_PUBLIC_END ' + JSON.stringify(terminal()) + '\n')); }
    h.finish(); const result = await cap.done;
    assert.ok(!result.transportVerified && !result.publicSequenceObserved);
    const projected = JSON.stringify({ summary: cap.summary(), result });
    assert.ok(!projected.includes('PRIVATE') && !projected.includes('nnnn'));
    await cap.dispose();assert.equal((await cap.done).transportVerified,false);await h.cleanupJvm();
  }
});
test('PUBLIC UTF8 split is decoded by original capture; incomplete tail denies acceptance', async () => {
  const { h, cap } = await admitted();
  h.finish(terminal(), { noEof: true, noExit: true, noClose: true }); h.original.stdout.emit('data', Buffer.from([0xc3]));
  h.original.stdout.emit('end'); h.original.stderr.emit('end'); h.original.emit('exit', 0, null); h.original.emit('close', 0, null);
  assert.equal((await cap.done).publicSequenceObserved, false); await cap.dispose(); await h.cleanupJvm();
});
test('PUBLIC unsolicited private message denies peer handoff, without interpreting payload as ownership', async () => {
  const h = await harness(), cap = h.start(); await cap.ready; await h.bindJvm();
  h.original.emit('message', { private: 'PRIVATE_PAYLOAD' });
  await isRejected(cap.handoffPeer(h.peer(), h.jvmCapability)); assert.equal(h.sent.length, 1);
  h.finish(); assert.equal((await cap.done).publicSequenceObserved, false); await cap.dispose(); await h.cleanupJvm();
});
test('PUBLIC async process error cannot settle or dispose before actual physical terminal barriers', async () => {
  const { h, cap } = await admitted(); h.original.emit('error', new Error('PRIVATE_PROCESS_DETAIL')); await tick();
  let settled = false; void cap.done.then(() => { settled = true; }); await tick(); assert.equal(settled, false);
  assert.equal(h.counts().observerClosed, 2); h.finish();
  const result = await cap.done; assert.equal(result.transportVerified, false); assert.equal(result.publicSequenceObserved, false);
  await cap.dispose(); assert.equal(h.counts().observerClosed, 2);assert.equal((await cap.done).transportVerified,false);await h.cleanupJvm();
});
test('PUBLIC exit+close+both EOF are independent physical barriers; FD stays held until each returns', async () => {
  for (const missing of ['noExit', 'noClose', 'noEof','noStdoutEof','noStderrEof']) {
    const { h, cap } = await admitted(); let settled = false;
    void cap.done.then(() => { settled = true; });let disposed=false;const disposing=cap.dispose().then(()=>{disposed=true;});
    h.finish(terminal(), { [missing]: true }); await tick();
    assert.equal(settled, false); assert.equal(h.counts().observerClosed, 0);
    const row = h.controller.summary().resources.find(value => value.pid === h.original.pid); assert.equal(row.disposed, false);assert.equal(disposed,false);
    if (missing === 'noExit') h.original.emit('exit', 0, null);
    if (missing === 'noClose') h.original.emit('close', 0, null);
    if (missing === 'noEof') { h.original.stdout.emit('end'); h.original.stderr.emit('end'); }
    if (missing === 'noStdoutEof') h.original.stdout.emit('end');if(missing==='noStderrEof')h.original.stderr.emit('end');
    const result = await cap.done; assert.equal(result.publicSequenceObserved, missing === 'noExit' ? false : true);
    await disposing;await cap.dispose();await h.cleanupJvm();
  }
});
test('PUBLIC missing authentic CLOSED announcement denies transport but permits owned physical disposal, never JSON acceptance', async () => {
  const { h, cap } = await admitted(); h.finish(terminal(), { noAck: true });
  assert.equal((await cap.done).publicSequenceObserved, false); await cap.dispose();
  const row = h.controller.summary().resources.find(value => value.pid === h.original.pid); assert.equal(row.disposed, true);assert.equal(row.verified,false);
  assert.equal(h.counts().observerClosed, 2); await h.cleanupJvm();
});
test('PUBLIC disposal initiates both observer siblings despite one close rejection and retains control FD', async () => {
  const { h, cap } = await admitted({ observerCloseFails: true }); h.finish(); await cap.done;
  await isRejected(cap.dispose()); assert.equal(h.counts().observerClosed, 2);
  await isRejected(cap.dispose()); assert.equal(h.counts().observerClosed, 2); // Same rejected closers, never another close invocation.
  assert.ok(h.readerFds.every(fd => !fd.closed));
  assert.ok(Object.values(cap.summary().observers).every(slot => slot.returned && slot.closeStarted && !slot.closed && slot.closeFailed));
  assert.equal(cap.summary().disposed, false);
  assert.equal(h.controller.summary().resources.find(row => row.pid === h.original.pid).disposed, false); await h.cleanupJvm();
});
test('PUBLIC deadline while bootstrap pending seals admission and requests STOP without PID signals', async () => {
  const h = await harness({ noBootstrap: true }), cap = h.start(); await tick();
  h.setNow(600101); h.timer().action(); await isRejected(cap.ready);
  assert.equal(h.controller.summary().resources.find(row => row.pid === h.original.pid).phase, 'STOP_REQUESTED');
  h.finish(); assert.equal((await cap.done).publicSequenceObserved, false); await cap.dispose(); await h.cleanupJvm();
});
test('PUBLIC missing return retains UNKNOWN, observers and the genuine DirectResources FD; no metadata can release it', async () => {
  const h = await harness({ spawnThrows: true }), cap = h.start(); await isRejected(cap.ready);
  let settled = false; void cap.done.then(() => { settled = true; }); void cap.dispose().catch(() => {}); await tick();
  assert.equal(settled, false); assert.equal(cap.summary().creationUnknown, true); assert.equal(h.counts().observerClosed, 2);
  assert.ok(h.observers.every(observer => observer.closed)); // Close known reader siblings; the original control FD remains UNKNOWN.
  assert.equal(h.controller.summary().resources.find(row => row.resourceId !== h.controller.binding(h.jvmCapability).CRM_QA_CONTROL_RESOURCE).disposed, false);
  const unknownCap = h.controller.capabilities().find(value => value !== h.jvmCapability);
  await assert.rejects(h.controller.dispose(unknownCap), /LIFETIME_PENDING/);
  assert.equal(cap.summary().passed, false); await h.cleanupJvm();
});
test('PUBLIC each reader factory creating then rejecting retains UNKNOWN and closes every known sibling independently', async () => {
  for (const receiverRejectAt of [1, 2]) {
    const h = await harness({ receiverRejectAt }), cap = h.start(); await isRejected(cap.ready);
    let doneSettled = false, disposeSettled = false;
    void cap.done.then(() => { doneSettled = true; }, () => { doneSettled = true; });
    void cap.dispose().then(() => { disposeSettled = true; }, () => { disposeSettled = true; });
    await tick(); await tick();
    assert.equal(doneSettled, false); assert.equal(disposeSettled, false);
    const state = cap.summary(), slot = receiverRejectAt === 1 ? state.observers.jvm : state.observers.node;
    assert.ok(state.creationUnknown && !state.disposed && !state.attempted && !state.childObserved);
    assert.ok(slot.invoked && !slot.returned && !slot.closed && !slot.closeStarted);
    assert.equal(h.counts().spawned, 0); assert.equal(h.counts().observerClosed, receiverRejectAt - 1);
    assert.equal(h.readerFds.length, receiverRejectAt); assert.equal(h.readerFds.at(-1).closed, false);
    if (receiverRejectAt === 2) {
      assert.equal(h.readerFds[0].closed, true); assert.equal(state.observers.jvm.closed, true);
      const node = h.controller.summary().resources.find(row => row.resourceId !== h.controller.binding(h.jvmCapability).CRM_QA_CONTROL_RESOURCE);
      assert.ok(node.phase === 'PREPARED' && !node.disposed);
    }
    assert.ok([...h.files.values()].every(fd => !fd.closed)); // Neither the unknown Node prefix nor the borrowed JVM capability was disposed.
    assert.ok(!JSON.stringify(state).includes('PRIVATE_READER')); await h.cleanupJvm();
  }
});
test('PUBLIC rejection before reader creator invocation remains genuinely zero-attempt and cleanable', async () => {
  const h = await harness({ owned: async () => { throw new Error('PRIVATE_PRECREATOR'); } }), cap = h.start();
  await isRejected(cap.ready); const outcome = await cap.done; await cap.dispose();
  assert.equal(outcome.publicSequenceObserved, false); assert.equal(cap.summary().creationUnknown, false);
  assert.ok(Object.values(cap.summary().observers).every(slot => !slot.invoked));
  assert.equal(h.readerFds.length, 0); assert.equal(h.counts().spawned, 0); assert.equal(cap.summary().disposed, true);
  assert.ok([...h.files.values()].every(fd => !fd.closed)); await h.cleanupJvm();
});
test('PUBLIC observer closer is the retained original reference, not a later replacement on the returned object', async () => {
  const h = await harness(), cap = h.start(); await cap.ready; let replacements = 0;
  for (const observer of h.observers) observer.close = async () => { replacements++; throw new Error('PRIVATE_REPLACEMENT_CLOSER'); };
  await h.bindJvm(); await cap.handoffPeer(h.peer(), h.jvmCapability); h.finish(); await cap.done; await cap.dispose();
  assert.equal(replacements, 0); assert.equal(h.counts().observerClosed, 2); assert.ok(h.readerFds.every(fd => fd.closed));
  assert.ok(Object.values(cap.summary().observers).every(slot => slot.closed && !slot.closeFailed)); await h.cleanupJvm();
});
test('PUBLIC late reader return after STOP retains and closes that original, while known sibling closes before the return', async () => {
  const wait = deferred(), entered = deferred(), h = await harness({ receiverWait: async ordinal => {
    if (ordinal === 2) { entered.resolve(); await wait.promise; }
  } }), cap = h.start(); await entered.promise; const closing = cap.close(); await tick();
  assert.equal(cap.summary().creationUnknown, true); assert.equal(h.readerFds[0].closed, true); assert.equal(h.readerFds[1].closed, false);
  wait.resolve(); await isRejected(cap.ready); await closing; await cap.dispose();
  assert.equal(cap.summary().creationUnknown, false); assert.equal(h.counts().spawned, 0);
  assert.equal(h.counts().observerClosed, 2); assert.ok(h.readerFds.every(fd => fd.closed)); await h.cleanupJvm();
});
test('PUBLIC expiry at shared callback entry arms attempt before gates: spawn zero still retains genuine shared UNKNOWN', async () => {
  const h = await harness(); let launchGates = 0;
  h.controller.paused = () => { launchGates++; h.setNow(600101); return false; };
  const cap = h.start(); await isRejected(cap.ready); let doneSettled = false, disposeSettled = false;
  void cap.done.then(() => { doneSettled = true; }, () => { doneSettled = true; });
  void cap.dispose().then(() => { disposeSettled = true; }, () => { disposeSettled = true; }); await tick();
  assert.equal(launchGates, 1); assert.equal(h.counts().spawned, 0); assert.equal(doneSettled, false); assert.equal(disposeSettled, false);
  assert.ok(cap.summary().attempted && cap.summary().creationUnknown && !cap.summary().disposed && !cap.summary().childObserved);
  assert.equal(h.counts().observerClosed, 2);
  const nodeCap = h.controller.capabilities().find(value => value !== h.jvmCapability);
  await assert.rejects(h.controller.dispose(nodeCap), /LIFETIME_PENDING/);
  const node = h.controller.summary().resources.find(row => row.resourceId !== h.controller.binding(h.jvmCapability).CRM_QA_CONTROL_RESOURCE);
  assert.ok(node.failed && !node.exited && !node.streamClosed && !node.disposed); await h.cleanupJvm();
});
test('PUBLIC genuine shared hold before callback does not arm attempt or UNKNOWN and releases only its preparation', async () => {
  const h = await harness(); h.controller.paused = () => true;
  const cap = h.start(); await isRejected(cap.ready); const result = await cap.done; await cap.dispose();
  assert.equal(result.publicSequenceObserved, false); assert.equal(h.counts().spawned, 0);
  assert.ok(!cap.summary().attempted && !cap.summary().creationUnknown && cap.summary().disposed);
  assert.equal(h.counts().observerClosed, 2);
  const rows = h.controller.summary().resources;
  assert.equal(rows.find(row => row.resourceId === h.controller.binding(h.jvmCapability).CRM_QA_CONTROL_RESOURCE).disposed, false);
  assert.equal(rows.find(row => row.resourceId !== h.controller.binding(h.jvmCapability).CRM_QA_CONTROL_RESOURCE).disposed, true);
  await h.cleanupJvm();
});
test('PUBLIC known root STOP and both observer closers start independently of pending sibling close barriers', async () => {
  const wait = deferred(), { h, cap } = await admitted({ observerCloseWait: () => wait.promise });
  h.original.emit('error', new Error('PRIVATE_ROOT_FAILURE')); await tick();
  assert.equal(h.counts().observerClosed, 2); assert.ok(h.readerFds.every(fd => !fd.closed));
  const node = h.controller.summary().resources.find(row => row.pid === h.original.pid);
  assert.equal(node.phase, 'STOP_REQUESTED'); assert.equal(node.disposed, false);
  let doneSettled = false; void cap.done.then(() => { doneSettled = true; }); await tick(); assert.equal(doneSettled, false);
  h.finish(); assert.equal((await cap.done).publicSequenceObserved, false);
  let disposed=false;const disposing=cap.dispose().then(()=>{disposed=true;});await tick();
  assert.equal(disposed,false);assert.equal(cap.summary().disposed,false);wait.resolve();await disposing;
  assert.equal(cap.summary().disposed,true);assert.equal((await cap.done).transportVerified,false);
  assert.equal(h.counts().observerClosed, 2); assert.ok(h.readerFds.every(fd => fd.closed)); await h.cleanupJvm();
});
