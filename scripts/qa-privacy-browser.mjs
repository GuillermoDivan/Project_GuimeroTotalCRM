// Import-safe contracts + private Node-FD actor transport. No CLI, public runner or browser campaign.
import { Buffer } from 'node:buffer';
import { types } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { OriginalOutputCapture, owned, root } from './qa-runtime.mjs';
import { DirectResources } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { samePhysicalPath } from './qa-path-identity.mjs';

export const privacyBrowserControlScope = 'NATIVE_BROWSER_CONTROL_NOT_E2B';
export const privacyBrowserControls = Object.freeze([
  'prebound-stop', 'invalid-config', 'console-negative', 'console-positive', 'weberror-negative',
  'weberror-positive', 'requestfailed-negative', 'requestfailed-positive', 'failure', 'cancel',
]);
const bootstrapKeys = Object.freeze(['schema', 'runId', 'actorId', 'scenario', 'nonce', 'sourceSha256', 'receiptSha256']);
const uuid = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}';
const actorPattern = new RegExp('^' + uuid + '$'), runPattern = new RegExp('^\\d{17}-' + uuid + '$');
const hex32 = /^[a-f0-9]{32}$/, hex64 = /^[a-f0-9]{64}$/;

/** Project already received Node-IPC data; <=4096 bytes is admission, NOT FD/ownership/launch authority.
 * Future receiver derives root/reports/privacy-browser/<runId>/actor-<actorId>, never a supplied path,
 * and hashes fixed receipt bytes BEFORE parsing/deriving its executable. FD validation remains independent.
 * Native key enumeration is not a heap guarantee. No stringify/toJSON on the unknown original.
 */
export function projectPrivacyBrowserBootstrap(value) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value) || types.isProxy(value)
        || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error();
    const keys = Reflect.ownKeys(value);
    if (keys.length !== 7 || keys.some(key => typeof key !== 'string' || !bootstrapKeys.includes(key))) throw new Error();
    const projected = Object.create(null);
    for (const key of bootstrapKeys) {
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (!field || !('value' in field)) throw new Error();
      const item = field.value, limit = key === 'runId' ? 54 : key === 'actorId' ? 36 : key === 'scenario' ? 22 : key === 'nonce' ? 32 : 64;
      if (key === 'schema' ? item !== 1 : typeof item !== 'string' || item.length < 1 || item.length > limit) throw new Error();
      projected[key] = item;
    }
    if (!runPattern.test(projected.runId) || !actorPattern.test(projected.actorId) || !privacyBrowserControls.includes(projected.scenario)
        || !hex32.test(projected.nonce) || !hex64.test(projected.sourceSha256) || !hex64.test(projected.receiptSha256)) throw new Error();
    // Null prototype + validated bounded primitives only: serialization cannot call input hooks or coerce objects.
    if (Buffer.byteLength(JSON.stringify(projected), 'utf8') > 4096) throw new Error();
    return Object.freeze(projected);
  } catch { throw new Error('PRIVACY_BROWSER_BOOTSTRAP_INVALID'); }
}

/** Fictitious known values, internal RAM ONLY; never argv/env/reports/TAP. Not actual credentials.
 * Future controls register emitted access/refresh/verification retrospectively AFTER browser observation.
 */
export function privacyBrowserCanaries(nonce) {
  if (typeof nonce !== 'string' || nonce.length !== 32 || !hex32.test(nonce)) throw new Error('PRIVACY_BROWSER_CANARIES_INVALID');
  return Object.freeze(Object.assign(Object.create(null), {
    email: `p${nonce}@example.invalid`, password: `Pw-${nonce}!`, body: `private-body-${nonce}`,
    access: `eyJ${nonce}.${nonce}.${nonce}`, refresh: `refresh-${nonce}`, verification: `verify-${nonce}`,
  }));
}

export function projectPrivacyBrowserControlEnd(value) {
  try {
    const keys = 'schema scope layer runId actorId scenario status code cancelled browserLaunches networkServers capture artifacts outputSafe fdClosed'.split(' ');
    if (!value || typeof value !== 'object' || Array.isArray(value) || types.isProxy(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error();
    const names = Reflect.ownKeys(value); if (names.length !== keys.length || names.some(key => typeof key !== 'string' || !keys.includes(key))) throw new Error();
    const result = Object.create(null);
    for (const key of keys) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw new Error(); result[key] = field.value; }
    if (result.schema !== 1 || result.scope !== privacyBrowserControlScope || result.layer !== 'NODE_FD_TRANSPORT_ONLY'
        || typeof result.runId !== 'string' || result.runId.length !== 54 || !runPattern.test(result.runId)
        || typeof result.actorId !== 'string' || result.actorId.length !== 36 || !actorPattern.test(result.actorId) || !privacyBrowserControls.includes(result.scenario)
        || typeof result.status !== 'string' || result.status.length > 32 || typeof result.code !== 'string' || result.code.length > 32
        || result.browserLaunches !== 0 || result.networkServers !== 0 || result.capture !== null || result.artifacts !== null
        || typeof result.cancelled !== 'boolean' || typeof result.outputSafe !== 'boolean' || typeof result.fdClosed !== 'boolean') throw new Error();
    const codes = { EXPECTED_STOP: ['PREBOUND_STOP'], EXPECTED_REJECTION: ['INVALID_OPTIONS'], NOT_IMPLEMENTED: ['NOT_IMPLEMENTED'],
      INCOMPLETE: ['CONTROL', 'BOOTSTRAP', 'IPC', 'OUTPUT', 'FD_CLOSE', 'UNEXPECTED_STOP', 'INVALID_OPTIONS_MISSED'] };
    if (!Object.hasOwn(codes, result.status) || !codes[result.status].includes(result.code)
        || result.cancelled !== (result.status === 'EXPECTED_STOP') || result.status === 'EXPECTED_STOP' && result.scenario !== 'prebound-stop'
        || result.status === 'EXPECTED_REJECTION' && result.scenario !== 'invalid-config'
        || result.status === 'NOT_IMPLEMENTED' && ['prebound-stop', 'invalid-config'].includes(result.scenario)
        || result.status !== 'INCOMPLETE' && (!result.outputSafe || !result.fdClosed)) throw new Error();
    if (Buffer.byteLength(JSON.stringify(result), 'utf8') > 4096) throw new Error(); return Object.freeze(result);
  } catch { throw new Error('PRIVACY_BROWSER_END_INVALID'); }
}

/** Private caller already owns the run directory/controller. JSON bootstrap is data, never a launch/cleanup capability. */
export async function startPrivacyBrowserControlActor({ controller, directory, env, bootstrap }) {
  const config = projectPrivacyBrowserBootstrap(bootstrap); // BEFORE prepare, filesystem effects or Node launch.
  const expected = path.join(root, 'reports', 'privacy-browser', config.runId);
  if (!(controller instanceof DirectResources) || controller.runId !== config.runId || directory !== expected
      || !env || typeof env !== 'object' || types.isProxy(env) || ![null, Object.prototype].includes(Object.getPrototypeOf(env))) throw new Error('PRIVACY_BROWSER_ACTOR_ADMISSION');
  const environment = Object.create(null), envKeys = Reflect.ownKeys(env); let envBytes = 0;
  const allowedEnv = 'SystemRoot WINDIR COMSPEC TEMP TMP TMPDIR HOME USERPROFILE HOMEDRIVE HOMEPATH LOCALAPPDATA APPDATA PATH PATHEXT LANG LC_ALL LC_CTYPE DISPLAY XDG_RUNTIME_DIR DOCKER_HOST DOCKER_CONTEXT DOCKER_CONFIG DOCKER_TLS_VERIFY DOCKER_CERT_PATH JAVA_HOME MAVEN_USER_HOME MAVEN_OPTS PLAYWRIGHT_BROWSERS_PATH npm_config_cache npm_config_userconfig npm_config_globalconfig NG_CLI_ANALYTICS CRM_QA_RUN_ID CRM_QA_STOP_FILE'.split(' ');
  if (envKeys.length > 80) throw new Error('PRIVACY_BROWSER_ACTOR_ADMISSION');
  for (const key of envKeys) {
    const field = Object.getOwnPropertyDescriptor(env, key);
    if (typeof key !== 'string' || !allowedEnv.includes(key) || !field || !('value' in field) || typeof field.value !== 'string'
        || field.value.length > 32768 || !field.value.isWellFormed() || /^(NODE_OPTIONS|NODE_V8_COVERAGE|DEBUG|PWDEBUG|CHROME_LOG_FILE)$/i.test(key)) throw new Error('PRIVACY_BROWSER_ACTOR_ADMISSION');
    envBytes += Math.max(2 * field.value.length, Buffer.byteLength(field.value)); if (envBytes > 65536) throw new Error('PRIVACY_BROWSER_ACTOR_ADMISSION'); environment[key] = field.value;
  }
  try { await owned(directory); const identity = await lstat(directory, { bigint: true });
    if (!identity.isDirectory() || identity.isSymbolicLink() || !samePhysicalPath(await realpath(directory), directory) || controller.checkoutRoot !== root) throw new Error();
  } catch { throw new Error('PRIVACY_BROWSER_ACTOR_ADMISSION'); }
  let capability;
  try { capability = await controller.prepare(path.join(directory, config.actorId + '.ctl')); if (config.scenario === 'prebound-stop') await controller.prime(capability, 'stop'); }
  catch { if (capability) { try { await controller.dispose(capability); } catch { /* no raw setup detail */ } } throw new Error('PRIVACY_BROWSER_ACTOR_PREPARE'); }
  const binding = controller.binding(capability), output = new OriginalOutputCapture(8 * 1024 * 1024);
  let child, launched, ipc, result = null, code = 'OK', buffer = '', bound = 0, closedAck = 0, exitSeen = false, streams = 0, disposed = false;
  const ended = { stdout: false, stderr: false };
  let resolveClose, acknowledgeLine; const physicalClose = new Promise(resolve => { resolveClose = resolve; });
  const fail = value => { if (code === 'OK') code = value; };
  const stop = async () => { try { return await controller.stop(capability); } catch { fail('STOP'); return Object.freeze({ accepted: false }); } };
  const line = (text, acknowledge) => {
    if (code !== 'OK') return;
    const match = text.match(/^CRM_QA_CONTROL run=([a-z0-9-]+) resource=([a-f0-9-]{36}) controlHash=([a-f0-9]{64}) receiver=(\d+) phase=(BOUND|CLOSED)$/);
    if (match && match[1] === config.runId && match[2] === binding.CRM_QA_CONTROL_RESOURCE && match[3] === binding.CRM_QA_CONTROL_HASH && match[4] === String(child.pid)) {
      if (match[5] === 'BOUND' ? bound++ !== 0 || closedAck !== 0 : closedAck++ !== 0 || bound !== 1) { fail('PROTOCOL'); return; }
      if (!acknowledge(text)) fail('PROTOCOL'); return;
    }
    if (text.startsWith('CRM_QA_PRIVACY_BROWSER_END ') && !result && closedAck === 1) {
      try { const projected = projectPrivacyBrowserControlEnd(JSON.parse(text.slice(27)));
        if (projected.runId !== config.runId || projected.actorId !== config.actorId || projected.scenario !== config.scenario) throw new Error(); result = projected; return;
      } catch { fail('PROTOCOL'); }
    } else fail('PROTOCOL');
  };
  const read = (text, acknowledge) => {
    if (code !== 'OK') return; if (text.length > 8192 - buffer.length) { fail('PROTOCOL'); return; } buffer += text;
    for (let index; (index = buffer.indexOf('\n')) >= 0;) { line(buffer.slice(0, index).replace(/\r$/, ''), acknowledge); buffer = buffer.slice(index + 1); }
  };
  const endChannel = channel => {
    if (ended[channel]) return;
    ended[channel] = true; streams++;
    try { const text = output.end(channel); if (channel === 'stdout') { read(text, acknowledgeLine); if (buffer) fail('EOF'); } } catch { fail('OUTPUT'); }
  };
  const installObserver = action => { try { action(); } catch { fail('OBSERVER_INSTALL'); void stop(); } };
  try {
    launched = await controller.launch(capability, control => spawn(process.execPath, [fileURLToPath(new URL('./qa-privacy-browser-child.mjs', import.meta.url))],
      { cwd: root, env: { ...environment, ...control, CRM_QA_RUN_ID: config.runId }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], serialization: 'json' }), (processRef, acknowledge) => {
      child = processRef; // Retain original process BEFORE reading, parsing or waiting for any protocol.
      acknowledgeLine = acknowledge;
      try {
      installObserver(() => { ipc = privateMessages(child); });
      installObserver(() => child.on('message', () => { fail('IPC'); void stop(); }));
      installObserver(() => child.once('error', () => { fail('CHILD_ERROR'); void stop(); }));
      installObserver(() => child.once('exit', () => { exitSeen = true; }));
      installObserver(() => child.once('close', (exitCode, signal) => resolveClose({ code: exitCode, signal })));
      for (const channel of ['stdout', 'stderr']) {
        installObserver(() => child[channel].on('error', () => { fail('OUTPUT'); void stop(); }));
        installObserver(() => child[channel].once('close', () => { if (!ended[channel]) { fail('EOF'); void stop(); } }));
        installObserver(() => child[channel].on('data', bytes => { try { const text = output.write(channel, bytes); if (channel === 'stdout') read(text, acknowledge); else if (bytes.length) fail('OUTPUT'); } catch { fail('OUTPUT'); } if (code !== 'OK') void stop(); }));
        installObserver(() => child[channel].once('end', () => endChannel(channel)));
      }
      } catch { fail('OBSERVER_INSTALL'); void stop(); } // Nothing after capture may escape to DirectResources' premature rollback.
    });
    // Controller's original close observer precedes this hook. Fulfilment is a real close barrier; rejection is not.
    void launched.done.then(value => resolveClose(value), () => { fail('CHILD_ERROR'); });
    if (ipc) void ipc.send(config).catch(() => { fail('BOOTSTRAP_SEND'); void stop(); });
    else { fail('OBSERVER_INSTALL'); void stop(); }
  } catch { fail('LAUNCH'); if (!child) { try { await controller.dispose(capability); disposed = true; } catch { fail('DISPOSE'); } } }
  let exit = null;
  const direct = () => controller.summary().resources.find(record => record.resourceId === binding.CRM_QA_CONTROL_RESOURCE);
  const evidence = () => { const resource = direct(), transportComplete = code === 'OK' && disposed && exitSeen && streams === 2 && output.verified()
      && bound === 1 && closedAck === 1 && resource?.verified === true && resource.bindings === 1 && resource.closures === 1 && !!result && result.outputSafe && result.fdClosed && exit?.signal === null;
    return Object.freeze({ schema: 1, scope: privacyBrowserControlScope, layer: 'NODE_FD_TRANSPORT_ONLY', code, transportComplete,
      expectedEarlyOutcome: transportComplete && (result.status === 'EXPECTED_STOP' && exit.code === 130 || result.status === 'EXPECTED_REJECTION' && exit.code === 1),
      childClosed: exit !== null, stdoutEof: ended.stdout, stderrEof: ended.stderr,
      runId: config.runId, actorId: config.actorId, scenario: config.scenario, end: result,
      exitCode: Number.isInteger(exit?.code) && exit.code >= 0 && exit.code <= 255 ? exit.code : null, signalled: !!exit?.signal, disposed }); };
  const dispose = async () => { if (!exit || streams !== 2) { fail('DISPOSE_PENDING'); return evidence(); } if (!disposed) { try { await controller.dispose(capability); disposed = true; } catch { fail('DISPOSE'); } } return evidence(); };
  const done = child ? (async () => { exit = await physicalClose;
    // If an EOF listener could not install, inspect only the retained original Readable after actual child close.
    for (const channel of ['stdout', 'stderr']) { try { if (!ended[channel] && child[channel].readableEnded === true) endChannel(channel); } catch { fail('OBSERVER_INSTALL'); } }
    if (streams !== 2) { fail('EOF'); return evidence(); } // Honest incomplete result, FD retained; never manufacture EOF or hang on an unobservable listener.
    try { if (!output.verified() || !ipc.healthy()) throw new Error();
      for (const channel of ['stdout', 'stderr']) { const text = output.text(channel); for (const value of [config.nonce, ...Object.values(privacyBrowserCanaries(config.nonce))]) for (const variant of knownSecretVariants(value)) if (text.includes(variant)) throw new Error(); }
    } catch { fail('OUTPUT'); }
    if (!result || bound !== 1 || closedAck !== 1 || !exitSeen || exit.signal !== null || exit.code !== (result.status === 'EXPECTED_STOP' ? 130 : 1)) fail('OUTCOME');
    if (result?.status === 'INCOMPLETE') fail('CHILD_INCOMPLETE');
    await dispose(); return evidence();
  })() : Promise.resolve(evidence());
  const actor = { stop, close: async () => { await stop(); return done; }, dispose, evidence };
  Object.defineProperty(actor, 'done', { value: done }); return Object.freeze(actor);
}
