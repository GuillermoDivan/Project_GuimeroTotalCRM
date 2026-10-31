import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { root } from './qa-runtime.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { createPrivacyBrowserOriginals, installPrivacyBrowserNativeGuard } from './qa-privacy-browser-child.mjs';
import { openPrivacyAdminAuthMailSession } from './qa-privacy-browser-admin-auth-mail-broker.mjs';
import { openPreparedPrivacyBrowserAdminOwner, __openPreparedPrivacyBrowserAdminOwner } from './qa-privacy-browser-admin-owner.mjs';

// App admission, FS/browser/Page/backend/SMTP and CP/Worker effects below are FAKE. Core, broker,
// Remember, Capture, originals collector and guard algorithms are genuine. No native/browser/DB acceptance.
const origin='http://127.0.0.1:14567',apiOrigin='http://127.0.0.1:14568';
const admin=Object.freeze({email:'owner-admin@example.invalid',password:'Owner-admin-fixture!'});
const account=Object.freeze({username:'OwnerFixture',password:'Owner-created-fixture!',name:'Prueba',lastname:'Owner',email:'owner-created@example.invalid'});
const body=JSON.stringify({email:admin.email,password:admin.password}),access='owner-access-actual-fixture',refresh='owner-refresh-actual-fixture';
const oldToken='v'.repeat(43),newToken='n'.repeat(43),link=value=>origin+'/verificar-email?token='+value;
const secrets=[admin.email,admin.password,account.email,account.password,body,access,refresh,oldToken,newToken,origin,apiOrigin];
const need=(value,label='ADMIN_OWNER_CONTRACT')=>assert.ok(value,label),rawError=()=>new Error(secrets.join(' '));
const binding=()=>({run:'20261024180000000-11111111-1111-4111-8111-111111111111',resource:'22222222-2222-4222-8222-222222222222',
  operation:'33333333-3333-4333-8333-333333333333',session:'44444444-4444-4444-8444-444444444444',nonce:'Q'.repeat(43)});
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function pending(work){let done=false;void work.then(()=>{done=true;},()=>{done=true;});await tick();need(!done,'ORIGINAL_BARRIER_PENDING');}
function safe(value){const text=JSON.stringify(value);need(secrets.every(value=>!text.includes(value)),'NO_PRIVATE_DIAGNOSTIC');}
async function rejected(work,code){let caught;try{await work;}catch(error){caught=error;}
  need(caught instanceof Error&&/^(?:PRIVACY_ADMIN_OWNER_|ADMIN_AUTH_MAIL_)[A-Z_]+$/.test(caught.message)&&!caught.cause,'FIXED_ERROR');
  if(code)need(caught.message===code,'EXACT_CODE');safe({message:caught.message,stack:caught.stack,cause:caught.cause});return caught;}
function fixture(config={}){
  const events=[],context=new EventEmitter(),http=new EventEmitter(),capture=new PrivacyBrowserCapture(),baseOriginals=createPrivacyBrowserOriginals();
  const state={alive:true,frames:[],last:null,dirs:0,uncertain:0,enumerations:0,closed:false,restored:true,checkCalls:0};
  const reached=Object.fromEntries(['files','browser','ready','goto','close','closed','enumerate','artifacts'].map(key=>[key,deferred()]));
  const mark=name=>{events.push(name);reached[name]?.resolve();};
  context.pages=()=>[];context.close=async()=>{context.emit('close');};const attachment=config.noSource?null:capture.attach(context,config.artifactTimeout?10:1000);
  if(!config.empty&&attachment)context.emit('console',{args:()=>[],text:()=>config.sinkLeak?body:'ordinary owner diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
  if(config.partialFive)for(const [kind,value]of [['email',admin.email],['password',admin.password],['access',access],['refresh',refresh],['verification',oldToken]])capture.registerSecret(kind,value);
  let originals=baseOriginals;
  if(config.mutableChecker)originals={...baseOriginals}; // Explicit mutable FAKE facade; original checker remains the genuine collector closure.
  if(config.checker||config.missingChecker){originals={...baseOriginals};if(config.missingChecker)delete originals.checkRegistry;
    else originals.checkRegistry=()=>{state.checkCalls++;if(config.checker==='throw')throw rawError();return config.checker==='promise'?Promise.resolve(true):false;};}
  const counters=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(key=>[key,0]));
  let enumeration,closeWork,nativeWork,guard,cp,route='',email='',modal=false,dom='',resends=0,verifies=0,baseline,confirmed;
  const graph={created:false,verified:false,consumed:0,mails:0,clock:0,token:oldToken},snapshot=()=>JSON.stringify({...graph,clock:0});
  const files={summary:()=>({code:'OK',openDirs:state.dirs,uncertainDirs:state.uncertain}),enumerate:()=>enumeration??=(async()=>{
    mark('enumerate');state.enumerations++;state.dirs++;if(config.enumerationWait)await config.enumerationWait.promise;state.dirs--;
    return {schema:1,scopes:[config.artifactFound?1:0,0],unexpectedFiles:0,links:0,identityChanges:0,complete:true};})()};
  const wire={async send(frame){state.last=frame;state.frames.push(frame);},async next(){const frame=state.last;let ack;
    if(!frame.op)ack={schema:1,ok:true,caseId:'AUTH_MAIL',source:'ADMIN',admin,account,apiOrigin:config.apiOrigin??apiOrigin};
    else if(frame.op==='register-known'){counters[frame.kind]++;ack={schema:1,ok:true,seq:frame.seq,kind:frame.kind,counts:{...counters}};}
    else{const action=frame.action;ack={schema:1,ok:true,seq:frame.seq,action};
      if(action==='inputs-complete')need(counters.BODY===1,'BODY_BEFORE_PHASE');
      if(action==='pending')ack.ok=graph.created&&!graph.verified;
      if(action==='mail'){baseline=snapshot();ack.mail={to:account.email,url:link(oldToken)};}
      if(action==='cooldown-unchanged'||action==='old-token-unchanged')ack.ok=baseline===snapshot();
      if(action==='advance-resend-cooldown')graph.clock+=61;
      if(action==='replacement-mail'){need(graph.mails===2);baseline=snapshot();ack.mail={to:account.email,url:link(newToken)};}
      if(action==='confirmed'){ack.ok=graph.verified&&graph.consumed===1;confirmed=snapshot();}
      if(action==='idempotent')ack.ok=confirmed===snapshot();}
    if(config.reply)await config.reply(frame,state);if(config.badActionAck===frame.seq&&frame.op==='admin-auth-mail')ack.ok=false;return ack;},healthy:()=>true};
  const response=(endpoint,status,data)=>{const request={url:()=>apiOrigin+endpoint,method:()=> 'POST',postData:()=>config.badBody?body+' ':body};
    http.emit('request',request);http.emit('response',{url:request.url,request:()=>request,status:()=>status,json:async()=>data});};
  const denial=(status,code,message)=>({status,code,message,errors:{}}),oldMessage='El enlace de confirmación no es válido o ya venció';
  const resendMessage='Si la cuenta puede confirmarse, recibirás un nuevo correo.';
  const button=name=>({async click(){mark('click');if(name==='Iniciar Sesión'){
    if(email===admin.email){route='/dashboard/usuarios';response('/api/auth/login',200,{access,refresh,role:'ADMIN'});}
    else response('/api/auth/login',403,denial(403,'EMAIL_NOT_VERIFIED','La dirección de email todavía no fue confirmada'));
  }else if(name==='Nuevo Usuario')modal=true;
  else if(name==='Crear Usuario'){modal=false;graph.created=true;graph.mails=1;const {password,...fields}=account;
    response('/api/users',201,{id:'fixture-user-id',...fields,role:'USER',enabled:true,createdAt:null,updatedAt:null});}
  else if(name==='Cerrar sesión'){route='/iniciar-sesion';response('/api/auth/logout',204,{});}
  else if(name==='Reenviar correo de confirmación'){resends++;if(resends===2){need(graph.clock===61);graph.mails++;graph.token=newToken;}response('/api/auth/resend-verification',200,{message:resendMessage});}
  else need(false,'CLOSED_BUTTON');}});
  const buttonLocator=(role,settings,names)=>{need(role==='button'&&settings===undefined,'ROLE_ONLY_NO_ACCESSIBLE_NAME');return {filter(value){
    need(Object.keys(value).join()==='hasText'&&value.hasText instanceof RegExp&&value.hasText.flags===''&&value.hasText.source.startsWith('^\\s*')&&value.hasText.source.endsWith('\\s*$'),'ANCHORED_DOM_TEXT');
    const matches=names.filter(name=>value.hasText.test('\n '+name.replaceAll(' ',' \n ')+' '));need(matches.length===1&&!value.hasText.test('No '+matches[0])&&!value.hasText.test(matches[0]+' extra'),'EXACT_SOURCE_LABEL');
    return {async click(args){need(matches.length===1&&args.timeout===15000,'STRICT_CLICK_BOUND');await button(matches[0]).click(args);}};}};};
  const locator=selector=>({async fill(value){mark('fill');if(selector.includes('email'))email=value;},async waitFor(){},
    async textContent(){return selector.includes('status')?resendMessage:oldMessage;},async count(){return dom==='success'?1:0;}});
  const form={locator,getByRole:(role,cfg)=>buttonLocator(role,cfg,['Crear Usuario']),async waitFor(cfg){need(modal===(cfg.state==='visible'));}};
  const page={on:(...args)=>http.on(...args),off:(...args)=>http.off(...args),locator,
    getByRole:(role,cfg)=>role==='dialog'?form:role==='heading'?{async waitFor(){need(dom==='success');},async count(){return dom==='success'?1:0;}}:buttonLocator(role,cfg,['Iniciar Sesión','Nuevo Usuario','Cerrar sesión','Reenviar correo de confirmación']),
    async waitForURL(value){need(value===origin+route);},async goto(value){mark('goto');if(config.goto)await config.goto(state);route=new URL(value).pathname;
      if(route==='/verificar-email'){verifies++;const token=new URL(value).searchParams.get('token');
        if(verifies===1){need(token===oldToken&&graph.token===newToken);dom='error';response('/api/auth/verify-email',400,denial(400,'EMAIL_VERIFICATION_FAILED',oldMessage));}
        else{need(token===newToken);dom='success';graph.verified=true;graph.consumed=1;response('/api/auth/verify-email',200,{message:'Correo confirmado. Ya podés iniciar sesión.'});}}}};
  const finishNative=()=>nativeWork??=(async()=>{if(!cp)return;const ends=['stdout','stderr'].map(channel=>new Promise(resolve=>cp[channel].once('end',resolve)));
    cp.stdout.end();cp.stderr.end();await Promise.all(ends);cp.emit('exit',0);cp.emit('close',0);await guard.awaitSettlement();guard.restore();})();
  const browser={ready:Promise.resolve().then(async()=>{mark('ready');if(config.readyWait)await config.readyWait.promise;if(config.readyError)throw rawError();}),
    page:()=>{mark('page');if(config.pageError)throw new Error('ADMIN_AUTH_MAIL_STOPPED');return page;},capture:()=>config.fakeCapture??capture,
    drain:async()=>{mark('drain');if(attachment)await attachment.drain();},
    close(){mark('close');closeWork??=(async()=>{if(config.closeWait)await config.closeWait.promise;if(config.closeError)throw rawError();
      if(attachment)await attachment.close();await finishNative();state.closed=true;mark('closed');})();void closeWork.catch(()=>{});return closeWork;},
    awaitClosed(){const work=browserClose();return config.barrierError?Promise.reject(rawError()):work;},
    async checkArtifacts(){mark('artifacts');need(state.closed,'PHYSICAL_CLOSE_BEFORE_ARTIFACTS');if(config.artifactError)throw rawError();return capture.checkPrivacyArtifacts(files.enumerate);},
    summary:()=>({code:'OK',closeSettled:state.closed,environmentRestored:state.restored,guard:guard?.summary()??{code:'OK',restored:true}})};
  const browserClose=browser.close.bind(browser);
  const actorParent=path.join(root,'reports','privacy-browser',binding().run),application={borrowed:true,close(){throw new Error('BORROWED_APP');}};
  const options={application,originals,binding:binding(),actorDir:path.join(actorParent,'actor-55555555-5555-4555-8555-555555555555'),
    browserConfig:{executable:'FAKE_EXECUTABLE',executableSha256:'a'.repeat(64),env:{}},stopGate:()=>state.alive,
    channel:{ready:Promise.resolve(),wire:()=>wire,close(){throw new Error('BORROWED_CHANNEL');}}};
  const adapters={applicationReference(candidate,run,collector){mark('admission');need(candidate===application&&run===binding().run&&collector===originals,'FAKE_SAME_APP_RUN_ORIGINALS');
    return {ready:Promise.resolve(),probe:async()=>{mark('probe');if(config.probeWait)await config.probeWait.promise;},check:async()=>!config.checkFalse,
      origins:()=>({origin,apiOrigin}),actorParent:()=>actorParent};},
    async prepareFiles(actorDir,active){mark('files');need(actorDir===options.actorDir&&active());if(config.filesWait)await config.filesWait.promise;if(config.filesError)throw rawError();return files;},
    openBrowser(cfg){mark('browser');need(cfg.files===files&&cfg.outputCapture===baseOriginals.browserCapture()&&cfg.stopGate(),'SAME_FILES_OUTPUT_GATE');
      if(config.browserError)throw new Error('ADMIN_AUTH_MAIL_STOPPED');
      const start=()=>{class Child extends EventEmitter{constructor(){super();this.stdout=new PassThrough();this.stderr=new PassThrough();}kill(){}}
        const fakeCp={ChildProcess:Child,spawn:()=>new Child(),...Object.fromEntries(['exec','execFile','fork','spawnSync','execSync','execFileSync'].map(key=>[key,()=>{}]))};
        guard=installPrivacyBrowserNativeGuard({childProcess:fakeCp,workerThreads:{Worker:class{}},runtimeProcess:{kill(){}},capture:cfg.outputCapture,executable:'FAKE_EXECUTABLE',syncExports(){}});
        cp=fakeCp.spawn('FAKE_EXECUTABLE',[],{stdio:'pipe'});cp.stdout.write('ordinary fake browser stdout');
        return browser;};return config.browserWait?config.browserWait.promise.then(start):start();}};
  void browser.ready.catch(()=>{});
  return {options,adapters,state,events,reached,capture,context,browser,files,http,baseOriginals,wire,finishNative,
    async releaseFake(){if(attachment)await attachment.close();await finishNative();},
    async prepare(){options.session=await openPrivacyAdminAuthMailSession({wire,binding:options.binding,origin,active:options.stopGate});return options.session;},
    open:()=>__openPreparedPrivacyBrowserAdminOwner(options,adapters),endWrapper(){baseOriginals.endWrapper('stdout');baseOriginals.endWrapper('stderr');}};
}
async function prepared(config={}){const f=fixture(config);await f.prepare();return {f,cap:f.open()};}
async function complete(config={}){const result=await prepared(config);await result.cap.ready;await result.cap.awaitClosed();return result;}

test('ADMIN owner exports only prepared factories and imports without activation',async()=>{
  const module=await import('./qa-privacy-browser-admin-owner.mjs?inert');need(Object.keys(module).sort().join()==='__openPreparedPrivacyBrowserAdminOwner,openPreparedPrivacyBrowserAdminOwner');
  const source=await readFile(new URL('./qa-privacy-browser-admin-owner.mjs',import.meta.url),'utf8');need(!/process\.|spawn\(|createServer|checkPublicRegistry|inspectPublicCapture|matchPublicOriginal/.test(source),'NO_RUNTIME_OR_PUBLIC3');
});
test('ADMIN owner composes genuine core broker Remember capture and collector but observes no sequence before explicit full check',async()=>{
  const {f,cap}=await complete();need(JSON.stringify(cap)==='{}'&&Object.isFrozen(cap));const preliminary=cap.summary();
  need(preliminary.closed&&preliminary.browserJoined&&preliminary.filesJoined&&preliminary.artifactSafe&&preliminary.captureSourceComplete&&!preliminary.sequenceObserved
    &&!preliminary.originalsVerified&&!preliminary.captureComplete&&!f.capture.secretSummary().sealed,'PRELIMINARY_NOT_SOURCE_ACCEPTANCE');
  need(f.state.frames.length===19&&f.state.frames.filter(f=>f.op==='register-known').length===9&&preliminary.counts.functional===9&&preliminary.counts.assertions===7,'NINE_REG_EIGHTEEN_DISPATCH');
  need(f.capture.secretSummary().counts.body===1&&f.capture.secretSummary().state==='OPEN'&&f.baseOriginals.summary().browserStdoutEof,'GENUINE_BODY_AND_BROWSER_EOF');
  f.endWrapper();need(!cap.summary().sequenceObserved);need(cap.checkOriginals()&&cap.checkOriginals(),'FRESH_FULL_CHECK');const s=cap.summary();
  need(s.scope==='OWN_ADMIN_BROWSER_ONLY'&&s.sequenceObserved&&s.captureComplete&&s.originalsVerified&&s.c3==='INCOMPLETE'&&!s.passed&&!s.controlPassed&&!s.privacyVerified,'LEAF_NOT_GLOBAL_PASS');
  need(f.capture.secretSummary().sealed&&f.capture.secretSummary().complete&&f.state.enumerations===1&&f.http.listenerCount('request')+f.http.listenerCount('response')===0);safe(s);
});
test('ADMIN owner native application proof rejects manifests without creators or native browser effects',async()=>{
  const f=fixture();await f.prepare();const cap=openPreparedPrivacyBrowserAdminOwner(f.options);await rejected(cap.ready);const s=await cap.awaitClosed();
  need(s.closed&&!s.browserObserved&&!f.events.includes('files')&&!f.events.includes('browser')&&f.state.frames.length===1);safe(s);
});
test('ADMIN owner proof clone copied binding foreign wire missing session and replay cannot create files twice',async()=>{
  for(const mode of ['clone','binding','wire','missing','replay']){const f=fixture(),session=await f.prepare();
    if(mode==='replay'){const first=f.open();await first.ready;await first.awaitClosed();}
    const before=f.events.filter(e=>e==='files'||e==='browser').length;
    if(mode==='clone')f.options.session={...session};if(mode==='binding')f.options.binding={...f.options.binding};
    if(mode==='wire')f.options.channel={...f.options.channel,wire:()=>({...f.wire})};if(mode==='missing')delete f.options.session;
    const cap=f.open();await rejected(cap.ready);await cap.awaitClosed();need(f.events.filter(e=>e==='files'||e==='browser').length===before&&f.state.frames.filter(f=>!f.op).length===1,'ONE_GENUINE_CLAIM');}
});
test('ADMIN owner admission closes options getters proxies actor namespace and API mismatch before creators',async()=>{
  for(const mode of ['extra','getter','proxy','actor','api']){const f=fixture({apiOrigin:mode==='api'?'http://127.0.0.1:14569':undefined});await f.prepare();let reads=0;
    if(mode==='extra')f.options.profile='ADMIN';if(mode==='getter')Object.defineProperty(f.options,'application',{get(){reads++;throw rawError();}});
    if(mode==='proxy')f.options=new Proxy(f.options,{ownKeys(){reads++;throw rawError();}});if(mode==='actor')f.options.actorDir=path.join(root,'reports','foreign','actor-55555555-5555-4555-8555-555555555555');
    const cap=__openPreparedPrivacyBrowserAdminOwner(f.options,f.adapters);await rejected(cap.ready);await cap.awaitClosed();need(reads===0&&!f.events.includes('files')&&!f.events.includes('browser'));}
});
test('ADMIN owner closure waits original browser lifetime not replaced optimistic summary or bounded close view',async t=>{
  const set=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===15000?10:ms,...args));
  const wait=deferred(),{f,cap}=await prepared({closeWait:wait});await cap.ready;f.browser.summary=()=>({code:'OK',closeSettled:true,environmentRestored:true,guard:{code:'OK',restored:true}});
  const view=await cap.close();need(!view.closed&&view.code==='PRIVACY_ADMIN_OWNER_CLOSE_TIMEOUT'&&!view.sequenceObserved);await pending(cap.awaitClosed());
  wait.resolve();const late=await cap.awaitClosed();need(late.closed&&late.browserJoined&&!late.sequenceObserved&&late.code==='PRIVACY_ADMIN_OWNER_CLOSE_TIMEOUT');safe(late);
});
test('ADMIN owner late files and browser returns are retained across STOP and never run core afterward',async()=>{
  for(const stage of ['files','browser']){const wait=deferred(),{f,cap}=await prepared(stage==='files'?{filesWait:wait}:{browserWait:wait});await f.reached[stage].promise;
    const closing=cap.awaitClosed();await pending(closing);need(!cap.summary().closed);wait.resolve();await rejected(cap.ready);const s=await closing;
    need(s.closed&&!s.sequenceObserved&&!f.events.includes('page')&&f.state.frames.length===1);if(stage==='browser')need(s.browserJoined);}
});
test('ADMIN owner unreturned creator slots stay UNKNOWN without fake NOT_CREATED or CLOSED',async()=>{
  for(const config of [{filesError:true},{browserError:true}]){const {f,cap}=await prepared(config);await rejected(cap.ready);await pending(cap.awaitClosed());
    need(!cap.summary().closed&&!cap.summary().sequenceObserved&&f.state.frames.length===1);safe(cap.summary());}
});
test('ADMIN owner retains both original closers on malformed page capture and method admission failure',async()=>{
  for(const mode of ['page','capture','proxy']){const f=fixture(mode==='capture'?{fakeCapture:{}}:mode==='proxy'?{fakeCapture:new Proxy(new PrivacyBrowserCapture(),{})}:{});await f.prepare();
    if(mode==='page')f.browser.page=null;const cap=f.open();await rejected(cap.ready);const s=await cap.awaitClosed();
    need(f.events.includes('close')&&s.browserJoined&&s.filesJoined&&!s.sequenceObserved,'ROLLBACK_CLOSERS_SURVIVE');}
});
test('ADMIN owner all original methods survive later capability property replacement',async()=>{
  const f=fixture(),create=f.adapters.openBrowser;await f.prepare();let calls=0;f.adapters.openBrowser=cfg=>{const b=create(cfg);queueMicrotask(()=>{
    for(const key of ['close','awaitClosed','capture','page','drain','checkArtifacts','summary'])b[key]=()=>{calls++;throw rawError();};});return b;};
  const cap=f.open();await cap.ready;await cap.awaitClosed();f.endWrapper();need(cap.checkOriginals()&&calls===0,'PINNED_BROWSER_METHODS');
});
test('ADMIN owner artifact timeout and exception rejoin the same enumerator original Dir lifetime',async()=>{
  const wait=deferred(),{f,cap}=await prepared({enumerationWait:wait,artifactTimeout:true});await cap.ready;await f.reached.enumerate.promise;
  await new Promise(resolve=>setTimeout(resolve,25));await pending(cap.awaitClosed());need(f.state.dirs===1&&f.state.enumerations===1&&!cap.summary().closed);
  wait.resolve();const s=await cap.awaitClosed();need(s.closed&&s.filesJoined&&f.state.dirs===0&&f.state.enumerations===1&&!s.sequenceObserved&&!s.artifactSafe);
  const second=await complete({artifactError:true});need(second.f.state.enumerations===1&&second.cap.summary().filesJoined&&!second.cap.summary().artifactSafe);
});
test('ADMIN owner restoration or directory uncertainty never manufactures a completed physical join',async()=>{
  for(const mode of ['environment','directory']){const wait=deferred(),{f,cap}=await prepared({closeWait:wait});await cap.ready;
    if(mode==='environment')f.state.restored=false;else f.state.uncertain=1;wait.resolve();await f.reached.closed.promise;await pending(cap.awaitClosed());
    need(!cap.summary().closed&&!cap.summary().sequenceObserved);safe(cap.summary());}
});
test('ADMIN owner premature checker is sticky without implicit sealing or evaluation',async()=>{
  const f=fixture();await f.prepare();const cap=f.open();need(!cap.checkOriginals());await rejected(cap.ready);await cap.awaitClosed();
  need(!cap.summary().sequenceObserved&&!f.capture.secretSummary().sealed&&f.state.frames.length===1);
});
test('ADMIN owner missing BODY partial five-kind registry cannot pass the genuine broker or full check',async()=>{
  const {f,cap}=await prepared({partialFive:true});await rejected(cap.ready);await cap.awaitClosed();f.endWrapper();
  need(!cap.checkOriginals()&&f.capture.secretSummary().counts.body===0&&!f.capture.secretSummary().sealed&&!cap.summary().sequenceObserved);
});
test('ADMIN owner genuine full6 with empty sink is CAPTURE_EMPTY rather than clean acceptance',async()=>{
  const {f,cap}=await complete({empty:true});f.endWrapper();need(!cap.checkOriginals()&&!cap.summary().sequenceObserved&&f.capture.secretSummary().sealed);
  need(f.capture.evaluate().code==='CAPTURE_EMPTY','EMPTY_CAPTURE_NOT_CLEAN');
});
test('ADMIN owner retrospective captured BODY and wrapper tokens fail originals without raw diagnostics',async()=>{
  for(const source of ['sink','wrapper']){const {f,cap}=await complete({sinkLeak:source==='sink'});if(source==='wrapper')f.baseOriginals.writeWrapper('stderr',body);
    f.endWrapper();need(!cap.checkOriginals()&&!cap.summary().sequenceObserved&&cap.summary().code==='PRIVACY_ADMIN_OWNER_SOURCE');safe(cap.summary());}
});
test('ADMIN owner missing wrapper EOF fails sticky even after remaining EOF arrives',async()=>{
  const {f,cap}=await complete();f.baseOriginals.endWrapper('stdout');need(!cap.checkOriginals()&&!cap.summary().sequenceObserved);
  try{f.baseOriginals.endWrapper('stderr');}catch{}need(!cap.checkOriginals()&&!cap.summary().sequenceObserved);
});
test('ADMIN owner summary never invokes fake checker and false throwing or async checker cannot authorize observation',async()=>{
  for(const checker of ['false','throw','promise']){const {f,cap}=await complete({checker});f.endWrapper();
    for(let n=0;n<3;n++)need(!cap.summary().sequenceObserved&&f.state.checkCalls===0);
    need(!cap.checkOriginals()&&f.state.checkCalls===1&&!cap.summary().sequenceObserved);need(!cap.checkOriginals()&&f.state.checkCalls===1);}
  const {f,cap}=await prepared({missingChecker:true});await rejected(cap.ready);await cap.awaitClosed();need(!f.events.includes('files'));
});
test('ADMIN owner capture intrinsics overrides and collector checker replacement cannot substitute fresh proof',async()=>{
  for(const mode of ['own','prototype','checker']){const {f,cap}=await complete();f.endWrapper();const original=Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype,'evaluate');let calls=0;
    try{if(mode==='own')Object.defineProperty(f.capture,'evaluate',{get(){calls++;throw rawError();}});
      if(mode==='prototype')Object.defineProperty(PrivacyBrowserCapture.prototype,'evaluate',{...original,value:()=>({state:'CLEAN'})});
      if(mode==='checker'){const altered={...f.options.originals,checkRegistry:()=>true};f.options.originals=altered; // cfg retains the admitted original, not mutated caller options.
        need(cap.checkOriginals(),'OPTIONS_REPLACEMENT_IS_NOT_AUTHORITY');continue;}
      need(!cap.checkOriginals()&&calls===0&&!cap.summary().sequenceObserved);
    }finally{Object.defineProperty(PrivacyBrowserCapture.prototype,'evaluate',original);}}
});
test('ADMIN owner repeated checker revokes late collector failure and never reuses a prior clean verdict',async()=>{
  const {f,cap}=await complete();f.endWrapper();need(cap.checkOriginals()&&cap.summary().sequenceObserved);
  let denied=false;try{f.baseOriginals.writeWrapper('stderr',access);}catch{denied=true;}need(denied&&!cap.summary().sequenceObserved&&!cap.checkOriginals());
});
test('ADMIN owner checker ignores intentional closing stopGate but wrapper STOP literal is not a core failure',async()=>{
  const {f,cap}=await complete();f.baseOriginals.writeWrapper('stdout','ADMIN_AUTH_MAIL_STOPPED');f.endWrapper();f.state.alive=false;
  need(cap.checkOriginals()&&cap.summary().sequenceObserved&&cap.summary().code==='OK');
});
test('ADMIN owner first core BODY HTTP error is preserved but creator spoof of core code is not promoted',async()=>{
  const {f,cap}=await prepared({badBody:true});await rejected(cap.ready,'ADMIN_AUTH_MAIL_HTTP');await cap.awaitClosed();need(!cap.summary().sequenceObserved&&f.http.listenerCount('request')===0);
  const second=await prepared({pageError:true});await rejected(second.cap.ready,'PRIVACY_ADMIN_OWNER_FAILED');await second.cap.awaitClosed();
});
test('ADMIN owner STOP during core preserves prefix detaches listeners and does not resume after gate flips',async()=>{
  const {f,cap}=await prepared({goto:async state=>{state.alive=false;}});await rejected(cap.ready,'PRIVACY_ADMIN_OWNER_STOPPED');f.state.alive=true;await cap.awaitClosed();
  need(!cap.summary().sequenceObserved&&!f.events.includes('fill')&&f.http.listenerCount('request')+f.http.listenerCount('response')===0);
});
test('ADMIN owner rejected close or physical barrier remains UNKNOWN even after independent fake teardown',async()=>{
  for(const config of [{closeError:true},{barrierError:true}]){const {f,cap}=await prepared(config);await cap.ready;await pending(cap.awaitClosed());
    need(!cap.summary().closed&&!cap.summary().browserJoined&&!cap.summary().sequenceObserved);await f.releaseFake();await pending(cap.awaitClosed());
    need(!cap.summary().closed&&!cap.summary().browserJoined,'NO_EXTERNAL_TEARDOWN_ADOPTION');}
});
test('ADMIN owner actual admitted checker replacement is rejected rather than invoking a forged true',async()=>{
  const {f,cap}=await complete({mutableChecker:true});f.endWrapper();need(cap.checkOriginals());let calls=0;
  f.options.originals.checkRegistry=()=>{calls++;return true;};need(!cap.checkOriginals()&&calls===0&&!cap.summary().sequenceObserved,'ORIGINAL_CHECKER_REFERENCE_REQUIRED');
});
test('ADMIN owner STOP during probe or retained browser ready prevents late core effects',async()=>{
  for(const stage of ['probe','ready']){const wait=deferred(),{f,cap}=await prepared(stage==='probe'?{probeWait:wait}:{readyWait:wait});
    if(stage==='probe')while(!f.events.includes('probe'))await tick();else await f.reached.browser.promise;
    f.state.alive=false;wait.resolve();await rejected(cap.ready,'PRIVACY_ADMIN_OWNER_STOPPED');f.state.alive=true;const s=await cap.awaitClosed();
    need(s.closed&&!s.sequenceObserved&&!f.events.includes('page')&&f.state.frames.length===1);}
});
test('ADMIN owner full checker includes genuine collector builder EOF and browser originals under one RAM budget',async()=>{
  const f=fixture(),worker=new EventEmitter();worker.stdout=new PassThrough();worker.stderr=new PassThrough();
  const builder=f.baseOriginals.startBuilder(()=>worker);await builder.ready;const ends=['stdout','stderr'].map(channel=>new Promise(resolve=>worker[channel].once('end',resolve)));
  worker.stdout.end('ordinary fake builder stdout');worker.stderr.end();await Promise.all(ends);worker.emit('exit',0);await builder.settlement;
  await f.prepare();const cap=f.open();await cap.ready;await cap.awaitClosed();f.endWrapper();need(cap.checkOriginals());const s=f.baseOriginals.summary();
  need(s.builderComplete&&s.builderStdoutEof&&s.builderStderrEof&&s.browserStdoutEof&&s.browserStderrEof&&s.wrapperStdoutEof&&s.wrapperStderrEof&&s.limit===8388608,'ALL_GENUINE_COLLECTOR_SOURCES_EOF');
});
test('ADMIN owner absent capture source or found artifacts cannot certify full capture or seal a partial result',async()=>{
  for(const config of [{noSource:true},{artifactFound:true}]){const {f,cap}=await complete(config);f.endWrapper();
    need(!cap.checkOriginals()&&!cap.summary().sequenceObserved&&!cap.summary().captureComplete&&!f.capture.secretSummary().sealed&&cap.summary().code!=='OK');}
});
test('ADMIN owner broker progress is NULL when first failure precedes genuine bridge creation',async()=>{
  for(const config of [{readyError:true},{fakeCapture:{}},{missingChecker:true}]){const {f,cap}=await prepared(config);await rejected(cap.ready);await cap.awaitClosed();need(cap.summary().brokerProgress===null);await f.releaseFake();}
});
test('ADMIN owner nominal close summary and failed checker never capture broker progress as a new negative',async()=>{
  const good=await complete();good.f.endWrapper();need(good.cap.summary().brokerProgress===null&&good.cap.checkOriginals()&&good.cap.summary().sequenceObserved&&good.cap.summary().brokerProgress===null);
  try{good.f.baseOriginals.writeWrapper('stderr',access);}catch{}need(!good.cap.summary().sequenceObserved&&good.cap.summary().brokerProgress===null);
  const empty=await complete({empty:true});empty.f.endWrapper();need(!empty.cap.checkOriginals()&&empty.cap.summary().brokerProgress===null);
});
test('ADMIN owner captures pending original action ACK progress once and never updates it after ACK stop or cleanup',async()=>{
  const entered=deferred(),release=deferred(),f=fixture({reply:async frame=>{if(frame.op==='admin-auth-mail'&&frame.seq===3){entered.resolve();await release.promise;}}});await f.prepare();
  f.browser.close=()=>{throw rawError();};const cap=f.open();let closing;
  try{await entered.promise;closing=cap.close();await pending(cap.ready);const first=cap.summary().brokerProgress;
    need(first&&first.actions===2&&first.registrations===7&&first.phase==='TOKENS'&&first.busy&&first.state==='STOPPED'&&first.c3==='INCOMPLETE','ORIGINAL_PENDING_ACTION_ACK_PROGRESS');
    need(cap.summary().code==='PRIVACY_ADMIN_OWNER_CLOSE'&&cap.summary().cleanupCode==='PRIVACY_ADMIN_OWNER_CLOSE'&&!cap.summary().closed,'PRIMARY_CLOSE_FAULT_WHILE_ACK_PENDING');
    const frames=f.state.frames.length;release.resolve();await rejected(cap.ready,'PRIVACY_ADMIN_OWNER_CLOSE');await cap.awaitClosed();await closing;
    need(cap.summary().brokerProgress===first&&first.busy&&Object.isFrozen(first)&&f.state.frames.length===frames,'ACK_SETTLEMENT_CANNOT_REWRITE_FIRST_PROGRESS');
    need(!cap.checkOriginals()&&cap.summary().brokerProgress===first&&!cap.summary().sequenceObserved&&!cap.summary().captureComplete&&!cap.summary().originalsVerified);safe(cap.summary());
  }finally{release.resolve();if(closing)await closing;await f.releaseFake();}
});
test('ADMIN owner records actual busy false and last completed ACK after broker rejection rather than fabricating in flight',async()=>{
  const {f,cap}=await prepared({badActionAck:9});await rejected(cap.ready,'ADMIN_AUTH_MAIL_BROKER');await cap.awaitClosed();const s=cap.summary(),p=s.brokerProgress;
  need(p&&p.state==='INVALID'&&p.actions===8&&p.registrations===9&&p.phase==='TOKENS'&&p.busy===false&&s.counts===null,'COMPLETED_ACKS_NOT_REQUESTS_OR_FORCED_BUSY');
  need(!s.sequenceObserved&&!s.originalsVerified&&!s.captureComplete&&!s.passed&&!s.controlPassed&&!s.privacyVerified&&s.c3==='INCOMPLETE');
  cap.summary();await cap.close();need(cap.summary().brokerProgress===p&&cap.summary().code==='ADMIN_AUTH_MAIL_BROKER');safe(s);
});
test('ADMIN owner first failure is latched before genuine status gate so no reentrant provider or extra action can replace it',async()=>{
  const f=fixture();await f.prepare();let failing=false,gateCalls=0,atFault=0,reentered=0,cap;
  f.options.stopGate=()=>{gateCalls++;if(failing){reentered++;cap.summary();cap.checkOriginals();}return true;};
  f.browser.page=()=>{failing=true;atFault=gateCalls;throw new Error('ADMIN_AUTH_MAIL_BROKER');};cap=f.open();await rejected(cap.ready,'PRIVACY_ADMIN_OWNER_FAILED');await cap.awaitClosed();
  const s=cap.summary(),p=s.brokerProgress;need(p&&p.state==='INVALID'&&p.actions===0&&p.registrations===0&&p.phase==='INPUTS'&&!p.busy,'STATUS_AFTER_FAILURE_MAY_REVOKE_NOT_PROMOTE');
  need(reentered===0&&gateCalls===atFault&&f.state.frames.length===1&&s.code==='PRIVACY_ADMIN_OWNER_FAILED'&&!s.sequenceObserved,'NO_CALLBACK_ACTION_AFTER_PRIMARY_FAILURE');safe(s);
});
