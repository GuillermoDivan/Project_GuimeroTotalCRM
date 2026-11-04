import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrivacyContactBroker } from './qa-privacy-browser-contact-broker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { contactBrokerModelFixture } from './qa-privacy-browser-contact.test.mjs';
const need = value => assert.ok(value, 'QA283_CONTACT_MODEL');
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; };
const tick = () => new Promise(r => setImmediate(r));
const fields = ['name','email','company','subject','message'];
function fixture(config = {}) {
  const binding = { run:'20261103000000000-11111111-1111-4111-8111-111111111111',resource:'22222222-2222-4222-8222-222222222222',operation:'33333333-3333-4333-8333-333333333333',session:'44444444-4444-4444-8444-444444444444',nonce:'Q'.repeat(43) };
  const contact = {name:'Contact visitor',email:'contact@example.invalid',company:'Company own',subject:'ContactSource-own',message:'Private assigned contact message'};
  const admin={email:'admin@example.invalid',password:'Original-admin-password'},user={email:'user@example.invalid',password:'Original-user-password'},verification='v'.repeat(48);
  const capture=new PrivacyBrowserCapture(),frames=[],counts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(k=>[k,0]));let alive=true,healthy=true,last;
  const wire={async send(frame){last=frame;frames.push(frame);if(config.sendWait&&frame.action==='arm-search-failure')await config.sendWait.promise;},async next(timeout){need(timeout===5000);if(!last.op)return {schema:1,ok:true,caseId:'CONTACT',source:'PUBLIC_ADMIN_USER',contact,admin,user,verification,apiOrigin:'http://127.0.0.1:45125',...config.auth};
    if(last.op==='register-known'){counts[last.kind]++;return {schema:1,ok:true,seq:last.seq,kind:last.kind,counts:{...counts}};}
    if(last.action==='restore-and-assert-unchanged'&&config.restoreWait)await config.restoreWait.promise;
    return {schema:1,ok:!(config.badArm&&last.action==='arm-search-failure'),seq:last.seq,action:last.action};},healthy:()=>healthy};
  const options={wire,binding,origin:'http://127.0.0.1:45124',capture,active:()=>alive};return {options,wire,binding,capture,frames,contact,admin,user,verification,stop(){alive=false;healthy=false;}};
}
async function inputs(f,b){const c=f.contact;for(const [kind,value]of [['email',c.email],['email',f.admin.email],['password',f.admin.password],['email',f.user.email],['password',f.user.password],['body',JSON.stringify(Object.fromEntries(fields.map(k=>[k,c[k]])))]])await b.remember.remember(kind,value);await b.broker.inputsComplete();b.remember.expectTokens();await b.remember.remember('verification',f.verification);}
async function arm(f,b){await inputs(f,b);await b.broker.createdExact();await b.remember.remember('access','original-admin-access');await b.remember.remember('refresh','original-admin-refresh');await b.broker.adminReadsUnchanged();return b.broker.armSearchFailure();}
async function rejected(fn){let error;try{await fn();}catch(e){error=e;}need(error instanceof Error&&error.message==='PRIVACY_CONTACT_BRIDGE_REJECTED'&&!error.cause);}
test('QA283 CONTACT broker binds one AUTH eleven original registrations six fixed actions and remains partial OPEN',async()=>{
  const f=fixture(),b=await createPrivacyContactBroker(f.options);await arm(f,b);await b.broker.restoreAndAssertUnchanged();await b.remember.remember('access','original-user-access');await b.remember.remember('refresh','original-user-refresh');await b.broker.userDeniedUnchanged();
  const s=b.status(),c=f.capture.secretSummary();need(s.state==='OBSERVED'&&s.actions===6&&s.registrations===11&&!s.passed&&!s.controlPassed&&!s.privacyVerified&&s.c3==='INCOMPLETE');need(f.frames.length===18&&f.frames.filter(v=>v.op==='register-known').every(v=>v.caseId==='CONTACT_LIMIT')&&c.counts.body===1&&c.counts.email===3&&c.counts.password===2&&c.counts.access===2&&c.counts.refresh===2&&c.counts.verification===1&&!c.sealed);
  need(f.frames.filter(v=>v.op==='contact').map(v=>v.seq).join()==='1,2,3,4,5,6');
});
test('QA283 CONTACT broker denies foreign AUTH extra fields getters proxies duplicate claims and caller action args',async()=>{
  for(const auth of [{caseId:'SESSION'},{source:'USER'},{extra:true},{apiOrigin:'http://localhost:45125'}]){const f=fixture({auth});await rejected(()=>createPrivacyContactBroker(f.options));}
  let reads=0;const trap=()=>{reads++;throw new Error('PRIVATE_SOURCE');},f=fixture();await rejected(()=>createPrivacyContactBroker({...f.options,binding:new Proxy(f.binding,{get:trap,ownKeys:trap,getPrototypeOf:trap})}));need(reads===0);
  const own=fixture(),b=await createPrivacyContactBroker(own.options);await rejected(()=>createPrivacyContactBroker(own.options));await rejected(()=>b.broker.inputsComplete({sql:'not-allowed'}));need(own.frames.length===1);
});
test('QA283 CONTACT broker exact BODY source order and ACK phase forbid token or assertion shortcuts without masking registrations',async()=>{
  for(const kind of ['body','verification','access']){const f=fixture(),b=await createPrivacyContactBroker(f.options);await rejected(()=>b.remember.remember(kind,'unassigned-original-value'));need(f.frames.length===1);}
  const f=fixture(),b=await createPrivacyContactBroker(f.options);await inputs(f,b);await b.broker.createdExact();await b.remember.remember('access','opaque-duplicate-original');await b.remember.remember('refresh','opaque-duplicate-original');need(f.frames.at(-1).value==='opaque-duplicate-original'&&f.capture.secretSummary().counts.access===1&&f.capture.secretSummary().counts.refresh===1);
  await rejected(()=>b.broker.userDeniedUnchanged());
});
test('QA283 CONTACT stopped or failed arm still admits only one ungated restore original and no resumed functional work',async()=>{
  const wait=deferred(),f=fixture({badArm:true,restoreWait:wait}),b=await createPrivacyContactBroker(f.options);await rejected(()=>arm(f,b));f.stop();b.stop();let done=false;const a=b.broker.restoreAndAssertUnchanged(),other=b.broker.restoreAndAssertUnchanged();need(a===other);a.then(()=>{done=true;});
  try{await tick();need(!done&&f.frames.filter(v=>v.action==='restore-and-assert-unchanged').length===1);wait.resolve();need(await a===true);await rejected(()=>b.broker.userDeniedUnchanged());need(b.status().state==='INVALID');}finally{wait.resolve();await a;}
});
test('QA283 CONTACT restore waits the original in flight arm return and verifies immutable binding without timeout substitution',async()=>{
  const sent=deferred(),f=fixture({sendWait:sent}),b=await createPrivacyContactBroker(f.options);const pending=arm(f,b);void pending.catch(()=>{});while(!f.frames.some(v=>v.action==='arm-search-failure'))await tick();f.stop();b.stop();const restore=b.broker.restoreAndAssertUnchanged();let settled=false;restore.then(()=>{settled=true;});
  try{await tick();need(!settled&&!f.frames.some(v=>v.action==='restore-and-assert-unchanged'));sent.resolve();await rejected(()=>pending);need(await restore===true);need(f.frames.filter(v=>v.action==='restore-and-assert-unchanged').length===1);}finally{sent.resolve();await restore;}
});
test('QA293 CONTACT real core WithError order creates before ADMIN tokens and strict broker phases remain closed',async()=>{
  const f=contactBrokerModelFixture(),counts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(k=>[k,0])),frames=[];let last;
  const wire={async send(frame){last=frame;frames.push(frame);if(frame.op==='register-known'){f.state.frames.push(frame);await f.mark('register:'+frame.kind);}},async next(timeout){need(timeout===5000);if(!last.op)return {schema:1,ok:true,caseId:'CONTACT',source:'PUBLIC_ADMIN_USER',...Object.fromEntries(['contact','admin','user','verification','apiOrigin'].map(k=>[k,f.source[k]]))};if(last.op==='register-known'){counts[last.kind]++;await f.mark('ack:'+last.kind);return {schema:1,ok:true,seq:last.seq,kind:last.kind,counts:{...counts}};}return {schema:1,ok:true,seq:last.seq,action:last.action};},healthy:()=>true};
  const b=await createPrivacyContactBroker({wire,binding:f.binding,origin:f.source.origin,capture:f.capture,active:()=>f.state.alive}),hooks={};
  for(const name of ['inputsComplete','createdExact','adminReadsUnchanged','armSearchFailure','restoreAndAssertUnchanged','userDeniedUnchanged'])hooks[name]=async()=>{need(await f.broker[name]()===true);return b.broker[name]();};
  const result=await f.runError({contact:b.contact,remember:b.remember,broker:hooks});need(result.counts.functional===7&&result.counts.assertions===4&&result.counts.phaseControls===2&&b.status().registrations===11&&b.status().actions===6&&!result.passed&&result.c3==='INCOMPLETE');
  const sequence=frames.slice(1).map(v=>v.op==='register-known'?v.kind:v.action);need(sequence.join()==='EMAIL,EMAIL,PASSWORD,EMAIL,PASSWORD,BODY,inputs-complete,VERIFICATION,created-exact,ACCESS,REFRESH,admin-reads-unchanged,arm-search-failure,restore-and-assert-unchanged,ACCESS,REFRESH,user-denied-unchanged');
  need(f.events.indexOf('reset:message')<f.events.indexOf('hook:createdExact')&&f.events.indexOf('hook:createdExact')<f.events.indexOf('action:admin-login')&&f.events.indexOf('error:rows-after')<f.events.indexOf('hook:restoreAndAssertUnchanged')&&f.events.indexOf('restore:returned')<f.events.indexOf('action:user-login'));
  for(const mode of ['premature-admin','created-twice','user-early','admin-read-without-auth']){const x=fixture(),s=await createPrivacyContactBroker(x.options);await inputs(x,s);if(mode==='premature-admin'){await rejected(()=>s.remember.remember('access','original-admin-access'));need(x.frames.length===9);}else{await s.broker.createdExact();if(mode==='created-twice')await rejected(()=>s.broker.createdExact());if(mode==='user-early')await rejected(()=>s.broker.userDeniedUnchanged());if(mode==='admin-read-without-auth')await rejected(()=>s.broker.adminReadsUnchanged());}need(s.status().state==='INVALID');}
});
