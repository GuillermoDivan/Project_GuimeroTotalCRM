// Prepared ADMIN composition only. Application/channel are BORROWED; this owner never closes either.
import { types } from 'node:util';
import path from 'node:path';
import { openOwnedPrivacyBrowser, preparePrivacyBrowserFiles } from './qa-privacy-browser-child.mjs';
import { __privacyPublicApplicationReference } from './qa-privacy-browser-e2b-worker.mjs';
import { claimPrivacyAdminAuthMailSession } from './qa-privacy-browser-admin-auth-mail-broker.mjs';
import { runPrivacyBrowserAdminAuthMail } from './qa-privacy-browser-admin-auth-mail.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { projectAdminOwnerDiagnostic } from './qa-privacy-admin-contract.mjs';

const prefix='PRIVACY_ADMIN_OWNER_', codes=new WeakMap();
const error=code=>{const value=new Error(code);codes.set(value,code);return value;};
const need=(value,code='ADMISSION')=>{if(!value)throw error(prefix+code);};
const coreCodes=new Set(['STOPPED','HTTP','STATUS','BROKER','REGISTRATION','DENIAL','MAIL','LINK','INVALID','DETACH',
  'RESPONSE','FORM','SUBMIT','NAVIGATION','DOM','CREATION'].map(code=>'ADMIN_AUTH_MAIL_'+code));
const intrinsic=Object.freeze(Object.fromEntries(['secretSummary','captureSummary','sealSecrets','evaluate','matchOriginal','registerSecret','checkPrivacyArtifacts']
  .map(key=>[key,PrivacyBrowserCapture.prototype[key]])));
function fields(value,keys){
  need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const names=Reflect.ownKeys(value);need(names.length===keys.length&&names.every(key=>keys.includes(key)));const copy=Object.create(null);
  for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);need(d&&'value'in d);copy[key]=d.value;}return copy;
}
const method=(object,key)=>{need(object&&!types.isProxy(object));const d=Object.getOwnPropertyDescriptor(object,key);need(d&&'value'in d&&typeof d.value==='function');return d.value;};
const native=Object.freeze({applicationReference:__privacyPublicApplicationReference,prepareFiles:preparePrivacyBrowserFiles,openBrowser:openOwnedPrivacyBrowser});
export function openPreparedPrivacyBrowserAdminOwner(options){return open(options,native);}
/** Explicit FAKE app/files/browser seams for Node tests. No CLI/env/IPC selector or replacement core/broker/checker. */
export function __openPreparedPrivacyBrowserAdminOwner(options,adapters){return open(options,fields(adapters,['applicationReference','prepareFiles','openBrowser']));}
function open(options,dep){
  let cfg,app,files,browser,capture,bridge,claim,filesMethods,browserMethods,originalCheck,originalHealth,originalBrowserCapture,originalStatus,brokerProgress=null,readingDiagnostic=false;
  let filesCreating=false,browserCreating=false,closing=false,closed=false,closeRequested=false,browserJoined=false,filesJoined=false;
  let artifactsObserved=false,artifactSafe=false,captureSourceComplete=false,originalsVerified=false,captureComplete=false;
  let code='OK',cleanupCode=null,runnerState=null,counts=null,registrations=0,fullClose,closeView,browserBarrier;
  const unknown=new Promise(()=>{});
  const fail=(value,observe=true)=>{const first=code==='OK';if(first)code=value;originalsVerified=captureComplete=false;
    if(first&&observe&&!readingDiagnostic&&originalStatus)try{
      const snapshot=Reflect.apply(originalStatus,bridge,[]);
      if(types.isPromise(snapshot)){void Promise.prototype.then.call(snapshot,()=>{},()=>{});throw error(prefix+'SOURCE');}
      brokerProgress=projectAdminOwnerDiagnostic({...diagnostic(),brokerProgress:snapshot}).brokerProgress;
    }catch{brokerProgress=null;}
  };
  const call=(methods,object,key)=>Reflect.apply(methods[key],object,[]);
  const captureState=()=>{
    need(capture&&!types.isProxy(capture)&&Object.getPrototypeOf(capture)===PrivacyBrowserCapture.prototype,'SOURCE');
    for(const key of Object.keys(intrinsic))need(!Object.hasOwn(capture,key)
      &&Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype,key)?.value===intrinsic[key],'SOURCE');
    return {source:intrinsic.captureSummary.call(capture),secrets:intrinsic.secretSummary.call(capture)};
  };
  const health=()=>Reflect.apply(originalHealth,cfg.originals,[])===true;
  const active=()=>{
    if(closing||code!=='OK')return false;
    try{if(cfg.stopGate()===true&&health())return true;}catch{}
    fail(prefix+'STOPPED');return false;
  };
  const gate=()=>{if(!active()){fail(prefix+'STOPPED');throw error(code);}};
  const step=async action=>{gate();const value=await action();gate();return value;};
  const retain=(object,keys)=>{const result=Object.create(null);let valid=true;
    // Attempt EVERY original method, keeping both closers even if a later method is malformed.
    for(const key of keys){try{result[key]=method(object,key);}catch{valid=false;}}
    return {methods:Object.freeze(result),valid};};
  const requestBrowserClose=()=>{
    if(!browser||!browserMethods||closeRequested)return;closeRequested=true;
    if(browserMethods.close){try{void Promise.resolve(call(browserMethods,browser,'close')).catch(()=>{cleanupCode=prefix+'CLOSE';fail(cleanupCode);});}
      catch{cleanupCode=prefix+'CLOSE';fail(cleanupCode);}}
    if(browserMethods.awaitClosed){try{browserBarrier=Promise.resolve(call(browserMethods,browser,'awaitClosed'));void browserBarrier.catch(()=>{});}
      catch{cleanupCode=prefix+'CLOSE';fail(cleanupCode);}}
  };
  const closureFacts=()=>{
    const b=call(browserMethods,browser,'summary'),f=call(filesMethods,files,'summary');
    return b.code==='OK'&&b.closeSettled===true&&b.environmentRestored===true&&b.guard?.restored===true&&b.guard.code==='OK'
      &&f.code==='OK'&&f.openDirs===0&&f.uncertainDirs===0;
  };
  const diagnostic=()=>({schema:1,scope:'OWN_ADMIN_BROWSER_ONLY',code,cleanupCode,state:closed?'CLOSED_PARTIAL':closing?'CLOSING':'OPENING_OR_RUNNING',
    sequenceObserved:originalsVerified&&captureComplete&&code==='OK'&&closed&&runnerState==='ADMIN_RESEND_SEQUENCE_OBSERVED',
    filesCreating,browserCreating,browserObserved:!!browser,browserJoined,filesJoined,closed,artifactsObserved,artifactSafe,captureSourceComplete,
    captureComplete,originalsVerified,registrations,counts,c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,brokerProgress});
  const summary=()=>{const previous=readingDiagnostic;readingDiagnostic=true;try{
    if(capture){try{registrations=captureState().secrets.values;}catch{fail(prefix+'SOURCE',false);}}
    // Current health/structure can revoke, but summary NEVER seals, evaluates or calls the originals checker.
    if(originalsVerified){try{need(health()&&closureFacts(),'SOURCE');const s=captureState();
      need(s.source.sourceComplete&&s.secrets.complete,'SOURCE');}catch{fail(prefix+'SOURCE',false);}}
    return Object.freeze(diagnostic());}finally{readingDiagnostic=previous;}
  };
  const startClose=()=>{
    closing=true;try{bridge?.stop();claim?.stop();}catch{cleanupCode=prefix+'CLOSE';fail(cleanupCode);}requestBrowserClose();
    return fullClose??=(async()=>{
      await ready.catch(()=>{});requestBrowserClose();let uncertain=false;
      if(filesCreating&&!files||browserCreating&&!browser)uncertain=true;
      if(browser){
        if(!browserBarrier)uncertain=true;
        else try{await browserBarrier;browserJoined=true;}catch{cleanupCode=prefix+'CLOSE';fail(cleanupCode);uncertain=true;}
        if(browserJoined){
          try{const state=captureState();captureSourceComplete=state.source.state==='FROZEN'&&state.source.pending===0&&state.source.sourceComplete===true;
            if(!captureSourceComplete)fail(prefix+'SOURCE');}catch{fail(prefix+'SOURCE');}
          if(captureSourceComplete&&browserMethods.checkArtifacts){try{const observed=await call(browserMethods,browser,'checkArtifacts');
            artifactsObserved=observed.observed===true;artifactSafe=artifactsObserved&&observed.artifactSafe===true;if(!artifactSafe)fail(prefix+'ARTIFACTS');}
            catch{cleanupCode=prefix+'ARTIFACTS';fail(cleanupCode);}}
          try{const b=call(browserMethods,browser,'summary');if(b.code!=='OK')fail(prefix+'CLOSE');
            if(b.closeSettled!==true||b.environmentRestored!==true||!b.guard||b.guard.restored!==true||b.guard.code!=='OK')uncertain=true;
          }catch{uncertain=true;}
        }
      }
      // Even failed artifact observations rejoin the SAME cached enumeration/Dir lifetime after physical browser settlement.
      if(files&&(!browser||browserJoined)){
        let enumerationSettled=false;
        if(filesMethods?.enumerate)try{await call(filesMethods,files,'enumerate');enumerationSettled=true;}catch{enumerationSettled=true;fail(prefix+'FILES');}
        else uncertain=true;
        try{const f=call(filesMethods,files,'summary');if(!enumerationSettled||f.openDirs!==0||f.uncertainDirs!==0)uncertain=true;
          else filesJoined=true;if(f.code!=='OK')fail(prefix+'FILES');}catch{uncertain=true;}
      }else if(files)uncertain=true;
      if(uncertain){fail(prefix+'CLOSE');await unknown;}
      closed=true;return summary();
    })().catch(async()=>{cleanupCode=prefix+'CLOSE';fail(cleanupCode);await unknown;});
  };
  const ready=Promise.resolve().then(async()=>{
    try{
      cfg=fields(options,['application','channel','binding','session','originals','actorDir','browserConfig','stopGate']);
      originalCheck=method(cfg.originals,'checkRegistry');originalHealth=method(cfg.originals,'healthy');originalBrowserCapture=method(cfg.originals,'browserCapture');
      const bindingReference=cfg.binding;cfg.binding=Object.freeze(fields(cfg.binding,['run','resource','operation','session','nonce']));
      need(typeof cfg.stopGate==='function'&&Object.values(dep).every(value=>typeof value==='function'));gate();
      app=dep.applicationReference(cfg.application,cfg.binding.run,cfg.originals);gate();
      need(typeof cfg.actorDir==='string'&&path.isAbsolute(cfg.actorDir)&&cfg.actorDir===path.resolve(cfg.actorDir)
        &&path.dirname(cfg.actorDir)===app.actorParent()&&/^actor-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(path.basename(cfg.actorDir)));
      await step(()=>app.ready);await step(()=>app.probe());need(await step(()=>app.check())===true);
      const origins=fields(app.origins(),['origin','apiOrigin']);gate();await step(()=>cfg.channel.ready);const wire=cfg.channel.wire();gate();
      claim=claimPrivacyAdminAuthMailSession({session:cfg.session,wire,binding:bindingReference,origin:origins.origin,active});gate();need(claim.apiOrigin()===origins.apiOrigin);
      const config=fields(cfg.browserConfig,['executable','executableSha256','env']);gate();filesCreating=true;
      files=await dep.prepareFiles(cfg.actorDir,active); // FIRST return retains late STOP prefixes, no fake NOT_CREATED on throw.
      const retainedFiles=retain(files,['summary','enumerate']);filesMethods=retainedFiles.methods;need(retainedFiles.valid);filesCreating=false;gate();
      const outputCapture=Reflect.apply(originalBrowserCapture,cfg.originals,[]);gate();browserCreating=true;
      browser=dep.openBrowser({...config,files,outputCapture,origin:origins.origin,stopGate:active});
      if(types.isPromise(browser)){const pending=browser;browser=undefined;browser=await pending;}
      const retainedBrowser=retain(browser,['close','awaitClosed','capture','page','drain','checkArtifacts','summary']);browserMethods=retainedBrowser.methods;
      need(retainedBrowser.valid);browserCreating=false;capture=call(browserMethods,browser,'capture');captureState();
      if(closing){requestBrowserClose();gate();}await step(()=>browser.ready);
      bridge=await claim.attachCapture(capture);
      try{const status=method(bridge,'status');if(!types.isProxy(status))originalStatus=status;}catch{} // Observation only; before gates/core may fail.
      gate();need(bridge.apiOrigin()===origins.apiOrigin);
      const page=call(browserMethods,browser,'page');let observed;
      try{observed=await runPrivacyBrowserAdminAuthMail({page,...origins,admin:bridge.admin,account:bridge.account,
        remember:bridge.remember,broker:bridge.broker,active});}
      catch(caught){let projected=prefix+'FAILED';if(types.isNativeError(caught)&&!types.isProxy(caught)){
        const d=Object.getOwnPropertyDescriptor(caught,'message');if(d&&'value'in d&&coreCodes.has(d.value))projected=d.value;}
        fail(projected);throw error(code);}
      gate();need(observed.state==='ADMIN_RESEND_SEQUENCE_OBSERVED'&&observed.counts.functional===9&&observed.counts.assertions===7);
      runnerState=observed.state;counts=observed.counts;await step(()=>call(browserMethods,browser,'drain'));
    }catch(caught){fail(codes.get(caught)??prefix+'FAILED');throw error(code);}
    finally{void startClose().catch(()=>{cleanupCode=prefix+'CLOSE';fail(cleanupCode);});}
  });
  void ready.catch(()=>{});
  const close=()=>{const full=startClose();return closeView??=(async()=>{let timer;
    try{await Promise.race([full,new Promise(resolve=>{timer=setTimeout(()=>{fail(prefix+'CLOSE_TIMEOUT');resolve();},15000);})]);}
    finally{clearTimeout(timer);}return summary();})();};
  const checkOriginals=()=>{
    const previous=readingDiagnostic;readingDiagnostic=true;
    originalsVerified=captureComplete=false;
    try{
      need(code==='OK'&&closed&&browserJoined&&filesJoined&&captureSourceComplete&&artifactsObserved&&artifactSafe
        &&runnerState==='ADMIN_RESEND_SEQUENCE_OBSERVED'&&closureFacts()&&health(),'SOURCE');
      need(method(cfg.originals,'checkRegistry')===originalCheck,'SOURCE');
      const state=captureState();need(state.source.state==='FROZEN'&&state.source.pending===0&&state.source.sourceComplete
        &&state.source.code==='OK'&&state.secrets.code==='OK'&&Object.values(state.secrets.counts).every(value=>value>0),'SOURCE');
      if(!state.secrets.sealed)need(intrinsic.sealSecrets.call(capture).complete===true,'SOURCE');
      const observed=intrinsic.evaluate.call(capture);
      need(observed.state==='CLEAN'&&observed.captureSafe===true&&observed.sourceComplete===true&&observed.secrets.complete===true
        &&observed.secrets.sealed===true&&Object.values(observed.secrets.counts).every(value=>value>0),'SOURCE');
      need(Reflect.apply(originalCheck,cfg.originals,[capture])===true&&health(),'SOURCE');
      captureComplete=originalsVerified=true;return true;
    }catch{fail(prefix+'SOURCE',false);return false;}finally{readingDiagnostic=previous;}
  };
  const cap={};Object.defineProperties(cap,{ready:{value:ready},close:{value:close},awaitClosed:{value:startClose},summary:{value:summary},checkOriginals:{value:checkOriginals}});
  return Object.freeze(cap);
}
