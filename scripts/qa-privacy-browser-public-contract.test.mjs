import test from 'node:test';
import assert from 'node:assert/strict';
import { privacyPublicBootstrap, privacyPublicEnd, privacySetupBootstrap, privacyBuildBootstrap,
  privacySetupEnd, privacyBuildEnd } from './qa-business-browser-child.mjs';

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
