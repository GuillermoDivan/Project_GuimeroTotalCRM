// Pure export/decoder boundary. No SUT, processes, files, acceptance or launch authority.
import {types} from 'node:util';
import {projectPublicFailureEvidence} from './qa-privacy-public-failure.mjs';

const reject=()=>{throw new Error('PUBLIC_OBSERVATION_REJECTED');};
const need=v=>{if(!v)reject();};
const record=v=>v&&typeof v==='object'&&!types.isProxy(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
export function ownData(o,k){need(record(o));const d=Object.getOwnPropertyDescriptor(o,k);need(!d||'value'in d);return d?.value;}
// Clone a CLOSED tree against a trusted model, without invoking accessors/Proxy traps/toJSON.
export function sameClosed(value,model){
  if(model===null||typeof model!=='object'){need(Object.is(value,model));return model;}
  if(Array.isArray(model)){
    need(Array.isArray(value)&&!types.isProxy(value)&&value.length===model.length&&value.length<=10000
      &&Reflect.ownKeys(value).length===model.length+1);
    return Object.freeze(model.map((v,i)=>{const d=Object.getOwnPropertyDescriptor(value,String(i));need(d&&'value'in d);return sameClosed(d.value,v);}));
  }
  need(record(value));const keys=Reflect.ownKeys(value),expected=Object.keys(model);
  need(keys.length===expected.length&&keys.every(k=>expected.includes(k)));
  return Object.freeze(Object.fromEntries(expected.map(k=>[k,sameClosed(ownData(value,k),model[k])])));
}
const runPattern=/^\d{17}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const codes=Object.freeze(['NONE','UNCLASSIFIED','UNRESOLVED_PLACEHOLDER',
  ...['DataSourceProperties','JpaProperties','EntityManagerFactory','JavaMailSender','Clock'].map(v=>'MISSING_'+v),
  'BUSINESS_ASSERTION_FAILED','LOGBACK_INSTALL_INCOMPLETE','BUSINESS_BOOTSTRAP_CAPTURE_INCOMPLETE',
  'BUSINESS_SPRING_ADMISSION_REJECTED','BUSINESS_BEAN_ADMISSION_REJECTED']);
const typesAllowed=Object.freeze(['NONE','BeanCreationException','NoSuchBeanDefinitionException','UnsatisfiedDependencyException',
  'BeanDefinitionOverrideException','ConfigurationPropertiesBindException','BindException','IllegalStateException','IllegalArgumentException',
  'PersistenceException','AnnotationException','MappingException','SchemaManagementException','FlywayException','SQLException','ClassNotFoundException']);
const beans=Object.freeze(['NONE','entityManagerFactory','flyway','flywayInitializer','dataSource','mailSender','jwtService','securityConfig',
  'jwtDecoder','authService','emailVerificationService','migrationEnvironmentGate','checkedMysqlMigration']);
const phases=Object.freeze(['cleanup','docker-cleanup','cancel-close','privacy','reservation-release','report-write']);
const int=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
// Runtime retains exactly these original admission fields (not the admission runner's full report).
// Absence is legacy-compatible; a present invalid/null/accessor value must invalidate the diagnostic.
function admissionField(value){
  need(record(value));const d=Object.getOwnPropertyDescriptor(value,'admission');
  if(!d)return {};
  need('value'in d);
  return {admission:sameClosed(d.value,{tests:8,passed:true,scope:'NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP'})};
}
export function cleanNativeDiagnostic(value){
  if(value===null)return null;
  const d=Object.fromEntries(['code','type','bean','line','cases','tests','failed','stage','result','sequence','cleanup','finalization'].map(k=>[k,ownData(value,k)]));
  need(codes.includes(d.code)&&typesAllowed.includes(d.type)&&beans.includes(d.bean)&&int(d.line,10000)&&int(d.tests,64)&&int(d.failed,64)
    &&['MISSING','PF03:PASS','PF03:FAIL','PF03:MISSING'].includes(d.cases)&&['NO_SUMMARY','PUBLIC_AUTH_MAIL'].includes(d.stage)
    &&['INCOMPLETE_PRIVACY','INCOMPLETO','CANCELLED'].includes(d.result)&&typeof d.sequence==='boolean'&&typeof d.cleanup==='boolean');
  need(Array.isArray(d.finalization)&&!types.isProxy(d.finalization)&&d.finalization.length<=8);
  const list=[];for(let i=0;i<d.finalization.length;i++){const descriptor=Object.getOwnPropertyDescriptor(d.finalization,String(i));need(descriptor&&'value'in descriptor&&phases.includes(descriptor.value));list.push(descriptor.value);}
  return sameClosed(value,{...d,finalization:list,...admissionField(value)});
}
function diagnostic(e){
  const summary=ownData(e,'summary');let code='NONE',type='NONE',bean='NONE',line=0,cases='MISSING',tests=0,failed=0,stage='NO_SUMMARY';
  if(summary!==null&&summary!==undefined){
    code=ownData(summary,'failureCode');type=ownData(summary,'failureType');bean=ownData(summary,'failureBean');line=ownData(summary,'failureLine');
    tests=ownData(summary,'tests');failed=ownData(summary,'failed');stage=ownData(summary,'stage');
    const c=ownData(summary,'cases');need(record(c)&&Reflect.ownKeys(c).length===1);const status=ownData(c,'PF03');
    need(['PASS','FAIL','MISSING'].includes(status));cases='PF03:'+status;
  }
  need(codes.includes(code)&&typesAllowed.includes(type)&&beans.includes(bean)&&int(line,10000)&&int(tests,64)&&int(failed,64)
    &&['NO_SUMMARY','PUBLIC_AUTH_MAIL'].includes(stage));
  const failures=ownData(e,'reportFailures');need(Array.isArray(failures)&&!types.isProxy(failures)&&failures.length<=8);
  const finalization=[];
  for(let i=0;i<failures.length;i++){
    const d=Object.getOwnPropertyDescriptor(failures,String(i));need(d&&'value'in d);const phase=ownData(d.value,'phase');
    need(phases.includes(phase));finalization.push(phase);
  }
  const result=ownData(e,'result'),sequence=ownData(e,'publicSequenceObserved'),cleanup=ownData(e,'cleanup'),docker=ownData(e,'dockerCleanup');
  need(['INCOMPLETE_PRIVACY','INCOMPLETO','CANCELLED'].includes(result)&&typeof sequence==='boolean');
  const a=ownData(cleanup,'verified'),b=ownData(docker,'verified');need(typeof a==='boolean'&&typeof b==='boolean');
  return Object.freeze({code,type,bean,line,cases,tests,failed,stage,result,sequence,cleanup:a&&b,finalization:Object.freeze(finalization),...admissionField(e)});
}

/** Failure is ALWAYS projected from original flags, and compared with the ORIGINAL runtime publicFailure.
 * UNAVAILABLE is only its fixed two-field observation; it supplies no cause or invented failure flags.
 * Nominal callbacks are the existing strict observer, never used on a rejected/failed source. */
export function projectPublicObservation(e,{projectNominal,cleanNominal}={}){
  const run=ownData(e,'run');need(typeof run==='string'&&runPattern.test(run));
  const original=ownData(e,'publicFailure');let kind,nominal=null,failureSource=null,publicFailure=null;
  if(original!==undefined&&ownData(original,'status')==='UNAVAILABLE'){
    publicFailure=sameClosed(original,{schema:1,status:'UNAVAILABLE'});kind='UNAVAILABLE';
  }else{
    try{failureSource=projectPublicFailureEvidence(e);}
    catch(error){
      const message=Object.getOwnPropertyDescriptor(error,'message');
      if(message?.value!=='PUBLIC_FAILURE_NOT_FAILURE')throw error;
      need(original===undefined&&typeof projectNominal==='function'&&typeof cleanNominal==='function');
      nominal=cleanNominal(projectNominal(e));kind='NOMINAL';
    }
    if(failureSource){publicFailure=sameClosed(original,failureSource);kind=failureSource.status;}
  }
  let nativeDiagnostic=null;try{nativeDiagnostic=diagnostic(e);}catch{/* Unknown finite diagnostic, never export arbitrary source. */}
  return Object.freeze({schema:1,kind,run,nominal,failureSource,publicFailure,nativeDiagnostic,
    expectedPartial:kind==='NOMINAL',acceptedPartialObservation:false,rootAcceptance:false,global052Acceptance:false});
}

/** Complete strings ONLY: caller supplies OriginalOutputCapture.text AFTER both EOF/close and process exit/close.
 * Source-bound at the operational callsite. Unknown/extra/incomplete/quota never matches a clean prefix.
 * Schema-prefixed Java codes outside the finite catalogue deliberately remain UNKNOWN, not a wildcard. */
export function decodePublicOriginal(stdout,stderr,observation){
  const unknown=()=>({schema:1,status:'UNKNOWN',allTokensClassified:false,stderrObserved:stderr!=='',acceptedPartialObservation:false});
  if(typeof stdout!=='string'||typeof stderr!=='string')return unknown();
  let d,kind,run;try{
    d=cleanNativeDiagnostic(ownData(observation,'nativeDiagnostic'));kind=ownData(observation,'kind');run=ownData(observation,'run');
    need(['NOMINAL','FAILURE','UNKNOWN','UNAVAILABLE'].includes(kind)&&typeof run==='string'&&runPattern.test(run)
      &&ownData(observation,'expectedPartial')===(kind==='NOMINAL')
      &&['acceptedPartialObservation','rootAcceptance','global052Acceptance'].every(k=>ownData(observation,k)===false));
  }catch{return unknown();}if(!d)return unknown();
  const split=s=>{if(!s)return [];if(!s.endsWith('\n'))return null;return s.slice(0,-1).split('\n').map(l=>l.endsWith('\r')?l.slice(0,-1):l);};
  const out=split(stdout),err=split(stderr);if(!out||!err)return unknown();
  const report='reports/privacy-browser/'+run+'/summary.json';
  const terminal=`CRM-052 privacy-browser-public-auth-mail result=${d.result} tests=${d.tests} failed=${d.failed} stage=${d.stage} cleanup=${d.cleanup} publicSequenceObserved=${d.sequence} report=`;
  const admitted=ownData(d,'admission');
  const admission=admitted?`CRM-054 admission controls tests=${admitted.tests} result=PASS`:null;
  let terminals=0,admissions=0;const banners=new Set();
  for(let i=0;i<out.length;i++){
    const s=out[i];
    if(['[INFO] BUILD SUCCESS','Apache Maven 3.9.16','Java version: 21.0.12','javac 21.0.12'].includes(s)&&terminals===0&&admissions===0&&!banners.has(s)){banners.add(s);continue;}
    if(admission!==null&&s===admission&&admissions===0&&terminals===0){admissions++;continue;}
    if(admissions!==(admission===null?0:1)||!s.startsWith(terminal)||s.slice(terminal.length).replaceAll('\\','/')!==report||++terminals!==1||i!==out.length-1)return unknown();
  }
  const expected=d.finalization.map(phase=>`INCIDENCIA: business finalization failed at ${phase}; no raw diagnostic forwarded.`);
  if(!d.sequence)expected.push(`INCIDENCIA: native validation failed/incomplete; code=${d.code} type=${d.type} bean=${d.bean} line=${d.line} cases=${d.cases}; no raw diagnostics forwarded.`);
  if(terminals!==1||err.length!==expected.length||err.some((s,i)=>s!==expected[i]))return unknown();
  return {schema:1,status:err.length?'KNOWN_FAILURE':'KNOWN_OUTPUT',allTokensClassified:true,stderrObserved:err.length>0,
    acceptedPartialObservation:kind==='NOMINAL'&&err.length===0};
}
