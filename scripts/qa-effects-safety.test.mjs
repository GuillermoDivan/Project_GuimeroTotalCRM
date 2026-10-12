import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { mkdir, mkdtemp, rm, readFile, rename, writeFile } from 'node:fs/promises';
import { OwnershipLedger, parseCimObservation } from './qa-process-ownership.mjs';
import { controlHeader, controlStopped, openControlReceiver } from './qa-process-effects.mjs';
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
test('actual cooperative caller writes through the created FD, never a global collector or PID signal', async () => {
  const f = await fixture();
  assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, true);
  assert.equal(f.writes(), 1); assert.ok(f.text().includes('STOP_RESOURCE')); await f.manager.resources.dispose(f.capability);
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
    await f.manager.resources.dispose(f.capability);
  });
}
test('capability from another manager cannot authorize a write in this registry', async () => {
  const a = await fixture(), b = await fixture();
  assert.equal((await a.manager.cooperativeStop(b.capability)).accepted, false); assert.equal(a.writes(), 0); assert.equal(b.writes(), 0);
  await a.manager.resources.dispose(a.capability); await b.manager.resources.dispose(b.capability);
});
test('exit event immediately prevents writes before close/reap completion', async () => {
  const f = await fixture(); f.child.emit('exit', 0, null);
  assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, false); assert.equal(f.writes(), 0);
  assert.equal(f.manager.resources.summary().registeredResourcesClosed, false); await f.manager.resources.dispose(f.capability);
});
test('disposed FD has zero new I/O; stop is idempotent and awaited', async () => {
  const f = await fixture();
  await f.manager.cooperativeStop(f.capability); await f.manager.cooperativeStop(f.capability); assert.equal(f.writes(), 1);
  await f.manager.resources.dispose(f.capability); assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, false); assert.equal(f.writes(), 1);
});
test('partial writes finish all bytes, and accepted awaits actual sync/write completion', async () => {
  let release; const blocked = new Promise(resolve => { release = resolve; });
  const f = await fixture({ partial: true, delay: () => blocked }); let completed = false;
  const request = f.manager.cooperativeStop(f.capability).then(result => { completed = true; return result; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(completed, false); release();
  assert.equal((await request).accepted, true); assert.ok(f.text().endsWith('\n')); assert.ok(f.writes() > 1);
  await f.manager.resources.dispose(f.capability);
});
test('async rejected write never yields accepted and marks registered resource unconfirmed', async () => {
  const f = await fixture({ reject: true });
  await assert.rejects(f.manager.cooperativeStop(f.capability), /Injected/); assert.equal(f.writes(), 0);
  assert.equal(f.manager.resources.summary().resources[0].failed, true); await f.manager.resources.dispose(f.capability);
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
  finally { await manager.resources.dispose(capability); await rm(directory, { recursive: true }); }
}
test('production FD retains origin across pathname replacement before registration/receiver reads', async () => {
  await ownFdFixture(async f => {
    const receiver = await openControlReceiver(f.file, 'fd-pure', f.env.CRM_QA_CONTROL_RESOURCE, f.env.CRM_QA_CONTROL_HASH, owned);
    try {
      assert.equal(await receiver.stopped(), false);
      await rename(f.file, path.join(f.directory, 'original')); await writeFile(f.file, 'foreign sentinel', { flag: 'wx' });
      assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, true); assert.equal(await receiver.stopped(), true);
      await f.manager.resources.dispose(f.capability); assert.equal(await readFile(f.file, 'utf8'), 'foreign sentinel');
    } finally { await receiver.close(); }
  });
});
test('CAP01 pathname replacement between actual FD creation and root registration is never adopted or unlinked', async () => {
  await ownFdFixture(async f => {
    assert.equal((await f.manager.cooperativeStop(f.capability)).accepted, true);
    assert.ok((await readFile(path.join(f.directory, 'original'), 'utf8')).includes('STOP_RESOURCE'));
    await f.manager.resources.dispose(f.capability);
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
  assert.equal(f.manager.resources.summary().registeredResourcesClosed, false); await f.manager.resources.dispose(f.capability);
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
  test(`PREPARED rollback for ${failure} failure retains primary and disposes own FD without signals`, async () => {
    const fakeFd = { stat: async () => ({ dev: 1n, ino: 1n }), write: async (_, __, length) => ({ bytesWritten: length }), sync: async () => {}, close: async () => { closes++; } };
    let closes = 0; const manager = new Processes({ CRM_QA_RUN_ID: 'rollback' }, '', { paused: () => false, resourceAdapters: { guard: async () => {}, openFile: async () => fakeFd } });
    const cap = await manager.resources.prepare('own'); const primary = new Error(failure);
    const child = new EventEmitter();
    await assert.rejects(manager.resources.launch(cap, () => { if (failure === 'spawn') throw primary; return child; }, () => { throw primary; }), error => error === primary);
    assert.equal(closes, 1); assert.equal(manager.resources.summary().registeredResourcesClosed, false);
    if (failure !== 'spawn') { assert.equal(child.listenerCount('exit'), 1); assert.equal(child.listenerCount('close'), 1); }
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
