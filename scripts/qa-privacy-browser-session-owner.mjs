// Prepared USER SESSION composition. Application/channel are borrowed; no runtime selection or global privacy verdict.
import { types } from 'node:util';
import path from 'node:path';
import { openOwnedPrivacyBrowser, preparePrivacyBrowserFiles } from './qa-privacy-browser-child.mjs';
import { __privacyPublicApplicationReference } from './qa-privacy-browser-e2b-worker.mjs';
import { claimPrivacyUserSession } from './qa-privacy-browser-session-broker.mjs';
import { claimPrivacyContactSession } from './qa-privacy-browser-contact-broker.mjs';
import { runPrivacyBrowserContactWithError } from './qa-privacy-browser-contact.mjs';
import { projectContactOwnerDiagnostic,privacyContactOwnerSource } from './qa-privacy-browser-contact-contract.mjs';
import { runPrivacyBrowserSession } from './qa-privacy-browser-session.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { OriginalOutputCapture } from './qa-runtime.mjs';
import { projectSessionOwnerDiagnostic,privacySessionOwnerSource } from './qa-privacy-session-contract.mjs';

const prefix='PRIVACY_SESSION_OWNER_', errors=new WeakMap();
const error=code=>{const e=new Error(code);errors.set(e,code);return e;};
const need=(ok,code='ADMISSION')=>{if(!ok)throw error(prefix+code);};
function data(value,keys,exact=true){
  need(value&&typeof value==='object'&&!types.isProxy(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)));
  if(exact){const names=Reflect.ownKeys(value);need(names.length===keys.length&&names.every(k=>keys.includes(k)));}
  const copy=Object.create(null);for(const k of keys){const d=Object.getOwnPropertyDescriptor(value,k);need(d&&'value'in d);copy[k]=d.value;}return copy;
}
const field=(object,key)=>{need(object&&!types.isProxy(object));const d=Object.getOwnPropertyDescriptor(object,key);need(d&&'value'in d);return d.value;};
const method=(object,key)=>{const fn=field(object,key);need(typeof fn==='function'&&!types.isProxy(fn));return fn;};
const intrinsic=Object.freeze(Object.fromEntries(['secretSummary','captureSummary','sealSecrets','evaluate','matchOriginal','registerSecret','checkPrivacyArtifacts']
  .map(k=>[k,PrivacyBrowserCapture.prototype[k]])));
const outputIntrinsic=Object.freeze({verified:OriginalOutputCapture.prototype.verified,text:OriginalOutputCapture.prototype.text});
const native=Object.freeze({applicationReference:__privacyPublicApplicationReference,prepareFiles:preparePrivacyBrowserFiles,openBrowser:openOwnedPrivacyBrowser});
export function openPreparedPrivacyBrowserSessionOwner(options){return open(options,native);}
/** Explicit Node-test FAKE app/files/browser seams only, never a runtime/config/IPC selector or replacement core/checker. */
export function __openPreparedPrivacyBrowserSessionOwner(options,adapters){return open(options,data(adapters,['applicationReference','prepareFiles','openBrowser']));}
// CONTACT selects only this fixed branch; no options/profile flag or replacement core/checker.
export function openPreparedPrivacyBrowserContactOwner(options){return open(options,native,true);}
export function __openPreparedPrivacyBrowserContactOwner(options,adapters){return open(options,data(adapters,['applicationReference','prepareFiles','openBrowser']),true);}
function open(options,dep,contact=false){
  const prefix=contact?'PRIVACY_CONTACT_OWNER_':'PRIVACY_SESSION_OWNER_',projectOwner=contact?projectContactOwnerDiagnostic:projectSessionOwnerDiagnostic,ownerSource=contact?privacyContactOwnerSource:privacySessionOwnerSource;
  const expectedState=contact?'CONTACT_ERROR_SEQUENCE_OBSERVED':'SESSION_SEQUENCE_OBSERVED';
  let cfg,app,files,browser,capture,collectorBrowserCapture,bridge,claim,filesMethods,browserMethods,originalCheck,originalHealth,originalBrowserCapture;
  let filesCreating=false,browserCreating=false,closing=false,closed=false,browserJoined=false,filesJoined=false,closeRequested=false,checking=false;
  let artifactsObserved=false,artifactSafe=false,captureSourceComplete=false,captureComplete=false,originalsVerified=false;
  let code='OK',cleanupCode=null,runnerState=null,counts=null,registrations=0,fullClose,closeView,browserBarrier,witness,sourceReading=false,checkerCalls=0;
  const unknown=new Promise(()=>{});
  const fail=value=>{if(code==='OK')code=value;originalsVerified=captureComplete=false;};
  const cleanup=value=>{cleanupCode=prefix+value;fail(cleanupCode);};
  const call=(methods,object,key)=>Reflect.apply(methods[key],object,[]);
  const captureState=()=>{
    need(capture&&!types.isProxy(capture)&&Object.getPrototypeOf(capture)===PrivacyBrowserCapture.prototype,'SOURCE');
    for(const k of Object.keys(intrinsic))need(!Object.hasOwn(capture,k)&&Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype,k)?.value===intrinsic[k],'SOURCE');
    return {source:intrinsic.captureSummary.call(capture),secrets:intrinsic.secretSummary.call(capture)};
  };
  const health=()=>method(cfg.originals,'healthy')===originalHealth&&method(cfg.originals,'checkRegistry')===originalCheck
    &&method(cfg.originals,'browserCapture')===originalBrowserCapture&&Reflect.apply(originalHealth,cfg.originals,[])===true;
  // Closing stops functional work, not the caller's independent current-entry admission used by the fresh checker.
  const current=()=>{try{need(code==='OK'&&cfg.stopGate()===true&&health()&&code==='OK','STOPPED');return true;}
    catch{fail(prefix+'STOPPED');return false;}};
  const active=()=>!closing&&current();
  const gate=()=>{if(!active()){fail(prefix+'STOPPED');throw error(code);}};
  const step=async action=>{gate();const value=await action();gate();return value;};
  const retain=(object,keys)=>{const methods=Object.create(null);let valid=true;
    for(const k of keys){try{methods[k]=method(object,k);}catch{valid=false;}}return {methods:Object.freeze(methods),valid};};
  const browserFacts=()=>{
    const b=data(call(browserMethods,browser,'summary'),['code','closeSettled','environmentRestored','guard'],false),g=data(b.guard,['code','restored'],false);
    return {ok:b.code==='OK',joined:b.closeSettled===true&&b.environmentRestored===true&&g.restored===true&&g.code==='OK'};
  };
  const filesFacts=()=>data(call(filesMethods,files,'summary'),['code','openDirs','uncertainDirs'],false);
  const closureFacts=()=>{const b=browserFacts(),f=filesFacts();return b.ok&&b.joined&&f.code==='OK'&&f.openDirs===0&&f.uncertainDirs===0;};
  const fullSource=s=>s.source.state==='FROZEN'&&s.source.code==='OK'&&s.source.pending===0&&s.source.sourceComplete===true
    &&s.secrets.code==='OK'&&Object.values(s.secrets.counts).every(n=>n>0);
  const diagnostic=()=>({schema:1,scope:contact?'OWN_CONTACT_BROWSER_ONLY':'OWN_SESSION_BROWSER_ONLY',code,cleanupCode,state:closed?'CLOSED_PARTIAL':closing?'CLOSING':'OPENING_OR_RUNNING',
    sequenceObserved:originalsVerified&&captureComplete&&code==='OK'&&closed&&runnerState===expectedState,
    filesCreating,browserCreating,browserObserved:!!browser,browserJoined,filesJoined,closed,artifactsObserved,artifactSafe,captureSourceComplete,
    captureComplete,originalsVerified,registrations,counts,c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false});
  const summary=()=>{
    if(capture){try{registrations=captureState().secrets.values;}catch{fail(prefix+'SOURCE');}}
    // Revocation only. No seal/evaluation/checkRegistry or cached proof grants from summary.
    if(originalsVerified){try{need(current()&&closureFacts(),'SOURCE');const s=captureState();need(fullSource(s)&&s.secrets.sealed&&s.secrets.complete,'SOURCE');}
      catch{fail(prefix+'SOURCE');}}
    return projectOwner(diagnostic());
  };
  const requestBrowserClose=()=>{
    if(!browser||!browserMethods||closeRequested)return;closeRequested=true;
    if(browserMethods.close){try{void Promise.resolve(call(browserMethods,browser,'close')).catch(()=>cleanup('CLOSE'));}catch{cleanup('CLOSE');}}
    if(browserMethods.awaitClosed){try{browserBarrier=Promise.resolve(call(browserMethods,browser,'awaitClosed'));void browserBarrier.catch(()=>{});}catch{cleanup('CLOSE');}}
  };
  const startClose=()=>{
    closing=true;try{bridge?.stop();claim?.stop();}catch{cleanup('CLOSE');}
    return fullClose??=(async()=>{
      await ready.catch(()=>{});requestBrowserClose();let uncertain=filesCreating&&!files||browserCreating&&!browser;
      if(browser){
        if(!browserBarrier)uncertain=true;
        else try{await browserBarrier;const b=browserFacts();browserJoined=b.joined;if(!b.ok)fail(prefix+'CLOSE');if(!browserJoined)uncertain=true;}
          catch{cleanup('CLOSE');uncertain=true;}
        if(browserJoined){
          try{const s=captureState();captureSourceComplete=s.source.state==='FROZEN'&&s.source.pending===0&&s.source.sourceComplete===true;
            if(!captureSourceComplete)fail(prefix+'SOURCE');}catch{fail(prefix+'SOURCE');}
          if(captureSourceComplete&&browserMethods.checkArtifacts){try{const a=data(await call(browserMethods,browser,'checkArtifacts'),['observed','artifactSafe'],false);
            artifactsObserved=a.observed===true;artifactSafe=artifactsObserved&&a.artifactSafe===true;if(!artifactSafe)fail(prefix+'ARTIFACTS');}catch{cleanup('ARTIFACTS');}}
        }
      }
      // Rejoin the same files enumerator even after a rejected/unknown browser creation or malformed sibling.
      // Pending browser joins above remain pending; enumeration cannot pretend they settled.
      if(files){
        if(filesMethods?.enumerate)try{await call(filesMethods,files,'enumerate');}catch{fail(prefix+'FILES');}
        else uncertain=true;
        try{const f=filesFacts();if(f.openDirs!==0||f.uncertainDirs!==0)uncertain=true;else filesJoined=!!filesMethods?.enumerate;
          if(f.code!=='OK')fail(prefix+'FILES');}catch{uncertain=true;}
      }
      if(uncertain){fail(prefix+'CLOSE');await unknown;}
      closed=true;return summary();
    })().catch(async()=>{cleanup('CLOSE');await unknown;});
  };
  const ready=Promise.resolve().then(async()=>{
    try{
      cfg=data(options,['application','channel','binding','session','originals','actorDir','browserConfig','stopGate']);
      originalCheck=method(cfg.originals,'checkRegistry');originalHealth=method(cfg.originals,'healthy');originalBrowserCapture=method(cfg.originals,'browserCapture');
      const bindingReference=cfg.binding;cfg.binding=Object.freeze(data(cfg.binding,['run','resource','operation','session','nonce']));
      need(typeof cfg.stopGate==='function'&&!types.isProxy(cfg.stopGate)&&Object.values(dep).every(v=>typeof v==='function'&&!types.isProxy(v)));gate();
      app=dep.applicationReference(cfg.application,cfg.binding.run,cfg.originals);gate();
      const retainedApp=retain(app,['actorParent','probe','check','origins']),appMethods=retainedApp.methods;need(retainedApp.valid);
      need(typeof cfg.actorDir==='string'&&path.isAbsolute(cfg.actorDir)&&cfg.actorDir===path.resolve(cfg.actorDir)
        &&path.dirname(cfg.actorDir)===call(appMethods,app,'actorParent')&&/^actor-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(path.basename(cfg.actorDir)));gate();
      await step(()=>field(app,'ready'));await step(()=>call(appMethods,app,'probe'));need(await step(()=>call(appMethods,app,'check'))===true);
      const origins=Object.freeze(data(call(appMethods,app,'origins'),['origin','apiOrigin']));gate();
      await step(()=>field(cfg.channel,'ready'));const wire=Reflect.apply(method(cfg.channel,'wire'),cfg.channel,[]);gate();
       claim=(contact?claimPrivacyContactSession:claimPrivacyUserSession)({session:cfg.session,wire,binding:bindingReference,origin:origins.origin,active});gate();need(claim.apiOrigin()===origins.apiOrigin);
      const config=data(cfg.browserConfig,['executable','executableSha256','env']);gate();filesCreating=true;
      files=await dep.prepareFiles(cfg.actorDir,active); // FIRST return retains partial/late creator refs before validation or STOP.
      const rf=retain(files,['summary','enumerate']);filesMethods=rf.methods;need(rf.valid);filesCreating=false;gate();
      const outputCapture=collectorBrowserCapture=Reflect.apply(originalBrowserCapture,cfg.originals,[]);gate();browserCreating=true;
      browser=dep.openBrowser({...config,files,outputCapture,origin:origins.origin,stopGate:active});
      if(types.isPromise(browser)){const pending=browser;browser=undefined;browser=await pending;}
      const rb=retain(browser,['close','awaitClosed','capture','page','drain','checkArtifacts','summary']);browserMethods=rb.methods;need(rb.valid);browserCreating=false;
      capture=call(browserMethods,browser,'capture');captureState();if(closing){requestBrowserClose();gate();}await step(()=>field(browser,'ready'));
      bridge=await claim.attachCapture(capture);gate();need(bridge.apiOrigin()===origins.apiOrigin);
      const page=call(browserMethods,browser,'page');let observed;
       try{if(contact)observed=await runPrivacyBrowserContactWithError({page,...origins,contact:bridge.contact,admin:bridge.admin,user:bridge.user,
         verification:bridge.verification,remember:bridge.remember,broker:bridge.broker,active});
         else observed=await runPrivacyBrowserSession({page,...origins,account:bridge.account,invalidPassword:bridge.invalidPassword,
         verification:bridge.verification,remember:bridge.remember,broker:bridge.broker,active});}
      catch(caught){let projected=prefix+'FAILED';
        if(types.isNativeError(caught)&&!types.isProxy(caught)){const d=Object.getOwnPropertyDescriptor(caught,'message');
           if(d&&'value'in d&&typeof d.value==='string'&&d.value.startsWith(contact?'CONTACT_':'SESSION_'))try{projectOwner({...diagnostic(),code:d.value});projected=d.value;}catch{}}
        fail(projected);throw error(code);}
       gate();need(observed.state===expectedState&&observed.counts.functional===(contact?7:6)&&observed.counts.assertions===4&&(!contact||observed.counts.phaseControls===2&&observed.errorToastRealObserved===true));
      runnerState=observed.state;counts=observed.counts;await step(()=>call(browserMethods,browser,'drain'));
     }catch(caught){const own=errors.get(caught);fail(own?(contact?own.replace('PRIVACY_SESSION_OWNER_','PRIVACY_CONTACT_OWNER_'):own):prefix+'FAILED');throw error(code);}
    finally{void startClose().catch(()=>cleanup('CLOSE'));}
  });
  void ready.catch(()=>{});
  const close=()=>{const full=startClose();return closeView??=(async()=>{let timer;
    try{await Promise.race([full,new Promise(resolve=>{timer=setTimeout(()=>{fail(prefix+'CLOSE_TIMEOUT');resolve();},15000);})]);}
    finally{clearTimeout(timer);}return summary();})();}; // Bounded observation only; fullClose retains every unfinished original join.
  const checkOriginals=()=>{
    originalsVerified=captureComplete=false;
    try{
      need(!checking&&!sourceReading,'SOURCE');checking=true;
      need(current()&&closed&&browserJoined&&filesJoined&&captureSourceComplete&&artifactsObserved&&artifactSafe
        &&runnerState===expectedState&&closureFacts(),'SOURCE');
      const s=captureState();need(fullSource(s),'SOURCE');
      if(!s.secrets.sealed)need(intrinsic.sealSecrets.call(capture).complete===true,'SOURCE');
      const observed=intrinsic.evaluate.call(capture);
      need(observed.state==='CLEAN'&&observed.captureSafe===true&&observed.sourceComplete===true&&observed.secrets.complete===true
        &&observed.secrets.sealed===true&&Object.values(observed.secrets.counts).every(n=>n>0),'SOURCE');
      need(current(),'SOURCE');const checkReturn=Reflect.apply(originalCheck,cfg.originals,[capture]);checkerCalls++;need(checkReturn===true&&current()&&closureFacts(),'SOURCE');
      const after=captureState();need(fullSource(after)&&after.secrets.sealed&&after.secrets.complete&&code==='OK','SOURCE');
      originalsVerified=captureComplete=true;witness={capture,originals:cfg.originals,observed,checkReturn,checkerCalls};return true;
    }catch{fail(prefix+'SOURCE');return false;}finally{checking=false;}
  };
  const sourceObservation=(...extra)=>{try{need(extra.length===0&&!sourceReading&&!checking&&witness&&witness.capture===capture&&witness.originals===cfg.originals&&witness.checkReturn===true&&originalsVerified&&captureComplete,'SOURCE');sourceReading=true;
    need(Object.keys(outputIntrinsic).every(k=>OriginalOutputCapture.prototype[k]===outputIntrinsic[k]&&!Object.hasOwn(collectorBrowserCapture,k))&&Object.getPrototypeOf(collectorBrowserCapture)===OriginalOutputCapture.prototype&&Reflect.apply(originalBrowserCapture,cfg.originals,[])===collectorBrowserCapture,'SOURCE');
    need(current()&&closed&&browserJoined&&filesJoined&&closureFacts()&&call(browserMethods,browser,'capture')===capture,'SOURCE');const before=captureState();need(fullSource(before)&&before.secrets.sealed&&before.secrets.complete,'SOURCE');
    const evaluated=intrinsic.evaluate.call(capture);need(evaluated.state==='CLEAN'&&evaluated.captureSafe&&evaluated.sourceComplete&&evaluated.secrets.sealed&&evaluated.secrets.complete,'SOURCE');
    const checkReturn=Reflect.apply(originalCheck,cfg.originals,[capture]);need(checkReturn===true&&current()&&closureFacts(),'SOURCE');const after=captureState();need(fullSource(after)&&after.secrets.sealed&&after.secrets.complete,'SOURCE');witness.lastRead={capture,before,evaluated,checkReturn,after};
     return ownerSource({schema:1,collectorLocation:'OWNER',collectorInvokedInOwner:true,collectorVerifiedInOwner:true,collectorDirectlyAvailableInRoot:false,captureState:after.source.state,pending:after.source.pending,sealed:after.secrets.sealed,evaluation:evaluated.state,captureSafe:evaluated.captureSafe,sourceComplete:after.source.sourceComplete,
      ...Object.fromEntries(['email','password','access','refresh','verification','body'].map(k=>[k.toUpperCase(),after.secrets.counts[k]])),registrations:after.secrets.values,captureEvents:evaluated.events,captureBytes:evaluated.bytes,checkerCalls:witness.checkerCalls});
  }catch{fail(prefix+'SOURCE');throw error(prefix+'SOURCE');}finally{sourceReading=false;}};
  const cap={};Object.defineProperties(cap,{ready:{value:ready},close:{value:close},awaitClosed:{value:startClose},summary:{value:summary},checkOriginals:{value:checkOriginals},sourceObservation:{value:sourceObservation}});
  return Object.freeze(cap);
}
