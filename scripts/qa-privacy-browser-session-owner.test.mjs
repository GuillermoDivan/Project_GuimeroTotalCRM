import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { root,OriginalOutputCapture } from './qa-runtime.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { createPrivacyBrowserOriginals, installPrivacyBrowserNativeGuard } from './qa-privacy-browser-child.mjs';
import { openPrivacyUserSession } from './qa-privacy-browser-session-broker.mjs';
import { projectSessionOwnerDiagnostic } from './qa-privacy-session-contract.mjs';
import { openPreparedPrivacyBrowserSessionOwner, __openPreparedPrivacyBrowserSessionOwner } from './qa-privacy-browser-session-owner.mjs';

// Genuine SESSION core/broker/Remember/Capture/collector/guard algorithms. Application admission, files,
// SDK/Page/HTTP/Java/Clock/SQL/SMTP and CP are explicit FAKE adapters. No real browser, build or service.
const need=(ok,label='SESSION_OWNER_FIXTURE')=>assert.ok(ok,label),origin='http://127.0.0.1:14577',apiOrigin='http://127.0.0.1:14578';
const account=Object.freeze({email:'session-owner@example.invalid',password:'Session-owner-correct!'}),invalidPassword='Session-owner-negative!';
const verification='V'.repeat(48),a1='session-owner-access-original-one',r1='session-owner-refresh-original-one',a2='session-owner-access-original-two',r2='session-owner-refresh-original-two';
const negativeBody=JSON.stringify({email:account.email,password:invalidPassword}),loginBody=JSON.stringify(account);
const secrets=[account.email,account.password,invalidPassword,verification,a1,r1,a2,r2,negativeBody];
const rawError=()=>new Error(secrets.join(' ')),deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function pending(work){let done=false;void work.then(()=>{done=true;},()=>{done=true;});await tick();need(!done,'ORIGINAL_LIFETIME_STILL_PENDING');}
const binding=()=>({run:'20261030010000000-11111111-1111-4111-8111-111111111111',resource:'22222222-2222-4222-8222-222222222222',operation:'33333333-3333-4333-8333-333333333333',session:'44444444-4444-4444-8444-444444444444',nonce:'Q'.repeat(43)});
const safe=value=>need(secrets.every(s=>!JSON.stringify(value).includes(s)),'SAFE_FINITE_DIAGNOSTIC');
async function rejected(work,code){let caught;try{await work;}catch(e){caught=e;}need(caught instanceof Error&&/^(?:PRIVACY_SESSION_OWNER_|SESSION_)[A-Z_]+$/.test(caught.message)&&!caught.cause,'FINITE_OWNER_ERROR');
  if(code)need(caught.message===code,'EXACT_OWNER_CODE');safe({message:caught.message,cause:caught.cause});return caught;}
const fixtures=[];
afterEach(async()=>{for(const f of fixtures.splice(0)){await f.releaseFake();need(!f.capture||f.capture.captureSummary().pending===0,'TEST_CAPTURE_PENDING_ZERO');
  need(!f.guard||f.guard.summary().restored===true,'TEST_FAKE_GUARD_RESTORED');}});
function fixture(config={}){
  const events=[],http=new EventEmitter(),context=new EventEmitter(),baseOriginals=createPrivacyBrowserOriginals();let capture,attachment,guard,cp,nativeWork;
  const state={alive:true,healthy:true,dirs:0,uncertain:0,enumerations:0,closed:false,restored:true,checkCalls:0,last:null,frames:[],requests:[],responses:[],
    expired:false,completed:{companies:false,clients:false},route:'',email:'',password:'',login:0,searches:0,refresh:r1};
  const reached=Object.fromEntries(['probe','files','browser','ready','goto','drain','close','closed','enumerate','artifacts','ack'].map(k=>[k,deferred()]));
  const mark=async name=>{events.push(name);reached[name]?.resolve();if(config.touch)await config.touch(name,state);};
  context.pages=()=>[];context.close=async()=>context.emit('close');
  let originals=baseOriginals;
  if(config.mutableOriginals||config.checker||config.observeChecker||config.missingChecker){originals={...baseOriginals};
    if(config.missingChecker)delete originals.checkRegistry;
    else originals.checkRegistry=c=>{state.checkCalls++;need(c===capture,'SAME_ORIGINAL_REGISTRY');
      if(config.onCheck)config.onCheck(state);if(config.checker==='throw')throw rawError();if(config.checker==='promise')return Promise.resolve(true);if(config.checker==='false')return false;return baseOriginals.checkRegistry(c);};}
  const counters=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(k=>[k,0]));
  const wire={async send(frame){state.last=frame;state.frames.push(frame);await mark(frame.op==='register-known'?'register:'+frame.seq:frame.op==='session'?'action:'+frame.seq:'auth');},
    async next(timeout){need(timeout===5000);const f=state.last;let ack;
      if(!f.op)ack={schema:1,ok:true,caseId:'SESSION',source:'USER',account,invalidPassword,verification,apiOrigin:config.apiOrigin??apiOrigin};
      else if(f.op==='register-known'){counters[f.kind]++;ack={schema:1,ok:true,seq:f.seq,kind:f.kind,counts:{...counters}};
        if(config.badAck===f.seq)ack.seq++;if(config.ackWait&&f.seq===config.ackAt){await mark('ack');await config.ackWait.promise;}}
      else{need(f.op==='session'&&f.caseId==='SESSION'&&f.source==='USER');ack={schema:1,ok:true,seq:f.seq,action:f.action};
        if(f.seq===1)need(counters.BODY===1,'BODY_BEFORE_INPUTS_ACTION');if(f.seq===2){need(state.completed.companies&&state.completed.clients);state.expired=true;}
        if(f.seq===3)need(state.refresh===r2);if(f.seq===4)need(state.route==='/iniciar-sesion');}
      await mark('reply:'+(f.op==='register-known'?f.seq:f.op==='session'?f.action:'auth'));return ack;},healthy:()=>true};
  const denial=message=>({status:401,code:'AUTHENTICATION_FAILED',message,errors:{}});
  const emit=(name,verb,endpoint,status,body,auth=null,postData=null)=>{
    if(config.phase===name){if(Object.hasOwn(config,'status'))status=config.status;if(Object.hasOwn(config,'body'))body=config.body;if(Object.hasOwn(config,'postData'))postData=config.postData;}
    const request={url:()=>apiOrigin+endpoint,method:()=>verb,headers:()=>auth?{authorization:auth}:{},postData:()=>postData};state.requests.push(request);http.emit('request',request);
    const response={url:request.url,request:()=>request,status:()=>status,json:async()=>{await mark('json:'+name);if(config.jsonWait&&config.phase===name)await config.jsonWait.promise;return body;},
      finished:async()=>{await mark('finished:'+name);if(config.finishedWait&&config.phase===name)await config.finishedWait.promise;
        if(name==='companies'||name==='clients')state.completed[name]=true;return null;}};state.responses.push(response);http.emit('response',response);return response;
  };
  const click=async name=>{await mark('click:'+name);if(name==='Iniciar Sesión'){
    need(state.email===account.email&&state.route==='/iniciar-sesion');state.login++;
    if(state.login===1){need(state.password===invalidPassword);emit('negative','POST','/api/auth/login',401,denial('Autenticación inválida'),null,negativeBody);}
    else{need(state.password===account.password);const response=emit('login','POST','/api/auth/login',200,{access:a1,refresh:r1,role:'USER'},null,loginBody);
      if(response.status()===200){state.route='/dashboard/clientes';emit('companies','GET','/api/companies?page=0&size=1000',200,{content:[]},'Bearer '+a1);emit('clients','GET','/api/clients?page=0&size=10',200,{content:[]},'Bearer '+a1);}}
  }else{need(name==='Cerrar sesión'&&state.refresh===r2);emit('logout','POST','/api/auth/logout',204,{},null,JSON.stringify({refresh:r2}));state.route='/iniciar-sesion';}await mark('sdk-action');};
  const page={on:(n,fn)=>http.on(n,fn),off:async(n,fn)=>{http.off(n,fn);await mark('off:'+n);},
    async goto(value){need(value===origin+'/iniciar-sesion');state.route='/iniciar-sesion';await mark('goto');},async waitForURL(value){need(value===origin+state.route);await mark('url');},
    locator(selector){if(selector.startsWith('[formcontrolname='))return {async fill(value){need(capture.secretSummary().counts.body===1&&capture.secretSummary().counts.verification===1,'ASSIGNED_REGISTRY_BEFORE_UI');
      if(selector.includes('email'))state.email=value;else state.password=value;await mark('fill');}};
      return {async waitFor(){await mark('error:visible');},async textContent(){return 'Autenticación inválida';}};},
    getByRole(role,options){if(role==='heading'){need(options.name==='Clientes'&&options.exact);return {async waitFor(){await mark('heading');}};}
      need(role==='button'&&options===undefined);return {filter(value){const names=['Iniciar Sesión','Cerrar sesión'].filter(n=>value.hasText.test('\n '+n+' '));need(names.length===1);return {async click(opts){need(opts.timeout===15000);await click(names[0]);}};}};},
    getByPlaceholder(text,options){need(text==='Buscar por cliente o responsable...'&&options.exact);return {async fill(value){need(value==='SessionProbe'&&state.expired&&++state.searches===1);await mark('search');
      const endpoint='/api/clients/search?query=SessionProbe&page=0&size=10';emit('first','GET',endpoint,401,denial('Autenticación requerida'),'Bearer '+a1);
      const response=emit('refresh','POST','/api/auth/refresh',200,{access:a2,refresh:r2,role:'USER'},null,JSON.stringify({refresh:r1}));
      if(response.status()===200){state.refresh=r2;emit('retry','GET',endpoint,200,{content:[]},'Bearer '+(config.body?.access??a2));}await mark('sdk-search');}};}};
  let enumeration,closeWork;
  const files={summary:()=>({code:config.filesCode??'OK',openDirs:state.dirs,uncertainDirs:state.uncertain}),enumerate:()=>enumeration??=(async()=>{
    state.dirs++;state.enumerations++;await mark('enumerate');if(config.enumerationWait)await config.enumerationWait.promise;state.dirs--;
    if(config.enumerationError)throw rawError();return {schema:1,scopes:[config.artifactFound?1:0,0],unexpectedFiles:0,links:0,identityChanges:0,complete:true};})()};
  const finishNative=()=>nativeWork??=(async()=>{if(!cp)return;const ends=['stdout','stderr'].map(n=>new Promise(resolve=>cp[n].once('end',resolve)));
    cp.stdout.end();cp.stderr.end();await Promise.all(ends);cp.emit('exit',0);cp.emit('close',0);await guard.awaitSettlement();guard.restore();})();
  const browser={ready:Promise.resolve().then(async()=>{await mark('ready');if(config.readyWait)await config.readyWait.promise;if(config.readyError)throw rawError();}),
    capture:()=>config.fakeCapture??capture,page:()=>{if(config.pageError)throw new Error('SESSION_ROTATION');return page;},drain:async()=>{await mark('drain');if(attachment)await attachment.drain();},
    close(){closeWork??=(async()=>{await mark('close');if(config.closeWait)await config.closeWait.promise;if(config.closeError)throw rawError();
      if(attachment)await attachment.close();await finishNative();state.closed=true;await mark('closed');})();void closeWork.catch(()=>{});return closeWork;},
    awaitClosed(){return config.barrierError?Promise.reject(rawError()):originalBrowserClose();},
    async checkArtifacts(){await mark('artifacts');need(state.closed,'JOIN_BEFORE_ARTIFACT_ENUMERATION');if(config.artifactError)throw rawError();return capture.checkPrivacyArtifacts(files.enumerate);},
    summary:()=>({code:config.browserCode??'OK',closeSettled:state.closed,environmentRestored:state.restored,guard:guard?.summary()??{code:'OK',restored:true}})};
  const originalBrowserClose=browser.close.bind(browser);void browser.ready.catch(()=>{});
  const actorParent=path.join(root,'reports','privacy-browser',binding().run),application={borrowed:true,close(){throw rawError();}};
  const options={application,originals,binding:binding(),session:undefined,actorDir:path.join(actorParent,'actor-55555555-5555-4555-8555-555555555555'),
    browserConfig:{executable:'FAKE_EXECUTABLE',executableSha256:'a'.repeat(64),env:{}},stopGate:()=>state.alive,
    channel:{ready:Promise.resolve(),wire:()=>wire,close(){throw rawError();}}};
  const adapters={applicationReference(candidate,run,collector){need(candidate===application&&run===binding().run&&collector===originals,'FAKE_APP_BINDING_NOT_WEAKMAP_PROOF');events.push('admission');
    return {ready:Promise.resolve(),probe:async()=>{await mark('probe');if(config.probeWait)await config.probeWait.promise;},check:async()=>{await mark('app-check');return !config.checkFalse;},origins:()=>({origin,apiOrigin}),actorParent:()=>actorParent};},
    async prepareFiles(dir,active){need(dir===options.actorDir&&active());await mark('files');if(config.filesWait)await config.filesWait.promise;if(config.filesError)throw rawError();return files;},
    openBrowser(cfg){events.push('browser');reached.browser.resolve();need(cfg.files===files&&cfg.outputCapture===baseOriginals.browserCapture()&&cfg.origin===origin&&cfg.stopGate(),'BROWSER_BOUND_ORIGINAL_REFS');
      if(config.browserError)throw new Error('SESSION_ROTATION');const start=()=>{
        capture=new PrivacyBrowserCapture();if(!config.noSource)attachment=capture.attach(context,config.artifactTimeout?10:1000);
        if(attachment&&!config.empty)context.emit('console',{args:()=>[],text:()=>config.sinkLeak?negativeBody:'ordinary SESSION owner diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
        if(config.partialFive)for(const [k,v]of [['email',account.email],['password',account.password],['access',a1],['refresh',r1],['verification',verification]])capture.registerSecret(k,v);
        class Child extends EventEmitter{constructor(){super();this.stdout=new PassThrough();this.stderr=new PassThrough();}kill(){}}
        const fakeCp={ChildProcess:Child,spawn:()=>new Child(),...Object.fromEntries(['exec','execFile','fork','spawnSync','execSync','execFileSync'].map(k=>[k,()=>{}]))};
        guard=installPrivacyBrowserNativeGuard({childProcess:fakeCp,workerThreads:{Worker:class{}},runtimeProcess:{kill(){}},capture:cfg.outputCapture,executable:'FAKE_EXECUTABLE',syncExports(){}});
        cp=fakeCp.spawn('FAKE_EXECUTABLE',[],{stdio:'pipe'});cp.stdout.write('ordinary fake browser stdout');return browser;};
      return config.browserWait?config.browserWait.promise.then(start):start();}};
  const f={options,adapters,state,events,reached,http,browser,files,wire,baseOriginals,context,get capture(){return capture;},get guard(){return guard;},
    async releaseFake(){if(attachment)await attachment.close();if(cp)await finishNative();},
    async prepare(){options.session=await openPrivacyUserSession({wire,binding:options.binding,origin,active:options.stopGate});},
    open:()=>__openPreparedPrivacyBrowserSessionOwner(options,adapters),endWrapper(){baseOriginals.endWrapper('stdout');baseOriginals.endWrapper('stderr');}};
  fixtures.push(f);return f;
}
async function prepared(config={}){const f=fixture(config);await f.prepare();return {f,cap:f.open()};}
async function complete(config={}){const r=await prepared(config);await r.cap.ready;await r.cap.awaitClosed();return r;}

test('SESSION owner import safe two prepared factories no runtime activation or public five kind fallback',async()=>{
  const module=await import('./qa-privacy-browser-session-owner.mjs?inert');need(Object.keys(module).sort().join()==='__openPreparedPrivacyBrowserContactOwner,__openPreparedPrivacyBrowserSessionOwner,openPreparedPrivacyBrowserContactOwner,openPreparedPrivacyBrowserSessionOwner');
  const src=await readFile(new URL('./qa-privacy-browser-session-owner.mjs',import.meta.url),'utf8');need(!/process\.|spawn\(|createServer|checkPublicRegistry|matchPublicOriginal|new PrivacyBrowserCapture|new Map/.test(src));
});
test('SESSION owner late original capture genuine core nine registrations thirteen dispatches plus separate AUTH remains partial until fresh check',async()=>{
  const {f,cap}=await complete({observeChecker:true});const s=cap.summary();need(Object.isFrozen(cap)&&JSON.stringify(cap)==='{}'&&Object.isFrozen(s)&&s.closed&&s.browserJoined&&s.filesJoined&&s.artifactSafe&&s.captureSourceComplete&&!s.sequenceObserved&&!s.captureComplete&&!f.capture.secretSummary().sealed);
  need(f.events.indexOf('auth')<f.events.indexOf('files')&&f.events.indexOf('files')<f.events.indexOf('browser'),'AUTH_BUILD_CAPTURE_ORDER');
  need(f.state.frames.length===14&&f.state.frames.filter(x=>x.op==='register-known').length===9&&f.state.frames.filter(x=>x.op==='session').length===4&&s.counts.functional===6&&s.counts.assertions===4&&s.counts.auxiliary===null);
  need(f.state.frames[6].value===verification&&f.state.frames.find(x=>x.kind==='BODY').value===negativeBody,'ASSIGNED_VERIFICATION_AND_ACTUAL_401_BODY');
  need(f.capture.captureSummary().state==='FROZEN'&&f.capture.secretSummary().values===9&&f.capture.secretSummary().counts.body===1&&f.state.checkCalls===0);
  f.endWrapper();need(cap.checkOriginals()&&cap.checkOriginals()&&f.state.checkCalls===2,'FRESH_FULL6_EACH_INVOCATION');const final=cap.summary();
  need(final.sequenceObserved&&final.scope==='OWN_SESSION_BROWSER_ONLY'&&final.originalsVerified&&final.captureComplete&&final.c3==='INCOMPLETE'&&!final.passed&&!final.controlPassed&&!final.privacyVerified);
  need(f.state.enumerations===1&&f.http.listenerCount('request')+f.http.listenerCount('response')===0&&f.baseOriginals.summary().browserStdoutEof);safe(final);
});
test('SESSION owner finite source observation freshly invokes the same real checker after final originals with six classes including BODY',async()=>{
  const {f,cap}=await complete({observeChecker:true});f.endWrapper();need(cap.checkOriginals());const before=f.state.checkCalls,w=cap.sourceObservation();need(f.state.checkCalls===before+1&&w.collectorLocation==='OWNER'&&w.collectorInvokedInOwner&&w.collectorVerifiedInOwner&&!w.collectorDirectlyAvailableInRoot&&w.BODY===1&&w.registrations===9&&w.captureState==='FROZEN'&&w.pending===0&&w.sealed&&w.evaluation==='CLEAN'&&Object.isFrozen(w));safe(w);need(JSON.stringify(cap.sourceObservation())===JSON.stringify(w)&&f.state.checkCalls===before+2);
});
test('SESSION owner source observation premature extra argument capture checker and STOP faults deny sticky without a cached CLEAN revival',async()=>{
  const early=await complete();assert.throws(()=>early.cap.sourceObservation());early.f.endWrapper();need(!early.cap.checkOriginals());
  for(const mode of ['extra','checker','intrinsic','stop','captureExtra','outputIntrinsic']){const {f,cap}=await complete({mutableOriginals:true});f.endWrapper();need(cap.checkOriginals());const old=f.options.originals.checkRegistry,outputOriginal=OriginalOutputCapture.prototype.text;
    if(mode==='checker')f.options.originals.checkRegistry=()=>true;if(mode==='intrinsic')f.capture.evaluate=()=>({state:'CLEAN'});if(mode==='stop')f.state.alive=false;if(mode==='captureExtra')try{f.baseOriginals.writeWrapper('stdout','late');}catch{}
    if(mode==='outputIntrinsic')OriginalOutputCapture.prototype.text=()=>'';
    try{assert.throws(()=>mode==='extra'?cap.sourceObservation(true):cap.sourceObservation());}finally{OriginalOutputCapture.prototype.text=outputOriginal;}f.options.originals.checkRegistry=old;delete f.capture.evaluate;f.state.alive=true;assert.throws(()=>cap.sourceObservation());need(!cap.summary().originalsVerified);}
});
test('SESSION owner source observation reentrant checker cannot mint a witness or resurrect previous owner success',async()=>{
  let cap,reenter=false;const r=await complete({observeChecker:true,onCheck:()=>{if(reenter)try{cap.sourceObservation();}catch{}}});cap=r.cap;r.f.endWrapper();need(cap.checkOriginals());reenter=true;assert.throws(()=>cap.sourceObservation());reenter=false;assert.throws(()=>cap.sourceObservation());
});
test('SESSION owner genuine private application reference rejects DATA impostor without creating resources',async()=>{
  const f=fixture();await f.prepare();const cap=openPreparedPrivacyBrowserSessionOwner(f.options);await rejected(cap.ready);const s=await cap.awaitClosed();need(s.closed&&!s.browserObserved&&!f.events.includes('files')&&f.state.frames.length===1);
});
test('SESSION owner application run originals and actor sibling references reject wrong admission before creators',async()=>{
  for(const mode of ['app','run','originals','actor','traversal']){const f=fixture();await f.prepare();if(mode==='app')f.options.application={...f.options.application};if(mode==='run')f.options.binding={...f.options.binding,run:binding().run.replace('2026','2025')};
    if(mode==='originals')f.options.originals={...f.options.originals};if(mode==='actor')f.options.actorDir=path.join(root,'reports','foreign','actor-55555555-5555-4555-8555-555555555555');
    if(mode==='traversal')f.options.actorDir=path.join(path.dirname(f.options.actorDir),'x')+path.sep+'..'+path.sep+path.basename(f.options.actorDir);
    const cap=f.open();await rejected(cap.ready);await cap.awaitClosed();need(!f.events.includes('files')&&!f.events.includes('browser'));}
});
test('SESSION owner AUTH claim requires original cap wire binding and single consumption before files or browser',async()=>{
  for(const mode of ['clone','binding','wire','missing','replay']){const f=fixture();await f.prepare();if(mode==='replay'){const a=f.open();await a.ready;await a.awaitClosed();}
    const before=f.events.filter(x=>x==='files'||x==='browser').length;if(mode==='clone')f.options.session={...f.options.session};if(mode==='binding')f.options.binding={...f.options.binding};if(mode==='wire')f.options.channel={...f.options.channel,wire:()=>({...f.wire})};if(mode==='missing')delete f.options.session;
    const cap=f.open();await rejected(cap.ready);await cap.awaitClosed();need(f.events.filter(x=>x==='files'||x==='browser').length===before&&f.state.frames.filter(x=>!x.op).length===1);}
});
test('SESSION owner rejects options getters proxies selectors and API origin mismatch with no private callback access',async()=>{
  for(const mode of ['getter','proxy','extra','gate-proxy','api']){const f=fixture({apiOrigin:mode==='api'?'http://127.0.0.1:14579':undefined});await f.prepare();let reads=0;const trap=()=>{reads++;throw rawError();};
    if(mode==='getter')Object.defineProperty(f.options,'application',{get:trap});if(mode==='proxy')f.options=new Proxy(f.options,{ownKeys:trap});if(mode==='extra')f.options.flow='SESSION';if(mode==='gate-proxy')f.options.stopGate=new Proxy(()=>true,{apply:trap});
    const cap=__openPreparedPrivacyBrowserSessionOwner(f.options,f.adapters);await rejected(cap.ready);await cap.awaitClosed();need(reads===0&&!f.events.includes('files'));}
});
test('SESSION owner premature check is sticky and never seals evaluates or creates browser resources',async()=>{
  const f=fixture();await f.prepare();const cap=f.open();need(!cap.checkOriginals());await rejected(cap.ready);await cap.awaitClosed();need(!cap.summary().sequenceObserved&&!f.events.includes('files'));
});
test('SESSION owner close waits original browser barrier and bounded view timeout cannot release retained lifetime',async t=>{
  const set=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===15000?10:ms,...args));
  const wait=deferred(),{f,cap}=await prepared({closeWait:wait});await cap.ready;f.browser.summary=()=>({code:'OK',closeSettled:true,environmentRestored:true,guard:{code:'OK',restored:true}});
  const s=await cap.close();need(!s.closed&&s.code==='PRIVACY_SESSION_OWNER_CLOSE_TIMEOUT');await pending(cap.awaitClosed());wait.resolve();const late=await cap.awaitClosed();need(late.closed&&late.browserJoined&&!late.sequenceObserved);
});
test('SESSION owner late files and browser creator returns survive STOP and close without functional continuation',async()=>{
  for(const stage of ['files','browser']){const wait=deferred(),{f,cap}=await prepared(stage==='files'?{filesWait:wait}:{browserWait:wait});await f.reached[stage].promise;const join=cap.awaitClosed();await pending(join);wait.resolve();await rejected(cap.ready);const s=await join;
    need(s.closed&&s.filesJoined&&!s.sequenceObserved&&!f.events.includes('goto'));if(stage==='browser')need(s.browserJoined);}
});
test('SESSION owner unreturned files or browser creator retains UNKNOWN while known sibling files are rejoined',async()=>{
  for(const config of [{filesError:true},{browserError:true}]){const {f,cap}=await prepared(config);await rejected(cap.ready);await pending(cap.awaitClosed());const s=cap.summary();need(!s.closed&&!s.sequenceObserved&&f.state.frames.length===1);if(config.browserError)need(s.filesJoined&&f.state.enumerations===1);safe(s);}
});
test('SESSION owner malformed browser retains close and awaitClosed before capture page or method validation',async()=>{
  for(const mode of ['capture','proxy','page','getter']){const f=fixture(mode==='capture'?{fakeCapture:{}}:mode==='proxy'?{fakeCapture:new Proxy(new PrivacyBrowserCapture(),{})}:{});await f.prepare();let reads=0;
    if(mode==='page')f.browser.page=null;if(mode==='getter')Object.defineProperty(f.browser,'page',{get(){reads++;throw rawError();}});
    const cap=f.open();await rejected(cap.ready);const s=await cap.awaitClosed();need(s.browserJoined&&s.filesJoined&&!s.sequenceObserved&&f.events.includes('close')&&reads===0);}
});
test('SESSION owner every retained original method survives later optimistic capability replacement',async()=>{
  const f=fixture(),create=f.adapters.openBrowser;await f.prepare();let calls=0;f.adapters.openBrowser=cfg=>{const b=create(cfg);queueMicrotask(()=>{for(const k of ['close','awaitClosed','page','capture','drain','summary','checkArtifacts'])b[k]=()=>{calls++;throw rawError();};});return b;};
  const cap=f.open();await cap.ready;await cap.awaitClosed();f.endWrapper();need(cap.checkOriginals()&&calls===0);
});
test('SESSION owner rejected original browser barrier stays UNKNOWN and attempts known file sibling without adoption of external teardown',async()=>{
  for(const config of [{barrierError:true},{closeError:true}]){const {f,cap}=await prepared(config);await cap.ready;await pending(cap.awaitClosed());await f.releaseFake();await pending(cap.awaitClosed());need(!cap.summary().closed&&!cap.summary().browserJoined&&cap.summary().filesJoined&&f.state.enumerations===1);}
});
test('SESSION owner files enumeration pending or directory uncertainty cannot be replaced by CLOSED metadata',async()=>{
  const wait=deferred(),{f,cap}=await prepared({enumerationWait:wait});await cap.ready;await f.reached.enumerate.promise;await pending(cap.awaitClosed());need(f.state.dirs===1&&!cap.summary().closed);wait.resolve();await cap.awaitClosed();need(f.state.enumerations===1&&cap.summary().filesJoined);
  const held=deferred(),r=await prepared({closeWait:held});await r.cap.ready;r.f.state.uncertain=1;held.resolve();await r.f.reached.closed.promise;await pending(r.cap.awaitClosed());need(!r.cap.summary().closed);
});
test('SESSION owner artifact timeout and errors rejoin the same enumerator before snapshot and never seal',async()=>{
  const wait=deferred(),{f,cap}=await prepared({enumerationWait:wait,artifactTimeout:true});await cap.ready;await f.reached.enumerate.promise;await new Promise(resolve=>setTimeout(resolve,25));await pending(cap.awaitClosed());wait.resolve();await cap.awaitClosed();need(f.state.enumerations===1&&!cap.summary().artifactSafe&&!f.capture.secretSummary().sealed);
  const r=await complete({artifactError:true});need(r.cap.summary().filesJoined&&r.f.state.enumerations===1&&!r.cap.checkOriginals());
});
test('SESSION owner absent C2 source found artifacts or nonrestored environment never grant original capture proof',async()=>{
  for(const config of [{noSource:true},{artifactFound:true}]){const {f,cap}=await complete(config);f.endWrapper();need(!cap.checkOriginals()&&!cap.summary().sequenceObserved&&!f.capture.secretSummary().sealed);}
  const wait=deferred(),{f,cap}=await prepared({closeWait:wait});await cap.ready;f.state.restored=false;wait.resolve();await f.reached.closed.promise;await pending(cap.awaitClosed());need(!cap.summary().closed&&!cap.checkOriginals());
});
test('SESSION owner nonempty six kind registry required and five kind preregistration cannot substitute missing BODY',async()=>{
  const {f,cap}=await prepared({partialFive:true});await rejected(cap.ready);await cap.awaitClosed();f.endWrapper();need(f.capture.secretSummary().counts.body===0&&f.capture.secretSummary().counts.verification===1&&!cap.checkOriginals()&&!f.capture.secretSummary().sealed);
});
test('SESSION owner empty sink cannot become CLEAN even after all nine registrations and actual fake joins',async()=>{
  const {f,cap}=await complete({empty:true});f.endWrapper();need(!cap.checkOriginals()&&f.capture.secretSummary().sealed&&!cap.summary().sequenceObserved&&f.capture.evaluate().code==='CAPTURE_EMPTY');
});
test('SESSION owner retrospectively captured BODY or wrapper tokens fail full originals without publishing values',async()=>{
  for(const source of ['sink','wrapper']){const {f,cap}=await complete({sinkLeak:source==='sink'});if(source==='wrapper')f.baseOriginals.writeWrapper('stderr',negativeBody);f.endWrapper();need(!cap.checkOriginals()&&!cap.summary().sequenceObserved);safe(cap.summary());}
});
test('SESSION owner missing wrapper EOF remains failed after late EOF with no cached or five kind fallback',async()=>{
  const {f,cap}=await complete();f.baseOriginals.endWrapper('stdout');need(!cap.checkOriginals());try{f.baseOriginals.endWrapper('stderr');}catch{}need(!cap.checkOriginals()&&!cap.summary().sequenceObserved);
});
test('SESSION owner summary never invokes checker and false throwing async or missing full checker cannot grant observation',async()=>{
  for(const checker of ['false','throw','promise']){const {f,cap}=await complete({checker});f.endWrapper();for(let i=0;i<3;i++)need(!cap.summary().sequenceObserved&&f.state.checkCalls===0);need(!cap.checkOriginals()&&f.state.checkCalls===1);need(!cap.checkOriginals()&&f.state.checkCalls===1);}
  const {f,cap}=await prepared({missingChecker:true});await rejected(cap.ready);await cap.awaitClosed();need(!f.events.includes('files'));
});
test('SESSION owner capture overrides forged seals prototype changes and substituted checker are rejected without invocation',async()=>{
  for(const mode of ['own','seal','prototype','checker']){const {f,cap}=await complete({mutableOriginals:true});f.endWrapper();const desc=Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype,'evaluate');let calls=0;
    try{if(mode==='own')Object.defineProperty(f.capture,'evaluate',{get(){calls++;throw rawError();}});if(mode==='seal')Object.defineProperty(f.capture,'sealSecrets',{value:()=>{calls++;return {complete:true};}});
      if(mode==='prototype')Object.defineProperty(PrivacyBrowserCapture.prototype,'evaluate',{...desc,value:()=>{calls++;return {state:'CLEAN'};}});if(mode==='checker')f.options.originals.checkRegistry=()=>{calls++;return true;};
      need(!cap.checkOriginals()&&calls===0&&!cap.summary().sequenceObserved);
    }finally{Object.defineProperty(PrivacyBrowserCapture.prototype,'evaluate',desc);}}
});
test('SESSION owner fresh checker and summary revoke late collector failure and never restore positives from metadata',async()=>{
  const {f,cap}=await complete();f.endWrapper();need(cap.checkOriginals()&&cap.summary().sequenceObserved);try{f.baseOriginals.writeWrapper('stderr',a1);}catch{}need(!cap.summary().sequenceObserved&&!cap.checkOriginals());safe(cap.summary());
});
test('SESSION owner current entry STOP before or during final checker revokes without preventing physical teardown',async()=>{
  for(const where of ['before','during','summary']){let f;const r=await complete({observeChecker:true,onCheck:state=>{if(where==='during')state.alive=false;}});f=r.f;f.endWrapper();if(where==='before')f.state.alive=false;
    if(where==='summary'){need(r.cap.checkOriginals());f.state.alive=false;need(!r.cap.summary().sequenceObserved);}else need(!r.cap.checkOriginals());f.state.alive=true;need(!r.cap.checkOriginals()&&r.cap.summary().closed&&!r.cap.summary().sequenceObserved);}
});
test('SESSION owner primary original BODY error ROTATION finite core code and creator spoof remain distinct',async()=>{
  for(const [config,expected]of [[{phase:'negative',postData:negativeBody+' '},'SESSION_HTTP'],[{phase:'refresh',body:{access:a1,refresh:r2,role:'USER'}},'SESSION_ROTATION'],[{pageError:true},'PRIVACY_SESSION_OWNER_FAILED']]){
    const {f,cap}=await prepared(config);await rejected(cap.ready,expected);await cap.awaitClosed();need(!cap.summary().sequenceObserved&&f.http.listenerCount('request')+f.http.listenerCount('response')===0);}
});
test('SESSION owner STOP at functional boundaries detaches originals preserves prefix and never resumes when gate flips',async()=>{
  for(const point of ['probe','app-check','reply:1','reply:inputs-complete','goto','fill','json:login','finished:companies','reply:advance-access-expiry','sdk-search','reply:old-refresh-rejected-unchanged','off:request','drain']){
    const {f,cap}=await prepared({touch:async(name,state)=>{if(name===point)state.alive=false;}});await rejected(cap.ready);f.state.alive=true;await cap.awaitClosed();need(!cap.summary().sequenceObserved&&f.http.listenerCount('request')+f.http.listenerCount('response')===0);}
});
test('SESSION owner STOP while original ACK SDK action or response body is pending waits that same work before cleanup',async()=>{
  for(const where of ['ack','sdk','body']){const wait=deferred(),hit=deferred();const config=where==='ack'?{ackWait:wait,ackAt:8}:where==='body'?{phase:'refresh',jsonWait:wait}:{touch:async name=>{if(name==='sdk-search'){hit.resolve();await wait.promise;}}};
    const {f,cap}=await prepared(config);if(where==='ack')await f.reached.ack.promise;else if(where==='sdk')await hit.promise;else while(!f.events.includes('json:refresh'))await tick();
    f.state.alive=false;await pending(cap.ready);const join=cap.awaitClosed();await pending(join);need(!f.events.includes('close'),'NO_TEARDOWN_ABANDONING_ORIGINAL_WORK');wait.resolve();await rejected(cap.ready);await join;need(!cap.summary().sequenceObserved);}
});
test('SESSION owner genuine collector builder browser and wrapper originals require their own EOF rather than counts',async()=>{
  const f=fixture(),worker=new EventEmitter();worker.stdout=new PassThrough();worker.stderr=new PassThrough();const builder=f.baseOriginals.startBuilder(()=>worker);await builder.ready;
  const ends=['stdout','stderr'].map(k=>new Promise(resolve=>worker[k].once('end',resolve)));worker.stdout.end('ordinary fake builder output');worker.stderr.end();await Promise.all(ends);worker.emit('exit',0);await builder.settlement;
  await f.prepare();const cap=f.open();await cap.ready;await cap.awaitClosed();f.endWrapper();need(cap.checkOriginals());const s=f.baseOriginals.summary();need(s.builderComplete&&s.builderStdoutEof&&s.builderStderrEof&&s.browserStdoutEof&&s.browserStderrEof&&s.wrapperStdoutEof&&s.wrapperStderrEof&&s.limit===8388608);
});
test('SESSION owner snapshots use imported closed diagnostic contract and summary does not seal or call fresh checker',async()=>{
  const {f,cap}=await complete({observeChecker:true});for(let i=0;i<3;i++){const s=cap.summary();need(JSON.stringify(projectSessionOwnerDiagnostic(s))===JSON.stringify(s)&&!s.originalsVerified&&!s.captureComplete&&!s.sequenceObserved);}
  need(!f.capture.secretSummary().sealed&&f.state.checkCalls===0);f.endWrapper();need(cap.checkOriginals());const a=cap.summary();f.options.originals={checkRegistry:()=>true};f.options.session={};need(cap.summary().sequenceObserved&&cap.checkOriginals()&&a.counts.functional===6);safe(cap.summary());
});
test('SESSION owner native error Proxy accessors and cleanup errors retain finite primary without reading private diagnostics',async()=>{
  for(const type of ['proxy','getter','cleanup']){let reads=0;const f=fixture(type==='cleanup'?{phase:'negative',postData:null,artifactError:true}:{});await f.prepare();
    if(type!=='cleanup'){const bad=type==='proxy'?new Proxy(rawError(),{get(){reads++;throw rawError();},getPrototypeOf(){reads++;throw rawError();}}):Object.defineProperty(new Error(),'message',{get(){reads++;throw rawError();}});
      f.adapters.prepareFiles=async()=>{throw bad;};}
    const cap=f.open();await rejected(cap.ready);if(type==='cleanup'){await cap.awaitClosed();need(cap.summary().code==='SESSION_HTTP'&&cap.summary().cleanupCode==='PRIVACY_SESSION_OWNER_ARTIFACTS');}
    else await pending(cap.awaitClosed());need(reads===0);safe(cap.summary());}
});
