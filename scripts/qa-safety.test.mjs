import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, rm, realpath, rename, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { OwnershipLedger as ProductionLedger, PROCESS_RUNNERS_PAUSED } from './qa-process-ownership.mjs';
import { samePhysicalPath, requirePhysicalPath } from './qa-path-identity.mjs';
import { sourceSnapshotFor } from './qa-source-snapshot.mjs';
import { javaArgumentFile, javaArgumentInvocation, writeJavaArguments } from './qa-java-arguments.mjs';

// SAFETY PHASE ONLY: no Processes, spawn, signals, applications, containers or real Java invocation.
const workspace = fileURLToPath(new URL('../', import.meta.url));
const controller = { pid: 10, parent: 1, born: '10' };
const root = { pid: 17348, parent: 10, born: '200' };
const unitClock = at => ({ domain: 'unit-test', epoch: 'safety-run', resolution: '1', before: String(at), after: String(at) });
class OwnershipLedger extends ProductionLedger {
  registerRoot(value) { return super.registerRoot({ ...value, clock: unitClock(value.before) }); }
  observe(rows, at, collector = { complete: true, gaps: [] }) { return super.observe(rows, typeof at === 'string' ? unitClock(at) : at, collector); }
  authorize(target, rows, at) { return super.authorize(target, rows, typeof at === 'string' ? unitClock(at) : at, { complete: true, gaps: [] }); }
}
function ledger() {
  const value = new OwnershipLedger('safety-unit');
  value.registerRoot({ pid: root.pid, parent: 10, parentBorn: '10', before: '190', after: '205', handle: { unitOnly: true } });
  return value;
}
test('P0 all real process runners remain paused pending independent review', () => assert.equal(PROCESS_RUNNERS_PAUSED, true));
test('P0 preexisting simulated PID5352 is not adopted by its recycled PPID', () => {
  const value = ledger();
  const foreign = { pid: 5352, parent: root.pid, born: '100' };
  const child = { pid: 2001, parent: root.pid, born: '210' };
  const grandchild = { pid: 3001, parent: 2001, born: '220' };
  const decision = value.observe([controller, root, foreign, child, grandchild], '250');
  assert.deepEqual(decision.owned.map(row => row.pid).sort(), [17348, 2001, 3001].sort());
  assert.equal(decision.excluded.some(row => row.pid === 5352), true);
  assert.equal(value.authorize({ ...foreign, rootPid: root.pid, rootBorn: '200' }, [controller, root, foreign, child], '260'), false);
});
test('P0 root must be born inside our spawn window with the exact parent birth', () => {
  for (const rows of [[controller, { ...root, born: '100' }], [{ ...controller, born: '11' }, root], [controller, { ...root, parent: 99 }]]) {
    const value = ledger(), decision = value.observe(rows, '250');
    assert.equal(decision.inventoryComplete, false); assert.equal(decision.owned.length, 0);
  }
});
test('P0 recycled root invalidates every poll and never adopts a later unrelated child', () => {
  const value = ledger(), child = { pid: 2001, parent: root.pid, born: '210' };
  const first = value.observe([controller, root, child], '250');
  const target = first.owned.find(row => row.pid === child.pid);
  const reusedRoot = { ...root, born: '300' }, unrelated = { pid: 8000, parent: root.pid, born: '310' };
  const rows = [controller, reusedRoot, child, unrelated];
  assert.equal(value.authorize(target, rows, '350'), false);
  const next = value.observe(rows, '360');
  assert.equal(next.inventoryComplete, false); assert.equal(next.owned.length, 0);
});
test('P0 recycled child identity is not the old resource even when its numeric PID matches', () => {
  const value = ledger(), child = { pid: 2001, parent: root.pid, born: '210' };
  const target = value.observe([controller, root, child], '250').owned.find(row => row.pid === child.pid);
  assert.equal(value.authorize(target, [controller, root, { ...child, born: '100' }], '300'), false);
});
test('P0 equal timestamps, missing root witness and malformed observations cannot authorize cleanup', () => {
  const value = ledger();
  const uncertain = value.observe([controller, root, { pid: 2001, parent: root.pid, born: '200' }], '250');
  assert.equal(uncertain.inventoryComplete, false); assert.equal(uncertain.owned.some(row => row.pid === 2001), false);
  assert.equal(value.authorize(uncertain.owned.find(row => row.pid === root.pid), [controller, root], '260'), false);
  const unbound = ledger().observe([controller], '250');
  assert.equal(unbound.owned.length, 0); assert.equal(unbound.inventoryComplete, false);
  const broken = ledger().observe([controller, root, { pid: 2001, parent: root.pid, born: 'unknown' }], '250');
  assert.equal(broken.inventoryComplete, false);
});
test('P0 root exit makes orphan coverage unknown even when its earlier identity was exact', () => {
  const value = ledger(), child = { pid: 2001, parent: root.pid, born: '210' };
  const target = value.observe([controller, root, child], '250').owned.find(row => row.pid === child.pid);
  value.markRootExited(root.pid);
  const orphan = { ...child, parent: 1 };
  assert.equal(value.authorize(target, [controller, orphan], '300'), false);
  assert.equal(value.authorize(target, [controller, { ...orphan, born: '290' }], '310'), false);
});
test('P0 old descendant parent reuse is unknown, not ownership inherited by PPID', () => {
  const value = ledger(), child = { pid: 2001, parent: root.pid, born: '210' }, grandchild = { pid: 3001, parent: 2001, born: '220' };
  const target = value.observe([controller, root, child, grandchild], '250').owned.find(row => row.pid === 3001);
  assert.equal(value.authorize(target, [controller, root, { ...child, born: '270' }, grandchild], '300'), false);
});
test('P0 duplicate PID rows and a changed controller birth prevent authorization', () => {
  assert.equal(ledger().observe([controller, root, { ...root, born: '201' }], '250').inventoryComplete, false);
  const value = ledger(), target = value.observe([controller, root], '250').owned[0];
  assert.equal(value.authorize(target, [{ ...controller, born: '290' }, root], '300'), false);
});
test('RES09 case folding is Windows only; Linux logical/physical mismatch rejected before effects', () => {
  assert.equal(samePhysicalPath('D:\\Work Space\\CRM', 'd:\\work space\\crm', 'win32'), true);
  assert.equal(samePhysicalPath('/Work Space/CRM', '/work space/CRM', 'linux'), false);
  assert.throws(() => requirePhysicalPath('/Work Space/CRM', '/work space/CRM', 'linux'));
  assert.doesNotThrow(() => requirePhysicalPath('/Work Space/CRM', '/Work Space/CRM', 'linux'));
});
test('Java argument-file construction preserves long options/classpath and keeps launcher under Windows limit', () => {
  const cp = 'D:\\QA with spaces\\' + 'dependency.jar;'.repeat(3000);
  const args = ['-Dspring.dotenv.enabled=false', '-cp', cp, 'com.Guimero.GestionTotal.RateLimitProcessFixture', '--server.port=0'];
  const data = javaArgumentFile(args);
  assert.ok(data.length > 32767); assert.equal(data.trimEnd().split('\n').length, args.length);
  assert.ok(data.includes('"-Dspring.dotenv.enabled=false"')); assert.ok(data.includes('"--server.port=0"'));
  const invocation = javaArgumentInvocation('C:\\JDK with spaces\\bin\\java.exe', 'D:\\QA with spaces\\target\\owned.args');
  assert.ok((invocation.executable + invocation.args.join(' ')).length < 32767);
  assert.deepEqual(invocation.args, ['@D:\\QA with spaces\\target\\owned.args']);
});
test('Java argument-file escapes backslash/quote/control characters instead of shell concatenation', () => {
  assert.equal(javaArgumentFile(['D:\\path with spaces\\x"y', '#literal', 'line\nnext']), '"D:\\\\path with spaces\\\\x\\"y"\n"#literal"\n"line\\nnext"\n');
  assert.throws(() => javaArgumentFile(['bad\0argument']));
});
test('Java argument-file close retains an unknown replacement; no Java process is launched', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const temporary = await mkdtemp(path.join(base, 'safety-argument-unit-'));
  try {
    const owner = await writeJavaArguments(temporary, ['-Dcontrolled=true', '-cp', 'path with spaces', 'Main']);
    await rename(owner.file, path.join(temporary, 'original.args')); await writeFile(owner.file, 'foreign file');
    await assert.rejects(owner.close(), /unknown file retained/);
    assert.equal(await readFile(owner.file, 'utf8'), 'foreign file');
  } finally { await rm(temporary, { recursive: true }); }
});

async function fakeCheckout(parent) {
  const directory = path.join(parent, 'copy with spaces');
  const files = ['README.md', '.gitignore', 'backend/pom.xml', 'backend/mvnw', 'backend/mvnw.cmd',
    'backend/.mvn/wrapper/maven-wrapper.properties', 'backend/src/main/resources/application.properties',
    'backend/src/test/resources/application.properties', 'frontend/package.json', 'frontend/package-lock.json', 'frontend/angular.json', 'scripts/qa.mjs',
    'backend/src/main/java/Example.java', 'frontend/src/example.ts'];
  for (const file of files) { await mkdir(path.dirname(path.join(directory, file)), { recursive: true }); await writeFile(path.join(directory, file), `source:${file}\n`); }
  return { directory: await realpath(directory), files };
}
test('RES08 parent Git is not used for ignored INREPO copy; fallback digest ignores preparation and detects source mutation', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const temporary = await mkdtemp(path.join(base, 'safety-source-unit-'));
  try {
    const { directory } = await fakeCheckout(temporary);
    const calls = [];
    const parentGit = args => { calls.push(args); return { status: 0, stdout: workspace }; };
    const initial = await sourceSnapshotFor({ checkoutRoot: directory, gitQuery: parentGit });
    assert.equal(initial.head, 'not-a-git-checkout'); assert.equal(initial.dirty, null);
    assert.equal(calls.length, 1); assert.equal(initial.inventory, 'clean-source-copy-without-git');
    for (const file of ['backend/target/old.txt', 'frontend/node_modules/deps.js', 'reports/runtime.json', 'backend/.env']) {
      await mkdir(path.dirname(path.join(directory, file)), { recursive: true }); await writeFile(path.join(directory, file), 'generated');
    }
    const prepared = await sourceSnapshotFor({ checkoutRoot: directory, gitQuery: parentGit });
    assert.equal(initial.sha256, prepared.sha256);
    await writeFile(path.join(directory, 'frontend/src/example.ts'), 'changed source');
    assert.notEqual((await sourceSnapshotFor({ checkoutRoot: directory, gitQuery: parentGit })).sha256, initial.sha256);
  } finally { await rm(temporary, { recursive: true }); }
});
test('RES08 own Git empty/partial inventory is rejected instead of metadata PASS', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const temporary = await mkdtemp(path.join(base, 'safety-source-unit-'));
  try {
    const { directory, files } = await fakeCheckout(temporary);
    for (const listed of [[], files.filter(file => file !== 'frontend/src/example.ts')]) {
      const query = args => ({ status: 0, stdout: args[0] === 'rev-parse' ? directory : listed.join('\0') + (listed.length ? '\0' : '') });
      await assert.rejects(sourceSnapshotFor({ checkoutRoot: directory, gitQuery: query }), /empty|incomplete/);
    }
    const query = args => ({ status: 0, stdout: args[0] === 'rev-parse' ? directory : files.join('\0') + '\0' });
    const valid = await sourceSnapshotFor({ checkoutRoot: directory, gitQuery: query });
    assert.equal(valid.files.length, files.length);
  } finally { await rm(temporary, { recursive: true }); }
});
