import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { root } from './qa-runtime.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { __privacyPublicApplicationReference } from './qa-privacy-browser-e2b-worker.mjs';
import { openPrivacyBrowserPublicOwner, openPreparedPrivacyBrowserPublicOwnerWithInvalid, __openPrivacyBrowserPublicOwner,
  __openPreparedPrivacyBrowserPublicOwner, __openPreparedPrivacyBrowserPublicOwnerWithInvalid } from './qa-privacy-browser-public-owner.mjs';
import { openPrivacyPublicAuthMailSession } from './qa-privacy-browser-auth-mail-broker.mjs';
import { createPrivacyBrowserOriginals } from './qa-privacy-browser-child.mjs';

// Explicit FAKE application admission, files, browser/page and authenticated peer. The real bridge,
// UI runner and RAM capture run unchanged. No genuine application/Chromium/SQL/SMTP proof is claimed.
const origin='http://127.0.0.1:14567', apiOrigin='http://127.0.0.1:14568';
const account=Object.freeze({username:'OwnerFixture',email:'owner@example.invalid',name:'Prueba',lastname:'Owner',password:'Owner-password!'});
const token='v'.repeat(43), need=(value,label='PUBLIC_OWNER_CONTROL')=>assert.ok(value,label);
const invalidToken='i'.repeat(43),invalidMessage='El enlace de confirmación no es válido o ya venció'; // FAKE Java-assigned input, not another MIME token.
const binding=()=>({run:'20261024180000000-11111111-1111-4111-8111-111111111111',resource:'22222222-2222-4222-8222-222222222222',
  operation:'33333333-3333-4333-8333-333333333333',session:'44444444-4444-4444-8444-444444444444',nonce:'n'.repeat(43)});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function pending(work){let settled=false;void work.then(()=>{settled=true;},()=>{settled=true;});await tick();need(!settled,'REAL_BARRIER_STILL_PENDING');}
async function rejected(work,expected){let caught;try{await work;}catch(value){caught=value;}
  need(caught instanceof Error,'EXPECTED_FIXED_REJECTION');need(/^PRIVACY_PUBLIC_|^AUTH_MAIL_/.test(caught.message),'FIXED_ERROR');
  if(expected)need(caught.message===expected,'EXPECTED_ERROR_CODE');safe({message:caught.message,stack:caught.stack,cause:caught.cause});return caught;}
function safe(value){const text=JSON.stringify(value);for(const secret of [account.email,account.password,token,invalidToken,origin,apiOrigin])need(!text.includes(secret),'NO_RAW_DIAGNOSTIC');}
function fixture(config={}){
  const events=[],capture=new PrivacyBrowserCapture(),context=new EventEmitter(),pageEvents=new EventEmitter();
  const state={alive:true,last:null,frames:[],openDirs:0,uncertainDirs:0,closed:false,restored:true,browserCode:'OK',enumerations:0};
  const reached=Object.fromEntries(['files','browser','ready','wire','goto','artifacts','enumerate','closed','invalid-checkpoint'].map(key=>[key,deferred()]));
  const mark=name=>{events.push(name);reached[name]?.resolve();};
  context.pages=()=>[];context.close=async()=>{context.emit('close');};
  const attachment=config.noSource?null:capture.attach(context,config.artifactTimeout?10:1000);
  let enumeration,closeWork,route='',domState='loading',negativeBaseline,confirmedBaseline;
  const graph={role:'USER',enabled:true,confirmed:false,consumed:0},acknowledgedTokens=new Set(); // Explicit tiny FAKE oracle, not SQL/SMTP evidence.
  const files={summary:()=>({code:config.filesCode??'OK',openDirs:state.openDirs,uncertainDirs:state.uncertainDirs}),
    enumerate:()=>enumeration??=(async()=>{mark('enumerate');state.enumerations++;state.openDirs++;
      if(config.enumerationWait)await config.enumerationWait.promise;state.openDirs--;
      return {schema:1,scopes:[config.artifactFound?1:0,0],unexpectedFiles:0,links:0,identityChanges:0,complete:true};})()};
  const counts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(key=>[key,0]));
  const wire={async send(frame){mark('send');state.last=frame;state.frames.push(frame);},async next(){
    const frame=state.last;let ack;
    if(!frame.op)ack={schema:1,ok:true,caseId:'AUTH_MAIL',source:'PUBLIC',account,apiOrigin:config.authApiOrigin??apiOrigin};
    else if(frame.op==='register-known'){counts[frame.kind]++;ack={schema:1,ok:true,seq:frame.seq,kind:frame.kind,counts:{...counts}};}
    else{ack={schema:1,ok:true,seq:frame.seq,action:frame.action};
      if(frame.action==='mail'){negativeBaseline=JSON.stringify(graph);ack.mail={to:account.email,url:origin+'/verificar-email?token='+token};
        if(config.negativePeer)ack.mail.invalidUrl=origin+'/verificar-email?token='+invalidToken;}
      if(frame.action==='invalid-unchanged'){mark('invalid-checkpoint');
        if(config.checkpointWait)await config.checkpointWait.promise;
        ack.ok=!config.checkpointFalse&&negativeBaseline===JSON.stringify(graph)&&!graph.confirmed&&graph.consumed===0;}
      if(frame.action==='confirmed'){mark('confirmed-checkpoint');ack.ok=graph.confirmed&&graph.consumed===1;confirmedBaseline=JSON.stringify(graph);}
      if(frame.action==='idempotent')ack.ok=confirmedBaseline===JSON.stringify(graph)&&graph.confirmed&&graph.consumed===1;}
    if(config.reply)await config.reply(frame,state);
    if(frame.op==='register-known'&&frame.kind==='VERIFICATION'&&ack.ok===true)acknowledgedTokens.add(frame.value);
    return ack;
  },healthy:()=>true};
  const respond=(path,status,body={})=>{const request={url:()=>apiOrigin+path,method:()=> 'POST'};
    pageEvents.emit('request',request);pageEvents.emit('response',{url:request.url,request:()=>request,status:()=>status,json:async()=>body});};
  const page={on:(...args)=>pageEvents.on(...args),off:(...args)=>pageEvents.off(...args),
    async goto(url){mark('goto');if(config.goto)await config.goto(state,url);const link=new URL(url);route=link.pathname;domState='loading';
      if(route==='/verificar-email'){
        const value=link.searchParams.get('token');need(acknowledgedTokens.has(value),'ACK_BEFORE_TOKEN_GOTO');
        if(config.negativePeer)need(acknowledgedTokens.has(token)&&acknowledgedTokens.has(invalidToken),'BOTH_ACKS_BEFORE_EITHER_TOKEN_GOTO');
        if(value===invalidToken){mark('goto-invalid');domState='error';if(config.invalidMutates){graph.confirmed=true;graph.consumed=1;}
          if(config.invalidGotoWait)await config.invalidGotoWait.promise;
          respond('/api/auth/verify-email',config.invalidStatus??400,{status:400,code:config.invalidCode??'EMAIL_VERIFICATION_FAILED',message:invalidMessage,errors:{}});
        }else{need(value===token,'UNKNOWN_TOKEN_CANNOT_CONFIRM');mark('goto-valid');graph.confirmed=true;graph.consumed=1;domState='success';respond('/api/auth/verify-email',200);}
      }},
    locator:selector=>selector==='.verify-card.verify-error'?{async waitFor(){mark('error-dom');need(domState==='error'&&!config.missingErrorDom,'FAKE_ERROR_DOM');}}
      :selector==='.verify-card.verify-error p'?{async textContent(){return config.invalidMessage??invalidMessage;}}
      :selector==='.verify-success'?{async count(){return domState==='success'||config.successVisible?1:0;}}
      :{async fill(){mark('fill');}},
    getByRole:role=>role==='heading'?{async waitFor(){mark('heading');need(domState==='success','FAKE_SUCCESS_DOM');},
      async count(){return domState==='success'||config.confirmedHeading?1:0;}}:{async click(){
      mark('click');if(route==='/registrarse')respond('/api/auth/register',201);else respond('/api/auth/login',403,{code:'EMAIL_NOT_VERIFIED'});}}};
  const browser={ready:Promise.resolve().then(async()=>{mark('ready');if(config.readyWait)await config.readyWait.promise;
      if(config.readyError)throw new Error(account.password);}),
    page:()=>{mark('page');return page;},capture:()=>capture,drain:async()=>{mark('drain');if(attachment)await attachment.drain();},
    close(){mark('close');closeWork??=(async()=>{if(config.closeWait)await config.closeWait.promise;
        if(config.closeError)throw new Error(account.password);if(attachment)await attachment.close();
        state.closed=true;mark('closed');})();void closeWork.catch(()=>{});return closeWork;},
    awaitClosed(){mark('barrier');browser.close();return config.barrierError?Promise.reject(new Error(account.email)):closeWork;},
    async checkArtifacts(){mark('artifacts');need(state.closed,'ARTIFACTS_AFTER_PHYSICAL_BARRIER');
      if(config.artifactError)throw new Error(token);return capture.checkPrivacyArtifacts(files.enumerate);},
    summary:()=>({code:state.browserCode,closeSettled:state.closed,environmentRestored:state.restored})};
  const application=Object.freeze({borrowed:true,close:()=>{throw new Error('BORROWED_APPLICATION_MUST_NOT_CLOSE');}}),output=Object.freeze({borrowed:true});
  const originals=config.genuineOriginals?createPrivacyBrowserOriginals():{healthy:()=>true,browserCapture:()=>{mark('output');return output;}};
  const actorParent=path.join(root,'reports','privacy-browser',binding().run);
  const options={application,originals,binding:binding(),actorDir:path.join(actorParent,'actor-55555555-5555-4555-8555-555555555555'),browserConfig:{executable:'FAKE_EXECUTABLE',executableSha256:'a'.repeat(64),env:{}},
    stopGate:()=>state.alive,channel:{ready:Promise.resolve(),wire:()=>{mark('wire');return wire;},close:()=>{throw new Error('BORROWED_CHANNEL_MUST_NOT_CLOSE');}}};
  const adapters={applicationReference(app,run,collector){mark('admission');need(app===application&&run===options.binding.run&&collector===originals,'SAME_RUN_AND_ORIGINALS_FAKE_ADMISSION');
      if(config.admissionError)throw new Error(account.password);
      return {ready:Promise.resolve(),probe:async()=>{mark('probe');if(config.probeWait)await config.probeWait.promise;},
        check:async()=>!config.checkFalse,origins:()=>({origin,apiOrigin}),actorParent:()=>actorParent};},
    async prepareFiles(actorDir,active){mark('files');need(actorDir===options.actorDir&&active()===true,'FILES_GATE');
      if(config.filesWait)await config.filesWait.promise;if(config.filesError)throw new Error(account.password);return files;},
    openBrowser(cfg){mark('browser');need(cfg.files===files&&cfg.outputCapture===(config.genuineOriginals?originals.browserCapture():output)&&cfg.origin===origin&&cfg.stopGate()===true,'SAME_FILES_OUTPUT_ORIGIN_GATE');
      if(config.browserError)throw new Error(account.password);if(config.browserWait)return config.browserWait.promise.then(()=>browser);return browser;}};
  void browser.ready.catch(()=>{});
  return {events,state,reached,capture,context,files,browser,options,adapters,pageEvents,stop:()=>{state.alive=false;},
    open:()=>__openPrivacyBrowserPublicOwner(options,adapters)};
}
async function prepareSession(f){return openPrivacyPublicAuthMailSession({wire:f.options.channel.wire(),binding:f.options.binding,origin,active:f.options.stopGate});}
async function preparedInvalid(config={}){
  const f=fixture({...config,negativePeer:true}),session=await prepareSession(f);
  return {f,session,cap:__openPreparedPrivacyBrowserPublicOwnerWithInvalid({...f.options,session},f.adapters)};
}

test('PUBLIC owner composes existing bridge and runner with SAME capture, private JSON and no global PASS',{timeout:3000},async()=>{
  const f=fixture(),cap=f.open();need(JSON.stringify(cap)==='{}');await cap.ready;const result=await cap.awaitClosed();
  need(result.code==='OK'&&result.closed&&result.browserJoined&&result.filesJoined&&result.sequenceObserved&&result.captureSourceComplete&&result.artifactSafe);
  need(result.c3==='INCOMPLETE'&&!result.passed&&!result.controlPassed&&result.registrations===3);safe(result);
  need(f.state.frames.filter(frame=>frame.op==='public-auth-mail').map(frame=>frame.action).join()==='pending,mail,confirmed,idempotent');
  need(f.state.frames.filter(frame=>frame.op==='register-known').map(frame=>frame.kind).join()==='EMAIL,PASSWORD,VERIFICATION');
  const secrets=f.capture.secretSummary();need(secrets.values===3&&!secrets.sealed&&!secrets.complete&&secrets.counts.body===0&&secrets.counts.access===0&&secrets.counts.refresh===0);
  need(f.capture.matchOriginal(account.email)==='INCOMPLETE','NO_PARTIAL_MATCH_OR_SEAL');
  need(f.events.indexOf('probe')<f.events.indexOf('files')&&f.events.indexOf('wire')<f.events.indexOf('browser'));
  need(f.events.indexOf('closed')<f.events.indexOf('artifacts')&&f.state.enumerations===1);
  need(f.pageEvents.listenerCount('request')+f.pageEvents.listenerCount('response')===0,'RUNNER_DETACHED');
});

test('native private application reference rejects manifests/clones without creator effects',{timeout:3000},async()=>{
  for(const application of [{},Object.freeze({origin:()=>origin}),null]){
    let caught;try{__privacyPublicApplicationReference(application,binding().run,{});}catch(value){caught=value;}
    need(caught instanceof Error&&caught.message==='PRIVACY_PUBLIC_OWNER_ADMISSION');safe({message:caught.message});
    const f=fixture();f.options.application=application;const cap=openPrivacyBrowserPublicOwner(f.options);
    await rejected(cap.ready);const result=await cap.awaitClosed();need(result.closed&&!result.browserObserved&&f.events.every(event=>event==='ready')); // fake ready marker only
  }
});

test('strict admission rejects accessors/extras/foreign app/run/original before creators',{timeout:3000},async()=>{
  const changes=[f=>{f.options.extra=true;},f=>Object.defineProperty(f.options,'application',{get(){throw new Error(account.email);}}),
    f=>{f.options.application={...f.options.application};},f=>{f.options.originals={...f.options.originals};},
    f=>{f.options.binding={...f.options.binding,run:'foreign'};},f=>{f.options.browserConfig.extra=true;}];
  for(const change of changes){const f=fixture();
    // The fake admission has an immutable expected run, not the mutable options provided to the owner.
    const admitted=f.adapters.applicationReference,expectedRun=f.options.binding.run;
    f.adapters.applicationReference=(app,run,collector)=>{need(run===expectedRun,'ORIGINAL_RUN');return admitted(app,run,collector);};
    change(f);const cap=f.open();await rejected(cap.ready);await cap.awaitClosed();need(!f.events.includes('files')&&!f.events.includes('browser'));safe(cap.summary());}
});

test('close before opening and STOP after awaited probe admit no files/browser/channel writes',{timeout:3000},async()=>{
  const first=fixture(),early=first.open();const closing=early.close();await rejected(early.ready);await closing;
  need(!first.events.includes('admission')&&!first.events.includes('files'));
  const wait=deferred(),f=fixture({probeWait:wait}),cap=f.open();while(!f.events.includes('probe'))await tick();
  f.stop();wait.resolve();await rejected(cap.ready);await cap.awaitClosed();need(!f.events.includes('files')&&f.state.frames.length===0);
});

test('late files creator remains retained after STOP; no browser or subsequent producer effects',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({filesWait:wait}),cap=f.open();await f.reached.files.promise;
  const closing=cap.awaitClosed();await pending(closing);need(cap.summary().filesCreating&&!cap.summary().closed);
  wait.resolve();await rejected(cap.ready);const result=await closing;
  need(result.closed&&!result.browserObserved&&!f.events.includes('browser')&&f.state.frames.length===0);
});

test('late browser creator closes original capability without ready/page/broker effects after STOP',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({browserWait:wait}),cap=f.open();await f.reached.browser.promise;
  const closing=cap.awaitClosed();await pending(closing);need(cap.summary().browserCreating&&!cap.summary().browserObserved);
  wait.resolve();await rejected(cap.ready);const result=await closing;
  need(result.closed&&result.browserObserved&&result.browserJoined&&!f.events.includes('page')&&f.state.frames.length===0);
});

test('STOP during browser ready closes retained browser; no bridge authentication',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({readyWait:wait}),cap=f.open();await f.reached.browser.promise;await tick();
  const closing=cap.awaitClosed();wait.resolve();await rejected(cap.ready);await closing;
  need(f.events.includes('close')&&f.state.frames.length===0&&!f.events.includes('page'));
});

test('STOP during authentic bridge ACK forbids registration and page effects',{timeout:3000},async()=>{
  const f=fixture({reply:async(frame,state)=>{if(!frame.op)state.alive=false;}}),cap=f.open();
  await rejected(cap.ready);await cap.awaitClosed();need(f.state.frames.length===1&&!f.events.includes('page')&&f.capture.secretSummary().values===0);
});

test('STOP during runner goto detaches listeners and admits no fill/click/later bridge actions',{timeout:3000},async()=>{
  const f=fixture({goto:async state=>{state.alive=false;}}),cap=f.open();await rejected(cap.ready);await cap.awaitClosed();
  need(!f.events.includes('fill')&&!f.events.includes('click')&&f.state.frames.length===3);
  need(f.pageEvents.listenerCount('request')+f.pageEvents.listenerCount('response')===0);
});

test('browser summary booleans cannot replace its pending actual close barrier',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({closeWait:wait}),cap=f.open();await cap.ready;
  f.browser.summary=()=>({code:'OK',closeSettled:true,environmentRestored:true}); // original callable was already retained
  const closing=cap.awaitClosed();await pending(closing);need(!cap.summary().closed&&!f.events.includes('artifacts'));
  wait.resolve();await closing;need(cap.summary().closed&&cap.summary().browserJoined);
});

test('bounded close timeout is sticky, awaitClosed keeps actual original lifetime until late completion',{timeout:3000},async t=>{
  const set=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===15000?10:ms,...args));
  const wait=deferred(),f=fixture({closeWait:wait}),cap=f.open();await cap.ready;const first=await cap.close();
  need(!first.closed&&first.code==='PRIVACY_PUBLIC_OWNER_CLOSE_TIMEOUT'&&!first.artifactsObserved);safe(first);
  const closing=cap.awaitClosed();await pending(closing);wait.resolve();const late=await closing;
  need(late.closed&&late.code==='PRIVACY_PUBLIC_OWNER_CLOSE_TIMEOUT'&&!late.passed);
});

test('rejected or unreturned creators preserve UNKNOWN instead of manufacturing closed',{timeout:3000},async()=>{
  for(const config of [{filesError:true},{browserError:true}]){const f=fixture(config),cap=f.open();await rejected(cap.ready);
    await pending(cap.awaitClosed());need(!cap.summary().closed&&!cap.summary().passed);safe(cap.summary());}
});

test('rejected physical close/barrier never yields CLOSED or artifact observation',{timeout:3000},async()=>{
  for(const config of [{closeError:true},{barrierError:true}]){const f=fixture(config),cap=f.open();await cap.ready;
    await pending(cap.awaitClosed());need(!cap.summary().closed&&!cap.summary().browserJoined&&!f.events.includes('artifacts'));safe(cap.summary());}
});

test('restoration uncertainty retains the barrier and denies closed despite a finished creator',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({closeWait:wait}),cap=f.open();await cap.ready;f.state.restored=false;wait.resolve();
  await f.reached.closed.promise;await pending(cap.awaitClosed());need(!cap.summary().closed&&!cap.summary().passed);safe(cap.summary());
});

test('missing source cannot fabricate artifact safety or global PASS',{timeout:3000},async()=>{
  const f=fixture({noSource:true}),cap=f.open();await cap.ready;const result=await cap.awaitClosed();
  need(result.closed&&!result.captureSourceComplete&&!result.artifactSafe&&result.code==='PRIVACY_PUBLIC_OWNER_SOURCE');safe(result);
});

test('artifact found or exception remains partial and safe-projected after real browser barrier',{timeout:3000},async()=>{
  for(const config of [{artifactFound:true},{artifactError:true}]){const f=fixture(config),cap=f.open();await cap.ready;const result=await cap.awaitClosed();
    need(result.closed&&result.browserJoined&&!result.artifactSafe&&!result.passed&&result.code!=='OK');safe(result);}
});

test('artifact observation timeout cannot release pending enumeration/Dir lifetime',{timeout:3000},async()=>{
  const wait=deferred(),f=fixture({artifactTimeout:true,enumerationWait:wait}),cap=f.open();await cap.ready;
  await f.reached.enumerate.promise;const closing=cap.awaitClosed();await new Promise(resolve=>setTimeout(resolve,25));
  await pending(closing);need(!cap.summary().closed&&f.state.openDirs===1&&f.state.enumerations===1);
  wait.resolve();const result=await closing;need(result.closed&&f.state.openDirs===0&&f.state.enumerations===1&&!result.artifactSafe&&!result.passed);
});

test('uncertain directory handles never become closed by an artifact summary',{timeout:3000},async()=>{
  const f=fixture(),cap=f.open();f.state.uncertainDirs=1;await cap.ready;await pending(cap.awaitClosed());
  need(!cap.summary().closed&&!cap.summary().passed);safe(cap.summary());
});

test('observed STOP remains monotonic when an adapter flips its external gate back to true',{timeout:3000},async()=>{
  const f=fixture(),prepare=f.adapters.prepareFiles;
  f.adapters.prepareFiles=async(actorDir,active)=>{const files=await prepare(actorDir,active);
    f.stop();need(active()===false);f.state.alive=true;need(active()===false,'STOP_IS_STICKY');return files;};
  const cap=f.open();await rejected(cap.ready,'PRIVACY_PUBLIC_OWNER_STOPPED');const result=await cap.awaitClosed();
  need(result.closed&&!result.browserObserved&&f.state.frames.length===0);safe(result);
});

test('STOP in collector lookup is before the browser creator slot, not a fabricated UNKNOWN creator',{timeout:3000},async()=>{
  const f=fixture();f.options.originals.browserCapture=()=>{f.stop();return {};};const cap=f.open();
  await rejected(cap.ready,'PRIVACY_PUBLIC_OWNER_STOPPED');const result=await cap.awaitClosed();
  need(result.closed&&!result.browserCreating&&!result.browserObserved&&!f.events.includes('browser'));
});

test('malformed creator returns preserve uncertainty and cannot produce false closed',{timeout:3000},async()=>{
  for(const stage of ['files','browser']){const f=fixture();
    if(stage==='files')f.adapters.prepareFiles=async()=>undefined;else f.adapters.openBrowser=()=>undefined;
    const cap=f.open();await rejected(cap.ready);await pending(cap.awaitClosed());need(!cap.summary().closed);safe(cap.summary());}
});

test('original synchronous browser capability methods are retained before its ready microtask',{timeout:3000},async()=>{
  const f=fixture(),create=f.adapters.openBrowser;let replacementCalls=0;
  f.adapters.openBrowser=cfg=>{const browser=create(cfg);queueMicrotask(()=>{
      for(const key of ['close','awaitClosed','capture','page','drain','checkArtifacts','summary'])browser[key]=()=>{replacementCalls++;throw new Error(account.password);};
    });return browser;};
  // The fake barrier itself uses browser.close(), so pin that internal edge just as a real owner does.
  const close=f.browser.close;f.browser.awaitClosed=()=>{close();return close();};
  const cap=f.open();await cap.ready;const result=await cap.awaitClosed();
  need(result.code==='OK'&&result.closed&&result.artifactSafe&&replacementCalls===0,'ORIGINAL_CALLABLES_NOT_REPLACED');safe(result);
});

test('actor namespace must be canonical and belong to admitted private application run before any creator/probe/wire IO',{timeout:3000},async()=>{
  const foreignRun='20261024180000000-66666666-6666-4666-8666-666666666666';
  for(const actorDir of [path.join(root,'reports','privacy-browser',foreignRun,'actor-55555555-5555-4555-8555-555555555555'),
    path.join(root,'reports','privacy-browser','actor-55555555-5555-4555-8555-555555555555'),
    path.join(root,'reports','privacy-browser',binding().run,'55555555-5555-4555-8555-555555555555'),
    path.join(root,'reports','privacy-browser',binding().run,'actor-55555555-5555-4555-8555-555555555555')+path.sep,
    'actor-55555555-5555-4555-8555-555555555555']){
    const f=fixture();f.options.actorDir=actorDir;const cap=f.open();await rejected(cap.ready,'PRIVACY_PUBLIC_OWNER_ADMISSION');
    const result=await cap.awaitClosed();need(result.closed&&!result.browserObserved,'NO_CREATED_PREFIX');
    need(!['probe','files','browser','wire','output','send'].some(event=>f.events.includes(event))&&f.state.frames.length===0,'ZERO_EFFECTS_FROM_FOREIGN_NAMESPACE');
    safe(result);
  }
  const positive=fixture(),cap=positive.open();await cap.ready;const result=await cap.awaitClosed();
  need(result.sequenceObserved&&result.code==='OK'&&result.closed,'SAME_RUN_FAKE_PATH_ADMITTED_NOT_FS_PROOF');
});

test('application admission/check and browser ready errors project fixed codes without downstream UI',{timeout:3000},async()=>{
  for(const config of [{admissionError:true},{checkFalse:true},{readyError:true}]){
    const f=fixture(config),cap=f.open();await rejected(cap.ready);const result=await cap.awaitClosed();safe(result);
    need(result.closed&&!result.sequenceObserved&&!result.passed&&f.state.frames.length===0&&!f.events.includes('page'));
    if(!config.readyError)need(!f.events.includes('files')&&!f.events.includes('browser'));
  }
});

test('retained browser closers survive a later method admission error without false closed',{timeout:3000},async()=>{
  const f=fixture();f.browser.page=null;const cap=f.open();await rejected(cap.ready);await pending(cap.awaitClosed());
  need(f.events.includes('close')&&f.events.includes('barrier')&&!cap.summary().closed&&!cap.summary().passed);safe(cap.summary());
});

test('authenticated fixture API must match the genuine admitted application API before page or registrations',{timeout:3000},async()=>{
  const f=fixture({authApiOrigin:'http://127.0.0.1:14569'}),cap=f.open();
  await rejected(cap.ready,'PRIVACY_PUBLIC_OWNER_ADMISSION');const result=await cap.awaitClosed();
  need(result.closed&&!result.sequenceObserved&&!f.events.includes('page')&&f.state.frames.length===1);
  need(f.capture.secretSummary().values===0&&!result.passed&&result.c3==='INCOMPLETE');safe(result);
});

test('prepared owner retains original binding/wire/session before creators and authenticates only once',{timeout:3000},async()=>{
  const f=fixture(),session=await openPrivacyPublicAuthMailSession({wire:f.options.channel.wire(),binding:f.options.binding,origin,active:f.options.stopGate});
  const cap=__openPreparedPrivacyBrowserPublicOwner({...f.options,session},f.adapters);await cap.ready;const result=await cap.awaitClosed();
  need(result.code==='OK'&&result.sequenceObserved&&result.closed&&result.registrations===3&&!result.passed);
  need(f.state.frames.filter(frame=>!frame.op).length===1&&!f.capture.secretSummary().sealed);safe(result);
});

test('prepared proof clone/foreign binding and replay deny new browser/files creation',{timeout:3000},async()=>{
  for(const change of ['clone','binding','replay']){const f=fixture(),session=await openPrivacyPublicAuthMailSession({wire:f.options.channel.wire(),binding:f.options.binding,origin,active:f.options.stopGate});
    if(change==='replay'){const first=__openPreparedPrivacyBrowserPublicOwner({...f.options,session},f.adapters);await first.ready;await first.awaitClosed();}
    const before=f.events.filter(event=>['files','browser'].includes(event)).length;
    const cap=__openPreparedPrivacyBrowserPublicOwner({...f.options,session:change==='clone'?{...session}:session,
      binding:change==='binding'?{...f.options.binding}:f.options.binding},f.adapters);
    await rejected(cap.ready);await cap.awaitClosed();need(f.events.filter(event=>['files','browser'].includes(event)).length===before);
    need(f.state.frames.filter(frame=>!frame.op).length===1);
  }
});

test('PUBLIC owner checks SAME genuine capture and originals only after physical source artifacts and wrapper EOF without seal',{timeout:3000},async()=>{
  const f=fixture({genuineOriginals:true});f.options.originals.writeWrapper('stdout','ordinary-wrapper');
  const cap=f.open();await cap.ready;await cap.awaitClosed();
  f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');
  need(cap.checkPublicOriginals()===true&&cap.checkPublicOriginals()===true,'GENUINE_PARTIAL_ORIGINALS_NOT_VERIFIED');
  need(f.capture.inspectPublicCapture().state==='NOMATCH'&&f.capture.matchOriginal('ordinary')==='INCOMPLETE'
    &&!f.capture.secretSummary().sealed&&!f.capture.secretSummary().complete&&cap.summary().c3==='INCOMPLETE'&&!cap.summary().passed,'PUBLIC_SEALED_OR_PROMOTED');
});
test('PUBLIC owner rejects retrospective wrapper and captured sink leaks even when nominal sequence and closures completed',{timeout:3000},async()=>{
  for(const sink of ['wrapper','capture']){const f=fixture({genuineOriginals:true});
    if(sink==='wrapper')f.options.originals.writeWrapper('stderr',account.password);
    else f.context.emit('requestfailed',{failure:()=>({errorText:account.email}),url:()=>origin+'/ordinary'});
    const cap=f.open();await cap.ready;await cap.awaitClosed();f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');
    need(cap.checkPublicOriginals()===false&&cap.summary().code==='PRIVACY_PUBLIC_OWNER_SOURCE'&&!cap.checkPublicOriginals(),'RETROSPECTIVE_PUBLIC_LEAK_ACCEPTED');
    need(!f.capture.secretSummary().sealed&&!cap.summary().passed);safe(cap.summary());}
});
test('PUBLIC owner rejects premature checks, capture clones/overrides and missing genuine originals checker',{timeout:3000},async()=>{
  const early=fixture({genuineOriginals:true}),cap=early.open();need(cap.checkPublicOriginals()===false);await rejected(cap.ready);await cap.awaitClosed();
  for(const mode of ['OVERRIDE','MISSING','EXTRA_KIND']){const f=fixture({genuineOriginals:mode!=='MISSING'}),owner=f.open();await owner.ready;await owner.awaitClosed();
    if(mode==='OVERRIDE')Object.defineProperty(f.capture,'inspectPublicCapture',{value:()=>({state:'NOMATCH'})});
    if(mode==='EXTRA_KIND')f.capture.registerSecret('body','not-a-public-kind');
    if(mode!=='MISSING'){f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');}
    need(owner.checkPublicOriginals()===false&&owner.summary().code==='PRIVACY_PUBLIC_OWNER_SOURCE','PUBLIC_CHECKER_OVERRIDE_OR_MISSING_SOURCE');}
});

test('prepared invalid owner uses one session one genuine capture and four ordered assigned registrations',{timeout:3000},async()=>{
  need(typeof openPreparedPrivacyBrowserPublicOwnerWithInvalid==='function','SOURCE_FIXED_EXPORT_PRESENT');
  const {f,cap}=await preparedInvalid({genuineOriginals:true});need(JSON.stringify(cap)==='{}'&&Object.isFrozen(cap));
  await cap.ready;const preliminary=await cap.awaitClosed();need(preliminary.code==='OK'&&preliminary.closed&&!preliminary.sequenceObserved,'JOINS_ARE_PRELIMINARY');
  f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');
  need(!cap.summary().sequenceObserved&&cap.checkPublicOriginals()===true,'ORIGINAL_CHECK_REQUIRED');const result=cap.summary();
  need(result.code==='OK'&&result.closed&&result.browserJoined&&result.filesJoined&&result.sequenceObserved
    &&result.captureSourceComplete&&result.artifactSafe,'COMPLETE_OWNED_NEGATIVE_SEQUENCE');
  need(result.registrations===4&&result.counts.assertions===4&&result.counts.browser>=5&&result.counts.responses>=5
    &&result.c3==='INCOMPLETE'&&!result.passed&&!result.controlPassed);safe(result);
  const registrations=f.state.frames.filter(frame=>frame.op==='register-known'),actions=f.state.frames.filter(frame=>frame.op==='public-auth-mail');
  need(f.state.frames.filter(frame=>!frame.op).length===1&&registrations.length===4&&actions.length===5,'ONE_AUTH_NINE_DISPATCH');
  need(registrations.every((frame,index)=>frame.seq===index+1)
    &&registrations.map(frame=>frame.kind).join()==='EMAIL,PASSWORD,VERIFICATION,VERIFICATION');
  need(registrations[2].value===token&&registrations[3].value===invalidToken&&registrations[2].phase==='TOKENS'&&registrations[3].phase==='TOKENS');
  need(actions.every((frame,index)=>frame.seq===index+1)&&actions.map(frame=>frame.action).join()==='pending,mail,invalid-unchanged,confirmed,idempotent');
  need(f.events.indexOf('invalid-checkpoint')>f.events.indexOf('goto-invalid')&&f.events.indexOf('invalid-checkpoint')<f.events.indexOf('goto-valid'));
  need(f.events.filter(event=>event==='goto-valid').length===2&&f.state.enumerations===1);
  const secrets=f.capture.secretSummary();need(secrets.values===4&&secrets.counts.verification===2&&!secrets.sealed&&!secrets.complete
    &&secrets.counts.body===0&&secrets.counts.access===0&&secrets.counts.refresh===0,'THREE_KINDS_FOUR_VALUES_NOT_C3');
  need(f.pageEvents.listenerCount('request')+f.pageEvents.listenerCount('response')===0,'BORROWED_LISTENERS_DETACHED');
});
test('prepared invalid owner waits for real joins and artifacts before exposing sequenceObserved',{timeout:3000},async()=>{
  const wait=deferred(),{f,cap}=await preparedInvalid({closeWait:wait,genuineOriginals:true});await cap.ready;
  need(!cap.summary().sequenceObserved&&!cap.summary().closed,'RUNNER_ONLY_IS_NOT_OWNER_SEQUENCE');
  const closing=cap.awaitClosed();await pending(closing);need(!f.events.includes('artifacts'));
  wait.resolve();const result=await closing;need(!result.sequenceObserved&&result.closed&&result.browserJoined&&result.filesJoined&&result.artifactSafe);
  f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');need(cap.checkPublicOriginals()===true&&cap.summary().sequenceObserved);
});
test('prepared invalid owner checks originals after joins using existing PUBLIC three-kind checker with verification2',{timeout:3000},async()=>{
  const {f,cap}=await preparedInvalid({genuineOriginals:true});f.options.originals.writeWrapper('stdout','ordinary-negative-owner-wrapper');
  await cap.ready;await cap.awaitClosed();
  for(let read=0;read<3;read++)need(!cap.summary().sequenceObserved&&cap.summary().code==='OK'&&f.options.originals.healthy(),'SUMMARY_DOES_NOT_CHECK_INCOMPLETE_ORIGINALS');
  f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');need(!cap.summary().sequenceObserved,'EOF_ALONE_IS_NOT_CHECK_SUCCESS');
  need(cap.checkPublicOriginals()===true&&f.capture.inspectPublicCapture().state==='NOMATCH','EXISTING_CHECKER_ACCEPTS_TWO_VERIFICATIONS');
  need(cap.summary().sequenceObserved&&cap.summary().registrations===4&&cap.summary().c3==='INCOMPLETE'&&!cap.summary().passed);
  need(!f.capture.secretSummary().sealed&&f.capture.matchOriginal('ordinary')==='INCOMPLETE');safe(cap.summary());
});
test('prepared invalid owner rejects positive peer and positive owner rejects extended mail without profile fallback',{timeout:3000},async()=>{
  const positivePeer=fixture(),session=await prepareSession(positivePeer);
  const negative=__openPreparedPrivacyBrowserPublicOwnerWithInvalid({...positivePeer.options,session},positivePeer.adapters);
  await rejected(negative.ready,'AUTH_MAIL_INVALID');const partial=await negative.awaitClosed(); // Runner normalizes the broker rejection; no profile fallback.
  need(!partial.sequenceObserved&&!positivePeer.events.includes('goto-valid')&&positivePeer.state.frames.filter(frame=>!frame.op).length===1);
  const negativePeer=fixture({negativePeer:true}),other=await prepareSession(negativePeer);
  const positive=__openPreparedPrivacyBrowserPublicOwner({...negativePeer.options,session:other},negativePeer.adapters);
  await rejected(positive.ready,'AUTH_MAIL_INVALID');await positive.awaitClosed();
  need(!positive.summary().sequenceObserved&&negativePeer.state.frames.filter(frame=>!frame.op).length===1);
});
test('prepared invalid proof clones foreign binding and foreign wire are denied before creators or second auth',{timeout:3000},async()=>{
  for(const change of ['clone','binding','wire','json']){
    const f=fixture({negativePeer:true}),session=await prepareSession(f);
    const options={...f.options,session:change==='clone'?{...session}:change==='json'?JSON.parse(JSON.stringify(session)):session,
      binding:change==='binding'?{...f.options.binding}:f.options.binding};
    if(change==='wire'){const original=f.options.channel.wire;options.channel={...f.options.channel,wire:()=>({...original()})};}
    const cap=__openPreparedPrivacyBrowserPublicOwnerWithInvalid(options,f.adapters);await rejected(cap.ready);await cap.awaitClosed();
    need(!f.events.includes('files')&&!f.events.includes('browser')&&f.state.frames.filter(frame=>!frame.op).length===1,'NO_CREATORS_FROM_FORGED_CLAIM');
    need(f.capture.secretSummary().values===0&&!cap.summary().sequenceObserved);safe(cap.summary());
  }
});
test('prepared sessions cannot be replayed across positive and invalid claims in either direction',{timeout:3000},async()=>{
  for(const firstInvalid of [false,true]){
    const f=fixture({negativePeer:firstInvalid}),session=await prepareSession(f);
    const first=(firstInvalid?__openPreparedPrivacyBrowserPublicOwnerWithInvalid:__openPreparedPrivacyBrowserPublicOwner)({...f.options,session},f.adapters);
    await first.ready;await first.awaitClosed();const creations=f.events.filter(event=>event==='files'||event==='browser').length;
    const second=(firstInvalid?__openPreparedPrivacyBrowserPublicOwner:__openPreparedPrivacyBrowserPublicOwnerWithInvalid)({...f.options,session},f.adapters);
    await rejected(second.ready,'PRIVACY_PUBLIC_BRIDGE_REJECTED');await second.awaitClosed();
    need(f.events.filter(event=>event==='files'||event==='browser').length===creations&&f.state.frames.filter(frame=>!frame.op).length===1,'CLAIM_IS_SINGLE_CONSUMER');
  }
});
test('prepared invalid API mismatch actor namespace and options selectors cannot admit creators',{timeout:3000},async()=>{
  for(const mode of ['api','actor','option']){
    const f=fixture({negativePeer:true,authApiOrigin:mode==='api'?'http://127.0.0.1:14569':undefined}),session=await prepareSession(f);
    const options={...f.options,session};
    if(mode==='actor')options.actorDir=path.join(root,'reports','privacy-browser','foreign','actor-55555555-5555-4555-8555-555555555555');
    if(mode==='option')options.withInvalid=false;
    const cap=__openPreparedPrivacyBrowserPublicOwnerWithInvalid(options,f.adapters);await rejected(cap.ready);const result=await cap.awaitClosed();
    need(result.closed&&!result.sequenceObserved&&!f.events.includes('files')&&!f.events.includes('browser'));
    need(f.state.frames.filter(frame=>!frame.op).length===1);safe(result);
  }
});
test('prepared invalid owner preserves fixed negative response UI and invariance failures without valid navigation',{timeout:3000},async()=>{
  for(const config of [{invalidCode:'wrong'},{invalidStatus:200},{missingErrorDom:true},{successVisible:true},{checkpointFalse:true},{invalidMutates:true}]){
    const {f,cap}=await preparedInvalid(config);await rejected(cap.ready);const result=await cap.awaitClosed();
    need(!result.sequenceObserved&&!result.passed&&!f.events.includes('goto-valid')&&f.state.frames.filter(frame=>!frame.op).length===1);
    if(config.invalidCode)need(result.code==='AUTH_MAIL_NEGATIVE_RESPONSE','CLOSED_NEGATIVE_ERROR_CODE_PRESERVED');safe(result);
  }
});
test('STOP during prepared invalid registration reply or negative goto cannot progress to checkpoint or valid UI',{timeout:3000},async()=>{
  const registration=await preparedInvalid({reply:async(frame,state)=>{if(frame.op==='register-known'&&frame.value===invalidToken)state.alive=false;}});
  await rejected(registration.cap.ready);await registration.cap.awaitClosed();
  need(!registration.f.events.includes('goto-invalid')&&!registration.f.events.includes('goto-valid')&&!registration.cap.summary().sequenceObserved);
  const navigation=await preparedInvalid({goto:async(state,url)=>{if(new URL(url).searchParams.get('token')===invalidToken)state.alive=false;}});
  await rejected(navigation.cap.ready);await navigation.cap.awaitClosed();
  need(!navigation.f.events.includes('invalid-checkpoint')&&!navigation.f.events.includes('goto-valid')&&!navigation.cap.summary().sequenceObserved);
});
test('STOP during prepared invalid checkpoint is sticky before the valid navigation',{timeout:3000},async()=>{
  const wait=deferred(),{f,cap}=await preparedInvalid({checkpointWait:wait});
  await f.reached['invalid-checkpoint'].promise;f.stop();wait.resolve();await rejected(cap.ready);const result=await cap.awaitClosed();
  f.state.alive=true;need(!result.sequenceObserved&&!cap.summary().sequenceObserved&&!f.events.includes('goto-valid')&&result.code!=='OK');safe(result);
});
test('prepared invalid claim precedes late creators and keeps actual STOP closure barriers',{timeout:3000},async()=>{
  for(const stage of ['files','browser']){
    const wait=deferred(),f=fixture({negativePeer:true,...(stage==='files'?{filesWait:wait}:{browserWait:wait})}),session=await prepareSession(f);
    const cap=__openPreparedPrivacyBrowserPublicOwnerWithInvalid({...f.options,session},f.adapters);await f.reached[stage].promise;
    need(session.status().state==='CONSUMED','CLAIM_BEFORE_CREATOR');const closing=cap.awaitClosed();await pending(closing);
    need(!cap.summary().closed&&!cap.summary().sequenceObserved);
    wait.resolve();await rejected(cap.ready);const result=await closing;
    need(result.closed&&!result.sequenceObserved&&f.state.frames.filter(frame=>!frame.op).length===1&&!f.events.includes('page'));
    if(stage==='files')need(!f.events.includes('browser'));else need(result.browserJoined);safe(result);
  }
});
test('prepared invalid unreturned creators and failed browser joins remain UNKNOWN without sequence acceptance',{timeout:3000},async()=>{
  for(const config of [{filesError:true},{browserError:true}]){
    const {cap}=await preparedInvalid(config);await rejected(cap.ready);await pending(cap.awaitClosed());
    need(!cap.summary().closed&&!cap.summary().sequenceObserved&&!cap.summary().passed);safe(cap.summary());
  }
  for(const config of [{closeError:true},{barrierError:true}]){
    const {cap}=await preparedInvalid(config);await cap.ready;await pending(cap.awaitClosed());
    need(!cap.summary().closed&&!cap.summary().sequenceObserved&&!cap.summary().browserJoined);safe(cap.summary());
  }
});
test('prepared invalid source artifact and delayed enumeration gates cannot be replaced by completed runner state',{timeout:3000},async()=>{
  for(const config of [{noSource:true},{artifactFound:true},{artifactError:true}]){
    const {cap}=await preparedInvalid(config);await cap.ready;const result=await cap.awaitClosed();
    need(result.closed&&!result.sequenceObserved&&!result.passed&&result.code!=='OK');safe(result);
  }
  const wait=deferred(),{f,cap}=await preparedInvalid({enumerationWait:wait,genuineOriginals:true});await cap.ready;await f.reached.enumerate.promise;
  const closing=cap.awaitClosed();await pending(closing);need(!cap.summary().closed&&!cap.summary().sequenceObserved);
  wait.resolve();const result=await closing;need(!result.sequenceObserved&&result.filesJoined&&f.state.enumerations===1);safe(result);
  f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');need(cap.checkPublicOriginals()===true&&cap.summary().sequenceObserved);
});
test('prepared invalid retrospective wrapper leak revokes the observed sequence after original joins without sealing',{timeout:3000},async()=>{
  const {f,cap}=await preparedInvalid({genuineOriginals:true});f.options.originals.writeWrapper('stderr',invalidToken);
  await cap.ready;await cap.awaitClosed();need(!cap.summary().sequenceObserved&&cap.summary().code==='OK','LEAK_NEVER_OPTIMISTICALLY_OBSERVED');
  f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');
  need(cap.checkPublicOriginals()===false&&!cap.summary().sequenceObserved&&cap.summary().code==='PRIVACY_PUBLIC_OWNER_SOURCE');
  need(!f.capture.secretSummary().sealed&&!cap.summary().passed);safe(cap.summary());
});
test('prepared invalid joins with a fake collector missing its checker never certify sequenceObserved',{timeout:3000},async()=>{
  const {cap}=await preparedInvalid();await cap.ready;const preliminary=await cap.awaitClosed();
  need(preliminary.code==='OK'&&preliminary.closed&&preliminary.browserJoined&&preliminary.filesJoined
    &&preliminary.captureSourceComplete&&preliminary.artifactSafe,'PRELIMINARY_JOINS_COMPLETED');
  need(!cap.summary().sequenceObserved,'SUMMARY_IS_NOT_ORIGINALS_VERIFICATION');
  need(cap.checkPublicOriginals()===false&&!cap.summary().sequenceObserved&&cap.summary().code==='PRIVACY_PUBLIC_OWNER_SOURCE');
});
test('prepared invalid summary never invokes fake throwing false or unknown checker and none can authorize observation',{timeout:3000},async()=>{
  for(const mode of ['throw','false','unknown']){
    const f=fixture({negativePeer:true});let calls=0;
    f.options.originals.checkPublicRegistry=()=>{calls++;if(mode==='throw')throw new Error(account.password);
      return mode==='unknown'?Promise.resolve(true):false;}; // Explicit FAKE failures, never proof of originals.
    const session=await prepareSession(f),cap=__openPreparedPrivacyBrowserPublicOwnerWithInvalid({...f.options,session},f.adapters);
    await cap.ready;await cap.awaitClosed();
    for(let read=0;read<3;read++)need(!cap.summary().sequenceObserved&&cap.summary().code==='OK');
    need(calls===0,'SUMMARY_IS_NOT_A_CHECKER_CALL');
    need(cap.checkPublicOriginals()===false&&calls===1&&!cap.summary().sequenceObserved&&cap.summary().code==='PRIVACY_PUBLIC_OWNER_SOURCE');
    need(cap.checkPublicOriginals()===false&&calls===1&&!cap.summary().sequenceObserved,'FAILED_VERIFICATION_IS_STICKY');safe(cap.summary());
  }
});
test('prepared invalid original EOF incomplete verification fails sticky without later nominal restoration',{timeout:3000},async()=>{
  const {f,cap}=await preparedInvalid({genuineOriginals:true});await cap.ready;await cap.awaitClosed();
  f.options.originals.endWrapper('stdout');need(!cap.summary().sequenceObserved&&cap.summary().code==='OK');
  need(cap.checkPublicOriginals()===false&&!cap.summary().sequenceObserved&&cap.summary().code==='PRIVACY_PUBLIC_OWNER_SOURCE');
  try{f.options.originals.endWrapper('stderr');}catch{/* The genuine source may already be invalidated; no raw projection. */}
  need(cap.checkPublicOriginals()===false&&!cap.summary().sequenceObserved&&!cap.summary().passed);safe(cap.summary());
});
test('prepared invalid repeated original verification never reuses clean after capture drift or rejected late wrapper output',{timeout:3000},async()=>{
  for(const mode of ['capture-drift','late-wrapper']){
    const {f,cap}=await preparedInvalid({genuineOriginals:true});await cap.ready;await cap.awaitClosed();
    f.options.originals.endWrapper('stdout');f.options.originals.endWrapper('stderr');
    need(cap.checkPublicOriginals()===true&&cap.summary().sequenceObserved,'FIRST_GENUINE_CHECK_CONFORMS');
    if(mode==='capture-drift')f.capture.registerSecret('body','not-a-public-kind');
    else{let rejectedWrite=false;try{f.options.originals.writeWrapper('stderr',invalidToken);}catch{rejectedWrite=true;}
      need(rejectedWrite,'NO_OUTPUT_AFTER_ORIGINAL_EOF');}
    need(cap.checkPublicOriginals()===false&&!cap.summary().sequenceObserved&&cap.summary().code==='PRIVACY_PUBLIC_OWNER_SOURCE','NO_CACHED_CLEAN');
    need(cap.checkPublicOriginals()===false&&!cap.summary().sequenceObserved&&!f.capture.secretSummary().sealed);safe(cap.summary());
  }
});
