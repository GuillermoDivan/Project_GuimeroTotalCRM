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

async function harness(t, program, initialEnv = {}) {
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
    localEndpoint() { throw new Error('No daemon discovery in unit layer'); }, validateDockerSelection() { throw new Error('No daemon discovery in unit layer'); },
    OriginalOutputCapture, structuredClone,
    process: { env: initialEnv, versions: { node: '24.14.1' }, once(name, fn) { handlers[name] = fn; } },
    console: { error: value => messages.push(String(value)), log: value => messages.push(String(value)) },
    setTimeout(fn, ms) { const timer = { fn, ms, cleared: false };timers.push(timer);return timer; }, clearTimeout(timer) { timer.cleared = true; },
  });
  vm.runInContext(body + '\nglobalThis.operator={docker,purgeLogs,inventory,cleanup,own,commandCapture,cancel};', context);
  return { root, operator: context.operator, calls, messages, children, timers, handlers, complete };
}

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
  const state = { schema: 1, run: randomUUID(), owner: randomUUID(), applicationImage: 'sha256:' + 'b'.repeat(64), containers: [], networks: [], volumes: [] };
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
  let h;
  const program = args => {
    let output = '';
    if (args[0] === 'ps') { const idFilter = args.find(x => x.startsWith('id='));output = idFilter ? (containers.has(idFilter.slice(3)) ? idFilter.slice(3) : '') : [...containers.keys()].join('\n'); }
    else if (args[0] === 'inspect') { const row = containers.get(args[1]);assert.ok(row);output = JSON.stringify([row]); }
    else if (args[0] === 'network' && args[1] === 'ls') output = '';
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
  h = await harness(t, program);await mkdir(path.join(h.root, 'reports', 'local-stack', state.run), { recursive: true });
  return { ...h, state, containers, volumes, apiId, jobId };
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
