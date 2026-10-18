import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, rm, realpath, rename, readFile, utimes, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { OwnershipLedger as ProductionLedger, PROCESS_RUNNERS_PAUSED, BROWSER_FIXTURES_PAUSED, FIXTURE_PHASE, requireRunnerPhase } from './qa-process-ownership.mjs';
import { samePhysicalPath, requirePhysicalPath } from './qa-path-identity.mjs';
import { sourceSnapshotFor } from './qa-source-snapshot.mjs';
import { javaArgumentFile, javaArgumentInvocation, writeJavaArguments, strictJavaBytes, javaEncodingProperties, nativeJavaVector, originalJavaUnicodeVector } from './qa-java-arguments.mjs';
import { pureJavaMethods, businessControlJavaMethods, preservePureJavaReports, nativeSafetyInventory } from './qa.mjs';
import { createHash } from 'node:crypto';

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
test('fixed backend-default phase enables direct capabilities but keeps other real layers held', () => {
  assert.equal(FIXTURE_PHASE, 'backend-default'); assert.equal(PROCESS_RUNNERS_PAUSED, false); assert.equal(BROWSER_FIXTURES_PAUSED, true);
  for (const command of ['backend', 'preflight', 'prepare', 'snapshot']) assert.doesNotThrow(() => requireRunnerPhase(command));
  for (const command of ['all', 'mysql-it', 'frontend', 'e2e-mock', 'e2e-h2', 'docker-probe', 'tooling-tests', 'unknown'])
    assert.throws(() => requireRunnerPhase(command), error => error.code === 'FIXTURE_PHASE_HELD');
});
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
  const cp = 'D:\\QA with spaces\\' + 'dependency.jar;'.repeat(5000);
  const args = ['-Dspring.dotenv.enabled=false', '-cp', cp, 'com.Guimero.GestionTotal.RateLimitProcessFixture', '--server.port=0'];
  const data = javaArgumentFile(args);
  assert.ok(data.length > 65497); assert.equal(data.trimEnd().split('\n').length, args.length);
  assert.ok(data.includes('"-Dspring.dotenv.enabled=false"')); assert.ok(data.includes('"--server.port=0"'));
  const invocation = javaArgumentInvocation('C:\\JDK with spaces\\bin\\java.exe', 'D:\\QA with spaces\\target\\owned.args', 'UTF-8');
  assert.ok((invocation.executable + invocation.args.join(' ')).length < 32767);
  assert.deepEqual(invocation.args, ['@D:\\QA with spaces\\target\\owned.args']);
});
test('Java argument-file escapes backslash/quote/control characters instead of shell concatenation', () => {
  assert.equal(javaArgumentFile(['D:\\path with spaces\\x"y', '#literal', 'line\nnext']), '"D:\\\\path with spaces\\\\x\\"y"\n"#literal"\n"line\\nnext"\n');
  assert.throws(() => javaArgumentFile(['bad\0argument']));
  // JDK21 Windows native Cp1252 is NOT file.encoding=UTF-8. Keep the Unicode/hash guard, not mojibake.
  const option = 'área con espacios / 界 / 😀', digest = value => createHash('sha256').update(value).digest('hex');
  assert.ok(javaArgumentFile([`-Dqa.safety.option=${option}`]).includes(option));
  assert.equal(digest(option), '918ad4b7a65e3ddb84256f0be3628a9b7e24e489ca77bc1b5bb79609023f7164');
  assert.equal(digest('Ã¡rea con espacios / ç•Œ / ðŸ˜€'), '77c236f90943f0ef1ba8d9238c8cab72b4f6d3fc7ba936f66697fa0d982fde65');
});
test('Java argument-file close retains an unknown replacement; no Java process is launched', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const temporary = await mkdtemp(path.join(base, 'safety-argument-unit-'));
  try {
    const owner = await writeJavaArguments(temporary, ['-Dcontrolled=true', '-cp', 'path with spaces', 'Main'], { encoding: 'UTF-8', executable: 'controlled-java' });
    await rename(owner.file, path.join(temporary, 'original.args')); await writeFile(owner.file, 'foreign file');
    await assert.rejects(owner.close(), /unknown file retained/);
    assert.equal(await readFile(owner.file, 'utf8'), 'foreign file');
  } finally { await rm(temporary, { recursive: true }); }
});

test('strict UTF8/Cp1252 transport preserves Unicode vectors, exact bytes, options and full long classpath', () => {
  const utf = originalJavaUnicodeVector, cp = 'D:\\space path\\' + 'complete-dependency.jar;'.repeat(4000);
  assert.equal(strictJavaBytes(utf, 'UTF-8').toString('utf8'), utf);
  assert.deepEqual([...strictJavaBytes('á€', 'Cp1252')], [0xe1, 0x80]);
  assert.equal(new TextDecoder('windows-1252').decode(strictJavaBytes(nativeJavaVector('Cp1252'), 'Cp1252')), 'área con espacios / €');
  assert.equal(nativeJavaVector('UTF-8'), utf);
  const tokens = ['-Doption=á€', '-cp', cp, 'Main', 'quote"slash\\ line\n\r\t\f'];
  const serial = javaArgumentFile(tokens);
  assert.ok(cp.length > 65497);
  assert.equal(new TextDecoder('windows-1252').decode(strictJavaBytes(serial, 'Cp1252')), serial);
  assert.equal(strictJavaBytes(serial, 'UTF-8').toString('utf8'), serial);
  for (const value of ['界', '😀', '\ud800', '\udc00', '\u0081', 'bad\0value']) {
    assert.throws(() => strictJavaBytes(value, 'Cp1252'), { code: 'UNICODE_UNREPRESENTABLE' });
    assert.throws(() => javaArgumentInvocation('java', `D:\\${value}\\owned.args`, 'Cp1252'), { code: 'UNICODE_UNREPRESENTABLE' });
    assert.throws(() => javaArgumentInvocation(value, 'owned.args', 'Cp1252'), { code: 'UNICODE_UNREPRESENTABLE' });
  }
  assert.throws(() => strictJavaBytes('\ud800', 'UTF-8'), { code: 'UNICODE_UNREPRESENTABLE' });
  assert.throws(() => strictJavaBytes('ASCII', 'unknown'), { code: 'UNSUPPORTED_LAUNCHER_CHARSET' });
});
test('launcher properties require observed native/JNU charset, not file.encoding; unknown/mismatched fails closed', () => {
  assert.deepEqual(javaEncodingProperties(' file.encoding = UTF-8\n native.encoding = Cp1252\n sun.jnu.encoding = Cp1252\n'),
    { encoding: 'windows-1252', nativeEncoding: 'Cp1252', jnuEncoding: 'Cp1252' });
  assert.equal(javaEncodingProperties('file.encoding = Cp1252\nnative.encoding = UTF-8\nsun.jnu.encoding = UTF-8\n').encoding, 'UTF-8');
  assert.throws(() => javaEncodingProperties('file.encoding = UTF-8\n'), { code: 'UNSUPPORTED_LAUNCHER_CHARSET' });
  assert.throws(() => javaEncodingProperties('native.encoding = unknown\nsun.jnu.encoding = unknown\n'), { code: 'UNSUPPORTED_LAUNCHER_CHARSET' });
  assert.throws(() => javaEncodingProperties('native.encoding = Cp1252\nsun.jnu.encoding = UTF-8\n'), { code: 'INCONSISTENT_LAUNCHER_CHARSET' });
});
test('writer rejects unrepresentable tokens/path BEFORE creating FD/directory/target, and writes exact Cp1252 bytes', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const temporary = await mkdtemp(path.join(base, 'strict-argument-unit-'));
  const launcher = { encoding: 'windows-1252', executable: 'java' };
  try {
    for (const [directory, argumentsList] of [[path.join(temporary, 'tokens'), ['-Doption=界😀']], [path.join(temporary, 'path界😀'), ['Main']]]) {
      await assert.rejects(writeJavaArguments(directory, argumentsList, launcher), { code: 'UNICODE_UNREPRESENTABLE' });
      await assert.rejects(readdir(directory), { code: 'ENOENT' });
    }
    assert.deepEqual(await readdir(temporary), []);
    const argumentsList = ['-Doption=á€', '-cp', 'path with spaces', 'Main'];
    const owner = await writeJavaArguments(temporary, argumentsList, launcher);
    assert.deepEqual(await readFile(owner.file), strictJavaBytes(javaArgumentFile(argumentsList), 'Cp1252'));
    await owner.close();
  } finally { await rm(temporary, { recursive: true }); }
});

async function selectorFixture(directory, mtimeMs, inventory = pureJavaMethods) {
  await mkdir(directory);
  for (const [name, methods] of Object.entries(inventory)) {
    const classname = `com.Guimero.GestionTotal.${name}`, file = path.join(directory, `TEST-${classname}.xml`);
    const xml = `<testsuite tests="${methods.length}" errors="0" failures="0" skipped="0">\n`
      + methods.map(method => `<testcase name="${method}" classname="${classname}"/>`).join('\n') + '\n</testsuite>\n';
    await writeFile(file, xml); await utimes(file, mtimeMs / 1000, mtimeMs / 1000);
  }
}
test('fixed19 XML retained byte-for-byte by run survives classpath removal of target reports', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'selector-evidence-unit-'));
  try {
    const reports = path.join(directory, 'surefire-reports'), destination = path.join(directory, 'run1'), now = Date.now();
    await selectorFixture(reports, now);
    const evidence = await preservePureJavaReports(reports, destination, now - 1, now + 1);
    assert.equal(evidence.tests, 19); assert.equal(evidence.files.length, 4);
    for (const file of evidence.files) assert.deepEqual(await readFile(path.join(destination, file.file)), await readFile(path.join(reports, file.file)));
    await rm(reports, { recursive: true });
    for (const file of evidence.files) assert.equal(createHash('sha256').update(await readFile(path.join(destination, file.file))).digest('hex'), file.sha256);
    assert.deepEqual(JSON.parse(await readFile(path.join(destination, 'selector.json'), 'utf8')), evidence);
  } finally { await rm(directory, { recursive: true }); }
});
test('fixed19 XML rejects stale, wrong method, duplicate and extra reports; never overwrites an old run', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'selector-negative-unit-'));
  try {
    const reports = path.join(directory, 'surefire-reports'), destination = path.join(directory, 'run1'), now = Date.now();
    await selectorFixture(reports, now - 10000);
    await assert.rejects(preservePureJavaReports(reports, destination, now - 1, now + 1), /stale/);
    await rm(reports, { recursive: true }); await selectorFixture(reports, now);
    const file = path.join(reports, 'TEST-com.Guimero.GestionTotal.QaBoundaryTest.xml'), original = await readFile(file, 'utf8');
    for (const replacement of ['unknownMethod', 'fixtureHoldCannotBeBypassed']) {
      await writeFile(file, original.replace('runtimeAndEmptySessionDoNotOpenApp', replacement)); await utimes(file, now / 1000, now / 1000);
      await assert.rejects(preservePureJavaReports(reports, destination, now - 1, now + 1), /method/);
    }
    await writeFile(file, original); await utimes(file, now / 1000, now / 1000);
    await writeFile(path.join(reports, 'TEST-extra.xml'), original);
    await assert.rejects(preservePureJavaReports(reports, destination, now - 1, now + 1), /inventory/);
    await rm(path.join(reports, 'TEST-extra.xml'));
    await preservePureJavaReports(reports, destination, now - 1, now + 1);
    const retained = await readFile(path.join(destination, 'selector.json'));
    await assert.rejects(preservePureJavaReports(reports, destination, now - 1, now + 1), { code: 'EEXIST' });
    assert.deepEqual(await readFile(path.join(destination, 'selector.json')), retained);
  } finally { await rm(directory, { recursive: true }); }
});
test('fixed8 and fixed19 XML reject all flaky and rerun markers before retaining evidence', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'selector-retry-unit-'));
  try {
    for (const [label, inventory] of [['fixed8', businessControlJavaMethods], ['fixed19', pureJavaMethods]]) {
      const parent = path.join(directory, label); await mkdir(parent);
      const reports = path.join(parent, 'surefire-reports'), now = Date.now();
      await selectorFixture(reports, now, inventory);
      const file = path.join(reports, `TEST-com.Guimero.GestionTotal.${Object.keys(inventory)[0]}.xml`), original = await readFile(file, 'utf8');
      for (const tag of ['flakyFailure', 'flakyError', 'rerunFailure', 'rerunError']) {
        for (const element of [`<${tag}/>`, `<${tag}>synthetic diagnostic</${tag}>`]) {
          const destination = path.join(parent, `${tag}-${element.endsWith('/>') ? 'empty' : 'paired'}`);
          await writeFile(file, original.replace('/>', '>' + element + '</testcase>')); await utimes(file, now / 1000, now / 1000);
          await assert.rejects(preservePureJavaReports(reports, destination, now - 1, now + 1, inventory), /XML/);
          await assert.rejects(readdir(destination), { code: 'ENOENT' });
        }
      }
    }
  } finally { await rm(directory, { recursive: true }); }
});
test('fixed8 and fixed19 XML retain exact bytes and preserve count error failure and skip criteria', async () => {
  const base = path.join(workspace, 'reports'); await mkdir(base, { recursive: true });
  const directory = await mkdtemp(path.join(base, 'selector-stats-unit-'));
  try {
    for (const [label, inventory] of [['fixed8', businessControlJavaMethods], ['fixed19', pureJavaMethods]]) {
      const parent = path.join(directory, label); await mkdir(parent);
      const reports = path.join(parent, 'surefire-reports'), now = Date.now(), destination = path.join(parent, 'valid');
      await selectorFixture(reports, now, inventory);
      const evidence = await preservePureJavaReports(reports, destination, now - 1, now + 1, inventory);
      assert.equal(evidence.tests, label === 'fixed8' ? 8 : 19);
      for (const entry of evidence.files) assert.deepEqual(await readFile(path.join(destination, entry.file)), await readFile(path.join(reports, entry.file)));
      const file = path.join(reports, evidence.files[0].file), original = await readFile(file, 'utf8');
      const variants = [original.replace(/tests="\d+"/, 'tests="0"'), ...['errors', 'failures', 'skipped'].map(key => original.replace(`${key}="0"`, `${key}="1"`)),
        ...['failure', 'error', 'skipped'].map(tag => original.replace('/>', `><${tag}/></testcase>`))];
      for (const [ordinal, xml] of variants.entries()) {
        const rejected = path.join(parent, `invalid-${ordinal}`);
        await writeFile(file, xml); await utimes(file, now / 1000, now / 1000);
        await assert.rejects(preservePureJavaReports(reports, rejected, now - 1, now + 1, inventory), /XML/);
        await assert.rejects(readdir(rejected), { code: 'ENOENT' });
      }
    }
  } finally { await rm(directory, { recursive: true }); }
});
test('native inventory reconciles all 21 immutable IDs as 11 Node and 10 Java, including unexecuted cases', () => {
  const inventory = nativeSafetyInventory();
  const ids = ['node/normal', 'java/normal', 'node/prebound', 'java/prebound', 'node/partial', 'java/partial', 'node/invalid', 'java/invalid',
    'node/replacement', 'java/replacement', 'node/exit', 'java/exit', 'node/mismatch', 'java/mismatch', 'node/startup-error',
    'node/reader-error', 'node/hook-error', 'node/write-error', 'java/java-parent', 'java/java-parent-mismatch', 'java/java-parent-startup'];
  assert.deepEqual(inventory.ids, ids); assert.equal(inventory.total, 21); assert.equal(inventory.node, 11); assert.equal(inventory.java, 10);
  assert.deepEqual(inventory.notExecuted, ids);
  const completed = [{ kind: 'node', scenario: 'normal' }, { kind: 'java', scenario: 'normal' }];
  assert.deepEqual(nativeSafetyInventory(completed).notExecuted, ids.slice(2));
  assert.throws(() => nativeSafetyInventory([...completed, completed[0]]), /duplicate/);
  assert.throws(() => nativeSafetyInventory([completed[1]]), /out-of-order/);
  assert.throws(() => nativeSafetyInventory([{ kind: 'java', scenario: 'unknown' }]), /unknown/);
});

async function fakeCheckout(parent) {
  const directory = path.join(parent, 'copy with spaces');
  const files = ['README.md', '.gitignore', 'backend/pom.xml', 'backend/mvnw', 'backend/mvnw.cmd',
    'backend/.mvn/wrapper/maven-wrapper.properties', 'backend/src/main/resources/application.properties',
    'backend/src/test/resources/application.properties', 'frontend/package.json', 'frontend/package-lock.json', 'frontend/angular.json', 'scripts/qa.mjs', 'scripts/qa-source-snapshot.mjs',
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
    files.push('backend/.env.example'); await writeFile(path.join(directory, 'backend/.env.example'), 'documentary fixture');
    const queryFor = listed => args => {
      if (args[0] === 'rev-parse') return { status: 0, stdout: args[1] === '--show-toplevel' ? directory : 'a'.repeat(40) };
      if (args[0] === 'ls-files' && args.includes('--stage')) return { status: 0, stdout: `100644 ${'a'.repeat(40)} 0\tbackend/.env.example\0` };
      if (args[0] === 'check-ignore') return { status: 1, stdout: '' };
      if (args[0] === 'status') return { status: 0, stdout: '' };
      return { status: 0, stdout: listed.join('\0') + (listed.length ? '\0' : '') };
    };
    for (const listed of [[], files.filter(file => file !== 'frontend/src/example.ts')]) {
      const query = queryFor(listed);
      await assert.rejects(sourceSnapshotFor({ checkoutRoot: directory, gitQuery: query }), /empty|incomplete/);
    }
    const query = queryFor(files);
    const valid = await sourceSnapshotFor({ checkoutRoot: directory, gitQuery: query });
    assert.equal(valid.files.length, files.length);
  } finally { await rm(temporary, { recursive: true }); }
});
