import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, readFile, rm, symlink, open, rename } from 'node:fs/promises';
import { root, owned, guardedPathSync, guardToolPaths, treeDigest, safeLine, privateValue, privacyGate, shaFile, Processes, environment, windows, validateEvidence } from './qa-runtime.mjs';
import { cancellationState, admitCancellation, finalizeRun, releaseReservation } from './qa-finalizer.mjs';
import { installedFrontend, frontendReceipt, browserReceipt } from './qa-frontend.mjs';
import { localEndpoint, routeHost, mappedSocketOverride } from './qa-docker.mjs';
import { acquireMaven } from './maven-artifacts.mjs';

async function temporary() {
  await mkdir(await owned(path.join(root, 'reports')), { recursive: true });
  return mkdtemp(path.join(root, 'reports', 'crm048-correction-unit-'));
}
test('RES01 reconstructs summaries and drops marker plus credential/body payload', () => {
  for (const line of ['Tests run: 1; password=secret123', 'BUILD SUCCESS private-fixture-body-token',
    '[INFO] BUILD SUCCESS arbitrary-fixture-body', '[INFO] Tests run: 1, Failures: 0, Errors: 0, Skipped: 0; payload=opaque',
    'prefix Apache Maven 3.9.16 suffix', 'CRM_QA_READY run=test pid=123 java=21 profile=ddos-e2e db=H2 password=opaque',
    'CRM_QA_RUNTIME run=test java=21 pid=123 pid=456']) assert.ok(safeLine(line) === null, 'unsafe line must not be echoed');
  assert.equal(safeLine('[INFO] BUILD SUCCESS'), '[INFO] BUILD SUCCESS');
  assert.equal(safeLine('[INFO] BUILD SUCCESS &#999999999999;'), null);
  assert.equal(safeLine('Java version: 21.0.12.1, vendor: Eclipse Adoptium, runtime: D:\\private directory'), 'Java version: 21.0.12.1');
});
test('RES01 rejects known bodies in plain/percent/HTML/base64 form, regardless of JSON field', async () => {
  const dir = await temporary(), secret = 'private-fixture-body-token';
  try {
    for (const value of [secret, [...secret].map(char => '%' + char.charCodeAt(0).toString(16)).join(''),
      [...secret].map(char => `&#${char.charCodeAt(0)};`).join(''), Buffer.from(secret).toString('base64')]) {
      assert.ok(privateValue(value), 'encoded private body must be rejected without echo');
      await writeFile(path.join(dir, 'summary.json'), JSON.stringify({ cause: value }));
      await assert.rejects(privacyGate(dir), /Privacy gate rejected/);
    }
    await writeFile(path.join(dir, 'summary.json'), '{"unknownPayload":"opaque"}');
    await assert.rejects(privacyGate(dir), error => error.code === 'EVIDENCE_FIELD_UNKNOWN');
  } finally { await rm(await owned(dir), { recursive: true }); }
});
test('RES01 emitted runtime report accepts only structured identity array, not raw log text', () => {
  assert.doesNotThrow(() => validateEvidence({ identities: ['CRM_QA_FRONTEND port=4200'], processes: [
    { executable: 'node.exe', pid: 123, code: 1, signal: null, finishedAt: '2026-10-11T16:35:45.155Z' }] }));
  assert.throws(() => validateEvidence({ identities: ['BUILD SUCCESS opaque-payload'] }), error => error.code === 'EVIDENCE_IDENTITY_INVALID');
});
test('RES01 layer manifest retains only the two actual backend binding labels', () => {
  assert.doesNotThrow(() => validateEvidence({ layers: { 'e2e-mock': { result: 'PASS', tests: 9, backend: 'not-used-mock-API' },
    'e2e-h2': { result: 'PASS', tests: 2, backend: 'runtime21-own-H2-noop-mail' } } }));
  assert.throws(() => validateEvidence({ backend: 'arbitrary-payload' }), error => error.code === 'EVIDENCE_LAYER_BINDING_INVALID');
});
for (const phase of ['cleanup', 'docker', 'privacy', 'release', 'persist']) {
  test(`RES02 cancellation during final await ${phase} never returns PASS/zero`, async () => {
    const state = cancellationState(), manifest = { result: 'PASS' }, writes = [];
    let disposed = false, released = 0;
    const during = async name => { await Promise.resolve(); if (name === phase) admitCancellation(state, async () => {}); };
    const code = await finalizeRun({ manifest, state, originalExitCode: 0,
      cleanup: async () => { await during('cleanup'); return { verified: true }; },
      dockerCleanup: async () => { await during('docker'); return { verified: true }; },
      privacy: async () => { await during('privacy'); return { verified: true }; },
      persist: async value => { await during('persist'); writes.push(JSON.parse(JSON.stringify(value))); },
      release: async () => { await during('release'); released++; }, dispose: () => { disposed = true; },
    });
    assert.equal(code, 130); assert.equal(manifest.result, 'CANCELLED');
    assert.equal(writes.at(-1).exitCode, 130); assert.equal(writes.at(-1).result, 'CANCELLED');
    assert.equal(released, 1); assert.equal(disposed, true); assert.equal(admitCancellation(state), false);
  });
}
test('RES02 report failure preserves primary code, always releases/disposes, no automatic write retry', async () => {
  const state = cancellationState(), manifest = { result: 'FAIL' };
  let writes = 0, released = 0, disposed = false, incidents = 0;
  const code = await finalizeRun({ manifest, state, originalExitCode: 7,
    cleanup: async () => ({ verified: true }), privacy: async () => ({ verified: true }),
    persist: async () => { writes++; throw Object.assign(new Error('withheld'), { code: 'EACCES' }); },
    release: async () => { released++; }, dispose: () => { disposed = true; }, incident: () => { incidents++; },
  });
  assert.equal(code, 7); assert.equal(writes, 1); assert.equal(released, 1); assert.equal(disposed, true);
  assert.equal(incidents, 1); assert.equal(manifest.originalExitCode, 7); assert.equal(manifest.result, 'INCOMPLETO');
});
test('RES02 cleanup/release failure cannot certify success or skip handler disposal', async () => {
  const manifest = { result: 'PASS' }; let disposed = false;
  const code = await finalizeRun({ manifest, state: cancellationState(), originalExitCode: 0,
    cleanup: async () => { throw new Error('withheld'); }, privacy: async () => ({ verified: true }), persist: async () => {},
    release: async () => { throw new Error('unknown reservation retained'); }, dispose: () => { disposed = true; },
  });
  assert.notEqual(code, 0); assert.equal(disposed, true); assert.equal(manifest.result, 'INCOMPLETO');
});
test('RES02 failed final write plus admitted cancellation keeps130 and releases/disposes', async () => {
  const state = cancellationState(), manifest = { result: 'PASS' }; let released = false, disposed = false;
  const code = await finalizeRun({ manifest, state, originalExitCode: 0, cleanup: async () => ({ verified: true }),
    privacy: async () => ({ verified: true }), persist: async () => { admitCancellation(state); throw new Error('withheld'); },
    release: async () => { released = true; }, dispose: () => { disposed = true; },
  });
  assert.equal(code, 130); assert.equal(manifest.result, 'CANCELLED'); assert.equal(released && disposed, true);
});
test('RES02 replacing reservation does not delete the unknown owner and closes our descriptor', async () => {
  const dir = await temporary(), file = path.join(dir, 'reservation.lock');
  const handle = await open(file, 'wx'); const identity = await handle.stat();
  try {
    await rename(file, path.join(dir, 'original.lock')); await writeFile(file, 'foreign owner');
    await assert.rejects(releaseReservation(handle, file, identity), /unknown reservation retained/);
    assert.equal(await readFile(file, 'utf8'), 'foreign owner'); await assert.rejects(handle.stat(), /closed|EBADF/);
  } finally { await rm(await owned(dir), { recursive: true }); }
});
test('RES02 early cancellation-close rejection is observed immediately and retained by finalizer', async () => {
  const state = cancellationState(), manifest = { result: 'PASS' }; let observed = false;
  admitCancellation(state, async () => { throw new Error('withheld'); }, () => { observed = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(observed, true);
  const code = await finalizeRun({ manifest, state, originalExitCode: 0, cleanup: async () => ({ verified: true }),
    privacy: async () => ({ verified: true }), persist: async () => {}, release: async () => {}, dispose: () => {} });
  assert.equal(code, 130); assert.equal(manifest.result, 'CANCELLED');
  assert.equal(manifest.reportFailures.some(failure => failure.phase === 'cancel-close'), true);
});
test('RES03 own junction/link roots fail before spawn/hash/download; own sentinel intact', async () => {
  const dir = await temporary(), link = path.join(dir, 'linked'); let created = false;
  try {
    const sentinel = path.join(dir, 'sentinel'); await mkdir(sentinel); await writeFile(path.join(sentinel, 'bytes'), 'unchanged');
    await symlink(sentinel, link, windows ? 'junction' : 'dir'); created = true;
    assert.throws(() => guardToolPaths([link]), /Linked/);
    const parent = path.join(dir, 'generated'); await mkdir(parent);
    const nested = path.join(parent, 'nested'); await symlink(sentinel, nested, windows ? 'junction' : 'dir');
    try { assert.throws(() => guardToolPaths([parent]), /Linked/); }
    finally { await rm(nested); }
    await assert.rejects(treeDigest(link), /Linked/);
    await assert.rejects(acquireMaven(link), /Linked/);
    const processes = new Processes(environment(undefined, 'unit'));
    await assert.rejects(processes.start(process.execPath, ['-e', 'process.exit(0)'], link), /Linked/);
    assert.equal(processes.children.size, 0);
    assert.equal(await readFile(path.join(sentinel, 'bytes'), 'utf8'), 'unchanged');
  } finally {
    // Remove ONLY the junction just created by this test (unlink, never recurse through the sentinel target).
    if (created) await rm(link);
    await rm(await owned(dir), { recursive: true });
  }
});
test('RES03 ADS rejected without filesystem access', () => {
  assert.throws(() => guardedPathSync(path.join(root, 'reports', 'artifact:stream')), /ADS/);
});
test('RES04 stale lock/dependency/binary rejected; receipt binds exact executable bytes', async () => {
  const dir = await temporary(), frontend = path.join(dir, 'frontend'), cache = path.join(dir, 'cache');
  const names = ['@angular/cli', '@angular/build', 'vitest', '@vitest/coverage-v8', '@playwright/test', 'playwright', 'playwright-core'];
  try {
    await mkdir(frontend, { recursive: true }); const packages = {};
    for (const name of names) {
      const pkg = path.join(frontend, 'node_modules', name); await mkdir(pkg, { recursive: true });
      await writeFile(path.join(pkg, 'package.json'), '{"version":"1.0.0"}'); packages[`node_modules/${name}`] = { version: '1.0.0' };
    }
    await writeFile(path.join(frontend, 'package-lock.json'), JSON.stringify({ packages }));
    await writeFile(path.join(frontend, 'node_modules', 'playwright-core', 'browsers.json'), '{"browsers":[{"name":"chromium","revision":"1","browserVersion":"1.0"}]}');
    const binary = path.join(cache, 'browsers', 'chromium', 'chrome'); await mkdir(path.dirname(binary), { recursive: true }); await writeFile(binary, 'prepared bytes');
    const actual = await installedFrontend(frontend);
    const receipt = { schema: 2, ...actual, node: '24.14.1', npm: '11.11.0', browser: {
      playwright: '1.0.0', chromium: '1.0', executable: 'browsers/chromium/chrome', executableSha256: await shaFile(binary) } };
    assert.equal((await browserReceipt(frontend, cache, receipt)).executable, binary);
    await writeFile(binary, 'changed bytes'); await assert.rejects(browserReceipt(frontend, cache, receipt), /binding changed/);
    await writeFile(path.join(frontend, 'node_modules', 'vitest', 'package.json'), '{"version":"2.0.0"}');
    await assert.rejects(frontendReceipt(frontend, cache, receipt), /differs from lock/);
    await writeFile(path.join(frontend, 'node_modules', 'vitest', 'package.json'), '{"version":"1.0.0"}');
    await writeFile(path.join(frontend, 'package-lock.json'), JSON.stringify({ packages, changed: true }));
    await assert.rejects(frontendReceipt(frontend, cache, receipt), /receipt stale/);
  } finally { await rm(await owned(dir), { recursive: true }); }
});
test('RES05 process absence without registered/closed context is not ordered pool close', () => {
  const processes = new Processes(environment(undefined, 'unit'));
  assert.equal(processes.poolEvidence().orderedPoolClose, 'NOT_APPLICABLE');
  processes.expectPoolJvm(123); assert.equal(processes.poolEvidence().orderedPoolClose, false);
  processes.poolContexts.set('owned', { pid: 123, context: 'owned', closed: false });
  assert.equal(processes.poolEvidence().orderedPoolClose, false);
  processes.poolContexts.get('owned').closed = true; assert.equal(processes.poolEvidence().orderedPoolClose, true);
});
test('RES05 a pool marker after container stop cannot retroactively prove ordered close', () => {
  const processes = new Processes(environment(undefined, 'unit'));
  processes.owned.set(123, 'unit-only-birth-descriptor');
  const id = 'a'.repeat(64);
  processes.observeIdentity(`CRM_QA_CONTAINER_STOPPED run=unit pid=123 container=${id} phase=stopped`);
  processes.observeIdentity(`CRM_QA_CONTAINER_CLOSED run=unit pid=123 container=${id} pools=closed`);
  assert.equal(processes.containerStopOrder.get(id), false);
  const next = 'b'.repeat(64);
  processes.observeIdentity(`CRM_QA_CONTAINER_CLOSED run=unit pid=123 container=${next} pools=closed`);
  processes.observeIdentity(`CRM_QA_CONTAINER_STOPPED run=unit pid=123 container=${next} phase=stopped`);
  assert.equal(processes.containerStopOrder.get(next), true);
});
test('RES07 exact local endpoint grammar rejects remote pipes/TCP/URI suffixes', () => {
  assert.equal(localEndpoint('npipe:////./pipe/docker_engine').kind, 'npipe');
  assert.equal(localEndpoint('unix:///var/run/docker.sock').kind, 'unix');
  assert.equal(localEndpoint('tcp://127.0.0.1:2375').kind, 'tcp');
  for (const endpoint of ['npipe:////remote/pipe/docker_engine', 'npipe:////./pipe/docker_engine?extra',
    'unix:///var/run/docker.sock#suffix', 'tcp://sentinel.example:2375', 'tcp://127.0.0.1:70000', 'tcp://127.0.0.1:2375/path']) assert.throws(() => localEndpoint(endpoint));
});
test('RES07 unit simulation of Linux gateway policy rejects arbitrary/public hosts before JDBC', async () => {
  await assert.rejects(routeHost('sentinel.example', { platform: 'linux', resolve: () => { throw new Error('DNS must not run'); } }), /not a selected/);
  await assert.rejects(routeHost('host.docker.internal', { platform: 'linux', resolve: async () => [{ address: '203.0.113.1' }] }), /outside own/);
  assert.equal(await routeHost('host.docker.internal', { platform: 'linux', resolve: async () => [{ address: '192.168.65.254' }] }), 'host.docker.internal');
});
test('RES07 host-side socket namespace accepted only from an own runner mount descriptor', () => {
  const mounts = [{ Type: 'bind', Destination: '/docker.sock', Source: '/var/run/docker.sock' }];
  assert.equal(mappedSocketOverride('/docker.sock', '/var/run/docker.sock', mounts), '/var/run/docker.sock');
  assert.throws(() => mappedSocketOverride('/docker.sock', '/other/host.sock', mounts));
  assert.throws(() => mappedSocketOverride('/foreign.sock', '/var/run/docker.sock', mounts));
});
