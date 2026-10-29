// Fixed PUBLIC FD entry. Importing does not bind, capture, hash, build or launch anything.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { types } from 'node:util';
import { realpath } from 'node:fs/promises';
import { root, owned, frontend, cache } from './qa-runtime.mjs';
import { openControlReceiver, requireProcessEffectsActive } from './qa-process-effects.mjs';
import { privateMessages, privacyPublicEndWithInvalid } from './qa-business-browser-child.mjs';
import { createPrivacyBrowserOriginals, retainPrivacyBrowserLifetime } from './qa-privacy-browser-child.mjs';
import { readPrivacyBrowserControlReceipt } from './qa-privacy-browser.mjs';
import { browserReceipt } from './qa-frontend.mjs';
import { watchPrivacySetupControl } from './qa-privacy-browser-e2b-worker.mjs';
import { createPrivacyBrowserPublicSetupWithInvalid } from './qa-privacy-browser-public-setup.mjs';

const rejected=()=>new Error('PRIVACY_PUBLIC_ENTRY_REJECTED');
const need=value=>{if(!value)throw rejected();};
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
function exact(value,keys){need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const names=Reflect.ownKeys(value);need(names.length===keys.length&&names.every(key=>keys.includes(key)));const result=Object.create(null);
  for(const key of keys){const field=Object.getOwnPropertyDescriptor(value,key);need(field&&'value'in field);result[key]=field.value;}return result;}

const native=Object.freeze({
  originals:createPrivacyBrowserOriginals,messages:privateMessages,watch:watchPrivacySetupControl,createSetup:createPrivacyBrowserPublicSetupWithInvalid,
  epoch:()=>Date.now(),now:()=>performance.now(),schedule:setTimeout,cancel:clearTimeout,
  validate:async runtime=>{requireProcessEffectsActive();need(runtime.argv.length===2&&runtime.versions.node==='24.14.1'&&runtime.connected
    &&runtime.env.CRM_QA_CHECKOUT_ROOT===await realpath(root)&&await realpath(runtime.cwd())===await realpath(root));},
  receiver:runtime=>openControlReceiver(runtime.env.CRM_QA_STOP_FILE,runtime.env.CRM_QA_RUN_ID,
    runtime.env.CRM_QA_CONTROL_RESOURCE,runtime.env.CRM_QA_CONTROL_HASH,owned),
  browser:async receiptSha256=>{const binding=await readPrivacyBrowserControlReceipt(receiptSha256);
    const pinned=await browserReceipt(frontend,cache,binding.receipt);await readPrivacyBrowserControlReceipt(receiptSha256);
    need(pinned.executable===binding.executable);return Object.freeze({executable:pinned.executable,executableSha256:binding.receipt.browser.executableSha256});},
});

/** No runtime selectors or parameters; only the source-fixed direct program invokes this. */
export function runPrivacyBrowserPublicEntry(){return retainPrivacyBrowserLifetime(run(process,native));}
/** Explicit FAKE runtime/dependencies for focused Node tests; never selected by IPC/env/CLI. */
export function __runPrivacyBrowserPublicEntry(runtime,dependencies){return run(runtime,exact(dependencies,Object.keys(native)));}

async function run(runtime,dep){
  const slots=[],unknown=new Promise(()=>{});let originals,wire,receiver,watcher,setup,setupFns,cfg,nonce,timer;
  let receiverAttempt=false,watcherAttempt=false,receiptAttempt=false,receiptReturned=false,setupAttempt=false,fdClosed=false,code='OK',messages=0,stopped=false;
  let deadline,lastNow,protocol,finalSummary,expectedDisconnect=false;
  const fail=value=>{if(code==='OK')code=value;};
  const requestStop=()=>{stopped=true;fail('PRIVACY_PUBLIC_SETUP_STOPPED');
    if(setupFns)try{void Promise.resolve(Reflect.apply(setupFns.close,setup,[])).catch(()=>fail('PRIVACY_PUBLIC_ENTRY_CLOSE'));}catch{fail('PRIVACY_PUBLIC_ENTRY_CLOSE');}};
  const disconnected=()=>{if(!expectedDisconnect){fail('PRIVACY_PUBLIC_ENTRY_ADMISSION');requestStop();}};
  const count=()=>{if(++messages>2){fail('PRIVACY_PUBLIC_ENTRY_ADMISSION');requestStop();}};
  const call=key=>Reflect.apply(setupFns[key],setup,[]);
  const emit=text=>new Promise((resolve,reject)=>{try{protocol(text,error=>error?reject(rejected()):resolve());}catch{reject(rejected());}});
  const ack=phase=>emit(`CRM_QA_CONTROL run=${runtime.env.CRM_QA_RUN_ID} resource=${runtime.env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${runtime.pid} phase=${phase}\n`);
  // Private, synchronous and IO-free: survives receipt time, closed IPC/FDs and delayed timers.
  const admitEntry=()=>{if(!expectedDisconnect&&runtime.connected!==true){stopped=true;fail('PRIVACY_PUBLIC_ENTRY_ADMISSION');}
    if(deadline!==undefined){let now;try{now=dep.now();}catch{}
      if(!Number.isFinite(now)||now<lastNow||now>=deadline){stopped=true;fail('PRIVACY_PUBLIC_SETUP_STOPPED');}
      else lastNow=now;}
    return !stopped&&code==='OK';};
  const active=()=>{need(admitEntry()&&wire.healthy()===true&&originals.healthy()===true);};
  const gate=async()=>{active();need(await receiver.bootstrapAllowed()===true);active();need(await receiver.stopped()===false);active();};
  const empty=()=>({schema:1,scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',
    result:'INCOMPLETE',code:'PRIVACY_PUBLIC_ENTRY_ADMISSION',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
    sequenceObserved:false,publicSequenceObserved:false,standbyProbes:0,indexProbeObserved:false,counts:null,helperJavaHttp:null,
    appJoined:false,browserJoined:false,channelJoined:false,closed:false,appCreating:false,channelCreating:false,ownerCreating:false,
    channelEof:false,channelFinished:false});
  try{
    need(Object.values(dep).every(value=>typeof value==='function'));
    originals=dep.originals();protocol=runtime.stdout.write.bind(runtime.stdout);
    // Suppression/capture precedes even validation, control binding and receipt reads. No raw forwarding.
    for(const channel of ['stdout','stderr']){const stream=runtime[channel],original=Object.getOwnPropertyDescriptor(stream,'write');
      const write=function(value,encoding,callback){try{originals.writeWrapper(channel,value,typeof encoding==='string'?encoding:'utf8');}catch{fail('PRIVACY_PUBLIC_ENTRY_SOURCE');requestStop();}
        const done=typeof encoding==='function'?encoding:callback;if(typeof done==='function')queueMicrotask(()=>done());return originals.healthy();};
      slots.push({stream,original,write});Object.defineProperty(stream,'write',{value:write,writable:true,configurable:true});}
    runtime.on('disconnect',disconnected);need(admitEntry());
    runtime.on('message',count);wire=dep.messages(runtime);
    // Receive once on this original wire before any validation/FD await can queue a legitimate INIT.
    // Reception grants no authority: control, schema, identity and deadline gates remain below.
    const initialConfig=wire.next(5000);void initialConfig.catch(()=>{});
    need(admitEntry());await dep.validate(runtime);need(admitEntry());
    need(/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(runtime.env.CRM_QA_RUN_ID)
      &&uuid(runtime.env.CRM_QA_BUSINESS_OPERATION)&&uuid(runtime.env.CRM_QA_CONTROL_RESOURCE)
      &&/^[a-f0-9]{64}$/.test(runtime.env.CRM_QA_CONTROL_HASH)&&Number.isSafeInteger(runtime.pid)&&runtime.pid>0);
    receiverAttempt=true;receiver=await dep.receiver(runtime);need(receiver.controlHash===runtime.env.CRM_QA_CONTROL_HASH);
    await gate();active();watcherAttempt=true;watcher=dep.watch(receiver,requestStop);active();await ack('BOUND');await gate();
    cfg=exact(await initialConfig,['schema','run','operation','nodeResource','jvmResource','caseId','stage','deadlineEpoch','receiptSha256','actorId']);
    active();
    need(cfg.schema===1&&cfg.run===runtime.env.CRM_QA_RUN_ID&&cfg.operation===runtime.env.CRM_QA_BUSINESS_OPERATION
      &&cfg.nodeResource===runtime.env.CRM_QA_CONTROL_RESOURCE&&uuid(cfg.jvmResource)&&cfg.nodeResource!==cfg.jvmResource
      &&cfg.caseId==='AUTH_MAIL'&&cfg.stage==='PUBLIC_AUTH_MAIL'&&uuid(cfg.actorId)
      &&typeof cfg.receiptSha256==='string'&&/^[a-f0-9]{64}$/.test(cfg.receiptSha256));
    need(Number.isSafeInteger(cfg.deadlineEpoch));const remaining=cfg.deadlineEpoch-dep.epoch();need(remaining>0&&remaining<=600000);
    lastNow=dep.now();need(Number.isFinite(lastNow));deadline=lastNow+remaining;timer=dep.schedule(requestStop,remaining);await gate();active();
    receiptAttempt=true;const prepared=await dep.browser(cfg.receiptSha256);receiptReturned=true;
    const pinned=exact(prepared,['executable','executableSha256']);await gate();
    need(typeof pinned.executable==='string'&&path.isAbsolute(pinned.executable)&&typeof pinned.executableSha256==='string'&&/^[a-f0-9]{64}$/.test(pinned.executableSha256));
    const env={};for(const key of 'PATH Path SystemRoot SYSTEMROOT WINDIR windir SystemDrive ComSpec COMSPEC HOME USERPROFILE APPDATA LOCALAPPDATA LANG LC_ALL PLAYWRIGHT_BROWSERS_PATH'.split(' '))
      if(typeof runtime.env[key]==='string')env[key]=runtime.env[key];
    const browserConfig=Object.freeze({...pinned,env:Object.freeze(env)});
    // Preserve the original wire identity rather than constructing another transport facade.
    // Setup itself arms its peer read in the same stack as this original wire's bootstrap send.
    await gate();active();setupAttempt=true;setup=dep.createSetup({runId:cfg.run,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,
      receiver,wire,originals,browserConfig,actorId:cfg.actorId,deadlineEpoch:cfg.deadlineEpoch,admitEntry});
    setupFns=Object.create(null);for(const key of ['close','awaitClosed','summary','nonceRef','checkPublicOriginals']){need(typeof setup?.[key]==='function');setupFns[key]=setup[key];}
    if(!admitEntry())requestStop(); // A synchronous creator may have lost IPC before its capability was retained.
    nonce=call('nonceRef');need(typeof nonce==='string'&&/^[A-Za-z0-9_-]{43}$/.test(nonce));
    await setup.done;admitEntry();
  }catch{fail('PRIVACY_PUBLIC_ENTRY_ADMISSION');}
  finally{
    // UNKNOWN creators or rejected physical barriers keep the captures, watcher, FD and process alive.
    if(setupAttempt&&!setup||receiverAttempt&&!receiver||watcherAttempt&&!watcher||receiptAttempt&&!receiptReturned)await unknown;
    if(setup){try{need(setupFns&&typeof setupFns.close==='function'&&typeof setupFns.awaitClosed==='function');
        await call('close');admitEntry();await call('awaitClosed');admitEntry();need(call('summary').closed===true);
      }catch{fail('PRIVACY_PUBLIC_ENTRY_CLOSE');await unknown;}}
    if(watcher){try{await watcher.close();admitEntry();if(watcher.summary().readFailed)fail('PRIVACY_PUBLIC_ENTRY_CLOSE');}catch{fail('PRIVACY_PUBLIC_ENTRY_CLOSE');await unknown;}}
    admitEntry();
    if(runtime.connected){try{const channelClosed=new Promise(resolve=>runtime.once('disconnect',resolve));expectedDisconnect=true;
        runtime.disconnect();await channelClosed;admitEntry();}catch{fail('PRIVACY_PUBLIC_ENTRY_CLOSE');await unknown;}}
    runtime.off('message',count);if(!wire?.healthy()||setup&&messages!==2)fail('PRIVACY_PUBLIC_ENTRY_ADMISSION');
    if(receiver){try{await receiver.close();fdClosed=true;admitEntry();await ack('CLOSED');admitEntry();}catch{fail('PRIVACY_PUBLIC_ENTRY_CLOSE');await unknown;}}
    if(setup){const settled=call('summary');if(settled.code!=='OK')fail(settled.code);}
    let originalsVerified=false;
    try{need(originals&&slots.length===2&&slots.every(slot=>slot.stream.write===slot.write));
      originals.endWrapper('stdout');originals.endWrapper('stderr');admitEntry();need(originals.checkBootstrapNonce(nonce)===true);admitEntry();
      if(code==='OK'&&setup){admitEntry();need(call('checkPublicOriginals')===true);originalsVerified=admitEntry();}
    }catch{fail('PRIVACY_PUBLIC_ENTRY_SOURCE');}
    // Three genuine PUBLIC classes and all originals are a partial observation, never C3/seal/PASS.
    const observed=setup?call('summary'):empty();
    if(code==='OK'&&observed.code!=='OK')code=observed.code;
    const project=()=>privacyPublicEndWithInvalid({...observed,code,result:code==='OK'?'INCOMPLETE_PRIVACY':'INCOMPLETE',
      publicSequenceObserved:code==='OK'&&observed.publicSequenceObserved===true&&originalsVerified&&fdClosed,originalsVerified:code==='OK'&&originalsVerified,fdClosed});
    try{admitEntry();finalSummary=project();let line='CRM_QA_PRIVACY_PUBLIC_END '+JSON.stringify(finalSummary)+'\n';
      if(!admitEntry()&&finalSummary.code==='OK'){finalSummary=project();line='CRM_QA_PRIVACY_PUBLIC_END '+JSON.stringify(finalSummary)+'\n';}
      await emit(line);admitEntry(); // A late write cannot be retracted: sticky failed exit, never a second END.
    }catch{fail('PRIVACY_PUBLIC_ENTRY_SOURCE');}
    admitEntry();if(timer!==undefined)dep.cancel(timer);
    for(const slot of slots)if(slot.stream.write===slot.write){if(slot.original)Object.defineProperty(slot.stream,'write',slot.original);else delete slot.stream.write;}
    runtime.off('disconnect',disconnected); // Only after all original physical joins/FD/capture/output barriers; UNKNOWN retains this listener.
  }
  runtime.exitCode=admitEntry()&&fdClosed?0:1;return finalSummary;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))void runPrivacyBrowserPublicEntry().catch(()=>{process.exitCode=1;});
