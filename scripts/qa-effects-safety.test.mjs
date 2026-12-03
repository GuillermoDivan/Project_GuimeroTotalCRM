import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { mkdir, mkdtemp, rm, readFile, rename, writeFile } from 'node:fs/promises';
import { OwnershipLedger, parseCimObservation } from './qa-process-ownership.mjs';
import { DirectResources, controlHeader, controlStopped, openControlReceiver } from './qa-process-effects.mjs';
import { Processes, javaPreflight, nodePreflight, captureProcessObservation, root, owned, environment, validateEvidence } from './qa-runtime.mjs';
import { browserProbe } from './qa-browser-probe.mjs';
import { main, ownedAngular, ownedNode, stopBuilderOnce } from './qa.mjs';

// Actual factories/callers, NO-OS fake roots. Own filesystem/FD units are permitted. No native process/app/collector.
const clock = at => ({ domain: 'unit-test', epoch: 'run-1', resolution: '1', before: String(at), after: String(at) });
const controller = { pid: 10, parent: 1, born: '10' }, rootRow = { pid: 100, parent: 10, born: '200' };
function ledger() {
  const value = new OwnershipLedger('effect-unit');
  value.registerRoot({ pid: 100, parent: 10, parentBorn: '10', before: '190', after: '205', handle: {}, clock: clock(190) });
  value.observe([controller, rootRow], clock(250), { complete: true, gaps: [] }); return value;
}
async function fixture({ partial = false, reject = false, delay, installer } = {}) {
  let text = '', closed = false, writes = 0, initialized = false;
  const fakeFd = {
    stat: async () => { if (closed) throw new Error('Disposed'); return { dev: 1n, ino: 2n, size: BigInt(Buffer.byteLength(text)) }; },
    write: async (buffer, offset, length, position) => {
      if (initialized && reject) throw new Error('Injected write failure');
      if (initialized && delay) await delay();
      const count = partial ? Math.min(length, 3) : length;
      text = text.slice(0, position) + buffer.subarray(offset, offset + count).toString() + text.slice(position + count); writes++;
      return { bytesWritten: count };
    }, sync: async () => {}, close: async () => { closed = true; },
  };
  const manager = new Processes({ CRM_QA_RUN_ID: 'effect-unit' }, 'unused', {
    paused: () => false, observe: () => { throw new Error('Collector must not authorize FD write'); },
    resourceAdapters: { guard: async () => {}, openFile: async () => fakeFd },
  });
  const capability = await manager.resources.prepare('own-unit-control');
  initialized = true;
  const child = new EventEmitter(); child.pid = 100;
  const launched = await manager.resources.launch(capability, () => child, installer);
  const initialWrites = writes;
  const binding = manager.resources.binding(capability);
  const ack = phase => `CRM_QA_CONTROL run=effect-unit resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=100 phase=${phase}`;
  return { manager, capability, child, launched, ack, text: () => text, writes: () => writes - initialWrites, disposed: () => closed };
}
const finishFake = child => { child.emit('exit', 0, null); child.emit('close', 0, null); };
test('actual cooperative caller writes through the created FD, never a global collector or PID signal', async () => {
  const f = await fixture();
  assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, true);
  assert.equal(f.writes(), 1); assert.ok(f.text().includes('STOP_RESOURCE')); finishFake(f.child); await f.manager.resources.dispose(f.capability);
});
for (const forged of ['foreign5352', 'handleB-tokenB-proofA', 'rootPid', 'rootBorn', 'nativeToken', 'handle', 'ledger', 'fileOwner', 'nonce', 'phase', 'spread-copy']) {
  test(`unregistered/forged ${forged} descriptor has zero I/O even with individually coherent fields`, async () => {
    const f = await fixture();
    const descriptor = { ...f.capability, handle: {}, nativeToken: {}, ledger: ledger(), target: { pid: 100, rootPid: 100, born: '200', rootBorn: '200' }, fileOwner: true, phase: 'BOUND', nonce: 'fake' };
    if (forged === 'foreign5352') descriptor.target = { ...descriptor.target, pid: 5352, born: '100' };
    if (forged === 'rootPid') descriptor.target.rootPid = 999;
    if (forged === 'rootBorn') descriptor.target.rootBorn = '999';
    if (forged === 'spread-copy') for (const key of Object.keys(descriptor)) delete descriptor[key];
    if (['nativeToken', 'handle', 'ledger', 'fileOwner', 'nonce', 'phase'].includes(forged)) descriptor[forged] = Object.freeze({ invented: true });
    assert.equal((await f.manager.cooperativeStop(descriptor)).accepted, false); assert.equal(f.writes(), 0);
    finishFake(f.child); await f.manager.resources.dispose(f.capability);
  });
}
test('capability from another manager cannot authorize a write in this registry', async () => {
  const a = await fixture(), b = await fixture();
  assert.equal((await a.manager.cooperativeStop(b.capability)).accepted, false); assert.equal(a.writes(), 0); assert.equal(b.writes(), 0);
  finishFake(a.child); finishFake(b.child); await a.manager.resources.dispose(a.capability); await b.manager.resources.dispose(b.capability);
});
test('exit event immediately prevents writes before close/reap completion', async () => {
  const f = await fixture(); f.child.emit('exit', 0, null);
  assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, false); assert.equal(f.writes(), 0);
  assert.equal(f.manager.resources.summary().registeredResourcesClosed, false);
  await assert.rejects(f.manager.resources.dispose(f.capability), /LIFETIME_PENDING/); f.child.emit('close', 0, null); await f.manager.resources.dispose(f.capability);
});
test('disposed FD has zero new I/O; stop is idempotent and awaited', async () => {
  const f = await fixture();
  await f.manager.cooperativeStop(f.capability); await f.manager.cooperativeStop(f.capability); assert.equal(f.writes(), 1);
  finishFake(f.child); await f.manager.resources.dispose(f.capability); assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, false); assert.equal(f.writes(), 1);
});
test('partial writes finish all bytes, and accepted awaits actual sync/write completion', async () => {
  let release; const blocked = new Promise(resolve => { release = resolve; });
  const f = await fixture({ partial: true, delay: () => blocked }); let completed = false;
  const request = f.manager.cooperativeStop(f.capability).then(result => { completed = true; return result; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(completed, false); release();
  assert.equal((await request).accepted, true); assert.ok(f.text().endsWith('\n')); assert.ok(f.writes() > 1);
  finishFake(f.child); await f.manager.resources.dispose(f.capability);
});
test('async rejected write never yields accepted and marks registered resource unconfirmed', async () => {
  const f = await fixture({ reject: true });
  await assert.rejects(f.manager.cooperativeStop(f.capability), /Injected/); assert.equal(f.writes(), 0);
  assert.equal(f.manager.resources.summary().resources[0].failed, true); finishFake(f.child); await f.manager.resources.dispose(f.capability);
});
test('hold precedes all observations/writes and standalone inputs cannot lower it', async () => {
  let count = 0; const manager = new Processes({ CRM_QA_RUN_ID: 'hold' }, 'unused', { paused: () => true, observe: () => { count++; } });
  assert.equal((await manager.cooperativeStop({})).accepted, false); assert.equal((await manager.cleanup()).verified, false);
  assert.throws(() => manager.inventory(), /held/); assert.equal(count, 0);
});
test('receiver accepts INIT but not partial STOP or wrong nonce/run/resource frame', () => {
  const header = controlHeader('run', 'resource', 'nonce');
  assert.equal(controlStopped(header, header), false);
  assert.equal(controlStopped(header + 'CRMCTRL1 STOP_RESOURCE run resource nonce', header), false);
  assert.equal(controlStopped(header + 'CRMCTRL1 STOP_RESOURCE run resource nonce\n', header), true);
  for (const frame of ['CRMCTRL1 STOP_RESOURCE other resource nonce', 'CRMCTRL1 STOP_RESOURCE run other nonce', 'CRMCTRL1 STOP_RESOURCE run resource other']) assert.throws(() => controlStopped(header + frame + '\n', header));
});
async function ownFdFixture(body, { replaceBeforeLaunch = false } = {}) {
  const base = await owned(path.join(root, 'reports')); await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'control-fd-pure-'));
  const manager = new Processes({ CRM_QA_RUN_ID: 'fd-pure' }, 'unused', { paused: () => false });
  const file = path.join(directory, 'control.ctl');
  const capability = await manager.resources.prepare(file); const child = new EventEmitter(); child.pid = 123;
  if (replaceBeforeLaunch) { await rename(file, path.join(directory, 'original')); await writeFile(file, 'foreign sentinel', { flag: 'wx' }); }
  await manager.resources.launch(capability, () => child);
  const env = manager.resources.binding(capability);
  try { await body({ manager, capability, file, directory, env, child }); }
  finally { finishFake(child); await manager.resources.dispose(capability); await rm(directory, { recursive: true }); }
}
test('production FD retains origin across pathname replacement before registration/receiver reads', async () => {
  await ownFdFixture(async f => {
    const receiver = await openControlReceiver(f.file, 'fd-pure', f.env.CRM_QA_CONTROL_RESOURCE, f.env.CRM_QA_CONTROL_HASH, owned);
    try {
      assert.equal(await receiver.stopped(), false);
      await rename(f.file, path.join(f.directory, 'original')); await writeFile(f.file, 'foreign sentinel', { flag: 'wx' });
      assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, true); assert.equal(await receiver.stopped(), true);
      finishFake(f.child); await f.manager.resources.dispose(f.capability); assert.equal(await readFile(f.file, 'utf8'), 'foreign sentinel');
    } finally { await receiver.close(); }
  });
});
test('CAP01 pathname replacement between actual FD creation and root registration is never adopted or unlinked', async () => {
  await ownFdFixture(async f => {
    assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, true);
    assert.ok((await readFile(path.join(f.directory, 'original'), 'utf8')).includes('STOP_RESOURCE'));
    finishFake(f.child); await f.manager.resources.dispose(f.capability);
    assert.equal(await readFile(f.file, 'utf8'), 'foreign sentinel');
  }, { replaceBeforeLaunch: true });
});
test('partial control frame before receiver binding prohibits bootstrap without treating partial as STOP', async () => {
  await ownFdFixture(async f => {
    const header = await readFile(f.file, 'utf8');
    await writeFile(f.file, header + 'CRMCTRL1 STOP_RESOURCE');
    const receiver = await openControlReceiver(f.file, 'fd-pure', f.env.CRM_QA_CONTROL_RESOURCE, f.env.CRM_QA_CONTROL_HASH, owned);
    try { assert.equal(await receiver.stopped(), false); assert.equal(await receiver.bootstrapAllowed(), false); }
    finally { await receiver.close(); }
  });
});
test('cancel before BOUND is queued in real own FD and prevents bootstrap decision', async () => {
  await ownFdFixture(async f => {
    await f.manager.cooperativeStop(f.capability);
    const receiver = await openControlReceiver(f.file, 'fd-pure', f.env.CRM_QA_CONTROL_RESOURCE, f.env.CRM_QA_CONTROL_HASH, owned);
    try { let bootstraps = 0; if (!await receiver.stopped()) bootstraps++; assert.equal(bootstraps, 0); }
    finally { await receiver.close(); }
  });
});
test('replacement before receiver binding cannot be adopted by matching pathname', async () => {
  await ownFdFixture(async f => {
    await rename(f.file, path.join(f.directory, 'original')); await writeFile(f.file, 'foreign sentinel', { flag: 'wx' });
    await assert.rejects(openControlReceiver(f.file, 'fd-pure', f.env.CRM_QA_CONTROL_RESOURCE, f.env.CRM_QA_CONTROL_HASH, owned));
    assert.equal(await readFile(f.file, 'utf8'), 'foreign sentinel');
  });
});
test('scope requires known binding, closure, exit and stream close; unrelated inventory never defines it', async () => {
  const f = await fixture();
  assert.equal(f.manager.resources.acknowledge(f.capability, f.ack('CLOSED')), false);
  assert.equal(f.manager.resources.summary().registeredResourcesClosed, false); finishFake(f.child); await f.manager.resources.dispose(f.capability);
  const valid = await fixture(); valid.manager.resources.acknowledge(valid.capability, valid.ack('BOUND')); valid.manager.resources.acknowledge(valid.capability, valid.ack('CLOSED'));
  assert.equal(valid.manager.resources.summary().registeredResourcesClosed, false);
  valid.child.emit('exit', 0, null); assert.equal(valid.manager.resources.summary().registeredResourcesClosed, false);
  valid.child.emit('close', 0, null); assert.equal(valid.manager.resources.summary().registeredResourcesClosed, true);
  assert.equal(valid.manager.resources.summary().diagnosticScope, 'registered-direct-resources-only'); await valid.manager.resources.dispose(valid.capability);
});
test('actual cleanup with fake registered roots checks closure/pools/listener adapters, not global polling', async () => {
  const f = await fixture(); f.manager.resources.acknowledge(f.capability, f.ack('BOUND')); f.manager.resources.acknowledge(f.capability, f.ack('CLOSED'));
  f.child.emit('exit', 0, null); f.child.emit('close', 0, null);
  let checked = 0; f.manager.listenerPorts = [4200]; f.manager.effects.listenerProbe = async () => { checked++; };
  const result = await f.manager.cleanup();
  assert.equal(result.verified, true); assert.equal(result.registeredResourcesClosed, true); assert.equal(result.listenerCheck, 'CLOSED'); assert.equal(checked, 1);
  assert.equal(result.diagnosticScope, 'registered-direct-resources-only'); assert.equal(f.disposed(), true);
  assert.equal(result.resources[0].disposed, true);
  assert.doesNotThrow(() => validateEvidence(result));
  assert.throws(() => validateEvidence({ disposed: 'claimed' }), error => error.code === 'EVIDENCE_DISPOSAL_INVALID');
});
test('closed fake roots with listener residue cannot produce cleanup PASS', async () => {
  const f = await fixture(); f.manager.resources.acknowledge(f.capability, f.ack('BOUND')); f.manager.resources.acknowledge(f.capability, f.ack('CLOSED'));
  f.child.emit('exit', 0, null); f.child.emit('close', 0, null);
  f.manager.listenerPorts = [4200]; f.manager.effects.listenerProbe = async () => { throw new Error('Unconfirmed listener'); };
  const result = await f.manager.cleanup(); assert.equal(result.verified, false); assert.equal(result.listenerCheck, 'UNCONFIRMED');
});
for (const failure of ['spawn', 'reader', 'hook']) {
  test(`rollback for ${failure} retains primary and FD until both original terminal events without signals`, async () => {
    const fakeFd = { stat: async () => ({ dev: 1n, ino: 1n }), write: async (_, __, length) => ({ bytesWritten: length }), sync: async () => {}, close: async () => { closes++; } };
    let closes = 0; const manager = new Processes({ CRM_QA_RUN_ID: 'rollback' }, '', { paused: () => false, resourceAdapters: { guard: async () => {}, openFile: async () => fakeFd } });
    const cap = await manager.resources.prepare('own'); const primary = new Error(failure);
    const child = new EventEmitter();
    await assert.rejects(manager.resources.launch(cap, () => { if (failure === 'spawn') throw primary; return child; }, () => { throw primary; }), error => error === primary);
    assert.equal(closes, 0); assert.equal(manager.resources.summary().registeredResourcesClosed, false);
    await assert.rejects(manager.resources.dispose(cap), /LIFETIME_PENDING/); assert.equal(closes, 0);
    await assert.rejects(manager.resources.launch(cap, () => assert.fail('No relaunch')));
    if (failure !== 'spawn') { assert.equal(child.listenerCount('exit'), 1); assert.equal(child.listenerCount('close'), 1);
      finishFake(child); await manager.resources.dispose(cap); await manager.resources.dispose(cap); assert.equal(closes, 1);
      assert.equal(manager.resources.summary().resources[0].verified, false);
    } else { await assert.rejects(manager.resources.dispose(cap), /LIFETIME_PENDING/); assert.equal(closes, 0); }
  });
}
test('diagnostic capture clocks bracket query and duration is not birth resolution', () => {
  const calls = []; let tick = 100, mono = 0n;
  const observed = captureProcessObservation(() => { calls.push('query'); tick = 200; mono = 1000000n; return [controller, rootRow]; },
    () => { calls.push('clock'); return String(tick); }, () => 'epoch', '1', 'unit-test', () => mono);
  assert.deepEqual(calls, ['clock', 'query', 'clock']); assert.equal(observed.clock.before, '100'); assert.equal(observed.clock.after, '200');
  assert.equal(observed.durationNs, '1000000'); assert.equal(observed.clock.resolution, '1'); assert.equal(observed.complete, true);
});
test('diagnostic reversal, epoch changes and races stay explicit gaps, not process absence', () => {
  let tick = 200, epoch = 'first';
  const observed = captureProcessObservation(() => { tick = 100; epoch = 'second'; return [{ gap: true }]; }, () => String(tick), () => epoch, '1', 'unit-test');
  assert.equal(observed.complete, false); assert.deepEqual(observed.gaps, ['COLLECTOR_GAP', 'EPOCH_CHANGED', 'CLOCK_REVERSE']);
  assert.equal('processAbsence' in observed, false);
});
test('diagnostic cached proofs reject equality, future/reversal and invalid clocks but are not action capabilities', () => {
  const equal = new OwnershipLedger('equal'); equal.registerRoot({ pid: 100, parent: 10, parentBorn: '200', before: '200', after: '205', handle: {}, clock: clock(200) });
  assert.equal(equal.observe([{ ...controller, born: '200' }, rootRow], clock(210), { complete: true }).inventoryComplete, false);
  for (const capture of [clock(150), 'invalid', { ...clock(270), epoch: 'another' }, { ...clock(270), resolution: '100' }]) assert.equal(ledger().observe([controller, rootRow], capture, { complete: true }).inventoryComplete, false);
});
test('diagnostic root exit/unknown orphan and empty/partial CIM remain incomplete', () => {
  const value = ledger(); value.markRootExited(100);
  const result = value.observe([controller, { pid: 500, parent: 1, born: '230' }], clock(270), { complete: true });
  assert.equal(result.inventoryComplete, false); assert.equal(result.processAbsence, false);
  assert.equal(parseCimObservation('', clock(280)).complete, false);
  assert.equal(parseCimObservation('10|1|10\nMALFORMED\n', clock(280)).complete, false);
});
test('standalone browser held before initialize/launch/close/write adapters', async () => {
  let count = 0; const effect = async () => { count++; };
  await assert.rejects(browserProbe({ paused: true, adapters: { initialize: effect, launch: effect, close: effect, write: effect } }), /held/); assert.equal(count, 0);
});
test('runner rejects layers outside the fixed backend phase before binding/builders/apps', async () => {
  for (const command of ['all', 'mysql-it', 'frontend', 'e2e-mock', 'e2e-h2', 'docker-probe'])
    await assert.rejects(main([command]), error => error.code === 'FIXTURE_PHASE_HELD');
  await assert.rejects(main(['backend', '--unhold']), /Unsupported argument/);
  await assert.rejects(ownedAngular(), error => error.code === 'PROCESS_SAFETY_REVIEW_REQUIRED');
  await assert.rejects(ownedNode(), error => error.code === 'PROCESS_SAFETY_REVIEW_REQUIRED');
});
test('version helpers remain held before spawn adapters', async () => {
  let count = 0; const adapter = { paused: true, spawn: () => { count++; } };
  await assert.rejects(javaPreflight('unused', {}, adapter), /held/); await assert.rejects(nodePreflight({}, adapter), /held/); assert.equal(count, 0);
});
for (const failure of ['subscribe', 'control-read']) {
  test(`actual Angular lifecycle finally stops a created fake BuilderRun once on ${failure} error`, async () => {
    let stops = 0, closes = 0, reads = 0, closedAck = 0, created = false;
    const primary = new Error('Injected builder lifecycle error');
    const receiver = { bootstrapAllowed: async () => true, stopped: async () => { reads++; if (created && failure === 'control-read') throw primary; return false; }, close: async () => { closes++; } };
    const builder = { output: { subscribe: () => { if (failure === 'subscribe') throw primary; return { unsubscribe() {} }; } }, stop: async () => { stops++; } };
    await assert.rejects(ownedAngular({ adapters: { paused: false, control: { receiver, ack: phase => { if (phase === 'CLOSED') closedAck++; } }, schedule: async () => { created = true; return builder; }, listenerProbe: async () => {} } }), error => error === primary);
    assert.equal(stops, 1); assert.equal(closes, 1); assert.equal(closedAck, 0); assert.ok(reads > 0);
  });
}
test('sanitized launcher environment retains native locale and rejects external JVM selection flags', () => {
  const keys = ['LANG', 'LC_ALL', 'LC_CTYPE', 'JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS', 'SPRING_DATASOURCE_URL'];
  const before = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) process.env[key] = key.startsWith('LC_') || key === 'LANG' ? 'C.UTF-8' : 'sentinel';
    const selected = environment('selected-jdk', 'locale-unit');
    for (const key of ['LANG', 'LC_ALL', 'LC_CTYPE']) assert.equal(selected[key], process.env[key]);
    for (const key of keys.slice(3)) assert.equal(selected[key], undefined);
  } finally { for (const key of keys) { if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; } }
});
for (const first of ['output', 'stop', 'unsubscribe', 'receiver']) {
  test(`BuilderRun retains ${first} primary and every distinct secondary without self-reference or repeated teardown`, async () => {
    let stops = 0, unsubscribes = 0, closes = 0, reads = 0, acks = 0;
    const failures = Object.fromEntries(['output', 'stop', 'unsubscribe', 'receiver'].map(key => [key, new Error(key)]));
    const shouldFail = key => ['output', 'stop', 'unsubscribe', 'receiver'].indexOf(key) >= ['output', 'stop', 'unsubscribe', 'receiver'].indexOf(first);
    const receiver = { bootstrapAllowed: async () => true, stopped: async () => ++reads > 2,
      close: async () => { closes++; if (shouldFail('receiver')) throw failures.receiver; } };
    const builder = { output: { subscribe: observer => {
      if (shouldFail('output')) observer.error(failures.output);
      return { unsubscribe() { unsubscribes++; if (shouldFail('unsubscribe')) throw failures.unsubscribe; } };
    } }, stop: async () => { stops++; if (shouldFail('stop')) throw failures.stop; } };
    await assert.rejects(ownedAngular({ adapters: { paused: false, control: { receiver, ack: () => { acks++; } }, schedule: async () => builder,
      listenerProbe: async () => {} } }), error => {
      assert.equal(error, failures[first]);
      const secondary = ['output', 'stop', 'unsubscribe', 'receiver'].slice(['output', 'stop', 'unsubscribe', 'receiver'].indexOf(first) + 1).map(key => failures[key]);
      assert.deepEqual(error.cleanupFailures ?? [], secondary);
      assert.equal(error.cleanupFailure, secondary[0]); assert.notEqual(error.cleanupFailure, error);
      return true;
    });
    assert.equal(stops, 1); assert.equal(unsubscribes, 1); assert.equal(closes, 1);
    assert.equal(acks, first === 'receiver' ? 1 : 0);
  });
}
test('memoized BuilderRun stop timeout retains one failure without a second stop/repeated timer', async () => {
  let stops = 0; const run = { stop: () => { stops++; return new Promise(() => {}); } }, state = {};
  const first = stopBuilderOnce(run, state, 5), second = stopBuilderOnce(run, state, 5);
  const results = await Promise.allSettled([first, second]);
  assert.equal(stops, 1); assert.equal(results[0].status, 'rejected'); assert.equal(results[0].reason, results[1].reason);
  await assert.rejects(stopBuilderOnce(run, state, 5), error => error === results[0].reason); assert.equal(stops, 1);
});
test('BuilderRun repeated primary failure is not its own secondary and later cleanup errors survive', async () => {
  const primary = new Error('primary'), secondary = new Error('unsubscribe'), last = new Error('receiver');
  let stops = 0, unsubscribes = 0, closes = 0;
  await assert.rejects(ownedAngular({ adapters: { paused: false,
    control: { receiver: { stopped: async () => false, bootstrapAllowed: async () => true, close: async () => { closes++; throw last; } }, ack: () => assert.fail('No CLOSED') },
    schedule: async () => ({ output: { subscribe: observer => { observer.error(primary); return { unsubscribe() { unsubscribes++; throw secondary; } }; } },
      stop: async () => { stops++; throw primary; } }), listenerProbe: async () => assert.fail('No listener certification') } }), error => {
    assert.equal(error, primary); assert.equal(error.cleanupFailure, secondary); assert.deepEqual(error.cleanupFailures, [secondary, last]); return true;
  });
  assert.equal(stops, 1); assert.equal(unsubscribes, 1); assert.equal(closes, 1);
});

// Shared lifetime tests use explicit in-memory FD/process adapters, never native processes or PID authority.
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const turn = () => new Promise(resolve => setImmediate(resolve));
function sharedResource(options = {}) {
  let closes = 0, writes = 0;
  const fd = { stat: async () => { await options.stat?.(); return { dev: 1n, ino: 1n }; },
    write: async (_, __, length) => { writes++; await options.write?.(writes); return { bytesWritten: length }; },
    sync: async () => { await options.sync?.(); }, close: async () => { closes++; await options.close?.(); } };
  const resources = new DirectResources({ runId: 'shared-lifetime', paused: options.paused ?? (() => false),
    guard: options.guard ?? (async () => {}), openFile: async () => { await options.open?.(); return fd; } });
  return { resources, fd, counts: () => ({ closes, writes }) };
}
test('shared dispose requires BOTH original events in either order, not error/ACK/pid/close metadata', async () => {
  for (const order of [['exit', 'close'], ['close', 'exit']]) {
    const f = sharedResource(), cap = await f.resources.prepare('fake'), child = new EventEmitter(); child.pid = 7654;
    const launched = await f.resources.launch(cap, () => child), binding = f.resources.binding(cap);
    for (const phase of ['BOUND', 'CLOSED']) assert.equal(f.resources.acknowledge(cap,
      `CRM_QA_CONTROL run=shared-lifetime resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=7654 phase=${phase}`), true);
    child.exitCode = 0; child.killed = true; await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/);
    let done = false; void launched.done.then(() => { done = true; });
    child.emit(order[0], 0, null); await turn(); assert.equal(done, false);
    assert.equal(f.resources.summary().resources[0].exited, order[0] === 'exit');
    await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/); assert.equal(f.counts().closes, 0);
    child.emit(order[1], 0, null); await launched.done;
    assert.equal(f.resources.summary().resources[0].verified, true);
    await f.resources.dispose(cap); await f.resources.dispose(cap); assert.equal(f.counts().closes, 1);
  }
});
test('shared error rejects done but is not lifetime; a failed original may dispose after both terminals', async () => {
  const f = sharedResource(), cap = await f.resources.prepare('fake'), child = new EventEmitter();
  const launched = await f.resources.launch(cap, () => child); child.emit('error', new Error('fake startup'));
  await assert.rejects(launched.done); await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/);
  child.emit('close', 1, null); await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/);
  child.emit('exit', 1, null); await f.resources.dispose(cap);
  assert.equal(f.counts().closes, 1); assert.equal(f.resources.summary().resources[0].verified, false);
});
test('shared observer installation attempts siblings independently and never retries an uncertain subscription', async () => {
  for (const missing of ['error', 'exit', 'close']) {
    const f = sharedResource(), cap = await f.resources.prepare('fake'), child = new EventEmitter(), attempted = [], primary = new Error('subscribe');
    const originalOn = child.on, originalOnce = child.once;
    child.on = function(event, callback) { if (event === 'error') { attempted.push(event); if (missing === event) throw primary; }
      return originalOn.call(this, event, callback); };
    child.once = function(event, callback) { attempted.push(event); if (missing === event) throw primary; return originalOnce.call(this, event, callback); };
    let installed = 0; await assert.rejects(f.resources.launch(cap, () => child, () => { installed++; }), error => error === primary);
    assert.ok(['error', 'exit', 'close', 'spawn'].every(event => attempted.includes(event))); assert.equal(installed, 0);
    assert.equal(attempted.filter(event => event === missing).length, 1);
    finishFake(child);
    if (missing === 'error') { await f.resources.dispose(cap); assert.equal(f.counts().closes, 1); }
    else { await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/); assert.equal(f.counts().closes, 0); }
    assert.equal(f.resources.summary().resources[0].verified, false);
  }
});
test('shared subscription attached then thrown is not retried; genuine later observations remain attributable', async () => {
  const f = sharedResource(), cap = await f.resources.prepare('fake'), child = new EventEmitter(), primary = new Error('after attach');
  const once = child.once; let exits = 0;
  child.once = function(event, callback) { const result = once.call(this, event, callback); if (event === 'exit') { exits++; throw primary; } return result; };
  await assert.rejects(f.resources.launch(cap, () => child), error => error === primary); assert.equal(exits, 1);
  finishFake(child); await f.resources.dispose(cap); assert.equal(f.counts().closes, 1); assert.equal(f.resources.summary().resources[0].verified, false);
});
test('shared hold before creator and untouched PREPARED capability release preparation without terminal fabrication', async () => {
  const f = sharedResource({ paused: () => true }), cap = await f.resources.prepare('fake'); let creations = 0;
  await assert.rejects(f.resources.launch(cap, () => { creations++; return new EventEmitter(); }), /held/); await turn();
  assert.equal(creations, 0); assert.equal(f.counts().closes, 1); assert.equal(f.counts().writes, 1);
  assert.equal(f.resources.summary().resources[0].verified, false);
  const other = sharedResource(), prepared = await other.resources.prepare('fake'); await other.resources.dispose(prepared);
  await assert.rejects(other.resources.launch(prepared, () => { creations++; })); assert.equal(creations, 0); assert.equal(other.counts().closes, 1);
});
test('shared prepare failure guard/open/stat/write/sync closes only the genuinely returned FD without process attempts', async () => {
  for (const stage of ['guard', 'open', 'stat', 'write', 'sync']) {
    const primary = new Error(stage), f = sharedResource({ [stage]: async () => { throw primary; } });
    await assert.rejects(f.resources.prepare('fake'), error => error === primary);
    const cap = f.resources.capabilities()[0]; await f.resources.dispose(cap);
    assert.equal(f.counts().closes, ['guard', 'open'].includes(stage) ? 0 : 1);
    assert.equal(f.resources.summary().resources[0].disposed, true);
    await assert.rejects(f.resources.launch(cap, () => assert.fail('No creator after prepare failure')));
  }
});
test('shared pending prepare cannot race dispose or launch; returned prefix is retained until IO finishes', async () => {
  const wait = deferred(), f = sharedResource({ guard: () => wait.promise }), preparing = f.resources.prepare('fake'), cap = f.resources.capabilities()[0];
  await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/);
  await assert.rejects(f.resources.launch(cap, () => assert.fail('No launch during prepare'))); assert.equal(f.counts().closes, 0);
  wait.resolve(); await preparing; await f.resources.dispose(cap); assert.equal(f.counts().closes, 1);
});
test('shared pending STOP does not hide install primary; late terminal disposal joins that same admitted IO', async () => {
  const wait = deferred(), entered = deferred(), f = sharedResource({ write: async ordinal => { if (ordinal > 1) { entered.resolve(); await wait.promise; } } });
  const cap = await f.resources.prepare('fake'), child = new EventEmitter(), primary = new Error('install');
  await assert.rejects(f.resources.launch(cap, () => child, () => { throw primary; }), error => error === primary);
  await entered.promise; assert.equal(f.counts().closes, 0); await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/);
  finishFake(child); let disposed = false; const closing = f.resources.dispose(cap).then(() => { disposed = true; });
  await turn(); assert.equal(disposed, false); assert.equal(f.counts().closes, 0);
  wait.resolve(); await closing; assert.equal(f.counts().closes, 1); assert.equal(f.resources.summary().resources[0].verified, false);
});
test('shared STOP rejection retains distinct secondary without self-reference or replacing the primary', async () => {
  for (const same of [true, false]) {
    const primary = new Error('install'), secondary = same ? primary : new Error('stop'), f = sharedResource({ write: async ordinal => { if (ordinal > 1) throw secondary; } });
    const cap = await f.resources.prepare('fake'), child = new EventEmitter();
    await assert.rejects(f.resources.launch(cap, () => child, () => { throw primary; }), error => error === primary);
    await turn(); assert.equal(primary.cleanupFailure, same ? undefined : secondary); assert.notEqual(primary.cleanupFailure, primary);
    finishFake(child); await f.resources.dispose(cap); assert.equal(f.counts().closes, 1); assert.equal(f.resources.summary().resources[0].verified, false);
  }
});
test('shared disposal has a single close promise, retains pending/rejected FD and excludes competing launch', async () => {
  for (const reject of [false, true]) {
    const wait = deferred(), primary = new Error('close'), f = sharedResource({ close: async () => { await wait.promise; if (reject) throw primary; } });
    const cap = await f.resources.prepare('fake'), first = f.resources.dispose(cap), second = f.resources.dispose(cap);
    void first.catch(() => {}); void second.catch(() => {}); await turn();
    assert.equal(f.counts().closes, 1); assert.equal(f.resources.summary().resources[0].disposed, false);
    await assert.rejects(f.resources.launch(cap, () => assert.fail('No creator during close')));
    wait.resolve(); const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, reject ? 'rejected' : 'fulfilled'); assert.equal(results[1].status, results[0].status);
    if (reject) { assert.equal(results[0].reason, primary); await assert.rejects(f.resources.dispose(cap), error => error === primary);
      assert.equal(f.resources.summary().resources[0].failed, true); }
    else await f.resources.dispose(cap);
    assert.equal(f.resources.summary().resources[0].disposed, !reject); assert.equal(f.counts().closes, 1);
  }
});
test('shared creator-invoked UNKNOWN cannot adopt another resource terminal/capability or be relaunched', async () => {
  const f = sharedResource(), cap = await f.resources.prepare('fake'), primary = new Error('no return');
  await assert.rejects(f.resources.launch(cap, () => { throw primary; }), error => error === primary);
  const other = await f.resources.prepare('other'), child = new EventEmitter(); await f.resources.launch(other, () => child); finishFake(child);
  await f.resources.dispose(other); await f.resources.dispose({ ...cap });
  await assert.rejects(f.resources.dispose(cap), /LIFETIME_PENDING/); await assert.rejects(f.resources.launch(cap, () => assert.fail('No relaunch')));
  assert.equal(f.counts().closes, 1); assert.equal(f.resources.summary().resources[0].disposed, false);
});
test('actual cleanup initiates all STOPs and eligible sibling disposals before joining another pending STOP', async () => {
  const wait = deferred(), entered = deferred(); let firstWrites = 0, secondWrites = 0, closes = 0;
  const manager = new Processes({ CRM_QA_RUN_ID: 'cleanup-siblings' }, '', { paused: () => false,
    resourceAdapters: { guard: async () => {}, openFile: async file => ({ stat: async () => ({ dev: 1n, ino: file === 'first' ? 1n : 2n }),
      write: async (_, __, length) => { if (file === 'first' && ++firstWrites > 1) { entered.resolve(); await wait.promise; }
        if (file === 'second') secondWrites++; return { bytesWritten: length }; }, sync: async () => {}, close: async () => { closes++; } }) } });
  const first = await manager.resources.prepare('first'), second = await manager.resources.prepare('second'), a = new EventEmitter(), b = new EventEmitter();
  await manager.resources.launch(first, () => a); await manager.resources.launch(second, () => b);
  const called = [], originalStop = manager.cooperativeStop.bind(manager);
  manager.cooperativeStop = cap => { called.push(cap); return originalStop(cap); }; // Explicit transparent observer, not authority.
  finishFake(b); // The sibling is already physically eligible when cleanup starts; no ACK/verified shortcut is needed.
  const cleanup = manager.cleanup(); await entered.promise; await turn(); assert.deepEqual(called, [first, second]);
  assert.equal(secondWrites, 1); assert.equal(closes, 1); assert.equal(manager.resources.summary().resources[1].disposed, true);
  assert.equal(manager.resources.summary().resources[0].disposed, false);
  wait.resolve(); const result = await cleanup; assert.equal(result.verified, false); assert.equal(result.registeredResourcesClosed, false);
  finishFake(a); await manager.resources.dispose(first); assert.equal(closes, 2);
});
test('actual cleanup starts every eligible disposition before awaiting a pending sibling FD close', async () => {
  const wait = deferred(); let firstClosed = false, secondClosed = false;
  const manager = new Processes({ CRM_QA_RUN_ID: 'cleanup-close-siblings' }, '', { paused: () => false,
    resourceAdapters: { guard: async () => {}, openFile: async file => ({ stat: async () => ({ dev: 1n, ino: 1n }),
      write: async (_, __, length) => ({ bytesWritten: length }), sync: async () => {}, close: async () => {
        if (file === 'first') { await wait.promise; firstClosed = true; } else secondClosed = true;
      } }) } });
  await manager.resources.prepare('first'); await manager.resources.prepare('second');
  let finished = false; const cleanup = manager.cleanup().then(value => { finished = true; return value; });
  await turn(); assert.equal(secondClosed, true); assert.equal(firstClosed, false); assert.equal(finished, false);
  wait.resolve(); assert.equal((await cleanup).verified, false); assert.equal(firstClosed, true);
});
test('shared creator reentrant disposal is rejected until its original handle and terminals are retained', async () => {
  const f = sharedResource(), cap = await f.resources.prepare('fake'), child = new EventEmitter(); let premature;
  await f.resources.launch(cap, () => { premature = f.resources.dispose(cap); void premature.catch(() => {}); return child; });
  await assert.rejects(premature, /LIFETIME_PENDING/); assert.equal(f.counts().closes, 0);
  finishFake(child); await f.resources.dispose(cap); assert.equal(f.counts().closes, 1);
});
test('shared pending prime IO excludes creator and serializes a subsequent prepared disposition', async () => {
  const wait = deferred(), entered = deferred(), f = sharedResource({ write: async ordinal => {
    if (ordinal > 1) { entered.resolve(); await wait.promise; }
  } }), cap = await f.resources.prepare('fake'), prime = f.resources.prime(cap, 'partial');
  await entered.promise; await assert.rejects(f.resources.launch(cap, () => assert.fail('No creator during admitted IO')));
  const disposing = f.resources.dispose(cap); await turn(); assert.equal(f.counts().closes, 0);
  wait.resolve(); await prime; await disposing; assert.equal(f.counts().closes, 1);
});
test('actual cleanup observation expiry returns incomplete and retains pending FD without blocking its sibling', async () => {
  const wait = deferred(); let attempts = 0, secondClosed = false;
  const manager = new Processes({ CRM_QA_RUN_ID: 'cleanup-bounded' }, '', { paused: () => false,
    resourceAdapters: { guard: async () => {}, openFile: async file => ({ stat: async () => ({ dev: 1n, ino: 1n }),
      write: async (_, __, length) => ({ bytesWritten: length }), sync: async () => {}, close: async () => {
        attempts++; if (file === 'first') await wait.promise; else secondClosed = true;
      } }) } });
  const first = await manager.resources.prepare('first'); await manager.resources.prepare('second');
  // Explicit FAKE observation clock only: advancing the pre-existing 15s window is NOT a lifetime terminal.
  const originalNow = Date.now; let readings = 0, result;
  try { Date.now = () => readings++ === 0 ? 0 : 15001; result = await manager.cleanup(); }
  finally { Date.now = originalNow; }
  assert.equal(result.verified, false); assert.equal(attempts, 2); assert.equal(secondClosed, true);
  assert.equal(manager.resources.summary().resources[0].disposed, false);
  wait.resolve(); await manager.resources.dispose(first); assert.equal(attempts, 2);
  assert.equal(manager.resources.summary().resources[0].disposed, true); assert.equal(result.verified, false);
});

async function privateNativeRegistryForTest(manager, createFd) {
  // Transparent temporary observer of the EMPTY genuine registry. No invented capabilities or production injection API.
  const original = DirectResources.prototype.capabilities; let registry;
  try { DirectResources.prototype.capabilities = function() { registry = this; return original.call(this); };
    await manager.disposeNativeSafety();
  } finally { DirectResources.prototype.capabilities = original; }
  assert.ok(registry instanceof DirectResources);
  registry.guard = async () => {}; registry.checkoutRoot = undefined; registry.openFile = createFd; // Explicit in-memory IO seams only.
  return registry;
}
test('native-safety disposal micropropagation initiates eligible siblings before joining a pending FD close', async () => {
  const wait = deferred(), manager = new Processes({ CRM_QA_RUN_ID: 'native-dispose-pending-unit' }, '');
  let firstClosed = false, secondClosed = false;
  const registry = await privateNativeRegistryForTest(manager, async file => ({ stat: async () => ({ dev: 1n, ino: 1n }),
    write: async (_, __, length) => ({ bytesWritten: length }), sync: async () => {}, close: async () => {
      if (file === 'first') { await wait.promise; firstClosed = true; } else secondClosed = true;
    } }));
  await registry.prepare('first'); await registry.prepare('second'); let finished = false;
  const disposing = manager.disposeNativeSafety().then(value => { finished = true; return value; });
  await turn(); assert.equal(firstClosed, false); assert.equal(secondClosed, true); assert.equal(finished, false);
  assert.equal(manager.nativeSafetySummary().resources[0].disposed, false);
  assert.equal(manager.nativeSafetySummary().resources[1].disposed, true);
  wait.resolve(); assert.equal(await disposing, undefined); assert.equal(firstClosed, true);
});
test('native-safety disposal micropropagation rejects UNKNOWN but still disposes a genuine terminal sibling', async () => {
  const manager = new Processes({ CRM_QA_RUN_ID: 'native-dispose-unknown-unit' }, ''), closed = [];
  const registry = await privateNativeRegistryForTest(manager, async file => ({ stat: async () => ({ dev: 1n, ino: 1n }),
    write: async (_, __, length) => ({ bytesWritten: length }), sync: async () => {}, close: async () => { closed.push(file); } }));
  const first = await registry.prepare('first'), second = await registry.prepare('second'), child = new EventEmitter();
  await assert.rejects(registry.launch(first, () => { throw new Error('FAKE_NO_RETURN'); }));
  await registry.launch(second, () => child); finishFake(child);
  await assert.rejects(manager.disposeNativeSafety(), /DIRECT_RESOURCE_LIFETIME_PENDING/);
  assert.deepEqual(closed, ['second']); assert.equal(manager.nativeSafetySummary().resources[0].disposed, false);
  assert.equal(manager.nativeSafetySummary().resources[1].disposed, true); assert.equal(manager.nativeSafetySummary().registeredResourcesClosed, false);
});
test('native-safety disposal micropropagation preserves all close rejections and never retries their retained FDs', async () => {
  const manager = new Processes({ CRM_QA_RUN_ID: 'native-dispose-rejections-unit' }, ''), a = new Error('FAKE_CLOSE_A'), b = new Error('FAKE_CLOSE_B');
  let attempts = 0;
  const registry = await privateNativeRegistryForTest(manager, async file => ({ stat: async () => ({ dev: 1n, ino: 1n }),
    write: async (_, __, length) => ({ bytesWritten: length }), sync: async () => {}, close: async () => {
      attempts++; throw file === 'first' ? a : b;
    } }));
  await registry.prepare('first'); await registry.prepare('second');
  const allErrors = error => { assert.ok(error instanceof AggregateError); assert.deepEqual(error.errors, [a, b]); assert.equal(error.cause, a); return true; };
  await assert.rejects(manager.disposeNativeSafety(), allErrors); await assert.rejects(manager.disposeNativeSafety(), allErrors);
  assert.equal(attempts, 2); assert.ok(manager.nativeSafetySummary().resources.every(row => row.failed && !row.disposed && !row.verified));
});
