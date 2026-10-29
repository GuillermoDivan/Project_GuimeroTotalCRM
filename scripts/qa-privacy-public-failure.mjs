// Pure failure/UNKNOWN data only. No imports of SUT/caller/instrument/IO, no GO, actor or nominal acceptance authority.
import {types} from 'node:util';

const rejected=()=>new Error('PUBLIC_FAILURE_PROJECTION_REJECTED');
const need=value=>{if(!value)throw rejected();};
function closed(value,required,optional=[]){
  need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const keys=Reflect.ownKeys(value),allowed=[...required,...optional];need(keys.every(k=>typeof k==='string'&&allowed.includes(k))&&required.every(k=>keys.includes(k)));
  const copy=Object.create(null);for(const key of keys){const field=Object.getOwnPropertyDescriptor(value,key);need(field&&'value'in field);copy[key]=field.value;}return copy;
}
const nodeCodes=Object.freeze(['OK','PRIVACY_PUBLIC_SETUP_STOPPED','PRIVACY_PUBLIC_SETUP_CLOSE','PRIVACY_PUBLIC_SETUP_BOOTSTRAP',
  'PRIVACY_PUBLIC_SETUP_FAILED','PRIVACY_PUBLIC_ENTRY_ADMISSION','PRIVACY_PUBLIC_ENTRY_SOURCE','PRIVACY_PUBLIC_ENTRY_CLOSE']);
const ownerCodes=Object.freeze(['OK','AUTH_MAIL_STOPPED','AUTH_MAIL_HTTP','AUTH_MAIL_STATUS','AUTH_MAIL_BROKER','AUTH_MAIL_REGISTRATION',
  'AUTH_MAIL_DENIAL','AUTH_MAIL_MAIL','AUTH_MAIL_LINK','AUTH_MAIL_INVALID','AUTH_MAIL_DETACH','AUTH_MAIL_NEGATIVE_RESPONSE','AUTH_MAIL_NEGATIVE_UI',
  'AUTH_MAIL_REGISTER_NAVIGATION','AUTH_MAIL_REGISTER_FORM','AUTH_MAIL_REGISTER_SUBMIT',
  'AUTH_MAIL_LOGIN_NAVIGATION','AUTH_MAIL_LOGIN_FORM','AUTH_MAIL_LOGIN_SUBMIT','AUTH_MAIL_LOGIN_RESPONSE',
  'AUTH_MAIL_INVALID_NAVIGATION','AUTH_MAIL_INVALID_RESPONSE','AUTH_MAIL_INVALID_DOM',
  'AUTH_MAIL_CONFIRM_NAVIGATION','AUTH_MAIL_CONFIRM_DOM','AUTH_MAIL_REPEAT_NAVIGATION','AUTH_MAIL_REPEAT_DOM',
  'PRIVACY_PUBLIC_BRIDGE_REJECTED','PRIVACY_PUBLIC_OWNER_ADMISSION','PRIVACY_PUBLIC_OWNER_STOPPED','PRIVACY_PUBLIC_OWNER_FAILED',
  'PRIVACY_PUBLIC_OWNER_CLOSE','PRIVACY_PUBLIC_OWNER_CLOSE_TIMEOUT','PRIVACY_PUBLIC_OWNER_SOURCE','PRIVACY_PUBLIC_OWNER_ARTIFACTS','PRIVACY_PUBLIC_OWNER_FILES']);
const stages=Object.freeze(['BOOTSTRAP','PEER','CHANNEL_CREATE','CHANNEL_READY','AUTH_SESSION','APP_BUILD','INDEX_PROBE','INDEX_CHECK',
  'OWNER_CREATE','OWNER_READY','OWNER_JOIN','OWNER_CHECK','APP_CLOSE','CHANNEL_END','COMPLETE','ORIGINALS_CHECK']);
const ownerFlags=Object.freeze(['filesCreating','browserCreating','browserObserved','browserJoined','filesJoined','closed',
  'captureSourceComplete','artifactsObserved','artifactSafe']);
const ownerFields=Object.freeze(['code','cleanupCode','state',...ownerFlags,'registrations','counts']);
const integer=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
function counts(value){if(value===null)return null;const s=closed(value,['browser','options','responses','assertions','auxiliary']);
  need(s.auxiliary===null&&['browser','options','responses','assertions'].every(k=>integer(s[k],k==='assertions'?4:100)));
  return Object.freeze({...s});
}
function owner(value){if(value===null)return null;const s=closed(value,ownerFields);
  need(ownerCodes.includes(s.code)&&[null,'PRIVACY_PUBLIC_OWNER_CLOSE','PRIVACY_PUBLIC_OWNER_ARTIFACTS'].includes(s.cleanupCode)
    &&['OPENING_OR_RUNNING','CLOSING','CLOSED_PARTIAL'].includes(s.state)&&ownerFlags.every(k=>typeof s[k]==='boolean')&&integer(s.registrations,4));
  return Object.freeze({...s,counts:counts(s.counts)});
}
function diagnostic(value){const s=closed(value,['schema','stage'],['owner']);need(s.schema===1&&stages.includes(s.stage));
  // Missing owner is unknown/null, never reconstructed from stage. A PRESENT invalid/undefined owner rejects.
  return Object.freeze({schema:1,stage:s.stage,owner:Object.hasOwn(s,'owner')?owner(s.owner):null});
}

/** Minimal CLOSED data slice for a later adapter, not the whole arbitrary SUT evidence:
 * {schema:1, passed:false, controlPassed:false, privacyVerified:false, c3:'INCOMPLETE',
 *  code?:string|null, result?:'INCOMPLETE'|'INCOMPLETE_PRIVACY'|null, counts?:null|{browser,options,responses,assertions,auxiliary:null}, publicDiagnostic?:...}
 * The adapter must select DATA descriptors from evidence.setup.summary (or the original Node summary),
 * preserving actual flags and first checking root/Node promotions; never substitute false for true.
 * No method/error/stack/transport/report/cleanup field belongs to this API. This is NOT cleanProjection.
 */
export function projectPublicFailure(value){
  const s=closed(value,['schema','passed','controlPassed','privacyVerified','c3'],['code','result','counts','publicDiagnostic']);
  need(s.schema===1&&s.passed===false&&s.controlPassed===false&&s.privacyVerified===false&&s.c3==='INCOMPLETE');
  const originalCode=Object.hasOwn(s,'code')?s.code:null,result=Object.hasOwn(s,'result')?s.result:null;
  need(originalCode===null||typeof originalCode==='string');need([null,'INCOMPLETE','INCOMPLETE_PRIVACY'].includes(result));
  if(originalCode==='OK'&&result==='INCOMPLETE_PRIVACY')throw new Error('PUBLIC_FAILURE_NOT_FAILURE');
  const code=nodeCodes.includes(originalCode)?originalCode:null;
  need(code!=='OK'||result===null);need(code===null||code==='OK'||result!=='INCOMPLETE_PRIVACY');
  const projectedCounts=Object.hasOwn(s,'counts')?counts(s.counts):null;
  return Object.freeze({schema:1,kind:'PUBLIC_FAILURE_OR_UNKNOWN',status:code!==null&&code!=='OK'?'FAILURE':'UNKNOWN',
    passed:false,controlPassed:false,privacyVerified:false,acceptedPartialObservation:false,rootAcceptance:false,global052Acceptance:false,c3:'INCOMPLETE',
    code,codeKnown:code!==null,result,counts:projectedCounts,
    ...(Object.hasOwn(s,'publicDiagnostic')?{publicDiagnostic:diagnostic(s.publicDiagnostic)}:{})});
}

// Select only OWN DATA descriptors; unrelated evidence extensions are neither read nor copied.
// Unlike closed(), this deliberately does not enumerate an arbitrary root/summary or inspect raw/error fields.
function select(value,required,optional=[]){
  need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const copy=Object.create(null);
  for(const key of [...required,...optional]){
    const field=Object.getOwnPropertyDescriptor(value,key);
    need(field?'value'in field:!required.includes(key));
    if(field)copy[key]=field.value;
  }
  return copy;
}
const acceptanceFields=Object.freeze(['acceptedPartialObservation','rootAcceptance','global052Acceptance']);
function noPromotion(s){
  for(const key of ['passed','controlPassed','privacyVerified',...acceptanceFields])if(Object.hasOwn(s,key))need(s[key]===false);
  if(Object.hasOwn(s,'c3'))need(s.c3==='INCOMPLETE');
  if(Object.hasOwn(s,'schema'))need(s.schema===1);
  if(Object.hasOwn(s,'privacy'))need(select(s.privacy,['verified']).verified===false);
}
/** Pure adapter for the qa-business-runtime PUBLIC return/finalized evidence (not a runner or acceptance gate).
 * Required root: schema1, passed/controlPassed:false, privacy:{verified:false}, c3:INCOMPLETE, setup.
 * Required setup: passed/controlPassed/privacyVerified:false. Actual child outcome has no schema or c3.
 * Present summary: schema1, passed/controlPassed/privacyVerified:false, c3:INCOMPLETE; optional DTO data only.
 * Known acceptance aliases at ALL three levels, optional privacy objects/flags and C3 must not promote.
 * Absent/null summary is UNKNOWN from validated root+setup flags/root C3, NOT an assertion about missing
 * Node summary flags or capture/terminal completion. Missing setup/flags or present invalid summary rejects.
 * No coercion, getters, Proxy traps, full-summary dump, inferred code/counts/diagnostic or raw error export.
 */
export function projectPublicFailureEvidence(evidence){
  const root=select(evidence,['schema','passed','controlPassed','privacy','c3','setup'],['privacyVerified','result',...acceptanceFields]);
  noPromotion(root);
  if(Object.hasOwn(root,'result'))need([null,'INCOMPLETO','CANCELLED','INCOMPLETE','INCOMPLETE_PRIVACY'].includes(root.result));
  const setup=select(root.setup,['passed','controlPassed','privacyVerified'],['schema','c3','privacy','summary',...acceptanceFields]);
  noPromotion(setup);
  if(!Object.hasOwn(setup,'summary')||setup.summary===null){
    return projectPublicFailure({schema:root.schema,passed:root.passed,controlPassed:setup.controlPassed,privacyVerified:setup.privacyVerified,c3:root.c3});
  }
  const summary=select(setup.summary,['schema','passed','controlPassed','privacyVerified','c3'],
    ['code','result','counts','publicDiagnostic','privacy',...acceptanceFields]);
  noPromotion(summary);
  const slice=Object.create(null);
  for(const key of ['schema','passed','controlPassed','privacyVerified','c3','code','result','counts','publicDiagnostic']){
    if(Object.hasOwn(summary,key))slice[key]=summary[key];
  }
  return projectPublicFailure(slice);
}

// Finite legacy fixedCode domain: qa125/contract.mjs:16-17, potentially emitted by run/invoke's catch.
// These are DATA constants, not copied validators/gates/lifetime machinery and not a wildcard QA125_* rule.
const inheritedCodes=('UNCLASSIFIED_FAILURE INPUT_PATH CLOSED_OBJECT PROJECTION_EXTRA_OR_MISSING_FIELD COMPILED_PROJECTION PROJECTION_VALUE PARTIAL_PROJECTION_REJECTED '
  +'FREEZE_KEYS FREEZE_GATE_KEYS EXECUTION_NOT_AUTHORIZED TOOL_BINDING JAVA_BINARY_BINDING OBSERVATION_AND_COMPILED_CONTRACT INPUTS_NOT_FROZEN REQUIRED_INPUT_MISSING '
  +'DEPENDENCIES_NOT_FROZEN SOURCE_TREES_NOT_FROZEN SOURCE_TREE_COVERAGE BINDING_KEYS STATIC_IMPORT_NOT_FROZEN PROOF_REFERENCE PROOF_DIGEST PROOF_KEYS PROOF_ACCEPTANCE '
  +'PROOF_CASES RECEIPT_REFERENCE RECEIPT_DIGEST PROOF_INPUTS PROOF_VERSION PROOF_COVERAGE RECONCILIATION_PENDING PREPARED_COMPILE_PROOF PROOF_EXTRA_DATA MANIFEST_DRIFT '
  +'TREE_IDENTITY GO_FREEZE_DRIFT INPUT_IDENTITY NAMESPACE_IDENTITY NAMESPACE_RUN NAMESPACE_ROOT_DRIFT PRIOR_NAMESPACE_CHANGED UNEXPECTED_RUN_NAMESPACE '
  +'UNEXPECTED_NAMESPACE_RESIDUE SUT_RUN_ID SUT_REPORT_IDENTITY SUT_REPORT_DRIFT SUT_REPORT_POSTSTAT RETURN_REPORT_DISAGREE SUT_DEPENDENCY_BINDING '
  +'SUT_COMPILED_OR_SOURCE_BINDING REPORT_REFERENCE REPORT_POST_CLOSE_DRIFT IPC_DISCONNECTED IPC_WRITE CHILD_ADMISSION CHILD_SOURCE_DRIFT NO_INVOCATION_COMMAND '
  +'CHILD_POST_SOURCE_DRIFT CREATOR_UNKNOWN_NO_HANDLE PRE_SOURCE_MISMATCH_NO_ACTOR PRE_SOURCE_TREE_MISMATCH RESERVATION_PRESENT_NO_ACTOR TEMP_REQUIRED IPC_SHAPE '
  +'READY_BINDING TERMINAL_SHAPE PARTIAL_PROOF_REJECTED EVIDENCE_WRITE_FAILED OBSERVER_INSTALL_FAILED PRECREATOR_OBSERVER_FAILED CREATOR_REENTRY_REJECTED')
  .split(' ').map(s=>'QA125_'+s);
// Actual incident sites absent from that inherited fixedCode set:
// qa134/run:32-35,38,50; qa125/run:13,15,17,37,51-55,61,79-80; qa125/contract:201-206.
const emittedCodes=Object.freeze(['QA125_ORIGINAL_CAPTURE_INCOMPLETE','QA125_STDERR_OBSERVED','QA125_ORIGINAL_EOF_FAILED','QA125_ORIGINAL_STREAM_ERROR',
  'QA125_PROCESS_ERROR_NOT_TERMINAL','QA125_UNEXPECTED_PROCESS_EXIT','QA125_INVOCATION_CHANNEL_FAILED','QA125_POST_SOURCE_DRIFT',
  'QA125_RESERVATION_RETAINED_NO_EXTERNAL_CLEANUP','QA125_OBSERVER_OR_PROCESS_FAILURE_NOT_TERMINAL','QA125_EXTERNAL_STOP_OBSERVED_NO_FAKE_CLEANUP',
  'QA125_OBSERVATION_DEADLINE_UNKNOWN_STILL_WAITING','QA125_UNCLASSIFIED_OR_FAILED_ORIGINAL','QA125_TERMINAL_LINE_MISSING']);
export const publicIncidentCodes=Object.freeze([...new Set([...inheritedCodes,...emittedCodes])]);
const recognized=new Set(publicIncidentCodes);
const lifetimeCodes=new Set(['QA125_CREATOR_UNKNOWN_NO_HANDLE','QA125_OBSERVER_INSTALL_FAILED','QA125_PRECREATOR_OBSERVER_FAILED','QA125_CREATOR_REENTRY_REJECTED',
  'QA125_PROCESS_ERROR_NOT_TERMINAL','QA125_OBSERVER_OR_PROCESS_FAILURE_NOT_TERMINAL','QA125_EXTERNAL_STOP_OBSERVED_NO_FAKE_CLEANUP','QA125_OBSERVATION_DEADLINE_UNKNOWN_STILL_WAITING']);
const outputCodes=new Set(['QA125_ORIGINAL_CAPTURE_INCOMPLETE','QA125_STDERR_OBSERVED','QA125_ORIGINAL_EOF_FAILED','QA125_ORIGINAL_STREAM_ERROR',
  'QA125_UNEXPECTED_PROCESS_EXIT','QA125_UNCLASSIFIED_OR_FAILED_ORIGINAL','QA125_TERMINAL_LINE_MISSING']);
/** Only a validated code STRING, never an Error/IPC envelope/stderr text. Recognition is not benign stderr, result or terminal proof. */
export function classifyPublicIncident(value){const known=typeof value==='string'&&recognized.has(value);
  return Object.freeze({schema:1,recognized:known,code:known?value:'UNRECOGNIZED_INCIDENT',
    category:!known||value==='QA125_UNCLASSIFIED_FAILURE'?'UNKNOWN':lifetimeCodes.has(value)?'LIFETIME_UNKNOWN':outputCodes.has(value)?'ORIGINAL_OUTPUT_FAILURE':'INSTRUMENT_FAILURE',
    acceptedPartialObservation:false,rootAcceptance:false,global052Acceptance:false,passed:false,controlPassed:false,privacyVerified:false});
}
