// Prepared ADMIN composition only. No entry/runtime selector or native invocation on import.
import { types } from 'node:util';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { createPrivacyBrowserApplication,openPrivacyAdminChannel,__privacyPublicApplicationReference,__probePrivacyPublicStandby,watchPrivacySetupControl } from './qa-privacy-browser-e2b-worker.mjs';
import { openPrivacyAdminAuthMailSession } from './qa-privacy-browser-admin-auth-mail-broker.mjs';
import { openPreparedPrivacyBrowserAdminOwner } from './qa-privacy-browser-admin-owner.mjs';
import { privacyAdminBootstrap,projectAdminOwnerDiagnostic,projectAdminDiagnostic } from './qa-privacy-admin-contract.mjs';
import { projectPrivacyApplicationDiagnostic } from './qa-business-browser-child.mjs';
const failure=()=>new Error('PRIVACY_ADMIN_SETUP_REJECTED'),need=value=>{if(!value)throw failure();};
function data(value,keys){need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const names=Reflect.ownKeys(value);need(names.length<=64&&names.every(k=>typeof k==='string')&&(!keys||names.length===keys.length&&names.every(k=>keys.includes(k))));
  const out=Object.create(null);for(const key of names){const d=Object.getOwnPropertyDescriptor(value,key);need(d&&'value'in d);out[key]=d.value;}return out;}
const method=(value,key)=>{need(value&&!types.isProxy(value));const d=Object.getOwnPropertyDescriptor(value,key);need(d&&'value'in d&&typeof d.value==='function');return d.value;};
const own=(value,key)=>{need(value&&!types.isProxy(value));const d=Object.getOwnPropertyDescriptor(value,key);need(d&&'value'in d);return d.value;};
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const native=Object.freeze({createApplication:createPrivacyBrowserApplication,createChannel:openPrivacyAdminChannel,openOwner:openPreparedPrivacyBrowserAdminOwner,
  applicationReference:__privacyPublicApplicationReference,probe:__probePrivacyPublicStandby,watch:watchPrivacySetupControl,now:()=>performance.now(),epoch:()=>Date.now()});
export function createPrivacyBrowserAdminSetup(options){return open(options,native);}
/** Explicit FAKE app/channel/browser/watch/clock seams only; fixed ADMIN session is never replaceable. */
export function __createPrivacyBrowserAdminSetup(options,dependencies){return open(options,data(dependencies,Object.keys(native)));}
function open(options,dep){
  const cfg=data(options,['runId','operation','nodeResource','jvmResource','receiver','wire','originals','browserConfig','actorId','deadlineEpoch','admitEntry']);
  need(typeof cfg.runId==='string'&&/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cfg.runId)
    &&[cfg.operation,cfg.nodeResource,cfg.jvmResource,cfg.actorId].every(uuid)&&cfg.nodeResource!==cfg.jvmResource&&typeof cfg.admitEntry==='function'
    &&Object.values(dep).every(value=>typeof value==='function')&&Number.isSafeInteger(cfg.deadlineEpoch));
  const health=method(cfg.originals,'healthy');method(cfg.originals,'startBuilder');
  const wireFns=Object.freeze(Object.fromEntries(['send','next','healthy'].map(key=>[key,method(cfg.wire,key)])));
  const receiverFns=Object.freeze(Object.fromEntries(['bootstrapAllowed','stopped'].map(key=>[key,method(cfg.receiver,key)])));
  data(cfg.browserConfig,['executable','executableSha256','env']);
  const start=dep.now(),remaining=cfg.deadlineEpoch-dep.epoch();need(Number.isFinite(start)&&remaining>0&&remaining<=600000);
  const deadline=start+remaining,nonce=randomBytes(32).toString('base64url'),probes=new Set(),unknown=new Promise(()=>{}),requested=new WeakSet();
  let app,channel,owner,session,appFns,channelFns,ownerFns,watcher,watchFns,watchWork,apiOrigin,binding,incomingPeer,captureApplicationDiagnostic,applicationDiagnostic=null;
  let appCreating=false,channelCreating=false,ownerCreating=false,stopping=false,closed=false,workFinished=false,protocolEnded=false;
  let watchAttempted=false,watchCreating=false,watchValid=false,watchJoined=false,readingSummary=false;
  let appJoined=false,browserJoined=false,channelJoined=false,indexProbeObserved=false,standby=0,code='OK',stage='BOOTSTRAP',failureStage,originalsVerified=false;
  let closeWork,closeView,settle;const workSettlement=new Promise(resolve=>{settle=resolve;});
  const call=(value,methods,key,...args)=>Reflect.apply(methods[key],value,args);
  const fail=(value,capture=true)=>{if(code==='OK'){code=value;failureStage=stage;
    // First fault only, BEFORE rollback may create a different wait. No source read from summary/projection.
    if(capture&&!readingSummary&&['APP_CLOSE_REQUEST','APP_CLOSE_JOIN'].includes(failureStage)&&captureApplicationDiagnostic)try{
      const snapshot=Reflect.apply(captureApplicationDiagnostic,app,[]);
      if(types.isPromise(snapshot)){void Promise.prototype.then.call(snapshot,()=>{},()=>{});throw failure();} // Invalid async DATA; observe rejection, never await/accept it.
      applicationDiagnostic=projectPrivacyApplicationDiagnostic(snapshot);
    }catch{applicationDiagnostic=null;}
  }originalsVerified=false;};
  const admitted=()=>{try{if(cfg.admitEntry()===true&&Number.isFinite(dep.now())&&dep.now()<deadline)return true;}catch{}
    fail('PRIVACY_ADMIN_SETUP_STOPPED');return false;};
  const healthy=()=>Reflect.apply(health,cfg.originals,[])===true;
  const active=()=>{if(stopping||code!=='OK')return false;try{if(admitted()&&healthy()&&call(cfg.wire,wireFns,'healthy')===true)return true;}catch{}
    fail('PRIVACY_ADMIN_SETUP_STOPPED');return false;};
  const gate=async()=>{if(!active()){fail('PRIVACY_ADMIN_SETUP_STOPPED');throw failure();}
    const allowed=await call(cfg.receiver,receiverFns,'bootstrapAllowed');if(allowed!==true)fail('PRIVACY_ADMIN_SETUP_STOPPED');need(active()&&allowed===true);
    const stopped=await call(cfg.receiver,receiverFns,'stopped');if(stopped!==false)fail('PRIVACY_ADMIN_SETUP_STOPPED');need(active()&&stopped===false);return true;};
  // Await original work through STOP/expiry; never race/abandon a creator, reader, probe or native lifetime.
  const step=async action=>{await gate();need(active());const value=await action();await gate();return value;};
  const retain=(value,keys)=>{const result=Object.create(null);let valid=true;for(const key of keys)try{result[key]=method(value,key);}catch{valid=false;}
    return {methods:Object.freeze(result),valid};};
  const appState=()=>data(call(app,appFns,'summary'));
  const ownerState=()=>{try{return projectAdminOwnerDiagnostic(call(owner,ownerFns,'summary'));}catch{return null;}};
  const channelState=()=>{const c=data(call(channel,channelFns,'summary'));if(c.source!==null)c.source=data(c.source,
    ['schema','ended','failed','queuedCount','bufferedBytes','pendingRead']);return c;};
  const preliminary=o=>o&&o.scope==='OWN_ADMIN_BROWSER_ONLY'&&o.state==='CLOSED_PARTIAL'&&o.code==='OK'&&o.cleanupCode===null&&o.closed&&o.browserJoined&&o.filesJoined
    &&o.captureSourceComplete&&o.artifactsObserved&&o.artifactSafe&&!o.filesCreating&&!o.browserCreating&&o.counts?.functional===9&&o.counts.assertions===7;
  const ended=c=>c&&c.schema===1&&c.scope==='OWN_NODE_CHANNEL_ONLY'&&c.code==='CLOSED_EARLY'&&c.attempted===true&&c.socketObserved===true&&c.creationUnknown===false&&c.connected===true
    &&c.pending===false&&c.transactionPending===false&&c.socketClosed===true&&c.peerEnded===true&&c.writeFinished===true&&c.hadError===false&&c.terminalAck===false&&c.complete===false
    &&c.source?.ended===true&&c.source.failed===false&&c.source.queuedCount===0&&c.source.bufferedBytes===0&&c.source.pendingRead===false;
  const summary=()=>{const previous=readingSummary;readingSummary=true;try{let o=null,c=null;try{if(ownerFns)o=ownerState();if(channelFns)c=channelState();}catch{fail('PRIVACY_ADMIN_SETUP_FAILED',false);}
    if(ownerFns&&(!o||o.code!=='OK'))fail('PRIVACY_ADMIN_SETUP_FAILED',false);
    if(originalsVerified){try{const a=appState();need(admitted()&&healthy()&&preliminary(o)&&o.sequenceObserved&&o.captureComplete&&o.originalsVerified&&ended(c)&&a.closed===true&&a.code==='OK');}
      catch{fail('PRIVACY_ADMIN_SETUP_FAILED',false);}}
    const observed=code==='OK'&&originalsVerified&&closed&&protocolEnded&&appJoined&&browserJoined&&channelJoined&&preliminary(o)&&o.sequenceObserved&&ended(c);
    let diagnostic;if(code!=='OK')diagnostic=projectAdminDiagnostic({schema:1,stage:failureStage,owner:o,applicationDiagnostic});
    return Object.freeze({schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:code==='OK'?'INCOMPLETE_PRIVACY':'INCOMPLETE',code,
      c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,sequenceObserved:!!observed,adminSequenceObserved:!!observed,
      captureComplete:!!observed&&o.captureComplete,originalsVerified:!!observed,fdClosed:false, // Entry owns the control FD; it must bind its actual closure in END.
      standbyProbes:standby,indexProbeObserved,counts:o?.counts??null,helperJavaHttp:null,appJoined,browserJoined,channelJoined,closed,appCreating,channelCreating,ownerCreating,
      channelEof:c?.peerEnded===true,channelFinished:c?.writeFinished===true,...(diagnostic?{adminDiagnostic:diagnostic}:{})});}finally{readingSummary=previous;}};
  const requestKnown=()=>{try{session?.stop();}catch{fail('PRIVACY_ADMIN_SETUP_CLOSE');}
    for(const [value,methods]of [[owner,ownerFns],[app,appFns],[channel,channelFns]])if(value&&methods?.close&&!requested.has(value)){
      requested.add(value);try{void Promise.resolve(call(value,methods,'close')).catch(()=>fail('PRIVACY_ADMIN_SETUP_CLOSE'));}catch{fail('PRIVACY_ADMIN_SETUP_CLOSE');}}
    if(watcher&&watchFns?.close&&!watchWork){try{watchWork=Promise.resolve(call(watcher,watchFns,'close')).catch(()=>{fail('PRIVACY_ADMIN_SETUP_CLOSE');throw failure();});void watchWork.catch(()=>{});}
      catch{fail('PRIVACY_ADMIN_SETUP_CLOSE');watchWork=Promise.reject(failure());void watchWork.catch(()=>{});}}
    for(const slot of probes)try{if(!slot.closed)slot.request?.destroy();}catch{fail('PRIVACY_ADMIN_SETUP_CLOSE');}};
  const startClose=()=>{if(!workFinished&&!protocolEnded)fail('PRIVACY_ADMIN_SETUP_STOPPED');stopping=true;requestKnown();
    return closeWork??=(async()=>{await ready.catch(()=>{});await workSettlement;requestKnown();
      const joins=[];
      if(app)joins.push((async()=>{if(!appFns?.awaitClosed)await unknown;await call(app,appFns,'awaitClosed');const a=appState();need(a.closed===true);appJoined=true;if(a.code!=='OK')fail('PRIVACY_ADMIN_SETUP_CLOSE');})());
      if(owner)joins.push((async()=>{if(!ownerFns?.awaitClosed)await unknown;await call(owner,ownerFns,'awaitClosed');const o=ownerState();need(o&&o.closed);browserJoined=true;})());
      if(channel)joins.push((async()=>{if(!channelFns?.awaitClosed)await unknown;await call(channel,channelFns,'awaitClosed');const c=channelState();need(c.attempted===false||c.socketClosed===true);channelJoined=true;})());
      if(watchAttempted)joins.push((async()=>{
        // A creator throw/missing reference or incomplete method admission cannot prove NOT_CREATED or reader closure.
        if(watchCreating||!watcher||!watchWork){fail('PRIVACY_ADMIN_SETUP_CLOSE');await unknown;}
        await watchWork;
        if(!watchValid||!watchFns?.summary){fail('PRIVACY_ADMIN_SETUP_CLOSE');await unknown;}
        const w=data(call(watcher,watchFns,'summary'));
        need(w.sealed===true&&w.pending===false&&w.scheduled===false&&typeof w.stopObserved==='boolean'&&w.readFailed===false);
        watchJoined=true;
      })());
      for(const slot of probes)joins.push(slot.settlement);
      // The read was armed before bootstrap send. A STOP before consuming it must still join THAT original read.
      if(incomingPeer)joins.push(Promise.resolve(incomingPeer).then(()=>{},()=>{}));
      if(appCreating&&!app||channelCreating&&!channel||ownerCreating&&!owner)joins.push(unknown);
      const settled=await Promise.allSettled(joins.map(work=>Promise.resolve(work).catch(()=>{fail('PRIVACY_ADMIN_SETUP_CLOSE');throw failure();})));
      if(settled.some(value=>value.status==='rejected')){fail('PRIVACY_ADMIN_SETUP_CLOSE');await unknown;}
      need(!watchAttempted||watchJoined);closed=true;return summary();
    })().catch(async()=>{fail('PRIVACY_ADMIN_SETUP_CLOSE');await unknown;});};
  const ready=Promise.resolve().then(async()=>{try{
    await gate();watchAttempted=watchCreating=true;
    watcher=dep.watch(cfg.receiver,()=>{fail('PRIVACY_ADMIN_SETUP_STOPPED');void startClose();});
    if(types.isPromise(watcher)){const work=watcher;watcher=undefined;watcher=await work;} // Only explicit FAKE creators may return late.
    const retainedWatch=retain(watcher,['close','summary']);watchFns=retainedWatch.methods;watchCreating=false;watchValid=retainedWatch.valid;need(watchValid);
    stage='APP_CREATE';await gate();appCreating=true;app=dep.createApplication({runId:cfg.runId,originals:cfg.originals,admitApplication:gate,
      admitApi:async value=>!!apiOrigin&&value===apiOrigin&&await gate()});
    if(types.isPromise(app)){const work=app;app=undefined;app=await work;}
    const retained=retain(app,['close','awaitClosed','summary','origin','build']);appFns=retained.methods;
    try{const capture=method(app,'capturePendingDiagnostic');if(!types.isProxy(capture))captureApplicationDiagnostic=capture;}catch{} // Optional observation, never an admission/closer substitute.
    need(retained.valid);appCreating=false;
    stage='APP_READY';await step(()=>own(app,'ready'));const origin=call(app,appFns,'origin');stage='STANDBY';await step(()=>dep.probe(origin,probes));standby=1;
    stage='BOOTSTRAP_SEND';await step(async()=>{
      const frame=privacyAdminBootstrap({schema:1,run:cfg.runId,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',nonce,origin,deadlineEpoch:cfg.deadlineEpoch},
        {run:cfg.runId,operation:cfg.operation,nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,deadlineEpoch:cfg.deadlineEpoch});
      incomingPeer=call(cfg.wire,wireFns,'next',Math.max(1,Math.floor(Math.min(180000,deadline-dep.now()))));void Promise.resolve(incomingPeer).catch(()=>{});
      await call(cfg.wire,wireFns,'send',frame);});
  }catch{fail('PRIVACY_ADMIN_SETUP_BOOTSTRAP');throw failure();}});void ready.catch(()=>{});
  const done=(async()=>{try{await ready;stage='PEER';const peer=data(await step(()=>incomingPeer),['schema','run','operation','nodeResource','jvmResource','caseId','stage','port','session']);
    need(peer.schema===1&&peer.run===cfg.runId&&peer.operation===cfg.operation&&peer.nodeResource===cfg.nodeResource&&peer.jvmResource===cfg.jvmResource
      &&peer.caseId==='AUTH_MAIL'&&peer.stage==='ADMIN_AUTH_MAIL'&&uuid(peer.session)&&Number.isInteger(peer.port)&&peer.port>=1024&&peer.port<=65535&&![8080,4200].includes(peer.port));
    binding=Object.freeze({run:cfg.runId,operation:cfg.operation,resource:cfg.jvmResource,session:peer.session,nonce});
    stage='CHANNEL_CREATE';await gate();channelCreating=true;channel=dep.createChannel({binding,flow:'AUTH_MAIL',port:peer.port,admitPeer:gate,
      afterBrowserClosed:async()=>browserJoined&&appJoined&&preliminary(ownerState())&&appState().closed===true&&appState().code==='OK'});
    if(types.isPromise(channel)){const work=channel;channel=undefined;channel=await work;}const c=retain(channel,['close','awaitClosed','summary','wire','endIncomplete']);channelFns=c.methods;need(c.valid);channelCreating=false;
    stage='CHANNEL_READY';await step(()=>own(channel,'ready'));const wire=call(channel,channelFns,'wire'),origin=call(app,appFns,'origin');
    stage='AUTH_SESSION';await gate();session=await openPrivacyAdminAuthMailSession({wire,binding,origin,active});await gate();apiOrigin=session.apiOrigin();
    stage='APP_BUILD';await step(()=>call(app,appFns,'build',apiOrigin));const proof=dep.applicationReference(app,cfg.runId,cfg.originals);
    stage='INDEX_PROBE';await step(()=>proof.probe());indexProbeObserved=true;stage='INDEX_CHECK';need(await step(()=>proof.check())===true);
    stage='OWNER_CREATE';await gate();ownerCreating=true;owner=dep.openOwner({application:app,channel,binding,session,originals:cfg.originals,
      actorDir:path.join(proof.actorParent(),'actor-'+cfg.actorId),browserConfig:cfg.browserConfig,stopGate:active});
    if(types.isPromise(owner)){const work=owner;owner=undefined;owner=await work;}const o=retain(owner,['close','awaitClosed','summary','checkOriginals']);ownerFns=o.methods;need(o.valid);ownerCreating=false;
    stage='OWNER_READY';await step(()=>own(owner,'ready'));stage='OWNER_JOIN';await step(()=>call(owner,ownerFns,'awaitClosed'));browserJoined=true;
    stage='OWNER_CHECK';const observed=ownerState();need(preliminary(observed)&&observed.sequenceObserved===false&&observed.captureComplete===false&&observed.originalsVerified===false);
    stage='APP_CLOSE_GATE';await gate();stage='APP_CLOSE_REQUEST';await call(app,appFns,'close');
    stage='APP_CLOSE_JOIN';await call(app,appFns,'awaitClosed');stage='APP_CLOSE_POST_GATE';await gate();const a=appState();need(a.closed===true&&a.code==='OK');appJoined=true;
    stage='CHANNEL_END';await step(()=>call(channel,channelFns,'endIncomplete'));need(ended(channelState()));protocolEnded=true;stage='COMPLETE';
  }catch{fail('PRIVACY_ADMIN_SETUP_FAILED');}finally{workFinished=true;settle();await startClose();}return summary();})();void done.catch(()=>{});
  const close=()=>{const full=startClose();return closeView??=(async()=>{let timer;try{await Promise.race([full,new Promise(resolve=>{timer=setTimeout(()=>{fail('PRIVACY_ADMIN_SETUP_CLOSE');resolve();},15000);})]);}
    finally{clearTimeout(timer);}return summary();})();};
  const checkOriginals=()=>{originalsVerified=false;stage='ORIGINALS_CHECK';try{
    need(code==='OK'&&admitted()&&closed&&protocolEnded&&appJoined&&browserJoined&&channelJoined&&healthy()&&ended(channelState())&&appState().closed===true);
    need(call(owner,ownerFns,'checkOriginals')===true);need(admitted());const o=ownerState();
    need(preliminary(o)&&o.sequenceObserved&&o.captureComplete&&o.originalsVerified&&ended(channelState())&&healthy()&&appState().closed===true&&appState().code==='OK');
    need(admitted());originalsVerified=true;return true;
  }catch{fail('PRIVACY_ADMIN_SETUP_FAILED');return false;}};
  const cap={};Object.defineProperties(cap,{ready:{value:ready},done:{value:done},close:{value:close},awaitClosed:{value:startClose},summary:{value:summary},nonceRef:{value:()=>nonce},checkOriginals:{value:checkOriginals}});return Object.freeze(cap);
}
