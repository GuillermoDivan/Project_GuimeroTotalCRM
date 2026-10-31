import path from 'node:path';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { types } from 'node:util';
import { DirectResources } from './qa-process-effects.mjs';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { owned, root, frontend, shaFile, OriginalOutputCapture } from './qa-runtime.mjs';

export const businessBrowserCases=Object.freeze(['B1','B2','B3','B4','B5','B6']);
// Source profiles only: never IPC, WorkerData, environment or CLI timeout authority.
export const privacySetupBudgets=Object.freeze({setup:240000,build:600000});
export function browserOutcomeAccepted(outcome,mode='NONE') {
  const s=outcome?.summary;
  if(!s?.resourcesClosed||!s.captureSafe||!outcome.transportVerified||outcome.exit?.signal)return false;
  if(mode==='FAILURE')return outcome.exit.code===1&&s.passed===false&&s.injectedFailure===true&&s.probeReached===false&&s.cancelled===false;
  if(mode==='CANCEL')return outcome.exit.code===130&&s.passed===false&&s.injectedFailure===false&&s.probeReached===true&&s.cancelled===true&&outcome.probeAccepted===true;
  return mode==='NONE'&&outcome.passed===true;
}
export function privateMessages(endpoint) {
  let pending,ended=false,failed=false;const queued=[];
  endpoint.on('message',value=>{
    try {
      const bytes=Buffer.byteLength(JSON.stringify(value));if(bytes<1||bytes>4096||!value||typeof value!=='object'||Array.isArray(value))throw new Error();
      if(pending){const done=pending.resolve;pending=null;done(value);}else{if(queued.length>1)throw new Error();queued.push(value);}
    }catch{failed=true;pending?.reject(new Error('BUSINESS_PRIVATE_MESSAGE_REJECTED'));pending=null;if(endpoint.connected)endpoint.disconnect();}
  });
  endpoint.on('disconnect',()=>{ended=true;pending?.reject(new Error('BUSINESS_PRIVATE_CHANNEL_EOF'));pending=null;});
  return {
    send:value=>new Promise((resolve,reject)=>{
      let size;try{size=Buffer.byteLength(JSON.stringify(value));}catch{reject(new Error('BUSINESS_PRIVATE_MESSAGE_REJECTED'));return;}
      if(size<1||size>4096||!endpoint.connected){reject(new Error('BUSINESS_PRIVATE_MESSAGE_REJECTED'));return;}
      const timer=setTimeout(()=>reject(new Error('BUSINESS_PRIVATE_SEND_TIMEOUT')),5000);
      endpoint.send(value,error=>{clearTimeout(timer);error?reject(new Error('BUSINESS_PRIVATE_SEND_FAILED')):resolve();});
    }),
    next:(timeout=180000)=>queued.length?Promise.resolve(queued.shift()):new Promise((resolve,reject)=>{
      if(failed||ended||pending){reject(new Error('BUSINESS_PRIVATE_CHANNEL_STATE'));return;}const timer=setTimeout(()=>{pending=null;reject(new Error('BUSINESS_PRIVATE_CHANNEL_TIMEOUT'));},timeout);
      pending={resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}};
    }),healthy:()=>!failed&&queued.length===0,
  };
}
export function privateFrames(stream) {
  let buffer=Buffer.alloc(0),pending,failed=false,ended=false,timer;
  const queued=[];
  const reject=()=>{failed=true;pending?.reject(new Error('BUSINESS_PRIVATE_CHANNEL_INCOMPLETE'));pending=null;};
  stream.on('data',bytes=>{
    try {
      if(failed || buffer.length+bytes.length>8192)throw new Error();buffer=Buffer.concat([buffer,bytes]);
      if(buffer.length && !timer)timer=setTimeout(()=>{reject();stream.destroy();},5000);
      while(buffer.length>=4){const length=buffer.readUInt32BE();if(length<1 || length>4096)throw new Error();if(buffer.length<length+4)break;
        const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(4,length+4)));buffer=buffer.subarray(length+4);
        if(pending){const done=pending.resolve;pending=null;done(value);}else{if(queued.length>1)throw new Error();queued.push(value);}}
      if(!buffer.length){clearTimeout(timer);timer=null;}
    }catch{reject();stream.destroy();}
  });
  stream.on('error',reject);stream.on('end',()=>{ended=true;if(buffer.length)reject();pending?.reject(new Error('BUSINESS_PRIVATE_CHANNEL_EOF'));pending=null;});
  return {
    send: value=>new Promise((resolve,reject)=>{const bytes=Buffer.from(JSON.stringify(value));if(bytes.length<1||bytes.length>4096){reject(new Error('BUSINESS_PRIVATE_FRAME_REJECTED'));return;}const header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);stream.write(Buffer.concat([header,bytes]),error=>error?reject(new Error('BUSINESS_PRIVATE_WRITE_FAILED')):resolve());}),
    next: (timeout=600000)=>queued.length?Promise.resolve(queued.shift()):new Promise((resolve,reject)=>{
      if(failed||ended||pending){reject(new Error('BUSINESS_PRIVATE_CHANNEL_STATE'));return;}const deadline=setTimeout(()=>{pending=null;reject(new Error('BUSINESS_PRIVATE_CHANNEL_TIMEOUT'));},timeout);
      pending={resolve:value=>{clearTimeout(deadline);resolve(value);},reject:error=>{clearTimeout(deadline);reject(error);}};
    }), healthy:()=>!failed&&!buffer.length,
    sourceStatus:()=>Object.freeze({schema:1,ended,failed,queuedCount:queued.length,bufferedBytes:buffer.length,pendingRead:!!pending}),
  };
}
export async function startBusinessBrowserChild({controller,directory,env,run,operation,resource,caseId,controlMode='NONE'}) {
  if(!businessBrowserCases.includes(caseId))throw new Error('BUSINESS_BROWSER_SELECTION_REJECTED');
  if(!['NONE','FAILURE','CANCEL'].includes(controlMode)||controlMode!=='NONE'&&caseId!=='B3')throw new Error('BUSINESS_BROWSER_CONTROL_REJECTED');
  // Receipt proves exact locked executable; a missing/stale receipt fails, never a fallback browser.
  const receipt=JSON.parse(await readFile(await owned(path.join(root,'reports/tool-cache/frontend-receipt.json')),'utf8'));
  const lock=JSON.parse(await readFile(path.join(frontend,'package-lock.json'),'utf8'));
  if(receipt.schema!==2 || receipt.node!==process.versions.node || receipt.lockSha256!==await shaFile(path.join(frontend,'package-lock.json'))
      || receipt.browser.playwright!==lock.packages['node_modules/playwright'].version)throw new Error('BUSINESS_BROWSER_RECEIPT_STALE');
  for(const name of ['@angular/cli','@angular/build','vitest','@vitest/coverage-v8','@playwright/test','playwright','playwright-core']) {
    const installed=JSON.parse(await readFile(await owned(path.join(frontend,'node_modules',name,'package.json')),'utf8')).version;
    if(installed!==lock.packages[`node_modules/${name}`]?.version||installed!==receipt.installed[name])throw new Error('BUSINESS_BROWSER_DEPENDENCY_CHANGED');
  }
  const chromium=JSON.parse(await readFile(path.join(frontend,'node_modules/playwright-core/browsers.json'),'utf8')).browsers.find(row=>row.name==='chromium');
  if(!chromium||chromium.revision!==receipt.revision||chromium.browserVersion!==receipt.browser.chromium||!/^[a-f0-9]{64}$/.test(receipt.installationSha256))throw new Error('BUSINESS_BROWSER_REVISION_CHANGED');
  const executable=await owned(path.join(root,'reports/tool-cache',receipt.browser.executable));
  if(!executable.startsWith(path.join(root,'reports/tool-cache/browsers')+path.sep) || await shaFile(executable)!==receipt.browser.executableSha256)throw new Error('BUSINESS_BROWSER_BINARY_CHANGED');
  const capability=await controller.prepare(path.join(directory,'browser-control.ctl'));
  let summary=null,unknown=false,stderrBytes=0,buffer='',bytes=0,wire,child,probeRequest=null,probeAccepted=false;
  try {
    child=await controller.launch(capability,binding=>spawn(process.execPath,[fileURLToPath(new URL('./qa-business-browser-worker.mjs',import.meta.url))],{
      cwd:root,env:{...env,...binding},windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],serialization:'json',
    }),(process,acknowledge)=>{
      process.stdout.setEncoding('utf8');process.stdout.on('data',text=>{
        bytes+=Buffer.byteLength(text);if(bytes>16384){unknown=true;return;}buffer+=text;
        for(let end;(end=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);if(acknowledge(line))continue;
          if(line===`CRM_QA_BROWSER_PROBE run=${run} resource=${controller.binding(capability).CRM_QA_CONTROL_RESOURCE} phase=AFTER_COMPANY_SQL`&&controlMode==='CANCEL'&&!probeRequest){probeRequest=controller.stop(capability).then(value=>{probeAccepted=value.accepted===true;},()=>{unknown=true;});continue;}
          if(line.startsWith('CRM_QA_BROWSER_END ')&&!summary){try{const value=JSON.parse(line.slice('CRM_QA_BROWSER_END '.length));
            if(value.schema===1&&value.caseId===caseId&&['passed','resourcesClosed','captureSafe','cancelled'].every(key=>typeof value[key]==='boolean')
              &&Object.keys(value).every(key=>['schema','caseId','passed','resourcesClosed','captureSafe','cancelled','requests','installationSha256','failureLine','injectedFailure','probeReached','consoleEvents','browserProcess'].includes(key))
              &&typeof value.injectedFailure==='boolean'&&typeof value.probeReached==='boolean'
              &&Number.isInteger(value.consoleEvents)&&value.consoleEvents>=0&&value.consoleEvents<=256
              &&(value.installationSha256===undefined||/^[a-f0-9]{64}$/.test(value.installationSha256))
              &&(value.failureLine===undefined||Number.isInteger(value.failureLine)&&value.failureLine>=0&&value.failureLine<=10000)
              &&(value.browserProcess===undefined||value.browserProcess&&Object.keys(value.browserProcess).sort().join()==='exitCode,pid,signal'
                &&Number.isSafeInteger(value.browserProcess.pid)&&value.browserProcess.pid>0
                &&(value.browserProcess.exitCode===null||Number.isInteger(value.browserProcess.exitCode)&&value.browserProcess.exitCode>=0&&value.browserProcess.exitCode<=255)
                &&(value.browserProcess.signal===null||/^SIG[A-Z0-9]{1,12}$/.test(value.browserProcess.signal)))
              &&Number.isInteger(value.requests)&&value.requests>=0&&value.requests<=100){summary=value;if(!value.passed&&controlMode==='NONE')console.error(`INCIDENCIA: ${caseId} browser failed/incomplete at source line ${value.failureLine||0}; no raw error forwarded.`);continue;}}
            catch{}}
          unknown=true;
        }
      });process.stderr.on('data',data=>{stderrBytes+=data.length;});
    });
    wire=privateMessages(child.child);
    await wire.send({run,operation,resource,caseId,controlMode,directory:path.join(directory,'frontend'),executable,executableSha256:receipt.browser.executableSha256,installationSha256:receipt.installationSha256});
    const bootstrap=await wire.next();
    if(Object.keys(bootstrap).sort().join()!=='caseId,nonce,origin' || bootstrap.caseId!==caseId || !/^[A-Za-z0-9_-]{43}$/.test(bootstrap.nonce)
      || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(bootstrap.origin))throw new Error('BUSINESS_BROWSER_BOOTSTRAP_REJECTED');
    let observed;
    const done=child.done.then(async exit=>{if(probeRequest)await probeRequest;const transportVerified=!unknown&&!stderrBytes&&!buffer&&wire.healthy();observed={exit,summary,probeAccepted,transportVerified,passed:exit.code===0&&!exit.signal&&summary?.passed&&summary.resourcesClosed&&summary.captureSafe&&!summary.cancelled&&transportVerified};return observed;});
    return {bootstrap,done,ready:peer=>wire.send(peer),
      close:async()=>{if(!observed){await controller.stop(capability);await done;}},
      dispose:async()=>{await done;await controller.dispose(capability);},
      evidence:()=>observed ?? {summary,passed:false},
    };
  }catch(error){
    let exit=null,cleanupFailed=false;
    try{if(child){await controller.stop(capability);exit=await child.done;}}catch{cleanupFailed=true;}
    try{await controller.dispose(capability);}catch{cleanupFailed=true;}
    const failure=new Error('BUSINESS_BROWSER_PREPARATION_FAILED');failure.browserEvidence={summary,exit,cleanupFailed,unknownOutput:unknown||!!buffer,stderrBytes};throw failure;
  }
}

function setupData(value,keys){if(!value||typeof value!=='object'||types.isProxy(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))
  ||Reflect.ownKeys(value).length!==keys.length)throw new Error('PRIVACY_SETUP_MESSAGE');const result={};
  for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!('value'in d))throw new Error('PRIVACY_SETUP_MESSAGE');result[key]=d.value;}return result;}
const legacyApplicationStages=Object.freeze(['PREPARE','RECEIPT','SOURCE_SNAPSHOT','COPY_DIRS','COPY_FILES','TRANSFORM','PREPARED_VERIFY','SOURCE_RECHECK','RECEIPT_RECHECK','WORKER_CREATE','WORKER_READY','WORKER_SETTLEMENT','OUTPUT_VERIFY','PROBE_VERIFY','PROBE_GET','PROBE_HEAD']);
export const privacyApplicationStages=Object.freeze([...legacyApplicationStages,'CLOSE_DRAIN','CLOSE_VERIFY','CLOSE_FILES','CLOSE_JOURNAL']);
export const privacyApplicationOperations=Object.freeze(['NONE','GATE','RECEIPT','TREE','MKDIR','STAT','COPY','FILE_VERIFY','OPEN','READ','CLOSE_FD','WRITE','CREATE','READY','SETTLE','VERIFY','HTTP']);
export const privacyApplicationErrorCodes=Object.freeze(['UNKNOWN','ENOENT','EACCES','EPERM','EEXIST','ENOTDIR','EISDIR','ELOOP','EMFILE','ENFILE','ENOMEM','ENOSPC','EINVAL','EIO','EBADF','ETIMEDOUT','ECONNRESET','EPIPE']);
export function projectPrivacyApplicationDiagnostic(value){
  const s=setupData(value,['schema','trigger','stage','operation','pending','elapsedMs','operationMs','completedOperations','sourceFiles','sourceBytes','copiedFiles','copiedBytes','filesRead','bytesRead','errorCode','waitMsByStage']);
  if(s.schema!==1||!['ERROR','CLOSE_REQUESTED'].includes(s.trigger)||!privacyApplicationStages.includes(s.stage)||!privacyApplicationOperations.includes(s.operation)
    ||!privacyApplicationErrorCodes.includes(s.errorCode)||typeof s.pending!=='boolean')throw new Error('PRIVACY_SETUP_MESSAGE');
  for(const [key,max]of Object.entries({elapsedMs:2147483647,operationMs:2147483647,completedOperations:10000000,sourceFiles:100000,sourceBytes:2147483648,copiedFiles:100000,copiedBytes:2147483648,filesRead:10000000,bytesRead:214748364800}))
    if(!Number.isSafeInteger(s[key])||s[key]<0||s[key]>max)throw new Error('PRIVACY_SETUP_MESSAGE');
  let waits;try{waits=setupData(s.waitMsByStage,privacyApplicationStages);}catch{
    if(!legacyApplicationStages.includes(s.stage))throw new Error('PRIVACY_SETUP_MESSAGE');
    waits=setupData(s.waitMsByStage,legacyApplicationStages); // Exact historical16, never synthesize four zeros or accept a new stage with it.
  }
  if(Object.values(waits).some(value=>!Number.isSafeInteger(value)||value<0||value>2147483647))throw new Error('PRIVACY_SETUP_MESSAGE');
  s.waitMsByStage=Object.freeze(waits);
  return Object.freeze(s);
}
export function privacySetupEnd(value){
  const flags=['passed','setupObserved','standbyObserved','applicationClosed','channelClosed','channelEof','channelFinished','closed','controlPassed','expectedIncomplete','sourceSafe','fdClosed'];
  const s=setupData(value,['schema','scope','caseId','stage','code',...flags]);
  if(s.schema!==1||s.scope!=='INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL'||s.caseId!=='AUTH_MAIL'||s.stage!=='FLOW_NOT_IMPLEMENTED'||s.passed!==false
    ||!['OK','SETUP','BOOTSTRAP','ADMISSION'].includes(s.code)||!flags.every(key=>typeof s[key]==='boolean')
    ||s.controlPassed&&!(s.code==='OK'&&s.closed&&s.setupObserved&&s.standbyObserved&&s.applicationClosed&&s.channelClosed&&s.channelEof&&s.channelFinished&&s.sourceSafe&&s.fdClosed))throw new Error('PRIVACY_SETUP_MESSAGE');
  return Object.freeze(s);
}
export function privacySetupBootstrap(value,expected){try{
  return privacyBootstrap(value,expected,'BOOTSTRAP_ONLY');
}catch{throw new Error('PRIVACY_SETUP_MESSAGE');}}
export function privacyBuildBootstrap(value,expected){return privacyBootstrap(value,expected,'BUILD_REGISTER_INPUTS');}
/** PUBLIC-only contract. The parent supplies its retained deadline; a child cannot renew it.
 * Parsing metadata does not grant FD/JVM/browser ownership or authorize a native launch. */
export function privacyPublicBootstrap(value,expected){try{
  const bound=setupData(expected,['run','operation','nodeResource','jvmResource','deadlineEpoch']);
  const s=setupData(value,['schema','run','operation','nodeResource','jvmResource','caseId','stage','nonce','origin','deadlineEpoch']);
  if(!Number.isSafeInteger(bound.deadlineEpoch)||bound.deadlineEpoch<1||s.deadlineEpoch!==bound.deadlineEpoch)throw new Error();
  const {deadlineEpoch,...bootstrap}=s,{deadlineEpoch:ignored,...identities}=bound;
  return Object.freeze({...privacyBootstrap(bootstrap,identities,'PUBLIC_AUTH_MAIL'),deadlineEpoch});
}catch{throw new Error('PRIVACY_PUBLIC_MESSAGE');}}
/** Closed projection only: three registered classes and a completed sequence are NOT C3/privacy PASS. */
export function privacyPublicEnd(value){return projectPrivacyPublicEnd(value,false);}
/** Source-fixed negative checkpoint projection. No JSON/IPC/env/CLI profile switch. */
export function privacyPublicEndWithInvalid(value){return projectPrivacyPublicEnd(value,true);}
const publicDiagnosticStages=Object.freeze(['BOOTSTRAP','PEER','CHANNEL_CREATE','CHANNEL_READY','AUTH_SESSION','APP_BUILD',
  'INDEX_PROBE','INDEX_CHECK','OWNER_CREATE','OWNER_READY','OWNER_JOIN','OWNER_CHECK','APP_CLOSE','CHANNEL_END','COMPLETE','ORIGINALS_CHECK']);
const publicOwnerCodes=Object.freeze(['OK','AUTH_MAIL_STOPPED','AUTH_MAIL_HTTP','AUTH_MAIL_STATUS','AUTH_MAIL_BROKER','AUTH_MAIL_REGISTRATION',
  'AUTH_MAIL_DENIAL','AUTH_MAIL_MAIL','AUTH_MAIL_LINK','AUTH_MAIL_INVALID','AUTH_MAIL_DETACH','AUTH_MAIL_NEGATIVE_RESPONSE','AUTH_MAIL_NEGATIVE_UI',
  'AUTH_MAIL_REGISTER_NAVIGATION','AUTH_MAIL_REGISTER_FORM','AUTH_MAIL_REGISTER_SUBMIT',
  'AUTH_MAIL_LOGIN_NAVIGATION','AUTH_MAIL_LOGIN_FORM','AUTH_MAIL_LOGIN_SUBMIT','AUTH_MAIL_LOGIN_RESPONSE',
  'AUTH_MAIL_INVALID_NAVIGATION','AUTH_MAIL_INVALID_RESPONSE','AUTH_MAIL_INVALID_DOM',
  'AUTH_MAIL_CONFIRM_NAVIGATION','AUTH_MAIL_CONFIRM_DOM','AUTH_MAIL_REPEAT_NAVIGATION','AUTH_MAIL_REPEAT_DOM',
  'PRIVACY_PUBLIC_BRIDGE_REJECTED','PRIVACY_PUBLIC_OWNER_ADMISSION','PRIVACY_PUBLIC_OWNER_STOPPED','PRIVACY_PUBLIC_OWNER_FAILED',
  'PRIVACY_PUBLIC_OWNER_CLOSE','PRIVACY_PUBLIC_OWNER_CLOSE_TIMEOUT','PRIVACY_PUBLIC_OWNER_SOURCE','PRIVACY_PUBLIC_OWNER_ARTIFACTS','PRIVACY_PUBLIC_OWNER_FILES']);
const publicOwnerFlags=Object.freeze(['filesCreating','browserCreating','browserObserved','browserJoined','filesJoined','closed',
  'captureSourceComplete','artifactsObserved','artifactSafe']);
const publicOwnerFields=Object.freeze(['code','cleanupCode','state',...publicOwnerFlags,'registrations','counts']);
function publicOwnerDiagnostic(value){
  const s=setupData(value,publicOwnerFields);
  if(!publicOwnerCodes.includes(s.code)||![null,'PRIVACY_PUBLIC_OWNER_CLOSE','PRIVACY_PUBLIC_OWNER_ARTIFACTS'].includes(s.cleanupCode)
    ||!['OPENING_OR_RUNNING','CLOSING','CLOSED_PARTIAL'].includes(s.state)||!publicOwnerFlags.every(key=>typeof s[key]==='boolean')
    ||!Number.isInteger(s.registrations)||s.registrations<0||s.registrations>4)throw new Error();
  if(s.counts!==null){const c=setupData(s.counts,['browser','options','responses','assertions','auxiliary']);
    if(c.auxiliary!==null||!['browser','options','responses','assertions'].every(key=>Number.isInteger(c[key])&&c[key]>=0&&c[key]<=(key==='assertions'?4:100)))throw new Error();
    s.counts=Object.freeze(c);}
  return Object.freeze(s);
}
/** Original owner data only: exact source shape, descriptors, finite values; never an error object or a summary dump. */
export function projectPrivacyPublicOwnerDiagnostic(value){try{
  const s=setupData(value,['schema','scope','sequenceObserved','c3','passed','controlPassed',...publicOwnerFields]);
  if(s.schema!==1||s.scope!=='OWN_PUBLIC_BROWSER_ONLY'||typeof s.sequenceObserved!=='boolean'||s.c3!=='INCOMPLETE'||s.passed!==false||s.controlPassed!==false)throw new Error();
  const selected={};for(const key of publicOwnerFields)selected[key]=s[key];return publicOwnerDiagnostic(selected);
}catch{throw new Error('PRIVACY_PUBLIC_MESSAGE');}}
/** Optional diagnostic metadata is NOT sequence, ownership, closure or acceptance authority. */
export function projectPrivacyPublicDiagnostic(value){try{
  const s=setupData(value,['schema','stage','owner']);
  if(s.schema!==1||!publicDiagnosticStages.includes(s.stage))throw new Error();
  if(s.owner!==null)s.owner=publicOwnerDiagnostic(s.owner);return Object.freeze(s);
}catch{throw new Error('PRIVACY_PUBLIC_MESSAGE');}}
function projectPrivacyPublicEnd(value,withInvalid){try{
  const requiredAssertions=withInvalid?4:3,minTraffic=withInvalid?5:4;
  const flags=['passed','controlPassed','privacyVerified','sequenceObserved','publicSequenceObserved','indexProbeObserved',
    'appJoined','browserJoined','channelJoined','closed','appCreating','channelCreating','ownerCreating','channelEof','channelFinished',
    'originalsVerified','fdClosed'];
  const hasDiagnostic=!!value&&typeof value==='object'&&!types.isProxy(value)&&Object.hasOwn(value,'publicDiagnostic');
  const s=setupData(value,['schema','scope','caseId','stage','result','code','c3','standbyProbes','counts','helperJavaHttp',...flags,...(hasDiagnostic?['publicDiagnostic']:[])]);
  if(hasDiagnostic)s.publicDiagnostic=projectPrivacyPublicDiagnostic(s.publicDiagnostic);
  if(s.schema!==1||s.scope!=='OWNED_PUBLIC_AUTH_MAIL_PARTIAL'||s.caseId!=='AUTH_MAIL'||s.stage!=='PUBLIC_AUTH_MAIL'
    ||s.c3!=='INCOMPLETE'||s.passed!==false||s.controlPassed!==false||s.privacyVerified!==false
    ||!flags.every(key=>typeof s[key]==='boolean')||s.helperJavaHttp!==null
    ||!Number.isInteger(s.standbyProbes)||s.standbyProbes<0||s.standbyProbes>1)throw new Error();
  const codes=['OK','PRIVACY_PUBLIC_SETUP_STOPPED','PRIVACY_PUBLIC_SETUP_CLOSE','PRIVACY_PUBLIC_SETUP_BOOTSTRAP',
    'PRIVACY_PUBLIC_SETUP_FAILED','PRIVACY_PUBLIC_ENTRY_ADMISSION','PRIVACY_PUBLIC_ENTRY_SOURCE','PRIVACY_PUBLIC_ENTRY_CLOSE'];
  if(!codes.includes(s.code)||s.result!==(s.code==='OK'?'INCOMPLETE_PRIVACY':'INCOMPLETE'))throw new Error();
  if(s.counts!==null){const counts=setupData(s.counts,['browser','options','responses','assertions','auxiliary']);
    if(counts.auxiliary!==null||!['browser','options','responses','assertions'].every(key=>Number.isInteger(counts[key])&&counts[key]>=0&&counts[key]<=(key==='assertions'?requiredAssertions:100)))throw new Error();
    s.counts=Object.freeze(counts);}
  if(s.closed&&(s.appCreating||s.channelCreating||s.ownerCreating))throw new Error();
  if(s.publicSequenceObserved&&!(s.code==='OK'&&s.sequenceObserved&&s.standbyProbes===1&&s.indexProbeObserved
    &&s.appJoined&&s.browserJoined&&s.channelJoined&&s.closed&&s.channelEof&&s.channelFinished&&s.originalsVerified&&s.fdClosed
    &&s.counts?.browser>=minTraffic&&s.counts.responses>=minTraffic&&s.counts.assertions===requiredAssertions))throw new Error();
  return Object.freeze(s);
}catch{throw new Error('PRIVACY_PUBLIC_MESSAGE');}}
function privacyBootstrap(value,expected,stage){try{
  const bound=setupData(expected,['run','operation','nodeResource','jvmResource']);
  const s=setupData(value,['schema','run','operation','nodeResource','jvmResource','caseId','stage','nonce','origin']);
  const uri=typeof s.origin==='string'?new URL(s.origin):null;
  if(s.schema!==1||!['run','operation','nodeResource','jvmResource'].every(key=>typeof s[key]==='string'&&s[key]===bound[key])||s.nodeResource===s.jvmResource
    ||s.caseId!=='AUTH_MAIL'||s.stage!==stage||typeof s.nonce!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(s.nonce)
    ||!uri||uri.origin!==s.origin||uri.protocol!=='http:'||uri.hostname!=='127.0.0.1'||+uri.port<1024||+uri.port>65535||[8080,4200].includes(+uri.port))throw new Error();
  return Object.freeze(s);
}catch{throw new Error('PRIVACY_SETUP_MESSAGE');}}
export function privacyBuildEnd(value){
  const flags=['passed','controlPassed','c3SourceComplete','c3KindsComplete','setupObserved','standbyObserved','buildObserved','phaseObserved',
    'applicationClosed','channelClosed','channelEof','channelFinished','channelSourceClosed','closed','originalsVerified','fdClosed'];
  const hasDiagnostic=!!value&&typeof value==='object'&&!types.isProxy(value)&&Object.hasOwn(value,'applicationDiagnostic');
  const s=setupData(value,['schema','scope','caseId','stage','result','c3','c3Reason','code','inputs','phase','tokenRegistrations','functionalRegistrations',...flags,...(hasDiagnostic?['applicationDiagnostic']:[])]);
  if(hasDiagnostic)s.applicationDiagnostic=projectPrivacyApplicationDiagnostic(s.applicationDiagnostic);
  if(s.schema!==1||s.scope!=='BUILD_REGISTER_INFRA_NOT_AUTH_MAIL'||s.caseId!=='AUTH_MAIL'||s.stage!=='BUILD_REGISTER_INPUTS'
    ||s.result!=='INCOMPLETE_PRIVACY'||s.c3!=='INCOMPLETE'||s.c3Reason!=='BROWSER_SOURCE_AND_TOKEN_KINDS_MISSING'
    ||!['OK','SETUP','BOOTSTRAP','ADMISSION'].includes(s.code)||!['INPUTS','TOKENS'].includes(s.phase)||!Number.isInteger(s.inputs)||s.inputs<0||s.inputs>3
    ||s.tokenRegistrations!==0||s.functionalRegistrations!==0||!flags.every(key=>typeof s[key]==='boolean')
    ||s.passed||s.controlPassed||s.c3SourceComplete||s.c3KindsComplete)throw new Error('PRIVACY_SETUP_MESSAGE');
  return Object.freeze(s);
}
// Same genuine record at admission AND handoff; a retained binding/BOUND snapshot alone is not a live control FD.
export function privacySetupJvmBinding(controller,capability,phase){
  if(types.isProxy(controller)||!(controller instanceof DirectResources)||!DirectResources.prototype.owns.call(controller,capability))throw new Error('PRIVACY_SETUP_PEER');
  const binding=DirectResources.prototype.binding.call(controller,capability),resource=binding.CRM_QA_CONTROL_RESOURCE;
  const row=DirectResources.prototype.summary.call(controller).resources.find(value=>value.resourceId===resource);
  if(typeof resource!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(resource)
    ||typeof binding.CRM_QA_STOP_FILE!=='string'||!path.isAbsolute(binding.CRM_QA_STOP_FILE)||typeof binding.CRM_QA_CONTROL_HASH!=='string'||!/^[a-f0-9]{64}$/.test(binding.CRM_QA_CONTROL_HASH)
    ||!row||row.controlHash!==binding.CRM_QA_CONTROL_HASH||row.disposed||row.closures!==0||row.failed||row.exited||row.streamClosed||row.phase!==phase
    ||(phase==='PREPARED'?row.pid!==null||row.bindings!==0:phase==='BOUND'?row.bindings<1||!Number.isSafeInteger(row.pid)||row.pid<1:true))throw new Error('PRIVACY_SETUP_PEER');
  return Object.freeze(binding);
}
/** Sync capability retained before prepare/spawn. The future parent owns the distinct JVM capability/FD announcement. */
export function startPrivacyBrowserE2BChild(options){
  return startPrivacyBrowserChild(options,false);
}
export function startPrivacyBrowserBuildChild(options){return startPrivacyBrowserChild(options,true);}
function startPrivacyBrowserChild(options,buildInputs){
  const cfg=setupData(options,['controller','directory','env','run','operation','jvmCapability']);const controller=cfg.controller;
  if(types.isProxy(controller)||!(controller instanceof DirectResources)||controller.runId!==cfg.run||!controller.owns(cfg.jvmCapability)||typeof cfg.run!=='string'||typeof cfg.operation!=='string'
    ||!/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cfg.run)||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cfg.operation)
    ||cfg.directory!==path.join(root,'reports','privacy-browser',cfg.run))throw new Error('PRIVACY_SETUP_ADMISSION');
  const jvmResource=privacySetupJvmBinding(controller,cfg.jvmCapability,'PREPARED').CRM_QA_CONTROL_RESOURCE,capture=new OriginalOutputCapture(8388608);
  const stage=buildInputs?'BUILD_REGISTER_INPUTS':'BOOTSTRAP_ONLY',prefix=buildInputs?'CRM_QA_PRIVACY_BUILD_END ':'CRM_QA_PRIVACY_SETUP_END ';
  let capability,rootRef,launched,wire,bootstrap,summary,closedView,attempted=false,unknown=false,stdoutEof=false,stderrEof=false,buffer='',peerSent=false,stopping=false;
  const ready=Promise.resolve().then(async()=>{
    await owned(cfg.directory);privacySetupJvmBinding(controller,cfg.jvmCapability,'PREPARED');capability=await controller.prepare(path.join(cfg.directory,'privacy-node-control.ctl'));
    const nodeResource=controller.binding(capability).CRM_QA_CONTROL_RESOURCE;if(nodeResource===jvmResource||stopping)throw new Error('PRIVACY_SETUP_ADMISSION');
    const env={};for(const key of ['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','LANG'])if(typeof cfg.env?.[key]==='string')env[key]=cfg.env[key];
    env.CRM_QA_RUN_ID=cfg.run;env.CRM_QA_BUSINESS_OPERATION=cfg.operation;privacySetupJvmBinding(controller,cfg.jvmCapability,'PREPARED');attempted=true;
    launched=await controller.launch(capability,binding=>spawn(process.execPath,[fileURLToPath(new URL(buildInputs?'./qa-privacy-browser-build-register-entry.mjs':'./qa-privacy-browser-e2b-worker.mjs',import.meta.url))],{
      cwd:root,env:{...env,...binding},windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],serialization:'json'}),(child,acknowledge)=>{
      rootRef=child;wire=privateMessages(child);
      child.stdout.on('data',bytes=>{try{capture.write('stdout',bytes);buffer+=bytes.toString('utf8');if(buffer.length>16384)throw new Error();
        for(let end;(end=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);
          if(line.startsWith('CRM_QA_CONTROL ')){const id=line.match(/ receiver=([1-9][0-9]*) phase=(BOUND|CLOSED)$/);if(!id||+id[1]!==child.pid||!acknowledge(line))throw new Error();continue;}
          if(line.startsWith(prefix)&&!summary){summary=(buildInputs?privacyBuildEnd:privacySetupEnd)(JSON.parse(line.slice(prefix.length)));continue;}throw new Error();}
      }catch{unknown=true;}});
      child.stderr.on('data',bytes=>{try{capture.write('stderr',bytes);}catch{}unknown=true;});
      child.stdout.once('end',()=>{stdoutEof=true;try{capture.end('stdout');}catch{unknown=true;}});child.stderr.once('end',()=>{stderrEof=true;try{capture.end('stderr');}catch{unknown=true;}});
    });
    await wire.send({schema:1,run:cfg.run,operation:cfg.operation,nodeResource,jvmResource,caseId:'AUTH_MAIL',stage});
    bootstrap=(buildInputs?privacyBuildBootstrap:privacySetupBootstrap)(await wire.next(5000),{run:cfg.run,operation:cfg.operation,nodeResource,jvmResource});return bootstrap;
  });void ready.catch(()=>{});
  const done=ready.catch(()=>null).then(async()=>{if(attempted&&!launched)await new Promise(()=>{});if(!launched)return buildInputs?{passed:false,controlPassed:false,infrastructureObserved:false}:{passed:false,controlPassed:false,transportVerified:false};
    const exit=await launched.done;let safe=false;try{safe=stdoutEof&&stderrEof&&capture.verified()&&!!bootstrap&&knownSecretVariants(bootstrap.nonce).every(value=>!capture.text('stdout').includes(value)&&!capture.text('stderr').includes(value));}catch{}
    const row=controller.summary().resources.find(value=>value.resourceId===controller.binding(capability).CRM_QA_CONTROL_RESOURCE);
    const transportVerified=safe&&!unknown&&!buffer&&wire.healthy()&&exit.code===0&&exit.signal===null&&row?.verified===true;
    if(buildInputs)return Object.freeze({passed:false,controlPassed:false,exit,summary,infrastructureObserved:transportVerified&&summary?.code==='OK'
      &&summary.inputs===3&&summary.phase==='TOKENS'&&['setupObserved','standbyObserved','buildObserved','phaseObserved','applicationClosed','channelClosed','channelEof','channelFinished','channelSourceClosed','closed','originalsVerified','fdClosed'].every(key=>summary[key]===true)});
    return Object.freeze({passed:false,controlPassed:transportVerified&&summary?.controlPassed===true,transportVerified,exit,summary});});void done.catch(()=>{});
  const handoffPeer=async(value,jvmCapability)=>{await ready;if(stopping||peerSent||jvmCapability!==cfg.jvmCapability||!controller.owns(jvmCapability))throw new Error('PRIVACY_SETUP_PEER');
    const peer=setupData(value,['run','operation','resource','port','session']),binding=privacySetupJvmBinding(controller,jvmCapability,'BOUND');
    if(peer.run!==cfg.run||peer.operation!==cfg.operation||peer.resource!==binding.CRM_QA_CONTROL_RESOURCE||peer.resource!==jvmResource
      ||!Number.isInteger(peer.port)||peer.port<1024||peer.port>65535||[8080,4200].includes(peer.port)||typeof peer.session!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(peer.session))throw new Error('PRIVACY_SETUP_PEER');
    peerSent=true;await wire.send({schema:1,run:cfg.run,operation:cfg.operation,nodeResource:bootstrap.nodeResource,jvmResource,caseId:'AUTH_MAIL',stage,port:peer.port,session:peer.session});};
  const close=()=>closedView??=(async()=>{stopping=true;if(capability)await controller.stop(capability);await ready.catch(()=>{});if(capability&&rootRef)await controller.stop(capability);return done;})();
  void ready.catch(()=>{void close().catch(()=>{});});
  const dispose=async()=>{await done;if(capability){const row=controller.summary().resources.find(value=>value.resourceId===controller.binding(capability).CRM_QA_CONTROL_RESOURCE);if(!row?.verified&&(attempted||row?.phase!=='PREPARED'||row.failed))throw new Error('PRIVACY_SETUP_DISPOSE');await controller.dispose(capability);}};
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:done},bootstrap:{value:()=>{if(!bootstrap)throw new Error('PRIVACY_SETUP_NOT_READY');return bootstrap;}},handoffPeer:{value:handoffPeer},close:{value:close},dispose:{value:dispose},summary:{value:()=>Object.freeze({schema:1,scope:buildInputs?'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL':'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL',stage:'FLOW_NOT_IMPLEMENTED',passed:false,attempted,childObserved:!!rootRef,creationUnknown:attempted&&!rootRef,peerSent})}});return Object.freeze(cap);
}
