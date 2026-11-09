// Source-fixed SESSION parent transport. No Root routing, profile selection, or effects on import.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID,createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { types,TextDecoder as NativeTextDecoder } from 'node:util';
import { DirectResources,openControlReceiver,requireProcessEffectsActive } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { __privacySessionChildSource,__privacyContactChildSource } from './qa-business-runtime.mjs';
import { privacySessionEnd as sessionEnd,privacySessionSource as sessionSource } from './qa-privacy-session-contract.mjs';
import { privacyContactEnd,privacyContactSource,privacyContactBudgetMs } from './qa-privacy-browser-contact-contract.mjs';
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
const observationIntrinsics=Object.freeze({verified:OriginalOutputCapture.prototype.verified,text:OriginalOutputCapture.prototype.text,...Object.fromEntries(['summary','binding','capabilities'].map(k=>[k,DirectResources.prototype[k]]))});
const captureDescriptors=Object.freeze(Object.fromEntries(['write','end','verified','text'].map(k=>[k,Object.getOwnPropertyDescriptor(OriginalOutputCapture.prototype,k)]))),decoderDescriptors=Object.freeze(Object.fromEntries(['decode','encoding','fatal','ignoreBOM'].map(k=>[k,Object.getOwnPropertyDescriptor(NativeTextDecoder.prototype,k)])));
const sameDescriptor=(object,key,original)=>{const current=Object.getOwnPropertyDescriptor(object,key);return original?!!current&&['value','get','set','writable','enumerable','configurable'].every(k=>current[k]===original[k]):current===undefined;};
// The production entry has no dependency argument or boolean test mode. Its source lookup is imported and fixed.
export function startPrivacyBrowserSessionChild(options,...extra){try{need(extra.length===0);const result=start(options,native,__privacySessionChildSource);
  void retainPrivacyBrowserLifetime(result.lifetime).catch(()=>{});return result.cap;}catch{throw failure();}}
/** Explicit FAKE transport algorithm only. Even a genuine DR here NEVER registers a production proof. */
export function __startPrivacyBrowserSessionChild(options,dependencies,...extra){try{need(extra.length===0);const d=data(dependencies,[...Object.keys(native),'source']);
  return start(options,data(Object.fromEntries(Object.keys(native).map(k=>[k,d[k]])),Object.keys(native)),d.source).cap;}catch{throw failure();}}
export function startPrivacyBrowserContactChild(options,...extra){try{need(extra.length===0);const result=start(options,native,__privacyContactChildSource,true);void retainPrivacyBrowserLifetime(result.lifetime).catch(()=>{});return result.cap;}catch{throw new Error('PRIVACY_CONTACT_CHILD_REJECTED');}}
export function __startPrivacyBrowserContactChild(options,dependencies,...extra){try{need(extra.length===0);const d=data(dependencies,[...Object.keys(native),'source']);return start(options,data(Object.fromEntries(Object.keys(native).map(k=>[k,d[k]])),Object.keys(native)),d.source,true).cap;}catch{throw new Error('PRIVACY_CONTACT_CHILD_REJECTED');}}
function start(options,dep,lookup,contact=false){
  const entry=fileURLToPath(new URL(contact?'./qa-privacy-browser-contact-entry.mjs':'./qa-privacy-browser-session-entry.mjs',import.meta.url)),prefix=contact?'CRM_QA_PRIVACY_CONTACT_END ':'CRM_QA_PRIVACY_SESSION_END ',sourcePrefix=contact?'CRM_QA_PRIVACY_CONTACT_SOURCE ':'CRM_QA_PRIVACY_SESSION_SOURCE ';
  const privacySessionEnd=contact?privacyContactEnd:sessionEnd,privacySessionSource=contact?privacyContactSource:sessionSource,sequenceKey=contact?'contactSequenceObserved':'sessionSequenceObserved';
  const cfg=data(options,['controller','directory','env','run','operation','jvmCapability','deadlineEpoch','launchProof']);
  need(Object.values(dep).every(v=>typeof v==='function'&&!types.isProxy(v))&&typeof lookup==='function'&&!types.isProxy(lookup));
  // FIRST authority check, BEFORE directory/receipt/receiver/timer/FD/spawn effects. No controller metadata grants it.
  const source=lookup({controller:cfg.controller,launchProof:cfg.launchProof,jvmCapability:cfg.jvmCapability,run:cfg.run,operation:cfg.operation,deadlineEpoch:cfg.deadlineEpoch});
  const controller=cfg.controller,m=DirectResources.prototype;need(cfg.directory===source.directory&&cfg.directory===path.join(root,'reports','privacy-browser',cfg.run));
  const sf=Object.freeze(Object.fromEntries(['current','retainNode','launchNode','bootstrap','peer','finish','disposeNode'].map(k=>[k,method(source,k)]))),callSource=(k,...args)=>Reflect.apply(sf[k],source,args);
  need(cfg.env&&typeof cfg.env==='object'&&!types.isProxy(cfg.env)&&[Object.prototype,null].includes(Object.getPrototypeOf(cfg.env)));const env=Object.create(null);
  for(const key of ['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','LANG']){const d=Object.getOwnPropertyDescriptor(cfg.env,key);if(d){need('value'in d&&typeof d.value==='string');env[key]=d.value;}}
  env.CRM_QA_RUN_ID=cfg.run;env.CRM_QA_BUSINESS_OPERATION=cfg.operation;
  const epoch=dep.epoch(),started=dep.now(),remaining=cfg.deadlineEpoch-epoch;need(Number.isFinite(started)&&Number.isFinite(epoch)&&remaining>0&&remaining<=(contact?privacyContactBudgetMs:600000));
  need(globalThis.TextDecoder===NativeTextDecoder);const deadline=Math.min(source.monotonicEnd,started+remaining),capture=new OriginalOutputCapture(8388608),capability=source.nodeCapability,nodeBinding=source.nodeBinding,jvmBinding=source.jvmBinding;
  // Retain both original decoders before any gate/creator/stream processing; never rebase them at EOF or lookup.
  const captureOriginal={capture,channels:Object.getOwnPropertyDescriptor(capture,'channels'),states:['stdout','stderr'].map(k=>{const channel=Object.getOwnPropertyDescriptor(capture.channels,k),state=channel.value,decoder=Object.getOwnPropertyDescriptor(state,'decoder');return {channel,state,decoder,ref:decoder.value};})};
  const slot=()=>({invoked:false,returned:false,ref:null,fns:null,valid:false,work:null,closed:false,failed:false}),observers=[slot(),slot()],unknown=new Promise(()=>{});
  let code='OK',stopping=false,attempted=false,child,launched,wire,bootstrapReadAttempted=false,bootstrapRead,bootstrapReadJoin,bootstrapReadSettled=false,bootstrap,terminal,sourceFrame,peerSent=false,peerPending=false,buffer='',timer,lastNow=started,observed,closeWork,disposeWork,disposed=false,sealed=false,pinnedOriginal,observationAnchor,closedAnchor,observationRevoked=false;
  let stdoutEof=false,stderrEof=false,stdoutClosed=false,stderrClosed=false,exited=false,closed=false,exitCode=null,exitSignal=null,boundSeen=false,closedSeen=false,disconnectObserved=false,captureFault=false;const streamsOriginal={stdout:null,stderr:null};
  let resolvePhysical,resolveLifetime;const physical=new Promise(resolve=>{resolvePhysical=resolve;}),lifetime=new Promise(resolve=>{resolveLifetime=resolve;});
  const fail=v=>{if(code==='OK')code=v;},notify=()=>{if(exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed)resolvePhysical();};
  const captureCurrent=()=>{try{need(!observationRevoked&&globalThis.TextDecoder===NativeTextDecoder&&capture===captureOriginal.capture&&Object.getPrototypeOf(capture)===OriginalOutputCapture.prototype&&sameDescriptor(capture,'channels',captureOriginal.channels));
    need(Object.keys(captureDescriptors).every(k=>sameDescriptor(OriginalOutputCapture.prototype,k,captureDescriptors[k])&&!Object.hasOwn(capture,k))&&Object.keys(decoderDescriptors).every(k=>sameDescriptor(NativeTextDecoder.prototype,k,decoderDescriptors[k])));
    need(captureOriginal.states[0].ref!==captureOriginal.states[1].ref&&['stdout','stderr'].every((k,i)=>{const v=captureOriginal.states[i];return sameDescriptor(captureOriginal.channels.value,k,v.channel)&&sameDescriptor(v.state,'decoder',v.decoder)&&!types.isProxy(v.ref)&&Object.getPrototypeOf(v.ref)===NativeTextDecoder.prototype&&Object.keys(decoderDescriptors).every(key=>!Object.hasOwn(v.ref,key))&&Reflect.apply(decoderDescriptors.encoding.get,v.ref,[])==='utf-8'&&Reflect.apply(decoderDescriptors.fatal.get,v.ref,[])===true&&Reflect.apply(decoderDescriptors.ignoreBOM.get,v.ref,[])===false;}));return true;
  }catch{observationRevoked=true;throw failure();}};
  const captureHashes=()=>['stdout','stderr'].map(k=>{const h=createHash('sha256');for(const b of capture.channels[k].chunks)h.update(b);return h.digest('hex');}); // Original bytes, no new/replacement decoder in the readonly query.
  const unknownCreation=()=>attempted&&!child||bootstrapReadAttempted&&!bootstrapReadJoin||observers.some(s=>s.invoked&&(!s.returned||!s.ref||!s.valid));
  const row=()=>m.summary.call(controller).resources.find(r=>r.resourceId===nodeBinding.CRM_QA_CONTROL_RESOURCE);
  const active=()=>{const now=dep.now();need(Number.isFinite(now)&&now>=lastNow&&now<deadline);lastNow=now;need(!stopping&&code==='OK');captureCurrent();need(callSource('current')===true);};
  const call=(s,k)=>Reflect.apply(s.fns[k],s.ref,[]);
  const requestObserverClose=s=>{if(!s.ref||!s.fns?.close)return;if(!s.work){try{s.closeOriginal=call(s,'close');s.work=Promise.resolve(s.closeOriginal).then(()=>{s.closed=true;},()=>{s.failed=true;fail('OBSERVER_CLOSE');throw failure();});}
    catch{s.failed=true;fail('OBSERVER_CLOSE');s.work=Promise.reject(failure());}void s.work.catch(()=>{});}return s.work;};
  const requestObservers=()=>{for(const s of observers)requestObserverClose(s);};
  const openObserver=async(s,binding)=>{s.invoked=true;s.ref=await dep.receiver(binding.CRM_QA_STOP_FILE,cfg.run,binding.CRM_QA_CONTROL_RESOURCE,binding.CRM_QA_CONTROL_HASH,dep.owned);s.returned=true;
    const f=Object.create(null);let valid=true;for(const k of ['close','bootstrapAllowed','stopped'])try{f[k]=method(s.ref,k);}catch{valid=false;}s.binding=binding;s.fns=Object.freeze(f);s.valid=valid;if(stopping||!valid)requestObserverClose(s);need(valid&&Object.getOwnPropertyDescriptor(s.ref,'controlHash')?.value===binding.CRM_QA_CONTROL_HASH);};
  const gate=async()=>{active();for(const s of observers)if(s.returned){need(s.valid);need(await call(s,'bootstrapAllowed')===true);active();need(await call(s,'stopped')===false);active();}};
  const listen=(target,event,fn,once=false)=>{need(target&&typeof target.on==='function'&&typeof target.once==='function');target[once?'once':'on'](event,fn);};
  const install=(original,acknowledge)=>{child=original; // FIRST statement retains the exact returned ChildProcess.
    streamsOriginal.stdout=Object.getOwnPropertyDescriptor(child,'stdout')?.value;streamsOriginal.stderr=Object.getOwnPropertyDescriptor(child,'stderr')?.value;
    wire=dep.messages(child);
    listen(child,'disconnect',()=>{disconnectObserved=true;if(!sealed&&!peerSent&&!peerPending){fail('IPC');void close().catch(()=>{});}});
    listen(child,'error',()=>{if(!sealed){fail('PROCESS');void close().catch(()=>{});}});
    listen(child,'exit',(value,signal)=>{exited=true;exitCode=value;exitSignal=signal;if(value!==0||signal!==null)fail('EXIT');notify();},true);
    listen(child,'close',(value,signal)=>{closed=true;if(!exited||value!==exitCode||signal!==exitSignal)fail('TERMINALS');notify();},true);
    for(const channel of ['stdout','stderr']){const stream=streamsOriginal[channel];listen(stream,'error',()=>{captureFault=true;fail('OUTPUT');void close().catch(()=>{});});
      listen(stream,'end',()=>{if(channel==='stdout')stdoutEof=true;else stderrEof=true;try{captureCurrent();need(capture.end(channel)==='');captureCurrent();}catch{fail('OUTPUT');}notify();},true);
      listen(stream,'close',()=>{if(channel==='stdout'){stdoutClosed=true;if(!stdoutEof){captureFault=true;fail('EOF');}}else{stderrClosed=true;if(!stderrEof){captureFault=true;fail('EOF');}}notify();},true);
      listen(stream,'data',bytes=>{if(sealed){captureFault=true;fail('SOURCE');return;}try{captureCurrent();need(Buffer.isBuffer(bytes));const text=capture.write(channel,bytes);captureCurrent();if(channel==='stderr'){need(bytes.length===0);return;}buffer+=text;need(buffer.length<=16384);
        for(let end;(end=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);
          if(line.startsWith('CRM_QA_CONTROL ')){need(!sourceFrame&&!terminal);const match=line.match(/^CRM_QA_CONTROL run=([a-zA-Z0-9-]+) resource=([a-zA-Z0-9-]+) controlHash=([a-f0-9]{64}) receiver=([1-9][0-9]*) phase=(BOUND|CLOSED)$/);
            need(match&&match[1]===cfg.run&&match[2]===nodeBinding.CRM_QA_CONTROL_RESOURCE&&match[3]===nodeBinding.CRM_QA_CONTROL_HASH&&Number.isSafeInteger(child.pid)&&+match[4]===child.pid);
            need(match[5]==='BOUND'?!boundSeen&&!closedSeen:boundSeen&&!closedSeen);need(acknowledge(line)===true);if(match[5]==='BOUND')boundSeen=true;else closedSeen=true;
          }else if(line.startsWith(sourcePrefix)){need(boundSeen&&closedSeen&&peerSent&&!sourceFrame&&!terminal&&line.length<=4096);sourceFrame=privacySessionSource(JSON.parse(line.slice(sourcePrefix.length)),{run:cfg.run,operation:cfg.operation,nodeResource:nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:jvmBinding.CRM_QA_CONTROL_RESOURCE,receiver:child.pid});need(line===sourcePrefix+JSON.stringify(sourceFrame));}
          else{need(boundSeen&&closedSeen&&peerSent&&line.startsWith(prefix)&&!terminal);terminal=privacySessionEnd(JSON.parse(line.slice(prefix.length)));if(terminal[sequenceKey])need(sourceFrame);}}
      }catch{captureFault=true;fail('SOURCE');void close().catch(()=>{});}});
    }
  };
  const requestStop=async()=>{if(child)try{await m.stop.call(controller,capability);}catch{fail('STOP');}};
  const ready=Promise.resolve().then(async()=>{try{need(callSource('retainNode')===true);await gate();await dep.owned(cfg.directory);await gate();await openObserver(observers[0],jvmBinding);await gate();await openObserver(observers[1],nodeBinding);await gate();
    const pinned=data(await dep.pin(gate),['checkout','executable','nodeSha256','temp','receiptSha256','browserSha256']);await gate();need([pinned.checkout,pinned.executable,pinned.temp].every(v=>typeof v==='string'&&path.isAbsolute(v))&&pinned.checkout===nodeBinding.CRM_QA_CHECKOUT_ROOT&&[pinned.nodeSha256,pinned.receiptSha256,pinned.browserSha256].every(hex));
    const actorId=dep.actorUUID();need(uuid(actorId));await gate();const again=data(await dep.pin(gate),Object.keys(pinned));await gate();need(Object.keys(pinned).every(k=>again[k]===pinned[k]));pinnedOriginal=Object.freeze(pinned);
    launched=await callSource('launchNode',binding=>{attempted=true;need(!stopping&&code==='OK');child=dep.spawn(pinned.executable,[entry],{cwd:root,env:{...env,TEMP:pinned.temp,TMP:pinned.temp,...binding},windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],serialization:'json'});return child;},install);
    void launched.done.catch(()=>{fail('PROCESS');void close().catch(()=>{});});await gate();need(wire&&launched.child===child);
    const bootRemaining=Math.floor(Math.min(deadline-dep.now(),cfg.deadlineEpoch-dep.epoch()));need(Number.isFinite(bootRemaining)&&bootRemaining>=1);
    bootstrapReadAttempted=true;bootstrapRead=wire.next(Math.min(180000,bootRemaining)); // Startup/SDK/app readiness, not JVM AUTH5. SAME original reader, before INIT.
    need(types.isPromise(bootstrapRead)&&!types.isProxy(bootstrapRead));bootstrapReadJoin=Promise.prototype.then.call(bootstrapRead,()=>{bootstrapReadSettled=true;},()=>{bootstrapReadSettled=true;}); // Settlement of THIS reader, not a replacement or timeout.
    await wire.send({schema:1,run:cfg.run,operation:cfg.operation,nodeResource:nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:jvmBinding.CRM_QA_CONTROL_RESOURCE,caseId:contact?'CONTACT':'SESSION',stage:contact?'CONTACT':'USER_SESSION',deadlineEpoch:cfg.deadlineEpoch,receiptSha256:pinned.receiptSha256,actorId});
    await gate();const value=await bootstrapRead;await gate();bootstrap=callSource('bootstrap',value);await gate();need(boundSeen&&!closedSeen&&wire.healthy()===true);return bootstrap;
  }catch{fail('PREPARATION');throw failure();}});void ready.catch(()=>{void close().catch(()=>{});});
  const done=ready.catch(()=>null).then(async()=>{if(unknownCreation())await unknown;if(child)await physical;if(bootstrapReadJoin)await bootstrapReadJoin;let verified=false;
    if(code==='OK')try{await gate();need(bootstrap&&peerSent&&boundSeen&&closedSeen&&disconnectObserved&&child.connected===false&&capture.verified()&&!buffer&&wire?.healthy()===true&&exitCode===0&&exitSignal===null&&row()?.verified===true);
      need(knownSecretVariants(bootstrap.nonce).every(v=>!capture.text('stdout').includes(v)&&!capture.text('stderr').includes(v)));
      need(sourceFrame&&terminal?.code==='OK'&&terminal[sequenceKey]&&terminal.sequenceObserved&&terminal.fdClosed&&terminal.captureComplete&&terminal.originalsVerified&&terminal.counts?.functional===(contact?7:6)&&terminal.counts?.assertions===4&&(!contact||terminal.counts.phaseControls===2));
      need(callSource('finish')===true);verified=true;
    }catch{fail('SOURCE');}
    requestObservers();const joins=await Promise.allSettled(observers.map(s=>s.work));if(joins.some(s=>s.status==='rejected')){verified=false;fail('OBSERVER_CLOSE');}
    try{dep.cancel(timer);}catch{verified=false;fail('SCHEDULER');}if(verified)try{active();need(callSource('finish')===true);}catch{verified=false;fail('SOURCE');}
    sealed=true;closedAnchor={child,pid:child?Object.getOwnPropertyDescriptor(child,'pid')?.value:null,bootstrapRead,bootstrapReadJoin,channels:capture.channels,states:['stdout','stderr'].map(k=>({state:capture.channels[k],chunks:capture.channels[k].chunks,buffers:[...capture.channels[k].chunks]})),hashes:captureHashes(),readers:observers.map(s=>({ref:s.ref,work:s.work,closeOriginal:s.closeOriginal}))};if(verified)observationAnchor={child,pid:child.pid,stdout:child.stdout,stderr:child.stderr,bootstrapRead,bootstrapReadJoin,channels:capture.channels,states:['stdout','stderr'].map((k,i)=>({state:capture.channels[k],decoder:captureOriginal.states[i].ref,chunks:capture.channels[k].chunks,buffers:[...capture.channels[k].chunks]})),hashes:captureHashes(),readers:observers.map(s=>({ref:s.ref,work:s.work,closeOriginal:s.closeOriginal}))};observed=Object.freeze({passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',transportVerified:verified,[sequenceKey]:verified,
      exit:child?Object.freeze({code:Number.isInteger(exitCode)&&exitCode>=0&&exitCode<=255?exitCode:null,signal:exitSignal===null?null:'SIGNAL'}):null,summary:terminal??null});return observed;});void done.catch(()=>{});
  const handoffPeer=async(value,jvmCapability,...extra)=>{try{need(extra.length===0);await ready;await gate();need(!peerSent&&!peerPending&&wire.healthy()===true);peerPending=true;
    const peer=callSource('peer',value,jvmCapability);await gate();await wire.send(peer);await gate();peerSent=true;
  }catch{fail('PEER');void close().catch(()=>{});throw failure();}};
  function close(...extra){if(extra.length)return Promise.reject(failure());if(observed)return Promise.resolve(observed);if(closeWork)return closeWork;stopping=true;fail('STOPPED');const stop=requestStop();requestObservers();
    return closeWork=(async()=>{await ready.catch(()=>{});requestObservers();await Promise.all([stop,requestStop()]);return done;})();}
  const dispose=(...extra)=>{if(extra.length)return Promise.reject(failure());return disposeWork??=(async()=>{await done;if(unknownCreation())await unknown;
    need(!attempted||exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed);requestObservers();await Promise.all(observers.map(s=>s.work));
    await callSource('disposeNode');disposed=true;resolveLifetime();})().catch(()=>{fail('DISPOSE');throw failure();});};
  const summary=(...extra)=>{need(extra.length===0);return Object.freeze({schema:1,scope:contact?'OWNED_CONTACT_PARTIAL':'OWNED_USER_SESSION_PARTIAL',stage:contact?'CONTACT':'USER_SESSION',code,passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',attempted,childObserved:!!child,
    creationUnknown:!!unknownCreation(),peerSent,stopping,exited,closed,stdoutEof,stderrEof,stdoutClosed,stderrClosed,disconnectObserved,boundObserved:boundSeen,fdClosedObserved:closedSeen,terminalObserved:!!terminal,outputBytes:capture.bytes,disposed,
    observers:Object.freeze(observers.map(s=>Object.freeze({invoked:s.invoked,returned:s.returned,closeStarted:!!s.work,closed:s.closed,closeFailed:s.failed})))});};
  try{timer=dep.schedule(()=>{fail('DEADLINE');void close().catch(()=>{});},Math.max(1,Math.ceil(deadline-dep.now())));}catch{fail('SCHEDULER');stopping=true;}
  const sourceObservation=(outcome,...extra)=>{try{need(extra.length===0&&outcome===observed&&!observationRevoked&&observationAnchor&&code==='OK'&&sealed&&disposed&&!stopping&&sourceFrame&&bootstrapReadSettled&&exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed&&disconnectObserved&&child.connected===false&&exitCode===0&&exitSignal===null);
    const a=observationAnchor,now=dep.now();need(Number.isFinite(now)&&now>=(a.lastReadNow??lastNow)&&now<deadline&&dep.epoch()<cfg.deadlineEpoch&&child===a.child&&Object.getOwnPropertyDescriptor(child,'pid')?.value===a.pid&&Object.getOwnPropertyDescriptor(child,'stdout')?.value===a.stdout&&Object.getOwnPropertyDescriptor(child,'stderr')?.value===a.stderr&&bootstrapRead===a.bootstrapRead&&bootstrapReadJoin===a.bootstrapReadJoin&&Object.keys(sf).every(k=>method(source,k)===sf[k]));a.lastReadNow=now;
    captureCurrent();need(Object.keys(observationIntrinsics).every(k=>['verified','text'].includes(k)?OriginalOutputCapture.prototype[k]===observationIntrinsics[k]:DirectResources.prototype[k]===observationIntrinsics[k])&&observationIntrinsics.verified.call(capture));
    need(capture.channels===a.channels&&['stdout','stderr'].every((k,i)=>{const s=capture.channels[k],v=a.states[i];return s===v.state&&Object.getOwnPropertyDescriptor(s,'decoder')?.value===v.decoder&&s.chunks===v.chunks&&s.chunks.length===v.buffers.length&&s.chunks.every((b,j)=>b===v.buffers[j]);})&&captureHashes().every((h,i)=>h===a.hashes[i]));
    need(observers.every((s,i)=>s.ref===a.readers[i].ref&&s.work===a.readers[i].work&&s.closeOriginal===a.readers[i].closeOriginal&&s.returned&&s.valid&&s.closed&&!s.failed&&Object.keys(s.fns).every(k=>method(s.ref,k)===s.fns[k])&&Object.getOwnPropertyDescriptor(s.ref,'controlHash')?.value===s.binding.CRM_QA_CONTROL_HASH));
    const row=observationIntrinsics.summary.call(controller).resources.find(v=>v.resourceId===nodeBinding.CRM_QA_CONTROL_RESOURCE),binding=observationIntrinsics.binding.call(controller,capability),jvm=observationIntrinsics.binding.call(controller,cfg.jvmCapability),caps=observationIntrinsics.capabilities.call(controller);need(caps.length===2&&caps.includes(capability)&&caps.includes(cfg.jvmCapability)&&Object.keys(jvmBinding).every(k=>jvm[k]===jvmBinding[k])&&row&&row.pid===a.pid&&row.verified&&row.disposed&&!row.failed&&row.bindings===1&&row.closures===1&&Object.keys(nodeBinding).every(k=>binding[k]===nodeBinding[k]));
    return Object.freeze({schema:1,scope:contact?'CONTACT_CHILD_ORIGINAL_SOURCE_AT_CUT':'SESSION_CHILD_ORIGINAL_SOURCE_AT_CUT',verified:true,source:sourceFrame,bootstrapReaderJoined:true,receiverOriginalsClosed:true,terminals:summary(),capture:Object.freeze({bytes:capture.bytes,limit:capture.limit,stdoutSha256:a.hashes[0],stderrSha256:a.hashes[1]}),pins:pinnedOriginal,collectorDirectlyAvailableInRoot:false});
  }catch{observationRevoked=true;throw failure();}};
  const rollbackObservation=(outcome,...extra)=>{try{need(extra.length===0&&outcome===observed&&closedAnchor&&sealed&&disposed&&!captureFault&&!unknownCreation()&&(!bootstrapReadAttempted||bootstrapReadSettled)&&!peerPending&&!peerSent);captureCurrent();const a=closedAnchor;
    need(a.child===child&&a.bootstrapRead===bootstrapRead&&a.bootstrapReadJoin===bootstrapReadJoin&&Object.keys(sf).every(k=>method(source,k)===sf[k])&&Object.keys(observationIntrinsics).every(k=>['verified','text'].includes(k)?OriginalOutputCapture.prototype[k]===observationIntrinsics[k]:DirectResources.prototype[k]===observationIntrinsics[k]));
    need(capture.channels===a.channels&&['stdout','stderr'].every((k,i)=>{const s=capture.channels[k],v=a.states[i];return s===v.state&&s.chunks===v.chunks&&s.chunks.length===v.buffers.length&&s.chunks.every((b,j)=>b===v.buffers[j]);})&&captureHashes().every((h,i)=>h===a.hashes[i]));
    need(observers.every((s,i)=>!s.invoked||s.returned&&s.valid&&s.closed&&!s.failed&&s.ref===a.readers[i].ref&&s.work===a.readers[i].work&&s.closeOriginal===a.readers[i].closeOriginal&&Object.keys(s.fns).every(k=>method(s.ref,k)===s.fns[k])&&Object.getOwnPropertyDescriptor(s.ref,'controlHash')?.value===s.binding.CRM_QA_CONTROL_HASH));
    const binding=observationIntrinsics.binding.call(controller,capability),row=observationIntrinsics.summary.call(controller).resources.find(v=>v.resourceId===nodeBinding.CRM_QA_CONTROL_RESOURCE);need(row&&row.disposed&&!row.failed&&Object.keys(nodeBinding).every(k=>binding[k]===nodeBinding[k]));
    if(attempted)need(child&&Object.getOwnPropertyDescriptor(child,'pid')?.value===a.pid&&Object.getOwnPropertyDescriptor(child,'stdout')?.value===streamsOriginal.stdout&&Object.getOwnPropertyDescriptor(child,'stderr')?.value===streamsOriginal.stderr&&row.pid===a.pid&&boundSeen&&closedSeen&&row.verified&&row.bindings===1&&row.closures===1&&exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed&&disconnectObserved&&child.connected===false&&observationIntrinsics.verified.call(capture));
    else need(!child&&row.pid===null&&row.bindings===0&&row.closures===0&&capture.bytes===0&&!capture.failed);
    return Object.freeze({schema:1,scope:contact?'CONTACT_PRE_JVM_CHILD_CLOSURE_ONLY':'SESSION_PRE_JVM_CHILD_CLOSURE_ONLY',closed:true,nodeCreated:attempted,bootstrapReaderJoined:!bootstrapReadAttempted||bootstrapReadSettled,receiversClosed:true,passed:false,rootAcceptance:false});
  }catch{observationRevoked=true;throw failure();}};
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:done},bootstrap:{value:(...extra)=>{try{need(extra.length===0&&bootstrap);active();return bootstrap;}catch{throw failure();}}},handoffPeer:{value:handoffPeer},close:{value:close},dispose:{value:dispose},summary:{value:summary},sourceObservation:{value:sourceObservation},rollbackObservation:{value:rollbackObservation}});
  return {cap:Object.freeze(cap),lifetime};
}
