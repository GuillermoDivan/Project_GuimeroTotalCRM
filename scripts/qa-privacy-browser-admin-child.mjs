// Source-fixed ADMIN parent adapter only. No runtime routing/CLI selector or launch on import.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { types } from 'node:util';
import { DirectResources,openControlReceiver } from './qa-process-effects.mjs';
import { privateMessages,privacySetupJvmBinding } from './qa-business-browser-child.mjs';
import { privacyAdminBootstrap,privacyAdminEnd } from './qa-privacy-admin-contract.mjs';
import { OriginalOutputCapture,owned,root,shaFile } from './qa-runtime.mjs';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';
const entry=fileURLToPath(new URL('./qa-privacy-browser-admin-entry.mjs',import.meta.url)),receiptFile=path.join(root,'reports','tool-cache','frontend-receipt.json');
const prefix='CRM_QA_PRIVACY_ADMIN_END ',failure=()=>new Error('PRIVACY_ADMIN_CHILD_REJECTED'),need=v=>{if(!v)throw failure();};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
function exact(v,keys){need(v&&typeof v==='object'&&!types.isProxy(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v)));const names=Reflect.ownKeys(v);need(names.length===keys.length&&names.every(k=>keys.includes(k)));
  const out=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d);out[k]=d.value;}return out;}
const method=(v,k)=>{need(v&&!types.isProxy(v));const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d&&typeof d.value==='function');return d.value;};
const native=Object.freeze({spawn,owned,shaFile,actorUUID:randomUUID,receiver:openControlReceiver,epoch:()=>Date.now(),now:()=>performance.now(),schedule:setTimeout,cancel:clearTimeout});
export function startPrivacyBrowserAdminChild(options){return start(options,native);}
export function __startPrivacyBrowserAdminChild(options,dependencies){return start(options,exact(dependencies,Object.keys(native)));}
function start(options,dep){
  const cfg=exact(options,['controller','directory','env','run','operation','jvmCapability','deadlineEpoch']),controller=cfg.controller,m=DirectResources.prototype;
  need(controller&&!types.isProxy(controller)&&controller instanceof DirectResources&&controller.runId===cfg.run&&typeof cfg.run==='string'
    &&/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cfg.run)&&uuid(cfg.operation)&&cfg.directory===path.join(root,'reports','privacy-browser',cfg.run)
    &&Object.values(dep).every(v=>typeof v==='function'));
  const epoch=dep.epoch(),started=dep.now(),remaining=cfg.deadlineEpoch-epoch;need(Number.isSafeInteger(cfg.deadlineEpoch)&&Number.isFinite(epoch)&&Number.isFinite(started)&&remaining>0&&remaining<=600000);
  const deadline=started+remaining,jvmBinding=privacySetupJvmBinding(controller,cfg.jvmCapability,'PREPARED'),jvmResource=jvmBinding.CRM_QA_CONTROL_RESOURCE,capture=new OriginalOutputCapture(8388608);
  need(cfg.env&&typeof cfg.env==='object'&&!types.isProxy(cfg.env));const env=Object.create(null);
  for(const key of ['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','LANG']){
    const d=Object.getOwnPropertyDescriptor(cfg.env,key);if(d){need('value'in d&&typeof d.value==='string');env[key]=d.value;}}
  env.CRM_QA_RUN_ID=cfg.run;env.CRM_QA_BUSINESS_OPERATION=cfg.operation;
  const slot=()=>({invoked:false,returned:false,ref:null,fns:null,valid:false,work:null,closed:false,failed:false}),jvmObserver=slot(),nodeObserver=slot(),observers=[jvmObserver,nodeObserver];
  const unknown=new Promise(()=>{});let code='OK',stopping=false,preparing=false,attempted=false,capability,nodeBinding,child,launched,wire,bootstrap,terminal,peerSent=false,peerPending=false;
  let stdoutEof=false,stderrEof=false,stdoutClosed=false,stderrClosed=false,exited=false,closed=false,exitCode=null,exitSignal=null,boundSeen=false,closedSeen=false,buffer='',timer,observed,closeWork,disposeWork,disposed=false,lastNow=started;
  let resolvePhysical;const physical=new Promise(resolve=>{resolvePhysical=resolve;});
  const fail=v=>{if(code==='OK')code=v;};
  const notify=()=>{if(exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed)resolvePhysical();};
  const call=(s,k)=>Reflect.apply(s.fns[k],s.ref,[]);
  const unknownCreation=()=>preparing||attempted&&!child||observers.some(s=>s.invoked&&(!s.returned||!s.ref||!s.valid));
  const requestObserverClose=s=>{if(!s.ref||!s.fns?.close)return;if(!s.work){try{s.work=Promise.resolve(call(s,'close')).then(()=>{s.closed=true;},()=>{s.failed=true;fail('OBSERVER_CLOSE');throw failure();});}
    catch{s.failed=true;fail('OBSERVER_CLOSE');s.work=Promise.reject(failure());}void s.work.catch(()=>{});}return s.work;};
  const requestObservers=()=>{for(const s of observers)requestObserverClose(s);};
  const openObserver=async(s,binding)=>{s.invoked=true;s.ref=await dep.receiver(binding.CRM_QA_STOP_FILE,cfg.run,binding.CRM_QA_CONTROL_RESOURCE,binding.CRM_QA_CONTROL_HASH,dep.owned);s.returned=true;
    const f=Object.create(null);let valid=true;for(const k of ['close','bootstrapAllowed','stopped'])try{f[k]=method(s.ref,k);}catch{valid=false;}s.fns=Object.freeze(f);s.valid=valid;
    if(stopping||!valid)requestObserverClose(s);need(valid);};
  const row=()=>capability?m.summary.call(controller).resources.find(r=>r.resourceId===nodeBinding.CRM_QA_CONTROL_RESOURCE):null;
  const active=()=>{const now=dep.now();if(!Number.isFinite(now)||now<lastNow||now>=deadline){fail('DEADLINE');return false;}lastNow=now;return !stopping&&code==='OK';};
  const currentJvm=phase=>{const current=privacySetupJvmBinding(controller,cfg.jvmCapability,phase);need(['CRM_QA_STOP_FILE','CRM_QA_CONTROL_RESOURCE','CRM_QA_CONTROL_HASH'].every(k=>current[k]===jvmBinding[k]));};
  const gate=async(phase='PREPARED')=>{need(active());currentJvm(phase);for(const s of observers)if(s.returned){need(s.valid);const allowed=await call(s,'bootstrapAllowed');need(active());currentJvm(phase);need(allowed===true);
    const stopped=await call(s,'stopped');need(active());currentJvm(phase);need(stopped===false);}};
  const receipt=async()=>{await gate();const file=await dep.owned(receiptFile);await gate();const hash=await dep.shaFile(file);await gate();need(typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash));return hash;};
  const listen=(target,event,fn,once=false)=>{try{need(target&&typeof target.on==='function');target[once?'once':'on'](event,fn);}catch{fail('OBSERVER');}};
  const install=(original,acknowledge)=>{child=original;try{wire=privateMessages(child);}catch{fail('IPC');}
    listen(child,'disconnect',()=>{if(!peerSent&&!peerPending){fail('IPC');void close().catch(()=>{});}});
    listen(child,'error',()=>{fail('PROCESS');void close().catch(()=>{});});
    listen(child,'exit',(value,signal)=>{exited=true;exitCode=value;exitSignal=signal;if(value!==0||signal!==null)fail('EXIT');notify();},true);
    listen(child,'close',(value,signal)=>{closed=true;if(!exited||value!==exitCode||signal!==exitSignal)fail('TERMINALS');notify();},true);
    for(const channel of ['stdout','stderr']){const stream=child[channel];listen(stream,'error',()=>{fail('OUTPUT');void close().catch(()=>{});});
      listen(stream,'end',()=>{if(channel==='stdout')stdoutEof=true;else stderrEof=true;try{need(capture.end(channel)==='');}catch{fail('OUTPUT');}notify();},true);
      listen(stream,'close',()=>{if(channel==='stdout'){stdoutClosed=true;if(!stdoutEof)fail('EOF');}else{stderrClosed=true;if(!stderrEof)fail('EOF');}notify();},true);
      listen(stream,'data',bytes=>{try{const text=capture.write(channel,bytes);if(channel==='stderr'){need(bytes.length===0);return;}buffer+=text;need(buffer.length<=16384);
        for(let end;(end=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);
          if(line.startsWith('CRM_QA_CONTROL ')){const match=line.match(/^CRM_QA_CONTROL run=([a-zA-Z0-9-]+) resource=([a-zA-Z0-9-]+) controlHash=([a-f0-9]{64}) receiver=([1-9][0-9]*) phase=(BOUND|CLOSED)$/);
            need(match&&match[1]===cfg.run&&match[2]===nodeBinding.CRM_QA_CONTROL_RESOURCE&&match[3]===nodeBinding.CRM_QA_CONTROL_HASH&&Number.isSafeInteger(child.pid)&&+match[4]===child.pid);
            need(match[5]==='BOUND'?!boundSeen&&!closedSeen:boundSeen&&!closedSeen);need(acknowledge(line)===true);if(match[5]==='BOUND')boundSeen=true;else closedSeen=true;
          }else{need(boundSeen&&closedSeen&&line.startsWith(prefix)&&!terminal);terminal=privacyAdminEnd(JSON.parse(line.slice(prefix.length)));}}
      }catch{fail('SOURCE');void close().catch(()=>{});}});
    }
  };
  const requestStop=async()=>{if(capability&&child)try{await m.stop.call(controller,capability);}catch{fail('STOP');}};
  const ready=Promise.resolve().then(async()=>{try{
    await gate();await dep.owned(cfg.directory);await gate();await openObserver(jvmObserver,jvmBinding);await gate();const receiptSha256=await receipt();await gate();
    const actorId=dep.actorUUID();need(uuid(actorId));await gate();preparing=true;capability=await m.prepare.call(controller,path.join(cfg.directory,'privacy-admin-node-control.ctl'));preparing=false;
    nodeBinding=m.binding.call(controller,capability);need(nodeBinding.CRM_QA_CONTROL_RESOURCE!==jvmResource);await gate();await openObserver(nodeObserver,nodeBinding);await gate();need(await receipt()===receiptSha256);await gate();
    need(row()?.phase==='PREPARED'&&!row().disposed&&!row().failed);
    launched=await m.launch.call(controller,capability,binding=>{attempted=true;need(active());currentJvm('PREPARED');child=dep.spawn(process.execPath,[entry],{cwd:root,env:{...env,...binding},windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],serialization:'json'});return child;},install);
    void launched.done.catch(()=>{fail('PROCESS');void close().catch(()=>{});});await gate();need(wire&&child===launched.child);
    const incoming=wire.next(Math.max(1,Math.floor(deadline-dep.now())));void incoming.catch(()=>{}); // Arm BEFORE INIT send can synchronously produce bootstrap.
    await wire.send({schema:1,run:cfg.run,operation:cfg.operation,nodeResource:nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource,caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',deadlineEpoch:cfg.deadlineEpoch,receiptSha256,actorId});
    await gate();const value=await incoming;await gate();bootstrap=privacyAdminBootstrap(value,{run:cfg.run,operation:cfg.operation,nodeResource:nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource,deadlineEpoch:cfg.deadlineEpoch});
    need(boundSeen&&!closedSeen&&row()?.phase==='BOUND'&&wire.healthy()===true);return bootstrap;
  }catch{fail('PREPARATION');throw failure();}});void ready.catch(()=>{void close().catch(()=>{});});
  const done=ready.catch(()=>null).then(async()=>{if(unknownCreation())await unknown;if(child)await physical;if(code==='OK')active();let safe=false;
    try{safe=!!bootstrap&&capture.verified()&&knownSecretVariants(bootstrap.nonce).every(value=>!capture.text('stdout').includes(value)&&!capture.text('stderr').includes(value));}catch{fail('SOURCE');}
    const r=row(),verified=code==='OK'&&safe&&!buffer&&wire?.healthy()===true&&peerSent&&boundSeen&&closedSeen&&exited&&closed&&stdoutClosed&&stderrClosed&&exitCode===0&&exitSignal===null&&r?.verified===true&&!r.disposed
      &&terminal?.code==='OK'&&terminal?.fdClosed===true&&terminal?.captureComplete===true&&terminal?.originalsVerified===true&&terminal?.sequenceObserved===true&&terminal?.adminSequenceObserved===true
      &&terminal?.counts?.functional===9&&terminal?.counts?.assertions===7;
    dep.cancel(timer);observed=Object.freeze({passed:false,controlPassed:false,privacyVerified:false,transportVerified:!!verified,adminSequenceObserved:!!(verified&&terminal?.adminSequenceObserved),
      exit:child?Object.freeze({code:Number.isInteger(exitCode)&&exitCode>=0&&exitCode<=255?exitCode:null,signal:exitSignal===null?null:'SIGNAL'}):null,summary:terminal??null});return observed;});void done.catch(()=>{});
  const handoffPeer=async(value,jvmCapability)=>{try{await ready;need(active()&&!peerSent&&!peerPending&&jvmCapability===cfg.jvmCapability);peerPending=true;const peer=exact(value,['run','operation','resource','port','session']);
    await gate('BOUND');need(peer.run===cfg.run&&peer.operation===cfg.operation&&peer.resource===jvmResource&&uuid(peer.session)&&Number.isInteger(peer.port)&&peer.port>=1024&&peer.port<=65535&&![8080,4200].includes(peer.port)
      &&boundSeen&&!closedSeen&&row()?.phase==='BOUND'&&wire.healthy()===true);need(active());currentJvm('BOUND');
    await wire.send({schema:1,run:cfg.run,operation:cfg.operation,nodeResource:bootstrap.nodeResource,jvmResource,caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',port:peer.port,session:peer.session});
    await gate('BOUND');peerSent=true;
  }catch{fail('PEER');void close().catch(()=>{});throw failure();}};
  function close(){if(observed)return Promise.resolve(observed);if(closeWork)return closeWork;stopping=true;fail('STOPPED');const stoppingRoot=requestStop();requestObservers();
    return closeWork=(async()=>{await ready.catch(()=>{});requestObservers();await Promise.all([stoppingRoot,requestStop()]);return done;})();}
  const dispose=()=>disposeWork??=(async()=>{await done;if(unknownCreation())await unknown;const r=row();if(capability)need(r&&(!attempted||exited&&closed&&stdoutEof&&stderrEof&&stdoutClosed&&stderrClosed));
    requestObservers();await Promise.all(observers.map(s=>s.work));if(capability)await m.dispose.call(controller,capability);disposed=true;
  })().catch(()=>{fail('DISPOSE');throw failure();});
  const summary=()=>Object.freeze({schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',stage:'ADMIN_AUTH_MAIL',code,passed:false,controlPassed:false,privacyVerified:false,attempted,childObserved:!!child,
    creationUnknown:!!unknownCreation(),peerSent,stopping,exited,closed,stdoutEof,stderrEof,stdoutClosed,stderrClosed,boundObserved:boundSeen,fdClosedObserved:closedSeen,terminalObserved:!!terminal,outputBytes:capture.bytes,disposed,
    observers:Object.freeze(Object.fromEntries([['jvm',jvmObserver],['node',nodeObserver]].map(([key,s])=>[key,Object.freeze({invoked:s.invoked,returned:s.returned,closeStarted:!!s.work,closed:s.closed,closeFailed:s.failed})])))});
  try{timer=dep.schedule(()=>{fail('DEADLINE');void close().catch(()=>{});},Math.max(1,Math.ceil(deadline-dep.now())));}catch{fail('SCHEDULER');stopping=true;}
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:done},bootstrap:{value:()=>{need(bootstrap&&!stopping&&code==='OK');return bootstrap;}},handoffPeer:{value:handoffPeer},close:{value:close},dispose:{value:dispose},summary:{value:summary}});return Object.freeze(cap);
}
