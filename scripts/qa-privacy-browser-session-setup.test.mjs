import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import net from 'node:net';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { root } from './qa-runtime.mjs';
import { privateFrames } from './qa-business-browser-child.mjs';
import { createPrivacyBrowserOriginals,installPrivacyBrowserNativeGuard } from './qa-privacy-browser-child.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { openPrivacySessionChannel } from './qa-privacy-browser-e2b-worker.mjs';
import { __openPreparedPrivacyBrowserSessionOwner } from './qa-privacy-browser-session-owner.mjs';
import { createPrivacySessionSetup,__createPrivacySessionSetup } from './qa-privacy-browser-session-setup.mjs';
import { privacySessionBootstrap,privacySessionEnd } from './qa-privacy-session-contract.mjs';

// Genuine setup/owner/core/staging/broker/Remember/Capture/collector/channel/privateFrames. REAL owned TCP only.
// Application proof/build/FS/SDK/Page/HTTP/Java/Clock/control/CP/Worker are explicit FAKE adapters, not Native.
const check=(ok,label='SESSION_SETUP_FIXTURE')=>assert.ok(ok,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
async function pending(work){let done=false;void work.then(()=>{done=true;},()=>{done=true;});await tick();check(!done,'ORIGINAL_JOIN_PENDING');}
const ids={runId:'20261031010000000-11111111-1111-4111-8111-111111111111',operation:'22222222-2222-4222-8222-222222222222',
  nodeResource:'33333333-3333-4333-8333-333333333333',jvmResource:'44444444-4444-4444-8444-444444444444',actorId:'55555555-5555-4555-8555-555555555555'};
const origin='http://127.0.0.1:14587',apiOrigin='http://127.0.0.1:14588',account={email:'session-setup@example.invalid',password:'Session-setup-correct!'},invalidPassword='Session-setup-negative!';
const verification='S'.repeat(48),a1='setup-session-access-original-one',r1='setup-session-refresh-original-one',a2='setup-session-access-original-two',r2='setup-session-refresh-original-two';
const body=JSON.stringify({email:account.email,password:invalidPassword}),loginBody=JSON.stringify(account),secrets=[account.email,account.password,invalidPassword,verification,a1,r1,a2,r2,body];
const raw=()=>new Error(secrets.join(' ')),safe=v=>check(secrets.every(s=>!JSON.stringify(v).includes(s)),'NO_PRIVATE_DIAGNOSTIC');
async function until(predicate){const deadline=performance.now()+2000;while(!predicate()){check(performance.now()<deadline,'FINITE_FIXTURE_OBSERVATION');await tick();}}
const tcpClosures=[];
async function withSetup(config,action){
  const events=[],peers=new Set(),closedPeers=new Set(),joins=[],jobs=[],originals=createPrivacyBrowserOriginals();let cap,nativeChannel,owner,browser,capture,attachment,guard,child,bootstrap,admitApi,afterBrowserClosed,channelOptions;
  const context=new EventEmitter(),http=new EventEmitter();context.pages=()=>[];context.close=async()=>context.emit('close');
  const state={now:0,epoch:1000000,allowed:true,stop:false,ipcClosed:false,appClosed:false,browserClosed:false,armed:false,frames:[],enumerations:0,watchClosed:false,
    peerAssertion:false,route:'',email:'',password:'',login:0,searches:0,expired:false,completed:{companies:false,clients:false},refresh:r1,checkCalls:0};
  const server=net.createServer({allowHalfOpen:true},peer=>{peers.add(peer);joins.push(new Promise(resolve=>peer.once('close',()=>{closedPeers.add(peer);resolve();})));
    peer.on('error',()=>{});peer.on('end',()=>{if(config.noPeerEof)return;if(config.extraEof){peer.end(Buffer.from([0,0]));return;}peer.end();});
    const frames=privateFrames(peer),counts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(k=>[k,0]));
    jobs.push((async()=>{for(;;){const frame=await frames.next(1000);state.frames.push(frame);events.push('java:'+(frame.op??'auth'));
      check(channelOptions&&Object.keys(channelOptions.binding).every(k=>frame[k]===channelOptions.binding[k]),'SAME_SOURCE_BOUND_TCP_FRAME');let ack;
      if(!frame.op){if(config.authWait)await config.authWait.promise;if(config.expireAuth)state.now=600000;ack={schema:1,ok:true,caseId:'SESSION',source:'USER',account,invalidPassword,verification,apiOrigin};}
      else if(frame.op==='register-known'){counts[frame.kind]++;ack={schema:1,ok:true,seq:frame.seq,kind:frame.kind,counts:{...counts}};}
      else{check(frame.op==='session'&&frame.caseId==='SESSION'&&frame.source==='USER');ack={schema:1,ok:true,seq:frame.seq,action:frame.action};
        if(frame.seq===1)check(counts.BODY===1);if(frame.seq===2){check(state.completed.companies&&state.completed.clients);state.expired=true;}if(frame.seq===3)check(state.refresh===r2);if(frame.seq===4)check(state.route==='/iniciar-sesion');}
      await frames.send(ack);
    }})().catch(e=>{if(e?.code==='ERR_ASSERTION')state.peerAssertion=true;if(!peer.readableEnded)peer.destroy();}));
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  let enumeration,closeBrowser,finishNative;
  const files={summary:()=>({code:'OK',openDirs:0,uncertainDirs:0}),enumerate:()=>enumeration??=(async()=>{events.push('enumerate');state.enumerations++;return {schema:1,scopes:[0,0],unexpectedFiles:0,links:0,identityChanges:0,complete:true};})()};
  const denial=message=>({status:401,code:'AUTHENTICATION_FAILED',message,errors:{}});
  const respond=(name,verb,url,status,data,auth=null,postData=null)=>{const request={url:()=>apiOrigin+url,method:()=>verb,headers:()=>auth?{authorization:auth}:{},postData:()=>name==='negative'&&config.badBody?body+' ':postData};http.emit('request',request);
    const response={url:request.url,request:()=>request,status:()=>status,json:async()=>data,finished:async()=>{if(name==='companies'||name==='clients')state.completed[name]=true;return null;}};http.emit('response',response);return response;};
  const button=async name=>{if(name==='Iniciar Sesión'){state.login++;check(state.email===account.email);if(state.login===1){check(state.password===invalidPassword);respond('negative','POST','/api/auth/login',401,denial('Autenticación inválida'),null,body);}
    else{check(state.password===account.password);respond('login','POST','/api/auth/login',200,{access:a1,refresh:r1,role:'USER'},null,loginBody);state.route='/dashboard/clientes';respond('companies','GET','/api/companies?page=0&size=1000',200,{content:[]},'Bearer '+a1);respond('clients','GET','/api/clients?page=0&size=10',200,{content:[]},'Bearer '+a1);}}
    else{check(name==='Cerrar sesión'&&state.refresh===r2);respond('logout','POST','/api/auth/logout',204,{},null,JSON.stringify({refresh:r2}));state.route='/iniciar-sesion';}};
  const page={on:(n,fn)=>http.on(n,fn),off:(n,fn)=>http.off(n,fn),async goto(value){events.push('UI');check(value===origin+'/iniciar-sesion');state.route='/iniciar-sesion';},async waitForURL(value){check(value===origin+state.route);},
    locator(selector){if(selector.startsWith('[formcontrolname='))return {async fill(value){check(capture.secretSummary().counts.body===1&&capture.secretSummary().counts.verification===1);if(selector.includes('email'))state.email=value;else state.password=value;}};
      return {async waitFor(){},async textContent(){return 'Autenticación inválida';}};},
    getByRole(role,opts){if(role==='heading'){check(opts.name==='Clientes');return {async waitFor(){}};}check(role==='button'&&opts===undefined);return {filter(value){const names=['Iniciar Sesión','Cerrar sesión'].filter(n=>value.hasText.test(n));check(names.length===1);return {async click(opts){check(opts.timeout===15000);await button(names[0]);}};}};},
    getByPlaceholder(text,opts){check(text==='Buscar por cliente o responsable...'&&opts.exact);return {async fill(value){check(value==='SessionProbe'&&state.expired&&++state.searches===1);const url='/api/clients/search?query=SessionProbe&page=0&size=10';
      respond('first','GET',url,401,denial('Autenticación requerida'),'Bearer '+a1);respond('refresh','POST','/api/auth/refresh',200,{access:a2,refresh:r2,role:'USER'},null,JSON.stringify({refresh:r1}));state.refresh=r2;respond('retry','GET',url,200,{content:[]},'Bearer '+a2);}};}};
  const app={ready:Promise.resolve(),origin:()=>origin,async build(api){events.push('build');check(api===apiOrigin&&await admitApi(api),'AUTH_BOUND_API_BEFORE_BUILD');if(config.buildWait)await config.buildWait.promise;
    const worker=new EventEmitter();worker.stdout=new PassThrough();worker.stderr=new PassThrough();const builder=originals.startBuilder(()=>worker);await builder.ready;
    const ends=['stdout','stderr'].map(k=>new Promise(resolve=>worker[k].once('end',resolve)));worker.stdout.end('ordinary fake builder');worker.stderr.end();await Promise.all(ends);worker.emit('exit',0);await builder.settlement;},
    close(){events.push('appClose');state.appClosed=true;return Promise.resolve();},async awaitClosed(){app.close();if(config.appBarrier)await config.appBarrier.promise;},summary:()=>({code:config.appCode??'OK',closed:state.appClosed})};
  const reference=(candidate,run,collector)=>{check(candidate===app&&run===ids.runId&&collector===originals,'FAKE_REFERENCE_ORIGINAL_APP_RUN_COLLECTOR');return {ready:app.ready,probe:async()=>{events.push('index');},check:async()=>!config.indexFalse,
    origins:()=>({origin,apiOrigin}),actorParent:()=>path.join(root,'reports','privacy-browser',ids.runId)};};
  const cfg={...ids,originals,browserConfig:{executable:'FAKE_EXECUTABLE',executableSha256:'a'.repeat(64),env:{}},deadlineEpoch:1600000,admitEntry:()=>{if(state.expireOnAdmission)state.now=600000;return state.allowed;},
    receiver:{bootstrapAllowed:async()=>!state.stop,stopped:async()=>state.stop},wire:{healthy:()=>!state.ipcClosed,async next(timeout){events.push('peerRead');check(timeout>0&&timeout<=180000);state.armed=true;
      if(config.peerWait)await config.peerWait.promise;if(config.peerReject)throw raw();return {schema:1,run:ids.runId,operation:ids.operation,nodeResource:ids.nodeResource,jvmResource:ids.jvmResource,caseId:'SESSION',stage:'USER_SESSION',port:server.address().port,session:'66666666-6666-4666-8666-666666666666',...(config.peerDelta??{})};},
      async send(frame){check(state.armed,'READER_ARMED_BEFORE_BOOTSTRAP_SEND');events.push('bootstrap');bootstrap=frame;if(config.sendError)throw raw();}}};
  const deps={now:()=>state.now,epoch:()=>state.epoch,probe:async(_origin,slots)=>{events.push('standby');if(config.probeSlot){const slot={closed:false,settlement:config.probeSlot.promise,request:{destroy(){events.push('probeDestroy');}}};slots.add(slot);config.probeSlot.promise.then(()=>{slot.closed=true;});}},
    watch:(_receiver,stop)=>{events.push('watch');state.stopCallback=stop;return {async close(){events.push('watchClose');if(config.watchBarrier)await config.watchBarrier.promise;state.watchClosed=true;},summary:()=>({sealed:state.watchClosed,pending:false,scheduled:!state.watchClosed,stopObserved:false,readFailed:false})};},
    createApplication(options){events.push('appCreate');admitApi=options.admitApi;if(config.appError)throw raw();return config.appWait?config.appWait.promise.then(()=>app):app;},
    createChannel(options){events.push('channelCreate');channelOptions=options;afterBrowserClosed=options.afterBrowserClosed;if(config.channelError)throw raw();nativeChannel=openPrivacySessionChannel({...options,observationMs:config.noPeerEof||config.extraEof?75:1000});return nativeChannel;},
    applicationReference:reference,openOwner(options){events.push('ownerCreate');if(config.ownerError)throw raw();owner=__openPreparedPrivacyBrowserSessionOwner(options,{applicationReference:reference,prepareFiles:async dir=>{check(dir===path.join(root,'reports','privacy-browser',ids.runId,'actor-'+ids.actorId));return files;},
      openBrowser:browserConfig=>{events.push('browserCreate');check(browserConfig.outputCapture===originals.browserCapture()&&browserConfig.origin===origin);capture=new PrivacyBrowserCapture();attachment=capture.attach(context);context.emit('console',{args:()=>[],text:()=> 'ordinary setup SESSION diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
        class Child extends EventEmitter{constructor(){super();this.stdout=new PassThrough();this.stderr=new PassThrough();}kill(){}}
        const cp={ChildProcess:Child,spawn:()=>new Child(),...Object.fromEntries(['exec','execFile','fork','spawnSync','execSync','execFileSync'].map(k=>[k,()=>{}]))};
        guard=installPrivacyBrowserNativeGuard({childProcess:cp,workerThreads:{Worker:class{}},runtimeProcess:{kill(){}},capture:browserConfig.outputCapture,executable:'FAKE_EXECUTABLE',syncExports(){}});child=cp.spawn('FAKE_EXECUTABLE',[],{stdio:'pipe'});child.stdout.write('ordinary fake browser');
        finishNative=async()=>{if(state.browserClosed)return;if(attachment)await attachment.close();const ends=['stdout','stderr'].map(k=>new Promise(resolve=>child[k].once('end',resolve)));child.stdout.end();child.stderr.end();await Promise.all(ends);child.emit('exit',0);child.emit('close',0);await guard.awaitSettlement();guard.restore();state.browserClosed=true;events.push('browserBarrier');};
        browser={ready:Promise.resolve(),page:()=>page,capture:()=>capture,drain:()=>attachment.drain(),close:()=>closeBrowser??=(async()=>{if(config.browserBarrier)await config.browserBarrier.promise;await finishNative();})(),awaitClosed:()=>browser.close(),checkArtifacts:()=>capture.checkPrivacyArtifacts(files.enumerate),
          summary:()=>({code:'OK',closeSettled:state.browserClosed,environmentRestored:true,guard:guard.summary()})};return browser;}});
      if(config.ownerProjection){const actual=owner;owner=Object.fromEntries(Object.getOwnPropertyNames(actual).map(k=>[k,actual[k]]));owner.summary=()=>config.ownerProjection(actual.summary());}state.owner=owner;return owner;}};
  const f={cfg,deps,state,events,originals,app,get capture(){return capture;},bootstrap:()=>bootstrap,afterBrowserClosed:()=>afterBrowserClosed(),channel:()=>nativeChannel,open(){cap=__createPrivacySessionSetup(cfg,deps);return cap;},endExternal(){originals.endWrapper('stdout');originals.endWrapper('stderr');}};
  try{await action(f);}finally{
    if(cap)void cap.awaitClosed().catch(()=>{});if(nativeChannel)await nativeChannel.awaitClosed();if(browser&&!state.browserClosed&&!config.browserBarrier)await browser.close();
    for(const peer of peers)if(!closedPeers.has(peer))peer.destroy();await Promise.all(joins);await Promise.all(jobs);await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
    const verified=!server.listening&&closedPeers.size===peers.size&&!state.peerAssertion&&(!nativeChannel||!nativeChannel.summary().socketObserved||nativeChannel.summary().socketClosed);
    tcpClosures.push({peers:peers.size,closedPeers:closedPeers.size,listenerClosed:!server.listening,verified});check(verified,'OWN_TCP_REFS_CLOSED');if(guard)check(guard.summary().restored,'FAKE_GUARD_RESTORED');if(capture)check(capture.captureSummary().pending===0);
  }
}

test('SESSION setup import safe fixed factories and no runtime selector public fallback or secret evaluation',async()=>{
  const module=await import('./qa-privacy-browser-session-setup.mjs?inert');check(Object.keys(module).sort().join()==='__createPrivacyContactSetup,__createPrivacySessionSetup,createPrivacyContactSetup,createPrivacySessionSetup'&&typeof createPrivacySessionSetup==='function');
  const source=await readFile(new URL('./qa-privacy-browser-session-setup.mjs',import.meta.url),'utf8');check(!/process\.|ADMIN_AUTH_MAIL|PUBLIC_AUTH_MAIL|checkPublic|\.seal\(|\.evaluate\(|new PrivacyBrowserCapture/.test(source));
});
test('SESSION setup genuine composition nine registers thirteen dispatches plus AUTH and six functional four assertions remains preliminary until fresh checker',async()=>{
  await withSetup({},async f=>{const cap=f.open(),s=await cap.done;check(s.code==='OK'&&s.closed&&s.appJoined&&s.browserJoined&&s.channelJoined&&s.channelEof&&s.channelFinished&&!s.sessionSequenceObserved&&!s.originalsVerified&&!s.captureComplete&&!s.fdClosed);
    check(f.state.frames.length===14&&f.state.frames.filter(x=>x.op==='register-known').length===9&&f.state.frames.filter(x=>x.op==='session').length===4&&s.counts.functional===6&&s.counts.assertions===4&&s.helperJavaHttp===null);
    check(f.capture.secretSummary().values===9&&f.capture.secretSummary().counts.body===1&&!f.capture.secretSummary().sealed&&f.events.indexOf('watch')<f.events.indexOf('appCreate')&&f.events.indexOf('peerRead')<f.events.indexOf('bootstrap'));
    check(f.events.indexOf('java:auth')<f.events.indexOf('build')&&f.events.indexOf('build')<f.events.indexOf('browserCreate')&&f.events.indexOf('browserBarrier')<f.events.indexOf('appClose')&&await f.afterBrowserClosed());
    const b=f.bootstrap();check(Object.keys(b).length===10&&b.nonce===cap.nonceRef());privacySessionBootstrap(b,{run:ids.runId,operation:ids.operation,nodeResource:ids.nodeResource,jvmResource:ids.jvmResource,deadlineEpoch:f.cfg.deadlineEpoch});
    f.endExternal();f.state.ipcClosed=true;check(cap.checkOriginals()&&cap.checkOriginals(),'FRESH_CHECK_AFTER_FUNCTIONAL_WIRE_CLOSED');const final=cap.summary();check(final.sessionSequenceObserved&&final.captureComplete&&final.originalsVerified&&!final.fdClosed&&!final.passed&&!final.controlPassed&&!final.privacyVerified);
    assert.throws(()=>privacySessionEnd(final));check(privacySessionEnd({...final,fdClosed:true}).sessionSequenceObserved,'LITERAL_FD_TEST_DATA_NOT_PHYSICAL_PROOF');check(f.state.watchClosed&&f.state.enumerations===1&&f.originals.summary().builderComplete);safe(final);
  });
});
test('SESSION setup propagates original OWNER witness only after watchers channel app probes and final originals checks',async()=>{
  await withSetup({},async f=>{const cap=f.open();await cap.done;f.endExternal();f.state.ipcClosed=true;check(cap.checkOriginals());const w=cap.sourceObservation();check(w.BODY===1&&w.collectorVerifiedInOwner&&w.appClosed&&w.channelClosed&&w.watcherClosed&&w.probesClosed&&w.peerReaderJoined&&Object.isFrozen(w));safe(w);f.state.allowed=false;assert.throws(()=>cap.sourceObservation());f.state.allowed=true;assert.throws(()=>cap.sourceObservation());});
});
test('SESSION setup premature or replaced OWNER source method never grants source observations from all true summaries',async()=>{
  await withSetup({},async f=>{const cap=f.open();await cap.done;assert.throws(()=>cap.sourceObservation());f.endExternal();check(!cap.checkOriginals());});
  await withSetup({ownerProjection:s=>s},async f=>{const cap=f.open();await cap.done;f.endExternal();check(cap.checkOriginals());const w=cap.sourceObservation();f.state.owner.sourceObservation=()=>w;assert.throws(()=>cap.sourceObservation());check(!cap.summary().sessionSequenceObserved);});
});
test('SESSION setup strict options deadlines distinct IDs and descriptor Proxy admission reject before effects',async()=>{
  await withSetup({},async f=>{for(const delta of [{profile:'SESSION'},{caseId:'SESSION'},{stage:'USER_SESSION'},{deadlineEpoch:1000000},{deadlineEpoch:1600001},{deadlineEpoch:'1600000'},{nodeResource:ids.jvmResource},{actorId:'bad'},{runId:'bad'}])assert.throws(()=>__createPrivacySessionSetup({...f.cfg,...delta},f.deps));
    let reads=0;const trap=()=>{reads++;throw raw();},get={...f.cfg};Object.defineProperty(get,'admitEntry',{get:trap});assert.throws(()=>__createPrivacySessionSetup(get,f.deps));assert.throws(()=>__createPrivacySessionSetup(new Proxy(f.cfg,{ownKeys:trap}),f.deps));
    assert.throws(()=>__createPrivacySessionSetup({...f.cfg,admitEntry:new Proxy(()=>true,{apply:trap})},f.deps));const missing={...f.cfg};delete missing.admitEntry;assert.throws(()=>__createPrivacySessionSetup(missing,f.deps));check(reads===0&&f.events.length===0);
  });
});
test('SESSION setup exact peer DATA rejects source stage IDs binding port and apiOrigin injection without channel creation',async()=>{
  for(const peerDelta of [{caseId:'AUTH_MAIL'},{stage:'ADMIN_AUTH_MAIL'},{run:'bad'},{nodeResource:ids.jvmResource},{jvmResource:ids.nodeResource},{operation:ids.actorId},{port:8080},{port:4200},{session:'bad'},{apiOrigin}])await withSetup({peerDelta},async f=>{const s=await f.open().done;check(s.code!=='OK'&&s.closed&&!f.events.includes('channelCreate')&&!s.sessionSequenceObserved);});
});
test('SESSION setup peer getters and Proxy never execute while original armed reader is consumed',async()=>{
  for(const mode of ['getter','proxy'])await withSetup({},async f=>{let reads=0;f.cfg.wire.next=async()=>{f.state.armed=true;const trap=()=>{reads++;throw raw();};return mode==='proxy'?new Proxy({},{ownKeys:trap,getPrototypeOf:trap}):Object.defineProperty({},'schema',{get:trap});};const s=await f.open().done;
    check(s.closed,'PEER_REJECTED_SOURCE_JOINED');check(s.code!=='OK','PEER_DATA_REJECTED');check(reads===0,'PEER_INSPECTION_ACCESSORS_NOT_EXECUTED');check(!f.events.includes('channelCreate'),'NO_CHANNEL_FROM_INVALID_PEER');});
});
test('SESSION setup late app return remains retained through STOP and never emits bootstrap afterward',async()=>{
  const wait=deferred();await withSetup({appWait:wait},async f=>{const cap=f.open();await until(()=>f.events.includes('appCreate'));const join=cap.awaitClosed();await pending(join);check(cap.summary().appCreating&&!cap.summary().closed);wait.resolve();await cap.done;check((await join).closed&&f.state.appClosed&&!f.events.includes('bootstrap'));});
});
test('SESSION setup unknown app channel or owner creation retains overall join while known sibling closers run',async()=>{
  for(const config of [{appError:true},{channelError:true},{ownerError:true}])await withSetup(config,async f=>{const cap=f.open();await until(()=>f.events.includes(config.appError?'appCreate':config.channelError?'channelCreate':'ownerCreate'));await tick();await tick();await pending(cap.awaitClosed());
    if(!config.appError)await until(()=>f.state.appClosed);if(config.ownerError)await until(()=>f.channel().summary().socketClosed);check(!cap.summary().closed&&!cap.summary().sessionSequenceObserved);safe(cap.summary());});
});
test('SESSION setup armed peer read is never abandoned through STOP and cannot create late channel',async()=>{
  const wait=deferred();await withSetup({peerWait:wait},async f=>{const cap=f.open();await cap.ready;const join=cap.awaitClosed();await pending(join);check(f.state.appClosed&&!f.events.includes('channelCreate'));wait.resolve();await cap.done;await join;check(!f.events.includes('channelCreate'));});
});
test('SESSION setup original pending reader survives bootstrap send rejection and must settle before closure',async()=>{
  const wait=deferred();await withSetup({peerWait:wait,sendError:true},async f=>{const cap=f.open();await cap.ready.catch(()=>{});await pending(cap.done);check(f.events.includes('peerRead')&&f.events.includes('bootstrap')&&!cap.summary().closed);wait.resolve();const s=await cap.done;check(s.closed&&s.code==='PRIVACY_SESSION_SETUP_BOOTSTRAP'&&!f.events.includes('channelCreate'));});
});
test('SESSION setup deadline is absolute monotonic and expired AUTH cannot reach build or owner',async()=>{
  const wait=deferred();await withSetup({authWait:wait},async f=>{const cap=f.open();await until(()=>f.events.includes('java:auth'));f.state.epoch-=500000;f.state.now=600000;wait.resolve();const s=await cap.done;check(s.closed&&s.code==='PRIVACY_SESSION_SETUP_STOPPED'&&!f.events.includes('build')&&!f.events.includes('ownerCreate'));});
});
test('SESSION setup receiver rejection entry STOP and watcher callback during AUTH are sticky before build',async()=>{
  for(const mode of ['receiver','entry','watch']){const wait=deferred();await withSetup({authWait:wait},async f=>{const cap=f.open();await until(()=>f.events.includes('java:auth'));if(mode==='receiver')f.state.stop=true;else if(mode==='entry')f.state.allowed=false;else f.state.stopCallback();await pending(cap.done);wait.resolve();const s=await cap.done;f.state.allowed=true;f.state.stop=false;check(s.closed&&s.code==='PRIVACY_SESSION_SETUP_STOPPED'&&!f.events.includes('build')&&!cap.checkOriginals());});}
});
test('SESSION setup actual browser join is required before app close channel FIN and registry sealing',async()=>{
  const wait=deferred();await withSetup({browserBarrier:wait},async f=>{const cap=f.open();await until(()=>f.events.includes('browserCreate'));await pending(cap.done);check(!cap.summary().closed&&!f.events.includes('appClose')&&!f.capture.secretSummary().sealed);wait.resolve();const s=await cap.done;check(s.closed&&!s.sessionSequenceObserved);});
});
test('SESSION setup original app join remains pending despite optimistic closed flags and bounded close view',async t=>{
  const set=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===15000?10:ms,...args));const wait=deferred();await withSetup({appBarrier:wait},async f=>{const cap=f.open();await until(()=>f.state.appClosed);const s=await cap.close();check(!s.closed&&!s.sessionSequenceObserved);await pending(cap.awaitClosed());wait.resolve();const late=await cap.done;check(late.closed&&late.code!=='OK'&&!late.sessionSequenceObserved);});
});
test('SESSION setup watcher closure and original pending probe lifetime precede full source checker',async()=>{
  const wait=deferred();await withSetup({watchBarrier:wait},async f=>{const cap=f.open();await until(()=>f.events.includes('watchClose'));check(f.state.appClosed&&!cap.summary().closed&&!f.capture.secretSummary().sealed);await pending(cap.done);wait.resolve();check((await cap.done).closed);});
  const slot=deferred();await withSetup({probeSlot:slot},async f=>{const cap=f.open();await until(()=>f.events.includes('watchClose'));await pending(cap.done);check(f.events.includes('probeDestroy')&&!cap.summary().closed);slot.resolve();check((await cap.done).closed);});
});
test('SESSION setup malformed owner diagnostics reject accessors before raw data and cannot grant source closure',async()=>{
  let reads=0;await withSetup({ownerProjection:s=>Object.defineProperty({...s},'counts',{get(){reads++;throw raw();}})},async f=>{const cap=f.open();await until(()=>f.state.appClosed);const s=cap.summary();check(s.code!=='OK'&&s.sessionDiagnostic.owner===null&&!s.sessionSequenceObserved&&reads===0);await pending(cap.awaitClosed());safe(s);});
});
test('SESSION setup missing wrapper EOF or original BODY leak fail verification irreversibly',async()=>{
  for(const mode of ['missing','leak'])await withSetup({},async f=>{const cap=f.open();await cap.done;if(mode==='leak'){f.originals.writeWrapper('stderr',body);f.endExternal();}else f.originals.endWrapper('stdout');check(!cap.checkOriginals()&&!cap.summary().sessionSequenceObserved&&!cap.checkOriginals());safe(cap.summary());});
});
test('SESSION setup current admission before during and after fresh owner checker revokes without restoration',async()=>{
  for(const mode of ['before','during','summary'])await withSetup({},async f=>{if(mode==='during'){const open=f.deps.openOwner;f.deps.openOwner=options=>{const a=open(options),w=Object.fromEntries(Object.getOwnPropertyNames(a).map(k=>[k,a[k]]));w.checkOriginals=()=>{const ok=a.checkOriginals();f.state.allowed=false;return ok;};return w;};}
    const cap=f.open();await cap.done;f.endExternal();if(mode==='before')f.state.allowed=false;if(mode==='summary'){check(cap.checkOriginals());f.state.allowed=false;check(!cap.summary().sessionSequenceObserved);}else check(!cap.checkOriginals());f.state.allowed=true;check(!cap.checkOriginals()&&!cap.summary().sessionSequenceObserved);});
});
test('SESSION setup late collector fault cannot reuse clean checker verdict or optimistic metadata',async()=>{
  await withSetup({},async f=>{const cap=f.open();await cap.done;f.endExternal();check(cap.checkOriginals());try{f.originals.writeWrapper('stderr',a1);}catch{}check(!cap.summary().sessionSequenceObserved&&!cap.checkOriginals());});
});
test('SESSION setup channel source drift during original checker revokes queue prefix EOF and failure facts',async()=>{
  for(const delta of [{bufferedBytes:2},{queuedCount:1},{ended:false},{pendingRead:true},{failed:true}])await withSetup({},async f=>{let drift=false;const create=f.deps.createChannel;f.deps.createChannel=options=>{const a=create(options),w=Object.fromEntries(Object.getOwnPropertyNames(a).map(k=>[k,a[k]]));w.summary=()=>{const s=a.summary();return drift?{...s,source:{...s.source,...delta}}:s;};return w;};
    const open=f.deps.openOwner;f.deps.openOwner=options=>{const a=open(options),w=Object.fromEntries(Object.getOwnPropertyNames(a).map(k=>[k,a[k]]));w.checkOriginals=()=>{const ok=a.checkOriginals();drift=true;return ok;};return w;};
    const cap=f.open();await cap.done;f.endExternal();check(!cap.checkOriginals()&&!cap.summary().sessionSequenceObserved);drift=false;check(!cap.checkOriginals());});
});
test('SESSION setup owner negative snapshot during join revokes without washing first failure',async()=>{
  const wait=deferred();let late=false;await withSetup({browserBarrier:wait,ownerProjection:s=>late?{...s,code:'PRIVACY_SESSION_OWNER_CLOSE_TIMEOUT',sequenceObserved:false,captureComplete:false,originalsVerified:false}:s},async f=>{const cap=f.open();await until(()=>!!f.state.owner);await f.state.owner.ready;late=true;const s=cap.summary();check(s.code==='PRIVACY_SESSION_SETUP_FAILED'&&!s.closed&&!s.sessionSequenceObserved);wait.resolve();await cap.done;late=false;check(cap.summary().code==='PRIVACY_SESSION_SETUP_FAILED');});
});
test('SESSION setup watcher malformed methods retain original closer before validation and cannot fabricate closed reader',async()=>{
  for(const mode of ['getter','missing','nonfunction'])await withSetup({},async f=>{let reads=0,closes=0;const release=deferred();f.deps.watch=()=>{const w={close(){closes++;return release.promise;}};if(mode==='getter')Object.defineProperty(w,'summary',{get(){reads++;throw raw();}});if(mode==='nonfunction')w.summary=false;return w;};
    const cap=f.open();await until(()=>closes===1);await pending(cap.awaitClosed());release.resolve();await tick();await pending(cap.awaitClosed());check(!cap.summary().closed&&reads===0&&!f.events.includes('appCreate'));});
});
test('SESSION setup watcher unknown creation rejected close or read failure retains uncertainty while siblings close',async()=>{
  for(const mode of ['throw','missing','no-close','reject','read-failed'])await withSetup({},async f=>{let calls=0;f.deps.watch=()=>{if(mode==='throw')throw raw();if(mode==='missing')return undefined;const w={summary:()=>({sealed:true,pending:false,scheduled:false,stopObserved:false,readFailed:mode==='read-failed'})};if(mode!=='no-close')w.close=()=>{calls++;return mode==='reject'?Promise.reject(raw()):Promise.resolve();};return w;};
    const cap=f.open();if(mode==='reject'||mode==='read-failed'){await until(()=>calls===1);await until(()=>f.channel().summary().socketClosed);check(f.state.appClosed);}else{await cap.ready.catch(()=>{});}await pending(cap.awaitClosed());check(!cap.summary().closed&&!cap.summary().sessionSequenceObserved);});
});
test('SESSION setup late watcher return and its original reader must settle before closure no matter optimistic summary',async()=>{
  const deliver=deferred(),reader=deferred(),entered=deferred();await withSetup({},async f=>{let closes=0;f.deps.watch=()=>{entered.resolve();return deliver.promise;};const cap=f.open();await entered.promise;const join=cap.awaitClosed();await pending(join);
    deliver.resolve({close(){closes++;return reader.promise;},summary:()=>({sealed:true,pending:false,scheduled:false,stopObserved:false,readFailed:false})});await until(()=>closes===1);await pending(join);check(!f.events.includes('appCreate')&&!cap.summary().closed);reader.resolve();check((await join).closed&&closes===1);});
});
test('SESSION setup original method references survive capability replacement but borrowed authority replacement is rejected',async()=>{
  await withSetup({},async f=>{let forged=0;const open=f.deps.openOwner;f.deps.openOwner=options=>{const a=open(options),w=Object.fromEntries(Object.getOwnPropertyNames(a).map(k=>[k,a[k]]));queueMicrotask(()=>{for(const k of ['close','awaitClosed','summary','checkOriginals'])w[k]=()=>{forged++;return true;};});return w;};const cap=f.open();await cap.done;f.endExternal();check(cap.checkOriginals()&&forged===0);});
  await withSetup({},async f=>{const cap=f.open();await cap.done;f.endExternal();f.cfg.wire.healthy=()=>true;check(!cap.checkOriginals()&&!cap.summary().sessionSequenceObserved);});
});
test('SESSION setup bad BODY missing index or channel incomplete EOF never becomes nominal privacy or R10',async()=>{
  for(const config of [{badBody:true},{indexFalse:true},{noPeerEof:true},{extraEof:true}])await withSetup(config,async f=>{const s=await f.open().done;check(s.code!=='OK'&&s.closed&&!s.sessionSequenceObserved&&!s.captureComplete&&!s.originalsVerified&&!s.fdClosed);safe(s);});
});
test('SESSION setup current deadline after checker and during admission callback cannot return stale positive',async()=>{
  await withSetup({},async f=>{const open=f.deps.openOwner;f.deps.openOwner=options=>{const a=open(options),w=Object.fromEntries(Object.getOwnPropertyNames(a).map(k=>[k,a[k]]));w.checkOriginals=()=>{const ok=a.checkOriginals();f.state.now=600000;return ok;};return w;};const cap=f.open();await cap.done;f.endExternal();check(!cap.checkOriginals()&&!cap.summary().sessionSequenceObserved);});
  await withSetup({},async f=>{const cap=f.open();await cap.done;f.endExternal();f.state.expireOnAdmission=true;check(!cap.checkOriginals());});
  check(tcpClosures.every(s=>s.verified),'ALL_OWN_TCP_FIXTURES_CLOSED');
});

test('SESSION setup F1 synchronous STOP inside original next denies every send and retains that pending reader until manual settlement',async()=>{
  for(const mode of ['entry','receiver','watch'])await withSetup({},async f=>{
    const reader=deferred(),armed=deferred();let sends=0,reads=0;const send=f.cfg.wire.send;
    f.cfg.wire.send=async frame=>{sends++;return send(frame);};
    f.cfg.wire.next=()=>{reads++;f.state.armed=true;f.events.push('f1:armed');if(mode==='entry')f.state.allowed=false;else if(mode==='receiver')f.state.stop=true;else f.state.stopCallback();armed.resolve();return reader.promise;};
    const cap=f.open();try{
      await armed.promise;await cap.ready.catch(()=>{});const joining=cap.awaitClosed();await pending(joining);await pending(cap.done);
      await until(()=>f.state.appClosed&&f.state.watchClosed);const before=cap.summary();
      check(reads===1&&sends===0&&!f.events.includes('bootstrap')&&f.bootstrap()===undefined,'F1_NO_SEND_AFTER_ARM_STOP');
      check(!before.closed&&!before.sessionSequenceObserved&&!before.captureComplete&&!before.originalsVerified&&!before.fdClosed,'F1_ORIGINAL_READ_STILL_PENDING');
      check(!f.events.includes('channelCreate')&&!f.events.includes('build')&&!f.events.includes('ownerCreate')&&f.state.frames.length===0,'F1_NO_LATE_WORK');
      reader.resolve();const result=await cap.done;await joining;
      check(result.closed&&result.code==='PRIVACY_SESSION_SETUP_STOPPED'&&result.appJoined&&!result.channelJoined&&!result.browserJoined&&!result.channelEof&&!result.channelFinished,'F1_SETTLEMENT_IS_NOT_A_PEER_PROOF');
      f.state.allowed=true;f.state.stop=false;check(!cap.checkOriginals()&&!cap.summary().sessionSequenceObserved&&sends===0&&reads===1,'F1_STOP_IS_STICKY');safe(result);
    }finally{reader.resolve();}
  });
});
test('SESSION setup F1 synchronous watcher STOP before reader keeps original watcher join and starts no app or bootstrap',async()=>{
  const entered=deferred(),reader=deferred();await withSetup({},async f=>{let closes=0,sends=0,nexts=0;
    f.cfg.wire.send=async()=>{sends++;};f.cfg.wire.next=()=>{nexts++;return Promise.resolve();};
    f.deps.watch=(_receiver,onStop)=>{onStop();entered.resolve();return {close(){closes++;return reader.promise;},summary:()=>({sealed:true,pending:false,scheduled:false,stopObserved:true,readFailed:false})};};
    const cap=f.open();try{await entered.promise;await cap.ready.catch(()=>{});const joining=cap.awaitClosed();await until(()=>closes===1);await pending(joining);
      check(sends===0&&nexts===0&&!f.events.includes('appCreate')&&!cap.summary().closed,'F1_WATCHER_STOP_BEFORE_NEW_WORK');
      reader.resolve();const result=await cap.done;await joining;check(result.closed&&result.code==='PRIVACY_SESSION_SETUP_STOPPED'&&!result.appJoined&&!result.fdClosed&&!result.sessionSequenceObserved&&closes===1);safe(result);
    }finally{reader.resolve();}
  });
});
test('SESSION setup F1 synchronous next throw preserves known app and watcher closers without diagnostics or borrowed FD proof',async()=>{
  await withSetup({},async f=>{let sends=0,reads=0,privateReads=0;f.cfg.wire.send=async()=>{sends++;};
    f.cfg.wire.next=()=>{reads++;f.state.armed=true;throw new Proxy(raw(),{get(){privateReads++;throw raw();},getPrototypeOf(){privateReads++;throw raw();}});};
    const cap=f.open(),result=await cap.done;const joined=await cap.awaitClosed();
    check(sends===0&&reads===1&&privateReads===0&&f.state.appClosed&&f.state.watchClosed,'F1_THROW_CLOSES_KNOWN_SIBLINGS');
    check(result.closed&&joined.closed&&result.code==='PRIVACY_SESSION_SETUP_BOOTSTRAP'&&!result.fdClosed&&!result.sessionSequenceObserved&&!result.captureComplete&&!result.originalsVerified,'F1_NO_RETURNED_READER_OR_FD_CLOSURE_CLAIM');
    check(!f.events.includes('channelCreate')&&!f.events.includes('bootstrap')&&f.state.frames.length===0);safe(result);
  });
  check(tcpClosures.every(s=>s.verified),'F1_ALL_OWN_TCP_FIXTURES_CLOSED');
});
