// Source-fixed SESSION parent transport. No Root routing, profile selection, or effects on import.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { types } from 'node:util';
import { DirectResources,openControlReceiver,requireProcessEffectsActive } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { __privacySessionChildSource } from './qa-business-runtime.mjs';
import { privacySessionEnd } from './qa-privacy-session-contract.mjs';
import { OriginalOutputCapture,owned,root,frontend,cache,shaFile } from './qa-runtime.mjs';
import { readPrivacyBrowserControlReceipt } from './qa-privacy-browser.mjs';
import { browserReceipt } from './qa-frontend.mjs';
import { retainPrivacyBrowserLifetime } from './qa-privacy-browser-child.mjs';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';
const entry=fileURLToPath(new URL('./qa-privacy-browser-session-entry.mjs',import.meta.url)),prefix='CRM_QA_PRIVACY_SESSION_END ';
const failure=()=>new Error('PRIVACY_SESSION_CHILD_REJECTED'),need=v=>{if(!v)throw failure();};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v),hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function data(v,keys){need(v&&typeof v==='object'&&!types.isProxy(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v)));const names=Reflect.ownKeys(v);
  need(names.length===keys.length&&names.every(k=>keys.includes(k)));const out=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d);out[k]=d.value;}return out;}
const method=(v,k)=>{need(v&&!types.isProxy(v));const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d&&typeof d.value==='function'&&!types.isProxy(d.value));return d.value;};
async function pin(gate){requireProcessEffectsActive();need(process.version==='v24.14.1'&&process.platform==='win32');await gate();
  const checkout=await realpath(root);await gate();need(await realpath(process.cwd())===checkout);await gate();const executable=await realpath(process.execPath);await gate();
  const nodeSha256=await shaFile(executable);await gate();const temp=await realpath(path.join(homedir(),'AppData','Local','Temp','opencode'));await gate();
  const prepared=await readPrivacyBrowserControlReceipt();await gate();const installed=await browserReceipt(frontend,cache,prepared.receipt);await gate();
  await readPrivacyBrowserControlReceipt(prepared.receiptSha256);await gate();need(installed.executable===prepared.executable);
  return Object.freeze({checkout,executable,nodeSha256,temp,receiptSha256:prepared.receiptSha256,browserSha256:prepared.receipt.browser.executableSha256});}
const native=Object.freeze({spawn,owned,pin,messages:privateMessages,actorUUID:randomUUID,receiver:openControlReceiver,epoch:()=>Date.now(),now:()=>performance.now(),schedule:setTimeout,cancel:clearTimeout});
// The production entry has no dependency argument or boolean test mode. Its source lookup is imported and fixed.
export function startPrivacyBrowserSessionChild(options,...extra){try{need(extra.length===0);const result=start(options,native,__privacySessionChildSource);
  void retainPrivacyBrowserLifetime(result.lifetime).catch(()=>{});return result.cap;}catch{throw failure();}}
/** Explicit FAKE transport algorithm only. Even a genuine DR here NEVER registers a production proof. */
export function __startPrivacyBrowserSessionChild(options,dependencies,...extra){try{need(extra.length===0);const d=data(dependencies,[...Object.keys(native),'source']);
  return start(options,data(Object.fromEntries(Object.keys(native).map(k=>[k,d[k]])),Object.keys(native)),d.source).cap;}catch{throw failure();}}
function start(options,dep,lookup){
  const cfg=data(options,['controller','directory','env','run','operation','jvmCapability','deadlineEpoch','launchProof']);
  need(Object.values(dep).every(v=>typeof v==='function'&&!types.isProxy(v))&&typeof lookup==='function'&&!types.isProxy(lookup));
  // FIRST authority check, BEFORE directory/receipt/receiver/timer/FD/spawn effects. No controller metadata grants it.
  const source=lookup({controller:cfg.controller,launchProof:cfg.launchProof,jvmCapability:cfg.jvmCapability,run:cfg.run,operation:cfg.operation,deadlineEpoch:cfg.deadlineEpoch});
  const controller=cfg.controller,m=DirectResources.prototype;need(cfg.directory===source.directory&&cfg.directory===path.join(root,'reports','privacy-browser',cfg.run));
  const sf=Object.freeze(Object.fromEntries(['current','retainNode','launchNode','bootstrap','peer','finish','disposeNode'].map(k=>[k,method(source,k)]))),callSource=(k,...args)=>Reflect.apply(sf[k],source,args);
  need(cfg.env&&typeof cfg.env==='object'&&!types.isProxy(cfg.env)&&[Object.prototype,null].includes(Object.getPrototypeOf(cfg.env)));const env=Object.create(null);
  for(const key of ['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','LANG']){const d=Object.getOwnPropertyDescriptor(cfg.env,key);if(d){need('value'in d&&typeof d.value==='string');env[key]=d.value;}}
  env.CRM_QA_RUN_ID=cfg.run;env.CRM_QA_BUSINESS_OPERATION=cfg.operation;
  const epoch=dep.epoch(),started=dep.now(),remaining=cfg.deadlineEpoch-epoch;need(Number.isFinite(started)&&Number.isFinite(epoch)&&remaining>0&&remaining<=600000);
  const deadline=Math.min(source.monotonicEnd,started+remaining),capture=new OriginalOutputCapture(8388608),capability=source.nodeCapability,nodeBinding=source.nodeBinding,jvmBinding=source.jvmBinding;
  const slot=()=>({invoked:false,returned:false,ref:null,fns:null,valid:false,work:null,closed:false,failed:false}),observers=[slot(),slot()],unknown=new Promise(()=>{});
  let code='OK',stopping=false,attempted=false,child,launched,wire,bootstrapReadAttempted=false,bootstrapRead,bootstrapReadJoin,bootstrap,terminal,peerSent=false,peerPending=false,buffer='',timer,lastNow=started,observed,closeWork,disposeWork,disposed=false,sealed=false;
  let stdoutEof=false,stderrEof=false,stdoutClosed=false,stderrClosed=false,exited=false,closed=false,exitCode=null,exitSignal=null,boundSeen=false,closedSeen=false,disconnectObserved=false;
  let resolvePhysical,resolveLifetime;const physical=new Promise(resolve=>{resolvePhysical=resolve;}),lifetime=new Promise(resolve=>{resolveLifetime=resolve;});
  const fail=v=>{if(code==='OK')code=v;},notify=()=>{if(exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed)resolvePhysical();};
  const unknownCreation=()=>attempted&&!child||bootstrapReadAttempted&&!bootstrapReadJoin||observers.some(s=>s.invoked&&(!s.returned||!s.ref||!s.valid));
  const row=()=>m.summary.call(controller).resources.find(r=>r.resourceId===nodeBinding.CRM_QA_CONTROL_RESOURCE);
  const active=()=>{const now=dep.now();need(Number.isFinite(now)&&now>=lastNow&&now<deadline);lastNow=now;need(!stopping&&code==='OK');need(callSource('current')===true);};
  const call=(s,k)=>Reflect.apply(s.fns[k],s.ref,[]);
  const requestObserverClose=s=>{if(!s.ref||!s.fns?.close)return;if(!s.work){try{s.work=Promise.resolve(call(s,'close')).then(()=>{s.closed=true;},()=>{s.failed=true;fail('OBSERVER_CLOSE');throw failure();});}
    catch{s.failed=true;fail('OBSERVER_CLOSE');s.work=Promise.reject(failure());}void s.work.catch(()=>{});}return s.work;};
  const requestObservers=()=>{for(const s of observers)requestObserverClose(s);};
  const openObserver=async(s,binding)=>{s.invoked=true;s.ref=await dep.receiver(binding.CRM_QA_STOP_FILE,cfg.run,binding.CRM_QA_CONTROL_RESOURCE,binding.CRM_QA_CONTROL_HASH,dep.owned);s.returned=true;
    const f=Object.create(null);let valid=true;for(const k of ['close','bootstrapAllowed','stopped'])try{f[k]=method(s.ref,k);}catch{valid=false;}s.fns=Object.freeze(f);s.valid=valid;if(stopping||!valid)requestObserverClose(s);need(valid);};
  const gate=async()=>{active();for(const s of observers)if(s.returned){need(s.valid);need(await call(s,'bootstrapAllowed')===true);active();need(await call(s,'stopped')===false);active();}};
  const listen=(target,event,fn,once=false)=>{need(target&&typeof target.on==='function'&&typeof target.once==='function');target[once?'once':'on'](event,fn);};
  const install=(original,acknowledge)=>{child=original; // FIRST statement retains the exact returned ChildProcess.
    wire=dep.messages(child);
    listen(child,'disconnect',()=>{disconnectObserved=true;if(!sealed&&!peerSent&&!peerPending){fail('IPC');void close().catch(()=>{});}});
    listen(child,'error',()=>{if(!sealed){fail('PROCESS');void close().catch(()=>{});}});
    listen(child,'exit',(value,signal)=>{exited=true;exitCode=value;exitSignal=signal;if(value!==0||signal!==null)fail('EXIT');notify();},true);
    listen(child,'close',(value,signal)=>{closed=true;if(!exited||value!==exitCode||signal!==exitSignal)fail('TERMINALS');notify();},true);
    for(const channel of ['stdout','stderr']){const stream=child[channel];listen(stream,'error',()=>{fail('OUTPUT');void close().catch(()=>{});});
      listen(stream,'end',()=>{if(channel==='stdout')stdoutEof=true;else stderrEof=true;try{need(capture.end(channel)==='');}catch{fail('OUTPUT');}notify();},true);
      listen(stream,'close',()=>{if(channel==='stdout'){stdoutClosed=true;if(!stdoutEof)fail('EOF');}else{stderrClosed=true;if(!stderrEof)fail('EOF');}notify();},true);
      listen(stream,'data',bytes=>{if(sealed)return;try{need(Buffer.isBuffer(bytes));const text=capture.write(channel,bytes);if(channel==='stderr'){need(bytes.length===0);return;}buffer+=text;need(buffer.length<=16384);
        for(let end;(end=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);
          if(line.startsWith('CRM_QA_CONTROL ')){const match=line.match(/^CRM_QA_CONTROL run=([a-zA-Z0-9-]+) resource=([a-zA-Z0-9-]+) controlHash=([a-f0-9]{64}) receiver=([1-9][0-9]*) phase=(BOUND|CLOSED)$/);
            need(match&&match[1]===cfg.run&&match[2]===nodeBinding.CRM_QA_CONTROL_RESOURCE&&match[3]===nodeBinding.CRM_QA_CONTROL_HASH&&Number.isSafeInteger(child.pid)&&+match[4]===child.pid);
            need(match[5]==='BOUND'?!boundSeen&&!closedSeen:boundSeen&&!closedSeen);need(acknowledge(line)===true);if(match[5]==='BOUND')boundSeen=true;else closedSeen=true;
          }else{need(boundSeen&&closedSeen&&peerSent&&line.startsWith(prefix)&&!terminal);terminal=privacySessionEnd(JSON.parse(line.slice(prefix.length)));}}
      }catch{fail('SOURCE');void close().catch(()=>{});}});
    }
  };
  const requestStop=async()=>{if(child)try{await m.stop.call(controller,capability);}catch{fail('STOP');}};
  const ready=Promise.resolve().then(async()=>{try{need(callSource('retainNode')===true);await gate();await dep.owned(cfg.directory);await gate();await openObserver(observers[0],jvmBinding);await gate();await openObserver(observers[1],nodeBinding);await gate();
    const pinned=data(await dep.pin(gate),['checkout','executable','nodeSha256','temp','receiptSha256','browserSha256']);await gate();need([pinned.checkout,pinned.executable,pinned.temp].every(v=>typeof v==='string'&&path.isAbsolute(v))&&pinned.checkout===nodeBinding.CRM_QA_CHECKOUT_ROOT&&[pinned.nodeSha256,pinned.receiptSha256,pinned.browserSha256].every(hex));
    const actorId=dep.actorUUID();need(uuid(actorId));await gate();const again=data(await dep.pin(gate),Object.keys(pinned));await gate();need(Object.keys(pinned).every(k=>again[k]===pinned[k]));
    launched=await callSource('launchNode',binding=>{attempted=true;need(!stopping&&code==='OK');child=dep.spawn(pinned.executable,[entry],{cwd:root,env:{...env,TEMP:pinned.temp,TMP:pinned.temp,...binding},windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],serialization:'json'});return child;},install);
    void launched.done.catch(()=>{fail('PROCESS');void close().catch(()=>{});});await gate();need(wire&&launched.child===child);
    bootstrapReadAttempted=true;bootstrapRead=wire.next(Math.min(5000,Math.max(1,Math.floor(deadline-dep.now())))); // FIRST original return, before INIT or validation.
    need(types.isPromise(bootstrapRead)&&!types.isProxy(bootstrapRead));bootstrapReadJoin=Promise.prototype.then.call(bootstrapRead,()=>{},()=>{}); // Settlement of THIS reader, not a replacement or timeout.
    await wire.send({schema:1,run:cfg.run,operation:cfg.operation,nodeResource:nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:jvmBinding.CRM_QA_CONTROL_RESOURCE,caseId:'SESSION',stage:'USER_SESSION',deadlineEpoch:cfg.deadlineEpoch,receiptSha256:pinned.receiptSha256,actorId});
    await gate();const value=await bootstrapRead;await gate();bootstrap=callSource('bootstrap',value);await gate();need(boundSeen&&!closedSeen&&wire.healthy()===true);return bootstrap;
  }catch{fail('PREPARATION');throw failure();}});void ready.catch(()=>{void close().catch(()=>{});});
  const done=ready.catch(()=>null).then(async()=>{if(unknownCreation())await unknown;if(child)await physical;if(bootstrapReadJoin)await bootstrapReadJoin;let verified=false;
    if(code==='OK')try{await gate();need(bootstrap&&peerSent&&boundSeen&&closedSeen&&disconnectObserved&&child.connected===false&&capture.verified()&&!buffer&&wire?.healthy()===true&&exitCode===0&&exitSignal===null&&row()?.verified===true);
      need(knownSecretVariants(bootstrap.nonce).every(v=>!capture.text('stdout').includes(v)&&!capture.text('stderr').includes(v)));
      need(terminal?.code==='OK'&&terminal.sessionSequenceObserved&&terminal.sequenceObserved&&terminal.fdClosed&&terminal.captureComplete&&terminal.originalsVerified&&terminal.counts?.functional===6&&terminal.counts?.assertions===4);
      need(callSource('finish')===true);verified=true;
    }catch{fail('SOURCE');}
    requestObservers();const joins=await Promise.allSettled(observers.map(s=>s.work));if(joins.some(s=>s.status==='rejected')){verified=false;fail('OBSERVER_CLOSE');}
    try{dep.cancel(timer);}catch{verified=false;fail('SCHEDULER');}if(verified)try{active();need(callSource('finish')===true);}catch{verified=false;fail('SOURCE');}
    sealed=true;observed=Object.freeze({passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',transportVerified:verified,sessionSequenceObserved:verified,
      exit:child?Object.freeze({code:Number.isInteger(exitCode)&&exitCode>=0&&exitCode<=255?exitCode:null,signal:exitSignal===null?null:'SIGNAL'}):null,summary:terminal??null});return observed;});void done.catch(()=>{});
  const handoffPeer=async(value,jvmCapability,...extra)=>{try{need(extra.length===0);await ready;await gate();need(!peerSent&&!peerPending&&wire.healthy()===true);peerPending=true;
    const peer=callSource('peer',value,jvmCapability);await gate();await wire.send(peer);await gate();peerSent=true;
  }catch{fail('PEER');void close().catch(()=>{});throw failure();}};
  function close(...extra){if(extra.length)return Promise.reject(failure());if(observed)return Promise.resolve(observed);if(closeWork)return closeWork;stopping=true;fail('STOPPED');const stop=requestStop();requestObservers();
    return closeWork=(async()=>{await ready.catch(()=>{});requestObservers();await Promise.all([stop,requestStop()]);return done;})();}
  const dispose=(...extra)=>{if(extra.length)return Promise.reject(failure());return disposeWork??=(async()=>{await done;if(unknownCreation())await unknown;
    need(!attempted||exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed);requestObservers();await Promise.all(observers.map(s=>s.work));
    await callSource('disposeNode');disposed=true;resolveLifetime();})().catch(()=>{fail('DISPOSE');throw failure();});};
  const summary=(...extra)=>{need(extra.length===0);return Object.freeze({schema:1,scope:'OWNED_USER_SESSION_PARTIAL',stage:'USER_SESSION',code,passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',attempted,childObserved:!!child,
    creationUnknown:!!unknownCreation(),peerSent,stopping,exited,closed,stdoutEof,stderrEof,stdoutClosed,stderrClosed,disconnectObserved,boundObserved:boundSeen,fdClosedObserved:closedSeen,terminalObserved:!!terminal,outputBytes:capture.bytes,disposed,
    observers:Object.freeze(observers.map(s=>Object.freeze({invoked:s.invoked,returned:s.returned,closeStarted:!!s.work,closed:s.closed,closeFailed:s.failed})))});};
  try{timer=dep.schedule(()=>{fail('DEADLINE');void close().catch(()=>{});},Math.max(1,Math.ceil(deadline-dep.now())));}catch{fail('SCHEDULER');stopping=true;}
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:done},bootstrap:{value:(...extra)=>{try{need(extra.length===0&&bootstrap);active();return bootstrap;}catch{throw failure();}}},handoffPeer:{value:handoffPeer},close:{value:close},dispose:{value:dispose},summary:{value:summary}});
  return {cap:Object.freeze(cap),lifetime};
}
