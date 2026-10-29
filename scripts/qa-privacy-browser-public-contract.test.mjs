import test from 'node:test';
import assert from 'node:assert/strict';
import { privacyPublicBootstrap, privacyPublicEnd, privacyPublicEndWithInvalid, privacySetupBootstrap, privacyBuildBootstrap,
  privacySetupEnd, privacyBuildEnd, projectPrivacyPublicOwnerDiagnostic } from './qa-business-browser-child.mjs';

// Pure projection tests. No actors, clock authority, FD ownership, Java, browser, SQL or SMTP.
const bound=Object.freeze({run:'20261028090000000-11111111-1111-4111-8111-111111111111',
  operation:'22222222-2222-4222-8222-222222222222',nodeResource:'33333333-3333-4333-8333-333333333333',
  jvmResource:'44444444-4444-4444-8444-444444444444',deadlineEpoch:1793190000000});
const bootstrap=()=>({schema:1,...bound,caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',nonce:'n'.repeat(43),origin:'http://127.0.0.1:45123'});
const terminal=()=>({schema:1,scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',
  result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
  sequenceObserved:true,publicSequenceObserved:true,standbyProbes:1,indexProbeObserved:true,
  counts:{browser:4,options:2,responses:4,assertions:3,auxiliary:null},helperJavaHttp:null,
  appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,
  channelEof:true,channelFinished:true,originalsVerified:true,fdClosed:true});
const rejected=action=>assert.throws(action,{message:'PRIVACY_PUBLIC_MESSAGE'});

test('PUBLIC bootstrap retains the exact parent deadline and remains separate from PF01/PF02',()=>{
  const source=bootstrap(),result=privacyPublicBootstrap(source,bound);
  assert.ok(Object.isFrozen(result)&&result.deadlineEpoch===bound.deadlineEpoch&&result.stage==='PUBLIC_AUTH_MAIL');
  source.deadlineEpoch++;assert.ok(result.deadlineEpoch===bound.deadlineEpoch);
  assert.throws(()=>privacySetupBootstrap(bootstrap(),bound));assert.throws(()=>privacyBuildBootstrap(bootstrap(),bound));
  for(const delta of [{stage:'BOOTSTRAP_ONLY'},{stage:'BUILD_REGISTER_INPUTS'},{deadlineEpoch:bound.deadlineEpoch+1},
    {deadlineEpoch:String(bound.deadlineEpoch)},{deadlineEpoch:NaN},{deadlineEpoch:Infinity}])rejected(()=>privacyPublicBootstrap({...bootstrap(),...delta},bound));
  for(const deadlineEpoch of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1])rejected(()=>privacyPublicBootstrap({...bootstrap(),deadlineEpoch},{...bound,deadlineEpoch}));
});
test('PUBLIC bootstrap rejects rebound identities endpoint payloads and additional fields',()=>{
  for(const delta of [{run:bound.run+'x'},{operation:bound.nodeResource},{jvmResource:bound.nodeResource},{nodeResource:bound.jvmResource},
    {nonce:'n'.repeat(32)},{caseId:'B1'},{origin:'http://localhost:45123'},{origin:'http://127.0.0.1:8080'},
    {origin:'http://127.0.0.1:45123/?token=private'},{origin:'http://127.0.0.1:45123/'},{extra:true}])
    rejected(()=>privacyPublicBootstrap({...bootstrap(),...delta},bound));
  rejected(()=>privacyPublicBootstrap(bootstrap(),{...bound,extra:true}));
});
test('PUBLIC parsers never invoke accessors proxy traps or raw error projections',()=>{
  let touched=0;const getter=()=>{touched++;throw new Error('PRIVATE_NOT_FOR_DIAGNOSTICS');};
  const proxy=new Proxy({}, {get:getter,ownKeys:getter,getPrototypeOf:getter});
  rejected(()=>privacyPublicBootstrap(proxy,bound));rejected(()=>privacyPublicBootstrap(bootstrap(),proxy));rejected(()=>privacyPublicEnd(proxy));
  rejected(()=>privacyPublicBootstrap(Object.defineProperty(bootstrap(),'nonce',{get:getter}),bound));
  rejected(()=>privacyPublicBootstrap(bootstrap(),Object.defineProperty({...bound},'deadlineEpoch',{get:getter})));
  rejected(()=>privacyPublicEnd(Object.defineProperty(terminal(),'counts',{get:getter})));
  rejected(()=>privacyPublicEnd({...terminal(),counts:Object.defineProperty({...terminal().counts},'browser',{get:getter})}));
  rejected(()=>privacyPublicEnd({...terminal(),counts:proxy}));assert.ok(touched===0,'PUBLIC_GETTER_OR_PROXY_INVOKED');
});
test('PUBLIC terminal is a frozen partial projection never a privacy or global acceptance result',()=>{
  const source=terminal(),result=privacyPublicEnd(source);source.counts.browser=99;
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.counts)&&result.counts.browser===4
    &&result.publicSequenceObserved&&!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
  assert.throws(()=>privacySetupEnd(terminal()));assert.throws(()=>privacyBuildEnd(terminal()));
  for(const delta of [{passed:true},{controlPassed:true},{privacyVerified:true},{c3:'CLEAN'},{result:'PASS'},{code:'native raw error'},
    {scope:'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL'},{stage:'BUILD_REGISTER_INPUTS'},{nonce:'private'},{helperJavaHttp:0},
    {counts:{...terminal().counts,auxiliary:0}},{counts:{...terminal().counts,extra:true}}])rejected(()=>privacyPublicEnd({...terminal(),...delta}));
});
test('PUBLIC sequence observation requires every local closure source and positive sequence condition',()=>{
  for(const key of ['sequenceObserved','indexProbeObserved','appJoined','browserJoined','channelJoined','closed','channelEof','channelFinished','originalsVerified','fdClosed'])
    rejected(()=>privacyPublicEnd({...terminal(),[key]:false}));
  for(const key of ['appCreating','channelCreating','ownerCreating'])rejected(()=>privacyPublicEnd({...terminal(),[key]:true}));
  rejected(()=>privacyPublicEnd({...terminal(),standbyProbes:0}));rejected(()=>privacyPublicEnd({...terminal(),counts:null}));
  for(const [key,value]of [['browser',3],['responses',3],['assertions',2]])
    rejected(()=>privacyPublicEnd({...terminal(),counts:{...terminal().counts,[key]:value}}));
});
test('PUBLIC known failures remain incomplete even with late successful closure flags',()=>{
  for(const code of ['PRIVACY_PUBLIC_SETUP_STOPPED','PRIVACY_PUBLIC_SETUP_CLOSE','PRIVACY_PUBLIC_SETUP_BOOTSTRAP',
    'PRIVACY_PUBLIC_SETUP_FAILED','PRIVACY_PUBLIC_ENTRY_ADMISSION','PRIVACY_PUBLIC_ENTRY_SOURCE','PRIVACY_PUBLIC_ENTRY_CLOSE']){
    const failed={...terminal(),code,result:'INCOMPLETE',publicSequenceObserved:false};
    assert.ok(privacyPublicEnd(failed).result==='INCOMPLETE');
    rejected(()=>privacyPublicEnd({...failed,result:'INCOMPLETE_PRIVACY'}));rejected(()=>privacyPublicEnd({...failed,publicSequenceObserved:true}));
  }
  const partial={...terminal(),publicSequenceObserved:false,sequenceObserved:false,closed:false,browserJoined:false,ownerCreating:true,counts:null};
  assert.ok(!privacyPublicEnd(partial).publicSequenceObserved);
});
test('PUBLIC numeric counters are bounded and unknown counts stay unknown',()=>{
  for(const key of ['browser','options','responses','assertions'])for(const value of [-1,key==='assertions'?4:101,1.5,NaN,Infinity,'4'])
    rejected(()=>privacyPublicEnd({...terminal(),publicSequenceObserved:false,counts:{...terminal().counts,[key]:value}}));
  assert.ok(privacyPublicEnd({...terminal(),counts:{browser:5,options:3,responses:8,assertions:3,auxiliary:null}}).publicSequenceObserved,
    'PUBLIC_POST_SEQUENCE_CONFUSED_WITH_ALL_TRAFFIC');
  for(const standbyProbes of [-1,2,1.5,'1'])rejected(()=>privacyPublicEnd({...terminal(),standbyProbes}));
  const partial=privacyPublicEnd({...terminal(),publicSequenceObserved:false,counts:null});
  assert.ok(partial.counts===null&&partial.helperJavaHttp===null,'PUBLIC_UNKNOWN_COUNTS_FABRICATED');
});

// Explicit synthetic negative projection: four observed assertions, not a positive profile relabelled as three.
const invalidTerminal=()=>({...terminal(),counts:{browser:5,options:2,responses:5,assertions:4,auxiliary:null}});
test('PUBLIC WithInvalid freezes the same closed partial shape with four assertions and never privacy/root acceptance',()=>{
  const source=invalidTerminal(),result=privacyPublicEndWithInvalid(source);source.counts.assertions=0;source.counts.browser=99;
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.counts)&&result.counts.assertions===4&&result.counts.browser===5);
  assert.ok(result.publicSequenceObserved&&!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
  assert.ok(Object.keys(result).sort().join()===Object.keys(privacyPublicEnd(terminal())).sort().join());
  assert.throws(()=>{result.counts.responses=99;});assert.throws(()=>{result.code='OK';});
});
test('PUBLIC WithInvalid and positive projection profiles cannot cross by counts JSON flags or extra function arguments',()=>{
  rejected(()=>privacyPublicEnd(invalidTerminal()));rejected(()=>privacyPublicEnd(invalidTerminal(),true));
  rejected(()=>privacyPublicEndWithInvalid(terminal()));rejected(()=>privacyPublicEndWithInvalid(terminal(),false));
  for(const project of [privacyPublicEnd,privacyPublicEndWithInvalid])for(const field of ['withInvalid','profile','checkpointObserved']){
    const source=project===privacyPublicEnd?terminal():invalidTerminal();rejected(()=>project({...source,[field]:true}));
  }
  assert.ok(privacyPublicEnd(terminal()).counts.assertions===3);
  rejected(()=>privacyPublicEnd({...terminal(),publicSequenceObserved:false,counts:{...terminal().counts,assertions:4}}));
});
test('PUBLIC WithInvalid observed lower bounds require exact fourth assertion plus independent browser5 and responses5, never OPTIONS compensation',()=>{
  for(const [key,value]of [['browser',4],['responses',4],['assertions',3],['assertions',0]]){
    const source=invalidTerminal();source.counts[key]=value;source.counts.options=100;rejected(()=>privacyPublicEndWithInvalid(source));
  }
  const missing=invalidTerminal();delete missing.counts.assertions;rejected(()=>privacyPublicEndWithInvalid(missing));
  for(const counts of [{browser:5,options:100,responses:100,assertions:4,auxiliary:null},
    {browser:9,options:2,responses:12,assertions:4,auxiliary:null},
    {browser:100,options:0,responses:5,assertions:4,auxiliary:null}]){
    assert.ok(privacyPublicEndWithInvalid({...invalidTerminal(),counts}).publicSequenceObserved,'TRAFFIC_COUNTERS_ARE_NOT_FIXED_POST_TOTALS');
  }
});
test('PUBLIC WithInvalid preserves every current source closure checker EOF FD standby and no-creator barrier despite four assertions',()=>{
  for(const key of ['sequenceObserved','indexProbeObserved','appJoined','browserJoined','channelJoined','closed','channelEof','channelFinished','originalsVerified','fdClosed']){
    rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),[key]:false}));
  }
  for(const key of ['appCreating','channelCreating','ownerCreating'])rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),[key]:true}));
  rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),standbyProbes:0}));
  rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),counts:null}));
});
test('PUBLIC WithInvalid exact shape rejects missing extra promoted states or typed field changes with fixed error only',()=>{
  for(const key of Object.keys(invalidTerminal())){const source=invalidTerminal();delete source[key];rejected(()=>privacyPublicEndWithInvalid(source));}
  for(const delta of [{passed:true},{controlPassed:true},{privacyVerified:true},{c3:'CLEAN'},{result:'PASS'},{code:'PRIVATE_CANARY'},
    {scope:'OTHER'},{caseId:'OTHER'},{stage:'OTHER'},{helperJavaHttp:0},{helperJavaHttp:'PRIVATE_CANARY'},
    {extra:'PRIVATE_CANARY'},{counts:{...invalidTerminal().counts,auxiliary:0}},{counts:{...invalidTerminal().counts,extra:true}}]){
    rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),...delta}));
  }
  assert.throws(()=>privacyPublicEndWithInvalid({...invalidTerminal(),code:'PRIVATE_CANARY'}),error=>error.message==='PRIVACY_PUBLIC_MESSAGE'&&error.cause===undefined);
});
test('PUBLIC WithInvalid shared data projection never invokes root/count getters proxy traps or coercible counters',()=>{
  let touched=0;const trap=()=>{touched++;throw new Error('PRIVATE_NOT_FOR_DIAGNOSTICS');};
  const proxy=new Proxy({}, {get:trap,ownKeys:trap,getPrototypeOf:trap});rejected(()=>privacyPublicEndWithInvalid(proxy));
  for(const key of Object.keys(invalidTerminal()))rejected(()=>privacyPublicEndWithInvalid(Object.defineProperty(invalidTerminal(),key,{get:trap})));
  for(const key of Object.keys(invalidTerminal().counts)){
    const counts=Object.defineProperty({...invalidTerminal().counts},key,{get:trap});rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),counts}));
  }
  rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),counts:proxy}));
  rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),counts:{...invalidTerminal().counts,assertions:{valueOf:trap,toString:trap}}}));
  assert.equal(touched,0,'PUBLIC_INVALID_PROJECTION_TOUCHED_INPUT_HOOK');
});
test('PUBLIC WithInvalid counters remain bounded typed values and null counts remain unknown until final observation',()=>{
  for(const key of ['browser','options','responses','assertions'])for(const value of [-1,key==='assertions'?5:101,1.5,NaN,Infinity,'4',true,4n,new Number(4)]){
    rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),publicSequenceObserved:false,counts:{...invalidTerminal().counts,[key]:value}}));
  }
  for(const assertions of [0,1,2,3,4]){
    const result=privacyPublicEndWithInvalid({...invalidTerminal(),publicSequenceObserved:false,counts:{browser:0,options:0,responses:0,assertions,auxiliary:null}});
    assert.ok(result.counts.assertions===assertions&&!result.publicSequenceObserved);
  }
  const partial=privacyPublicEndWithInvalid({...invalidTerminal(),publicSequenceObserved:false,sequenceObserved:false,closed:false,browserJoined:false,ownerCreating:true,counts:null});
  assert.ok(partial.counts===null&&partial.helperJavaHttp===null&&!partial.publicSequenceObserved);
  for(const standbyProbes of [-1,2,NaN,1.5,'1'])rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),standbyProbes}));
});
test('PUBLIC WithInvalid known failures cannot recover observation from late optimistic terminals or four assertions',()=>{
  for(const code of ['PRIVACY_PUBLIC_SETUP_STOPPED','PRIVACY_PUBLIC_SETUP_CLOSE','PRIVACY_PUBLIC_SETUP_BOOTSTRAP',
    'PRIVACY_PUBLIC_SETUP_FAILED','PRIVACY_PUBLIC_ENTRY_ADMISSION','PRIVACY_PUBLIC_ENTRY_SOURCE','PRIVACY_PUBLIC_ENTRY_CLOSE']){
    const failed={...invalidTerminal(),code,result:'INCOMPLETE',publicSequenceObserved:false};
    const result=privacyPublicEndWithInvalid(failed);assert.ok(result.code===code&&result.result==='INCOMPLETE'&&!result.publicSequenceObserved&&!result.privacyVerified);
    rejected(()=>privacyPublicEndWithInvalid({...failed,result:'INCOMPLETE_PRIVACY'}));
    rejected(()=>privacyPublicEndWithInvalid({...result,publicSequenceObserved:true}));
  }
});

const publicDiagnostic=()=>({schema:1,stage:'OWNER_READY',owner:{code:'AUTH_MAIL_INVALID',cleanupCode:null,state:'CLOSED_PARTIAL',
  filesCreating:false,browserCreating:false,browserObserved:true,browserJoined:true,filesJoined:true,closed:true,
  captureSourceComplete:true,artifactsObserved:true,artifactSafe:true,registrations:2,counts:null}});
test('PUBLIC optional diagnostic survives both strict profiles without promoting known failure or changing legacy shape',()=>{
  for(const project of [privacyPublicEnd,privacyPublicEndWithInvalid]){
    const base=project===privacyPublicEnd?terminal():invalidTerminal();
    const source={...base,code:'PRIVACY_PUBLIC_SETUP_FAILED',result:'INCOMPLETE',publicSequenceObserved:false,publicDiagnostic:publicDiagnostic()};
    const result=project(source);source.publicDiagnostic.owner.registrations=4;
    assert.ok(result.publicDiagnostic.stage==='OWNER_READY'&&result.publicDiagnostic.owner.code==='AUTH_MAIL_INVALID'
      &&result.publicDiagnostic.owner.registrations===2&&Object.isFrozen(result.publicDiagnostic.owner));
    assert.ok(result.code===source.code&&!result.publicSequenceObserved&&!result.passed&&!result.privacyVerified);
    rejected(()=>project({...source,publicSequenceObserved:true}));
    assert.ok(!Object.hasOwn(project(base),'publicDiagnostic'));
    assert.ok(project({...source,publicDiagnostic:{schema:1,stage:'INDEX_CHECK',owner:null}}).publicDiagnostic.owner===null);
  }
});
test('PUBLIC diagnostic rejects unknown codes stages extras counts and coercion instead of exporting source data',()=>{
  const base={...invalidTerminal(),code:'PRIVACY_PUBLIC_SETUP_FAILED',result:'INCOMPLETE',publicSequenceObserved:false};
  for(const diagnostic of [{...publicDiagnostic(),stage:'PRIVATE_CANARY'},{...publicDiagnostic(),extra:'PRIVATE_CANARY'},
    {...publicDiagnostic(),owner:{...publicDiagnostic().owner,code:'PRIVATE_CANARY'}},
    {...publicDiagnostic(),owner:{...publicDiagnostic().owner,cleanupCode:'PRIVATE_CANARY'}},
    {...publicDiagnostic(),owner:{...publicDiagnostic().owner,state:'PRIVATE_CANARY'}},
    {...publicDiagnostic(),owner:{...publicDiagnostic().owner,url:'PRIVATE_CANARY'}},
    {...publicDiagnostic(),owner:{...publicDiagnostic().owner,registrations:5}},
    {...publicDiagnostic(),owner:{...publicDiagnostic().owner,counts:{browser:0,options:0,responses:0,assertions:5,auxiliary:null}}}])
    rejected(()=>privacyPublicEndWithInvalid({...base,publicDiagnostic:diagnostic}));
});
test('PUBLIC diagnostic never invokes getters proxy traps or coercion at any nested boundary',()=>{
  let touched=0;const trap=()=>{touched++;throw new Error('PRIVATE_CANARY');};
  const proxy=new Proxy({}, {get:trap,ownKeys:trap,getPrototypeOf:trap});
  const reject=publicDiagnostic=>rejected(()=>privacyPublicEndWithInvalid({...invalidTerminal(),publicSequenceObserved:false,publicDiagnostic}));
  reject(proxy);reject({...publicDiagnostic(),owner:proxy});
  for(const key of Object.keys(publicDiagnostic()))reject(Object.defineProperty(publicDiagnostic(),key,{get:trap}));
  for(const key of Object.keys(publicDiagnostic().owner))reject({...publicDiagnostic(),owner:Object.defineProperty(publicDiagnostic().owner,key,{get:trap})});
  reject({...publicDiagnostic(),owner:{...publicDiagnostic().owner,counts:proxy}});
  const counts={browser:0,options:0,responses:0,assertions:0,auxiliary:null};
  for(const key of Object.keys(counts))reject({...publicDiagnostic(),owner:{...publicDiagnostic().owner,counts:Object.defineProperty({...counts},key,{get:trap})}});
  reject({...publicDiagnostic(),owner:{...publicDiagnostic().owner,registrations:{valueOf:trap,toString:trap}}});
  assert.equal(touched,0);
});
test('PUBLIC original owner projection validates the entire fixed source shape without source hooks or generic dumps',()=>{
  const source={schema:1,scope:'OWN_PUBLIC_BROWSER_ONLY',sequenceObserved:false,c3:'INCOMPLETE',passed:false,controlPassed:false,...publicDiagnostic().owner};
  assert.deepEqual(projectPrivacyPublicOwnerDiagnostic(source),publicDiagnostic().owner);
  let touched=0;const trap=()=>{touched++;throw new Error('PRIVATE_CANARY');};
  const proxy=new Proxy({}, {get:trap,ownKeys:trap,getPrototypeOf:trap});
  const reject=value=>rejected(()=>projectPrivacyPublicOwnerDiagnostic(value));
  reject(proxy);reject({...source,raw:'PRIVATE_CANARY'});reject({...source,code:'PRIVATE_CANARY'});
  for(const key of Object.keys(source))reject(Object.defineProperty({...source},key,{get:trap}));
  assert.equal(touched,0);
});
test('PUBLIC diagnostic copies bounded nonnull owner counts without changing either profile traffic contract',()=>{
  for(const project of [privacyPublicEnd,privacyPublicEndWithInvalid]){
    const base=project===privacyPublicEnd?terminal():invalidTerminal(),diagnostic=publicDiagnostic();
    diagnostic.owner.counts={...base.counts};
    const result=project({...base,publicDiagnostic:diagnostic});diagnostic.owner.counts.browser=99;
    assert.ok(result.publicDiagnostic.owner.counts.browser===base.counts.browser&&Object.isFrozen(result.publicDiagnostic.owner.counts));
    assert.deepEqual(result.counts,base.counts);assert.ok(result.publicSequenceObserved&&!result.passed&&!result.privacyVerified);
  }
});
