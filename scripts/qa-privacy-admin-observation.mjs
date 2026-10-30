// Pure PF04 metadata/complete-output boundary. No SUT calls, I/O, launch authority or privacy PASS.
import {types} from 'node:util';
import {ownData,sameClosed} from './qa-privacy-public-observation.mjs';
import {privacyAdminEnd} from './qa-privacy-admin-contract.mjs';
export {ownData,sameClosed};
const need=v=>{if(!v)throw new Error('ADMIN_OBSERVATION_REJECTED');};
const record=v=>v&&typeof v==='object'&&!types.isProxy(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const runOK=v=>typeof v==='string'&&/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),integer=(v,max=2147483647)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const httpStatus=v=>integer(v,599)&&(v===0||v>=100);
const selector='privacy-browser-admin-auth-mail',scope='OWNED_ADMIN_AUTH_MAIL_PARTIAL',stage='ADMIN_AUTH_MAIL';
const codes=['NONE','UNCLASSIFIED','UNRESOLVED_PLACEHOLDER',...['DataSourceProperties','JpaProperties','EntityManagerFactory','JavaMailSender','Clock'].map(v=>'MISSING_'+v),
  'BUSINESS_ASSERTION_FAILED','LOGBACK_INSTALL_INCOMPLETE','BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE','BUSINESS_SPRING_ADMISSION_REJECTED','BUSINESS_BEAN_ADMISSION_REJECTED'];
const javaTypes=['NONE','BeanCreationException','NoSuchBeanDefinitionException','UnsatisfiedDependencyException','BeanDefinitionOverrideException','ConfigurationPropertiesBindException',
  'BindException','IllegalStateException','IllegalArgumentException','PersistenceException','AnnotationException','MappingException','SchemaManagementException','FlywayException','SQLException','ClassNotFoundException'];
const beans=['NONE','entityManagerFactory','flyway','flywayInitializer','dataSource','mailSender','jwtService','securityConfig','jwtDecoder','authService','emailVerificationService','migrationEnvironmentGate','checkedMysqlMigration'];
const phases=['cleanup','docker-cleanup','cancel-close','privacy','reservation-release','report-write'];
const admissionModel={tests:8,passed:true,scope:'NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP'};
function exact(v,keys){need(record(v)&&Reflect.ownKeys(v).length===keys.length&&Reflect.ownKeys(v).every(k=>keys.includes(k)));return Object.fromEntries(keys.map(k=>[k,ownData(v,k)]));}
function array(v,max=10000){need(Array.isArray(v)&&!types.isProxy(v)&&v.length<=max&&Reflect.ownKeys(v).length===v.length+1);
  return Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));need(d&&'value'in d);return d.value;});}
const get=(v,...keys)=>keys.reduce((o,k)=>o===undefined||o===null?undefined:ownData(o,k),v);
function noPromotion(v){need(record(v));for(const k of ['passed','controlPassed','privacyVerified','acceptedPartialObservation','rootAcceptance','global052Acceptance']){
  const d=Object.getOwnPropertyDescriptor(v,k);if(d)need(ownData(v,k)===false);}const c=Object.getOwnPropertyDescriptor(v,'c3');if(c)need(ownData(v,'c3')==='INCOMPLETE');
  for(const [key,value]of Object.entries({schema:1,selector,scope,caseId:'AUTH_MAIL',stage})){if(Object.getOwnPropertyDescriptor(v,key))need(ownData(v,key)===value);}
  const p=Object.getOwnPropertyDescriptor(v,'privacy');if(p)need(get(v,'privacy','verified')===false);}
function privacy(v){need(get(v,'verified')===false);const out={verified:false};for(const k of ['state','scope','reason','sourceComplete','kindsComplete','captureComplete']){
  const d=Object.getOwnPropertyDescriptor(v,k);if(d){const value=ownData(v,k);need(k.endsWith('Complete')?typeof value==='boolean':value===({state:'INCOMPLETE',scope,reason:'ADMIN_SCOPE_NOT_GLOBAL_PRIVACY'})[k]);out[k]=value;}}
  return Object.freeze(out);}
function javaSummary(s){if(s===undefined||s===null)return null;need(record(s));noPromotion(s);const keys=['schema','selector','scope','caseId','result','c3','tests','failed','skipped','complete','passed','controlPassed','adminSequenceObserved','resourcesClosed','captureSafe','cancelled','expectedStatus','observedStatus','failureCategory','failureCode','failureType','failureBean','failureLine','stage'];
  const out=Object.fromEntries(keys.map(k=>[k,ownData(s,k)]));need(['tests','failed','skipped'].every(k=>integer(out[k],64))&&integer(out.failureLine,10000)
    &&['complete','adminSequenceObserved','resourcesClosed','captureSafe','cancelled'].every(k=>typeof out[k]==='boolean')&&httpStatus(out.expectedStatus)&&httpStatus(out.observedStatus)&&integer(out.failureCategory,3)&&out.passed===false&&out.controlPassed===false&&out.stage===stage
    &&out.schema===1&&out.selector===selector&&out.scope===scope&&out.caseId==='AUTH_MAIL'&&out.result==='INCOMPLETE_PRIVACY'&&out.c3==='INCOMPLETE');
  // Unknown Java catalogue entries are not echoed and cannot erase the independently typed original Node failure.
  for(const [key,allowed]of [['failureCode',codes],['failureType',javaTypes],['failureBean',beans]]){need(out[key]===null||typeof out[key]==='string');if(!allowed.includes(out[key]))out[key]=null;}
  const cases=exact(ownData(s,'cases'),['PF04']);need(['PASS','FAIL','MISSING'].includes(cases.PF04));out.cases=Object.freeze(cases);
  const p=exact(ownData(s,'privacyAdmin'),['schema','scope','caseId','stage','result','c3','passed','controlPassed','adminSequenceObserved','peerEof','brokerClosed','backendClosed','registrySixKindsObserved','helperHttp']);
  need(p.schema===1&&p.scope===scope&&p.caseId==='AUTH_MAIL'&&p.stage===stage&&p.result==='INCOMPLETE_PRIVACY'&&p.c3==='INCOMPLETE'&&p.passed===false&&p.controlPassed===false
    &&['adminSequenceObserved','peerEof','brokerClosed','backendClosed','registrySixKindsObserved'].every(k=>typeof p[k]==='boolean')&&integer(p.helperHttp));
  need(p.adminSequenceObserved===out.adminSequenceObserved);out.privacyAdmin=Object.freeze(p);return Object.freeze(out);}
const cleanupBools=['verified','registeredResourcesClosed','allDisposed','allOriginalTerminals','allVerifiedWithoutFailure','dockerVerified','dockerForced','reservationFdClosed','reservationRemoved'];
const cleanupCounts=['resources','remainingVolumes','remainingNetworks','observedResources','observedAuxiliaries'];
const cleanupKeys=['verified','registeredResourcesClosed','resources','allDisposed','allOriginalTerminals','allVerifiedWithoutFailure','dockerVerified','dockerForced','remainingVolumes','remainingNetworks','observedResources','observedAuxiliaries','reservationFdClosed','reservationRemoved'];
export function adminCleanup(e){
  const source=get(e,'direct','resources'),rows=source===undefined||source===null?null:array(source),bool=v=>typeof v==='boolean'?v:null,count=v=>integer(v)?v:null;
  const p={verified:bool(get(e,'cleanup','verified')),registeredResourcesClosed:bool(get(e,'direct','registeredResourcesClosed')),resources:rows===null?null:rows.length,
    allDisposed:rows===null?null:rows.length>0&&rows.every(r=>get(r,'disposed')===true),allOriginalTerminals:rows===null?null:rows.length>0&&rows.every(r=>get(r,'exited')===true&&get(r,'streamClosed')===true),
    allVerifiedWithoutFailure:rows===null?null:rows.length>0&&rows.every(r=>get(r,'verified')===true&&get(r,'failed')===false),dockerVerified:bool(get(e,'dockerCleanup','verified')),
    dockerForced:bool(get(e,'dockerCleanup','forced')),remainingVolumes:count(get(e,'dockerCleanup','remainingVolumes')),remainingNetworks:count(get(e,'dockerCleanup','remainingNetworks')),
    observedResources:count(get(e,'dockerCleanup','observedResources')),observedAuxiliaries:count(get(e,'dockerCleanup','observedAuxiliaries')),reservationFdClosed:bool(get(e,'reservation','fdClosed')),reservationRemoved:bool(get(e,'reservation','removalVerified'))};
  return Object.freeze(p);
}
export const adminCleanupVerified=p=>cleanupBools.filter(k=>k!=='dockerForced').every(k=>p[k]===true)&&p.dockerForced===false&&p.resources>=2&&p.remainingVolumes===0&&p.remainingNetworks===0&&p.observedResources>=1&&p.observedAuxiliaries>=1;
export function cleanAdminNativeDiagnostic(v){if(v===null)return null;const d=exact(v,['code','type','bean','line','cases','tests','failed','stage','result','sequence','cleanup','finalization','admission']);
  need(codes.includes(d.code)&&javaTypes.includes(d.type)&&beans.includes(d.bean)&&integer(d.line,10000)&&integer(d.tests,64)&&integer(d.failed,64)
    &&['PF04:PASS','PF04:FAIL','PF04:MISSING'].includes(d.cases)&&d.stage===stage&&['INCOMPLETE_PRIVACY','INCOMPLETO','CANCELLED'].includes(d.result)&&typeof d.sequence==='boolean'&&typeof d.cleanup==='boolean');
  d.finalization=Object.freeze(array(d.finalization,8).map(v=>{need(phases.includes(v));return v;}));d.admission=sameClosed(d.admission,admissionModel);return Object.freeze(d);}
function diagnostic(e,j,cleanup){if(j===null||get(e,'admission')===undefined)return null;
  const finalization=array(get(e,'reportFailures'),8).map(v=>{const p=ownData(v,'phase');need(phases.includes(p));return p;});
  return cleanAdminNativeDiagnostic({code:j.failureCode,type:j.failureType,bean:j.failureBean,line:j.failureLine,cases:'PF04:'+j.cases.PF04,tests:j.tests,failed:j.failed,stage:j.stage,
    result:get(e,'result'),sequence:get(e,'adminSequenceObserved'),cleanup:cleanup.verified===true&&cleanup.dockerVerified===true,finalization,admission:get(e,'admission')});}
const rootKeys=['selector','scope','caseId','stage','passed','controlPassed','c3','result','exitCode','adminSequenceObserved','adminSourcesVerified','stable','cancelled','timedOut','nativeFailure','unknownOutput','stderrBytes'];
const rootBools=['adminSequenceObserved','adminSourcesVerified','stable','cancelled','timedOut','nativeFailure','unknownOutput'];
function rootCopy(e){const r=Object.fromEntries(rootKeys.map(k=>[k,ownData(e,k)]));need(r.selector===selector&&r.scope===scope&&r.caseId==='AUTH_MAIL'&&r.stage===stage&&r.passed===false&&r.controlPassed===false&&r.c3==='INCOMPLETE'
  &&['INCOMPLETE_PRIVACY','INCOMPLETO','CANCELLED'].includes(r.result)&&integer(r.exitCode)&&integer(r.stderrBytes)&&rootBools.every(k=>typeof r[k]==='boolean'));
  r.privacy=privacy(ownData(e,'privacy'));return Object.freeze(r);}
function nominal(p){const r=p.root,j=p.java,n=p.node;
  return r.result==='INCOMPLETE_PRIVACY'&&r.exitCode===1&&r.adminSequenceObserved&&r.adminSourcesVerified&&r.stable&&['cancelled','timedOut','nativeFailure','unknownOutput'].every(k=>!r[k])&&r.stderrBytes===0&&p.reportFailures===0
    &&r.privacy.scope===scope&&r.privacy.state==='INCOMPLETE'&&r.privacy.sourceComplete===true&&r.privacy.kindsComplete===true&&r.privacy.captureComplete===true&&r.privacy.reason==='ADMIN_SCOPE_NOT_GLOBAL_PRIVACY'
    &&p.sourceSha256!==null&&p.compiled?.length===2&&p.dependencyCount===151&&p.javaExit===0&&p.nodeExit===0&&p.javaSignalNull&&p.nodeSignalNull&&p.nodeTransportVerified===true&&p.nodeSequenceObserved===true
    &&j!==null&&j.tests===1&&j.failed===0&&j.skipped===0&&j.complete&&!j.cancelled&&j.adminSequenceObserved&&j.cases.PF04==='PASS'&&j.resourcesClosed&&j.captureSafe&&j.failureCode==='NONE'&&j.failureType==='NONE'&&j.failureBean==='NONE'&&j.failureLine===0&&j.failureCategory===0
    &&j.privacyAdmin.peerEof&&j.privacyAdmin.brokerClosed&&j.privacyAdmin.backendClosed&&j.privacyAdmin.registrySixKindsObserved&&j.privacyAdmin.helperHttp===0
    &&n!==null&&n.code==='OK'&&n.adminSequenceObserved&&n.sequenceObserved&&n.captureComplete&&n.originalsVerified&&n.fdClosed&&n.counts.functional===9&&n.counts.assertions===7
    &&adminCleanupVerified(p.cleanup)&&p.nativeDiagnostic!==null;
}
export function projectAdminObservation(e){need(record(e)&&ownData(e,'schema')===1&&runOK(ownData(e,'run')));noPromotion(e);
  const root=rootCopy(e),setup=ownData(e,'setup');let node=null,nodeExit=null,nodeSignalNull=false,nodeTransportVerified=null,nodeSequenceObserved=null;
  if(setup!==undefined&&setup!==null){noPromotion(setup);need(['passed','controlPassed','privacyVerified'].every(k=>ownData(setup,k)===false));
    const s=ownData(setup,'summary');if(s!==undefined&&s!==null){noPromotion(s);node=privacyAdminEnd(s);}
    const exit=ownData(setup,'exit');if(exit!==undefined&&exit!==null){const v=ownData(exit,'code');need(integer(v));nodeExit=v;nodeSignalNull=ownData(exit,'signal')===null;}
    for(const k of ['transportVerified','adminSequenceObserved']){const v=ownData(setup,k);need(v===undefined||typeof v==='boolean');if(k==='transportVerified')nodeTransportVerified=v??null;else nodeSequenceObserved=v??null;}}
  const j=javaSummary(ownData(e,'summary')),cleanup=adminCleanup(e),failures=ownData(e,'reportFailures');need(failures===undefined||Array.isArray(failures));const reportFailures=failures===undefined?null:array(failures,8).length;
  const compiledSource=ownData(e,'compiled'),compiled=compiledSource===undefined||compiledSource===null?null:array(compiledSource,2).map(v=>{need(hash(v));return v;});
  const deps=ownData(e,'dependencyBindings');let dependencyCount=null;if(deps!==undefined&&deps!==null){const rows=array(deps),files=new Set();for(const row of rows){
    const file=ownData(row,'file');need(typeof file==='string'&&file.length>0&&hash(ownData(row,'sha256'))&&!files.has(file));files.add(file);}dependencyCount=rows.length;}
  const source=ownData(e,'source'),sourceSha256=source===undefined||source===null?null:ownData(source,'sha256');need(sourceSha256===null||hash(sourceSha256));
  let nativeDiagnostic=null;try{nativeDiagnostic=diagnostic(e,j,cleanup);}catch{/* Unsupported finite diagnostic is UNKNOWN, never raw forwarded. */}
  const exit=ownData(e,'exit'),javaExit=exit===undefined||exit===null?null:ownData(exit,'code');need(javaExit===null||integer(javaExit));
  const p={schema:1,kind:'UNKNOWN',run:ownData(e,'run'),root,node,java:j,cleanup,reportFailures,sourceSha256,compiled:compiled&&Object.freeze(compiled),dependencyCount,
    javaExit,nodeExit,javaSignalNull:exit!==undefined&&exit!==null&&ownData(exit,'signal')===null,nodeSignalNull,nodeTransportVerified,nodeSequenceObserved,nativeDiagnostic,
    expectedPartial:false,acceptedPartialObservation:false,rootAcceptance:false,global052Acceptance:false};
  const knownFailure=root.cancelled||root.timedOut||root.nativeFailure||root.result!=='INCOMPLETE_PRIVACY'||node!==null&&node.code!=='OK';
  p.kind=node===null?'UNKNOWN':nominal(p)?'NOMINAL':knownFailure?'FAILURE':'UNKNOWN';p.expectedPartial=p.kind==='NOMINAL';return Object.freeze(p);
}
export function cleanAdminObservation(v){const keys=['schema','kind','run','root','node','java','cleanup','reportFailures','sourceSha256','compiled','dependencyCount','javaExit','nodeExit','javaSignalNull','nodeSignalNull','nodeTransportVerified','nodeSequenceObserved','nativeDiagnostic','expectedPartial','acceptedPartialObservation','rootAcceptance','global052Acceptance'];
  const p=exact(v,keys);need(p.schema===1&&runOK(p.run)&&['NOMINAL','FAILURE','UNKNOWN'].includes(p.kind)&&p.expectedPartial===(p.kind==='NOMINAL')&&['acceptedPartialObservation','rootAcceptance','global052Acceptance'].every(k=>p[k]===false));
  const r=exact(p.root,[...rootKeys,'privacy']);rootCopy(r);const j=p.java===null?null:javaSummary(p.java),n=p.node===null?null:privacyAdminEnd(p.node);
  const c=exact(p.cleanup,cleanupKeys);need(cleanupBools.every(k=>c[k]===null||typeof c[k]==='boolean')&&cleanupCounts.every(k=>c[k]===null||integer(c[k])));
  need(['javaSignalNull','nodeSignalNull'].every(k=>typeof p[k]==='boolean')&&['nodeTransportVerified','nodeSequenceObserved'].every(k=>p[k]===null||typeof p[k]==='boolean')
    &&['javaExit','nodeExit','reportFailures','dependencyCount'].every(k=>p[k]===null||integer(p[k]))&&(p.sourceSha256===null||hash(p.sourceSha256)));
  if(p.compiled!==null)need(array(p.compiled,2).every(hash));const d=cleanAdminNativeDiagnostic(p.nativeDiagnostic);
  const model={...p,root:{...r,privacy:privacy(r.privacy)},node:n,java:j,cleanup:c,nativeDiagnostic:d};sameClosed(v,model);if(p.kind==='NOMINAL')need(nominal(model));return sameClosed(v,model);
}
export function decodeAdminOriginal(stdout,stderr,observation){const unknown=()=>({schema:1,status:'UNKNOWN',allTokensClassified:false,stderrObserved:typeof stderr==='string'&&stderr!=='',acceptedPartialObservation:false});
  if(typeof stdout!=='string'||typeof stderr!=='string')return unknown();let o,d;try{o=cleanAdminObservation(observation);d=o.nativeDiagnostic;if(d===null)return unknown();}catch{return unknown();}
  const split=s=>s===''?[]:s.endsWith('\n')?s.slice(0,-1).split('\n').map(l=>l.endsWith('\r')?l.slice(0,-1):l):null;
  const out=split(stdout),err=split(stderr);if(!out||!err)return unknown();const terminal=`CRM-052 ${selector} result=${d.result} tests=${d.tests} failed=${d.failed} stage=${stage} cleanup=${d.cleanup} adminSequenceObserved=${d.sequence} report=`;
  const banner='CRM-054 admission controls tests=8 result=PASS',seen=new Set();let admitted=false,ended=false;
  for(let i=0;i<out.length;i++){const line=out[i];if(['[INFO] BUILD SUCCESS','Apache Maven 3.9.16','Java version: 21.0.12','javac 21.0.12'].includes(line)&&!admitted&&!ended&&!seen.has(line)){seen.add(line);continue;}
    if(line===banner&&!admitted&&!ended){admitted=true;continue;}
    if(!admitted||ended||i!==out.length-1||!line.startsWith(terminal)||line.slice(terminal.length).replaceAll('\\','/')!==`reports/privacy-browser/${o.run}/summary.json`)return unknown();ended=true;}
  const expected=d.finalization.map(p=>`INCIDENCIA: business finalization failed at ${p}; no raw diagnostic forwarded.`);
  if(!d.sequence)expected.push(`INCIDENCIA: native validation failed/incomplete; code=${d.code} type=${d.type} bean=${d.bean} line=${d.line} cases=${d.cases}; no raw diagnostics forwarded.`);
  if(!ended||!admitted||err.length!==expected.length||err.some((s,i)=>s!==expected[i]))return unknown();return {schema:1,status:err.length?'KNOWN_FAILURE':'KNOWN_OUTPUT',allTokensClassified:true,stderrObserved:err.length>0,acceptedPartialObservation:o.kind==='NOMINAL'&&err.length===0};
}
