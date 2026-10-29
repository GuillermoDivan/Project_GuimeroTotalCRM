import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { root } from './qa-runtime.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { claimPrivacyPublicAuthMailSession, claimPrivacyPublicAuthMailSessionWithInvalid } from './qa-privacy-browser-auth-mail-broker.mjs';
import { createPrivacyBrowserPublicSetupWithInvalid, __createPrivacyBrowserPublicSetup, __createPrivacyBrowserPublicSetupWithInvalid } from './qa-privacy-browser-public-setup.mjs';
import { readFile } from 'node:fs/promises';
import { createPrivacyBrowserOriginals } from './qa-privacy-browser-child.mjs';
import { __runPrivacyBrowserPublicEntry } from './qa-privacy-browser-public-entry.mjs';

// FAKE app/browser/Java wire/clock/watch only. Genuine session/claim/Remember/capture and setup SUT.
// No Angular/SDK/native process, SQL, SMTP, filesystem or genuine browser observation is asserted.
const need=(value,label='PUBLIC_SETUP_CONTROL')=>assert.ok(value,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
function fixture(extra={},withInvalid=false){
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
    return {schema:1,ok:true,seq:frame.seq,action:frame.action,...(frame.action==='mail'?{mail:{to:account.email,url:origin+'/verificar-email?token='+'v'.repeat(43),
      ...(withInvalid?{invalidUrl:origin+'/verificar-email?token='+'x'.repeat(43)}:{})}}:{})};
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
      ...(withInvalid?{terminalAck:false,complete:false}:{}),source:{ended:state.channelClosed,failed:false,queuedCount:0,bufferedBytes:0,pendingRead:false,...state.channelSource},...state.channelProjection})};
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
      state.ownerOptions=options;let checked=false,ownerCode='OK';
      const claim=(withInvalid?claimPrivacyPublicAuthMailSessionWithInvalid:claimPrivacyPublicAuthMailSession)({session:options.session,wire:wireRef,binding:bindingRef,origin,active:options.stopGate});
      state.sessionConsumedBeforeClose=options.session.status().state==='CONSUMED';
      ownerWork=(async()=>{const cap=await claim.attachCapture(capture);events.push('UI');await cap.remember.remember('email',account.email);await cap.remember.remember('password',account.password);
        await cap.broker.pending();cap.remember.expectTokens();await cap.broker.mail();await cap.remember.remember('verification','v'.repeat(43));
        if(withInvalid){await cap.remember.remember('verification','x'.repeat(43));await cap.broker.invalidUnchanged();}
        await cap.broker.confirmed();await cap.broker.idempotent();
        await attachment.close();need(capture.secretSummary().values===(withInvalid?4:3)&&!capture.secretSummary().sealed,'SAME_CAPTURE_NO_SEAL');state.ownerClosed=true;events.push('browserBarrier');})();
      void ownerWork.catch(()=>{});const capability={ready:ownerWork,close:()=>ownerWork,awaitClosed:async()=>{if(extra.ownerBarrier)await extra.ownerBarrier.promise;await ownerWork;},
        checkPublicOriginals:()=>{events.push('checkOriginals');if(withInvalid)checked=false;
          const ok=state.ownerClosed&&capture.inspectPublicCapture().state==='NOMATCH'&&originals.checkPublicRegistry(capture);
          if(withInvalid){checked=ok;if(!ok)ownerCode='PRIVACY_PUBLIC_OWNER_SOURCE';}return ok;},
        summary:()=>({code:withInvalid?ownerCode:'OK',closed:state.ownerClosed,sequenceObserved:withInvalid?checked&&ownerCode==='OK'&&state.ownerClosed:state.ownerClosed,
          ...(withInvalid?{scope:'OWN_PUBLIC_BROWSER_ONLY',state:'CLOSED_PARTIAL',cleanupCode:null,browserJoined:state.ownerClosed,filesJoined:state.ownerClosed,artifactsObserved:true,
            c3:'INCOMPLETE',passed:false,controlPassed:false}:{}),
        captureSourceComplete:capture.captureSummary().sourceComplete,artifactSafe:!extra.artifactUnsafe,counts:{browser:withInvalid?5:4,options:2,responses:withInvalid?5:4,assertions:withInvalid?4:3,auxiliary:null},...state.ownerProjection})};
      state.owner=capability;return capability;
    }};
  return {cfg,dep,events,state,bootstrap:()=>bootstrap,open:()=>(withInvalid?__createPrivacyBrowserPublicSetupWithInvalid:__createPrivacyBrowserPublicSetup)(cfg,dep)};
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
test('PUBLIC real entry and negative setup keep pre-receipt monotonic end through epoch regression with dormant timers',{timeout:3000},async()=>{
  for(const expires of [false,true]){const f=fixture({expireAuth:expires},true),runtime=new EventEmitter(),lines=[];let reads=0,setup;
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
      createSetup:options=>{setup=__createPrivacyBrowserPublicSetupWithInvalid(options,f.dep);return setup;}};
    const result=await __runPrivacyBrowserPublicEntry(runtime,dependencies);
    need(result.fdClosed&&result.closed&&setup.summary().closed,'EXPIRY_PREVENTED_PHYSICAL_CLOSERS');
    if(expires)need(result.code==='PRIVACY_PUBLIC_SETUP_STOPPED'&&!result.publicSequenceObserved&&!result.originalsVerified&&runtime.exitCode===1
      &&!f.events.includes('build')&&!f.events.includes('ownerCreate'),'SETUP_REPROJECTED_ENTRY_DEADLINE');
    else need(result.code==='OK'&&result.publicSequenceObserved&&result.originalsVerified&&result.counts.assertions===4&&runtime.exitCode===0,'NOMINAL_WITH_TIME_REJECTED');
    need(lines.filter(line=>line.startsWith('CRM_QA_PRIVACY_PUBLIC_END ')).length===1&&!result.passed&&!result.privacyVerified&&result.c3==='INCOMPLETE');}
});
test('PUBLIC setup private admission denial is sticky even if caller gate later flips and still closes known siblings',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({authWait:wait});let allowed=true;f.cfg.admitEntry=()=>allowed;
  const cap=f.open();while(!f.events.includes('java:auth'))await tick();allowed=false;wait.resolve();const result=await cap.done;
  allowed=true;need(result.code==='PRIVACY_PUBLIC_SETUP_STOPPED'&&!result.publicSequenceObserved&&result.closed
    &&f.events.includes('appClose')&&f.events.includes('channelClose')&&!f.events.includes('build')&&!cap.checkPublicOriginals(),'SETUP_ADMISSION_RECOVERED_AFTER_STOP');
});

// Negative owner/app/channel are EXPLICIT FAKES. Owner model defers observation exactly as §125;
// session/claim/Remember/Capture/originals are genuine algorithms, no UI/SQL/SMTP/browser result.
const invalidFixture=extra=>fixture(extra,true);
function endExternal(f){f.cfg.originals.endWrapper('stdout');f.cfg.originals.endWrapper('stderr');}
test('PUBLIC WithInvalid setup is a source-fixed import-safe export and rejects profile options without effects',async()=>{
  need(typeof createPrivacyBrowserPublicSetupWithInvalid==='function');
  const source=await readFile(new URL('./qa-privacy-browser-public-setup.mjs',import.meta.url),'utf8');
  need(source.includes('createChannel:openPrivacyPublicChannelWithInvalid,openOwner:openPreparedPrivacyBrowserPublicOwnerWithInvalid')
    &&source.includes('return open(options,nativeWithInvalid,true)'),'SOURCE_SELECTED_NEGATIVE_FACTORIES_MISSING');
  for(const extra of [{withInvalid:true},{profile:'negative'},{stage:'PUBLIC_INVALID'},{deadlineEpoch:'1600000'}]){
    const f=invalidFixture();Object.assign(f.cfg,extra);assert.throws(()=>f.open());need(f.events.length===0);
  }
});
test('PUBLIC WithInvalid setup preliminary closure stays unobserved until external EOF then the same retained checker, without an EOF cycle',{timeout:3000},async()=>{
  const f=invalidFixture(),cap=f.open();need(JSON.stringify(cap)==='{}');const preliminary=await cap.done;
  need(preliminary.code==='OK'&&preliminary.closed&&preliminary.appJoined&&preliminary.browserJoined&&preliminary.channelJoined
    &&preliminary.channelEof&&preliminary.channelFinished&&!preliminary.sequenceObserved&&!preliminary.publicSequenceObserved,'NEGATIVE_PRELIMINARY_MISTAKEN_FOR_OBSERVATION');
  need(!f.events.includes('checkOriginals')&&f.cfg.originals.healthy()&&f.state.owner.summary().sequenceObserved===false);
  need(f.state.frames.length===10&&f.state.frames.filter(frame=>!frame.op).length===1);
  need(f.state.frames.filter(frame=>frame.op==='register-known').map(frame=>frame.seq).join()==='1,2,3,4');
  need(f.state.frames.filter(frame=>frame.op==='public-auth-mail').map(frame=>frame.action).join()==='pending,mail,invalid-unchanged,confirmed,idempotent');
  need(f.state.ownerOptions.originals===f.cfg.originals&&f.state.ownerOptions.binding.nonce===cap.nonceRef()
    &&f.state.sessionConsumedBeforeClose&&f.state.ownerOptions.session.status().state==='STOPPED');
  need(f.events.indexOf('java:auth')<f.events.indexOf('build')&&f.events.indexOf('build')<f.events.indexOf('UI')
    &&f.events.indexOf('browserBarrier')<f.events.indexOf('appClose')&&f.events.indexOf('appClose')<f.events.indexOf('FIN'));
  endExternal(f);need(!cap.summary().sequenceObserved&&!cap.summary().publicSequenceObserved&&f.cfg.originals.healthy());
  need(cap.checkPublicOriginals()===true,'NEGATIVE_FINAL_ORIGINALS_FAILED');const result=cap.summary();
  need(result.sequenceObserved&&result.publicSequenceObserved&&result.counts.assertions===4&&result.helperJavaHttp===null
    &&!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
  need(f.events.indexOf('checkOriginals')>f.events.indexOf('FIN')&&f.state.capture.secretSummary().values===4
    &&f.state.capture.secretSummary().counts.verification===2&&!f.state.capture.secretSummary().sealed);
  need(Object.keys(f.bootstrap()).length===10&&f.bootstrap().deadlineEpoch===1600000&&f.bootstrap().nonce===cap.nonceRef());
});
test('PUBLIC WithInvalid setup denies wrong owner code profile state or incomplete closure metadata before FIN, never calls checker early',{timeout:3000},async()=>{
  for(const projection of [{code:'PRIVACY_PUBLIC_OWNER_FAILED'},{scope:'OTHER'},{state:'OPENING_OR_RUNNING'},
    {sequenceObserved:true},{counts:{browser:4,options:2,responses:4,assertions:3,auxiliary:null}},
    {browserJoined:false},{filesJoined:false},{artifactsObserved:false},{artifactSafe:false},{passed:true}]){
    const f=invalidFixture();f.state.ownerProjection=projection;const cap=f.open(),result=await cap.done;
    need(result.code!=='OK'&&result.closed&&!result.sequenceObserved&&!result.publicSequenceObserved&&!f.events.includes('FIN')&&!f.events.includes('checkOriginals'));
  }
});
test('PUBLIC WithInvalid setup missing external EOF or genuine wrapper/capture LEAK never becomes an expected incomplete success',{timeout:3000},async()=>{
  for(const target of ['stdout-only','wrapper','capture']){
    const f=invalidFixture({sinkLeak:target==='capture'});
    if(target==='wrapper')f.cfg.originals.writeWrapper('stdout','Setup-password!');
    const cap=f.open();await cap.done;if(target==='stdout-only')f.cfg.originals.endWrapper('stdout');else endExternal(f);
    need(cap.checkPublicOriginals()===false&&cap.summary().code!=='OK'&&!cap.summary().sequenceObserved&&!cap.summary().publicSequenceObserved);
    need(cap.checkPublicOriginals()===false&&!f.state.capture.secretSummary().sealed);
  }
});
test('PUBLIC WithInvalid setup requires exact true and current owner observation after checker false throw Promise or optimistic boolean',{timeout:3000},async()=>{
  for(const mode of ['false','throw','promise','optimistic']){
    const f=invalidFixture(),open=f.dep.openOwner;
    f.dep.openOwner=options=>{const owner=open(options),check=owner.checkPublicOriginals;owner.checkPublicOriginals=()=>{
      if(mode==='throw')throw new Error('PRIVATE_CHECKER_FAILURE');if(mode==='false')return false;
      if(mode==='promise'){check();return Promise.resolve(true);}return true; // No genuine owner observation in optimistic mode.
    };return owner;};
    const cap=f.open();await cap.done;endExternal(f);need(cap.checkPublicOriginals()===false);
    need(cap.summary().code!=='OK'&&!cap.summary().sequenceObserved&&!cap.summary().publicSequenceObserved&&cap.checkPublicOriginals()===false);
  }
});
test('PUBLIC WithInvalid setup rechecks same owner and originals, revokes prior observation after drift and ignores replaced methods',{timeout:3000},async()=>{
  for(const drift of ['capture','wrapper']){
    const f=invalidFixture(),cap=f.open();await cap.done;endExternal(f);need(cap.checkPublicOriginals()===true&&cap.summary().publicSequenceObserved);
    let replacements=0;f.state.owner.checkPublicOriginals=()=>{replacements++;return true;};
    if(drift==='capture')f.state.capture.registerSecret('body','unexpected-public-kind');
    else assert.throws(()=>f.cfg.originals.writeWrapper('stdout','late'),{message:'PRIVACY_BROWSER_ORIGINALS_INCOMPLETE'});
    need(cap.checkPublicOriginals()===false&&replacements===0&&!cap.summary().sequenceObserved&&!cap.summary().publicSequenceObserved);
    need(cap.checkPublicOriginals()===false);
  }
});
test('PUBLIC WithInvalid setup final checker post-gates and channel source status cannot reuse an optimistic owner result',{timeout:3000},async()=>{
  for(const drift of ['admission','channel']){
    const f=invalidFixture(),open=f.dep.openOwner;let allowed=true;f.cfg.admitEntry=()=>allowed;
    f.dep.openOwner=options=>{const owner=open(options),check=owner.checkPublicOriginals;owner.checkPublicOriginals=()=>{
      const ok=check();if(drift==='admission')allowed=false;else f.state.channelSource={bufferedBytes:2};return ok;};return owner;};
    const cap=f.open();await cap.done;endExternal(f);need(cap.checkPublicOriginals()===false&&!cap.summary().publicSequenceObserved);
    allowed=true;f.state.channelSource={bufferedBytes:0};need(cap.checkPublicOriginals()===false&&!cap.summary().sequenceObserved);
  }
});
test('PUBLIC WithInvalid setup STOP inherited deadline and control rejection deny later build/owner and retain known independent closures',{timeout:3000},async()=>{
  for(const mode of ['control','expiry','entry']){
    const wait=deferred(),f=invalidFixture({authWait:wait});let admitted=true;f.cfg.admitEntry=()=>admitted;
    const cap=f.open();while(!f.events.includes('java:auth'))await tick();
    if(mode==='control')f.state.stop=true;if(mode==='expiry')f.state.now=600000;if(mode==='entry')admitted=false;
    wait.resolve();const result=await cap.done;f.state.stop=false;f.state.now=0;admitted=true;
    need(result.code!=='OK'&&result.closed&&!result.publicSequenceObserved&&!result.sequenceObserved&&!f.events.includes('build')&&!f.events.includes('ownerCreate'));
    need(f.events.includes('appClose')&&f.events.includes('channelClose')&&cap.checkPublicOriginals()===false);
  }
});
test('PUBLIC WithInvalid setup does not use early checker to break an original owner barrier, and missing method/creator remains UNKNOWN',{timeout:3000},async()=>{
  const barrier=deferred(),f=invalidFixture({ownerBarrier:barrier}),cap=f.open();while(!f.events.includes('browserBarrier'))await tick();
  need(!cap.summary().closed&&!cap.summary().publicSequenceObserved&&cap.checkPublicOriginals()===false&&!f.events.includes('checkOriginals'));
  barrier.resolve();await cap.done;need(!cap.summary().publicSequenceObserved);
  for(const mode of ['creator','missing-checker']){
    const g=invalidFixture({ownerError:mode==='creator'});if(mode==='missing-checker'){const open=g.dep.openOwner;g.dep.openOwner=options=>{const owner=open(options);delete owner.checkPublicOriginals;return owner;};}
    const pending=g.open();while(!g.events.includes('ownerCreate'))await tick();await tick();await tick();
    need(!pending.summary().closed&&!pending.summary().sequenceObserved&&!pending.summary().publicSequenceObserved
      &&g.events.includes('appClose')&&g.events.includes('channelClose'));
  }
});
test('PUBLIC WithInvalid setup preserved public shape carries four assertions without parser hacks and final EOF/checker nominal closure is not STOP',{timeout:3000},async()=>{
  const positive=fixture(),old=positive.open();await old.done;
  const f=invalidFixture(),cap=f.open();await cap.done;endExternal(f);need(cap.checkPublicOriginals()===true);
  need(Object.keys(cap.summary()).sort().join()===Object.keys(old.summary()).sort().join(),'SETUP_PUBLIC_SHAPE_CHANGED');
  need(cap.summary().counts.assertions===4&&old.summary().counts.assertions===3&&cap.summary().code==='OK'&&cap.summary().result==='INCOMPLETE_PRIVACY');
  need(cap.checkPublicOriginals()===true&&cap.summary().publicSequenceObserved&&!cap.summary().privacyVerified);
});

test('PUBLIC failure diagnostic retains first source stage and original owner summary method through closure',{timeout:3000},async()=>{
  const f=invalidFixture();let replacements=0;
  const observed={schema:1,scope:'OWN_PUBLIC_BROWSER_ONLY',code:'AUTH_MAIL_INVALID',cleanupCode:null,state:'CLOSED_PARTIAL',sequenceObserved:false,
    filesCreating:false,browserCreating:false,browserObserved:false,browserJoined:false,filesJoined:false,closed:true,
    captureSourceComplete:false,artifactsObserved:false,artifactSafe:false,registrations:0,counts:null,c3:'INCOMPLETE',passed:false,controlPassed:false};
  f.dep.openOwner=()=>{
    const owner={close:async()=>{},awaitClosed:async()=>{},summary:()=>observed,checkPublicOriginals:()=>false,
      ready:Promise.resolve().then(()=>{owner.summary=()=>{replacements++;throw new Error('PRIVATE_CANARY');};throw new Error('PRIVATE_CANARY');})};
    return owner;
  };
  const cap=f.open(),result=await cap.done;
  need(result.code==='PRIVACY_PUBLIC_SETUP_FAILED'&&result.publicDiagnostic?.stage==='OWNER_READY','SOURCE_STAGE_NOT_RETAINED');
  need(result.publicDiagnostic.owner.code==='AUTH_MAIL_INVALID'&&result.publicDiagnostic.owner.counts===null&&replacements===0,'ORIGINAL_SUMMARY_NOT_RETAINED');
  need(result.closed&&!result.publicSequenceObserved&&!result.passed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
  need(!JSON.stringify(result).includes('PRIVATE_CANARY'));cap.checkPublicOriginals();
  need(cap.summary().publicDiagnostic.stage==='OWNER_READY','LATE_CHECK_REPLACED_FIRST_FAILURE_STAGE');
});
test('PUBLIC stage diagnostic locates index rejection without manufacturing owner state',{timeout:3000},async()=>{
  const f=invalidFixture(),reference=f.dep.applicationReference;
  f.dep.applicationReference=(...args)=>({...reference(...args),check:async()=>false});
  const result=await f.open().done;
  need(result.publicDiagnostic?.stage==='INDEX_CHECK'&&result.publicDiagnostic.owner===null&&result.indexProbeObserved,'INDEX_FAILURE_NOT_LOCATED');
  need(result.code==='PRIVACY_PUBLIC_SETUP_FAILED'&&result.counts===null&&!result.browserJoined&&!result.publicSequenceObserved);
});
test('PUBLIC diagnostic drops invalid original owner metadata without exporting it or reading diagnostic accessors',{timeout:3000},async()=>{
  for(const mode of ['unknown','extra','accessor','coercion']){
    const f=invalidFixture();let touched=0;
    const observed={schema:1,scope:'OWN_PUBLIC_BROWSER_ONLY',code:'AUTH_MAIL_INVALID',cleanupCode:null,state:'CLOSED_PARTIAL',sequenceObserved:false,
      filesCreating:false,browserCreating:false,browserObserved:false,browserJoined:false,filesJoined:false,closed:true,
      captureSourceComplete:false,artifactsObserved:false,artifactSafe:false,registrations:0,counts:null,c3:'INCOMPLETE',passed:false,controlPassed:false};
    if(mode==='unknown')observed.code='PRIVATE_CANARY';if(mode==='extra')observed.raw='PRIVATE_CANARY';
    if(mode==='accessor')Object.defineProperty(observed,'cleanupCode',{get(){touched++;throw new Error('PRIVATE_CANARY');}});
    if(mode==='coercion')observed.registrations={valueOf(){touched++;return 0;}};
    f.dep.openOwner=()=>({close:async()=>{},awaitClosed:async()=>{},summary:()=>observed,checkPublicOriginals:()=>false,
      get ready(){return Promise.reject(new Error('PRIVATE_CANARY'));}});
    const result=await f.open().done;
    need(result.code==='PRIVACY_PUBLIC_SETUP_FAILED'&&result.publicDiagnostic?.stage==='OWNER_READY'&&result.publicDiagnostic.owner===null);
    need(touched===0&&!JSON.stringify(result).includes('PRIVATE_CANARY')&&!result.publicSequenceObserved);
  }
});
