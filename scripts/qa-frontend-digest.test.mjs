import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { root, owned, treeDigest, hash, windows } from './qa-runtime.mjs';
import { frontendInstallationDigest, frontendReceipt, installedFrontend } from './qa-frontend.mjs';

const ignore = new Set(['.bin', '.cache', '.vite']);
async function temporary() {
  await mkdir(await owned(path.join(root, 'reports')), { recursive: true });
  return mkdtemp(path.join(root, 'reports', 'crm048-frontend-digest-'));
}
async function put(directory, file, bytes) {
  const target = path.join(directory, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
}

test('native small SDK: exact old DFS rows/bytes, Unicode, punctuation, ignores and schema-2 receipt', async () => {
  const directory = await temporary(), modules = path.join(directory, 'node_modules');
  const names = ['@angular/cli', '@angular/build', 'vitest', '@vitest/coverage-v8', '@playwright/test', 'playwright', 'playwright-core'];
  try {
    const packages = {};
    for (const name of names) {
      packages[`node_modules/${name}`] = { version: '1.0.0' };
      await put(modules, `${name}/package.json`, '{"version":"1.0.0"}');
    }
    await put(directory, 'package-lock.json', JSON.stringify({ packages }));
    await put(modules, 'playwright-core/browsers.json', '{"browsers":[{"name":"chromium","revision":"1","browserVersion":"1.0"}]}');
    const fixtures = new Map([
      ['a/z', Buffer.from([0, 255, 128, 10])], ['a/é', Buffer.from('acentos')],
      ['a!/q', Buffer.from('punctuation')], ['a-/q', Buffer.from('dash')], ['a.txt', Buffer.from('sibling')],
      ['é/ß', Buffer.from('Unicode')], ['Ω.txt', Buffer.from('omega')], ['界/😀', Buffer.from('astral')],
      ['empty', Buffer.alloc(0)], ['large.bin', Buffer.alloc(2 * 65536 + 17, 0xa5)],
      ['a/.cacheable', Buffer.from('included')], ['a/.vitekeep', Buffer.from('also included')],
    ]);
    for (const [file, bytes] of fixtures) await put(modules, file, bytes);
    for (const file of ['.bin/shim', '.cache/omit', '.vite/omit', '.env', 'a/.env.local', 'a/.environment', 'a/.bin/shim']) {
      await put(modules, file, 'excluded');
    }
    const old = await treeDigest(modules, ignore), actual = await frontendInstallationDigest(modules);
    assert.deepEqual(actual, old);
    assert.equal(JSON.stringify(actual.files), JSON.stringify(old.files));
    // Independent native byte oracle in the exact per-directory DFS order, not full-path sort.
    const rows = [];
    async function oracle(dir) {
      for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (ignore.has(entry.name) || entry.name.startsWith('.env')) continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) await oracle(file);
        else rows.push({ file: path.relative(modules, file).replaceAll(path.sep, '/'), sha256: hash(await readFile(file)) });
      }
    }
    await oracle(modules);
    assert.deepEqual(actual.files, rows);
    assert.equal(actual.sha256, hash(JSON.stringify(rows)));
    for (const [file, bytes] of fixtures) assert.equal(actual.files.find(row => row.file === file)?.sha256, hash(bytes));
    const installed = await installedFrontend(directory);
    const receipt = { schema: 2, ...installed, installationSha256: old.sha256, node: '24.14.1', npm: '11.11.0' };
    assert.equal((await frontendReceipt(directory, directory, receipt)).actual.installationSha256, old.sha256);
    await put(modules, 'a/z', Buffer.from([0, 255, 128, 11])); // Same length, unchanged versions/lock.
    await assert.rejects(frontendReceipt(directory, directory, receipt), { code: 'FRONTEND_RECEIPT_STALE' });
    assert.equal(receipt.installationSha256, old.sha256); // Never rewrite the receipt to match a mutation.
  } finally { await rm(await owned(directory), { recursive: true }); }
});

test('native junction/symlink roots and descendants rejected; ignored link stays ignored', async () => {
  const directory = await temporary(), target = path.join(directory, 'target'), sdk = path.join(directory, 'sdk');
  const links = [];
  try {
    await mkdir(target); await mkdir(sdk); await put(target, 'sentinel', 'unchanged');
    const link = path.join(directory, 'linked');
    await symlink(target, link, windows ? 'junction' : 'dir'); links.push(link);
    await assert.rejects(frontendInstallationDigest(link), /Linked/);
    await assert.rejects(treeDigest(link, ignore), /Linked/);
    const ignored = path.join(sdk, '.bin');
    await symlink(target, ignored, windows ? 'junction' : 'dir'); links.push(ignored);
    assert.deepEqual(await frontendInstallationDigest(sdk), await treeDigest(sdk, ignore));
    const nested = path.join(sdk, 'linked');
    await symlink(target, nested, windows ? 'junction' : 'dir'); links.push(nested);
    await assert.rejects(frontendInstallationDigest(sdk), /Linked source\/cache entry/);
    await assert.rejects(treeDigest(sdk, ignore), /Linked source\/cache entry/);
    assert.equal(await readFile(path.join(target, 'sentinel'), 'utf8'), 'unchanged');
  } finally {
    for (const link of links.reverse()) await rm(link); // Unlink only our own links, never recurse through target.
    await rm(await owned(directory), { recursive: true });
  }
});

// Declared fake wires below: no SDK/FS access, deterministic held reads and directory outcomes.
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function until(condition) {
  for (let i = 0; i < 100 && !condition(); i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(condition(), 'controlled I/O milestone not reached');
}
function fakeSDK({ fault } = {}) {
  const directory = path.join(root, 'reports', 'virtual-frontend-sdk');
  const files = new Map(), graph = new Map(), gates = new Map(), events = [], handles = new Set();
  let maximum = 0, reads = 0, buffers = new Set(), maximumBuffers = 0;
  const faultGate = deferred(), closeGate = deferred();
  const dirent = (name, kind) => ({ name, isDirectory: () => kind === 'dir', isFile: () => kind === 'file', isSymbolicLink: () => kind === 'link' });
  const entries = [];
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) {
    entries.push(dirent(name, 'dir'));
    const dir = path.join(directory, name), file = path.join(dir, 'value');
    graph.set(dir, [dirent('value', 'file')]); files.set(file, Buffer.from(name)); gates.set(file, deferred());
  }
  if (fault) {
    // The first three file jobs and this directory can be in flight together.
    entries.splice(0, entries.length, ...['a', 'b', 'c'].map(name => dirent(`${name}.bin`, 'file')), dirent('d', 'dir'), dirent('z.bin', 'file'));
    for (const name of ['a.bin', 'b.bin', 'c.bin', 'z.bin']) {
      const file = path.join(directory, name); files.set(file, Buffer.from(name)); gates.set(file, deferred());
    }
  }
  graph.set(directory, entries.reverse()); // Unsorted input must still produce old DFS order.
  const io = {
    owned: async file => { events.push(['owned', file]); return file; },
    readdir: async file => {
      events.push(['dir', file]);
      if (fault && file === path.join(directory, 'd')) {
        await faultGate.promise;
        if (fault === 'dir') throw new Error('directory failure');
        return [dirent('linked', 'link')];
      }
      return [...graph.get(file)];
    },
    open: async file => {
      events.push(['open', file]); handles.add(file); maximum = Math.max(maximum, handles.size);
      let offset = 0, first = true, retained;
      return {
        read: async (buffer, start, length, position) => {
          assert.equal(position, null); assert.equal(length, 65536);
          retained = buffer; buffers.add(buffer); maximumBuffers = Math.max(maximumBuffers, buffers.size);
          reads++; events.push(['read', file]);
          if (first) { first = false; await gates.get(file).promise; }
          const bytes = files.get(file), count = Math.min(length, bytes.length - offset);
          bytes.copy(buffer, start, offset, offset + count); offset += count;
          return { bytesRead: count };
        },
        close: async () => {
          events.push(['close', file]);
          if (file === closeGate.file) await closeGate.promise;
          buffers.delete(retained); retained = undefined; handles.delete(file);
        },
      };
    },
  };
  return { directory, io, files, gates, events, handles, faultGate, closeGate,
    get maximum() { return maximum; }, get maximumBuffers() { return maximumBuffers; }, get reads() { return reads; },
    get retainedBuffers() { return buffers.size; } };
}

test('fake I/O: directory jobs share the same global four-slot admission budget', async () => {
  const sdk = fakeSDK(), release = deferred(), original = sdk.io.readdir;
  const held = new Set(); let maximum = 0, admitted = 0;
  sdk.io.readdir = async (file, options) => {
    if (file === sdk.directory) return original(file, options);
    admitted++; held.add(file); maximum = Math.max(maximum, held.size);
    try { await release.promise; return await original(file, options); }
    finally { held.delete(file); }
  };
  const pending = frontendInstallationDigest(sdk.directory, { io: sdk.io });
  try {
    await until(() => held.size === 4);
    assert.equal(admitted, 4); assert.equal(sdk.events.filter(([event]) => event === 'open').length, 0);
    release.resolve(); for (const gate of sdk.gates.values()) gate.resolve();
    await pending;
    assert.equal(maximum, 4); assert.equal(admitted, 6); assert.equal(held.size, 0);
    assert.equal(sdk.handles.size, 0); assert.equal(sdk.retainedBuffers, 0);
  } finally {
    release.resolve(); for (const gate of sdk.gates.values()) gate.resolve();
    await pending;
  }
});

test('fake I/O: global four handles/buffers across directories; out-of-order completion preserves DFS', async () => {
  const sdk = fakeSDK();
  let settled = false;
  const pending = frontendInstallationDigest(sdk.directory, { io: sdk.io }).finally(() => { settled = true; });
  try {
    await until(() => sdk.handles.size === 4 && sdk.reads === 4);
    assert.equal(settled, false); assert.equal(sdk.events.filter(([event]) => event === 'open').length, 4);
    sdk.gates.get(path.join(sdk.directory, 'd', 'value')).resolve();
    await until(() => sdk.events.some(([event, file]) => event === 'open' && file === path.join(sdk.directory, 'e', 'value')));
    sdk.gates.get(path.join(sdk.directory, 'e', 'value')).resolve();
    await until(() => sdk.events.some(([event, file]) => event === 'open' && file === path.join(sdk.directory, 'f', 'value')));
    sdk.gates.get(path.join(sdk.directory, 'f', 'value')).resolve();
    for (const name of ['c', 'b', 'a']) sdk.gates.get(path.join(sdk.directory, name, 'value')).resolve();
    const actual = await pending;
    const rows = [...sdk.files].map(([file, bytes]) => ({ file: path.relative(sdk.directory, file).replaceAll(path.sep, '/'), sha256: hash(bytes) }));
    assert.deepEqual(actual, { sha256: hash(JSON.stringify(rows)), files: rows });
    assert.equal(sdk.maximum, 4); assert.equal(sdk.maximumBuffers, 4);
    assert.equal(sdk.handles.size, 0); assert.equal(sdk.retainedBuffers, 0);
  } finally {
    for (const gate of sdk.gates.values()) gate.resolve();
    sdk.closeGate.resolve(); await pending;
  }
});

for (const priorReadError of [false, true]) test(`fake I/O: close EIO retains original UNKNOWN handle and pending operation (prior read error: ${priorReadError})`, async () => {
  const sdk = fakeSDK(), target = path.join(sdk.directory, 'a', 'value'), originalOpen = sdk.io.open;
  const closeError = Object.assign(new Error('uncertain close'), { code: 'EIO' });
  const readError = new Error('first read failure');
  let originalHandle, uncertainHandle, closeCalls = 0, settled = false;
  sdk.io.open = async (file, flags) => {
    const handle = await originalOpen(file, flags);
    if (file !== target) return handle;
    originalHandle = handle;
    uncertainHandle = { read: handle.read, close: async () => { closeCalls++; throw closeError; } };
    return uncertainHandle;
  };
  const unhandled = [], onUnhandled = error => unhandled.push(error);
  process.on('unhandledRejection', onUnhandled);
  const pending = frontendInstallationDigest(sdk.directory, { io: sdk.io });
  void pending.then(() => { settled = true; }, () => { settled = true; });
  // Inspect only the SUT's private retention anchor, not a second algorithm or fake closed counter.
  const tree = pending[Object.getOwnPropertySymbols(pending).find(key => key.description === 'frontend-digest-retention')];
  try {
    await until(() => sdk.reads === 4);
    if (priorReadError) sdk.gates.get(target).reject(readError); else sdk.gates.get(target).resolve();
    await until(() => closeCalls === 1);
    const admitted = sdk.events.filter(([event]) => event === 'open').length;
    assert.equal(admitted, 4); assert.equal(settled, false);
    for (const gate of sdk.gates.values()) gate.resolve();
    await until(() => sdk.handles.size === 1);
    const job = tree.children.find(child => child.directory === path.dirname(target)).children.find(child => child.file === target);
    assert.equal(tree.failure, priorReadError ? readError : closeError);
    assert.equal(job.closeState, 'UNKNOWN'); assert.equal(job.closeError, closeError);
    assert.equal(job.handle, uncertainHandle); assert.equal(sdk.handles.has(target), true);
    assert.equal(sdk.events.filter(([event, file]) => event === 'close' && file !== target).length, 3);
    assert.equal(sdk.events.filter(([event]) => event === 'open').length, admitted);
    // Fixture-only physical cleanup is NOT an acknowledgement to the SUT and must not settle it.
    await originalHandle.close();
    assert.equal(sdk.handles.size, 0); assert.equal(sdk.retainedBuffers, 0);
    const eventCount = sdk.events.length;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(job.handle, uncertainHandle); assert.equal(job.closeState, 'UNKNOWN');
    assert.equal(tree.failure, priorReadError ? readError : closeError);
    assert.equal(closeCalls, 1); assert.equal(settled, false);
    assert.equal(sdk.events.length, eventCount); assert.deepEqual(unhandled, []);
  } finally {
    for (const gate of sdk.gates.values()) gate.resolve();
    if (originalHandle && sdk.handles.has(target)) await originalHandle.close();
    await new Promise(resolve => setImmediate(resolve));
    process.off('unhandledRejection', onUnhandled);
    // Deliberately do not await/adopt/resolve the UNKNOWN operation during fixture cleanup.
  }
});

for (const fault of ['read', 'dir', 'link']) test(`fake I/O: ${fault} error stops admission, drains all handles before rejecting, no late events`, async () => {
  const sdk = fakeSDK(fault === 'read' ? {} : { fault });
  const unhandled = [], onUnhandled = error => unhandled.push(error);
  process.on('unhandledRejection', onUnhandled);
  let settled = false;
  // Attach the rejection observer immediately; do not manufacture an unhandled promise in the test.
  const pending = frontendInstallationDigest(sdk.directory, { io: sdk.io }).then(
    value => { settled = true; return { value }; }, error => { settled = true; return { error }; });
  try {
    await until(() => sdk.reads === (fault === 'read' ? 4 : 3));
    if (fault === 'read') {
      sdk.closeGate.file = path.join(sdk.directory, 'a', 'value');
      sdk.gates.get(sdk.closeGate.file).reject(new Error('read failure'));
      await until(() => sdk.events.some(([event]) => event === 'close'));
    } else sdk.faultGate.resolve();
    await new Promise(resolve => setImmediate(resolve));
    const admitted = sdk.events.filter(([event]) => event === 'open').length;
    assert.equal(admitted, fault === 'read' ? 4 : 3); assert.equal(settled, false);
    // Even while the failed file's close is held, completing peers must not admit queued work.
    for (const gate of sdk.gates.values()) gate.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sdk.events.filter(([event]) => event === 'open').length, admitted);
    sdk.closeGate.resolve();
    const result = await pending;
    assert.equal(result.value, undefined);
    assert.match(result.error?.message ?? '', fault === 'link' ? /Linked source\/cache entry/ : new RegExp(`${fault === 'dir' ? 'directory' : 'read'} failure`));
    assert.equal(sdk.handles.size, 0); assert.equal(sdk.retainedBuffers, 0);
    const eventCount = sdk.events.length;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sdk.events.length, eventCount); assert.deepEqual(unhandled, []);
  } finally {
    sdk.faultGate.resolve(); sdk.closeGate.resolve();
    for (const gate of sdk.gates.values()) gate.resolve();
    await pending; process.off('unhandledRejection', onUnhandled);
  }
});
