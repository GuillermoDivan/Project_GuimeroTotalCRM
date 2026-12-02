import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { options } from './qa.mjs';
import { root, environment, command, cmdQuote, safeLine, owned, freePorts, Processes, windows } from './qa-runtime.mjs';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { privacyGate } from './qa-runtime.mjs';
import { sourceSnapshot } from './qa-runtime.mjs';
import net from 'node:net';

test('controlled arguments reject skip/shell/profile injection', () => {
  for (const args of [['all', '-DskipTests'], ['backend', '--java-home'], ['backend', '--downloads'], ['all', '--docker-api', '1.44;evil']]) {
    assert.throws(() => options(args));
  }
  assert.equal(options(['mysql-it', '--docker-api', '1.44']).dockerApi, '1.44');
  assert.equal(options(['backend', '--java-home', 'jdk with spaces']).javaHome, path.resolve('jdk with spaces'));
});
test('environment is allowlisted, not inherited; parent remains unchanged', () => {
  const saved = process.env.SPRING_APPLICATION_JSON;
  process.env.SPRING_APPLICATION_JSON = '{"sentinel":"not-in-child"}';
  const env = environment('jdk with spaces', 'test', undefined);
  assert.equal(env.SPRING_APPLICATION_JSON, undefined);
  assert.equal(env.DB_URL, undefined);
  assert.equal(env.NODE_OPTIONS, undefined);
  assert.equal(env.MVNW_REPOURL, undefined);
  assert.equal(process.env.SPRING_APPLICATION_JSON, '{"sentinel":"not-in-child"}');
  if (saved === undefined) delete process.env.SPRING_APPLICATION_JSON; else process.env.SPRING_APPLICATION_JSON = saved;
});
test('Windows argument adapter preserves spaces and rejects expansion', () => {
  assert.equal(cmdQuote('D:\\directory with spaces\\mvnw.cmd'), '"D:\\directory with spaces\\mvnw.cmd"');
  for (const arg of ['%PATH%', 'a!b', 'a"b', 'a\nb']) assert.throws(() => cmdQuote(arg));
});
test('npm version probe through actual OS adapter', () => {
  const c = command(windows ? 'npm.cmd' : 'npm', ['--version']);
  const p = spawnSync(c.executable, c.args, { env: environment(undefined, 'probe'), encoding: 'utf8', windowsVerbatimArguments: c.windowsVerbatimArguments });
  assert.equal(p.status, 0, JSON.stringify({ command: c, status: p.status, error: p.error?.code, stderr: p.stderr }));
  assert.equal(p.stdout.trim(), '11.11.0');
});
test('raw secrets/bodies are never retained as diagnostic lines', () => {
  for (const raw of ['password=synthetic-password', 'Authorization: Bearer token', 'fixture@example.test', '{"refresh":"secret"}']) assert.equal(safeLine(raw), null);
  assert.equal(safeLine('[ERROR] password=synthetic-password'), '[INCIDENCIA] Tool emitted warning/error; inspect the failing layer/prerequisite (raw payload withheld).');
  assert.match(safeLine('[INFO] Tests run: 2, Failures: 0, Errors: 0, Skipped: 0'), /Tests run: 2/);
  assert.match(safeLine('CRM_QA_READY run=test pid=123 java=21 profile=ddos-e2e db=H2'), /^CRM_QA_READY/);
});
test('output paths outside checkout rejected', async () => {
  await assert.rejects(owned(path.join(root, '..', 'external')));
});
test('port conflict fails without killing sentinel listener', async () => {
  const sentinel = net.createServer();
  await new Promise(resolve => sentinel.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(freePorts([sentinel.address().port]), /unavailable/);
    assert.equal(sentinel.listening, true);
  } finally { await new Promise(resolve => sentinel.close(resolve)); }
});
test('owned child exit code preserved and unrelated sentinel process survives', async () => {
  const env = environment(undefined, 'test');
  const processes = new Processes(env);
  const sentinel = new Processes(env);
  await assert.rejects(processes.run(process.execPath, ['-e', 'process.exit(7)'], root), error => error.exitCode === 7);
  // owned-node is deliberately held with browser fixtures. Use the existing closed,
  // no-business native receiver; start it after the exit probe, inside its real deadline.
  const alive = await sentinel.start(process.execPath, [path.join(root, 'scripts', 'qa.mjs'), '--native-control-dummy', 'normal'], root, undefined, { controlled: true });
  try {
    const cleanup = await processes.cleanup();
    assert.equal(cleanup.verified, true);
    await assert.rejects(processes.run(process.execPath, ['-e', 'process.exit(0)'], root), /no new child/);
    assert.equal(alive.child.exitCode, null);
  } finally {
    await sentinel.cooperativeStop(alive.capability); await alive.done;
    const sentinelCleanup = await sentinel.cleanup();
    assert.equal(sentinelCleanup.verified, true);
    assert.ok(sentinelCleanup.resources.length > 0);
    assert.ok(sentinelCleanup.resources.every(resource => resource.disposed));
  }
});
test('frontend readiness is attributed to the captured real child only', async () => {
  const processes = new Processes(environment(undefined, 'frontend-source-test'));
  const source = "console.log('CRM_QA_FRONTEND port=4200'); console.log('CRM_QA_FRONTEND_SOURCE run=frontend-source-test pid=1 port=4200')";
  await processes.run(process.execPath, ['-e', source], root);
  const cleanup = await processes.cleanup();
  assert.equal(cleanup.verified, true);
  const pid = processes.history[0].pid;
  assert.deepEqual(processes.identities.filter(value => value.startsWith('CRM_QA_FRONTEND_SOURCE')),
    [`CRM_QA_FRONTEND_SOURCE run=frontend-source-test pid=${pid} port=4200`]);
});
test('privacy gate rejects fixture credentials and admits summaries', async () => {
  await mkdir(await owned(path.join(root, 'reports')), { recursive: true });
  const dir = await mkdtemp(path.join(root, 'reports', 'qa-unit-'));
  try {
    await writeFile(path.join(dir, 'summary.json'), '{"tests":10,"skipped":0}');
    assert.equal((await privacyGate(dir)).verified, true);
    await writeFile(path.join(dir, 'summary.json'), '{"password":"synthetic-password-123"}');
    await assert.rejects(privacyGate(dir), /Privacy gate rejected/);
  } finally { await rm(await owned(dir), { recursive: true }); }
});
test('source inventory excludes private/generated files and includes new public tooling', async () => {
  const snapshot = await sourceSnapshot();
  assert.equal(snapshot.files.some(item => /(?:\.idea|\.opencode|node_modules|target|reports)/.test(item.file)
    || /\/\.env/.test(item.file) && item.file !== 'backend/.env.example'), false);
  assert.equal(snapshot.files.some(item => item.file === 'backend/.env.example'), true); // Exact tracked public product contract.
  assert.equal(snapshot.files.some(item => item.file === 'scripts/qa.mjs'), true);
  assert.equal(snapshot.files.some(item => item.file === 'backend/.mvn/wrapper/maven-wrapper.properties'), true);
});
