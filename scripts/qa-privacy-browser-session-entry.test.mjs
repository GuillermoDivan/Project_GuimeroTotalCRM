import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { __runPrivacyBrowserSessionEntry,runPrivacyBrowserSessionEntry,__runPrivacyBrowserContactEntry } from './qa-privacy-browser-session-entry.mjs';
import { createPrivacyBrowserOriginals } from './qa-privacy-browser-child.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { privacySessionEnd,privacySessionSetupSource,privacySessionSource } from './qa-privacy-session-contract.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

// Entry/private IPC/Capture/registry/collector genuine. Runtime/PID/FD/watch/SDK/receipt/setup and
// all app/Java/browser/HTTP sources below are explicit FAKE contracts, not OS/SESSION provenance or R10.
const check=(ok,label='SESSION_ENTRY_FIXTURE')=>assert.ok(ok,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
async function pending(work){let done=false;void work.then(()=>{done=true;},()=>{done=true;});await tick();check(!done,'ENTRY_ORIGINAL_PENDING');}
async function until(fn){const end=performance.now()+1000;while(!fn()){check(performance.now()<end,'ENTRY_FINITE_OBSERVATION');await tick();}}
const id=n=>`${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const run='20261031100000000-'+id(1),hash='a'.repeat(64),nonce='Q'.repeat(43),email='session-entry@example.invalid',password='Session-entry-private-correct!',negative='Session-entry-private-negative!';
const body=JSON.stringify({email,password:negative}),a1='session-entry-access-original-one',r1='session-entry-refresh-original-one',a2='session-entry-access-original-two',r2='session-entry-refresh-original-two',verification='V'.repeat(48);
const secrets=[email,password,negative,body,a1,r1,a2,r2,verification,nonce],raw=()=>new Error(secrets.join(' ')),safe=value=>check(secrets.every(s=>!JSON.stringify(value).includes(s)),'NO_PRIVATE_DIAGNOSTICS');
const fixtures=[];afterEach(async()=>{for(const f of fixtures.splice(0)){await f.releaseFake();check(f.capture.captureSummary().pending===0,'FIXTURE_CAPTURE_JOINED');}});
function fixture(config={}){
  const runtime=new EventEmitter(),events=[],lines=[],capture=new PrivacyBrowserCapture(),context=new EventEmitter();let original,options,wire,now=100,epoch=1000000,stopped=false,onStop,timer,reads=0,setupClose,watchClose;
  context.pages=()=>[];context.close=async()=>context.emit('close');const attachment=capture.attach(context);
  if(!config.noSink)context.emit('console',{args:()=>[],text:()=>config.sinkLeak?body:'ordinary SESSION entry diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
  for(const [kind,value]of [['email',email],['password',password],['password',negative],['body',body],['verification',verification],['access',a1],['refresh',r1],['access',a2],['refresh',r2]])
    if(kind!==config.missingKind)capture.registerSecret(kind,value);
  Object.assign(runtime,{argv:['node','fixed-session-entry'],versions:{node:'24.14.1'},pid:100,connected:true,
    env:{CRM_QA_RUN_ID:run,CRM_QA_BUSINESS_OPERATION:id(2),CRM_QA_CONTROL_RESOURCE:id(3),CRM_QA_CONTROL_HASH:hash,PATH:'FAKE_PATH',DEBUG:'not-forwarded',NODE_OPTIONS:'not-forwarded'},
    disconnect(){events.push('disconnect');runtime.connected=false;runtime.emit('disconnect');}});
  const write=(channel,text,callback)=>{const kind=text.includes('phase=BOUND')?'BOUND':text.includes('phase=CLOSED')?'CLOSED':text.startsWith('CRM_QA_PRIVACY_SESSION_SOURCE ')?'SOURCE':'END';events.push(kind);lines.push({channel,text});
    if(config.onWrite)config.onWrite(kind,f,callback);else callback?.();return true;};
  for(const c of ['stdout','stderr'])runtime[c]={write(text,encoding,callback){return write(c,text,typeof encoding==='function'?encoding:callback);}};
  const stdout=runtime.stdout.write,stderr=runtime.stderr.write;
  let init={schema:1,run,operation:id(2),nodeResource:id(3),jvmResource:id(4),caseId:'SESSION',stage:'USER_SESSION',deadlineEpoch:1600000,receiptSha256:hash,actorId:id(5)};
  const summary={schema:1,scope:'OWNED_USER_SESSION_PARTIAL',caseId:'SESSION',stage:'USER_SESSION',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
    sequenceObserved:false,sessionSequenceObserved:false,captureComplete:false,originalsVerified:false,fdClosed:false,standbyProbes:1,indexProbeObserved:true,counts:{browser:8,options:2,responses:10,functional:6,assertions:4,auxiliary:null},helperJavaHttp:null,
    appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true};
  const receiver={controlHash:hash,bootstrapAllowed:async()=>!stopped,stopped:async()=>stopped,async close(){events.push('FDclose:start');if(config.fdWait)await config.fdWait.promise;if(config.fdError)throw raw();events.push('FDclose');}};
  const setup={done:config.doneWait?.promise??Promise.resolve(),close:()=>setupClose??=(async()=>{events.push('setupClose');})(),
    async awaitClosed(){events.push('setupJoin:start');if(config.joinWait)await config.joinWait.promise;if(config.joinError)throw raw();await attachment.close();events.push('physical');},
    summary:()=>summary,nonceRef:()=>{events.push('nonce');return nonce;},
    checkOriginals(){events.push('checkOriginals');const s=capture.secretSummary(),source=capture.captureSummary();let ok=false;
      if(source.state==='FROZEN'&&source.sourceComplete&&source.pending===0&&Object.values(s.counts).every(n=>n>0)){
        if(!s.sealed)capture.sealSecrets();ok=capture.evaluate().state==='CLEAN'&&original.checkRegistry(capture);}
      summary.sequenceObserved=summary.sessionSequenceObserved=summary.captureComplete=summary.originalsVerified=ok;
       if(config.afterCheck)config.afterCheck(f);return ok;},
    sourceObservation(){events.push('sourceObservation');assert.ok(summary.originalsVerified);const s=capture.secretSummary(),c=capture.captureSummary(),e=capture.evaluate();assert.ok(original.checkRegistry(capture));
      if(config.onObserve)config.onObserve(f);return privacySessionSetupSource({schema:1,collectorLocation:'OWNER',collectorInvokedInOwner:true,collectorVerifiedInOwner:true,collectorDirectlyAvailableInRoot:false,captureState:c.state,pending:c.pending,sealed:s.sealed,evaluation:e.state,captureSafe:e.captureSafe,sourceComplete:c.sourceComplete,...Object.fromEntries(Object.entries(s.counts).map(([k,v])=>[k.toUpperCase(),v])),registrations:s.values,captureEvents:e.events,captureBytes:e.bytes,checkerCalls:1,appClosed:true,channelClosed:true,watcherClosed:true,probesClosed:true,peerReaderJoined:true});}};
  runtime.send=(_value,callback)=>callback?.();
  const dep={originals:()=>{original=createPrivacyBrowserOriginals();return original;},messages:()=>{const actual=privateMessages(runtime);wire={send:actual.send,healthy:actual.healthy,next:ms=>{reads++;events.push(reads===1?'INITarmed':'PEERarmed');return actual.next(ms);}};return wire;},
    validate:async()=>{events.push('validate');if(config.validateWait)await config.validateWait.promise;runtime.emit('message',init);if(config.duplicate)runtime.emit('message',init);},
    receiver:async()=>{events.push('receiver');if(config.receiverWait)await config.receiverWait.promise;if(config.receiverError)throw raw();return receiver;},
    watch:(_receiver,callback)=>{events.push('watch');onStop=callback;return {close:()=>watchClose??=(async()=>{events.push('watchClose:start');if(config.watchWait)await config.watchWait.promise;if(config.watchError)throw raw();events.push('watchJoin');})(),
      summary:()=>({sealed:true,pending:false,scheduled:false,stopObserved:false,readFailed:false})};},
    browser:async()=>{events.push('receipt');if(config.receiptWait)await config.receiptWait.promise;if(config.receiptError)throw raw();return {executable:path.resolve('fake-pinned-session.exe'),executableSha256:hash};},
    createSetup:value=>{events.push('setup');options=value;if(config.setupError)throw raw();const create=()=>{const incoming=wire.next(5000);runtime.emit('message',{});if(!config.doneWait)setup.done=incoming;return setup;};return config.setupWait?config.setupWait.promise.then(create):create();},
    now:()=>now,epoch:()=>epoch,schedule:callback=>{timer=callback;return 7;},cancel:()=>{events.push('timerCancelled');if(config.onCancel)config.onCancel(f);}};
  const f={runtime,dep,events,lines,capture,attachment,setup,receiver,summary,stdout,stderr,get originals(){return original;},get options(){return options;},get wire(){return wire;},get reads(){return reads;},get init(){return init;},set init(v){init=v;},
    clock:v=>{now=v;},epoch:v=>{epoch=v;},stop(){stopped=true;onStop?.();},expire:()=>timer?.(),emitInit(){runtime.emit('message',init);},
    end:()=>{const row=lines.find(v=>v.text.startsWith('CRM_QA_PRIVACY_SESSION_END '));return row?privacySessionEnd(JSON.parse(row.text.slice('CRM_QA_PRIVACY_SESSION_END '.length))):undefined;},
    async releaseFake(){await attachment.close();},start(){const work=__runPrivacyBrowserSessionEntry(runtime,dep);void work.catch(()=>{});return work;}};
  fixtures.push(f);return f;
}

test('SESSION entry import inert fixed explicit main source guards receipts and no runtime or parent JVM proof selection',async()=>{
  const before=process.stdout.write,module=await import('./qa-privacy-browser-session-entry.mjs?inert');check(process.stdout.write===before&&Object.keys(module).sort().join()==='__runPrivacyBrowserContactEntry,__runPrivacyBrowserSessionEntry,runPrivacyBrowserContactEntry,runPrivacyBrowserSessionEntry'&&typeof runPrivacyBrowserSessionEntry==='function');
  const s=await readFile(new URL('./qa-privacy-browser-session-entry.mjs',import.meta.url),'utf8');check(s.includes("runtime.argv.length===2")&&s.includes("runtime.versions.node==='24.14.1'")&&s.includes('requireProcessEffectsActive()')&&s.includes('browserReceipt(frontend,cache,binding.receipt)')&&s.includes('readPrivacyBrowserControlReceipt(hash)')&&s.includes('retainPrivacyBrowserLifetime(run(process,native))')&&s.includes('===fileURLToPath(import.meta.url)'));
  check(!/checkPublic|ADMIN_AUTH_MAIL|PUBLIC_AUTH_MAIL|privacySetupJvmBinding|spawn\(/.test(s),'NO_BORROWED_JVM_AUTHORITY');
});
test('SESSION entry genuine IPC collector and registry model returns one matching partial END only after original closures',async()=>{
  const f=fixture(),s=await f.start();check(f.events.indexOf('INITarmed')<f.events.indexOf('validate')&&f.reads===2&&f.runtime.exitCode===0&&s.code==='OK'&&s.sequenceObserved&&s.sessionSequenceObserved&&s.fdClosed&&s.captureComplete&&s.originalsVerified);
  check(JSON.stringify(s)===JSON.stringify(f.end())&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_END ')).length===1&&f.capture.secretSummary().sealed&&f.capture.secretSummary().values===9);
  check(s.counts.functional===6&&s.counts.assertions===4&&s.helperJavaHttp===null&&!s.passed&&!s.controlPassed&&!s.privacyVerified&&s.c3==='INCOMPLETE');safe(s);
});
test('SESSION entry source witness is one safe finite line after CLOSED and before END with exact source identities',async()=>{
  const f=fixture(),s=await f.start();check(s.code==='OK');const lines=f.lines.filter(v=>v.text.startsWith('CRM_QA_PRIVACY_SESSION_SOURCE '));check(lines.length===1&&f.events.indexOf('CLOSED')<f.events.indexOf('SOURCE')&&f.events.indexOf('SOURCE')<f.events.indexOf('END'));
  const w=privacySessionSource(JSON.parse(lines[0].text.slice('CRM_QA_PRIVACY_SESSION_SOURCE '.length)),{run,operation:id(2),nodeResource:id(3),jvmResource:id(4),receiver:100});check(w.BODY===1&&w.collectorVerifiedInOwner&&w.entryFdClosed&&w.entryWatcherClosed&&w.ipcDisconnected);safe(w);check(f.lines.every(l=>secrets.every(v=>!l.text.includes(v))));
});
test('SESSION entry SOURCE write late stop failure and source substitution revoke before END with no repaired witness',async()=>{
  for(const mode of ['stop','write','method']){const f=fixture({onWrite:(kind,f,done)=>{if(kind==='SOURCE'){if(mode==='stop')f.stop();if(mode==='method')f.setup.sourceObservation=()=>({collectorVerifiedInOwner:true});}done?.(kind==='SOURCE'&&mode==='write'?raw():undefined);}}),s=await f.start();check(f.runtime.exitCode===1&&!s.sessionSequenceObserved&&f.end().code!=='OK'&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_SOURCE ')).length===1&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_END ')).length===1);safe(s);}
});
test('SESSION entry source witness is absent for incomplete owner and callbacks after END cannot repair historical SOURCE or END',async()=>{
  const missing=fixture({missingKind:'body'});await missing.start();check(!missing.lines.some(v=>v.text.startsWith('CRM_QA_PRIVACY_SESSION_SOURCE ')));
  for(const mode of ['END','cancel']){const f=fixture({onWrite:(kind,f,done)=>{if(kind==='END'&&mode==='END')f.stop();done?.();},onCancel:f=>{if(mode==='cancel')f.setup.sourceObservation=()=>{throw raw();};}}),s=await f.start();check(f.runtime.exitCode===1&&!s.sessionSequenceObserved&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_SOURCE ')).length===1&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_END ')).length===1);}
});
test('SESSION entry forwards exactly eleven original setup fields and only pinned allowlisted browser environment',async()=>{
  const f=fixture();await f.start();check(Object.keys(f.options).sort().join()==='actorId,admitEntry,browserConfig,deadlineEpoch,jvmResource,nodeResource,operation,originals,receiver,runId,wire');
  check(f.options.receiver===f.receiver&&f.options.wire===f.wire&&f.options.originals===f.originals&&f.options.deadlineEpoch===f.init.deadlineEpoch&&f.options.actorId===f.init.actorId&&f.options.browserConfig.env.DEBUG===undefined&&f.options.browserConfig.env.NODE_OPTIONS===undefined&&Object.isFrozen(f.options.browserConfig.env));
});
test('SESSION entry full6 fresh checker follows setup watcher IPC FD CLOSED and wrapper EOF and restores original writers',async()=>{
  const f=fixture(),checkOriginal=f.setup.checkOriginals;f.setup.checkOriginals=()=>{check(f.events.includes('FDclose')&&f.events.includes('CLOSED')&&f.runtime.connected===false&&f.originals.summary().wrapperStdoutEof&&f.originals.summary().wrapperStderrEof,'CHECK_SOURCE_ORDER');return checkOriginal();};
  await f.start();const order=['physical','watchJoin','disconnect','FDclose','CLOSED','checkOriginals','END'].map(k=>f.events.indexOf(k));check(order.every((v,i)=>v>=0&&(!i||v>order[i-1]))&&f.runtime.stdout.write===f.stdout&&f.runtime.stderr.write===f.stderr);
  for(const l of f.lines.filter(l=>l.text.startsWith('CRM_QA_CONTROL ')))check(l.text.includes('receiver=100')&&l.text.includes('resource='+id(3))&&l.text.includes('controlHash='+hash),'SOURCE_CONTROL_ACK');
});
test('SESSION entry INIT shape identities SESSION tags deadline and receipt hash reject before SDK or setup',async()=>{
  for(const delta of [{caseId:'AUTH_MAIL'},{stage:'ADMIN_AUTH_MAIL'},{stage:'PUBLIC_AUTH_MAIL'},{stage:'USER_SESSION '},{run:'bad'},{operation:id(6)},{nodeResource:id(6)},{jvmResource:id(3)},{jvmResource:'bad'},{actorId:'../escape'},{receiptSha256:'bad'},{deadlineEpoch:'1600000'},{deadlineEpoch:1000000},{deadlineEpoch:1600001},{extra:true},{nonce}]){
    const f=fixture();f.init={...f.init,...delta};const s=await f.start();check(!f.events.includes('receipt')&&!f.events.includes('setup')&&f.runtime.exitCode===1&&!s?.sessionSequenceObserved);safe(s);}
});
test('SESSION entry duplicate extra IPC Proxy and accessor INIT cannot mint sources or execute private getters',async()=>{
  for(const mode of ['duplicate','extra','proxy','getter']){const f=fixture({duplicate:mode==='duplicate'});let reads=0;
    if(mode==='proxy')f.init=new Proxy(f.init,{ownKeys(){reads++;throw raw();}});if(mode==='getter')Object.defineProperty(f.init,'actorId',{get(){reads++;throw raw();}});
    // These non-JSON values enter through the explicit FAKE message seam: real IPC's JSON writer is a different boundary.
    if(mode==='proxy'||mode==='getter')f.dep.messages=()=>({send:async()=>{},healthy:()=>true,next:()=>Promise.resolve(f.init)});
    if(mode==='extra'){const validate=f.dep.validate;f.dep.validate=async()=>{await validate();f.runtime.emit('message',{});f.runtime.emit('message',{});};}
    await f.start();check(reads===0&&f.runtime.exitCode===1&&!f.events.includes('setup')&&!f.end()?.sessionSequenceObserved);}
});
test('SESSION entry current original runtime identity header hash PID and callback descriptors cannot be replaced',async()=>{
  for(const mode of ['hash','resource','pid','wire','receiver']){const f=fixture(),browser=f.dep.browser;f.dep.browser=async()=>{const b=await browser();if(mode==='hash')f.receiver.controlHash='b'.repeat(64);if(mode==='resource')f.runtime.env.CRM_QA_CONTROL_RESOURCE=id(7);if(mode==='pid')f.runtime.pid=101;
      if(mode==='wire')f.wire.healthy=()=>true;if(mode==='receiver')f.receiver.stopped=async()=>false;return b;};const s=await f.start();check(f.runtime.exitCode===1&&!f.events.includes('setup')&&!s?.sessionSequenceObserved);}
});
test('SESSION entry missing BODY verification or empty capture never authorizes a full original checker verdict',async()=>{
  for(const config of [{missingKind:'body'},{missingKind:'verification'},{noSink:true}]){const f=fixture(config),s=await f.start();check(f.runtime.exitCode===1&&!s.sessionSequenceObserved&&!s.captureComplete);if(config.missingKind)check(!f.capture.secretSummary().sealed);}
});
test('SESSION entry actual RAM sink wrapper and nonce contamination reject before projection without value output',async()=>{
  for(const mode of ['sink','wrapper','nonce']){const f=fixture({sinkLeak:mode==='sink'}),create=f.dep.createSetup;if(mode!=='sink')f.dep.createSetup=value=>{const s=create(value);f.runtime.stderr.write(mode==='nonce'?nonce:body);return s;};
    const s=await f.start();check(f.runtime.exitCode===1&&!s.sessionSequenceObserved&&!s.captureComplete&&f.lines.every(l=>secrets.every(v=>!l.text.includes(v))));safe(s);}
});
test('SESSION entry STOP while original validation is pending waits it and admits no receiver or SDK afterward',async()=>{
  const wait=deferred(),f=fixture({validateWait:wait}),work=f.start();await until(()=>f.events.includes('validate'));f.runtime.disconnect();await pending(work);check(!f.events.includes('receiver'));wait.resolve();const s=await work;check(f.runtime.exitCode===1&&!f.events.includes('receiver')&&!s.sessionSequenceObserved);
});
test('SESSION entry STOP during late receiver creation retains original close before any watcher receipt or setup',async()=>{
  const wait=deferred(),f=fixture({receiverWait:wait}),work=f.start();await until(()=>f.events.includes('receiver'));f.runtime.disconnect();await pending(work);check(!f.events.includes('FDclose'));wait.resolve();const s=await work;check(f.events.includes('FDclose')&&!f.events.includes('watch')&&!f.events.includes('receipt')&&s.fdClosed&&!s.sessionSequenceObserved);
});
test('SESSION entry STOP during receipt waits the original read and refuses all later setup work',async()=>{
  const wait=deferred(),f=fixture({receiptWait:wait}),work=f.start();await until(()=>f.events.includes('receipt'));f.stop();await pending(work);wait.resolve();const s=await work;check(f.runtime.exitCode===1&&!f.events.includes('setup')&&s.fdClosed&&!s.sessionSequenceObserved);
});
test('SESSION entry STOP during late setup return retains closers and never invokes nonce or checker after cancellation',async()=>{
  const wait=deferred(),f=fixture({setupWait:wait}),work=f.start();await until(()=>f.events.includes('setup'));f.stop();await pending(work);wait.resolve();const s=await work;check(f.events.includes('physical')&&!f.events.includes('nonce')&&!f.events.includes('checkOriginals')&&f.runtime.exitCode===1&&!s.sessionSequenceObserved);
});
test('SESSION entry pending original setup done and physical join cannot be cleared by flags or STOP',async()=>{
  for(const kind of ['done','join']){const wait=deferred(),f=fixture(kind==='done'?{doneWait:wait}:{joinWait:wait}),work=f.start();await until(()=>f.events.includes(kind==='done'?'setup':'setupJoin:start'));f.stop();await pending(work);
    check(!f.events.includes('FDclose')&&!f.end()&&f.runtime.stdout.write!==f.stdout);wait.resolve();const s=await work;check(s.fdClosed&&f.runtime.exitCode===1&&!s.sessionSequenceObserved);}
});
test('SESSION entry original watcher and FD close await their own promises before CLOSED ACK checker or END',async()=>{
  for(const kind of ['watch','fd']){const wait=deferred(),f=fixture(kind==='watch'?{watchWait:wait}:{fdWait:wait}),work=f.start();await until(()=>f.events.includes(kind==='watch'?'watchClose:start':'FDclose:start'));await pending(work);check(!f.events.includes('CLOSED')&&!f.events.includes('checkOriginals')&&!f.end());wait.resolve();const s=await work;check(s.code==='OK'&&s.fdClosed);}
});
test('SESSION entry unreturned receiver receipt or setup creator preserves UNKNOWN without fake FD CLOSED or END',async()=>{
  for(const config of [{receiverError:true},{receiptError:true},{setupError:true}]){const f=fixture(config),work=f.start();await until(()=>f.events.includes(config.receiverError?'receiver':config.receiptError?'receipt':'setup'));await pending(work);
    check(!f.end()&&!f.events.includes('FDclose')&&f.runtime.stdout.write!==f.stdout&&f.lines.every(l=>secrets.every(v=>!l.text.includes(v))));}
});
test('SESSION entry malformed watcher methods retain original closer but never adopt optimistic reader metadata',async()=>{
  const wait=deferred(),f=fixture();let reads=0,closes=0;f.dep.watch=()=>{const w={close(){closes++;return wait.promise;}};Object.defineProperty(w,'summary',{get(){reads++;throw raw();}});return w;};
  const work=f.start();await until(()=>closes===1);await pending(work);wait.resolve();await pending(work);check(reads===0&&!f.events.includes('FDclose')&&!f.end());
});
test('SESSION entry rejected setup watcher or FD close retains lifetime uncertainty despite independent fixture cleanup',async()=>{
  for(const config of [{joinError:true},{watchError:true},{fdError:true}]){const f=fixture(config),work=f.start();await until(()=>f.events.includes(config.joinError?'setupJoin:start':config.watchError?'watchClose:start':'FDclose:start'));await pending(work);await f.releaseFake();await pending(work);check(!f.end()&&!f.events.includes('checkOriginals'));}
});
test('SESSION entry last checker source fault and STOP revoke both leaf flags even after a prior true result',async()=>{
  for(const mode of ['expiry','stop','collector']){const f=fixture({afterCheck:f=>{if(mode==='expiry')f.clock(600100);if(mode==='stop')f.stop();if(mode==='collector')try{f.originals.writeWrapper('stderr',a1);}catch{}}}),s=await f.start();
    check(f.runtime.exitCode===1&&s.code!=='OK'&&!s.sequenceObserved&&!s.sessionSequenceObserved&&!s.originalsVerified&&!s.captureComplete);safe(s);}
});
test('SESSION entry END write STOP failure and final timer cancellation expiry never repair a second END or return positive',async()=>{
  for(const mode of ['stop','failure','cancel']){const f=fixture({onWrite:(kind,f,done)=>{if(kind==='END'&&mode==='stop')f.clock(600100);done?.(kind==='END'&&mode==='failure'?raw():undefined);},onCancel:f=>{if(mode==='cancel')f.clock(600100);}}),s=await f.start();
    check(f.runtime.exitCode===1&&s.code!=='OK'&&!s.sequenceObserved&&!s.sessionSequenceObserved&&!s.originalsVerified&&!s.captureComplete&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_END ')).length===1);safe(s);}
});
test('SESSION entry monotonic deadline regression unsupported receipt shapes and environment accessors deny new effects',async()=>{
  for(const mode of ['expiry','regression','timer','relative','hash','env']){const f=fixture(),browser=f.dep.browser;let reads=0;f.dep.browser=async()=>{const pinned=await browser();if(mode==='expiry')f.clock(600100);if(mode==='regression')f.clock(99);if(mode==='timer')f.expire();if(mode==='relative')return {...pinned,executable:'relative.exe'};if(mode==='hash')return {...pinned,executableSha256:'bad'};if(mode==='env')Object.defineProperty(f.runtime.env,'PATH',{get(){reads++;throw raw();}});return pinned;};
    const s=await f.start();check(reads===0&&f.runtime.exitCode===1&&!f.events.includes('setup')&&!s?.sessionSequenceObserved);}
});
test('SESSION entry a true fake checker without source flags invalid diagnostic or count inflation cannot be accepted',async()=>{
  for(const mode of ['checker','diagnostic','counts']){const f=fixture();if(mode==='checker')f.setup.checkOriginals=()=>true;if(mode==='diagnostic')f.summary.sessionDiagnostic={schema:1,stage:'PRIVATE_RAW',owner:null};if(mode==='counts')f.summary.counts={...f.summary.counts,functional:9,assertions:7};
    const s=await f.start();check(f.runtime.exitCode===1&&!s?.sessionSequenceObserved&&!JSON.stringify(f.lines).includes('PRIVATE_RAW'));if(mode!=='checker')check(!f.events.includes('checkOriginals')&&!f.capture.secretSummary().sealed,'INVALID_PRE_END_DOES_NOT_CHECK_OR_SEAL');}
});
test('SESSION entry CLOSED control ACK waits original write completion and a failed ACK never reaches checker or END',async()=>{
  const wait=deferred();let ack;const f=fixture({onWrite:(kind,_f,done)=>{if(kind==='CLOSED'){ack=done;return;}done?.();}}),work=f.start();await until(()=>!!ack);await pending(work);check(!f.events.includes('checkOriginals')&&!f.end());ack();check((await work).code==='OK');
  const bad=fixture({onWrite:(kind,_f,done)=>done?.(kind==='CLOSED'?raw():undefined)}),pendingWork=bad.start();await until(()=>bad.events.includes('CLOSED'));await pending(pendingWork);check(!bad.events.includes('checkOriginals')&&!bad.end());wait.resolve();
});
test('SESSION entry preserves admitted original closer methods after property substitution and refuses changed source writer',async()=>{
  const f=fixture(),create=f.dep.createSetup;let forged=0;f.dep.createSetup=value=>{const cap=create(value);queueMicrotask(()=>{cap.close=()=>{forged++;};cap.awaitClosed=()=>{forged++;};});return cap;};const s=await f.start();check(s.code==='OK'&&forged===0);
  const changed=fixture(),open=changed.dep.createSetup;changed.dep.createSetup=value=>{const cap=open(value);changed.runtime.stderr.write=()=>true;return cap;};const result=await changed.start();check(changed.runtime.exitCode===1&&!result.sessionSequenceObserved);
});
test('SESSION entry original initial reader remains pending through synchronous disconnect and causes no validation or actors',async()=>{
  const reader=deferred(),f=fixture();f.dep.messages=()=>({send:async()=>{},healthy:()=>true,next:()=>{f.runtime.disconnect();return reader.promise;}});const work=f.start();await pending(work);check(!f.events.includes('validate')&&!f.events.includes('receiver')&&!f.end());reader.resolve();const s=await work;check(f.runtime.exitCode===1&&!s.sessionSequenceObserved&&!s.fdClosed);
});

test('SESSION entry F1 fresh setup snapshot after cancel revokes failures flags counts diagnostics getters and throws without another END',async()=>{
  for(const mode of ['failure','flags','counts','extra','diagnostic','getter','throw']){
    let broken=false,privateReads=0;const f=fixture({onCancel:f=>{broken=true;
      if(mode==='failure'){f.summary.code='PRIVACY_SESSION_SETUP_FAILED';f.summary.result='INCOMPLETE';}
      if(mode==='failure'||mode==='flags')for(const k of ['sequenceObserved','sessionSequenceObserved','captureComplete','originalsVerified'])f.summary[k]=false;
      if(mode==='counts')f.summary.counts={...f.summary.counts,functional:9,assertions:7};if(mode==='extra')f.summary.extra='PRIVATE_RAW';
      if(mode==='diagnostic')f.summary.sessionDiagnostic={schema:1,stage:'PRIVATE_RAW',owner:null};
      if(mode==='getter')Object.defineProperty(f.summary,'counts',{get(){privateReads++;throw raw();}});
    }}),summary=f.setup.summary;
    f.setup.summary=()=>{if(broken&&mode==='throw')throw new Proxy(raw(),{get(){privateReads++;throw raw();}});return summary();};
    const result=await f.start(),emitted=f.end();
    check(emitted.code==='OK'&&emitted.sessionSequenceObserved&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_END ')).length===1,'F1_OLD_PACKET_NOT_REWRITTEN');
    check(f.runtime.exitCode===1&&result.code!=='OK'&&result.result==='INCOMPLETE'&&!result.sequenceObserved&&!result.sessionSequenceObserved&&!result.captureComplete&&!result.originalsVerified,'F1_CURRENT_SETUP_DENIES_FINAL_LEAF');
    check(privateReads===0&&f.originals.healthy()===true&&!JSON.stringify(f.lines).includes('PRIVATE_RAW'),'F1_NO_RAW_OR_COLLECTOR_FAILURE_NEEDED');safe(result);
  }
});
test('SESSION entry F1 source failure during original END write waits callback then freshly denies malformed or throwing setup',async()=>{
  for(const mode of ['failure','diagnostic','throw']){
    let written,broken=false;const f=fixture({onWrite:(kind,_f,done)=>{if(kind==='END'){written=done;return;}done?.();}}),summary=f.setup.summary;
    f.setup.summary=()=>{if(broken&&mode==='throw')throw raw();return summary();};const work=f.start();
    try{await until(()=>!!written);await pending(work);broken=true;
      if(mode==='failure'){f.summary.code='PRIVACY_SESSION_SETUP_FAILED';f.summary.result='INCOMPLETE';for(const k of ['sequenceObserved','sessionSequenceObserved','captureComplete','originalsVerified'])f.summary[k]=false;}
      if(mode==='diagnostic')f.summary.sessionDiagnostic={schema:1,stage:'PRIVATE_RAW',owner:null};
      written();const result=await work;
      check(f.runtime.exitCode===1&&result.code!=='OK'&&!result.sequenceObserved&&!result.sessionSequenceObserved&&!result.captureComplete&&!result.originalsVerified,'F1_END_SETTLEMENT_DOES_NOT_CACHE_SOURCE_ACCEPTANCE');
      check(f.end().code==='OK'&&f.lines.filter(l=>l.text.startsWith('CRM_QA_PRIVACY_SESSION_END ')).length===1&&f.originals.healthy()===true,'F1_SINGLE_HISTORICAL_PACKET');safe(result);
    }finally{written?.();}
  }
});
test('QA337 fixed entry CONTACT cap twenty minutes and SESSION ten retain the incoming epoch deadline and never renew timer admission',async()=>{
  for(const contact of [false,true]){
    const wait=deferred(),f=fixture({doneWait:wait}),scheduled=[],budget=contact?1200000:600000,spent=120000;
    f.init={...f.init,deadlineEpoch:1000000+budget,...contact?{caseId:'CONTACT',stage:'CONTACT'}:{}};f.clock(100+spent);f.epoch(1000000+spent);
    if(contact){delete f.summary.sessionSequenceObserved;Object.assign(f.summary,{scope:'OWNED_CONTACT_PARTIAL',caseId:'CONTACT',stage:'CONTACT',contactSequenceObserved:false,counts:{...f.summary.counts,functional:7,phaseControls:2}});}
    f.setup.checkOriginals=()=>false;f.dep.schedule=(_fn,ms)=>{scheduled.push(ms);return 7;};const work=contact?__runPrivacyBrowserContactEntry(f.runtime,f.dep):f.start();
    try{await until(()=>f.events.includes('setup'));assert.equal(f.options.deadlineEpoch,1000000+budget);assert.deepEqual(scheduled,[budget-spent]);assert.equal(f.options.admitEntry(),true);
      f.clock(100+budget);assert.equal(f.options.admitEntry(),false);f.clock(100+spent);assert.equal(f.options.admitEntry(),false);wait.resolve();await work;check(f.events.includes('FDclose')&&f.events.includes('physical')&&f.runtime.exitCode===1);assert.deepEqual(scheduled,[budget-spent]);
    }finally{wait.resolve();await work;}
  }
  for(const [contact,delta]of [[false,{deadlineEpoch:2200000}],[true,{deadlineEpoch:2200001}],[true,{deadlineEpoch:1000000}],[true,{caseId:'SESSION'}],[true,{profile:'CONTACT'}]]){
    const f=fixture();f.init={...f.init,...contact?{caseId:'CONTACT',stage:'CONTACT'}:{},...delta};await(contact?__runPrivacyBrowserContactEntry(f.runtime,f.dep):f.start());check(!f.events.includes('receipt')&&!f.events.includes('setup')&&f.runtime.exitCode===1);
  }
});
