// Import-safe PUBLIC composition only. No process entry, adapter, selector or native invocation.
import { types } from 'node:util';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { createPrivacyBrowserApplication, openPrivacyPublicChannel, openPrivacyPublicChannelWithInvalid, __privacyPublicApplicationReference,
  __probePrivacyPublicStandby, watchPrivacySetupControl } from './qa-privacy-browser-e2b-worker.mjs';
import { openPrivacyPublicAuthMailSession } from './qa-privacy-browser-auth-mail-broker.mjs';
import { openPreparedPrivacyBrowserPublicOwner, openPreparedPrivacyBrowserPublicOwnerWithInvalid } from './qa-privacy-browser-public-owner.mjs';
import { projectPrivacyPublicDiagnostic, projectPrivacyPublicOwnerDiagnostic } from './qa-business-browser-child.mjs';

const failure=()=>new Error('PRIVACY_PUBLIC_SETUP_REJECTED');
const need=value=>{if(!value)throw failure();};
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
function exact(value,keys){need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const names=Reflect.ownKeys(value);need(names.length===keys.length&&names.every(key=>keys.includes(key)));const result=Object.create(null);
  for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);need(d&&'value'in d);result[key]=d.value;}return result;}
const native=Object.freeze({createApplication:createPrivacyBrowserApplication,createChannel:openPrivacyPublicChannel,
  openOwner:openPreparedPrivacyBrowserPublicOwner,applicationReference:__privacyPublicApplicationReference,
  probe:__probePrivacyPublicStandby,watch:watchPrivacySetupControl,now:()=>performance.now(),epoch:()=>Date.now()});
const nativeWithInvalid=Object.freeze({...native,createChannel:openPrivacyPublicChannelWithInvalid,openOwner:openPreparedPrivacyBrowserPublicOwnerWithInvalid});
export function createPrivacyBrowserPublicSetup(options){return open(options,native);}
export function createPrivacyBrowserPublicSetupWithInvalid(options){return open(options,nativeWithInvalid,true);}
/** Explicit FAKE dependencies only; never selected through CLI/env/IPC/config. */
export function __createPrivacyBrowserPublicSetup(options,dependencies){return open(options,exact(dependencies,Object.keys(native)));}
export function __createPrivacyBrowserPublicSetupWithInvalid(options,dependencies){return open(options,exact(dependencies,Object.keys(native)),true);}
function open(options,dep,withInvalid=false){
  const cfg=exact(options,['runId','operation','nodeResource','jvmResource','receiver','wire','originals','browserConfig','actorId','deadlineEpoch','admitEntry']);
  need(typeof cfg.runId==='string'&&/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cfg.runId)
    &&[cfg.operation,cfg.nodeResource,cfg.jvmResource,cfg.actorId].every(uuid)&&cfg.nodeResource!==cfg.jvmResource);
  need(typeof cfg.originals?.healthy==='function'&&typeof cfg.originals?.startBuilder==='function');
  need(['send','next','healthy'].every(key=>typeof cfg.wire?.[key]==='function')
    &&['bootstrapAllowed','stopped'].every(key=>typeof cfg.receiver?.[key]==='function')&&typeof cfg.admitEntry==='function'&&Object.values(dep).every(value=>typeof value==='function'));
  need(Number.isSafeInteger(cfg.deadlineEpoch));
  const start=dep.now(),remaining=cfg.deadlineEpoch-dep.epoch();
  need(remaining>0&&remaining<=600000);const deadline=start+Math.min(remaining,600000);
  const nonce=randomBytes(32).toString('base64url'),probes=new Set(),unknown=new Promise(()=>{});
  let signalStop;const stopSignal=new Promise(resolve=>{signalStop=resolve;});
  let app,channel,owner,session,appFns,channelFns,ownerFns,watcher,apiOrigin,binding,incomingPeer;
  let appCreating=false,channelCreating=false,ownerCreating=false,stopping=false,closed=false,protocolEnded=false,workFinished=false;
  let appJoined=false,browserJoined=false,channelJoined=false,indexProbeObserved=false,code='OK',closeWork,standby=0,originalsVerified=false;
  let stage='BOOTSTRAP',failureStage;
  let settleWork;const workSettlement=new Promise(resolve=>{settleWork=resolve;});
  const fail=value=>{if(code==='OK'){code=value;failureStage=stage;}};
  const admitted=()=>{try{if(cfg.admitEntry()===true&&dep.now()<deadline)return true;}catch{}
    fail('PRIVACY_PUBLIC_SETUP_STOPPED');return false;};
  const active=()=>{if(stopping||code!=='OK')return false;try{if(admitted()&&cfg.originals.healthy()===true&&cfg.wire.healthy()===true)return true;}catch{}
    fail('PRIVACY_PUBLIC_SETUP_STOPPED');return false;};
  const gate=async()=>{need(active());const allowed=await cfg.receiver.bootstrapAllowed();need(active()&&allowed===true);
    const stopped=await cfg.receiver.stopped();if(stopped!==false)fail('PRIVACY_PUBLIC_SETUP_STOPPED');need(active()&&stopped===false);return true;};
  const step=async action=>{await gate();need(active());const work=Promise.resolve(action());
    const value=await Promise.race([work,stopSignal.then(()=>{throw failure();})]);await gate();return value;};
  const retain=(value,keys)=>{const result=Object.create(null);for(const key of keys){need(typeof value?.[key]==='function');result[key]=value[key];}return Object.freeze(result);};
  const call=(value,methods,key,...args)=>Reflect.apply(methods[key],value,args);
  const invalidOwnerClosed=o=>o?.scope==='OWN_PUBLIC_BROWSER_ONLY'&&o.state==='CLOSED_PARTIAL'&&o.code==='OK'&&o.cleanupCode===null
    &&o.closed===true&&o.browserJoined===true&&o.filesJoined===true&&o.captureSourceComplete===true&&o.artifactsObserved===true&&o.artifactSafe===true
    &&o.counts?.assertions===4&&o.c3==='INCOMPLETE'&&o.passed===false&&o.controlPassed===false;
  const incompleteChannelClosed=c=>c?.code==='CLOSED_EARLY'&&c.socketClosed===true&&c.peerEnded===true&&c.writeFinished===true&&!c.hadError
    &&c.source?.ended===true&&c.source.failed===false&&c.source.queuedCount===0&&c.source.bufferedBytes===0&&!c.source.pendingRead
    &&c.terminalAck===false&&c.complete===false;
  const diagnostic=o=>{let projected=null;
    if(o!==null)try{projected=projectPrivacyPublicOwnerDiagnostic(o);}catch{/* Unknown/invalid original state is not exported. */}
    return projectPrivacyPublicDiagnostic({schema:1,stage:failureStage,owner:projected});};
  const summary=()=>{const o=ownerFns?call(owner,ownerFns,'summary'):null,c=channelFns?call(channel,channelFns,'summary'):null;
    const invalidObserved=withInvalid&&code==='OK'&&originalsVerified&&closed&&protocolEnded&&appJoined&&browserJoined&&channelJoined
      &&invalidOwnerClosed(o)&&o.sequenceObserved===true&&incompleteChannelClosed(c);
    return Object.freeze({schema:1,scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',
      result:code==='OK'?'INCOMPLETE_PRIVACY':'INCOMPLETE',code,c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
      sequenceObserved:withInvalid?invalidObserved:o?.sequenceObserved===true,
      publicSequenceObserved:code==='OK'&&closed&&protocolEnded&&o?.code==='OK'
        &&o.sequenceObserved===true&&o.captureSourceComplete===true&&o.artifactSafe===true
        &&(!withInvalid||invalidObserved),
      standbyProbes:standby,indexProbeObserved,counts:o?.counts??null,helperJavaHttp:null,appJoined,browserJoined,channelJoined,closed,
      appCreating,channelCreating,ownerCreating,channelEof:c?.peerEnded===true,channelFinished:c?.writeFinished===true,
      ...(code!=='OK'?{publicDiagnostic:diagnostic(o)}:{})});};
  const requestKnown=()=>{try{session?.stop();}catch{fail('PRIVACY_PUBLIC_SETUP_CLOSE');}
    for(const [value,methods]of [[owner,ownerFns],[app,appFns],[channel,channelFns]])if(methods){
      try{void Promise.resolve(call(value,methods,'close')).catch(()=>fail('PRIVACY_PUBLIC_SETUP_CLOSE'));}catch{fail('PRIVACY_PUBLIC_SETUP_CLOSE');}}
    for(const slot of probes)try{if(!slot.closed)slot.request?.destroy();}catch{fail('PRIVACY_PUBLIC_SETUP_CLOSE');}};
  const close=()=>{if(!workFinished&&!protocolEnded)fail('PRIVACY_PUBLIC_SETUP_STOPPED');stopping=true;signalStop();requestKnown();
    return closeWork??=(async()=>{await ready.catch(()=>{});await workSettlement;requestKnown();
      if(appCreating&&!app||channelCreating&&!channel||ownerCreating&&!owner)await unknown;
      // Initiate every sibling's closer BEFORE joining any possibly UNKNOWN barrier.
      await Promise.all([app?(async()=>{need(appFns);await call(app,appFns,'awaitClosed');const a=call(app,appFns,'summary');need(a.closed===true);if(a.code!=='OK')fail('PRIVACY_PUBLIC_SETUP_CLOSE');appJoined=true;})():null,
        owner?(async()=>{need(ownerFns);await call(owner,ownerFns,'awaitClosed');need(call(owner,ownerFns,'summary').closed===true);browserJoined=true;})():null,
        channel?(async()=>{need(channelFns);await call(channel,channelFns,'awaitClosed');const c=call(channel,channelFns,'summary');need(!c.attempted||c.socketClosed===true);channelJoined=true;})():null,
        ...[...probes].map(slot=>slot.settlement)]);
      await watcher?.close();if(watcher?.summary?.().readFailed===true)fail('PRIVACY_PUBLIC_SETUP_CLOSE');closed=true;return summary();
    })().catch(async()=>{fail('PRIVACY_PUBLIC_SETUP_CLOSE');await unknown;});};
  const ready=Promise.resolve().then(async()=>{try{
    await gate();need(active());watcher=dep.watch(cfg.receiver,()=>{fail('PRIVACY_PUBLIC_SETUP_STOPPED');void close();});
    await gate();need(active());appCreating=true;app=dep.createApplication({runId:cfg.runId,originals:cfg.originals,admitApplication:gate,
      admitApi:async origin=>!!apiOrigin&&origin===apiOrigin&&await gate()});
    if(types.isPromise(app)){const pending=app;app=undefined;app=await pending;}
    appFns=retain(app,['close','awaitClosed','summary','origin','build']);appCreating=false;
    await step(()=>app.ready);const origin=call(app,appFns,'origin');await step(()=>dep.probe(origin,probes));standby++;
    await step(async()=>{const sending=cfg.wire.send({schema:1,caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',run:cfg.runId,operation:cfg.operation,
      nodeResource:cfg.nodeResource,jvmResource:cfg.jvmResource,nonce,origin,deadlineEpoch:cfg.deadlineEpoch});
      incomingPeer=cfg.wire.next(Math.max(1,Math.floor(Math.min(180000,deadline-dep.now()))));void incomingPeer.catch(()=>{});await sending;});
  }catch{fail('PRIVACY_PUBLIC_SETUP_BOOTSTRAP');throw failure();}});void ready.catch(()=>{});
  const done=(async()=>{try{await ready;stage='PEER';const peer=exact(await step(()=>incomingPeer),
      ['schema','run','operation','nodeResource','jvmResource','caseId','stage','port','session']);
    need(peer.schema===1&&peer.run===cfg.runId&&peer.operation===cfg.operation&&peer.nodeResource===cfg.nodeResource&&peer.jvmResource===cfg.jvmResource
      &&peer.caseId==='AUTH_MAIL'&&peer.stage==='PUBLIC_AUTH_MAIL'&&uuid(peer.session)&&Number.isInteger(peer.port)&&peer.port>=1024&&peer.port<=65535&&![8080,4200].includes(peer.port));
    binding=Object.freeze({run:cfg.runId,operation:cfg.operation,resource:cfg.jvmResource,session:peer.session,nonce});
    stage='CHANNEL_CREATE';await gate();need(active());channelCreating=true;channel=dep.createChannel({binding,flow:'AUTH_MAIL',port:peer.port,admitPeer:gate,afterBrowserClosed:async()=>false});
    if(types.isPromise(channel)){const pending=channel;channel=undefined;channel=await pending;}
    channelFns=retain(channel,['close','awaitClosed','summary','wire','endIncomplete']);channelCreating=false;stage='CHANNEL_READY';await step(()=>channel.ready);
    const wire=call(channel,channelFns,'wire'),origin=call(app,appFns,'origin');
    stage='AUTH_SESSION';await gate();need(active());session=await openPrivacyPublicAuthMailSession({wire,binding,origin,active});await gate();apiOrigin=session.apiOrigin();
    stage='APP_BUILD';await step(()=>call(app,appFns,'build',apiOrigin));
    stage='INDEX_PROBE';const proof=dep.applicationReference(app,cfg.runId,cfg.originals);await step(()=>proof.probe());indexProbeObserved=true;
    stage='INDEX_CHECK';need(await step(()=>proof.check())===true);
    stage='OWNER_CREATE';const actorDir=path.join(proof.actorParent(),'actor-'+cfg.actorId);await gate();need(active());ownerCreating=true;
    owner=dep.openOwner({application:app,channel,binding,session,originals:cfg.originals,actorDir,browserConfig:cfg.browserConfig,stopGate:active});
    if(types.isPromise(owner)){const pending=owner;owner=undefined;owner=await pending;}
    ownerFns=retain(owner,['close','awaitClosed','summary','checkPublicOriginals']);ownerCreating=false;stage='OWNER_READY';await step(()=>owner.ready);
    stage='OWNER_JOIN';await step(()=>call(owner,ownerFns,'awaitClosed'));browserJoined=true;stage='OWNER_CHECK';const observed=call(owner,ownerFns,'summary');
     need(withInvalid?invalidOwnerClosed(observed)&&observed.sequenceObserved===false
       :observed.closed===true&&observed.code==='OK'&&observed.sequenceObserved===true&&observed.captureSourceComplete===true&&observed.artifactSafe===true);
    stage='APP_CLOSE';await gate();await call(app,appFns,'close');await call(app,appFns,'awaitClosed');appJoined=true;const a=call(app,appFns,'summary');need(a.closed===true&&a.code==='OK');
    stage='CHANNEL_END';await step(()=>call(channel,channelFns,'endIncomplete'));const c=call(channel,channelFns,'summary');
    need(c.code==='CLOSED_EARLY'&&c.socketClosed&&c.peerEnded&&c.writeFinished&&!c.hadError&&c.source?.ended===true
       &&c.source.failed===false&&c.source.queuedCount===0&&c.source.bufferedBytes===0&&!c.source.pendingRead);protocolEnded=true;
     if(withInvalid)need(incompleteChannelClosed(c));stage='COMPLETE';
  }catch{fail('PRIVACY_PUBLIC_SETUP_FAILED');}finally{workFinished=true;settleWork();await close();}return summary();})();
  const checkPublicOriginals=()=>{if(withInvalid)originalsVerified=false;stage='ORIGINALS_CHECK';
    try{need(code==='OK'&&admitted()&&closed&&protocolEnded&&appJoined&&browserJoined&&channelJoined&&ownerFns);
      const c=channelFns?call(channel,channelFns,'summary'):null;
      need(c?.socketClosed===true&&c.peerEnded===true&&c.writeFinished===true&&!c.hadError&&c.source?.ended===true&&c.source.failed===false
        &&c.source.queuedCount===0&&c.source.bufferedBytes===0&&!c.source.pendingRead&&cfg.originals.healthy()===true);
      need(call(owner,ownerFns,'checkPublicOriginals')===true);need(admitted());
      if(withInvalid){const observed=call(owner,ownerFns,'summary'),currentChannel=call(channel,channelFns,'summary');
        need(invalidOwnerClosed(observed)&&observed.sequenceObserved===true&&incompleteChannelClosed(currentChannel)&&cfg.originals.healthy()===true);
        need(admitted());originalsVerified=true;}
      return true;
    }catch{fail('PRIVACY_PUBLIC_SETUP_FAILED');return false;}};
  void done.catch(()=>{});const capability={};Object.defineProperties(capability,{ready:{value:ready},done:{value:done},close:{value:close},
    awaitClosed:{value:close},summary:{value:summary},nonceRef:{value:()=>nonce},checkPublicOriginals:{value:checkPublicOriginals}});return Object.freeze(capability);
}
