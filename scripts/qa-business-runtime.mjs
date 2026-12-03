// CRM-052/054 closed native paths. Business API admission requires fresh successful native controls.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile, open, lstat,realpath } from 'node:fs/promises';
import { renameSync, lstatSync, unlinkSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { types } from 'node:util';
import { DirectResources, requireProcessEffectsActive } from './qa-process-effects.mjs';
import { FrontendReservationOwner as ReservationOwner } from './qa-privacy-frontend-lifecycle.mjs';
import { validateDockerSelection, mappedSocketOverride } from './qa-docker.mjs';
import { writeJavaArguments, probeJavaLauncher } from './qa-java-arguments.mjs';
import { releaseReservation, cancellationState, admitCancellation, finalizeRun } from './qa-finalizer.mjs';
import { runBusinessAdmission, businessAdmissionModes } from './qa-business-admission.mjs';
import { browserReceipt } from './qa-frontend.mjs';
import { readPrivacyBrowserControlReceipt } from './qa-privacy-browser.mjs';
import { samePhysicalPath } from './qa-path-identity.mjs';
import { businessApiEntries } from './qa-business.mjs';
import { startBusinessBrowserChild, startPrivacyBrowserE2BChild, startPrivacyBrowserBuildChild, privacySetupJvmBinding, privacyPublicEndWithInvalid, businessBrowserCases,browserOutcomeAccepted,privacySetupBudgets } from './qa-business-browser-child.mjs';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';
import { retainPrivacyBrowserLifetime } from './qa-privacy-browser-child.mjs';
import { projectPublicFailureEvidence } from './qa-privacy-public-failure.mjs';
import { privacyAdminEnd, privacyAdminBootstrap } from './qa-privacy-admin-contract.mjs';
import { privacySessionBootstrap, privacySessionPeer, privacySessionEnd,privacySessionSource } from './qa-privacy-session-contract.mjs';
import { privacyContactBootstrap,privacyContactPeer,privacyContactEnd,privacyContactSource,privacyContactBudgetMs } from './qa-privacy-browser-contact-contract.mjs';

// Source-fixed SESSION programmatic route only; never a CLI/profile/JSON-selected Native entry.
const sessionLaunchProofs=new WeakMap(),sessionArgumentOwners=new WeakSet(),sessionRetainedSources=new Set(); // Production only.
const fakeSessionArgumentOwners=new WeakSet(),fakeSessionRetainedSources=new Set(); // Never consulted as production authority.
const nativeSessionContexts=new WeakSet(),nativeSessionPendingContexts=new Set(); // Only the fixed physical producer can register here.
const sessionResultObservations=new WeakMap(); // Production result identity only; never populated by FAKE constructors.
const contactRecords=new WeakSet(),contactContexts=new WeakSet(),contactLedgers=new WeakSet(),contactFailureObservations=new WeakMap(),contactAttemptObservations=new WeakMap();
const contactSelector='privacy-browser-contact',contactSelection=Object.freeze({ids:Object.freeze(['PF06']),deadlineMs:privacyContactBudgetMs,cancellation:false});
const contactRoot=r=>!!r&&contactRecords.has(r),rootSelector=r=>contactRoot(r)?contactSelector:sessionSelector;
const rootScope=r=>contactRoot(r)?'OWNED_CONTACT_PARTIAL':'OWNED_USER_SESSION_PARTIAL',rootSequence=r=>contactRoot(r)?'contactSequenceObserved':'sessionSequenceObserved',rootSources=r=>contactRoot(r)?'contactSourcesVerified':'sessionSourcesVerified';
const rootEnd=r=>contactRoot(r)?privacyContactEnd:privacySessionEnd,rootSource=r=>contactRoot(r)?privacyContactSource:privacySessionSource;
const sessionFailureObservations=new WeakMap(),fakeSessionFailureObservations=new WeakMap(); // Disjoint realms; no caller registration.
const sessionAttemptObservations=new WeakMap(),fakeSessionAttemptObservations=new WeakMap();
const fakeContactAttemptObservations=new WeakMap();
const sessionPromiseConstructor=Promise,sessionPromisePrototype=Promise.prototype,sessionPromiseThenDescriptor=Object.getOwnPropertyDescriptor(sessionPromisePrototype,'then'),sessionPromiseThen=sessionPromiseThenDescriptor.value;
const attemptContextRefs=['operations','readers','operationsSource','pending','env','owner','reservationOriginal','reservationOwnershipOriginal','sourceWork','sourceWorkOriginal','closingWork','closeOriginal'];
const attemptRootRefs=['dependencies','context','env','controller','controllerRefs','initialCapabilities','nodeCapability','jvmCapability','argumentFile','argumentClose','argumentClosing','transport','nodeOwner','nodeOwnerOriginal','nodeDoneOriginal','nodeOutcomeOriginal','nodeDisposeOriginal','jvmChild','jvmPid','jvmLaunch','jvmObserver','setupParent','parentState'];
const attemptCreatorFlags=['nodeOwnerFactoryAttempted','nodeCreatorAttempted','jvmCreatorAttempted'];
function attemptAnchor(object,keys,anchor){for(const key of keys){const d=Object.getOwnPropertyDescriptor(object,key);if(!d||d.value===undefined||d.value===null)continue;const value=d.value;if(anchor.has(key)&&anchor.get(key)!==value)return false;anchor.set(key,value);}return true;}
function sessionAttemptContext(c){const a=c.failureLedger?.attempt;if(a){if(a.context&&a.context!==c)a.revoked=true;a.context=c;if(a.contextClosing&&!c.closing)a.revoked=true;if(c.closing)a.contextClosing=true;if(!attemptAnchor(c,attemptContextRefs,a.contextRefs)||!attemptAnchor(c.operationsSource,Object.keys(c.operationsSource),a.contextMethods))a.revoked=true;}}
function sessionAttemptRoot(r){const a=r.failureLedger?.attempt;if(a){if(a.record&&a.record!==r)a.revoked=true;a.record=r;if(!attemptAnchor(r,attemptRootRefs,a.rootRefs)||!attemptAnchor(r.dependencies,Object.keys(r.dependencies),a.rootMethods))a.revoked=true;if(r.controllerRefs&&!attemptAnchor(r.controllerRefs,Object.keys(r.controllerRefs),a.controllerFields))a.revoked=true;if(r.transport&&!attemptAnchor(r.transport,['child','nodePid'],a.nodeRefs))a.revoked=true;for(const k of attemptCreatorFlags){const v=Object.getOwnPropertyDescriptor(r,k)?.value;if(a.flags[k]===true&&v!==true)a.revoked=true;if(v===true)a.flags[k]=true;}}}
function sessionAttemptOp(c,op){const a=c.failureLedger?.attempt;if(a){const old=a.operations.get(op);if(old&&(old.key!==op.key||old.callReturned&&old.work!==op.work||old.returned&&(old.value!==op.value||!op.returned)))a.revoked=true;a.operations.set(op,{key:op.key,work:op.work,callReturned:op.callReturned,returned:op.returned,value:op.value});a.currentOperation=c.failureLedger.currentOperation;}}
function sessionAttemptReader(c,reader){const a=c.failureLedger?.attempt;if(a){const old=a.readers.get(reader);if(old&&(old.fd&&old.fd!==reader.fd||old.close&&old.close!==reader.closeOriginal||old.closed&&!reader.closed))a.revoked=true;a.readers.set(reader,{file:reader.file,attempted:reader.attempted,fd:reader.fd,close:reader.closeOriginal,closed:reader.closed});}}
function registerSessionAttempt(p,l,registry){const a=l.attempt;a.promise=p;registry.set(p,a);try{a.settlementObserverOriginal=sessionPromiseThen.call(p,()=>{try{a.apiState='FULFILLED';}catch{}},()=>{try{a.apiState='REJECTED';}catch{}});}catch{a.revoked=true;a.apiState=null;}return p;}
const sessionFailurePhases=new Set('ADMISSION ENVIRONMENT TOOLS SDK DOCKER SOURCE INPUTS_BEFORE DIRECTORY RESERVE COMPILE INPUTS NATIVE_ADMISSION SOURCE_FENCE PREPARED_JVM PREPARED_NODE CLASSPATH LAUNCHER ARGUMENTS READY CONTROLLER CHILD_MODULE NODE_BOOT JVM_LAUNCH JVM_STDIN JVM_STREAM PEER FINALIZER RESERVATION JOURNAL LAST_RETURN CONTEXT_READY UNKNOWN'.split(' '));
const sessionContextPhases=Object.freeze({tools:'TOOLS',sdk:'SDK',docker:'DOCKER',source:'SOURCE','inputs-before':'INPUTS_BEFORE',directory:'DIRECTORY',reserve:'RESERVE',compile:'COMPILE',inputs:'INPUTS',admission:'NATIVE_ADMISSION'});
function sessionFailureLedger(registry){const l={registry,context:null,record:null,last:Object.freeze({phase:'ADMISSION',action:'ENTERED',valueReturned:false}),failed:null,currentOperation:null,failedOperation:null,boundaryRejected:false,contextCloseSettled:false,sourceCloseSettled:false,revoked:false};l.attempt={ledger:l,promise:null,apiState:'PENDING',context:null,record:null,contextRefs:new Map(),contextMethods:new Map(),rootRefs:new Map(),rootMethods:new Map(),controllerFields:new Map(),nodeRefs:new Map(),operations:new Map(),readers:new Map(),flags:{},last:l.last,failed:null,currentOperation:null,failedOperation:null,contextClosing:false,contextCloseSettled:false,sourceCloseSettled:false,sourceWorkJoined:false,boundaryRejected:false,revoked:false};return l;}
function sessionPhase(source,phase,action='ENTERED',valueReturned=false){const l=source?.failureLedger??source;if(!l?.registry)return;if(action==='ENTERED'||l.last.phase!==phase)l.currentOperation=null;const value=Object.freeze({phase:sessionFailurePhases.has(phase)?phase:'UNKNOWN',action,valueReturned});l.last=value;if(action==='FAILED'&&!l.failed){l.failed=value;l.failedOperation=l.currentOperation;}if(l.attempt){l.attempt.last=l.last;l.attempt.failed=l.failed;l.attempt.currentOperation=l.currentOperation;l.attempt.failedOperation=l.failedOperation;}if(source?.failureLedger===l){if(l.record===source)sessionAttemptRoot(source);else if(l.context)sessionAttemptContext(l.context);}}
function sessionPhaseFailed(source){const l=source?.failureLedger??source;if(l?.registry&&!l.failed)sessionPhase(l,l.last.phase,'FAILED',l.last.valueReturned);}
async function sessionFailureBoundary(l,action){try{return await action();}catch{sessionPhaseFailed(l);l.boundaryRejected=true;if(l.attempt)l.attempt.boundaryRejected=true;const error=contactLedgers.has(l)?new Error('PRIVACY_CONTACT_SOURCE_REJECTED'):sessionFailure(),c=l.context,r=l.record,op=l.failedOperation;l.registry.set(error,{ledger:l,context:c,record:r,failed:l.failed,controller:r?.controller,owner:c?.owner,operations:c?.operations,readers:c?.readers,operation:op,work:op?.work,callReturned:op?.callReturned,valueReturned:op?.returned});throw error;}}
const sessionSelector='privacy-browser-user-session',sessionSelection=Object.freeze({ids:Object.freeze(['PF05']),deadlineMs:600000,cancellation:false});
const sessionResourceMethods=Object.freeze(Object.fromEntries(['prepare','launch','stop','dispose','owns','binding','summary','capabilities'].map(k=>[k,DirectResources.prototype[k]])));
const sessionObservationMethods=Object.freeze({verified:OriginalOutputCapture.prototype.verified,text:OriginalOutputCapture.prototype.text,reservationSnapshot:ReservationOwner.prototype.snapshot});
const sessionReservationMethods=Object.freeze({close:ReservationOwner.prototype.close,release:ReservationOwner.prototype.release,snapshot:ReservationOwner.prototype.snapshot});
const sessionRollbackAcknowledge=DirectResources.prototype.acknowledge;
const sessionFailure=()=>new Error('PRIVACY_SESSION_SOURCE_REJECTED'),sessionNeed=value=>{if(!value)throw sessionFailure();};
// A rejection is diagnostic only. The shared legacy phase is deliberately not an origin.
const sourceRejections=new WeakMap(),sourceActiveSites=new WeakMap(),sourceFactKeys=Object.freeze('invalid closing finite notBackwards beforeDeadline exited streamClosed disposed verified admitted cancelObserved parentFailed parentTimedOut parentCancelled contextInvalid contextClosing contextBound environmentBound'.split(' '));
function sourceDataOnly(value){sessionNeed(value&&!types.isProxy(value));for(const d of Object.values(Object.getOwnPropertyDescriptors(value)))sessionNeed('value'in d);}
function sourceValueSignature(value,budget={left:200000},depth=0){
  if(value===null||typeof value!=='object'){sessionNeed(typeof value!=='function');return null;}sessionNeed(depth<16&&!types.isProxy(value)&&--budget.left>=0);const prototype=Object.getPrototypeOf(value);sessionNeed([Object.prototype,null,Array.prototype].includes(prototype));
  const entries=Reflect.ownKeys(value).map(key=>{sessionNeed(--budget.left>=0);const d=Object.getOwnPropertyDescriptor(value,key);sessionNeed(d&&'value'in d);return Object.freeze({key,...d,nested:sourceValueSignature(d.value,budget,depth+1)});});return Object.freeze({value,prototype,entries:Object.freeze(entries)});
}
function sourceSignatureCurrent(s){if(!s)return;sessionNeed(!types.isProxy(s.value)&&Object.getPrototypeOf(s.value)===s.prototype);const keys=Reflect.ownKeys(s.value);sessionNeed(keys.length===s.entries.length&&keys.every((k,i)=>k===s.entries[i].key));for(const e of s.entries){const d=Object.getOwnPropertyDescriptor(s.value,e.key);sessionNeed(d&&'value'in d&&Object.is(d.value,e.value)&&d.writable===e.writable&&d.enumerable===e.enumerable&&d.configurable===e.configurable);sourceSignatureCurrent(e.nested);}}
function retainSourceRejection(source,component,guard,details={}){let l;try{
  const original=contactDockerViews.get(source)??source;l=dockerOwn(original,'failureLedger');if(!contactLedgers.has(l)||sourceRejections.has(l))return;
  const c=dockerOwn(l,'context'),r=dockerOwn(l,'record');sessionNeed(original===c||original===r);sourceDataOnly(original);if(dockerOwn(source,'invalid')===true||original===r&&c&&dockerOwn(c,'invalid')===true){sourceRejections.set(l,Object.freeze({unobserved:true}));return;}const op=details.op??null,execution=source;
  const facts=Object.freeze(Object.fromEntries(sourceFactKeys.map(k=>[k,details.facts&&Object.hasOwn(details.facts,k)?details.facts[k]:['invalid','closing'].includes(k)?dockerOwn(execution,k)??null:null])));sessionNeed(Object.values(facts).every(v=>v===null||typeof v==='boolean'));
  const projection=Object.freeze({component,guard,key:details.key??null,returned:op?dockerOwn(op,'returned'):null,side:details.side??null,phase:details.phase??null,facts,matches:details.matches?Object.freeze({...details.matches}):null});
  const opSignature=op?dockerSignature(op):null,rawSignature=op?sourceValueSignature(dockerOwn(op,'value')):null;
  sourceRejections.set(l,Object.freeze({l,c,r,execution,original,op,opSignature,rawSignature,projection,unsafe:false}));
}catch{if(l&&contactLedgers.has(l)&&!sourceRejections.has(l))sourceRejections.set(l,Object.freeze({unsafe:true}));}} // Never replace the primary rejection, inspect Error properties, or retry a guard.
function sourceNeed(value,source,component,guard,details){if(!value){retainSourceRejection(source,component,guard,details);sessionNeed(value);}}
function sourceGuard(source,component,guard,work,details){try{return work();}catch(original){retainSourceRejection(source,component,guard,details);throw original;}}
function sourceRejectionDiagnostic(l,c,r){const s=sourceRejections.get(l);if(!s||s.unobserved)return null;sessionNeed(!s.unsafe&&s.l===l&&s.c===c&&(!s.r||s.r===r)&&dockerOwn(l,'context')===c&&dockerOwn(l,'record')===r);
  if(c){sourceDataOnly(c);for(const key of ['operations','readers']){const values=dockerOwn(c,key);sourceDataOnly(values);for(const [name,d]of Object.entries(Object.getOwnPropertyDescriptors(values)))if(name!=='length')sourceDataOnly(d.value);}}if(r)sourceDataOnly(r);sessionNeed(s.original===c||s.original===r);if(s.execution!==s.original)sessionNeed(contactDockerViews.get(s.execution)===s.original);
  if(s.op){dockerSignatureCurrent(s.opSignature);sourceSignatureCurrent(s.rawSignature);const ops=dockerOwn(c,'operations');sourceDataOnly(ops);sessionNeed(ops.includes(s.op));}
  return Object.freeze({...s.projection,facts:Object.freeze({...s.projection.facts}),matches:s.projection.matches===null?null:Object.freeze({...s.projection.matches})});
}
function sessionData(value,keys){sessionNeed(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const names=Reflect.ownKeys(value);sessionNeed(names.length===keys.length&&names.every(k=>keys.includes(k)));const out=Object.create(null);
  for(const k of keys){const d=Object.getOwnPropertyDescriptor(value,k);sessionNeed(d&&'value'in d);out[k]=d.value;}return out;}
function sessionMethod(value,key){sessionNeed(value&&!types.isProxy(value));const d=Object.getOwnPropertyDescriptor(value,key);sessionNeed(d&&'value'in d&&typeof d.value==='function'&&!types.isProxy(d.value));return d.value;}
function sessionCurrent(record){try{
  sourceNeed(record&&!record.invalid&&!record.closing,record,'RootCurrent','record-state');
  const admission={};sourceGuard(record,'RootCurrent','admission',()=>sourceNeed(admission.admitted=record.dependencies.admit()===true,record,'RootCurrent','admission',{facts:admission}),{facts:admission});
  if(record.context){const flags={};sourceNeed(!(flags.contextInvalid=!!record.context.invalid)&&!(flags.contextClosing=!!record.context.closing)&&(flags.contextBound=record.context.record===record)&&(flags.environmentBound=record.env===record.context.env),record,'RootCurrent','context-binding',{facts:flags});}
  sessionIdentity(record);
}catch{if(record)record.invalid=true;throw sessionFailure();}}
// Identity/deadline validation is shared, but terminal checks never request live BOUND/PREPARED roles or new functional admission.
function sessionIdentity(record){
  sourceNeed(Object.keys(sessionResourceMethods).every(k=>DirectResources.prototype[k]===sessionResourceMethods[k]),record,'RootIdentity','resource-methods');
  const monotonic={},now=sourceGuard(record,'RootIdentity','monotonic',()=>record.dependencies.now());sourceNeed((monotonic.finite=Number.isFinite(now))&&(monotonic.notBackwards=now>=record.lastNow)&&(monotonic.beforeDeadline=now<record.monotonicEnd),record,'RootIdentity','monotonic',{facts:monotonic});record.lastNow=now;
  const wall={},epoch=sourceGuard(record,'RootIdentity','epoch',()=>record.dependencies.epoch());sourceNeed((wall.finite=Number.isFinite(epoch))&&(wall.beforeDeadline=epoch<record.deadlineEpoch),record,'RootIdentity','epoch',{facts:wall});
  sessionControllerIdentity(record);
}
function sessionControllerIdentity(record){
  for(const [key,value] of Object.entries({runId:record.run,...record.controllerRefs})){const d=Object.getOwnPropertyDescriptor(record.controller,key);sourceNeed(d&&'value'in d&&d.value===value,record,'RootIdentity','controller-identity');}
  if(record.argumentFile)sourceGuard(record,'RootIdentity','argument-identity',()=>{sessionNeed(sessionMethod(record.argumentFile,'close')===record.argumentClose);
    const a=sessionData(record.argumentFile,['file','encoding','close']);sessionNeed(a.file===record.argumentPath&&a.encoding===record.encoding);});
}
function sessionPrepared(record){
  sessionCurrent(record);const jvm=privacySetupJvmBinding(record.controller,record.jvmCapability,'PREPARED'),node=privacySetupJvmBinding(record.controller,record.nodeCapability,'PREPARED');
  sessionNeed(jvm.CRM_QA_CONTROL_RESOURCE!==node.CRM_QA_CONTROL_RESOURCE&&node.CRM_QA_CONTROL_RESOURCE===record.nodeResource&&jvm.CRM_QA_CONTROL_RESOURCE===record.jvmResource);
  return {jvm,node};
}
// Shared preparation algorithm, NOT a mint or source discriminator. Each entry owns separate registries.
async function prepareSessionSource(record,argumentOwners){
  const d=record.dependencies,m=DirectResources.prototype;await sessionSourceFence(record);
  sessionPhase(record,'PREPARED_JVM');record.preparePending=true;record.jvmCapability=await m.prepare.call(record.controller,path.join(record.directory,'privacy-session-jvm-control.ctl'));record.preparePending=false;sessionPhase(record,'PREPARED_JVM','RETURNED',true);sessionCurrent(record);
  await sessionSourceFence(record);
  sessionPhase(record,'PREPARED_NODE');record.preparePending=true;record.nodeCapability=await m.prepare.call(record.controller,path.join(record.directory,'privacy-session-node-control.ctl'));record.preparePending=false;sessionPhase(record,'PREPARED_NODE','RETURNED',true);sessionCurrent(record);
  await sessionSourceFence(record);
  const jvm=privacySetupJvmBinding(record.controller,record.jvmCapability,'PREPARED'),node=privacySetupJvmBinding(record.controller,record.nodeCapability,'PREPARED');
  record.nodeResource=node.CRM_QA_CONTROL_RESOURCE;record.jvmResource=jvm.CRM_QA_CONTROL_RESOURCE;sessionNeed(record.nodeResource!==record.jvmResource);
  sessionPhase(record,'CLASSPATH');const cp=await d.classpath();sessionPhase(record,'CLASSPATH','RETURNED',true);sessionCurrent(record);sessionNeed(Array.isArray(cp)&&!types.isProxy(cp)&&Object.getPrototypeOf(cp)===Array.prototype&&cp.length===151&&Reflect.ownKeys(cp).length===152);
  record.classpath=Object.freeze(Array.from({length:151},(_,i)=>{const v=Object.getOwnPropertyDescriptor(cp,String(i));sessionNeed(v&&'value'in v&&typeof v.value==='string'&&path.isAbsolute(v.value));return v.value;}));sessionNeed(new Set(record.classpath).size===151);
  if(record.context)sessionNeed(record.classpath.every((file,i)=>file===record.context.inputs.classpath[i]));
  sessionPhase(record,'LAUNCHER');const executable=path.join(record.javaHome,'bin',process.platform==='win32'?'java.exe':'java'),launcher=await d.launcher(executable);sessionPhase(record,'LAUNCHER','RETURNED',true);sessionCurrent(record);
  const l=sessionData(launcher,['executable','encoding']);sessionNeed(l.executable===executable&&['UTF-8','windows-1252'].includes(l.encoding));record.executable=executable;record.encoding=l.encoding;
  if(record.context)sessionNeed(executable===record.context.tools.executable&&l.encoding===record.context.tools.encoding);
  record.vector=Object.freeze(['-Dspring.dotenv.enabled=false','-Dspring.devtools.restart.enabled=false','-Duser.home='+record.directory,'-Djava.io.tmpdir='+record.directory,
    ...(record.context?['-Dapi.version='+record.context.docker.minimumApi]:[]),'-cp',[path.join(backend,'target','test-classes'),path.join(backend,'target','classes'),...record.classpath].join(path.delimiter),'com.Guimero.GestionTotal.BusinessFixtureMain',rootSelector(record),record.nodeResource]);
  await sessionSourceFence(record);
  sessionPhase(record,'ARGUMENTS');record.argumentPending=true;record.argumentFile=await d.arguments(path.join(record.directory,'arguments'),record.vector,launcher);sessionPhase(record,'ARGUMENTS','RETURNED',true); // FIRST original return, before validation/gate.
  record.argumentBorrowed=!!record.argumentFile&&argumentOwners.has(record.argumentFile);
  try{record.argumentClose=sessionMethod(record.argumentFile,'close');}catch{}record.argumentPending=false;
  const a=sessionData(record.argumentFile,['file','encoding','close']);sessionNeed(record.argumentClose&&a.encoding===record.encoding&&typeof a.file==='string'&&path.isAbsolute(a.file)
    &&path.dirname(a.file)===path.join(record.directory,'arguments')&&!argumentOwners.has(record.argumentFile));record.argumentPath=a.file;argumentOwners.add(record.argumentFile);
  sessionPrepared(record);await sessionSourceFence(record);
}
// Only the fixed production entry can call this private mint; no dependency/flag/JSON chooses this registry.
async function prepareNativeSessionSource(javaHome,failureLedger,contact=false){
  const context=await createSessionSourceContext(javaHome,nativeSessionContextOperations,nativeSessionPendingContexts,failureLedger);nativeSessionContexts.add(context);
  let value;try{if(contact){contactContexts.add(context);sessionNeed(contactAnchors.every(file=>context.inputs.source.files.some(v=>v.file===file)));}
    context.sourceWork=context.sourceWorkOriginal=sessionSourceBranch(context.javaHome,sessionContextSourceDependencies(context,contact?nativeContactSource:nativeSessionSource),async record=>{
    sessionNeed(nativeSessionContexts.has(context)&&record.context===context);await prepareSessionSource(record,sessionArgumentOwners);await sessionSourceFence(record);
    const proof=Object.freeze({});sessionLaunchProofs.set(proof,record);record.launchProof=proof;return proof;
  },sessionRetainedSources,context,failureLedger,contact);sessionAttemptContext(context);value=await context.sourceWork;}finally{await closeSessionSourceContext(context);}
  if(context.finalization&&value===context.finalization.cap){sessionPhase(context,'LAST_RETURN');const result=await context.finalization.complete();
    sessionNeed(nativeSessionContexts.has(context)&&sessionLaunchProofs.get(context.record.launchProof)===context.record);registerSessionResultObservation(result,context.record,sessionResultObservations);return result;}return value;
}
async function sessionSourceFence(record){sessionPhase(record,'SOURCE_FENCE');try{sessionCurrent(record);if(record.context)await checkSessionSourceContext(record.context);sessionCurrent(record);sessionPhase(record,'SOURCE_FENCE','RETURNED',true);}catch{sessionPhaseFailed(record);throw sessionFailure();}}
/** Prepared-role lookup ONLY, not permission to create a Node/JVM or to accept a Root observation. */
export function __privacySessionLaunchBinding(options){return sessionLaunchBinding(options,sessionLaunchProofs);}
/** Closed components only, not Root acceptance. Production still consults ONLY its own proof map. */
export function __privacySessionClosedBinding(options,...extra){sessionNeed(extra.length===0);return sessionClosedBinding(options,sessionLaunchProofs);}
/** Lookup only: a FAKE observer cannot be installed or queried in the production registry. */
export function __privacySessionJvmObservation(options,...extra){sessionNeed(extra.length===0);const e=sessionData(options,['controller','launchProof','jvmCapability','run','operation','deadlineEpoch']),r=sessionLaunchProofs.get(e.launchProof);
  sessionNeed(r&&r.controller===e.controller&&r.jvmCapability===e.jvmCapability&&r.run===e.run&&r.operation===e.operation&&r.deadlineEpoch===e.deadlineEpoch&&r.jvmObserver);return r.jvmObserver.cap.result();}
/** Non-transferable read-only observation. Neither this lookup nor its methods perform IO/probes/admission/publication. */
export function observePrivacyBrowserUserSession(result,...extra){sessionNeed(extra.length===0&&!contactRoot(sessionResultObservations.get(result)?.r));return sessionResultObservation(result,sessionResultObservations);}
/** Read-only negative evidence for the exact finite error of this API. Never inspect native Error fields or caller DATA. */
export function observePrivacyBrowserUserSessionFailure(error,...extra){sessionNeed(extra.length===0);return sessionFailureObservation(error,sessionFailureObservations);}
/** FAKE error lookup only; genuine algorithms in this realm never enter the production error/result maps. */
export function __observePrivacyBrowserUserSessionFailure(error,...extra){sessionNeed(extra.length===0);return sessionFailureObservation(error,fakeSessionFailureObservations);}
/** Pending/settled diagnostic only, keyed by the exact externally returned lifetime promise. No work, IO, admission or permission. */
export function observePrivacyBrowserUserSessionAttempt(promise,...extra){sessionNeed(extra.length===0);return sessionAttemptObservation(promise,sessionAttemptObservations);}
export function __observePrivacyBrowserUserSessionAttempt(promise,...extra){sessionNeed(extra.length===0);return sessionAttemptObservation(promise,fakeSessionAttemptObservations);}
function sessionClosedBinding(options,proofs){let known;try{const e=sessionData(options,['controller','launchProof','jvmCapability','run','operation','deadlineEpoch']),r=proofs.get(e.launchProof);
  sessionNeed(r&&r.controller===e.controller&&r.jvmCapability===e.jvmCapability&&r.run===e.run&&r.operation===e.operation&&r.deadlineEpoch===e.deadlineEpoch&&!r.invalid);
  known=r;
  return sessionClosedRecord(r);
}catch{if(known?.transport?.finished&&known.transport.disposed&&known.argumentClosed)known.invalid=true;throw sessionFailure();}}
function sessionClosedRecord(r){
  try{sessionIdentity(r);if(r.context)sessionNeed(!r.context.invalid&&r.context.record===r&&r.env===r.context.env);}catch{r.invalid=true;throw sessionFailure();}
  if(r.setupParent)sessionNeed(!r.setupParent.failed&&!r.setupParent.timedOut&&Object.getOwnPropertyDescriptor(r.parentState,'cancelled')?.value===false);
  const t=r.transport,m=sessionResourceMethods;sessionNeed(t?.finished&&t.disposed&&r.argumentClosed&&r.jvmLaunch?.child===r.jvmChild&&r.jvmBoundObserved&&r.jvmClosedObserved);
  const caps=m.capabilities.call(r.controller);sessionNeed(caps.length===2&&caps.includes(r.nodeCapability)&&caps.includes(r.jvmCapability));
  const resources=[];for(const [cap,child,pid] of [[r.nodeCapability,t.child,t.nodePid],[r.jvmCapability,r.jvmChild,r.jvmPid]]){
    sessionNeed(child&&!types.isProxy(child)&&Object.getOwnPropertyDescriptor(child,'pid')?.value===pid);const binding=m.binding.call(r.controller,cap),row=m.summary.call(r.controller).resources.find(v=>v.resourceId===binding.CRM_QA_CONTROL_RESOURCE);
    sessionNeed(row&&row.pid===pid&&row.phase==='CLOSED'&&row.verified&&row.disposed&&!row.failed&&row.exited&&row.streamClosed&&row.bindings===1&&row.closures===1&&row.controlHash===binding.CRM_QA_CONTROL_HASH);
    resources.push(Object.freeze({...row}));}
  sessionNeed(r.vector.at(-1)===m.binding.call(r.controller,r.nodeCapability).CRM_QA_CONTROL_RESOURCE&&r.vector.at(-2)===rootSelector(r));
  return Object.freeze({kind:'CLOSED_SESSION_COMPONENTS_NOT_ROOT_ACCEPTANCE',controller:r.controller,nodeCapability:r.nodeCapability,jvmCapability:r.jvmCapability,argumentFile:r.argumentFile,
    executable:r.executable,classpath:r.classpath,vector:r.vector,resources:Object.freeze(resources),deadlineEpoch:r.deadlineEpoch});
}
/** Fixed transport operations, not a phase supplied by DATA. Production consults ONLY its private source map. */
export function __privacySessionChildSource(options){sessionNeed(!contactRoot(sessionLaunchProofs.get(sessionData(options,['controller','launchProof','jvmCapability','run','operation','deadlineEpoch']).launchProof)));return sessionChildSource(options,sessionLaunchProofs);}
export function __privacyContactChildSource(options){sessionNeed(contactRoot(sessionLaunchProofs.get(sessionData(options,['controller','launchProof','jvmCapability','run','operation','deadlineEpoch']).launchProof)));return sessionChildSource(options,sessionLaunchProofs);}
/** Production-only parent lookup. No caller epoch, phase, selector, clock, or FAKE closure is admitted. */
export function __privacySessionSetupParent(options,...extra){
  sessionNeed(extra.length===0);
  const e=sessionData(options,['controller','jvmCapability','launchProof','run','operation','deadlineEpoch','state','startNode','changed','incident']);
  const r=sessionLaunchProofs.get(e.launchProof);sessionNeed(r&&r.controller===e.controller&&r.jvmCapability===e.jvmCapability&&r.run===e.run&&r.operation===e.operation&&r.deadlineEpoch===e.deadlineEpoch);
  return sessionSetupParent(r,{state:e.state,startNode:e.startNode,changed:e.changed,incident:e.incident});
}
function sessionSetupParent(record,options,privateDeps={}){
  sessionPrepared(record);sessionNeed(!record.setupParent);const o=sessionData(options,['state','startNode','changed','incident']);
  sessionNeed(['startNode','changed','incident'].every(k=>typeof o[k]==='function'&&!types.isProxy(o[k])));
  const state=sessionData(o.state,['cancelled','accepting','revision','pending']);sessionNeed(state.cancelled===false&&state.accepting===true&&state.revision===0&&Array.isArray(state.pending)&&!types.isProxy(state.pending)&&state.pending.length===0);
  sessionNeed(privateDeps&&typeof privateDeps==='object'&&!types.isProxy(privateDeps)&&[Object.prototype,null].includes(Object.getPrototypeOf(privateDeps)));
  const keys=Reflect.ownKeys(privateDeps);sessionNeed(keys.every(k=>['signals','setTimeout','clearTimeout'].includes(k)));const deps=sessionData(privateDeps,keys);
  const parent=createPrivacySetupParent({controller:record.controller,capability:record.jvmCapability,argumentFile:Object.freeze({close:()=>sessionCloseArguments(record)}),state:o.state,
    startNode:o.startNode,changed:o.changed,incident:o.incident,selector:rootSelector(record),nodeObservation:contactRoot(record)?value=>{try{contactNodeOutcome(value);return true;}catch{return false;}}:__privacySessionNodeObserved},deps,record);
  record.parentState=o.state;record.setupParent=parent;return parent;
}
function sessionCloseArguments(record){const work=record.argumentClosing??=(async()=>{sessionNeed(record.argumentClose&&!record.argumentBorrowed);
  await Reflect.apply(record.argumentClose,record.argumentFile,[]);record.argumentClosed=true;})();sessionAttemptRoot(record);return work;}
function sessionChildSource(options,proofs){
  let r;try{const e=sessionData(options,['controller','launchProof','jvmCapability','run','operation','deadlineEpoch']);r=proofs.get(e.launchProof);
    sessionNeed(r&&r.controller===e.controller&&r.jvmCapability===e.jvmCapability&&r.run===e.run&&r.operation===e.operation&&r.deadlineEpoch===e.deadlineEpoch);
    sessionPrepared(r);sessionNeed(!r.transport);const m=DirectResources.prototype,initial=sessionPrepared(r);
    const t={launched:false,child:null,bootstrap:null,peer:null};r.transport=t;sessionAttemptRoot(r);
    const row=cap=>{const binding=m.binding.call(r.controller,cap);return m.summary.call(r.controller).resources.find(v=>v.resourceId===binding.CRM_QA_CONTROL_RESOURCE);};
    const sameBindings=()=>sourceGuard(r,'ChildSourceBinding','binding',()=>{for(const [cap,b] of [[r.nodeCapability,initial.node],[r.jvmCapability,initial.jvm]]){
      sessionNeed(m.owns.call(r.controller,cap));const actual=m.binding.call(r.controller,cap);sessionNeed(Object.keys(b).every(k=>actual[k]===b[k]));}});
    const roleFacts=(s,cap)=>{try{return {side:cap===r.nodeCapability?'NODE':'JVM',phase:s&&['PREPARED','SPAWNING','RUNNING','BOUND','CLOSED'].includes(dockerOwn(s,'phase'))?dockerOwn(s,'phase'):null,facts:Object.fromEntries(['exited','streamClosed','disposed','verified'].map(k=>[k,s&&typeof dockerOwn(s,k)==='boolean'?dockerOwn(s,k):null]))};}catch{return {side:cap===r.nodeCapability?'NODE':'JVM'};}};
    const live=(cap,phases)=>{const s=row(cap),closedJvm=cap===r.jvmCapability&&r.jvmObserver?.sealed&&r.jvmObserver.value?.jvmTransportVerified===true&&r.jvmLaunch?.child===r.jvmChild&&r.jvmBoundObserved&&r.jvmClosedObserved&&s?.pid===r.jvmPid&&Object.getOwnPropertyDescriptor(r.jvmChild,'pid')?.value===r.jvmPid;
      const valid=s&&(!s.disposed||s.phase==='CLOSED'&&s.verified&&(cap===r.nodeCapability&&t.finished||closedJvm))&&!s.failed&&phases.includes(s.phase);if(!valid)retainSourceRejection(r,'ChildSourceBinding','role-state',roleFacts(s,cap));sessionNeed(valid);return s;};
    const bound=(cap,child)=>{const s=live(cap,['BOUND']),valid=!s.exited&&!s.streamClosed&&s.bindings===1&&s.closures===0&&Number.isSafeInteger(s.pid)&&s.pid>0&&(!child||s.pid===child.pid);if(!valid)retainSourceRejection(r,'ChildSourceBinding','role-state',roleFacts(s,cap));sessionNeed(valid);return s;};
    const current=()=>{sessionCurrent(r);sameBindings();if(!t.launched)sessionPrepared(r);
      else{sessionNeed(t.child&&Object.getOwnPropertyDescriptor(t.child,'pid')?.value===t.nodePid);const n=live(r.nodeCapability,t.peer?['BOUND','CLOSED']:['SPAWNING','RUNNING','BOUND']);sessionNeed(n.pid===t.nodePid&&Number.isSafeInteger(n.pid)&&n.pid>0);
        if(t.bootstrap&&!t.peer)bound(r.nodeCapability,t.child);
        if(!t.bootstrap)privacySetupJvmBinding(r.controller,r.jvmCapability,'PREPARED');
        else if(!t.peer){const j=live(r.jvmCapability,['PREPARED','SPAWNING','RUNNING','BOUND']);sessionNeed(!j.exited&&!j.streamClosed&&j.closures===0);}
        else{const j=live(r.jvmCapability,['BOUND','CLOSED']);sessionNeed(r.jvmLaunch&&r.jvmChild===r.jvmLaunch.child&&Object.getOwnPropertyDescriptor(r.jvmChild,'pid')?.value===r.jvmPid&&j.pid===r.jvmPid&&r.jvmBoundObserved&&j.bindings===1
          &&(j.phase==='CLOSED'?r.jvmClosedObserved&&j.verified===true:j.closures===(r.jvmClosedObserved?1:0)&&(!j.exited&&!j.streamClosed||r.jvmClosedObserved)));}
        if(n.phase==='CLOSED')sessionNeed(n.verified===true&&n.bindings===1&&n.closures===1);}
      return true;};
    const checked=fn=>(...args)=>{try{return fn(...args);}catch{retainSourceRejection(r,'ChildSourceBinding','binding');r.invalid=true;throw sessionFailure();}};
    const retainNode=checked((...extra)=>{sessionNeed(extra.length===0);current();sessionNeed(!t.retained);t.retained=true;return true;});
    const launchNode=async(create,install,...extra)=>{try{sessionNeed(extra.length===0&&typeof create==='function'&&!types.isProxy(create)&&typeof install==='function'&&!types.isProxy(install));current();sessionNeed(t.retained&&!t.launched);t.launched=true;
      const launched=await m.launch.call(r.controller,r.nodeCapability,binding=>{sessionCurrent(r);sameBindings();privacySetupJvmBinding(r.controller,r.jvmCapability,'PREPARED');
        r.nodeCreatorAttempted=true;sessionAttemptRoot(r);t.child=create(binding);sessionAttemptRoot(r);return t.child;},(child,ack)=>{sessionNeed(child===t.child);if(child&&!types.isProxy(child))t.nodePid=Object.getOwnPropertyDescriptor(child,'pid')?.value;sessionAttemptRoot(r);
        install(child,ack);sessionNeed(Number.isSafeInteger(t.nodePid)&&t.nodePid>0);});
      sessionNeed(launched.child===t.child);current();return launched;
    }catch{retainSourceRejection(r,'ChildSourceBinding','binding');r.invalid=true;throw sessionFailure();}};
    const bootstrap=checked((value,...extra)=>{sessionNeed(extra.length===0);current();sessionNeed(t.launched&&!t.bootstrap&&!t.peer);bound(r.nodeCapability,t.child);privacySetupJvmBinding(r.controller,r.jvmCapability,'PREPARED');
      t.bootstrap=(contactRoot(r)?privacyContactBootstrap:privacySessionBootstrap)(value,{run:r.run,operation:r.operation,nodeResource:r.nodeResource,jvmResource:r.jvmResource,deadlineEpoch:r.deadlineEpoch});current();return t.bootstrap;});
    const peer=checked((value,cap,...extra)=>{sessionNeed(extra.length===0);current();sessionNeed(t.bootstrap&&!t.peer&&cap===r.jvmCapability&&r.jvmLaunch&&r.jvmChild===r.jvmLaunch.child&&r.jvmBoundObserved&&!r.jvmClosedObserved);bound(r.nodeCapability,t.child);bound(r.jvmCapability,r.jvmChild);
      const p=sessionData(value,['run','operation','resource','port','session']);sessionNeed(p.run===r.run&&p.operation===r.operation&&p.resource===r.jvmResource);
      t.peer=(contactRoot(r)?privacyContactPeer:privacySessionPeer)({schema:1,run:r.run,operation:r.operation,nodeResource:r.nodeResource,jvmResource:r.jvmResource,caseId:contactRoot(r)?'CONTACT':'SESSION',stage:contactRoot(r)?'CONTACT':'USER_SESSION',port:p.port,session:p.session},
        {run:r.run,operation:r.operation,nodeResource:r.nodeResource,jvmResource:r.jvmResource});current();return t.peer;});
    const finish=checked((...extra)=>{sessionNeed(extra.length===0);current();sessionNeed(t.peer&&t.bootstrap&&row(r.nodeCapability).phase==='CLOSED'&&row(r.nodeCapability).verified===true);t.finished=true;return true;});
    const disposeNode=async(...extra)=>{try{sessionNeed(extra.length===0);await m.dispose.call(r.controller,r.nodeCapability);t.disposed=true;}catch{throw sessionFailure();}};
    t.current=checked((...extra)=>{sessionNeed(extra.length===0);return current();});
    return Object.freeze({nodeCapability:r.nodeCapability,nodeBinding:Object.freeze(initial.node),jvmBinding:Object.freeze(initial.jvm),directory:r.directory,
      argumentFile:r.argumentFile,executable:r.executable,classpath:r.classpath,vector:r.vector,monotonicEnd:r.monotonicEnd,
      current:t.current,retainNode,launchNode,bootstrap,peer,finish,disposeNode});
  }catch{throw sessionFailure();}
}
// Original JVM return tracking for the fixed SESSION callsite. The FAKE scope uses its own record/creator, never production authority.
async function sessionLaunchJvm(r,create,install){try{sessionNeed(r?.transport?.bootstrap&&!r.jvmAttempted&&typeof create==='function'&&!types.isProxy(create)&&typeof install==='function'&&!types.isProxy(install));
  r.transport.current();privacySetupJvmBinding(r.controller,r.jvmCapability,'PREPARED');r.jvmAttempted=true;
  r.jvmLaunch=await DirectResources.prototype.launch.call(r.controller,r.jvmCapability,binding=>{sessionCurrent(r);
    r.jvmCreatorAttempted=true;sessionAttemptRoot(r);r.jvmChild=create(r.executable,Object.freeze(['@'+r.argumentPath]),binding);sessionAttemptRoot(r);return r.jvmChild;
  },(child,ack)=>{sessionNeed(child===r.jvmChild);if(child&&!types.isProxy(child))r.jvmPid=Object.getOwnPropertyDescriptor(child,'pid')?.value;sessionAttemptRoot(r);
    install(child,line=>{try{sessionNeed(typeof line==='string');const match=line.match(/^CRM_QA_CONTROL run=([a-zA-Z0-9-]+) resource=([a-zA-Z0-9-]+) controlHash=([a-f0-9]{64}) receiver=([1-9][0-9]*) phase=(BOUND|CLOSED)$/);
      const binding=DirectResources.prototype.binding.call(r.controller,r.jvmCapability);sessionNeed(match&&match[1]===r.run&&match[2]===r.jvmResource&&match[3]===binding.CRM_QA_CONTROL_HASH&&Object.getOwnPropertyDescriptor(child,'pid')?.value===r.jvmPid&&+match[4]===r.jvmPid);
      sessionNeed(match[5]==='BOUND'?!r.jvmBoundObserved&&!r.jvmClosedObserved:r.jvmBoundObserved&&!r.jvmClosedObserved);sessionNeed(ack(line)===true);
      if(match[5]==='BOUND')r.jvmBoundObserved=true;else r.jvmClosedObserved=true;return true;
    }catch{retainSourceRejection(r,'ChildSourceBinding','control-ack',{side:'JVM'});r.invalid=true;return false;}});sessionNeed(Number.isSafeInteger(r.jvmPid)&&r.jvmPid>0);});
  sessionNeed(r.jvmLaunch.child===r.jvmChild);r.transport.current();return r.jvmLaunch;
}catch{if(r){retainSourceRejection(r,'ChildSourceBinding','binding',{side:'JVM'});r.invalid=true;}throw sessionFailure();}}
function sessionLaunchBinding(options,proofs){
  try{const e=sessionData(options,['controller','launchProof','jvmCapability','run','operation','deadlineEpoch']),r=proofs.get(e.launchProof);
    sessionNeed(r&&r.controller===e.controller&&r.jvmCapability===e.jvmCapability&&r.run===e.run&&r.operation===e.operation&&r.deadlineEpoch===e.deadlineEpoch);
    const b=sessionPrepared(r);return Object.freeze({nodeCapability:r.nodeCapability,nodeBinding:Object.freeze(b.node),jvmBinding:Object.freeze(b.jvm),argumentFile:r.argumentFile,
      executable:r.executable,classpath:r.classpath,vector:r.vector,deadlineEpoch:r.deadlineEpoch,monotonicEnd:r.monotonicEnd});
  }catch{throw sessionFailure();}
}
const nativeSessionSource=Object.freeze({validate:async javaHome=>{requireProcessEffectsActive();sessionNeed(process.version==='v24.14.1'&&process.arch==='x64'&&typeof javaHome==='string'&&path.isAbsolute(javaHome)&&javaHome.isWellFormed()&&!/[\x00-\x1f]/.test(javaHome));},
  admit:()=>{requireProcessEffectsActive();return true;},now:()=>performance.now(),epoch:()=>Date.now(),directory:dir=>mkdir(dir,{recursive:true}),
  controller:cfg=>new DirectResources(cfg),classpath:async()=>{const raw=await readFile(path.join(backend,'target','qa-classpath.txt'),'utf8');return raw.trim().split(path.delimiter);},
  launcher:async executable=>({executable,encoding:probeJavaLauncher(executable,process.env).encoding}),arguments:writeJavaArguments,
  usePrepared:scope=>{const r=sessionLaunchProofs.get(scope.launchProof);sessionNeed(r&&nativeSessionContexts.has(r.context)&&r.controller===scope.controller&&r.jvmCapability===scope.jvmCapability&&r.run===scope.run&&r.operation===scope.operation&&r.deadlineEpoch===scope.deadlineEpoch);
    return runPreparedSessionCallsite(r,nativeSessionCallsiteOperations);}});
export function runPrivacyBrowserUserSession(javaHome,...extra){const l=sessionFailureLedger(sessionFailureObservations);const returned=retainPrivacyBrowserLifetime(sessionFailureBoundary(l,async()=>{
  sessionNeed(extra.length===0);await nativeSessionSource.validate(javaHome); // Type/version/policy denial BEFORE context/tool/reservation/FD creators.
  sessionPhase(l,'ADMISSION','RETURNED',true);return prepareNativeSessionSource(javaHome,l);
}));return registerSessionAttempt(returned,l,sessionAttemptObservations);}
const nativeContactSource=Object.freeze({...nativeSessionSource,usePrepared:scope=>{const r=sessionLaunchProofs.get(scope.launchProof);sessionNeed(contactRoot(r)&&nativeSessionContexts.has(r.context)&&r.controller===scope.controller&&r.jvmCapability===scope.jvmCapability&&r.run===scope.run&&r.operation===scope.operation&&r.deadlineEpoch===scope.deadlineEpoch&&r.directory===scope.directory);return runPreparedSessionCallsite(r,nativeContactCallsiteOperations);}});
const nativeContactCallsiteOperations=Object.freeze({loadChild:async()=>{const m=await import('./qa-privacy-browser-contact-child.mjs');return m.startPrivacyBrowserContactChild;},observe:observeNativeSessionJvm,finalize:r=>r.setupParent.finalize()});
export function runPrivacyBrowserContact(javaHome,...extra){const l=sessionFailureLedger(contactFailureObservations);contactLedgers.add(l);const p=retainPrivacyBrowserLifetime(sessionFailureBoundary(l,async()=>{sessionNeed(extra.length===0);await nativeContactSource.validate(javaHome);sessionPhase(l,'ADMISSION','RETURNED',true);return prepareNativeSessionSource(javaHome,l,true);}));return registerSessionAttempt(p,l,contactAttemptObservations);}
export function observePrivacyBrowserContact(result,...extra){sessionNeed(extra.length===0&&contactRoot(sessionResultObservations.get(result)?.r));return sessionResultObservation(result,sessionResultObservations);}
export function observePrivacyBrowserContactFailure(error,...extra){sessionNeed(extra.length===0);return sessionFailureObservation(error,contactFailureObservations);}
export function observePrivacyBrowserContactAttempt(p,...extra){sessionNeed(extra.length===0);return sessionAttemptObservation(p,contactAttemptObservations);}
const nativeSessionCallsiteOperations=Object.freeze({loadChild:async()=>{const module=await import('./qa-privacy-browser-session-child.mjs');return module.startPrivacyBrowserSessionChild;},
  observe:observeNativeSessionJvm,finalize:r=>r.setupParent.finalize()});
async function runPreparedSessionCallsite(r,operations,privateDeps={}){
  sessionCurrent(r);sessionNeed(r.context?.record===r&&r.env===r.context.env&&!r.callsiteStarted);r.callsiteStarted=true;let parent;
  try{sessionPhase(r,'CHILD_MODULE');r.childFactoryOriginal=operations.loadChild();const startNode=await r.childFactoryOriginal;sessionPhase(r,'CHILD_MODULE','RETURNED',true);sessionCurrent(r);sessionNeed(typeof startNode==='function'&&!types.isProxy(startNode));
    parent=sessionSetupParent(r,{state:cancellationState(),startNode:deadlineEpoch=>{sessionNeed(deadlineEpoch===r.deadlineEpoch);return startNode(Object.freeze({controller:r.controller,directory:r.directory,env:r.env,run:r.run,operation:r.operation,jvmCapability:r.jvmCapability,deadlineEpoch,launchProof:r.launchProof}));},
      changed:()=>{},incident:()=>{}},privateDeps);
    sessionPhase(r,'NODE_BOOT');const prepared=await parent.prepareNode();sessionPhase(r,'NODE_BOOT','RETURNED',true);sessionNeed(prepared.node===r.nodeOwner&&prepared.bootstrap===r.transport?.bootstrap&&r.nodeBootstrap===prepared.bootstrap);sessionCurrent(r);
    sessionPhase(r,'JVM_LAUNCH');r.callsiteObserverOriginal=operations.observe(r);sessionNeed(r.callsiteObserverOriginal===r.jvmObserver?.cap);await r.callsiteObserverOriginal.ready;await r.callsiteObserverOriginal.done;
    // Original Node done/dispose (including its BOOT reader) is joined by the original parent/finalizer, never by a copied outcome.
    sessionPhase(r,'FINALIZER');const cap=await operations.finalize(r);sessionPhase(r,'FINALIZER','RETURNED',true);sessionNeed(cap===r.finalization?.cap);return cap;
  }catch{sessionPhaseFailed(r);if(parent)await parent.rollback();throw sessionFailure();}
}
/** Explicit FAKE effect seam for this fixed source branch; not a JSON/CLI selector or an exported proof factory. */
export function __runPrivacyBrowserUserSession(javaHome,dependencies){
  const d=sessionData(dependencies,Object.keys(nativeSessionSource)),l=sessionFailureLedger(fakeSessionFailureObservations),returned=sessionFailureBoundary(l,()=>fakeSessionSource(javaHome,d,undefined,l));return registerSessionAttempt(returned,l,fakeSessionAttemptObservations);
}
function fakeSessionSource(javaHome,d,context,failureLedger=context?.failureLedger){const proofs=new WeakMap(); // Per-FAKE-invocation lookup, unreachable from production.
  const prepare=async record=>{await prepareSessionSource(record,fakeSessionArgumentOwners);const proof=Object.freeze({});proofs.set(proof,record);record.launchProof=proof;return proof;};
  return sessionSourceBranch(javaHome,{...d,usePrepared:scope=>d.usePrepared(Object.freeze({...scope,lookup:options=>sessionLaunchBinding(options,proofs),childSource:options=>sessionChildSource(options,proofs),
    closedBinding:(...extra)=>{sessionNeed(extra.length===0);return sessionClosedBinding({controller:scope.controller,launchProof:scope.launchProof,jvmCapability:scope.jvmCapability,run:scope.run,operation:scope.operation,deadlineEpoch:scope.deadlineEpoch},proofs);},
    launchJvm:(create,install,...extra)=>{sessionNeed(extra.length===0);return sessionLaunchJvm(proofs.get(scope.launchProof),create,install);},
    observeJvm:(create,...extra)=>{sessionNeed(extra.length===0);return createSessionJvmObserver(proofs.get(scope.launchProof),create);},
    finalizeRoot:(dependencies,...extra)=>{sessionNeed(extra.length===0);return prepareSessionFinalization(proofs.get(scope.launchProof),sessionData(dependencies,Object.keys(nativeSessionPublicationOperations)));},
    observeResult:(result,...extra)=>{sessionNeed(extra.length===0&&context?.observationRegistry);return sessionResultObservation(result,context.observationRegistry);},
    runRoot:(dependencies,privateDeps,...extra)=>{sessionNeed(extra.length===0);const d=sessionData(dependencies,['loadChild','createJvm','publication']);sessionNeed(typeof d.loadChild==='function'&&!types.isProxy(d.loadChild)&&typeof d.createJvm==='function'&&!types.isProxy(d.createJvm));
      const publication=sessionData(d.publication,Object.keys(nativeSessionPublicationOperations));return runPreparedSessionCallsite(proofs.get(scope.launchProof),{loadChild:d.loadChild,observe:r=>createSessionJvmObserver(r,d.createJvm),finalize:r=>prepareSessionFinalization(r,publication)},privateDeps);},
     setupParent:(options,privateDeps,...extra)=>{sessionNeed(extra.length===0);return sessionSetupParent(proofs.get(scope.launchProof),options,privateDeps);}}))},prepare,fakeSessionRetainedSources,context,failureLedger,!!context&&contactContexts.has(context));
}
async function sessionSourceBranch(javaHome,dependencies,prepare,retainedSources,context,failureLedger=context?.failureLedger,contact=false){
  sessionNeed(typeof javaHome==='string'&&path.isAbsolute(javaHome)&&Object.values(dependencies).every(f=>typeof f==='function'&&!types.isProxy(f)));
  await dependencies.validate(javaHome); // Context/input verification before the Root budget and directory/FD/argfile creators.
  const budget=contact?privacyContactBudgetMs:sessionSelection.deadlineMs;
  const epoch=dependencies.epoch(),now=dependencies.now();sessionNeed(Number.isSafeInteger(epoch)&&epoch>0&&epoch<=Number.MAX_SAFE_INTEGER-budget&&Number.isFinite(now));
  const run=context?context.run:new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID(),r={dependencies,javaHome,run,operation:context?context.operation:randomUUID(),startedAt:epoch,deadlineEpoch:epoch+budget,monotonicEnd:now+budget,lastNow:now,
    directory:path.join(root,'reports','privacy-browser',run),invalid:false,closing:false,preparePending:false,argumentPending:false,failureLedger};
  if(contact)contactRecords.add(r);
  if(failureLedger)failureLedger.record=r;
  if(context){sessionNeed(!context.record&&!context.invalid&&!context.closing&&javaHome===context.javaHome);r.context=context;r.env=context.env;context.record=context.sourceRecordOriginal=r;}
  sessionAttemptRoot(r);
  let value;retainedSources.add(r);try{
    sessionNeed(process.version==='v24.14.1');sessionPhase(r,'DIRECTORY');await dependencies.directory(r.directory);sessionPhase(r,'DIRECTORY','RETURNED',true);sessionNeed(dependencies.admit()===true);
    sessionPhase(r,'CONTROLLER');r.controller=dependencies.controller({runId:run,guard:owned,checkoutRoot:root});sessionPhase(r,'CONTROLLER','RETURNED',true);sessionNeed(r.controller&&!types.isProxy(r.controller)&&r.controller instanceof DirectResources&&r.controller.runId===run);
    r.initialCapabilities=new Set(DirectResources.prototype.capabilities.call(r.controller));sessionNeed(r.initialCapabilities.size===0); // Fresh source owner, not an adopted PF04/controller scope.
    r.controllerRefs={guard:r.controller.guard,openFile:r.controller.openFile,paused:r.controller.paused,checkoutRoot:r.controller.checkoutRoot};sessionAttemptRoot(r);sessionCurrent(r);
    const launchProof=await prepare(r);sessionPrepared(r);
    value=await dependencies.usePrepared(Object.freeze({controller:r.controller,jvmCapability:r.jvmCapability,launchProof,run:r.run,operation:r.operation,deadlineEpoch:r.deadlineEpoch,directory:r.directory}));
    if(r.finalization)sessionNeed(value===r.finalization.cap);else if(r.transport)r.transport.current();else sessionPrepared(r);
  }catch{sessionPhaseFailed(r);r.invalid=true;throw sessionFailure();}
  finally{
    r.closing=true;let uncertain=r.preparePending||r.argumentPending;
    const tasks=[];if(r.argumentFile&&!r.argumentBorrowed){if(r.argumentClose)tasks.push(sessionCloseArguments(r));else uncertain=true;}
    if(r.controller)try{for(const capability of DirectResources.prototype.capabilities.call(r.controller))if(!r.initialCapabilities?.has(capability)){
      if(capability===r.nodeCapability&&r.transport?.retained&&!r.transport.disposed){uncertain=true;continue;} // Child owns this lifetime; Root cannot close through pending readers/UNKNOWN.
      if(capability===r.jvmCapability&&r.jvmObserver)tasks.push((async()=>{await r.jvmObserver.barrier;await sessionResourceMethods.dispose.call(r.controller,capability);})());
      else tasks.push(DirectResources.prototype.dispose.call(r.controller,capability));}}catch{uncertain=true;}
    const closed=await Promise.allSettled(tasks);uncertain||=closed.some(s=>s.status==='rejected');
    if(uncertain)await new Promise(()=>{}); // Retain original prefix/FD/argfile and its UNKNOWN, not an acceptance or fabricated closure.
    retainedSources.delete(r);if(failureLedger){failureLedger.sourceCloseSettled=true;if(failureLedger.attempt)failureLedger.attempt.sourceCloseSettled=true;}
  }
  return value;
}
import { root, backend, frontend, cache, owned, environment, command, wrapper, mavenArgs, sourceSnapshot, treeDigest, safeLine, javaPreflight, nodePreflight, shaFile, OriginalOutputCapture } from './qa-runtime.mjs';

// Physical context only; no caller/selector activates it. SUT compilation is sealed between original source snapshots.
const sessionCpFile=path.join(backend,'target','qa-classpath.txt'),sessionManifest=path.join(backend,'src','test','resources','business-selectors.json');
const sessionTrees=Object.freeze(['src/main','src/test','target/classes','target/test-classes'].map(v=>path.join(backend,...v.split('/'))));
const sessionAnchors=Object.freeze(['scripts/qa-business-runtime.mjs','scripts/qa-privacy-browser-session-child.mjs','scripts/qa-privacy-browser-session-entry.mjs',
  'scripts/qa-privacy-session-contract.mjs','backend/src/test/java/com/Guimero/GestionTotal/BusinessFixtureMain.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacySessionBrowserFixtureIT.java',
  'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java','backend/src/test/java/com/Guimero/GestionTotal/BusinessAdmissionMain.java']);
const contactAnchors=Object.freeze(['scripts/qa-privacy-browser-contact-child.mjs','scripts/qa-privacy-browser-contact-entry.mjs','scripts/qa-privacy-browser-contact-setup.mjs','scripts/qa-privacy-browser-contact-owner.mjs','scripts/qa-privacy-browser-contact-broker.mjs','scripts/qa-privacy-browser-contact-contract.mjs','scripts/qa-privacy-browser-contact.mjs','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactBrowserFixtureIT.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactBootstrap.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactBridge.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactExchange.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactOracle.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactErrorOracle.java']);
const sessionHash=bytes=>createHash('sha256').update(bytes).digest('hex'),sessionHex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sessionFileIO=Object.freeze({realpath,lstat,open});
async function sessionPhysicalFile(file,c,io=sessionFileIO){const reader={file,attempted:false,fd:null,closed:false};c.readers.push(reader);sessionAttemptReader(c,reader);let bytes;
  try{c.active();const physical=await io.realpath(file);c.active();sessionNeed(samePhysicalPath(file,physical));const before=await io.lstat(file,{bigint:true});c.active();sessionNeed(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1n);
    reader.attempted=true;sessionAttemptReader(c,reader);reader.fd=await io.open(file,'r');sessionAttemptReader(c,reader);const identity=await reader.fd.stat({bigint:true});c.active();sessionNeed(identity.isFile()&&identity.nlink===1n&&identity.dev===before.dev&&identity.ino===before.ino&&identity.size===before.size&&identity.mtimeNs===before.mtimeNs&&identity.ctimeNs===before.ctimeNs);
    sessionNeed(identity.size>0n&&identity.size<=BigInt(Number.MAX_SAFE_INTEGER));if(file===sessionCpFile)sessionNeed(identity.size<=8388608n);
    const h=createHash('sha256'),buffer=Buffer.alloc(65536),chunks=[];let offset=0;
    for(;;){const length=Math.min(buffer.length,Math.max(1,Number(identity.size)-offset)),result=await reader.fd.read(buffer,0,length,offset);c.active();sessionNeed(Number.isInteger(result.bytesRead)&&result.bytesRead>=0&&result.bytesRead<=length);
      if(!result.bytesRead)break;offset+=result.bytesRead;sessionNeed(BigInt(offset)<=identity.size);h.update(buffer.subarray(0,result.bytesRead));if(file===sessionCpFile)chunks.push(Buffer.from(buffer.subarray(0,result.bytesRead)));}
    const final=await reader.fd.stat({bigint:true});c.active();const after=await io.lstat(file,{bigint:true});c.active();
    sessionNeed([final,after].every(s=>s.isFile()&&s.nlink===1n&&s.dev===identity.dev&&s.ino===identity.ino&&s.size===identity.size&&s.mtimeNs===before.mtimeNs&&s.ctimeNs===before.ctimeNs)&&!after.isSymbolicLink()&&BigInt(offset)===identity.size);
    bytes=file===sessionCpFile?Buffer.concat(chunks):null;return {file,realpath:physical,dev:String(identity.dev),ino:String(identity.ino),size:String(identity.size),mtime:String(after.mtimeNs),ctime:String(after.ctimeNs),sha256:h.digest('hex'),bytes};
  }finally{if(reader.fd){reader.closeOriginal=reader.fd.close();sessionAttemptReader(c,reader);await reader.closeOriginal;reader.closed=true;sessionAttemptReader(c,reader);}}
}
async function sessionDefaultDocker(c){c.active();const env={...c.env};for(const k of Object.keys(env))if(/^(DOCKER|TESTCONTAINERS)_/.test(k))delete env[k];
  const endpoint=docker(['context','inspect','--format','{{.Endpoints.docker.Host}}'],env);c.active();const selected=await validateDockerSelection(endpoint,{hostAlias:'127.0.0.1'});c.active();
  env.DOCKER_HOST=selected.endpoint;env.CRM_QA_DOCKER_ROUTE_HOST=env.TESTCONTAINERS_HOST_OVERRIDE=selected.routeHost;env.TESTCONTAINERS_RYUK_DISABLED='false';
  const daemonId=docker(['info','--format','{{.ID}}'],env);c.active();const image=docker(['image','inspect','mysql:8.0.36','--format','{{.Id}}'],env);c.active();
  const minimumApi=docker(['version','--format','{{.Server.MinAPIVersion}}'],env);c.active();return {endpoint:selected.endpoint,kind:selected.kind,routeHost:selected.routeHost,daemonId,image,minimumApi};}
const nativeSessionContextOperations=Object.freeze({active:requireProcessEffectsActive,environment,
  tools:async c=>{const p={env:c.env};c.active();await javaPreflight(c.javaHome,p);c.active();const node=await nodePreflight(p);c.active();
    c.launcherOriginal=probeJavaLauncher(c.java,c.env);c.active();return {javaVersion:p.versions.java,javacVersion:p.versions.javac.replace(/^javac /,''),nodeVersion:node.node,npmVersion:node.npm,executable:c.java,encoding:c.launcherOriginal.encoding};},
  sdk:async c=>{c.active();c.receiptOriginal=await readPrivacyBrowserControlReceipt();c.active();c.installOriginal=await browserReceipt(frontend,cache,c.receiptOriginal.receipt);c.active();
    await readPrivacyBrowserControlReceipt(c.receiptOriginal.receiptSha256);c.active();sessionNeed(c.installOriginal.executable===c.receiptOriginal.executable);
    return {receiptSha256:c.receiptOriginal.receiptSha256,installationSha256:c.installOriginal.actual.installationSha256,lockSha256:c.installOriginal.actual.lockSha256,
      executable:c.installOriginal.executable,executableSha256:c.receiptOriginal.receipt.browser.executableSha256,playwright:c.installOriginal.actual.installed.playwright,chromium:c.installOriginal.actual.chromium};},
  docker:sessionDefaultDocker,
  source:async c=>{const source=await sourceSnapshot();c.active();const trees=[];for(const directory of sessionTrees.slice(0,2)){const tree=await treeDigest(directory);c.active();trees.push({directory,...tree});}return {source,trees};},
  compile:compileSessionSources,
  inputs:async c=>{const cp=await sessionPhysicalFile(sessionCpFile,c),classpath=new TextDecoder('utf-8',{fatal:true}).decode(cp.bytes).trim().split(path.delimiter);cp.bytes=null;
    sessionNeed(classpath.length===151&&new Set(classpath).size===151&&classpath.every(v=>path.isAbsolute(v)&&!/[\\/]spring-dotenv[\\/]/.test(v)));const files=[];
    for(const file of [c.java,c.javac,process.execPath,c.sdk.executable,sessionCpFile,sessionManifest,...classpath]){const row=await sessionPhysicalFile(file,c);delete row.bytes;files.push(row);c.active();}
    sessionNeed(files[4].sha256===cp.sha256);const trees=[];for(const directory of sessionTrees){const tree=await treeDigest(directory);c.active();trees.push({directory,...tree});}
    const source=await sourceSnapshot();c.active();return {classpath,files,trees,source};},
  directory:async c=>{await owned(c.directory);c.active();await mkdir(c.directory,{recursive:true});c.active();},
   reserve:async c=>{c.reservationFile=await owned(path.join(root,'reports','qa-reservation.lock'));c.active();c.owner=new ReservationOwner();sessionAttemptContext(c);c.reserveAttempted=true;await c.owner.acquire(open,c.reservationFile);c.reserved=true;c.active();return c.owner;},
  admission:runBusinessAdmission,
  close:closeOwnedSessionContext,
});
const nativeSessionContextCloseOperations=Object.freeze({release:releaseReservation,absent:async file=>{try{await lstat(await owned(file));return false;}catch(error){if(error.code==='ENOENT')return true;throw error;}}});
function sessionContextClosedInputs(c){const admission=c.operations.find(op=>op.key==='admission');return c.operations.every(op=>op.returned)&&c.readers.every(reader=>!reader.attempted||reader.fd&&reader.closed)&&(!admission||sessionAdmissionClosed(admission.value));}
function sessionPreJvmRollbackClosed(c){const r=c.record,m=sessionResourceMethods,a=c.reservationOwnershipOriginal;sessionNeed(r===c.sourceRecordOriginal&&r.context===c&&r.env===c.env&&r.invalid&&r.closing&&c.failureLedger?.failed&&c.failureLedger.record===r&&c.failureLedger.sourceCloseSettled&&c.sourceWork===c.sourceWorkOriginal&&c.sourceWorkJoined&&!c.finalization);
  sessionNeed(!r.jvmAttempted&&!r.jvmCreatorAttempted&&!r.jvmChild&&!r.jvmObserver&&!r.jvmLaunch&&sessionContextClosedInputs(c)&&r.argumentClosed&&types.isPromise(r.argumentClosing)&&!r.argumentBorrowed&&r.argumentFile&&sessionMethod(r.argumentFile,'close')===r.argumentClose);
  sessionNeed(a&&a.owner===c.owner&&c.owner===c.reservationOriginal&&Object.getPrototypeOf(c.owner)===ReservationOwner.prototype&&c.owner.handle===a.handle&&c.owner.identity===a.identity&&c.owner.identity.dev===a.dev&&c.owner.identity.ino===a.ino&&c.reservationFile===a.file&&sessionInheritedMethod(a.handle,'close')===a.handleClose);
  sessionNeed(Object.keys(sessionReservationMethods).every(k=>ReservationOwner.prototype[k]===sessionReservationMethods[k]&&!Object.hasOwn(c.owner,k))&&Object.keys(m).every(k=>DirectResources.prototype[k]===m[k])&&DirectResources.prototype.acknowledge===sessionRollbackAcknowledge&&sessionInheritedMethod(r.controller,'acknowledge')===sessionRollbackAcknowledge&&r.controller.runId===r.run&&Object.entries(r.controllerRefs).every(([k,v])=>Object.getOwnPropertyDescriptor(r.controller,k)?.value===v)&&r.initialCapabilities.size===0);
  const caps=m.capabilities.call(r.controller);sessionNeed(caps.length===2&&caps.includes(r.nodeCapability)&&caps.includes(r.jvmCapability)&&r.nodeCapability!==r.jvmCapability);const rows=m.summary.call(r.controller).resources;
  for(const [cap,id]of [[r.nodeCapability,r.nodeResource],[r.jvmCapability,r.jvmResource]]){sessionNeed(m.owns.call(r.controller,cap));const b=m.binding.call(r.controller,cap),row=rows.find(v=>v.resourceId===id);sessionNeed(b.CRM_QA_CONTROL_RESOURCE===id&&row&&row.controlHash===b.CRM_QA_CONTROL_HASH&&row.disposed&&!row.failed);if(cap===r.jvmCapability)sessionNeed(row.phase==='PREPARED'&&row.pid===null&&row.bindings===0&&row.closures===0&&!row.exited&&!row.streamClosed);}
  if(r.nodeOwnerFactoryAttempted){sessionNeed(r.nodeOwner&&r.nodeOwner===r.nodeOwnerOriginal&&r.nodeDoneSettled&&types.isPromise(r.nodeDoneOriginal)&&r.nodeOutcome===r.nodeOutcomeOriginal&&Object.getOwnPropertyDescriptor(r.nodeOwner,'done')?.value===r.nodeDoneOriginal&&r.nodeDisposeSettled&&types.isPromise(r.nodeDisposeOriginal)&&sessionMethod(r.nodeOwner,'dispose')===r.nodeDisposeMethod&&r.nodeDisposeMethod===r.nodeDisposeExpected&&sessionMethod(r.nodeOwner,'summary')===r.nodeSummaryOriginalMethod&&sessionMethod(r.nodeOwner,'rollbackObservation')===r.nodeRollbackObservationMethod);
    const state=Reflect.apply(r.nodeSummaryOriginalMethod,r.nodeOwner,[]);sessionNeed(state.disposed===true&&state.creationUnknown===false);if(r.nodeCreatorAttempted)sessionNeed(['exited','closed','stdoutEof','stderrEof','stdoutClosed','stderrClosed','disconnectObserved','boundObserved','fdClosedObserved'].every(k=>state[k]===true)&&Array.isArray(state.observers)&&state.observers.length===2&&state.observers.every(v=>v.invoked&&v.returned&&v.closeStarted&&v.closed&&!v.closeFailed));
    const proof=Reflect.apply(r.nodeRollbackObservationMethod,r.nodeOwner,[r.nodeOutcome]);sessionNeed(proof?.scope===(contactRoot(r)?'CONTACT_PRE_JVM_CHILD_CLOSURE_ONLY':'SESSION_PRE_JVM_CHILD_CLOSURE_ONLY')&&proof.closed===true&&proof.bootstrapReaderJoined===true&&proof.receiversClosed===true&&proof.nodeCreated===(r.nodeCreatorAttempted===true));
  }else sessionNeed(!r.nodeOwner&&!r.nodeCreatorAttempted&&!r.transport?.retained&&!r.transport?.child);
  const node=rows.find(v=>v.resourceId===r.nodeResource);if(r.nodeCreatorAttempted){sessionNeed(r.transport?.child&&Object.getOwnPropertyDescriptor(r.transport.child,'pid')?.value===r.transport.nodePid&&node.pid===r.transport.nodePid&&node.verified&&node.phase==='CLOSED'&&node.bindings===1&&node.closures===1&&node.exited&&node.streamClosed&&r.transport.disposed);}else sessionNeed(!r.transport?.child&&node.phase==='PREPARED'&&node.pid===null&&node.bindings===0&&node.closures===0&&!node.exited&&!node.streamClosed);
  return true;
}
function closeOwnedSessionContext(c,ops=nativeSessionContextCloseOperations){return c.ownedContextCloseWork??=(async()=>{if(!c.owner)return;
  // Known FD closure starts before waiting an UNKNOWN sibling/source. Release requires the SAME settled source afterwards.
  if(c.record){const a=c.reservationOwnershipOriginal;if(!a||c.owner!==a.owner||c.owner.handle!==a.handle||c.owner.identity!==a.identity||c.owner.identity.dev!==a.dev||c.owner.identity.ino!==a.ino||sessionInheritedMethod(a.handle,'close')!==a.handleClose||Object.getPrototypeOf(c.owner)!==ReservationOwner.prototype||Object.keys(sessionReservationMethods).some(k=>ReservationOwner.prototype[k]!==sessionReservationMethods[k]||Object.hasOwn(c.owner,k))){c.uncertain=true;await new Promise(()=>{});}}
  c.ownedFdCloseOriginal=sessionReservationMethods.close.call(c.owner);await c.ownedFdCloseOriginal;
  if(c.record){if(c.finalization||c.record.jvmAttempted||c.record.jvmCreatorAttempted||c.record.jvmChild||c.record.jvmObserver)return;if(!c.record.invalid)return;
    if(c.sourceWork){await Promise.prototype.then.call(c.sourceWork,()=>{},()=>{});c.sourceWorkJoined=true;}try{sessionPreJvmRollbackClosed(c);}catch{c.uncertain=true;await new Promise(()=>{});}
  }else if(!(c.reservationOriginal===c.owner&&sessionContextClosedInputs(c)))return;
  c.rollbackReservationReleaseOriginal=sessionReservationMethods.release.call(c.owner,true,(handle,identity)=>{c.rollbackRemovalOriginal=ops.release(handle,c.reservationFile,identity);return c.rollbackRemovalOriginal;});await c.rollbackReservationReleaseOriginal;
  c.rollbackAbsenceOriginal=ops.absent(c.reservationFile);sessionNeed(await c.rollbackAbsenceOriginal===true);const state=sessionReservationMethods.snapshot.call(c.owner);sessionNeed(state.fdClosed&&state.removalVerified);c.rollbackReleaseSnapshot=Object.freeze(state);
})();}
function sessionRows(value,keys){sessionNeed(Array.isArray(value)&&!types.isProxy(value)&&Object.getPrototypeOf(value)===Array.prototype&&value.length>0&&value.length<=20000&&Reflect.ownKeys(value).length===value.length+1);
  return Object.freeze(Array.from({length:value.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(value,String(i));sessionNeed(d&&'value'in d);const row=sessionData(d.value,keys);sessionNeed(Object.values(row).every(v=>typeof v==='string'));return Object.freeze(row);}));}
function sessionContextPart(key,value,c){let s;
  if(key==='tools'){s=sessionData(value,['javaVersion','javacVersion','nodeVersion','npmVersion','executable','encoding']);sessionNeed(Object.values(s).every(v=>typeof v==='string')&&/^21\./.test(s.javaVersion)&&/^21\./.test(s.javacVersion)&&s.nodeVersion==='24.14.1'&&s.npmVersion==='11.11.0'&&s.executable===c.java&&['UTF-8','windows-1252'].includes(s.encoding));}
  if(key==='sdk'){s=sessionData(value,['receiptSha256','installationSha256','lockSha256','executable','executableSha256','playwright','chromium']);sessionNeed(['receiptSha256','installationSha256','lockSha256','executableSha256'].every(k=>sessionHex(s[k]))&&typeof s.executable==='string'&&path.isAbsolute(s.executable)&&typeof s.playwright==='string'&&typeof s.chromium==='string');}
  if(key==='docker'){s=sessionData(value,['endpoint','kind','routeHost','daemonId','image','minimumApi']);sessionNeed(Object.values(s).every(v=>typeof v==='string')&&['npipe','unix','tcp'].includes(s.kind)&&s.routeHost==='127.0.0.1'&&s.daemonId.length>0
    &&s.image==='sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964'&&/^1\.\d+$/.test(s.minimumApi));}
  if(key==='inputs'){s=sessionData(value,['classpath','files','trees','source']);sessionNeed(Array.isArray(s.classpath)&&!types.isProxy(s.classpath)&&s.classpath.length===151&&Reflect.ownKeys(s.classpath).length===152);
    s.classpath=Object.freeze(Array.from({length:151},(_,i)=>{const d=Object.getOwnPropertyDescriptor(s.classpath,String(i));sessionNeed(d&&'value'in d&&typeof d.value==='string'&&path.isAbsolute(d.value)&&!/[\\/]spring-dotenv[\\/]/.test(d.value));return d.value;}));sessionNeed(new Set(s.classpath).size===151);
    s.files=sessionRows(s.files,['file','realpath','dev','ino','size','mtime','ctime','sha256']);const expected=[c.java,c.javac,process.execPath,c.sdk.executable,sessionCpFile,sessionManifest,...s.classpath];sessionNeed(s.files.length===expected.length&&s.files.every((r,i)=>r.file===expected[i]&&samePhysicalPath(r.file,r.realpath)&&sessionHex(r.sha256)&&/^\d+$/.test(r.size)));
    sessionNeed(Array.isArray(s.trees)&&!types.isProxy(s.trees)&&s.trees.length===4);s.trees=Object.freeze(Array.from({length:4},(_,i)=>{const d=Object.getOwnPropertyDescriptor(s.trees,String(i));sessionNeed(d&&'value'in d);const tree=sessionData(d.value,['directory','sha256','files']);
      sessionNeed(tree.directory===sessionTrees[i]&&sessionHex(tree.sha256));tree.files=sessionRows(tree.files,['file','sha256']);sessionNeed(tree.files.every(r=>sessionHex(r.sha256))&&sessionHash(JSON.stringify(tree.files))===tree.sha256);return Object.freeze(tree);}));
    s.source=sessionData(s.source,['head','dirty','inventory','sha256','files']);s.source.files=sessionRows(s.source.files,['file','sha256']);sessionNeed(sessionHex(s.source.sha256)&&typeof s.source.head==='string'&&typeof s.source.dirty==='boolean'
      &&s.source.inventory==='public-git-files-including-uncommitted'&&s.source.files.every(r=>sessionHex(r.sha256))&&sessionHash(JSON.stringify(s.source.files))===s.source.sha256&&sessionAnchors.every(file=>s.source.files.some(r=>r.file===file))&&(!(contactContexts.has(c)||contactRoot(c.record))||contactAnchors.every(file=>s.source.files.some(r=>r.file===file))));Object.freeze(s.source);
  }sessionNeed(s);return Object.freeze(s);
}
function sessionSourceBefore(value){const s=sessionData(value,['source','trees']);s.source=sessionData(s.source,['head','dirty','inventory','sha256','files']);s.source.files=sessionRows(s.source.files,['file','sha256']);
  sessionNeed(sessionHex(s.source.sha256)&&s.source.inventory==='public-git-files-including-uncommitted'&&typeof s.source.head==='string'&&typeof s.source.dirty==='boolean'&&s.source.files.every(r=>sessionHex(r.sha256))&&sessionHash(JSON.stringify(s.source.files))===s.source.sha256&&sessionAnchors.every(file=>s.source.files.some(r=>r.file===file)));
  sessionNeed(Array.isArray(s.trees)&&!types.isProxy(s.trees)&&s.trees.length===2);s.trees=Object.freeze(Array.from({length:2},(_,i)=>{const d=Object.getOwnPropertyDescriptor(s.trees,String(i));sessionNeed(d&&'value'in d);const tree=sessionData(d.value,['directory','sha256','files']);tree.files=sessionRows(tree.files,['file','sha256']);sessionNeed(tree.directory===sessionTrees[i]&&tree.files.every(r=>sessionHex(r.sha256))&&sessionHash(JSON.stringify(tree.files))===tree.sha256);return Object.freeze(tree);}));Object.freeze(s.source);return Object.freeze(s);
}
const contactDockerFailures=new WeakMap(),contactDockerViews=new WeakMap(),dockerDiagnosticFields=Object.freeze(['endpoint','kind','routeHost','daemonId','image','minimumApi']);
function dockerOwn(object,key){sessionNeed(object&&!types.isProxy(object));const d=Object.getOwnPropertyDescriptor(object,key);sessionNeed(!d||'value'in d);return d?.value;}
function dockerSignature(value){
  if(value===null||typeof value!=='object'){sessionNeed(typeof value!=='function');return Object.freeze({value,prototype:null,entries:null});}
  sessionNeed(!types.isProxy(value));const prototype=Object.getPrototypeOf(value);sessionNeed([Object.prototype,null].includes(prototype));const keys=Reflect.ownKeys(value);sessionNeed(keys.length<=64);
  const entries=keys.map(key=>{const d=Object.getOwnPropertyDescriptor(value,key);sessionNeed(d&&'value'in d&&!types.isProxy(d.value));return Object.freeze({key,value:d.value,writable:d.writable,enumerable:d.enumerable,configurable:d.configurable});});return Object.freeze({value,prototype,entries:Object.freeze(entries)});
}
function dockerSignatureCurrent(signature){const value=signature.value;if(signature.entries===null)return;sessionNeed(value&&!types.isProxy(value)&&Object.getPrototypeOf(value)===signature.prototype);const keys=Reflect.ownKeys(value);sessionNeed(keys.length===signature.entries.length&&keys.every((k,i)=>k===signature.entries[i].key));for(const e of signature.entries){const d=Object.getOwnPropertyDescriptor(value,e.key);sessionNeed(d&&'value'in d&&Object.is(d.value,e.value)&&d.writable===e.writable&&d.enumerable===e.enumerable&&d.configurable===e.configurable);}}
function retainContactDockerFailure(c,op,stage){
  const original=contactDockerViews.get(c)??c;let ledger;try{ledger=dockerOwn(original,'failureLedger');if(!contactLedgers.has(ledger)||contactDockerFailures.has(original))return;sessionNeed(dockerOwn(c,'failureLedger')===ledger&&dockerOwn(ledger,'context')===original&&dockerOwn(op,'key')==='docker'&&dockerOwn(op,'returned')===true&&['POST_RETURN_ADMISSION','SHAPE','COMPARISON'].includes(stage));
    const value=dockerOwn(op,'value'),baseline=dockerOwn(original,'docker'),rawSignature=dockerSignature(value),baselineSignature=dockerSignature(baseline),opSignature=dockerSignature(op),context=Object.freeze({invalid:dockerOwn(c,'invalid'),closing:dockerOwn(c,'closing')});sessionNeed(Object.values(context).every(v=>typeof v==='boolean'));
    const matches=rawSignature.entries&&baselineSignature.entries?Object.freeze(Object.fromEntries(dockerDiagnosticFields.map(key=>{const a=baselineSignature.entries.find(e=>e.key===key),b=rawSignature.entries.find(e=>e.key===key);return [key,a&&typeof a.value==='string'&&b?Object.is(a.value,b.value):null];}))):null;
    const refs=Object.freeze(Object.fromEntries(['failureLedger','operations','operationsSource','env','docker','record','sourceRecordOriginal'].map(k=>[k,dockerOwn(original,k)]))),method=dockerOwn(refs.operationsSource,'docker');for(const [k,v]of Object.entries(refs))sessionNeed(dockerOwn(c,k)===v);
    contactDockerFailures.set(original,Object.freeze({context:original,execution:c,ledger,op,refs,method,opSignature,rawSignature,baselineSignature,projection:Object.freeze({stage,valueReturned:true,context,matches}),unsafe:false}));
  }catch{try{contactDockerFailures.set(original,Object.freeze({context:original,ledger,unsafe:true}));}catch{}} // Diagnostic failure never replaces the original guard rejection.
}
function contactDockerDiagnostic(c,ledger){const f=contactDockerFailures.get(c);if(!f)return null;sessionNeed(!f.unsafe&&f.context===c&&f.ledger===ledger&&contactLedgers.has(ledger)&&(f.execution===c||contactDockerViews.get(f.execution)===c));for(const [k,v]of Object.entries(f.refs)){sessionNeed(dockerOwn(c,k)===v);sessionNeed(dockerOwn(f.execution,k)===v);}sessionNeed(dockerOwn(ledger,'context')===c&&dockerOwn(f.refs.operationsSource,'docker')===f.method&&f.refs.operations.includes(f.op));dockerSignatureCurrent(f.opSignature);dockerSignatureCurrent(f.rawSignature);dockerSignatureCurrent(f.baselineSignature);sessionNeed(dockerOwn(f.op,'value')===f.rawSignature.value);return Object.freeze({...f.projection,context:Object.freeze({...f.projection.context}),matches:f.projection.matches===null?null:Object.freeze({...f.projection.matches})});}
async function sessionContextStep(c,key,fn,retained){sessionPhase(c,sessionContextPhases[key]??'UNKNOWN');let op,postReturnAdmission=false;try{c.active();op={key,work:null,callReturned:false,returned:false,value:null};if(retained)retained.op=op;c.operations.push(op);if(c.failureLedger)c.failureLedger.currentOperation=op;sessionAttemptOp(c,op);
  try{op.work=fn();}catch(original){if(['tools','sdk','docker','inputs'].includes(key))retainSourceRejection(c,'ContextValidation','operation',{op,key});throw original;}
  op.callReturned=true;sessionAttemptOp(c,op);try{op.value=await op.work;}catch(original){if(['tools','sdk','docker','inputs'].includes(key))retainSourceRejection(c,'ContextValidation','operation',{op,key});throw original;}
  op.returned=true;sessionAttemptOp(c,op);sessionPhase(c,sessionContextPhases[key]??'UNKNOWN','RETURNED',true);postReturnAdmission=true;sourceActiveSites.set(c,{op,key:['tools','sdk','docker','inputs'].includes(key)?key:null});try{c.active();}finally{sourceActiveSites.delete(c);}postReturnAdmission=false;return op.value;}catch{if(key==='docker'&&postReturnAdmission)retainContactDockerFailure(c,op,'POST_RETURN_ADMISSION');if(postReturnAdmission&&['tools','sdk','docker','inputs'].includes(key))retainSourceRejection(c,'ContextValidation','post-return',{op,key});sessionPhaseFailed(c);throw sessionFailure();}}
function validatedSessionContextPart(key,value,c,retained,dockerFailure=false){try{return sessionContextPart(key,value,c);}catch(original){if(retained?.op){if(dockerFailure&&key==='docker')retainContactDockerFailure(c,retained.op,'SHAPE');retainSourceRejection(c,'ContextValidation','schema',{op:retained.op,key});}throw original;}}
function comparedSessionContextPart(key,value,c,retained,baseline=c){const current=validatedSessionContextPart(key,value,c,retained,true);
    let actualJson,baselineJson;try{actualJson=JSON.stringify(current);baselineJson=JSON.stringify(baseline[key]);sessionNeed(actualJson===baselineJson);}catch(original){if(retained?.op){if(key==='docker')retainContactDockerFailure(c,retained.op,'COMPARISON');let matches=null;
      if(key==='inputs'&&typeof actualJson==='string'&&typeof baselineJson==='string')try{const a=JSON.parse(actualJson),b=JSON.parse(baselineJson);matches=Object.fromEntries(['classpath','files','trees','source'].map(k=>[k,JSON.stringify(a[k])===JSON.stringify(b[k])]));}catch{}
      retainSourceRejection(c,'ContextValidation','comparison',{op:retained.op,key,matches});}throw original;}
    return current;
}
async function checkSessionSourceContext(c){try{c.active();for(const key of ['tools','sdk','docker','inputs']){const retained=contactLedgers.has(c.failureLedger)?{}:null,value=await sessionContextStep(c,key,()=>c.operationsSource[key](c),retained);comparedSessionContextPart(key,value,c,retained);}c.active();return true;}catch{sessionPhaseFailed(c);c.invalid=true;throw sessionFailure();}}
function sessionAdmissionClosed(value){try{const a=sessionData(value,['schema','scope','passed','cancelled','tests','results']);sessionNeed(Array.isArray(a.results)&&!types.isProxy(a.results));
  return a.results.length>0&&a.results.every(value=>{sessionNeed(value&&!types.isProxy(value));const closed=Object.getOwnPropertyDescriptor(value,'rootClosed'),d=Object.getOwnPropertyDescriptor(value,'direct');sessionNeed(closed&&'value'in closed&&d&&'value'in d&&!types.isProxy(d.value));
    const resources=Object.getOwnPropertyDescriptor(d.value,'resources');sessionNeed(resources&&'value'in resources&&Array.isArray(resources.value)&&!types.isProxy(resources.value)&&resources.value.length>0);
    return closed.value===true&&resources.value.every(v=>{sessionNeed(v&&!types.isProxy(v));const row=sessionData(v,Reflect.ownKeys(v));return row.exited===true&&row.streamClosed===true&&row.disposed===true&&row.failed===false;});});
}catch{return false;}}
async function closeSessionSourceContext(c){const work=c.closingWork??=(async()=>{c.closing=true;sessionAttemptContext(c);try{c.closeOriginal=c.operationsSource.close(c);sessionAttemptContext(c);await c.closeOriginal;}catch{c.uncertain=true;}
  const admission=c.operations.find(op=>op.key==='admission');if(admission?.returned&&!sessionAdmissionClosed(admission.value))c.uncertain=true;
  if(c.sourceWork){await c.sourceWork.then(()=>{},()=>{});if(c.failureLedger?.attempt)c.failureLedger.attempt.sourceWorkJoined=true;}
  if(c.readers.some(r=>r.attempted&&(!r.fd||!r.closed))||c.operations.some(op=>!op.returned&&['reserve','admission','directory','sdk','source','inputs-before','compile','inputs'].includes(op.key)))c.uncertain=true;
  if(c.uncertain)await new Promise(()=>{});if(!c.finalization)c.pending.delete(c);if(c.failureLedger){c.failureLedger.contextCloseSettled=true;if(c.failureLedger.attempt)c.failureLedger.attempt.contextCloseSettled=true;}})();sessionAttemptContext(c);return work;}
async function createSessionSourceContext(javaHome,operationsSource,pending,failureLedger){sessionNeed(typeof javaHome==='string'&&path.isAbsolute(javaHome)&&Object.values(operationsSource).every(v=>typeof v==='function'&&!types.isProxy(v)));
  const run=new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID(),c={javaHome,run,operation:randomUUID(),directory:path.join(root,'reports','privacy-browser',run),java:path.join(javaHome,'bin',process.platform==='win32'?'java.exe':'java'),javac:path.join(javaHome,'bin',process.platform==='win32'?'javac.exe':'javac'),
    operationsSource,pending,readers:[],operations:[],invalid:false,closing:false,uncertain:false,failureLedger};if(failureLedger)failureLedger.context=c;sessionAttemptContext(c);c.active=()=>{try{sessionNeed(!c.invalid&&!c.closing);operationsSource.active();}catch{const site=sourceActiveSites.get(c);retainSourceRejection(c,'ContextValidation',site?'post-return':'context-state',site);c.invalid=true;throw sessionFailure();}};pending.add(c);
  try{sessionPhase(c,'ENVIRONMENT');c.active();const originalEnv=c.environmentOriginal=operationsSource.environment(javaHome,run);sessionPhase(c,'ENVIRONMENT','RETURNED',true);sessionNeed(originalEnv&&!types.isProxy(originalEnv)&&[Object.prototype,null].includes(Object.getPrototypeOf(originalEnv)));c.env={};
    for(const key of Reflect.ownKeys(originalEnv)){sessionNeed(typeof key==='string'&&!['NODE_OPTIONS','JAVA_TOOL_OPTIONS','_JAVA_OPTIONS','JDK_JAVA_OPTIONS'].includes(key));const d=Object.getOwnPropertyDescriptor(originalEnv,key);sessionNeed(d&&'value'in d&&typeof d.value==='string');if(!/^(DOCKER|TESTCONTAINERS)_/.test(key))c.env[key]=d.value;}c.env.CRM_QA_BUSINESS_OPERATION=c.operation;
    for(const key of ['tools','sdk','docker']){const retained=contactLedgers.has(c.failureLedger)?{}:null;c[key]=validatedSessionContextPart(key,await sessionContextStep(c,key,()=>operationsSource[key](c),retained),c,retained);}
    Object.assign(c.env,{DOCKER_HOST:c.docker.endpoint,CRM_QA_DOCKER_ROUTE_HOST:c.docker.routeHost,TESTCONTAINERS_HOST_OVERRIDE:c.docker.routeHost,TESTCONTAINERS_RYUK_DISABLED:'false',CRM_QA_DOCKER_ID:c.docker.daemonId,TEMP:c.directory,TMP:c.directory,TMPDIR:c.directory});Object.freeze(c.env);
    c.sourceBefore=sessionSourceBefore(await sessionContextStep(c,'source',()=>operationsSource.source(c)));
    c.inputsBefore=sessionContextPart('inputs',await sessionContextStep(c,'inputs-before',()=>operationsSource.inputs(c)),c);
    sessionNeed(JSON.stringify(c.sourceBefore.source)===JSON.stringify(c.inputsBefore.source)&&JSON.stringify(c.sourceBefore.trees)===JSON.stringify(c.inputsBefore.trees.slice(0,2)));
    await sessionContextStep(c,'directory',()=>operationsSource.directory(c));c.reservationOriginal=await sessionContextStep(c,'reserve',()=>operationsSource.reserve(c));if(c.owner===c.reservationOriginal&&c.owner instanceof ReservationOwner)c.reservationOwnershipOriginal=Object.freeze({owner:c.owner,handle:c.owner.handle,identity:c.owner.identity,dev:c.owner.identity?.dev,ino:c.owner.identity?.ino,file:c.reservationFile,handleClose:sessionInheritedMethod(c.owner.handle,'close')});
    c.compilationOriginal=await sessionContextStep(c,'compile',()=>operationsSource.compile(c));const compilation=sessionData(c.compilationOriginal,['exitCode','signal','captureComplete']);sessionNeed(compilation.exitCode===0&&compilation.signal===null&&compilation.captureComplete===true);
    const retainedInputs=contactLedgers.has(c.failureLedger)?{}:null;c.inputs=validatedSessionContextPart('inputs',await sessionContextStep(c,'inputs',()=>operationsSource.inputs(c),retainedInputs),c,retainedInputs);
    sessionNeed(JSON.stringify(c.sourceBefore.source)===JSON.stringify(c.inputs.source)&&JSON.stringify(c.sourceBefore.trees)===JSON.stringify(c.inputs.trees.slice(0,2))); // Never rebase source to post-compile bytes.
    sessionNeed(JSON.stringify(c.inputsBefore.classpath)===JSON.stringify(c.inputs.classpath)&&c.inputsBefore.files.every((row,i)=>i===4?row.file===c.inputs.files[i].file&&row.sha256===c.inputs.files[i].sha256:JSON.stringify(row)===JSON.stringify(c.inputs.files[i]))); // Only compiler outputs may change, never tools/dependencies/source.
    c.admissionOriginal=await sessionContextStep(c,'admission',()=>operationsSource.admission({java:c.java,env:c.env,launcher:{executable:c.java,encoding:c.tools.encoding},classpath:[sessionTrees[3],sessionTrees[2],...c.inputs.classpath].join(path.delimiter),directory:c.directory}));
    const a=sessionData(c.admissionOriginal,['schema','scope','passed','cancelled','tests','results']);sessionNeed(sessionAdmissionClosed(c.admissionOriginal)&&a.schema===1&&a.scope==='NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP'&&a.passed===true&&a.cancelled===false&&a.tests===8&&Array.isArray(a.results)&&!types.isProxy(a.results)&&a.results.length===8);
    for(let i=0;i<8;i++){const row=a.results[i];sessionNeed(row&&row.mode===businessAdmissionModes[i]&&row.passed===true&&row.rootClosed===true&&row.direct?.resources?.every(v=>v.exited&&v.streamClosed&&v.disposed&&!v.failed));}
    await checkSessionSourceContext(c);return c;
  }catch{sessionPhaseFailed(c);c.invalid=true;await closeSessionSourceContext(c);throw sessionFailure();}
}
function sessionContextSourceDependencies(context,d){if(!context.terminalAdmissionOriginal)context.terminalAdmissionOriginal=d.admit;return {...d,validate:async()=>{context.active();await checkSessionSourceContext(context);},admit:()=>{context.active();return d.admit();},
  classpath:async()=>context.inputs.classpath,launcher:async executable=>{sessionNeed(executable===context.java);return {executable,encoding:context.tools.encoding};}};}
/** FAKE physical-context algorithm only. Its local WeakSet and source maps NEVER register production authority. */
export function __runPrivacySessionSourceContext(javaHome,dependencies,action,...extra){return modelSessionContext(javaHome,dependencies,action,extra,false);}
export function __runPrivacyContactSourceContext(javaHome,dependencies,action,...extra){return modelSessionContext(javaHome,dependencies,action,extra,true);}
export function __observePrivacyBrowserContactAttempt(p,...extra){sessionNeed(extra.length===0);return sessionAttemptObservation(p,fakeContactAttemptObservations);}
function modelSessionContext(javaHome,dependencies,action,extra,contact){const l=sessionFailureLedger(fakeSessionFailureObservations);if(contact)contactLedgers.add(l);const returned=(async()=>{sessionNeed(extra.length===0&&typeof action==='function'&&!types.isProxy(action));const d=sessionData(dependencies,Object.keys(nativeSessionContextOperations)),pending=new Set(),local=new WeakSet();
  return sessionFailureBoundary(l,async()=>{
  const c=await createSessionSourceContext(javaHome,d,pending,l);local.add(c);if(contact)contactContexts.add(c);c.observationRegistry=new WeakMap();const proof=Object.freeze({});
  sessionPhase(c,'CONTEXT_READY');
  let value;try{value=await action(Object.freeze({contextProof:proof,check:()=>{sessionNeed(local.has(c));return checkSessionSourceContext(c);},
    data:()=>Object.freeze({run:c.run,operation:c.operation,directory:c.directory,javaHome:c.javaHome,classpath:c.inputs.classpath,trees:c.inputs.trees,source:c.inputs.source,env:c.env}),
    readBinding:async(file,io)=>{try{sessionNeed(local.has(c));const d=sessionData(io,Object.keys(sessionFileIO));sessionNeed(Object.values(d).every(v=>typeof v==='function'&&!types.isProxy(v)));return await sessionPhysicalFile(file,c,d);}catch{c.invalid=true;throw sessionFailure();}},
    closeOwned:ops=>{sessionNeed(local.has(c));const d=sessionData(ops,['release','absent']);sessionNeed(Object.values(d).every(v=>typeof v==='function'&&!types.isProxy(v)));return closeOwnedSessionContext(c,d);},
    prepare:dependencies=>{sessionNeed(local.has(c)&&!c.sourceWork);c.sourceWork=c.sourceWorkOriginal=fakeSessionSource(c.javaHome,sessionContextSourceDependencies(c,sessionData(dependencies,Object.keys(nativeSessionSource))),c);sessionAttemptContext(c);void c.sourceWork.catch(()=>{});return c.sourceWork;}}));
  }catch{sessionPhaseFailed(c);throw sessionFailure();}finally{await closeSessionSourceContext(c);}
  if(c.finalization&&value===c.finalization.cap){const result=await c.finalization.complete();registerSessionResultObservation(result,c.record,c.observationRegistry);return result;}return value;});})();return registerSessionAttempt(returned,l,contact?fakeContactAttemptObservations:fakeSessionAttemptObservations);
}

// Shared with the existing B2 caller: no PID lookup or metadata grants ownership.
function privacyJvmControl(line,pid,acknowledge){const receiver=line.match(/ receiver=([1-9][0-9]*) phase=(BOUND|CLOSED)$/);return !!(receiver&&+receiver[1]===pid&&acknowledge(line)===true);}
function sessionInheritedMethod(value,key){sessionNeed(value&&!types.isProxy(value));for(let p=value,depth=0;p&&depth++<16;p=Object.getPrototypeOf(p)){sessionNeed(!types.isProxy(p));const d=Object.getOwnPropertyDescriptor(p,key);if(d){sessionNeed('value'in d&&typeof d.value==='function'&&!types.isProxy(d.value));return d.value;}}throw sessionFailure();}
// Private production caller, reachable only from the fixed context/proof-bound SESSION composition.
function observeNativeSessionJvm(r){sessionNeed(nativeSessionContexts.has(r?.context)&&sessionLaunchProofs.get(r.launchProof)===r);requireProcessEffectsActive();
  return createSessionJvmObserver(r,(binding,executable,argv)=>spawn(executable,argv,{cwd:backend,env:{...r.env,...binding},windowsHide:true,stdio:['pipe','pipe','pipe']}));}
const sessionJvmOutputFailures=new WeakMap(); // Diagnostic originals only; never a source/Root authority registry.
const contactTerminalOriginals=new WeakMap(); // Only accepted original ENDs; no Root/publication authority.
function contactNodeTerminal(value){
  const o=sessionData(value,['passed','controlPassed','privacyVerified','c3','transportVerified','contactSequenceObserved','exit','summary']);
  sessionNeed(o.passed===false&&o.controlPassed===false&&o.privacyVerified===false&&o.c3==='INCOMPLETE'&&typeof o.transportVerified==='boolean'&&typeof o.contactSequenceObserved==='boolean');
  const exit=o.exit===null?null:sessionData(o.exit,['code','signal']);sessionNeed(exit===null||(exit.code===null||Number.isInteger(exit.code)&&exit.code>=0&&exit.code<=255)&&(exit.signal===null||exit.signal==='SIGNAL'));
  const n=o.summary===null?null:privacyContactEnd(o.summary),diagnostic=n===null?null:Object.freeze({code:n.code,counts:n.counts===null?null:Object.freeze({...n.counts}),closed:n.closed,appJoined:n.appJoined,browserJoined:n.browserJoined,channelJoined:n.channelJoined,...Object.hasOwn(n,'contactDiagnostic')?{contactDiagnostic:n.contactDiagnostic}:{}});
  return Object.freeze({diagnostic,signature:JSON.stringify({...o,exit,summary:n})});
}
function retainContactTerminal(r,kind,original){if(!contactRoot(r))return;const previous=contactTerminalOriginals.get(r)??{javaOriginal:null,nodeOriginal:null,java:null,node:null,invalid:false};let fields;
  try{sessionNeed(!previous.invalid&&previous[kind+'Original']===null);if(kind==='java'){sessionNeed(contactSummaryShape(original));fields=Object.freeze({expectedStatus:original.expectedStatus,observedStatus:original.observedStatus});}else fields=contactNodeTerminal(original);
    contactTerminalOriginals.set(r,Object.freeze({...previous,[kind+'Original']:original,[kind]:kind==='node'?fields.diagnostic:fields,...kind==='node'?{nodeSignature:fields.signature}:{}}));
  }catch{contactTerminalOriginals.set(r,Object.freeze({...previous,invalid:true}));}
}
function contactTerminalDiagnostic(r){if(!contactRoot(r))return null;const t=contactTerminalOriginals.get(r),o=Object.getOwnPropertyDescriptor(r,'jvmObserver')?.value;
  sessionNeed(!o||typeof o==='object'&&!types.isProxy(o));const java=o?Object.getOwnPropertyDescriptor(o,'summary'):undefined,node=Object.getOwnPropertyDescriptor(r,'nodeOutcomeOriginal'),current=Object.getOwnPropertyDescriptor(r,'nodeOutcome');
  sessionNeed((!java||'value'in java)&&(!node||'value'in node)&&(!current||'value'in current));
  sessionNeed((java?.value??null)===(t?.javaOriginal??null)&&(node?.value??null)===(t?.nodeOriginal??null)&&(current?.value??null)===(t?.nodeOriginal??null));
  if(!t)return null;sessionNeed(!t.invalid);
  if(t.javaOriginal){sessionNeed(contactSummaryShape(t.javaOriginal)&&t.javaOriginal.expectedStatus===t.java.expectedStatus&&t.javaOriginal.observedStatus===t.java.observedStatus);}
  if(t.nodeOriginal)sessionNeed(contactNodeTerminal(t.nodeOriginal).signature===t.nodeSignature);
  if(t.java===null&&t.node===null)return null;
  return Object.freeze({java:t.java===null?null:Object.freeze({...t.java}),node:t.node===null?null:Object.freeze({...t.node,counts:t.node.counts===null?null:Object.freeze({...t.node.counts})})});
}
function createSessionJvmObserver(r,create){
  sessionCurrent(r);sessionNeed(r.setupParent&&!r.jvmObserver&&!r.jvmAttempted&&r.nodeOwner&&r.nodeBootstrap===r.transport?.bootstrap&&typeof create==='function'&&!types.isProxy(create));
  const handoff=sessionMethod(r.nodeOwner,'handoffPeer'),bootstrap=r.nodeBootstrap;sessionNeed(bootstrap&&bootstrap.nodeResource===r.nodeResource&&bootstrap.jvmResource===r.jvmResource&&bootstrap.deadlineEpoch===r.deadlineEpoch);
  // CONTACT already owns these actors. Terminal observation may outlive functional admission, never their identities.
  const ownership=contactRoot(r)?Object.freeze(Object.fromEntries(['run','operation','nodeResource','jvmResource','controller','controllerRefs','argumentFile','argumentClose','argumentPath','encoding','dependencies','context','env','nodeOwner','nodeOwnerOriginal','nodeDoneOriginal','nodeBootstrap','transport','launchProof','nodeCapability','jvmCapability'].map(k=>[k,Object.getOwnPropertyDescriptor(r,k)?.value]))):null;
  const controllerValues=ownership?Object.freeze(sessionData(ownership.controllerRefs,['guard','openFile','paused','checkoutRoot'])):null,dependencyValues=ownership?Object.freeze(sessionData(ownership.dependencies,Object.keys(ownership.dependencies))):null;
  const controllerPrototype=ownership?Object.getPrototypeOf(ownership.controller):null,nodeIdentity=ownership?Object.freeze({child:Object.getOwnPropertyDescriptor(ownership.transport,'child')?.value,pid:Object.getOwnPropertyDescriptor(ownership.transport,'nodePid')?.value}):null;
  const controlBindings=ownership?[ownership.nodeCapability,ownership.jvmCapability].map(cap=>Object.freeze(sessionResourceMethods.binding.call(ownership.controller,cap))):null;let producer;
  const o={child:null,stdout:null,stderr:null,stdin:null,spawnAttempted:false,installed:false,code:'OK',outputFailure:null,buffer:'',bound:false,controlClosed:false,summary:null,events:0,peerAttempted:false,peerOriginal:null,peerJoin:null,peerSettled:false,
    writeAttempted:false,writeOriginal:null,writeSettled:false,stdinFinished:false,stdinClosed:false,exit:false,close:false,stdoutEnd:false,stdoutClose:false,stderrEnd:false,stderrClose:false,exitCode:null,signal:null,sealed:false,value:null,capture:new OriginalOutputCapture(8388608)};
   sessionJvmOutputFailures.set(o,null);r.jvmObserver=o;sessionAttemptRoot(r);const unknown=new Promise(()=>{});let finishBarrier;const physical=new Promise(resolve=>{finishBarrier=resolve;});
  const fail=(code,site,capture=null)=>{if(o.code==='OK'){if(code==='OUTPUT'){const original=Object.freeze({site,capture});sessionJvmOutputFailures.set(o,original);o.outputFailure=original;}o.code=code;if(code==='PEER')sessionPhase(r,'PEER','FAILED',false);else if(code==='STDIN')sessionPhase(r,'JVM_STDIN','FAILED',false);else if(['PROCESS','OUTPUT','JAVA','EXIT','TERMINALS','EOF'].includes(code))sessionPhase(r,'JVM_STREAM','FAILED',false);else sessionPhaseFailed(r);}if(!o.sealed)try{r.setupParent.reject();}catch{r.invalid=true;o.rejectionUnknown=true;try{r.setupParent.reject();}catch{/* Original owner/operations stay retained; never forward callback errors. */}}};
  const notify=()=>{if(o.installed&&o.exit&&o.close&&o.stdoutEnd&&o.stdoutClose&&o.stderrEnd&&o.stderrClose&&o.stdinClosed&&(!o.writeAttempted||o.writeSettled&&(o.stdinFinished||o.code!=='OK')))finishBarrier();};
  const refs=()=>{sessionIdentity(r);sessionNeed(!r.invalid&&r.nodeOwner&&sessionMethod(r.nodeOwner,'handoffPeer')===handoff&&r.nodeBootstrap===bootstrap&&r.jvmChild===o.child&&Object.getOwnPropertyDescriptor(o.child,'pid')?.value===r.jvmPid
    &&Object.getOwnPropertyDescriptor(o.child,'stdout')?.value===o.stdout&&Object.getOwnPropertyDescriptor(o.child,'stderr')?.value===o.stderr&&Object.getOwnPropertyDescriptor(o.child,'stdin')?.value===o.stdin
    &&sessionInheritedMethod(o.stdin,'end')===o.end);if(r.context)sessionNeed(!r.context.invalid&&r.context.record===r&&r.env===r.context.env);};
  const observationRefs=()=>{if(!ownership)return refs();
    const same=(object,key,value)=>{sessionNeed(object&&!types.isProxy(object));const d=Object.getOwnPropertyDescriptor(object,key);sessionNeed(d&&'value'in d&&d.value===value);};
    sessionNeed(contactRoot(r)&&producer);for(const [k,v]of Object.entries(ownership))same(r,k,v);same(r,'jvmObserver',o);
    sessionNeed(Object.getPrototypeOf(ownership.controller)===controllerPrototype);
    for(const [k,v]of Object.entries(sessionResourceMethods)){const d=Object.getOwnPropertyDescriptor(DirectResources.prototype,k);sessionNeed(d&&'value'in d&&d.value===v);}
    const currentController=sessionData(ownership.controllerRefs,Object.keys(controllerValues));for(const [k,v]of Object.entries(controllerValues))sessionNeed(currentController[k]===v);
    const currentDependencies=sessionData(ownership.dependencies,Object.keys(dependencyValues));for(const [k,v]of Object.entries(dependencyValues))sessionNeed(currentDependencies[k]===v);
    sessionControllerIdentity(r);sessionNeed(sessionMethod(ownership.nodeOwner,'handoffPeer')===handoff);same(ownership.nodeOwner,'done',ownership.nodeDoneOriginal);
    same(ownership.transport,'bootstrap',bootstrap);same(ownership.transport,'child',nodeIdentity.child);same(ownership.transport,'nodePid',nodeIdentity.pid);same(nodeIdentity.child,'pid',nodeIdentity.pid);
    const caps=sessionResourceMethods.capabilities.call(ownership.controller);for(const [i,cap]of [ownership.nodeCapability,ownership.jvmCapability].entries()){sessionNeed(caps.includes(cap));const binding=sessionResourceMethods.binding.call(ownership.controller,cap);sessionNeed(Object.keys(binding).length===Object.keys(controlBindings[i]).length&&Object.keys(binding).every(k=>binding[k]===controlBindings[i][k]));}
    same(r,'jvmChild',producer.child);same(r,'jvmPid',producer.pid);same(o,'child',producer.child);sessionNeed(Object.getPrototypeOf(producer.child)===producer.prototype);same(producer.child,'pid',producer.pid);
    for(const k of ['stdout','stderr','stdin']){same(o,k,producer[k]);same(producer.child,k,producer[k]);}same(o,'end',producer.end);sessionNeed(sessionInheritedMethod(producer.stdin,'end')===producer.end);
    if(ownership.context){same(ownership.context,'record',r);same(ownership.context,'sourceRecordOriginal',r);same(ownership.context,'env',ownership.env);}
  };
  const active=()=>{sessionCurrent(r);if(o.child)refs();else sessionNeed(!r.jvmAttempted&&sessionMethod(r.nodeOwner,'handoffPeer')===handoff&&r.nodeBootstrap===bootstrap);sessionNeed(o.code==='OK'&&!r.setupParent.failed&&!r.parentState.cancelled);};
  const startPeer=value=>{active();sessionNeed(o.bound&&!o.controlClosed&&!o.peerAttempted&&!o.summary);const p=sessionData(value,['run','operation','resource','port','session']);sessionNeed(p.run===r.run&&p.operation===r.operation&&p.resource===r.jvmResource&&Number.isInteger(p.port)&&p.port>=1024&&p.port<=65535&&![8080,4200].includes(p.port)&&typeof p.session==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(p.session));
    sessionPhase(r,'PEER');privacySetupJvmBinding(r.controller,r.jvmCapability,'BOUND');o.peerAttempted=true;o.peerRecordOriginal=Object.freeze(p);o.peerOriginal=Reflect.apply(handoff,r.nodeOwner,[o.peerRecordOriginal,r.jvmCapability]); // FIRST original return.
    sessionNeed(types.isPromise(o.peerOriginal)&&!types.isProxy(o.peerOriginal));o.peerJoin=Promise.prototype.then.call(o.peerOriginal,async()=>{sessionPhase(r,'PEER','RETURNED',true);try{if(!contactRoot(r))await sessionSourceFence(r);active();sessionNeed(r.transport.peer);}catch{fail('SOURCE');}o.peerSettled=true;},()=>{o.peerSettled=true;fail('PEER');});
  };
  const notices=new Set('STREAMS_INSTALLED STREAMS_RESTORED RUNTIME_NOT_READY CONTROL_REJECTED BOOTSTRAP_REJECTED FINALIZATION_INCOMPLETE RUNTIME_OBSERVED CONTROL_BOUND CONTROL_CLOSED CONTEXT_REGISTERED CONTEXT_CLOSED CONTAINER_POOLS_CLOSED SESSION_INTENT RESOURCE_INTENT RESOURCE_OBSERVED SQL_IDENTITY_OBSERVED DATABASE_OBSERVED BOUNDARY_OBSERVED CONTAINER_STOPPED STOP_PROBE_READY NEGATIVE_DB_PRESERVED NEGATIVE_DB_CHANGED'.split(' '));
  const sessions=o.sessions=new Set(),resources=o.resources=new Map(),auxiliaries=o.auxiliaries=new Map(),routes=o.routes=[];
  const line=(value,ack,position)=>{position.site='EVENT_COUNT';sessionNeed(++o.events<=66);
    position.site='CONTROL';if(value.startsWith('CRM_QA_CONTROL ')){sessionNeed(!o.summary&&privacyJvmControl(value,r.jvmPid,ack));if(value.endsWith('phase=BOUND')){sessionNeed(!o.bound&&!o.controlClosed);o.bound=true;}else{sessionNeed(o.bound&&!o.controlClosed);o.controlClosed=true;}return;}
    position.site='REFERENCES';sessionNeed(o.code==='OK'&&!o.summary);observationRefs();
    position.site=value.startsWith('CRM_QA_BUSINESS_BROKER ')?'BROKER':value.startsWith('CRM_QA_BUSINESS_END ')?'END':value.startsWith('CRM_QA_BUSINESS_OUTPUT ')?'NOTICE':value.startsWith('CRM_QA_BUSINESS_SESSION ')?'SESSION':value.startsWith('CRM_QA_BUSINESS_AUXILIARY ')?'AUXILIARY':value.startsWith('CRM_QA_BUSINESS_RESOURCE ')?'RESOURCE':value.startsWith('CRM_QA_BUSINESS_ROUTE ')?'ROUTE':value.startsWith('CRM_QA_BUSINESS_CAPTURE ')?'CAPTURE_RECORD':'UNKNOWN_RECORD';
    if(position.site==='CAPTURE_RECORD'){
      const c=value.match(/^CRM_QA_BUSINESS_CAPTURE run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) sink=(LOGBACK|MAIL_DEBUG) state=(LEAK|INCOMPLETE) kinds=(0|[1-9][0-9]?) sqlErrors=(0|[1-9][0-9]{0,2})$/);
      if(c&&c[1]===r.run&&c[2]===r.operation&&c[3]===r.jvmResource&&+c[6]<=63&&+c[7]<=100)position.capture=Object.freeze({sink:c[4],state:c[5],kinds:+c[6],sqlErrors:+c[7]});
      throw sessionFailure(); // Still negative OUTPUT; finite metadata is never whitelisted as benign.
    }
    let m=value.match(/^CRM_QA_BUSINESS_BROKER run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) port=([1-9][0-9]{0,4}) session=([a-f0-9-]{36})$/);
    if(m){startPeer({run:m[1],operation:m[2],resource:m[3],port:+m[4],session:m[5]});return;}
    if(value.startsWith('CRM_QA_BUSINESS_END ')){sessionNeed(o.bound&&o.controlClosed&&o.peerAttempted);const summary=JSON.parse(value.slice('CRM_QA_BUSINESS_END '.length));sessionNeed(summaryShape(summary,rootSelector(r)));
      Object.freeze(contactRoot(r)?summary.privacyContact:summary.privacySession);Object.freeze(summary.cases);o.summary=Object.freeze(summary);retainContactTerminal(r,'java',o.summary);return;}
    m=value.match(/^CRM_QA_BUSINESS_OUTPUT schema=1 run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) event=([A-Z_]+)$/);
    if(m){sessionNeed(m[1]===r.run&&m[2]===r.operation&&m[3]===r.jvmResource&&notices.has(m[4]));if(['RUNTIME_NOT_READY','CONTROL_REJECTED','BOOTSTRAP_REJECTED','FINALIZATION_INCOMPLETE','NEGATIVE_DB_CHANGED'].includes(m[4]))fail('JAVA');return;}
    m=value.match(/^CRM_QA_BUSINESS_SESSION run=([a-z0-9-]+) session=([a-f0-9-]{36})$/);if(m){sessionNeed(m[1]===r.run&&!sessions.has(m[2]));sessions.add(m[2]);return;}
    m=value.match(/^CRM_QA_BUSINESS_AUXILIARY run=([a-z0-9-]+) container=([a-f0-9]{64}) session=([a-f0-9-]{36}) kind=RYUK$/);if(m){sessionNeed(m[1]===r.run&&sessions.has(m[3])&&!auxiliaries.has(m[2]));auxiliaries.set(m[2],m[3]);return;}
    m=value.match(/^CRM_QA_BUSINESS_RESOURCE run=([a-z0-9-]+) container=([a-f0-9]{64}) session=([a-f0-9-]{36}) volumes=(none|[a-f0-9]{64}) phase=(CREATED|INVENTORIED|STARTING|CLOSED)$/);if(m){sessionNeed(m[1]===r.run&&sessions.has(m[3]));resources.set(m[2],Object.freeze({session:m[3],volumes:Object.freeze(m[4]==='none'?[]:[m[4]]),phase:m[5]}));return;}
    m=value.match(/^CRM_QA_BUSINESS_ROUTE run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) container=([a-f0-9]{64}) host=([A-Za-z0-9.-]{1,253}) mapped=([1-9][0-9]{0,4}) jdbc=([1-9][0-9]{0,4})$/);if(m){sessionNeed(m[1]===r.run&&m[2]===r.operation&&m[3]===r.jvmResource&&resources.has(m[4])&&m[5]===(r.context?.docker.routeHost??'127.0.0.1')&&+m[6]<=65535&&+m[7]<=65535&&!routes.some(v=>v.container===m[4]));routes.push(Object.freeze({container:m[4],host:m[5],mapped:+m[6],jdbc:+m[7]}));return;}
    throw sessionFailure(); // Includes capture-failure, unknown, PF04, and unexpected stdout; never forward raw text.
  };
  const listen=(target,event,fn,once=false)=>{sessionNeed(target&&!types.isProxy(target));const method=sessionInheritedMethod(target,once?'once':'on');Reflect.apply(method,target,[event,fn]);};
  const install=(child,ack)=>{o.child=child; // FIRST reference before any property/handler installation can fail.
    o.stdout=Object.getOwnPropertyDescriptor(child,'stdout')?.value;o.stderr=Object.getOwnPropertyDescriptor(child,'stderr')?.value;o.stdin=Object.getOwnPropertyDescriptor(child,'stdin')?.value;
    o.end=sessionInheritedMethod(o.stdin,'end');listen(child,'error',()=>fail('PROCESS'));
    if(ownership)producer=Object.freeze({child,pid:Object.getOwnPropertyDescriptor(child,'pid')?.value,prototype:Object.getPrototypeOf(child),stdout:o.stdout,stderr:o.stderr,stdin:o.stdin,end:o.end});
    listen(child,'exit',(code,signal)=>{o.exit=true;o.exitCode=code;o.signal=signal;if(code!==0||signal!==null)fail('EXIT');notify();},true);
    listen(child,'close',(code,signal)=>{o.close=true;if(!o.exit||code!==o.exitCode||signal!==o.signal)fail('TERMINALS');notify();},true);
    listen(o.stdin,'error',()=>fail('STDIN'));listen(o.stdin,'finish',()=>{o.stdinFinished=true;notify();},true);listen(o.stdin,'close',()=>{o.stdinClosed=true;if(o.writeAttempted&&!o.stdinFinished)fail('STDIN');notify();},true);
    for(const channel of ['stdout','stderr']){const stream=o[channel];listen(stream,'error',()=>fail('OUTPUT','STREAM_ERROR'));
      listen(stream,'data',bytes=>{const position={site:'CAPTURE_WRITE',capture:null};try{sessionNeed(Buffer.isBuffer(bytes));const text=o.capture.write(channel,bytes);if(channel==='stderr'){position.site='STDERR_NONEMPTY';sessionNeed(bytes.length===0);return;}position.site='STDOUT_LIMIT';sessionNeed(o.capture.channels.stdout.bytes<=65536);position.site='BUFFER_LIMIT';o.buffer+=text;sessionNeed(o.buffer.length<=16384);
        for(let end;(end=o.buffer.indexOf('\n'))>=0;){const value=o.buffer.slice(0,end).replace(/\r$/,'');o.buffer=o.buffer.slice(end+1);position.site='LINE_LIMIT';sessionNeed(value.length<=8192);line(value,ack,position);}position.site='LINE_LIMIT';sessionNeed(o.buffer.length<=8192);
      }catch{fail('OUTPUT',position.site,position.capture);}});
      listen(stream,'end',()=>{o[channel+'End']=true;try{sessionNeed(o.capture.end(channel)==='');}catch{fail('OUTPUT','UTF8_EOF');}notify();},true);
      listen(stream,'close',()=>{o[channel+'Close']=true;if(!o[channel+'End'])fail('EOF');notify();},true);
    }o.installed=true;notify();
  };
  const ready=Promise.resolve().then(async()=>{try{active();await sessionSourceFence(r);active(); // Full physical walk while JVM is still PREPARED, before its 5s AUTH clock exists.
    sessionPhase(r,'JVM_LAUNCH');const launched=await r.setupParent.launchJvm((binding,executable,argv)=>{o.spawnAttempted=true;return create(binding,executable,argv);},install);o.launchOriginal=launched;sessionPhase(r,'JVM_LAUNCH','RETURNED',true);active(); // Fast identity/live cut only: no SDK/FS/Docker between creator and BOOT.
    const bytes=Buffer.from(JSON.stringify(bootstrap),'utf8');sessionNeed(bytes.length>0&&bytes.length<=4096);const header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);o.bootstrapBytes=Buffer.concat([header,bytes]);
    sessionPhase(r,'JVM_STDIN');o.writeAttempted=true;o.writeOriginal=new Promise(resolve=>{o.writeCallback=error=>{if(o.writeSettled){fail('STDIN');return;}o.writeSettled=true;if(error)fail('STDIN');else sessionPhase(r,'JVM_STDIN','RETURNED',true);resolve();notify();};});
    o.writeReturn=Reflect.apply(o.end,o.stdin,[o.bootstrapBytes,o.writeCallback]);sessionNeed(o.writeReturn===o.stdin);await o.writeOriginal;if(!contactRoot(r))await sessionSourceFence(r);active();return Object.freeze({started:true,scope:'SESSION_JVM_TRANSPORT_ONLY'});
  }catch{fail('START');throw sessionFailure();}});void ready.catch(()=>{});
  const project=()=>{let verified=false;try{sessionNeed(r.dependencies.admit()===true);refs();const row=sessionResourceMethods.summary.call(r.controller).resources.find(v=>v.resourceId===r.jvmResource);sessionNeed(o.code==='OK'&&!r.setupParent.failed&&!r.parentState.cancelled&&o.installed&&o.exit&&o.close&&o.stdoutEnd&&o.stdoutClose&&o.stderrEnd&&o.stderrClose&&o.writeSettled&&o.stdinFinished&&o.stdinClosed&&o.capture.verified()&&!o.buffer&&o.bound&&o.controlClosed&&o.peerSettled&&r.transport.peer&&r.jvmBoundObserved&&r.jvmClosedObserved&&row?.verified&&row.phase==='CLOSED'&&row.pid===r.jvmPid&&o.exitCode===0&&o.signal===null&&o.summary?.tests===1&&o.summary.failed===0&&o.summary.skipped===0&&o.summary.complete&&o.summary.resourcesClosed&&o.summary.captureSafe&&!o.summary.cancelled&&o.summary.failureCode==='NONE'&&(contactRoot(r)?contactJavaCandidate(o.summary):o.summary.cases.PF05==='PASS'&&o.summary.sessionSequenceObserved&&o.summary.privacySession.helperHttp===4&&['peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(k=>o.summary.privacySession[k]===true)));
      sessionNeed(knownSecretVariants(bootstrap.nonce).every(v=>!o.capture.text('stdout').includes(v)&&!o.capture.text('stderr').includes(v)));verified=true;
    }catch{if(o.code==='OK')o.code='SOURCE';}
    return Object.freeze({scope:'SESSION_JVM_TRANSPORT_ONLY',code:o.code,passed:false,controlPassed:false,privacyVerified:false,rootAcceptance:false,c3:'INCOMPLETE',jvmTransportVerified:verified,
      summary:o.summary,exit:Object.freeze({code:Number.isInteger(o.exitCode)&&o.exitCode>=0&&o.exitCode<=255?o.exitCode:null,signal:o.signal===null?null:'SIGNAL'}),
      terminals:Object.freeze({exit:o.exit,close:o.close,stdoutEnd:o.stdoutEnd,stdoutClose:o.stdoutClose,stderrEnd:o.stderrEnd,stderrClose:o.stderrClose}),stdinFinished:o.stdinFinished,stdinClosed:o.stdinClosed,peerSettled:o.peerSettled,outputBytes:o.capture.bytes});};
  const done=ready.catch(()=>null).then(async()=>{if(!o.child){if(o.spawnAttempted)await unknown;}else await physical;if(o.peerAttempted&&!o.peerJoin)await unknown;if(o.peerJoin)await o.peerJoin;if(o.rejectionUnknown)await unknown;if(o.code==='OK')try{await sessionSourceFence(r);}catch{fail('SOURCE');}
    const value=project();if(!value.jvmTransportVerified)fail(value.code);if(o.rejectionUnknown)await unknown;o.sealed=true;o.value=project();return o.value;});void done.catch(()=>{});
  o.barrier=done.then(()=>{});void o.barrier.catch(()=>{});
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:done},result:{value:(...extra)=>{sessionNeed(extra.length===0&&o.value);o.value=project();return o.value;}},summary:{value:()=>Object.freeze({scope:'SESSION_JVM_TRANSPORT_ONLY',code:o.code,childObserved:!!o.child,creationUnknown:o.spawnAttempted&&!o.child||!!o.child&&!o.installed,peerPending:o.peerAttempted&&!o.peerSettled,stdinPending:o.writeAttempted&&!o.writeSettled})}});o.cap=Object.freeze(cap);return o.cap;
}

function docker(args, env) {
  const result = spawnSync('docker', args, { env, encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error('BUSINESS_DOCKER_COMMAND_FAILED');
  return result.stdout.trim();
}
export const businessNativeSelections = Object.freeze({
  'fixture-controls': Object.freeze({ ids: Object.freeze(['BC01', 'BC02', 'BC03', 'BC05','BC07','BC08']), deadlineMs: 360000, cancellation: false }),
  'fixture-ready-control': Object.freeze({ ids: Object.freeze(['BC01']), deadlineMs: 90000, cancellation: false }),
  'fixture-stop-control': Object.freeze({ ids: Object.freeze(['BC04']), deadlineMs: 90000, cancellation: true }),
  'fixture-restart-stop-control': Object.freeze({ ids: Object.freeze(['BC06']), deadlineMs: 180000, cancellation: true }),
  'business-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(0, 3).map(entry => entry.id)), deadlineMs: 360000, cancellation: false }),
  'business-session-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(3, 7).map(entry => entry.id)), deadlineMs: 360000, cancellation: false }),
  'business-confirmation-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(7, 8).map(entry => entry.id)), deadlineMs: 90000, cancellation: false }),
  'business-contact-users-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(8, 10).map(entry => entry.id)), deadlineMs: 180000, cancellation: false }),
  'business-constraints-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(10, 13).map(entry => entry.id)), deadlineMs: 360000, cancellation: false }),
  'business-users-queries-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(13, 15).map(entry => entry.id)), deadlineMs: 240000, cancellation: false }),
  'business-uniqueness-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(15, 18).map(entry => entry.id)), deadlineMs: 360000, cancellation: false }),
  'business-concurrency-api': Object.freeze({ ids: Object.freeze(businessApiEntries.slice(18, 20).map(entry => entry.id)), deadlineMs: 240000, cancellation: false }),
  'business-browser-fixture': Object.freeze({ ids: Object.freeze(['BF01']), deadlineMs: 360000, cancellation: false }),
  'business-browser-failure-control': Object.freeze({ ids: Object.freeze(['BF01']), deadlineMs: 360000, cancellation: false }),
  'business-browser-cancel-control': Object.freeze({ ids: Object.freeze(['BF01']), deadlineMs: 360000, cancellation: false }),
  'privacy-browser-ready-control': Object.freeze({ ids: Object.freeze(['PF00']), deadlineMs: 240000, cancellation: false }),
  'privacy-browser-auth-mail': Object.freeze({ ids: Object.freeze(['PF01']), deadlineMs: privacySetupBudgets.setup, cancellation: false }),
  'privacy-browser-build-register-control': Object.freeze({ ids: Object.freeze(['PF02']), deadlineMs: privacySetupBudgets.build, cancellation: false }),
  'privacy-browser-public-auth-mail': Object.freeze({ ids: Object.freeze(['PF03']), deadlineMs: 600000, cancellation: false }),
  'privacy-browser-admin-auth-mail': Object.freeze({ ids: Object.freeze(['PF04']), deadlineMs: 600000, cancellation: false }),
});
/** Private privacy parent supervision seam. Production and focal tests use this same algorithm;
 * injected clocks/signals/root factories are test adapters, never CLI or ownership proof. */
export function __createPrivacySetupParent(options,privateDeps={}) {
  if(!['privacy-browser-auth-mail','privacy-browser-build-register-control','privacy-browser-public-auth-mail','privacy-browser-admin-auth-mail'].includes(options.selector??'privacy-browser-auth-mail'))throw new Error('PRIVACY_SETUP_SELECTOR_REJECTED');
  return createPrivacySetupParent(options,privateDeps);
}
// Same fixed SUT Maven command as PF00–04. This returns transport, not compilation/source authority.
function businessCompilationCommand(){return command(wrapper().executable,mavenArgs(['--offline','resources:resources','resources:testResources','compiler:compile','compiler:testCompile','-DskipTests',
  'org.apache.maven.plugins:maven-dependency-plugin:3.8.1:build-classpath','-DincludeScope=test','-DexcludeArtifactIds=spring-dotenv','-Dmdep.outputFile=target/qa-classpath.txt']));}
async function compileSessionSources(c){c.active();const tool=businessCompilationCommand();c.compilerOriginal=spawnSync(tool.executable,tool.args,{cwd:backend,env:c.env,windowsHide:true,windowsVerbatimArguments:tool.windowsVerbatimArguments,timeout:120000,maxBuffer:4*1024*1024});
  c.active();const result=c.compilerOriginal,capture=c.compilerCapture=new OriginalOutputCapture(8388608);
  for(const channel of ['stdout','stderr']){sessionNeed(Buffer.isBuffer(result[channel]));capture.write(channel,result[channel]);capture.end(channel);}sessionNeed(capture.verified()&&!result.error&&result.status===0&&result.signal===null&&capture.channels.stderr.bytes===0);
  const text=capture.text('stdout'),lines=text.split(/\r?\n/);sessionNeed(text.endsWith('\n')&&lines.every(line=>line===''||/^\[INFO\](?: [^\r\n\0]{0,8192})?$/.test(line))&&lines.includes('[INFO] BUILD SUCCESS'));
  c.active();return Object.freeze({exitCode:result.status,signal:result.signal,captureComplete:true});
}
function createPrivacySetupParent({ controller, capability, argumentFile, state, startNode, changed, incident, selector='privacy-browser-auth-mail', nodeObservation = outcome => outcome?.controlPassed===true }, privateDeps = {},sessionRecord) {
  const boundNodeDeadline=!!sessionRecord||['privacy-browser-public-auth-mail','privacy-browser-admin-auth-mail'].includes(selector);
  const clock = sessionRecord?sessionRecord.dependencies.epoch:privateDeps.now ?? Date.now, signals = privateDeps.signals ?? process;
  const monotonic = sessionRecord?sessionRecord.dependencies.now:privateDeps.monotonicNow ?? (() => performance.now());
  const schedule = privateDeps.setTimeout ?? setTimeout, unschedule = privateDeps.clearTimeout ?? clearTimeout;
  const startedAt = sessionRecord?sessionRecord.startedAt:clock(), deadlineAt = sessionRecord?sessionRecord.deadlineEpoch:startedAt + businessNativeSelections[selector].deadlineMs;
  const monotonicEnd = sessionRecord?sessionRecord.monotonicEnd:monotonic() + businessNativeSelections[selector].deadlineMs;
  let node = null, nodeAttempted=false, jvm = null, attempted = false, sealed = false, failed = false, exited = false, closed = false, expired = false;
  let nodeClose, jvmStop, argumentsClose, rootsDisposal, disarmed = false;
  let terminal;
  const terminated = new Promise(resolve => { terminal = resolve; });
  const uncertain = () => new Promise(() => {}); // Keep original refs/handlers/outer lifetime/reservation, not synthetic exit.
  const safeCall = action => Promise.resolve().then(action).catch(() => {
    failed = true; changed('rejected'); incident('close'); return { failed: true };
  });
  const stopKnown = () => {
    // No await of one closer may prevent admission of another independent closer.
    if (node && !nodeClose) nodeClose = safeCall(() => node.close());
    if (attempted && !jvmStop) jvmStop = safeCall(() => sessionRecord?sessionResourceMethods.stop.call(controller,capability):controller.stop(capability));
  };
  const reject = () => {
    if (!sealed) { sealed = true; failed = true; changed('rejected'); incident('rejected'); }
    stopKnown(); void closeArguments();
  };
  const cancel = () => {
    if(sessionRecord)sessionRecord.cancelObserved=true;
    changed('cancelled'); reject();
    admitCancellation(state, async () => { await Promise.all([nodeClose, jvmStop]); });
  };
  const expire = () => { expired = true; changed('timedOut'); incident('deadline'); cancel(); };
  const timeout = schedule(expire, Math.max(1, boundNodeDeadline
    ? Math.min(deadlineAt-clock(),monotonicEnd-monotonic()) : deadlineAt-clock()));
  signals.on('SIGINT', cancel); signals.on('SIGTERM', cancel);
  const gate = () => {
    if (!sealed && (clock() >= deadlineAt || boundNodeDeadline&&monotonic()>=monotonicEnd)) expire();
    if(sessionRecord&&!sealed)try{sessionCurrent(sessionRecord);}catch{reject();}
    if (sealed || state.cancelled) { reject(); throw new Error('PRIVACY_SETUP_ADMISSION_SEALED'); }
  };
  const closeArguments = () => argumentsClose ??= safeCall(() => argumentFile.close());
  const awaitJvmTerminal = async () => {
    if (!attempted) return; // Only a never-launched PREPARED JVM FD can bypass native terminals.
    if (!jvm) return uncertain(); // Global DirectResources.launch rollback contract remains unchanged.
    await terminated; // A rejected done/error is NOT exit + close. Both original events are mandatory.
    if(sessionRecord?.jvmObserver)await sessionRecord.jvmObserver.barrier;
  };
  const disarm = () => {
    if (disarmed) return; disarmed = true;
    unschedule(timeout); signals.off('SIGINT', cancel); signals.off('SIGTERM', cancel);
  };
  if(sessionRecord)sessionRecord.disarmSupervision=disarm;
  const disposeRoots = () => rootsDisposal ??= (async () => {
    // Start safe sibling/argfile closure even while the JVM prefix is physically UNKNOWN.
    const nodeDisposal = safeCall(async () => {
      if (node) { await node.done;if(sessionRecord){sessionRecord.nodeDisposeMethod=sessionRecord.nodeDisposeExpected??sessionMethod(node,'dispose');sessionRecord.nodeDisposeOriginal=Reflect.apply(sessionRecord.nodeDisposeMethod,node,[]);sessionAttemptRoot(sessionRecord);await sessionRecord.nodeDisposeOriginal;sessionRecord.nodeDisposeSettled=true;}else await node.dispose(); }
      else if(sessionRecord&&nodeAttempted)await uncertain(); // Creator invoked without original return: never infer no Node from null.
    });
    const jvmDisposal = safeCall(async () => { await awaitJvmTerminal();if(sessionRecord)await sessionResourceMethods.dispose.call(controller,capability);else await controller.dispose(capability); });
    const results = await Promise.all([nodeDisposal, jvmDisposal, closeArguments()]);
    if (results.some(value => value?.failed)) return uncertain();
  })();
  return Object.freeze({ startedAt, deadlineAt, ...(sessionRecord?{monotonicEnd}:{}), reject, gate,
    get failed() { return failed; },
    get timedOut() { return expired; },
    async prepareNode() {
      gate(); nodeAttempted=true;if(sessionRecord){sessionRecord.nodeOwnerFactoryAttempted=true;sessionAttemptRoot(sessionRecord);}node = boundNodeDeadline?startNode(deadlineAt):startNode();if(sessionRecord)sessionRecord.nodeOwner=node;
      // Observe rejection from creation onward, not only after the JVM/stdin already exist.
      if(sessionRecord){sessionRecord.nodeOwnerOriginal=node;sessionRecord.nodeDoneOriginal=Object.getOwnPropertyDescriptor(node,'done')?.value;try{sessionRecord.nodeDisposeExpected=sessionMethod(node,'dispose');}catch{}const summary=Object.getOwnPropertyDescriptor(node,'summary')?.value;if(typeof summary==='function'&&!types.isProxy(summary))sessionRecord.nodeSummaryOriginalMethod=summary;const source=Object.getOwnPropertyDescriptor(node,'sourceObservation')?.value;if(typeof source==='function'&&!types.isProxy(source))sessionRecord.nodeSourceObservationMethod=source;const rollback=Object.getOwnPropertyDescriptor(node,'rollbackObservation')?.value;if(typeof rollback==='function'&&!types.isProxy(rollback))sessionRecord.nodeRollbackObservationMethod=rollback;}
      if(sessionRecord)sessionAttemptRoot(sessionRecord);void node.done.then(outcome => { if(sessionRecord){sessionRecord.nodeOutcome=sessionRecord.nodeOutcomeOriginal=outcome;sessionRecord.nodeDoneSettled=true;retainContactTerminal(sessionRecord,'node',outcome);sessionAttemptRoot(sessionRecord);}if (!nodeObservation(outcome)) reject(); }, reject);
      if (sealed) stopKnown();
      const bootstrap = await node.ready;if(sessionRecord)sessionRecord.nodeBootstrap=bootstrap;gate(); return { node, bootstrap };
    },
    async launchJvm(create, install) {
      gate(); attempted = true;
      try {
        const installOriginal = (child, acknowledge) => {
          jvm = child; // FIRST local reference, before reader installation or an output-triggered rejection.
          child.once('exit', () => { exited = true; if (closed) terminal(); });
          child.once('close', () => { closed = true; if (exited) terminal(); });
          child.on('error', reject); // Keep the error observer while this exact root remains supervised.
          install(child, acknowledge);
          if (sealed) stopKnown();
        };
        const launched = sessionRecord?await sessionLaunchJvm(sessionRecord,(executable,argv,binding)=>{gate();return create(binding,executable,argv);},installOriginal)
          :await controller.launch(capability,binding=>{gate();return create(binding);},installOriginal);
        void launched.done.catch(reject);
        gate(); return launched;
      } catch { reject(); throw new Error('PRIVACY_SETUP_JVM_LAUNCH_FAILED'); }
    },
    admit(action) { gate(); return action(); },
    async rollback() {
      reject(); await disposeRoots(); disarm();
    },
    disposeRoots,
    async settleJvm() {
      void disposeRoots(); // Safe siblings start now, not after an UNKNOWN JVM happens to close.
      await awaitJvmTerminal();
    },
    async finalize(options) {
      // Dispose safe siblings independently; Docker/release remain behind native root terminals.
      const disposal = disposeRoots();
      await awaitJvmTerminal();
      await disposal;
      // SESSION never inherits caller-supplied B2 persistence/eligibility; use its original context and fixed finalizer.
      if(sessionRecord){if(!nativeSessionContexts.has(sessionRecord.context)||sessionLaunchProofs.get(sessionRecord.launchProof)!==sessionRecord){disarm();throw new Error('PRIVACY_SESSION_ROOT_FINALIZER_NOT_CONNECTED');}
        return prepareSessionFinalization(sessionRecord,nativeSessionPublicationOperations);}
      return finalizeRun({ ...options, originalExitCode: failed ? options.originalExitCode || 1 : options.originalExitCode,
        persist: value => {
          if (failed) { value.passed = false; value.controlPassed = false; value.expectedIncomplete = false; value.result = 'INCOMPLETO'; }
          return options.persist(value);
        }, dispose: disarm });
    },
  });
}
// Private PF02 projection seams: production supplies observations from its retained owners, not caller JSON authority.
export function __privacyBuildInfrastructureEligible(value,{candidate,state,setupParent}) {
  return !!(candidate&&!state.cancelled&&!setupParent.failed&&!value.cancelled&&!value.nativeFailure&&!value.timedOut
    &&value.cleanup?.verified===true&&value.dockerCleanup?.verified===true&&value.infrastructureSourcesVerified===true
    &&value.stable===true&&value.reservation?.removalVerified===true&&value.reservation.fdClosed===true
    &&Array.isArray(value.reportFailures)&&value.reportFailures.length===0);
}
export function __reconcilePrivacyBuildInfrastructure(value,observations,code) {
  // Post-finalizer is revocation-only. Expected C3 exit1 alone never proves a successful report write/stat.
  value.infrastructureVerified=value.infrastructureVerified===true&&code===1&&value.exitCode===1
    &&__privacyBuildInfrastructureEligible(value,observations);
  return value.infrastructureVerified;
}
export function __privacyBuildResult(value,observations) {
  if(observations.state.cancelled||value.cancelled||value.timedOut||value.exitCode===130)return 'CANCELLED';
  return !value.unknownOutput&&__privacyBuildInfrastructureEligible(value,observations)?'INCOMPLETE_PRIVACY':'INCOMPLETO';
}
// PUBLIC has its own observations: never alias PF02 infrastructure or certify full C3.
export function __privacyPublicNodeObserved(outcome) {
  return outcome?.transportVerified===true&&outcome.publicSequenceObserved===true;
}
export function __privacyPublicSequenceCandidate({summary,setupOutcome,exit,brokerReady,stdinFinished,stdinClosed}) {
  let node;
  try { node=privacyPublicEndWithInvalid(setupOutcome?.summary); } catch { return false; }
  return !!(summaryShape(summary,'privacy-browser-public-auth-mail')&&summary.publicSequenceObserved
    &&summary.tests===1&&summary.failed===0&&summary.skipped===0&&summary.complete&&summary.resourcesClosed&&summary.captureSafe
    &&!summary.cancelled&&summary.failureCode==='NONE'&&summary.cases.PF03==='PASS'
    &&summary.privacyPublic.publicSequenceObserved&&['peerEof','brokerClosed','backendClosed'].every(key=>summary.privacyPublic[key]===true)
    &&setupOutcome?.passed===false&&setupOutcome.controlPassed===false&&setupOutcome.privacyVerified===false
    &&__privacyPublicNodeObserved(setupOutcome)&&node.publicSequenceObserved===true
    &&setupOutcome.exit?.code===0&&setupOutcome.exit.signal===null&&exit?.code===0&&exit.signal===null
    &&brokerReady&&stdinFinished&&stdinClosed);
}
export function __privacyPublicSequenceEligible(value,{candidate,state,setupParent}) {
  return !!(candidate&&!state.cancelled&&!setupParent.failed&&!value.cancelled&&!value.nativeFailure&&!value.timedOut&&!value.unknownOutput
    &&value.cleanup?.verified===true&&value.direct?.registeredResourcesClosed===true&&value.dockerCleanup?.verified===true
    &&value.publicSourcesVerified===true&&value.stable===true&&value.reservation?.removalVerified===true&&value.reservation.fdClosed===true
    &&Array.isArray(value.reportFailures)&&value.reportFailures.length===0);
}
export function __reconcilePrivacyPublicSequence(value,observations,code) {
  value.publicSequenceObserved=value.publicSequenceObserved===true&&code===1&&value.exitCode===1
    &&__privacyPublicSequenceEligible(value,observations);
  value.passed=false;value.controlPassed=false;value.c3='INCOMPLETE';
  if(value.privacy)value.privacy.verified=false;
  return value.publicSequenceObserved;
}
export function __privacyPublicResult(value,observations) {
  if(observations.state.cancelled||value.cancelled||value.timedOut||value.exitCode===130)return 'CANCELLED';
  return value.publicSequenceObserved===true&&__privacyPublicSequenceEligible(value,observations)?'INCOMPLETE_PRIVACY':'INCOMPLETO';
}
/** Same PUBLIC persistence/return boundary used below; phase operations remain with the original finalizer.
 * Observe ORIGINAL flags before the caller's fixed PUBLIC flags/revocation, not a manufactured failed slice.
 * A rejected source is unavailable, never permission to suppress mandatory reporting or to infer a cause. */
export async function __finalizePrivacyPublicEvidence(options,finalize=finalizeRun) {
  const unavailable=Object.freeze({schema:1,status:'UNAVAILABLE'});
  let rejected=false;
  const project=value=>{
    delete value.publicFailure; // Revalidate at each cut: never retain an earlier projection after source promotion.
    try { const projected=projectPublicFailureEvidence(value);value.publicFailure=rejected?unavailable:projected; }
    catch(error) {
      // Only the canonical adapter's explicit nominal rejection omits the optional field.
      if(error.message!=='PUBLIC_FAILURE_NOT_FAILURE')rejected=true;
      if(rejected)value.publicFailure=unavailable; // Fixed false flags must not launder an earlier source rejection.
    }
  };
  const code=await finalize({...options,persist:value=>{project(value);return options.persist(value);}});
  project(options.manifest); // After cancellation/report failures, BEFORE the caller's revocation-only reconciliation.
  return code;
}
// PF05 closed aggregate DATA only. These predicates do not mint source authority or activate the Root route.
const sessionJavaFields=('schema selector tests failed skipped complete resourcesClosed captureSafe cancelled stage expectedStatus observedStatus failureCode failureLine failureCategory failureType failureBean cases passed scope caseId controlPassed result c3 sessionSequenceObserved privacySession').split(' ');
const sessionNestedFields=['schema','scope','caseId','stage','result','c3','passed','controlPassed','sessionSequenceObserved','peerEof','brokerClosed','backendClosed','registrySixKindsObserved','helperHttp'];
const contactJavaFields=sessionJavaFields.map(k=>k==='sessionSequenceObserved'?'contactSequenceObserved':k==='privacySession'?'privacyContact':k),contactNestedFields=sessionNestedFields.map(k=>k==='sessionSequenceObserved'?'contactSequenceObserved':k);
function contactJavaCandidate(s){return !!(s&&summaryShape(s,contactSelector)&&s.tests===1&&s.failed===0&&s.skipped===0&&s.complete&&s.resourcesClosed&&s.captureSafe&&!s.cancelled&&s.failureCode==='NONE'&&s.cases.PF06==='PASS'&&s.contactSequenceObserved&&s.privacyContact.helperHttp===6&&['peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(k=>s.privacyContact[k]===true));}
function contactNodeOutcome(value){const o=sessionData(value,['passed','controlPassed','privacyVerified','c3','transportVerified','contactSequenceObserved','exit','summary']),exit=sessionData(o.exit,['code','signal']),n=privacyContactEnd(o.summary);sessionNeed(o.passed===false&&o.controlPassed===false&&o.privacyVerified===false&&o.c3==='INCOMPLETE'&&o.transportVerified===true&&o.contactSequenceObserved===true&&exit.code===0&&exit.signal===null&&n.code==='OK'&&n.contactSequenceObserved&&n.sequenceObserved&&n.captureComplete&&n.originalsVerified&&n.fdClosed&&n.counts.functional===7&&n.counts.assertions===4&&n.counts.phaseControls===2&&n.helperJavaHttp===null);return n;}
export function __privacyContactSequenceCandidate(value,...extra){try{sessionNeed(extra.length===0);const s=sessionData(value,['summary','setupOutcome','exit','brokerReady','stdinFinished','stdinClosed']),exit=sessionData(s.exit,['code','signal']);contactNodeOutcome(s.setupOutcome);return contactJavaCandidate(s.summary)&&exit.code===0&&exit.signal===null&&s.brokerReady===true&&s.stdinFinished===true&&s.stdinClosed===true;}catch{return false;}}
function sessionNodeOutcome(value){const o=sessionData(value,['passed','controlPassed','privacyVerified','c3','transportVerified','sessionSequenceObserved','exit','summary']);
  const exit=sessionData(o.exit,['code','signal']),node=privacySessionEnd(o.summary);
  sessionNeed(o.passed===false&&o.controlPassed===false&&o.privacyVerified===false&&o.c3==='INCOMPLETE'&&o.transportVerified===true&&o.sessionSequenceObserved===true
    &&exit.code===0&&exit.signal===null&&node.code==='OK'&&node.sessionSequenceObserved&&node.sequenceObserved&&node.captureComplete&&node.originalsVerified&&node.fdClosed
    &&node.counts?.functional===6&&node.counts.assertions===4&&node.helperJavaHttp===null);return node;
}
export function __privacySessionNodeObserved(value,...extra){try{sessionNeed(extra.length===0);sessionNodeOutcome(value);return true;}catch{return false;}}
export function __privacySessionSequenceCandidate(value,...extra){try{sessionNeed(extra.length===0);const o=sessionData(value,['summary','setupOutcome','exit','brokerReady','stdinFinished','stdinClosed']);
  const summary=sessionData(o.summary,sessionJavaFields),exit=sessionData(o.exit,['code','signal']);summary.privacySession=sessionData(summary.privacySession,sessionNestedFields);summary.cases=sessionData(summary.cases,['PF05']);sessionNodeOutcome(o.setupOutcome);
  return !!(summaryShape(summary,sessionSelector)&&summary.tests===1&&summary.failed===0&&summary.skipped===0&&summary.complete&&summary.resourcesClosed&&summary.captureSafe&&!summary.cancelled
    &&summary.failureCode==='NONE'&&summary.cases.PF05==='PASS'&&summary.sessionSequenceObserved&&summary.privacySession.sessionSequenceObserved&&summary.privacySession.helperHttp===4
    &&['peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(k=>summary.privacySession[k]===true)&&exit.code===0&&exit.signal===null
    &&o.brokerReady===true&&o.stdinFinished===true&&o.stdinClosed===true);
}catch{return false;}}
// PF04 observations are supplied by the retained adapter/Java original readers, never caller JSON authority.
const adminJavaFields=('schema selector tests failed skipped complete resourcesClosed captureSafe cancelled stage expectedStatus observedStatus failureCode failureLine failureCategory failureType failureBean cases passed scope caseId controlPassed result c3 adminSequenceObserved privacyAdmin').split(' ');
const adminNestedFields=['schema','scope','caseId','stage','result','c3','passed','controlPassed','adminSequenceObserved','peerEof','brokerClosed','backendClosed','registrySixKindsObserved','helperHttp'];
function adminNodeOutcome(value){const o=adminData(value,['passed','controlPassed','privacyVerified','transportVerified','adminSequenceObserved','exit','summary']);
  const exit=adminData(o.exit,['code','signal']),node=privacyAdminEnd(o.summary);
  if(o.passed!==false||o.controlPassed!==false||o.privacyVerified!==false||o.transportVerified!==true||o.adminSequenceObserved!==true
    ||exit.code!==0||exit.signal!==null||node.code!=='OK'||!node.adminSequenceObserved||!node.captureComplete||!node.originalsVerified||!node.fdClosed)throw new Error('PRIVACY_ADMIN_RUNTIME_DATA');
  return node;}
export function __privacyAdminNodeObserved(value){try{adminNodeOutcome(value);return true;}catch{return false;}}
export function __privacyAdminSequenceCandidate(value){try{
  const o=adminData(value,['summary','setupOutcome','exit','brokerReady','stdinFinished','stdinClosed']),summary=adminData(o.summary,adminJavaFields),exit=adminData(o.exit,['code','signal']);
  summary.privacyAdmin=adminData(summary.privacyAdmin,adminNestedFields);summary.cases=adminData(summary.cases,['PF04']);const node=adminNodeOutcome(o.setupOutcome);
  return !!(summaryShape(summary,'privacy-browser-admin-auth-mail')&&summary.adminSequenceObserved&&summary.tests===1&&summary.failed===0&&summary.skipped===0
    &&summary.complete&&summary.resourcesClosed&&summary.captureSafe&&!summary.cancelled&&summary.failureCode==='NONE'&&summary.cases.PF04==='PASS'
    &&summary.privacyAdmin.adminSequenceObserved&&['peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(k=>summary.privacyAdmin[k]===true)&&summary.privacyAdmin.helperHttp===0
    &&node.counts.functional===9&&node.counts.assertions===7&&node.counts.browser>=9&&node.counts.responses>=9&&exit.code===0&&exit.signal===null
    &&o.brokerReady&&o.stdinFinished===true&&o.stdinClosed===true);
}catch{return false;}}
export function __privacyAdminSequenceEligible(value,{candidate,state,setupParent}){
  try{if(typeof setupParent.gate==='function')setupParent.gate();}catch{return false;}
  return !!(candidate&&!state.cancelled&&!setupParent.failed&&value.cancelled===false&&value.nativeFailure===false&&value.timedOut===false&&value.unknownOutput===false
    &&value.cleanup?.verified===true&&value.direct?.registeredResourcesClosed===true&&value.dockerCleanup?.verified===true&&value.adminSourcesVerified===true&&value.stable===true
    &&value.reservation?.removalVerified===true&&value.reservation.fdClosed===true&&Array.isArray(value.reportFailures)&&value.reportFailures.length===0
    &&value.privacy?.verified===false&&value.privacy.scope==='OWNED_ADMIN_AUTH_MAIL_PARTIAL'&&value.privacy.reason==='ADMIN_SCOPE_NOT_GLOBAL_PRIVACY'
    &&value.privacy.sourceComplete===true&&value.privacy.kindsComplete===true&&value.privacy.captureComplete===true);
}
export function __reconcilePrivacyAdminSequence(value,observations,code){
  const eligible=code===1&&value.exitCode===1&&__privacyAdminSequenceEligible(value,observations);
  if(observations.setupParent.timedOut===true){value.timedOut=true;value.cancelled=true;value.exitCode=130;}
  value.adminSequenceObserved=value.adminSequenceObserved===true&&eligible;
  value.adminSourcesVerified=value.adminSourcesVerified===true&&eligible;
  value.passed=false;value.controlPassed=false;value.c3='INCOMPLETE';if(value.privacy)value.privacy.verified=false;return value.adminSequenceObserved;
}
export function __privacyAdminResult(value,observations){
  const eligible=value.adminSequenceObserved===true&&value.exitCode===1&&__privacyAdminSequenceEligible(value,observations);
  if(observations.setupParent.timedOut===true){value.timedOut=true;value.cancelled=true;value.exitCode=130;}
  if(observations.state.cancelled||value.cancelled||value.timedOut||value.exitCode===130||value.result==='CANCELLED'){
    value.adminSequenceObserved=false;value.adminSourcesVerified=false;value.cancelled=true;value.exitCode=130;return 'CANCELLED';
  }
  if(!eligible){value.adminSequenceObserved=false;value.adminSourcesVerified=false;return 'INCOMPLETO';}
  return 'INCOMPLETE_PRIVACY';}
export function __privacyAdminRuntimeBootstrap(value,expected){
  const e=adminData(expected,['controller','jvmCapability','run','operation','deadlineEpoch']);
  const jvm=privacySetupJvmBinding(e.controller,e.jvmCapability,'PREPARED');
  const frame=adminData(value,['schema','run','operation','nodeResource','jvmResource','caseId','stage','nonce','origin','deadlineEpoch']);
  // Select from genuine private capabilities, not a supplied PID/row/JSON ownership flag.
  const nodes=DirectResources.prototype.capabilities.call(e.controller).filter(cap=>cap!==e.jvmCapability
    &&DirectResources.prototype.binding.call(e.controller,cap).CRM_QA_CONTROL_RESOURCE===frame.nodeResource);
  if(nodes.length!==1)throw new Error('PRIVACY_ADMIN_RUNTIME_DATA');
  const node=privacySetupJvmBinding(e.controller,nodes[0],'BOUND');
  return privacyAdminBootstrap(frame,{run:e.run,operation:e.operation,nodeResource:node.CRM_QA_CONTROL_RESOURCE,jvmResource:jvm.CRM_QA_CONTROL_RESOURCE,deadlineEpoch:e.deadlineEpoch});
}
function adminData(value,keys) {
  if(!value||typeof value!=='object'||types.isProxy(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw new Error('PRIVACY_ADMIN_RUNTIME_DATA');
  const names=Reflect.ownKeys(value);if(names.length!==keys.length||names.some(key=>!keys.includes(key)))throw new Error('PRIVACY_ADMIN_RUNTIME_DATA');
  const copy=Object.create(null);for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!('value'in d))throw new Error('PRIVACY_ADMIN_RUNTIME_DATA');copy[key]=d.value;}return copy;
}
export function summaryShape(value, selector) {
  if(selector===contactSelector)return contactSummaryShape(value);
  if(typeof selector!=='string')return false;
  const sessionFlow=selector===sessionSelector,adminFlow=selector==='privacy-browser-admin-auth-mail',publicFlow=selector==='privacy-browser-public-auth-mail',build=selector==='privacy-browser-build-register-control',setup = selector === 'privacy-browser-auth-mail'||build, privacy = selector === 'privacy-browser-ready-control';
  const fields = ('schema selector tests failed skipped complete resourcesClosed captureSafe cancelled stage expectedStatus observedStatus failureCode failureLine failureCategory failureType failureBean cases passed'
    + (sessionFlow ? ' scope caseId controlPassed result c3 sessionSequenceObserved privacySession' : adminFlow ? ' scope caseId controlPassed result c3 adminSequenceObserved privacyAdmin' : publicFlow ? ' scope caseId controlPassed result c3 publicSequenceObserved privacyPublic' : build ? ' scope controlPassed result c3 javaInfrastructureObserved bootstrapStage privacyBuild' : setup ? ' scope controlPassed expectedIncomplete bootstrapStage privacySetup' : privacy ? ' scope privacyReady' : '')).split(' ').sort().join();
  if(sessionFlow)try{value=sessionData(value,sessionJavaFields);value.privacySession=sessionData(value.privacySession,sessionNestedFields);value.cases=sessionData(value.cases,['PF05']);
    if(!['failureCode','failureType','failureBean'].every(key=>typeof value[key]==='string'))return false;
  }catch{return false;}
  if(adminFlow)try{value=adminData(value,fields.split(','));value.privacyAdmin=adminData(value.privacyAdmin,['schema','scope','caseId','stage','result','c3','passed','controlPassed','adminSequenceObserved','peerEof','brokerClosed','backendClosed','registrySixKindsObserved','helperHttp']);
    value.cases=adminData(value.cases,['PF04']);if(!['failureCode','failureType','failureBean'].every(key=>typeof value[key]==='string'))return false;
  }catch{return false;}
  const stages = ['ADMISSION', 'MYSQL_FACTORY', 'MYSQL_START', 'SQL_IDENTITY', 'SMTP', 'SPRING_INITIALIZER', 'SPRING_START', 'READY', 'HTTP', 'ASSERTION'];
  const ids = (sessionFlow?sessionSelection:businessNativeSelections[selector])?.ids;
  return !!ids && value && Object.keys(value).sort().join() === fields && value.schema === 1 && value.selector === selector
    && ['tests', 'failed', 'skipped'].every(key => Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 64)
    && ['complete', 'resourcesClosed', 'captureSafe', 'cancelled', 'passed'].every(key => typeof value[key] === 'boolean')
    && (sessionFlow ? value.stage==='USER_SESSION' : adminFlow ? value.stage==='ADMIN_AUTH_MAIL' : publicFlow ? value.stage==='PUBLIC_AUTH_MAIL' : setup ? value.stage === 'FLOW_NOT_IMPLEMENTED' && stages.includes(value.bootstrapStage) : stages.includes(value.stage))
    && ['expectedStatus', 'observedStatus'].every(key => value[key] === 0 || Number.isInteger(value[key]) && value[key] >= 100 && value[key] <= 599)
    && /^(NONE|UNCLASSIFIED|UNRESOLVED_PLACEHOLDER|MISSING_(?:DataSourceProperties|JpaProperties|EntityManagerFactory|JavaMailSender|Clock)|BUSINESS_ASSERTION_FAILED|LOGBACK_INSTALL_INCOMPLETE|BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE|BUSINESS_SPRING_ADMISSION_REJECTED|BUSINESS_BEAN_ADMISSION_REJECTED|CRM_SCHEMA_[A-Za-z0-9_.-]{1,120})$/.test(value.failureCode)
    && ['NONE', 'BeanCreationException', 'NoSuchBeanDefinitionException', 'UnsatisfiedDependencyException', 'BeanDefinitionOverrideException', 'ConfigurationPropertiesBindException', 'BindException', 'IllegalStateException', 'IllegalArgumentException', 'PersistenceException', 'AnnotationException', 'MappingException', 'SchemaManagementException', 'FlywayException', 'SQLException', 'ClassNotFoundException'].includes(value.failureType)
    && ['NONE', 'entityManagerFactory', 'flyway', 'flywayInitializer', 'dataSource', 'mailSender', 'jwtService', 'securityConfig', 'jwtDecoder', 'authService', 'emailVerificationService', 'migrationEnvironmentGate', 'checkedMysqlMigration'].includes(value.failureBean)
    && Number.isInteger(value.failureLine) && value.failureLine >= 0 && value.failureLine <= 10000
    && Number.isInteger(value.failureCategory) && value.failureCategory >= 0 && value.failureCategory <= 3
    && value.cases && Object.keys(value.cases).join() === ids.join() && Object.values(value.cases).every(status => ['PASS', 'FAIL', 'MISSING'].includes(status))
    && (!sessionFlow || value.scope==='OWNED_USER_SESSION_PARTIAL'&&value.caseId==='SESSION'&&value.passed===false&&value.controlPassed===false&&value.result==='INCOMPLETE_PRIVACY'&&value.c3==='INCOMPLETE'
      &&typeof value.sessionSequenceObserved==='boolean'&&['schema','scope','caseId','stage','result','c3','passed','controlPassed','sessionSequenceObserved'].every(key=>value.privacySession[key]===value[key])
      &&['peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(key=>typeof value.privacySession[key]==='boolean')
      &&Number.isSafeInteger(value.privacySession.helperHttp)&&value.privacySession.helperHttp>=0&&value.privacySession.helperHttp<=2147483647)
    && (!adminFlow || value.scope==='OWNED_ADMIN_AUTH_MAIL_PARTIAL'&&value.caseId==='AUTH_MAIL'&&value.passed===false&&value.controlPassed===false&&value.result==='INCOMPLETE_PRIVACY'&&value.c3==='INCOMPLETE'
      &&typeof value.adminSequenceObserved==='boolean'&&['schema','scope','caseId','stage','result','c3','passed','controlPassed','adminSequenceObserved'].every(key=>value.privacyAdmin[key]===value[key])
      &&['peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(key=>typeof value.privacyAdmin[key]==='boolean')
      &&Number.isSafeInteger(value.privacyAdmin.helperHttp)&&value.privacyAdmin.helperHttp>=0&&value.privacyAdmin.helperHttp<=2147483647)
    && (!publicFlow || value.scope==='OWNED_PUBLIC_AUTH_MAIL_PARTIAL'&&value.caseId==='AUTH_MAIL'&&value.passed===false&&value.controlPassed===false
      &&value.result==='INCOMPLETE_PRIVACY'&&value.c3==='INCOMPLETE'&&typeof value.publicSequenceObserved==='boolean'&&value.privacyPublic
      &&Object.keys(value.privacyPublic).sort().join()==='backendClosed,brokerClosed,c3,caseId,controlPassed,helperHttp,passed,peerEof,publicSequenceObserved,result,schema,scope,stage'
      &&['schema','scope','caseId','stage','result','c3','passed','controlPassed','publicSequenceObserved'].every(key=>value.privacyPublic[key]===value[key])
      &&['peerEof','brokerClosed','backendClosed'].every(key=>typeof value.privacyPublic[key]==='boolean')
      &&Number.isSafeInteger(value.privacyPublic.helperHttp)&&value.privacyPublic.helperHttp>=0&&value.privacyPublic.helperHttp<=2147483647)
    && (!build || value.scope==='BUILD_REGISTER_INFRA_NOT_AUTH_MAIL'&&value.passed===false&&value.controlPassed===false&&value.result==='INCOMPLETE_PRIVACY'&&value.c3==='INCOMPLETE'
      &&typeof value.javaInfrastructureObserved==='boolean'&&value.privacyBuild&&Object.keys(value.privacyBuild).sort().join()==='backendClosed,brokerClosed,functionalRegistrations,inputs,peerEof,phaseObserved,tokenRegistrations'
      &&Number.isInteger(value.privacyBuild.inputs)&&value.privacyBuild.inputs>=0&&value.privacyBuild.inputs<=3&&value.privacyBuild.tokenRegistrations===0&&value.privacyBuild.functionalRegistrations===0
      &&['backendClosed','brokerClosed','peerEof','phaseObserved'].every(key=>typeof value.privacyBuild[key]==='boolean'))
    && (!setup || build || value.scope === 'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL' && value.passed === false
      && ['controlPassed','expectedIncomplete'].every(key => typeof value[key] === 'boolean') && value.privacySetup
      && Object.keys(value.privacySetup).sort().join() === 'backendClosed,brokerClosed,functionalRegistrations,peerEof,setupObserved'
      && value.privacySetup.functionalRegistrations === 0
      && ['backendClosed','brokerClosed','peerEof','setupObserved'].every(key => typeof value.privacySetup[key] === 'boolean'))
    && (!privacy || value.scope === 'PRIVACY_BACKEND_BROKER_READY_NOT_E2B' && value.privacyReady
      && Object.keys(value.privacyReady).sort().join() === 'backendClosed,brokerClosed,fixtureHttp,graphObserved,manualHttp,nodeRequests,originClosed,registered'
      && ['manualHttp','fixtureHttp','nodeRequests','registered'].every(key => Number.isInteger(value.privacyReady[key]) && value.privacyReady[key] >= 0 && value.privacyReady[key] <= 6)
      && ['backendClosed','brokerClosed','graphObserved','originClosed'].every(key => typeof value.privacyReady[key] === 'boolean'));
}
async function postExitDocker(env, run, sessions, resources, auxiliaries) {
  let forced = false;
  const remaining = () => [...new Set([...sessions].flatMap(session => [
    ...docker(['ps', '-aq', '--no-trunc', '--filter', `label=org.testcontainers.sessionId=${session}`], env).split(/\r?\n/),
    ...docker(['ps', '-aq', '--no-trunc', '--filter', `name=^/testcontainers-ryuk-${session}$`], env).split(/\r?\n/),
  ]).filter(Boolean))];
  const deadline = Date.now() + 15000;
  while (remaining().length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 250));
  for (const id of remaining()) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('BUSINESS_CLEANUP_ID_INVALID');
    const item = JSON.parse(docker(['inspect', id], env))[0];
    const auxiliarySession = auxiliaries.get(id);
    if (!sessions.has(item.Config.Labels['org.testcontainers.sessionId']) && !(auxiliarySession && sessions.has(auxiliarySession)
      && item.Name === `/testcontainers-ryuk-${auxiliarySession}` && item.Config.Labels['org.testcontainers.ryuk'] === 'true')) throw new Error('BUSINESS_CLEANUP_SESSION_CHANGED');
    // Native root has exited. Reclaim only resources attributed to its observed session, never prune.
    docker(['rm', '-fv', id], env); forced = true;
  }
  const volumes = [...new Set([...resources.values()].flatMap(value => value.volumes))];
  const allVolumes = docker(['volume', 'ls', '--format', '{{.Name}}'], env).split(/\r?\n/);
  const residue = volumes.filter(volume => allVolumes.includes(volume));
  const networks = [...sessions].flatMap(session => docker(['network', 'ls', '-q', '--filter', `label=org.testcontainers.sessionId=${session}`], env).split(/\r?\n/).filter(Boolean));
  return { verified: sessions.size > 0 && auxiliaries.size > 0 && remaining().length === 0 && residue.length === 0 && networks.length === 0 && !forced,
    forced, remainingVolumes: residue.length, remainingNetworks: networks.length, observedResources: resources.size, observedAuxiliaries: auxiliaries.size };
}
async function withReservation(action) {
  const file = await owned(path.join(root, 'reports', 'qa-reservation.lock'));
  const handle = await open(file, 'wx');
  const identity = await handle.stat();
  let released = false;
  const release = async () => { released = true; await releaseReservation(handle, file, identity); };
  try {
    await handle.writeFile(JSON.stringify({ runId: `business-${randomUUID()}`, pid: process.pid }));
    return await action(release);
  } finally { if (!released) await release(); }
}
export async function runBusinessControls(javaHome, selector = 'fixture-controls') {
  if (!Object.hasOwn(businessNativeSelections, selector) || !selector.startsWith('fixture-')) throw new Error('BUSINESS_CONTROL_SELECTOR_REJECTED');
  return withReservation(release => runSelection(javaHome, selector, null, release));
}
const firstBusinessSelectors = Object.freeze(['business-api','business-session-api','business-confirmation-api','business-contact-users-api']);
export function businessBatchPlan(selection) {
  if (!['FULL','FIRST','REMAINDER'].includes(selection)) throw new Error('BUSINESS_BATCH_SELECTION_REJECTED');
  const all = Object.keys(businessNativeSelections).filter(selector => selector.startsWith('business-') && selector.endsWith('api'));
  if (!firstBusinessSelectors.every(selector => all.includes(selector))) throw new Error('BUSINESS_BATCH_INVENTORY_CHANGED');
  const selectors = all.filter(selector => selection === 'FULL' || (selection === 'FIRST') === firstBusinessSelectors.includes(selector))
    .sort((left,right)=>Number(left==='business-uniqueness-api')-Number(right==='business-uniqueness-api'));
  return Object.freeze({ selection, selectors: Object.freeze(selectors) });
}
export function runBusinessApi(javaHome,dockerOptions={}) {return runBusinessApiSelection(javaHome,dockerOptions,'FULL');}
export function runBusinessApiFirst(javaHome,dockerOptions={}) {return runBusinessApiSelection(javaHome,dockerOptions,'FIRST');}
export function runBusinessApiRest(javaHome,dockerOptions={}) {return runBusinessApiSelection(javaHome,dockerOptions,'REMAINDER');}
async function runBusinessApiSelection(javaHome, dockerOptions, selection) {
  const plan = businessBatchPlan(selection);
  return withReservation(async release => {
    const controls = await runSelection(javaHome, 'fixture-controls', null, undefined, dockerOptions);
    if (!controls.passed) throw new Error('BUSINESS_NATIVE_CONTROLS_FAILED');
    const stop = await runSelection(javaHome, 'fixture-stop-control', controls, undefined, dockerOptions);
    if (!stop.passed) throw new Error('BUSINESS_BOUND_STOP_NOT_VERIFIED');
    controls.stopRun = stop.run;
    const restartStop = await runSelection(javaHome, 'fixture-restart-stop-control', controls, undefined, dockerOptions);
    if (!restartStop.passed) throw new Error('BUSINESS_BOUND_RESTART_STOP_NOT_VERIFIED');
    controls.restartStopRun = restartStop.run;
    // This receipt is the actual result of the closed child above, not a JSON/ready flag input.
    const groups = [];
    const selectors = plan.selectors;
    for (const selector of selectors) {
      const evidence = await runSelection(javaHome, selector, controls, undefined, dockerOptions);
      groups.push(evidence);
      // Assertion failures do not prevent independent groups after verified physical cleanup.
      // An incomplete resource/capture or changed source DOES prevent another fixture.
      if (!evidence.cleanup?.verified || !evidence.dockerCleanup?.verified || !evidence.privacy?.verified || !evidence.stable || evidence.cancelled) break;
    }
    await release(); // Do not persist an aggregate PASS before the batch reservation is released.
    const aggregate = { schema: 1, scope: 'API_MYSQL_CLOSED_GROUPS_NOT_BROWSER_OR_GLOBAL_ACCEPTANCE',selection:plan.selection, reservationReleased: true,
      passed: groups.length === selectors.length && groups.every(group => group.passed),
      tests: groups.reduce((count, group) => count + (group.summary?.tests ?? 0), 0),
      groups: groups.map(group => ({ selector: group.selector, run: group.run, passed: group.passed, sourceSha256: group.source.sha256 })),
      controls: { run: controls.run, stopRun: controls.stopRun, restartStopRun: controls.restartStopRun } };
    const report = await owned(path.join(root, 'reports', 'crm054-api', `batch-${randomUUID()}.json`));
    await writeFile(report, JSON.stringify(aggregate, null, 2) + '\n', { flag: 'wx' });
    const command = selection === 'FIRST' ? 'business-api-first' : selection === 'REMAINDER' ? 'business-api-rest' : 'business-api';
    console.log(`CRM-054 ${command} groups=${groups.length}/${selectors.length} tests=${aggregate.tests} result=${aggregate.passed ? 'PASS' : 'FAIL_OR_INCOMPLETE'} report=${path.relative(root, report)}`);
    return aggregate;
  });
}
/** Closed infrastructure selection only, no browser/CLI route and no historical controls JSON as authority. */
export async function runPrivacyBrowserReady(javaHome, dockerOptions = {}) {
  return runPrivacyBrowserSelection(javaHome, 'privacy-browser-ready-control', dockerOptions);
}
/** Programmatic PF01 infrastructure only. No CLI, UI build or AUTH_MAIL acceptance. */
export function runPrivacyBrowserSetup(javaHome, dockerOptions = {}) {
  return retainPrivacyBrowserLifetime(runPrivacyBrowserSelection(javaHome, 'privacy-browser-auth-mail', dockerOptions));
}
/** PF02 infrastructure only. Privacy remains incomplete and cannot yield root/control PASS. */
export function runPrivacyBrowserBuildRegistration(javaHome,dockerOptions={}){
  return retainPrivacyBrowserLifetime(runPrivacyBrowserSelection(javaHome,'privacy-browser-build-register-control',dockerOptions));
}
/** Programmatic PF03 only. Adapter is loaded only on this path, never during legacy imports/tests. */
export function runPrivacyBrowserPublicAuthMail(javaHome,dockerOptions={}) {
  return retainPrivacyBrowserLifetime(runPrivacyBrowserSelection(javaHome,'privacy-browser-public-auth-mail',dockerOptions));
}
/** Programmatic PF04 only. No CLI route; global privacy remains incomplete even after this scope's full6 check. */
export function runPrivacyBrowserAdminAuthMail(javaHome,dockerOptions={}) {
  return retainPrivacyBrowserLifetime(runPrivacyBrowserSelection(javaHome,'privacy-browser-admin-auth-mail',dockerOptions));
}
async function runPrivacyBrowserSelection(javaHome, selector, dockerOptions) {
  requireProcessEffectsActive();
  if (process.versions.node !== '24.14.1' || typeof javaHome !== 'string' || !path.isAbsolute(javaHome)) throw new Error('PRIVACY_READY_RUNTIME_REQUIRED');
  await javaPreflight(javaHome, { env: environment(javaHome, 'privacy-ready-admission') }); // Before Docker, reservation or native actors.
  const owner = new ReservationOwner(), file = await owned(path.join(root, 'reports', 'qa-reservation.lock'));
  try { await owner.acquire(open, file); } catch { throw new Error('PRIVACY_READY_RESERVATION_REJECTED'); }
  try {
    return await runSelection(javaHome, selector, null, async evidence => {
      const safe = !evidence.nativeFailure && !!evidence.exit && evidence.exit.signal === null
        && evidence.cleanup?.verified && evidence.dockerCleanup?.verified && evidence.direct?.resources.every(resource => resource.disposed);
      try { await owner.release(safe, (handle, identity) => releaseReservation(handle, file, identity)); }
      finally { evidence.reservation = owner.snapshot(); }
    }, dockerOptions);
  } finally { await owner.close(); } // A preflight/unknown failure retains the reservation, never guesses zero actors from a thrown call.
}
export async function runBusinessBrowser(javaHome,dockerOptions={}) {
  return withReservation(async release=>{
    const controls=await runSelection(javaHome,'fixture-controls',null,undefined,dockerOptions);
    if(!controls.passed)throw new Error('BUSINESS_NATIVE_CONTROLS_FAILED');
    const stop=await runSelection(javaHome,'fixture-stop-control',controls,undefined,dockerOptions);
    if(!stop.passed)throw new Error('BUSINESS_BOUND_STOP_NOT_VERIFIED');controls.stopRun=stop.run;
    const restart=await runSelection(javaHome,'fixture-restart-stop-control',controls,undefined,dockerOptions);
    if(!restart.passed)throw new Error('BUSINESS_BOUND_RESTART_STOP_NOT_VERIFIED');controls.restartStopRun=restart.run;
    const failure=await runSelection(javaHome,'business-browser-failure-control',controls,undefined,dockerOptions,'B3');
    if(!failure.passed)throw new Error('BUSINESS_BROWSER_FAILURE_CONTROL_NOT_VERIFIED');controls.browserFailureRun=failure.run;
    const cancellation=await runSelection(javaHome,'business-browser-cancel-control',controls,undefined,dockerOptions,'B3');
    if(!cancellation.passed)throw new Error('BUSINESS_BROWSER_CANCEL_CONTROL_NOT_VERIFIED');controls.browserCancelRun=cancellation.run;
    const groups=[];
    for(const caseId of businessBrowserCases) {
      const group=await runSelection(javaHome,'business-browser-fixture',controls,undefined,dockerOptions,caseId);groups.push(group);
      if(!group.cleanup?.verified||!group.dockerCleanup?.verified||!group.privacy?.verified||!group.stable||group.cancelled)break;
    }
    await release();
    const aggregate={schema:1,scope:'REAL_CHROMIUM_API_MYSQL_SMTP_NOT_MOCK_OR_H2',reservationReleased:true,
      passed:groups.length===businessBrowserCases.length&&groups.every(group=>group.passed),
      cases:groups.map(group=>({id:group.browserCase,run:group.run,passed:group.passed,sourceSha256:group.source.sha256})),
      controls:{run:controls.run,stopRun:controls.stopRun,restartStopRun:controls.restartStopRun,browserFailureRun:controls.browserFailureRun,browserCancelRun:controls.browserCancelRun}};
    const report=await owned(path.join(root,'reports','crm054-browser',`batch-${randomUUID()}.json`));
    await mkdir(path.dirname(report),{recursive:true});await writeFile(report,JSON.stringify(aggregate,null,2)+'\n',{flag:'wx'});
    console.log(`CRM-054 business-browser cases=${groups.length}/6 result=${aggregate.passed?'PASS':'FAIL_OR_INCOMPLETE'} report=${path.relative(root,report)}`);
    return aggregate;
  });
}
async function runSelection(javaHome, selector, controls = null, release = async () => {}, dockerOptions = {}, browserCase = null) {
  if (!Object.hasOwn(businessNativeSelections, selector)
      || selector.startsWith('business-') && !(controls?.passed && controls.stopRun && controls.restartStopRun)) throw new Error('BUSINESS_CONTROL_SELECTOR_REJECTED');
  const isBrowser=selector.startsWith('business-browser-');
  const privacyAdmin=selector==='privacy-browser-admin-auth-mail';
  const privacyPublic=selector==='privacy-browser-public-auth-mail';
  // Parallel entry/adapter preparation must not become a prerequisite of PF00/PF01/PF02 imports.
  const startPublic=privacyPublic?(await import('./qa-privacy-browser-public-child.mjs')).startPrivacyBrowserPublicChild:null;
  const startAdmin=privacyAdmin?(await import('./qa-privacy-browser-admin-child.mjs')).startPrivacyBrowserAdminChild:null;
  const privacyBuild=selector==='privacy-browser-build-register-control';
  const privacySetup=selector==='privacy-browser-auth-mail'||privacyBuild||privacyPublic||privacyAdmin;
  const privacyReady=selector==='privacy-browser-ready-control'||privacySetup;
  if(isBrowser!==businessBrowserCases.includes(browserCase))throw new Error('BUSINESS_BROWSER_SELECTION_REJECTED');
  const browserControl=selector==='business-browser-failure-control'?'FAILURE':selector==='business-browser-cancel-control'?'CANCEL':'NONE';
  if(selector==='business-browser-fixture'&&!(controls.browserFailureRun&&controls.browserCancelRun))throw new Error('BUSINESS_BROWSER_CONTROLS_REQUIRED');
  const run = `${new Date().toISOString().replace(/[^0-9]/g, '')}-${randomUUID()}`;
  const directory = await owned(path.join(root, 'reports', privacySetup?'privacy-browser':privacyReady?'privacy-browser-ready':browserCase?'crm054-browser':selector.startsWith('business-') ? 'crm054-api' : 'crm054-controls', run));
  await mkdir(directory, { recursive: true });
  const env = environment(javaHome, run);
  for (const key of Object.keys(env)) if (/^(DOCKER|TESTCONTAINERS)_/.test(key)) delete env[key];
  const endpoint = docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], env);
  let runnerMounts, runnerId;
  if (dockerOptions.hostAlias || dockerOptions.socketOverride) {
    if (process.platform !== 'linux' || !endpoint.startsWith('unix:///')) throw new Error('BUSINESS_LINUX_ROUTE_REJECTED');
    const own = JSON.parse(docker(['inspect', hostname()], env))[0];
    if (!/^[a-f0-9]{64}$/.test(own.Id) || !own.Id.startsWith(hostname()) || own.Config.Hostname !== hostname()
        || own.Config.Labels?.['crm.qa.runner'] !== 'CRM-048') throw new Error('BUSINESS_LINUX_RUNNER_REJECTED');
    runnerMounts = await Promise.all(own.Mounts.map(async mount=>{try{return {...mount,Destination:await realpath(mount.Destination)};}catch{return mount;}})); runnerId = own.Id;
    if (!dockerOptions.socketOverride) throw new Error('BUSINESS_LINUX_SOCKET_REQUIRED');
    mappedSocketOverride(await realpath(endpoint.slice('unix://'.length)), dockerOptions.socketOverride, runnerMounts);
  }
  const selection = await validateDockerSelection(endpoint, { ...dockerOptions, hostAlias: dockerOptions.hostAlias || '127.0.0.1', runnerMounts });
  if(runnerId)selection.socketOverride=dockerOptions.socketOverride; // Host-side namespace, already matched to own physical socket mount.
  env.DOCKER_HOST = selection.endpoint;
  env.CRM_QA_DOCKER_ROUTE_HOST = env.TESTCONTAINERS_HOST_OVERRIDE = selection.routeHost;
  if(selection.socketOverride) env.TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE = selection.socketOverride;
  if(runnerId) env.CRM_QA_DOCKER_RUNNER_ID = runnerId;
  env.TESTCONTAINERS_RYUK_DISABLED = 'false';
  env.CRM_QA_DOCKER_ID = docker(['info', '--format', '{{.ID}}'], env);
  env.CRM_QA_BUSINESS_OPERATION = randomUUID();
  const image = docker(['image', 'inspect', 'mysql:8.0.36', '--format', '{{.Id}}'], env);
  if (image !== 'sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964') throw new Error('BUSINESS_MYSQL_IMAGE_CHANGED');
  const minimumApi = docker(['version', '--format', '{{.Server.MinAPIVersion}}'], env);
  if (!/^1\.\d+$/.test(minimumApi)) throw new Error('BUSINESS_DOCKER_MIN_API_UNOBSERVED');
  env.TEMP = env.TMP = env.TMPDIR = directory;
  const java = path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  const launcher = probeJavaLauncher(java, env);
  const tool = businessCompilationCommand();
  const compilation = spawnSync(tool.executable, tool.args, { cwd: backend, env, windowsHide: true, windowsVerbatimArguments: tool.windowsVerbatimArguments, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
  for (const line of `${compilation.stdout ?? ''}\n${compilation.stderr ?? ''}`.split(/\r?\n/)) { const safe = safeLine(line); if (safe) console.log(safe); }
  if (compilation.error || compilation.status !== 0) throw new Error('BUSINESS_COMPILATION_FAILED');
  const before = await sourceSnapshot();
  if (controls && controls.source.sha256 !== before.sha256) throw new Error('BUSINESS_SOURCE_CHANGED_AFTER_CONTROLS');
  const compiled = await Promise.all(['classes', 'test-classes'].map(name => treeDigest(path.join(backend, 'target', name))));
  const dependencies = (await readFile(path.join(backend, 'target', 'qa-classpath.txt'), 'utf8')).trim().split(path.delimiter).filter(file => !/[\\/]spring-dotenv[\\/]/.test(file));
  if (privacyReady && (dependencies.length !== 151 || new Set(dependencies).size !== 151 || dependencies.some(file => !path.isAbsolute(file)))) throw new Error('PRIVACY_READY_CLASSPATH_CHANGED');
  const dependencyBindings = privacyReady ? await Promise.all(dependencies.map(async file => ({ file: await owned(file), sha256: await shaFile(await owned(file)) }))) : null;
  const classpath = [path.join(backend, 'target', 'test-classes'), path.join(backend, 'target', 'classes'), ...dependencies].join(path.delimiter);
  const admission = selector === 'fixture-controls' || privacyReady ? await runBusinessAdmission({ java, env, launcher, classpath, directory }) : null;
  if (admission && !admission.passed) throw new Error('BUSINESS_ADMISSION_CONTROLS_FAILED');
  const argumentFile = await writeJavaArguments(path.join(directory, 'arguments'), [
    '-Dspring.dotenv.enabled=false', '-Dspring.devtools.restart.enabled=false', `-Dapi.version=${minimumApi}`,
    `-Duser.home=${directory}`, `-Djava.io.tmpdir=${directory}`, '-cp', classpath,
    'com.Guimero.GestionTotal.BusinessFixtureMain', selector,
  ], launcher);
  const controller = new DirectResources({ runId: run, guard: owned, checkoutRoot: root });
  const capability = await controller.prepare(path.join(directory, 'control.ctl'));
  const state = cancellationState();
  let unknown=false,timedOut=false,cancelled=false;
  let browser=null,browserOutcome=null,brokerReady=null,setupNode=null,setupBootstrap=null,setupOutcome=null;
  const setupParent=privacySetup?__createPrivacySetupParent({controller,capability,argumentFile,state,selector,
    startNode:deadlineEpoch=>(privacyAdmin?startAdmin:privacyPublic?startPublic:privacyBuild?startPrivacyBrowserBuildChild:startPrivacyBrowserE2BChild)({controller,directory,env,run,operation:env.CRM_QA_BUSINESS_OPERATION,jvmCapability:capability,...(privacyPublic||privacyAdmin?{deadlineEpoch}:{})}),
    nodeObservation:outcome=>privacyAdmin?__privacyAdminNodeObserved(outcome):privacyPublic?__privacyPublicNodeObserved(outcome):privacyBuild?outcome?.infrastructureObserved===true:outcome?.controlPassed===true,
    changed:kind=>{if(kind==='timedOut')timedOut=true;else if(kind==='cancelled')cancelled=true;else unknown=true;},
    incident:phase=>console.error(`INCIDENCIA: privacy setup ${phase}; admissions sealed, independent cooperative closure only, no raw diagnostic.`),
  }):null;
  if(privacySetup) {
    // JVM control is PREPARED, but no JVM exists until the distinct Node FD/503 bootstrap is observed.
    try {
       const prepared=await setupParent.prepareNode();setupNode=prepared.node;setupBootstrap=prepared.bootstrap;
       if(privacyAdmin)setupBootstrap=__privacyAdminRuntimeBootstrap(setupBootstrap,{controller,jvmCapability:capability,run,operation:env.CRM_QA_BUSINESS_OPERATION,deadlineEpoch:setupParent.deadlineAt});
    } catch {
      console.error('INCIDENCIA: privacy Node bootstrap failed/incomplete before JVM launch; closing known references, reservation retained.');
      await setupParent.rollback(); // Does not disarm supervision while physical settlement is unknown.
      throw new Error('PRIVACY_SETUP_NODE_PREPARATION_FAILED');
    }
  }
  if(browserCase) {
    try {browser=await startBusinessBrowserChild({controller,directory,env,run,operation:env.CRM_QA_BUSINESS_OPERATION,
      resource:controller.binding(capability).CRM_QA_CONTROL_RESOURCE,caseId:browserCase,controlMode:browserControl});}
    catch(error) {
      console.error(`INCIDENCIA: ${browserCase} browser prerequisite/copy/control failed before JVM fixture; no automatic retry.`);
      await controller.dispose(capability);await argumentFile.close();
      const evidence={schema:1,run,selector,browserCase,passed:false,result:'INCOMPLETO',source:before,preparationFailed:true,browser:error.browserEvidence??null,
        failureCode:/^BUSINESS_[A-Z0-9_]+$/.test(error.message||'')?error.message:'BUSINESS_BROWSER_PREPARATION_UNCLASSIFIED',direct:controller.summary()};
      await writeFile(path.join(directory,'summary.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});await release();return evidence;
    }
  }
  const sessions = new Set(), resources = new Map(), auxiliaries = new Map();
  let summary = null, stderrBytes = 0, stdoutBytes = 0, buffer = '';
  const races = [];
  const negativeDatabaseObservations=[];
  const captureFailures=[];
  const routes=[];
  const original = privacySetup ? new OriginalOutputCapture(8388608) : null;
  const eof = {stdout:false,stderr:false};
  let stdinFinished=false,stdinClosed=false;
  let probeStopRequest = null, probeStopAccepted = false;
  const startedAt = privacySetup?setupParent.startedAt:Date.now();
  const rejectSetup=()=>{
    unknown=true;
    setupParent?.reject();
  };
  let child;
  const launchJvm=privacySetup?setupParent.launchJvm:(create,install)=>controller.launch(capability,create,install);
  try {child = await launchJvm(binding => spawn(java, [`@${argumentFile.file}`], { cwd: backend, env: { ...env, ...binding }, windowsHide: true, stdio: [browser||privacySetup?'pipe':'ignore', 'pipe', 'pipe'] }), (process, acknowledge) => {
    const line = value => {
      if(privacySetup&&value.startsWith('CRM_QA_CONTROL ')) {
        if(!privacyJvmControl(value,process.pid,acknowledge))rejectSetup();
        return;
      }
      if (acknowledge(value)) return;
      const route=value.match(/^CRM_QA_BUSINESS_ROUTE run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) container=([a-f0-9]{64}) host=([A-Za-z0-9.-]{1,253}) mapped=([1-9][0-9]{0,4}) jdbc=([1-9][0-9]{0,4})$/);
      if(route&&route[1]===run&&route[2]===env.CRM_QA_BUSINESS_OPERATION&&route[3]===controller.binding(capability).CRM_QA_CONTROL_RESOURCE&&resources.has(route[4])&&route[5]===selection.routeHost&&+route[6]<=65535&&+route[7]<=65535&&!routes.some(item=>item.container===route[4])){
        routes.push({container:route[4],host:route[5],mapped:+route[6],jdbc:+route[7],relay:route[6]!==route[7]});return;
      }
      const captureFailure=value.match(/^CRM_QA_BUSINESS_CAPTURE run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) sink=(LOGBACK|MAIL_DEBUG) state=(LEAK|INCOMPLETE) kinds=([0-9]|[1-5][0-9]|6[0-3]) sqlErrors=([0-9]|[1-9][0-9]|100)$/);
      if(captureFailure&&captureFailure[1]===run&&captureFailure[2]===env.CRM_QA_BUSINESS_OPERATION&&captureFailure[3]===controller.binding(capability).CRM_QA_CONTROL_RESOURCE&&captureFailures.length<8){
        captureFailures.push({sink:captureFailure[4],state:captureFailure[5],kinds:+captureFailure[6],sqlErrors:+captureFailure[7]});
        console.error(`INCIDENCIA: original ${captureFailure[4]} capture ${captureFailure[5]}; kindsMask=${captureFailure[6]} SQLerrorEvents=${captureFailure[7]}, no original value forwarded.`);
        if(privacySetup)rejectSetup();return;
      }
      const broker=value.match(/^CRM_QA_BUSINESS_BROKER run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) port=([1-9][0-9]{0,4}) session=([a-f0-9-]{36})$/);
      if(broker&&privacySetup&&!brokerReady) {
        // This callback belongs to the original launched JVM stdout, not an IPC/caller-supplied port.
        try {
          if(unknown)throw new Error();setupParent.gate();
          const binding=privacySetupJvmBinding(controller,capability,'BOUND');
          if(broker[1]!==run||broker[2]!==env.CRM_QA_BUSINESS_OPERATION||broker[3]!==binding.CRM_QA_CONTROL_RESOURCE)throw new Error();
          brokerReady=setupParent.admit(()=>setupNode.handoffPeer({run:broker[1],operation:broker[2],resource:broker[3],port:+broker[4],session:broker[5]},capability))
            .catch(rejectSetup);
          return;
        }catch{rejectSetup();return;}
      }
      if(broker&&browser&&broker[1]===run&&broker[2]===env.CRM_QA_BUSINESS_OPERATION&&broker[3]===controller.binding(capability).CRM_QA_CONTROL_RESOURCE&&+broker[4]<=65535&&!brokerReady) {
        brokerReady=browser.ready({port:+broker[4],session:broker[5]}).catch(()=>{unknown=true;});return;
      }
      const race = value.match(/^CRM_QA_BUSINESS_RACE run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) case=(CA0[1-5]) left=([1-5][0-9]{2}) right=([1-5][0-9]{2}) rows=([0-9]|1[0-9]|20) orphans=([0-9]|1[0-9]|20) state=([0-3])$/);
      if (race && race[1] === run && race[2] === env.CRM_QA_BUSINESS_OPERATION && race[3] === controller.binding(capability).CRM_QA_CONTROL_RESOURCE
          && businessNativeSelections[selector].ids.includes(race[4]) && !races.some(row => row.id === race[4])) {
        races.push({ id: race[4], left: +race[5], right: +race[6], rows: +race[7], orphans: +race[8], state: +race[9] });
        if (+race[5] >= 500 || +race[6] >= 500) console.error(`INCIDENCIA: ${race[4]} returned unexpected HTTP 5xx; safe DB counters retained, not business PASS.`);
        return;
      }
      let match = value.match(/^CRM_QA_BUSINESS_OUTPUT schema=1 run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) event=([A-Z_]+)$/);
      if (match && match[1] === run && match[2] === env.CRM_QA_BUSINESS_OPERATION && match[3] === controller.binding(capability).CRM_QA_CONTROL_RESOURCE) {
        if(['NEGATIVE_DB_PRESERVED','NEGATIVE_DB_CHANGED'].includes(match[4])) {
          if(negativeDatabaseObservations.length>=6){unknown=true;return;}
          negativeDatabaseObservations.push({preserved:match[4]==='NEGATIVE_DB_PRESERVED'});
        }
        if (match[4] === 'STOP_PROBE_READY' && businessNativeSelections[selector].cancellation) {
          if (probeStopRequest) { unknown = true; return; }
          probeStopRequest = controller.stop(capability).then(result => { probeStopAccepted = result.accepted === true; }, () => { unknown = true; });
        }
        return;
      }
      match = value.match(/^CRM_QA_BUSINESS_SESSION run=([a-z0-9-]+) session=([a-f0-9-]{36})$/);
      if (match && match[1] === run) { sessions.add(match[2]); return; }
      match = value.match(/^CRM_QA_BUSINESS_AUXILIARY run=([a-z0-9-]+) container=([a-f0-9]{64}) session=([a-f0-9-]{36}) kind=RYUK$/);
      if (match && match[1] === run && sessions.has(match[3])) { auxiliaries.set(match[2], match[3]); return; }
      match = value.match(/^CRM_QA_BUSINESS_RESOURCE run=([a-z0-9-]+) container=([a-f0-9]{64}) session=([a-f0-9-]{36}) volumes=(none|[a-f0-9]{64}) phase=(CREATED|INVENTORIED|STARTING|CLOSED)$/);
      if (match && match[1] === run && sessions.has(match[3])) { resources.set(match[2], { session: match[3], volumes: match[4] === 'none' ? [] : [match[4]], phase: match[5] }); return; }
      if (value.startsWith('CRM_QA_BUSINESS_END ') && summary === null) {
        try { const parsed = JSON.parse(value.slice('CRM_QA_BUSINESS_END '.length)); if (summaryShape(parsed, selector)) { summary = parsed; return; } } catch { /* no raw fallback */ }
      }
      if(privacySetup)rejectSetup();else unknown = true;
    };
    const stdoutReader = text => {
      stdoutBytes += Buffer.byteLength(text);
      if (stdoutBytes > 65536) { if(privacySetup)rejectSetup();else unknown = true; return; }
      buffer += text;
      for (let end; (end = buffer.indexOf('\n')) >= 0;) { const value = buffer.slice(0, end).replace(/\r$/, ''); buffer = buffer.slice(end + 1); line(value); }
      if (buffer.length > 8192) { if(privacySetup)rejectSetup();else unknown = true; buffer = ''; }
    };
    const install = action => { if(!privacyReady){action();return;}try{action();}catch{if(privacySetup)rejectSetup();else{unknown=true;void controller.stop(capability).catch(()=>{});}} };
    if(privacySetup) {
      for(const channel of ['stdout','stderr']) {
        install(()=>process[channel].on('data',bytes=>{try{const text=original.write(channel,bytes);if(channel==='stdout')stdoutReader(text);else{stderrBytes+=bytes.length;if(bytes.length)rejectSetup();}}catch{rejectSetup();}}));
        install(()=>process[channel].once('end',()=>{eof[channel]=true;try{if(original.end(channel))rejectSetup();}catch{rejectSetup();}}));
      }
    }else{
      install(()=>process.stdout.setEncoding('utf8'));install(()=>process.stdout.on('data',stdoutReader));
      install(()=>process.stderr.on('data', bytes => { stderrBytes += bytes.length; }));
    }
    if(privacyReady)for(const channel of ['stdout','stderr'])install(()=>process[channel].on('error',()=>{if(privacySetup)rejectSetup();else{unknown=true;void controller.stop(capability).catch(()=>{});}}));
  });}catch(error){
    if(privacySetup){
      console.error('INCIDENCIA: privacy JVM launch/observer failed; cooperative stop of both known roots requested, no retry.');
      await setupParent.rollback();
      throw new Error('PRIVACY_SETUP_JVM_LAUNCH_FAILED');
    }
    try{await browser?.close();await browser?.dispose();}finally{await controller.dispose(capability);await argumentFile.close();}throw error;
  }
  if(browser||privacySetup) {
    const bytes=Buffer.from(JSON.stringify(privacySetup?setupBootstrap:browser.bootstrap)),header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);
    child.child.stdin.on('error',()=>{if(privacySetup)rejectSetup();else unknown=true;});
    if(privacySetup){
      child.child.stdin.once('finish',()=>{stdinFinished=true;});child.child.stdin.once('close',()=>{stdinClosed=true;});
      try{if(bytes.length>4096)throw new Error();setupParent.admit(()=>child.child.stdin.end(Buffer.concat([header,bytes])));}
      catch{rejectSetup();}
    }else child.child.stdin.end(Buffer.concat([header,bytes]));
  }
  const cancel = () => { cancelled = true; admitCancellation(state, async () => {
    await browser?.close();return controller.stop(capability);
  }, () => {
    unknown = true; console.error('INCIDENCIA: business cooperative close failed; finalization remains incomplete.');
  }); };
  const timeout = privacySetup?null:setTimeout(() => { timedOut = true; console.error('INCIDENCIA: native deadline reached; cooperative stop requested, no PID signal fallback.'); cancel(); },businessNativeSelections[selector].deadlineMs);
  if(!privacySetup){process.once('SIGINT', cancel); process.once('SIGTERM', cancel);}
  let exit, nativeFailure = false;
  try { exit = await child.done; }
  catch { nativeFailure = true; exit = { code: 1, signal: null }; if(privacySetup)rejectSetup();console.error('INCIDENCIA: native business process did not complete normally; finalizing owned resources.'); }
  if(privacySetup)await setupParent.settleJvm(); // Before any later await/report path can mistake done rejection for exit.
  if (probeStopRequest) await probeStopRequest;
  if(browser){if(!brokerReady)await browser.close();if(brokerReady)await brokerReady;browserOutcome=await browser.done;}
  if(privacySetup){try{if(!brokerReady)await setupNode.close();if(brokerReady)await brokerReady;setupOutcome=await setupNode.done;}
    catch{rejectSetup();await setupParent.rollback();throw new Error('PRIVACY_SETUP_NODE_TERMINAL_UNKNOWN');}}
  const expectedCancellation = businessNativeSelections[selector].cancellation;
  const expectedOutcome = browserControl!=='NONE'?summary?.cancelled===false&&summary.passed===false&&summary.cases?.BF01==='FAIL'&&exit.code===1&&browserOutcomeAccepted(browserOutcome,browserControl):expectedCancellation ? summary?.cancelled === true && summary.passed === false && probeStopAccepted && exit.code === 130
    : privacyAdmin ? summary?.adminSequenceObserved===true&&summary.controlPassed===false&&summary.passed===false&&!summary.cancelled&&exit.code===0
    : privacyPublic ? summary?.publicSequenceObserved===true&&summary.controlPassed===false&&summary.passed===false&&!summary.cancelled&&exit.code===0
    : privacyBuild ? summary?.javaInfrastructureObserved===true&&summary.controlPassed===false&&summary.passed===false&&!summary.cancelled&&exit.code===0
    : privacySetup ? summary?.controlPassed === true && summary.expectedIncomplete === true && summary.passed === false && !summary.cancelled && exit.code === 0
    : summary?.passed === true && !summary.cancelled && exit.code === 0;
  const raceComplete = businessNativeSelections[selector].ids.filter(id => id.startsWith('CA')).every(id => races.some(row => row.id === id));
  const privacyReadyComplete = privacyAdmin ? __privacyAdminSequenceCandidate({summary,setupOutcome,exit,brokerReady,stdinFinished,stdinClosed})
    : privacyPublic ? __privacyPublicSequenceCandidate({summary,setupOutcome,exit,brokerReady,stdinFinished,stdinClosed})
    : privacyBuild ? !!brokerReady&&stdinFinished&&stdinClosed&&setupOutcome?.infrastructureObserved===true&&summary?.privacyBuild?.inputs===3
    &&summary.privacyBuild.tokenRegistrations===0&&summary.privacyBuild.functionalRegistrations===0&&['backendClosed','brokerClosed','peerEof','phaseObserved'].every(key=>summary.privacyBuild[key]===true)
    : privacySetup ? !!brokerReady && stdinFinished && stdinClosed && setupOutcome?.controlPassed === true && setupOutcome.transportVerified === true
    && summary?.privacySetup?.functionalRegistrations === 0 && ['backendClosed','brokerClosed','peerEof','setupObserved'].every(key=>summary.privacySetup[key]===true)
    : !privacyReady || summary?.privacyReady?.manualHttp === 2 && summary.privacyReady.fixtureHttp === 0 && summary.privacyReady.nodeRequests === 0
    && summary.privacyReady.registered === 6 && ['backendClosed','brokerClosed','graphObserved','originClosed'].every(key => summary.privacyReady[key] === true);
  const candidate = expectedOutcome && privacyReadyComplete && (!browser || browserOutcomeAccepted(browserOutcome,browserControl)) && raceComplete && !cancelled && !nativeFailure && summary.tests === businessNativeSelections[selector].ids.length && summary.failed === (browserControl==='NONE'?0:1) && summary.skipped === 0 && summary.complete
    && summary.resourcesClosed && summary.captureSafe
    && !exit.signal && !unknown && stderrBytes === 0 && buffer === '' && !timedOut;
  const evidence = { schema: 1, run, selector, passed: false, result: privacyPublic||privacyAdmin?'INCOMPLETO':candidate ? 'PASS' : 'INCOMPLETO', summary, exit,
    unknownOutput: unknown || buffer !== '', stderrBytes, timedOut, nativeFailure, cancelled, stable: false, source: before, compiled: compiled.map(value => value.sha256),
    scope: privacyAdmin?'OWNED_ADMIN_AUTH_MAIL_PARTIAL':privacyPublic?'OWNED_PUBLIC_AUTH_MAIL_PARTIAL':privacyBuild?'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL':privacySetup?'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL':privacyReady?'PRIVACY_BACKEND_BROKER_READY_NOT_E2B':browserControl!=='NONE'?'BROWSER_'+browserControl+'_CONTROL_NOT_BUSINESS_PASS':expectedCancellation ? 'NATIVE_CONTROL_EXPECTED_CANCEL_NOT_BUSINESS_PASS' : selector,
    expectedCancellation, nativeOriginalExitCode: exit.code, races,negativeDatabaseObservations,captureFailures,routes,browserCase,browser:browserOutcome,
    dockerRoute: { endpointKind: selection.kind, routeHost: selection.routeHost, socketOverride: selection.socketOverride ?? null, runnerId: runnerId ?? null },
    controls: controls ? { run: controls.run, sourceSha256: controls.source.sha256, passed: controls.passed, stopRun: controls.stopRun ?? null, restartStopRun: controls.restartStopRun ?? null } : null,
    admission: admission ? { tests: admission.tests, passed: admission.passed, scope: admission.scope } : null,
    ...(privacyReady ? { dependencyBindings } : {}), ...(privacySetup ? {setup:setupOutcome,controlPassed:false,expectedIncomplete:false} : {}),
    ...(privacyBuild?{infrastructureVerified:false,infrastructureSourcesVerified:false,c3:'INCOMPLETE'}:{}),
    ...(privacyAdmin?{caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',adminSequenceObserved:false,adminSourcesVerified:false,c3:'INCOMPLETE',
      adminHttp:{counts:setupOutcome?.summary?.counts??null,standbyProbes:setupOutcome?.summary?.standbyProbes??null,indexProbeObserved:setupOutcome?.summary?.indexProbeObserved??false,helperJavaHttp:summary?.privacyAdmin?.helperHttp??null,auxiliary:null}}:{}),
    ...(privacyPublic?{caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',publicSequenceObserved:false,publicSourcesVerified:false,c3:'INCOMPLETE',
      publicHttp:{counts:setupOutcome?.summary?.counts??null,standbyProbes:setupOutcome?.summary?.standbyProbes??null,
        indexProbeObserved:setupOutcome?.summary?.indexProbeObserved??false,helperJavaHttp:summary?.privacyPublic?.helperHttp??null,auxiliary:null}}:{}) };
  const report = await owned(path.join(directory, 'summary.json'));
  let reportIdentity;
  const finalize=privacySetup?setupParent.finalize:finalizeRun;
  const complete=privacyPublic?options=>__finalizePrivacyPublicEvidence(options,finalize):finalize;
  const code = await complete({ manifest: evidence, state, originalExitCode: privacyBuild||privacyPublic||privacyAdmin?1:candidate ? 0 : exit.code || 1,
    cleanup: async () => {
       if(privacySetup){await setupParent.disposeRoots();
          evidence.direct=controller.summary();
       }else{try{try{await browser?.dispose();}finally{await controller.dispose(capability);}}finally{await argumentFile.close();}evidence.direct=controller.summary();}
      return { verified: evidence.direct.registeredResourcesClosed };
    },
    dockerCleanup: () => postExitDocker(env, run, sessions, resources, auxiliaries),
    privacy: async () => {
      const after = await sourceSnapshot();
      const compiledAfter = await Promise.all(['classes', 'test-classes'].map(name => treeDigest(path.join(backend, 'target', name))));
      if (privacyReady && !(await Promise.all(dependencyBindings.map(async item => await shaFile(await owned(item.file)) === item.sha256))).every(Boolean)) throw new Error('PRIVACY_READY_DEPENDENCIES_CHANGED');
      evidence.stable = before.sha256 === after.sha256 && compiled.every((value, i) => value.sha256 === compiledAfter[i].sha256);
       if (!evidence.stable || !summary?.captureSafe || captureFailures.length || browser&&!browserOutcome?.summary?.captureSafe || unknown || stderrBytes || buffer) throw new Error('BUSINESS_EVIDENCE_INCOMPLETE');
       if(privacySetup){
            if(!eof.stdout||!eof.stderr||!original.verified()||!(privacyAdmin?__privacyAdminNodeObserved(setupOutcome):privacyPublic?setupOutcome?.publicSequenceObserved:privacyBuild?setupOutcome?.infrastructureObserved:setupOutcome?.transportVerified))throw new Error('PRIVACY_SETUP_ORIGINAL_INCOMPLETE');
         const texts=['stdout','stderr'].map(channel=>original.text(channel));
         if(knownSecretVariants(setupBootstrap.nonce).some(value=>texts.some(text=>text.includes(value))))throw new Error('PRIVACY_SETUP_ORIGINAL_INCOMPLETE');
        }
         if(privacyPublic){
          // The adapter observation must come from original Node capture/FD barriers; no matcher/seal is evaluated here.
          if(!__privacyPublicSequenceCandidate({summary,setupOutcome,exit,brokerReady,stdinFinished,stdinClosed}))throw new Error('PRIVACY_PUBLIC_SOURCE_INCOMPLETE');
          evidence.publicSourcesVerified=true;
           return {verified:false,state:'INCOMPLETE',scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL',reason:'PARTIAL_REGISTRY_NO_GLOBAL_SEAL',sourceComplete:false,kindsComplete:false};
         }
         if(privacyAdmin){
           if(!__privacyAdminSequenceCandidate({summary,setupOutcome,exit,brokerReady,stdinFinished,stdinClosed}))throw new Error('PRIVACY_ADMIN_SOURCE_INCOMPLETE');
           evidence.adminSourcesVerified=true;
           return {verified:false,state:'INCOMPLETE',scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',reason:'ADMIN_SCOPE_NOT_GLOBAL_PRIVACY',sourceComplete:true,kindsComplete:true,captureComplete:true};
         }
       if(privacyBuild){evidence.infrastructureSourcesVerified=true;return {verified:false,state:'INCOMPLETE',scope:'NODE_C3',reason:'BROWSER_SOURCE_AND_TOKEN_KINDS_MISSING',sourceComplete:false,kindsComplete:false};}
       return { verified: true };
    }, release: privacyReady ? () => release(evidence) : release,
    persist: async value => {
      value.cancelled = state.cancelled; value.elapsedMs = Date.now() - startedAt;
        value.passed = candidate && !state.cancelled && !setupParent?.failed && value.result === 'PASS' && value.exitCode === 0
        && value.cleanup?.verified && value.dockerCleanup?.verified && value.privacy?.verified
         && (!privacyReady || value.reservation?.removalVerified === true && value.reservation.fdClosed === true);
         if(privacySetup){value.controlPassed=value.passed;value.expectedIncomplete=value.controlPassed;value.passed=false;value.result=value.controlPassed?'EXPECTED_INCOMPLETE':'INCOMPLETO';}
           if(privacyBuild){value.infrastructureVerified=__privacyBuildInfrastructureEligible(value,{candidate,state,setupParent});
             value.passed=false;value.controlPassed=false;value.expectedIncomplete=false;value.result=__privacyBuildResult(value,{candidate,state,setupParent});}
           if(privacyPublic){value.publicSequenceObserved=__privacyPublicSequenceEligible(value,{candidate,state,setupParent});
             value.passed=false;value.controlPassed=false;value.expectedIncomplete=false;value.result=__privacyPublicResult(value,{candidate,state,setupParent});}
           if(privacyAdmin){value.adminSequenceObserved=__privacyAdminSequenceEligible(value,{candidate,state,setupParent});
             value.cancelled=state.cancelled||cancelled;value.timedOut=timedOut;if(value.cancelled||value.timedOut)value.exitCode=130;
             value.passed=false;value.controlPassed=false;value.expectedIncomplete=false;value.result=__privacyAdminResult(value,{candidate,state,setupParent});}
      if (reportIdentity) {
        const current = await lstat(await owned(report));
        if (current.dev !== reportIdentity.dev || current.ino !== reportIdentity.ino) throw new Error('BUSINESS_REPORT_IDENTITY_CHANGED');
      }
      await writeFile(report, JSON.stringify(value, null, 2) + '\n', { flag: reportIdentity ? 'w' : 'wx' });
      reportIdentity = await lstat(report);
    },
    incident: phase => console.error(`INCIDENCIA: business finalization failed at ${phase}; no raw diagnostic forwarded.`),
    dispose: () => { clearTimeout(timeout); process.off('SIGINT', cancel); process.off('SIGTERM', cancel); },
  });
   evidence.passed = evidence.passed && code === 0;
   if(privacySetup)evidence.controlPassed=evidence.controlPassed&&code===0;
     if(privacyBuild){__reconcilePrivacyBuildInfrastructure(evidence,{candidate,state,setupParent},code);evidence.result=__privacyBuildResult(evidence,{candidate,state,setupParent});}
      if(privacyPublic){__reconcilePrivacyPublicSequence(evidence,{candidate,state,setupParent},code);evidence.result=__privacyPublicResult(evidence,{candidate,state,setupParent});}
      if(privacyAdmin){try{setupParent.gate();}catch{/* Late source deadline only revokes; never relaunches or rewrites a report. */}
        evidence.cancelled=state.cancelled||cancelled;evidence.timedOut=timedOut;if(evidence.cancelled||evidence.timedOut)evidence.exitCode=130;
        __reconcilePrivacyAdminSequence(evidence,{candidate,state,setupParent},code);evidence.result=__privacyAdminResult(evidence,{candidate,state,setupParent});}
   const buildResult=['INCOMPLETE_PRIVACY','INCOMPLETO','CANCELLED'].includes(evidence.result)?evidence.result:'INCOMPLETO';
     console.log(`${privacySetup?'CRM-052':'CRM-054'} ${selector} result=${privacyBuild||privacyPublic||privacyAdmin?buildResult:privacySetup&&evidence.controlPassed?'EXPECTED_INCOMPLETE':evidence.passed ? 'PASS' : 'FAIL_OR_INCOMPLETE'} tests=${summary?.tests ?? 0} failed=${summary?.failed ?? 0} stage=${summary?.stage ?? 'NO_SUMMARY'} cleanup=${!!evidence.cleanup?.verified && !!evidence.dockerCleanup?.verified}${privacyAdmin?' adminSequenceObserved='+evidence.adminSequenceObserved:privacyPublic?' publicSequenceObserved='+evidence.publicSequenceObserved:privacyBuild?' infrastructureVerified='+evidence.infrastructureVerified:''} report=${path.relative(root, directory)}/summary.json`);
     if (privacyAdmin?!evidence.adminSequenceObserved:privacyPublic?!evidence.publicSequenceObserved:privacyBuild?!evidence.infrastructureVerified:!(privacySetup?evidence.controlPassed:evidence.passed)) console.error(`INCIDENCIA: native validation failed/incomplete; code=${summary?.failureCode ?? 'NONE'} type=${summary?.failureType ?? 'NONE'} bean=${summary?.failureBean ?? 'NONE'} line=${summary?.failureLine ?? 0} cases=${summary ? Object.entries(summary.cases).map(([id, value]) => `${id}:${value}`).join(',') : 'MISSING'}; no raw diagnostics forwarded.`);
  return evidence;
}
// SESSION publication is private: async validation sees a pending journal, never a nominal visible report.
const nativeSessionPublicationOperations=Object.freeze({
  docker:r=>postExitDocker(r.env,r.run,r.jvmObserver.sessions,r.jvmObserver.resources,r.jvmObserver.auxiliaries),
  release:(handle,file,identity)=>releaseReservation(handle,file,identity),
  absent:async file=>{try{await lstat(await owned(file));return false;}catch(error){if(error.code==='ENOENT')return true;throw error;}},
  open:async file=>open(await owned(file),'wx+',0o600),stat:async file=>lstat(await owned(file),{bigint:true}),
  publish:(file,target,identity)=>{try{lstatSync(target);throw sessionFailure();}catch(error){if(error.code!=='ENOENT')throw error;}const before=lstatSync(file,{bigint:true});sessionNeed(before.isFile()&&!before.isSymbolicLink()&&before.nlink===1n&&before.dev===identity.dev&&before.ino===identity.ino&&before.size===identity.size&&before.mtimeNs===identity.mtimeNs&&before.ctimeNs===identity.ctimeNs);
    renameSync(file,target);const after=lstatSync(target,{bigint:true});sessionNeed(after.dev===identity.dev&&after.ino===identity.ino&&after.size===identity.size&&after.mtimeNs===identity.mtimeNs&&after.isFile()&&!after.isSymbolicLink()&&after.nlink===1n);},
  withdraw:(file,identity)=>{try{const current=lstatSync(file,{bigint:true});sessionNeed(current.isFile()&&!current.isSymbolicLink()&&current.nlink===1n&&current.dev===identity.dev&&current.ino===identity.ino);unlinkSync(file);}catch(error){if(error.code!=='ENOENT')throw error;}},
});
function sessionPhysicalClosure(r){const o=r.jvmObserver,t=r.transport,m=sessionResourceMethods;sessionNeed(o?.value&&o.sealed&&o.exit&&o.close&&o.stdoutEnd&&o.stdoutClose&&o.stderrEnd&&o.stderrClose&&o.writeSettled&&o.stdinFinished&&o.stdinClosed&&o.peerSettled&&t?.disposed&&r.argumentClosed&&r.jvmLaunch?.child===r.jvmChild&&r.jvmBoundObserved&&r.jvmClosedObserved);
  const caps=m.capabilities.call(r.controller);sessionNeed(caps.length===2&&caps.includes(r.nodeCapability)&&caps.includes(r.jvmCapability));for(const [cap,child,pid] of [[r.nodeCapability,t.child,t.nodePid],[r.jvmCapability,r.jvmChild,r.jvmPid]]){
    sessionNeed(Object.getOwnPropertyDescriptor(child,'pid')?.value===pid);const binding=m.binding.call(r.controller,cap),row=m.summary.call(r.controller).resources.find(v=>v.resourceId===binding.CRM_QA_CONTROL_RESOURCE);sessionNeed(row&&row.pid===pid&&row.verified&&row.disposed&&row.exited&&row.streamClosed&&!row.failed&&row.bindings===1&&row.closures===1&&row.controlHash===binding.CRM_QA_CONTROL_HASH);}
  sessionNeed(r.nodeDoneOriginal===Object.getOwnPropertyDescriptor(r.nodeOwner,'done')?.value);return true;
}
function contactSummaryShape(value){try{
  const s=sessionData(value,contactJavaFields),n=sessionData(s.privacyContact,contactNestedFields),cases=sessionData(s.cases,['PF06']);
  sessionNeed(s.schema===1&&s.selector===contactSelector&&s.scope==='OWNED_CONTACT_PARTIAL'&&s.caseId==='CONTACT'&&s.stage==='CONTACT'&&s.result==='INCOMPLETE_PRIVACY'&&s.c3==='INCOMPLETE'&&s.passed===false&&s.controlPassed===false);
  sessionNeed(['tests','failed','skipped'].every(k=>Number.isInteger(s[k])&&s[k]>=0&&s[k]<=64)&&['complete','resourcesClosed','captureSafe','cancelled','contactSequenceObserved'].every(k=>typeof s[k]==='boolean')&&['PASS','FAIL','MISSING'].includes(cases.PF06));
  sessionNeed(['expectedStatus','observedStatus'].every(k=>s[k]===0||Number.isInteger(s[k])&&s[k]>=100&&s[k]<=599)&&Number.isInteger(s.failureLine)&&s.failureLine>=0&&s.failureLine<=10000&&Number.isInteger(s.failureCategory)&&s.failureCategory>=0&&s.failureCategory<=3);
  sessionNeed(typeof s.failureCode==='string'&&/^(NONE|UNCLASSIFIED|UNRESOLVED_PLACEHOLDER|MISSING_(?:DataSourceProperties|JpaProperties|EntityManagerFactory|JavaMailSender|Clock)|BUSINESS_ASSERTION_FAILED|LOGBACK_INSTALL_INCOMPLETE|BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE|BUSINESS_SPRING_ADMISSION_REJECTED|BUSINESS_BEAN_ADMISSION_REJECTED|CRM_SCHEMA_[A-Za-z0-9_.-]{1,120})$/.test(s.failureCode));
  sessionNeed(['NONE','BeanCreationException','NoSuchBeanDefinitionException','UnsatisfiedDependencyException','BeanDefinitionOverrideException','ConfigurationPropertiesBindException','BindException','IllegalStateException','IllegalArgumentException','PersistenceException','AnnotationException','MappingException','SchemaManagementException','FlywayException','SQLException','ClassNotFoundException'].includes(s.failureType)&&['NONE','entityManagerFactory','flyway','flywayInitializer','dataSource','mailSender','jwtService','securityConfig','jwtDecoder','authService','emailVerificationService','migrationEnvironmentGate','checkedMysqlMigration'].includes(s.failureBean));
  sessionNeed(['schema','scope','caseId','stage','result','c3','passed','controlPassed','contactSequenceObserved'].every(k=>n[k]===s[k])&&['peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(k=>typeof n[k]==='boolean')&&Number.isSafeInteger(n.helperHttp)&&n.helperHttp>=0&&n.helperHttp<=2147483647);return true;
}catch{return false;}}
function sessionFinalIdentity(r){const state={};sourceNeed(!r.invalid&&!(state.cancelObserved=!!r.cancelObserved)&&!(state.parentFailed=!!r.setupParent.failed)&&!(state.parentTimedOut=!!r.setupParent.timedOut)&&!(state.parentCancelled=!!r.parentState.cancelled),r,'RootCurrent','record-state',{facts:state});sessionIdentity(r);
  const c=r.context,flags={};sourceGuard(r,'RootCurrent','context-binding',()=>sourceNeed(c&&(flags.contextBound=c.record===r)&&!(flags.contextInvalid=!!c.invalid)&&(flags.environmentBound=r.env===c.env)&&Object.isFrozen(c.env)&&(flags.admitted=c.terminalAdmissionOriginal()===true),r,'RootCurrent','context-binding',{facts:flags}),{facts:flags});sourceGuard(c,'ContextValidation','context-state',()=>c.operationsSource.active());}
async function sessionTerminalFence(r){try{sessionFinalIdentity(r);const c=r.context,view={...c,active:()=>sessionFinalIdentity(r),readers:c.readers,operations:c.operations};
  if(contactRoot(r))contactDockerViews.set(view,c);
  for(const key of ['tools','sdk','docker','inputs']){const retained=contactRoot(r)?{}:null,value=await sessionContextStep(view,key,()=>c.operationsSource[key](view),retained);comparedSessionContextPart(key,value,view,retained,c);}sessionFinalIdentity(r);
}catch{sessionPhaseFailed(r);r.invalid=true;throw sessionFailure();}}
function sessionFinalCandidate(r){try{sessionPhysicalClosure(r);sessionFinalIdentity(r);const o=r.jvmObserver;sessionNeed(o.code==='OK'&&o.capture.verified()&&!o.buffer&&o.summary&&Object.getOwnPropertyDescriptor(r.jvmChild,'stdout')?.value===o.stdout&&Object.getOwnPropertyDescriptor(r.jvmChild,'stderr')?.value===o.stderr&&Object.getOwnPropertyDescriptor(r.jvmChild,'stdin')?.value===o.stdin);
  sessionNeed(knownSecretVariants(r.nodeBootstrap.nonce).every(v=>!o.capture.text('stdout').includes(v)&&!o.capture.text('stderr').includes(v)));
  return (contactRoot(r)?__privacyContactSequenceCandidate:__privacySessionSequenceCandidate)({summary:o.summary,setupOutcome:r.nodeOutcome,exit:{code:o.exitCode,signal:o.signal},brokerReady:o.peerSettled,stdinFinished:o.stdinFinished,stdinClosed:o.stdinClosed});
}catch{return false;}}
async function releaseSessionReservation(r,ops){const c=r.context;sessionNeed(c&&c.owner===c.reservationOriginal&&c.owner instanceof ReservationOwner);return c.releaseWork??=(async()=>{
   sessionPhase(r,'RESERVATION');try{sessionPhysicalClosure(r);sessionNeed(r.finalization.manifest.dockerCleanup?.verified===true);await ReservationOwner.prototype.release.call(c.owner,true,(handle,identity)=>{c.removalOriginal=ops.release(handle,c.reservationFile,identity);return c.removalOriginal;});
   c.reservationAbsentOriginal=ops.absent(c.reservationFile);sessionNeed(await c.reservationAbsentOriginal===true);const s=ReservationOwner.prototype.snapshot.call(c.owner);sessionNeed(s.fdClosed&&s.removalVerified);c.releaseSnapshot=Object.freeze(s);sessionPhase(r,'RESERVATION','RETURNED',true);return c.releaseSnapshot;}catch{sessionPhaseFailed(r);throw sessionFailure();}})();}
function sessionFinalProjection(r,published){const f=r.finalization,m=f.manifest;let nominal=false;try{sessionFinalIdentity(r);nominal=!f.revoked&&m.exitCode===1&&m.cleanup?.verified===true&&m.dockerCleanup?.verified===true&&m.reportFailures?.length===0&&r.context.releaseSnapshot?.fdClosed===true&&r.context.releaseSnapshot.removalVerified===true&&sessionFinalCandidate(r);}catch{}
  let counts=null;try{counts=Object.freeze({...((contactRoot(r)?contactNodeOutcome:sessionNodeOutcome)(r.nodeOutcome)).counts});}catch{}
  const cancelled=r.parentState.cancelled||r.cancelObserved||r.setupParent.timedOut||r.dependencies.now()>=r.monotonicEnd||r.dependencies.epoch()>=r.deadlineEpoch;
  if(!nominal)f.revoked=true;return Object.freeze({schema:1,run:r.run,selector:rootSelector(r),scope:rootScope(r),caseId:contactRoot(r)?'CONTACT':'SESSION',stage:contactRoot(r)?'CONTACT':'USER_SESSION',result:cancelled?'CANCELLED':nominal?'INCOMPLETE_PRIVACY':'INCOMPLETO',exitCode:cancelled?130:1,
    passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',[rootSequence(r)]:!!nominal,[rootSources(r)]:!!nominal,acceptedPartialObservation:false,rootAcceptance:false,global052Acceptance:false,
    reportState:published?'PUBLISHED':'UNPUBLISHED',sourceSha256:r.context.inputs.source.sha256,compiled:Object.freeze(r.context.inputs.trees.slice(2).map(v=>v.sha256)),dependencyCount:r.classpath.length,
    javaHelperHttp:(contactRoot(r)?r.jvmObserver.summary?.privacyContact:r.jvmObserver.summary?.privacySession)?.helperHttp??null,nodeCounts:counts,reportFailures:Object.freeze((m.reportFailures??[]).map(v=>Object.freeze({...v})))});
}
function sessionPublicationInputsClosed(c){return c.readers.every(reader=>!reader.attempted||reader.fd&&reader.closed)&&c.operations.every(op=>op.returned||!['reserve','admission','directory','sdk','source','inputs-before','compile','inputs'].includes(op.key));}
async function joinSessionPublicationInputs(f){const c=f.source.context;c.pending.add(c);
  // Observe the actual work/closer returns, including readers appended through terminal views AFTER context.close.
  for(const op of c.operations)if(types.isPromise(op.work))await Promise.prototype.then.call(op.work,()=>{},()=>{});
  for(const reader of c.readers)if(types.isPromise(reader.closeOriginal))await Promise.prototype.then.call(reader.closeOriginal,()=>{},()=>{});
  if(!sessionPublicationInputsClosed(c)){f.inputsUnknown=true;await new Promise(()=>{});}f.inputsJoined=true;
}
async function prepareSessionFinalization(r,operations){sessionNeed(r&&r.context?.record===r&&r.setupParent&&r.jvmObserver&&r.nodeOwner&&!r.finalization&&Object.values(operations).every(v=>typeof v==='function'&&!types.isProxy(v)));
  sessionPhase(r,'FINALIZER');
  const f={operations,manifest:{passed:false,controlPassed:false,result:'INCOMPLETO',sessionSequenceObserved:false,sessionSourcesVerified:false,c3:'INCOMPLETE'},revoked:false,fd:null,openAttempted:false,closed:false,published:false,identity:null,source:r,stage:path.join(r.directory,'summary.pending.json'),target:path.join(r.directory,'summary.json')};
  r.finalization=f;r.context.finalization=f;await r.setupParent.disposeRoots();await r.jvmObserver.cap.done;await r.nodeDoneOriginal;sessionPhysicalClosure(r);
  const state=r.parentState;await finalizeRun({manifest:f.manifest,state,originalExitCode:1,
    cleanup:async()=>({verified:sessionPhysicalClosure(r)}),dockerCleanup:async()=>{sessionPhase(r,'DOCKER');try{f.dockerOriginal=operations.docker(r);const value=await f.dockerOriginal;sessionPhase(r,'DOCKER','RETURNED',true);return value;}catch{sessionPhase(r,'DOCKER','FAILED',false);throw sessionFailure();}},
    privacy:async()=>{await sessionTerminalFence(r);sessionNeed(sessionFinalCandidate(r));return {verified:false,scope:rootScope(r),sourceComplete:true,kindsComplete:true,captureComplete:true};},
    release:async()=>{f.manifest.reservation=await releaseSessionReservation(r,operations);},persist:async()=>{try{await sessionTerminalFence(r);}catch{f.revoked=true;}},dispose:()=>{},incident:()=>{f.revoked=true;}});
  const complete=()=>f.completion??=(async()=>{r.context.pending.add(r.context);try{
    await sessionTerminalFence(r);const doc=sessionFinalProjection(r,true),bytes=Buffer.from(JSON.stringify(doc)+'\n');sessionNeed(bytes.length<=8388608);
    sessionPhase(r,'JOURNAL');f.openAttempted=true;f.fd=await operations.open(f.stage);f.identity=await f.fd.stat({bigint:true});sessionNeed(f.identity.isFile()&&f.identity.nlink===1n);const before=await operations.stat(f.stage);sessionNeed(!before.isSymbolicLink()&&before.dev===f.identity.dev&&before.ino===f.identity.ino);
    f.expectedReportBytes=bytes;f.beforeReportStat=before;f.writeOriginal=f.fd.writeFile(bytes);await f.writeOriginal;f.syncOriginal=f.fd.sync();await f.syncOriginal;await sessionTerminalFence(r);sessionPhase(r,'JOURNAL');const metadata=f.writtenReportStat=await f.fd.stat({bigint:true});sessionNeed(metadata.size===BigInt(bytes.length));const read=Buffer.alloc(bytes.length+1);let length=0;f.readOriginals=[];
    for(;;){const op={work:null,value:null};f.readOriginals.push(op);op.work=f.fd.read(read,length,read.length-length,length);op.value=await op.work;length+=op.value.bytesRead;if(!op.value.bytesRead||length===read.length)break;}
    const after=await operations.stat(f.stage),sameStamp=s=>s.dev===f.identity.dev&&s.ino===f.identity.ino&&s.size===metadata.size&&s.mtimeNs===metadata.mtimeNs&&s.ctimeNs===metadata.ctimeNs;sessionNeed(sameStamp(after)&&!after.isSymbolicLink()&&after.nlink===1n&&length===bytes.length&&sessionHash(read.subarray(0,length))===sessionHash(bytes)&&read.subarray(0,length).equals(bytes));
    f.readbackReportStat=after;f.readbackReportBytes=Buffer.from(read.subarray(0,length));const parsed=f.readbackReport=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(f.readbackReportBytes));sessionNeed(JSON.stringify(parsed)===JSON.stringify(doc));await sessionTerminalFence(r);
    sessionPhase(r,'JOURNAL');f.publishIdentity=await f.fd.stat({bigint:true});sessionNeed(sameStamp(f.publishIdentity));f.closeOriginal=f.fd.close();await f.closeOriginal;f.closed=true;await sessionTerminalFence(r);await joinSessionPublicationInputs(f);sessionNeed(JSON.stringify(sessionFinalProjection(r,true))===JSON.stringify(doc));sessionFinalIdentity(r);
    sessionPhase(r,'JOURNAL');f.publishAttempted=true;operations.publish(f.stage,f.target,f.publishIdentity);f.published=true;sessionPhase(r,'LAST_RETURN');sessionFinalIdentity(r);sessionNeed(sessionPublicationInputsClosed(r.context)&&JSON.stringify(sessionFinalProjection(r,true))===JSON.stringify(doc));f.document=doc;f.lastCut=Object.freeze({document:doc,monotonic:r.lastNow,deadlineEpoch:r.deadlineEpoch,monotonicEnd:r.monotonicEnd});sessionPhase(r,'LAST_RETURN','RETURNED',true);return doc;
  }catch{sessionPhaseFailed(r);f.revoked=true;f.manifest.reportFailures.push({phase:'publication',code:'SESSION_PUBLICATION_FAILED'});if(f.fd&&!f.closed)try{if(!f.closeOriginal)f.closeOriginal=f.fd.close();await f.closeOriginal;f.closed=true;}catch{/* Original FD and journal remain retained. */}
    if(f.openAttempted&&(!f.fd||!f.closed))await new Promise(()=>{});
    if(f.publishAttempted){try{operations.withdraw(f.target,f.identity);}catch{f.withdrawalError=true;}
      // A failed/no-op withdrawal is not absence. Never retry it or adopt a replacement file by hash/PID.
      try{f.withdrawalOriginal=operations.absent(f.target);f.withdrawalConfirmed=await f.withdrawalOriginal===true;}catch{f.withdrawalConfirmed=false;}
      if(!f.withdrawalConfirmed){f.withdrawalUnknown=true;r.context.pending.add(r.context);await new Promise(()=>{});}f.published=false;}
    await joinSessionPublicationInputs(f);
    return sessionFinalProjection(r,false);
  }finally{if((f.closed||!f.openAttempted)&&f.inputsJoined&&sessionPublicationInputsClosed(r.context)&&!f.withdrawalUnknown){r.disarmSupervision();r.context.pending.delete(r.context);}else r.context.pending.add(r.context);}})();
  f.complete=complete;f.cap=Object.freeze({kind:contactRoot(r)?'CONTACT_FINALIZATION_PENDING_ORIGINAL_SOURCE_CLOSE':'SESSION_FINALIZATION_PENDING_ORIGINAL_SOURCE_CLOSE'});return f.cap;
}
function registerSessionResultObservation(result,r,registry){try{const f=r.finalization,c=r.context;
  if(!result||types.isProxy(result)||result!==f?.document||f.source!==r||!f.published||!f.closed||!f.inputsJoined||f.revoked||f.withdrawalUnknown||f.inputsUnknown||result.reportState!=='PUBLISHED'||result[rootSources(r)]!==true||!sessionPublicationInputsClosed(c))return;
  const o=r.jvmObserver,owner=c.owner,fields=['context','controller','jvmChild','jvmLaunch','nodeOwner','nodeOutcome','nodeDoneOriginal','nodeSummaryOriginalMethod','nodeSourceObservationMethod','nodeDisposeOriginal','nodeBootstrap','argumentFile','argumentClose','argumentClosing','argumentPath','encoding','executable','classpath','vector','env','nodeCapability','jvmCapability','nodeResource','jvmResource','transport','setupParent','parentState','dependencies','run','operation','directory','javaHome','startedAt','deadlineEpoch','monotonicEnd'];
  const refs=Object.freeze(Object.fromEntries([...fields,'initialCapabilities'].map(k=>[k,r[k]]))),contextRefs=Object.freeze(Object.fromEntries(['inputs','inputsBefore','sourceBefore','tools','sdk','docker','env','owner','reservationOriginal','releaseSnapshot','releaseWork','removalOriginal','reservationAbsentOriginal','closingWork','compilerOriginal','compilerCapture','compilationOriginal','admissionOriginal','receiptOriginal','installOriginal','launcherOriginal','readers','operations'].map(k=>[k,c[k]])));
  const a={result,r,f,c,o,owner,registry,refs,contextRefs,revoked:false,lastNow:r.dependencies.now(),capture:o.capture,methods:sessionObservationMethods,fd:f.fd,identity:f.identity,publishIdentity:f.publishIdentity,
    write:f.writeOriginal,sync:f.syncOriginal,close:f.closeOriginal,readers:f.readOriginals,bytes:f.expectedReportBytes,readback:f.readbackReportBytes,docker:f.dockerOriginal,lastCut:f.lastCut,
    ownerRefs:Object.fromEntries(['handle','identity','closing'].map(k=>[k,owner[k]])),transportRefs:Object.fromEntries(['child','nodePid','bootstrap','peer','current'].map(k=>[k,r.transport[k]])),observerRefs:Object.fromEntries(['cap','value','summary','stdin','stdout','stderr','child','end','peerRecordOriginal','peerOriginal','peerJoin','writeOriginal','barrier','launchOriginal','bootstrapBytes'].map(k=>[k,o[k]])),
    nodeMethods:Object.fromEntries(['dispose','handoffPeer','close'].map(k=>[k,sessionMethod(r.nodeOwner,k)])),fdMethods:Object.fromEntries(['stat','read','writeFile','sync','close'].map(k=>[k,sessionInheritedMethod(f.fd,k)])),
    clocks:{now:r.dependencies.now,epoch:r.dependencies.epoch},inputOperations:c.operations.map(op=>({op,work:op.work,value:op.value,key:op.key})),inputReaders:c.readers.map(reader=>({reader,fd:reader.fd,close:reader.closeOriginal,attempted:reader.attempted})),
    journalReads:f.readOriginals.map(op=>({op,work:op.work,value:op.value,bytesRead:op.value.bytesRead})),captureAnchor:sessionCaptureAnchor(o.capture),compilerAnchor:c.compilerCapture?sessionCaptureAnchor(c.compilerCapture):null,captureHashes:['stdout','stderr'].map(channel=>sessionHash(sessionObservationMethods.text.call(o.capture,channel))),
    compilerHashes:c.compilerCapture?['stdout','stderr'].map(channel=>sessionHash(sessionObservationMethods.text.call(c.compilerCapture,channel))):null};
  a.childObservation=sessionChildSourceObservation(r);a.cut=buildSessionObservationCut(a);a.cutStamp=JSON.stringify(a.cut);a.sourceStamp=JSON.stringify(c.inputs);a.bootstrapHash=sessionHash(o.bootstrapBytes);registry.set(result,a);
}catch{/* Observation is unavailable, never repair/rewrite the settled original publication or manufacture a registry entry. */}}
function sessionCaptureAnchor(capture){return {capture,channels:capture.channels,states:['stdout','stderr'].map(channel=>{const state=capture.channels[channel];return {state,decoder:state.decoder,chunks:state.chunks,buffers:[...state.chunks]};})};}
function sessionCaptureSame(a){return a.capture.channels===a.channels&&['stdout','stderr'].every((channel,i)=>{const state=a.capture.channels[channel],s=a.states[i];return state===s.state&&state.decoder===s.decoder&&state.chunks===s.chunks&&state.chunks.length===s.buffers.length&&state.chunks.every((b,j)=>b===s.buffers[j]);});}
function sessionNodeOwnerObservation(r){if(!r.nodeSummaryOriginalMethod)return null;sessionNeed(sessionMethod(r.nodeOwner,'summary')===r.nodeSummaryOriginalMethod);const bools='attempted childObserved creationUnknown peerSent stopping exited closed stdoutEof stderrEof stdoutClosed stderrClosed disconnectObserved boundObserved fdClosedObserved terminalObserved disposed'.split(' ');
  const s=sessionData(Reflect.apply(r.nodeSummaryOriginalMethod,r.nodeOwner,[]),['schema','scope','stage','code','passed','controlPassed','privacyVerified','c3',...bools,'outputBytes','observers']);sessionNeed(s.schema===1&&s.scope===rootScope(r)&&s.stage===(contactRoot(r)?'CONTACT':'USER_SESSION')&&s.code==='OK'&&s.passed===false&&s.controlPassed===false&&s.privacyVerified===false&&s.c3==='INCOMPLETE'&&bools.every(k=>typeof s[k]==='boolean')&&Number.isSafeInteger(s.outputBytes)&&s.outputBytes>=0&&s.outputBytes<=8388608);
  sessionNeed(Array.isArray(s.observers)&&!types.isProxy(s.observers)&&s.observers.length===2);s.observers=s.observers.map(value=>{const v=sessionData(value,['invoked','returned','closeStarted','closed','closeFailed']);sessionNeed(Object.values(v).every(b=>typeof b==='boolean')&&v.invoked&&v.returned&&v.closeStarted&&v.closed&&!v.closeFailed);return v;});
  sessionNeed(!s.creationUnknown&&!s.stopping&&bools.filter(k=>!['creationUnknown','stopping'].includes(k)).every(k=>s[k]));return s;}
function sessionChildSourceObservation(r){if(!r.nodeSourceObservationMethod)return null;sessionNeed(sessionMethod(r.nodeOwner,'sourceObservation')===r.nodeSourceObservationMethod);const s=sessionData(Reflect.apply(r.nodeSourceObservationMethod,r.nodeOwner,[r.nodeOutcome]),['schema','scope','verified','source','bootstrapReaderJoined','receiverOriginalsClosed','terminals','capture','pins','collectorDirectlyAvailableInRoot']);
  sessionNeed(s.schema===1&&s.scope===(contactRoot(r)?'CONTACT_CHILD_ORIGINAL_SOURCE_AT_CUT':'SESSION_CHILD_ORIGINAL_SOURCE_AT_CUT')&&s.verified===true&&s.bootstrapReaderJoined===true&&s.receiverOriginalsClosed===true&&s.collectorDirectlyAvailableInRoot===false);rootSource(r)(s.source,{run:r.run,operation:r.operation,nodeResource:r.nodeResource,jvmResource:r.jvmResource,receiver:r.transport.nodePid});
  const capture=sessionData(s.capture,['bytes','limit','stdoutSha256','stderrSha256']);sessionNeed(Number.isSafeInteger(capture.bytes)&&capture.bytes>0&&capture.bytes<=8388608&&capture.limit===8388608&&sessionHex(capture.stdoutSha256)&&sessionHex(capture.stderrSha256));return s;}
function sessionObservationCopy(value){if(value===null||typeof value!=='object')return value;const out=Array.isArray(value)?[]:{};for(const key of Object.keys(value))out[key]=sessionObservationCopy(value[key]);return Object.freeze(out);}
function observationIdentity(value){if(!value)return null;return Object.freeze(Object.fromEntries(['dev','ino','nlink','size','mtimeNs','ctimeNs'].map(k=>[k,value[k]===undefined?null:String(value[k])])));}
function buildSessionObservationCut(a){const {r,c,f,o}=a,m=sessionResourceMethods,roles=[['node',r.nodeCapability],['jvm',r.jvmCapability]].map(([role,cap])=>{const b=m.binding.call(r.controller,cap),row=m.summary.call(r.controller).resources.find(v=>v.resourceId===b.CRM_QA_CONTROL_RESOURCE);return Object.freeze({role,...row});});
  const node=rootEnd(r)(r.nodeOutcome.summary),java=sessionData(o.summary,contactRoot(r)?contactJavaFields:sessionJavaFields),nested=contactRoot(r)?'privacyContact':'privacySession';java[nested]=Object.freeze(sessionData(java[nested],contactRoot(r)?contactNestedFields:sessionNestedFields));java.cases=Object.freeze(sessionData(java.cases,[contactRoot(r)?'PF06':'PF05']));Object.freeze(java);
  const reservation=Object.freeze({...ReservationOwner.prototype.snapshot.call(c.owner)}),bootstrap=r.nodeBootstrap,peer=r.transport.peer,emitter=o.peerRecordOriginal;
  return sessionObservationCopy({schema:1,scope:contactRoot(r)?'CONTACT_ROOT_RETAINED_ORIGINALS_AT_PUBLICATION':'SESSION_ROOT_RETAINED_ORIGINALS_AT_PUBLICATION',run:r.run,selector:rootSelector(r),caseId:contactRoot(r)?'CONTACT':'SESSION',stage:contactRoot(r)?'CONTACT':'USER_SESSION',sourceVerifiedAtCut:a.result[rootSources(r)]===true,
    acceptedPartialObservation:false,rootAcceptance:false,global052Acceptance:false,c3:'INCOMPLETE',
    source:Object.freeze({head:c.inputs.source.head,dirty:c.inputs.source.dirty,inventory:c.inputs.source.inventory,sha256:c.inputs.source.sha256,files:c.inputs.source.files,trees:c.inputs.trees,classpath:r.classpath,bindings:c.inputs.files,tools:c.tools,sdk:c.sdk,environmentReferenceBound:r.env===c.env,
      freshControllerAtCreation:r.initialCapabilities.size===0,compilerCaptureOriginalAvailable:!!c.compilerCapture,compilerCaptureVerified:c.compilerCapture?a.methods.verified.call(c.compilerCapture):false,compilerCaptureBytes:c.compilerCapture?.bytes??null,compilerExit:c.compilationOriginal}),
    protocol:Object.freeze({bootstrapFields:10,peerEmitterFields:5,nodePeerFields:9,bootstrapNodeMatchesArgv:bootstrap.nodeResource===r.vector.at(-1),sameRunOperation:bootstrap.run===r.run&&bootstrap.operation===r.operation&&peer.run===r.run&&peer.operation===r.operation,
      peerOriginalTrace:emitter.run===r.run&&emitter.operation===r.operation&&emitter.resource===r.jvmResource&&emitter.port===peer.port&&emitter.session===peer.session,
      sameRoles:bootstrap.nodeResource===r.nodeResource&&bootstrap.jvmResource===r.jvmResource&&peer.nodeResource===r.nodeResource&&peer.jvmResource===r.jvmResource}),roles:Object.freeze(roles),
    jvm:Object.freeze({summary:java,terminals:a.o.value.terminals,stdinCallbackSettled:o.writeSettled,stdinFinished:o.stdinFinished,stdinClosed:o.stdinClosed,peerSettled:o.peerSettled,capture:Object.freeze({originalRootCapture:true,bytes:o.capture.bytes,limit:o.capture.limit??8388608,verified:o.capture.verified(),bothEOF:o.stdoutEnd&&o.stderrEnd})}),
    node:Object.freeze({end:node,ownerObservation:sessionNodeOwnerObservation(r),originalDoneRetained:r.nodeDoneOriginal===Object.getOwnPropertyDescriptor(r.nodeOwner,'done')?.value,disposed:r.transport.disposed,
      controlReceiverObjectAvailable:false,bootBarrier:'ENFORCED_BY_ORIGINAL_CHILD_DONE_DISPOSE_NOT_EXPOSED_AS_A_PROMISE',captureOriginalAvailableInRoot:false}),
    localFull6:a.childObservation?Object.freeze({originalCollectorAvailable:false,collectorDirectlyAvailableInRoot:false,collectorInvokedByThisQuery:false,collectorInvokedInOwner:true,collectorVerifiedInOwner:true,evidence:'OWNER_VERIFIED_SOURCE_CAPTURED_BY_ORIGINAL_CHILD',source:a.childObservation.source,childCapture:a.childObservation.capture,childPins:a.childObservation.pins,bootstrapReaderJoined:a.childObservation.bootstrapReaderJoined,receiverOriginalsClosed:a.childObservation.receiverOriginalsClosed,sourceObservationAtCut:true}):Object.freeze({originalCollectorAvailable:false,collectorInvokedByThisQuery:false,evidence:'SOURCE_BOUND_NODE_END_ATTESTATION_ONLY',gap:'No original child sourceObservation method was retained in this model; collector refs remain in the Node process. A copied witness in DATA grants nothing.'}),
    cleanup:Object.freeze({argumentCloseOriginalSettled:r.argumentClosed,nodeDisposeOriginalSettled:r.nodeDisposeSettled===true,reservation,reservationIdentity:observationIdentity(c.owner.identity),docker:Object.freeze({...f.manifest.dockerCleanup}),
      reservationClosePromiseRetained:types.isPromise(c.owner.closing),reservationReleasePromiseRetained:types.isPromise(c.releaseWork),removalPromiseRetained:types.isPromise(c.removalOriginal),absencePromiseRetained:types.isPromise(c.reservationAbsentOriginal),dockerReturnRetained:!!f.dockerOriginal}),
    journal:Object.freeze({file:path.relative(root,f.target).replaceAll('\\','/'),published:true,closed:f.closed,inputsJoined:f.inputsJoined,identity:observationIdentity(f.identity),postIdentity:observationIdentity(f.publishIdentity),bytes:a.bytes.length,sha256:sessionHash(a.bytes),
      lastCut:Object.freeze({monotonic:f.lastCut.monotonic,deadlineEpoch:f.lastCut.deadlineEpoch,monotonicEnd:f.lastCut.monotonicEnd,exactDocument:f.lastCut.document===a.result}),
      originalWriteRetained:types.isPromise(a.write),originalSyncRetained:types.isPromise(a.sync),originalCloseRetained:types.isPromise(a.close),originalReads:a.readers.length,fullRecordMatches:!!a.readback&&a.readback.equals(a.bytes),sameReturnedDocument:f.document===a.result}),
    limits:Object.freeze({filesystem:'VERIFIED_AT_PUBLICATION_CUT_ONLY_NO_NEW_READS_BY_QUERY',sdkJdk:'ORIGINAL_PREFLIGHT_AND_POST_SUT_FENCES_AT_CUT_NO_NEW_PROBES',supervision:'DISARMED_AT_RETURN_CURRENT_DEADLINE_AND_CANCELLATION_REFS_ONLY',receiverObjects:'VERIFIED_BY_ORIGINAL_CHILD_OBSERVATION_NOT_EXPORTED',full6:'OWNER_VERIFICATION_AT_CUT_NOT_DIRECT_ROOT_COLLECTOR'})});
}
function sessionObservationCurrent(a){if(a.revoked)return false;try{const {r,c,f,o}=a;sessionNeed(a.registry.get(a.result)===a&&Object.isFrozen(a.result)&&f.document===a.result&&r.finalization===f&&c.finalization===f&&f.published&&f.closed&&f.inputsJoined&&!f.withdrawalUnknown&&!f.inputsUnknown);
  sessionNeed(Object.keys(a.refs).every(k=>r[k]===a.refs[k])&&Object.keys(a.contextRefs).every(k=>c[k]===a.contextRefs[k])&&c.record===r&&f.source===r&&!c.uncertain&&!f.revoked&&!r.invalid&&!c.invalid&&!r.cancelObserved&&!r.parentState.cancelled&&!r.setupParent.failed&&!r.setupParent.timedOut);
  sessionNeed(r.dependencies.now===a.clocks.now&&r.dependencies.epoch===a.clocks.epoch);
  const now=r.dependencies.now(),epoch=r.dependencies.epoch();sessionNeed(Number.isFinite(now)&&now>=a.lastNow&&now<r.monotonicEnd&&Number.isFinite(epoch)&&epoch<r.deadlineEpoch);a.lastNow=now;
  sessionNeed(Object.keys(sessionResourceMethods).every(k=>DirectResources.prototype[k]===sessionResourceMethods[k]&&sessionInheritedMethod(r.controller,k)===sessionResourceMethods[k])&&OriginalOutputCapture.prototype.verified===a.methods.verified&&OriginalOutputCapture.prototype.text===a.methods.text&&ReservationOwner.prototype.snapshot===a.methods.reservationSnapshot);
  for(const [k,value] of Object.entries({runId:r.run,...r.controllerRefs})){const d=Object.getOwnPropertyDescriptor(r.controller,k);sessionNeed(d&&'value'in d&&d.value===value);}
  const arg=sessionData(r.argumentFile,['file','encoding','close']);sessionNeed(arg.file===r.argumentPath&&arg.encoding===r.encoding&&arg.close===r.argumentClose&&Object.isFrozen(c.env)&&r.initialCapabilities.size===0);sessionPhysicalClosure(r);
  sessionNeed(Object.entries(a.transportRefs).every(([k,v])=>r.transport[k]===v)&&Object.entries(a.nodeMethods).every(([k,v])=>sessionMethod(r.nodeOwner,k)===v)&&r.nodeDisposeMethod===a.nodeMethods.dispose&&r.nodeDisposeSettled===true&&sessionInheritedMethod(o.stdin,'end')===o.end);
  sessionNeed(Object.entries(a.observerRefs).every(([k,v])=>o[k]===v)&&Object.getPrototypeOf(o.capture)===OriginalOutputCapture.prototype&&sessionInheritedMethod(o.capture,'verified')===a.methods.verified&&sessionInheritedMethod(o.capture,'text')===a.methods.text);
  sessionNeed(r.jvmObserver===o&&o.capture===a.capture&&o.code==='OK'&&o.sealed&&o.capture.verified()&&Object.getOwnPropertyDescriptor(r.jvmChild,'stdout')?.value===o.stdout&&Object.getOwnPropertyDescriptor(r.jvmChild,'stderr')?.value===o.stderr&&Object.getOwnPropertyDescriptor(r.jvmChild,'stdin')?.value===o.stdin);
  sessionNeed(knownSecretVariants(r.nodeBootstrap.nonce).every(v=>!o.capture.text('stdout').includes(v)&&!o.capture.text('stderr').includes(v))&&sessionPublicationInputsClosed(c));
  sessionNeed(sessionCaptureSame(a.captureAnchor)&&['stdout','stderr'].every((channel,i)=>sessionHash(a.methods.text.call(o.capture,channel))===a.captureHashes[i])&&sessionHash(o.bootstrapBytes)===a.bootstrapHash);
  if(a.compilerHashes)sessionNeed(sessionCaptureSame(a.compilerAnchor)&&Object.getPrototypeOf(c.compilerCapture)===OriginalOutputCapture.prototype&&sessionInheritedMethod(c.compilerCapture,'verified')===a.methods.verified&&sessionInheritedMethod(c.compilerCapture,'text')===a.methods.text&&a.methods.verified.call(c.compilerCapture)&&c.compilerOriginal.status===0&&c.compilerOriginal.signal===null&&['stdout','stderr'].every((channel,i)=>Buffer.isBuffer(c.compilerOriginal[channel])&&sessionHash(c.compilerOriginal[channel])===a.compilerHashes[i]&&sessionHash(a.methods.text.call(c.compilerCapture,channel))===a.compilerHashes[i]));
  sessionNeed(c.operations.length===a.inputOperations.length&&a.inputOperations.every((v,i)=>c.operations[i]===v.op&&v.op.work===v.work&&v.op.value===v.value&&v.op.key===v.key&&v.op.returned));
  sessionNeed(c.readers.length===a.inputReaders.length&&a.inputReaders.every((v,i)=>c.readers[i]===v.reader&&v.reader.fd===v.fd&&v.reader.closeOriginal===v.close&&v.reader.attempted===v.attempted&&(!v.attempted||v.reader.closed)));
  sessionNeed(f.fd===a.fd&&f.identity===a.identity&&f.publishIdentity===a.publishIdentity&&f.lastCut===a.lastCut&&f.lastCut.document===a.result&&f.writeOriginal===a.write&&f.syncOriginal===a.sync&&f.closeOriginal===a.close&&f.readOriginals===a.readers&&f.expectedReportBytes===a.bytes&&f.readbackReportBytes===a.readback&&a.bytes.equals(a.readback)&&JSON.stringify(JSON.parse(a.readback.toString('utf8')))===JSON.stringify(a.result));
  sessionNeed(sessionHash(a.bytes)===a.cut.journal.sha256&&a.readers.length===a.journalReads.length&&a.journalReads.every((v,i)=>a.readers[i]===v.op&&v.op.work===v.work&&v.op.value===v.value&&v.value.bytesRead===v.bytesRead)&&Object.entries(a.fdMethods).every(([k,v])=>sessionInheritedMethod(a.fd,k)===v));
  sessionNeed(Object.entries(a.ownerRefs).every(([k,v])=>c.owner[k]===v)&&sessionInheritedMethod(c.owner,'snapshot')===a.methods.reservationSnapshot&&JSON.stringify(a.methods.reservationSnapshot.call(c.owner))===JSON.stringify(a.cut.cleanup.reservation)&&f.dockerOriginal===a.docker&&f.manifest.dockerCleanup.verified===true&&f.manifest.reportFailures.length===0&&(contactRoot(r)?__privacyContactSequenceCandidate:__privacySessionSequenceCandidate)({summary:o.summary,setupOutcome:r.nodeOutcome,exit:{code:o.exitCode,signal:o.signal},brokerReady:o.peerSettled,stdinFinished:o.stdinFinished,stdinClosed:o.stdinClosed}));
  const child=sessionChildSourceObservation(r);sessionNeed((child===null&&a.childObservation===null||child&&a.childObservation&&child.source===a.childObservation.source&&JSON.stringify(child)===JSON.stringify(a.childObservation))&&JSON.stringify(c.inputs)===a.sourceStamp&&JSON.stringify(buildSessionObservationCut(a))===a.cutStamp);return true;
}catch{a.revoked=true;return false;}}
function sessionResultObservation(result,registry){sessionNeed(result&&typeof result==='object'&&!types.isProxy(result));const a=registry.get(result);sessionNeed(a&&a.result===result);
  if(!a.cap)a.cap=Object.freeze({snapshot:(...extra)=>{sessionNeed(extra.length===0);return a.cut;},verify:(value,...extra)=>{sessionNeed(extra.length===0&&value===a.result);const current=sessionObservationCurrent(a);
    return Object.freeze({schema:1,scope:contactRoot(a.r)?'CONTACT_RETAINED_ROOT_REFERENCE_VERIFICATION':'SESSION_RETAINED_ROOT_REFERENCE_VERIFICATION',run:a.r.run,status:current?a.childObservation?'OWNER_SOURCE_CHAIN_VERIFIED_AT_CUT':'ROOT_REFERENCES_CURRENT_COLLECTOR_GAP':'REVOKED',exactResult:true,currentRootReferencesVerified:current,
      sourceVerifiedAtCut:a.cut.sourceVerifiedAtCut,currentFilesystemVerified:false,currentSdkProbePerformed:false,originalCollectorAvailable:false,collectorDirectlyAvailableInRoot:false,collectorInvokedByThisQuery:false,collectorInvokedInOwner:!!a.childObservation,collectorVerifiedInOwner:current&&!!a.childObservation,full6CollectorVerified:current&&!!a.childObservation,ownerSourceChainVerifiedAtCut:current&&!!a.childObservation,sourceProofComplete:current&&!!a.childObservation&&!!a.compilerHashes,sourceProofScope:'OWNER_NODE_SOURCE_CHANNEL_ROOT_AT_PUBLICATION_CUT_NOT_CURRENT_FILESYSTEM',acceptedPartialObservation:false,rootAcceptance:false,global052Acceptance:false});}});
  return a.cap;
}
function sessionFailureObservation(error,registry){sessionNeed(error&&typeof error==='object'&&!types.isProxy(error));const entry=registry.get(error);sessionNeed(entry&&entry.ledger.registry===registry&&entry.ledger.boundaryRejected);const l=entry.ledger,c=entry.context,r=entry.record;
  let roles=null,actors=null,reservation=null;try{sessionNeed(!l.revoked&&l.context===c&&l.record===r&&l.failed===entry.failed&&l.failedOperation===entry.operation&&(!entry.operation||c?.operations.includes(entry.operation)&&entry.operation.work===entry.work&&entry.operation.callReturned===entry.callReturned&&entry.operation.returned===entry.valueReturned)&&(!c||c.failureLedger===l&&c.owner===entry.owner&&c.operations===entry.operations&&c.readers===entry.readers)&&(!r||r.failureLedger===l&&r.controller===entry.controller&&(!c||r.context===c&&c.record===r))&&sessionFailurePhases.has(l.failed?.phase));
    sessionNeed(Object.keys(sessionResourceMethods).every(k=>DirectResources.prototype[k]===sessionResourceMethods[k])&&ReservationOwner.prototype.snapshot===sessionObservationMethods.reservationSnapshot);
    if(r?.controller){sessionNeed(Object.getOwnPropertyDescriptor(r.controller,'runId')?.value===r.run&&Object.entries(r.controllerRefs??{}).every(([k,v])=>Object.getOwnPropertyDescriptor(r.controller,k)?.value===v));for(const child of [r.transport?.child,r.jvmChild])if(child)sessionNeed(!types.isProxy(child)&&'value'in(Object.getOwnPropertyDescriptor(child,'pid')??{}));
      const caps=sessionResourceMethods.capabilities.call(r.controller),rows=sessionResourceMethods.summary.call(r.controller).resources;sessionNeed(caps.length===rows.length&&caps.length<=2);
      roles=Object.freeze({registered:caps.length,disposed:rows.filter(v=>v.disposed===true).length,closedVerified:rows.filter(v=>v.verified===true&&v.disposed===true&&v.exited===true&&v.streamClosed===true&&!v.failed).length});
      const unknown=r.nodeCreatorAttempted&&!r.transport?.child||r.jvmCreatorAttempted&&!r.jvmChild;actors=unknown?null:Number(!!r.transport?.child)+Number(!!r.jvmChild);}
    if(c?.owner){sessionNeed(c.owner===c.reservationOriginal&&c.owner instanceof ReservationOwner);const s=sessionObservationMethods.reservationSnapshot.call(c.owner);reservation=Object.freeze({fdClosed:s.fdClosed===true,removalVerified:s.removalVerified===true,retainedOrUncertain:s.retainedOrUncertain===true});}
  }catch{l.revoked=true;roles=actors=reservation=null;}
  const known=!l.revoked,f=known?l.failed:null,last=known?l.last:null,op=known?entry.operation:null;
  return Object.freeze({schema:1,kind:contactLedgers.has(l)?known?'CONTACT_SOURCE_FAILURE':'CONTACT_SOURCE_FAILURE_UNKNOWN':known?'SESSION_SOURCE_FAILURE':'SESSION_SOURCE_FAILURE_UNKNOWN',phase:f?.phase??'UNKNOWN',action:f?.action??'UNKNOWN',valueReturned:f?.valueReturned??null,
    lastSource:known?Object.freeze({...last}):null,sourceContextStarted:!!c,rootRecordStarted:!!r,operation:op?Object.freeze({callReturned:op.callReturned===true,valueReturned:op.returned===true,originalWorkRetained:types.isPromise(op.work)}):null,
    creatorFlags:known&&r?Object.freeze({nodeOwnerFactoryAttempted:r.nodeOwnerFactoryAttempted===true,nodeCreatorAttempted:r.nodeCreatorAttempted===true,jvmCreatorAttempted:r.jvmCreatorAttempted===true}):null,
    rootActorOriginalCount:known?actors:null,allActorCount:null,rootRoles:roles,cleanup:Object.freeze({context:known?c?l.contextCloseSettled&&!c.uncertain?'SETTLED':'UNKNOWN':'NOT_STARTED':'UNKNOWN',source:known?r?l.sourceCloseSettled?'SETTLED':'UNKNOWN':'NOT_STARTED':'UNKNOWN',
      pendingOriginalReaders:known&&c?c.readers.filter(v=>v.attempted&&(!v.fd||!v.closed)).length:null,reservation,r10:'UNKNOWN'}),
    causalDiagnosis:'UNKNOWN',phaseIsCause:false,accepted:false,sourceProofComplete:false,rootAcceptance:false,global052Acceptance:false,scope:'EXACT_API_ERROR_RETAINED_SOURCE_PHASE_NOT_ACCEPTANCE_OR_GLOBAL_CLOSURE'});
}
function attemptRefsCurrent(object,keys,anchor,allowOwnerPending=false){return keys.every(key=>{const d=Object.getOwnPropertyDescriptor(object,key);if(d&&!('value'in d))return false;const value=d?.value;if(anchor.has(key))return anchor.get(key)===value;return value===undefined||value===null||allowOwnerPending&&key==='owner';});}
function sessionAttemptObservation(p,registry){sessionNeed(p&&typeof p==='object'&&!types.isProxy(p));const a=registry.get(p);sessionNeed(a&&a.promise===p);const l=a.ledger,c=a.context,r=a.record;let roles=null,actors=null,reservation=null,jvmObserverCode=null,jvmOutputFailure=null,terminalDiagnostics=null,dockerFailure=null;
  const cleanOutput=value=>{if(value===null)return null;const s=sessionData(value,['site','capture']);sessionNeed(Object.isFrozen(value)&&['STREAM_ERROR','STDERR_NONEMPTY','CAPTURE_WRITE','STDOUT_LIMIT','BUFFER_LIMIT','LINE_LIMIT','UTF8_EOF','EVENT_COUNT','CONTROL','REFERENCES','BROKER','END','NOTICE','SESSION','AUXILIARY','RESOURCE','ROUTE','CAPTURE_RECORD','UNKNOWN_RECORD'].includes(s.site));
    if(s.capture!==null){const m=sessionData(s.capture,['sink','state','kinds','sqlErrors']);sessionNeed(s.site==='CAPTURE_RECORD'&&Object.isFrozen(s.capture)&&['LOGBACK','MAIL_DEBUG'].includes(m.sink)&&['LEAK','INCOMPLETE'].includes(m.state)&&Number.isSafeInteger(m.kinds)&&m.kinds>=0&&m.kinds<=63&&Number.isSafeInteger(m.sqlErrors)&&m.sqlErrors>=0&&m.sqlErrors<=100);s.capture=Object.freeze({...m});}return Object.freeze({...s});};
  try{const then=Object.getOwnPropertyDescriptor(sessionPromisePrototype,'then');sessionNeed(!a.revoked&&!Object.isFrozen(a)&&Promise===sessionPromiseConstructor&&Object.getPrototypeOf(p)===sessionPromisePrototype&&!Object.hasOwn(p,'then')&&then&&['value','get','set','writable','enumerable','configurable'].every(k=>then[k]===sessionPromiseThenDescriptor[k]));
    sessionNeed(l.attempt===a&&l.context===c&&l.record===r&&l.last===a.last&&l.failed===a.failed&&l.currentOperation===a.currentOperation&&l.failedOperation===a.failedOperation&&l.boundaryRejected===a.boundaryRejected&&l.contextCloseSettled===a.contextCloseSettled&&l.sourceCloseSettled===a.sourceCloseSettled);
    sessionNeed(Object.keys(sessionResourceMethods).every(k=>DirectResources.prototype[k]===sessionResourceMethods[k])&&ReservationOwner.prototype.snapshot===sessionObservationMethods.reservationSnapshot);
    const sourceRejection=sourceRejectionDiagnostic(l,c,r);
    if(c){dockerFailure=contactDockerDiagnostic(c,l);const reservePending=l.currentOperation?.key==='reserve'&&!l.currentOperation.returned;sessionNeed(c.failureLedger===l&&attemptRefsCurrent(c,attemptContextRefs,a.contextRefs,reservePending)&&attemptRefsCurrent(c.operationsSource,[...a.contextMethods.keys()],a.contextMethods)&&c.closing===a.contextClosing&&(r?c.record===r&&c.sourceRecordOriginal===r:c.record===undefined&&c.sourceRecordOriginal===undefined)&&c.operations.length===a.operations.size&&c.readers.length===a.readers.size);
      sessionNeed(c.operations.every(op=>{const v=a.operations.get(op);return v&&op.key===v.key&&op.work===v.work&&op.callReturned===v.callReturned&&op.returned===v.returned&&op.value===v.value;})&&c.readers.every(reader=>{const v=a.readers.get(reader);return v&&reader.file===v.file&&reader.attempted===v.attempted&&reader.fd===v.fd&&reader.closeOriginal===v.close&&reader.closed===v.closed;}));
      if(c.owner&&c.reservationOriginal){const own=c.reservationOwnershipOriginal;sessionNeed(c.owner===c.reservationOriginal&&c.owner===own?.owner&&c.owner.handle===own.handle&&c.owner.identity===own.identity&&own.identity.dev===own.dev&&own.identity.ino===own.ino&&c.reservationFile===own.file&&sessionInheritedMethod(own.handle,'close')===own.handleClose&&Object.getPrototypeOf(c.owner)===ReservationOwner.prototype);const s=sessionObservationMethods.reservationSnapshot.call(c.owner);reservation=Object.freeze({fdClosed:s.fdClosed===true,removalVerified:s.removalVerified===true,retainedOrUncertain:s.retainedOrUncertain===true});}}
    if(r){sessionNeed(r.failureLedger===l&&attemptRefsCurrent(r,attemptRootRefs,a.rootRefs)&&attemptRefsCurrent(r.dependencies,[...a.rootMethods.keys()],a.rootMethods)&&(!r.controllerRefs||attemptRefsCurrent(r.controllerRefs,[...a.controllerFields.keys()],a.controllerFields))&&attemptCreatorFlags.every(k=>Object.getOwnPropertyDescriptor(r,k)?.value===a.flags[k])&&(!r.transport||attemptRefsCurrent(r.transport,['child','nodePid'],a.nodeRefs)));
      const observer=Object.getOwnPropertyDescriptor(r,'jvmObserver')?.value;if(observer!==undefined&&observer!==null){sessionNeed(observer===a.rootRefs.get('jvmObserver')&&typeof observer==='object'&&!types.isProxy(observer)&&Object.getPrototypeOf(observer)===Object.prototype);const code=Object.getOwnPropertyDescriptor(observer,'code');
        sessionNeed(code&&'value'in code&&['OK','PEER','STDIN','PROCESS','OUTPUT','JAVA','EXIT','TERMINALS','EOF','SOURCE','START'].includes(code.value)&&(a.observedJvmObserverCode===undefined||a.observedJvmObserverCode==='OK'||a.observedJvmObserverCode===code.value));jvmObserverCode=code.value;a.observedJvmObserverCode=code.value;
        const output=Object.getOwnPropertyDescriptor(observer,'outputFailure');sessionNeed(sessionJvmOutputFailures.has(observer)&&output&&'value'in output&&output.value===sessionJvmOutputFailures.get(observer)&&(code.value==='OUTPUT'?output.value!==null:output.value===null));jvmOutputFailure=cleanOutput(output.value);}
      terminalDiagnostics=contactTerminalDiagnostic(r);
      for(const [child,pid]of [[r.transport?.child,r.transport?.nodePid],[r.jvmChild,r.jvmPid]])if(child)sessionNeed(!types.isProxy(child)&&Object.getOwnPropertyDescriptor(child,'pid')?.value===pid);
      if(r.controller){sessionNeed(Object.getOwnPropertyDescriptor(r.controller,'runId')?.value===r.run&&Object.entries(r.controllerRefs??{}).every(([k,v])=>Object.getOwnPropertyDescriptor(r.controller,k)?.value===v));const caps=sessionResourceMethods.capabilities.call(r.controller),rows=sessionResourceMethods.summary.call(r.controller).resources;sessionNeed(caps.length===rows.length&&caps.length<=2);roles=Object.freeze({registered:caps.length,disposed:rows.filter(v=>v.disposed===true).length,closedVerified:rows.filter(v=>v.verified===true&&v.disposed===true&&v.exited&&v.streamClosed&&!v.failed).length});actors=r.nodeOwnerFactoryAttempted&&!r.nodeOwner||r.nodeCreatorAttempted&&!r.transport?.child||r.jvmCreatorAttempted&&!r.jvmChild?null:Number(!!r.transport?.child)+Number(!!r.jvmChild);}}
    if(dockerFailure!==null)terminalDiagnostics=Object.freeze({java:terminalDiagnostics?.java??null,node:terminalDiagnostics?.node??null,dockerFailure});
    if(sourceRejection!==null)terminalDiagnostics=Object.freeze({java:terminalDiagnostics?.java??null,node:terminalDiagnostics?.node??null,...terminalDiagnostics,sourceRejection});
  }catch{a.revoked=true;roles=actors=reservation=null;}
  const known=!a.revoked,last=known?Object.freeze({...a.last}):null,first=known&&a.failed?Object.freeze({...a.failed}):null,op=known?a.currentOperation:null,rootClosing=known&&r&&(r.closing||r.setupParent?.failed||r.setupParent?.timedOut),waiting=known?!!(c?.uncertain||c?.readers.some(v=>v.closeOriginal&&!v.closed)||c?.closing&&!a.contextCloseSettled||rootClosing&&!a.sourceCloseSettled):null;
  return Object.freeze({schema:1,kind:contactLedgers.has(l)?known?'CONTACT_SOURCE_ATTEMPT':'CONTACT_SOURCE_ATTEMPT_UNKNOWN':known?'SESSION_SOURCE_ATTEMPT':'SESSION_SOURCE_ATTEMPT_UNKNOWN',apiState:a.apiState,phase:last?.phase??'UNKNOWN',action:last?.action??'UNKNOWN',valueReturned:last?.valueReturned??null,firstFailure:first,lastSource:last,currentOperation:op?Object.freeze({callReturned:op.callReturned===true,valueReturned:op.returned===true,workRetained:types.isPromise(op.work)}):null,
    sourceContextStarted:!!c,rootRecordStarted:!!r,jvmObserverCode:known?jvmObserverCode:null,jvmOutputFailure:known?jvmOutputFailure:null,terminalDiagnostics:known?terminalDiagnostics:null,creatorFlags:known&&r?Object.freeze(Object.fromEntries(attemptCreatorFlags.map(k=>[k,a.flags[k]===true]))):null,rootActorOriginalCount:known?actors:null,allActorCount:null,rootRoles:roles,
    cleanup:Object.freeze({context:known?c?a.contextCloseSettled&&!c.uncertain?'SETTLED':c.closing?'UNKNOWN':'NOT_STARTED':'NOT_STARTED':'UNKNOWN',source:known?r?a.sourceCloseSettled?'SETTLED':rootClosing?'UNKNOWN':'NOT_STARTED':'NOT_STARTED':'UNKNOWN',uncertain:known&&c?c.uncertain:null,waitingForClosure:waiting,closingWorkRetained:known&&c?types.isPromise(c.closingWork):null,sourceWorkRetained:known&&c?types.isPromise(c.sourceWork):null,sourceWorkOriginalSame:known&&c&&c.sourceWork?c.sourceWork===c.sourceWorkOriginal:null,sourceWorkJoined:known&&c&&c.sourceWork?a.sourceWorkJoined:null,sourceCloseSettled:known?a.sourceCloseSettled:null,contextCloseSettled:known?a.contextCloseSettled:null,pendingOriginalReaders:known&&c?c.readers.filter(v=>v.attempted&&(!v.fd||!v.closed)).length:null,reservation,r10:'UNKNOWN'}),
    causalDiagnosis:'UNKNOWN',phaseIsCause:false,accepted:false,sourceProofComplete:false,rootAcceptance:false,global052Acceptance:false,scope:'EXACT_RETURNED_API_PROMISE_DIAGNOSTIC_NOT_SOURCE_ACCEPTANCE'});
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length !== 3 || !Object.hasOwn(businessNativeSelections, args[0]) || !args[0].startsWith('fixture-') || args[1] !== '--java-home' || !path.isAbsolute(args[2])) {
    console.error('INCIDENCIA: closed fixture-controls --java-home <absolute JDK21> only; public business-api remains held.'); process.exitCode = 1;
  } else {
    try { process.exitCode = (await runBusinessControls(args[2], args[0])).passed ? 0 : 1; }
    catch { console.error('INCIDENCIA: native control prerequisite/compile/finalization rejected; no raw output or automatic retry.'); process.exitCode = 1; }
  }
}
