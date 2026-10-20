// CRM-054 closed native path. API admission requires a fresh successful native-control run.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile, open, lstat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { DirectResources } from './qa-process-effects.mjs';
import { localEndpoint } from './qa-docker.mjs';
import { writeJavaArguments, probeJavaLauncher } from './qa-java-arguments.mjs';
import { releaseReservation, cancellationState, admitCancellation, finalizeRun } from './qa-finalizer.mjs';
import { runBusinessAdmission } from './qa-business-admission.mjs';
import { businessApiEntries } from './qa-business.mjs';
import { root, backend, owned, environment, command, wrapper, mavenArgs, sourceSnapshot, treeDigest, safeLine } from './qa-runtime.mjs';

function docker(args, env) {
  const result = spawnSync('docker', args, { env, encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error('BUSINESS_DOCKER_COMMAND_FAILED');
  return result.stdout.trim();
}
export const businessNativeSelections = Object.freeze({
  'fixture-controls': Object.freeze({ ids: Object.freeze(['BC01', 'BC02', 'BC03', 'BC05']), deadlineMs: 360000, cancellation: false }),
  'fixture-ready-control': Object.freeze({ ids: Object.freeze(['BC01']), deadlineMs: 90000, cancellation: false }),
  'fixture-stop-control': Object.freeze({ ids: Object.freeze(['BC04']), deadlineMs: 90000, cancellation: true }),
  'fixture-restart-stop-control': Object.freeze({ ids: Object.freeze(['BC06']), deadlineMs: 180000, cancellation: true }),
  'business-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(0, 3).map(entry => entry.id)), deadlineMs: 360000, cancellation: false }),
  'business-session-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(3, 7).map(entry => entry.id)), deadlineMs: 360000, cancellation: false }),
  'business-confirmation-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(7, 8).map(entry => entry.id)), deadlineMs: 90000, cancellation: false }),
  'business-contact-users-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(8, 10).map(entry => entry.id)), deadlineMs: 180000, cancellation: false }),
});
export function summaryShape(value, selector) {
  const fields = 'schema selector tests failed skipped complete resourcesClosed captureSafe cancelled stage expectedStatus observedStatus failureCode failureLine failureCategory failureType failureBean cases passed'.split(' ').sort().join();
  const ids = businessNativeSelections[selector]?.ids;
  return !!ids && value && Object.keys(value).sort().join() === fields && value.schema === 1 && value.selector === selector
    && ['tests', 'failed', 'skipped'].every(key => Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 64)
    && ['complete', 'resourcesClosed', 'captureSafe', 'cancelled', 'passed'].every(key => typeof value[key] === 'boolean')
    && ['ADMISSION', 'MYSQL_FACTORY', 'MYSQL_START', 'SQL_IDENTITY', 'SMTP', 'SPRING_INITIALIZER', 'SPRING_START', 'READY', 'HTTP', 'ASSERTION'].includes(value.stage)
    && ['expectedStatus', 'observedStatus'].every(key => value[key] === 0 || Number.isInteger(value[key]) && value[key] >= 100 && value[key] <= 599)
    && /^(NONE|UNCLASSIFIED|UNRESOLVED_PLACEHOLDER|MISSING_(?:DataSourceProperties|JpaProperties|EntityManagerFactory|JavaMailSender|Clock)|BUSINESS_ASSERTION_FAILED|LOGBACK_INSTALL_INCOMPLETE|BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE|BUSINESS_SPRING_ADMISSION_REJECTED|BUSINESS_BEAN_ADMISSION_REJECTED|CRM_SCHEMA_[A-Za-z0-9_.-]{1,120})$/.test(value.failureCode)
    && ['NONE', 'BeanCreationException', 'NoSuchBeanDefinitionException', 'UnsatisfiedDependencyException', 'BeanDefinitionOverrideException', 'ConfigurationPropertiesBindException', 'BindException', 'IllegalStateException', 'IllegalArgumentException', 'PersistenceException', 'AnnotationException', 'MappingException', 'SchemaManagementException', 'FlywayException', 'SQLException', 'ClassNotFoundException'].includes(value.failureType)
    && ['NONE', 'entityManagerFactory', 'flyway', 'flywayInitializer', 'dataSource', 'mailSender', 'jwtService', 'securityConfig', 'jwtDecoder', 'authService', 'emailVerificationService', 'migrationEnvironmentGate', 'checkedMysqlMigration'].includes(value.failureBean)
    && Number.isInteger(value.failureLine) && value.failureLine >= 0 && value.failureLine <= 10000
    && Number.isInteger(value.failureCategory) && value.failureCategory >= 0 && value.failureCategory <= 3
    && value.cases && Object.keys(value.cases).join() === ids.join() && Object.values(value.cases).every(status => ['PASS', 'FAIL', 'MISSING'].includes(status));
}
async function postExitDocker(env, run, sessions, resources, auxiliaries) {
  let forced = false;
  const remaining = () => [...new Set([...sessions].flatMap(session => [
    ...docker(['ps', '-aq', '--no-trunc', '--filter', `label=org.testcontainers.sessionId=${session}`], env).split(/\r?\n/),
    ...docker(['ps', '-aq', '--no-trunc', '--filter', `name=^/testcontainers-ryuk-${session}$`], env).split(/\r?\n/),
  ]).filter(Boolean))];
  const deadline = Date.now() + 15000;
  while (remaining().length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 250));
  for (const id of remaining()) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('BUSINESS_CLEANUP_ID_INVALID');
    const item = JSON.parse(docker(['inspect', id], env))[0];
    const auxiliarySession = auxiliaries.get(id);
    if (!sessions.has(item.Config.Labels['org.testcontainers.sessionId']) && !(auxiliarySession && sessions.has(auxiliarySession)
      && item.Name === `/testcontainers-ryuk-${auxiliarySession}` && item.Config.Labels['org.testcontainers.ryuk'] === 'true')) throw new Error('BUSINESS_CLEANUP_SESSION_CHANGED');
    // Native root has exited. Reclaim only resources attributed to its observed session, never prune.
    docker(['rm', '-fv', id], env); forced = true;
  }
  const volumes = [...new Set([...resources.values()].flatMap(value => value.volumes))];
  const allVolumes = docker(['volume', 'ls', '--format', '{{.Name}}'], env).split(/\r?\n/);
  const residue = volumes.filter(volume => allVolumes.includes(volume));
  const networks = [...sessions].flatMap(session => docker(['network', 'ls', '-q', '--filter', `label=org.testcontainers.sessionId=${session}`], env).split(/\r?\n/).filter(Boolean));
  return { verified: sessions.size > 0 && auxiliaries.size > 0 && remaining().length === 0 && residue.length === 0 && networks.length === 0 && !forced,
    forced, remainingVolumes: residue.length, remainingNetworks: networks.length, observedResources: resources.size, observedAuxiliaries: auxiliaries.size };
}
async function withReservation(action) {
  const file = await owned(path.join(root, 'reports', 'qa-reservation.lock'));
  const handle = await open(file, 'wx');
  const identity = await handle.stat();
  let released = false;
  const release = async () => { released = true; await releaseReservation(handle, file, identity); };
  try {
    await handle.writeFile(JSON.stringify({ runId: `business-${randomUUID()}`, pid: process.pid }));
    return await action(release);
  } finally { if (!released) await release(); }
}
export async function runBusinessControls(javaHome, selector = 'fixture-controls') {
  if (!Object.hasOwn(businessNativeSelections, selector) || !selector.startsWith('fixture-')) throw new Error('BUSINESS_CONTROL_SELECTOR_REJECTED');
  return withReservation(release => runSelection(javaHome, selector, null, release));
}
export async function runBusinessApi(javaHome) {
  return withReservation(async release => {
    const controls = await runSelection(javaHome, 'fixture-controls');
    if (!controls.passed) throw new Error('BUSINESS_NATIVE_CONTROLS_FAILED');
    const stop = await runSelection(javaHome, 'fixture-stop-control', controls);
    if (!stop.passed) throw new Error('BUSINESS_BOUND_STOP_NOT_VERIFIED');
    controls.stopRun = stop.run;
    const restartStop = await runSelection(javaHome, 'fixture-restart-stop-control', controls);
    if (!restartStop.passed) throw new Error('BUSINESS_BOUND_RESTART_STOP_NOT_VERIFIED');
    controls.restartStopRun = restartStop.run;
    // This receipt is the actual result of the closed child above, not a JSON/ready flag input.
    const groups = [];
    for (const selector of ['business-api', 'business-session-api', 'business-confirmation-api', 'business-contact-users-api']) {
      const evidence = await runSelection(javaHome, selector, controls);
      groups.push(evidence);
      // Assertion failures do not prevent independent groups after verified physical cleanup.
      // An incomplete resource/capture or changed source DOES prevent another fixture.
      if (!evidence.cleanup?.verified || !evidence.dockerCleanup?.verified || !evidence.privacy?.verified || !evidence.stable || evidence.cancelled) break;
    }
    await release(); // Do not persist an aggregate PASS before the batch reservation is released.
    const aggregate = { schema: 1, scope: 'API_MYSQL_CLOSED_GROUPS_NOT_BROWSER_OR_GLOBAL_ACCEPTANCE', reservationReleased: true,
      passed: groups.length === 4 && groups.every(group => group.passed),
      tests: groups.reduce((count, group) => count + (group.summary?.tests ?? 0), 0),
      groups: groups.map(group => ({ selector: group.selector, run: group.run, passed: group.passed, sourceSha256: group.source.sha256 })),
      controls: { run: controls.run, stopRun: controls.stopRun, restartStopRun: controls.restartStopRun } };
    const report = await owned(path.join(root, 'reports', 'crm054-api', `batch-${randomUUID()}.json`));
    await writeFile(report, JSON.stringify(aggregate, null, 2) + '\n', { flag: 'wx' });
    console.log(`CRM-054 business-api groups=${groups.length}/4 tests=${aggregate.tests} result=${aggregate.passed ? 'PASS' : 'FAIL_OR_INCOMPLETE'} report=${path.relative(root, report)}`);
    return aggregate;
  });
}
async function runSelection(javaHome, selector, controls = null, release = async () => {}) {
  if (!Object.hasOwn(businessNativeSelections, selector)
      || selector.startsWith('business-') && !(controls?.passed && controls.stopRun && controls.restartStopRun)) throw new Error('BUSINESS_CONTROL_SELECTOR_REJECTED');
  const run = `${new Date().toISOString().replace(/[^0-9]/g, '')}-${randomUUID()}`;
  const directory = await owned(path.join(root, 'reports', selector.startsWith('business-') ? 'crm054-api' : 'crm054-controls', run));
  await mkdir(directory, { recursive: true });
  const env = environment(javaHome, run);
  for (const key of Object.keys(env)) if (/^(DOCKER|TESTCONTAINERS)_/.test(key)) delete env[key];
  const endpoint = docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], env);
  localEndpoint(endpoint); env.DOCKER_HOST = endpoint;
  env.CRM_QA_DOCKER_ROUTE_HOST = '127.0.0.1'; env.TESTCONTAINERS_HOST_OVERRIDE = '127.0.0.1'; env.TESTCONTAINERS_RYUK_DISABLED = 'false';
  env.CRM_QA_DOCKER_ID = docker(['info', '--format', '{{.ID}}'], env);
  env.CRM_QA_BUSINESS_OPERATION = randomUUID();
  const image = docker(['image', 'inspect', 'mysql:8.0.36', '--format', '{{.Id}}'], env);
  if (image !== 'sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964') throw new Error('BUSINESS_MYSQL_IMAGE_CHANGED');
  const minimumApi = docker(['version', '--format', '{{.Server.MinAPIVersion}}'], env);
  if (!/^1\.\d+$/.test(minimumApi)) throw new Error('BUSINESS_DOCKER_MIN_API_UNOBSERVED');
  env.TEMP = env.TMP = env.TMPDIR = directory;
  const java = path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  const launcher = probeJavaLauncher(java, env);
  const tool = command(wrapper().executable, mavenArgs(['--offline', 'resources:resources', 'resources:testResources', 'compiler:compile', 'compiler:testCompile', '-DskipTests',
    'org.apache.maven.plugins:maven-dependency-plugin:3.8.1:build-classpath', '-DincludeScope=test', '-DexcludeArtifactIds=spring-dotenv', '-Dmdep.outputFile=target/qa-classpath.txt']));
  const compilation = spawnSync(tool.executable, tool.args, { cwd: backend, env, windowsHide: true, windowsVerbatimArguments: tool.windowsVerbatimArguments, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
  for (const line of `${compilation.stdout ?? ''}\n${compilation.stderr ?? ''}`.split(/\r?\n/)) { const safe = safeLine(line); if (safe) console.log(safe); }
  if (compilation.error || compilation.status !== 0) throw new Error('BUSINESS_COMPILATION_FAILED');
  const before = await sourceSnapshot();
  if (controls && controls.source.sha256 !== before.sha256) throw new Error('BUSINESS_SOURCE_CHANGED_AFTER_CONTROLS');
  const compiled = await Promise.all(['classes', 'test-classes'].map(name => treeDigest(path.join(backend, 'target', name))));
  const dependencies = (await readFile(path.join(backend, 'target', 'qa-classpath.txt'), 'utf8')).trim().split(path.delimiter).filter(file => !/[\\/]spring-dotenv[\\/]/.test(file));
  const classpath = [path.join(backend, 'target', 'test-classes'), path.join(backend, 'target', 'classes'), ...dependencies].join(path.delimiter);
  const admission = selector === 'fixture-controls' ? await runBusinessAdmission({ java, env, launcher, classpath, directory }) : null;
  if (admission && !admission.passed) throw new Error('BUSINESS_ADMISSION_CONTROLS_FAILED');
  const argumentFile = await writeJavaArguments(path.join(directory, 'arguments'), [
    '-Dspring.dotenv.enabled=false', '-Dspring.devtools.restart.enabled=false', `-Dapi.version=${minimumApi}`,
    `-Duser.home=${directory}`, `-Djava.io.tmpdir=${directory}`, '-cp', classpath,
    'com.Guimero.GestionTotal.BusinessFixtureMain', selector,
  ], launcher);
  const controller = new DirectResources({ runId: run, guard: owned, checkoutRoot: root });
  const capability = await controller.prepare(path.join(directory, 'control.ctl'));
  const sessions = new Set(), resources = new Map(), auxiliaries = new Map();
  let summary = null, unknown = false, stderrBytes = 0, stdoutBytes = 0, buffer = '', timedOut = false, cancelled = false;
  const state = cancellationState();
  let probeStopRequest = null, probeStopAccepted = false;
  const startedAt = Date.now();
  const child = await controller.launch(capability, binding => spawn(java, [`@${argumentFile.file}`], { cwd: backend, env: { ...env, ...binding }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), (process, acknowledge) => {
    const line = value => {
      if (acknowledge(value)) return;
      let match = value.match(/^CRM_QA_BUSINESS_OUTPUT schema=1 run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) event=([A-Z_]+)$/);
      if (match && match[1] === run && match[2] === env.CRM_QA_BUSINESS_OPERATION && match[3] === controller.binding(capability).CRM_QA_CONTROL_RESOURCE) {
        if (match[4] === 'STOP_PROBE_READY' && businessNativeSelections[selector].cancellation) {
          if (probeStopRequest) { unknown = true; return; }
          probeStopRequest = controller.stop(capability).then(result => { probeStopAccepted = result.accepted === true; }, () => { unknown = true; });
        }
        return;
      }
      match = value.match(/^CRM_QA_BUSINESS_SESSION run=([a-z0-9-]+) session=([a-f0-9-]{36})$/);
      if (match && match[1] === run) { sessions.add(match[2]); return; }
      match = value.match(/^CRM_QA_BUSINESS_AUXILIARY run=([a-z0-9-]+) container=([a-f0-9]{64}) session=([a-f0-9-]{36}) kind=RYUK$/);
      if (match && match[1] === run && sessions.has(match[3])) { auxiliaries.set(match[2], match[3]); return; }
      match = value.match(/^CRM_QA_BUSINESS_RESOURCE run=([a-z0-9-]+) container=([a-f0-9]{64}) session=([a-f0-9-]{36}) volumes=(none|[a-f0-9]{64}) phase=(CREATED|INVENTORIED|STARTING|CLOSED)$/);
      if (match && match[1] === run && sessions.has(match[3])) { resources.set(match[2], { session: match[3], volumes: match[4] === 'none' ? [] : [match[4]], phase: match[5] }); return; }
      if (value.startsWith('CRM_QA_BUSINESS_END ') && summary === null) {
        try { const parsed = JSON.parse(value.slice('CRM_QA_BUSINESS_END '.length)); if (summaryShape(parsed, selector)) { summary = parsed; return; } } catch { /* no raw fallback */ }
      }
      unknown = true;
    };
    process.stdout.setEncoding('utf8'); process.stdout.on('data', text => {
      stdoutBytes += Buffer.byteLength(text);
      if (stdoutBytes > 65536) { unknown = true; return; }
      buffer += text;
      for (let end; (end = buffer.indexOf('\n')) >= 0;) { const value = buffer.slice(0, end).replace(/\r$/, ''); buffer = buffer.slice(end + 1); line(value); }
      if (buffer.length > 8192) { unknown = true; buffer = ''; }
    });
    process.stderr.on('data', bytes => { stderrBytes += bytes.length; });
  });
  const cancel = () => { cancelled = true; admitCancellation(state, () => controller.stop(capability), () => {
    unknown = true; console.error('INCIDENCIA: business cooperative close failed; finalization remains incomplete.');
  }); };
  const timeout = setTimeout(() => { timedOut = true; console.error('INCIDENCIA: CRM-054 native deadline reached; cooperative stop requested, no PID signal fallback.'); cancel(); }, businessNativeSelections[selector].deadlineMs);
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  let exit, nativeFailure = false;
  try { exit = await child.done; }
  catch { nativeFailure = true; exit = { code: 1, signal: null }; console.error('INCIDENCIA: native business process did not complete normally; finalizing owned resources.'); }
  if (probeStopRequest) await probeStopRequest;
  const expectedCancellation = businessNativeSelections[selector].cancellation;
  const expectedOutcome = expectedCancellation ? summary?.cancelled === true && summary.passed === false && probeStopAccepted && exit.code === 130
    : summary?.passed === true && !summary.cancelled && exit.code === 0;
  const candidate = expectedOutcome && !cancelled && !nativeFailure && summary.tests === businessNativeSelections[selector].ids.length && summary.failed === 0 && summary.skipped === 0 && summary.complete
    && summary.resourcesClosed && summary.captureSafe
    && !exit.signal && !unknown && stderrBytes === 0 && buffer === '' && !timedOut;
  const evidence = { schema: 1, run, selector, passed: false, result: candidate ? 'PASS' : 'INCOMPLETO', summary, exit,
    unknownOutput: unknown || buffer !== '', stderrBytes, timedOut, nativeFailure, cancelled, stable: false, source: before, compiled: compiled.map(value => value.sha256),
    scope: expectedCancellation ? 'NATIVE_CONTROL_EXPECTED_CANCEL_NOT_BUSINESS_PASS' : selector,
    expectedCancellation, nativeOriginalExitCode: exit.code,
    controls: controls ? { run: controls.run, sourceSha256: controls.source.sha256, passed: controls.passed, stopRun: controls.stopRun ?? null, restartStopRun: controls.restartStopRun ?? null } : null,
    admission: admission ? { tests: admission.tests, passed: admission.passed, scope: admission.scope } : null };
  const report = await owned(path.join(directory, 'summary.json'));
  let reportIdentity;
  const code = await finalizeRun({ manifest: evidence, state, originalExitCode: candidate ? 0 : exit.code || 1,
    cleanup: async () => {
      try { await controller.dispose(capability); } finally { await argumentFile.close(); }
      evidence.direct = controller.summary();
      return { verified: evidence.direct.registeredResourcesClosed };
    },
    dockerCleanup: () => postExitDocker(env, run, sessions, resources, auxiliaries),
    privacy: async () => {
      const after = await sourceSnapshot();
      const compiledAfter = await Promise.all(['classes', 'test-classes'].map(name => treeDigest(path.join(backend, 'target', name))));
      evidence.stable = before.sha256 === after.sha256 && compiled.every((value, i) => value.sha256 === compiledAfter[i].sha256);
      if (!evidence.stable || !summary?.captureSafe || unknown || stderrBytes || buffer) throw new Error('BUSINESS_EVIDENCE_INCOMPLETE');
      return { verified: true };
    }, release,
    persist: async value => {
      value.cancelled = state.cancelled; value.elapsedMs = Date.now() - startedAt;
      value.passed = candidate && !state.cancelled && value.result === 'PASS' && value.exitCode === 0
        && value.cleanup?.verified && value.dockerCleanup?.verified && value.privacy?.verified;
      if (reportIdentity) {
        const current = await lstat(await owned(report));
        if (current.dev !== reportIdentity.dev || current.ino !== reportIdentity.ino) throw new Error('BUSINESS_REPORT_IDENTITY_CHANGED');
      }
      await writeFile(report, JSON.stringify(value, null, 2) + '\n', { flag: reportIdentity ? 'w' : 'wx' });
      reportIdentity = await lstat(report);
    },
    incident: phase => console.error(`INCIDENCIA: business finalization failed at ${phase}; no raw diagnostic forwarded.`),
    dispose: () => { clearTimeout(timeout); process.off('SIGINT', cancel); process.off('SIGTERM', cancel); },
  });
  evidence.passed = evidence.passed && code === 0;
  console.log(`CRM-054 ${selector} result=${evidence.passed ? 'PASS' : 'FAIL_OR_INCOMPLETE'} tests=${summary?.tests ?? 0} failed=${summary?.failed ?? 0} stage=${summary?.stage ?? 'NO_SUMMARY'} cleanup=${!!evidence.cleanup?.verified && !!evidence.dockerCleanup?.verified} report=${path.relative(root, directory)}/summary.json`);
  if (!evidence.passed) console.error(`INCIDENCIA: native validation failed/incomplete; code=${summary?.failureCode ?? 'NONE'} type=${summary?.failureType ?? 'NONE'} bean=${summary?.failureBean ?? 'NONE'} line=${summary?.failureLine ?? 0} cases=${summary ? Object.entries(summary.cases).map(([id, value]) => `${id}:${value}`).join(',') : 'MISSING'}; no raw diagnostics forwarded.`);
  return evidence;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length !== 3 || !Object.hasOwn(businessNativeSelections, args[0]) || !args[0].startsWith('fixture-') || args[1] !== '--java-home' || !path.isAbsolute(args[2])) {
    console.error('INCIDENCIA: closed fixture-controls --java-home <absolute JDK21> only; public business-api remains held.'); process.exitCode = 1;
  } else {
    try { process.exitCode = (await runBusinessControls(args[2], args[0])).passed ? 0 : 1; }
    catch { console.error('INCIDENCIA: native control prerequisite/compile/finalization rejected; no raw output or automatic retry.'); process.exitCode = 1; }
  }
}
