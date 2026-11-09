// Prepared source-fixed SESSION FD entry. No caller selects this module from runtime/profile/CLI metadata.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { types } from 'node:util';
import { realpath } from 'node:fs/promises';
import { root,owned,frontend,cache } from './qa-runtime.mjs';
import { openControlReceiver,requireProcessEffectsActive } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { privacySessionEnd as sessionEnd,privacySessionSource as sessionSource } from './qa-privacy-session-contract.mjs';
import { privacyContactEnd,privacyContactSource,privacyContactBudgetMs } from './qa-privacy-browser-contact-contract.mjs';
import { createPrivacyBrowserOriginals,retainPrivacyBrowserLifetime } from './qa-privacy-browser-child.mjs';
import { readPrivacyBrowserControlReceipt } from './qa-privacy-browser.mjs';
import { browserReceipt } from './qa-frontend.mjs';
import { watchPrivacySetupControl } from './qa-privacy-browser-e2b-worker.mjs';
import { createPrivacySessionSetup } from './qa-privacy-browser-session-setup.mjs';
import { createPrivacyContactSetup } from './qa-privacy-browser-contact-setup.mjs';
const failure=()=>new Error('PRIVACY_SESSION_ENTRY_REJECTED'),need=ok=>{if(!ok)throw failure();};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
function data(v,keys){need(v&&typeof v==='object'&&!types.isProxy(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v)));
  const names=Reflect.ownKeys(v);need(names.length<=64&&names.every(k=>typeof k==='string')&&(!keys||names.length===keys.length&&names.every(k=>keys.includes(k))));
  const out=Object.create(null);for(const k of names){const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d);out[k]=d.value;}return out;}
const own=(v,k)=>{need(v&&!types.isProxy(v));const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d);return d.value;};
const method=(v,k)=>{const fn=own(v,k);need(typeof fn==='function'&&!types.isProxy(fn));return fn;};
const native=Object.freeze({originals:createPrivacyBrowserOriginals,messages:privateMessages,watch:watchPrivacySetupControl,createSetup:createPrivacySessionSetup,
  epoch:()=>Date.now(),now:()=>performance.now(),schedule:setTimeout,cancel:clearTimeout,
  validate:async runtime=>{requireProcessEffectsActive();need(runtime.argv.length===2&&runtime.versions.node==='24.14.1'&&runtime.connected
    &&runtime.env.CRM_QA_CHECKOUT_ROOT===await realpath(root)&&await realpath(runtime.cwd())===await realpath(root));},
  receiver:runtime=>openControlReceiver(runtime.env.CRM_QA_STOP_FILE,runtime.env.CRM_QA_RUN_ID,runtime.env.CRM_QA_CONTROL_RESOURCE,runtime.env.CRM_QA_CONTROL_HASH,owned),
  browser:async hash=>{const binding=await readPrivacyBrowserControlReceipt(hash),pinned=await browserReceipt(frontend,cache,binding.receipt);
    await readPrivacyBrowserControlReceipt(hash);need(pinned.executable===binding.executable);return Object.freeze({executable:pinned.executable,executableSha256:binding.receipt.browser.executableSha256});}});
export function runPrivacyBrowserSessionEntry(){return retainPrivacyBrowserLifetime(run(process,native));}
/** Explicit Node-test FAKE runtime/effects only, never selected by IPC/env/CLI or accepted as a JVM proof. */
export function __runPrivacyBrowserSessionEntry(runtime,dependencies){return run(runtime,data(dependencies,Object.keys(native)));}
const contactNative=Object.freeze({...native,createSetup:createPrivacyContactSetup});
export function runPrivacyBrowserContactEntry(){return retainPrivacyBrowserLifetime(run(process,contactNative,true));}
export function __runPrivacyBrowserContactEntry(runtime,dependencies){return run(runtime,data(dependencies,Object.keys(native)),true);}
async function run(runtime,dep,contact=false){
  const privacySessionEnd=contact?privacyContactEnd:sessionEnd,privacySessionSource=contact?privacyContactSource:sessionSource,sequenceKey=contact?'contactSequenceObserved':'sessionSequenceObserved';
  const slots=[],unknown=new Promise(()=>{});let originals,originalFns,wire,wireFns,initial,receiver,receiverFns,watcher,watchFns,watchWork,setup,setupFns,cfg,identity,nonce,timer,protocol,deadline,lastNow,finalSummary;
  let receiverAttempt=false,watchAttempt=false,watchValid=false,setupAttempt=false,receiptAttempt=false,receiptReturned=false,fdClosed=false,stopped=false,expectedDisconnect=false,disconnectObserved=false,messages=0,code='OK';
  const fail=value=>{if(contact)value=value.replace('PRIVACY_SESSION_ENTRY_','PRIVACY_CONTACT_ENTRY_').replace('PRIVACY_SESSION_SETUP_','PRIVACY_CONTACT_SETUP_');if(code==='OK')code=value;},call=(v,f,k,...args)=>Reflect.apply(f[k],v,args);
  const retain=(v,keys)=>{const f=Object.create(null);let valid=true;for(const k of keys)try{f[k]=method(v,k);}catch{valid=false;}return {f:Object.freeze(f),valid};};
  const requestKnown=(closeWatcher=true)=>{if(setupFns?.close)try{void Promise.resolve(call(setup,setupFns,'close')).catch(()=>fail('PRIVACY_SESSION_ENTRY_CLOSE'));}catch{fail('PRIVACY_SESSION_ENTRY_CLOSE');}
    if(closeWatcher&&watchFns?.close&&!watchWork){try{watchWork=Promise.resolve(call(watcher,watchFns,'close'));void watchWork.catch(()=>{});}catch{watchWork=Promise.reject(failure());void watchWork.catch(()=>{});}}};
  const stop=()=>{stopped=true;fail('PRIVACY_SESSION_SETUP_STOPPED');requestKnown();};
  const disconnect=()=>{disconnectObserved=true;if(!expectedDisconnect){fail('PRIVACY_SESSION_ENTRY_ADMISSION');stop();}};
  const count=()=>{if(++messages>2){fail('PRIVACY_SESSION_ENTRY_ADMISSION');stop();}};
  const same=(v,f)=>!f||Object.keys(f).every(k=>method(v,k)===f[k]);
  const admitEntry=()=>{try{
    if(!expectedDisconnect&&runtime.connected!==true||expectedDisconnect&&disconnectObserved&&runtime.connected!==false){stopped=true;fail('PRIVACY_SESSION_ENTRY_ADMISSION');}
    if(!same(originals,originalFns)||!same(wire,wireFns)||!same(receiver,receiverFns)){stopped=true;fail('PRIVACY_SESSION_ENTRY_SOURCE');}
    if(identity&&(runtime.env.CRM_QA_RUN_ID!==identity.run||runtime.env.CRM_QA_BUSINESS_OPERATION!==identity.operation
      ||runtime.env.CRM_QA_CONTROL_RESOURCE!==identity.resource||runtime.env.CRM_QA_CONTROL_HASH!==identity.hash||runtime.pid!==identity.pid
      ||receiver&&own(receiver,'controlHash')!==identity.hash)){stopped=true;fail('PRIVACY_SESSION_ENTRY_ADMISSION');}
    if(originalFns&&call(originals,originalFns,'healthy')!==true){stopped=true;fail('PRIVACY_SESSION_ENTRY_SOURCE');}
    if(deadline!==undefined){const now=dep.now();if(!Number.isFinite(now)||now<lastNow||now>=deadline){stopped=true;fail('PRIVACY_SESSION_SETUP_STOPPED');}else lastNow=now;}
  }catch{stopped=true;fail('PRIVACY_SESSION_ENTRY_SOURCE');}return !stopped&&code==='OK';};
  const active=()=>need(admitEntry()&&call(wire,wireFns,'healthy')===true&&call(originals,originalFns,'healthy')===true);
  const gate=async()=>{active();need(await call(receiver,receiverFns,'bootstrapAllowed')===true);active();need(await call(receiver,receiverFns,'stopped')===false);active();};
  const emit=text=>new Promise((resolve,reject)=>{try{protocol(text,error=>error?reject(failure()):resolve());}catch{reject(failure());}});
  const ack=phase=>emit(`CRM_QA_CONTROL run=${identity.run} resource=${identity.resource} controlHash=${identity.hash} receiver=${identity.pid} phase=${phase}\n`);
  const empty=()=>({schema:1,scope:contact?'OWNED_CONTACT_PARTIAL':'OWNED_USER_SESSION_PARTIAL',caseId:contact?'CONTACT':'SESSION',stage:contact?'CONTACT':'USER_SESSION',result:'INCOMPLETE',code:contact?'PRIVACY_CONTACT_ENTRY_ADMISSION':'PRIVACY_SESSION_ENTRY_ADMISSION',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
    sequenceObserved:false,[sequenceKey]:false,captureComplete:false,originalsVerified:false,fdClosed:false,standbyProbes:0,indexProbeObserved:false,counts:null,helperJavaHttp:null,
    appJoined:false,browserJoined:false,channelJoined:false,closed:false,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:false,channelFinished:false});
  let verified=false,project,sourceFrame,sourceEmitted=false,watchJoined=false,wrappersEnded=false;
  try{
    need(Object.values(dep).every(v=>typeof v==='function'&&!types.isProxy(v)));originals=dep.originals();originalFns=Object.freeze(Object.fromEntries(['healthy','writeWrapper','endWrapper','checkBootstrapNonce'].map(k=>[k,method(originals,k)])));
    protocol=runtime.stdout.write.bind(runtime.stdout);
    for(const channel of ['stdout','stderr']){const stream=runtime[channel],original=Object.getOwnPropertyDescriptor(stream,'write');
      const write=function(value,encoding,callback){try{call(originals,originalFns,'writeWrapper',channel,value,typeof encoding==='string'?encoding:'utf8');}catch{fail('PRIVACY_SESSION_ENTRY_SOURCE');stop();}
        const done=typeof encoding==='function'?encoding:callback;if(typeof done==='function')queueMicrotask(done);return call(originals,originalFns,'healthy');};
      slots.push({stream,original,write});Object.defineProperty(stream,'write',{value:write,writable:true,configurable:true});}
    runtime.on('disconnect',disconnect);runtime.on('message',count);need(admitEntry());wire=dep.messages(runtime);wireFns=Object.freeze(Object.fromEntries(['send','next','healthy'].map(k=>[k,method(wire,k)])));
    initial=call(wire,wireFns,'next',5000);void Promise.resolve(initial).catch(()=>{}); // Retain original FIRST reader before validation/receipt/FD effects.
    active();await dep.validate(runtime);active();
    need(/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(runtime.env.CRM_QA_RUN_ID)&&uuid(runtime.env.CRM_QA_BUSINESS_OPERATION)&&uuid(runtime.env.CRM_QA_CONTROL_RESOURCE)
      &&/^[a-f0-9]{64}$/.test(runtime.env.CRM_QA_CONTROL_HASH)&&Number.isSafeInteger(runtime.pid)&&runtime.pid>0);
    identity=Object.freeze({run:runtime.env.CRM_QA_RUN_ID,operation:runtime.env.CRM_QA_BUSINESS_OPERATION,resource:runtime.env.CRM_QA_CONTROL_RESOURCE,hash:runtime.env.CRM_QA_CONTROL_HASH,pid:runtime.pid});
    receiverAttempt=true;receiver=await dep.receiver(runtime);const r=retain(receiver,['close','bootstrapAllowed','stopped']);receiverFns=r.f;need(r.valid&&own(receiver,'controlHash')===runtime.env.CRM_QA_CONTROL_HASH);active();
    await gate();watchAttempt=true;watcher=dep.watch(receiver,stop);if(types.isPromise(watcher)){const pending=watcher;watcher=undefined;watcher=await pending;}
    const w=retain(watcher,['close','summary']);watchFns=w.f;watchValid=w.valid;need(watchValid);active();await ack('BOUND');await gate();
    cfg=data(await initial,['schema','run','operation','nodeResource','jvmResource','caseId','stage','deadlineEpoch','receiptSha256','actorId']);active();
    need(cfg.schema===1&&cfg.run===runtime.env.CRM_QA_RUN_ID&&cfg.operation===runtime.env.CRM_QA_BUSINESS_OPERATION&&cfg.nodeResource===runtime.env.CRM_QA_CONTROL_RESOURCE
      &&uuid(cfg.jvmResource)&&cfg.jvmResource!==cfg.nodeResource&&cfg.caseId===(contact?'CONTACT':'SESSION')&&cfg.stage===(contact?'CONTACT':'USER_SESSION')&&uuid(cfg.actorId)&&typeof cfg.receiptSha256==='string'&&/^[a-f0-9]{64}$/.test(cfg.receiptSha256));
    need(Number.isSafeInteger(cfg.deadlineEpoch));const remaining=cfg.deadlineEpoch-dep.epoch();need(remaining>0&&remaining<=(contact?privacyContactBudgetMs:600000));lastNow=dep.now();need(Number.isFinite(lastNow));deadline=lastNow+remaining;
    timer=dep.schedule(stop,remaining);await gate();receiptAttempt=true;const prepared=await dep.browser(cfg.receiptSha256);receiptReturned=true;const pinned=data(prepared,['executable','executableSha256']);await gate();
    need(typeof pinned.executable==='string'&&path.isAbsolute(pinned.executable)&&typeof pinned.executableSha256==='string'&&/^[a-f0-9]{64}$/.test(pinned.executableSha256));
    const env={};for(const k of 'PATH Path SystemRoot SYSTEMROOT WINDIR windir SystemDrive ComSpec COMSPEC HOME USERPROFILE APPDATA LOCALAPPDATA LANG LC_ALL PLAYWRIGHT_BROWSERS_PATH'.split(' ')){
      const d=Object.getOwnPropertyDescriptor(runtime.env,k);if(d){need('value'in d&&typeof d.value==='string');env[k]=d.value;}}
    await gate();active();setupAttempt=true;setup=dep.createSetup({runId:cfg.run,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,receiver,wire,originals,
      browserConfig:Object.freeze({...pinned,env:Object.freeze(env)}),actorId:cfg.actorId,deadlineEpoch:cfg.deadlineEpoch,admitEntry});
    if(types.isPromise(setup)){const pending=setup;setup=undefined;setup=await pending;}const s=retain(setup,['close','awaitClosed','summary','nonceRef','checkOriginals','sourceObservation']);setupFns=s.f;need(s.valid);
    if(!admitEntry()){requestKnown();throw failure();}nonce=call(setup,setupFns,'nonceRef');need(typeof nonce==='string'&&/^[A-Za-z0-9_-]{43}$/.test(nonce));
    await own(setup,'done');admitEntry();
  }catch{fail('PRIVACY_SESSION_ENTRY_ADMISSION');}
  finally{
    const nominalClose=code==='OK'&&!!setup;requestKnown(!nominalClose);
    let uncertain=receiverAttempt&&!receiver||watchAttempt&&!watcher||setupAttempt&&!setup||receiptAttempt&&!receiptReturned;
    const joins=[];let setupJoin;
    if(setup){setupJoin=(async()=>{need(setupFns?.close&&setupFns.awaitClosed);await call(setup,setupFns,'close');admitEntry();await call(setup,setupFns,'awaitClosed');admitEntry();need(data(call(setup,setupFns,'summary')).closed===true);})();joins.push(setupJoin);}
    if(watchAttempt)joins.push((async()=>{if(nominalClose)try{await setupJoin;}finally{requestKnown();}else requestKnown();
      need(watchWork&&watchValid&&watchFns?.summary);await watchWork;admitEntry();const w=data(call(watcher,watchFns,'summary'));
       need(w.sealed===true&&w.pending===false&&w.scheduled===false&&typeof w.stopObserved==='boolean'&&w.readFailed===false);watchJoined=true;})());
    if(initial)joins.push(Promise.resolve(initial).then(()=>{},()=>{}));
    const settled=await Promise.allSettled(joins);if(settled.some(v=>v.status==='rejected')){fail('PRIVACY_SESSION_ENTRY_CLOSE');uncertain=true;}if(uncertain)await unknown;
    admitEntry();if(runtime.connected){try{const disconnected=new Promise(resolve=>runtime.once('disconnect',resolve));expectedDisconnect=true;runtime.disconnect();await disconnected;admitEntry();need(disconnectObserved&&runtime.connected===false);}catch{fail('PRIVACY_SESSION_ENTRY_CLOSE');await unknown;}}
    runtime.off('message',count);if(!wireFns||call(wire,wireFns,'healthy')!==true||setup&&messages!==2)fail('PRIVACY_SESSION_ENTRY_ADMISSION');
    if(receiver){try{need(receiverFns?.close);await call(receiver,receiverFns,'close');fdClosed=true;admitEntry();await ack('CLOSED');admitEntry();}catch{fail('PRIVACY_SESSION_ENTRY_CLOSE');await unknown;}}
    try{need(originalFns&&slots.length===2&&slots.every(s=>Object.getOwnPropertyDescriptor(s.stream,'write')?.value===s.write));
      call(originals,originalFns,'endWrapper','stdout');call(originals,originalFns,'endWrapper','stderr');wrappersEnded=true;admitEntry();need(call(originals,originalFns,'checkBootstrapNonce',nonce)===true);admitEntry();
      if(setup){const before=privacySessionEnd(call(setup,setupFns,'summary'));if(before.code!=='OK')fail(before.code);}
      if(code==='OK'&&setup){need(admitEntry());need(call(setup,setupFns,'checkOriginals')===true);verified=admitEntry();}
    }catch{fail('PRIVACY_SESSION_ENTRY_SOURCE');}
    project=()=>{const observed=setup?data(call(setup,setupFns,'summary')):empty();if(code==='OK'&&observed.code!=='OK')fail(privacySessionEnd({...observed,sequenceObserved:false,[sequenceKey]:false}).code);
      if(code==='OK'&&(!verified||!fdClosed||runtime.connected!==false||!disconnectObserved||observed.sequenceObserved!==true||observed[sequenceKey]!==true||observed.captureComplete!==true||observed.originalsVerified!==true))fail('PRIVACY_SESSION_ENTRY_SOURCE');
      const nominal=code==='OK'&&verified&&fdClosed&&observed[sequenceKey]===true;
      return privacySessionEnd({...observed,code,result:code==='OK'?'INCOMPLETE_PRIVACY':'INCOMPLETE',sequenceObserved:nominal,[sequenceKey]:nominal,originalsVerified:nominal,captureComplete:nominal&&observed.captureComplete===true,fdClosed});};
    const readSource=()=>{need(admitEntry()&&verified&&fdClosed&&watchJoined&&wrappersEnded&&method(setup,'sourceObservation')===setupFns.sourceObservation);const observed=call(setup,setupFns,'sourceObservation');need(admitEntry());return privacySessionSource({...observed,run:cfg.run,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,receiver:identity.pid,caseId:contact?'CONTACT':'SESSION',stage:contact?'CONTACT':'USER_SESSION',entryFdClosed:fdClosed,entryWatcherClosed:watchJoined,wrapperEof:wrappersEnded,ipcDisconnected:disconnectObserved&&runtime.connected===false},
      {run:cfg.run,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,receiver:identity.pid});};
    project.sourceCurrent=()=>{try{const current=readSource();need(sourceEmitted&&JSON.stringify(current)===JSON.stringify(sourceFrame));return true;}catch{fail('PRIVACY_SESSION_ENTRY_SOURCE');return false;}};
    try{need(admitEntry());if(project().code==='OK'){sourceFrame=readSource();const line=(contact?'CRM_QA_PRIVACY_CONTACT_SOURCE ':'CRM_QA_PRIVACY_SESSION_SOURCE ')+JSON.stringify(sourceFrame)+'\n';need(Buffer.byteLength(line)<=4096&&admitEntry());await emit(line);sourceEmitted=true;need(project.sourceCurrent()&&admitEntry());}}
    catch{fail('PRIVACY_SESSION_ENTRY_SOURCE');}
    try{admitEntry();finalSummary=project();if(finalSummary.code==='OK')need(project.sourceCurrent());finalSummary=project();let line=(contact?'CRM_QA_PRIVACY_CONTACT_END ':'CRM_QA_PRIVACY_SESSION_END ')+JSON.stringify(finalSummary)+'\n';
      if(!admitEntry()&&finalSummary.code==='OK'){finalSummary=project();line=(contact?'CRM_QA_PRIVACY_CONTACT_END ':'CRM_QA_PRIVACY_SESSION_END ')+JSON.stringify(finalSummary)+'\n';}
      await emit(line);admitEntry();if(finalSummary.code==='OK')need(project.sourceCurrent()); // Never emit a repaired second END/witness.
    }catch{fail('PRIVACY_SESSION_ENTRY_SOURCE');}
    admitEntry();if(timer!==undefined)dep.cancel(timer);
    for(const s of slots)if(Object.getOwnPropertyDescriptor(s.stream,'write')?.value===s.write){if(s.original)Object.defineProperty(s.stream,'write',s.original);else delete s.stream.write;}
    runtime.off('disconnect',disconnect);
  }
  const revoke=()=>{verified=false;if(finalSummary?.code==='OK')finalSummary=privacySessionEnd({...finalSummary,code,result:'INCOMPLETE',
    sequenceObserved:false,[sequenceKey]:false,originalsVerified:false,captureComplete:false});};
  // Re-read the retained setup source AFTER emit/cancel. Earlier END bytes are historical, never authority for this return.
  if(finalSummary?.code==='OK')try{need(admitEntry()&&project.sourceCurrent());finalSummary=project();need(admitEntry());}catch{fail('PRIVACY_SESSION_ENTRY_SOURCE');revoke();}
  const nominal=admitEntry()&&fdClosed&&finalSummary?.code==='OK';
  if(!nominal)revoke();
  runtime.exitCode=nominal?0:1;return finalSummary; // No further callback between the final current cut and return.
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))void runPrivacyBrowserSessionEntry().catch(()=>{process.exitCode=1;});
