import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { root } from './qa-runtime.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { __privacyPublicApplicationReference } from './qa-privacy-browser-e2b-worker.mjs';
import { openPrivacyBrowserPublicOwner, __openPrivacyBrowserPublicOwner, __openPreparedPrivacyBrowserPublicOwner } from './qa-privacy-browser-public-owner.mjs';
import { openPrivacyPublicAuthMailSession } from './qa-privacy-browser-auth-mail-broker.mjs';
import { createPrivacyBrowserOriginals } from './qa-privacy-browser-child.mjs';

// Explicit FAKE application admission, files, browser/page and authenticated peer. The real bridge,
// UI runner and RAM capture run unchanged. No genuine application/Chromium/SQL/SMTP proof is claimed.
const origin='http://127.0.0.1:14567', apiOrigin='http://127.0.0.1:14568';
const account=Object.freeze({username:'OwnerFixture',email:'owner@example.invalid',name:'Prueba',lastname:'Owner',password:'Owner-password!'});
const token='v'.repeat(43), need=(value,label='PUBLIC_OWNER_CONTROL')=>assert.ok(value,label);
const binding=()=>({run:'20261024180000000-11111111-1111-4111-8111-111111111111',resource:'22222222-2222-4222-8222-222222222222',
  operation:'33333333-3333-4333-8333-333333333333',session:'44444444-4444-4444-8444-444444444444',nonce:'n'.repeat(43)});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function pending(work){let settled=false;void work.then(()=>{settled=true;},()=>{settled=true;});await tick();need(!settled,'REAL_BARRIER_STILL_PENDING');}
async function rejected(work,expected){let caught;try{await work;}catch(value){caught=value;}
  need(caught instanceof Error,'EXPECTED_FIXED_REJECTION');need(/^PRIVACY_PUBLIC_|^AUTH_MAIL_/.test(caught.message),'FIXED_ERROR');
  if(expected)need(caught.message===expected,'EXPECTED_ERROR_CODE');safe({message:caught.message,stack:caught.stack,cause:caught.cause});return caught;}
function safe(value){const text=JSON.stringify(value);for(const secret of [account.email,account.password,token,origin,apiOrigin])need(!text.includes(secret),'NO_RAW_DIAGNOSTIC');}
function fixture(config={}){
  const events=[],capture=new PrivacyBrowserCapture(),context=new EventEmitter(),pageEvents=new EventEmitter();
  const state={alive:true,last:null,frames:[],openDirs:0,uncertainDirs:0,closed:false,restored:true,browserCode:'OK',enumerations:0};
  const reached=Object.fromEntries(['files','browser','ready','wire','goto','artifacts','enumerate','closed'].map(key=>[key,deferred()]));
  const mark=name=>{events.push(name);reached[name]?.resolve();};
  context.pages=()=>[];context.close=async()=>{context.emit('close');};
  const attachment=config.noSource?null:capture.attach(context,config.artifactTimeout?10:1000);
  let enumeration,closeWork,route='';
  const files={summary:()=>({code:config.filesCode??'OK',openDirs:state.openDirs,uncertainDirs:state.uncertainDirs}),
    enumerate:()=>enumeration??=(async()=>{mark('enumerate');state.enumerations++;state.openDirs++;
      if(config.enumerationWait)await config.enumerationWait.promise;state.openDirs--;
      return {schema:1,scopes:[config.artifactFound?1:0,0],unexpectedFiles:0,links:0,identityChanges:0,complete:true};})()};
  const counts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(key=>[key,0]));
  const wire={async send(frame){mark('send');state.last=frame;state.frames.push(frame);},async next(){
    const frame=state.last;let ack;
    if(!frame.op)ack={schema:1,ok:true,caseId:'AUTH_MAIL',source:'PUBLIC',account,apiOrigin:config.authApiOrigin??apiOrigin};
    else if(frame.op==='register-known'){counts[frame.kind]++;ack={schema:1,ok:true,seq:frame.seq,kind:frame.kind,counts:{...counts}};}
    else{ack={schema:1,ok:true,seq:frame.seq,action:frame.action};if(frame.action==='mail')ack.mail={to:account.email,url:origin+'/verificar-email?token='+token};}
    if(config.reply)await config.reply(frame,state);return ack;
  },healthy:()=>true};
  const respond=(path,status,body={})=>{const request={url:()=>apiOrigin+path,method:()=> 'POST'};
    pageEvents.emit('request',request);pageEvents.emit('response',{url:request.url,request:()=>request,status:()=>status,json:async()=>body});};
  const page={on:(...args)=>pageEvents.on(...args),off:(...args)=>pageEvents.off(...args),
    async goto(url){mark('goto');if(config.goto)await config.goto(state);route=new URL(url).pathname;
      if(route==='/verificar-email')respond('/api/auth/verify-email',200);},
    locator:()=>({async fill(){mark('fill');}}),getByRole:role=>role==='heading'?{async waitFor(){mark('heading');}}:{async click(){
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
