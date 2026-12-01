import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import path from 'node:path';
import { readFile, mkdir, mkdtemp, rm, open, writeFile, realpath, lstat, unlink, rename } from 'node:fs/promises';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { OriginalOutputCapture } from './qa-runtime.mjs';

// Evaluates original operator functions with injected in-memory Docker only.
// No native process/server/container/SQL/SMTP/JMX or fake native cleanup PASS.
const script = await readFile(new URL('./local-stack.mjs', import.meta.url), 'utf8');
const marker = script.lastIndexOf('\nmain().catch');
assert.ok(marker > 0, 'Operator footer must remain explicit; never execute main by accident');
const body = script.slice(0, marker).replace(/^import .*;\r?\n/gm, '').replace(/^const root=.*;\r?$/m, 'const root=fixtureRoot;');
assert.equal(body.includes('import.meta'), false);

async function harness(t, program, initialEnv = {}, options = {}) {
  const root = await mkdtemp(path.join(await realpath(new URL('../reports/', import.meta.url)), 'qa058-operator-unit-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const calls = [], messages = [], children = [], timers = [], handlers = {};
  function complete(child, reply = {}) {
    for (const channel of ['stdout', 'stderr']) {
      for (const chunk of reply[channel] || []) child[channel].write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      if (reply.missingEof === channel) child[channel].destroy(); else child[channel].end();
    }
    setImmediate(() => child.emit('close', reply.code ?? 0, reply.signal ?? null));
  }
  const spawn = (executable, args, options) => {
    assert.equal(executable, 'docker');calls.push([...args]);
    const child = new EventEmitter();child.pid = 777;child.stdout = new PassThrough();child.stderr = new PassThrough();child.kills = [];child.environment = options.env;
    child.kill = signal => { child.kills.push(signal);return true; };children.push(child);
    const reply = program(args);
    if (!reply?.hold) setImmediate(() => complete(child, reply || {}));
    return child;
  };
  const context = vm.createContext({ fixtureRoot: root, path, randomUUID, randomBytes, createHash,
    mkdir, open, readFile, writeFile, realpath, lstat, unlink, rename, spawn,
    net: { createServer() { throw new Error('No native listener in unit layer'); } },
    http: options.http || { request() { throw new Error('No HTTP request fixture installed'); } },
    localEndpoint(value) { if (!options.mockDaemon) throw new Error('No daemon discovery in unit layer');assert.equal(value, 'unix:///synthetic/docker.sock');return { kind: 'unix' }; },
    async validateDockerSelection(value) { if (!options.mockDaemon) throw new Error('No daemon discovery in unit layer');assert.equal(value, 'unix:///synthetic/docker.sock');return { kind: 'unix', endpoint: value }; },
    OriginalOutputCapture, structuredClone,
    process: { env: initialEnv, argv: options.argv || ['node', 'local-stack.mjs'], versions: { node: '24.14.1' }, once(name, fn) { handlers[name] = fn; } },
    console: { error: value => messages.push(String(value)), log: value => messages.push(String(value)) },
    setTimeout(fn, ms) { const timer = { fn, ms, cleared: false };timers.push(timer);return timer; }, clearTimeout(timer) { timer.cleared = true; },
  });
  vm.runInContext(body + '\nglobalThis.operator={docker,purgeLogs,inventory,cleanup,own,commandCapture,cancel,verifyPublication,publishedHttp,composeArgs,verifyLowMemoryProfile,lowMemoryOverride,parseUpOptions,main};', context);
  return { root, operator: context.operator, calls, messages, children, timers, handlers, complete };
}

test('low-memory profile is applied only to its own run', async t => {
  const h = await harness(t, () => ({}));
  const base = { project: 'crm-fixture', run: 'synthetic', dbPort: null };
  assert.equal(h.operator.composeArgs(base, 'create').some(x => String(x).endsWith('low-memory.yaml')), false);
  const args = h.operator.composeArgs({ ...base, lowMemory: true }, 'create');
  assert.equal(args.filter(x => String(x).endsWith('low-memory.yaml')).length, 1);
  assert.equal(args.at(-1), 'create');
});

test('up options combine low-memory with a valid private DB port and reject invalid input', async t => {
  const h = await harness(t, () => ({}));
  const parsed = h.operator.parseUpOptions(['--low-memory', '--db-port', '13306']);
  assert.equal(parsed.lowMemory, true);assert.equal(parsed.dbPort, 13306);
  const defaultRun = h.operator.parseUpOptions([]);
  assert.equal(defaultRun.lowMemory, false);assert.equal(defaultRun.dbPort, undefined);
  for (const args of [['--low-memory', '--low-memory'], ['--db-port'], ['--db-port', '3306'], ['--db-port', '8080'], ['--db-port', 'no'], ['--unknown']]) {
    assert.throws(() => h.operator.parseUpOptions(args));
  }
});

test('cleanup remains available when a low-memory profile is missing or changed', async t => {
  const h = await harness(t, () => ({}));
  const state = { run: 'synthetic', lowMemory: true };
  await h.operator.verifyLowMemoryProfile(state, 'down');
  await h.operator.verifyLowMemoryProfile(state, 'reset');
  await assert.rejects(h.operator.verifyLowMemoryProfile(state, 'up'));
  const directory = path.join(h.root, 'reports', 'local-stack', state.run);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'low-memory.yaml'), 'changed');
  await h.operator.verifyLowMemoryProfile(state, 'down');
  await assert.rejects(h.operator.verifyLowMemoryProfile(state, 'up'), error => error.code === 'LOW_MEMORY_PROFILE_CHANGED');
});

test('low-memory mysql health check uses a private temporary credentials file and removes it', async t => {
  const h = await harness(t, () => ({}));
  assert.match(h.operator.lowMemoryOverride, /mktemp \/dev\/shm\/crm-health\./);
  assert.match(h.operator.lowMemoryOverride, /umask 077/);
  assert.match(h.operator.lowMemoryOverride, /trap .*rm -f/);
});

test('original Docker wrapper retains split UTF8 and announces stderr even for native exit zero without payload forwarding', async t => {
  const secret = 'synthetic-canary@example.invalid';
  const h = await harness(t, () => ({ stdout: [Buffer.from([0xc3]), Buffer.from([0xa1])], stderr: [secret] }));
  assert.equal(await h.operator.docker(['version']), 'á');
  assert.equal(h.operator.commandCapture.last.nativeExit, 0);assert.equal(h.operator.commandCapture.last.captureComplete, true);
  assert.equal(h.operator.commandCapture.last.stderrBytes, Buffer.byteLength(secret));assert.equal(h.operator.commandCapture.last.category, 'UNCLASSIFIED');
  assert.ok(h.messages.some(x => x.includes('exit pending')));assert.ok(h.messages.some(x => x.includes('nativeExit=0')));
  assert.ok(h.messages.every(x => !x.includes(secret)));assert.ok(h.timers.every(x => x.cleared));
});

test('operator allowlist preserves case-insensitive Windows tool discovery but excludes business and debug inputs', async t => {
  const infrastructure = { ProgramFiles: 'tool-directory', 'ProgramFiles(x86)': 'tool-directory-x86', ProgramW6432: 'tool-directory-64', pRoGrAmDaTa: 'tool-data-directory' };
  const forbidden = { DB_PASSWORD: 'synthetic-private', MAIL_HOST: 'synthetic-host', JAVA_TOOL_OPTIONS: 'synthetic-option', NODE_OPTIONS: 'synthetic-option', DEBUG: 'synthetic-debug' };
  const h = await harness(t, () => ({ stdout: ['version'] }), { ...infrastructure, ...forbidden });
  await h.operator.docker(['compose', 'version']);const env = h.children[0].environment;
  for (const [key, value] of Object.entries(infrastructure)) assert.equal(env[key], value);
  for (const key of Object.keys(forbidden)) assert.equal(Object.hasOwn(env, key), false);
});

for (const mode of ['truncated-utf8', 'overflow', 'missing-eof']) test(`original Docker wrapper rejects ${mode} without a clean prefix`, async t => {
  const h = await harness(t, () => mode === 'overflow' ? { stdout: [Buffer.alloc(16 * 1024 * 1024 + 1)] }
    : mode === 'missing-eof' ? { stdout: ['partial'], missingEof: 'stderr' } : { stdout: [Buffer.from([0xc3])] });
  await assert.rejects(h.operator.docker(['version']), error => error.code === 'DOCKER_COMMAND_FAILED' && error.nativeExit === 0);
  assert.equal(h.operator.commandCapture.last.captureComplete, false);
  assert.equal(h.operator.commandCapture.last.captureCode, mode === 'overflow' ? 'OUTPUT_LIMIT' : mode === 'truncated-utf8' ? 'OUTPUT_UTF8' : 'NONE');
  assert.ok(h.messages.every(x => !x.includes('partial')));
});

test('deadline signals only captured mock child and does not resolve until its real mocked close event', async t => {
  const h = await harness(t, () => ({ hold: true }));let settled = false;
  const running = h.operator.docker(['version'], { timeout: 19 }).then(() => { settled = true; }, error => { settled = true;return error; });
  h.timers[0].fn();assert.deepEqual(h.children[0].kills, ['SIGINT']);assert.equal(settled, false);
  h.complete(h.children[0]);const error = await running;assert.equal(error.code, 'DOCKER_COMMAND_FAILED');assert.equal(error.timedOut, true);
  assert.equal(h.operator.commandCapture.last.captureComplete, true);
});

async function ownedFixture(t, options = {}) {
  const state = { schema: 2, scope: 'LOCAL_ONLY_NOT_QA_PASS', networkPolicy: 'LOCAL_BRIDGE_EGRESS', versions: { operator: 2 }, daemon: { id: 'unit-daemon' }, run: randomUUID(), owner: randomUUID(), applicationImage: 'sha256:' + 'b'.repeat(64), containers: [], networks: [], volumes: [] };
  state.project = 'crm057-' + state.run.replaceAll('-', '');state.database = 'crm057_' + state.run.replaceAll('-', '');
  const labels = service => ({ 'crm.local.stack': 'CRM-057', 'crm.local.run': state.run, 'crm.local.owner': state.owner,
    'com.docker.compose.project': state.project, 'com.docker.compose.service': service });
  const apiId = 'a'.repeat(64), jobId = 'c'.repeat(64), volumes = new Set(['db', 'api-secrets', 'operational-logs'].map(x => state.project + '_' + x));
  const containers = new Map();
  containers.set(apiId, { Id: apiId, Image: state.applicationImage, Config: { User: '10001:10001', Labels: labels('api'), Env: [
    'SPRING_PROFILES_ACTIVE=local-migrated', 'DB_USERNAME=crm_local', `DB_URL=jdbc:mysql://127.0.0.1:3306/${state.database}?useSSL=false&allowPublicKeyRetrieval=true&connectTimeout=5000&socketTimeout=10000`,
    'SPRING_CONFIG_IMPORT=configtree:/run/crm-secrets/', 'SPRING_CONFIG_ADDITIONAL_LOCATION=file:/opt/crm/local.properties' ] },
    Mounts: [{ Type: 'volume', Name: state.project + '_api-secrets', Destination: '/run/crm-secrets', RW: false }, { Type: 'volume', Name: state.project + '_operational-logs', Destination: '/var/lib/crm-operational', RW: true }],
    HostConfig: {}, State: { Status: options.active ? 'running' : 'exited', Running: !!options.active, ExitCode: 0 } });
  const mysqlId = 'd'.repeat(64), mailId = 'f'.repeat(64), networkId = 'e'.repeat(64), networkName = state.project + '_local';
  const expectedPorts = { '8080/tcp': [{ HostIp: '127.0.0.1', HostPort: '8080' }], '8025/tcp': [{ HostIp: '127.0.0.1', HostPort: '8025' }] };
  if (options.dbPort) { state.dbPort = options.dbPort;expectedPorts['3306/tcp'] = [{ HostIp: '127.0.0.1', HostPort: String(options.dbPort) }]; }
  const network = { Id: networkId, Name: networkName, Driver: 'bridge', Internal: false, Labels: { ...labels('network'), 'com.docker.compose.network': 'local' } };
  if (options.publication) {
    containers.get(apiId).HostConfig = { NetworkMode: 'container:' + mysqlId, PortBindings: {} };
    containers.set(mailId, { Id: mailId, Image: 'sha256:' + 'f'.repeat(64), Config: { Labels: labels('mail') }, HostConfig: { NetworkMode: 'container:' + mysqlId, PortBindings: {} }, State: { Status: 'created', ExitCode: 0 } });
    containers.set(mysqlId, { Id: mysqlId, Image: 'sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964', Config: { Labels: labels('mysql'), Env: ['MYSQL_DATABASE=' + state.database, 'MYSQL_USER=crm_local', 'MYSQL_PASSWORD_FILE=/run/secrets/DB_PASSWORD'] },
      HostConfig: { NetworkMode: networkName, PortBindings: structuredClone(expectedPorts) }, NetworkSettings: { Networks: {}, Ports: {} }, State: { Status: 'created', Running: false, ExitCode: 0 } });
  }
  let h;
  const program = args => {
    let output = '';
    if (args[0] === 'context') output = 'unix:///synthetic/docker.sock';
    else if (args[0] === 'info') output = JSON.stringify({ OSType: 'linux', ID: 'unit-daemon', ServerVersion: 'unit-only' });
    else if (args[0] === 'ps') { const idFilter = args.find(x => x.startsWith('id='));output = idFilter ? (containers.has(idFilter.slice(3)) ? idFilter.slice(3) : '') : [...containers.keys()].join('\n'); }
    else if (args[0] === 'inspect') { const row = containers.get(args[1]);assert.ok(row);output = JSON.stringify([row]); }
    else if (args[0] === 'network' && args[1] === 'ls') output = options.publication ? networkId : '';
    else if (args[0] === 'network' && args[1] === 'inspect') output = JSON.stringify([network]);
    else if (args[0] === 'volume' && args[1] === 'ls') { const name = args.find(x => x.startsWith('name=^'));output = name ? ([...volumes].find(x => x === name.slice(6, -1)) || '') : [...volumes].join('\n'); }
    else if (args[0] === 'volume' && args[1] === 'inspect') output = JSON.stringify([{ Name: args[2], Labels: labels('volume') }]);
    else if (args[0] === 'volume' && args[1] === 'rm') volumes.delete(args[2]);
    else if (args[0] === 'create') {
      assert.equal(args[args.indexOf('--pull') + 1], 'never');assert.equal(args[args.indexOf('--network') + 1], 'none');assert.ok(args.includes('--read-only'));
      assert.equal(args[args.indexOf('--user') + 1], '10001:10001');assert.ok(state.maintenanceIntent);
      const jobLabels = labels('log-purge');jobLabels['crm.local.maintenance'] = state.maintenanceIntent;
      containers.set(jobId, { Id: jobId, Image: state.applicationImage, Config: { User: '10001:10001', Labels: jobLabels }, HostConfig: { NetworkMode: 'none' },
        Mounts: [{ Type: 'volume', Name: state.project + '_operational-logs', Destination: '/var/lib/crm-operational', RW: true }], State: { Status: 'created', Running: false, ExitCode: 0 } });output = jobId;
    } else if (args[0] === 'start') {
      assert.equal(args[2], jobId);assert.ok(h.calls.some(call => call[0] === 'inspect' && call[1] === jobId));
      if (options.primaryFailure) { if (options.secondaryFailure) containers.get(jobId).Config.Labels['crm.local.owner'] = 'foreign-owner';return { code: 1 }; }
      containers.get(jobId).State.Status = 'exited';output = 'OPERATIONAL_LOG_PURGE deleted=2';
    } else if (args[0] === 'rm') containers.delete(args[1]);
    else throw new Error('Unexpected simulated Docker operation: ' + args[0]);
    return { stdout: [output] };
  };
  h = await harness(t, program, {}, { mockDaemon: !!options.mainAction, argv: ['node', 'local-stack.mjs', options.mainAction || 'status', state.run] });await mkdir(path.join(h.root, 'reports', 'local-stack', state.run), { recursive: true });
  function runningPublication() {
    const mysql = containers.get(mysqlId);mysql.State.Status = 'running';mysql.State.Running = true;
    mysql.NetworkSettings.Networks = { [networkName]: { NetworkID: networkId } };
    mysql.NetworkSettings.Ports = { ...structuredClone(expectedPorts), ...(!options.dbPort ? { '3306/tcp': null } : {}), '33060/tcp': null };
  }
  return { ...h, state, containers, volumes, apiId, jobId, mysqlId, mailId, network, expectedPorts, runningPublication };
}

test('purge mock rejects active API before create, without treating mock inventory as runtime acceptance', async t => {
  const h = await ownedFixture(t, { active: true });await assert.rejects(h.operator.purgeLogs(h.state), error => error.code === 'LOG_WRITER_ACTIVE');
  assert.equal(h.calls.some(x => x[0] === 'create'), false);assert.equal(h.calls.some(x => ['start', 'rm', 'stop'].includes(x[0])), false);
});

test('purge mock uses recorded API image and dedicated UID10001 no-network job, then removes only its captured ID', async t => {
  const h = await ownedFixture(t);await h.operator.purgeLogs(h.state);
  assert.equal(h.state.logMaintenance.complete, true);assert.equal(h.state.logMaintenance.deleted, 2);
  assert.equal(h.containers.has(h.jobId), false);assert.equal(h.containers.has(h.apiId), true);assert.equal(h.volumes.size, 3);
  const creation = h.calls.find(x => x[0] === 'create');assert.ok(creation.includes(h.state.applicationImage));
  assert.equal(h.calls.filter(x => x[0] === 'rm').length, 1);assert.equal(h.calls.find(x => x[0] === 'rm')[1], h.jobId);
});

test('purge mock preserves primary failure and separately reports ownership-uncertain cleanup', async t => {
  const h = await ownedFixture(t, { primaryFailure: true, secondaryFailure: true });
  await assert.rejects(h.operator.purgeLogs(h.state), error => error.code === 'DOCKER_COMMAND_FAILED' && error.secondaryMaintenanceCode === 'RESOURCE_OWNERSHIP_CHANGED');
  assert.equal(h.calls.some(x => x[0] === 'rm'), false);assert.equal(h.containers.has(h.jobId), true); // mock residue, never deleted blindly
});

test('foreign resources and changed recorded image are rejected before destructive operations', async t => {
  for (const changed of ['owner', 'image']) {
    const h = await ownedFixture(t);h.state.containers = [{ id: h.apiId, service: 'api', image: h.state.applicationImage }];
    if (changed === 'owner') h.containers.get(h.apiId).Config.Labels['crm.local.owner'] = 'foreign';else h.containers.get(h.apiId).Image = 'sha256:' + 'd'.repeat(64);
    await assert.rejects(h.operator.cleanup(h.state, true), error => error.code === (changed === 'owner' ? 'RESOURCE_OWNERSHIP_CHANGED' : 'RESOURCE_IMAGE_CHANGED'));
    assert.equal(h.calls.some(x => ['rm', 'stop'].includes(x[0])), false);
  }
});

for (const reset of [false, true]) test(`mock ${reset ? 'reset removes' : 'down retains'} the three owned volumes only`, async t => {
  const h = await ownedFixture(t);await h.operator.cleanup(h.state, reset);
  assert.equal(h.containers.size, 0);assert.equal(h.volumes.size, reset ? 0 : 3);
  assert.equal(h.state.cleanup.volumesAbsent, reset ? true : null);
  assert.ok(h.calls.filter(x => x[0] === 'volume' && x[1] === 'rm').every(x => x[2].startsWith(h.state.project + '_')));
});

test('requested publication is validated before namespace start and effective publication only after start', async t => {
  const h = await ownedFixture(t, { publication: true });
  await h.operator.verifyPublication(h.state, false);assert.equal(h.state.publication.requested, true);assert.equal(h.state.publication.effective, false);
  await assert.rejects(h.operator.verifyPublication(h.state, true), error => error.code === 'PUBLICATION_NAMESPACE_NOT_RUNNING');
  h.runningPublication();await h.operator.verifyPublication(h.state, true);assert.equal(h.state.publication.effective, true);assert.equal(h.state.publication.databasePort, null);
});

test('null and empty exposed-only ports are not publications, but optional DB mapping must be exact loopback', async t => {
  const ordinary = await ownedFixture(t, { publication: true });ordinary.runningPublication();ordinary.containers.get(ordinary.mysqlId).NetworkSettings.Ports['33060/tcp'] = [];
  await ordinary.operator.verifyPublication(ordinary.state, true);
  const optional = await ownedFixture(t, { publication: true, dbPort: 13306 });optional.runningPublication();
  await optional.operator.verifyPublication(optional.state, true);assert.equal(optional.state.publication.databasePort, 13306);
  optional.containers.get(optional.mysqlId).NetworkSettings.Ports['3306/tcp'][0].HostIp = '0.0.0.0';
  await assert.rejects(optional.operator.verifyPublication(optional.state, true), error => error.code === 'PORT_PUBLICATION_NOT_EFFECTIVE');
});

for (const mutation of ['driver', 'internal', 'network-owner', 'network-membership', 'service-namespace', 'requested-world', 'effective-missing', 'effective-duplicate', 'effective-extra']) {
  test(`publication rejects ${mutation} without destructive Docker operations`, async t => {
    const h = await ownedFixture(t, { publication: true });h.runningPublication();const mysql = h.containers.get(h.mysqlId);
    if (mutation === 'driver') h.network.Driver = 'overlay';
    if (mutation === 'internal') h.network.Internal = true;
    if (mutation === 'network-owner') h.network.Labels['crm.local.owner'] = 'foreign';
    if (mutation === 'network-membership') mysql.NetworkSettings.Networks = { foreign: { NetworkID: '9'.repeat(64) } };
    if (mutation === 'service-namespace') h.containers.get(h.mailId).HostConfig.NetworkMode = 'host';
    if (mutation === 'requested-world') mysql.HostConfig.PortBindings['8080/tcp'][0].HostIp = '0.0.0.0';
    if (mutation === 'effective-missing') delete mysql.NetworkSettings.Ports['8025/tcp'];
    if (mutation === 'effective-duplicate') mysql.NetworkSettings.Ports['8080/tcp'].push({ HostIp: '127.0.0.1', HostPort: '8080' });
    if (mutation === 'effective-extra') mysql.NetworkSettings.Ports['9000/tcp'] = [{ HostIp: '127.0.0.1', HostPort: '19000' }];
    await assert.rejects(h.operator.verifyPublication(h.state, true), error => typeof error.code === 'string' && /(?:OWNERSHIP|BRIDGE|NAMESPACE|BINDING|PUBLICATION)/.test(error.code));
    assert.equal(h.calls.some(x => ['start', 'stop', 'rm', 'create'].includes(x[0])), false);
  });
}

for (const variant of ['schema', 'policy', 'operator']) test(`recovery rejects old ${variant} ledger before inventory, lock or state mutation`, async t => {
  const h = await ownedFixture(t, { mainAction: 'status' });
  if (variant === 'schema') h.state.schema = 1;
  if (variant === 'policy') h.state.networkPolicy = 'INTERNAL_ONLY';
  if (variant === 'operator') h.state.versions.operator = 1;
  const file = path.join(h.root, 'reports', 'local-stack', h.state.run, 'manifest.json');const original = JSON.stringify(h.state);await writeFile(file, original);
  await assert.rejects(h.operator.main(), error => error.code === 'RUN_NETWORK_POLICY_VERSION_UNSUPPORTED');
  assert.equal(await readFile(file, 'utf8'), original);assert.equal(h.calls.some(x => ['ps', 'create', 'start', 'stop', 'rm', 'inspect'].includes(x[0])), false);
  await assert.rejects(lstat(path.join(path.dirname(file), 'operation.lock')), error => error.code === 'ENOENT');
});

function httpFixture(options = {}) {
  const requests = [];let reply;
  const http = { request(config, callback) {
    const request = new EventEmitter();request.config = config;request.destroyed = false;
    request.destroy = () => { request.destroyed = true;if (!options.manualClose) setImmediate(() => request.emit('close')); };
    request.end = () => setImmediate(() => {
      if (options.requestError) { request.emit('error', Object.assign(new Error('synthetic-private-error'), { code: options.requestError }));if (!options.manualClose) request.emit('close');return; }
      const response = new EventEmitter();reply = response;response.statusCode = options.status ?? (config.port === 8080 ? 401 : 200);response.complete = options.complete !== false;response.aborted = false;
      response.rawHeaders = options.rawHeaders ? options.rawHeaders(config) : config.port === 8080 ? ['X-Correlation-ID', config.headers['X-Correlation-ID']] : [];
      response.headers = options.responseHeaders || {};
      response.destroyed = false;response.destroy = () => { response.destroyed = true;if (!options.manualClose) setImmediate(() => response.emit('close')); };
      callback(response);
      if (!options.hold) {
        for (const bytes of options.chunks || [Buffer.from(config.port === 8080 ? 'opaque-private-body' : 'UP')]) response.emit('data', bytes);
        if (options.abort) { response.aborted = true;response.emit('aborted'); } else response.emit('end');
        if (!options.manualClose) { response.emit('close');request.emit('close'); }
      }
    });requests.push(request);return request;
  } };
  return { http, requests, response: () => reply };
}
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

for (const service of ['api', 'mail']) test(`published ${service} probe uses closed transport and only fixed response metadata`, async t => {
  const transport = httpFixture(service === 'api' ? { chunks: [Buffer.from([0xc3, 0x28])] } : { chunks: [Buffer.from('U'), Buffer.from('P')] });
  const h = await harness(t, () => { throw new Error('HTTP unit must not invoke Docker'); }, {}, { http: transport.http });
  const result = await h.operator.publishedHttp(service),config = transport.requests[0].config;
  assert.equal(config.hostname, '127.0.0.1');assert.equal(config.method, 'GET');assert.equal(config.agent, false);assert.equal(config.maxHeaderSize, 8192);
  assert.deepEqual(Object.keys(config.proxyEnv), []);assert.equal(config.path, service === 'api' ? '/actuator/health' : '/health');
  assert.equal(config.port, service === 'api' ? 8080 : 8025);assert.equal(config.headers.Connection, 'close');assert.equal(h.timers[0].ms, 5000);
  assert.equal(result.verified, true);assert.equal(result.status, service === 'api' ? 401 : 200);assert.equal(result.bodyBytes, 2);
  assert.equal(service === 'api' ? result.correlationMatched : result.constantBodyMatched, true);
  assert.equal(Object.hasOwn(result, 'body'), false);assert.equal(Object.hasOwn(result, 'headers'), false);
});

const httpNegatives = [
  ['status', 'api', { status: 302 }, 'STATUS'],
  ['wrong-correlation', 'api', { rawHeaders: () => ['X-Correlation-ID', 'foreign'] }, 'CORRELATION'],
  ['duplicate-correlation', 'api', { rawHeaders: c => ['X-Correlation-ID', c.headers['X-Correlation-ID'], 'x-correlation-id', c.headers['X-Correlation-ID']] }, 'CORRELATION'],
  ['body-limit', 'api', { chunks: [Buffer.alloc(16385)] }, 'BODY_LIMIT'],
  ['incomplete', 'api', { complete: false }, 'INCOMPLETE'],
  ['aborted', 'api', { abort: true }, 'INCOMPLETE'],
  ['mail-not-up', 'mail', { chunks: [Buffer.from('DOWN')] }, 'BODY_INVALID'],
  ['refused', 'api', { requestError: 'ECONNREFUSED' }, 'ECONNREFUSED'],
  ['parser-header-limit', 'api', { requestError: 'HPE_HEADER_OVERFLOW' }, 'TRANSPORT_ERROR'],
];
for (const [name, service, options, cause] of httpNegatives) test(`published probe rejects ${name} and never returns raw response`, async t => {
  const transport = httpFixture(options);const h = await harness(t, () => { throw new Error('No Docker'); }, {}, { http: transport.http });
  await assert.rejects(h.operator.publishedHttp(service), error => error.code === 'PUBLISHED_HTTP_NOT_READY' && error.httpCause === cause);
  assert.equal(transport.requests.length, 1);assert.ok(h.messages.every(x => !x.includes('synthetic-private-error')));
});

for (const cancel of [false, true]) test(`HTTP ${cancel ? 'cancel' : 'absolute deadline'} destroys only captured handles and waits for both closes`, async t => {
  const transport = httpFixture({ hold: true, manualClose: true });const h = await harness(t, () => { throw new Error('No Docker'); }, {}, { http: transport.http });let settled = false;
  const operation = h.operator.publishedHttp('api').then(() => { settled = true; }, error => { settled = true;return error; });await nextTurn();
  if (cancel) h.operator.cancel();else h.timers[0].fn();
  assert.equal(transport.requests[0].destroyed, true);assert.equal(transport.response().destroyed, true);assert.equal(settled, false);
  transport.requests[0].emit('close');await nextTurn();assert.equal(settled, false);
  transport.response().emit('close');const error = await operation;assert.equal(error.httpCause, cancel ? 'CANCELLED' : 'DEADLINE');assert.equal(h.timers[0].cleared, true);
});

test('unknown host probe service is rejected before creating any request', async t => {
  const transport = httpFixture();const h = await harness(t, () => { throw new Error('No Docker'); }, {}, { http: transport.http });
  await assert.rejects(h.operator.publishedHttp('foreign'), error => error.code === 'CLOSED_HOST_PROBE_REQUIRED');assert.equal(transport.requests.length, 0);
});

test('published mail health rejects compressed bytes instead of decoding them into a false UP', async t => {
  const transport = httpFixture({ responseHeaders: { 'content-encoding': 'gzip' }, rawHeaders: () => ['Content-Encoding', 'gzip'], chunks: [Buffer.from([0x1f, 0x8b, 0x08, 0x00])] });
  const h = await harness(t, () => { throw new Error('No Docker'); }, {}, { http: transport.http });
  await assert.rejects(h.operator.publishedHttp('mail'), error => error.code === 'PUBLISHED_HTTP_NOT_READY' && error.httpCause === 'BODY_INVALID');
  assert.equal(transport.requests.length, 1);
});
