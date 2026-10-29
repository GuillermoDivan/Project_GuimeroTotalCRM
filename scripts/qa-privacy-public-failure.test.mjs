import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPublicFailure,projectPublicFailureEvidence,classifyPublicIncident,publicIncidentCodes} from './qa-privacy-public-failure.mjs';

// Explicit FAKE returned data, never captured/decoded historical output or real SUT/Native evidence.
const need=(value,code='FAILURE_PROJECTION_CONTROL')=>assert.ok(value,code);
const counts=()=>({browser:5,options:2,responses:5,assertions:4,auxiliary:null});
const snapshot=()=>({code:'PRIVACY_PUBLIC_OWNER_FAILED',cleanupCode:null,state:'CLOSED_PARTIAL',filesCreating:false,browserCreating:false,
  browserObserved:true,browserJoined:true,filesJoined:true,closed:true,captureSourceComplete:true,artifactsObserved:true,artifactSafe:true,registrations:4,counts:counts()});
const failure=()=>({schema:1,passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',code:'PRIVACY_PUBLIC_SETUP_FAILED',result:'INCOMPLETE',counts:null});
const withDiagnostic=(stage='OWNER_READY',owner=snapshot())=>({...failure(),publicDiagnostic:{schema:1,stage,owner}});
function rejected(action,expected='PUBLIC_FAILURE_PROJECTION_REJECTED'){let caught;try{action();}catch(e){caught=e;}
  need(caught instanceof Error,'EXPECTED_FIXED_ERROR');need(caught.message===expected,'FIXED_ERROR_ONLY');need(caught.cause===undefined,'NO_RAW_CAUSE');}
function safe(value){const text=JSON.stringify(value);for(const secret of ['private@example.invalid','private-password!','t'.repeat(43),'http://private.invalid/','PRIVATE_RAW_DETAIL'])need(!text.includes(secret),'NO_RAW_IN_RESULT');}

test('module exposes only pure projection/classification data and imports without any caller or SUT dependency',async()=>{
  const module=await import('./qa-privacy-public-failure.mjs?pure-import');
  need(typeof module.projectPublicFailure==='function'&&typeof module.classifyPublicIncident==='function');
  need(Object.isFrozen(module.publicIncidentCodes)&&new Set(module.publicIncidentCodes).size===module.publicIncidentCodes.length);
});
test('SETUP_FAILED with null counts preserves the finite SUT code and failure without nominal acceptance',()=>{
  const r=projectPublicFailure(failure());need(r.code==='PRIVACY_PUBLIC_SETUP_FAILED'&&r.codeKnown&&r.status==='FAILURE'&&r.counts===null);
  need(r.kind==='PUBLIC_FAILURE_OR_UNKNOWN'&&!r.passed&&!r.controlPassed&&!r.privacyVerified&&!r.acceptedPartialObservation&&!r.rootAcceptance&&!r.global052Acceptance&&r.c3==='INCOMPLETE');
  need(!Object.hasOwn(r,'publicDiagnostic'),'OPTIONAL_DIAGNOSTIC_NOT_INVENTED');safe(r);
});
test('OWNER_READY retains the owner query snapshot but not an inferred historical failure cause',()=>{
  const source=withDiagnostic(),r=projectPublicFailure(source);need(r.publicDiagnostic.stage==='OWNER_READY'&&r.publicDiagnostic.owner.code==='PRIVACY_PUBLIC_OWNER_FAILED');
  need(r.publicDiagnostic.owner.closed&&r.publicDiagnostic.owner.browserJoined&&r.publicDiagnostic.owner.counts.assertions===4);
  need(!Object.hasOwn(r,'cause')&&!Object.hasOwn(r,'failureCause')&&!Object.hasOwn(r,'failureMoment'),'NO_CAUSALITY_FROM_OWNER_FLAGS');safe(r);
});
test('INDEX_CHECK with owner null and optional missing owner stay unknown, never fabricate owner codes or flags',()=>{
  for(const stage of ['INDEX_CHECK','OWNER_READY'])for(const include of [false,true]){
    const diagnostic={schema:1,stage,...(include?{owner:null}:{})};const r=projectPublicFailure({...failure(),publicDiagnostic:diagnostic});
    need(r.publicDiagnostic.stage===stage&&r.publicDiagnostic.owner===null,'ABSENT_OWNER_IS_NULL');
  }
});
test('projection deep copies and freezes every returned level without retaining source mutable aliases',()=>{
  const source=withDiagnostic();source.counts=counts();const r=projectPublicFailure(source);
  source.counts.browser=99;source.publicDiagnostic.owner.counts.assertions=0;source.publicDiagnostic.owner.code='PRIVATE_RAW_DETAIL';source.publicDiagnostic.stage='INDEX_CHECK';
  need(r.counts.browser===5&&r.publicDiagnostic.owner.counts.assertions===4&&r.publicDiagnostic.stage==='OWNER_READY');
  need(Object.isFrozen(r)&&Object.isFrozen(r.counts)&&Object.isFrozen(r.publicDiagnostic)&&Object.isFrozen(r.publicDiagnostic.owner)&&Object.isFrozen(r.publicDiagnostic.owner.counts));safe(r);
});
test('missing optional code result counts or diagnostic preserve null/absence rather than zero or fabricated failure detail',()=>{
  const r=projectPublicFailure({schema:1,passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE'});
  need(r.code===null&&!r.codeKnown&&r.result===null&&r.counts===null&&r.status==='UNKNOWN'&&!r.acceptedPartialObservation);
  need(!Object.hasOwn(r,'publicDiagnostic'));
});
test('UNRECOGNIZED and arbitrary raw unknown code are not exported or reinterpreted as a known SUT cause',()=>{
  for(const code of ['UNRECOGNIZED','SETUP_FAILED','PRIVATE_RAW_DETAIL','private@example.invalid','http://private.invalid/']){
    const r=projectPublicFailure({...withDiagnostic('INDEX_CHECK',null),code});need(r.code===null&&!r.codeKnown&&r.status==='UNKNOWN');
    need(r.publicDiagnostic.stage==='INDEX_CHECK'&&r.publicDiagnostic.owner===null);safe(r);
  }
});
test('nominal4/min5 cannot be represented as an accepted failure or bypass expectedPartial',()=>{
  rejected(()=>projectPublicFailure({...failure(),code:'OK',result:'INCOMPLETE_PRIVACY',counts:counts()}),'PUBLIC_FAILURE_NOT_FAILURE');
  const r=projectPublicFailure({...failure(),counts:counts()});need(r.status==='FAILURE'&&!r.acceptedPartialObservation&&!r.passed);
  const legacy=projectPublicFailure({...failure(),counts:{...counts(),assertions:3,browser:4,responses:4}});need(legacy.counts.assertions===3&&legacy.counts.browser===4&&!legacy.acceptedPartialObservation,'NO_ASSERTIONS3_TO4_PROMOTION');
});
test('every explicit root/control/privacy promotion or foreign acceptance key rejects rather than hiding true',()=>{
  for(const key of ['passed','controlPassed','privacyVerified'])for(const value of [true,1,'false',null,undefined])rejected(()=>projectPublicFailure({...failure(),[key]:value}));
  for(const key of ['rootAcceptance','global052Acceptance','acceptedPartialObservation','privacy'])rejected(()=>projectPublicFailure({...failure(),[key]:true}));
  rejected(()=>projectPublicFailure({...failure(),c3:'CLEAN'}));
});
test('closed object validation rejects Error/raw/getters/proxies/symbols at every projected level without invoking hooks',()=>{
  let touched=0;const trap=()=>{touched++;throw new Error('PRIVATE_RAW_DETAIL');},proxy=new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap});
  const accessor=(o,key)=>Object.defineProperty(o,key,{get:trap,enumerable:true});
  for(const input of [proxy,new Error('PRIVATE_RAW_DETAIL'),accessor(failure(),'code'),{...failure(),[Symbol('private')]:1},
    {...failure(),counts:proxy},{...failure(),counts:accessor(counts(),'assertions')},
    {...failure(),publicDiagnostic:proxy},{...failure(),publicDiagnostic:accessor({schema:1,stage:'OWNER_READY',owner:null},'owner')},
    {...failure(),publicDiagnostic:{schema:1,stage:'OWNER_READY',owner:proxy}},
    {...failure(),publicDiagnostic:{schema:1,stage:'OWNER_READY',owner:accessor(snapshot(),'code')}},
    {...failure(),publicDiagnostic:{schema:1,stage:'OWNER_READY',owner:{...snapshot(),counts:accessor(counts(),'browser')}}}])rejected(()=>projectPublicFailure(input));
  need(touched===0,'GETTER_OR_PROXY_TRAP_NOT_INVOKED');
});
test('all diagnostic enums and exact owner fields agree with the bounded public AR133 form',()=>{
  for(const stage of ['BOOTSTRAP','PEER','CHANNEL_CREATE','CHANNEL_READY','AUTH_SESSION','APP_BUILD','INDEX_PROBE','INDEX_CHECK','OWNER_CREATE','OWNER_READY','OWNER_JOIN','OWNER_CHECK','APP_CLOSE','CHANNEL_END','COMPLETE','ORIGINALS_CHECK'])
    need(projectPublicFailure(withDiagnostic(stage)).publicDiagnostic.stage===stage);
  for(const diagnostic of [{schema:2,stage:'OWNER_READY',owner:null},{schema:1,stage:'OWNER_UNKNOWN',owner:null},
    {schema:1,stage:'OWNER_READY',owner:undefined},{schema:1,stage:'OWNER_READY',owner:null,raw:'PRIVATE_RAW_DETAIL'},
    {schema:1,stage:'OWNER_READY',owner:{...snapshot(),code:'PRIVATE_RAW_DETAIL'}},
    {schema:1,stage:'OWNER_READY',owner:{...snapshot(),cleanupCode:'UNKNOWN'}},
    {schema:1,stage:'OWNER_READY',owner:{...snapshot(),state:'FAILED'}},
    {schema:1,stage:'OWNER_READY',owner:{...snapshot(),passed:true}},
    {schema:1,stage:'OWNER_READY',owner:{...snapshot(),message:'PRIVATE_RAW_DETAIL'}}])rejected(()=>projectPublicFailure({...failure(),publicDiagnostic:diagnostic}));
});
test('all owner booleans remain typed and registrations0..4 do not coerce or clamp metadata',()=>{
  const flags=['filesCreating','browserCreating','browserObserved','browserJoined','filesJoined','closed','captureSourceComplete','artifactsObserved','artifactSafe'];
  for(const key of flags)for(const value of [1,'true',null,undefined])rejected(()=>projectPublicFailure(withDiagnostic('OWNER_READY',{...snapshot(),[key]:value})));
  for(const registrations of [-1,5,1.5,NaN,Infinity,'4'])rejected(()=>projectPublicFailure(withDiagnostic('OWNER_READY',{...snapshot(),registrations})));
  for(const registrations of [0,4])need(projectPublicFailure(withDiagnostic('OWNER_READY',{...snapshot(),registrations})).publicDiagnostic.owner.registrations===registrations);
});
test('counts in summary and owner reject extras missing fields coercion NaN or bounds and retain unknown null',()=>{
  for(const atOwner of [false,true]){
    const input=value=>atOwner?withDiagnostic('OWNER_READY',{...snapshot(),counts:value}):{...failure(),counts:value};
    for(const key of ['browser','options','responses','assertions'])for(const value of [-1,key==='assertions'?5:101,0.5,NaN,Infinity,'4',null])rejected(()=>projectPublicFailure(input({...counts(),[key]:value})));
    rejected(()=>projectPublicFailure(input({...counts(),auxiliary:0})));rejected(()=>projectPublicFailure(input({...counts(),extra:true})));
    const missing=counts();delete missing.responses;rejected(()=>projectPublicFailure(input(missing)));
    const r=projectPublicFailure(input(null));need(atOwner?r.publicDiagnostic.owner.counts===null:r.counts===null);
    const max={browser:100,options:100,responses:100,assertions:4,auxiliary:null};const result=projectPublicFailure(input(max));need(atOwner?result.publicDiagnostic.owner.counts.browser===100:result.counts.browser===100);
  }
});
test('diagnostics reject URL/path/account/nonce/header/MIME/error payloads as extra fields, never project arbitrary data',()=>{
  for(const key of ['message','stack','cause','url','path','account','headers','mime','nonce']){
    rejected(()=>projectPublicFailure({...failure(),[key]:'PRIVATE_RAW_DETAIL'}));
    rejected(()=>projectPublicFailure(withDiagnostic('OWNER_READY',{...snapshot(),[key]:'PRIVATE_RAW_DETAIL'})));
  }
});
test('null-prototype data records are copied safely but custom prototype objects and arrays are not typed records',()=>{
  const r=projectPublicFailure(Object.assign(Object.create(null),failure()));need(Object.isFrozen(r)&&r.status==='FAILURE');
  rejected(()=>projectPublicFailure(Object.create(failure())));rejected(()=>projectPublicFailure([]));
  rejected(()=>projectPublicFailure({...failure(),publicDiagnostic:[]}));
});
test('incident catalog recognizes STDERR_OBSERVED and missing original output codes without treating them as benign or accepted',()=>{
  for(const code of ['QA125_STDERR_OBSERVED','QA125_ORIGINAL_CAPTURE_INCOMPLETE','QA125_ORIGINAL_EOF_FAILED','QA125_ORIGINAL_STREAM_ERROR',
    'QA125_UNEXPECTED_PROCESS_EXIT','QA125_UNCLASSIFIED_OR_FAILED_ORIGINAL','QA125_TERMINAL_LINE_MISSING']){
    const r=classifyPublicIncident(code);need(r.recognized&&r.code===code&&r.category==='ORIGINAL_OUTPUT_FAILURE');
    need(!r.acceptedPartialObservation&&!r.passed&&!r.controlPassed&&!r.privacyVerified&&!r.rootAcceptance&&!r.global052Acceptance);
  }
});
test('lifetime incident vocabulary does not equate timeout/error/stop/invocation command with API count or cleanup',()=>{
  for(const code of ['QA125_CREATOR_UNKNOWN_NO_HANDLE','QA125_OBSERVER_OR_PROCESS_FAILURE_NOT_TERMINAL','QA125_PROCESS_ERROR_NOT_TERMINAL',
    'QA125_EXTERNAL_STOP_OBSERVED_NO_FAKE_CLEANUP','QA125_OBSERVATION_DEADLINE_UNKNOWN_STILL_WAITING']){
    const r=classifyPublicIncident(code);need(r.recognized&&r.category==='LIFETIME_UNKNOWN'&&!r.acceptedPartialObservation);
    need(!Object.hasOwn(r,'nativeInvocations')&&!Object.hasOwn(r,'closed')&&!Object.hasOwn(r,'cleanup'),'NO_COUNT_OR_TERMINAL_AUTHORITY');
  }
});
test('unknown incident values never use wildcard QA125 recognition, export raw codes or read Error/getter/proxy properties',()=>{
  let touched=0;const proxy=new Proxy({},{get(){touched++;throw Error();},ownKeys(){touched++;throw Error();}}),object=Object.defineProperty({},'code',{get(){touched++;throw Error();}});
  for(const value of ['QA125_STDERR_OBSERVED_EXTRA','QA125_ANYTHING','QA134N_UNCLASSIFIED_LIVE_SIGNAL','private@example.invalid','http://private.invalid/','OK','PRIVATE_RAW_DETAIL',null,object,proxy,new Error('PRIVATE_RAW_DETAIL')]){
    const r=classifyPublicIncident(value);need(!r.recognized&&r.code==='UNRECOGNIZED_INCIDENT'&&r.category==='UNKNOWN'&&!r.acceptedPartialObservation);safe(r);
  }need(touched===0);
});
test('every finite incident catalog member is recognized and immutable but none establishes expected partial acceptance',()=>{
  need(publicIncidentCodes.length>70&&new Set(publicIncidentCodes).size===publicIncidentCodes.length);
  for(const code of publicIncidentCodes){const r=classifyPublicIncident(code);need(r.recognized&&r.code===code&&Object.isFrozen(r)&&!r.acceptedPartialObservation);}
  const unknown=classifyPublicIncident('QA125_UNCLASSIFIED_FAILURE');need(unknown.recognized&&unknown.category==='UNKNOWN');
});

// Real field layout, entirely FAKE values: runtime root/finalizer privacy; child outcome; Node END summary.
const evidence=(summary=withDiagnostic())=>({schema:1,passed:false,controlPassed:false,c3:'INCOMPLETE',result:'INCOMPLETO',
  privacy:{verified:false,blockedForExport:true},summary:{cases:{PF03:'FAIL'}},
  setup:{passed:false,controlPassed:false,privacyVerified:false,transportVerified:false,publicSequenceObserved:false,exit:{code:1,signal:null},summary}});
const levels=e=>[e,e.setup,e.setup.summary];
test('adapter selects realistic failed Node summary with null counts and diagnostic, not Java summary or root result',()=>{
  const e=evidence(),r=projectPublicFailureEvidence(e);
  need(r.status==='FAILURE'&&r.code==='PRIVACY_PUBLIC_SETUP_FAILED'&&r.counts===null&&r.result==='INCOMPLETE');
  need(r.publicDiagnostic.stage==='OWNER_READY'&&r.publicDiagnostic.owner.closed&&!r.rootAcceptance&&!r.global052Acceptance);
  need(!Object.hasOwn(r,'exit')&&!Object.hasOwn(r,'setup')&&!Object.hasOwn(r,'summary'));safe(r);
});
test('adapter requires original false root and both Node levels, never fills missing or invalid flags',()=>{
  for(const level of [0,1,2])for(const key of level===0?['passed','controlPassed']:['passed','controlPassed','privacyVerified']){
    for(const value of [true,undefined,null,0,'false']){const e=evidence();levels(e)[level][key]=value;rejected(()=>projectPublicFailureEvidence(e));}
    const e=evidence();delete levels(e)[level][key];rejected(()=>projectPublicFailureEvidence(e));
  }
  for(const level of [0,1,2])for(const key of ['privacyVerified',...['acceptedPartialObservation','rootAcceptance','global052Acceptance']]){
    for(const value of [true,undefined,null,0,'false']){const e=evidence();levels(e)[level][key]=value;rejected(()=>projectPublicFailureEvidence(e));}
  }
});
test('adapter rejects C3 and schema promotions at every original level including optional setup fields',()=>{
  for(const level of [0,1,2])for(const [key,values] of [['c3',['CLEAN','COMPLETE',true,null,undefined]],['schema',[2,'1',null,undefined]]])
    for(const value of values){const e=evidence();levels(e)[level][key]=value;rejected(()=>projectPublicFailureEvidence(e));}
  for(const level of [0,2])for(const key of ['schema','c3']){const e=evidence();delete levels(e)[level][key];rejected(()=>projectPublicFailureEvidence(e));}
});
test('adapter checks actual nested root privacy and any present Node privacy object, no boolean substitute or hidden true',()=>{
  for(const privacy of [true,false,null,undefined,{},[],new Error('PRIVATE_RAW_DETAIL'),{verified:true},{verified:undefined},{verified:0}]){
    const e=evidence();e.privacy=privacy;rejected(()=>projectPublicFailureEvidence(e));
  }
  const missing=evidence();delete missing.privacy;rejected(()=>projectPublicFailureEvidence(missing));
  for(const level of [1,2]){const e=evidence();levels(e)[level].privacy={verified:true};rejected(()=>projectPublicFailureEvidence(e));}
  const e=evidence();for(const v of levels(e))v.privacy={verified:false};need(projectPublicFailureEvidence(e).status==='FAILURE');
});
test('adapter excludes arbitrary extensions without reading hooks but cannot omit named acceptance descriptors',()=>{
  let touched=0;const trap=()=>{touched++;throw Error('PRIVATE_RAW_DETAIL');},e=evidence();
  for(const value of [...levels(e),e.privacy])for(const key of ['raw','error','message','stack','cause','url','toJSON'])Object.defineProperty(value,key,{get:trap});
  e.summary=new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap});e.setup.summary.account='private@example.invalid';
  const r=projectPublicFailureEvidence(e);need(r.status==='FAILURE'&&touched===0);safe(r);
  for(const level of [0,1,2])for(const key of ['acceptedPartialObservation','rootAcceptance','global052Acceptance']){
    const bad=evidence();Object.defineProperty(levels(bad)[level],key,{get:trap});rejected(()=>projectPublicFailureEvidence(bad));
  }need(touched===0);
});
test('adapter rejects getters and Proxy at every selected boundary without executing traps',()=>{
  let touched=0;const trap=()=>{touched++;throw Error('PRIVATE_RAW_DETAIL');},proxy=new Proxy({},{get:trap,ownKeys:trap,getOwnPropertyDescriptor:trap,getPrototypeOf:trap});
  rejected(()=>projectPublicFailureEvidence(proxy));
  for(const [level,key] of [[0,'setup'],[0,'privacy'],[0,'passed'],[1,'summary'],[1,'privacyVerified'],[2,'code'],[2,'publicDiagnostic']]){
    const e=evidence();Object.defineProperty(levels(e)[level],key,{get:trap});rejected(()=>projectPublicFailureEvidence(e));
  }
  for(const level of [0,1,2]){const e=evidence();levels(e)[level].privacy=proxy;rejected(()=>projectPublicFailureEvidence(e));}
  for(const key of ['setup','privacy']){const e=evidence();e[key]=proxy;rejected(()=>projectPublicFailureEvidence(e));}
  for(const key of ['summary']){const e=evidence();e.setup[key]=proxy;rejected(()=>projectPublicFailureEvidence(e));}
  const e=evidence();Object.defineProperty(e.privacy,'verified',{get:trap});rejected(()=>projectPublicFailureEvidence(e));need(touched===0);
});
test('adapter handles absent or null summary as UNKNOWN only after checking explicit root and setup flags',()=>{
  for(const absent of [false,true]){const e=evidence(null);if(absent)delete e.setup.summary;
    const r=projectPublicFailureEvidence(e);need(r.status==='UNKNOWN'&&!r.codeKnown&&r.code===null&&r.counts===null&&r.result===null&&!Object.hasOwn(r,'publicDiagnostic'));
    e.setup.privacyVerified=true;rejected(()=>projectPublicFailureEvidence(e));
  }
  for(const summary of [undefined,{},false,[],new Error('PRIVATE_RAW_DETAIL')]){const e=evidence();e.setup.summary=summary;rejected(()=>projectPublicFailureEvidence(e));}
  for(const setup of [null,undefined,{},false]){const e=evidence();e.setup=setup;rejected(()=>projectPublicFailureEvidence(e));}
});
test('adapter preserves missing optional source metadata as UNKNOWN and never falls back to Java or root details',()=>{
  const e=evidence({schema:1,passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE'});
  e.code='PRIVACY_PUBLIC_SETUP_FAILED';e.counts=counts();e.publicDiagnostic=withDiagnostic().publicDiagnostic;
  const r=projectPublicFailureEvidence(e);need(r.status==='UNKNOWN'&&r.code===null&&r.counts===null&&!Object.hasOwn(r,'publicDiagnostic'));safe(r);
  e.setup.summary.code='PRIVATE_RAW_DETAIL';need(projectPublicFailureEvidence(e).status==='UNKNOWN');safe(projectPublicFailureEvidence(e));
});
test('adapter delegates nominal and mismatched result rejection instead of changing code or counts to force failure',()=>{
  rejected(()=>projectPublicFailureEvidence(evidence({...failure(),code:'OK',result:'INCOMPLETE_PRIVACY',counts:counts()})),'PUBLIC_FAILURE_NOT_FAILURE');
  rejected(()=>projectPublicFailureEvidence(evidence({...failure(),result:'INCOMPLETE_PRIVACY'})));
  const e=evidence();e.result='PASS';rejected(()=>projectPublicFailureEvidence(e));
});
test('adapter output is independently cloned and deeply frozen with all original diagnostic flags preserved',()=>{
  const e=evidence();e.setup.summary.counts=counts();const r=projectPublicFailureEvidence(e),s=e.setup.summary;
  s.counts.browser=1;s.publicDiagnostic.owner.counts.assertions=0;s.publicDiagnostic.owner.closed=false;s.publicDiagnostic.stage='INDEX_CHECK';
  need(r.counts.browser===5&&r.publicDiagnostic.owner.counts.assertions===4&&r.publicDiagnostic.owner.closed&&r.publicDiagnostic.stage==='OWNER_READY');
  for(const v of [r,r.counts,r.publicDiagnostic,r.publicDiagnostic.owner,r.publicDiagnostic.owner.counts])need(Object.isFrozen(v));safe(r);
  const malformed=evidence();malformed.setup.summary.publicDiagnostic.owner.raw='PRIVATE_RAW_DETAIL';rejected(()=>projectPublicFailureEvidence(malformed));
});
test('adapter accepts null-prototype records but rejects custom prototypes and inherited required fields',()=>{
  const e=evidence();e.privacy=Object.assign(Object.create(null),e.privacy);e.setup.summary=Object.assign(Object.create(null),e.setup.summary);
  e.setup=Object.assign(Object.create(null),e.setup);need(projectPublicFailureEvidence(Object.assign(Object.create(null),e)).status==='FAILURE');
  rejected(()=>projectPublicFailureEvidence(Object.create(evidence())));
  for(const level of [1,2]){const bad=evidence();if(level===1)bad.setup=Object.create(bad.setup);else bad.setup.summary=Object.create(bad.setup.summary);rejected(()=>projectPublicFailureEvidence(bad));}
});
test('catalog preserves the exact fourteen additional incident literals and excludes every suffix variant without accepting stderr',()=>{
  const extra=['QA125_ORIGINAL_CAPTURE_INCOMPLETE','QA125_STDERR_OBSERVED','QA125_ORIGINAL_EOF_FAILED','QA125_ORIGINAL_STREAM_ERROR',
    'QA125_PROCESS_ERROR_NOT_TERMINAL','QA125_UNEXPECTED_PROCESS_EXIT','QA125_INVOCATION_CHANNEL_FAILED','QA125_POST_SOURCE_DRIFT',
    'QA125_RESERVATION_RETAINED_NO_EXTERNAL_CLEANUP','QA125_OBSERVER_OR_PROCESS_FAILURE_NOT_TERMINAL','QA125_EXTERNAL_STOP_OBSERVED_NO_FAKE_CLEANUP',
    'QA125_OBSERVATION_DEADLINE_UNKNOWN_STILL_WAITING','QA125_UNCLASSIFIED_OR_FAILED_ORIGINAL','QA125_TERMINAL_LINE_MISSING'];
  need(extra.length===14&&JSON.stringify(publicIncidentCodes.slice(-14))===JSON.stringify(extra));
  for(const code of extra){need(classifyPublicIncident(code).recognized&&!classifyPublicIncident(code+'_EXTRA').recognized);}
  const r=classifyPublicIncident('QA125_STDERR_OBSERVED');need(r.category==='ORIGINAL_OUTPUT_FAILURE'&&!r.passed&&!r.acceptedPartialObservation&&!r.rootAcceptance&&!r.global052Acceptance);
});
