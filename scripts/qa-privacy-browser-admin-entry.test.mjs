import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { __runPrivacyBrowserAdminEntry } from './qa-privacy-browser-admin-entry.mjs';
import { createPrivacyBrowserOriginals,installPrivacyBrowserNativeGuard } from './qa-privacy-browser-child.mjs';
import { root } from './qa-runtime.mjs';
import { __createPrivacyBrowserAdminSetup } from './qa-privacy-browser-admin-setup.mjs';
import { __openPreparedPrivacyBrowserAdminOwner } from './qa-privacy-browser-admin-owner.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { privacyAdminEnd } from './qa-privacy-admin-contract.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
const check=(v,label='ADMIN_ENTRY_CONTRACT')=>assert.ok(v,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
const id=n=>`${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const run='20261028120000000-'+id(1),hash='a'.repeat(64),nonce='Q'.repeat(43),secret='entry-private-password-fixture!';
function fixture(config={}){
  const runtime=new EventEmitter(),events=[],lines=[],capture=new PrivacyBrowserCapture(),context=new EventEmitter();let original,options,now=100,epoch=1000000,stop=false,callback,timer;
  context.pages=()=>[];context.close=async()=>context.emit('close');const attachment=capture.attach(context);
  context.emit('console',{args:()=>[],text:()=>config.sinkLeak?secret:'ordinary entry diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
  for(const [kind,value]of [['email','entry-admin@example.invalid'],['password',secret],['body',JSON.stringify({email:'entry-admin@example.invalid',password:secret})],['access','entry-access-fixture'],['refresh','entry-refresh-fixture'],['verification','v'.repeat(43)]])
    if(!config.partial||kind!=='body')capture.registerSecret(kind,value);
  Object.assign(runtime,{argv:['node','fixed-admin'],versions:{node:'24.14.1'},pid:100,connected:true,
    env:{CRM_QA_RUN_ID:run,CRM_QA_BUSINESS_OPERATION:id(2),CRM_QA_CONTROL_RESOURCE:id(3),CRM_QA_CONTROL_HASH:hash,PATH:'FAKE_PATH',DEBUG:'not-forwarded'},
    disconnect(){events.push('disconnect');runtime.connected=false;runtime.emit('disconnect');}});
  for(const channel of ['stdout','stderr'])runtime[channel]={write(text,done){lines.push({channel,text});events.push(text.includes('phase=BOUND')?'BOUND':text.includes('phase=CLOSED')?'CLOSED':'END');done?.();return true;}};
  const stdout=runtime.stdout.write,stderr=runtime.stderr.write;
  let init={schema:1,run,operation:id(2),nodeResource:id(3),jvmResource:id(4),caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',deadlineEpoch:1600000,receiptSha256:hash,actorId:id(5)};
  const summary={schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
    sequenceObserved:false,adminSequenceObserved:false,captureComplete:false,originalsVerified:false,fdClosed:false,standbyProbes:1,indexProbeObserved:true,counts:{browser:9,options:2,responses:11,functional:9,assertions:7,auxiliary:null},helperJavaHttp:null,
    appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true};
  const receiver={controlHash:hash,bootstrapAllowed:async()=>!stop,stopped:async()=>stop,close:async()=>{events.push('FDclose');}};
  const setup={done:Promise.resolve(),close:async()=>{events.push('setupClose');},awaitClosed:async()=>{if(config.barrier)await config.barrier.promise;await attachment.close();events.push('physical');},summary:()=>summary,nonceRef:()=>nonce,
    checkOriginals:()=>{events.push('checkOriginals');let ok=false;const s=capture.secretSummary();if(capture.captureSummary().sourceComplete&&Object.values(s.counts).every(v=>v>0)){
      if(!s.sealed)capture.sealSecrets();ok=capture.evaluate().state==='CLEAN'&&original.checkRegistry(capture);}
      summary.sequenceObserved=summary.adminSequenceObserved=summary.captureComplete=summary.originalsVerified=ok;return ok;}};
  let reads=0,wire,peerRead;
  runtime.send=(_value,done)=>done();
  const dep={originals:()=>{original=createPrivacyBrowserOriginals();return original;},messages:()=>{
    const genuine=privateMessages(runtime);wire={send:genuine.send,healthy:genuine.healthy,next:timeout=>{reads++;events.push(reads===1?'INITarmed':'PEERarmed');if(reads>1)peerRead=true;return genuine.next(timeout);}};return wire;},
    validate:async()=>{events.push('validate');if(config.validateWait)await config.validateWait.promise;runtime.emit('message',init);if(config.duplicate)runtime.emit('message',init);},
    receiver:async()=>{events.push('receiver');return receiver;},watch:(_receiver,onStop)=>{callback=onStop;let sealed=false;return {close:async()=>{sealed=true;events.push('watchJoin');},summary:()=>({sealed,pending:false,scheduled:!sealed,stopObserved:false,readFailed:false})};},
    browser:async()=>{events.push('receipt');return {executable:path.resolve('fake-pinned-admin.exe'),executableSha256:hash};},
    createSetup:value=>{options=value;events.push('setup');const waiting=wire.next(5000);runtime.emit('message',{});setup.done=waiting;return setup;},
    epoch:()=>epoch,now:()=>now,schedule:fn=>{timer=fn;return 7;},cancel:()=>events.push('timerCancelled')};
  return {runtime,dep,events,lines,capture,receiver,setup,summary,stdout,stderr,get originals(){return original;},get options(){return options;},get reads(){return reads;},get peerRead(){return peerRead;},
    get init(){return init;},set init(v){init=v;},clock:v=>{now=v;},epoch:v=>{epoch=v;},stop(){stop=true;callback?.();},expire:()=>timer?.(),
    end:()=>{const row=lines.find(l=>l.text.startsWith('CRM_QA_PRIVACY_ADMIN_END '));return row?privacyAdminEnd(JSON.parse(row.text.slice('CRM_QA_PRIVACY_ADMIN_END '.length))):null;}};
}
const start=f=>__runPrivacyBrowserAdminEntry(f.runtime,f.dep);
test('ADMIN entry is import safe fixed Node root control receipt SDK executable binding without PUBLIC routing',async()=>{
  const before=process.stdout.write;await import('./qa-privacy-browser-admin-entry.mjs');check(process.stdout.write===before);
  const source=await readFile(new URL('./qa-privacy-browser-admin-entry.mjs',import.meta.url),'utf8');
  check(source.includes("runtime.argv.length===2")&&source.includes("runtime.versions.node==='24.14.1'")&&source.includes('requireProcessEffectsActive()')
    &&source.includes('browserReceipt(frontend,cache,binding.receipt)')&&source.includes('readPrivacyBrowserControlReceipt(hash)')&&source.includes('retainPrivacyBrowserLifetime(run(process,native))'));
});
test('ADMIN entry genuine private IPC arms one INIT before validation and forwards same eleven setup references',async()=>{
  const f=fixture(),s=await start(f);check(f.events.indexOf('INITarmed')<f.events.indexOf('validate')&&f.reads===2&&f.peerRead);
  check(s.code==='OK'&&s.adminSequenceObserved&&s.captureComplete&&s.fdClosed&&s.originalsVerified&&f.runtime.exitCode===0&&f.capture.secretSummary().sealed);
  check(Object.keys(f.options).sort().join()==='actorId,admitEntry,browserConfig,deadlineEpoch,jvmResource,nodeResource,operation,originals,receiver,runId,wire');
  check(f.options.receiver===f.receiver&&f.options.originals===f.originals&&f.options.deadlineEpoch===f.init.deadlineEpoch&&f.options.browserConfig.env.DEBUG===undefined);
  check(!s.passed&&!s.controlPassed&&!s.privacyVerified&&s.c3==='INCOMPLETE'&&f.runtime.stdout.write===f.stdout&&f.runtime.stderr.write===f.stderr);
});
test('ADMIN entry full6 final checker follows original setup watcher IPC FD and wrapper EOF before one END',async()=>{
  const f=fixture();await start(f);const order=['physical','watchJoin','disconnect','FDclose','CLOSED','checkOriginals','END'].map(k=>f.events.indexOf(k));
  check(order.every((v,i)=>v>=0&&(!i||v>order[i-1]))&&f.end().counts.functional===9&&f.end().counts.assertions===7);
});
test('ADMIN entry rejects duplicate malformed or PUBLIC INIT without receipt or setup effects',async()=>{
  for(const mode of ['duplicate','extra','stage','numeric','same-resource']){const f=fixture({duplicate:mode==='duplicate'});
    if(mode==='extra')f.init={...f.init,extra:true};if(mode==='stage')f.init={...f.init,stage:'PUBLIC_AUTH_MAIL'};if(mode==='numeric')f.init={...f.init,deadlineEpoch:'1600000'};if(mode==='same-resource')f.init={...f.init,jvmResource:f.init.nodeResource};
    await start(f);check(!f.events.includes('receipt')&&!f.events.includes('setup')&&f.runtime.exitCode===1&&!f.end()?.adminSequenceObserved);}
});
test('ADMIN entry disconnect during receipt stays failed despite healthy empty IPC and later reconnect flag',async()=>{
  const f=fixture(),browser=f.dep.browser;f.dep.browser=async()=>{f.runtime.disconnect();f.runtime.connected=true;return browser();};await start(f);
  check(f.runtime.exitCode===1&&!f.events.includes('setup')&&!f.end().adminSequenceObserved);
});
test('ADMIN entry pre-receipt monotonic deadline and epoch regression cannot admit late setup',async()=>{
  for(const mode of ['expiry','regression','timer']){const f=fixture();f.dep.browser=async()=>{f.epoch(1);if(mode==='expiry')f.clock(600100);if(mode==='regression')f.clock(99);if(mode==='timer')f.expire();return {executable:path.resolve('fake.exe'),executableSha256:hash};};
    await start(f);check(f.runtime.exitCode===1&&!f.events.includes('setup')&&!f.end().adminSequenceObserved);}
});
test('ADMIN entry partial five classes sink or wrapper leaks cannot claim capture complete',async()=>{
  for(const mode of ['partial','sink','wrapper']){const f=fixture({partial:mode==='partial',sinkLeak:mode==='sink'}),create=f.dep.createSetup;
    if(mode==='wrapper')f.dep.createSetup=options=>{const s=create(options);f.runtime.stderr.write(secret);return s;};await start(f);
    check(f.runtime.exitCode===1&&!f.end().adminSequenceObserved&&!f.end().captureComplete&&!JSON.stringify(f.lines).includes(secret));}
});
test('ADMIN entry original close pending retains FD capture handlers until actual late settlement',async()=>{
  const wait=deferred(),f=fixture({barrier:wait});const work=start(f);while(!f.events.includes('setup'))await tick();await tick();
  check(!f.events.includes('FDclose')&&!f.end()&&f.runtime.stdout.write!==f.stdout);f.clock(600100);check(!f.options.admitEntry());wait.resolve();await work;
  check(f.end().fdClosed&&f.runtime.exitCode===1&&!f.end().adminSequenceObserved);
});
test('ADMIN entry watcher malformed summary retains close and prevents any false FD CLOSED or END',async()=>{
  const f=fixture(),closed=deferred();let closes=0,reads=0;f.dep.watch=()=>{const w={close:async()=>{closes++;closed.resolve();}};Object.defineProperty(w,'summary',{get(){reads++;throw new Error('PRIVATE_RAW');}});return w;};
  let done=false;void start(f).then(()=>{done=true;});await closed.promise;await tick();check(closes===1&&reads===0&&!done&&!f.events.includes('FDclose')&&!f.end());
});
test('ADMIN entry receiver and setup creators that do not return stay UNKNOWN without raw output',async()=>{
  for(const mode of ['receiver','setup']){const f=fixture(),entered=deferred();if(mode==='receiver')f.dep.receiver=async()=>{entered.resolve();throw new Error('PRIVATE_RAW');};
    else f.dep.createSetup=()=>{entered.resolve();throw new Error('PRIVATE_RAW');};let done=false;void start(f).then(()=>{done=true;});await entered.promise;await tick();
    check(!done&&!f.end()&&!f.events.includes('FDclose')&&f.runtime.stdout.write!==f.stdout&&!JSON.stringify(f.lines).includes('PRIVATE_RAW'));}
});
test('ADMIN entry checker crossing deadline denies nominal END and post END expiry changes exit without rewriting',async()=>{
  const f=fixture(),checkOriginal=f.setup.checkOriginals;f.setup.checkOriginals=()=>{const value=checkOriginal();f.clock(600100);return value;};await start(f);
  check(f.runtime.exitCode===1&&!f.end().adminSequenceObserved);
  const late=fixture(),write=late.runtime.stdout.write;late.runtime.stdout.write=function(text,done){if(text.startsWith('CRM_QA_PRIVACY_ADMIN_END '))late.clock(600100);return write.call(this,text,done);};await start(late);
  check(late.end().code==='OK'&&late.runtime.exitCode===1&&late.lines.filter(v=>v.text.startsWith('CRM_QA_PRIVACY_ADMIN_END ')).length===1);
});
test('ADMIN entry failed checker and invalid diagnostic never export payload or promote source flags',async()=>{
  const f=fixture();f.setup.checkOriginals=()=>false;await start(f);check(f.runtime.exitCode===1&&!f.end().adminSequenceObserved);
  const bad=fixture();bad.summary.adminDiagnostic={schema:1,stage:'PRIVATE_RAW',owner:null};await start(bad);check(!bad.end()&&bad.runtime.exitCode===1&&!JSON.stringify(bad.lines).includes('PRIVATE_RAW'));
  const optimistic=fixture();optimistic.setup.checkOriginals=()=>true;await start(optimistic);check(optimistic.runtime.exitCode===1&&!optimistic.end()?.adminSequenceObserved,'NO_TRUE_CHECKER_WITHOUT_CURRENT_SOURCE_FLAGS');
});
test('ADMIN entry composes genuine setup owner core broker Remember and full6 collector through explicit fake product IO',async()=>{
  const f=fixture(),origin='http://127.0.0.1:14567',apiOrigin='http://127.0.0.1:14568',admin={email:'entry-admin@example.invalid',password:secret},account={username:'EntryFixture',password:'Entry-created-fixture!',name:'Prueba',lastname:'Entry',email:'entry-created@example.invalid'};
  const body=JSON.stringify(admin),access='entry-access-fixture',refresh='entry-refresh-fixture',old='v'.repeat(43),replacement='n'.repeat(43),http=new EventEmitter(),context=new EventEmitter(),capture=new PrivacyBrowserCapture();
  context.pages=()=>[];context.close=async()=>context.emit('close');const attachment=capture.attach(context);
  context.emit('console',{args:()=>[],text:()=> 'ordinary complete stack diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
  let route='',email='',modal=false,dom='',resends=0,verifies=0,clock=0,last,channelClosed=false,appClosed=false,browserClosed=false,enumeration,closeWork,guard,child,admitApi,afterBrowserClosed;
  const requests=[],registerCounts=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(k=>[k,0]));
  const response=(endpoint,status,bodyValue)=>{const request={url:()=>apiOrigin+endpoint,method:()=> 'POST',postData:()=>body};http.emit('request',request);http.emit('response',{url:request.url,request:()=>request,status:()=>status,json:async()=>bodyValue});};
  const invalid='El enlace de confirmación no es válido o ya venció',resend='Si la cuenta puede confirmarse, recibirás un nuevo correo.';
  const button=name=>({async click(){if(name==='Iniciar Sesión'){if(email===admin.email){route='/dashboard/usuarios';response('/api/auth/login',200,{access,refresh,role:'ADMIN'});}
    else response('/api/auth/login',403,{status:403,code:'EMAIL_NOT_VERIFIED',message:'La dirección de email todavía no fue confirmada',errors:{}});}
    else if(name==='Nuevo Usuario')modal=true;else if(name==='Crear Usuario'){modal=false;const {password,...fields}=account;response('/api/users',201,{id:'fake-id',...fields,role:'USER',enabled:true,createdAt:null,updatedAt:null});}
    else if(name==='Cerrar sesión'){route='/iniciar-sesion';response('/api/auth/logout',204,{});}else if(name==='Reenviar correo de confirmación'){if(++resends===2)check(clock===61);response('/api/auth/resend-verification',200,{message:resend});}}});
  const locator=selector=>({async fill(v){if(selector.includes('email'))email=v;},async waitFor(){},async textContent(){return selector.includes('status')?resend:invalid;},async count(){return dom==='success'?1:0;}});
  const buttonLocator=(role,settings,names)=>{check(role==='button'&&settings===undefined,'ROLE_ONLY_NO_NAME');return {filter(value){
    check(Object.keys(value).join()==='hasText'&&value.hasText instanceof RegExp&&value.hasText.flags===''&&value.hasText.source.startsWith('^\\s*')&&value.hasText.source.endsWith('\\s*$'),'ANCHORED_DOM_LABEL');
    const matches=names.filter(name=>value.hasText.test('\n '+name.replaceAll(' ',' \n ')+' '));check(matches.length===1&&!value.hasText.test('No '+matches[0])&&!value.hasText.test(matches[0]+' extra'),'ONLY_SOURCE_LABEL');
    return {async click(args){check(matches.length===1&&args.timeout===15000,'SDK_STRICT_CLICK_BOUND');await button(matches[0]).click(args);}};}};};
  const form={locator,getByRole:(role,s)=>buttonLocator(role,s,['Crear Usuario']),async waitFor(s){check(modal===(s.state==='visible'));}};
  const page={on:(...args)=>http.on(...args),off:(...args)=>http.off(...args),locator,getByRole:(role,s)=>role==='dialog'?form:role==='heading'?{async waitFor(){check(dom==='success');},async count(){return dom==='success'?1:0;}}:buttonLocator(role,s,['Iniciar Sesión','Nuevo Usuario','Cerrar sesión','Reenviar correo de confirmación']),
    async waitForURL(v){check(v===origin+route);},async goto(v){route=new URL(v).pathname;if(route==='/verificar-email'){verifies++;if(verifies===1){dom='error';response('/api/auth/verify-email',400,{status:400,code:'EMAIL_VERIFICATION_FAILED',message:invalid,errors:{}});}
      else{dom='success';response('/api/auth/verify-email',200,{message:'Correo confirmado. Ya podés iniciar sesión.'});}}}};
  const javaWire={send:async frame=>{last=frame;requests.push(frame);},next:async()=>{if(!last.op)return {schema:1,ok:true,caseId:'AUTH_MAIL',source:'ADMIN',admin,account,apiOrigin};
    if(last.op==='register-known'){registerCounts[last.kind]++;return {schema:1,ok:true,seq:last.seq,kind:last.kind,counts:{...registerCounts}};}
    if(last.action==='advance-resend-cooldown')clock+=61;return {schema:1,ok:true,seq:last.seq,action:last.action,...(['mail','replacement-mail'].includes(last.action)?{mail:{to:account.email,url:origin+'/verificar-email?token='+(last.action==='mail'?old:replacement)}}:{})};},healthy:()=>!channelClosed};
  f.runtime.send=(frame,done)=>{f.runtime.emit('message',{schema:1,run:f.init.run,operation:f.init.operation,nodeResource:f.init.nodeResource,jvmResource:f.init.jvmResource,caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',port:14569,session:id(6)});done();};
  f.dep.createSetup=options=>{
    const originals=options.originals,files={summary:()=>({code:'OK',openDirs:0,uncertainDirs:0}),enumerate:()=>enumeration??=Promise.resolve({schema:1,scopes:[0,0],unexpectedFiles:0,links:0,identityChanges:0,complete:true})};
    const app={ready:Promise.resolve(),origin:()=>origin,async build(api){check(api===apiOrigin&&await admitApi(api));const worker=new EventEmitter();worker.stdout=new EventEmitter();worker.stderr=new EventEmitter();
      const b=originals.startBuilder(()=>worker);await b.ready;worker.emit('exit',0);worker.stdout.emit('end');worker.stderr.emit('end');await b.settlement;},close:async()=>{appClosed=true;},awaitClosed:async()=>{appClosed=true;},summary:()=>({code:'OK',closed:appClosed})};
    const reference=(a,r,o)=>{check(a===app&&r===options.runId&&o===originals);return {ready:app.ready,probe:async()=>{},check:async()=>true,origins:()=>({origin,apiOrigin}),actorParent:()=>path.join(root,'reports','privacy-browser',options.runId)};};
    const channel={ready:Promise.resolve(),wire:()=>javaWire,close:async()=>{channelClosed=true;},awaitClosed:async()=>{channelClosed=true;},endIncomplete:async()=>{check(await afterBrowserClosed());channelClosed=true;},
      summary:()=>({schema:1,scope:'OWN_NODE_CHANNEL_ONLY',code:channelClosed?'CLOSED_EARLY':'OK',attempted:true,socketObserved:true,creationUnknown:false,connected:true,pending:false,transactionPending:false,
        socketClosed:channelClosed,peerEnded:channelClosed,writeFinished:channelClosed,hadError:false,terminalAck:false,complete:false,source:{schema:1,ended:channelClosed,failed:false,queuedCount:0,bufferedBytes:0,pendingRead:false}})};
    return __createPrivacyBrowserAdminSetup(options,{now:f.dep.now,epoch:f.dep.epoch,watch:()=>{let sealed=false;return {close:async()=>{sealed=true;},summary:()=>({sealed,pending:false,scheduled:!sealed,stopObserved:false,readFailed:false})};},
      createApplication:cfg=>{admitApi=cfg.admitApi;return app;},probe:async()=>{},applicationReference:reference,createChannel:cfg=>{afterBrowserClosed=cfg.afterBrowserClosed;return channel;},
      openOwner:cfg=>__openPreparedPrivacyBrowserAdminOwner(cfg,{applicationReference:reference,prepareFiles:async()=>files,openBrowser:browserCfg=>{
        class Child extends EventEmitter{constructor(){super();this.stdout=new EventEmitter();this.stderr=new EventEmitter();}kill(){}}
        const cp={ChildProcess:Child,spawn:()=>new Child(),...Object.fromEntries(['exec','execFile','fork','spawnSync','execSync','execFileSync'].map(k=>[k,()=>{}]))};
        guard=installPrivacyBrowserNativeGuard({childProcess:cp,workerThreads:{Worker:class{}},runtimeProcess:{kill(){}},capture:browserCfg.outputCapture,executable:'FAKE',syncExports(){}});child=cp.spawn('FAKE',[],{stdio:'pipe'});
        const close=()=>closeWork??=(async()=>{await attachment.close();child.stdout.emit('end');child.stderr.emit('end');child.emit('exit',0);child.emit('close',0);await guard.awaitSettlement();guard.restore();browserClosed=true;})();
        return {ready:Promise.resolve(),page:()=>page,capture:()=>capture,drain:()=>attachment.drain(),close,awaitClosed:close,checkArtifacts:()=>capture.checkPrivacyArtifacts(files.enumerate),summary:()=>({code:'OK',closeSettled:browserClosed,environmentRestored:true,guard:guard.summary()})};}})});
  };
  const result=await start(f);check(result.code==='OK'&&result.fdClosed&&result.captureComplete&&result.originalsVerified&&result.adminSequenceObserved&&f.runtime.exitCode===0,'REAL_ENTRY_SETUP_OWNER_CORE_COMPOSITION');
  check(requests.length===19&&requests.filter(frame=>frame.op==='register-known').length===9&&registerCounts.BODY===1&&result.counts.functional===9&&result.counts.assertions===7
    &&capture.secretSummary().sealed&&f.originals.summary().builderComplete&&f.originals.summary().browserStdoutEof,'FULL6_ORIGINAL_SOURCES_AND_PREFIX');
});
