import path from 'node:path';
import { mkdir, readFile, writeFile, rm, open, rename, readdir, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { hostname } from 'node:os';
import { createRequire } from 'node:module';
import { cancellationState, admitCancellation, finalizeRun, releaseReservation } from './qa-finalizer.mjs';
import { installedFrontend, frontendReceipt, browserReceipt } from './qa-frontend.mjs';
import { validateDockerSelection, localEndpoint } from './qa-docker.mjs';
import { acquireMaven } from './maven-artifacts.mjs';
import { PROCESS_RUNNERS_PAUSED, BROWSER_FIXTURES_PAUSED, requireRunnerPhase } from './qa-process-ownership.mjs';
import { writeJavaArguments, probeJavaLauncher, originalJavaUnicodeVector, nativeJavaVector } from './qa-java-arguments.mjs';
import { requireProcessEffectsActive, openControlReceiver } from './qa-process-effects.mjs';
import { requireBusinessApiRuntime, parseBusinessManifest } from './qa-business.mjs';
import { root, backend, frontend, cache, windows, hash, shaFile, exists, owned, json, treeDigest, sourceSnapshot,
  environment, Processes, OriginalOutputCapture, parseIdentity, freePorts, wrapper, wrapperHome, mavenArgs, javaPreflight, nodePreflight, mavenPreflight, privacyGate, guardToolPaths, guardedPathSync, validateEvidence, command, safeLine } from './qa-runtime.mjs';

const layers = ['backend-default', 'mysql-it', 'frontend', 'e2e-mock', 'e2e-h2'];
export const pureJavaMethods = Object.freeze({
  QaProcessCloseTest: Object.freeze(['descriptorBWithSelfConsistentIdentityCannotUseResourceA', 'holdAndExitDenyBeforeAnyChannelWrite',
    'pathnameReplacementBetweenCreateAndRegisterNeverAdoptedOrDeleted', 'receiverRetainsOriginalFdAfterReplacementAndInitDoesNotStop',
    'cancelBeforeBoundPreventsBootstrapDecision', 'partialAndWrongFrameCannotStop',
    'registerOrReaderFailureRollsBackThroughOwnChannelAndRetainsPrimary', 'spawnFailureDisposesPreparedChannelWithoutProcessActions',
    'closedChannelCannotReportAcceptedWrite', 'registeredScopeRequiresBoundClosedAndExitNotEmptyGlobalInventory']),
  QaJavaArgumentsTest: Object.freeze(['keepsAllOptionsAndLongClasspathAsQuotedTokens', 'rejectsNullCharacterAndEscapesQuotesBackslashes']),
  QaReportGateTest: Object.freeze(['exactInheritedInventoryAdmitted', 'skipsRejected', 'duplicatedIdentitiesRejected', 'missingAndZeroReportsRejected', 'staleReportsRejected']),
  QaBoundaryTest: Object.freeze(['runtimeAndEmptySessionDoNotOpenApp', 'fixtureHoldCannotBeBypassed']),
});
export const businessControlJavaMethods = Object.freeze({
  BusinessApiContractTest: Object.freeze(['exactManifestBindsClosedMethodsNotRequests', 'alteredIdentityFieldsOrderAndTypesRejected',
    'missingExtraDuplicateAndTrailingJsonRejected', 'exactSuccessfulTerminalsAcceptedOnlyAsTechnicalOutcome',
    'zeroMissingExtraDuplicateAndForeignTerminalsRejected', 'failSkipAbortNeverBecomeAccepted',
    'incompletePlanContainerFailureAndRerunStayRejected', 'nullObservationDoesNotManufactureSuccess']),
});
// Internal raw XML is private diagnostic evidence, NOT an export-safe report. Capture before the next Maven initialize.
export async function preservePureJavaReports(reports, destination, startedAt, endedAt, inventory = pureJavaMethods) {
  if (inventory !== pureJavaMethods && inventory !== businessControlJavaMethods) throw new Error('Closed pure Java inventory only');
  const names = Object.keys(inventory).map(name => `TEST-com.Guimero.GestionTotal.${name}.xml`).sort();
  const actual = (await readdir(await owned(reports))).filter(name => name.endsWith('.xml')).sort();
  if (JSON.stringify(actual) !== JSON.stringify(names)) throw new Error('Pure selector XML inventory missing/extra');
  const files = [];
  for (const [name, methods] of Object.entries(inventory)) {
    const file = `TEST-com.Guimero.GestionTotal.${name}.xml`, source = await owned(path.join(reports, file));
    const mtimeMs = (await stat(source)).mtimeMs, bytes = await readFile(source), xml = bytes.toString('utf8');
    if (mtimeMs < startedAt || mtimeMs > endedAt) throw new Error('Pure selector stale/out-of-window XML');
    const tag = xml.match(/<testsuite\s[^>]+>/)?.[0];
    const attr = key => Number(tag?.match(new RegExp(`\\b${key}="(\\d+)"`))?.[1] ?? NaN);
    const cases = [...xml.matchAll(/<testcase\s([^>]+)>/g)].map(match => {
      const attributes = match[1];
      return { name: attributes.match(/\bname="([^"]+)"/)?.[1], classname: attributes.match(/\bclassname="([^"]+)"/)?.[1] };
    });
    if (attr('tests') !== methods.length || ['errors', 'failures', 'skipped'].some(key => attr(key) !== 0)
      || /<(?:failure|error|skipped|flakyFailure|flakyError|rerunFailure|rerunError)\b/.test(xml) || cases.some(test => test.classname !== `com.Guimero.GestionTotal.${name}`)
      || JSON.stringify(cases.map(test => test.name).sort()) !== JSON.stringify([...methods].sort())) throw new Error('Pure selector wrong count/method/failed/skipped XML');
    files.push({ file, sha256: hash(bytes), mtimeMs, cases: cases.map(test => `${test.classname}#${test.name}`).sort(), bytes });
  }
  await mkdir(await owned(destination)); // Fresh run only; never overwrite evidence from another selector.
  for (const file of files) await writeFile(await owned(path.join(destination, file.file)), file.bytes, { flag: 'wx' });
  const evidence = { schema: 1, scope: inventory === businessControlJavaMethods ? 'fixed8-business-controls-private-raw-XML-not-export-safe' : 'fixed19-private-raw-XML-not-export-safe', startedAt, endedAt,
    tests: files.reduce((total, file) => total + file.cases.length, 0), failures: 0, errors: 0, skipped: 0,
    directory: path.relative(root, destination), files: files.map(({ bytes, ...file }) => file) };
  await writeFile(await owned(path.join(destination, 'selector.json')), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  return evidence;
}
// Explicitly allowed during hold: bounded compiler / FIXED pure JUnit selection. Never routes to Processes/app.
export async function pureJava(mode, javaHome, evidence = {}) {
  if (!['compile', 'test', 'diagnose', 'classpath', 'privacy-classpath', 'business-test'].includes(mode) || !javaHome) throw new Error('Pure Java requires a fixed compiler/unit mode and existing JDK21');
  guardToolPaths();
  await mkdir(await owned(cache), { recursive: true });
  const settings = await owned(path.join(cache, 'settings.xml'));
  if (!await exists(settings)) await writeFile(settings, '<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"><interactiveMode>false</interactiveMode></settings>\n', { flag: 'wx' });
  const runId = `pure-${randomUUID()}`, env = environment(javaHome, runId);
  delete env.CRM_QA_STOP_FILE; delete env.CRM_QA_CONTROL_RESOURCE; delete env.CRM_QA_CONTROL_HASH;
  const tmp = await owned(path.join(cache, 'tmp', runId)); await mkdir(tmp, { recursive: true });
  // Only the generated booter/tmp namespace is compact. Checkout/dependency/classpath paths stay unchanged.
  // JDK21 -jar accepts the normal pathname, but not the Windows \\?\ launcher spelling emitted beyond MAX_PATH.
  const jvmTmp = mode === 'diagnose' ? tmp : await owned(path.join(cache, 'j', hash(runId).slice(0, 12)));
  await mkdir(jvmTmp, { recursive: true });
  env.TEMP = env.TMP = env.TMPDIR = jvmTmp;
  const java = path.join(javaHome, 'bin', windows ? 'java.exe' : 'java');
  evidence.launcher = probeJavaLauncher(java, env);
  const fixedSelector = mode === 'business-test' ? `BusinessApiContractTest#${businessControlJavaMethods.BusinessApiContractTest.join('+')}`
    : 'QaProcessCloseTest,QaJavaArgumentsTest,QaReportGateTest,QaBoundaryTest#runtimeAndEmptySessionDoNotOpenApp+fixtureHoldCannotBeBypassed';
  const compiling = ['compile', 'classpath', 'privacy-classpath'].includes(mode);
  const args = mavenArgs([...(['privacy-classpath', 'business-test'].includes(mode) ? ['--offline'] : []), compiling ? 'test-compile' : 'test', `-Djava.io.tmpdir=${jvmTmp}`,
    ...(compiling ? ['-DskipTests'] : [`-Dtest=${fixedSelector}`]), ...(mode === 'diagnose' ? ['-X'] : []),
    ...(['classpath', 'privacy-classpath'].includes(mode) ? ['org.apache.maven.plugins:maven-dependency-plugin:3.8.1:build-classpath', '-DincludeScope=test', '-DexcludeArtifactIds=spring-dotenv', '-Dmdep.outputFile=target/qa-classpath.txt'] : [])]);
  const adapted = command(wrapper().executable, args);
  const startedAt = Date.now();
  const result = spawnSync(adapted.executable, adapted.args, { cwd: backend, env, encoding: 'utf8', windowsHide: true,
    windowsVerbatimArguments: adapted.windowsVerbatimArguments, maxBuffer: 16 * 1024 * 1024,
    ...(mode === 'privacy-classpath' ? { timeout: 120000 } : {}) });
  const endedAt = Date.now();
  // Internal compilation diagnostic, NOT a sanitized export or suite report. No application payloads are executed here.
  const diagnostic = await owned(path.join(tmp, 'compiler.log'));
  await writeFile(diagnostic, (result.stdout ?? '') + (result.stderr ?? ''), { flag: 'wx' });
  for (const line of ((result.stdout ?? '') + (result.stderr ?? '')).split(/\r?\n/)) { const safe = safeLine(line); if (safe) console.log(safe); }
  if (result.error || result.status !== 0) {
    console.error(`INCIDENCIA: pure Java failed; internal diagnostic ${path.relative(root, diagnostic)} (not export-safe)`);
    throw Object.assign(new Error('Pure Java compile/fixed units failed; no fixture retry'), { exitCode: result.status || 1 });
  }
  if (compiling) { console.log('Pure Java test-compile completed; NO tests/PASS inferred'); return 0; }
  const reports = path.join(backend, 'target', 'surefire-reports');
  evidence.selector = await preservePureJavaReports(reports, path.join(tmp, 'selector-xml'), startedAt, endedAt,
    mode === 'business-test' ? businessControlJavaMethods : pureJavaMethods);
  evidence.diagnostic = path.relative(root, diagnostic);
  console.log(`Pure Java fixed selector tests=${evidence.selector.tests} failures=0 errors=0 skipped=0 XML=${evidence.selector.directory} (private; not default/coverage/native acceptance)`);
  return 0;
}
export function options(args) {
  const result = { command: args.shift() ?? 'preflight', javaHome: process.env.JAVA_HOME, downloads: false };
  if (!['preflight', 'prepare', 'backend', 'mysql-it', 'frontend', 'e2e-mock', 'e2e-h2', 'all', 'snapshot', 'docker-probe', 'tooling-tests', 'privacy-backend', 'privacy-frontend', 'business-api','business-api-first','business-api-rest','business-browser'].includes(result.command)) throw new Error('Unknown closed layer');
  if (result.command === 'privacy-frontend' && args.length) throw new Error('privacy-frontend accepts no selector, tool, skip or unhold flags');
  while (args.length) {
    const option = args.shift();
    if (option === '--java-home' && args[0]) result.javaHome = path.resolve(args.shift());
    else if (option === '--downloads' && result.command === 'prepare') result.downloads = true;
    else if (!result.command.startsWith('business-') && option === '--docker-api' && /^(1\.(4[0-9]|5[0-6]))$/.test(args[0] ?? '')) result.dockerApi = args.shift();
    else if (option === '--docker-host-alias' && args[0]) {
      if(result.command.startsWith('business-')&&(process.platform!=='linux'||!/^(localhost|127\.0\.0\.1|host\.docker\.internal|gateway\.docker\.internal|(?:[0-9]{1,3}\.){3}[0-9]{1,3})$/.test(args[0])))throw new Error('Closed Linux route only');
      result.dockerHostAlias = args.shift();
    }
    else if (option === '--docker-socket' && args[0]) {
      if(result.command.startsWith('business-')&&(process.platform!=='linux'||!path.posix.isAbsolute(args[0])||/[\x00\r\n?#%]/.test(args[0])))throw new Error('Closed Linux socket only');
      result.dockerSocket = args.shift();
    }
    else throw new Error('Unsupported argument; no free Maven/Spring/skip/shell flags accepted');
  }
  return result;
}
async function toolsConfig() {
  guardToolPaths();
  await mkdir(await owned(cache), { recursive: true });
  await mkdir(await owned(path.join(cache, 'tmp')), { recursive: true });
  for (const name of ['npmrc', 'global-npmrc']) await writeFile(await owned(path.join(cache, name)), 'registry=https://registry.npmjs.org/\n');
  await writeFile(await owned(path.join(cache, 'settings.xml')), '<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"><interactiveMode>false</interactiveMode></settings>\n');
}
async function browser(processes, preparing = false, binding = null) {
  // Load Playwright IN the cleaned child: registry selection happens at module load, not at launch(env).
  if (!preparing && !binding) throw new Error('Browser receipt required');
  const result = await processes.run(process.execPath, [path.join(root, 'scripts', 'qa-browser-probe.mjs'), ...(preparing ? ['--prepare'] : [])], frontend);
  const metadata = result.text.match(/CRM_QA_BROWSER playwright=([0-9.]+) chromium=([0-9.]+) sha256=([a-f0-9]{64}) executableId=([a-f0-9]{64})/);
  if (!metadata) throw new Error('Owned Chromium identity missing; prepare explicitly, never reuse a global browser as evidence');
  const descriptor = JSON.parse(await readFile(await owned(path.join(cache, 'browser-observed.json')), 'utf8'));
  if (descriptor.executableSha256 !== metadata[3] || descriptor.executableId !== metadata[4]) throw new Error('Browser probe/descriptor mismatch');
  if (binding && (binding.browser.executableSha256 !== descriptor.executableSha256 || binding.browser.executableId !== descriptor.executableId)) throw new Error('Launched browser differs from prepared binding');
  processes.env.CRM_QA_BROWSER_EXECUTABLE = await owned(path.join(cache, descriptor.executable));
  processes.env.CRM_QA_BROWSER_SHA256 = descriptor.executableSha256;
  return descriptor;
}
async function docker(processes, config) {
  const context = spawnSync('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { env: processes.env, encoding: 'utf8', windowsHide: true });
  const endpoint = processes.env.DOCKER_HOST || context.stdout?.trim() || '';
  localEndpoint(endpoint); // Reject remote endpoints before any daemon request.
  const initial = await validateDockerSelection(endpoint); // Resolve/check Unix socket physically before inspecting own runner.
  processes.env.DOCKER_HOST = initial.endpoint; delete processes.env.DOCKER_CONTEXT;
  let runnerMounts;
  if (config.dockerSocket && process.platform === 'linux' && initial.kind === 'unix') {
    const ownId = hostname();
    if (/^[a-f0-9]{12,64}$/.test(ownId)) {
      const inspection = spawnSync('docker', ['inspect', '--format', '{{json .}}', ownId], { env: processes.env, encoding: 'utf8' });
      if (inspection.status === 0) {
        const runner = JSON.parse(inspection.stdout);
        if (runner.Id.startsWith(ownId) && runner.Config.Hostname === ownId && runner.Config.Labels?.['crm.qa.runner'] === 'CRM-048') runnerMounts = runner.Mounts;
      }
    }
  }
  const selection = await validateDockerSelection(endpoint, { hostAlias: config.dockerHostAlias, socketOverride: config.dockerSocket, runnerMounts });
  processes.env.DOCKER_HOST = selection.endpoint;
  delete processes.env.DOCKER_CONTEXT; // CLI and Docker-java now receive the same validated endpoint, not competing context selection.
  if (config.dockerHostAlias) processes.env.TESTCONTAINERS_HOST_OVERRIDE = selection.routeHost;
  if (selection.socketOverride) processes.env.TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE = selection.socketOverride;
  processes.env.CRM_QA_DOCKER_ROUTE_HOST = selection.routeHost;
  const identity = spawnSync('docker', ['info', '--format', '{{.ID}}'], { env: processes.env, encoding: 'utf8', windowsHide: true });
  if (identity.status !== 0 || !/^[A-Za-z0-9:-]+$/.test(identity.stdout.trim())) throw new Error('Own local daemon identity unavailable');
  processes.env.CRM_QA_DOCKER_ID = identity.stdout.trim();
  const result = spawnSync('docker', ['info', '--format', '{{.OSType}}'], { env: processes.env, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0 || result.stdout.trim() !== 'linux') throw new Error('MySQL IT requires accessible LOCAL Linux Docker daemon; check context/socket. No skip/H2 fallback.');
  // No endpoint or credentials are printed/retained. Client compatibility is tested by the actual IT.
  const api = spawnSync('docker', ['version', '--format', '{{.Server.MinAPIVersion}}'], { env: processes.env, encoding: 'utf8', windowsHide: true });
  const minimumApi = api.status === 0 && /^1\.\d+$/.test(api.stdout.trim()) ? api.stdout.trim() : 'unobserved';
  console.log(`Docker local daemon minimum API: ${minimumApi}`);
  return { daemon: 'linux', mysqlImage: 'mysql:8.0.36', minimumApi, daemonId: hash(processes.env.CRM_QA_DOCKER_ID), endpointKind: selection.kind, routeHost: selection.routeHost };
}
async function dockerCleanup(processes) {
  const sessions = [...new Set([...processes.dockerResources.map(resource => resource.session).filter(Boolean), ...processes.dockerSessionIntents])];
  const volumes = [...new Set(processes.dockerResources.flatMap(resource => resource.anonymousVolumes))];
  const query = () => {
    const residue = [];
    const queries = [['ps', '-a', '--filter', `label=crm.qa.run=${processes.env.CRM_QA_RUN_ID}`, '--format', '{{.ID}}'],
      ...sessions.flatMap(session => [['ps', '-a', '--filter', `label=org.testcontainers.sessionId=${session}`, '--format', '{{.ID}}'],
        ['network', 'ls', '--filter', `label=org.testcontainers.sessionId=${session}`, '--format', '{{.ID}}']]),
      ...volumes.map(volume => ['volume', 'ls', '--filter', `name=${volume}`, '--format', '{{.Name}}'])];
    for (const args of queries) {
      const result = spawnSync('docker', args, { env: processes.env, encoding: 'utf8', windowsHide: true });
      if (result.status !== 0) return { available: false, residue };
      residue.push(...result.stdout.trim().split(/\r?\n/).filter(id => /^[a-f0-9]{12,64}$/.test(id)));
    }
    return { available: true, residue: [...new Set(residue)] };
  };
  const deadline = Date.now() + 15000;
  let result;
  do {
    result = query();
    const inventoryComplete = !processes.dockerInventoryFailed && (!processes.expectMysql || (processes.resourceIntents > 0 && processes.resourceIntents === processes.dockerResources.length));
    const orderedPoolClose = processes.expectMysql ? processes.poolEvidence().orderedPoolClose === true
      && processes.dockerResources.every(resource => processes.containerStopOrder.get(resource.container) === true) : 'NOT_APPLICABLE';
    if (!result.available || !inventoryComplete) return { verified: false, inventoryComplete: false, processAbsence: result.available && !result.residue.length, orderedPoolClose, cause: 'resource-inventory-incomplete' };
    if (!result.residue.length) return { verified: orderedPoolClose !== false, processAbsence: true, inventoryComplete, orderedPoolClose, exclusiveResourcesRemaining: [], observed: processes.dockerResources };
    await new Promise(resolve => setTimeout(resolve, 300));
  } while (Date.now() < deadline);
  // Never prune or adopt containers by generic Testcontainers label. Keep actual run IDs for scoped diagnosis.
  return { verified: false, exclusiveResourcesRemaining: result.residue, observed: processes.dockerResources };
}
async function prepare(processes, config) {
  if (!config.downloads) throw new Error('Preparation downloads must be explicit: prepare --downloads (Maven/npm ci/Chromium project caches; no JDK/OS install)');
  await javaPreflight(config.javaHome, processes);
  await nodePreflight(processes);
  const distributions = await acquireMaven(await owned(path.join(cache, 'archives')));
  const home = wrapperHome();
  if (await exists(home) && !await exists(path.join(cache, 'maven-receipt.json'))) throw new Error('Unreceipted own Maven cache exists; preserve it for diagnosis and prepare a fresh checkout/cache. No false checksum certification.');
  if (await exists(path.join(cache, 'maven-receipt.json'))) await mavenPreflight(processes);
  console.log('Preparación local de Maven, dependencias del frontend y Chromium');
  await processes.run(wrapper().executable, mavenArgs(['--version']), backend);
  const actualHash = (await readFile(path.join(home, 'mvnw.sha256'), 'utf8')).trim();
  const actualUrl = (await readFile(path.join(home, 'mvnw.url'), 'utf8')).trim();
  const actual = distributions.find(item => item.sha256 === actualHash && item.url === actualUrl);
  if (!actual) throw new Error('Wrapper acquisition receipt does not match verified distribution bytes');
  await json(path.join(cache, 'maven-receipt.json'), { distribution: actual, treeSha256: (await treeDigest(home)).sha256, preparedAt: new Date().toISOString() });
  if (BROWSER_FIXTURES_PAUSED) return { distributions, node: process.versions.node, npm: '11.11.0' };
  const lockBefore = await shaFile(path.join(frontend, 'package-lock.json'));
  await processes.run(windows ? 'npm.cmd' : 'npm', ['ci', '--no-audit', '--no-fund'], frontend);
  if (lockBefore !== await shaFile(path.join(frontend, 'package-lock.json'))) throw new Error('npm ci changed lock: stop and inspect, never infer dependency upgrade');
  await processes.run(process.execPath, [path.join(frontend, 'node_modules', 'playwright', 'cli.js'), 'install', 'chromium'], frontend);
  const installed = await installedFrontend();
  const observedBrowser = await browser(processes, true);
  await json(path.join(cache, 'frontend-receipt.json'), { schema: 2, ...installed, node: process.versions.node, npm: '11.11.0', browser: observedBrowser });
  return { distributions, node: process.versions.node, npm: '11.11.0', browser: observedBrowser };
}
async function reportGate(processes, target, type, output) {
  await processes.run(path.join(processes.env.JAVA_HOME, 'bin', windows ? 'java.exe' : 'java'),
    ['-cp', path.join(target, 'test-classes'), 'com.Guimero.GestionTotal.QaReportGate', target, type, output], backend);
  return JSON.parse(await readFile(output, 'utf8'));
}
async function fixtureClasspath(processes) {
  await processes.run(wrapper().executable, mavenArgs(['test-compile', 'org.apache.maven.plugins:maven-dependency-plugin:3.8.1:build-classpath',
    '-DincludeScope=test', '-DexcludeArtifactIds=spring-dotenv', '-Dmdep.outputFile=target/qa-classpath.txt']), backend);
  const dependencies = (await readFile(path.join(backend, 'target', 'qa-classpath.txt'), 'utf8')).trim();
  if (dependencies.split(path.delimiter).some(file => /spring-dotenv/.test(path.basename(file)))) throw new Error('Fixture classpath still includes dotenv; rejected before JVM/DB');
  return [path.join(backend, 'target', 'test-classes'), path.join(backend, 'target', 'classes'), dependencies].join(path.delimiter);
}
async function launchMaven(processes, args, onLine) {
  const home = wrapperHome();
  const receipt = JSON.parse(await readFile(await owned(path.join(cache, 'maven-receipt.json')), 'utf8'));
  if (receipt.treeSha256 !== (await treeDigest(home)).sha256) throw new Error('Verified Maven distribution changed');
  const boot = (await import('node:fs/promises')).readdir;
  const jars = (await boot(path.join(home, 'boot'))).filter(file => /^plexus-classworlds-[A-Za-z0-9.-]+\.jar$/.test(file));
  if (jars.length !== 1) throw new Error('Maven classworlds distribution ambiguous');
  const executable = path.join(processes.env.JAVA_HOME, 'bin', windows ? 'java.exe' : 'java');
  const launcher = probeJavaLauncher(executable, processes.env);
  const argumentsFile = await writeJavaArguments(path.join(cache, 'tmp', processes.env.CRM_QA_RUN_ID, 'maven-arguments'), [
    '-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8', '-Dspring.dotenv.enabled=false', '-Dspring.devtools.restart.enabled=false',
    `-Dmaven.home=${home}`, `-Dmaven.multiModuleProjectDirectory=${backend}`, `-Dclassworlds.conf=${path.join(home, 'bin', 'm2.conf')}`,
    '-cp', path.join(home, 'boot', jars[0]), 'org.codehaus.plexus.classworlds.launcher.Launcher', ...mavenArgs(args).slice(wrapper().args.length),
  ], launcher);
  try {
    const launched = await processes.start(executable, [`@${argumentsFile.file}`], backend, onLine, { controlled: true });
    return { ...launched, done: launched.done.finally(() => argumentsFile.close()) };
  } catch (failure) { try { await argumentsFile.close(); } catch { failure.cleanupFailure = 'ARGUMENT_FILE_CLOSE_FAILED'; } throw failure; }
}
async function nodeControl() {
  requireProcessEffectsActive();
  const env = process.env;
  const receiver = await openControlReceiver(env.CRM_QA_STOP_FILE, env.CRM_QA_RUN_ID, env.CRM_QA_CONTROL_RESOURCE, env.CRM_QA_CONTROL_HASH, owned);
  const ack = phase => console.log(`CRM_QA_CONTROL run=${env.CRM_QA_RUN_ID} resource=${env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${process.pid} phase=${phase}`);
  ack('BOUND');
  return { receiver, ack };
}
// Internal no-business sentinel for the existing runtime/cancellation tests; native execution stays held.
export async function ownedNode() {
  requireProcessEffectsActive(true); // The legacy sentinel is independent of browser validation.
  const { receiver, ack } = await nodeControl();
  try {
    if (!await receiver.bootstrapAllowed() && !await receiver.stopped()) throw new Error('Partial control frame before sentinel startup');
    while (!await receiver.stopped()) await new Promise(resolve => setTimeout(resolve, 200));
    ack('CLOSED');
  } finally { await receiver.close(); }
}
const nativeScenarios = new Set(['normal', 'prebound', 'partial', 'invalid', 'exit', 'replacement', 'mismatch', 'reader-error', 'hook-error', 'write-error']);
export async function nativeControlDummy(scenario) {
  // Dedicated closed no-business receiver. It never calls main/ownedAngular or lowers general fixture holds.
  if (!nativeScenarios.has(scenario) || process.env.CRM_QA_CHECKOUT_ROOT !== await (await import('node:fs/promises')).realpath(root)) throw new Error('Unbound native dummy target');
  const env = process.env;
  const receiver = await openControlReceiver(env.CRM_QA_STOP_FILE, env.CRM_QA_RUN_ID, env.CRM_QA_CONTROL_RESOURCE, env.CRM_QA_CONTROL_HASH, owned);
  const ack = (phase, pid = process.pid) => console.log(`CRM_QA_CONTROL run=${env.CRM_QA_RUN_ID} resource=${env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${pid} phase=${phase}`);
  try {
    const initiallyPartial = !await receiver.bootstrapAllowed() && !await receiver.stopped();
    ack('BOUND');
    if (initiallyPartial) console.log('CRM_QA_DUMMY_WAIT phase=PARTIAL');
    const deadline = Date.now() + 10000;
    while (scenario !== 'exit' && !await receiver.stopped()) {
      if (Date.now() > deadline) throw new Error('Known native dummy timeout; no PID signal fallback');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await receiver.close(); ack('CLOSED', scenario === 'mismatch' ? process.pid + 1 : process.pid);
  } finally { await receiver.close(); }
}
export const nativeSafetyCases = Object.freeze([
  ['node', 'normal'], ['java', 'normal'], ['node', 'prebound'], ['java', 'prebound'], ['node', 'partial'], ['java', 'partial'],
  ['node', 'invalid'], ['java', 'invalid'], ['node', 'replacement'], ['java', 'replacement'], ['node', 'exit'], ['java', 'exit'],
  ['node', 'mismatch'], ['java', 'mismatch'], ['node', 'startup-error'], ['node', 'reader-error'], ['node', 'hook-error'],
  ['node', 'write-error'], ['java', 'java-parent'], ['java', 'java-parent-mismatch'], ['java', 'java-parent-startup'],
].map(pair => Object.freeze(pair)));
export function nativeSafetyInventory(completed = []) {
  const ids = nativeSafetyCases.map(([kind, scenario]) => `${kind}/${scenario}`);
  const observed = completed.map(({ kind, scenario }) => `${kind}/${scenario}`);
  if (new Set(observed).size !== observed.length || observed.some((id, index) => id !== ids[index])) throw new Error('Native safety duplicate/unknown/out-of-order case');
  return { total: ids.length, node: nativeSafetyCases.filter(([kind]) => kind === 'node').length,
    java: nativeSafetyCases.filter(([kind]) => kind === 'java').length, ids, executed: observed, notExecuted: ids.slice(observed.length) };
}
export async function nativeSafety(javaHome) {
  if (process.versions.node !== '24.14.1' || process.arch !== 'x64' || !['win32', 'linux'].includes(process.platform)) throw new Error('Native safety requires the existing supported Node24.14.1/x64 platform');
  const source = await sourceSnapshot(), runId = `native-${randomUUID()}`;
  const directory = await owned(path.join(root, 'reports', 'native-safety', runId)); await mkdir(directory, { recursive: true });
  const report = { schema: 1, runId, scope: 'controlled-native-dummies-no-Spring-DB-browser', source, fullPipelineHeld: PROCESS_RUNNERS_PAUSED,
    result: 'INCOMPLETO', inventory: nativeSafetyInventory(), javaGate: {}, cases: [] };
  await json(path.join(directory, 'report.json'), report);
  await pureJava('test', javaHome, report.javaGate); // Fixed19 fresh gate and retained XML BEFORE classpath/antrun.
  await json(path.join(directory, 'report.json'), report);
  await pureJava('classpath', javaHome);
  // Separate prerequisite negative from the 21 actual lifecycle cases: no target/resource is created here.
  const encodingEnv = environment(javaHome, `${runId}-encoding`);
  let launcher;
  try { launcher = probeJavaLauncher(path.join(javaHome, 'bin', windows ? 'java.exe' : 'java'), encodingEnv); }
  catch (error) {
    report.transport = { prerequisiteResult: 'BLOCKED', code: error.code ?? 'LAUNCHER_PREFLIGHT_FAILED', targetLaunched: false };
    await json(path.join(directory, 'report.json'), report); throw error;
  }
  report.transport = { ...launcher, selectedVectorHash: hash(nativeJavaVector(launcher.encoding)), originalVectorHash: hash(originalJavaUnicodeVector),
    originalExpectation: launcher.encoding === 'UTF-8' ? 'POSITIVE_NATIVE_HASH' : 'UNICODE_UNREPRESENTABLE_BEFORE_TARGET',
    prerequisiteResult: 'PENDING', targetLaunched: false };
  try {
    const original = await writeJavaArguments(path.join(directory, 'original-unicode-preflight'),
      [`-Dqa.safety.option=${originalJavaUnicodeVector}`], launcher);
    await original.close();
    if (launcher.encoding !== 'UTF-8') throw new Error('Unrepresentable original Unicode vector was not rejected');
    report.transport.prerequisiteResult = 'REPRESENTABLE_NATIVE_HASH_PENDING';
  } catch (error) {
    if (launcher.encoding !== 'windows-1252' || error.code !== 'UNICODE_UNREPRESENTABLE') {
      report.transport.prerequisiteResult = 'BLOCKED'; await json(path.join(directory, 'report.json'), report); throw error;
    }
    report.transport.prerequisiteResult = 'EXPECTED_REJECTION_VERIFIED';
    report.transport.code = error.code;
    console.log('NEGATIVO ESPERADO Unicode original: UNICODE_UNREPRESENTABLE before target; lifecycle cases remain mandatory');
  }
  await json(path.join(directory, 'report.json'), report);
  const cases = nativeSafetyCases;
  const pause = () => new Promise(resolve => setTimeout(resolve, 20));
  let failed = false;
  for (const [kind, scenario] of cases) {
    const manager = new Processes(environment(javaHome, `${runId}-${report.cases.length}`));
    const lines = []; let launched, observed, primary, sentinel, bound = false, validationFailed = false;
    const expectedIncomplete = ['invalid', 'mismatch', 'java-parent-mismatch', 'startup-error', 'reader-error', 'hook-error', 'write-error'].includes(scenario);
    try {
      launched = await manager.startSafetyDummy(kind, scenario, javaHome, line => { lines.push(line); if (/^CRM_QA_CONTROL .* phase=BOUND$/.test(line)) bound = true; });
      // Observe rejected forgeries against an ACTUAL registered root; no fake success counters.
      const forgery = await manager.cooperativeStop({ ...launched.capability, handle: launched.child, nativeToken: {}, fileOwner: true });
      if (forgery.accepted) throw new Error('Native capability forgery accepted');
      const deadline = Date.now() + 12000;
      const completion = launched.done.then(result => { observed = result; }, error => { primary = error; });
      if (!['invalid', 'startup-error'].includes(scenario)) {
        while (!bound && !observed && !primary && Date.now() < deadline) await pause();
        if (scenario === 'replacement') {
          sentinel = launched.control.CRM_QA_STOP_FILE;
          await rename(sentinel, sentinel + '.original'); await writeFile(sentinel, 'owned native sentinel unchanged\n', { flag: 'wx' });
        }
        if (scenario === 'write-error') {
          await manager.disposeNativeSafety();
          if ((await manager.cooperativeStop(launched.capability)).accepted) throw new Error('Disposed native FD accepted a write');
        } else if (!['prebound', 'exit', 'java-parent', 'java-parent-mismatch', 'java-parent-startup'].includes(scenario)) {
          if (!(await manager.cooperativeStop(launched.capability)).accepted) throw new Error('Own native stop request denied');
        }
      }
      while (!observed && !primary && Date.now() < deadline) await pause();
      if (!observed && !primary) throw new Error('Native root still unconfirmed; retained for own-PID diagnosis');
      await completion;
      while (!manager.nativeSafetySummary().resources.every(resource => resource.streamClosed) && Date.now() < deadline) await pause();
      if (sentinel && await readFile(sentinel, 'utf8') !== 'owned native sentinel unchanged\n') throw new Error('Native sentinel affected');
      if (kind === 'java' && scenario !== 'startup-error') {
        const marker = lines.find(line => line.startsWith('CRM_QA_DUMMY '));
        if (!marker || !marker.includes(`cpChars=${launched.classpathChars} `) || !marker.includes(`cpHash=${launched.classpathHash} `) || !marker.endsWith(`optionHash=${launched.optionHash}`)) throw new Error('Actual JDK21 full-classpath/Unicode argfile mismatch');
      }
      if (scenario === 'partial' && !lines.includes('CRM_QA_DUMMY_WAIT phase=PARTIAL')) throw new Error('Partial frame not observed as non-STOP');
      if (scenario === 'exit' && (await manager.cooperativeStop(launched.capability)).accepted) throw new Error('Exited native root accepted another write');
    } catch (error) {
      primary ??= error;
      const expectedSetup = scenario === 'startup-error' && error.message === 'Direct root startup failed'
        || ['reader-error', 'hook-error'].includes(scenario) && error.message === 'Native dummy ' + scenario + ' setup failure';
      validationFailed = !expectedSetup;
      if (!expectedSetup) console.error(`INCIDENCIA native ${kind}/${scenario}: incomplete, raw payload withheld; no retry or PID signal`);
      else console.error(`NEGATIVO ESPERADO native ${kind}/${scenario}: actual startup/setup failure retained, no retry or PID signal`);
    } finally {
      // Known dummies self-bound their runtime. Retain uncertainty instead of killing by PID or discovery.
      const deadline = Date.now() + 12000;
      while (!manager.nativeSafetySummary().resources.every(resource => resource.streamClosed) && Date.now() < deadline) await pause();
      try { await manager.disposeNativeSafety(); } catch (error) { primary ??= error; validationFailed = true; }
      const summary = manager.nativeSafetySummary();
      const exitObserved = summary.resources.length > 0 && summary.resources.every(resource => resource.exited && resource.streamClosed);
      const incompleteExpected = expectedIncomplete && exitObserved && !summary.registeredResourcesClosed
        && (['startup-error', 'reader-error', 'hook-error'].includes(scenario) ? !!primary : observed?.code === 2 || scenario === 'mismatch' && observed?.code === 0);
      const criteria = !validationFailed && summary.resources.every(resource => resource.disposed)
        && (expectedIncomplete ? incompleteExpected : !primary && observed?.code === 0 && summary.registeredResourcesClosed);
      const result = criteria ? 'PASS' : 'FAIL'; failed ||= !criteria;
      report.cases.push({ kind, scenario, result, expectedIncomplete, originalExitCode: observed?.code ?? null, exitObserved,
        classpathChars: launched?.classpathChars ?? null, classpathHash: launched?.classpathHash ?? null,
        launcher: launched?.launcher ?? null, selectedVectorHash: launched?.optionHash ?? null, summary });
      report.inventory = nativeSafetyInventory(report.cases);
      await json(path.join(directory, 'report.json'), report);
      console.log(`Native safety ${kind}/${scenario}: ${result}; registeredClosure=${summary.registeredResourcesClosed}, exitObserved=${exitObserved}`);
    }
    if (failed) break; // Never continue toward app/native layers after a failed safety case.
  }
  const after = await sourceSnapshot(); report.sourceStable = after.sha256 === source.sha256;
  report.result = !failed && report.cases.length === cases.length && report.sourceStable ? 'PASS' : 'INCOMPLETO';
  if (launcher.encoding === 'UTF-8') report.transport.prerequisiteResult = report.cases.filter(test => test.kind === 'java').every(test => test.result === 'PASS')
    && report.cases.length === cases.length ? 'POSITIVE_NATIVE_HASH_VERIFIED' : 'POSITIVE_NATIVE_INCOMPLETE';
  await json(path.join(directory, 'report.json'), report);
  console.log(`Native safety result=${report.result} cases=${report.cases.length}/${cases.length} source=${source.sha256} report=${path.relative(root, path.join(directory, 'report.json'))}`);
  return report.result === 'PASS' ? 0 : 1;
}
// The controller owns the Angular builder and verifies its listener on shutdown.
export async function stopBuilderOnce(run, state, timeoutMs = 15000) {
  if (!run) return;
  if (!state.promise) {
    let timer;
    state.promise = Promise.race([Promise.resolve().then(() => run.stop()), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Builder shutdown unconfirmed')), timeoutMs);
    })]).finally(() => clearTimeout(timer));
  }
  return state.promise;
}
export async function ownedAngular({ adapters } = {}) {
  if (adapters) requireProcessEffectsActive(adapters.paused); // Pure NO-OS adapter tests only; CLI never supplies adapters.
  else {
    requireProcessEffectsActive(BROWSER_FIXTURES_PAUSED);
    const env = process.env;
    if (!env.CRM_QA_STOP_FILE || !env.CRM_QA_RUN_ID || !env.CRM_QA_CONTROL_RESOURCE || !env.CRM_QA_CONTROL_HASH)
      throw Object.assign(new Error('Unbound Angular fixture'), { code: 'UNBOUND_ANGULAR_FIXTURE' });
  }
  const { receiver, ack } = adapters ? adapters.control : await nodeControl(); // Before loading builders or any application effect.
  let run, subscription, primary, outputFailure;
  const stopState = {};
  const retain = failure => {
    if (!primary) { primary = failure; return; }
    if (failure === primary) return; // Never create a primary.cleanupFailure === primary cycle.
    primary.cleanupFailures ??= [];
    if (!primary.cleanupFailures.includes(failure)) primary.cleanupFailures.push(failure);
    primary.cleanupFailure ??= failure; // Compatibility: first secondary, not the last or primary itself.
  };
  try {
    if (await receiver.stopped()) { ack('CLOSED'); return; } // Cancellation before builder/bootstrap.
    if (!await receiver.bootstrapAllowed()) throw new Error('Partial control frame before bootstrap');
    let schedule;
    if (adapters) schedule = adapters.schedule;
    else {
      const require = createRequire(path.join(frontend, 'package.json'));
      const { workspaces } = require('@angular-devkit/core');
      const { NodeJsSyncHost } = require('@angular-devkit/core/node');
      const { Architect } = require('@angular-devkit/architect');
      const { WorkspaceNodeModulesArchitectHost } = require('@angular-devkit/architect/node');
      const { workspace } = await workspaces.readWorkspace(frontend, workspaces.createWorkspaceHost(new NodeJsSyncHost()));
      const architect = new Architect(new WorkspaceNodeModulesArchitectHost(workspace, frontend));
      schedule = () => architect.scheduleTarget({ project: 'gestion-crm', target: 'serve', configuration: 'development' }, { host: '127.0.0.1', port: 4200 });
    }
    if (await receiver.stopped()) { ack('CLOSED'); return; }
    if (!await receiver.bootstrapAllowed()) throw new Error('Partial control frame before builder startup');
    run = await schedule();
    let failed = false;
    subscription = run.output.subscribe({ next: result => { if (result.success) console.log('CRM_QA_FRONTEND port=4200'); else { failed = true; outputFailure ??= new Error('Owned builder failed'); } }, error: failure => { failed = true; outputFailure = failure; } });
    while (!failed && !await receiver.stopped()) await new Promise(resolve => setTimeout(resolve, 200));
    if (failed) throw outputFailure;
  } catch (failure) { retain(failure); }
  finally {
    try { await stopBuilderOnce(run, stopState); }
    catch (secondary) { retain(secondary); }
    try { subscription?.unsubscribe(); }
    catch (secondary) { retain(secondary); }
    if (run && !primary) {
      try { await (adapters?.listenerProbe ?? freePorts)([4200]); ack('CLOSED'); }
      catch (failure) { retain(failure); }
    }
    try { await receiver.close(); }
    catch (secondary) { retain(secondary); }
    if (primary) throw primary;
  }
}
async function coverageDefault(output) {
  const xml = await readFile(path.join(backend, 'target', 'site', 'jacoco', 'jacoco.xml'), 'utf8');
  const counters = [...xml.matchAll(/<counter type="(INSTRUCTION|LINE|BRANCH)" missed="(\d+)" covered="(\d+)"\s*\/>/g)];
  const result = {};
  for (const match of counters) result[match[1]] = { missed: +match[2], covered: +match[3], ratio: +match[3] / (+match[2] + +match[3]) };
  for (const type of ['INSTRUCTION', 'LINE', 'BRANCH']) if (!result[type] || result[type].ratio < .81) throw new Error(`Default JaCoCo ${type} gate below 81 or report missing`);
  await json(output, { scope: 'default-only-not-IT', counters: result, minimum: .81 });
  return result;
}
async function backendRun(processes, config, directory, mysql) {
  const target = path.join(backend, 'target');
  let original, primary, activeLayer = 'backend-default';
  try {
    const args = ['clean', 'verify', ...(mysql ? ['-Pmysql-it'] : []), ...(config.dockerApi ? [`-Dapi.version=${config.dockerApi}`] : [])];
    // Maven initialize creates fresh markers after clean for both engines; never adopt previous target reports.
    const child = await launchMaven(processes, args, line => {
      if (line === 'CRM_QA_PHASE layer=mysql-it') activeLayer = 'mysql-it';
    });
    original = await child.done;
    if (original.code !== 0) { const error = new Error(`Maven layer failed (${original.code ?? original.signal}); stop, inspect safe reports/prerequisites, retry as a new run`); error.exitCode = original.code || 1; error.layer = activeLayer; throw error; }
    const defaultReport = await reportGate(processes, target, 'default', path.join(directory, 'backend-default', 'tests.json'));
    const defaultCoverage = await coverageDefault(path.join(directory, 'backend-default', 'coverage.json'));
    const itReport = mysql ? await reportGate(processes, target, 'mysql', path.join(directory, 'mysql-it', 'tests.json')) : null;
    return { defaultReport, defaultCoverage, itReport, originalExitCode: original.code };
  } catch (error) { primary = error; throw error; }
  finally {
    // Safe identities/counters survive. Raw XML/TXT/dumps can contain passwords/mail/HTTP assertion payloads; not retained.
    for (const type of ['surefire-reports', 'failsafe-reports']) {
      const reports = path.join(target, type);
      if (await exists(reports)) {
        const safeOutput = path.join(directory, type === 'surefire-reports' ? 'backend-default' : 'mysql-it', 'tests.json');
        if (!await exists(safeOutput) && await exists(path.join(target, 'test-classes', 'com', 'Guimero', 'GestionTotal', 'QaReportGate.class'))) {
          try { await reportGate(processes, target, type === 'surefire-reports' ? 'default' : 'mysql', safeOutput); }
          catch { console.error('INCIDENCIA: partial report rejected; raw diagnostics withheld, no report certification'); }
        }
        try { await rm(await owned(reports), { recursive: true }); }
        catch (error) {
          console.error('INCIDENCIA: raw report cleanup failed; outputs blocked, preserve original exit');
          if (primary) primary.cleanupFailure = 'raw-report-removal-failed';
          else throw new Error('Raw report cleanup failed; outputs blocked');
        }
      }
    }
  }
}

export function privacyDockerConfig(config) {
  const host = config.dockerHostAlias === undefined ? '127.0.0.1' : config.dockerHostAlias;
  if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('PRIVACY_LOOPBACK_ROUTE_REQUIRED');
  // Select the fixture's IPv4 route before Docker/Java binding; never relabel an observed host or change the daemon endpoint.
  return { ...config, dockerHostAlias: '127.0.0.1' };
}
export const privacyRuntimeCases = Object.freeze(Array.from({ length: 10 }, (_, i) => `REAL-R${String(i + 1).padStart(2, '0')}`));
export function validatePrivacyTranscript(stdout, stderr, run) {
  const reject = () => { throw Object.assign(new Error('PRIVACY_TRANSCRIPT_REJECTED'), { code: 'PRIVACY_TRANSCRIPT_REJECTED' }); };
  if (stderr.length) reject();
  const rows = stdout.split(/\r?\n/).filter(Boolean).map(line => parseIdentity(line));
  if (rows.some(row => !row || row.fields.run !== run)) reject();
  const cases = rows.filter(row => row.type === 'CRM_QA_PRIVACY_CASE');
  const ends = rows.filter(row => row.type === 'CRM_QA_PRIVACY_END');
  const sql = rows.filter(row => row.type === 'CRM_QA_SQL_IDENTITY');
  const databases = rows.filter(row => row.type === 'CRM_QA_DB');
  const bound = rows.findIndex(row => row.type === 'CRM_QA_CONTROL' && row.fields.phase === 'BOUND');
  const closed = rows.findIndex(row => row.type === 'CRM_QA_CONTROL' && row.fields.phase === 'CLOSED');
  if (rows.some(row => row.type === 'CRM_QA_PRIVACY_FAILURE' || row.type === 'CRM_QA_PRIVACY_DIAGNOSTIC') || cases.length !== 10 || ends.length !== 1 || sql.length !== 1 || databases.length !== 1
      || cases.some((row, i) => row.fields.id !== privacyRuntimeCases[i] || row.fields.result !== 'PASS')
      || bound < 0 || closed <= rows.indexOf(cases[9]) || bound >= rows.indexOf(cases[0])
      || rows.indexOf(ends[0]) <= closed || ends[0].fields.result !== 'PASS' || ends[0].fields.passed !== '10'
      || ends[0].fields.capture !== 'SAFE' || ends[0].fields.closed !== 'true' || +ends[0].fields.requests < 29
      || !rows.some(row => row.type === 'CRM_QA_BOUNDARY' && row.fields.layer === 'privacy-runtime')
      || !rows.some(row => row.type === 'CRM_QA_READY' && row.fields.profile === 'crm052-privacy-real')
      || sql[0].fields.container !== databases[0].fields.container || rows.indexOf(sql[0]) >= rows.findIndex(row => row.type === 'CRM_QA_BOUNDARY')) reject();
  return { backend: 'runtime21-own-MySQL-loopback-mail', tests: 10, requests: +ends[0].fields.requests,
    database: { version: sql[0].fields.version, container: sql[0].fields.container, scope: sql[0].fields.schema, identity: sql[0].fields.uuid },
    cases: cases.map(row => ({ identity: row.fields.id, status: row.fields.result })) };
}
export function sealPrivacyLayer(manifest) {
  const layer = manifest.layers?.['privacy-backend'];
  if (!layer?.cases) return;
  const verified = manifest.cleanup?.verified === true && manifest.dockerCleanup?.verified === true && manifest.privacy?.verified === true;
  const last = layer.cases.find(test => test.identity === 'REAL-R10');
  if (last && (!verified || last.status !== 'PASS')) last.status = 'INCOMPLETE';
  layer.result = verified && layer.cases.length === 10 && layer.cases.every(test => test.status === 'PASS') ? 'PASS' : 'INCOMPLETO';
}
async function privacyBackendRun(processes, config, directory, manifest) {
  // This function is called ONLY by the explicit privacy-backend branch, never all/backend/default.
  await pureJava('privacy-classpath', config.javaHome);
  const dependencies = (await readFile(await owned(path.join(backend, 'target', 'qa-classpath.txt')), 'utf8')).trim().split(path.delimiter);
  if (!dependencies.length || dependencies.some(file => !path.isAbsolute(file) || /spring-dotenv/.test(path.basename(file)))) throw new Error('PRIVACY_CLASSPATH_REJECTED');
  const agents = dependencies.filter(file => /[\\/]mockito-core[\\/][^\\/]+[\\/]mockito-core-[^\\/]+\.jar$/.test(file));
  if (agents.length !== 1) throw new Error('PRIVACY_AGENT_REQUIRED');
  const agent = await owned(agents[0]), agentHash = await shaFile(agent);
  const compiled = await Promise.all(['classes', 'test-classes'].map(async file => ({ file, sha256: (await treeDigest(path.join(backend, 'target', file))).sha256 })));
  const source = await sourceSnapshot();
  await json(path.join(directory, 'privacy-backend', 'selection.json'), { schema: 1, scope: 'CRM052_BACKEND_REAL', tests: 10,
    cases: privacyRuntimeCases.map(identity => ({ identity, status: 'NOT_EXECUTED' })), counters: { minimum: 29, total: 64 } });
  // Endpoint validation precedes daemon requests; only this selected local daemon enters the child environment.
  for (const key of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH', 'TESTCONTAINERS_HOST_OVERRIDE']) delete processes.env[key];
  const dockerMetadata = await docker(processes, privacyDockerConfig(config)); manifest.docker = dockerMetadata; processes.expectMysql = true;
  if (dockerMetadata.routeHost !== '127.0.0.1') throw new Error('PRIVACY_LOOPBACK_ROUTE_REQUIRED');
  const image = spawnSync('docker', ['image', 'inspect', 'mysql:8.0.36', '--format', '{{.Id}}|{{.Os}}|{{.Architecture}}'],
    { env: processes.env, encoding: 'utf8', windowsHide: true, timeout: 10000 });
  if (image.error || image.status !== 0 || !/^sha256:[a-f0-9]{64}\|linux\|amd64\s*$/.test(image.stdout ?? '')) throw new Error('PRIVACY_PREPARED_MYSQL_REQUIRED');
  processes.env.CRM_QA_PRIVACY_SCOPE = 'CRM052_BACKEND_REAL'; processes.env.CRM_QA_MYSQL_IMAGE_ID = image.stdout.split('|')[0];
  dockerMetadata.sha256 = processes.env.CRM_QA_MYSQL_IMAGE_ID.slice('sha256:'.length);
  processes.env.TESTCONTAINERS_HOST_OVERRIDE = '127.0.0.1';
  const java = path.join(config.javaHome, 'bin', windows ? 'java.exe' : 'java');
  const launcher = probeJavaLauncher(java, processes.env);
  const argumentFile = await writeJavaArguments(path.join(cache, 'j', hash(processes.env.CRM_QA_RUN_ID).slice(0, 12), 'privacy-runtime'), [
    '-Xshare:off', `-javaagent:${agent}`, '-Dspring.dotenv.enabled=false', '-Dspring.devtools.restart.enabled=false', '-Dspring.config.location=classpath:/application.properties',
    `-Duser.home=${path.join(cache, 'j', hash(processes.env.CRM_QA_RUN_ID).slice(0, 12))}`,
    ...(config.dockerApi ? [`-Dapi.version=${config.dockerApi}`] : []),
    '-cp', [path.join(backend, 'target', 'test-classes'), path.join(backend, 'target', 'classes'), ...dependencies].join(path.delimiter),
    'com.Guimero.GestionTotal.DiagnosticPrivacyRuntimeIT',
  ], launcher);
  const original = new OriginalOutputCapture(1024 * 1024); let timer, startupTimer, ready = false;
  try {
    const launched = await processes.start(java, [`@${argumentFile.file}`], backend, line => {
      const event = parseIdentity(line);
      if (event?.fields.run === processes.env.CRM_QA_RUN_ID && event.type === 'CRM_QA_PRIVACY_DIAGNOSTIC') {
        const layer = manifest.layers['privacy-backend']; layer.diagnostics ??= [];
        layer.diagnostics.push({ phase: event.fields.stage, cause: event.fields.code, type: event.fields.type, scope: event.fields.role });
      }
      if (event?.type === 'CRM_QA_READY' && event.fields.run === processes.env.CRM_QA_RUN_ID && event.fields.profile === 'crm052-privacy-real') ready = true;
    }, { controlled: true, originalOutput: original });
    const startup = new Promise((_, reject) => { startupTimer = setTimeout(() => {
      if (ready) return;
      console.error('INCIDENCIA: privacy-backend startup deadline; cooperative closure requested, no retry');
      void processes.cooperativeStop(launched.capability).catch(() => {});
      reject(Object.assign(new Error('PRIVACY_STARTUP_DEADLINE'), { code: 'PRIVACY_STARTUP_DEADLINE' }));
    }, 180000); });
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => {
      console.error('INCIDENCIA: privacy-backend deadline; cooperative closure requested, no PID signal or retry');
      void processes.cooperativeStop(launched.capability).catch(() => {});
      reject(Object.assign(new Error('PRIVACY_RUNTIME_DEADLINE'), { code: 'PRIVACY_RUNTIME_DEADLINE' }));
    }, 300000); });
    const result = await Promise.race([launched.done, startup, deadline]);
    if (result.code !== 0 || !original.verified()) throw Object.assign(new Error('PRIVACY_RUNTIME_FAILED'), { code: 'PRIVACY_RUNTIME_FAILED' });
    const observed = validatePrivacyTranscript(original.text('stdout'), original.text('stderr'), processes.env.CRM_QA_RUN_ID);
    const after = await sourceSnapshot();
    if (source.sha256 !== after.sha256 || agentHash !== await shaFile(agent)
        || !(await Promise.all(compiled.map(async entry => entry.sha256 === (await treeDigest(path.join(backend, 'target', entry.file))).sha256))).every(Boolean)) throw new Error('PRIVACY_SOURCE_CHANGED');
    return { report: { ...observed, source: { sha256: source.sha256 }, snapshot: { files: compiled }, privacy: { verified: true, counters: { total: original.bytes } } }, dockerMetadata };
  } finally { clearTimeout(timer); clearTimeout(startupTimer); await argumentFile.close(); }
}
async function frontendRun(processes, directory) {
  const coverage = await owned(path.join(directory, 'frontend', 'coverage'));
  if (await exists(coverage)) throw new Error('Coverage output already exists in this run');
  try {
    return await frontendChecks(processes, directory, coverage);
  } finally {
    if (await exists(coverage)) await rm(await owned(coverage), { recursive: true });
  }
}
async function frontendChecks(processes, directory, coverage) {
  const output = path.join(directory, 'frontend', 'tests.json');
  processes.env.CRM_QA_REPORT_FILE = output;
  await processes.run(process.execPath, [path.join(frontend, 'node_modules', '@angular', 'cli', 'bin', 'ng.js'), 'test', '--coverage', '--watch=false', '--coverage-reporters=json-summary'], frontend);
  const report = JSON.parse(await readFile(output, 'utf8'));
  if (report.runId !== processes.env.CRM_QA_RUN_ID || report.errors || !report.cases.length || report.cases.some(test => test.result !== 'passed')) throw new Error('Frontend gate rejects missing/zero/skipped/failed tests');
  const summary = JSON.parse(await readFile(path.join(coverage, 'coverage-summary.json'), 'utf8')).total;
  for (const type of ['statements', 'branches', 'lines']) if (!summary[type] || summary[type].pct < 81) throw new Error(`Vitest ${type} must be >=81`);
  await json(path.join(directory, 'frontend', 'coverage.json'), { scope: 'frontend-only', minimum: 81, counters: summary });
  await processes.run(process.execPath, [path.join(frontend, 'node_modules', '@angular', 'cli', 'bin', 'ng.js'), 'build'], frontend);
  return { tests: report.cases.length, coverage: summary, buildExitCode: 0 };
}
async function ready(url, child, handshake) {
  const deadline = Date.now() + 120000;
  let exited = false;
  child.done.then(() => { exited = true; }, () => { exited = true; });
  while (Date.now() < deadline) {
    if (exited) throw new Error('Owned fixture exited before readiness; no unrelated server adopted');
    if (handshake()) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
        if (response.status < 404) return;
      } catch { /* owned startup still in progress; bounded polling, not retrying a failed suite */ }
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('Owned server readiness timeout 120s; cleanup required, no reuse/timeout relaxation');
}
async function e2eRun(processes, config, directory, real) {
  await freePorts(real ? [8080, 4200] : [4200]);
  const fixtureProcesses = new Processes({ ...processes.env }, path.join(directory, real ? 'h2.stop' : 'mock.stop'));
  fixtureProcesses.listenerPorts = real ? [8080, 4200] : [4200];
  processes.fixture = fixtureProcesses;
  fixtureProcesses.env.CRM_QA_STOP_FILE = fixtureProcesses.stopFile;
  let cleanup, primary, argumentFile;
  try {
    if (real) {
      let identity = false;
      const classpath = await fixtureClasspath(processes);
       argumentFile = await writeJavaArguments(path.join(cache, 'tmp', processes.env.CRM_QA_RUN_ID, 'fixture-arguments'),
        ['-Dspring.dotenv.enabled=false', '-Dspring.config.location=classpath:/application.properties', '-Dspring.devtools.restart.enabled=false', `-Duser.home=${path.join(cache, 'java-home')}`,
          '-cp', classpath,
          'com.Guimero.GestionTotal.RateLimitE2EServer'], probeJavaLauncher(path.join(processes.env.JAVA_HOME, 'bin', windows ? 'java.exe' : 'java'), fixtureProcesses.env));
       const fixture = await fixtureProcesses.start(path.join(processes.env.JAVA_HOME, 'bin', windows ? 'java.exe' : 'java'), [`@${argumentFile.file}`], backend,
         line => { if (new RegExp(`^CRM_QA_READY run=${processes.env.CRM_QA_RUN_ID} pid=\\d+ java=21 profile=ddos-e2e db=H2$`).test(line)) identity = true; }, { controlled: true });
      fixtureProcesses.expectPoolJvm(fixture.child.pid);
      await ready('http://127.0.0.1:8080/api/auth/login', fixture, () => identity);
    }
    let compiled = false;
    const angular = await fixtureProcesses.start(process.execPath, [path.join(root, 'scripts', 'qa.mjs'), '--owned-angular'], frontend,
      line => { if (line === 'CRM_QA_FRONTEND port=4200') compiled = true; }, { controlled: true });
    await ready('http://127.0.0.1:4200', angular, () => compiled);
    processes.env.CRM_QA_LAYER = real ? 'e2e-h2' : 'e2e-mock';
    processes.env.CRM_QA_REPORT_FILE = path.join(directory, processes.env.CRM_QA_LAYER, 'tests.json');
    await processes.run(process.execPath, [path.join(frontend, 'node_modules', 'playwright', 'cli.js'), 'test', '--config',
      real ? 'playwright.rate-limit.config.ts' : 'playwright.config.ts', '--output', path.join(directory, 'transient-browser')], frontend);
    const report = JSON.parse(await readFile(processes.env.CRM_QA_REPORT_FILE, 'utf8'));
    const source = await readFile(path.join(frontend, real ? 'e2e-rate-limit/rate-limit.spec.ts' : 'e2e/application.spec.ts'), 'utf8');
    const expected = [...source.matchAll(/test\(['"]([^'"\n]+)['"]/g)].map(match => hash(match[1])).sort();
    if (report.runId !== processes.env.CRM_QA_RUN_ID || report.errors || report.status !== 'passed' || report.browser?.executableSha256 !== processes.env.CRM_QA_BROWSER_SHA256
        || report.cases.length !== (real ? 2 : 9) || JSON.stringify(report.cases.map(test => test.identity).sort()) !== JSON.stringify(expected)
        || report.cases.some(test => test.outcome !== 'expected' || test.expected !== 'passed' || test.attempts.length !== 1 || test.attempts[0].status !== 'passed' || test.attempts[0].retry !== 0)) {
      throw new Error('Browser report missing/wrong identity/zero/skipped/retried/failed; no E2E certification');
    }
    return { tests: report.cases.length, backend: real ? 'runtime21-own-H2-noop-mail' : 'not-used-mock-API' };
  } catch (error) { primary = error; throw error; }
  finally {
    try {
      cleanup = await fixtureProcesses.cleanup();
    await json(path.join(directory, real ? 'e2e-h2' : 'e2e-mock', 'cleanup.json'), cleanup);
    await json(path.join(directory, real ? 'e2e-h2' : 'e2e-mock', 'runtime.json'), { identities: fixtureProcesses.identities, processes: fixtureProcesses.history });
    if (await exists(path.join(directory, 'transient-browser'))) await rm(await owned(path.join(directory, 'transient-browser')), { recursive: true });
    await freePorts(real ? [8080, 4200] : [4200]);
    if (!cleanup.verified) throw new Error('Fixture process cleanup unverified/residue; layer incomplete');
    } catch (error) {
      console.error('INCIDENCIA cleanup browser: original exit retained, run incomplete; raw diagnostics withheld');
      if (primary) primary.cleanupFailure = 'BROWSER_CLEANUP_INCOMPLETE';
      else throw Object.assign(error, { cleanupFailure: 'BROWSER_CLEANUP_INCOMPLETE' });
    } finally {
      processes.fixture = undefined;
      if (argumentFile) {
        try { await argumentFile.close(); }
        catch (error) { if (primary) primary.cleanupFailure = 'ARGUMENT_FILE_CLOSE_FAILED'; else throw error; }
      }
    }
  }
}
export async function main(args = process.argv.slice(2)) {
  if (args[0] === 'privacy-browser-controls') {
    if (args.length !== 1) throw new Error('privacy-browser-controls accepts no arguments or flags');
    const { runPrivacyBrowserControls } = await import('./qa-privacy-browser.mjs');
    return runPrivacyBrowserControls(); // Dedicated gate, never legacy unhold/frontend/e2e/all.
  }
  if (PROCESS_RUNNERS_PAUSED) throw Object.assign(new Error('P0 safety review required; no real runner or cleanup started'), { code: 'PROCESS_SAFETY_REVIEW_REQUIRED' });
  const config = options([...args]);
  if (config.command === 'privacy-frontend') {
    const { runPrivacyFrontend } = await import('./qa-privacy-frontend.mjs');
    return runPrivacyFrontend(); // Dedicated native admission; legacy phase/Angular/browser holds below remain unchanged.
  }
  if (['business-api','business-api-first','business-api-rest','business-browser'].includes(config.command)) {
    parseBusinessManifest(await readFile(path.join(backend, 'src', 'test', 'resources', 'business-selectors.json'), 'utf8'));
    if (!config.javaHome) requireBusinessApiRuntime(); // Unbound call still rejects before reservation/tools.
    // Dedicated closed path: native controls -> actual bound JUnit/fixture -> closed BA inventory -> post-exit gates.
    // Never fall through the legacy layer loop, which has no business selector implementation.
    const { runBusinessApi,runBusinessApiFirst,runBusinessApiRest,runBusinessBrowser } = await import('./qa-business-runtime.mjs');
    return (await (config.command==='business-browser'?runBusinessBrowser:config.command==='business-api-first'?runBusinessApiFirst:config.command==='business-api-rest'?runBusinessApiRest:runBusinessApi)(config.javaHome, { hostAlias: config.dockerHostAlias, socketOverride: config.dockerSocket })).passed ? 0 : 1;
  }
  requireRunnerPhase(config.command); // Before control binding, reservation, files, tools or application effects.
  const parentControl = process.env.CRM_QA_CONTROL_RESOURCE ? await nodeControl() : null;
  if (parentControl) {
    if (await parentControl.receiver.stopped()) { parentControl.ack('CLOSED'); await parentControl.receiver.close(); return 130; }
    if (!await parentControl.receiver.bootstrapAllowed()) { await parentControl.receiver.close(); throw new Error('Partial control frame before runner bootstrap'); }
  }
  try {
  await owned(path.join(root, 'reports'));
  const runId = `${new Date().toISOString().replace(/[^0-9]/g, '')}-${randomUUID()}`;
  const directory = await owned(path.join(root, 'reports', 'test-runs', runId));
  await mkdir(directory, { recursive: true });
  const lockPath = await owned(path.join(root, 'reports', 'qa-reservation.lock'));
  let lock;
  try { lock = await open(lockPath, 'wx'); }
  catch (error) { if (error.code === 'EEXIST') throw new Error('Checkout already reserved by a runner; inspect existing run/PID. Do not delete unknown reservation or kill it.'); throw error; }
  const lockIdentity = await lock.stat();
  const release = () => releaseReservation(lock, lockPath, lockIdentity);
  try { await lock.writeFile(JSON.stringify({ runId, pid: process.pid })); }
  catch (error) { await release(); throw error; }
  const shutdown = path.join(directory, 'shutdown.stop');
  const processes = new Processes(environment(config.javaHome, runId, shutdown), shutdown);
  const requested = config.command === 'all' ? layers : config.command === 'mysql-it' ? ['backend-default', 'mysql-it'] : config.command === 'backend' ? ['backend-default'] : [config.command];
  const manifest = { schema: 1, runId, startedAt: new Date().toISOString(), os: process.platform, arch: process.arch,
    command: config.command, dockerApiOverride: config.dockerApi ?? null,
    layers: Object.fromEntries(layers.map(layer => [layer, { result: requested.includes(layer) ? 'NO EJECUTADO' : 'NO SOLICITADO' }])), result: 'INCOMPLETO' };
  let exitCode = 0;
  const state = cancellationState();
  const cancel = () => {
    if (!admitCancellation(state, async () => {
      const results = await Promise.all([processes.cleanup(), ...(processes.fixture ? [processes.fixture.cleanup()] : [])]);
      if (results.some(result => !result.verified)) throw new Error('Cancellation cleanup incomplete');
    }, () => console.error('INCIDENCIA: cancellation close failed; raw payload withheld, finalizer will retain incomplete cleanup'))) return;
    console.error('Cancelación recibida: no nuevas capas; cierre de fixtures propios y verificación. Forced termination is NOT evidence of ordered shutdown.');
  };
  process.on('SIGINT', cancel); process.on('SIGTERM', cancel);
  // Also supports controlled Windows cancellation without force-killing the parent console process.
  const cancelTimer = parentControl ? setInterval(() => {
    parentControl.receiver.stopped().then(stopped => { if (stopped) cancel(); }).catch(() => console.error('INCIDENCIA: bound cancellation observation failed; cleanup may be incomplete'));
  }, 200) : null;
  cancelTimer?.unref();
  try {
    manifest.phase = 'SOURCE_SNAPSHOT';
    manifest.source = await sourceSnapshot();
    manifest.phase = 'SOURCE_SNAPSHOT_READY';
    await json(path.join(directory, 'manifest.json'), manifest);
    if (config.command === 'snapshot') { manifest.snapshot = manifest.source; }
    else {
      manifest.phase = 'PREPARE';
      if (!['win32', 'linux'].includes(process.platform) || process.arch !== 'x64') throw new Error('Supported target matrix: Windows 11/PowerShell 5.1 and Linux x64; other OS/arch not certified');
      await toolsConfig();
      manifest.node = await nodePreflight(processes);
      if (config.command === 'prepare') manifest.preparation = await prepare(processes, config);
      else {
        const javaNeeded = ['preflight', 'backend', 'mysql-it', 'e2e-h2', 'all', 'docker-probe', 'tooling-tests', 'privacy-backend'].includes(config.command);
        if (javaNeeded) {
          await javaPreflight(config.javaHome, processes);
          manifest.java = processes.versions;
          manifest.maven = await mavenPreflight(processes);
        }
        if (!BROWSER_FIXTURES_PAUSED && ['preflight', 'frontend', 'e2e-mock', 'e2e-h2', 'all'].includes(config.command)) {
          const useBrowser = config.command !== 'frontend';
          const preparation = useBrowser ? await browserReceipt() : await frontendReceipt();
          manifest.lockSha256 = preparation.actual.lockSha256;
          manifest.installationSha256 = preparation.actual.installationSha256;
          if (useBrowser) manifest.browser = await browser(processes, false, preparation);
        }
        if (['mysql-it', 'all', 'docker-probe'].includes(config.command)) {
          manifest.docker = await docker(processes, config);
          processes.expectMysql = config.command !== 'docker-probe';
        }
        if (config.command === 'docker-probe') {
          const classpath = await fixtureClasspath(processes);
          await processes.run(path.join(processes.env.JAVA_HOME, 'bin', windows ? 'java.exe' : 'java'),
            [...(config.dockerApi ? [`-Dapi.version=${config.dockerApi}`] : []), `-Duser.home=${path.join(cache, 'java-home')}`, '-cp', classpath,
              'com.Guimero.GestionTotal.QaDockerProbe'], backend);
          manifest.dockerProbe = { result: 'PASS', databaseStarted: false };
        }
        if (config.command === 'tooling-tests') {
          try {
            await processes.run(wrapper().executable, mavenArgs(['test', '-Dtest=QaBoundaryTest,QaReportGateTest,QaProcessCloseTest']), backend);
            const report = await reportGate(processes, path.join(backend, 'target'), 'default', path.join(directory, 'tooling-tests', 'tests.json'));
            manifest.toolingTests = { tests: report.tests, result: 'PASS', scope: 'focused-technical-tests-not-full-default-or-coverage-verify' };
          } finally {
            const raw = path.join(backend, 'target', 'surefire-reports');
            if (await exists(raw)) await rm(await owned(raw), { recursive: true });
          }
        }
        if (config.command === 'privacy-backend') {
          manifest.phase = 'LAYER';
          manifest.activeLayer = 'privacy-backend'; manifest.layers['privacy-backend'] = { result: 'RUNNING' };
          const observed = await privacyBackendRun(processes, config, directory, manifest);
          manifest.docker = observed.dockerMetadata; manifest.layers['privacy-backend'] = { result: 'PASS', ...observed.report };
        }
        for (const layer of requested) {
          if (state.cancelled) throw new Error('Run cancelled; subsequent layers not started');
          if (!layers.includes(layer) || layer === 'mysql-it') continue;
          console.log(`Capa local: ${layer} (run ${runId})`);
          manifest.activeLayer = layer;
          manifest.layers[layer] = { result: 'RUNNING', startedAt: new Date().toISOString() };
          await json(path.join(directory, 'manifest.json'), manifest);
          if (layer === 'backend-default') {
            const combined = requested.includes('mysql-it');
            const observed = await backendRun(processes, config, directory, combined);
            manifest.layers[layer] = { result: 'PASS', tests: observed.defaultReport.tests, coverage: observed.defaultCoverage, originalExitCode: observed.originalExitCode };
            if (combined) manifest.layers['mysql-it'] = { result: 'PASS', tests: observed.itReport.tests, originalExitCode: observed.originalExitCode, defaultExecutedOnce: true };
          } else if (layer === 'frontend') manifest.layers[layer] = { result: 'PASS', ...await frontendRun(processes, directory) };
          else manifest.layers[layer] = { result: 'PASS', ...await e2eRun(processes, config, directory, layer === 'e2e-h2') };
        }
      }
    }
    manifest.result = state.cancelled ? 'CANCELLED' : 'PASS';
  } catch (error) {
    exitCode = error.exitCode || 1;
    const cause = /^[A-Z_0-9]{1,40}$/.test(error.code || '') ? error.code : 'LAYER_OR_PREREQUISITE_FAILED';
    const phase = ['SOURCE_ROOT', 'SOURCE_GIT', 'SOURCE_ANCHORS', 'SOURCE_TEMPLATE', 'SOURCE_WALK', 'SOURCE_VALIDATE', 'SOURCE_HASH'].includes(error.phase)
      ? error.phase : manifest.phase || 'RUNNER';
    console.error(`INCIDENCIA: ${cause}; fase ${phase}; detalles de payload/ruta no emitidos. Revisar prerrequisito/reporte seguro antes de un nuevo run; no retry automático.`);
    manifest.result = state.cancelled ? 'CANCELLED' : 'FAIL';
    manifest.error = { cause, phase, originalExitCode: error.exitCode ?? null, signal: error.signal ?? null, cleanupFailure: error.cleanupFailure ? 'RECORDED' : null };
    if (error.layer && error.layer !== manifest.activeLayer) {
      manifest.layers[manifest.activeLayer] = { ...manifest.layers[manifest.activeLayer], result: 'INCOMPLETO', detail: 'shared-Maven-invocation-failed-see-safe-default-report' };
      manifest.activeLayer = error.layer;
    }
    if (manifest.activeLayer) manifest.layers[manifest.activeLayer] = { ...manifest.layers[manifest.activeLayer], result: manifest.result, exitCode };
  } finally {
    manifest.incidents = processes.incidents;
    manifest.runtimeIdentities = processes.identities;
    manifest.processes = processes.history;
    exitCode = await finalizeRun({ manifest, state, originalExitCode: exitCode,
      cleanup: () => processes.cleanup(), dockerCleanup: manifest.docker ? () => dockerCleanup(processes) : null,
      privacy: async () => { validateEvidence(manifest); return privacyGate(directory); },
      persist: value => { if (config.command === 'privacy-backend') sealPrivacyLayer(value); return json(path.join(directory, 'manifest.json'), value); }, release,
      dispose: () => { clearInterval(cancelTimer); process.off('SIGINT', cancel); process.off('SIGTERM', cancel); },
      incident: phase => console.error(`INCIDENCIA finalización ${phase}: resultado incompleto, exit original conservado; sin retry de escritura ni adopción de reserva ajena.`),
    });
    if (parentControl) {
      try { if (manifest.cleanup?.verified && (!manifest.dockerCleanup || manifest.dockerCleanup.verified) && !manifest.error?.cleanupFailure) parentControl.ack('CLOSED'); }
      finally { await parentControl.receiver.close(); }
    }
    console.log(`Resultado ${manifest.result}, exit ${exitCode}; evidencia privada: reports/test-runs/${runId}`);
  }
  return exitCode;
  } finally { if (parentControl) await parentControl.receiver.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.join(root, 'scripts', 'qa.mjs')) {
  const pure = /^pure-java-(compile|test|diagnose|classpath|business-test)$/.exec(process.argv[2] ?? '');
  const execution = pure && process.argv.length === 5 && process.argv[3] === '--java-home' ? pureJava(pure[1], path.resolve(process.argv[4]))
    : process.argv[2] === 'native-safety' && process.argv.length === 5 && process.argv[3] === '--java-home' ? nativeSafety(path.resolve(process.argv[4]))
    : process.argv[2] === '--native-control-dummy' && process.argv.length === 4 ? nativeControlDummy(process.argv[3]).then(() => 0, () => { console.error('CRM_QA_DUMMY_FAILURE cause=CONTROL_OR_LIFECYCLE_INVALID'); return 2; })
    : process.argv[2] === '--owned-angular' ? ownedAngular().then(() => 0) : process.argv[2] === '--owned-node' ? ownedNode().then(() => 0) : main();
  execution.then(code => { process.exitCode = code; }).catch(error => {
    if (error.code === 'BUSINESS_RUNTIME_NOT_READY')
      console.error('INCIDENCIA BUSINESS_RUNTIME_NOT_READY: entrada sin JDK21 explícito; no reserva ni inicio de negocio');
    else if (/^(?:UNICODE_UNREPRESENTABLE|UNSUPPORTED_LAUNCHER_CHARSET|INCONSISTENT_LAUNCHER_CHARSET|JDK21_LAUNCHER_PROBE_FAILED)$/.test(error.code ?? ''))
      console.error(`INCIDENCIA ${error.code}: seleccione JDK21/entorno existente compatible; target no admitido, sin sustitución, retry ni modificación del host`);
    else console.error('INCIDENCIA: operación detenida; recurso/prerrequisito no válido, sin retry/instalación automática ni datos crudos');
    process.exitCode = 1;
  });
}
