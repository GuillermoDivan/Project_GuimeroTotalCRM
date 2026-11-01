import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import net from 'node:net';
import path from 'node:path';
import { root } from './qa-runtime.mjs';
import { privateFrames } from './qa-business-browser-child.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { createPrivacyBrowserOriginals,installPrivacyBrowserNativeGuard } from './qa-privacy-browser-child.mjs';
import { openPrivacyAdminChannel,createPrivacyApplicationDiagnostic } from './qa-privacy-browser-e2b-worker.mjs';
import { __openPreparedPrivacyBrowserAdminOwner } from './qa-privacy-browser-admin-owner.mjs';
import { createPrivacyBrowserAdminSetup,__createPrivacyBrowserAdminSetup } from './qa-privacy-browser-admin-setup.mjs';
import { privacyAdminEnd,privacyAdminBootstrap } from './qa-privacy-admin-contract.mjs';
import { readFile } from 'node:fs/promises';

// Actual setup + owner + core + broker + Remember + capture + collector + channel/privateFrames.
// App/FS/Page/backend/SMTP/clock/control/CP/Worker effects are explicit FAKES; TCP loopback peer simulates Java.
const check=(v,label='ADMIN_SETUP_CONTRACT')=>assert.ok(v,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
async function pending(work){let settled=false;void work.then(()=>{settled=true;},()=>{settled=true;});await tick();check(!settled,'ORIGINAL_WORK_PENDING');}
const ids={runId:'20261027110300000-11111111-1111-4111-8111-111111111111',operation:'22222222-2222-4222-8222-222222222222',
  nodeResource:'33333333-3333-4333-8333-333333333333',jvmResource:'44444444-4444-4444-8444-444444444444',actorId:'55555555-5555-4555-8555-555555555555'};
const origin='http://127.0.0.1:14567',apiOrigin='http://127.0.0.1:14568';
const admin={email:'setup-admin@example.invalid',password:'Setup-admin-fixture!'},account={username:'SetupFixture',password:'Setup-created-fixture!',name:'Prueba',lastname:'Setup',email:'setup-created@example.invalid'};
const body=JSON.stringify(admin),access='setup-ui-access-fixture',refresh='setup-ui-refresh-fixture',oldToken='v'.repeat(43),newToken='n'.repeat(43),link=t=>origin+'/verificar-email?token='+t;
async function withSetup(config,action){
  const events=[],peers=new Set(),peerJoins=[],jobs=[],originals=createPrivacyBrowserOriginals();let cap,nativeChannel,browser,owner,bootstrap,admitApi,afterBrowserClosed;
  const state={now:0,epoch:1000000,allowed:true,stop:false,ipcClosed:false,appClosed:false,browserClosed:false,armed:false,frames:[],enumerations:0,watchClosed:false};
  const graph={created:false,verified:false,consumed:0,mails:0,clock:0,token:oldToken},snapshot=()=>JSON.stringify({...graph,clock:0});let baseline,confirmed;
  const server=net.createServer({allowHalfOpen:true},peer=>{peers.add(peer);peerJoins.push(new Promise(resolve=>peer.once('close',resolve)));peer.on('error',()=>{});peer.on('end',()=>peer.end());
    const frames=privateFrames(peer),counts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(k=>[k,0]));
    jobs.push((async()=>{for(;;){const frame=await frames.next(1000);state.frames.push(frame);events.push('java:'+(frame.op??'auth'));let ack;
      if(!frame.op){if(config.authWait)await config.authWait.promise;if(config.expireAuth)state.now=600000;
        ack={schema:1,ok:true,caseId:'AUTH_MAIL',source:'ADMIN',admin,account,apiOrigin};}
      else if(frame.op==='register-known'){counts[frame.kind]++;ack={schema:1,ok:true,seq:frame.seq,kind:frame.kind,counts:{...counts}};}
      else{ack={schema:1,ok:true,seq:frame.seq,action:frame.action};const name=frame.action;
        if(name==='pending')ack.ok=graph.created&&!graph.verified;if(name==='mail'){baseline=snapshot();ack.mail={to:account.email,url:link(oldToken)};}
        if(name==='cooldown-unchanged'||name==='old-token-unchanged')ack.ok=baseline===snapshot();if(name==='advance-resend-cooldown')graph.clock+=61;
        if(name==='replacement-mail'){baseline=snapshot();ack.mail={to:account.email,url:link(newToken)};}
        if(name==='confirmed'){ack.ok=graph.verified&&graph.consumed===1;confirmed=snapshot();}if(name==='idempotent')ack.ok=confirmed===snapshot();}
      await frames.send(ack);}})().catch(()=>{}));});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const capture=new PrivacyBrowserCapture(),context=new EventEmitter(),http=new EventEmitter();context.pages=()=>[];context.close=async()=>context.emit('close');const attachment=capture.attach(context);
  context.emit('console',{args:()=>[],text:()=> 'ordinary setup diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
  let route='',email='',modal=false,dom='',resends=0,verifies=0,enumeration,closeWork,guard,child;
  const files={summary:()=>({code:'OK',openDirs:0,uncertainDirs:0}),enumerate:()=>enumeration??=(async()=>{state.enumerations++;return {schema:1,scopes:[0,0],unexpectedFiles:0,links:0,identityChanges:0,complete:true};})()};
  const respond=(endpoint,status,data)=>{const request={url:()=>apiOrigin+endpoint,method:()=> 'POST',postData:()=>body};http.emit('request',request);
    http.emit('response',{url:request.url,request:()=>request,status:()=>status,json:async()=>data});};
  const oldMessage='El enlace de confirmación no es válido o ya venció',resendMessage='Si la cuenta puede confirmarse, recibirás un nuevo correo.',denial=(status,code,message)=>({status,code,message,errors:{}});
  const button=name=>({async click(){if(name==='Iniciar Sesión'){if(email===admin.email){route='/dashboard/usuarios';respond('/api/auth/login',200,{access,refresh,role:'ADMIN'});}
    else respond('/api/auth/login',403,denial(403,'EMAIL_NOT_VERIFIED','La dirección de email todavía no fue confirmada'));}
    else if(name==='Nuevo Usuario')modal=true;else if(name==='Crear Usuario'){modal=false;graph.created=true;graph.mails=1;const {password,...fields}=account;respond('/api/users',201,{id:'fixture-id',...fields,role:'USER',enabled:true,createdAt:null,updatedAt:null});}
    else if(name==='Cerrar sesión'){route='/iniciar-sesion';respond('/api/auth/logout',204,{});}else if(name==='Reenviar correo de confirmación'){resends++;if(resends===2){check(graph.clock===61);graph.mails++;graph.token=newToken;}respond('/api/auth/resend-verification',200,{message:resendMessage});}}});
  const locator=selector=>({async fill(value){if(selector.includes('email'))email=value;},async waitFor(){},async textContent(){return selector.includes('status')?resendMessage:oldMessage;},async count(){return dom==='success'?1:0;}});
  const buttonLocator=(role,settings,names)=>{check(role==='button'&&settings===undefined,'ROLE_ONLY_NO_NAME');return {filter(value){
    check(Object.keys(value).join()==='hasText'&&value.hasText instanceof RegExp&&value.hasText.flags===''&&value.hasText.source.startsWith('^\\s*')&&value.hasText.source.endsWith('\\s*$'),'ANCHORED_DOM_LABEL');
    const matches=names.filter(name=>value.hasText.test('\n '+name.replaceAll(' ',' \n ')+' '));check(matches.length===1&&!value.hasText.test('No '+matches[0])&&!value.hasText.test(matches[0]+' extra'),'ONLY_LITERAL_LABEL');
    return {async click(args){check(matches.length===1&&args.timeout===15000,'SDK_STRICT_CLICK');await button(matches[0]).click(args);}};}};};
  const form={locator,getByRole:(role,s)=>buttonLocator(role,s,['Crear Usuario']),async waitFor(s){check(modal===(s.state==='visible'));}};
  const page={on:(...args)=>http.on(...args),off:(...args)=>http.off(...args),locator,getByRole:(role,s)=>role==='dialog'?form:role==='heading'?{async waitFor(){check(dom==='success');},async count(){return dom==='success'?1:0;}}:buttonLocator(role,s,['Iniciar Sesión','Nuevo Usuario','Cerrar sesión','Reenviar correo de confirmación']),
    async waitForURL(value){check(value===origin+route);},async goto(value){events.push('UI');route=new URL(value).pathname;if(route==='/verificar-email'){verifies++;
      if(verifies===1){check(new URL(value).searchParams.get('token')===oldToken);dom='error';respond('/api/auth/verify-email',400,denial(400,'EMAIL_VERIFICATION_FAILED',oldMessage));}
      else{dom='success';graph.verified=true;graph.consumed=1;respond('/api/auth/verify-email',200,{message:'Correo confirmado. Ya podés iniciar sesión.'});}}}};
  const app={ready:Promise.resolve(),origin:()=>origin,async build(api){events.push('build');check(api===apiOrigin&&await admitApi(api),'AUTH_API_BEFORE_BUILD');
    const worker=new EventEmitter();worker.stdout=new PassThrough();worker.stderr=new PassThrough();const builder=originals.startBuilder(()=>worker);await builder.ready;
    const ends=['stdout','stderr'].map(k=>new Promise(resolve=>worker[k].once('end',resolve)));worker.stdout.end('ordinary fake builder');worker.stderr.end();await Promise.all(ends);worker.emit('exit',0);await builder.settlement;},
    close(){events.push('appClose');state.appClosed=true;return Promise.resolve();},async awaitClosed(){app.close();if(config.appBarrier)await config.appBarrier.promise;},summary:()=>({code:'OK',closed:state.appClosed})};
  const reference=(candidate,run,collector)=>{check(candidate===app&&run===ids.runId&&collector===originals,'SAME_APP_PROOF_FAKE');return {ready:app.ready,probe:async()=>{events.push('index');},
    check:async()=>!config.indexFalse,origins:()=>({origin,apiOrigin}),actorParent:()=>path.join(root,'reports','privacy-browser',ids.runId)};};
  const cfg={...ids,originals,browserConfig:{executable:'FAKE_EXECUTABLE',executableSha256:'a'.repeat(64),env:{}},deadlineEpoch:1600000,admitEntry:()=>state.allowed,
    receiver:{bootstrapAllowed:async()=>!state.stop,stopped:async()=>state.stop},wire:{healthy:()=>!state.ipcClosed,
      async next(){events.push('peerRead');state.armed=true;if(config.peerWait)await config.peerWait.promise;return {schema:1,run:ids.runId,operation:ids.operation,nodeResource:ids.nodeResource,jvmResource:ids.jvmResource,caseId:'AUTH_MAIL',stage:config.badStage?'PUBLIC_AUTH_MAIL':'ADMIN_AUTH_MAIL',port:server.address().port,session:'66666666-6666-4666-8666-666666666666'};},
      async send(frame){check(state.armed,'PEER_READ_ARMED_BEFORE_SEND');events.push('bootstrap');bootstrap=frame;}}};
  const deps={now:()=>state.now,epoch:()=>state.epoch,probe:async()=>{events.push('standby');},watch:(_receiver,stop)=>{state.stopCallback=stop;return {close:async()=>{state.watchClosed=true;},summary:()=>({sealed:state.watchClosed,pending:false,scheduled:!state.watchClosed,stopObserved:false,readFailed:false})};},
    createApplication(options){events.push('appCreate');admitApi=options.admitApi;if(config.appError)throw new Error('PRIVATE_CREATOR');return config.appWait?config.appWait.promise.then(()=>app):app;},
    createChannel(options){events.push('channelCreate');afterBrowserClosed=options.afterBrowserClosed;nativeChannel=openPrivacyAdminChannel(options);return nativeChannel;},applicationReference:reference,
    openOwner(options){events.push('ownerCreate');if(config.ownerError)throw new Error('PRIVATE_CREATOR');
      owner=__openPreparedPrivacyBrowserAdminOwner(options,{applicationReference:reference,prepareFiles:async()=>files,openBrowser:browserCfg=>{
        events.push('browserCreate');class Child extends EventEmitter{constructor(){super();this.stdout=new PassThrough();this.stderr=new PassThrough();}kill(){}}
        const cp={ChildProcess:Child,spawn:()=>new Child(),...Object.fromEntries(['exec','execFile','fork','spawnSync','execSync','execFileSync'].map(k=>[k,()=>{}]))};
        guard=installPrivacyBrowserNativeGuard({childProcess:cp,workerThreads:{Worker:class{}},runtimeProcess:{kill(){}},capture:browserCfg.outputCapture,executable:'FAKE_EXECUTABLE',syncExports(){}});
        child=cp.spawn('FAKE_EXECUTABLE',[],{stdio:'pipe'});child.stdout.write('ordinary fake browser');
        browser={ready:Promise.resolve(),page:()=>page,capture:()=>capture,drain:()=>attachment.drain(),
          close:()=>closeWork??=(async()=>{if(config.browserBarrier)await config.browserBarrier.promise;await attachment.close();const ends=['stdout','stderr'].map(k=>new Promise(resolve=>child[k].once('end',resolve)));
            child.stdout.end();child.stderr.end();await Promise.all(ends);child.emit('exit',0);child.emit('close',0);await guard.awaitSettlement();guard.restore();state.browserClosed=true;events.push('browserBarrier');})(),
          awaitClosed:()=>browser.close(),checkArtifacts:()=>capture.checkPrivacyArtifacts(files.enumerate),summary:()=>({code:'OK',closeSettled:state.browserClosed,environmentRestored:true,guard:guard.summary()})};return browser;}});
      if(config.ownerProjection){const actual=owner;owner=Object.fromEntries(Object.getOwnPropertyNames(actual).map(k=>[k,actual[k]]));owner.summary=()=>config.ownerProjection(actual.summary());}
      state.owner=owner;return owner;}};
  const f={cfg,deps,state,events,capture,originals,app,bootstrap:()=>bootstrap,afterBrowserClosed:()=>afterBrowserClosed(),
    open(){cap=__createPrivacyBrowserAdminSetup(cfg,deps);return cap;},endExternal(){originals.endWrapper('stdout');originals.endWrapper('stderr');},channel:()=>nativeChannel};
  try{await action(f);}finally{
    if(cap)void cap.awaitClosed().catch(()=>{});if(nativeChannel)await nativeChannel.awaitClosed();
    if(browser&&!state.browserClosed&&!config.browserBarrier)await browser.close();
    for(const peer of peers)if(!peer.destroyed)peer.destroy();await Promise.all(peerJoins);await Promise.all(jobs);
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));check(!server.listening,'OWN_TCP_LISTENER_CLOSED');
  }
}
test('ADMIN setup import is inert source fixed and has no entry runtime PUBLIC selector or early checker',async()=>{
  const module=await import('./qa-privacy-browser-admin-setup.mjs?inert');check(Object.keys(module).sort().join()==='__createPrivacyBrowserAdminSetup,createPrivacyBrowserAdminSetup');
  check(typeof createPrivacyBrowserAdminSetup==='function');const source=await readFile(new URL('./qa-privacy-browser-admin-setup.mjs',import.meta.url),'utf8');
  check(!/process\.|PUBLIC_AUTH_MAIL|checkPublicOriginals|\.seal\(|\.evaluate\(/.test(source),'NO_ACTIVATION_OR_LEGACY_PROFILE');
});
test('ADMIN setup composes genuine owner core broker full6 and TCP eighteen dispatches before preliminary closure',async()=>{
  await withSetup({},async f=>{const cap=f.open(),s=await cap.done;check(s.code==='OK'&&s.closed&&s.appJoined&&s.browserJoined&&s.channelJoined&&s.channelEof&&s.channelFinished
    &&!s.adminSequenceObserved&&!s.originalsVerified&&!s.captureComplete&&!s.fdClosed,'PRELIMINARY_ONLY');
    check(f.state.frames.length===19&&f.state.frames.filter(r=>r.kind==='BODY').length===1&&s.counts.functional===9&&s.counts.assertions===7&&f.capture.secretSummary().counts.body===1&&!f.capture.secretSummary().sealed);
    check(f.events.indexOf('peerRead')<f.events.indexOf('bootstrap')&&f.events.indexOf('java:auth')<f.events.indexOf('build')&&f.events.indexOf('build')<f.events.indexOf('UI'));
    check(f.events.indexOf('browserBarrier')<f.events.indexOf('appClose')&&await f.afterBrowserClosed(),'REAL_JOINS_BEFORE_FIN');
    const b=f.bootstrap();check(Object.keys(b).length===10&&b.deadlineEpoch===f.cfg.deadlineEpoch&&b.nonce===cap.nonceRef());
    privacyAdminBootstrap(b,{run:ids.runId,operation:ids.operation,nodeResource:ids.nodeResource,jvmResource:ids.jvmResource,deadlineEpoch:f.cfg.deadlineEpoch});
    f.endExternal();f.state.ipcClosed=true;check(cap.checkOriginals()&&cap.checkOriginals(),'CHECK_AFTER_IPC_DISCONNECT');const final=cap.summary();
    check(final.adminSequenceObserved&&final.captureComplete&&final.originalsVerified&&!final.fdClosed&&!final.passed&&!final.controlPassed&&!final.privacyVerified);
    assert.throws(()=>privacyAdminEnd(final));check(privacyAdminEnd({...final,fdClosed:true}).adminSequenceObserved,'ENTRY_MUST_SUPPLY_ITS_OWN_FD_FACT');
    check(f.originals.summary().builderComplete&&f.originals.summary().browserStdoutEof&&f.state.watchClosed&&f.state.enumerations===1);
  });
});
test('ADMIN setup rejects missing private admission unknown options getters and invalid original deadlines before effects',async()=>{
  await withSetup({},async f=>{for(const extra of [{profile:'ADMIN'},{stage:'ADMIN_AUTH_MAIL'},{deadlineEpoch:1000000},{deadlineEpoch:1600001},{deadlineEpoch:'1600000'},{nodeResource:ids.jvmResource}]){
    const cfg={...f.cfg,...extra};assert.throws(()=>__createPrivacyBrowserAdminSetup(cfg,f.deps));}let reads=0;
    const getter={...f.cfg};Object.defineProperty(getter,'admitEntry',{get(){reads++;throw new Error('PRIVATE');}});assert.throws(()=>__createPrivacyBrowserAdminSetup(getter,f.deps));
    const missing={...f.cfg};delete missing.admitEntry;assert.throws(()=>__createPrivacyBrowserAdminSetup(missing,f.deps));check(reads===0&&f.events.length===0);});
});
test('ADMIN setup rejects peer source mismatch and expired AUTH before app build or owner creation',async()=>{
  for(const config of [{badStage:true},{expireAuth:true}])await withSetup(config,async f=>{const s=await f.open().done;check(s.code!=='OK'&&s.closed&&!s.adminSequenceObserved&&!f.events.includes('build')&&!f.events.includes('ownerCreate'));});
});
test('ADMIN setup retains late creator through STOP without Promise race or abandoned original return',async()=>{
  const wait=deferred();await withSetup({appWait:wait},async f=>{const cap=f.open();while(!f.events.includes('appCreate'))await tick();const joining=cap.awaitClosed();await pending(joining);
    check(!cap.summary().closed&&cap.summary().appCreating);wait.resolve();const s=await cap.done;await joining;check(s.closed&&f.state.appClosed&&!f.events.includes('bootstrap'));});
});
test('ADMIN setup known sibling closers run while UNKNOWN owner creator retains overall closure',async()=>{
  await withSetup({ownerError:true},async f=>{const cap=f.open();while(!f.events.includes('ownerCreate'))await tick();while(!f.state.appClosed||!f.channel().summary().socketClosed)await tick();
    check(!cap.summary().closed&&cap.summary().ownerCreating&&!cap.summary().adminSequenceObserved);await pending(cap.awaitClosed());});
});
test('ADMIN setup original peer read settles through stop and cannot later create a channel',async()=>{
  const wait=deferred();await withSetup({peerWait:wait},async f=>{const cap=f.open();await cap.ready;const closing=cap.awaitClosed();await pending(closing);check(f.state.appClosed&&!f.events.includes('channelCreate'));
    wait.resolve();await cap.done;await closing;check(!f.events.includes('channelCreate')&&!cap.summary().adminSequenceObserved);});
});
test('ADMIN setup actual owner and app barriers cannot be replaced by flags or early full registry checks',async()=>{
  const wait=deferred();await withSetup({browserBarrier:wait},async f=>{const cap=f.open();while(!f.events.includes('browserCreate'))await tick();await pending(cap.done);
    check(!cap.summary().closed&&!f.channel().summary().peerEnded&&!f.capture.secretSummary().sealed);wait.resolve();await cap.done;check(!cap.summary().adminSequenceObserved);});
});
test('ADMIN setup rejects malformed owner metadata without invoking getters or exporting raw diagnostics',async()=>{
  let reads=0;await withSetup({ownerProjection:value=>Object.defineProperty({...value},'counts',{get(){reads++;throw new Error('PRIVATE_RAW');}})},async f=>{
    const cap=f.open();while(!f.state.appClosed)await tick();check(cap.summary().code!=='OK'&&cap.summary().adminDiagnostic.owner===null&&!cap.summary().adminSequenceObserved&&reads===0);});
});
test('ADMIN setup missing wrapper EOF or retrospective BODY leak fails fresh verification irreversibly',async()=>{
  for(const mode of ['missing','leak'])await withSetup({},async f=>{const cap=f.open();await cap.done;if(mode==='leak'){f.originals.writeWrapper('stderr',body);f.endExternal();}else f.originals.endWrapper('stdout');
    check(!cap.checkOriginals()&&!cap.summary().adminSequenceObserved&&cap.summary().code!=='OK'&&!cap.checkOriginals());});
});
test('ADMIN setup final private admission before and after checker prevents optimistic restoration',async()=>{
  await withSetup({},async f=>{const cap=f.open();await cap.done;f.endExternal();f.state.allowed=false;check(!cap.checkOriginals());f.state.allowed=true;check(!cap.checkOriginals()&&!cap.summary().adminSequenceObserved);});
  await withSetup({},async f=>{const open=f.deps.openOwner;f.deps.openOwner=options=>{const actual=open(options),wrapped=Object.fromEntries(Object.getOwnPropertyNames(actual).map(k=>[k,actual[k]]));
    wrapped.checkOriginals=()=>{const ok=actual.checkOriginals();f.state.allowed=false;return ok;};return wrapped;};const cap=f.open();await cap.done;f.endExternal();check(!cap.checkOriginals()&&!cap.summary().adminSequenceObserved);});
});
test('ADMIN setup checker uses retained owner function and revalidates late collector health after success',async()=>{
  await withSetup({},async f=>{const cap=f.open();await cap.done;f.endExternal();check(cap.checkOriginals()&&cap.summary().adminSequenceObserved);let rejected=false;
    try{f.originals.writeWrapper('stdout','late');}catch{rejected=true;}check(rejected&&!cap.checkOriginals()&&!cap.summary().adminSequenceObserved);});
});
test('ADMIN setup deadline cannot renew through wall clock regression and private entry remains dominant',async()=>{
  const wait=deferred();await withSetup({authWait:wait},async f=>{const cap=f.open();while(!f.events.includes('java:auth'))await tick();f.state.epoch-=500000;f.state.now=600000;wait.resolve();const s=await cap.done;
    check(s.code==='PRIVACY_ADMIN_SETUP_STOPPED'&&!s.adminSequenceObserved&&!f.events.includes('build')&&s.closed);});
});
test('ADMIN setup control rejection and private entry STOP during AUTH stay sticky before any build',async()=>{
  for(const mode of ['control','entry']){const wait=deferred();await withSetup({authWait:wait},async f=>{const cap=f.open();while(!f.events.includes('java:auth'))await tick();
    if(mode==='control')f.state.stop=true;else f.state.allowed=false;wait.resolve();const result=await cap.done;f.state.stop=false;f.state.allowed=true;
    check(result.code==='PRIVACY_ADMIN_SETUP_STOPPED'&&result.closed&&!f.events.includes('build')&&!cap.checkOriginals());});}
});
test('ADMIN setup bounded close observation cannot replace retained original app lifetime',async t=>{
  const set=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===15000?10:ms,...args));
  const wait=deferred();await withSetup({appBarrier:wait},async f=>{const cap=f.open();while(!f.state.appClosed)await tick();const snapshot=await cap.close();
    check(!snapshot.closed&&!snapshot.adminSequenceObserved);await pending(cap.awaitClosed());wait.resolve();await cap.done;const s=await cap.awaitClosed();
    check(s.closed&&s.code!=='OK'&&!s.adminSequenceObserved,'NO_LATE_PASS_AFTER_BOUNDED_OBSERVER');});
});
test('ADMIN setup channel metadata drift after genuine checker cannot reuse optimistic source verdict',async()=>{
  await withSetup({},async f=>{const create=f.deps.createChannel;let drift=false;f.deps.createChannel=options=>{const actual=create(options),wrapped=Object.fromEntries(Object.getOwnPropertyNames(actual).map(k=>[k,actual[k]]));
    wrapped.summary=()=>{const s=actual.summary();return drift?{...s,source:{...s.source,bufferedBytes:2}}:s;};return wrapped;};
    const open=f.deps.openOwner;f.deps.openOwner=options=>{const actual=open(options),wrapped=Object.fromEntries(Object.getOwnPropertyNames(actual).map(k=>[k,actual[k]]));
      wrapped.checkOriginals=()=>{const ok=actual.checkOriginals();drift=true;return ok;};return wrapped;};
    const cap=f.open();await cap.done;f.endExternal();check(!cap.checkOriginals()&&!cap.summary().adminSequenceObserved);drift=false;check(!cap.checkOriginals(),'NO_OPTIMISTIC_SOURCE_RESTORE');});
});
test('ADMIN setup known negative owner snapshot revokes nominal code while original join is still pending',async()=>{
  const wait=deferred();let late=false;await withSetup({browserBarrier:wait,ownerProjection:value=>late?{...value,code:'PRIVACY_ADMIN_OWNER_CLOSE_TIMEOUT',sequenceObserved:false,captureComplete:false,originalsVerified:false}:value},async f=>{
    const cap=f.open();while(!f.state.owner)await tick();await f.state.owner.ready;await tick();late=true;const observed=cap.summary();
    check(observed.code==='PRIVACY_ADMIN_SETUP_FAILED'&&!observed.closed&&!observed.adminSequenceObserved&&observed.adminDiagnostic.owner.code==='PRIVACY_ADMIN_OWNER_CLOSE_TIMEOUT');
    wait.resolve();await cap.done;late=false;check(cap.summary().code==='PRIVACY_ADMIN_SETUP_FAILED'&&!cap.summary().adminSequenceObserved,'FIRST_FAILURE_IS_NOT_WASHED');});
});
test('ADMIN setup watcher malformed summary retains its independent original close and cannot claim CLOSED',async()=>{
  for(const mode of ['getter','missing','nonfunction'])await withSetup({},async f=>{let reads=0,closes=0;const entered=deferred(),release=deferred();
    const watcher={close(){closes++;entered.resolve();return release.promise;}};
    if(mode==='getter')Object.defineProperty(watcher,'summary',{get(){reads++;throw new Error('PRIVATE_RAW');}});
    if(mode==='nonfunction')watcher.summary=false;f.deps.watch=()=>watcher;const cap=f.open();
    try{await tick();await tick();check(closes===1&&reads===0&&!cap.summary().closed&&!cap.summary().adminSequenceObserved,'WATCH_CLOSE_RETAINED_BEFORE_VALIDATION');
      await pending(cap.awaitClosed());release.resolve();await tick();await pending(cap.awaitClosed());
      check(!cap.summary().closed&&reads===0&&!f.events.includes('appCreate'),'NO_SUMMARY_PROOF_NO_CLOSED');}finally{release.resolve();}
  });
});
test('ADMIN setup watcher creator throw missing reference and close rejection remain UNKNOWN',async()=>{
  for(const mode of ['throw','missing','no-close','close-reject','read-failed'])await withSetup({},async f=>{const entered=deferred(),closeEntered=deferred();let closes=0;
    f.deps.watch=()=>{entered.resolve();if(mode==='throw')throw new Error('PRIVATE_RAW');if(mode==='missing')return undefined;
      const watcher={summary:()=>({sealed:true,pending:false,scheduled:false,stopObserved:false,readFailed:mode==='read-failed'})};
      if(mode!=='no-close')watcher.close=()=>{closes++;closeEntered.resolve();return mode==='close-reject'?Promise.reject(new Error('PRIVATE_RAW')):Promise.resolve();};return watcher;};
    const cap=f.open();await entered.promise;
    if(mode==='close-reject'||mode==='read-failed')await closeEntered.promise;else{await tick();await tick();}
    await pending(cap.awaitClosed());
    check(!cap.summary().closed&&!cap.summary().adminSequenceObserved,'WATCH_UNKNOWN_NEVER_NOT_CREATED');
    if(mode==='close-reject'||mode==='read-failed'){while(!f.channel().summary().socketClosed)await tick();check(closes===1&&f.state.appClosed,'KNOWN_SIBLINGS_CLOSE_BEFORE_WATCH_FAILURE_JOIN');}
  });
});
test('ADMIN setup watcher late creator and original reader join cannot be replaced by metadata or abandon siblings',async()=>{
  const created=deferred(),deliver=deferred(),reader=deferred();await withSetup({},async f=>{let closes=0;
    const watcher={close(){closes++;return reader.promise;},summary:()=>({sealed:true,pending:false,scheduled:false,stopObserved:false,readFailed:false})};
    f.deps.watch=()=>{created.resolve();return deliver.promise;};const cap=f.open();
    try{await created.promise;const closing=cap.awaitClosed();await pending(closing);
      deliver.resolve(watcher);await tick();await tick();check(closes===1&&!f.events.includes('appCreate')&&!cap.summary().closed);
      await pending(closing);reader.resolve();const s=await closing;check(s.closed&&!s.adminSequenceObserved&&closes===1,'LATE_WATCH_RETAINED_JOIN');
    }finally{deliver.resolve(watcher);reader.resolve();}
  });
  const release=deferred(),entered=deferred();await withSetup({},async f=>{let closes=0;f.deps.watch=()=>({close(){closes++;entered.resolve();return release.promise;},
    summary:()=>({sealed:true,pending:false,scheduled:false,stopObserved:false,readFailed:false})});const cap=f.open();
    try{await entered.promise;check(f.state.appClosed&&!cap.summary().closed&&closes===1,'SIBLINGS_INITIATED_BEFORE_WATCH_JOIN');
      while(!f.channel().summary().socketClosed)await tick();await pending(cap.done);release.resolve();check((await cap.done).closed&&closes===1,'ORIGINAL_WATCH_READER_SETTLED');
    }finally{release.resolve();}
  });
});

// The same real setup/owner/broker/Remember/Capture/TCP fixture; gate/app promises below are controlled FAKES.
async function heldCloseStage(stage,configure=()=>{}){
  const entered=deferred(),release=deferred();await withSetup({},async f=>{
    let ownerJoined=false,postOwnerGates=0,appJoinDone=false,closeWork,joinWork;
    const open=f.deps.openOwner;f.deps.openOwner=options=>{const actual=open(options),wrapped=Object.fromEntries(Object.getOwnPropertyNames(actual).map(k=>[k,actual[k]]));
      wrapped.awaitClosed=async()=>{const result=await actual.awaitClosed();ownerJoined=true;return result;};return wrapped;};
    const allowed=f.cfg.receiver.bootstrapAllowed;f.cfg.receiver.bootstrapAllowed=async()=>{
      // First read is the postgate of OWNER_JOIN; second is the existing pre-close gate, not a new protocol counter.
      if(stage==='APP_CLOSE_GATE'&&ownerJoined&&++postOwnerGates===2||stage==='APP_CLOSE_POST_GATE'&&appJoinDone){entered.resolve();await release.promise;}
      return allowed();};
    const close=f.app.close,join=f.app.awaitClosed;
    if(stage==='APP_CLOSE_REQUEST')f.app.close=()=>closeWork??=(async()=>{entered.resolve();await release.promise;return Reflect.apply(close,f.app,[]);})();
    if(stage==='APP_CLOSE_JOIN')f.app.awaitClosed=()=>joinWork??=(async()=>{entered.resolve();await release.promise;return Reflect.apply(join,f.app,[]);})();
    if(stage==='APP_CLOSE_POST_GATE')f.app.awaitClosed=async()=>{const result=await Reflect.apply(join,f.app,[]);appJoinDone=true;return result;};
    configure(f);const cap=f.open();try{
      await entered.promise;const before=cap.summary();check(before.code==='OK'&&!before.closed&&!before.appJoined&&before.counts.functional===9&&before.counts.assertions===7,'CLOSE_STAGE_BEFORE_SOURCE_JOIN');
      check(f.state.frames.length===19&&!f.capture.secretSummary().sealed,'CLOSE_STAGE_REGISTRY_STILL_OPEN');
      f.state.stopCallback();await pending(cap.done);const closing=cap.awaitClosed();await pending(closing);
      const deadline=performance.now()+1000;while(!f.state.watchClosed||!f.channel().summary().socketClosed){check(performance.now()<deadline,'CLOSE_STAGE_FINITE_SIBLING_JOIN');await tick();}
      const stopped=cap.summary();check(stopped.code==='PRIVACY_ADMIN_SETUP_STOPPED'&&stopped.adminDiagnostic.stage===stage&&!stopped.closed&&!stopped.adminSequenceObserved&&!stopped.captureComplete&&!stopped.originalsVerified&&!stopped.fdClosed,'CLOSE_STAGE_EXACT_FIRST_STOP');
      if(['APP_CLOSE_GATE','APP_CLOSE_POST_GATE'].includes(stage))check(stopped.adminDiagnostic.applicationDiagnostic===null,'NO_CAPTURE_FROM_DIFFERENT_STAGE_CLEANUP');
      release.resolve();const result=await cap.done;await closing;
      check(result.closed&&result.appJoined&&result.browserJoined&&result.channelJoined&&result.adminDiagnostic.stage===stage,'CLOSE_STAGE_ORIGINAL_JOIN_SETTLED');
      check(!cap.checkOriginals()&&cap.summary().adminDiagnostic.stage===stage,'CLOSE_STAGE_NOT_OVERWRITTEN_BY_CLEANUP_OR_CHECK');
      check(!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE'&&result.counts.functional===9&&result.counts.assertions===7&&result.helperJavaHttp===null);
      check(!f.capture.secretSummary().sealed&&!f.channel().summary().terminalAck&&!f.channel().summary().complete,'CLOSE_STAGE_NO_FAKE_TERMINAL_OR_FULL6');
    }finally{release.resolve();}
  });
}
test('ADMIN setup APP_CLOSE_GATE captures STOP in the original pending pre-close gate and preserves its first failure stage',async()=>{await heldCloseStage('APP_CLOSE_GATE');});
test('ADMIN setup APP_CLOSE_REQUEST captures STOP while the original app close promise is pending and never abandons it',async()=>{await heldCloseStage('APP_CLOSE_REQUEST');});
test('ADMIN setup APP_CLOSE_JOIN captures STOP while the original awaitClosed is pending despite closed app metadata',async()=>{await heldCloseStage('APP_CLOSE_JOIN');});
test('ADMIN setup APP_CLOSE_POST_GATE captures STOP in the original post-join gate with full source flags still false',async()=>{await heldCloseStage('APP_CLOSE_POST_GATE');});
test('ADMIN setup synchronous original close error remains APP_CLOSE_REQUEST after known sibling cleanup',async()=>{
  await withSetup({},async f=>{let first=true;const close=f.app.close;f.app.close=()=>{if(first){first=false;throw new Error('PRIVATE_RAW');}return Reflect.apply(close,f.app,[]);};
    const cap=f.open(),result=await cap.done;check(result.closed&&result.code==='PRIVACY_ADMIN_SETUP_FAILED'&&result.adminDiagnostic.stage==='APP_CLOSE_REQUEST'&&!result.adminSequenceObserved&&!result.captureComplete&&!result.originalsVerified&&!result.fdClosed);
    check(f.state.appClosed&&f.state.watchClosed&&f.channel().summary().socketClosed&&f.state.frames.length===19);check(!cap.checkOriginals()&&cap.summary().adminDiagnostic.stage==='APP_CLOSE_REQUEST');
    check(!JSON.stringify(result).includes('PRIVATE_RAW')&&!f.capture.secretSummary().sealed);
  });
});

async function capturedClose(stage){
  const entered=deferred(),release=deferred(),journal=deferred();await withSetup({},async f=>{
    let closeWork,joinWork,journalWork,captures=0,writes=0,forged=0;const close=f.app.close,join=f.app.awaitClosed;
    const diagnostic=createPrivacyApplicationDiagnostic(undefined,()=>{writes++;journalWork=journal.promise;});
    f.app.close=()=>{f.events.push('capture:close');return closeWork??=diagnostic.wait('CLOSE_DRAIN','SETTLE',async()=>{
      if(stage==='APP_CLOSE_REQUEST'){entered.resolve();await release.promise;if(journalWork)await journalWork;}return Reflect.apply(close,f.app,[]);});};
    f.app.awaitClosed=()=>joinWork??=(async()=>{await f.app.close();if(stage==='APP_CLOSE_JOIN')await diagnostic.wait('CLOSE_VERIFY','VERIFY',async()=>{
      entered.resolve();await release.promise;if(journalWork)await journalWork;});return Reflect.apply(join,f.app,[]);})();
    f.app.capturePendingDiagnostic=(...args)=>{check(args.length===0&&!f.state.watchClosed,'CAPTURE_BEFORE_KNOWN_TEARDOWN');captures++;f.events.push('capture:snapshot');diagnostic.record('CLOSE_REQUESTED');return diagnostic.snapshot();};
    const cap=f.open();try{await entered.promise;
      f.app.capturePendingDiagnostic=()=>{forged++;throw new Error('PRIVATE_RAW');}; // Actual retained pointer, not a new property lookup.
      f.state.stopCallback();const first=cap.summary().adminDiagnostic.applicationDiagnostic;
      check(first&&first.pending&&first.trigger==='CLOSE_REQUESTED'&&first.stage===(stage==='APP_CLOSE_REQUEST'?'CLOSE_DRAIN':'CLOSE_VERIFY')&&writes===1&&captures===1&&forged===0,'ORIGINAL_APP_CAPTURE_ON_FIRST_FAULT');
      const at=f.events.indexOf('capture:snapshot');check(at>=0&&f.events.indexOf('capture:close',at)>at,'CAPTURE_PRECEDES_ROLLBACK_CLOSE');
      f.state.stopCallback();for(let n=0;n<3;n++)check(JSON.stringify(cap.summary().adminDiagnostic.applicationDiagnostic)===JSON.stringify(first),'SUMMARY_USES_FROZEN_SNAPSHOT');
      await pending(cap.done);release.resolve();await tick();await pending(cap.done);check(writes===1&&captures===1&&!cap.summary().closed,'ORIGINAL_JOURNAL_IS_STILL_PENDING');
      journal.resolve();const result=await cap.done;await cap.awaitClosed();
      check(result.closed&&result.adminDiagnostic.stage===stage&&JSON.stringify(result.adminDiagnostic.applicationDiagnostic)===JSON.stringify(first)&&result.adminDiagnostic.applicationDiagnostic.pending,'CAPTURE_IS_HISTORY_NOT_FINAL_STATE');
      check(Object.isFrozen(result.adminDiagnostic.applicationDiagnostic.waitMsByStage)&&!result.adminSequenceObserved&&!result.captureComplete&&!result.originalsVerified&&!result.fdClosed&&!result.passed&&!result.controlPassed&&!result.privacyVerified&&result.c3==='INCOMPLETE');
      check(result.counts.functional===9&&result.counts.assertions===7&&f.state.frames.length===19&&writes===1&&captures===1&&forged===0);
      check(!cap.checkOriginals()&&cap.summary().adminDiagnostic.stage===stage&&captures===1,'NO_SECOND_CAPTURE_AFTER_FAIL_OR_CHECK');
    }finally{release.resolve();journal.resolve();}
  });
}
test('ADMIN setup captures original pending REQUEST before rollback once and joins its original admitted journal',async()=>{await capturedClose('APP_CLOSE_REQUEST');});
test('ADMIN setup captures original pending JOIN before rollback once and keeps its pending historical snapshot after close',async()=>{await capturedClose('APP_CLOSE_JOIN');});
test('ADMIN setup never captures cleanup waits as a cause for GATE POST_GATE or OWNER_READY',async()=>{
  let calls=0;for(const stage of ['APP_CLOSE_GATE','APP_CLOSE_POST_GATE'])await heldCloseStage(stage,f=>{f.app.capturePendingDiagnostic=()=>{calls++;throw new Error('PRIVATE_RAW');};});
  await withSetup({},async f=>{f.app.capturePendingDiagnostic=()=>{calls++;throw new Error('PRIVATE_RAW');};const open=f.deps.openOwner;
    f.deps.openOwner=options=>{const actual=open(options),wrapper=Object.fromEntries(Object.getOwnPropertyNames(actual).map(k=>[k,actual[k]]));wrapper.ready=Promise.reject(new Error('PRIVATE_RAW'));void wrapper.ready.catch(()=>{});return wrapper;};
    const result=await f.open().done;check(result.adminDiagnostic.stage==='OWNER_READY'&&result.adminDiagnostic.applicationDiagnostic===null&&!result.adminSequenceObserved);});
  check(calls===0,'NON_CLOSE_FAULT_MUST_NOT_CAPTURE');
});
function syntheticApplicationDiagnostic(){const d=createPrivacyApplicationDiagnostic(),held=deferred(),original=d.wait('CLOSE_DRAIN','SETTLE',()=>held.promise);
  d.record('CLOSE_REQUESTED');const snapshot=JSON.parse(JSON.stringify(d.snapshot()));held.resolve();void original;return snapshot;}
test('ADMIN setup missing malformed unavailable or async capture keeps NULL and never reads raw errors or hostile values',async()=>{
  for(const mode of ['missing','getter','proxy-function','proxy-data','bad-data','unavailable','null','promise'])await withSetup({},async f=>{let calls=0,reads=0,first=true;const trap=()=>{reads++;throw new Error('PRIVATE_RAW');},close=f.app.close;
    if(mode==='getter')Object.defineProperty(f.app,'capturePendingDiagnostic',{get:trap});else if(mode==='proxy-function')f.app.capturePendingDiagnostic=new Proxy(()=>null,{apply:trap});
    else if(mode!=='missing')f.app.capturePendingDiagnostic=()=>{calls++;if(mode==='proxy-data')return new Proxy({},{ownKeys:trap,get:trap,getPrototypeOf:trap});if(mode==='bad-data')return {raw:'PRIVATE_RAW'};
      if(mode==='unavailable')throw new Error('PRIVACY_APPLICATION_DIAGNOSTIC_UNAVAILABLE');if(mode==='promise')return Promise.reject(new Error('PRIVATE_RAW'));return null;};
    f.app.close=()=>{if(first){first=false;throw new Error('PRIVATE_FIRST_CLOSE');}return Reflect.apply(close,f.app,[]);};const cap=f.open(),result=await cap.done;
    check(result.closed&&result.adminDiagnostic.stage==='APP_CLOSE_REQUEST'&&result.adminDiagnostic.applicationDiagnostic===null&&result.code==='PRIVACY_ADMIN_SETUP_FAILED'&&!result.adminSequenceObserved);
    check(reads===0&&calls===(['missing','getter','proxy-function'].includes(mode)?0:1)&&!JSON.stringify(result).includes('PRIVATE'),'MALFORMED_CAPTURE_NOT_RAW_OR_AUTHORITY');
    cap.summary();check(calls<=1);
  });
});
test('ADMIN setup reentrant first fault captures once freezes DATA and never overwrites primary failure or stage',async()=>{
  await withSetup({},async f=>{let cap,calls=0,first=true;const source=syntheticApplicationDiagnostic(),close=f.app.close;
    f.app.capturePendingDiagnostic=()=>{calls++;cap.summary();f.state.stopCallback();return source;};
    f.app.close=()=>{if(first){first=false;throw new Error('PRIVATE_FIRST_CLOSE');}return Reflect.apply(close,f.app,[]);};cap=f.open();const result=await cap.done;
    check(calls===1&&result.code==='PRIVACY_ADMIN_SETUP_FAILED'&&result.adminDiagnostic.stage==='APP_CLOSE_REQUEST'&&result.adminDiagnostic.applicationDiagnostic.pending,'PRIMARY_FAILURE_BEFORE_REENTRANT_CAPTURE');
    source.pending=false;source.waitMsByStage.PREPARE=999;check(result.adminDiagnostic.applicationDiagnostic.pending&&result.adminDiagnostic.applicationDiagnostic.waitMsByStage.PREPARE!==999);
    check(!cap.checkOriginals()&&cap.summary().adminDiagnostic.stage==='APP_CLOSE_REQUEST'&&calls===1&&!result.originalsVerified&&!result.adminSequenceObserved);
  });
});
test('ADMIN setup summary and nominal projection never call capture or create diagnostics from a healthy close',async()=>{
  let late=false,calls=0,current;const entered=deferred(),release=deferred();await withSetup({ownerProjection:s=>{if(late){current.state.stopCallback();return {...s,code:'PRIVACY_ADMIN_OWNER_CLOSE_TIMEOUT',sequenceObserved:false,captureComplete:false,originalsVerified:false};}return s;}},async f=>{
    current=f;
    f.app.capturePendingDiagnostic=()=>{calls++;return syntheticApplicationDiagnostic();};const close=f.app.close;let work;
    f.app.close=()=>work??=(async()=>{entered.resolve();await release.promise;return Reflect.apply(close,f.app,[]);})();const cap=f.open();
    try{await entered.promise;late=true;const failed=cap.summary();check(failed.adminDiagnostic.stage==='APP_CLOSE_REQUEST'&&failed.adminDiagnostic.applicationDiagnostic===null&&calls===0,'SUMMARY_MUST_NOT_CAPTURE');
      f.state.stopCallback();release.resolve();await cap.done;cap.summary();check(calls===0);}finally{release.resolve();}
  });
  await withSetup({},async f=>{f.app.capturePendingDiagnostic=()=>{calls++;throw new Error('PRIVATE_RAW');};const cap=f.open(),result=await cap.done;check(result.code==='OK'&&!Object.hasOwn(result,'adminDiagnostic'));f.endExternal();check(cap.checkOriginals()&&cap.summary().adminSequenceObserved&&calls===0);});
});
