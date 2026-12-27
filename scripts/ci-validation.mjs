import path from 'node:path';
import { mkdir, writeFile, appendFile, readdir, lstat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { root, owned, sourceSnapshot, validateEvidence, wrapper, mavenArgs } from './qa-runtime.mjs';
import { requireRunnerPhase, BROWSER_FIXTURES_PAUSED } from './qa-process-ownership.mjs';
import { readReceiptOutcome } from './secret-audit-core.mjs';
import { capture, childEnvironment, tapProgress } from './ci-process.mjs';
import { prepare, prepareScanner } from './ci-prepare.mjs';
import { legacyManifest, testCounters, frontendOutcome, browserFixtureCleanup, browserOutcome, nativeOutcome, coverage as coverageSchema } from './ci-receipts.mjs';
import { layers, linuxOnly, platform, digest, keys, requireThat, integer, sha,
  readPrivate, readBytes, binding, validateSummary, assertExportDirectory } from './ci-contract.mjs';

const directory = () => path.join(root, 'reports', 'ci055', platform());
const qaCommands = { 'backend-default': 'backend', 'mysql-it': 'mysql-it', 'frontend-unit': 'frontend',
  'e2e-mock': 'e2e-mock', 'e2e-h2': 'e2e-h2', 'privacy-backend': 'privacy-backend',
  'business-api': 'business-api', 'business-browser': 'business-browser' };
const testLayers = new Set(['node-controls', ...Object.keys(qaCommands)]);
export function nodeControlArguments(files, timeout = 600000) {
  requireThat(Array.isArray(files) && files.length > 0 && files.every(file => typeof file === 'string'));
  requireThat(Number.isSafeInteger(timeout) && timeout > 0);
  return ['--test', '--test-concurrency=1', `--test-timeout=${timeout}`, '--test-reporter=tap', ...files];
}
async function currentSource() {
  const snapshot = await sourceSnapshot();
  requireThat(/^[a-f0-9]{40}$/.test(snapshot.head) && typeof snapshot.dirty === 'boolean'
    && snapshot.inventory === 'public-git-files-including-uncommitted');
  // Executed on EVERY read: start, post-run and verify, not only a hash of ambient Actions values.
  if (binding() !== null) requireThat(snapshot.head === process.env.GITHUB_SHA && snapshot.dirty === false);
  // Preserve the producer's existing snapshot contract; add CI/config surfaces it does not inventory.
  const configuration = ['.github/workflows/validation.yml', 'config/checkstyle/ci.xml',
    'config/secret-audit/pin.json', 'config/secret-audit/strict.toml', 'config/secret-audit/stdin.toml',
    'config/secret-audit/LICENSE', '.gitattributes'];
  const files = [];
  for (const file of configuration) files.push({ file, sha256: digest(await readBytes(file)) });
  return { snapshot, sha256: digest(JSON.stringify([snapshot.sha256, snapshot.head, snapshot.dirty, files])) };
}
function row(layer) {
  const required = !(process.platform === 'win32' && linuxOnly.has(layer));
  return { layer, required, status: required ? 'BLOCKED' : 'NOT_APPLICABLE',
    reason: required ? 'PREREQUISITE' : 'PLATFORM_SCOPE', exitCode: null,
    tests: 0, failed: 0, skipped: 0, violations: null, coverage: [], identitySha256: [] };
}
async function present(file) { try { await lstat(await owned(file)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } }
async function legacyReport(layer, result, window, previous, source) {
  const matches = [...result.stdout.matchAll(/evidencia privada: reports\/test-runs\/([0-9]{17}-[a-f0-9-]{36})(?:\r?\n|$)/g)];
  requireThat(matches.length === 1); const run = matches[0][1]; requireThat(!previous.has(run));
  const base = `reports/test-runs/${run}`, manifest = await readPrivate(`${base}/manifest.json`, window);
  legacyManifest(manifest); validateEvidence(manifest); // Hygiene is additive, not the object schema.
  requireThat(manifest.schema === 1 && manifest.runId === run && manifest.command === qaCommands[layer]
    && manifest.os === process.platform && manifest.arch === 'x64' && manifest.source?.sha256 === source
    && manifest.exitCode === result.code);
  const cleanup = manifest.cleanup?.verified === true && !manifest.error?.cleanupFailure && (!linuxOnly.has(layer) || manifest.dockerCleanup?.verified === true);
  requireThat(typeof manifest.result === 'string');
  const reportLayer = manifest.layers?.[layer === 'frontend-unit' ? 'frontend' : layer];
  requireThat(reportLayer && typeof reportLayer.result === 'string');
  const passed = result.code === 0 && manifest.result === 'PASS' && reportLayer.result === 'PASS'
    && cleanup && manifest.privacy?.verified === true;
  const observation = { tests: 0, failed: 0, skipped: 0, coverage: [], identitySha256: [], passed, cleanup };
  // Failed producers may have no admitted test report. Exit remains failed, never manufacture counts/PASS.
  if (layer === 'backend-default' || layer === 'mysql-it') {
    const file = `${base}/${layer}/tests.json`;
    if (await present(path.join(root, file))) {
      const report = await readPrivate(file, window); validateEvidence(report);
      keys(report, ['layer', 'tests', 'failures', 'errors', 'skipped', 'valid', 'cases']);
      requireThat(report.layer === layer && typeof report.valid === 'boolean'); Object.assign(observation, testCounters(report));
      if (passed) requireThat(report.valid && reportLayer.tests === report.tests && reportLayer.originalExitCode === 0
        && manifest.originalExitCode === 0 && manifest.reportFailures.length === 0);
      if (!report.valid) observation.passed = false;
    } else requireThat(!passed);
    if (layer === 'backend-default' && passed) {
      const coverage = await readPrivate(`${base}/backend-default/coverage.json`, window); coverageSchema(coverage); validateEvidence(coverage);
      requireThat(JSON.stringify(coverage.counters) === JSON.stringify(reportLayer.coverage));
      keys(coverage, ['scope', 'counters', 'minimum']); keys(coverage.counters, ['INSTRUCTION', 'LINE', 'BRANCH']);
      requireThat(coverage.scope === 'default-only-not-IT' && coverage.minimum === .81);
      observation.coverage = ['INSTRUCTION', 'LINE', 'BRANCH'].map(type => {
        const c = coverage.counters[type]; keys(c, ['missed', 'covered', 'ratio']);
        requireThat(integer(c.missed) && integer(c.covered) && c.missed + c.covered > 0
          && c.ratio === c.covered / (c.missed + c.covered));
        return Math.floor(c.ratio * 10000);
      });
    }
  } else if (layer === 'frontend-unit') {
    if (passed) {
      const report = await readPrivate(`${base}/frontend/tests.json`, window); validateEvidence(report);
      const coverage = await readPrivate(`${base}/frontend/coverage.json`, window); validateEvidence(coverage);
      const lock = digest(await readBytes('frontend/package-lock.json'));
      Object.assign(observation, frontendOutcome(manifest, report, coverage, run, lock));
    }
  } else if (layer === 'e2e-mock' || layer === 'e2e-h2') {
    const fixture = await readPrivate(`${base}/${layer}/cleanup.json`, window); validateEvidence(fixture);
    const runtime = await readPrivate(`${base}/${layer}/runtime.json`, window); validateEvidence(runtime);
    requireThat(!await present(path.join(root, base, 'transient-browser')));
    if (!passed) browserFixtureCleanup(fixture, layer, runtime, run);
    if (passed) {
      const report = await readPrivate(`${base}/${layer}/tests.json`, window); validateEvidence(report);
      const sourcePath = layer === 'e2e-h2' ? 'frontend/e2e-rate-limit/rate-limit.spec.ts' : 'frontend/e2e/application.spec.ts';
      const testSource = new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(sourcePath));
      const lock = digest(await readBytes('frontend/package-lock.json'));
      Object.assign(observation, browserOutcome(manifest, report, fixture, runtime, testSource, layer, run, lock));
    }
  } else if (layer === 'privacy-backend') {
    if (passed) {
      requireThat(reportLayer.tests === 10 && Array.isArray(reportLayer.cases) && reportLayer.cases.length === 10);
      observation.tests = 10;
      observation.identitySha256 = reportLayer.cases.map(c => { keys(c, ['identity', 'status']);
        requireThat(/^REAL-R(?:0[1-9]|10)$/.test(c.identity) && c.status === 'PASS'); return digest(c.identity); });
      requireThat(new Set(reportLayer.cases.map(c => c.identity)).size === 10 && reportLayer.source.sha256 === source
        && reportLayer.privacy.verified && manifest.reportFailures.length === 0 && manifest.originalExitCode === 0);
    }
  } else {
    // Unrecognized receipt variants never become PASS.
    requireThat(!passed);
  }
  if (passed) requireThat(observation.tests > 0 && observation.failed === 0 && observation.skipped === 0);
  return observation;
}
async function businessReport(layer, result, window, previous, source) {
  const kind = layer === 'business-api' ? 'crm054-api' : 'crm054-browser';
  const expression = new RegExp(`report=reports[\\\\/]${kind}[\\\\/](batch-[a-f0-9-]{36}\\.json)(?:\\r?\\n|$)`, 'g');
  const matches = [...result.stdout.matchAll(expression)]; requireThat(matches.length === 1);
  const file = matches[0][1]; requireThat(!previous.has(file));
  const aggregate = await readPrivate(`reports/${kind}/${file}`, window);
  const api = layer === 'business-api';
  keys(aggregate, api ? ['schema', 'scope', 'selection', 'reservationReleased', 'passed', 'tests', 'groups', 'controls']
    : ['schema', 'scope', 'reservationReleased', 'passed', 'cases', 'controls']);
  requireThat(aggregate.schema === 1 && typeof aggregate.passed === 'boolean' && aggregate.reservationReleased === true
    && aggregate.scope === (api ? 'API_MYSQL_CLOSED_GROUPS_NOT_BROWSER_OR_GLOBAL_ACCEPTANCE' : 'REAL_CHROMIUM_API_MYSQL_SMTP_NOT_MOCK_OR_H2'));
  if (api) requireThat(aggregate.selection === 'FULL');
  const groups = api ? aggregate.groups : aggregate.cases; requireThat(Array.isArray(groups) && groups.length > 0);
  keys(aggregate.controls, api ? ['run', 'stopRun', 'restartStopRun']
    : ['run', 'stopRun', 'restartStopRun', 'browserFailureRun', 'browserCancelRun']);
  requireThat(Object.values(aggregate.controls).every(run => /^[0-9]{17}-[a-f0-9-]{36}$/.test(run)));
  const identities = [], selectors = new Set(); let count = 0, failed = 0, cleanup = true, complete = true;
  const { summaryShape, businessNativeSelections } = await import('./qa-business-runtime.mjs');
  const { businessBrowserCases } = await import('./qa-business-browser-child.mjs');
  const expected = api ? Object.keys(businessNativeSelections).filter(s => s.startsWith('business-') && s.endsWith('api')) : businessBrowserCases;
  const referencedRuns = new Set();
  for (const group of groups) {
    keys(group, api ? ['selector', 'run', 'passed', 'sourceSha256'] : ['id', 'run', 'passed', 'sourceSha256']);
    const identity = api ? group.selector : group.id;
    requireThat(expected.includes(identity) && !selectors.has(identity) && /^[0-9]{17}-[a-f0-9-]{36}$/.test(group.run)
      && group.sourceSha256 === source && typeof group.passed === 'boolean' && !referencedRuns.has(group.run));
    selectors.add(identity); referencedRuns.add(group.run);
    const evidence = await readPrivate(`reports/${kind}/${group.run}/summary.json`, window);
    keys(evidence, ['schema', 'run', 'selector', 'passed', 'result', 'summary', 'exit', 'unknownOutput',
      'stderrBytes', 'timedOut', 'nativeFailure', 'cancelled', 'stable', 'source', 'compiled', 'scope',
      'expectedCancellation', 'nativeOriginalExitCode', 'races', 'negativeDatabaseObservations', 'captureFailures',
      'routes', 'browserCase', 'browser', 'dockerRoute', 'controls', 'admission', 'direct', 'cleanup',
      'dockerCleanup', 'privacy', 'elapsedMs', 'exitCode', 'originalExitCode', 'reportFailures', 'finishedAt']);
    const selector = api ? group.selector : 'business-browser-fixture';
    requireThat(evidence.run === group.run && evidence.source?.sha256 === source && evidence.selector === selector
      && summaryShape(evidence.summary, selector) && evidence.passed === group.passed);
    requireThat(api ? evidence.browserCase === null && evidence.browser === null
      : evidence.browserCase === group.id && evidence.browser?.summary?.caseId === group.id);
    const outcome = nativeOutcome(evidence, selector, businessNativeSelections[selector].ids);
    requireThat(evidence.controls && evidence.controls.run === aggregate.controls.run && evidence.controls.sourceSha256 === source
      && evidence.controls.passed && evidence.controls.stopRun === aggregate.controls.stopRun
      && evidence.controls.restartStopRun === aggregate.controls.restartStopRun);
    cleanup &&= outcome.closed;
    complete &&= outcome.passed && outcome.failed === 0 && outcome.missing === 0;
    failed += outcome.failed;
    count += evidence.summary.tests;
    identities.push(...Object.keys(evidence.summary.cases).map(id => digest(`${identity}#${id}`)));
  }
  const detailPassed = selectors.size === expected.length && groups.every(g => g.passed);
  requireThat(aggregate.passed === detailPassed);
  // Control receipts stay technical outcomes: STOP native exit130/summary.passed=false is expected.
  for (const [field, selector] of [['run', 'fixture-controls'], ['stopRun', 'fixture-stop-control'],
    ['restartStopRun', 'fixture-restart-stop-control']]) {
    const control = await readPrivate(`reports/crm054-controls/${aggregate.controls[field]}/summary.json`, window);
    requireThat(!referencedRuns.has(control.run) && control.run === aggregate.controls[field] && control.source.sha256 === source
      && summaryShape(control.summary, selector)); referencedRuns.add(control.run);
    const outcome = nativeOutcome(control, selector, businessNativeSelections[selector].ids,
      { technicalCancellation: businessNativeSelections[selector].cancellation });
    requireThat(outcome.passed && outcome.closed);
  }
  if (!api) for (const [field, selector, mode] of [
    ['browserFailureRun', 'business-browser-failure-control', 'FAILURE'],
    ['browserCancelRun', 'business-browser-cancel-control', 'CANCEL'],
  ]) {
    const control = await readPrivate(`reports/crm054-browser/${aggregate.controls[field]}/summary.json`, window);
    requireThat(control.run === aggregate.controls[field] && !referencedRuns.has(control.run) && control.source.sha256 === source
      && control.browserCase === 'B3' && summaryShape(control.summary, selector)); referencedRuns.add(control.run);
    const outcome = nativeOutcome(control, selector, businessNativeSelections[selector].ids, { technicalBrowser: mode });
    requireThat(outcome.passed && outcome.closed);
  }
  if (api) requireThat(integer(aggregate.tests) && aggregate.tests === count);
  return { tests: count, failed, skipped: 0, coverage: [], identitySha256: identities,
    cleanup, passed: result.code === 0 && aggregate.passed && complete && cleanup && selectors.size === expected.length };
}
async function existingNames(relative) {
  try { return new Set(await readdir(await owned(path.join(root, relative)))); }
  catch (e) { if (e.code === 'ENOENT') return new Set(); throw e; }
}
async function executeLayer(layer, env, javaHome, source) {
  const out = row(layer); if (!out.required) return { row: out, exportable: true, cleanup: true };
  const command = qaCommands[layer];
  if (command && !command.startsWith('business-')) {
    try { requireRunnerPhase(command); } catch { out.reason = 'SOURCE_HOLD'; return { row: out, exportable: true, cleanup: true }; }
  }
  if (layer === 'business-browser' && BROWSER_FIXTURES_PAUSED) {
    out.reason = 'SOURCE_HOLD'; return { row: out, exportable: true, cleanup: true };
  }
  let exe = process.execPath, args, cwd = root;
  const business = command?.startsWith('business-');
  const namespace = business ? `reports/${layer === 'business-api' ? 'crm054-api' : 'crm054-browser'}`
    : layer === 'secret-scan' ? 'reports/secret-audit' : 'reports/test-runs';
  const previous = await existingNames(namespace);
  if (command) args = [path.join(root, 'scripts/qa.mjs'), command, '--java-home', javaHome];
  else if (layer === 'backend-lint') {
    exe = wrapper().executable; args = mavenArgs(['validate', '-Pci-lint', '-Dmaven.test.skip=true', '-DskipTests']); cwd = path.join(root, 'backend');
  } else if (layer === 'node-controls') {
    const names = (await readdir(path.join(root, 'scripts'))).filter(n => /^[A-Za-z0-9-]+\.test\.mjs$/.test(n)).sort(); requireThat(names.length > 0);
    args = nodeControlArguments(names.map(n => path.join(root, 'scripts', n)));
  } else if (layer === 'secret-scan') args = [path.join(root, 'scripts/secret-audit.mjs'), 'worktree'];
  else {
    cwd = path.join(root, 'frontend');
    args = layer === 'frontend-typecheck' ? [path.join(cwd, 'node_modules/typescript/bin/tsc'), '--project', 'tsconfig.app.json', '--noEmit']
      : layer === 'frontend-format' ? [path.join(cwd, 'node_modules/prettier/bin/prettier.cjs'), '--check', 'src']
      : [path.join(cwd, 'node_modules/@angular/cli/bin/ng.js'), 'build'];
  }
  const progress = layer === 'node-controls' ? tapProgress(n => console.log(`CI055 node-controls progress=${n} unverified=true`)) : undefined;
  const start = Date.now(), result = await capture(exe, args, env, cwd, progress), end = Date.now();
  out.exitCode = integer(result.code) ? result.code : null;
  if (!result.verified) return { row: { ...out, status: 'INCOMPLETE', reason: 'CAPTURE_REJECTED' }, exportable: false, cleanup: !testLayers.has(layer) };
  out.status = result.code === 0 ? 'PASSED' : 'FAILED'; out.reason = result.code === 0 ? 'NONE' : 'PRODUCER_FAILED';
  try {
    let observed, cleanup = true;
    if (layer === 'backend-lint') {
      const counts = [...(result.stdout + '\n' + result.stderr).matchAll(/(?:You have (\d+) Checkstyle violations?|There (?:are|is) (\d+) errors? reported by Checkstyle)\b/g)];
      requireThat(counts.length === 1); out.violations = Number(counts[0][1] ?? counts[0][2]); requireThat(integer(out.violations));
      requireThat(result.code !== 0 || out.violations === 0);
      if (out.violations > 0) { out.status = 'FAILED'; out.reason = 'PRODUCER_FAILED'; }
    } else if (business) observed = await businessReport(layer, result, { start, end }, previous, source);
    else if (command) observed = await legacyReport(layer, result, { start, end }, previous, source);
    else if (layer === 'node-controls') {
      const count = key => { const m = [...result.stdout.matchAll(new RegExp(`^# ${key} (\\d+)$`, 'gm'))]; requireThat(m.length === 1); return Number(m[0][1]); };
      out.tests = count('tests'); out.failed = count('fail') + count('cancelled'); out.skipped = count('skipped') + count('todo');
      requireThat(out.tests > 0 && integer(out.tests) && count('pass') + out.failed + out.skipped === out.tests);
      if (out.failed || out.skipped) { out.status = 'FAILED'; out.reason = 'PRODUCER_FAILED'; }
    } else if (layer === 'secret-scan') {
      const m = [...result.stderr.matchAll(/^SECRET_AUDIT run=(crm052-[a-f0-9-]{36}) result=[A-Z_]+ findings=\d+ issues=\d+ exit=\d+$/gm)];
      requireThat(m.length === 1 && !previous.has(m[0][1]));
      const receipt = await readReceiptOutcome(m[0][1], 'worktree', 'real');
      requireThat(receipt.provenance === 'REAL_LOCAL_RUN' && receipt.exit === result.code);
      out.failed = receipt.unresolved; requireThat(integer(out.failed));
      if (receipt.exit || receipt.issueCount) { out.status = 'FAILED'; out.reason = 'PRODUCER_FAILED'; }
    }
    if (observed) {
      for (const key of ['tests', 'failed', 'skipped', 'coverage', 'identitySha256']) out[key] = observed[key];
      cleanup = observed.cleanup;
      if (!observed.passed) { out.status = result.code ? 'FAILED' : 'INCOMPLETE'; out.reason = 'PRODUCER_FAILED'; }
    }
    return { row: out, exportable: true, cleanup };
  } catch {
    return { row: { ...out, status: 'INCOMPLETE', reason: 'REPORT_REJECTED' }, exportable: false, cleanup: !testLayers.has(layer) };
  }
}

// Local, prepared workspace only. Never produce an export for the full matrix.
const browserChecks = Object.freeze(['e2e-mock', 'e2e-h2', 'secret-scan']);
export function browserAuditPassed(checks) {
  return checks.length === browserChecks.length && browserChecks.every((layer, index) => {
    const { row: result, cleanup, exportable } = checks[index];
    const expected = layer === 'e2e-mock' ? 9 : layer === 'e2e-h2' ? 2 : 0;
    return cleanup === true && exportable === true && result.layer === layer && result.required === true
      && result.status === 'PASSED' && result.reason === 'NONE' && result.exitCode === 0
      && result.tests === expected && result.failed === 0 && result.skipped === 0
      && result.identitySha256.length === expected && new Set(result.identitySha256).size === expected
      && result.identitySha256.every(sha);
  });
}
export async function scanner() {
  const javaHome = process.env.JAVA_HOME;
  requireThat(binding() === null && typeof javaHome === 'string' && path.isAbsolute(javaHome));
  platform();
  await prepareScanner(await childEnvironment(javaHome, randomUUID()));
  return 0;
}
export async function browserAudit() {
  const javaHome = process.env.JAVA_HOME;
  requireThat(binding() === null && typeof javaHome === 'string' && path.isAbsolute(javaHome));
  const os = platform(), before = await currentSource(), checks = [];
  const env = await childEnvironment(javaHome, randomUUID());
  for (const layer of browserChecks) {
    const check = await executeLayer(layer, env, javaHome, before.snapshot.sha256);
    checks.push(check);
    console.log(`CI055 scope=browser-audit platform=${os} layer=${layer} status=${check.row.status} reason=${check.row.reason} tests=${check.row.tests} ${layer === 'secret-scan' ? 'unresolved' : 'failed'}=${check.row.failed} cleanup=${check.cleanup}`);
    requireThat((await currentSource()).sha256 === before.sha256);
    if (!check.cleanup) break;
  }
  return browserAuditPassed(checks) ? 0 : 1;
}
export async function run() {
  platform(); const javaHome = process.env.JAVA_HOME; requireThat(typeof javaHome === 'string' && path.isAbsolute(javaHome));
  const base = await owned(directory()); requireThat(!await present(base));
  await mkdir(base, { recursive: true, mode: 0o700 });
  const run = randomUUID(), expectedBinding = binding(), before = await currentSource(); requireThat(sha(before.sha256));
  if (expectedBinding !== null) requireThat(before.snapshot.head === process.env.GITHUB_SHA && before.snapshot.dirty === false);
  const origin = { schema: 1, runSha256: digest(run), sourceSha256: before.sha256, bindingSha256: expectedBinding };
  await writeFile(await owned(path.join(base, 'origin.json')), JSON.stringify(origin) + '\n', { flag: 'wx', mode: 0o600 });
  const env = await childEnvironment(javaHome, run); let setup = { maven: false, frontend: false, scanner: false, mysql: false, captureVerified: false };
  try { setup = await prepare(javaHome, env); } catch { console.error('CI055 code=PREREQUISITE'); }
  const report = { schema: 1, platform: platform(), sourceSha256: before.sha256, runSha256: digest(run),
    bindingSha256: expectedBinding, status: 'FAILED', layers: [] };
  let exportable = setup.captureVerified, lifecycle = true;
  for (const layer of layers) {
    const required = row(layer).required;
    const prerequisite = layer === 'node-controls' ? setup.scanner && setup.frontend
      : layer === 'secret-scan' ? setup.scanner
      : layer.startsWith('frontend-') || layer === 'e2e-mock' ? setup.frontend
      : setup.maven && (!['e2e-h2', 'business-browser'].includes(layer) || setup.frontend)
        && (!linuxOnly.has(layer) || !required || setup.mysql);
    if (!prerequisite || !lifecycle && testLayers.has(layer)) { report.layers.push(row(layer)); continue; }
    const value = await executeLayer(layer, env, javaHome, before.snapshot.sha256);
    report.layers.push(value.row); exportable &&= value.exportable;
    if (required && testLayers.has(layer)) lifecycle &&= value.cleanup;
    console.log(`CI055 layer=${layer} status=${value.row.status} tests=${value.row.tests} skipped=${value.row.skipped} violations=${value.row.violations ?? 'UNAVAILABLE'}`);
  }
  requireThat((await currentSource()).sha256 === before.sha256);
  report.status = report.layers.every(r => !r.required || r.status === 'PASSED') ? 'PASSED' : 'FAILED';
  validateSummary(report, expectedBinding);
  // No partially parsed/unknown/truncated source can publish even a failure artifact.
  if (exportable) {
    const output = await owned(path.join(base, 'export')); await mkdir(output, { mode: 0o700 });
    await writeFile(await owned(path.join(output, 'summary.json')), JSON.stringify(report) + '\n', { flag: 'wx', mode: 0o600 });
  } else console.error('CI055 code=EXPORT_BLOCKED');
  console.log(`CI055 status=${report.status} exportable=${exportable}`);
  return report.status === 'PASSED' && exportable ? 0 : 1;
}
export async function verify() {
  const output = await owned(path.join(directory(), 'export')); await assertExportDirectory(output);
  const report = await readPrivate(path.relative(root, path.join(output, 'summary.json')));
  const origin = await readPrivate(path.relative(root, path.join(directory(), 'origin.json')));
  keys(origin, ['schema', 'runSha256', 'sourceSha256', 'bindingSha256']);
  requireThat(origin.schema === 1 && origin.runSha256 === report.runSha256
    && origin.sourceSha256 === report.sourceSha256 && origin.bindingSha256 === report.bindingSha256);
  validateSummary(report, binding()); requireThat(report.sourceSha256 === (await currentSource()).sha256);
  // GH output file is infrastructure, not a product child input; only a fixed boolean is written.
  if (process.env.GITHUB_OUTPUT) {
    requireThat(path.isAbsolute(process.env.GITHUB_OUTPUT));
    const metadata = await lstat(process.env.GITHUB_OUTPUT); requireThat(metadata.isFile() && !metadata.isSymbolicLink());
    await appendFile(process.env.GITHUB_OUTPUT, 'verified=true\n');
  }
  console.log('CI055 code=SUMMARY_SCHEMA_VERIFIED_NOT_GLOBAL_PRIVACY_PASS'); return 0;
}
