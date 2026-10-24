// Import-safe contracts, private Node-FD transport and closed native-controls campaign; no effects on import.
import { Buffer } from 'node:buffer';
import { types } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { lstat, realpath, open, mkdir, writeFile } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
import { OriginalOutputCapture, owned, root, cache, frontend, environment, sourceSnapshot, hash, shaFile } from './qa-runtime.mjs';
import { DirectResources, requireProcessEffectsActive } from './qa-process-effects.mjs';
import { browserReceipt } from './qa-frontend.mjs';
import { FrontendReservationOwner as ReservationOwner } from './qa-privacy-frontend-lifecycle.mjs';
import { cancellationState, admitCancellation, finalizeRun, releaseReservation } from './qa-finalizer.mjs';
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
  if (value && typeof value === 'object' && !types.isProxy(value) && Object.getOwnPropertyDescriptor(value, 'layer')?.value === 'NATIVE_CHROMIUM_CONTROL') return projectNativeControlEnd(value);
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

const nativeSinks = ['console', 'weberror', 'requestfailed'];
function closedControlData(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || types.isProxy(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error();
  const names = Reflect.ownKeys(value); if (names.length !== keys.length || names.some(key => typeof key !== 'string' || !keys.includes(key))) throw new Error();
  const result = Object.create(null); for (const key of keys) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw new Error(); result[key] = field.value; } return result;
}
function projectNativeControlEnd(value) {
  try {
    const result = closedControlData(value, 'schema scope layer runId actorId scenario status code cancelled browserLaunches networkServers capture artifacts outputSafe fdClosed owner'.split(' '));
    if (result.schema !== 1 || result.scope !== privacyBrowserControlScope || result.layer !== 'NATIVE_CHROMIUM_CONTROL' || typeof result.runId !== 'string'
        || result.runId.length !== 54 || !runPattern.test(result.runId) || typeof result.actorId !== 'string' || result.actorId.length !== 36 || !actorPattern.test(result.actorId)
        || !privacyBrowserControls.slice(2).includes(result.scenario) || !['CLEAN_CONTROL','EXPECTED_LEAK','EXPECTED_FAILURE','EXPECTED_CANCEL','INCOMPLETE'].includes(result.status)
        || !['OBSERVED','INJECTED_FAILURE','BOUND_CANCEL','CONTROL','BOOTSTRAP','IPC','OUTPUT','FD_CLOSE','UNEXPECTED_STOP','BINDING','NATIVE_UNKNOWN'].includes(result.code)
        || typeof result.cancelled !== 'boolean' || typeof result.outputSafe !== 'boolean' || typeof result.fdClosed !== 'boolean'
        || ![0,1].includes(result.browserLaunches) || ![0,1].includes(result.networkServers)) throw new Error();
    const booleanRecord = (object, keys) => { const data = closedControlData(object, keys.split(' ')); if (Object.values(data).some(item => typeof item !== 'boolean')) throw new Error(); return Object.freeze(data); };
    if (result.capture !== null) {
      const capture = closedControlData(result.capture, 'state captureSafe sourceComplete events bytes secretsComplete sinks'.split(' '));
      if (!['CLEAN','LEAK','EMPTY','INCOMPLETE'].includes(capture.state) || ['captureSafe','sourceComplete','secretsComplete'].some(key => typeof capture[key] !== 'boolean')
          || !Number.isSafeInteger(capture.events) || capture.events < 0 || capture.events > 768 || !Number.isSafeInteger(capture.bytes) || capture.bytes < 0 || capture.bytes > 4194304) throw new Error();
      const sinks = closedControlData(capture.sinks, nativeSinks);
      for (const key of nativeSinks) { const row = closedControlData(sinks[key], ['state','count']); if (!['CLEAN','LEAK','EMPTY','INCOMPLETE'].includes(row.state) || !Number.isInteger(row.count) || row.count < 0 || row.count > 256) throw new Error(); sinks[key] = Object.freeze(row); }
      capture.sinks = Object.freeze(sinks); result.capture = Object.freeze(capture);
    }
    if (result.artifacts !== null) { const data = closedControlData(result.artifacts, 'state artifactSafe observed files unexpectedFiles links identityChanges'.split(' '));
      if (!['EMPTY','FOUND','INCOMPLETE'].includes(data.state) || typeof data.artifactSafe !== 'boolean' || typeof data.observed !== 'boolean'
          || ['files','unexpectedFiles','links','identityChanges'].some(key => !Number.isSafeInteger(data[key]) || data[key] < 0 || data[key] > 10000)) throw new Error(); result.artifacts = Object.freeze(data); }
    if (result.owner !== null) result.owner = booleanRecord(result.owner, 'closed environmentRestored guardOK processSettled stdoutEof stderrEof httpClosed sourceBound receiptBound emitted observed sharedUsable injected ready stopObserved');
    if (Buffer.byteLength(JSON.stringify(result), 'utf8') > 4096) throw new Error(); return Object.freeze(result);
  } catch { throw new Error('PRIVACY_BROWSER_END_INVALID'); }
}
export function privacyBrowserControlExit(end) { return ['EXPECTED_STOP','EXPECTED_CANCEL'].includes(end.status) ? 130 : ['EXPECTED_REJECTION','EXPECTED_FAILURE','NOT_IMPLEMENTED','INCOMPLETE'].includes(end.status) ? 1 : 0; }
export function privacyBrowserFailureMatches(error, expected) { return expected instanceof Error && error === expected; }
export function privacyBrowserControlOutcome(value, exitCode, readyCount = 0, stopAccepted = false) {
  const end = projectPrivacyBrowserControlEnd(value);
  if (!end.outputSafe || !end.fdClosed || exitCode !== privacyBrowserControlExit(end)) return false;
  if (end.layer === 'NODE_FD_TRANSPORT_ONLY') return ['EXPECTED_STOP','EXPECTED_REJECTION'].includes(end.status);
  const owner = end.owner, capture = end.capture, artifacts = end.artifacts, target = end.scenario.startsWith('weberror') ? 'weberror' : end.scenario.startsWith('requestfailed') ? 'requestfailed' : 'console';
  const positive = end.scenario.endsWith('-positive'), state = positive ? 'LEAK' : 'CLEAN';
  if (!owner || !capture || !artifacts || end.browserLaunches !== 1 || end.networkServers !== 1
      || ['closed','environmentRestored','guardOK','processSettled','stdoutEof','stderrEof','httpClosed','sourceBound','receiptBound','emitted','observed'].some(key => !owner[key])
      || capture.state !== state || capture.captureSafe !== !positive || !capture.sourceComplete || !capture.secretsComplete || capture.events < 1
      || capture.sinks[target].state !== state || capture.sinks[target].count < 1 || artifacts.state !== 'EMPTY' || !artifacts.artifactSafe || !artifacts.observed
      || artifacts.files || artifacts.unexpectedFiles || artifacts.links || artifacts.identityChanges) return false;
  if (target === 'console' && !owner.sharedUsable) return false;
  if (end.scenario === 'failure') return end.status === 'EXPECTED_FAILURE' && end.code === 'INJECTED_FAILURE' && owner.injected && !owner.ready && !owner.stopObserved && !end.cancelled;
  if (end.scenario === 'cancel') return end.status === 'EXPECTED_CANCEL' && end.code === 'BOUND_CANCEL' && owner.ready && owner.stopObserved && readyCount === 1 && stopAccepted && end.cancelled && !owner.injected;
  return end.status === (positive ? 'EXPECTED_LEAK' : 'CLEAN_CONTROL') && end.code === 'OBSERVED' && !owner.injected && !owner.ready && !owner.stopObserved && !end.cancelled;
}

/** Hash the fixed receipt bytes BEFORE parsing. Returned receipt is private functional data, never a report. */
export function projectPrivacyBrowserReceiptBytes(bytes, expectedSha256) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > 65536 || typeof expectedSha256 !== 'string' || !hex64.test(expectedSha256)
      || hash(bytes) !== expectedSha256) throw new Error('PRIVACY_BROWSER_RECEIPT_BINDING');
  try { const receipt = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (receipt.schema !== 2 || receipt.node !== '24.14.1' || receipt.npm !== '11.11.0' || !hex64.test(receipt.lockSha256)
        || !hex64.test(receipt.installationSha256) || typeof receipt.browser?.executable !== 'string' || !hex64.test(receipt.browser.executableSha256)) throw new Error(); return receipt;
  } catch { throw new Error('PRIVACY_BROWSER_RECEIPT_BINDING'); }
}
export async function readPrivacyBrowserControlReceipt(expectedSha256 = null) {
  const file = await owned(path.join(cache, 'frontend-receipt.json')), metadata = await lstat(file); let fd;
  try {
    if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.nlink !== 1 || metadata.size < 1 || metadata.size > 65536) throw new Error();
    fd = await open(file, 'r'); const identity = await fd.stat(), buffer = Buffer.alloc(65537); let length = 0;
    for (;;) { const result = await fd.read(buffer, length, buffer.length - length, length); length += result.bytesRead; if (!result.bytesRead || length === buffer.length) break; }
    const after = await lstat(await owned(file)); if (!identity.isFile() || identity.nlink !== 1 || !after.isFile() || after.isSymbolicLink() || after.nlink !== 1
        || identity.dev !== metadata.dev || identity.ino !== metadata.ino || after.dev !== identity.dev || after.ino !== identity.ino || identity.size !== length || after.size !== length) throw new Error();
    const bytes = buffer.subarray(0, length), receiptSha256 = hash(bytes), receipt = projectPrivacyBrowserReceiptBytes(bytes, expectedSha256 ?? receiptSha256);
    const executable = path.join(cache, receipt.browser.executable);
    if (receipt.browser.executable !== path.relative(cache, executable).replaceAll(path.sep, '/') || !receipt.browser.executable.startsWith('browsers/')) throw new Error();
    return { receipt, receiptSha256, executable };
  } catch { throw new Error('PRIVACY_BROWSER_RECEIPT_BINDING'); } finally { await fd?.close(); }
}
export async function privacyBrowserSourceBinding(expectedSha256 = null) {
  const source = await sourceSnapshot();
  if (!privacyBrowserSourceMatches(source, expectedSha256)) throw new Error('PRIVACY_BROWSER_SOURCE_BINDING');
  return source;
}
export function privacyBrowserSourceMatches(source, expectedSha256) {
  return !!source && typeof source.sha256 === 'string' && hex64.test(source.sha256) && (!expectedSha256 || source.sha256 === expectedSha256) && Array.isArray(source.files)
    && ['qa-privacy-browser.mjs','qa-privacy-browser-child.mjs','qa-privacy-browser.test.mjs','qa-privacy-browser-capture.mjs'].every(name => source.files.some(file => file.file === 'scripts/' + name));
}
export function privacyBrowserCampaignComplete(actors) {
  return Array.isArray(actors) && actors.length === 10 && new Set(actors.map(actor => actor.scenario)).size === 10
    && actors.every((actor, index) => actor.scenario === privacyBrowserControls[index] && actor.transportComplete && actor.expectedControlOutcome);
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
  let child, launched, ipc, result = null, code = 'OK', buffer = '', bound = 0, closedAck = 0, exitSeen = false, streams = 0, disposed = false, readyCount = 0, stopAccepted = false, readyStop;
  const ended = { stdout: false, stderr: false };
  let resolveClose, acknowledgeLine; const physicalClose = new Promise(resolve => { resolveClose = resolve; });
  const fail = value => { if (code === 'OK') code = value; };
  const stop = async () => { try { return await controller.stop(capability); } catch { fail('STOP'); return Object.freeze({ accepted: false }); } };
  const line = (text, acknowledge) => {
    if (code !== 'OK') return;
    if (text === `CRM_QA_PRIVACY_BROWSER_READY run=${config.runId} actor=${config.actorId}`) {
      if (config.scenario !== 'cancel' || ++readyCount !== 1 || bound !== 1 || closedAck || result) { fail('PROTOCOL'); return; }
      readyStop = stop().then(value => { stopAccepted = value.accepted === true; }); return;
    }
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
    return Object.freeze({ schema: 1, scope: privacyBrowserControlScope, layer: result?.layer ?? 'NODE_FD_TRANSPORT_ONLY', code, transportComplete,
      expectedEarlyOutcome: transportComplete && (result.status === 'EXPECTED_STOP' && exit.code === 130 || result.status === 'EXPECTED_REJECTION' && exit.code === 1),
      expectedControlOutcome: transportComplete && privacyBrowserControlOutcome(result, exit.code, readyCount, stopAccepted), readyCount, stopAccepted,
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
    if (readyStop) await readyStop;
    if (!result || bound !== 1 || closedAck !== 1 || !exitSeen || exit.signal !== null || exit.code !== privacyBrowserControlExit(result)) fail('OUTCOME');
    if (result?.status === 'INCOMPLETE') fail('CHILD_INCOMPLETE');
    await dispose(); return evidence();
  })() : Promise.resolve(evidence());
  const actor = { stop, close: async () => { await stop(); return done; }, dispose, evidence };
  Object.defineProperty(actor, 'done', { value: done }); return Object.freeze(actor);
}

/** Closed public route only; this is the native control scope, never application/browser business acceptance. */
export async function runPrivacyBrowserControls() {
  if (arguments.length) throw new Error('PRIVACY_BROWSER_CONTROLS_NO_ARGS');
  requireProcessEffectsActive(); if (process.versions.node !== '24.14.1') throw new Error('PRIVACY_BROWSER_NODE_VERSION');
  const reservation = await owned(path.join(root, 'reports', 'qa-reservation.lock')), reservationOwner = new ReservationOwner();
  const state = cancellationState(), runId = new Date().toISOString().replace(/\D/g, '') + '-' + randomUUID();
  let controller, active, directory, directoryIdentity, before, prepared, install, complete = false, safeToRelease = false;
  const actors = [], manifest = { schema: 1, scope: privacyBrowserControlScope, application: 'NONE', coverage: 'NONE', runId, result: 'INCOMPLETO', cases: actors };
  const incident = () => console.error('INCIDENCIA: privacy browser control failed/incomplete; fixed-scope evidence only, no retry or raw output.');
  const cancel = () => admitCancellation(state, async () => { if (active) await active.stop();
    else if (controller) for (const capability of controller.capabilities()) await controller.stop(capability); }, incident);
  try { await reservationOwner.acquire(open, reservation); } catch { incident(); return 1; } // No foreign/uncertain lock cleanup or raw filesystem error.
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    const base = await owned(path.join(root, 'reports', 'privacy-browser')); try { await mkdir(base); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const identity = await lstat(base); if (!identity.isDirectory() || identity.isSymbolicLink() || !samePhysicalPath(base, await realpath(base))) throw new Error();
    directory = path.join(base, runId); await mkdir(directory); directoryIdentity = await lstat(directory, { bigint: true }); await reservationOwner.handle.writeFile(JSON.stringify({ runId }));
    before = await privacyBrowserSourceBinding(); prepared = await readPrivacyBrowserControlReceipt(); install = await browserReceipt(frontend, cache, prepared.receipt);
    if (prepared.receiptSha256 !== await shaFile(path.join(cache, 'frontend-receipt.json')) || prepared.executable !== install.executable) throw new Error();
    controller = new DirectResources({ runId, guard: owned, checkoutRoot: root });
    const launch = controller.launch.bind(controller);
    controller.launch = (capability, create, installReaders) => launch(capability, binding => {
      if (state.cancelled) throw new Error('PRIVACY_BROWSER_CANCELLED_BEFORE_NODE'); return create(binding);
    }, installReaders); // Last synchronous admission boundary; stop() remains usable after cancellation.
    for (const scenario of privacyBrowserControls) {
      if (state.cancelled) break;
      const bootstrap = { schema: 1, runId, actorId: randomUUID(), scenario, nonce: randomBytes(16).toString('hex'), sourceSha256: before.sha256, receiptSha256: prepared.receiptSha256 };
      active = await startPrivacyBrowserControlActor({ controller, directory, env: environment(undefined, runId), bootstrap });
      if (state.cancelled) await active.stop();
      let timer; const outcome = await Promise.race([active.done, new Promise(resolve => { timer = setTimeout(() => resolve(null), 90000); })]).finally(() => clearTimeout(timer));
      if (!outcome) { incident(); await active.stop(); actors.push(active.evidence()); break; }
      actors.push(outcome);
      if (!outcome.transportComplete || !outcome.expectedControlOutcome) { incident(); break; }
      active = null;
    }
    complete = privacyBrowserCampaignComplete(actors);
    safeToRelease = controller.summary().registeredResourcesClosed && actors.every(actor => actor.disposed && actor.childClosed && actor.stdoutEof && actor.stderrEof
      && (actor.end?.layer !== 'NATIVE_CHROMIUM_CONTROL' || actor.end.owner?.closed && actor.end.owner.guardOK && actor.end.owner.httpClosed));
  } catch { incident(); }
  if (!controller || controller.summary().resources.length === 0) safeToRelease = true; // Proven zero actor launch, never a zero-row PASS.
  const exitCode = await finalizeRun({ manifest, state, originalExitCode: complete ? 0 : 1,
    cleanup: async () => { manifest.directResources = controller?.summary() ?? null; return { verified: safeToRelease }; },
    privacy: async () => {
      if (!before || !prepared || !install) throw new Error('PRIVACY_BROWSER_BINDINGS_MISSING');
      const after = await privacyBrowserSourceBinding(), receiptAfter = await readPrivacyBrowserControlReceipt(prepared.receiptSha256), installedAfter = await browserReceipt(frontend, cache, receiptAfter.receipt);
      if (after.sha256 !== before.sha256 || receiptAfter.executable !== prepared.executable || installedAfter.actual.installationSha256 !== install.actual.installationSha256
          || installedAfter.browser.executableSha256 !== install.browser.executableSha256) throw new Error('PRIVACY_BROWSER_BINDINGS_CHANGED');
      manifest.source = { before: before.sha256, after: after.sha256, inventory: before.inventory, dirty: before.dirty };
      manifest.receipt = { before: prepared.receiptSha256, after: receiptAfter.receiptSha256 };
      manifest.installation = { before: install.actual.installationSha256, after: installedAfter.actual.installationSha256,
        lockBefore: install.actual.lockSha256, lockAfter: installedAfter.actual.lockSha256,
        executableBefore: install.browser.executableSha256, executableAfter: installedAfter.browser.executableSha256 }; return { verified: true };
    }, release: async () => { try { await reservationOwner.release(safeToRelease, (handle, identity) => releaseReservation(handle, reservation, identity)); } finally { manifest.reservation = reservationOwner.snapshot(); } },
    persist: async value => {
      if (value.exitCode === 0 && (!reservationOwner.snapshot().removalVerified || !complete || state.cancelled)) throw new Error('PRIVACY_BROWSER_RELEASE_UNVERIFIED');
      value.result = value.exitCode === 0 && value.cleanup?.verified && value.privacy?.verified ? 'CONFORME_NATIVE_CONTROL_NOT_E2B' : value.result;
      if (directory && directoryIdentity) { const current = await lstat(await owned(directory), { bigint: true });
        if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== directoryIdentity.dev || current.ino !== directoryIdentity.ino || !samePhysicalPath(directory, await realpath(directory))) throw new Error('PRIVACY_BROWSER_REPORT_IDENTITY');
        await writeFile(path.join(directory, 'manifest.json'), JSON.stringify(value, null, 2) + '\n'); }
    }, dispose: () => { process.off('SIGINT', cancel); process.off('SIGTERM', cancel); }, incident });
  return exitCode;
}
