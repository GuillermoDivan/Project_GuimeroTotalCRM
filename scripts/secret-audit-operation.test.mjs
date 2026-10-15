import test from 'node:test';
import { EventEmitter } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import { readFile, readdir, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { OperationOwner, AuditFault, jsonSize, serialize, parseBytes } from './secret-audit-operation.mjs';
import { audit, anchors, limits, persist, reserveReport, sourceBytes, batchObjects, readReceiptOutcome, scanText, session, parsePin, verifyAssets, capture } from './secret-audit-core.mjs';

const check = ok => { if (!ok) throw Error('CHECK_FAILED_SAFE'); };
const safeTest = (name, fn) => test(name, async () => { try { await fn(); } catch { throw Error('TEST_FAILED_SAFE'); } });
const reject = async (fn, code) => { let caught; try { await fn(); } catch (e) { caught = e.code; } check(caught === code); };
const pause = ms => new Promise(r => setTimeout(r, ms));
class Peer extends EventEmitter {
  constructor(closeOnKill = true) {
    super(); this.stdout = new PassThrough(); this.stderr = new PassThrough(); this.stdin = new EventEmitter();
    this.stdin.write = (b, cb) => { queueMicrotask(() => cb?.()); return true; };
    this.stdin.end = () => {}; this.stdin.destroy = () => this.stdin.emit('close'); this.closeOnKill = closeOnKill;
  }
  kill() { if (this.closeOnKill) queueMicrotask(() => this.finish(0)); }
  unref() {}
  finish(status = 0) { this.stdout.end(); this.stderr.end(); this.emit('close', status); }
}
safeTest('combined n/n+1 ledgers preserve cumulative bytes and STOP', async () => {
  for (const raw of [false, true]) {
    const o = new OperationOwner({ caps: { M: 64, R: 32, B: 10 } });
    const a = o.lease(raw ? 16 : 32, raw), b = o.lease(raw ? 16 : 32, raw); o.account(10);
    await reject(() => o.lease(1, raw), raw ? 'PROCESS_OUTPUT_LIMIT' : 'TOTAL_BYTES_LIMIT');
    a(); a(); b(); check(o.M === 0 && o.R === 0 && o.B === 10); await reject(() => o.account(1), o.error); o.dispose();
  }
});
safeTest('pre-child transaction rolls back input 1/37/96 without resetting B', async () => {
  for (const n of [1, 37, 96]) {
    let calls = 0; const o = new OperationOwner({ synthetic: true, caps: { M: 1024 }, factory: () => { calls++; return new Peer(); } });
    await reject(() => o.capture('unused', [], { label: 'ENGINE', input: Buffer.alloc(n) }), 'TOTAL_BYTES_LIMIT');
    check(calls === 0 && o.M === 0 && o.inputHeld === 0 && o.B === n && o.records.length === 0); o.dispose();
  }
  const o = new OperationOwner({ synthetic: true, factory: () => { throw Error('not echoed'); } });
  await reject(() => o.capture('unused', [], { input: Buffer.alloc(37) }), 'SPAWN_FAILED'); check(o.M === 0 && o.B === 37); o.dispose();
});
safeTest('closed unparsed output retains combined credit and prevents new allocation', async () => {
  const o = new OperationOwner({ synthetic: true, caps: { R: 8 }, factory: () => {
    const p = new Peer(); setImmediate(() => { p.stdout.write('1234'); p.finish(); }); return p;
  } });
  const r = await o.capture('unused', []); check(o.R === 4); const release = o.lease(4, true);
  await reject(() => o.lease(1, true), 'PROCESS_OUTPUT_LIMIT'); release(); r.dispose(); check(o.R === 0); o.dispose();
});
safeTest('missingclose keeps input/record credit; late close cannot mutate sealed result', async () => {
  const p = new Peer(false), o = new OperationOwner({ synthetic: true, factory: () => p, closureMs: 15 });
  await reject(() => o.capture('unused', [], { input: Buffer.alloc(37), timeout: 15 }), 'PROCESS_CLOSURE_UNVERIFIED');
  const record = o.records[0], snapshot = JSON.stringify(record); check(!record.closed && o.children.size === 1 && o.M >= 1061);
  o.dispose(); o.dispose(); check(o.M >= 1061); p.finish(); await pause(0); p.finish();
  check(o.M === 0 && o.children.size === 0 && JSON.stringify(record) === snapshot && o.error === 'PROCESS_CLOSURE_UNVERIFIED');
});
safeTest('C1 losing file read remains owned until late settlement, no late count/copy', async () => {
  const o = new OperationOwner({ closureMs: 15 }); let resume, closed = 0;
  const stat = { dev: 1, ino: 1, size: 4, mtimeMs: 1, ctimeMs: 1, isFile: () => true };
  const handle = { stat: async () => stat, read: () => new Promise(r => { resume = r; }), close: async () => { closed++; } };
  const work = o.read('synthetic', { io: { lstat: async () => stat, open: async () => handle } });
  while (!resume) await pause(0); o.stop('CANCELLED'); await reject(() => work, 'CANCELLED'); await o.observeAll();
  const before = o.snapshot(); check(before.pending > 0 && before.M >= 8 && before.B === 0); o.dispose();
  resume({ bytesRead: 4 }); await pause(0); check(o.B === 0 && o.M === 0 && closed === 1 && o.pending.size === 0);
});
safeTest('R1 completed waits and drains unregister STOP with no historical callbacks', async () => {
  const o = new OperationOwner(); let historicalCallbacks = 0, activeCallbacks = 0, promiseSubscriptions = 0, phase = 'completed';
  const then = o.stopped.then.bind(o.stopped), subscribe = o.subscribeStop.bind(o);
  o.stopped.then = (...args) => { promiseSubscriptions++; return then(...args); };
  o.subscribeStop = callback => { const historical = phase === 'completed'; return subscribe(() => {
    if (historical) historicalCallbacks++; else activeCallbacks++; callback();
  }); };
  let finish;
  try {
    for (let i = 0; i < 20; i++) {
      check(await o.wait(Promise.resolve(i)) === i);
      check(o.stopListeners.size === 0 && o.pending.size === 0 && o.M === 0);
    }
    for (let i = 0; i < 20; i++) {
      const stream = new EventEmitter(), work = o.drain(stream); queueMicrotask(() => stream.emit('drain')); await work;
      check(['drain', 'close', 'error'].every(e => stream.listenerCount(e) === 0));
      check(o.stopListeners.size === 0 && o.pending.size === 0 && o.M === 0);
    }
    await reject(() => o.wait(Promise.reject(new AuditFault('PROCESS_IO_FAILED'))), 'PROCESS_IO_FAILED');
    const stream = new EventEmitter(), bad = o.drain(stream); queueMicrotask(() => stream.emit('error', new Error('not reflected')));
    await reject(() => bad, 'PROCESS_IO_FAILED');
    const off = o.subscribeStop(() => {}); off(); off();
    check(o.stopListeners.size === 0 && o.M === 0 && o.pending.size === 0 && promiseSubscriptions === 0);
    phase = 'active'; const pending = o.wait(new Promise(resolve => { finish = resolve; }));
    check(o.stopListeners.size === 1); o.stop('CANCELLED'); await reject(() => pending, 'CANCELLED');
    check(historicalCallbacks === 0 && activeCallbacks === 1 && o.stopListeners.size === 0 && o.pending.size === 1 && o.M === 1024);
    finish(); await pause(0); check(o.pending.size === 0 && o.M === 0 && o.B === 0);
  } finally { finish?.(); await pause(0); o.dispose(); o.dispose(); }
});
safeTest('drain M256 admission has no unhandled rejection under default Node', async () => {
  const moduleUrl = new URL('./secret-audit-operation.mjs', import.meta.url).href;
  const script = `import {OperationOwner} from ${JSON.stringify(moduleUrl)};
    import {EventEmitter} from 'node:events';
    if(process.listenerCount('unhandledRejection') || process.listenerCount('uncaughtException') ||
      process.execArgv.some(a=>a.startsWith('--unhandled-rejections'))) throw Error('NOT_DEFAULT_NODE_SAFE');
    const o=new OperationOwner({caps:{M:256}}),stream=new EventEmitter();let code;
    try {await o.drain(stream);} catch(e) {code=e.code;}
    if(code!=='TOTAL_BYTES_LIMIT'||o.error!=='TOTAL_BYTES_LIMIT'||o.peakM!==256||o.M!==0||o.B!==0||o.C!==0||o.R!==0||
      o.pending.size||o.fileHandles.size||o.children.size||o.stopListeners.size||o.inputHeld||
      ['drain','close','error'].some(k=>stream.listenerCount(k))) throw Error('ADMISSION_INVARIANT_FAILED_SAFE');
    o.dispose();o.dispose();
    const control=new OperationOwner(),other=new EventEmitter();let propagated;
    const work=control.drain(other);queueMicrotask(()=>other.emit('error',Error('NOT_REFLECTED')));
    try {await work;} catch(e) {propagated=e.code;}
    if(propagated!=='PROCESS_IO_FAILED'||control.M||control.pending.size||control.stopListeners.size||
      ['drain','close','error'].some(k=>other.listenerCount(k))) throw Error('PROPAGATION_FAILED_SAFE');
    control.dispose();
    await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
    console.log('DRAIN_M256_DEFAULT_NODE_SAFE');`;
  // No CLI bootstrap, unhandled-rejection flag or process-wide error handler.
  const result = await capture(process.execPath, ['--input-type=module', '-e', script]);
  try {
    console.log(JSON.stringify({ kind: 'DRAIN_M256_DEFAULT_NODE', childExit: result.exit,
      stderrEmpty: result.stderr.length === 0, unhandledIOMarker: result.stderr.includes('PROCESS_IO_FAILED') }));
    check(result.closed && result.exit === 0 && !result.stderr.length && result.stdout.toString().trim() === 'DRAIN_M256_DEFAULT_NODE_SAFE');
  } finally { result.dispose(); }
});
safeTest('R2 rejected close retains exact handle and credit across dispose twice and valid late close', async () => {
  const o = new OperationOwner(); let closes = 0;
  const stat = { dev: 1, ino: 2, size: 0, mtimeMs: 3, ctimeMs: 4, isFile: () => true };
  const handle = Object.assign(new EventEmitter(), { stat: async () => stat, read: async () => ({ bytesRead: 0 }),
    close: async () => { closes++; throw Error('not reflected'); } });
  await reject(() => o.read('virtual-empty', { io: { lstat: async () => stat, open: async () => handle } }), 'PROCESS_CLOSURE_UNVERIFIED');
  const snapshot = o.snapshot(), encoded = JSON.stringify(snapshot), entry = o.fileHandles.get(handle);
  check(o.uncertain && closes === 1 && snapshot.B === 0 && snapshot.M === 1024 && snapshot.pending === 0 && snapshot.handles === 1 && entry.handle === handle);
  o.dispose(); o.dispose(); check(o.M === 1024 && o.fileHandles.get(handle) === entry && closes === 1);
  new EventEmitter().emit('close'); handle.emit('unrelated'); check(o.M === 1024 && !entry.closeObserved);
  handle.emit('close'); handle.emit('close'); o.dispose();
  check(o.M === 0 && o.fileHandles.size === 0 && entry.closeObserved && entry.handle === null && handle.listenerCount('close') === 0);
  check(o.error === 'PROCESS_CLOSURE_UNVERIFIED' && o.uncertain && closes === 1 && JSON.stringify(snapshot) === encoded);
});
safeTest('R2 fulfilled close and losing pending close release only after valid observation', async () => {
  const stat = { dev: 1, ino: 2, size: 0, mtimeMs: 3, ctimeMs: 4, isFile: () => true };
  for (const earlyEvent of [false, true]) {
    const o = new OperationOwner(); let closes = 0;
    const handle = Object.assign(new EventEmitter(), { stat: async () => stat, read: async () => ({ bytesRead: 0 }),
      close: async () => { closes++; if (earlyEvent) handle.emit('close'); } });
    const result = await o.read('empty', { io: { lstat: async () => stat, open: async () => handle } }); o.release(result.bytes);
    check(o.M === 0 && o.fileHandles.size === 0 && !o.uncertain && closes === 1 && handle.listenerCount('close') === 0); o.dispose(); o.dispose();
  }
  const o = new OperationOwner({ closureMs: 15 }); let finish, closes = 0;
  const handle = { stat: async () => stat, read: async () => ({ bytesRead: 0 }), close: () => { closes++; return new Promise(resolve => { finish = resolve; }); } };
  const work = o.read('empty', { io: { lstat: async () => stat, open: async () => handle } });
  while (!finish) await pause(0); o.stop('CANCELLED'); await reject(() => work, 'CANCELLED'); await o.observeAll();
  const snapshot = o.snapshot(), encoded = JSON.stringify(snapshot); o.dispose(); o.dispose();
  check(snapshot.handles === 1 && o.M >= 2048 && closes === 1);
  finish(); await pause(0); check(o.M === 0 && o.pending.size === 0 && o.fileHandles.size === 0 && closes === 1 && JSON.stringify(snapshot) === encoded);
});
safeTest('P2 pin reserves before decode/parse and asset verification rejects before VERSION', async () => {
  const bytes = await readFile(new URL('../config/secret-audit/pin.json', import.meta.url)); const n = 8 * bytes.length + 32768; let parses = 0;
  const low = new OperationOwner({ caps: { M: n - 1 } });
  await reject(() => parsePin(low, bytes, () => { parses++; return {}; }), 'TOTAL_BYTES_LIMIT');
  check(parses === 0 && low.M === 0); low.dispose();
  const exact = new OperationOwner({ caps: { M: n } }); const pin = parsePin(exact, bytes, text => { parses++; return JSON.parse(text); });
  check(parses === 1 && pin.version === '8.30.1' && exact.M === n); exact.dispose(); check(exact.M === 0);
  const o = new OperationOwner({ caps: { M: 65536 } }), cb = () => {}; cb.owner = o;
  await reject(() => verifyAssets(cb), 'TOTAL_BYTES_LIMIT');
  check(o.records.length === 0 && o.B === bytes.length && o.M === 0 && o.fileHandles.size === 0 && o.pending.size === 0); o.dispose(); bytes.fill(0);
});
safeTest('P2 streaming stderr counts bytes before STOP without retaining raw or changing sealed record', async () => {
  for (const mode of ['normal', 'quota', 'prior-cancel']) {
    const peer = new Peer(), o = new OperationOwner({ synthetic: true, caps: mode === 'quota' ? { B: 4 } : {}, factory: () => peer });
    const entry = o.openChild('unused', [], { streaming: true }); const raw = Buffer.from('stderr-poison-only-052');
    if (mode === 'prior-cancel') o.stop('CANCELLED');
    peer.stderr.emit('data', raw); await pause(0); entry.seal(); entry.dispose();
    check(entry.record.stderrBytes === raw.length && entry.errors.length === 0 && o.R === 0 && !JSON.stringify(entry.record).includes(raw.toString()));
    check(o.B === (mode === 'quota' ? 0 : raw.length) && o.error === (mode === 'quota' ? 'TOTAL_BYTES_LIMIT' : mode === 'prior-cancel' ? 'CANCELLED' : 'PROCESS_IO_FAILED'));
    const record = JSON.stringify(entry.record), B = o.B; peer.stderr.emit('data', raw);
    check(JSON.stringify(entry.record) === record && o.B === B); o.dispose();
  }
});
safeTest('C1 pending drain is removed on STOP and cannot admit a continuation', async () => {
  const p = new Peer(false), o = new OperationOwner({ synthetic: true, factory: () => p, closureMs: 15 }); let callback, writes = 0;
  p.stdin.write = (b, cb) => { callback = cb; writes++; return false; };
  const run = o.capture('unused', [], { label: 'ENGINE', input: Buffer.alloc(37) });
  await pause(0); o.stop('CANCELLED'); await reject(() => run, 'PROCESS_CLOSURE_UNVERIFIED');
  const record = JSON.stringify(o.records[0]); check(p.stdin.listenerCount('drain') === 0 && writes === 1 && o.inputHeld === 37);
  o.dispose(); callback(); p.stdin.emit('drain'); p.finish(); await pause(0);
  check(writes === 1 && o.M === 0 && record === JSON.stringify(o.records[0]));
});
safeTest('one owner stops two owned Node peers, rejects second engine, no hidden child', async () => {
  const o = new OperationOwner();
  const stream = o.openChild(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { streaming: true });
  const engine = o.capture(process.execPath, ['-e', 'process.stdin.resume();setInterval(()=>{},1000)'], { label: 'ENGINE', input: Buffer.from('ordinary') });
  await pause(30); await reject(() => o.capture('unused', [], { label: 'ENGINE', input: Buffer.alloc(0) }), 'PROCESS_CLOSURE_UNVERIFIED');
  await reject(() => engine, 'PROCESS_CLOSURE_UNVERIFIED'); await o.observeAll(); stream.seal(); stream.dispose();
  check(o.children.size === 0 && o.peakChildren === 2 && o.inputHeld === 0); o.dispose();
});
safeTest('C1 streaming peer plus engine drain retain ownership through late callbacks', async () => {
  const peers = [new Peer(false), new Peer(false)]; let factories = 0, callback;
  peers[1].stdin.write = (bytes, cb) => { callback = cb; return false; };
  const o = new OperationOwner({ synthetic: true, factory: () => peers[factories++], closureMs: 15 });
  const stream = o.openChild('unused', [], { streaming: true });
  const work = o.capture('unused', [], { label: 'ENGINE', input: Buffer.alloc(37) });
  await pause(0); o.stop('CANCELLED'); await reject(() => work, 'PROCESS_CLOSURE_UNVERIFIED'); stream.seal(); stream.dispose();
  const sealed = JSON.stringify(o.records); check(o.children.size === 2 && o.M >= 2085); o.dispose();
  callback(); peers[1].stdin.emit('drain'); peers[1].finish(); peers[0].finish(); await pause(0);
  check(o.M === 0 && o.children.size === 0 && factories === 2 && JSON.stringify(o.records) === sealed);
});
safeTest('bounded JSON handles escaping, exact n/n+1 and sparse arrays before stringify', async () => {
  for (const v of [{ a: ['á漢🙂\n\u0000\\"', '\ud800', null, 23] }, [], {}, new Array(3)]) {
    const n = Buffer.byteLength(JSON.stringify(v, null, 2) + '\n'); check(jsonSize(v, n) === n);
    let calls = 0; const o = new OperationOwner();
    await reject(() => serialize(o, v, { cap: n - 1, stringify: () => { calls++; return ''; } }), 'PROCESS_OUTPUT_LIMIT'); check(calls === 0);
    const encoded = serialize(o, v, { cap: n }); check(encoded.bytes.length === n); encoded.dispose(); o.dispose();
  }
  const o = new OperationOwner(); await reject(() => serialize(o, { toJSON: () => 'unsafe' }), 'PERSIST_FAILED'); o.dispose();
});
safeTest('four individually small receipt parses share one M quota, fail before next parse', async () => {
  const o = new OperationOwner({ caps: { M: 64 * 1024 * 1024 } }); let calls = 0;
  const parse = s => { calls++; return JSON.parse(s); };
  parseBytes(o, Buffer.from('{}'), parse);
  await reject(() => parseBytes(o, Buffer.from('{}'), parse), 'TOTAL_BYTES_LIMIT'); check(calls === 1); o.dispose();
});
safeTest('B3 complete safe array stays intact when output exceeds cap before stringify', async () => {
  const o = new OperationOwner(); o.retain(32 * 1024 * 1024);
  const rows = new Array(40000).fill({ safe: 'a'.repeat(512) }); let stringifies = 0;
  await reject(() => serialize(o, rows, { stringify: () => { stringifies++; return ''; } }), 'PROCESS_OUTPUT_LIMIT');
  check(rows.length === 40000 && stringifies === 0 && o.M === 32 * 1024 * 1024); o.dispose();
});
safeTest('standalone scan parsing shares its transport owner and cleans safe failures', async () => {
  const ids = session(); let seen;
  await reject(() => scanText(Buffer.from('plain'), { source: 'SYNTHETIC', inputId: ids.id('test', 'plain') }, { exe: 'unused', rules: new Set() }, ids,
    { run: async (_, __, options) => { seen = options.owner; return { closed: true, exit: 0, stdout: Buffer.from('{'), stderr: Buffer.alloc(0) }; } }), 'ENGINE_JSON_INVALID');
  check(seen instanceof OperationOwner && seen.disposed && seen.parseHeld === 0); ids.destroy();
});

const object = (type, bytes) => ({ type, bytes, size: bytes.length, oid: createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex') });
function virtualSnapshot(objects, files, privateFiles, indexed, commits, ids) {
  return { head: commits[0], refs: [], commits, objects: objects.map(o => o.oid), files, privateFiles, indexed,
    others: [], signature: ids.id('snapshot', 'unchanged'), privateExcluded: { nonTargetEntries: 0, generatedRoots: 0 } };
}
async function fixture({ scenario = '', quota = false, paths = false, anchorFile = anchors[0], mode } = {}) {
  const owner = new OperationOwner(); let destination, scans = 0, reads = 0;
  const input = Buffer.from('ordinary source\n'), blob = object('blob', input);
  const tree = object('tree', Buffer.concat([Buffer.from(`100644 ${paths ? 'same.p12' : 'same.txt'}\0`), Buffer.from(blob.oid, 'hex')]));
  const commits = [object('commit', Buffer.from(`tree ${tree.oid}\n\nfirst\n`)), object('commit', Buffer.from(`tree ${tree.oid}\n\nsecond\n`))];
  const objects = [blob, tree, ...commits];
  const pin = JSON.parse(await readFile(new URL('../config/secret-audit/pin.json', import.meta.url)));
  const publicFiles = scenario === 'anchor' ? [anchorFile, 'next.txt'] : ['first.txt', 'next.txt'];
  const readCounts = new Map();
  const services = { owner,
    verifyAssets: async () => ({ exe: 'unused', pin, rules: new Set(pin.ruleIds) }),
    reserveReport: async (run, cb) => { destination = await reserveReport(run, cb); return destination; },
    privacyProbe: async () => null,
    inventory: async (_, ids) => virtualSnapshot(objects, publicFiles, [], [], commits.map(c => c.oid), ids),
    sourceBytes: async file => { reads++; const n = (readCounts.get(file) ?? 0) + 1; readCounts.set(file, n);
      return Buffer.from(scenario === 'anchor' && file === anchorFile ? n === 1 ? 'X' : 'Y' : input); },
    scanText: async (bytes, ctx, assets, ids) => {
      scans++; if (quota) owner.C = limits.totalBytes;
      if (scenario === 'parse') throw new AuditFault('ENGINE_JSON_INVALID');
      return scanText(bytes, ctx, assets, ids, { owner, run: async () => ({ closed: true, exit: 0, stdout: Buffer.from('[]'),
        stderr: Buffer.from(`12:34AM INF scanned ~${bytes.length} bytes (${bytes.length} bytes) in 1ms\n12:34AM INF no leaks found\n`) }) });
    },
    batchObjects: async (oids, cb, record, budget) => {
      check(Number.isSafeInteger(budget) && budget > 0 && budget <= limits.totalMs);
      // Framing source is synthetic; parser/callback/owner are integrated.
      const frames = oids.map(oid => objects.find(x => x.oid === oid));
      const { parseBatch } = await import('./secret-audit-core.mjs');
      return parseBatch(Readable.from(frames.flatMap(o => [Buffer.from(`${o.oid} ${o.type} ${o.size}\n`), o.bytes, Buffer.from('\n')])), oids, cb, async () => {}, owner);
    }
  };
  if (scenario === 'quota') { const read = services.sourceBytes; services.sourceBytes = async f => { const b = await read(f); if (f === publicFiles[0]) owner.C = limits.totalBytes; return b; }; }
  const exit = await audit(mode ?? (paths ? 'history' : 'audit'), () => {}, services);
  const evidence = JSON.parse(await readFile(path.join(destination.dir, 'evidence.json')));
  const findings = JSON.parse(await readFile(path.join(destination.dir, 'findings.json')));
  return { exit, evidence, findings, destination, scans };
}
safeTest('B1 immutable anchors catch X-Y-Y, pending descriptors never run', async () => {
  for (const anchorFile of [anchors[0], 'scripts/secret-audit-operation.mjs']) {
    const f = await fixture({ scenario: 'anchor', anchorFile }); check(f.exit === 2 && !f.evidence.sourceStable && f.scans === 0 && f.evidence.issues.includes('SOURCE_UNSTABLE'));
    const h = await fixture({ scenario: 'anchor', anchorFile, mode: 'history' }); check(h.exit === 2 && !h.evidence.sourceStable && h.evidence.issues.includes('SOURCE_UNSTABLE'));
  }
  const control = await fixture(); check(control.evidence.sourceStable && control.evidence.gitStable);
});
safeTest('B2 quota/parse errors have one accounting owner and stop pending work', async () => {
  for (const scenario of ['quota', 'parse']) {
    const f = await fixture({ scenario }); const s = f.evidence.scopes.PUBLIC;
    check(f.exit === 2 && s.attempted === 1 && s.failed === 1 && s.completed === 0 && s.skipped === 0 && f.scans === (scenario === 'quota' ? 0 : 1));
  }
});
safeTest('path-only multiplicity across two commits has unique IDs and coherent receipt', async () => {
  const f = await fixture({ paths: true });
  check(f.exit === 2 && f.findings.length === 2 && new Set(f.findings.map(x => x.detectionId)).size === 2 && f.evidence.historyAssociations.count === 2);
  check((await readReceiptOutcome(path.basename(f.destination.relative), 'history', 'fixture')).exit === 2);
  const reader = new OperationOwner({ caps: { M: 64 * 1024 * 1024 } });
  await reject(() => readReceiptOutcome(path.basename(f.destination.relative), 'history', 'fixture', { owner: reader }), 'RECEIPT_REJECTED'); reader.dispose();
});
safeTest('integrated cat-file bridge handles owned Node framing/EOF and engine peer', async () => {
  const o = new OperationOwner(), cb = () => {}; cb.owner = o;
  const b = object('blob', Buffer.from('plain')); const frame = Buffer.concat([Buffer.from(`${b.oid} blob ${b.size}\n`), b.bytes, Buffer.from('\n')]);
  const script = `process.stdin.on('data',()=>process.stdout.write(Buffer.from(${JSON.stringify(frame.toString('base64'))},'base64')));`;
  let count = 0;
  const result = await batchObjects([b.oid], async item => { count++; check(item.bytes.equals(b.bytes));
    const peer = await o.capture(process.execPath, ['-e', 'process.stdin.resume()'], { label: 'ENGINE', input: Buffer.alloc(0) }); peer.dispose();
  }, cb, 5000, { exe: process.execPath, args: ['-e', script] });
  check(result.objects === 1 && count === 1 && o.peakChildren === 2 && o.children.size === 0); o.dispose();
});
safeTest('C2 real owner timer/cancel during pending unlink cannot revoke success or accept rejection', async () => {
  for (const succeeds of [true, false]) {
    const dest = await reserveReport(`crm052-${randomUUID()}`, () => {}), owner = new OperationOwner({ caps: { time: 1000 } });
    const { finalizeReceipts, tally } = await import('./secret-audit-core.mjs');
    const evidence = { schema: 2, run: path.basename(dest.relative), mode: 'audit', syntheticFixture: true,
      scopes: { PUBLIC: tally(), PRIVATE: tally(), INDEX: tally(), HISTORY: tally() }, sourceStable: true, gitStable: true, closed: true };
    const issues = new Set(); let activated = false, blocked = false, writesAfter = 0, guardsAfter = 0;
    const outcome = await finalizeReceipts(dest, evidence, [], issues, code => issues.add(code), { owner, began: owner.began, now: owner.now,
      guard: () => { if (activated) guardsAfter++; owner.guard(); },
      write: async (...args) => { if (activated) writesAfter++; if (blocked) throw Error('STORAGE_BLOCKED_SAFE'); return persist(...args, owner); },
      remove: async file => {
        if (path.basename(file) !== 'pending.json') { if (blocked) throw Error('STORAGE_BLOCKED_SAFE'); return unlink(file); }
        setTimeout(() => owner.stop('CANCELLED'), 5); await pause(1100); blocked = true;
        if (!succeeds) throw Error('STORAGE_BLOCKED_SAFE'); await unlink(file); activated = true;
      } });
    if (succeeds) { check(activated && outcome.exit === 0 && owner.lateSignal && issues.size === 0 && writesAfter === 0 && guardsAfter === 0);
      check((await readReceiptOutcome(path.basename(dest.relative), 'audit', 'fixture')).exit === 0); }
    else { check(!activated && outcome.exit === 2 && (await readdir(dest.dir)).includes('pending.json'));
      await reject(() => readReceiptOutcome(path.basename(dest.relative), 'audit', 'fixture'), 'RECEIPT_REJECTED'); }
    owner.dispose();
  }
});
