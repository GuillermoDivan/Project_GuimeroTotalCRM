import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, lstat, realpath, readdir, readFile, writeFile, stat, rename, rm } from 'node:fs/promises';
import net from 'node:net';
import { existsSync, lstatSync, realpathSync, readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { requirePhysicalPath } from './qa-path-identity.mjs';
import { sourceSnapshotFor } from './qa-source-snapshot.mjs';
import { OwnershipLedger, PROCESS_RUNNERS_PAUSED, parseCimObservation } from './qa-process-ownership.mjs';
import { requireProcessEffectsActive, DirectResources } from './qa-process-effects.mjs';
import { writeJavaArguments, probeJavaLauncher, nativeJavaVector } from './qa-java-arguments.mjs';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const backend = path.join(root, 'backend');
export const frontend = path.join(root, 'frontend');
export const cache = path.join(root, 'reports', 'tool-cache');
export const windows = process.platform === 'win32';
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const shaFile = async file => hash(await readFile(file));
export async function exists(file) { try { await stat(file); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } }
export async function owned(file) {
  const physicalRoot = await realpath(root);
  requirePhysicalPath(root, physicalRoot);
  const target = path.resolve(file);
  const relative = path.relative(root, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Output/cache must stay inside checkout');
  if (relative.split(/[\\/]/).some(segment => /[:\x00-\x1f]/.test(segment))) throw new Error('ADS/control characters rejected');
  for (let current = root; ; ) {
    try { if ((await lstat(current)).isSymbolicLink()) throw new Error('Linked output/cache ancestor rejected'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (current === target) break;
    const remaining = path.relative(current, target).split(path.sep);
    current = path.join(current, remaining[0]);
  }
  return target;
}
export async function json(file, value) {
  await owned(file);
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = await owned(`${file}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
    await owned(file);
    await rename(temporary, file);
  } finally { if (await exists(temporary)) await rm(await owned(temporary)); }
}
const fixtureValues = ['private-fixture-body-token', 'Synthetic fixture', 'secret123', 'synthetic-ddos-qa-password',
  'synthetic-password-123', 'process-password-123', 'synthetic-no-external-smtp', 'synthetic-no-smtp', 'test-password'];
export function privateValue(value) {
  const candidates = [value];
  for (let i = 0; i < candidates.length && i < 12; i++) {
    const text = candidates[i];
    if (fixtureValues.some(secret => text.toLowerCase().includes(secret.toLowerCase()))
        || /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i.test(text)
        || /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(text)
        || /(?:authorization\s*[:=]|bearer\s+|(?:password|refresh|token|email|body)\s*[:=]\s*[^\s])/i.test(text)) return true;
    const decoded = text.replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_, hex, decimal) => {
      const point = parseInt(hex || decimal, hex ? 16 : 10);
      return point <= 0x10ffff ? String.fromCodePoint(point) : '?';
    })
      .replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (decoded !== text && !candidates.includes(decoded)) candidates.push(decoded);
    try { const uri = decodeURIComponent(text); if (uri !== text && !candidates.includes(uri)) candidates.push(uri); } catch { /* invalid encoding is not interpreted */ }
    for (const match of text.matchAll(/[A-Za-z0-9+/_-]{16,}={0,2}/g)) {
      if (/^[a-f0-9]{64,128}$/i.test(match[0])) continue; // digests are evidence, not encoded fixture payloads
      const bytes = Buffer.from(match[0].replaceAll('-', '+').replaceAll('_', '/'), 'base64');
      const plain = bytes.toString('utf8');
      if (plain && /^[\x20-\x7e]+$/.test(plain) && !candidates.includes(plain)) candidates.push(plain);
    }
  }
  return false;
}
const evidenceKeys = new Set(('schema runId startedAt finishedAt os arch command dockerApiOverride layers result source snapshot head dirty inventory sha256 files file node npm java javac maven version cache archive format url sha512 lockSha256 installationSha256 installed versions revision browser playwright chromium executable executableSha256 executableId docker daemon mysqlImage minimumApi daemonId routeHost endpointKind activeLayer cleanup verified processAbsence inventoryComplete orderedPoolClose poolContexts forced residue originalExitCode exitCode signal error cause cleanupFailure reportFailures incidents at type runtimeIdentities processes pid code dockerCleanup exclusiveResourcesRemaining observed container session anonymousVolumes privacy checkedFiles policy blockedForExport tests failures errors skipped valid cases class name identity durationMs layer reason project outcome expected attempts status retry diagnostics locations line column matcher coverage scope counters missed covered ratio minimum total pct statements branches lines functions branchesTrue covered skipped buildExitCode defaultExecutedOnce detail preparation distributions preparedAt dockerProbe databaseStarted accepted cancelled closedBy phase context resources').split(/\s+/));
for (const key of ['closed', 'toolingTests', 'identities', 'backend', 'registeredResourcesClosed', 'listenerCheck', 'poolClose', 'dockerCheck', 'diagnosticScope', 'resourceId', 'controlHash', 'exited', 'streamClosed', 'disposed', 'bindings', 'closures', 'failed', 'requests', 'database']) evidenceKeys.add(key);
function rejectedEvidence(code, field = '') {
  return Object.assign(new Error('Privacy gate rejected evidence; raw values withheld'), { code, fieldHash: hash(field) });
}
export function validateEvidence(value, key = '') {
  if (key === 'disposed' && typeof value !== 'boolean') throw rejectedEvidence('EVIDENCE_DISPOSAL_INVALID', key);
  if (typeof value === 'string' && privateValue(value)) throw rejectedEvidence('EVIDENCE_PRIVATE_VALUE', key);
  if (key === 'backend' && !['not-used-mock-API', 'runtime21-own-H2-noop-mail', 'runtime21-own-MySQL-loopback-mail'].includes(value)) throw rejectedEvidence('EVIDENCE_LAYER_BINDING_INVALID', key);
  if (Array.isArray(value)) {
    if (['identities', 'runtimeIdentities'].includes(key) && value.some(item => typeof item !== 'string' || !parseIdentity(item))) throw rejectedEvidence('EVIDENCE_IDENTITY_INVALID', key);
    value.forEach(item => validateEvidence(item, key)); return;
  }
  if (value && typeof value === 'object') for (const [field, child] of Object.entries(value)) {
    if (/^(?:password|refresh|access|token|email|body|authorization)$/i.test(field)) throw rejectedEvidence('EVIDENCE_FIELD_PRIVATE', field);
    if (!evidenceKeys.has(field) && !['backend-default', 'mysql-it', 'frontend', 'e2e-mock', 'e2e-h2', 'privacy-backend', 'INSTRUCTION', 'LINE', 'BRANCH'].includes(field)
        && !(key === 'installed' && ['@angular/cli', '@angular/build', 'vitest', '@vitest/coverage-v8', '@playwright/test', 'playwright', 'playwright-core'].includes(field))) throw rejectedEvidence('EVIDENCE_FIELD_UNKNOWN', field);
    validateEvidence(child, field);
  }
}
export async function privacyGate(directory) {
  await owned(directory);
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Linked evidence rejected');
      if (entry.isDirectory()) await walk(file);
      else files.push(file);
    }
  }
  await walk(directory);
  for (const file of files) {
    const text = await readFile(await owned(file), 'utf8');
    if (file.endsWith('.json')) validateEvidence(JSON.parse(text));
    else if (!file.endsWith('.stop') || !/^(?:stop|controlled cancellation)\n$/.test(text)) throw new Error('Privacy gate rejected unstructured artifact');
  }
  return { checkedFiles: files.length, policy: 'allowlisted-summary-no-raw-fixture-payload', verified: true };
}
export async function treeDigest(directory, ignore = new Set()) {
  await owned(directory);
  const files = [];
  async function walk(dir) {
    await owned(dir);
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ignore.has(entry.name) || entry.name.startsWith('.env')) continue;
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Linked source/cache entry rejected');
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile()) files.push({ file: path.relative(directory, file).replaceAll(path.sep, '/'), sha256: await shaFile(file) });
    }
  }
  await walk(directory);
  return { sha256: hash(JSON.stringify(files)), files };
}
export async function sourceSnapshot() {
  const git = args => spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  return sourceSnapshotFor({ checkoutRoot: root, gitQuery: git });
}
export function environment(javaHome, runId, stopFile) {
  const env = {};
  const allowed = ['SystemRoot', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
    'LOCALAPPDATA', 'APPDATA', 'PATH', 'PATHEXT', 'LANG', 'LC_ALL', 'LC_CTYPE', 'DISPLAY', 'XDG_RUNTIME_DIR',
    'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH',
  ];
  for (const key of allowed) {
    const actual = Object.keys(process.env).find(candidate => candidate.toUpperCase() === key.toUpperCase());
    if (actual && process.env[actual]) env[key] = process.env[actual];
  }
  env.PATH = [javaHome && path.join(javaHome, 'bin'), path.dirname(process.execPath), env.PATH].filter(Boolean).join(path.delimiter);
  if (javaHome) env.JAVA_HOME = javaHome;
  env.MAVEN_USER_HOME = path.join(cache, 'maven');
  env.MAVEN_OPTS = '-Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -Dspring.dotenv.enabled=false -Dspring.devtools.restart.enabled=false';
  env.PLAYWRIGHT_BROWSERS_PATH = path.join(cache, 'browsers');
  env.npm_config_cache = path.join(cache, 'npm');
  env.npm_config_userconfig = path.join(cache, 'npmrc');
  env.npm_config_globalconfig = path.join(cache, 'global-npmrc');
  env.TEMP = env.TMP = env.TMPDIR = path.join(cache, 'tmp');
  env.NG_CLI_ANALYTICS = 'false';
  env.CRM_QA_RUN_ID = runId;
  if (stopFile) env.CRM_QA_STOP_FILE = stopFile;
  return env;
}
export function cmdQuote(argument) {
  if (/["%!^\r\n]/.test(argument)) throw new Error('Unsupported cmd path/argument metacharacter');
  return `"${argument}"`;
}
export function command(executable, args) {
  if (windows && /\.cmd$/i.test(executable)) {
    if (!path.isAbsolute(executable)) {
      const search = [path.dirname(process.execPath), ...(process.env.PATH || process.env.Path || '').split(path.delimiter)];
      executable = search.map(directory => path.join(directory, executable)).find(file => existsSync(file))
        ?? executable;
      if (!path.isAbsolute(executable)) throw new Error('Command script not found in process PATH');
    }
    return { executable: process.env.COMSPEC || 'cmd.exe', args: ['/d', '/s', '/c', `"${[executable, ...args].map(cmdQuote).join(' ')}"`], windowsVerbatimArguments: true };
  }
  return { executable, args, windowsVerbatimArguments: false };
}
// No arbitrary logs/errors/HTTP bodies are retained. Useful status lines are reconstructed, not regex-redacted dumps.
export function safeLine(line) {
  line = line.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
  if (privateValue(line)) return /^\s*(?:\[ERROR\]|\[WARNING\]|WARNING:|Error:)/.test(line) ? '[INCIDENCIA] Tool emitted warning/error; inspect the failing layer/prerequisite (raw payload withheld).' : null;
  const compiler = line.match(/\[ERROR\].*?([A-Za-z0-9]+\.java):\[(\d+),(\d+)\]\s*(cannot find symbol|package [A-Za-z0-9_.]+ does not exist|incompatible types)/);
  if (compiler) return `[INCIDENCIA] Compiler ${compiler[1]}:${compiler[2]}:${compiler[3]} ${compiler[4]}; no source/fixture payload retained.`;
  const dockerApi = line.match(/client version ([0-9.]+) is too old.*?Minimum supported API version is ([0-9.]+)/i);
  if (dockerApi) return `[INCIDENCIA] Docker-java client API ${dockerApi[1]} is below daemon minimum ${dockerApi[2]}; process-only measured API override required, no H2/skip fallback.`;
  if (/Mockito is currently self-attaching|dynamic.*agent|agent.*dynamic/i.test(line)) return '[INCIDENCIA] Mockito/JDK dynamic-agent warning; tests may proceed, Java agent loading policy is not changed.';
  if (/Sharing is only supported|class data sharing/i.test(line)) return '[INCIDENCIA] JDK class-data-sharing warning; coverage/Mockito instrumentation is active, no test skipped.';
  if (/^\s*(?:\[WARNING\]|\[ERROR\]|WARNING:|Error:|npm warn)|\sWARN\s/.test(line)) return '[INCIDENCIA] Tool emitted warning/error; inspect the failing layer/prerequisite (raw payload withheld).';
  const event = parseIdentity(line);
  if (event?.type === 'CRM_QA_FRONTEND_SOURCE') return null; // Only the controller may bind a captured child PID.
  if (event) return `${event.type} ${Object.entries(event.fields).map(([key, value]) => `${key}=${value}`).join(' ')}`;
  let match = line.match(/^\[INFO\] BUILD (SUCCESS|FAILURE)$/);
  if (match) return `[INFO] BUILD ${match[1]}`;
  match = line.match(/^\[INFO\] Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+)(?:, Time elapsed: ([\d.]+) s(?: -- in (com\.Guimero\.GestionTotal\.[A-Za-z0-9_.$]+))?)?$/);
  if (match) return `[INFO] Tests run: ${match[1]}, Failures: ${match[2]}, Errors: ${match[3]}, Skipped: ${match[4]}`;
  match = line.match(/^Apache Maven (3\.9\.16)(?: \([a-f0-9]+\))?$/);
  if (match) return `Apache Maven ${match[1]}`;
  match = line.match(/^Java version: (21\.[0-9.]+), vendor: [A-Za-z0-9 ._-]+, runtime: [^\r\n]+$/);
  if (match) return `Java version: ${match[1]}`;
  match = line.match(/^javac (21(?:\.[0-9]+)+)$/);
  if (match) return `javac ${match[1]}`;
  if (/^\[INFO\] --- (?:maven-)?failsafe:[0-9.]+:integration-test \([A-Za-z0-9_-]+\) @ [A-Za-z0-9_-]+ ---$/.test(line)) return 'CRM_QA_PHASE layer=mysql-it';
  if (/^\s*(?:➜\s*)?Local:\s+http:\/\/127\.0\.0\.1:4200\/?\s*$/.test(line)) return 'CRM_QA_FRONTEND port=4200';
  if (line === '11.11.0') return line;
  return null;
}
const runPattern = /^[a-zA-Z0-9-]{1,100}$/;
const numberPattern = /^\d+$/;
const digestPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9-]{36}$/;
const identitySchemas = {
  CRM_QA_RUNTIME: { run: runPattern, java: /^21$/, pid: numberPattern },
  CRM_QA_BOUNDARY: { run: runPattern, pid: numberPattern, java: /^21$/, layer: /^(default|negative|process|browser-h2|mysql-it|privacy-runtime)$/, db: /^(H2-memory|MySQL-owned)$/, mail: /^(mock-noop-loopback-owned|smtp-loopback-owned)$/ },
  CRM_QA_READY: { run: runPattern, pid: numberPattern, java: /^21$/, profile: /^(ddos-(e2e|process-qa)|crm052-privacy-real)$/, db: /^(H2|MySQL)$/ },
  CRM_QA_SESSION: { run: runPattern, pid: numberPattern, session: uuidPattern, phase: /^INTENT$/ },
  CRM_QA_PRIVACY_CASE: { run: runPattern, id: /^REAL-R(0[1-9]|10)$/, result: /^(PASS|FAIL|NOT_EXECUTED)$/ },
  CRM_QA_PRIVACY_FAILURE: { run: runPattern, phase: /^(ADMISSION|BOOTSTRAP|CASES|CLEANUP)$/ },
  CRM_QA_PRIVACY_DIAGNOSTIC: { run: runPattern,
    stage: /^(UNKNOWN|CONTROL_ADMISSION|CAPTURE_STREAMS|CAPTURE_LOGGING|MYSQL_FACTORY|MYSQL_START|MYSQL_POST_START|MYSQL_BIND|SQL_IDENTITY|SMTP_OPEN|SMTP_BIND|SPRING_PROPERTIES|SPRING_START|BEANS_READY|CASES|CLEANUP_HTTP|CLEANUP_POOLS|CLEANUP_SMTP|CLEANUP_DOCKER|CAPTURE_FINAL)$/,
    code: /^(UNCLASSIFIED|ADMISSION_REJECTED|DOCKER_API_INCOMPATIBLE|DOCKER_BAD_REQUEST|CONTAINER_START_FAILED|READINESS_TIMEOUT|SQL_IDENTITY_REJECTED|ENDPOINT_IO|IO_FAILURE|LINKAGE_FAILURE|CAPTURE_INCOMPLETE|HTTP_FAILURE|PROPERTIES_REJECTED|CLEANUP_UNVERIFIED|CAPTURE_MISSING|CAPTURE_LEAK)$/,
    type: /^(OTHER|DOCKER_BAD_REQUEST|CONTAINER_LAUNCH|ILLEGAL_STATE|SQL|SOCKET|IO|TIMEOUT|LINKAGE)$/, role: /^(PRIMARY|SECONDARY)$/ },
  CRM_QA_PRIVACY_END: { run: runPattern, tests: /^10$/, passed: /^(10|[0-9])$/, requests: /^(6[0-4]|[0-5]?[0-9])$/, capture: /^(SAFE|UNSAFE)$/, closed: /^(true|false)$/, result: /^(PASS|FAIL)$/ },
  CRM_QA_DB: { run: runPattern, type: /^MySQL$/, version: /^8\.0\.36$/, port: numberPattern, container: digestPattern },
  CRM_QA_SQL_IDENTITY: { run: runPattern, container: digestPattern, schema: /^crm052_[a-f0-9]{24}$/, uuid: uuidPattern, version: /^8\.0\.36$/ },
  CRM_QA_RESOURCE_INTENT: { run: runPattern, pid: numberPattern, kind: /^MySQL$/ },
  CRM_QA_RESOURCE: { run: runPattern, pid: numberPattern, kind: /^MySQL$/, container: digestPattern },
  CRM_QA_CONTEXT: { run: runPattern, pid: numberPattern, context: uuidPattern, phase: /^registered$/ },
  CRM_QA_CLOSED: { run: runPattern, pid: numberPattern, context: uuidPattern, pools: /^closed$/ },
  CRM_QA_CONTAINER_CLOSED: { run: runPattern, pid: numberPattern, container: digestPattern, pools: /^closed$/ },
  CRM_QA_CONTAINER_STOPPED: { run: runPattern, pid: numberPattern, container: digestPattern, phase: /^stopped$/ },
  CRM_QA_REPORT: { layer: /^(mysql-it|backend-default)$/, inventory: /^verified$/, skipped: /^0$/ },
  CRM_QA_PHASE: { layer: /^mysql-it$/ },
  CRM_QA_FRONTEND: { port: /^4200$/ },
  CRM_QA_FRONTEND_SOURCE: { run: runPattern, pid: numberPattern, port: /^4200$/ },
  CRM_QA_CONTROL: { run: runPattern, resource: runPattern, controlHash: digestPattern, receiver: numberPattern, phase: /^(BOUND|CLOSED)$/ },
  CRM_QA_DUMMY: { java: /^21$/, cpChars: numberPattern, cpHash: digestPattern, optionHash: digestPattern },
  CRM_QA_DUMMY_WAIT: { phase: /^PARTIAL$/ },
  CRM_QA_DUMMY_FAILURE: { cause: /^CONTROL_OR_LIFECYCLE_INVALID$/ },
  CRM_QA_NATIVE_RESULT: { verified: /^(true|false)$/, observedExit: /^true$/, startupFailure: /^(true|false)$/ },
  CRM_QA_BROWSER: { playwright: /^[0-9.]+$/, chromium: /^[0-9.]+$/, sha256: digestPattern, executableId: digestPattern },
  CRM_QA_DOCKER: { clientDefaultApi: /^[0-9.]+$/ },
  CRM_QA_DOCKER_FAILURE: { exception: /^[A-Za-z0-9_.]+$/ },
};
export function frontendBoundIdentity(line, run, pid) {
  return line === 'CRM_QA_FRONTEND port=4200' && typeof run === 'string' && runPattern.test(run)
    && Number.isSafeInteger(pid) && pid > 0 ? `CRM_QA_FRONTEND_SOURCE run=${run} pid=${pid} port=4200` : null;
}
export function parseIdentity(line) {
  const match = line.match(/^(CRM_QA_[A-Z_]+) ((?:[A-Za-z0-9]+=[A-Za-z0-9_.:-]+)(?: [A-Za-z0-9]+=[A-Za-z0-9_.:-]+)*)$/);
  if (!match) return null;
  const fields = Object.fromEntries(match[2].split(' ').map(pair => pair.split('=')));
  let schema = identitySchemas[match[1]];
  if (match[1] === 'CRM_QA_DOCKER' && fields.serverApi) schema = { serverApi: /^[0-9.]+$/, java: /^21$/ };
  if (match[1] === 'CRM_QA_DOCKER_FAILURE' && fields.status) schema = { status: /^\d{3}$/ };
  if (match[1] === 'CRM_QA_DOCKER_FAILURE' && fields.category) schema = { category: /^(BadRequestException|InvalidConfigurationException|NoSuchFileException|SocketException|NpipeSocketClientProviderStrategy|UnixSocketClientProviderStrategy)$/ };
  if (match[1] === 'CRM_QA_DOCKER_FAILURE' && fields.clientApi) schema = { clientApi: /^[0-9.]+$/, minimum: /^[0-9.]+$/ };
  if (!schema || match[2].split(' ').length !== Object.keys(schema).length || Object.keys(fields).length !== Object.keys(schema).length
       || Object.entries(schema).some(([key, pattern]) => !pattern.test(fields[key] || ''))) return null;
  if (match[1] === 'CRM_QA_BOUNDARY' && (fields.layer === 'privacy-runtime'
    ? fields.db !== 'MySQL-owned' || fields.mail !== 'smtp-loopback-owned' : fields.mail !== 'mock-noop-loopback-owned')) return null;
  if (match[1] === 'CRM_QA_READY' && (fields.profile === 'crm052-privacy-real' ? fields.db !== 'MySQL' : fields.db !== 'H2')) return null;
  return { type: match[1], fields: Object.fromEntries(Object.keys(schema).map(key => [key, fields[key]])) };
}

export function guardedPathSync(file) {
  const target = path.resolve(file), relative = path.relative(root, target);
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative.split(/[\\/]/).some(segment => /[:\x00-\x1f]/.test(segment))) throw new Error('Unowned path/ADS rejected before tool operation');
  requirePhysicalPath(root, realpathSync(root));
  const parts = relative.split(path.sep).filter(Boolean);
  let current = path.resolve(root);
  for (const part of ['', ...parts]) {
    current = path.join(current, part);
    try { if (lstatSync(current).isSymbolicLink()) throw new Error('Linked tool destination rejected before spawn/write'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return target;
}
export function guardToolPaths(roots = [path.join(backend, 'target'), path.join(frontend, 'dist'), path.join(frontend, '.angular'), path.join(frontend, 'coverage'),
    path.join(frontend, 'test-results'), path.join(frontend, 'playwright-report'), cache, path.join(frontend, 'node_modules')]) {
  function walk(directory) {
    guardedPathSync(directory);
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Linked tool destination rejected before spawn/write');
      if (entry.isDirectory() && entry.name !== '.bin') walk(file); // npm-generated .bin shims are not executed by this runner
    }
  }
  roots.forEach(walk);
  for (const directory of ['maven/repository', 'maven/wrapper/dists', 'java-home', 'npm', 'browsers', 'archives', 'tmp']) guardedPathSync(path.join(cache, directory));
}
let linuxTicks;
function processClock() {
  if (windows) return (BigInt(Date.now()) * 10000n + 621355968000000000n).toString();
  if (!linuxTicks) {
    const rate = spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' });
    if (rate.status !== 0 || !/^\d+$/.test(rate.stdout.trim())) throw new Error('Exact Linux process clock unavailable');
    linuxTicks = Number(rate.stdout.trim());
  }
  return BigInt(Math.floor(Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * linuxTicks)).toString();
}
function processTable() {
  if (!windows) {
    const rows = [];
    for (const name of readdirSync('/proc').filter(value => /^\d+$/.test(value))) {
      try {
        const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
        const fields = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/);
        rows.push({ pid: +name, parent: +fields[1], born: fields[19] });
      } catch (error) {
        if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error;
        rows.push({ pid: +name, parent: -1, born: 'unknown', gap: true }); // Preserve race as coverage gap, never silently drop it.
      }
    }
    return rows;
  }
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "{0}|{1}|{2}" -f $_.ProcessId,$_.ParentProcessId,$_.CreationDate.ToUniversalTime().Ticks }'], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error('Cannot inventory owned process tree; cleanup cannot be certified');
  return parseCimObservation(result.stdout || '', null, result.status).rows;
}
export function captureProcessObservation(query, clock, epoch, resolution, domain, monotonic = () => process.hrtime.bigint()) {
  const epochBefore = epoch(), before = clock(), start = monotonic();
  const rows = query();
  const after = clock(), durationNs = (monotonic() - start).toString(), epochAfter = epoch();
  const gaps = rows.filter(row => row.gap).map(() => 'COLLECTOR_GAP');
  if (epochBefore !== epochAfter) gaps.push('EPOCH_CHANGED');
  if (BigInt(after) < BigInt(before)) gaps.push('CLOCK_REVERSE');
  return { rows, complete: gaps.length === 0, gaps, durationNs, clock: { domain, epoch: epochBefore, resolution, before, after } };
}
function processObservation() {
  return captureProcessObservation(processTable, processClock,
    () => windows ? 'dotnet-utc-year1' : readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(), windows ? '10000' : '1', windows ? 'windows-utc-ticks' : 'linux-boot-ticks');
}
// Capture primitive, not a process manager. No raw channel is printed or persisted here.
export class OriginalOutputCapture {
  constructor(limit = 1024 * 1024) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16 * 1024 * 1024) throw new Error('ORIGINAL_CAPTURE_LIMIT_INVALID');
    this.limit = limit; this.bytes = 0; this.failed = false; this.failureCode = 'NONE';
    this.channels = Object.fromEntries(['stdout', 'stderr'].map(channel => [channel,
      { decoder: new TextDecoder('utf-8', { fatal: true }), chunks: [], ended: false, bytes: 0 }]));
  }
  write(channel, bytes) {
    const state = this.channels[channel];
    if (!state || state.ended || this.failed || !Buffer.isBuffer(bytes) || bytes.length > this.limit - this.bytes) {
      this.failed = true;
      if (this.failureCode === 'NONE') this.failureCode = Buffer.isBuffer(bytes) && bytes.length > this.limit - this.bytes ? 'OUTPUT_LIMIT' : 'OUTPUT_STATE';
      throw new Error('ORIGINAL_CAPTURE_INCOMPLETE');
    }
    // Reserve before copying/decoding; a rejected chunk is never accepted as a clean prefix.
    this.bytes += bytes.length; state.bytes += bytes.length;
    state.chunks.push(Buffer.from(bytes));
    try { return state.decoder.decode(bytes, { stream: true }); }
    catch { this.failed = true; this.failureCode = 'OUTPUT_UTF8'; throw new Error('ORIGINAL_CAPTURE_UTF8_INVALID'); }
  }
  end(channel) {
    if (this.failed) throw new Error('ORIGINAL_CAPTURE_INCOMPLETE');
    const state = this.channels[channel];
    if (!state || state.ended) { this.failed = true; this.failureCode = 'OUTPUT_EOF'; throw new Error('ORIGINAL_CAPTURE_EOF_INVALID'); }
    state.ended = true;
    try { return state.decoder.decode(); }
    catch { this.failed = true; this.failureCode = 'OUTPUT_UTF8'; throw new Error('ORIGINAL_CAPTURE_UTF8_INVALID'); }
  }
  text(channel) {
    const state = this.channels[channel];
    if (!state?.ended || this.failed) throw new Error('ORIGINAL_CAPTURE_NOT_COMPLETE');
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(state.chunks, state.bytes)); // RAM only.
  }
  verified() { return !this.failed && Object.values(this.channels).every(state => state.ended); }
}
export class Processes {
  #nativeResources;
  constructor(env, stopFile, adapters = {}) {
    this.env = env; this.stopFile = stopFile; this.children = new Set(); this.owned = new Map();
    this.incidents = []; this.identities = []; this.history = []; this.dockerResources = []; this.dockerInventoryFailed = false; this.dockerSessionIntents = new Set();
    this.poolContexts = new Map(); this.requiredPoolPids = new Set(); this.closedContainers = new Set(); this.resourceIntents = 0;
    this.containerStopOrder = new Map();
    this.identityInventoryComplete = true;
    this.ownership = new OwnershipLedger(env.CRM_QA_RUN_ID);
    this.ownershipDecision = { owned: [], excluded: [], uncertain: [], inventoryComplete: false };
    this.effects = { paused: () => PROCESS_RUNNERS_PAUSED, observe: processObservation, ...adapters };
    this.resources = new DirectResources({ runId: env.CRM_QA_RUN_ID, guard: owned, checkoutRoot: root, paused: this.effects.paused, ...adapters.resourceAdapters });
    this.#nativeResources = new DirectResources({ runId: env.CRM_QA_RUN_ID, guard: owned, checkoutRoot: root, paused: () => false });
  }
  cooperativeStop(descriptor) {
    if (this.#nativeResources.owns(descriptor)) return this.#nativeResources.stop(descriptor);
    return this.resources.stop(descriptor); // Private capability only; no ledger, PID discovery or caller-supplied native token.
  }
  nativeSafetySummary() { return this.#nativeResources.summary(); }
  async disposeNativeSafety() {
    const results = await Promise.allSettled(this.#nativeResources.capabilities().map(capability =>
      Promise.resolve().then(() => this.#nativeResources.dispose(capability)))); // Start every sibling before joining uncertain disposal.
    const failures = results.filter(result => result.status === 'rejected').map(result => result.reason);
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, 'Native safety disposal incomplete', { cause: failures[0] });
  }
  async startSafetyDummy(kind, scenario, javaHome, onLine = () => {}) {
    // Explicit parent-authorized exception: CLOSED targets only. No free executable/main/classpath/args and no global unhold.
    if (!['node', 'java'].includes(kind) || !['normal', 'prebound', 'partial', 'invalid', 'exit', 'replacement', 'mismatch', 'startup-error', 'reader-error', 'hook-error', 'write-error', 'java-parent', 'java-parent-mismatch', 'java-parent-startup'].includes(scenario)) throw new Error('Unknown native safety dummy');
    const registry = this.#nativeResources;
    let executable = process.execPath, args = [path.join(root, 'scripts', 'qa.mjs'), '--native-control-dummy', scenario], argumentFile;
    let cp, optionHash, launcher;
    if (kind === 'java') {
      if (!javaHome) throw new Error('Native Java requires selected existing JDK21');
      const dependencies = (await readFile(await owned(path.join(backend, 'target', 'qa-classpath.txt')), 'utf8')).trim();
      if (!dependencies || dependencies.split(path.delimiter).some(file => /spring-dotenv/.test(path.basename(file)))) throw new Error('Native classpath must be complete and dotenv absent');
      const complete = [path.join(backend, 'target', 'test-classes'), path.join(backend, 'target', 'classes'), dependencies].join(path.delimiter);
      cp = complete;
      while (cp.length < 65497) cp += path.delimiter + complete; // Repeat COMPLETE blocks; no original entries removed or paths shortened.
      executable = path.join(javaHome, 'bin', windows ? 'java.exe' : 'java');
      launcher = probeJavaLauncher(executable, this.env);
      const option = nativeJavaVector(launcher.encoding); optionHash = hash(option);
      argumentFile = await writeJavaArguments(path.join(cache, 'j', hash(this.env.CRM_QA_RUN_ID).slice(0, 12), 'args'), [
        `-Dqa.safety.option=${option}`, '-cp', cp, 'com.Guimero.GestionTotal.QaDirectShutdown', 'native-control-dummy', scenario,
      ], launcher);
      args = [`@${argumentFile.file}`];
    }
    if (scenario === 'startup-error') executable = path.join(cache, 'tmp', 'nonexistent-native-dummy-' + randomUUID() + (windows ? '.exe' : ''));
    try {
      const launched = await this.#start(executable, args, kind === 'java' ? backend : root, onLine, { controlled: true, registry,
        prime: scenario === 'prebound' ? 'stop' : scenario === 'partial' ? 'partial' : scenario === 'invalid' ? 'wrong' : null,
        failStage: ['reader-error', 'hook-error'].includes(scenario) ? scenario : null });
      return { ...launched, classpathChars: cp?.length ?? null, classpathHash: cp ? hash(cp) : null, optionHash, launcher,
        control: registry.binding(launched.capability), done: launched.done.finally(() => argumentFile?.close()) };
    } catch (primary) { if (argumentFile) try { await argumentFile.close(); } catch (secondary) { primary.cleanupFailure ??= secondary; } throw primary; }
  }
  expectPoolJvm(pid) { this.requiredPoolPids.add(pid); }
  observeIdentity(line) {
    const event = parseIdentity(line);
    if (!event || event.fields.run !== this.env.CRM_QA_RUN_ID) return;
    const pid = +event.fields.pid;
    // Called only from the stdout/stderr installed on our captured direct child stream.
    if (event.type === 'CRM_QA_CONTEXT') {
      this.requiredPoolPids.add(pid);
      this.poolContexts.set(event.fields.context, { pid, context: event.fields.context, closed: false });
    }
    if (event.type === 'CRM_QA_CLOSED') {
      const context = this.poolContexts.get(event.fields.context);
      if (context?.pid === pid) context.closed = true;
    }
    if (event.type === 'CRM_QA_RESOURCE_INTENT') { this.resourceIntents++; this.requiredPoolPids.add(pid); }
    if (event.type === 'CRM_QA_CONTAINER_CLOSED') this.closedContainers.add(event.fields.container);
    if (event.type === 'CRM_QA_CONTAINER_STOPPED') this.containerStopOrder.set(event.fields.container, this.closedContainers.has(event.fields.container));
  }
  poolEvidence() {
    const contexts = [...this.poolContexts.values()];
    const orderedPoolClose = this.requiredPoolPids.size === 0 ? 'NOT_APPLICABLE' : [...this.requiredPoolPids].every(pid => contexts.some(context => context.pid === pid)
      && contexts.filter(context => context.pid === pid).every(context => context.closed));
    return { orderedPoolClose, poolContexts: contexts };
  }
  observeDocker(line) {
    const event = parseIdentity(line);
    if (event?.type === 'CRM_QA_SESSION' && event.fields.run === this.env.CRM_QA_RUN_ID) { this.dockerSessionIntents.add(event.fields.session); return; }
    const match = line.match(/^CRM_QA_RESOURCE .* container=([a-f0-9]{64})$/);
    if (!match) return;
    const result = spawnSync('docker', ['inspect', '--format', '{{json .}}', match[1]], { env: this.env, encoding: 'utf8', windowsHide: true });
    try {
      if (result.status !== 0) throw new Error('Own Docker resource inventory unavailable');
      const inspected = JSON.parse(result.stdout);
      if (inspected.Config.Labels['crm.qa.run'] !== this.env.CRM_QA_RUN_ID) throw new Error('Docker ownership label mismatch');
      const session = inspected.Config.Labels['org.testcontainers.sessionId'];
      const volumes = (inspected.Mounts || []).filter(mount => mount.Type === 'volume' && /^[a-f0-9]{64}$/.test(mount.Name || '')).map(mount => mount.Name);
      const existing = this.dockerResources.find(resource => resource.container === match[1]);
      const validSession = /^[a-f0-9-]{36}$/.test(session || '') ? session : null;
      if (!existing) this.dockerResources.push({ container: match[1], session: validSession, anonymousVolumes: volumes });
      else { if (existing.session !== validSession) throw new Error('Own container session changed'); existing.anonymousVolumes = [...new Set([...existing.anonymousVolumes, ...volumes])]; }
    } catch {
      this.dockerInventoryFailed = true;
      console.error('INCIDENCIA: own Docker inventory failed; payload withheld, cleanup scope cannot be certified');
    }
  }
  inventory() {
    requireProcessEffectsActive(this.effects.paused());
    const snapshot = this.effects.observe(), table = snapshot.rows;
    this.ownershipDecision = this.ownership.observe(table, snapshot.clock, snapshot);
    this.owned = new Map(this.ownershipDecision.owned.map(row => [row.pid, row.born]));
    return table;
  }
  async start(executable, args, cwd, onLine = () => {}, { controlled = false, originalOutput } = {}) {
    if (PROCESS_RUNNERS_PAUSED) throw Object.assign(new Error('P0 process runners paused pending independent safety review'), { code: 'PROCESS_SAFETY_REVIEW_REQUIRED' });
    if (originalOutput !== undefined && !(originalOutput instanceof OriginalOutputCapture)) throw new Error('ORIGINAL_CAPTURE_REQUIRED');
    return this.#start(executable, args, cwd, onLine, { controlled, originalOutput });
  }
  async #start(executable, args, cwd, onLine, { controlled, registry = this.resources, prime, failStage, originalOutput } = {}) {
    if (this.stopping) throw new Error('Owned process manager is stopping; no new child after cancellation/cleanup');
    guardToolPaths();
    guardedPathSync(cwd);
    const inside = file => { const relative = path.relative(root, file); return !relative.startsWith('..') && !path.isAbsolute(relative); };
    if (path.isAbsolute(executable) && inside(executable)) guardedPathSync(executable);
    for (let i = 0; i < args.length; i++) {
      const argumentsToCheck = ['-cp', '-classpath'].includes(args[i - 1]) ? args[i].split(path.delimiter)
        : args[i].startsWith('@') ? [args[i].slice(1)] : [args[i]];
      for (const argument of argumentsToCheck) if (path.isAbsolute(argument) && inside(argument)) guardedPathSync(argument);
    }
    const adapted = command(executable, args);
    const controlDirectory = await owned(path.join(cache, 'tmp', this.env.CRM_QA_RUN_ID));
    await mkdir(controlDirectory, { recursive: true });
    const capability = await registry.prepare(path.join(controlDirectory, `${randomUUID()}.ctl`), controlled);
    if (prime) await registry.prime(capability, prime);
    if (this.stopping) { await registry.dispose(capability); throw new Error('Owned process manager stopped during preparation; no new child'); }
    let text = '', outputFailed = false;
    const output = originalOutput ?? new OriginalOutputCapture(16 * 1024 * 1024);
    const buffers = { stdout: '', stderr: '' };
    const childEnvironment = { ...this.env };
    for (const key of ['CRM_QA_STOP_FILE', 'CRM_QA_CONTROL_RESOURCE', 'CRM_QA_CONTROL_HASH', 'CRM_QA_CHECKOUT_ROOT']) delete childEnvironment[key];
    const launched = await registry.launch(capability, binding => spawn(adapted.executable, adapted.args, { cwd, env: { ...childEnvironment, ...binding }, shell: false, windowsHide: true,
      windowsVerbatimArguments: adapted.windowsVerbatimArguments, detached: false, stdio: ['ignore', 'pipe', 'pipe'] }), (child, acknowledge) => {
    this.children.add(child);
    child.on('close', (code, signal) => {
      this.children.delete(child);
      this.history.push({ executable: path.basename(executable), pid: child.pid, code, signal, finishedAt: new Date().toISOString() });
    });
    if (failStage) { child.stdout.resume(); child.stderr.resume(); throw new Error('Native dummy ' + failStage + ' setup failure'); }
    const linesFrom = (channel, decoded, eof = false) => {
      if (outputFailed || output.failed) return; // No protocol/observer authority after irreversible capture failure.
      buffers[channel] += decoded;
      const lines = buffers[channel].split(/\r?\n/); buffers[channel] = lines.pop();
      if (eof && buffers[channel]) { lines.push(buffers[channel]); buffers[channel] = ''; }
      for (const line of lines) {
        const normalized = line.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
        acknowledge(normalized); // Bound to THIS registered child stream, before safe export/user callback.
        const safe = safeLine(normalized);
        if (safe) {
          text += safe + '\n'; console.log(safe);
          if (safe.startsWith('CRM_QA_')) this.identities.push(safe);
          const frontendSource = frontendBoundIdentity(safe, this.env.CRM_QA_RUN_ID, child.pid);
          if (frontendSource) this.identities.push(frontendSource);
          this.observeIdentity(safe);
          this.observeDocker(safe);
          onLine(safe);
          if (safe.startsWith('[INCIDENCIA]')) this.incidents.push({ at: new Date().toISOString(), type: 'tool-warning-error' });
        }
      }
    };
    const captureFailure = () => {
      if (outputFailed) return;
      outputFailed = true;
      buffers.stdout = ''; buffers.stderr = ''; // Pending prefixes are not complete evidence; never promote them at EOF.
      const cause = ['OUTPUT_LIMIT', 'OUTPUT_STATE', 'OUTPUT_UTF8', 'OUTPUT_EOF'].includes(output.failureCode) ? output.failureCode : 'OUTPUT_STREAM_ERROR';
      this.incidents.push({ at: new Date().toISOString(), type: 'original-output-incomplete', cause, counters: { total: output.bytes } });
      console.error(`INCIDENCIA: original process capture incomplete cause=${cause} bytes=${output.bytes}; no clean prefix or raw export; cooperative stop requested`);
      // Same captured capability; no PID/tree/signal fallback. Keep the failure even after orderly close.
      void registry.stop(capability).catch(() => { this.identityInventoryComplete = false; });
    };
    for (const channel of ['stdout', 'stderr']) {
      child[channel].on('data', bytes => { if (outputFailed) return; try { linesFrom(channel, output.write(channel, bytes)); } catch { captureFailure(); } });
      child[channel].once('end', () => { if (outputFailed) return; try { linesFrom(channel, output.end(channel), true); } catch { captureFailure(); } });
      child[channel].once('error', captureFailure);
    }
    });
    return { ...launched, done: launched.done.then(result => {
      if (outputFailed || !output.verified()) throw new Error('ORIGINAL_PROCESS_CAPTURE_INCOMPLETE');
      // Legacy callers did not request an original-output oracle; do not retain their raw bytes
      // through the registry's closed ChildProcess. Explicit privacy captures stay available in RAM.
      if (!originalOutput) for (const state of Object.values(output.channels)) state.chunks.length = 0;
      return { ...result, text };
    }) };
  }
  async run(executable, args, cwd, onLine) {
    const result = await (await this.start(executable, args, cwd, onLine)).done;
    if (result.code !== 0) {
      const error = new Error(`${path.basename(executable)} exited ${result.code ?? result.signal}; layer stopped. Check prerequisite/report; retry only as a new run.`);
      error.exitCode = result.code || 1; error.signal = result.signal; throw error;
    }
    return result;
  }
  async cleanup() {
    this.stopping = true;
    if (!this.cleanupPromise) this.cleanupPromise = this.cleanupOwned();
    return this.cleanupPromise;
  }
  async cleanupOwned() {
    if (this.effects.paused()) return { verified: false, processAbsence: false, inventoryComplete: false,
      orderedPoolClose: 'NOT_CONFIRMED', forced: false, residue: [], detail: 'P0 cleanup suspended; no inspection or signal issued' };
    let stopWriteFailed = false;
    const stopRequests = this.resources.capabilities().map(capability => Promise.resolve().then(() => this.cooperativeStop(capability))
      .catch(() => { stopWriteFailed = true; })); // Initiate ALL siblings before joining any uncertain STOP.
    // No process signal: cooperative receivers close only resources they created.
    const deadline = Date.now() + 15000;
    while (this.children.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 200));
    const disposeRequests = this.resources.capabilities().map(capability => Promise.resolve().then(() => this.resources.dispose(capability))
      .catch(() => { stopWriteFailed = true; })); // Eligible sibling disposal is independent of another resource's pending IO.
    let cleanupTimer;
    try { await Promise.race([Promise.all([...stopRequests, ...disposeRequests]), new Promise(resolve => {
      cleanupTimer = setTimeout(() => { stopWriteFailed = true; resolve(); }, Math.max(0, deadline - Date.now()));
    })]); } finally { clearTimeout(cleanupTimer); } // Observation only: retained operations/FDs remain UNKNOWN after expiry.
    const scoped = this.resources.summary();
    const residue = scoped.resources.filter(resource => !resource.verified).map(resource => resource.resourceId);
    const forced = false;
    const processAbsence = scoped.registeredResourcesClosed; // Registered scope ONLY, never a global polling assertion.
    const inventoryComplete = this.identityInventoryComplete;
    const pools = this.poolEvidence();
    let listenerCheck = 'NOT_APPLICABLE';
    if (this.listenerPorts?.length) {
      try { await (this.effects.listenerProbe ?? freePorts)(this.listenerPorts); listenerCheck = 'CLOSED'; } catch { listenerCheck = 'UNCONFIRMED'; }
    }
    return { verified: processAbsence && inventoryComplete && pools.orderedPoolClose !== false && !stopWriteFailed && listenerCheck !== 'UNCONFIRMED',
      processAbsence, inventoryComplete, ...pools, ...scoped, listenerCheck, poolClose: pools.orderedPoolClose, dockerCheck: this.expectMysql ? 'SEPARATE_ID_CHECK_REQUIRED' : 'NOT_APPLICABLE', forced, residue };
  }
}
export async function freePorts(ports) {
  for (const port of ports) for (const host of ['127.0.0.1', '::1']) {
    await new Promise((resolve, reject) => {
      const server = net.createServer();
      server.once('error', error => {
        if (host === '::1' && ['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error.code)) resolve();
        else reject(new Error(`Fixture port ${port}/${host} unavailable (${error.code}); stop your own conflicting service or use another checkout/run. No reuse/kill performed.`));
      });
      server.listen({ port, host, ipv6Only: true }, () => server.close(resolve));
    });
  }
}
export function wrapperHome() {
  const url = 'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.16/apache-maven-3.9.16-bin.zip';
  let code = 0;
  for (const character of url) code = (Math.imul(code, 31) + character.charCodeAt(0)) >>> 0;
  return path.join(cache, 'maven', 'wrapper', 'dists', 'apache-maven-3.9.16', windows ? hash(url) : code.toString(16));
}
export function wrapper() { return windows ? { executable: path.join(backend, 'mvnw.cmd'), args: [] } : { executable: 'sh', args: [path.join(backend, 'mvnw')] }; }
export function mavenArgs(args) {
  return [...wrapper().args, '-B', '-ntp', '-s', path.join(cache, 'settings.xml'), '-gs', path.join(cache, 'settings.xml'),
    `-Dmaven.repo.local=${path.join(cache, 'maven', 'repository')}`, ...args];
}
export async function javaPreflight(home, processes, adapter) {
  requireProcessEffectsActive(adapter?.paused ?? PROCESS_RUNNERS_PAUSED);
  if (adapter) return adapter.spawn(); // injected pure test only; default production still goes through the same first gate
  if (!home) throw new Error('Select an existing JDK 21 with --java-home <path> or process JAVA_HOME. No JDK is installed automatically.');
  const real = await realpath(home).catch(() => { throw new Error('JDK directory absent; provide existing JDK 21'); });
  for (const tool of ['java', 'javac']) {
    const executable = path.join(real, 'bin', tool + (windows ? '.exe' : ''));
    if (!await exists(executable)) throw new Error(`JDK ${tool} absent; provide a full JDK 21`);
    // Version probe is small and contains no fixture credentials; not persisted raw.
    const probe = spawnSync(executable, ['-version'], { env: processes.env, encoding: 'utf8', windowsHide: true });
    const output = (probe.stdout || '') + (probe.stderr || '');
    const match = output.match(tool === 'java' ? /version "(\d+)(?:\.([^"\s]+))?/ : /javac (\d+)(?:\.([^\s]+))?/);
    if (probe.status !== 0 || !match || +match[1] !== 21) throw new Error(`${tool} runtime must be exactly major 21; select JDK 21 only for this process before tests/DB`);
    processes.versions ??= {};
    processes.versions[tool] = match[0].replace('version ', '').replaceAll('"', '');
  }
}
export async function nodePreflight(processes, adapter) {
  requireProcessEffectsActive(adapter?.paused ?? PROCESS_RUNNERS_PAUSED);
  if (adapter) return adapter.spawn();
  if (process.versions.node !== '24.14.1') throw new Error('Supported Node version: 24.14.1; select an existing installation, no auto-install');
  const adapted = command(windows ? 'npm.cmd' : 'npm', ['--version']);
  const probe = spawnSync(adapted.executable, adapted.args, { env: processes.env, encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: adapted.windowsVerbatimArguments });
  if (probe.status !== 0 || probe.stdout.trim() !== '11.11.0') throw new Error('Supported npm version: 11.11.0; select it in process PATH, no dependency upgrades');
  return { node: process.versions.node, npm: probe.stdout.trim() };
}
export async function mavenPreflight(processes) {
  requireProcessEffectsActive();
  guardToolPaths();
  const home = wrapperHome();
  const receiptFile = path.join(cache, 'maven-receipt.json');
  if (!await exists(receiptFile) || !await exists(path.join(home, 'bin', windows ? 'mvn.cmd' : 'mvn'))) throw new Error('Own Maven cache not prepared. Run: node scripts/qa.mjs prepare --downloads --java-home <jdk21>');
  const receipt = JSON.parse(await readFile(await owned(receiptFile), 'utf8'));
  if (receipt.treeSha256 !== (await treeDigest(home)).sha256) throw new Error('Prepared Maven cache changed; do not execute. Preserve it for diagnosis and prepare a clean own checkout/cache.');
  const result = await processes.run(wrapper().executable, mavenArgs(['--version']), backend);
  if (!result.text.includes('Apache Maven 3.9.16') || !/Java version: 21\./.test(result.text)) throw new Error('Wrapper must execute Maven 3.9.16 using JDK 21');
  return { version: '3.9.16', cache: 'reused-extracted-tree-checked-not-archive-recertified', archive: receipt.distribution };
}
