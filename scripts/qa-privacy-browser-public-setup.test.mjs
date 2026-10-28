import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { root } from './qa-runtime.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { claimPrivacyPublicAuthMailSession } from './qa-privacy-browser-auth-mail-broker.mjs';
import { __createPrivacyBrowserPublicSetup } from './qa-privacy-browser-public-setup.mjs';
import { createPrivacyBrowserOriginals } from './qa-privacy-browser-child.mjs';
import { __runPrivacyBrowserPublicEntry } from './qa-privacy-browser-public-entry.mjs';

// FAKE app/browser/Java wire/clock/watch only. Genuine session/claim/Remember/capture and setup SUT.
// No Angular/SDK/native process, SQL, SMTP, filesystem or genuine browser observation is asserted.
const need=(value,label='PUBLIC_SETUP_CONTROL')=>assert.ok(value,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
function fixture(extra={}){
  const events=[],state={now:0,epoch:1000000,stop:false,appClosed:false,channelClosed:false,last:null,frames:[],ownerClosed:false,reads:0};
  const ids={runId:'20261027110300000-11111111-1111-4111-8111-111111111111',operation:'22222222-2222-4222-8222-222222222222',
    nodeResource:'33333333-3333-4333-8333-333333333333',jvmResource:'44444444-4444-4444-8444-444444444444',actorId:'55555555-5555-4555-8555-555555555555'};
  const origin='http://127.0.0.1:14567',apiOrigin='http://127.0.0.1:14568',account={username:'setup-fixture',email:'setup@example.invalid',password:'Setup-password!',name:'Prueba',lastname:'Setup'};
  let bootstrap,admitApi,wireRef,bindingRef,ownerWork;
  const counts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(kind=>[kind,0]));
  const javaWire={async send(frame){events.push('java:'+ (frame.op??'auth'));state.last=frame;state.frames.push(frame);},async next(){state.reads++;
    if(extra.authWait)await extra.authWait.promise;if(extra.expireAuth)state.now=600000;const frame=state.last;
    if(!frame.op)return {schema:1,ok:true,caseId:'AUTH_MAIL',source:'PUBLIC',account,apiOrigin};
    if(frame.op==='register-known'){counts[frame.kind]++;return {schema:1,ok:true,seq:frame.seq,kind:frame.kind,counts:{...counts}};}
    return {schema:1,ok:true,seq:frame.seq,action:frame.action,...(frame.action==='mail'?{mail:{to:account.email,url:origin+'/verificar-email?token='+'v'.repeat(43)}}:{})};
  },healthy:()=>!state.channelClosed};
  const originals=createPrivacyBrowserOriginals();
  const cfg={...ids,originals,browserConfig:{executable:'FAKE',executableSha256:'a'.repeat(64),env:{}},deadlineEpoch:1600000,admitEntry:()=>true,
    receiver:{bootstrapAllowed:async()=>!state.stop,stopped:async()=>state.stop},
    wire:{healthy:()=>true,async send(frame){events.push('bootstrap');bootstrap=frame;},async next(){events.push('peer');if(extra.peerWait)await extra.peerWait.promise;return {schema:1,run:ids.runId,operation:ids.operation,
      nodeResource:ids.nodeResource,jvmResource:ids.jvmResource,caseId:'AUTH_MAIL',stage:extra.badStage?'BUILD_REGISTER_INPUTS':'PUBLIC_AUTH_MAIL',port:14569,session:'66666666-6666-4666-8666-666666666666'};}}};
  const app={ready:Promise.resolve(),origin:()=>origin,async build(api){events.push('build');need(api===apiOrigin&&await admitApi(api),'BUILD_AUTHENTICATED_API');},
    close(){events.push('appClose');state.appClosed=true;return Promise.resolve();},awaitClosed:async()=>{app.close();},summary:()=>({closed:state.appClosed,code:'OK'})};
  const channel={ready:Promise.resolve(),wire:()=>javaWire,async endIncomplete(){events.push('FIN');need(state.appClosed&&state.ownerClosed,'BARRIERS_BEFORE_FIN');state.channelClosed=true;},
    close(){events.push('channelClose');state.channelClosed=true;return Promise.resolve();},awaitClosed:async()=>{channel.close();},
    summary:()=>({code:state.channelClosed?'CLOSED_EARLY':'OK',attempted:true,socketClosed:state.channelClosed,peerEnded:state.channelClosed,writeFinished:state.channelClosed,hadError:false,
      source:{ended:state.channelClosed,failed:false,queuedCount:0,bufferedBytes:0,pendingRead:false}})};
  const dep={now:()=>state.now,epoch:()=>state.epoch,watch:()=>({close:async()=>{events.push('watchClose');}}),
    createApplication(options){events.push('appCreate');need(options.originals===originals);admitApi=options.admitApi;return extra.appWait?extra.appWait.promise.then(()=>app):app;},
    async probe(){events.push('standby');},createChannel(options){events.push('channelCreate');bindingRef=options.binding;wireRef=javaWire;return channel;},
    applicationReference(value,run,collector){need(value===app&&run===ids.runId&&collector===originals);return {probe:async()=>{events.push('index');},check:async()=>true,
      actorParent:()=>path.join(root,'reports','privacy-browser',ids.runId)};},
    openOwner(options){events.push('ownerCreate');need(options.binding===bindingRef&&options.channel.wire()===wireRef,'ORIGINAL_REFERENCES');
      if(extra.ownerError)throw new Error(account.password);
      const capture=new PrivacyBrowserCapture(),context=new EventEmitter();context.pages=()=>[];context.close=async()=>context.emit('close');const attachment=capture.attach(context);
      state.capture=capture;
      if(extra.sinkLeak)context.emit('requestfailed',{failure:()=>({errorText:account.email}),url:()=>origin+'/ordinary'});
      const claim=claimPrivacyPublicAuthMailSession({session:options.session,wire:wireRef,binding:bindingRef,origin,active:options.stopGate});
      ownerWork=(async()=>{const cap=await claim.attachCapture(capture);events.push('UI');await cap.remember.remember('email',account.email);await cap.remember.remember('password',account.password);
        await cap.broker.pending();cap.remember.expectTokens();await cap.broker.mail();await cap.remember.remember('verification','v'.repeat(43));await cap.broker.confirmed();await cap.broker.idempotent();
        await attachment.close();need(capture.secretSummary().values===3&&!capture.secretSummary().sealed,'SAME_CAPTURE_NO_SEAL');state.ownerClosed=true;events.push('browserBarrier');})();
      void ownerWork.catch(()=>{});return {ready:ownerWork,close:()=>ownerWork,awaitClosed:()=>ownerWork,
        checkPublicOriginals:()=>{events.push('checkOriginals');return state.ownerClosed&&capture.inspectPublicCapture().state==='NOMATCH'&&originals.checkPublicRegistry(capture);},
        summary:()=>({code:'OK',closed:state.ownerClosed,sequenceObserved:state.ownerClosed,
        captureSourceComplete:capture.captureSummary().sourceComplete,artifactSafe:!extra.artifactUnsafe,counts:{browser:4,options:2,responses:4,assertions:3,auxiliary:null}})};
    }};
  return {cfg,dep,events,state,bootstrap:()=>bootstrap,open:()=>__createPrivacyBrowserPublicSetup(cfg,dep)};
}
test('PUBLIC setup authenticates once, builds assigned API before UI, joins browser/app before genuine FIN contract',{timeout:3000},async()=>{
  const f=fixture(),cap=f.open();need(JSON.stringify(cap)==='{}');const result=await cap.done;
  need(result.code==='OK'&&result.closed&&result.publicSequenceObserved&&!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
  need(f.state.frames.filter(frame=>!frame.op).length===1&&f.state.frames.length===8);
  need(f.events.indexOf('java:auth')<f.events.indexOf('build')&&f.events.indexOf('build')<f.events.indexOf('UI')&&f.events.indexOf('browserBarrier')<f.events.indexOf('FIN'));
  const bootstrap=f.bootstrap();need(Object.keys(bootstrap).length===10&&bootstrap.stage==='PUBLIC_AUTH_MAIL'&&bootstrap.deadlineEpoch===1600000&&bootstrap.nonce.length===43);
  need(result.counts.browser===4&&result.helperJavaHttp===null&&result.standbyProbes===1);const projection=JSON.stringify(result);need(!projection.includes('@example.invalid')&&!projection.includes('token=')&&!projection.includes('password!'));
});
test('PUBLIC stage mismatch and expired auth reject without build/UI/nominal observation',{timeout:3000},async()=>{
  for(const extra of [{badStage:true},{expireAuth:true},{artifactUnsafe:true}]){const f=fixture(extra),result=await f.open().done;
    need(result.code!=='OK'&&!result.publicSequenceObserved&&result.closed&&!f.events.includes('FIN'));
    if(!extra.artifactUnsafe)need(!f.events.includes('build')&&!f.events.includes('ownerCreate'));}
});
test('close before readiness or late creator retains its reference and forbids bootstrap/auth/build',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({appWait:wait}),cap=f.open();while(!f.events.includes('appCreate'))await tick();
  const closing=cap.close();let settled=false;void closing.then(()=>{settled=true;});await tick();need(!settled&&!cap.summary().closed);
  wait.resolve();const result=await cap.done;need(result.closed&&f.state.appClosed&&!f.events.includes('bootstrap')&&f.state.frames.length===0);
});
test('UNKNOWN owner creator never fabricates closed while known sibling closers run independently',{timeout:3000},async()=>{
  const f=fixture({ownerError:true}),cap=f.open();while(!f.events.includes('ownerCreate'))await tick();await tick();await tick();
  need(f.events.includes('appClose')&&f.events.includes('channelClose')&&!cap.summary().closed&&!cap.summary().publicSequenceObserved);
});
test('parent deadline is admitted once and cannot be renewed by preparation or clock metadata',{timeout:3000},async()=>{
  for(const end of [1000000,1600001,1600000.5,Number.MAX_SAFE_INTEGER+1]){const f=fixture();f.cfg.deadlineEpoch=end;let rejected=false;try{f.open();}catch{rejected=true;}need(rejected&&f.events.length===0);}
  const f=fixture();f.state.now=500000;const cap=f.open(); // epoch remaining remains600s but local preparation starts here.
  await cap.ready;f.state.now=1100000;const result=await cap.done;need(result.code!=='OK'&&!result.publicSequenceObserved);
});

test('STOP interrupts an idle IPC peer wait without waiting180s or inventing a channel/EOF',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({peerWait:wait}),cap=f.open();while(!f.events.includes('peer'))await tick();
  const closing=cap.close();const result=await cap.done;await closing;wait.resolve();await tick();
  need(result.closed&&result.code!=='OK'&&!result.channelEof&&!result.publicSequenceObserved&&!f.events.includes('channelCreate')&&f.state.appClosed);
});

test('PUBLIC setup delegates original check to same retained owner after complete protocol and wrapper EOF',{timeout:3000},async()=>{
  const f=fixture(),cap=f.open();await cap.done;f.cfg.originals.endWrapper('stdout');f.cfg.originals.endWrapper('stderr');
  need(cap.checkPublicOriginals()===true&&f.events.indexOf('checkOriginals')>f.events.indexOf('FIN'),'PUBLIC_OWNER_CHECK_NOT_RETAINED');
  need(!f.state.capture.secretSummary().sealed&&!cap.summary().privacyVerified&&!cap.summary().passed&&cap.summary().c3==='INCOMPLETE');
});
test('PUBLIC setup checker rejects premature incomplete originals and actual three-kind leaks without nominal recovery',{timeout:3000},async()=>{
  for(const kind of ['wrapper','capture','wrapperPending']){const f=fixture({sinkLeak:kind==='capture'});
    if(kind==='wrapper')f.cfg.originals.writeWrapper('stdout','Setup-password!');
    const cap=f.open();await cap.done;
    if(kind!=='wrapperPending'){f.cfg.originals.endWrapper('stdout');f.cfg.originals.endWrapper('stderr');}
    need(!cap.checkPublicOriginals()&&cap.summary().code==='PRIVACY_PUBLIC_SETUP_FAILED'&&!cap.summary().publicSequenceObserved,'PUBLIC_SETUP_LEAK_ACCEPTED');
    need(!cap.checkPublicOriginals()&&!f.state.capture.secretSummary().sealed);}
  const early=fixture(),cap=early.open();need(cap.checkPublicOriginals()===false);await cap.done;
  need(!early.events.includes('appCreate')&&!cap.summary().publicSequenceObserved,'PUBLIC_CHECK_BYPASSED_CLOSURE_GATE');
});

test('PUBLIC setup rejects missing private admission and deadline coercion before any effects',{timeout:3000},()=>{
  const absent=fixture();delete absent.cfg.admitEntry;assert.throws(()=>absent.open());need(absent.events.length===0);
  const f=fixture();let coerced=0;f.cfg.deadlineEpoch={valueOf(){coerced++;return 1600000;}};
  assert.throws(()=>f.open());need(coerced===0&&f.events.length===0,'SETUP_DEADLINE_OBJECT_COERCED');
});
test('PUBLIC real entry and setup keep pre-receipt monotonic end through epoch regression with dormant timers',{timeout:3000},async()=>{
  for(const expires of [false,true]){const f=fixture({expireAuth:expires}),runtime=new EventEmitter(),lines=[];let reads=0,setup;
    runtime.argv=['node','fixed'];runtime.pid=100;runtime.connected=true;
    runtime.env={CRM_QA_RUN_ID:f.cfg.runId,CRM_QA_BUSINESS_OPERATION:f.cfg.operation,CRM_QA_CONTROL_RESOURCE:f.cfg.nodeResource,CRM_QA_CONTROL_HASH:'a'.repeat(64)};
    runtime.stdout={write(text,callback){lines.push(text);callback?.();return true;}};runtime.stderr={write(_text,callback){callback?.();return true;}};
    runtime.disconnect=()=>{runtime.connected=false;runtime.emit('disconnect');};
    const receiver={...f.cfg.receiver,controlHash:'a'.repeat(64),close:async()=>{f.events.push('FDclose');}};
    const init={schema:1,run:f.cfg.runId,operation:f.cfg.operation,nodeResource:f.cfg.nodeResource,jvmResource:f.cfg.jvmResource,
      caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',deadlineEpoch:f.cfg.deadlineEpoch,receiptSha256:'a'.repeat(64),actorId:f.cfg.actorId};
    const wire={healthy:()=>true,send:f.cfg.wire.send,next:async()=>{runtime.emit('message',{});return ++reads===1?init:f.cfg.wire.next();}};
    const dependencies={originals:()=>f.cfg.originals,messages:()=>wire,validate:async()=>{},receiver:async()=>receiver,
      watch:()=>({close:async()=>{},summary:()=>({readFailed:false})}),now:f.dep.now,epoch:f.dep.epoch,schedule:()=>1,cancel:()=>{},
      browser:async()=>{f.state.now+=100000;f.state.epoch+=100000;f.state.epoch-=100000; // 100s work + 100s wall-clock regression.
        return {executable:path.resolve('fake-pinned-browser.exe'),executableSha256:'a'.repeat(64)};},
      createSetup:options=>{setup=__createPrivacyBrowserPublicSetup(options,f.dep);return setup;}};
    const result=await __runPrivacyBrowserPublicEntry(runtime,dependencies);
    need(result.fdClosed&&result.closed&&setup.summary().closed,'EXPIRY_PREVENTED_PHYSICAL_CLOSERS');
    if(expires)need(result.code==='PRIVACY_PUBLIC_SETUP_STOPPED'&&!result.publicSequenceObserved&&!result.originalsVerified&&runtime.exitCode===1
      &&!f.events.includes('build')&&!f.events.includes('ownerCreate'),'SETUP_REPROJECTED_ENTRY_DEADLINE');
    else need(result.code==='OK'&&result.publicSequenceObserved&&result.originalsVerified&&runtime.exitCode===0,'NOMINAL_WITH_TIME_REJECTED');
    need(lines.filter(line=>line.startsWith('CRM_QA_PRIVACY_PUBLIC_END ')).length===1&&!result.passed&&!result.privacyVerified&&result.c3==='INCOMPLETE');}
});
test('PUBLIC setup private admission denial is sticky even if caller gate later flips and still closes known siblings',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({authWait:wait});let allowed=true;f.cfg.admitEntry=()=>allowed;
  const cap=f.open();while(!f.events.includes('java:auth'))await tick();allowed=false;wait.resolve();const result=await cap.done;
  allowed=true;need(result.code==='PRIVACY_PUBLIC_SETUP_STOPPED'&&!result.publicSequenceObserved&&result.closed
    &&f.events.includes('appClose')&&f.events.includes('channelClose')&&!f.events.includes('build')&&!cap.checkPublicOriginals(),'SETUP_ADMISSION_RECOVERED_AFTER_STOP');
});
