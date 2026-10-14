import { readFile, writeFile, mkdir, readdir, lstat, realpath, copyFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import assert from 'node:assert/strict';

// Fixed local selector and fixed control probes. No legacy runner flags or arbitrary command selectors.
const requestedMode = process.argv[2] ?? 'suite';
const selection = requestedMode === 'residual' ? 'residual' : 'all';
const mode = requestedMode === 'residual' ? 'suite' : requestedMode;
if (process.argv.length > 3 || process.platform !== 'win32' || !['suite', 'readiness', 'migrate', 'context', 'early-fail', 'timeout-readiness', 'inventory-fail'].includes(mode))
  throw Error('Fixed local Windows suite/control modes only');
const root = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const run = `crm051-migrations-${randomUUID()}`, dir = path.join(root, 'reports/schema-migrations', run);
await mkdir(dir, { recursive: true });
const backend = path.join(dir, 'backend'), nonce = randomUUID();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = { run, mode, createdAt: new Date().toISOString(), selector: 'com.Guimero.GestionTotal.Migrations.SchemaMigrationIT',
  result: 'INCOMPLETE', commands: [], inventoryErrors: [] };
evidence.selection = selection;
const totalBegan = Date.now();
evidence.budgets = { preparationCommandMs: 180000, suiteWorkerMs: 600000, probeWorkerMs: 180000, closureAckMs: 45000,
  logReadinessMs: 120000, totalMeasuredLimitMs: mode === 'suite' ? 780000 : 420000 };
async function atomic(name, value) {
  const temporary = path.join(dir, name + '.tmp');
  await writeFile(temporary, JSON.stringify(value, null, 2)); await rename(temporary, path.join(dir, name));
}
async function receipt() { await atomic('evidence.json', evidence); }
await receipt(); // Durable incomplete receipt exists even if source/dependency/cleanup inventory later fails.
async function inventory(base) {
  const files = ['backend/pom.xml', 'backend/mvnw.cmd', 'backend/mvnw', 'scripts/schema-migrations.mjs', 'README.md', 'docs/local-schema-migrations.md'];
  async function walk(relative) {
    for (const entry of await readdir(path.join(base, relative), { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw Error(`Source link: ${relative}/${entry.name}`);
      const file = path.join(relative, entry.name);
      if (entry.isDirectory()) await walk(file); else if (entry.isFile()) files.push(file);
    }
  }
  await walk('backend/src'); await walk('backend/.mvn');
  return Promise.all(files.sort().map(async file => {
    assert.equal((await lstat(path.join(base, file))).isSymbolicLink(), false);
    assert.equal(await realpath(path.join(base, file)), path.resolve(base, file));
    return { file: file.replaceAll('\\', '/'), sha256: digest(await readFile(path.join(base, file))) };
  }));
}
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(SystemRoot|WINDIR|COMSPEC|PATH|PATHEXT|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/i.test(key)));
env.JAVA_HOME = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.12.8-hotspot';
const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH');
const inheritedPath = env[pathKey]; delete env[pathKey]; env.PATH = `${env.JAVA_HOME}\\bin;${inheritedPath}`;
Object.assign(env, { TEMP: dir, TMP: dir, DOCKER_HOST: 'npipe:////./pipe/dockerDesktopLinuxEngine', TESTCONTAINERS_RYUK_DISABLED: 'false',
  CRM051_RUN: run, CRM_QA_RUN_ID: run, CRM051_CONTROL_NONCE: nonce, CRM051_OWNER_PID: String(process.pid), MAVEN_USER_HOME: path.join(os.homedir(), '.m2') });
const execute = (exe, args, cwd = root, timeout = 60000) => {
  const began = Date.now(), started = new Date().toISOString();
  const p = spawnSync(exe, args, { env, cwd, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true, windowsVerbatimArguments: /cmd\.exe$/i.test(exe) });
  const record = { exe, args, cwd, started, ended: new Date().toISOString(), elapsedMs: Date.now() - began, exit: p.status,
    signal: p.signal, error: p.error?.message, stdout: p.stdout ?? '', stderr: p.stderr ?? '' };
  evidence.commands.push(record); return record;
};
let child, stopReason, output = '', childExited = false;
async function stop(reason) {
  if (stopReason) return;
  stopReason = reason; console.error(`EXPECTED_CONTROL_REQUEST reason=${reason} run=${run}`);
  await atomic('stop.json', { run, nonce, reason });
}
process.on('SIGINT', () => { stop('user-cancel').catch(error => { evidence.inventoryErrors.push(error.message); }); });
process.on('SIGTERM', () => { stop('user-cancel').catch(error => { evidence.inventoryErrors.push(error.message); }); });
async function directJava(jars) {
  const actualMode = mode === 'timeout-readiness' ? 'readiness' : mode;
  const args = [`-Duser.home=${dir}`, `-Djava.io.tmpdir=${dir}`, `-Dcrm051.reportDir=${dir}`, `-Dcrm051.controlMode=${actualMode}`,
    `-Dcrm051.selection=${selection}`,
    '-Dspring.dotenv.enabled=false', '-Dspring.devtools.restart.enabled=false', '-Dapi.version=1.44', '-cp',
    [path.join(backend, 'target/test-classes'), path.join(backend, 'target/classes'), ...jars.filter(jar => !jar.includes('spring-dotenv'))].join(path.delimiter),
    'com.Guimero.GestionTotal.Migrations.MigrationTestMain'];
  const began = Date.now(), record = { exe: path.join(env.JAVA_HOME, 'bin/java.exe'), args, cwd: backend, started: new Date().toISOString(), direct: true };
  evidence.commands.push(record);
  child = spawn(record.exe, args, { env, cwd: backend, windowsHide: true }); record.pid = child.pid; await receipt();
  child.stdout.on('data', bytes => { output += bytes.toString(); }); child.stderr.on('data', bytes => { output += bytes.toString(); });
  let requestedAt;
  const monitor = setInterval(async () => {
    try {
      if (!stopReason && !['suite', 'early-fail', 'inventory-fail'].includes(mode)) {
        const wanted = actualMode.toUpperCase();
        if (output.includes(`CRM051_CONTROL_PHASE phase=${wanted}`)) {
          if (mode === 'timeout-readiness') { requestedAt ??= Date.now(); if (Date.now() - requestedAt >= 1000) await stop('induced-timeout'); }
          else await stop('induced-cancel');
        }
      }
      if (!stopReason && Date.now() - began > (mode === 'suite' ? 600000 : 180000)) await stop('budget-timeout');
      if (!stopReason && Date.now() - totalBegan > evidence.budgets.totalMeasuredLimitMs - 60000) await stop('total-budget-timeout');
      if (stopReason) {
        requestedAt ??= Date.now();
        if (Date.now() - requestedAt > 45000 && !childExited) {
          evidence.inventoryErrors.push('Direct JVM did not acknowledge closure within 45s; forced termination is NOT cleanup proof');
          child.kill(); // Only THIS directly spawned JVM handle, no PID/tree search or unrelated kill.
        }
      }
    } catch (error) { evidence.inventoryErrors.push(error.message); await stop('control-inventory-error').catch(() => {}); }
  }, 100);
  try {
    await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (exit, signal) => { childExited = true; record.exit = exit; record.signal = signal; resolve(); });
    });
  } finally { clearInterval(monitor); record.ended = new Date().toISOString(); record.elapsedMs = Date.now() - began; await writeFile(path.join(dir, 'runtime.log'), output); }
  const bound = JSON.parse(await readFile(path.join(dir, 'process-bound.json')));
  assert.equal(bound.pid, child.pid); assert.equal(bound.parent, process.pid); assert.equal(bound.run, run); assert.equal(bound.nonce, nonce);
  evidence.closure = JSON.parse(await readFile(path.join(dir, 'closure.json')));
  assert.equal(evidence.closure.pid, child.pid); assert.equal(evidence.closure.run, run);
  assert.equal(evidence.closure.quiescent, true);
  const consoleHosts = evidence.closure.descendantInventory;
  assert.ok(consoleHosts.every(p => p.parent === child.pid && p.executable.toLowerCase() === path.join(env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows', 'System32/conhost.exe').toLowerCase()
    && Date.parse(p.started) >= Date.parse(record.started) - 1000), 'Only the bound Windows console host may outlive the pre-exit JVM receipt');
  evidence.treeExitChecks = [];
  for (const process of consoleHosts) {
    const query = `$ErrorActionPreference='Stop'; $p=Get-CimInstance Win32_Process -Filter 'ProcessId=${process.pid}'; if ($null -ne $p) { [pscustomobject]@{pid=$p.ProcessId;started=$p.CreationDate.ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress }`;
    const check = execute('powershell.exe', ['-NoProfile', '-Command', query]);
    evidence.treeExitChecks.push(check); assert.equal(check.exit, 0);
    if (check.stdout.trim()) assert.ok(Math.abs(Date.parse(JSON.parse(check.stdout).started) - Date.parse(process.started)) > 10, 'Recorded console host is still alive after direct JVM exit');
  }
  assert.equal(record.exit, 0);
}
try {
  evidence.source = await inventory(root); evidence.sourceSha256 = digest(JSON.stringify(evidence.source)); await receipt();
  for (const { file } of evidence.source) { await mkdir(path.dirname(path.join(dir, file)), { recursive: true }); await copyFile(path.join(root, file), path.join(dir, file)); }
  assert.deepEqual(await inventory(dir), evidence.source);
  const daemon = execute('docker', ['info', '--format', '{{.ID}}']); assert.equal(daemon.exit, 0); env.CRM051_DAEMON = daemon.stdout.trim();
  const settings = path.join(dir, 'maven-settings.xml'), dependencyFile = path.join(dir, 'dependencies.txt');
  await writeFile(settings, '<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"/>');
  for (const goal of [`dependency:build-classpath "-Dmdep.outputFile=${dependencyFile}"`, `test-compile -Pschema-migrations "-Dcrm051.reportDir=${dir}"`]) {
    const command = `""${path.join(backend, 'mvnw.cmd')}" -s "${settings}" ${goal} "-Dmaven.repo.local=${path.join(root, 'reports/tool-cache/maven/repository')}""`;
    const result = execute(process.env.COMSPEC ?? 'cmd.exe', ['/d', '/s', '/c', command], backend, 180000);
    await writeFile(path.join(dir, goal.startsWith('dependency') ? 'dependencies.log' : 'compile.log'), result.stdout + result.stderr);
    if (result.exit !== 0) console.error(result.stdout + result.stderr);
    assert.equal(result.exit, 0, 'Preparation failed; no DB/test fork started'); await receipt();
  }
  const jars = (await readFile(dependencyFile, 'utf8')).trim().split(path.delimiter);
  evidence.jars = await Promise.all(jars.map(async file => {
    assert.equal((await lstat(file)).isSymbolicLink(), false); assert.ok((await realpath(file)).startsWith(path.join(root, 'reports/tool-cache/maven/repository') + path.sep));
    return { file, sha256: digest(await readFile(file)) };
  })); await receipt();
  await directJava(jars);
  if (mode === 'suite' && !stopReason) {
    assert.equal(evidence.closure.status, 'SUITE_PASSED');
    const xml = await readFile(path.join(dir, 'xml/TEST-com.Guimero.GestionTotal.Migrations.SchemaMigrationIT.xml'), 'utf8');
    const cases = [...xml.matchAll(/<testcase\s+[^>]*name="([^"]+)"[^>]*classname="([^"]+)"/g)].map(m => ({ name: m[1], classname: m[2] }));
    const expected = selection === 'residual' ? ['emptyBootProfileMigratesAndValidatesBeforeServingThenNoOp',
      'bracketJpaOverridesAreRejectedBeforeJdbcAndFinalMapIsValidate', 'nestedSqlResourcesAreRejectedBeforeInfoCallbacks',
      'boundJpaCatalogAndSchemaAreRejectedBeforeEntityManagerInitialization'] : ['guardsRejectUnknownDescriptorWithoutJdbc', 'emptyBootProfileMigratesAndValidatesBeforeServingThenNoOp', 'relatedFixtureSurvivesV2AndRepeat',
      'checksumAndUnknownHistoryFailWithoutChangingSchema', 'physicalDriftFailsClosedIncludingConstraints', 'unknownNonemptySchemaIsNotBaselined',
      'partialV2RestartAndExplicitRecoveryPreserveData', 'relationalAndUniqueConstraintsPreserveCurrentModel', 'h2DefaultCoexistsWithFlywayDisabledAndPoolCloses',
      'resolvedManifestIsCheckedBeforeFirstDdlOnEmptySchema', 'bracketJpaOverridesAreRejectedBeforeJdbcAndFinalMapIsValidate',
      'nestedSqlResourcesAreRejectedBeforeInfoCallbacks', 'boundJpaCatalogAndSchemaAreRejectedBeforeEntityManagerInitialization'];
    assert.deepEqual(cases.map(c => c.name).sort(), expected.sort()); assert.ok(cases.every(c => c.classname === evidence.selector));
    assert.ok(!/<failure[\s>]|<error[\s>]|<skipped[\s>]/.test(xml));
    evidence.tests = { cases, xmlSha256: digest(xml), count: cases.length, failures: 0, errors: 0, skips: 0 }; evidence.result = 'FOCAL_TESTS_PASSED';
  } else { assert.equal(evidence.closure.status, mode === 'early-fail' ? 'EARLY_FAILURE_CLOSED' : 'CANCELLED_CLOSED'); evidence.result = evidence.closure.status; }
} catch (error) { evidence.error = error.message; evidence.result = 'FAIL'; console.error(error.message); }
finally {
  for (const audit of ['resources', 'source', 'jars']) try {
    if (audit === 'resources') {
      if (!child) { evidence.resources = []; evidence.resourceEffectsStarted = false; continue; }
      evidence.resources = JSON.parse(await readFile(path.join(dir, 'resources.json'))).resources;
      assert.ok(evidence.resources.length > 0 && evidence.resources.every(r => r.complete && r.container && r.session && r.mounts.length > 0));
      assert.equal(childExited, true, 'No absence/cleanup proof while the direct JVM is alive');
      evidence.cleanup = [];
      for (const item of evidence.resources) {
        evidence.cleanup.push(execute('docker', ['ps', '-a', '--no-trunc', '--filter', `id=${item.container}`, '--format', '{{.ID}}']));
        for (const mount of item.mounts) if (mount.name) evidence.cleanup.push(execute('docker', ['volume', 'ls', '--filter', `name=${mount.name}`, '--format', '{{.Name}}']));
        evidence.cleanup.push(execute('docker', ['ps', '-a', '--no-trunc', '--filter', `label=org.testcontainers.sessionId=${item.session}`, '--format', '{{.ID}}']));
        evidence.cleanup.push(execute('docker', ['network', 'ls', '--no-trunc', '--filter', `label=org.testcontainers.sessionId=${item.session}`, '--format', '{{.ID}}']));
      }
      evidence.cleanupConfirmed = evidence.cleanup.every(c => c.exit === 0 && !c.error && !c.stdout.trim()); assert.equal(evidence.cleanupConfirmed, true);
    } else if (audit === 'source') {
      evidence.sourceAfter = await inventory(root); evidence.copyAfter = await inventory(dir);
      assert.deepEqual(evidence.sourceAfter, evidence.source); assert.deepEqual(evidence.copyAfter, evidence.source); evidence.sourceStable = true;
    } else { if (!evidence.jars && !child) continue; assert.ok(evidence.jars); for (const jar of evidence.jars) assert.equal(digest(await readFile(jar.file)), jar.sha256); evidence.jarsStable = true; }
  } catch (error) { evidence.inventoryErrors.push(`${audit}: ${error.message}`); }
  if (evidence.inventoryErrors.length) { evidence.result = 'INCOMPLETE'; console.error(evidence.inventoryErrors.join('\n')); }
  evidence.stopReason = stopReason;
  evidence.totalElapsedMs = Date.now() - totalBegan;
  if (evidence.totalElapsedMs > evidence.budgets.totalMeasuredLimitMs) { evidence.result = 'INCOMPLETE'; evidence.inventoryErrors.push('Total measured budget exceeded'); }
  try {
    await receipt();
    await atomic('summary.json', { run, mode, selection, result: evidence.result, sourceSha256: evidence.sourceSha256, sourceCount: evidence.source?.length,
      sourceStable: evidence.sourceStable, jarsStable: evidence.jarsStable, tests: evidence.tests, resources: evidence.resources,
      cleanupConfirmed: evidence.cleanupConfirmed, closure: evidence.closure, inventoryErrors: evidence.inventoryErrors,
      budgets: evidence.budgets, totalElapsedMs: evidence.totalElapsedMs,
      commands: evidence.commands.map(({ stdout, stderr, ...rest }) => rest), evidenceSha256: digest(await readFile(path.join(dir, 'evidence.json'))) });
  } catch (error) { console.error(`DURABLE_RECEIPT_WRITE_FAILED: ${error.message}`); evidence.result = 'INCOMPLETE'; }
}
for (const line of output.split(/\r?\n/).filter(line => /WARN|WARNING|ERROR|CRM051_CLOSURE/.test(line))) console.log(line);
console.log(`EVIDENCE run=${run} mode=${mode} result=${evidence.result} source=${evidence.sourceSha256} stable=${evidence.sourceStable} cleanup=${evidence.cleanupConfirmed}`);
process.exitCode = ['FOCAL_TESTS_PASSED', 'CANCELLED_CLOSED', 'EARLY_FAILURE_CLOSED'].includes(evidence.result) ? 0 : 1;
