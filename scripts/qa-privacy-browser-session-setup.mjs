// Prepared USER SESSION composition only. Import never selects an entry/runtime or starts native work.
import { types } from 'node:util';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { createPrivacyBrowserApplication,openPrivacySessionChannel,__privacyPublicApplicationReference,__probePrivacyPublicStandby,watchPrivacySetupControl } from './qa-privacy-browser-e2b-worker.mjs';
import { openPrivacyUserSession } from './qa-privacy-browser-session-broker.mjs';
import { openPrivacyContactSession } from './qa-privacy-browser-contact-broker.mjs';
import { openPrivacyContactChannel } from './qa-privacy-browser-e2b-worker.mjs';
import { openPreparedPrivacyBrowserContactOwner } from './qa-privacy-browser-contact-owner.mjs';
import { openPreparedPrivacyBrowserSessionOwner } from './qa-privacy-browser-session-owner.mjs';
import { privacySessionBootstrap as sessionBootstrap,privacySessionPeer as sessionPeer,privacySessionEnd as sessionEnd,projectSessionOwnerDiagnostic as sessionOwnerDiagnostic,projectSessionDiagnostic as sessionDiagnostic,privacySessionSetupSource as sessionSetupSource } from './qa-privacy-session-contract.mjs';
import { privacyContactBootstrap,privacyContactPeer,privacyContactEnd,projectContactOwnerDiagnostic,privacyContactSetupSource,projectContactDiagnostic,privacyContactBudgetMs } from './qa-privacy-browser-contact-contract.mjs';
const failure=()=>new Error('PRIVACY_SESSION_SETUP_REJECTED'),need=ok=>{if(!ok)throw failure();};
function data(value,keys){need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const names=Reflect.ownKeys(value);need(names.length<=64&&names.every(k=>typeof k==='string')&&(!keys||names.length===keys.length&&names.every(k=>keys.includes(k))));
  const out=Object.create(null);for(const k of names){const d=Object.getOwnPropertyDescriptor(value,k);need(d&&'value'in d);out[k]=d.value;}return out;}
const own=(value,key)=>{need(value&&!types.isProxy(value));const d=Object.getOwnPropertyDescriptor(value,key);need(d&&'value'in d);return d.value;};
const method=(value,key)=>{const fn=own(value,key);need(typeof fn==='function'&&!types.isProxy(fn));return fn;};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const native=Object.freeze({createApplication:createPrivacyBrowserApplication,createChannel:openPrivacySessionChannel,openOwner:openPreparedPrivacyBrowserSessionOwner,
  applicationReference:__privacyPublicApplicationReference,probe:__probePrivacyPublicStandby,watch:watchPrivacySetupControl,now:()=>performance.now(),epoch:()=>Date.now()});
export function createPrivacySessionSetup(options){return open(options,native);}
/** Explicit Node-test FAKE effects only; no runtime/env/IPC selector or replacement AUTH/broker/core/checker. */
export function __createPrivacySessionSetup(options,dependencies){return open(options,data(dependencies,Object.keys(native)));}
const contactNative=Object.freeze({...native,createChannel:openPrivacyContactChannel,openOwner:openPreparedPrivacyBrowserContactOwner});
export function createPrivacyContactSetup(options){return open(options,contactNative,true);}
export function __createPrivacyContactSetup(options,dependencies){return open(options,data(dependencies,Object.keys(native)),true);}
function open(options,dep,contact=false){
  const privacySessionBootstrap=contact?privacyContactBootstrap:sessionBootstrap,privacySessionPeer=contact?privacyContactPeer:sessionPeer,privacySessionEnd=contact?privacyContactEnd:sessionEnd;
  const projectSessionOwnerDiagnostic=contact?projectContactOwnerDiagnostic:sessionOwnerDiagnostic,projectSessionDiagnostic=sessionDiagnostic,privacySessionSetupSource=contact?privacyContactSetupSource:sessionSetupSource;
  const cfg=data(options,['runId','operation','nodeResource','jvmResource','receiver','wire','originals','browserConfig','actorId','deadlineEpoch','admitEntry']);
  need(typeof cfg.runId==='string'&&/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cfg.runId)
    &&[cfg.operation,cfg.nodeResource,cfg.jvmResource,cfg.actorId].every(uuid)&&cfg.nodeResource!==cfg.jvmResource
    &&typeof cfg.admitEntry==='function'&&!types.isProxy(cfg.admitEntry)&&Object.values(dep).every(v=>typeof v==='function'&&!types.isProxy(v))&&Number.isSafeInteger(cfg.deadlineEpoch));
  const health=method(cfg.originals,'healthy'),builder=method(cfg.originals,'startBuilder');
  const wireFns=Object.freeze(Object.fromEntries(['send','next','healthy'].map(k=>[k,method(cfg.wire,k)])));
  const receiverFns=Object.freeze(Object.fromEntries(['bootstrapAllowed','stopped'].map(k=>[k,method(cfg.receiver,k)])));
  data(cfg.browserConfig,['executable','executableSha256','env']);
  const start=dep.now(),remaining=cfg.deadlineEpoch-dep.epoch();need(Number.isFinite(start)&&remaining>0&&remaining<=(contact?privacyContactBudgetMs:600000));
  const deadline=start+remaining,nonce=randomBytes(32).toString('base64url'),probes=new Set(),unknown=new Promise(()=>{}),requested=new WeakSet();
  const expected=Object.freeze({run:cfg.runId,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource});
  let app,channel,owner,session,appFns,channelFns,ownerFns,watcher,watchFns,watchWork,incomingPeer,apiOrigin;
  let appCreating=false,channelCreating=false,ownerCreating=false,stopping=false,closed=false,workFinished=false,protocolEnded=false;
  let watchAttempted=false,watchCreating=false,watchValid=false,watchJoined=false,checking=false,sourceReading=false;
  let appJoined=false,browserJoined=false,channelJoined=false,indexProbeObserved=false,standby=0,code='OK',stage='BOOTSTRAP',failureStage,originalsVerified=false;
  let closeWork,closeView,settle;const workSettlement=new Promise(resolve=>{settle=resolve;});
  let diagnosticApp,diagnosticAppSummary,diagnosticOwner,diagnosticOwnerSummary,lastOwnerDiagnostic,contactFailureDiagnostic,appDiagnosticRevoked=false,ownerDiagnosticRevoked=false;
  const call=(value,methods,key,...args)=>Reflect.apply(methods[key],value,args);
  const diagnosticRef=(value,original,methods,summary)=>!!original&&value===original&&!types.isProxy(value)&&methods?.summary===summary&&Object.keys(methods).every(key=>method(value,key)===methods[key]);
  const retainContactDiagnostic=()=>{let application=null,projectedOwner=null;
    try{if(diagnosticRef(app,diagnosticApp,appFns,diagnosticAppSummary)){const s=data(call(app,appFns,'summary'));const d=Object.getOwnPropertyDescriptor(s,'applicationDiagnostic');if(d)application=projectContactDiagnostic({schema:1,stage:'UNKNOWN',owner:null,application:d.value}).application;}}catch{appDiagnosticRevoked=true;}
    try{if(diagnosticRef(owner,diagnosticOwner,ownerFns,diagnosticOwnerSummary))projectedOwner=lastOwnerDiagnostic??null;}catch{ownerDiagnosticRevoked=true;}
    // No prefix at FIRST setup failure stays null. Never call capturePendingDiagnostic/record/close to manufacture one.
    contactFailureDiagnostic=projectContactDiagnostic({schema:1,stage:failureStage??'UNKNOWN',owner:projectedOwner,application});
  };
  const contactDiagnostic=()=>{if(!contactFailureDiagnostic)return null;
    try{if(diagnosticApp&&!diagnosticRef(app,diagnosticApp,appFns,diagnosticAppSummary))appDiagnosticRevoked=true;}catch{appDiagnosticRevoked=true;}
    try{if(diagnosticOwner&&!diagnosticRef(owner,diagnosticOwner,ownerFns,diagnosticOwnerSummary))ownerDiagnosticRevoked=true;}catch{ownerDiagnosticRevoked=true;}
    return projectContactDiagnostic({...contactFailureDiagnostic,owner:ownerDiagnosticRevoked?null:contactFailureDiagnostic.owner,application:appDiagnosticRevoked?null:contactFailureDiagnostic.application});
  };
  const fail=value=>{if(contact)value=value.replace('PRIVACY_SESSION_SETUP_','PRIVACY_CONTACT_SETUP_').replace('PRIVACY_SESSION_ENTRY_','PRIVACY_CONTACT_ENTRY_');if(code==='OK'){code=value;failureStage=stage;if(contact)try{retainContactDiagnostic();}catch{contactFailureDiagnostic=null;}}originalsVerified=false;};
  const sameRefs=()=>method(cfg.originals,'healthy')===health&&method(cfg.originals,'startBuilder')===builder
    &&Object.keys(wireFns).every(k=>method(cfg.wire,k)===wireFns[k])&&Object.keys(receiverFns).every(k=>method(cfg.receiver,k)===receiverFns[k]);
  const admitted=()=>{try{if(code==='OK'&&cfg.admitEntry()===true){const now=dep.now();if(Number.isFinite(now)&&now<deadline&&sameRefs()&&code==='OK')return true;}}catch{}
    fail('PRIVACY_SESSION_SETUP_STOPPED');return false;};
  const healthy=()=>sameRefs()&&Reflect.apply(health,cfg.originals,[])===true;
  const active=()=>{if(stopping||code!=='OK')return false;try{if(admitted()&&healthy()&&call(cfg.wire,wireFns,'healthy')===true)return true;}catch{}
    fail('PRIVACY_SESSION_SETUP_STOPPED');return false;};
  const gate=async()=>{need(active());const allowed=await call(cfg.receiver,receiverFns,'bootstrapAllowed');
    if(allowed!==true)fail('PRIVACY_SESSION_SETUP_STOPPED');need(active()&&allowed===true);
    const stopped=await call(cfg.receiver,receiverFns,'stopped');if(stopped!==false)fail('PRIVACY_SESSION_SETUP_STOPPED');need(active()&&stopped===false);return true;};
  const step=async action=>{await gate();need(active());const value=await action();await gate();return value;}; // Always await original work through STOP.
  const retain=(value,keys)=>{const methods=Object.create(null);let valid=true;for(const k of keys)try{methods[k]=method(value,k);}catch{valid=false;}return {methods:Object.freeze(methods),valid};};
  const appState=()=>data(call(app,appFns,'summary'));
  const ownerState=()=>{try{const s=projectSessionOwnerDiagnostic(call(owner,ownerFns,'summary'));if(contact)lastOwnerDiagnostic=s;return s;}catch{if(contact)lastOwnerDiagnostic=null;return null;}};
  const channelState=()=>{const c=data(call(channel,channelFns,'summary'));if(c.source!==null)c.source=data(c.source,['schema','ended','failed','queuedCount','bufferedBytes','pendingRead']);return c;};
  const watchState=()=>{need(watchValid&&watchFns?.summary);const w=data(call(watcher,watchFns,'summary'));
    need(w.sealed===true&&w.pending===false&&w.scheduled===false&&w.stopObserved===false&&w.readFailed===false);return w;};
  const preliminary=o=>o&&o.scope===(contact?'OWN_CONTACT_BROWSER_ONLY':'OWN_SESSION_BROWSER_ONLY')&&o.state==='CLOSED_PARTIAL'&&o.code==='OK'&&o.cleanupCode===null&&o.closed&&o.browserJoined&&o.filesJoined
    &&o.captureSourceComplete&&o.artifactsObserved&&o.artifactSafe&&!o.filesCreating&&!o.browserCreating&&o.counts?.functional===(contact?7:6)&&o.counts.assertions===4&&(!contact||o.counts.phaseControls===2);
  const ended=c=>c&&c.schema===1&&c.scope==='OWN_NODE_CHANNEL_ONLY'&&c.code==='CLOSED_EARLY'&&c.attempted===true&&c.socketObserved===true&&c.creationUnknown===false&&c.connected===true
    &&c.pending===false&&c.transactionPending===false&&c.socketClosed===true&&c.peerEnded===true&&c.writeFinished===true&&c.hadError===false&&c.terminalAck===false&&c.complete===false
    &&c.source?.ended===true&&c.source.failed===false&&c.source.queuedCount===0&&c.source.bufferedBytes===0&&c.source.pendingRead===false;
  // After protocol EOF, the owner checker uses current entry/health, NOT the intentionally stopped functional wire.
  const ownerAdmission=()=>{try{return protocolEnded?admitted()&&healthy():active();}catch{fail('PRIVACY_SESSION_SETUP_STOPPED');return false;}};
  const summary=()=>{let o=null,c=null;try{if(ownerFns)o=ownerState();if(channelFns)c=channelState();}catch{fail('PRIVACY_SESSION_SETUP_FAILED');}
    if(ownerFns&&(!o||o.code!=='OK'))fail(contact&&o?o.code:'PRIVACY_SESSION_SETUP_FAILED');
    if(originalsVerified){try{const a=appState();need(admitted()&&healthy()&&preliminary(o)&&o.sequenceObserved&&o.captureComplete&&o.originalsVerified&&ended(c)&&a.closed===true&&a.code==='OK');watchState();need(admitted());}
      catch{fail('PRIVACY_SESSION_SETUP_FAILED');}}
    const observed=!!(code==='OK'&&originalsVerified&&closed&&protocolEnded&&appJoined&&browserJoined&&channelJoined&&watchJoined&&preliminary(o)&&o.sequenceObserved&&ended(c));
    const result={schema:1,scope:contact?'OWNED_CONTACT_PARTIAL':'OWNED_USER_SESSION_PARTIAL',caseId:contact?'CONTACT':'SESSION',stage:contact?'CONTACT':'USER_SESSION',result:code==='OK'?'INCOMPLETE_PRIVACY':'INCOMPLETE',code,
      c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,sequenceObserved:observed,[contact?'contactSequenceObserved':'sessionSequenceObserved']:observed,
      captureComplete:observed&&o.captureComplete,originalsVerified:observed,fdClosed:false,standbyProbes:standby,indexProbeObserved,counts:o?.counts??null,helperJavaHttp:null,
      appJoined,browserJoined,channelJoined,closed,appCreating,channelCreating,ownerCreating,channelEof:c?.peerEnded===true,channelFinished:c?.writeFinished===true,
      ...(code!=='OK'&&!contact?{sessionDiagnostic:projectSessionDiagnostic({schema:1,stage:failureStage,owner:o})}:code!=='OK'&&contact?{contactDiagnostic:contactDiagnostic()}:{})};
    // Positive setup is deliberately NOT a valid END until entry supplies its own physical FD closure.
    return observed?Object.freeze(result):privacySessionEnd(result);
  };
  const requestKnown=()=>{try{session?.stop();}catch{fail('PRIVACY_SESSION_SETUP_CLOSE');}
    for(const [value,methods]of [[owner,ownerFns],[app,appFns],[channel,channelFns]])if(value&&methods?.close&&!requested.has(value)){
      requested.add(value);try{void Promise.resolve(call(value,methods,'close')).catch(()=>fail('PRIVACY_SESSION_SETUP_CLOSE'));}catch{fail('PRIVACY_SESSION_SETUP_CLOSE');}}
    if(watcher&&watchFns?.close&&!watchWork){try{watchWork=Promise.resolve(call(watcher,watchFns,'close'));}catch{watchWork=Promise.reject(failure());}
      void watchWork.catch(()=>fail('PRIVACY_SESSION_SETUP_CLOSE'));}
    for(const slot of probes)try{if(!slot.closed)slot.request?.destroy();}catch{fail('PRIVACY_SESSION_SETUP_CLOSE');}};
  const startClose=()=>{if(!workFinished&&!protocolEnded)fail('PRIVACY_SESSION_SETUP_STOPPED');stopping=true;requestKnown();
    return closeWork??=(async()=>{await ready.catch(()=>{});await workSettlement;requestKnown();const joins=[];
      if(app)joins.push((async()=>{if(!appFns?.awaitClosed)await unknown;await call(app,appFns,'awaitClosed');const a=appState();need(a.closed===true);appJoined=true;if(a.code!=='OK')fail('PRIVACY_SESSION_SETUP_CLOSE');})());
      if(owner)joins.push((async()=>{if(!ownerFns?.awaitClosed)await unknown;await call(owner,ownerFns,'awaitClosed');const o=ownerState();need(o&&o.closed);browserJoined=true;})());
      if(channel)joins.push((async()=>{if(!channelFns?.awaitClosed)await unknown;await call(channel,channelFns,'awaitClosed');const c=channelState();need(c.attempted===false||c.socketClosed===true);channelJoined=true;})());
      if(watchAttempted)joins.push((async()=>{if(watchCreating||!watcher||!watchWork){fail('PRIVACY_SESSION_SETUP_CLOSE');await unknown;}
        await watchWork;if(!watchValid){fail('PRIVACY_SESSION_SETUP_CLOSE');await unknown;}const w=data(call(watcher,watchFns,'summary'));
        need(w.sealed===true&&w.pending===false&&w.scheduled===false&&typeof w.stopObserved==='boolean'&&w.readFailed===false);watchJoined=true;})());
      for(const slot of probes)joins.push(slot.settlement);
      if(incomingPeer)joins.push(Promise.resolve(incomingPeer).then(()=>{},()=>{})); // The same reader armed BEFORE bootstrap send.
      if(appCreating&&!app||channelCreating&&!channel||ownerCreating&&!owner)joins.push(unknown);
      const settled=await Promise.allSettled(joins.map(work=>Promise.resolve(work).catch(()=>{fail('PRIVACY_SESSION_SETUP_CLOSE');throw failure();})));
      if(settled.some(s=>s.status==='rejected')){fail('PRIVACY_SESSION_SETUP_CLOSE');await unknown;}
      need(!watchAttempted||watchJoined);closed=true;return summary();
    })().catch(async()=>{fail('PRIVACY_SESSION_SETUP_CLOSE');await unknown;});};
  const ready=Promise.resolve().then(async()=>{try{
    await gate();watchAttempted=watchCreating=true;watcher=dep.watch(cfg.receiver,()=>{fail('PRIVACY_SESSION_SETUP_STOPPED');void startClose();});
    if(types.isPromise(watcher)){const pending=watcher;watcher=undefined;watcher=await pending;}
    const w=retain(watcher,['close','summary']);watchFns=w.methods;watchCreating=false;watchValid=w.valid;need(watchValid);
    stage='APP_CREATE';await gate();appCreating=true;app=dep.createApplication({runId:cfg.runId,originals:cfg.originals,admitApplication:gate,
      admitApi:async value=>!!apiOrigin&&value===apiOrigin&&await gate()});
    if(types.isPromise(app)){const pending=app;app=undefined;app=await pending;}
    const a=retain(app,['close','awaitClosed','summary','origin','build']);appFns=a.methods;need(a.valid);appCreating=false;
    if(contact){diagnosticApp=app;diagnosticAppSummary=appFns.summary;}
    stage='APP_READY';await step(()=>own(app,'ready'));const origin=call(app,appFns,'origin');stage='STANDBY';await step(()=>dep.probe(origin,probes));standby=1;
    stage='BOOTSTRAP_SEND';await step(async()=>{
      const frame=privacySessionBootstrap({schema:1,...expected,caseId:contact?'CONTACT':'SESSION',stage:contact?'CONTACT':'USER_SESSION',nonce,origin,deadlineEpoch:cfg.deadlineEpoch},{...expected,deadlineEpoch:cfg.deadlineEpoch});
      incomingPeer=call(cfg.wire,wireFns,'next',Math.max(1,Math.floor(Math.min(180000,deadline-dep.now()))));void Promise.resolve(incomingPeer).catch(()=>{});
      await gate();need(active()); // Arming may synchronously revoke entry; keep the SAME reader, deny the next effect.
      await call(cfg.wire,wireFns,'send',frame);});
  }catch{fail('PRIVACY_SESSION_SETUP_BOOTSTRAP');throw failure();}});void ready.catch(()=>{});
  const done=(async()=>{try{
    await ready;stage='PEER';const peer=privacySessionPeer(await step(()=>incomingPeer),expected);
    const binding=Object.freeze({run:cfg.runId,operation:cfg.operation,resource:cfg.jvmResource,session:peer.session,nonce});
    stage='CHANNEL_CREATE';await gate();channelCreating=true;channel=dep.createChannel({binding,flow:contact?'CONTACT_LIMIT':'SESSION',port:peer.port,admitPeer:gate,
      afterBrowserClosed:async()=>browserJoined&&appJoined&&preliminary(ownerState())&&appState().closed===true&&appState().code==='OK'});
    if(types.isPromise(channel)){const pending=channel;channel=undefined;channel=await pending;}
    const c=retain(channel,['close','awaitClosed','summary','wire','endIncomplete']);channelFns=c.methods;need(c.valid);channelCreating=false;
    stage='CHANNEL_READY';await step(()=>own(channel,'ready'));const wire=call(channel,channelFns,'wire'),origin=call(app,appFns,'origin');
    stage='AUTH_SESSION';await gate();session=await (contact?openPrivacyContactSession:openPrivacyUserSession)({wire,binding,origin,active});await gate();apiOrigin=session.apiOrigin();
    stage='APP_BUILD';await step(()=>call(app,appFns,'build',apiOrigin));const proof=dep.applicationReference(app,cfg.runId,cfg.originals);
    const p=retain(proof,['probe','check','actorParent']);need(p.valid);
    stage='INDEX_PROBE';await step(()=>call(proof,p.methods,'probe'));indexProbeObserved=true;stage='INDEX_CHECK';need(await step(()=>call(proof,p.methods,'check'))===true);
    stage='OWNER_CREATE';await gate();ownerCreating=true;owner=dep.openOwner({application:app,channel,binding,session,originals:cfg.originals,
      actorDir:path.join(call(proof,p.methods,'actorParent'),'actor-'+cfg.actorId),browserConfig:cfg.browserConfig,stopGate:ownerAdmission});
    if(types.isPromise(owner)){const pending=owner;owner=undefined;owner=await pending;}
    const o=retain(owner,['close','awaitClosed','summary','checkOriginals','sourceObservation']);ownerFns=o.methods;need(o.valid);ownerCreating=false;
    if(contact){diagnosticOwner=owner;diagnosticOwnerSummary=ownerFns.summary;}
    stage='OWNER_READY';await step(()=>own(owner,'ready'));stage='OWNER_JOIN';await step(()=>call(owner,ownerFns,'awaitClosed'));browserJoined=true;
    stage='OWNER_CHECK';const observed=ownerState();need(preliminary(observed)&&!observed.sequenceObserved&&!observed.captureComplete&&!observed.originalsVerified);
    stage='APP_CLOSE';await gate();await call(app,appFns,'close');await call(app,appFns,'awaitClosed');await gate();const a=appState();need(a.closed===true&&a.code==='OK');appJoined=true;
    stage='CHANNEL_END';await step(()=>call(channel,channelFns,'endIncomplete'));need(ended(channelState()));protocolEnded=true;stage='COMPLETE';
  }catch{const original=contact&&ownerFns?ownerState():null;fail(original&&original.code!=='OK'?original.code:'PRIVACY_SESSION_SETUP_FAILED');}finally{workFinished=true;settle();await startClose();}return summary();})();void done.catch(()=>{});
  const close=()=>{const full=startClose();return closeView??=(async()=>{let timer;try{await Promise.race([full,new Promise(resolve=>{timer=setTimeout(()=>{fail('PRIVACY_SESSION_SETUP_CLOSE');resolve();},15000);})]);}
    finally{clearTimeout(timer);}return summary();})();};
  const checkOriginals=()=>{originalsVerified=false;stage='ORIGINALS_CHECK';let entered=false;try{
    need(!checking&&!sourceReading);checking=entered=true;
    need(admitted()&&closed&&protocolEnded&&appJoined&&browserJoined&&channelJoined&&watchJoined&&healthy()&&ended(channelState()));watchState();
    const a=appState();need(a.closed===true&&a.code==='OK'&&admitted());need(call(owner,ownerFns,'checkOriginals')===true);need(admitted());
    const o=ownerState();need(preliminary(o)&&o.sequenceObserved&&o.captureComplete&&o.originalsVerified&&ended(channelState())&&healthy());
    const after=appState();need(after.closed===true&&after.code==='OK');watchState();need(admitted()&&code==='OK');originalsVerified=true;return true;
  }catch{fail('PRIVACY_SESSION_SETUP_FAILED');return false;}finally{if(entered)checking=false;}};
  const sourceObservation=(...extra)=>{try{need(extra.length===0&&!sourceReading&&!checking&&originalsVerified&&admitted()&&healthy()&&closed&&protocolEnded&&appJoined&&browserJoined&&channelJoined&&watchJoined&&ended(channelState()));sourceReading=true;watchState();need(appState().closed&&appState().code==='OK'&&[...probes].every(p=>p.closed)&&method(owner,'sourceObservation')===ownerFns.sourceObservation&&[[app,appFns],[channel,channelFns],[watcher,watchFns]].every(([v,f])=>Object.keys(f).every(k=>method(v,k)===f[k])));
    const original=call(owner,ownerFns,'sourceObservation');need(admitted()&&healthy()&&ownerState().originalsVerified&&ended(channelState()));watchState();return privacySessionSetupSource({...original,appClosed:true,channelClosed:true,watcherClosed:true,probesClosed:true,peerReaderJoined:true});
  }catch{fail('PRIVACY_SESSION_SETUP_FAILED');throw failure();}finally{sourceReading=false;}};
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:done},close:{value:close},awaitClosed:{value:startClose},summary:{value:summary},nonceRef:{value:()=>nonce},checkOriginals:{value:checkOriginals},sourceObservation:{value:sourceObservation}});return Object.freeze(cap);
}
