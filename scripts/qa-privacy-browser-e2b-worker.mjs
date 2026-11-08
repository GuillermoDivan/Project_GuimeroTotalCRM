// Import-safe owners; the setup-only process entry below runs ONLY as the fixed direct program.
import { types } from 'node:util';
import { Buffer } from 'node:buffer';
import net from 'node:net';
import http from 'node:http';
import { Readable } from 'node:stream';
import path from 'node:path';
import * as workerThreads from 'node:worker_threads';
import { mkdir, lstat, realpath, readdir, open, copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { root, frontend, owned } from './qa-runtime.mjs';
import { samePhysicalPath } from './qa-path-identity.mjs';
import { frontendReceipt } from './qa-frontend.mjs';
import { PrivacyBrowserCapture, knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { privateFrames, privateMessages, privacyApplicationStages, privacyApplicationOperations, privacyApplicationErrorCodes, projectPrivacyApplicationDiagnostic,privacySetupBudgets } from './qa-business-browser-child.mjs';
import { openControlReceiver, requireProcessEffectsActive } from './qa-process-effects.mjs';
import { createPrivacyBrowserOriginals, retainPrivacyBrowserLifetime } from './qa-privacy-browser-child.mjs';

const nativeApplicationOpen=open; // Pin the builtin before any owner/dependency creator can replace its property.
const kinds = Object.freeze(['email', 'password', 'body', 'access', 'refresh', 'verification']);
const applicationProofs = new WeakMap(); // Same owner references, never a caller manifest/summary as authority.
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const run = /^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const intrinsic = Object.freeze(Object.fromEntries(['secretSummary', 'captureSummary', 'registerSecret', 'sealSecrets']
  .map(key => [key, PrivacyBrowserCapture.prototype[key]])));
function data(value, keys, required = keys) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error();
  const names = Reflect.ownKeys(value); if (names.some(key => !keys.includes(key)) || required.some(key => !names.includes(key))) throw new Error();
  const copy = Object.create(null);
  for (const key of names) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw new Error(); copy[key] = field.value; }
  return copy;
}
// Exact JSON UTF8 cost without stringify/copy of a potentially >4KiB escaped value. All inputs are validated primitives.
function stringBytes(value) {
  let bytes = 2;
  for (const char of value) { const cp = char.codePointAt(0);
    bytes += cp === 34 || cp === 92 ? 2 : cp < 32 ? [8,9,10,12,13].includes(cp) ? 2 : 6 : cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
  }
  return bytes;
}
const invalid = code => new Error(code); // Fixed codes only; no native message, payload, stack/cause forwarding.
function applicationErrorCode(error){
  if(error&&!types.isProxy(error)&&types.isNativeError(error)){const d=Object.getOwnPropertyDescriptor(error,'code');
    if(d&&'value'in d&&privacyApplicationErrorCodes.includes(d.value))return d.value;}
  return 'UNKNOWN';
}
/** Bounded negative prefix only. No paths, values, callbacks or ownership inferred from these observations. */
export function createPrivacyApplicationDiagnostic(now=()=>performance.now(),onNegative=()=>{}){
  const started=now();let last={stage:'PREPARE',operation:'NONE',started,pending:false},failure;
  const frames=new Set(),intervals=Object.fromEntries(privacyApplicationStages.map(stage=>[stage,{active:0,since:0,total:0}]));
  const counts={completedOperations:0,sourceFiles:0,sourceBytes:0,copiedFiles:0,copiedBytes:0,filesRead:0,bytesRead:0};
  const bounded=(n,max)=>Math.max(0,Math.min(max,Math.floor(n)));
  const oldestLeaf=()=>{let oldest;for(const frame of frames)if(!frame.children&&(!oldest||frame.started<oldest.started))oldest=frame;return oldest;};
  const record=(trigger,error,prefix=oldestLeaf()??last)=>{if(failure)return;const errorCode=applicationErrorCode(error),time=now();
    const waitMsByStage=Object.fromEntries(privacyApplicationStages.map(stage=>{const s=intervals[stage];return [stage,bounded(s.total+(s.active?time-s.since:0),2147483647)];}));
    failure=projectPrivacyApplicationDiagnostic({schema:1,trigger,stage:prefix.stage,operation:prefix.operation,pending:prefix.pending,
      elapsedMs:bounded(time-started,2147483647),operationMs:bounded(time-prefix.started,2147483647),...counts,errorCode,waitMsByStage});
    onNegative(failure);
  };
  const context=(ancestor=null)=>{let current=null,previous=last;
    const enter=(stage,operation)=>{
      if(!privacyApplicationStages.includes(stage)||!privacyApplicationOperations.includes(operation))throw invalid('PRIVACY_APPLICATION_INVALID');
      const parent=current??ancestor,frame={stage,operation,started:now(),pending:true,parent,children:0};
      if(parent?.pending)parent.children++;frames.add(frame);const s=intervals[stage];if(!s.active++)s.since=frame.started;current=frame;return frame;
    };
    const leave=(frame,parent)=>{const s=intervals[frame.stage];if(!--s.active)s.total+=now()-s.since;
      frames.delete(frame);if(frame.parent?.pending)frame.parent.children--;frame.pending=false;previous=last=frame;current=parent;};
    const wait=async(stage,operation,action)=>{const parent=current,frame=enter(stage,operation);
      try{const result=await action();counts.completedOperations=Math.min(10000000,counts.completedOperations+1);return result;}
      catch(error){record('ERROR',error,frame);throw error;}finally{leave(frame,parent);}};
    const sync=(stage,operation,action)=>{const parent=current,frame=enter(stage,operation);
      try{const result=action();counts.completedOperations=Math.min(10000000,counts.completedOperations+1);return result;}
      catch(error){record('ERROR',error,frame);throw error;}finally{leave(frame,parent);}};
    return Object.freeze({wait,sync,fork:()=>context(current??ancestor),scope:stage=>Object.freeze({wait:(operation,action)=>wait(stage,operation,action),
      fork:()=>context(current??ancestor).scope(stage),record:(trigger,error)=>record(trigger,error,trigger==='ERROR'?current??previous:undefined),
      read:bytes=>{counts.bytesRead=Math.min(214748364800,counts.bytesRead+bytes);},file:()=>{counts.filesRead=Math.min(10000000,counts.filesRead+1);}}),
      source:tree=>{counts.sourceFiles=tree.files.size;counts.sourceBytes=tree.bytes;},
      copied:bytes=>{counts.copiedFiles=Math.min(100000,counts.copiedFiles+1);counts.copiedBytes=Math.min(2147483648,counts.copiedBytes+bytes);},
      record:(trigger,error)=>record(trigger,error,trigger==='ERROR'?current??previous:undefined),snapshot:()=>failure,hasPending:()=>!!oldestLeaf()});
  };return context();
}
function projectBinding(value) {
  const binding = data(value, ['run', 'resource', 'operation', 'session', 'nonce']);
  if (typeof binding.run !== 'string' || binding.run.length !== 54 || !run.test(binding.run)
    || ['resource','operation','session'].some(key => typeof binding[key] !== 'string' || binding[key].length !== 36 || !uuid.test(binding[key]))
    || typeof binding.nonce !== 'string' || binding.nonce.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(binding.nonce)) throw new Error();
  return Object.freeze(binding);
}

/** Private refs compatible with privateFrames(ownedSocket); binding/ACK data never mint socket/control ownership. */
export function createPrivacyBrowserRemember(options) {
  let wire, transport, capture, binding, flow, failed = false, closed = false, inFlight = false, sequence = 0, phase = 'INPUTS';
  const counts = Object.fromEntries(kinds.map(kind => [kind.toUpperCase(), 0]));
  const reject = () => { failed = true; throw invalid('PRIVACY_BROWSER_REMEMBER_INVALID'); };
  const need = condition => { if (!condition) reject(); };
  const captureState = () => {
    // These intrinsics internally call secretSummary: reject its shadowing rather than invoke a getter/override.
    need(capture && !types.isProxy(capture) && Object.getPrototypeOf(capture) === PrivacyBrowserCapture.prototype
      && !Object.hasOwn(capture, 'secretSummary')
      && Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype, 'secretSummary')?.value === intrinsic.secretSummary);
    const secrets = intrinsic.secretSummary.call(capture), source = intrinsic.captureSummary.call(capture); // Private fields enforce brand.
    need(secrets.code === 'OK' && source.code === 'OK' && secrets.sealed === closed);
    return { secrets, source };
  };
  const healthy = () => { need(!failed); const state = captureState(); need(transport.healthy.call(wire) === true); return state; };
  const snapshot = () => Object.freeze({ ...counts });
  const status = () => {
    let complete = false;
    try { const { source, secrets } = inFlight ? captureState() : healthy(); complete = closed && !inFlight && source.sourceComplete && secrets.complete; } catch { failed = true; }
    return Object.freeze({ schema: 1, flow, phase, code: failed ? 'INVALID' : 'OK', state: failed ? 'INVALID' : closed ? 'SEALED' : inFlight ? 'PENDING' : 'OPEN',
      seq: sequence, inFlight, closed, sealed: closed, complete: !failed && complete, counts: snapshot() });
  };
  try {
    const cfg = data(options, ['wire', 'capture', 'binding', 'flow']); ({ wire, capture, flow } = cfg);
    transport = data(wire, ['send', 'next', 'healthy']);
    if (Object.values(transport).some(method => typeof method !== 'function') || !['AUTH_MAIL', 'SESSION', 'CONTACT_LIMIT'].includes(flow)) throw new Error();
    binding = projectBinding(cfg.binding); healthy();
  } catch { throw invalid('PRIVACY_BROWSER_REMEMBER_ADMISSION'); }

  const remember = async (kind, value) => {
    let admitted = false;
    try {
      need(!closed && !inFlight && sequence < 256); healthy();
      need(typeof kind === 'string' && kinds.includes(kind) && typeof value === 'string' && value.length >= 8 && value.length <= 4096
        && value.isWellFormed() && Buffer.byteLength(value, 'utf8') <= 4096);
      const javaKind = kind.toUpperCase(), next = sequence + 1;
      const frame = Object.freeze(Object.assign(Object.create(null), binding, { op: 'register-known', caseId: flow, phase, seq: next, kind: javaKind, value }));
      const fields = Object.keys(frame);
      need(2 + fields.length - 1 + fields.reduce((sum, key) => sum + stringBytes(key) + 1
        + (typeof frame[key] === 'string' ? stringBytes(frame[key]) : String(frame[key]).length), 0) <= 4096);
      inFlight = admitted = true;
      need(intrinsic.registerSecret.call(capture, kind, value).code === 'OK');
      await transport.send.call(wire, frame); need(!failed && !closed); // A partial reply may legitimately be buffered until next resolves.
      const ack = data(await transport.next.call(wire, 5000), ['schema', 'ok', 'seq', 'kind', 'counts']);
      healthy(); need(!closed && ack.schema === 1 && ack.ok === true && ack.seq === next && ack.kind === javaKind);
      const received = data(ack.counts, Object.keys(counts));
      need(Object.keys(counts).every(key => Number.isInteger(received[key]) && received[key] >= 0 && received[key] <= 256
        && received[key] === counts[key] + (key === javaKind ? 1 : 0)));
      counts[javaKind]++; sequence = next;
      return Object.freeze({ schema: 1, ok: true, seq: sequence, kind: javaKind, counts: snapshot() });
    } catch { reject(); } finally { if (admitted) inFlight = false; }
  };
  const expectTokens = () => { try { need(!closed && !inFlight && phase === 'INPUTS'); healthy(); phase = 'TOKENS'; } catch { reject(); } };
  const seal = () => {
    try {
      need(!closed && !inFlight && Object.values(counts).every(count => count > 0));
      const { source } = healthy(); need(source.sourceComplete && source.state === 'FROZEN' && source.pending === 0);
      need(intrinsic.sealSecrets.call(capture).complete === true); closed = true; return status();
    } catch { reject(); }
  };
  const capability = {};
  Object.defineProperties(capability, { remember: { value: remember }, expectTokens: { value: expectTokens }, seal: { value: seal }, status: { value: status } });
  return Object.freeze(capability); // JSON {}, no retained value catalogue, no forced resource closure.
}

/** PF02 preparation only: genuine shared registry + application owner; wire may be a private test adapter.
 * No runtime selector, browser/C3 seal, token values or infrastructure PASS is minted here. */
export function createPrivacyBuildInputControl(options) {
  let cfg, binding, wire, remember, proof, owner;
  try {
    cfg=data(options,['wire','capture','binding','application']);binding=projectBinding(cfg.binding);
    owner=applicationProofs.get(cfg.application);if(!owner||owner.runId!==binding.run)throw new Error();
    proof=owner.check;
    wire=data(cfg.wire,['send','next','healthy']);if(Object.values(wire).some(value=>typeof value!=='function'))throw new Error();
    remember=createPrivacyBrowserRemember({wire:cfg.wire,capture:cfg.capture,binding,flow:'AUTH_MAIL'});
  }catch{throw invalid('PRIVACY_BUILD_INPUTS_ADMISSION');}
  let inputs=0,pending=false,failed=false,tokens=false,stopped=false;
  const reject=()=>{failed=true;throw invalid('PRIVACY_BUILD_INPUTS_INVALID');};
  const need=value=>{if(!value)reject();};
  const active=()=>{need(!failed&&!stopped&&owner.runId===binding.run&&wire.healthy.call(cfg.wire)===true);};
  const input=async(kind,value)=>{
    let admitted=false;
    try{active();need(!pending&&!tokens&&inputs<3&&kind===['email','password','body'][inputs]);pending=admitted=true;
      const ack=await remember.remember(kind,value);active();need(!tokens);inputs++;return ack;
    }catch{reject();}finally{if(admitted)pending=false;}
  };
  const completeInputs=async()=>{
    let admitted=false;
    try{active();need(!pending&&!tokens&&inputs===3);pending=admitted=true;
      await cfg.application.probeIndex();active();need(await proof());active();
      await wire.send.call(cfg.wire,Object.freeze(Object.assign(Object.create(null),binding,{op:'inputs-complete',caseId:'AUTH_MAIL'})));
      active();need(await proof());active();
      const ack=data(await wire.next.call(cfg.wire,5000),['schema','ok','caseId','phase']);
      active();need(await proof());active();need(ack.schema===1&&ack.ok===true&&ack.caseId==='AUTH_MAIL'&&ack.phase==='TOKENS');
      remember.expectTokens();tokens=true;return Object.freeze({schema:1,ok:true,caseId:'AUTH_MAIL',phase:'TOKENS'});
    }catch{reject();}finally{if(admitted)pending=false;}
  };
  const cap={};Object.defineProperties(cap,{input:{value:input},completeInputs:{value:completeInputs},stop:{value:()=>{stopped=true;}},
    status:{value:()=>Object.freeze({schema:1,scope:'BUILD_INPUTS_CONTROL_NOT_AUTH_MAIL',phase:tokens?'TOKENS':'INPUTS',inputs,pending,
      code:failed?'INVALID':stopped?'STOPPED':'OK',tokenRegistrations:0,c3:'INCOMPLETE',passed:false,controlPassed:false})}});return Object.freeze(cap);
}

/** One socket by original ref. TCP connect/terminal ACK are not authentication, Java ownership or application PASS. */
export function openPrivacyBrowserChannel(options, dependencies = {}) {
  return openPrivacyBrowserChannelInternal(options,dependencies,false);
}
/** Source-fixed PF02 channel profile, never selected by a peer frame or CLI option. */
export function openPrivacyBuildInputChannel(options, dependencies = {}) {
  return openPrivacyBrowserChannelInternal(options,dependencies,true);
}
export function openPrivacyPublicChannel(options, dependencies = {}) {
  return openPrivacyBrowserChannelInternal(options,dependencies,false,true);
}
/** Source-fixed negative checkpoint profile; no runtime/peer/options selector and no setup activation here. */
export function openPrivacyPublicChannelWithInvalid(options, dependencies = {}) {
  return openPrivacyBrowserChannelInternal(options,dependencies,false,true,true);
}
/** ADMIN-only preparation. Same retained socket/framer; no runtime selection or ownership from peer metadata. */
export function openPrivacyAdminChannel(options, dependencies = {}) {
  return openPrivacyBrowserChannelInternal(options,dependencies,false,false,false,true);
}
/** SESSION-only grammar. Same original socket/framer/lifetimes; not selected by an option or peer field. */
export function openPrivacySessionChannel(options, dependencies = {}) {
  return openPrivacyBrowserChannelInternal(options,dependencies,false,false,false,false,true);
}
/** CONTACT-only grammar, same original socket/framer; no caller flag can select it. */
export function openPrivacyContactChannel(options, dependencies = {}) {
  return openPrivacyBrowserChannelInternal(options,dependencies,false,false,false,false,false,true);
}
function openPrivacyBrowserChannelInternal(options, dependencies, buildInputs, publicProfile=false, publicWithInvalid=false, adminProfile=false, sessionProfile=false, contactProfile=false) {
  const publicActions=publicWithInvalid?['pending','mail','invalid-unchanged','confirmed','idempotent']:['pending','mail','confirmed','idempotent'];
  const adminActions=['inputs-complete','pending','mail','cooldown-unchanged','advance-resend-cooldown','replacement-mail','old-token-unchanged','confirmed','idempotent'];
  const sessionActions=['inputs-complete','advance-access-expiry','old-refresh-rejected-unchanged','logout-refresh-rejected-unchanged'];
  const contactActions=['inputs-complete','created-exact','admin-reads-unchanged','arm-search-failure','restore-and-assert-unchanged','user-denied-unchanged'];
  const guardedProfile=publicProfile||adminProfile||sessionProfile||contactProfile,strictProfile=adminProfile||sessionProfile||contactProfile;
  let cfg, binding, createConnection;
  try {
    cfg = data(options, ['binding','flow','port','admitPeer','afterBrowserClosed','observationMs'], ['binding','flow','port','admitPeer','afterBrowserClosed']);
    binding = projectBinding(cfg.binding);
    const dep = data(dependencies, ['createConnection'], []); createConnection = dep.createConnection ?? (options => net.createConnection(options));
    if (!['AUTH_MAIL','SESSION','CONTACT_LIMIT'].includes(cfg.flow) || buildInputs&&cfg.flow!=='AUTH_MAIL' || typeof cfg.admitPeer !== 'function' || typeof cfg.afterBrowserClosed !== 'function'
      || guardedProfile&&cfg.flow!==(contactProfile?'CONTACT_LIMIT':sessionProfile?'SESSION':'AUTH_MAIL') || (sessionProfile||contactProfile)&&(types.isProxy(cfg.admitPeer)||types.isProxy(cfg.afterBrowserClosed))
      || !Number.isInteger(cfg.port) || cfg.port < 1024 || cfg.port > 65535 || [8080,4200].includes(cfg.port) || typeof createConnection !== 'function') throw new Error();
    cfg.observationMs ??= 5000;
    if (!Number.isInteger(cfg.observationMs) || cfg.observationMs < 1 || cfg.observationMs > 5000) throw new Error();
  } catch { throw invalid('PRIVACY_BROWSER_CHANNEL_ADMISSION'); }
  let socket, frames, attempted = false, connected = false, writeFinished = false, peerEnded = false, socketClosed = false, hadError = false;
  let code = 'OK', phase = 'CONNECTING', transaction = false, reading = false, terminalReading = false, terminalFrame = false, terminalAck = false, contactCleanup = false;
  let finishWork, incompleteWork, closeWork, finishDeadline, connectDeadline, resolveConnect, resolveClose;
  const connect = new Promise(resolve => { resolveConnect = resolve; }), physicalClose = new Promise(resolve => { resolveClose = resolve; });
  const fail = value => { if (code === 'OK') code = value; };
  const need = condition => { if (!condition) throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); };
  const source = () => frames?.sourceStatus() ?? null;
  const cleanSource = ended => { const s = source(); return !!s && !s.failed && s.queuedCount === 0 && s.bufferedBytes === 0 && !s.pendingRead && s.ended === ended; };
  const complete = () => code === 'OK' && terminalAck && connected && writeFinished && peerEnded && socketClosed && !hadError && cleanSource(true);
  const summary = () => Object.freeze({ schema: 1, scope: 'OWN_NODE_CHANNEL_ONLY', code, phase, attempted, socketObserved: !!socket,
    creationUnknown: attempted && !socket, connected, writeFinished, peerEnded, socketClosed, hadError, terminalAck,
    pending: attempted && !socketClosed, transactionPending: transaction || reading, complete: complete(), source: source() });
  const observe = async (work, deadline) => {
    let timer;
    try {
      const remaining = deadline - performance.now(); need(remaining > 0);
      const result = await Promise.race([Promise.resolve(work), new Promise((_, reject) => { timer = setTimeout(() => reject(invalid('PRIVACY_BROWSER_CHANNEL_TIMEOUT')), remaining); })]);
      need(performance.now() <= deadline); return result;
    } finally { clearTimeout(timer); }
  };
  const close = () => closeWork ??= (async () => {
    if (complete()) return;
    const deadline = finishDeadline ?? (phase === 'CONNECTING' ? connectDeadline : null) ?? performance.now() + cfg.observationMs;
    fail('CLOSED_EARLY'); phase = 'CLOSING';
    if (!socket) return; // attempted+unreturned remains UNKNOWN, never a fabricated close/EOF.
    try { if (!socket.writableEnded) socket.end(); } catch { fail('CLOSE'); }
    try { if (!socketClosed) socket.destroy(); } catch { fail('CLOSE'); } // Only the retained own Socket, never host/PID authority.
    try { if (!socketClosed) await observe(physicalClose, deadline); } catch { fail('CLOSE_TIMEOUT'); }
    phase = 'CLOSED_INCOMPLETE';
  })();
  const stopOnFailure = value => { fail(value); void close().catch(() => { fail('CLOSE'); }); };
  const listen = (event, callback) => { try { socket.on(event, callback); } catch { fail('OBSERVER'); } };
  const inspect = () => {
    try {
      const s = source(); need(s && !s.failed);
      if (phase === 'FINISHING' && transaction && !s.bufferedBytes
        && (s.queuedCount === 1 || terminalReading && !s.pendingRead && !s.queuedCount)) terminalFrame = true;
      need(s.queuedCount <= (transaction ? 1 : 0) && (transaction || s.bufferedBytes === 0));
    } catch { stopOnFailure('SOURCE'); }
  };
  const healthy = () => {
    const s = source();
    const ok = code === 'OK' && connected && !!s && !s.failed && s.queuedCount <= (transaction ? 1 : 0)
      && (!s.bufferedBytes || reading || (buildInputs||guardedProfile)&&transaction) && (!s.ended || terminalAck || phase === 'FINISHING' && terminalFrame)
      && (!socketClosed || terminalAck || phase === 'FINISHING' && terminalFrame);
    if (!ok && code === 'OK' && phase !== 'CONNECTING') stopOnFailure('SOURCE'); return ok;
  };
  const ready = Promise.resolve().then(async () => {
    const deadline = connectDeadline = performance.now() + cfg.observationMs;
    try {
      need(code === 'OK' && phase === 'CONNECTING');
      need(await observe(Promise.resolve().then(() => cfg.admitPeer()), deadline) === true); need(code === 'OK' && phase === 'CONNECTING');
      attempted = true;
      socket = createConnection(Object.freeze({ host: '127.0.0.1', port: cfg.port, allowHalfOpen: true })); // FIRST native return instruction retains the original.
      listen('error', () => { hadError = true; resolveConnect(); stopOnFailure('SOCKET_ERROR'); });
      listen('connect', () => { connected = true; resolveConnect(); });
      listen('finish', () => { writeFinished = true; });
      listen('end', () => { peerEnded = true; if (!terminalAck && phase !== 'ENDING_INCOMPLETE' && !(phase === 'FINISHING' && terminalFrame)) stopOnFailure('UNEXPECTED_EOF'); });
      listen('close', error => { socketClosed = true; hadError ||= error === true; resolveConnect(); resolveClose();
        if (!terminalAck && phase !== 'ENDING_INCOMPLETE' && !(phase === 'FINISHING' && terminalFrame)) fail('UNEXPECTED_CLOSE'); });
      try { frames = privateFrames(socket); } catch { fail('OBSERVER'); } // Partial framer prefix never escapes to rollback/detach.
      listen('data', inspect); // Registered AFTER framer: inspect its actual bounded queue/buffer, not another parser.
      need(code === 'OK'); await observe(connect, deadline); need(code === 'OK' && connected && !socketClosed);
      need(await observe(Promise.resolve().then(() => cfg.admitPeer()), deadline) === true);
      need(code === 'OK' && connected && !socketClosed && cleanSource(false)); phase = 'OPEN';
    } catch { fail(attempted && !socket ? 'CREATE_UNKNOWN' : 'ADMISSION_OR_CONNECT'); await close(); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
  });
  void ready.catch(() => {});
  const facade = Object.freeze({
    send: async (frame,...extra) => {
      try {
        if(strictProfile)need(extra.length===0);
        const cleanup=contactProfile&&frame&&!types.isProxy(frame)&&Object.getOwnPropertyDescriptor(frame,'action')?.value==='restore-and-assert-unchanged';
        if(guardedProfile&&!cleanup)need(await cfg.admitPeer()===true);
        need(phase === 'OPEN' && !transaction && healthy());
        const names = ['run','resource','operation','session','nonce'];
        const projected = data(frame, names.concat(['op','caseId','phase','seq','kind','value',...(guardedProfile?['source','action']:[])]), names);
        need(names.every(key => projected[key] === binding[key]));
        if (guardedProfile&&Object.keys(projected).length===10) {
          const actions=contactProfile?contactActions:sessionProfile?sessionActions:adminProfile?adminActions:publicActions;
          need(projected.op===(contactProfile?'contact':sessionProfile?'session':adminProfile?'admin-auth-mail':'public-auth-mail')&&projected.caseId===(contactProfile?'CONTACT':sessionProfile?'SESSION':'AUTH_MAIL')&&projected.source===(contactProfile?'PUBLIC_ADMIN_USER':sessionProfile?'USER':adminProfile?'ADMIN':'PUBLIC')
            && Number.isInteger(projected.seq)&&projected.seq>=1&&projected.seq<=actions.length
            && projected.action===actions[projected.seq-1]);
        } else if (buildInputs&&Object.keys(projected).length===7) {
          need(projected.op==='inputs-complete'&&projected.caseId==='AUTH_MAIL');
        } else if (Object.keys(projected).length !== 5) {
          need(Object.keys(projected).length === 11 && projected.op === 'register-known' && projected.caseId === cfg.flow
            && ['INPUTS','TOKENS'].includes(projected.phase) && Number.isInteger(projected.seq) && projected.seq >= 1 && projected.seq <= 256
            && kinds.some(kind => kind.toUpperCase() === projected.kind) && typeof projected.value === 'string'
            && projected.value.length >= 8 && projected.value.length <= 4096 && projected.value.isWellFormed() && Buffer.byteLength(projected.value) <= 4096);
        }
        need(2 + Object.keys(projected).length - 1 + Object.entries(projected).reduce((sum, [key, value]) => sum + stringBytes(key) + 1
          + (typeof value === 'string' ? stringBytes(value) : String(value).length), 0) <= 4096);
        contactCleanup=cleanup;transaction = true; await frames.send(Object.freeze(projected)); need(code === 'OK');
        if(guardedProfile&&!contactCleanup)need(await cfg.admitPeer()===true);
        if(strictProfile)need(phase==='OPEN'&&transaction&&healthy());
      }
      catch { stopOnFailure('TRANSACTION'); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
    },
    next: async (timeout,...extra) => {
      try { if(strictProfile)need(extra.length===0);if(guardedProfile&&!contactCleanup)need(await cfg.admitPeer()===true);need(phase === 'OPEN' && transaction && !reading && timeout === 5000); reading = true;
        const value = await frames.next(5000);if(guardedProfile&&!contactCleanup)need(await cfg.admitPeer()===true);
        if(strictProfile)need(phase==='OPEN'&&code==='OK');transaction = false; reading = false; contactCleanup=false; need(healthy()); return value;
      } catch { reading = false; stopOnFailure('TRANSACTION'); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
    }, healthy,
  });
  const finish = () => finishWork ??= (async () => {
    finishDeadline = performance.now() + cfg.observationMs;
    try {
      need(!buildInputs&&!guardedProfile&&phase === 'OPEN' && !transaction && !reading && healthy()); phase = 'FINISHING';
      need(await observe(Promise.resolve().then(() => cfg.afterBrowserClosed()), finishDeadline) === true); need(code === 'OK' && cleanSource(false));
      transaction = true;
      await observe(frames.send(Object.freeze(Object.assign(Object.create(null), binding, { op: 'browser-closed', caseId: cfg.flow }))), finishDeadline);
      need(code === 'OK'); terminalReading = reading = true;
      const ack = data(await observe(frames.next(Math.max(1, Math.floor(finishDeadline - performance.now()))), finishDeadline), ['schema','ok','caseId','closed']);
      need(code === 'OK' && ack.schema === 1 && ack.ok === true && ack.caseId === cfg.flow && ack.closed === true
        && (!peerEnded || terminalFrame)); terminalAck = true; transaction = reading = terminalReading = false;
      const s = source(); need(s && !s.failed && !s.queuedCount && !s.bufferedBytes && !s.pendingRead);
      if (!socket.writableEnded) socket.end();
      if (!socketClosed) await observe(physicalClose, finishDeadline);
      need(complete()); phase = 'CLOSED';
    } catch { fail('FINISH'); transaction = reading = terminalReading = false; await close(); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
  })();
  // Setup-only EOF is NOT the browser-closed protocol. Observe both FINs and the real framer EOF
  // before cleanup may destroy the socket; never manufacture terminalAck/complete from this path.
  const endIncomplete = (...args) => incompleteWork ??= (async () => {
    const deadline = performance.now() + cfg.observationMs;
    try {
      if(strictProfile){
        need(args.length===0&&phase==='OPEN'&&!transaction&&!reading&&healthy()&&cleanSource(false));
        phase='PREPARING_INCOMPLETE'; // Seal new IO BEFORE awaiting the caller's retained physical joins.
        need(await observe(Promise.resolve().then(()=>cfg.admitPeer()),deadline)===true);
        need(await observe(Promise.resolve().then(()=>cfg.afterBrowserClosed()),deadline)===true);
        need(await observe(Promise.resolve().then(()=>cfg.admitPeer()),deadline)===true);
      }
      need(phase === (strictProfile?'PREPARING_INCOMPLETE':'OPEN') && !transaction && !reading && healthy() && cleanSource(false));
      phase = 'ENDING_INCOMPLETE';
      socket.end();
      if (!socketClosed) await observe(physicalClose, deadline);
      if(strictProfile)need(await observe(Promise.resolve().then(()=>cfg.admitPeer()),deadline)===true);
      need(code === 'OK' && connected && writeFinished && peerEnded && socketClosed && !hadError && cleanSource(true));
      fail('CLOSED_EARLY'); phase = 'CLOSED_INCOMPLETE';
    } catch { fail('INCOMPLETE_EOF'); await close(); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
  })();
  const capability = {};
  Object.defineProperties(capability, { ready: { value: ready }, wire: { value: () => {
    try { need(phase === 'OPEN' && healthy()); return facade; } catch { stopOnFailure('TRANSACTION'); throw invalid('PRIVACY_BROWSER_CHANNEL_INVALID'); }
  } },
    finish: { value: finish }, endIncomplete: { value: endIncomplete }, close: { value: close }, summary: { value: summary } });
  if(guardedProfile)Object.defineProperty(capability,'awaitClosed',{value:async()=>{
    void close().catch(()=>{});await ready.catch(()=>{});if(attempted)await physicalClose;return summary();
  }});
  return Object.freeze(capability); // JSON {}; ready is actual TCP connect only. No Java handler/fixture implemented here.
}

const applicationInputs=['angular.json','package.json','package-lock.json','tsconfig.json','tsconfig.app.json','src','public','node_modules'];
const sdkOmissions=new Set(['.bin','.cache','.vite']);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fileIdentity=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const regular=stat=>{if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n)throw invalid('PRIVACY_APPLICATION_INVALID');return stat;};
function applicationSlot(handles){let resolve;const slot={handle:null,closed:false,done:new Promise(done=>{resolve=done;})};slot.resolve=resolve;handles.add(slot);return slot;}
const applicationFileIo=Object.freeze({open:nativeApplicationOpen,lstat,allocate:size=>Buffer.allocUnsafe(size)});
async function applicationFile(file,handles,{remaining=2147483648,maxSize=2147483648,expectedSize,observed,text=false}={},io=applicationFileIo,trace) {
  const step=(op,action)=>trace?trace.wait(op,action):action();
  await step('GATE',()=>owned(file));const before=regular(await step('STAT',()=>io.lstat(file,{bigint:true})));if(!samePhysicalPath(file,await step('STAT',()=>realpath(file))))throw invalid('PRIVACY_APPLICATION_INVALID');
   trace?.check?.(); // A cancelled pool job must not register a slot for an opener it will never invoke.
   const opener=io.open,slot=applicationSlot(handles);let size,hash,content;
    try{slot.handle=await step('OPEN',async()=>{
      try{return await Reflect.apply(opener,io,[file,'r']);}
      catch(error){
        // Only this exact native API rejection proves no handle was created/delivered. Custom unreturned factories stay UNKNOWN.
        if(opener===nativeApplicationOpen){slot.notCreated=true;handles.delete(slot);slot.resolve();}
        throw error;
      }
    });const accepted=regular(await step('STAT',()=>slot.handle.stat({bigint:true})));
    if(!Number.isSafeInteger(remaining)||remaining<0||!Number.isSafeInteger(maxSize)||maxSize<0||accepted.size<0n
      ||accepted.size>BigInt(remaining)||accepted.size>BigInt(maxSize)||expectedSize!==undefined&&(!Number.isSafeInteger(expectedSize)||expectedSize<0||accepted.size!==BigInt(expectedSize))
      ||!fileIdentity(before,accepted)||observed&&!fileIdentity(observed,accepted)
      ||!fileIdentity(accepted,regular(await lstat(file,{bigint:true}))))throw invalid('PRIVACY_APPLICATION_INVALID');
    // Quota/identity are admitted on THIS FD before allocation, decoding, hashing or the first read.
    size=Number(accepted.size);hash=createHash('sha256');const scratch=io.allocate(Math.min(65536,size),file);if(text)content=io.allocate(size,file);
     for(let position=0;position<size;){const length=Math.min(scratch.length,size-position),result=await step('READ',()=>slot.handle.read(scratch,0,length,position));
      if(!Number.isInteger(result.bytesRead)||result.bytesRead<1||result.bytesRead>length)throw invalid('PRIVACY_APPLICATION_INVALID');
       const chunk=scratch.subarray(0,result.bytesRead);hash.update(chunk);if(text)chunk.copy(content,position);position+=result.bytesRead;trace?.read(result.bytesRead);}
    if(!fileIdentity(accepted,regular(await slot.handle.stat({bigint:true})))||!fileIdentity(accepted,regular(await lstat(file,{bigint:true}))))throw invalid('PRIVACY_APPLICATION_INVALID');
   }finally{if(slot.handle){await step('CLOSE_FD',()=>slot.handle.close());slot.closed=true;handles.delete(slot);slot.resolve();}}
  if(!fileIdentity(before,regular(await lstat(file,{bigint:true}))))throw invalid('PRIVACY_APPLICATION_INVALID');
    trace?.file();return {size,sha256:hash.digest('hex'),identity:before,...(text?{text:content.toString('utf8')}:{})};
}
export { applicationFile as __privacyApplicationFile }; // Private Node lifecycle seam; executes the same file-owner algorithm.
const applicationCopyProfiles=Object.freeze({base:4,owner:16}); // Source-fixed private profiles, never CLI/IPC/caller metadata authority.
async function copyApplicationFiles(files,source,directory,handles,diagnostic,gate,active,io=applicationFileIo,copy=copyFile,profile=applicationCopyProfiles.base){
  if(profile!==applicationCopyProfiles.base&&profile!==applicationCopyProfiles.owner)throw invalid('PRIVACY_APPLICATION_INVALID');
  // Whole admitted source quota, never a fresh 2GiB allowance per worker. No effects/promises before preflight.
  let bytes=0;for(const row of files.values()){
    if(!Number.isSafeInteger(row.size)||row.size<0||row.size>2147483648-bytes)throw invalid('PRIVACY_APPLICATION_INVALID');bytes+=row.size;
  }if(files.size>100000)throw invalid('PRIVACY_APPLICATION_INVALID');
  const iterator=files.entries(),results=new Array(files.size);let ordinal=0,failed=false,firstError;
  const stop=(error,context)=>{if(!failed){failed=true;firstError=error;context.record('ERROR',error);}};
  const check=()=>{if(failed||!active())throw firstError??invalid('PRIVACY_APPLICATION_INVALID');};
  const worker=async()=>{const context=diagnostic.fork(),scope=context.scope('COPY_FILES');
    const step=(operation,action)=>scope.wait(operation,async()=>{
      try{if(operation!=='CLOSE_FD')check();const result=await action();
        // OPEN must deliver its FD into the existing slot BEFORE any cancellation is allowed to throw.
        if(!['OPEN','CLOSE_FD'].includes(operation))check();return result;
      }catch(error){stop(error,context);throw error;}
    });
    const trace={wait:step,read:scope.read,file:scope.file,check};
    while(!failed&&active()){
      const entry=iterator.next();if(entry.done)return;const index=ordinal++,[name,row]=entry.value; // Admission is synchronous, before any await.
      try{
        await step('GATE',gate);const from=path.join(source,...name.split('/')),to=path.join(directory,...name.split('/'));
        if(!fileIdentity(row.identity,regular(await step('STAT',()=>lstat(from,{bigint:true})))))throw invalid('PRIVACY_APPLICATION_INVALID');
        await step('COPY',()=>copy(from,to,constants.COPYFILE_EXCL));
        const actual=await step('FILE_VERIFY',()=>applicationFile(to,handles,{remaining:row.size,maxSize:row.size,expectedSize:row.size},io,trace));
        if(actual.sha256!==row.sha256||!fileIdentity(row.identity,regular(await step('STAT',()=>lstat(from,{bigint:true})))))throw invalid('PRIVACY_APPLICATION_INVALID');
        check();results[index]=[name,actual];diagnostic.copied(row.size);
      }catch(error){stop(error,context);return;}
    }
  };
  await Promise.all(Array.from({length:profile},()=>worker())); // Exactly 4 OR 16 loops; never one promise per file/directory.
  if(failed)throw firstError;check();return results;
}
export { copyApplicationFiles as __privacyCopyApplicationFiles };
async function applicationTree(directory,handles,primary=false,entryLimit=100000,byteLimit=2147483648,expectedFiles,io=applicationFileIo,trace,active=()=>true) {
  const files=new Map(),dirs=new Set(['']),dirIds=new Map(),aliases=new Set();let entries=0,bytes=0,failed=false,firstError,wake;
  const stop=(error,scope)=>{if(!failed){failed=true;firstError=error;scope?.record?.('ERROR',error);}};
  const check=()=>{if(failed||!active())throw firstError??invalid('PRIVACY_APPLICATION_INVALID');};
  const step=(scope,operation,action)=>{const run=async()=>{
    try{if(operation!=='CLOSE_FD')check();const result=await action();if(!['OPEN','CLOSE_FD'].includes(operation))check();return result;}
    catch(error){stop(error,scope);throw error;}
  };return scope?scope.wait(operation,run):run();};
  // One fixed window per traversal, not per directory. Only these 16 jobs can retain file scratch/FD refs.
  const lanes=Array.from({length:16},()=>{const scope=trace?.fork?.()??trace;return {scope,work:null,
    fileTrace:{wait:(operation,action)=>step(scope,operation,action),read:scope?.read??(()=>{}),file:scope?.file??(()=>{}),check}};});
  const available=async()=>{while(true){check();const lane=lanes.find(lane=>!lane.work);if(lane)return lane;
    await new Promise(resolve=>{wake=resolve;});}}; // One producer waiter, not repeated race subscriptions on a slow FD.
  const meta=(operation,action)=>step(trace,operation,action);
  const walk=async(folder,relative,depth)=>{
    check();if(depth>64)throw invalid('PRIVACY_APPLICATION_INVALID');await meta('GATE',()=>owned(folder));const s=await meta('STAT',()=>lstat(folder));
    if(!s.isDirectory()||s.isSymbolicLink()||!samePhysicalPath(folder,await meta('STAT',()=>realpath(folder))))throw invalid('PRIVACY_APPLICATION_INVALID');
    dirIds.set(relative,{dev:s.dev,ino:s.ino});
    for(const entry of await meta('TREE',()=>readdir(folder,{withFileTypes:true}))){
      check();
      if(primary&&(entry.name.startsWith('.env')||(relative==='node_modules'||relative.startsWith('node_modules/'))&&sdkOmissions.has(entry.name)))continue;
      if(++entries>entryLimit)throw invalid('PRIVACY_APPLICATION_INVALID');
      const name=relative?relative+'/'+entry.name:entry.name,alias=name.toLowerCase();if(aliases.has(alias))throw invalid('PRIVACY_APPLICATION_INVALID');aliases.add(alias);
      if(primary&&!relative&&!applicationInputs.includes(entry.name))continue;
       const file=path.join(folder,entry.name);
       if(entry.isDirectory()){
         const stat=await meta('STAT',()=>lstat(file,{bigint:true}));
         if(stat.isSymbolicLink()||!stat.isDirectory())throw invalid('PRIVACY_APPLICATION_INVALID');
         dirs.add(name);await walk(file,name,depth+1);
       }else{
          const wanted=expectedFiles?.get(name);if(expectedFiles&&!wanted)throw invalid('PRIVACY_APPLICATION_INVALID');
          const lane=await available();check();files.set(name,undefined); // DFS insertion order, never completion order.
          lane.work=(async()=>{try{
            // The SAME 16 lanes own metadata admission too: one slow file stat cannot serialize free siblings.
            // Dirent selects a lane, never grants type/identity/quota; the fresh native stat remains mandatory.
            const stat=regular(await step(lane.scope,'STAT',()=>lstat(file,{bigint:true}))),size=Number(stat.size),remaining=byteLimit-bytes;
            if(!Number.isSafeInteger(size)||size<0||!Number.isSafeInteger(remaining)||remaining<0||stat.size>BigInt(remaining))throw invalid('PRIVACY_APPLICATION_INVALID');
            bytes+=size; // One synchronous reservation against the traversal total, BEFORE file opener/allocation/read.
            const row=await applicationFile(file,handles,{remaining:size,maxSize:wanted?.size??2147483648,expectedSize:wanted?.size??size,observed:stat},io,lane.fileTrace);
            check();files.set(name,row);}catch(error){stop(error,lane.scope);}finally{lane.work=null;const notify=wake;wake=undefined;notify?.();}})();
       }
     }
   };
  try{await walk(directory,'',0);}catch(error){stop(error,trace);}
  await Promise.all(lanes.map(lane=>lane.work).filter(Boolean)); // Drain admitted jobs, including closes, even after abort.
  if(failed)throw firstError;check();return {files,dirs,dirIds,entries,bytes};
}
export { applicationTree as __privacyApplicationTree }; // Same traversal used by the owner; private Node seam, fixed profile16.
function outputPath(value) {
  if(typeof value!=='string'||!value.length||value.length>1024||!value.isWellFormed()||Buffer.byteLength(value)>1024||value!==value.normalize('NFC')
    ||/[\\:%?#<>"|*\x00-\x1f\x7f]/.test(value)||value.split('/').some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)))throw invalid('PRIVACY_APPLICATION_INVALID');
  return value;
}
function producerOutput(value) {
  const manifest=data(value,['schema','version','rows','fingerprint']);
  if(manifest.schema!==1||manifest.version!=='21.2.7'||!Array.isArray(manifest.rows)||types.isProxy(manifest.rows)||Object.getPrototypeOf(manifest.rows)!==Array.prototype
    ||manifest.rows.length<1||manifest.rows.length>2048||Reflect.ownKeys(manifest.rows).length!==manifest.rows.length+1)throw invalid('PRIVACY_APPLICATION_INVALID');
  const rows=[],seen=new Set();let bytes=0,previous='';
  for(let index=0;index<manifest.rows.length;index++){
    const field=Object.getOwnPropertyDescriptor(manifest.rows,String(index));if(!field||!('value'in field))throw invalid('PRIVACY_APPLICATION_INVALID');
    const row=data(field.value,['path','type','size','sha256']),name=outputPath(row.path);
    if(![0,1,4].includes(row.type)||!name.startsWith(row.type===4?'dist/':'dist/browser/')||name<=previous||seen.has(name.toLowerCase())
      ||!Number.isSafeInteger(row.size)||row.size<0||row.size>33554432||row.size>268435456-bytes||typeof row.sha256!=='string'||!/^[a-f0-9]{64}$/.test(row.sha256))throw invalid('PRIVACY_APPLICATION_INVALID');
    previous=name;seen.add(name.toLowerCase());bytes+=row.size;rows.push(Object.freeze({path:name,type:row.type,size:row.size,sha256:row.sha256}));
  }
  const body={schema:1,version:'21.2.7',rows},text=JSON.stringify(body);
  if(Buffer.byteLength(text)+100>1048576||manifest.fingerprint!==digest(Buffer.from(text)))throw invalid('PRIVACY_APPLICATION_INVALID');
  return Object.freeze({...body,rows:Object.freeze(rows),fingerprint:manifest.fingerprint});
}
function producerState(value) {
  const state=data(value,['schema','scope','code','stopped','closed','complete','outputs','jobOutputs','loggerErrors','iteratorClosed','jobClosed','creationSettled','native','producerManifest']);
  const native=data(state.native,['processes','threads','unknown','closed','errors']);
  if(state.schema!==1||state.scope!=='PRIVACY_BUILD_ISOLATE_OBSERVED_ONLY'||state.code!=='OK'||state.stopped!==false||state.closed!==true||state.complete!==true
    ||state.iteratorClosed!==true||state.jobClosed!==true||state.creationSettled!==true||state.loggerErrors!==0
    ||![state.outputs,state.jobOutputs].every(n=>Number.isInteger(n)&&n>0&&n<=65535)||native.closed!==true||native.errors!==0||native.unknown!==0
    ||![native.processes,native.threads].every(n=>Number.isInteger(n)&&n>=0&&n<=128)||native.processes+native.threads>128)throw invalid('PRIVACY_APPLICATION_INVALID');
  return producerOutput(state.producerManifest);
}

/** Own copy/build/HTTP infrastructure only. All gates are live private refs, never endpoint/manifest cleanup authority. */
export function createPrivacyBrowserApplication(options,dependencies={}) {
  let cfg,dep;
  try{
    cfg=data(options,['runId','originals','admitApplication','admitApi']);
    if(typeof cfg.runId!=='string'||cfg.runId.length!==54||!run.test(cfg.runId)||typeof cfg.admitApplication!=='function'||typeof cfg.admitApi!=='function'
      ||!cfg.originals||types.isProxy(cfg.originals)||typeof Object.getOwnPropertyDescriptor(cfg.originals,'startBuilder')?.value!=='function')throw new Error();
    const extra=data(dependencies,['frontend','receipt','Worker','createServer','observationMs','fileIo'],[]);
    dep={frontend,receipt:directory=>frontendReceipt(directory),Worker:workerThreads.Worker,createServer:handler=>http.createServer(handler),observationMs:15000,fileIo:applicationFileIo,...extra};
    dep.fileIo=data(dep.fileIo,['open','lstat','allocate']);if(['open','lstat','allocate'].some(key=>typeof dep.fileIo[key]!=='function'))throw new Error();
    if(typeof dep.frontend!=='string'||typeof dep.receipt!=='function'||typeof dep.Worker!=='function'||typeof dep.createServer!=='function'
      ||!Number.isInteger(dep.observationMs)||dep.observationMs<1||dep.observationMs>15000)throw new Error();
  }catch{throw invalid('PRIVACY_APPLICATION_ADMISSION');}
  const runDir=path.join(root,'reports','privacy-browser',cfg.runId),directory=path.join(runDir,'application'),temp=path.join(runDir,'application-tmp');
  let runIdentity,journalWork,journalHandle,journalClosed=false,journalState,journalErrorCode;
  // One retained write, installed synchronously by record, BEFORE its first await. Never joins build/Worker settlement.
  const publishDiagnostic=prefix=>{
    // A rejected method cannot reopen a completed close scope. Explicit verification owns a NEW awaited IO scope.
    if(closeCompleteDone&&verifications===0)return; // The diagnostic was already retained in RAM by record(), before this callback.
    journalState='PENDING';journalWork??=Promise.resolve().then(async()=>{
    try{
      const text=JSON.stringify({schema:1,scope:'PARTIAL_APPLICATION_DIAGNOSTIC_NOT_RESULT',applicationDiagnostic:projectPrivacyApplicationDiagnostic(prefix)})+'\n';
      need(Buffer.byteLength(text)<=4096&&!!runIdentity);
      const parent=await lstat(await owned(runDir),{bigint:true});need(parent.isDirectory()&&!parent.isSymbolicLink()&&parent.dev===runIdentity.dev&&parent.ino===runIdentity.ino);
      const file=await owned(path.join(runDir,'application-diagnostic.json'));
      journalHandle=await dep.fileIo.open(file,'wx',0o600);
      try{
        need(regular(await journalHandle.stat({bigint:true})).size===0n);
        await journalHandle.writeFile(text,'utf8');await journalHandle.sync();
        const accepted=regular(await journalHandle.stat({bigint:true}));need(accepted.size===BigInt(Buffer.byteLength(text))&&fileIdentity(accepted,regular(await lstat(file,{bigint:true}))));
      }catch(error){journalErrorCode??=applicationErrorCode(error);throw error;}
      finally{try{await journalHandle.close();journalClosed=true;}catch(error){journalErrorCode??=applicationErrorCode(error);throw error;}}
      journalState='WRITTEN';
    }catch(error){journalErrorCode??=applicationErrorCode(error);journalState='FAILED';fail('DIAGNOSTIC_WRITE');}
  });};
  const diagnostic=createPrivacyApplicationDiagnostic(undefined,publishDiagnostic),wait=diagnostic.wait,closeDiagnostic=diagnostic.fork();
  let code='OK',closing=false,closed=false,servable=false,created=false,identity,tempIdentity,server,listenDone=false,serverClosed=false,serverAttempt=false;
  let building,workerCap,worker,workerAttempt=false,stopSent=false,producer,producerMessages=0,copy,sourceBefore,receiptBefore,verified=false,closeWork,closeOriginal,closeComplete,closeCompleteOriginal,closeCompleteDone=false,closeCompleteSettled=false,closeView,boundApiOrigin,httpFailure,verifications=0;
  const indexProbes=new Set();let indexProbeWork,indexProbed=false;
  const handles=new Set(),sockets=new Set(),socketJoins=new Set(),tasks=new Set(),streams=new Set(),expected=new Map(),expectedDirs=new Set(['']),directoryIds=new Map();let requests=0;
  let resolveServerClosed,serverTerminal=new Promise(resolve=>{resolveServerClosed=resolve;});
  const fail=value=>{if(code==='OK')code=value;servable=false;verified=false;queueMicrotask(()=>{void awaitClosed().catch(()=>{});});};
  const need=condition=>{if(!condition)throw invalid('PRIVACY_APPLICATION_INVALID');};
  const gate=async()=>{need(!closing&&code==='OK');need(await cfg.admitApplication()===true);need(!closing&&code==='OK');};
  const observe=async work=>{let timer;try{return await Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(invalid('PRIVACY_APPLICATION_TIMEOUT')),dep.observationMs);})]);}finally{clearTimeout(timer);}};
  const primaryFingerprint=tree=>digest(Buffer.from(JSON.stringify([...tree.files].sort(([a],[b])=>a<b?-1:1).map(([file,row])=>({file,size:row.size,sha256:row.sha256})))));
  const receiptFingerprint=value=>digest(Buffer.from(JSON.stringify(value.actual)));
  const verifyTree=async(trace=diagnostic)=>{
    const wait=trace.wait;
    verifications++;
    try{
      const postClose=closing,treeActive=()=>postClose||!closing&&code==='OK'; // A new post-close verification owns a NEW, unsealed traversal.
      need(created&&identity&&copy&&producer);const now=await lstat(await owned(directory),{bigint:true});need(now.dev===identity.dev&&now.ino===identity.ino&&!now.isSymbolicLink());
      const limitBytes=[...expected.values()].reduce((sum,row)=>sum+row.size,0);
       const actual=await wait('OUTPUT_VERIFY','TREE',()=>applicationTree(directory,handles,false,expected.size+expectedDirs.size-1,limitBytes,expected,dep.fileIo,trace.scope('OUTPUT_VERIFY'),treeActive));need(actual.files.size===expected.size&&actual.dirs.size===expectedDirs.size);
      for(const name of actual.dirs){need(expectedDirs.has(name));const current=actual.dirIds.get(name),before=directoryIds.get(name);
        if(before)need(before.dev===current.dev&&before.ino===current.ino);else directoryIds.set(name,current);}
      for(const [name,row] of actual.files){const wanted=expected.get(name);need(wanted&&wanted.size===row.size&&wanted.sha256===row.sha256);
        if(wanted.identity)need(fileIdentity(wanted.identity,row.identity));else wanted.identity=row.identity;}
       const source=await wait('SOURCE_RECHECK','TREE',()=>applicationTree(dep.frontend,handles,true,100000,2147483648,copy.files,dep.fileIo,trace.scope('SOURCE_RECHECK'),treeActive));need(primaryFingerprint(source)===sourceBefore);
      for(const [name,row]of copy.files)need(fileIdentity(row.identity,source.files.get(name).identity));
      for(const [name,before]of copy.dirIds){const current=source.dirIds.get(name);need(current&&current.dev===before.dev&&current.ino===before.ino);}
      need(receiptFingerprint(await wait('RECEIPT_RECHECK','RECEIPT',()=>dep.receipt(dep.frontend)))===receiptBefore);
      const tempNow=await lstat(await owned(temp),{bigint:true});need(tempIdentity&&tempNow.dev===tempIdentity.dev&&tempNow.ino===tempIdentity.ino&&!tempNow.isSymbolicLink());
      const scratch=await applicationTree(temp,handles,false,0,0,undefined,dep.fileIo,undefined,treeActive);need(scratch.files.size===0&&scratch.dirs.size===1);verified=code==='OK';return verified;
    }catch(error){trace.record('ERROR',error);fail('VERIFY');verified=false;return false;}finally{verifications--;}
  };
  const sendFixed=(response,status)=>{response.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});response.end();};
  const routes=new Set(['/','/iniciar-sesion','/registrarse','/verificar-email','/dashboard','/dashboard/clientes','/dashboard/usuarios','/dashboard/contactos','/dashboard/empresas','/dashboard/tareas']);
  const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf','.eot':'application/vnd.ms-fontobject','.wasm':'application/wasm','.webmanifest':'application/manifest+json','.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8'};
  const httpCodes=new Set(['ENOENT','EACCES','EPERM','EBADF','EIO','ECONNRESET','EPIPE','ETIMEDOUT','ERR_STREAM_PREMATURE_CLOSE','ERR_STREAM_DESTROYED']);
  const recordHttp=(stage,error,state)=>{if(httpFailure)return;let errorCode='UNKNOWN';
    if(error&&!types.isProxy(error)&&types.isNativeError(error)){const d=Object.getOwnPropertyDescriptor(error,'code');if(d&&'value'in d&&typeof d.value==='string'&&d.value.length<=40&&httpCodes.has(d.value))errorCode=d.value;}
    httpFailure={stage,errorCode,state};};
  const request=async(req,res)=>{
    let slot,stream,streamClosed,active=false,stage='GATE';
    const wire={expectedBytes:0,sentBytes:0,streamEnd:false,streamClose:false,responseFinish:false,responseClose:false,aborted:false};
    const abort=error=>{wire.aborted=true;if(active){recordHttp('RESPONSE',error,wire);fail('HTTP_FILE');}stream?.destroy(invalid('PRIVACY_APPLICATION_INVALID'));};
    const responseTerminal=new Promise(resolve=>{res.once('finish',()=>{wire.responseFinish=true;resolve(true);});res.once('close',()=>{wire.responseClose=true;if(!res.writableFinished)abort();resolve(wire.responseFinish&&res.writableFinished);});
      res.once('error',error=>{abort(error);resolve(false);});});
    req.on('error',error=>{abort(error);res.destroy();});
    try{
      if(closing||!servable){sendFixed(res,503);return;}requests=Math.min(10001,requests+1);if(requests>10000){sendFixed(res,503);return;}
      const target=req.url;if(typeof target!=='string'||target.length>4096||!target.isWellFormed()||!target.startsWith('/')||target.startsWith('//')||/[\\\x00-\x20\x7f#]/.test(target)) {sendFixed(res,400);return;}
      const raw=target.split('?')[0];let decoded;try{decoded=decodeURIComponent(raw);}catch{sendFixed(res,400);return;}
      if(/[\\:%?#\x00-\x1f\x7f]/.test(decoded)||decoded.includes('//')||decoded.split('/').some(part=>part==='.'||part==='..')||/%(?:2e|2f|5c|25)/i.test(raw)){sendFixed(res,400);return;}
      if(!['GET','HEAD'].includes(req.method)){sendFixed(res,405);return;}
      if(req.headers.range){sendFixed(res,416);return;}
      if(/^\/(?:src|node_modules|\.angular|\.cache|\.env)(?:\/|\.|$)/i.test(decoded)){sendFixed(res,404);return;}
      const relative=decoded==='/'?'index.html':decoded.slice(1);let name='dist/browser/'+relative;
      if(!expected.has(name)){if(!routes.has(decoded)){sendFixed(res,404);return;}name='dist/browser/index.html';}
      const row=expected.get(name),type=mime[path.extname(name)];if(!row||!type){sendFixed(res,404);return;}
      active=true;wire.expectedBytes=req.method==='HEAD'?0:row.size;
      await gate();need(await cfg.admitApi(boundApiOrigin)===true);need(!closing);stage='OPEN';const file=path.join(directory,...name.split('/'));await owned(file);const before=regular(await lstat(file,{bigint:true}));need(fileIdentity(row.identity,before));
      slot=applicationSlot(handles);slot.handle=await dep.fileIo.open(file,'r');const accepted=regular(await slot.handle.stat({bigint:true}));need(!closing&&!wire.aborted&&accepted.size===BigInt(row.size)&&fileIdentity(before,accepted));
      const hash=createHash('sha256'),scratch=Buffer.allocUnsafe(65536);
      stage='PRE_READ';for(let position=0;position<row.size;){const length=Math.min(scratch.length,row.size-position),r=await slot.handle.read(scratch,0,length,position);need(!closing&&!wire.aborted&&Number.isInteger(r.bytesRead)&&r.bytesRead>0&&r.bytesRead<=length);position+=r.bytesRead;hash.update(scratch.subarray(0,r.bytesRead));}
      stage='PRE_STAT';need(hash.digest('hex')===row.sha256&&fileIdentity(before,regular(await slot.handle.stat({bigint:true})))&&fileIdentity(before,regular(await lstat(file,{bigint:true})))&&!closing&&!wire.aborted);
      stage='SEND';
      res.writeHead(200,{'Content-Type':type,'Content-Length':row.size,'Cache-Control':'no-store'});
      if(req.method==='HEAD'||row.size===0){stage='RESPONSE';res.end();need(await responseTerminal);return;}
      const sentHash=createHash('sha256');let readBytes=0,lastChunk;
      // The reader stream owns no FD: destroy/autoDestroy cannot invalidate the owner's poststat or double-close it.
      stream=Readable.from((async function*(){while(readBytes<row.size){need(!closing&&!wire.aborted);const chunk=Buffer.allocUnsafe(Math.min(65536,row.size-readBytes));stage='READ';
        const result=await slot.handle.read(chunk,0,chunk.length,readBytes);need(!closing&&!wire.aborted&&Number.isInteger(result.bytesRead)&&result.bytesRead>0&&result.bytesRead<=chunk.length);
        const bytes=chunk.subarray(0,result.bytesRead);readBytes+=result.bytesRead;sentHash.update(bytes);stage='SEND';
        if(readBytes===row.size)lastChunk=bytes;else yield bytes;}})(),{objectMode:false});streams.add(stream);
      streamClosed=new Promise(resolve=>stream.once('close',()=>{wire.streamClose=true;streams.delete(stream);resolve();}));
      await new Promise((resolve,reject)=>{stream.once('end',()=>{wire.streamEnd=true;resolve();});stream.once('close',()=>{if(!stream.readableEnded)reject(invalid('PRIVACY_APPLICATION_INVALID'));});
        stream.once('error',reject);stream.pipe(res,{end:false});stream.on('data',bytes=>{wire.sentBytes+=bytes.length;});});
      await streamClosed;stage='POST_STAT';need(!closing&&!wire.aborted&&readBytes===row.size&&lastChunk&&sentHash.digest('hex')===row.sha256);
      need(fileIdentity(accepted,regular(await slot.handle.stat({bigint:true})))&&fileIdentity(accepted,regular(await lstat(file,{bigint:true})))&&!closing&&!wire.aborted);
      // Do not let Content-Length become complete while still awaiting poststat/EOF. At most ONE <=64KiB tail is retained.
      stage='RESPONSE';res.end(lastChunk);wire.sentBytes+=lastChunk.length;need(await responseTerminal);need(wire.sentBytes===wire.expectedBytes&&!wire.aborted);
    }catch(error){recordHttp(stage,error,wire);fail('HTTP_FILE');if(!res.headersSent)sendFixed(res,closing?503:404);else res.destroy();}
    finally{if(stream){stream.destroy();await streamClosed;}if(slot?.handle){try{await slot.handle.close();slot.closed=true;handles.delete(slot);slot.resolve();}catch(error){recordHttp('FD_CLOSE',error,wire);fail('FD_CLOSE');}}}
  };
  const ready=Promise.resolve().then(async()=>{
    try{
      await gate();await owned(runDir);const parent=await lstat(runDir,{bigint:true});need(parent.isDirectory()&&!parent.isSymbolicLink()&&samePhysicalPath(runDir,await realpath(runDir)));runIdentity=parent;
      await gate();await mkdir(directory);created=true;identity=await lstat(directory,{bigint:true});await mkdir(temp);tempIdentity=await lstat(temp,{bigint:true});
      await gate();serverAttempt=true;server=dep.createServer((req,res)=>{if(closing||tasks.size>=64){sendFixed(res,503);return;}
        const task=request(req,res);tasks.add(task);void task.finally(()=>tasks.delete(task)).catch(()=>{fail('HTTP');});});server.maxConnections=64;
      server.on('error',()=>fail('HTTP_SERVER'));server.on('connection',socket=>{sockets.add(socket);let joined;
        joined=new Promise(resolve=>socket.once('close',()=>{sockets.delete(socket);socketJoins.delete(joined);resolve();}));socketJoins.add(joined);
        socket.on('error',()=>{});if(closing||sockets.size>64)socket.destroy();});
      server.on('close',()=>{serverClosed=true;resolveServerClosed();if(!closing&&code==='OK')fail('HTTP_UNEXPECTED_CLOSE');});
      server.on('listening',()=>{listenDone=true;serverClosed=false;serverTerminal=new Promise(resolve=>{resolveServerClosed=resolve;});});
      await new Promise((resolve,reject)=>{server.once('error',reject);server.once('close',()=>reject(invalid('PRIVACY_APPLICATION_INVALID')));server.listen(0,'127.0.0.1',resolve);});listenDone=true;need(!closing&&![8080,4200].includes(server.address().port));
    }catch{fail('PREPARATION');throw invalid('PRIVACY_APPLICATION_INVALID');}
  });void ready.catch(()=>{});
  const build=apiOrigin=>{
    if(building||closing||code!=='OK'){fail('BUILD_ADMISSION');return Promise.reject(invalid('PRIVACY_APPLICATION_INVALID'));}
    building=(async()=>{try{
      await ready;await gate();need(typeof apiOrigin==='string'&&/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(apiOrigin));const uri=new URL(apiOrigin);need(uri.origin===apiOrigin&&+uri.port>=1024&&+uri.port<=65535&&![8080,4200].includes(+uri.port));
      need(await cfg.admitApi(apiOrigin)===true);boundApiOrigin=apiOrigin;await gate();receiptBefore=receiptFingerprint(await wait('RECEIPT','RECEIPT',()=>dep.receipt(dep.frontend)));
      copy=await wait('SOURCE_SNAPSHOT','TREE',()=>applicationTree(dep.frontend,handles,true,100000,2147483648,undefined,dep.fileIo,diagnostic.scope('SOURCE_SNAPSHOT'),()=>!closing&&code==='OK'));sourceBefore=primaryFingerprint(copy);diagnostic.source(copy);
      for(const dir of [...copy.dirs].filter(Boolean).sort((a,b)=>a.split('/').length-b.split('/').length)){await wait('COPY_DIRS','GATE',gate);await wait('COPY_DIRS','MKDIR',()=>mkdir(path.join(directory,...dir.split('/'))));expectedDirs.add(dir);}
      const copied=await copyApplicationFiles(copy.files,dep.frontend,directory,handles,diagnostic,gate,()=>!closing&&code==='OK',dep.fileIo,copyFile,applicationCopyProfiles.owner);
      for(const [name,actual] of copied)expected.set(name,actual); // Commit in original source order, only after all admitted jobs settled successfully.
      const envName='src/environments/environment.development.ts',envText=`export const environment = {\n  production: false,\n  apiUrl: '${apiOrigin}/api'\n};\n`;
      const angularName='angular.json';need(expected.has(envName)&&expected.has(angularName));
      const configRow=expected.get(angularName),configFile=await wait('TRANSFORM','FILE_VERIFY',()=>applicationFile(path.join(directory,angularName),handles,
        {remaining:configRow.size,maxSize:configRow.size,expectedSize:configRow.size,observed:configRow.identity,text:true},dep.fileIo,diagnostic.scope('TRANSFORM')));
      need(configFile.sha256===configRow.sha256);const angular=JSON.parse(configFile.text);angular.cli={...angular.cli,analytics:false,cache:{...angular.cli?.cache,enabled:false}};
      for(const [name,text] of [[envName,envText],[angularName,JSON.stringify(angular,null,2)+'\n']]){await wait('TRANSFORM','GATE',gate);const file=path.join(directory,...name.split('/')),slot=applicationSlot(handles);
        try{slot.handle=await wait('TRANSFORM','OPEN',async()=>open(await owned(file),'r+'));need(fileIdentity(expected.get(name).identity,regular(await wait('TRANSFORM','STAT',()=>slot.handle.stat({bigint:true})))));await wait('TRANSFORM','WRITE',()=>slot.handle.truncate(0));await wait('TRANSFORM','WRITE',()=>slot.handle.writeFile(text));}
        finally{if(slot.handle){await wait('TRANSFORM','CLOSE_FD',()=>slot.handle.close());slot.closed=true;handles.delete(slot);slot.resolve();}}
        const size=Buffer.byteLength(text),actual=await wait('TRANSFORM','FILE_VERIFY',()=>applicationFile(path.join(directory,...name.split('/')),handles,{remaining:size,maxSize:size,expectedSize:size},dep.fileIo,diagnostic.scope('TRANSFORM')));need(actual.sha256===digest(Buffer.from(text)));expected.set(name,actual);}
      const preparedBytes=[...expected.values()].reduce((sum,row)=>sum+row.size,0);
      const prepared=await wait('PREPARED_VERIFY','TREE',()=>applicationTree(directory,handles,false,expected.size+expectedDirs.size-1,preparedBytes,expected,dep.fileIo,diagnostic.scope('PREPARED_VERIFY'),()=>!closing&&code==='OK'));need(prepared.files.size===expected.size&&prepared.dirs.size===expectedDirs.size);
      for(const name of prepared.dirs)need(expectedDirs.has(name));for(const [name,row] of prepared.files)need(expected.get(name)?.sha256===row.sha256);
      for(const [name,id]of prepared.dirIds)directoryIds.set(name,id);
      need(sourceBefore===primaryFingerprint(await wait('SOURCE_RECHECK','TREE',()=>applicationTree(dep.frontend,handles,true,100000,2147483648,copy.files,dep.fileIo,diagnostic.scope('SOURCE_RECHECK'),()=>!closing&&code==='OK')))&&receiptBefore===receiptFingerprint(await wait('RECEIPT_RECHECK','RECEIPT',()=>dep.receipt(dep.frontend))));
      need(await cfg.admitApi(apiOrigin)===true);await gate();
      const env={};for(const key of ['PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','LANG','LC_ALL']){const actual=Object.keys(process.env).find(name=>name.toUpperCase()===key.toUpperCase());if(actual)env[key]=process.env[actual];}
      env.TEMP=env.TMP=env.TMPDIR=temp;env.NG_CLI_ANALYTICS='false';
      workerCap=cfg.originals.startBuilder(()=>{workerAttempt=true;diagnostic.sync('WORKER_CREATE','CREATE',()=>{worker=new dep.Worker(new URL('./qa-business-browser-build.mjs',import.meta.url),{workerData:{directory,privacyBuild:true},env,execArgv:[],stdout:true,stderr:true});});
        worker.on('error',error=>diagnostic.record('ERROR',error));
        try{worker.on('message',value=>{producerMessages=Math.min(2,producerMessages+1);try{need(producerMessages===1);producer=producerState(value);}catch{fail('PRODUCER');}});
          if(closing&&!stopSent){stopSent=true;worker.postMessage('STOP');}}catch{fail('OBSERVER');}return worker;});
      await wait('WORKER_READY','READY',()=>workerCap.ready);if(closing&&worker&&!stopSent&&!workerCap.summary().exited){stopSent=true;worker.postMessage('STOP');}await wait('WORKER_SETTLEMENT','SETTLE',()=>workerCap.settlement);
      const source=workerCap.summary();need(source.sourceComplete&&source.exitCode===0&&source.exited&&source.stdoutEof&&source.stderrEof&&producerMessages===1&&producer&&code==='OK'&&!closing);
      for(const row of producer.rows){need(!expected.has(row.path));expected.set(row.path,{size:row.size,sha256:row.sha256});const parts=row.path.split('/');for(let i=1;i<parts.length;i++)expectedDirs.add(parts.slice(0,i).join('/'));}
      need(await cfg.admitApi(apiOrigin)===true);await gate();need(await verifyTree());need(!closing&&code==='OK');servable=true;return true;
    }catch(error){diagnostic.record('ERROR',error);fail('BUILD');throw invalid('PRIVACY_APPLICATION_INVALID');}})();void building.catch(()=>{});return building;
  };
  // This expectation comes ONLY from the producer row already verified by this same owner.
  const probeIndex=()=>indexProbeWork??=(async()=>{
    const probeOne=(method,row)=>new Promise((resolve,reject)=>{
      let join;const slot={request:null,socket:null,requestClosed:false,socketClosed:false,ended:false,valid:true,done:new Promise(done=>{join=done;})};indexProbes.add(slot);
      let bytes=0;const hash=createHash('sha256');let timer;
      const finish=()=>{if(!slot.requestClosed||!slot.socketClosed)return;
        clearTimeout(timer);indexProbes.delete(slot);join();slot.ended&&slot.valid?resolve():reject(invalid('PRIVACY_APPLICATION_INVALID'));};
      const bad=()=>{slot.valid=false;try{slot.request?.destroy();}catch{};};
      try{
        const uri=new URL(`http://127.0.0.1:${server.address().port}`);
        slot.request=http.request({hostname:'127.0.0.1',port:uri.port,path:'/',method,agent:false},response=>{
          response.once('error',bad);response.once('aborted',bad);
          if(response.statusCode!==200||response.headers['content-type']!=='text/html; charset=utf-8'||response.headers['cache-control']!=='no-store'
            ||response.headers['content-length']!==String(row.size)||response.headers['content-encoding']!==undefined){bad();return;}
          response.on('data',chunk=>{bytes+=chunk.length;if(bytes>(method==='HEAD'?0:row.size)){bad();return;}hash.update(chunk);});
          response.once('end',()=>{slot.ended=true;if(method==='HEAD'?bytes!==0:bytes!==row.size||hash.digest('hex')!==row.sha256)slot.valid=false;finish();});
        });
        slot.request.once('socket',socket=>{slot.socket=socket;socket.once('close',()=>{slot.socketClosed=true;finish();});});
        slot.request.once('close',()=>{slot.requestClosed=true;finish();});slot.request.on('error',bad);
        timer=setTimeout(bad,5000);slot.request.end();
      }catch{bad();reject(invalid('PRIVACY_APPLICATION_INVALID'));} // Unreturned request/socket remains retained, not a fabricated close.
    });
    try{
      await gate();need(servable&&verified&&producer&&await verifyTree());
      need(await cfg.admitApi(boundApiOrigin)===true);await gate();
      const row=expected.get('dist/browser/index.html');need(row&&row.identity&&row.size<=33554432&&/^[a-f0-9]{64}$/.test(row.sha256));
      await wait('PROBE_GET','HTTP',()=>probeOne('GET',row));await Promise.all([...tasks]);await gate();need(await cfg.admitApi(boundApiOrigin)===true);
      await wait('PROBE_HEAD','HTTP',()=>probeOne('HEAD',row));await Promise.all([...tasks]);await gate();need(await cfg.admitApi(boundApiOrigin)===true&&await verifyTree());
      need(!closing&&code==='OK');indexProbed=true;
      return Object.freeze({schema:1,scope:'OWN_INDEX_GET_HEAD_ONLY',size:row.size,sha256:row.sha256});
    }catch(error){diagnostic.record('ERROR',error);fail('HTTP_PROBE');throw invalid('PRIVACY_APPLICATION_INVALID');}
  })();
  const closeActual=()=>{if(closeWork)return closeWork;let resolve,reject;
    closeWork=new Promise((yes,no)=>{resolve=yes;reject=no;}); // Retain BEFORE record/publisher/resource callbacks can reenter.
    closeOriginal=closeDiagnostic.wait('CLOSE_DRAIN','SETTLE',async()=>{
    if(building&&!servable)diagnostic.record('CLOSE_REQUESTED');
    closing=true;servable=false;
    const stopWorker=()=>{try{if(worker&&!stopSent&&!workerCap?.summary().exited){stopSent=true;worker.postMessage('STOP');}}catch{fail('STOP');}};stopWorker();
    const stopHttp=()=>{for(const probe of indexProbes)for(const resource of [probe.request,probe.socket])try{resource?.destroy();}catch{fail('HTTP_CLOSE');}
      for(const stream of streams)try{stream.destroy();}catch{fail('HTTP_CLOSE');}for(const socket of sockets)try{socket.destroy();}catch{fail('HTTP_CLOSE');}
      if(server&&!serverClosed){try{server.close(()=>{});}catch{fail('HTTP_CLOSE');}}};stopHttp();
    await ready.catch(()=>{});stopHttp();await building?.catch(()=>{});stopWorker();await workerCap?.settlement;stopHttp();
    if(server){if(listenDone&&!serverClosed)await serverTerminal;}else if(serverAttempt)await new Promise(()=>{});
    while(socketJoins.size)await Promise.all([...socketJoins]);while(tasks.size)await Promise.all([...tasks]);
    if(indexProbeWork)await indexProbeWork.catch(()=>{});while(indexProbes.size)await Promise.all([...indexProbes].map(slot=>slot.done));
    while(handles.size)await Promise.all([...handles].map(slot=>slot.done));await journalWork;closed=created&&!!identity&&!!tempIdentity&&(!server||serverClosed)&&(!workerCap||!workerCap.summary().pending);
    });void closeOriginal.then(resolve,reject);return closeWork;
  };
  const summary=()=>Object.freeze({schema:1,scope:'OWN_FRONTEND_INFRA_NOT_E2B',code,ready:listenDone&&!closing&&!serverClosed&&code==='OK',servable,created,closed:closed&&closeCompleteDone&&verifications===0&&journalState!=='PENDING'&&(!journalHandle||journalClosed)&&handles.size===0&&streams.size===0&&sockets.size===0&&tasks.size===0,verified,
    buildAttempted:!!building,workerAttempted:workerAttempt,producerMessages,copiedFiles:copy?.files.size??0,outputFiles:producer?.rows.length??0,requests,openFiles:handles.size,openStreams:streams.size,openSockets:sockets.size,
     ...(httpFailure?{httpDiagnostic:Object.freeze({schema:1,stage:httpFailure.stage,errorCode:httpFailure.errorCode,...httpFailure.state})}:{}),
     ...(journalState?{applicationDiagnosticJournal:Object.freeze({state:journalState,closed:journalState!=='PENDING'&&(!journalHandle||journalClosed),...(journalErrorCode?{errorCode:journalErrorCode}:{})})}:{}),
    ...(diagnostic.snapshot()?{applicationDiagnostic:diagnostic.snapshot()}:{})});
  // Retain ONE complete close, independent of bounded observers. No snapshot/boolean can join or restart this work.
  const awaitClosed=()=>{if(closeComplete)return closeComplete;let resolve,reject;
    closeComplete=new Promise((yes,no)=>{resolve=yes;reject=no;}); // Same original lifetime, installed BEFORE closeActual callbacks.
    closeCompleteOriginal=(async()=>{
      await closeActual();if(copy&&producer)await closeDiagnostic.wait('CLOSE_VERIFY','VERIFY',()=>verifyTree(closeDiagnostic));
      await closeDiagnostic.wait('CLOSE_FILES','CLOSE_FD',async()=>{while(handles.size)await Promise.all([...handles].map(slot=>slot.done));});
      await closeDiagnostic.wait('CLOSE_JOURNAL','CLOSE_FD',async()=>{let joinedJournal;do{joinedJournal=journalWork;await joinedJournal;}while(joinedJournal!==journalWork);
        closeCompleteDone=true; // Seal synchronously after the LAST retained journal; no admission gap across the final await.
      });
    })();void closeCompleteOriginal.then(value=>{closeCompleteSettled=true;resolve(value);},error=>{closeCompleteSettled=true;reject(error);});return closeComplete;
  };
  const close=()=>{const complete=awaitClosed(),view=closeView??=observe(closeActual()).then(()=>complete,()=>{closeView=undefined;fail('CLOSE_TIMEOUT');});
    // The 15s observer bounds RAW physical close only. Its success joins the SAME full proof, without a physical timer on crypto.
    return view.then(summary);}; // Re-observation gets live facts, never a cached evidence snapshot or another verification.
  const verify=async()=>{try{if(closing)await awaitClosed();const result=await verifyTree();if(closing)await journalWork;return result;}catch{fail('VERIFY');return false;}};
  const capturePendingDiagnostic=(...args)=>{
    if(args.length)throw invalid('PRIVACY_APPLICATION_DIAGNOSTIC_INVALID');
    if(!closing||!closeComplete||closeCompleteSettled||closeCompleteDone)throw invalid('PRIVACY_APPLICATION_DIAGNOSTIC_UNAVAILABLE');
    if(!diagnostic.snapshot()&&!diagnostic.hasPending())throw invalid('PRIVACY_APPLICATION_DIAGNOSTIC_UNAVAILABLE');
    diagnostic.record('CLOSE_REQUESTED');return diagnostic.snapshot(); // Same immutable, projected first negative; no authority or new close.
  };
  const capability={};Object.defineProperties(capability,{ready:{value:ready},origin:{value:()=>{need(listenDone&&!closing&&!serverClosed&&code==='OK');return `http://127.0.0.1:${server.address().port}`;}},
      build:{value:build},probeIndex:{value:probeIndex},close:{value:close},awaitClosed:{value:awaitClosed},verify:{value:verify},capturePendingDiagnostic:{value:capturePendingDiagnostic},summary:{value:summary}});
    applicationProofs.set(capability,Object.freeze({runId:cfg.runId,originals:cfg.originals,awaitClosed,
      origins:()=>Object.freeze({origin:capability.origin(),apiOrigin:boundApiOrigin}),check:async()=>{
     await gate();need(indexProbed&&!closing&&servable&&verified&&code==='OK');
     need(await cfg.admitApi(boundApiOrigin)===true);need(indexProbed&&!closing&&servable&&verified&&code==='OK');return true;
   }}));return Object.freeze(capability);
}

/** Private reference admission for PUBLIC composition. No caller JSON/URL/boolean mints this proof.
 * Reuses the existing built/probed owner; never rebuilds, copies or repeats its crypto verification. */
export function __privacyPublicApplicationReference(application,runId,originals){
  const proof=applicationProofs.get(application);
  if(!proof||proof.runId!==runId||proof.originals!==originals)throw invalid('PRIVACY_PUBLIC_OWNER_ADMISSION');
  const result={};Object.defineProperties(result,{ready:{value:application.ready},
    probe:{value:()=>application.probeIndex()},check:{value:proof.check},origins:{value:proof.origins},
    actorParent:{value:()=>path.join(root,'reports','privacy-browser',proof.runId)}});
  return Object.freeze(result);
}

function setupOrigin(value){if(typeof value!=='string'||!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(value))throw invalid('PRIVACY_SETUP_INVALID');
  const uri=new URL(value);if(uri.origin!==value||+uri.port<1024||+uri.port>65535||[8080,4200].includes(+uri.port))throw invalid('PRIVACY_SETUP_INVALID');return value;}
export function __probePrivacyPublicStandby(origin,slots){return setupProbe(origin,slots);}
function setupProbe(origin,slots){
  let settle;const slot={attempted:true,request:null,socket:null,closed:false,socketClosed:false,ended:false,settlement:new Promise(resolve=>{settle=resolve;})};slots.add(slot);
  return new Promise((resolve,reject)=>{let status=0,bytes=0;const finish=()=>{if(slot.closed&&slot.socketClosed){settle();if(slot.ended)status===503&&bytes===0?resolve():reject(invalid('PRIVACY_SETUP_STANDBY'));}};
    try{slot.request=http.request({hostname:'127.0.0.1',port:new URL(origin).port,path:'/',method:'GET',agent:false},response=>{
      status=response.statusCode;response.on('data',chunk=>{bytes+=chunk.length;if(bytes>1024)slot.request.destroy();});response.once('end',()=>{slot.ended=true;finish();});response.on('error',()=>reject(invalid('PRIVACY_SETUP_STANDBY')));});
      slot.request.once('socket',socket=>{slot.socket=socket;socket.once('close',()=>{slot.socketClosed=true;finish();});});
      slot.request.once('close',()=>{slot.closed=true;finish();});slot.request.on('error',()=>reject(invalid('PRIVACY_SETUP_STANDBY')));slot.request.setTimeout(5000,()=>slot.request.destroy());slot.request.end();
    }catch{reject(invalid('PRIVACY_SETUP_STANDBY'));}
  });
}
/** Private refs from the FD entry; dependency refs below are explicit Node unit seams, never IPC/CLI options. */
export function createPrivacyBrowserSetup(options,dependencies={}) {
  return createPrivacyBrowserSetupInternal(options,dependencies,false);
}
/** Import-safe joint PF02 component. Runtime/entry admission is deliberately separate. */
export function createPrivacyBrowserBuildRegistration(options,dependencies={}) {
  return createPrivacyBrowserSetupInternal(options,dependencies,true);
}
function createPrivacyBrowserSetupInternal(options,dependencies,buildInputs) {
  const cfg=data(options,['runId','operation','nodeResource','jvmResource','receiver','wire','originals']);
  cfg.receiver=data(cfg.receiver,['controlHash','bootstrapAllowed','stopped','close']);cfg.wire=data(cfg.wire,['send','next','healthy']);
  if(![cfg.runId,cfg.operation,cfg.nodeResource,cfg.jvmResource].every(value=>typeof value==='string')||!run.test(cfg.runId)||!uuid.test(cfg.operation)||!uuid.test(cfg.nodeResource)||!uuid.test(cfg.jvmResource)||cfg.nodeResource===cfg.jvmResource
    ||typeof cfg.receiver.controlHash!=='string'||!/^[a-f0-9]{64}$/.test(cfg.receiver.controlHash)
    ||!cfg.originals||typeof cfg.originals!=='object'||types.isProxy(cfg.originals)||typeof Object.getOwnPropertyDescriptor(cfg.originals,'startBuilder')?.value!=='function'
    ||![cfg.receiver.bootstrapAllowed,cfg.receiver.stopped,cfg.receiver.close,cfg.wire.send,cfg.wire.next,cfg.wire.healthy].every(value=>typeof value==='function'))throw invalid('PRIVACY_SETUP_ADMISSION');
  const extra=data(dependencies,['createApplication','createChannel','probe'],[]),dep={createApplication:createPrivacyBrowserApplication,createChannel:buildInputs?openPrivacyBuildInputChannel:openPrivacyBrowserChannel,probe:setupProbe,...extra};
  if(!Object.values(dep).every(value=>typeof value==='function'))throw invalid('PRIVACY_SETUP_ADMISSION');
  const nonce=randomBytes(32).toString('base64url'),probes=new Set(),stage=buildInputs?'BUILD_REGISTER_INPUTS':'BOOTSTRAP_ONLY';
  let app,channel,inputControl,apiOrigin,appAttempt=false,channelAttempt=false,appJoined=false,closing=false,closed=false,code='OK',setupObserved=false,standby=0,closeWork;
  let signalStop;const stop=new Promise(resolve=>{signalStop=resolve;});
  const need=value=>{if(!value)throw invalid('PRIVACY_SETUP_INVALID');};
  const active=async()=>!closing&&code==='OK'&&cfg.wire.healthy()&&await cfg.receiver.bootstrapAllowed()&&!await cfg.receiver.stopped();
  const summary=()=>{const c=channel?.summary();if(buildInputs){const a=app?.summary(),r=inputControl?.status();return Object.freeze({
      schema:1,scope:'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL',caseId:'AUTH_MAIL',stage:'BUILD_REGISTER_INPUTS',result:'INCOMPLETE_PRIVACY',passed:false,controlPassed:false,
      c3:'INCOMPLETE',c3Reason:'BROWSER_SOURCE_AND_TOKEN_KINDS_MISSING',c3SourceComplete:false,c3KindsComplete:false,code,
      setupObserved,standbyObserved:standby===1,buildObserved:a?.buildAttempted===true&&a.verified===true&&a.code==='OK',
      inputs:r?.inputs??0,phase:r?.phase??'INPUTS',tokenRegistrations:0,functionalRegistrations:0,
      applicationClosed:appJoined&&!!a?.closed,channelClosed:!!c?.socketClosed,channelEof:!!c?.peerEnded,channelFinished:!!c?.writeFinished,
      channelSourceClosed:!!c?.source&&c.source.ended===true&&c.source.failed===false&&c.source.queuedCount===0&&c.source.bufferedBytes===0&&!c.source.pendingRead,
      closed:closed&&(!appAttempt||appJoined&&a?.closed===true),phaseObserved:r?.code==='OK'&&r.phase==='TOKENS'&&r.inputs===3&&!r.pending,
      ...(a?.applicationDiagnostic?{applicationDiagnostic:a.applicationDiagnostic}:{}),
    });}return Object.freeze({schema:1,scope:'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL',caseId:'AUTH_MAIL',stage:'FLOW_NOT_IMPLEMENTED',passed:false,code,
    setupObserved,standbyObserved:standby===2,applicationClosed:appJoined&&!!app?.summary().closed,channelClosed:!!c?.socketClosed,channelEof:!!c?.peerEnded,channelFinished:!!c?.writeFinished,
    closed:closed&&(!appAttempt||appJoined&&app?.summary().closed===true),controlPassed:code==='OK'&&setupObserved&&standby===2&&closed&&appJoined&&app?.summary().closed===true&&!!c?.peerEnded&&!!c?.writeFinished&&!c.hadError&&!!c.source&&!c.source.failed
      &&c.source.ended&&c.source.queuedCount===0&&c.source.bufferedBytes===0&&!c.source.pendingRead,expectedIncomplete:setupObserved&&closed});};
  const ready=Promise.resolve().then(async()=>{need(await active());appAttempt=true;
    app=dep.createApplication({runId:cfg.runId,originals:cfg.originals,admitApplication:active,
      admitApi:async origin=>buildInputs&&!!apiOrigin&&origin===apiOrigin&&await active()&&channel.wire().healthy()});await app.ready;need(await active());
    const origin=setupOrigin(app.origin());await dep.probe(origin,probes);standby++;need(await active());
    await cfg.wire.send({schema:1,run:cfg.runId,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,caseId:'AUTH_MAIL',stage,nonce,origin});
  });void ready.catch(()=>{});
  const close=()=>closeWork??=(async()=>{closing=true;signalStop();
    if(buildInputs&&inputControl?.status().phase!=='TOKENS')inputControl?.stop();
    const closeKnown=async()=>{await Promise.allSettled([app?.close(),channel?.close()]);for(const slot of probes)if(!slot.closed)slot.request?.destroy();
      if(app){const owner=applicationProofs.get(app);if(!owner||owner.runId!==cfg.runId){if(code==='OK')code='SETUP';return;}
        await owner.awaitClosed();const observed=app.summary();appJoined=observed.closed;if(observed.code!=='OK'&&code==='OK')code='SETUP';}}; // Private same-owner reference, not a supplied method/closed flag.
    await closeKnown();await ready.catch(()=>{});await closeKnown();await Promise.all([...probes].map(slot=>slot.settlement));
    closed=(!appAttempt||appJoined)&&(!channelAttempt||!!channel&&channel.summary().socketClosed)
      &&[...probes].every(slot=>slot.closed&&slot.socketClosed);return summary();})();
  const work=ready.then(async()=>{try{
    const incoming=cfg.wire.next(180000),value=await Promise.race([incoming,stop.then(()=>{throw invalid('PRIVACY_SETUP_STOPPED');})]);need(await active());
    const peer=data(value,['schema','run','operation','nodeResource','jvmResource','caseId','stage','port','session']);
    need(peer.schema===1&&peer.run===cfg.runId&&peer.operation===cfg.operation&&peer.nodeResource===cfg.nodeResource&&peer.jvmResource===cfg.jvmResource
      &&peer.caseId==='AUTH_MAIL'&&peer.stage===stage&&Number.isInteger(peer.port)&&peer.port>=1024&&peer.port<=65535&&![8080,4200].includes(peer.port)&&typeof peer.session==='string'&&uuid.test(peer.session));
    Object.freeze(peer);channelAttempt=true;channel=dep.createChannel({binding:{run:cfg.runId,operation:cfg.operation,resource:cfg.jvmResource,session:peer.session,nonce},flow:'AUTH_MAIL',port:peer.port,
      admitPeer:active,afterBrowserClosed:async()=>false});await channel.ready;need(await active());
    await channel.wire().send({run:cfg.runId,operation:cfg.operation,resource:cfg.jvmResource,session:peer.session,nonce});
    const answer=data(await channel.wire().next(5000),['schema','ok','caseId','stage','apiOrigin']);
    need(answer.schema===1&&answer.ok===true&&answer.caseId==='AUTH_MAIL'&&answer.stage===stage);const authenticatedOrigin=setupOrigin(answer.apiOrigin);need(await active());
    // Authority for this API reply is the live FD chain + admitted JVM broker + nonce binding, not the URI regex alone.
    if(buildInputs){
      apiOrigin=authenticatedOrigin;setupObserved=true;
      inputControl=createPrivacyBuildInputControl({wire:channel.wire(),capture:new PrivacyBrowserCapture(),
        binding:{run:cfg.runId,operation:cfg.operation,resource:cfg.jvmResource,session:peer.session,nonce},application:app});
      // Three fictitious, non-operational inputs exist only for private registration. No value catalogue, config or Worker input.
      need(await active());await inputControl.input('email','input-'+randomBytes(16).toString('hex')+'@example.invalid');
      need(await active());await inputControl.input('password','input-'+randomBytes(24).toString('base64url'));
      need(await active());await inputControl.input('body','fixture input '+randomBytes(24).toString('base64url'));
      need(await active());await app.build(apiOrigin);need(await active());
      await inputControl.completeInputs();need(await active());
    }else{await dep.probe(app.origin(),probes);standby++;setupObserved=true;}
    await channel.endIncomplete(); // No terminal browser frame or ACK; PF01 expects genuine EOF after setup.
  }catch{if(code==='OK')code='SETUP';}finally{await close();}return summary();},async()=>{code='BOOTSTRAP';await close();return summary();});
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:work},close:{value:close},summary:{value:summary},nonceRef:{value:()=>nonce}});return Object.freeze(cap);
}

// One timer OR one actual poll/callback. A pending read never accumulates a tick/Promise queue.
export function watchPrivacySetupControl(receiver,onStop,dependencies={}){
  const extra=data(dependencies,['schedule','cancel'],[]),schedule=extra.schedule??setTimeout,cancel=extra.cancel??clearTimeout;
  if(typeof receiver?.stopped!=='function'||typeof receiver?.bootstrapAllowed!=='function'||typeof onStop!=='function'||typeof schedule!=='function'||typeof cancel!=='function')throw invalid('PRIVACY_SETUP_ADMISSION');
  let timer=null,busy=null,sealed=false,stopObserved=false,readFailed=false,closing;
  const stop=async()=>{if(sealed||stopObserved)return;stopObserved=true;await onStop();};
  const poll=()=>{timer=null;if(sealed||busy||stopObserved)return;
    busy=(async()=>{const stopped=await receiver.stopped();if(sealed)return;if(stopped){await stop();return;}
      const allowed=await receiver.bootstrapAllowed();if(!sealed&&!allowed)await stop();})().catch(async()=>{readFailed=true;await stop();})
      .finally(()=>{busy=null;if(!sealed&&!stopObserved)timer=schedule(poll,100);});
  };
  timer=schedule(poll,100);const cap={};Object.defineProperties(cap,{close:{value:()=>{sealed=true;if(timer!==null){cancel(timer);timer=null;}return closing??=Promise.resolve(busy).then(()=>undefined);}},
    summary:{value:()=>Object.freeze({sealed,pending:busy!==null,scheduled:timer!==null,stopObserved,readFailed})}});return Object.freeze(cap);
}
async function privacySetupEntry(buildInputs=false){
  const originals=createPrivacyBrowserOriginals(),protocol=process.stdout.write.bind(process.stdout),slots=[];let receiver,setup,watcher,fdClosed=false,sourceSafe=false,failed=false,receiverAttempt=false;
  let nonce,patterns=[],tails={stdout:'',stderr:''};
  for(const name of ['stdout','stderr']){const stream=process[name],original=Object.getOwnPropertyDescriptor(stream,'write');
    const write=function(value,encoding,callback){try{originals.writeWrapper(name,value,typeof encoding==='string'?encoding:'utf8');if(!nonce)throw new Error();
      const bytes=Buffer.isBuffer(value)?value:Buffer.from(value,typeof encoding==='string'?encoding:'utf8');for(let p=0;p<bytes.length;p+=65536){const text=tails[name]+bytes.subarray(p,p+65536).toString('latin1');if(patterns.some(pattern=>text.includes(pattern)))throw new Error();tails[name]=text.slice(-255);}}
      catch{failed=true;}const done=typeof encoding==='function'?encoding:callback;if(done)queueMicrotask(done);return !failed;};
    slots.push({stream,original,write});Object.defineProperty(stream,'write',{value:write,writable:true,configurable:true});}
  const wire=privateMessages(process);let messages=0;const count=()=>{if(++messages>2){failed=true;void setup?.close();}};process.on('message',count);
  const ack=phase=>protocol(`CRM_QA_CONTROL run=${process.env.CRM_QA_RUN_ID} resource=${process.env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${process.pid} phase=${phase}\n`);
  try{requireProcessEffectsActive();if(process.argv.length!==2||process.versions.node!=='24.14.1'||!process.connected||process.env.CRM_QA_CHECKOUT_ROOT!==await realpath(root))throw new Error();
    receiverAttempt=true;receiver=await openControlReceiver(process.env.CRM_QA_STOP_FILE,process.env.CRM_QA_RUN_ID,process.env.CRM_QA_CONTROL_RESOURCE,process.env.CRM_QA_CONTROL_HASH,owned);ack('BOUND');
    const cfg=data(await wire.next(5000),['schema','run','operation','nodeResource','jvmResource','caseId','stage']);
    if(cfg.schema!==1||cfg.run!==process.env.CRM_QA_RUN_ID||cfg.operation!==process.env.CRM_QA_BUSINESS_OPERATION||cfg.nodeResource!==process.env.CRM_QA_CONTROL_RESOURCE||cfg.caseId!=='AUTH_MAIL'||cfg.stage!==(buildInputs?'BUILD_REGISTER_INPUTS':'BOOTSTRAP_ONLY'))throw new Error();
    const create=buildInputs?createPrivacyBrowserBuildRegistration:createPrivacyBrowserSetup;
    setup=create({runId:cfg.run,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,receiver,wire,originals});nonce=setup.nonceRef();patterns=knownSecretVariants(nonce);
    watcher=watchPrivacySetupControl(receiver,async()=>{failed=true;const stopped=setup.close();if(process.connected)process.disconnect();await stopped;});
    const overall=setTimeout(()=>{failed=true;void setup.close();if(process.connected)process.disconnect();},buildInputs?privacySetupBudgets.build:privacySetupBudgets.setup);try{await setup.done;}finally{clearTimeout(overall);}
  }catch{failed=true;}finally{
    await setup?.close();if(receiverAttempt&&!receiver||setup&&!setup.summary().closed)await new Promise(()=>{}); // UNKNOWN keeps the live receiver/control watcher too.
    await watcher?.close();if(watcher?.summary().readFailed)failed=true; // Seal actions, join the one read/callback and preserve even a late failure BEFORE FD close.
    if(process.connected){const disconnected=new Promise(resolve=>process.once('disconnect',resolve));process.disconnect();await disconnected;}
    process.off('message',count);if(!wire.healthy()||setup?.summary().setupObserved&&messages!==2)failed=true;if(receiver){try{await receiver.close();fdClosed=true;ack('CLOSED');}catch{failed=true;}}
    if(receiver&&!fdClosed)await new Promise(()=>{}); // Failed FD close cannot manufacture CLOSED/END/EOF.
    try{for(const slot of slots)if(slot.stream.write!==slot.write)throw new Error();originals.endWrapper('stdout');originals.endWrapper('stderr');
      sourceSafe=!failed&&(buildInputs?originals.checkBootstrapNonce(nonce):originals.check());}catch{failed=true;}
    for(const slot of slots)if(slot.stream.write===slot.write){if(slot.original)Object.defineProperty(slot.stream,'write',slot.original);else delete slot.stream.write;}
    if(buildInputs){
      if(setup)protocol('CRM_QA_PRIVACY_BUILD_END '+JSON.stringify({...setup.summary(),originalsVerified:sourceSafe,fdClosed})+'\n');
      process.exitCode=failed||!setup||setup.summary().code!=='OK'||!fdClosed||!sourceSafe?1:0;
    }else{
      const result=setup?.summary()??{schema:1,scope:'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL',caseId:'AUTH_MAIL',stage:'FLOW_NOT_IMPLEMENTED',passed:false,code:'ADMISSION',setupObserved:false,standbyObserved:false,applicationClosed:false,channelClosed:false,channelEof:false,channelFinished:false,closed:false,controlPassed:false,expectedIncomplete:false};
      protocol('CRM_QA_PRIVACY_SETUP_END '+JSON.stringify({...result,controlPassed:result.controlPassed&&sourceSafe&&fdClosed,sourceSafe,fdClosed})+'\n');process.exitCode=failed||result.code!=='OK'||!fdClosed||!sourceSafe?1:0;
    }
  }
}
/** Only the fixed sibling entry calls this; its source chooses PF02 BEFORE parsing any IPC/bootstrap frame. */
export function runPrivacyBuildRegistrationEntry(){return retainPrivacyBrowserLifetime(privacySetupEntry(true));}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))void retainPrivacyBrowserLifetime(privacySetupEntry()).catch(()=>{process.exitCode=1;});
