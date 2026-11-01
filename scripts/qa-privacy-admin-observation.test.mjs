import test from 'node:test';
import assert from 'node:assert/strict';
import {projectAdminObservation,cleanAdminObservation,decodeAdminOriginal} from './qa-privacy-admin-observation.mjs';
import {privacyAdminEnd} from './qa-privacy-admin-contract.mjs';
import {privacyApplicationStages} from './qa-business-browser-child.mjs';
const run='20261030123456789-12345678-1234-1234-1234-123456789abc',h='a'.repeat(64);
function evidence(){const flags={passed:false,controlPassed:false,privacyVerified:false};return {schema:1,run,selector:'privacy-browser-admin-auth-mail',scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',
  passed:false,controlPassed:false,privacy:{verified:false,state:'INCOMPLETE',scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',reason:'ADMIN_SCOPE_NOT_GLOBAL_PRIVACY',sourceComplete:true,kindsComplete:true,captureComplete:true},
  c3:'INCOMPLETE',result:'INCOMPLETE_PRIVACY',exitCode:1,adminSequenceObserved:true,adminSourcesVerified:true,stable:true,cancelled:false,timedOut:false,nativeFailure:false,unknownOutput:false,stderrBytes:0,reportFailures:[],
  admission:{tests:8,passed:true,scope:'NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP'},source:{sha256:h},compiled:[h,h],dependencyBindings:Array.from({length:151},(_,i)=>({file:'FAKE-'+i,sha256:h})),exit:{code:0,signal:null},
  summary:{schema:1,selector:'privacy-browser-admin-auth-mail',scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',tests:1,failed:0,skipped:0,complete:true,passed:false,controlPassed:false,adminSequenceObserved:true,resourcesClosed:true,captureSafe:true,cancelled:false,expectedStatus:0,observedStatus:0,failureCategory:0,failureCode:'NONE',failureType:'NONE',failureBean:'NONE',failureLine:0,stage:'ADMIN_AUTH_MAIL',cases:{PF04:'PASS'},
    privacyAdmin:{schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',passed:false,controlPassed:false,adminSequenceObserved:true,peerEof:true,brokerClosed:true,backendClosed:true,registrySixKindsObserved:true,helperHttp:0}},
  setup:{...flags,transportVerified:true,adminSequenceObserved:true,exit:{code:0,signal:null},summary:{schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',...flags,
    sequenceObserved:true,adminSequenceObserved:true,indexProbeObserved:true,appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true,captureComplete:true,originalsVerified:true,fdClosed:true,
    standbyProbes:1,counts:{browser:9,options:0,responses:9,functional:9,assertions:7,auxiliary:null},helperJavaHttp:null}},
  cleanup:{verified:true},direct:{registeredResourcesClosed:true,resources:[0,1].map(()=>({disposed:true,exited:true,streamClosed:true,verified:true,failed:false}))},
  dockerCleanup:{verified:true,forced:false,remainingVolumes:0,remainingNetworks:0,observedResources:1,observedAuxiliaries:1},reservation:{fdClosed:true,removalVerified:true}};}
function failure(){const e=evidence();e.result='INCOMPLETO';e.adminSequenceObserved=e.adminSourcesVerified=false;e.summary.failed=1;e.summary.cases.PF04='FAIL';e.summary.failureCode='BUSINESS_ASSERTION_FAILED';e.summary.adminSequenceObserved=e.summary.privacyAdmin.adminSequenceObserved=false;
  e.setup.adminSequenceObserved=e.setup.transportVerified=false;Object.assign(e.setup.summary,{code:'PRIVACY_ADMIN_SETUP_FAILED',result:'INCOMPLETE',sequenceObserved:false,adminSequenceObserved:false,counts:null,adminDiagnostic:{schema:1,stage:'OWNER_READY',owner:null}});return e;}
const terminal=o=>`CRM-052 privacy-browser-admin-auth-mail result=${o.nativeDiagnostic.result} tests=${o.nativeDiagnostic.tests} failed=${o.nativeDiagnostic.failed} stage=ADMIN_AUTH_MAIL cleanup=${o.nativeDiagnostic.cleanup} adminSequenceObserved=${o.nativeDiagnostic.sequence} report=reports/privacy-browser/${o.run}/summary.json\n`;
const banner='CRM-054 admission controls tests=8 result=PASS\n';
test('ADMIN nominal PF04 nine functional seven assertions full6 is partial only',()=>{const p=projectAdminObservation(evidence());assert.equal(p.kind,'NOMINAL');cleanAdminObservation(p);assert.equal(p.acceptedPartialObservation,false);assert.equal(p.rootAcceptance,false);assert.equal(p.global052Acceptance,false);assert.equal(p.root.c3,'INCOMPLETE');});
test('ADMIN counts preserve extra GET OPTIONS and reject legacy nine request equality or weak counts',()=>{const e=evidence();Object.assign(e.setup.summary.counts,{browser:14,responses:18,options:4});assert.equal(projectAdminObservation(e).kind,'NOMINAL');
  for(const [k,v]of [['functional',8],['assertions',6],['browser',8],['responses',8]]){const bad=evidence();bad.setup.summary.counts[k]=v;assert.throws(()=>projectAdminObservation(bad));}});
test('ADMIN full6 BODY missing capture original FD or joins never gives nominal',()=>{for(const key of ['captureComplete','originalsVerified','fdClosed','appJoined','browserJoined','channelJoined','closed','channelEof','channelFinished']){const e=evidence();e.setup.summary[key]=false;assert.throws(()=>projectAdminObservation(e));}
  const e=evidence();e.privacy.kindsComplete=false;assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');e.privacy.kindsComplete=true;e.summary.privacyAdmin.registrySixKindsObserved=false;assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');});
test('ADMIN root cancellation timeout final revocation uncertainty and exit0 are not observations',()=>{for(const key of ['cancelled','timedOut','nativeFailure','unknownOutput']){const e=evidence();e[key]=true;assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');}
  for(const key of ['adminSequenceObserved','adminSourcesVerified','stable']){const e=evidence();e[key]=false;assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');}
  const e=evidence();e.exitCode=0;assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');});
test('ADMIN PF03 PUBLIC wrong scope case or stage cannot be relabeled',()=>{for(const [key,value]of [['selector','privacy-browser-public-auth-mail'],['scope','OWNED_PUBLIC_AUTH_MAIL_PARTIAL'],['stage','PUBLIC_AUTH_MAIL'],['caseId','PF03']]){const e=evidence();e[key]=value;assert.throws(()=>projectAdminObservation(e));}
  const e=evidence();e.summary.cases={PF03:'PASS'};assert.throws(()=>projectAdminObservation(e));for(const [key,value]of [['scope','OWNED_PUBLIC_AUTH_MAIL_PARTIAL'],['selector','privacy-browser-public-auth-mail'],['c3','CLEAN'],['caseId','PF03']]){const bad=evidence();bad.summary[key]=value;assert.throws(()=>projectAdminObservation(bad));}});
test('ADMIN false global flags are validated at root setup and original Node end',()=>{for(const level of ['root','setup','end'])for(const key of ['passed','controlPassed','privacyVerified','rootAcceptance','global052Acceptance']){const e=evidence(),target=level==='root'?e:level==='setup'?e.setup:e.setup.summary;target[key]=true;assert.throws(()=>projectAdminObservation(e));}});
test('ADMIN failure keeps typed original diagnostic counts null and never reads publicFailure',()=>{const e=failure();Object.defineProperty(e,'publicFailure',{get(){throw Error('PRIVATE_RAW');}});const p=projectAdminObservation(e);assert.equal(p.kind,'FAILURE');assert.equal(p.node.counts,null);assert.equal(p.node.adminDiagnostic.owner,null);cleanAdminObservation(p);});
test('ADMIN close substages survive synthetic END JSON root projection clean and failure decode without promotion',()=>{
  // Synthetic metadata only: no Entry execution, physical FD, JVM, HTTP or Native ownership is claimed.
  for(const stage of ['APP_CLOSE_GATE','APP_CLOSE_REQUEST','APP_CLOSE_JOIN','APP_CLOSE_POST_GATE']){
    const source=failure();source.setup.summary.adminDiagnostic.stage=stage;
    source.setup.summary=privacyAdminEnd(JSON.parse(JSON.stringify(source.setup.summary)));
    const projected=projectAdminObservation(source);assert.equal(projected.kind,'FAILURE');
    assert.equal(projected.node.adminDiagnostic.stage,stage);assert.equal(projected.acceptedPartialObservation,false);
    assert.equal(projected.rootAcceptance,false);assert.equal(projected.global052Acceptance,false);cleanAdminObservation(projected);
    const d=projected.nativeDiagnostic;
    const stderr=`INCIDENCIA: native validation failed/incomplete; code=${d.code} type=${d.type} bean=${d.bean} line=${d.line} cases=${d.cases}; no raw diagnostics forwarded.\n`;
    const decoded=decodeAdminOriginal(banner+terminal(projected),stderr,projected);
    assert.equal(decoded.status,'KNOWN_FAILURE');assert.equal(decoded.acceptedPartialObservation,false);
  }
});
test('ADMIN missing Node summary and missing Java summary remain UNKNOWN null not invented zeros',()=>{const e=failure();e.setup.summary=null;e.summary=null;const p=projectAdminObservation(e);assert.equal(p.kind,'UNKNOWN');assert.equal(p.node,null);assert.equal(p.java,null);assert.equal(p.nativeDiagnostic,null);cleanAdminObservation(p);});
test('ADMIN unsupported enums and Error objects never become a raw diagnostic',()=>{const e=failure();e.summary.failureCode='CRM_SCHEMA_PRIVATE_NEW';const p=projectAdminObservation(e);assert.equal(p.nativeDiagnostic,null);assert.equal(p.java.failureCode,null);assert.equal(p.node.code,'PRIVACY_ADMIN_SETUP_FAILED');assert.equal(JSON.stringify(p).includes('CRM_SCHEMA_PRIVATE_NEW'),false);cleanAdminObservation(p);
  e.summary=failure().summary;e.setup.summary.adminDiagnostic={schema:1,stage:'PRIVATE_RAW',owner:null};assert.throws(()=>projectAdminObservation(e));assert.throws(()=>projectAdminObservation(Error('PRIVATE_RAW')));});
test('ADMIN getters proxies and hostile dependency elements are rejected without invocation',()=>{let touched=0;const trap=()=>{touched++;throw Error('PRIVATE_RAW');},proxy=new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap});assert.throws(()=>projectAdminObservation(proxy));
  for(const key of ['setup','summary','admission']){const e=evidence();Object.defineProperty(e,key,{get:trap});if(key==='admission')assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');else assert.throws(()=>projectAdminObservation(e));}
  const e=evidence();e.dependencyBindings[0]=proxy;assert.throws(()=>projectAdminObservation(e));assert.equal(touched,0);});
test('ADMIN R10 all original closure and Docker reservation facts are necessary',()=>{for(const mutate of [e=>e.cleanup.verified=false,e=>e.direct.resources[0].disposed=false,e=>e.direct.resources[1].failed=true,e=>e.dockerCleanup.forced=true,e=>e.reservation.fdClosed=false,e=>e.reservation.removalVerified=false]){const e=evidence();mutate(e);assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');}});
test('ADMIN source compiled two actual hashes dependencies151 and Java PF04 identities are bound',()=>{for(const mutate of [e=>e.compiled.pop(),e=>e.dependencyBindings.pop(),e=>e.summary.tests=2,e=>e.summary.privacyAdmin.helperHttp=1,e=>e.summary.captureSafe=false]){const e=evidence();mutate(e);assert.notEqual(projectAdminObservation(e).kind,'NOMINAL');}});
test('ADMIN decoder binds admission8 original scope and finite terminal before accepting strings',()=>{const p=projectAdminObservation(evidence());const d=decodeAdminOriginal('javac 21.0.12\n'+banner+terminal(p),'',p);assert.equal(d.status,'KNOWN_OUTPUT');assert.equal(d.acceptedPartialObservation,true);
  const e=evidence();e.admission.scope='FAKE_SCOPE';assert.equal(decodeAdminOriginal(banner+terminal(p),'',projectAdminObservation(e)).status,'UNKNOWN');});
test('ADMIN decoder rejects duplicates ordering warnings unknown prefixes wrong paths and incomplete LF',()=>{const p=projectAdminObservation(evidence()),last=terminal(p);
  for(const out of ['',last,banner+banner+last,banner+'javac 21.0.12\n'+last,'WARNING\n'+banner+last,banner+last+last,banner+last.trimEnd(),banner+last.replace(p.run,'foreign'),banner+'PRIVATE'+last])assert.equal(decodeAdminOriginal(out,'',p).status,'UNKNOWN');
  assert.equal(decodeAdminOriginal(banner+last,'warning\n',p).acceptedPartialObservation,false);assert.equal(decodeAdminOriginal(banner+last.replaceAll('/','\\'),' ',p).status,'UNKNOWN');});
test('ADMIN decoder classifies exact known failure stderr without passing it',()=>{const p=projectAdminObservation(failure()),d=p.nativeDiagnostic;const err=`INCIDENCIA: native validation failed/incomplete; code=${d.code} type=${d.type} bean=${d.bean} line=${d.line} cases=${d.cases}; no raw diagnostics forwarded.\n`;
  const result=decodeAdminOriginal(banner+terminal(p),err,p);assert.equal(result.status,'KNOWN_FAILURE');assert.equal(result.acceptedPartialObservation,false);assert.equal(decodeAdminOriginal(banner+terminal(p),err+'unknown\n',p).status,'UNKNOWN');});
test('ADMIN projection clones immutable source fields and rejects altered DTO metadata',()=>{const e=evidence(),p=projectAdminObservation(e);e.setup.summary.counts.functional=0;assert.equal(p.node.counts.functional,9);assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.node));
  for(const delta of [{acceptedPartialObservation:true},{rootAcceptance:true},{schema:2},{extra:true}])assert.throws(()=>cleanAdminObservation({...p,...delta}));});
test('ADMIN AR169 F1 nominal privacy scope and state are required own literals through project clean and decode',()=>{
  const good=projectAdminObservation(evidence()),rejectSource=source=>{let p;try{p=projectAdminObservation(source);}catch{return;}assert.notEqual(p.kind,'NOMINAL');},rejectDto=dto=>{
    assert.throws(()=>cleanAdminObservation(dto));assert.equal(decodeAdminOriginal(banner+terminal(good),'',dto).acceptedPartialObservation,false);};
  for(const key of ['scope','state'])for(const value of ['ABSENT',undefined,null,'WRONG',key==='scope'?'OWNED_PUBLIC_AUTH_MAIL_PARTIAL':'CLEAN',key==='scope'?'owned_admin_auth_mail_partial':'incomplete']){
    const source=evidence(),dto=structuredClone(good);if(value==='ABSENT'){delete source.privacy[key];delete dto.root.privacy[key];}else{source.privacy[key]=value;dto.root.privacy[key]=value;}
    rejectSource(source);rejectDto(dto);
  }
  let touched=0;for(const key of ['scope','state']){const source=evidence(),dto=structuredClone(good),trap=()=>{touched++;throw Error('PRIVATE_RAW');};
    Object.defineProperty(source.privacy,key,{get:trap});Object.defineProperty(dto.root.privacy,key,{get:trap});rejectSource(source);rejectDto(dto);}
  const inherited=evidence();inherited.privacy=Object.assign(Object.create({scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',state:'INCOMPLETE'}),{verified:false,reason:'ADMIN_SCOPE_NOT_GLOBAL_PRIVACY',sourceComplete:true,kindsComplete:true,captureComplete:true});
  rejectSource(inherited);assert.equal(touched,0);assert.equal(projectAdminObservation(evidence()).kind,'NOMINAL');
});
test('ADMIN AR169 F1 Java statuses use source zero or integral100to599 through project clean and decode',()=>{
  const good=projectAdminObservation(evidence());for(const key of ['expectedStatus','observedStatus']){
    for(const value of [1,99,-1,600,100.5,'100',null,undefined]){const source=evidence(),dto=structuredClone(good);source.summary[key]=value;dto.java[key]=value;
      assert.throws(()=>projectAdminObservation(source));assert.throws(()=>cleanAdminObservation(dto));assert.equal(decodeAdminOriginal(banner+terminal(good),'',dto).acceptedPartialObservation,false);}
    for(const value of [0,100,200,599]){const source=evidence();source.summary[key]=value;const p=projectAdminObservation(source);assert.equal(p.kind,'NOMINAL');cleanAdminObservation(p);assert.equal(decodeAdminOriginal(banner+terminal(p),'',p).acceptedPartialObservation,true);}
  }
});
test('ADMIN AR169 F1 failed blocked privacy stays nonnominal without fabricated nominal scope or state',()=>{
  for(const missingSummary of [false,true]){const source=failure();source.privacy={verified:false,blockedForExport:true};if(missingSummary){source.setup.summary=null;source.summary=null;}
    const p=projectAdminObservation(source);assert.equal(p.kind,missingSummary?'UNKNOWN':'FAILURE');assert.equal(p.root.privacy.verified,false);
    assert.equal(Object.hasOwn(p.root.privacy,'scope'),false);assert.equal(Object.hasOwn(p.root.privacy,'state'),false);assert.equal(p.acceptedPartialObservation,false);assert.equal(p.root.c3,'INCOMPLETE');cleanAdminObservation(p);
    if(!missingSummary){assert.equal(p.node.code,'PRIVACY_ADMIN_SETUP_FAILED');assert.equal(p.node.counts,null);}
  }
});
test('ADMIN original application diagnostic legacy NULL and typed16 or20 survive END JSON Root clean and KNOWN_FAILURE without promotion',()=>{
  const snapshot=legacy=>({schema:1,trigger:'CLOSE_REQUESTED',stage:legacy?'RECEIPT':'CLOSE_VERIFY',operation:legacy?'RECEIPT':'VERIFY',pending:true,
    elapsedMs:20,operationMs:5,completedOperations:1,sourceFiles:0,sourceBytes:0,copiedFiles:0,copiedBytes:0,filesRead:0,bytesRead:0,errorCode:'UNKNOWN',waitMsByStage:Object.fromEntries(privacyApplicationStages.slice(0,legacy?16:20).map(k=>[k,0]))});
  for(const form of ['absent','null','legacy16','current20']){const source=failure();source.setup.summary.captureComplete=source.setup.summary.originalsVerified=false;source.setup.summary.adminDiagnostic.stage='APP_CLOSE_JOIN';
    if(form!=='absent')source.setup.summary.adminDiagnostic.applicationDiagnostic=form==='null'?null:snapshot(form==='legacy16');
    source.setup.summary=privacyAdminEnd(JSON.parse(JSON.stringify(source.setup.summary)));const projected=projectAdminObservation(source),clean=cleanAdminObservation(projected);
    assert.equal(clean.kind,'FAILURE');assert.equal(clean.node.adminDiagnostic.stage,'APP_CLOSE_JOIN');assert.equal(Object.hasOwn(clean.node.adminDiagnostic,'applicationDiagnostic'),form!=='absent');
    if(form==='legacy16'||form==='current20'){assert.equal(clean.node.adminDiagnostic.applicationDiagnostic.pending,true);assert.equal(Object.keys(clean.node.adminDiagnostic.applicationDiagnostic.waitMsByStage).length,form==='legacy16'?16:20);}
    assert.equal(clean.acceptedPartialObservation,false);assert.equal(clean.rootAcceptance,false);assert.equal(clean.global052Acceptance,false);assert.equal(clean.node.captureComplete,false);assert.equal(clean.node.originalsVerified,false);
    const d=clean.nativeDiagnostic,stderr=`INCIDENCIA: native validation failed/incomplete; code=${d.code} type=${d.type} bean=${d.bean} line=${d.line} cases=${d.cases}; no raw diagnostics forwarded.\n`;
    assert.equal(decodeAdminOriginal(banner+terminal(clean),stderr,clean).status,'KNOWN_FAILURE');assert.equal(decodeAdminOriginal(banner+terminal(clean),stderr,clean).acceptedPartialObservation,false);
  }
});
test('ADMIN application diagnostic nested accessors malformed shapes or secret fields are rejected at Root without invocation',()=>{
  let reads=0;const trap=()=>{reads++;throw Error('PRIVATE_RAW');};for(const value of [Error('PRIVATE_RAW'),{raw:'PRIVATE_RAW'},new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap})]){
    const source=failure();source.setup.summary.adminDiagnostic.applicationDiagnostic=value;assert.throws(()=>projectAdminObservation(source));}
  const source=failure();Object.defineProperty(source.setup.summary.adminDiagnostic,'applicationDiagnostic',{get:trap});assert.throws(()=>projectAdminObservation(source));assert.equal(reads,0);
});
const progressOwner=()=>({schema:1,scope:'OWN_ADMIN_BROWSER_ONLY',code:'ADMIN_AUTH_MAIL_BROKER',cleanupCode:null,state:'CLOSED_PARTIAL',sequenceObserved:false,
  filesCreating:false,browserCreating:false,browserObserved:true,browserJoined:true,filesJoined:true,closed:true,artifactsObserved:true,artifactSafe:true,captureSourceComplete:true,
  captureComplete:false,originalsVerified:false,registrations:9,counts:null,c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false});
test('ADMIN broker progress legacy NULL or exact seven field DATA survives END JSON Root clean and KNOWN_FAILURE without promotion',()=>{
  for(const form of ['absent','null','busy','observed']){const source=failure(),owner=progressOwner();source.setup.summary.captureComplete=source.setup.summary.originalsVerified=false;
    if(form!=='absent')owner.brokerProgress=form==='null'?null:{schema:1,state:form==='observed'?'OBSERVED':'INVALID',actions:form==='observed'?9:8,registrations:9,phase:'TOKENS',busy:form==='busy',c3:'INCOMPLETE'};
    source.setup.summary.adminDiagnostic.owner=owner;source.setup.summary=privacyAdminEnd(JSON.parse(JSON.stringify(source.setup.summary)));const p=projectAdminObservation(source),clean=cleanAdminObservation(p);
    assert.equal(clean.kind,'FAILURE');assert.equal(Object.hasOwn(clean.node.adminDiagnostic.owner,'brokerProgress'),form!=='absent');assert.equal(clean.node.adminSequenceObserved,false);
    assert.equal(clean.node.captureComplete,false);assert.equal(clean.node.originalsVerified,false);assert.equal(clean.acceptedPartialObservation,false);assert.equal(clean.rootAcceptance,false);assert.equal(clean.global052Acceptance,false);
    if(form==='busy'||form==='observed'){assert.equal(clean.node.adminDiagnostic.owner.brokerProgress.registrations,9);assert.equal(Object.keys(clean.node.adminDiagnostic.owner.brokerProgress).length,7);}
    const d=clean.nativeDiagnostic,stderr=`INCIDENCIA: native validation failed/incomplete; code=${d.code} type=${d.type} bean=${d.bean} line=${d.line} cases=${d.cases}; no raw diagnostics forwarded.\n`;
    assert.equal(decodeAdminOriginal(banner+terminal(clean),stderr,clean).status,'KNOWN_FAILURE');assert.equal(decodeAdminOriginal(banner+terminal(clean),stderr,clean).acceptedPartialObservation,false);
  }
});
test('ADMIN broker progress malformed secret or accessor DATA cannot enter the Root projection or invoke callbacks',()=>{
  let reads=0;const trap=()=>{reads++;throw Error('PRIVATE_RAW');};for(const value of [Error('PRIVATE_RAW'),{raw:'PRIVATE_RAW'},new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap})]){
    const source=failure();source.setup.summary.adminDiagnostic.owner={...progressOwner(),brokerProgress:value};assert.throws(()=>projectAdminObservation(source));}
  const source=failure();source.setup.summary.adminDiagnostic.owner=Object.defineProperty(progressOwner(),'brokerProgress',{get:trap});assert.throws(()=>projectAdminObservation(source));assert.equal(reads,0);
});
