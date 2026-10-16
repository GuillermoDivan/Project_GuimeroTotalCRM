import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pureJava } from './qa.mjs';
import { backend, root, cache, owned, environment, wrapperHome, treeDigest, shaFile, sourceSnapshot, windows } from './qa-runtime.mjs';
import { probeJavaLauncher, writeJavaArguments } from './qa-java-arguments.mjs';

// Diagnostic classification only: never an allowlist for admitting a nonempty channel.
function stderrCodes(bytes) {
  if (!bytes?.length) return [];
  const codes = new Set();
  for (const line of bytes.toString('utf8').split(/\r?\n/).filter(Boolean)) {
    if (/^OpenJDK 64-Bit Server VM warning: Sharing is only supported for boot loader classes/.test(line)) codes.add('JVM_CDS_WARNING');
    else if (/^WARNING: A Java agent has been loaded dynamically/.test(line)) codes.add('JVM_DYNAMIC_AGENT_WARNING');
    else if (/^WARNING: (If a serviceability tool is in use|If a serviceability tool is not in use|Dynamic loading of agents will be disallowed)/.test(line)) codes.add('JVM_AGENT_GUIDANCE');
    else if (/^Mockito is currently self-attaching to enable the inline-mock-maker/.test(line)) codes.add('MOCKITO_SELF_ATTACH_WARNING');
    else codes.add('UNCLASSIFIED_STDERR');
  }
  return [...codes].sort();
}

const modes = ['detector', 'auth-mail', 'regression', 'conflicts', 'capture-controls', 'wire-components', 'wire-framing', 'runtime-admission', 'runtime-diagnostics', 'perimeter-config', 'perimeter-mvc'];
export function perimeterEntries(mode) {
  const base = 'com.Guimero.GestionTotal.';
  if (mode === 'perimeter-config') return [
    { id: 'P01', className: base + 'SecurityConfigTest', method: 'corsConfigurationAllowsLocalOriginsAndExpectedMethods' },
    { id: 'P02', className: base + 'HttpPerimeterConfigTest', method: 'p02LocalPatternsAndAdversaries' },
    { id: 'P03', className: base + 'EnvironmentContractTest', method: 'mainFrontendUrlResolvesBothConsumersWithExistingLocalFallbackAndLocalOverride' },
    { id: 'P04', className: base + 'HttpPerimeterConfigTest', method: 'p04ExactCorsContract' },
  ];
  if (mode !== 'perimeter-mvc') return null;
  return ['p05PreflightAllowed', 'p06PreflightForeignOrigin', 'p07PreflightDeniedMethod', 'p08OrdinaryOptions', 'p09PublicCreation', 'p10ValidationError',
    'p11AnonymousDenied', 'p12MethodDenied', 'p13DomainNotFound', 'p14EarlyRateLimit', 'p15AuthenticatedRateLimit', 'p16AdviceRateLimit', 'p17SimpleForeignOrigin',
    'p18PublicDocsSeams', 'p19MetricsSeams', 'p20HealthSeam', 'p21UsersRoles', 'p22InvalidBearerVsAuthResolver', 'p23MetricsOptionsPrecedence', 'p24SecureHeaderFlag']
    .map((method, i) => ({ id: `P${String(i + 5).padStart(2, '0')}`, className: base + 'Controllers.HttpPerimeterMockMvcTest', method }));
}
async function dependencyHash(file) {
  const h = createHash('sha256'); for await (const chunk of createReadStream(await owned(file), { highWaterMark: 65536 })) h.update(chunk); return h.digest('hex');
}
// Intentionally no app/runtime/browser command, arbitrary selector, Maven flag or download switch.
export async function detector(javaHome, mode = 'detector') {
  if (!modes.includes(mode)) throw new Error('CLOSED_SELECTOR_ONLY');
  const perimeter = perimeterEntries(mode);
  const manifestPath = 'backend/src/test/resources/privacy-selectors.json';
  const manifests = JSON.parse(await readFile(await owned(path.join(root, manifestPath)), 'utf8'));
  const entries = mode === 'detector' ? [] : mode === 'conflicts' ? manifests['auth-mail'].filter(entry => ['A11', 'A12'].includes(entry.id)) : mode === 'wire-framing' ? manifests['wire-components'].filter(entry => entry.id === 'W07') : manifests[mode];
  const count = perimeter ? perimeter.length : mode === 'runtime-diagnostics' ? 4 : mode === 'detector' || mode === 'runtime-admission' ? 8 : mode === 'regression' ? 17 : mode === 'conflicts' ? 2 : mode === 'capture-controls' ? 3 : mode === 'wire-components' ? 7 : mode === 'wire-framing' ? 1 : 24;
  const selector = mode === 'detector' ? 'D01-D08' : mode;
  const allowedClasses = new Set(['PrivacyRuntimeDiagnosticsTest', 'PrivacyRuntimeAdmissionTest', 'PrivacySmtpWireTest', 'PrivacyWindowTest', 'Services.DiagnosticPrivacyTest', 'Security.RateLimiting.RateLimitPrivacyTest',
    'Services.AuthServiceTest', 'Services.UserServiceTest', 'Services.EmailVerificationServiceTest', 'Services.ContactNotificationServiceTest'].map(name => `com.Guimero.GestionTotal.${name}`));
  const expectedIds = mode === 'auth-mail' ? [...Array.from({ length: 18 }, (_, i) => `A${String(i + 1).padStart(2, '0')}`), ...Array.from({ length: 6 }, (_, i) => `M${String(i + 1).padStart(2, '0')}`)]
    : mode === 'regression' ? Array.from({ length: 17 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`) : mode === 'runtime-diagnostics' ? ['T01', 'T02', 'T03', 'T04'] : mode === 'runtime-admission' ? Array.from({ length: 8 }, (_, i) => `N${String(i + 1).padStart(2, '0')}`) : mode === 'capture-controls' ? ['C01', 'C02', 'M06'] : mode === 'wire-components' ? ['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07'] : mode === 'wire-framing' ? ['W07'] : ['A11', 'A12'];
  if (perimeter && JSON.stringify(entries) !== JSON.stringify(perimeter)) throw new Error('CLOSED_MANIFEST_BINDING_CHANGED');
  if (!perimeter && mode !== 'detector' && (entries.length !== count || entries.some((entry, i) => entry.id !== expectedIds[i]
    || Object.keys(entry).sort().join() !== 'className,id,method' || !allowedClasses.has(entry.className) || !/^[a-z][a-zA-Z0-9]{1,100}$/.test(entry.method))
    || new Set(entries.map(entry => `${entry.className}#${entry.method}`)).size !== count)) throw new Error('CLOSED_MANIFEST_INVALID');
  const home = await owned(wrapperHome());
  const receipt = JSON.parse(await readFile(await owned(path.join(cache, 'maven-receipt.json')), 'utf8'));
  if (receipt.treeSha256 !== (await treeDigest(home)).sha256) throw new Error('PREPARED_MAVEN_CHANGED');
  const sources = ['scripts/qa-privacy.mjs', 'scripts/qa.mjs',
    'scripts/qa-docker-read-projection.mjs', 'scripts/qa-docker-read-projection.test.mjs',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyCanaries.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyWindowTest.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacySmtpWireTest.java', 'backend/src/test/java/com/Guimero/GestionTotal/LoopbackSmtpFixture.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyRuntimePolicy.java', 'backend/src/test/java/com/Guimero/GestionTotal/PrivacyRuntimeAdmissionTest.java',
    'backend/src/test/java/com/Guimero/GestionTotal/DiagnosticPrivacyRuntimeIT.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyRuntimeDiagnostics.java', 'backend/src/test/java/com/Guimero/GestionTotal/PrivacyRuntimeDiagnosticsTest.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyDockerReadProbe.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyCanaryTest.java',
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java',
    'scripts/qa-runtime.mjs', 'scripts/qa-java-arguments.mjs', 'scripts/qa-process-ownership.mjs', 'scripts/qa-path-identity.mjs',
    'backend/pom.xml', 'backend/src/test/java/com/Guimero/GestionTotal/QaRuntimeListener.java',
    'backend/src/test/java/com/Guimero/GestionTotal/QaBoundary.java',
    'backend/src/test/resources/META-INF/services/org.junit.platform.launcher.LauncherSessionListener', manifestPath,
    'backend/src/test/java/com/Guimero/GestionTotal/PrivacyLogCapture.java', 'backend/src/test/java/com/Guimero/GestionTotal/PrivacyCase.java',
    ...['Services/DiagnosticPrivacyTest', 'Security/RateLimiting/RateLimitPrivacyTest', 'Services/AuthServiceTest', 'Services/UserServiceTest',
      'Services/EmailVerificationServiceTest', 'Services/ContactNotificationServiceTest', 'Services/TestTransactions', 'TestFixtures'].map(name => `backend/src/test/java/com/Guimero/GestionTotal/${name}.java`),
    ...['Services/AuthService', 'Services/UserService', 'Services/EmailVerificationService', 'Services/ContactService', 'Services/ContactNotificationService',
      'Services/BusinessTransactions', 'Exceptions/GlobalExceptionHandler', 'Exceptions/ApiErrorResponse', 'Security/JwtService', 'SecurityConfig',
      'Controllers/AuthController', 'Controllers/UserController', 'Security/RateLimiting/RateLimitService', 'Security/RateLimiting/RateLimitProperties',
      'Security/RateLimiting/RateLimitFilter', 'Security/RateLimiting/AuthenticatedRateLimitFilter', 'Security/RateLimiting/RateLimitResponseWriter',
      'Security/RateLimiting/RateLimitRouteResolver', 'Security/RateLimiting/RateLimitBucketStore'].map(name => `backend/src/main/java/com/Guimero/GestionTotal/${name}.java`)];
  if (perimeter) sources.push('backend/src/test/java/com/Guimero/GestionTotal/HttpPerimeterConfigTest.java',
    'backend/src/test/java/com/Guimero/GestionTotal/Controllers/HttpPerimeterMockMvcTest.java',
    'backend/src/test/java/com/Guimero/GestionTotal/SecurityConfigTest.java', 'backend/src/test/java/com/Guimero/GestionTotal/EnvironmentContractTest.java',
    'backend/src/main/resources/application.properties', 'backend/src/test/resources/application.properties', 'backend/src/test/resources/META-INF/spring.factories',
    ...['Controllers/ClientController', 'Controllers/ContactController', 'PaginationConfig', 'Security/RateLimiting/RateLimitResponseWriter', 'Security/RateLimiting/RateLimitExceededException',
      'Services/Interfaces/IUserService', 'Services/Interfaces/IClientService', 'Services/Interfaces/IContactService', 'Dtos/PageResponseDTO',
      'Dtos/Auth/LoginRequestDTO', 'Dtos/Auth/AuthTokenResponseDTO', 'Dtos/Auth/RefreshTokenRequestDTO', 'Dtos/Auth/MessageResponseDTO', 'Dtos/Auth/ResendVerificationRequestDTO', 'Dtos/Auth/VerifyEmailRequestDTO',
      'Dtos/User/CreateUserDTO', 'Dtos/User/UpdateUserDTO', 'Dtos/User/UserResponseDTO', 'Dtos/Client/CreateClientDTO', 'Dtos/Client/UpdateClientDTO', 'Dtos/Client/ClientResponseDTO',
      'Dtos/Contact/CreateContactDTO', 'Dtos/Contact/ContactResponseDTO'].map(name => `backend/src/main/java/com/Guimero/GestionTotal/${name}.java`));
  const bindings = await Promise.all([...new Set(sources)].map(async file => ({ file, sha256: await shaFile(await owned(path.join(root, file))) })));
  const publicSource = perimeter ? await sourceSnapshot() : null;
  // Compile only, offline, before generating any runtime canary. No Surefire or native privacy reports.
  await pureJava('privacy-classpath', javaHome);
  const runId = `privacy-${mode === 'detector' ? 'd' : mode}-${randomUUID()}`;
  const directory = await owned(path.join(root, 'reports', runId)); await mkdir(directory, { mode: 0o700 });
  if (mode !== 'detector') await writeFile(await owned(path.join(directory, 'manifest.json')), JSON.stringify({ selector, cases: entries }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  const env = environment(javaHome, runId);
  for (const key of Object.keys(env)) if (/^(DOCKER|TESTCONTAINERS)_/.test(key)) delete env[key];
  env.TEMP = env.TMP = env.TMPDIR = directory;
  const java = path.join(javaHome, 'bin', windows ? 'java.exe' : 'java');
  const launcher = probeJavaLauncher(java, env);
  const dependencies = (await readFile(await owned(path.join(backend, 'target', 'qa-classpath.txt')), 'utf8')).trim().split(path.delimiter);
  if (!dependencies.length || dependencies.some(file => !path.isAbsolute(file) || /spring-dotenv/.test(path.basename(file)))) throw new Error('PRIVACY_CLASSPATH_REJECTED');
  const classpath = [path.join(backend, 'target', 'test-classes'), path.join(backend, 'target', 'classes'), ...dependencies].join(path.delimiter);
  const agents = dependencies.filter(file => /[\\/]mockito-core[\\/][^\\/]+[\\/]mockito-core-[^\\/]+\.jar$/.test(file));
  if (agents.length !== 1) throw new Error('PREPARED_MOCKITO_AGENT_REQUIRED');
  const agent = await owned(agents[0]);
  const agentHash = await shaFile(agent);
  const compiled = await Promise.all(['classes', 'test-classes'].map(async name => ({ name,
    sha256: (await treeDigest(path.join(backend, 'target', name))).sha256 })));
  const dependencyBindings = [];
  if (perimeter) for (const file of dependencies) dependencyBindings.push({ file: path.relative(root, await owned(file)).replaceAll('\\', '/'), sha256: await dependencyHash(file) });
  const args = await writeJavaArguments(path.join(directory, 'arguments'), [
    '-Xshare:off', `-javaagent:${agent}`,
    '-Dspring.dotenv.enabled=false', '-Dspring.devtools.restart.enabled=false', `-Duser.home=${directory}`,
    ...(perimeter ? ['-Dspring.config.location=classpath:/application.properties'] : []),
    '-cp', classpath, 'com.Guimero.GestionTotal.PrivacyTestLauncher', ...(mode === 'detector' ? [] : [mode]),
  ], launcher);
  let result;
  try {
    result = spawnSync(java, [`@${args.file}`], { cwd: backend, env, windowsHide: true, timeout: 60000, maxBuffer: 1024 * 1024 });
  } finally { await args.close(); }
  // Neither arbitrary child channel is ever forwarded, persisted, or attached to an exception.
  let summary;
  try { summary = JSON.parse(result.stdout?.toString('utf8') ?? ''); } catch { /* Rejection below; no raw fallback. */ }
  const fields = ['schema', 'selector', 'tests', 'failed', 'skipped', 'closed', 'captureSafe', 'passed', ...(mode === 'detector' ? [] : ['cases']), ...(mode === 'runtime-diagnostics' ? ['component'] : []), ...(mode === 'perimeter-mvc' ? ['perimeter', 'captureStates'] : [])];
  const shape = summary && Object.keys(summary).sort().join() === fields.sort().join()
    && summary.schema === 1 && summary.selector === selector
    && ['tests', 'failed', 'skipped'].every(key => Number.isInteger(summary[key]) && summary[key] >= 0 && summary[key] <= 64)
    && ['closed', 'captureSafe', 'passed'].every(key => typeof summary[key] === 'boolean')
    && (mode === 'detector' || Array.isArray(summary.cases) && summary.cases.length === entries.length && summary.cases.every((entry, i) =>
      Object.keys(entry).sort().join() === 'className,id,method,status' && ['id', 'className', 'method'].every(key => entry[key] === entries[i][key])
      && ['PASS', 'FAIL', 'MISSING', ...['CONTRACT', 'MOCK_CLEANUP', 'CLEANUP', 'LOGBACK_LEAK', 'LOGBACK_INCOMPLETE', 'STREAM_REJECTED', 'DIAGNOSTIC_LEAK', 'DIAGNOSTIC_INCOMPLETE',
        ...(perimeter ? ['PERIMETER_SETUP', 'PERIMETER_CHAIN', 'PERIMETER_STATUS', 'PERIMETER_HEADERS', 'PERIMETER_CORS', 'PERIMETER_HANDLER', 'PERIMETER_ERROR_BODY'] : [])].map(code => `FAIL_${code}`)].includes(entry.status)))
    && (mode !== 'runtime-diagnostics' || summary.component && Object.keys(summary.component).sort().join() === 'comparison,defaultApi,explicitApiFixture,recordedMinimum,resourceCalls,scope'
      && summary.component.scope === 'SDK_CONFIG_ONLY_NOT_HISTORICAL_CAUSE' && /^(1\.\d+|UNKNOWN)$/.test(summary.component.defaultApi)
      && summary.component.recordedMinimum === '1.40' && summary.component.explicitApiFixture === '1.44'
      && summary.component.comparison === (summary.component.defaultApi === 'UNKNOWN' ? 'INDETERMINATE'
        : Number(summary.component.defaultApi.slice(2)) < 40 ? 'BELOW' : 'AT_OR_ABOVE') && summary.component.resourceCalls === 0)
    && (mode !== 'perimeter-mvc' || summary.captureStates && Object.keys(summary.captureStates).sort().join() === 'logging,streams'
      && Object.values(summary.captureStates).every(value => ['CLEAN', 'LEAK', 'INCOMPLETE'].includes(value))
      && summary.perimeter && Object.keys(summary.perimeter).sort().join() === 'ceiling,contextsClosed,ioBeansAbsent,layer,performed,schedulerCount,schedulersStopped'
      && summary.perimeter.ceiling === 35 && Number.isInteger(summary.perimeter.performed) && summary.perimeter.performed >= 0 && summary.perimeter.performed <= 35
      && Number.isInteger(summary.perimeter.schedulerCount) && summary.perimeter.schedulerCount >= 0 && summary.perimeter.schedulerCount <= 4
      && ['contextsClosed', 'ioBeansAbsent', 'schedulersStopped'].every(key => typeof summary.perimeter[key] === 'boolean')
      && summary.perimeter.layer === 'MOCKMVC_SECURITY_COMPONENT_WITH_AUTHORIZATION_SEAMS');
  const stable = (await Promise.all(bindings.map(async entry => entry.sha256 === await shaFile(await owned(path.join(root, entry.file)))))).every(Boolean)
    && (!perimeter || publicSource.sha256 === (await sourceSnapshot()).sha256);
  const compiledStable = (await Promise.all(compiled.map(async entry => entry.sha256 ===
    (await treeDigest(path.join(backend, 'target', entry.name))).sha256))).every(Boolean) && agentHash === await shaFile(agent);
  let dependenciesStable = true;
  for (const entry of dependencyBindings) if (entry.sha256 !== await dependencyHash(path.join(root, entry.file))) dependenciesStable = false;
  const reports = await owned(path.join(backend, 'target', 'surefire-reports'));
  let noNativeReports = false;
  try { noNativeReports = (await readdir(reports)).length === 0; } catch (failure) { if (failure.code === 'ENOENT') noNativeReports = true; else throw failure; }
  const passed = shape && summary.tests === count && summary.failed === 0 && summary.skipped === 0
    && (mode === 'detector' || summary.cases.every(entry => entry.status === 'PASS'))
    && summary.closed && summary.captureSafe && summary.passed && stable && compiledStable && dependenciesStable && noNativeReports
    && !result.error && !result.signal && result.status === 0 && result.stderr?.length === 0;
  const evidence = { schema: 1, runId, selector, result: passed ? 'PASS' : 'INCOMPLETE_OR_FAIL',
    sourceStable: stable, compiledStable, compiled, agentSha256: agentHash, noNativeReports, processClosed: result.status !== null && !result.error && !result.signal,
    observedExit: Number.isInteger(result.status) ? result.status : null,
    stderrPresent: !!result.stderr?.length, stderrBytes: result.stderr?.length ?? 0, stderrCodes: stderrCodes(result.stderr),
    termination: result.error?.code === 'ETIMEDOUT' ? 'TIMEOUT' : result.error ? 'PROCESS_ERROR' : result.signal ? 'SIGNALLED' : 'EXITED',
    summary: shape ? summary : null, bindings, ...(perimeter ? { publicSource, dependencyBindings, dependenciesStable } : {}) };
  await writeFile(await owned(path.join(directory, 'summary.json')), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(`Privacy ${mode} tests=${shape ? summary.tests : 0} result=${evidence.result} report=reports/${runId}/summary.json`);
  if (!passed && shape && mode !== 'detector') console.error(`INCIDENCIA: failed cases=${summary.cases.filter(entry => entry.status !== 'PASS').map(entry => `${entry.id}:${entry.status}`).join(',') || 'NONE'}; original failures withheld`);
  if (!passed) console.error(`INCIDENCIA: detector exit=${evidence.observedExit ?? 'unobserved'} stderrBytes=${evidence.stderrBytes} codes=${evidence.stderrCodes.join(',') || 'NONE'} termination=${evidence.termination}`);
  if (!passed) throw new Error('PRIVACY_DETECTOR_REJECTED_NO_RAW_OUTPUT');
  return evidence;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length !== 3 || !modes.includes(args[0]) || args[1] !== '--java-home' || !path.isAbsolute(args[2])) {
    console.error('INCIDENCIA: use a closed privacy mode --java-home with an existing absolute JDK21 path; no other flags.');
    process.exitCode = 1;
  } else {
    try { await detector(args[2], args[0]); }
    catch { console.error('INCIDENCIA: detector prerequisite, compilation, execution or evidence rejected; no raw output/retry.'); process.exitCode = 1; }
  }
}
