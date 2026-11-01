// Closed SESSION DATA only. Parsing never grants entry/FD/PID/fixture/browser/registry ownership or Native admission.
import { types } from 'node:util';

const fail = () => { throw new Error('PRIVACY_SESSION_MESSAGE'); };
const need = value => { if (!value) fail(); };
function data(value, keys) {
  need(value && typeof value === 'object' && !types.isProxy(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
  const names = Reflect.ownKeys(value), copy = Object.create(null);
  need(names.length === keys.length && names.every(k => keys.includes(k)));
  for (const k of keys) { const d = Object.getOwnPropertyDescriptor(value, k); need(d && 'value' in d); copy[k] = d.value; }
  return copy;
}
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const run = value => typeof value === 'string' && /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const integer = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const identityKeys = ['run', 'operation', 'nodeResource', 'jvmResource'];
function identities(value) { need(run(value.run) && [value.operation, value.nodeResource, value.jvmResource].every(uuid) && value.nodeResource !== value.jvmResource); }
function origin(value) {
  need(typeof value === 'string' && value.length <= 64); let u; try { u = new URL(value); } catch { fail(); }
  const p = Number(u.port); need(u.protocol === 'http:' && u.hostname === '127.0.0.1' && integer(p, 65535) && p >= 1024 && ![8080, 4200].includes(p) && value === u.origin);
}
const coreCodes = ['INVALID', 'STOPPED', 'HTTP', 'STATUS', 'REGISTRATION', 'RESPONSE', 'DENIAL', 'ROTATION', 'BROKER', 'SUBMIT', 'FORM', 'NAVIGATION', 'DOM', 'DETACH'].map(c => 'SESSION_' + c);
const ownerCodes = ['OK', ...['ADMISSION', 'STOPPED', 'CLOSE', 'SOURCE', 'ARTIFACTS', 'FILES', 'FAILED', 'CLOSE_TIMEOUT'].map(c => 'PRIVACY_SESSION_OWNER_' + c), ...coreCodes];
const setupCodes = ['OK', ...['STOPPED', 'CLOSE', 'BOOTSTRAP', 'FAILED'].map(c => 'PRIVACY_SESSION_SETUP_' + c), ...['ADMISSION', 'SOURCE', 'CLOSE'].map(c => 'PRIVACY_SESSION_ENTRY_' + c)];
const stages = ['BOOTSTRAP', 'APP_CREATE', 'APP_READY', 'STANDBY', 'BOOTSTRAP_SEND', 'PEER', 'CHANNEL_CREATE', 'CHANNEL_READY', 'AUTH_SESSION', 'APP_BUILD',
  'INDEX_PROBE', 'INDEX_CHECK', 'OWNER_CREATE', 'OWNER_READY', 'OWNER_JOIN', 'OWNER_CHECK', 'APP_CLOSE', 'CHANNEL_END', 'COMPLETE', 'ORIGINALS_CHECK', 'CLOSE'];
function counts(value) {
  if (value === null) return null;
  const c = data(value, ['browser', 'options', 'responses', 'functional', 'assertions', 'auxiliary']);
  need(integer(c.browser, 100) && integer(c.options, 100) && integer(c.responses, 200) && integer(c.functional, 6) && integer(c.assertions, 4) && c.auxiliary === null);
  return Object.freeze(c);
}
const nominal = c => c && c.functional === 6 && c.assertions === 4 && c.browser >= c.functional && c.responses >= c.functional;
const incomplete = s => { need(s.c3 === 'INCOMPLETE' && s.passed === false && s.controlPassed === false && s.privacyVerified === false); };

export function privacySessionBootstrap(value, expected, ...extra) {
  need(extra.length === 0); const e = data(expected, [...identityKeys, 'deadlineEpoch']); identities(e);
  need(Number.isSafeInteger(e.deadlineEpoch) && e.deadlineEpoch > 0);
  const s = data(value, ['schema', ...identityKeys, 'caseId', 'stage', 'nonce', 'origin', 'deadlineEpoch']);
  need(s.schema === 1 && Object.keys(e).every(k => s[k] === e[k]) && s.caseId === 'SESSION' && s.stage === 'USER_SESSION'
    && typeof s.nonce === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s.nonce)); origin(s.origin); return Object.freeze(s);
}
export function privacySessionPeer(value, expected, ...extra) {
  need(extra.length === 0); const e = data(expected, identityKeys); identities(e);
  const s = data(value, ['schema', ...identityKeys, 'caseId', 'stage', 'port', 'session']);
  need(s.schema === 1 && identityKeys.every(k => s[k] === e[k]) && s.caseId === 'SESSION' && s.stage === 'USER_SESSION'
    && integer(s.port, 65535) && s.port >= 1024 && ![8080, 4200].includes(s.port) && uuid(s.session)); return Object.freeze(s);
}
export function projectSessionOwnerDiagnostic(value, ...extra) {
  need(extra.length === 0);
  const bools = ['sequenceObserved', 'filesCreating', 'browserCreating', 'browserObserved', 'browserJoined', 'filesJoined', 'closed', 'artifactsObserved', 'artifactSafe', 'captureSourceComplete', 'captureComplete', 'originalsVerified'];
  const s = data(value, ['schema', 'scope', 'code', 'cleanupCode', 'state', ...bools, 'registrations', 'counts', 'c3', 'passed', 'controlPassed', 'privacyVerified']);
  need(s.schema === 1 && s.scope === 'OWN_SESSION_BROWSER_ONLY' && ownerCodes.includes(s.code)
    && [null, 'PRIVACY_SESSION_OWNER_CLOSE', 'PRIVACY_SESSION_OWNER_ARTIFACTS'].includes(s.cleanupCode)
    && ['OPENING_OR_RUNNING', 'CLOSING', 'CLOSED_PARTIAL'].includes(s.state) && bools.every(k => typeof s[k] === 'boolean') && integer(s.registrations, 256));
  incomplete(s); s.counts = counts(s.counts);
  need((s.state === 'CLOSED_PARTIAL') === s.closed && (!s.browserJoined || s.browserObserved) && (s.cleanupCode === null || s.code !== 'OK'));
  if (!s.sequenceObserved) need(!s.captureComplete && !s.originalsVerified);
  if (s.sequenceObserved) need(s.code === 'OK' && s.cleanupCode === null && s.closed && s.browserObserved && s.browserJoined && s.filesJoined && s.captureSourceComplete && s.captureComplete && s.originalsVerified
    && s.artifactsObserved && s.artifactSafe && !s.filesCreating && !s.browserCreating && nominal(s.counts));
  return Object.freeze(s);
}
export function projectSessionDiagnostic(value, ...extra) {
  need(extra.length === 0); const s = data(value, ['schema', 'stage', 'owner']); need(s.schema === 1 && stages.includes(s.stage));
  s.owner = s.owner === null ? null : projectSessionOwnerDiagnostic(s.owner); return Object.freeze(s);
}
export function privacySessionEnd(value, ...extra) {
  need(extra.length === 0 && value && typeof value === 'object' && !types.isProxy(value)); const optional = Object.hasOwn(value, 'sessionDiagnostic');
  const bools = ['sequenceObserved', 'sessionSequenceObserved', 'indexProbeObserved', 'appJoined', 'browserJoined', 'channelJoined', 'closed', 'appCreating', 'channelCreating', 'ownerCreating', 'channelEof', 'channelFinished', 'captureComplete', 'originalsVerified', 'fdClosed'];
  const s = data(value, ['schema', 'scope', 'caseId', 'stage', 'result', 'code', 'c3', 'passed', 'controlPassed', 'privacyVerified', ...bools, 'standbyProbes', 'counts', 'helperJavaHttp', ...(optional ? ['sessionDiagnostic'] : [])]);
  need(s.schema === 1 && s.scope === 'OWNED_USER_SESSION_PARTIAL' && s.caseId === 'SESSION' && s.stage === 'USER_SESSION' && setupCodes.includes(s.code)
    && s.result === (s.code === 'OK' ? 'INCOMPLETE_PRIVACY' : 'INCOMPLETE') && bools.every(k => typeof s[k] === 'boolean') && integer(s.standbyProbes, 1) && s.helperJavaHttp === null);
  incomplete(s); s.counts = counts(s.counts); need(s.sequenceObserved === s.sessionSequenceObserved);
  // B2-style pre-check DATA may be OK yet not observed. It never carries a positive capture/checker verdict.
  if (!s.sequenceObserved) need(!s.captureComplete && !s.originalsVerified);
  if (s.sequenceObserved) need(s.code === 'OK' && s.standbyProbes === 1 && s.indexProbeObserved && s.appJoined && s.browserJoined && s.channelJoined && s.closed
    && !s.appCreating && !s.channelCreating && !s.ownerCreating && s.channelEof && s.channelFinished && s.captureComplete && s.originalsVerified && s.fdClosed && nominal(s.counts));
  if (optional) { need(s.code !== 'OK'); s.sessionDiagnostic = projectSessionDiagnostic(s.sessionDiagnostic); }
  return Object.freeze(s);
}
// Finite OWNER observation DATA only; parsing never grants collector/channel authority.
const ownerSourceKeys='schema collectorLocation collectorInvokedInOwner collectorVerifiedInOwner collectorDirectlyAvailableInRoot captureState pending sealed evaluation captureSafe sourceComplete EMAIL PASSWORD ACCESS REFRESH VERIFICATION BODY registrations captureEvents captureBytes checkerCalls'.split(' ');
const setupSourceKeys=['appClosed','channelClosed','watcherClosed','probesClosed','peerReaderJoined'];
const entrySourceKeys=['entryFdClosed','entryWatcherClosed','wrapperEof','ipcDisconnected'];
export function privacySessionOwnerSource(value,...extra){need(extra.length===0);const s=data(value,ownerSourceKeys);
  need(s.schema===1&&s.collectorLocation==='OWNER'&&s.collectorInvokedInOwner===true&&s.collectorVerifiedInOwner===true&&s.collectorDirectlyAvailableInRoot===false&&s.captureState==='FROZEN'&&s.pending===0&&s.sealed===true&&s.evaluation==='CLEAN'&&s.captureSafe===true&&s.sourceComplete===true);
  const kinds=['EMAIL','PASSWORD','ACCESS','REFRESH','VERIFICATION','BODY'];need(kinds.every(k=>integer(s[k],256)&&s[k]>0)&&integer(s.registrations,256)&&s.registrations>=Math.max(...kinds.map(k=>s[k]))&&s.registrations>=6&&integer(s.captureEvents,65536)&&s.captureEvents>0&&integer(s.captureBytes,8388608)&&integer(s.checkerCalls,256)&&s.checkerCalls>0);return Object.freeze(s);}
export function privacySessionSetupSource(value,...extra){need(extra.length===0);const s=data(value,[...ownerSourceKeys,...setupSourceKeys]);privacySessionOwnerSource(Object.fromEntries(ownerSourceKeys.map(k=>[k,s[k]])));need(setupSourceKeys.every(k=>s[k]===true));return Object.freeze(s);}
export function privacySessionSource(value,expected,...extra){need(extra.length===0);const e=data(expected,[...identityKeys,'receiver']);identities(e);need(integer(e.receiver,Number.MAX_SAFE_INTEGER)&&e.receiver>0);
  const s=data(value,[...ownerSourceKeys,...setupSourceKeys,...identityKeys,'receiver','caseId','stage',...entrySourceKeys]);privacySessionSetupSource(Object.fromEntries([...ownerSourceKeys,...setupSourceKeys].map(k=>[k,s[k]])));
  need(Object.keys(e).every(k=>s[k]===e[k])&&s.caseId==='SESSION'&&s.stage==='USER_SESSION'&&entrySourceKeys.every(k=>s[k]===true));return Object.freeze(s);}
