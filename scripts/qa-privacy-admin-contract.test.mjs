import test from 'node:test';
import assert from 'node:assert/strict';
import { privacyAdminBootstrap,privacyAdminEnd,projectAdminOwnerDiagnostic,projectAdminDiagnostic } from './qa-privacy-admin-contract.mjs';
import { privacyPublicBootstrap,privacyPublicEndWithInvalid,privacyApplicationStages } from './qa-business-browser-child.mjs';
const check=(value,label='ADMIN_CONTRACT')=>assert.ok(value,label);
const bound=()=>({run:'20261028090000000-11111111-1111-4111-8111-111111111111',operation:'22222222-2222-4222-8222-222222222222',
  nodeResource:'33333333-3333-4333-8333-333333333333',jvmResource:'44444444-4444-4444-8444-444444444444',deadlineEpoch:1793190000000});
const boot=()=>({schema:1,...bound(),caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:45123'});
const counts=()=>({browser:9,options:0,responses:9,functional:9,assertions:7,auxiliary:null});
const end=()=>({schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
  sequenceObserved:true,adminSequenceObserved:true,captureComplete:true,originalsVerified:true,fdClosed:true,standbyProbes:1,indexProbeObserved:true,counts:counts(),helperJavaHttp:null,
  appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true});
const owner=()=>({schema:1,scope:'OWN_ADMIN_BROWSER_ONLY',code:'OK',cleanupCode:null,state:'CLOSED_PARTIAL',sequenceObserved:true,filesCreating:false,browserCreating:false,browserObserved:true,
  browserJoined:true,filesJoined:true,closed:true,artifactsObserved:true,artifactSafe:true,captureSourceComplete:true,captureComplete:true,originalsVerified:true,registrations:9,counts:counts(),c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false});
const rejected=work=>assert.throws(work,error=>error.message==='PRIVACY_ADMIN_MESSAGE'&&error.cause===undefined);
test('ADMIN contract bootstrap freezes exact ten fields original deadline and closed parent identities',()=>{
  const source=boot(),result=privacyAdminBootstrap(source,bound());source.nonce='changed';check(Object.isFrozen(result)&&result.nonce.length===43&&result.deadlineEpoch===bound().deadlineEpoch);
  for(const key of Object.keys(bound()))rejected(()=>privacyAdminBootstrap({...boot(),[key]:key==='deadlineEpoch'?bound()[key]+1:'foreign'},bound()));
  rejected(()=>privacyAdminBootstrap(boot(),{...bound(),nodeResource:bound().jvmResource}));
});
test('ADMIN contract bootstrap rejects PUBLIC profiles ports aliases and metadata selectors without fallback',()=>{
  for(const delta of [{stage:'PUBLIC_AUTH_MAIL'},{caseId:'B2'},{nonce:'Q'.repeat(32)},{extra:true},{deadlineEpoch:'1793190000000'},
    ...['http://localhost:45123','https://127.0.0.1:45123','http://127.0.0.1:8080','http://127.0.0.1:4200','http://127.0.0.1:65536','http://127.0.0.1:45123/'].map(origin=>({origin}))])rejected(()=>privacyAdminBootstrap({...boot(),...delta},bound()));
  assert.throws(()=>privacyPublicBootstrap(boot(),bound()));rejected(()=>privacyAdminBootstrap({...boot(),stage:'PUBLIC_AUTH_MAIL'},bound()));
});
test('ADMIN contract rejects getters Proxy prototypes and coercion without executing hostile data',()=>{
  let reads=0;const trap=()=>{reads++;throw new Error('PRIVATE_DIAGNOSTIC');},proxy=new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap});
  for(const fn of [()=>privacyAdminBootstrap(proxy,bound()),()=>privacyAdminBootstrap(boot(),proxy),()=>privacyAdminEnd(proxy),()=>projectAdminOwnerDiagnostic(proxy),
    ()=>privacyAdminEnd(Object.defineProperty(end(),'code',{get:trap})),()=>privacyAdminEnd({...end(),counts:Object.defineProperty(counts(),'functional',{get:trap})}),
    ()=>privacyAdminBootstrap(boot(),{...bound(),deadlineEpoch:{valueOf:trap}}),()=>privacyAdminEnd(Object.create(end()))])rejected(fn);check(reads===0);
});
test('ADMIN contract terminal requires every join EOF FD six-kind checker and nominal nine POST seven assertions',()=>{
  for(const key of ['sequenceObserved','adminSequenceObserved','captureComplete','originalsVerified','fdClosed','indexProbeObserved','appJoined','browserJoined','channelJoined','closed','channelEof','channelFinished'])rejected(()=>privacyAdminEnd({...end(),[key]:false}));
  for(const key of ['appCreating','channelCreating','ownerCreating'])rejected(()=>privacyAdminEnd({...end(),[key]:true}));
  rejected(()=>privacyAdminEnd({...end(),standbyProbes:0}));rejected(()=>privacyAdminEnd({...end(),counts:null}));
  for(const [key,value]of [['browser',8],['responses',8],['functional',8],['assertions',6]])rejected(()=>privacyAdminEnd({...end(),counts:{...counts(),[key]:value}}));
});
test('ADMIN contract actual extra GET OPTIONS responses are independent totals not fabricated equality',()=>{
  const s=privacyAdminEnd({...end(),counts:{browser:12,options:4,responses:16,functional:9,assertions:7,auxiliary:null}});check(s.adminSequenceObserved&&Object.isFrozen(s.counts)&&!s.passed&&!s.privacyVerified);
  assert.throws(()=>privacyPublicEndWithInvalid(end()));rejected(()=>privacyAdminEnd({...end(),stage:'PUBLIC_AUTH_MAIL'}));
});
test('ADMIN contract all scalar counters are exact bounded numbers and unknown helper remains null',()=>{
  for(const [key,max]of [['browser',100],['options',100],['responses',200],['functional',9],['assertions',7]])for(const value of [-1,max+1,1.5,NaN,Infinity,'1'])
    rejected(()=>privacyAdminEnd({...end(),sequenceObserved:false,adminSequenceObserved:false,counts:{...counts(),[key]:value}}));
  for(const delta of [{helperJavaHttp:0},{counts:{...counts(),auxiliary:0}},{counts:{...counts(),extra:true}},{passed:true},{controlPassed:true},{privacyVerified:true},{c3:'CLEAN'}])rejected(()=>privacyAdminEnd({...end(),...delta}));
});
test('ADMIN contract failure diagnostic is optional finite and cannot carry arbitrary error or secret data',()=>{
  const source={...end(),sequenceObserved:false,adminSequenceObserved:false,code:'PRIVACY_ADMIN_SETUP_FAILED',result:'INCOMPLETE',adminDiagnostic:{schema:1,stage:'OWNER_READY',owner:owner()}};
  const result=privacyAdminEnd(source);check(Object.isFrozen(result.adminDiagnostic.owner)&&result.adminDiagnostic.stage==='OWNER_READY');
  for(const diagnostic of [{schema:1,stage:'PRIVATE_RAW',owner:null},{schema:1,stage:'OWNER_READY',owner:{...owner(),raw:'PRIVATE_RAW'}},new Error('PRIVATE_RAW')])rejected(()=>privacyAdminEnd({...source,adminDiagnostic:diagnostic}));
  rejected(()=>privacyAdminEnd({...end(),adminDiagnostic:{schema:1,stage:'COMPLETE',owner:null}}));
});
test('ADMIN contract unknown failures never become expected incomplete privacy or observed sequence',()=>{
  for(const code of ['PRIVACY_ADMIN_SETUP_STOPPED','PRIVACY_ADMIN_SETUP_CLOSE','PRIVACY_ADMIN_SETUP_BOOTSTRAP','PRIVACY_ADMIN_SETUP_FAILED','PRIVACY_ADMIN_ENTRY_ADMISSION','PRIVACY_ADMIN_ENTRY_SOURCE','PRIVACY_ADMIN_ENTRY_CLOSE']){
    const s={...end(),sequenceObserved:false,adminSequenceObserved:false,code,result:'INCOMPLETE'};check(privacyAdminEnd(s).code===code);rejected(()=>privacyAdminEnd({...s,result:'INCOMPLETE_PRIVACY'}));rejected(()=>privacyAdminEnd({...s,sequenceObserved:true,adminSequenceObserved:true}));}
  rejected(()=>privacyAdminEnd({...end(),code:'PRIVATE_RAW',result:'INCOMPLETE',sequenceObserved:false,adminSequenceObserved:false}));
});
test('ADMIN contract owner diagnostic uses exact current owner shape and never promotes metadata to global PASS',()=>{
  const s=projectAdminOwnerDiagnostic(owner());check(s.scope==='OWN_ADMIN_BROWSER_ONLY'&&s.counts.assertions===7&&!s.controlPassed);
  for(const delta of [{scope:'OWN_PUBLIC_BROWSER_ONLY'},{registrations:'9'},{cleanupCode:'PRIVATE_RAW'},{code:'PRIVATE_RAW'},{counts:{...counts(),functional:'9'}},{captureComplete:false}])rejected(()=>projectAdminOwnerDiagnostic({...owner(),...delta}));
  check(projectAdminDiagnostic({schema:1,stage:'INDEX_CHECK',owner:null}).owner===null);
});
test('ADMIN contract rejects missing extra keys and function profile arguments across source fixed functions',()=>{
  for(const key of Object.keys(end())){const s=end();delete s[key];rejected(()=>privacyAdminEnd(s));}
  rejected(()=>privacyAdminEnd({...end(),profile:'ADMIN'}));rejected(()=>privacyAdminEnd(end(),true));rejected(()=>privacyAdminBootstrap(boot(),bound(),true));rejected(()=>projectAdminOwnerDiagnostic(owner(),false));
  const s=privacyAdminEnd({...end(),sequenceObserved:false,adminSequenceObserved:false,captureComplete:false,originalsVerified:false,fdClosed:false,counts:null});check(s.counts===null&&!s.adminSequenceObserved);
});
test('ADMIN contract close diagnostic accepts exactly four new labels and legacy APP_CLOSE without promoting DATA to ownership',()=>{
  for(const stage of ['APP_CLOSE','APP_CLOSE_GATE','APP_CLOSE_REQUEST','APP_CLOSE_JOIN','APP_CLOSE_POST_GATE']){
    const diagnostic={schema:1,stage,owner:{...owner(),sequenceObserved:false,captureComplete:false,originalsVerified:false}};
    const result=privacyAdminEnd({...end(),code:'PRIVACY_ADMIN_SETUP_STOPPED',result:'INCOMPLETE',sequenceObserved:false,adminSequenceObserved:false,captureComplete:false,originalsVerified:false,fdClosed:false,adminDiagnostic:diagnostic});
    check(result.adminDiagnostic.stage===stage&&Object.isFrozen(result.adminDiagnostic)&&Object.isFrozen(result.adminDiagnostic.owner));
    check(projectAdminDiagnostic(diagnostic).stage===stage&&!result.adminSequenceObserved&&!result.captureComplete&&!result.originalsVerified&&!result.fdClosed&&!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
  }
});
test('ADMIN contract close labels are finite data not a prefix selector and reject unknown suffixes hostile fields or coercion',()=>{
  let reads=0;const trap=()=>{reads++;throw new Error('PRIVATE_RAW');},base={schema:1,stage:'APP_CLOSE_GATE',owner:null};
  for(const stage of ['APP_CLOSE_SECRET','APP_CLOSE_GATE_EXTRA','APP_CLOSE_REQUEST/secret','APP_CLOSE_POST_GATE?token=PRIVATE_RAW','APP_CLOSE_*','app_close_gate','APP_CLOSE_GATE ',null,{},new Error('PRIVATE_RAW')])
    rejected(()=>projectAdminDiagnostic({...base,stage}));
  for(const value of [{...base,extra:true},{...base,[Symbol('private')]:true},Object.create(base),new Proxy(base,{ownKeys:trap,get:trap,getPrototypeOf:trap}),
    Object.defineProperty({...base},'stage',{get:trap}),{...base,stage:{toString:trap}}])rejected(()=>projectAdminDiagnostic(value));
  check(reads===0);rejected(()=>projectAdminDiagnostic(base,true));
});
test('ADMIN contract new close labels cannot replace bootstrap or terminal profile or rescue malformed failure result',()=>{
  for(const stage of ['APP_CLOSE_GATE','APP_CLOSE_REQUEST','APP_CLOSE_JOIN','APP_CLOSE_POST_GATE']){
    rejected(()=>privacyAdminBootstrap({...boot(),stage},bound()));rejected(()=>privacyAdminEnd({...end(),stage}));
    const diagnostic={schema:1,stage,owner:null},negative={...end(),code:'PRIVACY_ADMIN_SETUP_FAILED',result:'INCOMPLETE',sequenceObserved:false,adminSequenceObserved:false,captureComplete:false,originalsVerified:false,adminDiagnostic:diagnostic};
    rejected(()=>privacyAdminEnd({...negative,result:'INCOMPLETE_PRIVACY'}));rejected(()=>privacyAdminEnd({...negative,code:'PRIVATE_RAW'}));rejected(()=>privacyAdminEnd({...end(),adminDiagnostic:diagnostic}));
  }
});
const applicationDiagnostic=legacy=>({schema:1,trigger:'CLOSE_REQUESTED',stage:legacy?'RECEIPT':'CLOSE_VERIFY',operation:legacy?'RECEIPT':'VERIFY',pending:true,
  elapsedMs:10,operationMs:3,completedOperations:1,sourceFiles:0,sourceBytes:0,copiedFiles:0,copiedBytes:0,filesRead:0,bytesRead:0,errorCode:'UNKNOWN',
  waitMsByStage:Object.fromEntries(privacyApplicationStages.slice(0,legacy?16:20).map(stage=>[stage,0]))});
test('ADMIN application diagnostic optional field preserves legacy absence NULL and exact legacy16 or current20 immutable snapshots',()=>{
  const base={schema:1,stage:'APP_CLOSE_REQUEST',owner:null},old=projectAdminDiagnostic(base);check(Object.keys(old).length===3&&!Object.hasOwn(old,'applicationDiagnostic'));
  check(projectAdminDiagnostic({...base,applicationDiagnostic:null}).applicationDiagnostic===null);
  for(const legacy of [true,false]){const original=applicationDiagnostic(legacy),result=projectAdminDiagnostic({...base,applicationDiagnostic:original});original.pending=false;
    check(Object.keys(result).length===4&&result.applicationDiagnostic.pending&&Object.keys(result.applicationDiagnostic.waitMsByStage).length===(legacy?16:20)&&Object.isFrozen(result.applicationDiagnostic.waitMsByStage));
  }
});
test('ADMIN application diagnostic rejects getters Proxy errors extras paths URLs functions and partial wait dictionaries without raw access',()=>{
  let reads=0;const trap=()=>{reads++;throw new Error('PRIVATE_RAW');},base={schema:1,stage:'APP_CLOSE_JOIN',owner:null},valid=applicationDiagnostic(false);
  for(const value of [undefined,()=>{},[],new Error('PRIVATE_RAW'),new Proxy(valid,{get:trap,ownKeys:trap,getPrototypeOf:trap}),Object.create(valid),{...valid,path:'PRIVATE_RAW'},
    {...valid,url:'http://private.invalid'},{...valid,waitMsByStage:{...valid.waitMsByStage,extra:0}},Object.defineProperty({...valid},'pending',{get:trap})])rejected(()=>projectAdminDiagnostic({...base,applicationDiagnostic:value}));
  rejected(()=>projectAdminDiagnostic(Object.defineProperty({...base},'applicationDiagnostic',{get:trap})));rejected(()=>projectAdminDiagnostic({...base,applicationDiagnostic:valid,raw:'PRIVATE_RAW'}));
  rejected(()=>projectAdminDiagnostic({...base,applicationDiagnostic:{...applicationDiagnostic(true),stage:'CLOSE_VERIFY'}}));check(reads===0);
});
test('ADMIN application diagnostic survives failed END JSON roundtrip without changing case counts flags or granting a nominal END',()=>{
  for(const value of [null,applicationDiagnostic(true),applicationDiagnostic(false)]){const diagnostic={schema:1,stage:'APP_CLOSE_JOIN',owner:null,applicationDiagnostic:value};
    const negative={...end(),code:'PRIVACY_ADMIN_SETUP_STOPPED',result:'INCOMPLETE',sequenceObserved:false,adminSequenceObserved:false,captureComplete:false,originalsVerified:false,fdClosed:false,adminDiagnostic:diagnostic};
    const result=privacyAdminEnd(JSON.parse(JSON.stringify(negative)));check(result.caseId==='AUTH_MAIL'&&result.stage==='ADMIN_AUTH_MAIL'&&result.counts.functional===9&&result.counts.assertions===7&&!result.adminSequenceObserved&&!result.captureComplete&&!result.originalsVerified&&!result.fdClosed&&!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
    rejected(()=>privacyAdminEnd({...end(),adminDiagnostic:diagnostic}));
  }
});
const brokerProgress=()=>({schema:1,state:'OPEN',actions:1,registrations:5,phase:'INPUTS',busy:false,c3:'INCOMPLETE'});
test('ADMIN owner broker progress optional closed seven fields preserves legacy NULL and genuine transitional bounds without ownership',()=>{
  const legacy=projectAdminOwnerDiagnostic(owner());check(!Object.hasOwn(legacy,'brokerProgress'));check(projectAdminOwnerDiagnostic({...owner(),brokerProgress:null}).brokerProgress===null);
  for(const state of ['OPEN','OBSERVED','STOPPED','INVALID'])for(const phase of ['INPUTS','TOKENS'])for(const busy of [true,false]){
    const source={...brokerProgress(),state,phase,busy},result=projectAdminOwnerDiagnostic({...owner(),sequenceObserved:false,captureComplete:false,originalsVerified:false,brokerProgress:source});
    source.actions=9;check(result.brokerProgress.actions===1&&Object.isFrozen(result.brokerProgress)&&!result.sequenceObserved&&!result.captureComplete&&!result.originalsVerified&&!result.passed&&!result.controlPassed&&!result.privacyVerified);
  }
  rejected(()=>projectAdminOwnerDiagnostic({...owner(),captureComplete:false,brokerProgress:{...brokerProgress(),state:'OBSERVED',actions:9,registrations:9}}));
});
test('ADMIN owner broker progress rejects unknown types bounds keys getters Proxy errors and native diagnostic values without access',()=>{
  let reads=0;const trap=()=>{reads++;throw new Error('PRIVATE_RAW');},good=brokerProgress();
  for(const value of [undefined,[],()=>{},new Error('PRIVATE_RAW'),Object.create(good),new Proxy(good,{ownKeys:trap,get:trap,getPrototypeOf:trap}),{...good,url:'PRIVATE_RAW'},
    ...Object.keys(good).map(k=>{const v={...good};delete v[k];return v;}),Object.defineProperty({...good},'actions',{get:trap})])rejected(()=>projectAdminOwnerDiagnostic({...owner(),brokerProgress:value}));
  for(const delta of [{schema:2},{state:'PRIVATE_RAW'},{phase:'NEXT'},{busy:1},{c3:'CLEAN'},{actions:'1'},{actions:-1},{actions:10},{actions:1.5},{actions:NaN},{registrations:10},{registrations:-1},{registrations:'9'},{registrations:Infinity}])
    rejected(()=>projectAdminOwnerDiagnostic({...owner(),brokerProgress:{...good,...delta}}));
  rejected(()=>projectAdminOwnerDiagnostic(Object.defineProperty(owner(),'brokerProgress',{get:trap})));check(reads===0);
});
test('ADMIN negative owner broker progress survives END JSON with only ACK metadata and cannot rescue missing source proofs',()=>{
  const sourceOwner={...owner(),sequenceObserved:false,captureComplete:false,originalsVerified:false,brokerProgress:{...brokerProgress(),state:'INVALID',actions:8,registrations:9,phase:'TOKENS',busy:true}};
  const source={...end(),code:'PRIVACY_ADMIN_SETUP_FAILED',result:'INCOMPLETE',sequenceObserved:false,adminSequenceObserved:false,captureComplete:false,originalsVerified:false,adminDiagnostic:{schema:1,stage:'OWNER_READY',owner:sourceOwner}};
  const result=privacyAdminEnd(JSON.parse(JSON.stringify(source)));check(result.adminDiagnostic.owner.brokerProgress.actions===8&&result.adminDiagnostic.owner.brokerProgress.busy&&!result.adminSequenceObserved&&!result.captureComplete&&!result.originalsVerified&&!result.passed&&!result.controlPassed&&!result.privacyVerified);
  rejected(()=>privacyAdminEnd({...source,sequenceObserved:true,adminSequenceObserved:true}));
});
