// Import-safe, source-fixed PUBLIC composition. Borrowed application/channel NEVER belong to this owner.
import { types } from 'node:util';
import path from 'node:path';
import { openOwnedPrivacyBrowser, preparePrivacyBrowserFiles } from './qa-privacy-browser-child.mjs';
import { __privacyPublicApplicationReference } from './qa-privacy-browser-e2b-worker.mjs';
import { createPrivacyPublicAuthMailBroker, claimPrivacyPublicAuthMailSession, claimPrivacyPublicAuthMailSessionWithInvalid } from './qa-privacy-browser-auth-mail-broker.mjs';
import { runPrivacyBrowserPublicAuthMail, runPrivacyBrowserPublicAuthMailWithInvalid } from './qa-privacy-browser-auth-mail.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

const sourceState = PrivacyBrowserCapture.prototype.captureSummary;
const secretState = PrivacyBrowserCapture.prototype.secretSummary;
const inspectPublic = PrivacyBrowserCapture.prototype.inspectPublicCapture;
const fixed = new Set(['AUTH_MAIL_STOPPED','AUTH_MAIL_HTTP','AUTH_MAIL_STATUS','AUTH_MAIL_BROKER','AUTH_MAIL_REGISTRATION',
  'AUTH_MAIL_DENIAL','AUTH_MAIL_MAIL','AUTH_MAIL_LINK','AUTH_MAIL_INVALID','AUTH_MAIL_DETACH','PRIVACY_PUBLIC_BRIDGE_REJECTED',
  'PRIVACY_PUBLIC_OWNER_ADMISSION','PRIVACY_PUBLIC_OWNER_STOPPED','AUTH_MAIL_NEGATIVE_RESPONSE','AUTH_MAIL_NEGATIVE_UI',
  'AUTH_MAIL_REGISTER_NAVIGATION','AUTH_MAIL_REGISTER_FORM','AUTH_MAIL_REGISTER_SUBMIT',
  'AUTH_MAIL_LOGIN_NAVIGATION','AUTH_MAIL_LOGIN_FORM','AUTH_MAIL_LOGIN_SUBMIT','AUTH_MAIL_LOGIN_RESPONSE',
  'AUTH_MAIL_INVALID_NAVIGATION','AUTH_MAIL_INVALID_RESPONSE','AUTH_MAIL_INVALID_DOM',
  'AUTH_MAIL_CONFIRM_NAVIGATION','AUTH_MAIL_CONFIRM_DOM','AUTH_MAIL_REPEAT_NAVIGATION','AUTH_MAIL_REPEAT_DOM']);
const error = code => new Error(code);
function fields(value, keys) {
  if (!value || typeof value!=='object' || types.isProxy(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');
  const names = Reflect.ownKeys(value), result = Object.create(null);
  if (names.length !== keys.length || names.some(key => !keys.includes(key))) throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');
  for (const key of keys) { const d = Object.getOwnPropertyDescriptor(value,key);
    if (!d || !('value' in d)) throw error('PRIVACY_PUBLIC_OWNER_ADMISSION'); result[key] = d.value; }
  return result;
}
const native = Object.freeze({ applicationReference: __privacyPublicApplicationReference,
  prepareFiles: preparePrivacyBrowserFiles, openBrowser: openOwnedPrivacyBrowser });

/** Caller owns app build/startBuilder, authentic channel/binding/JVM admission and their final closure.
 * This component owns ONLY its files prefix and original browser capability. Directories are preserved.
 * ready observes the PUBLIC sequence; awaitClosed joins the actual browser barrier, NOT a 15s snapshot.
 * No EOF/terminal ACK/global CLEAN/seal is emitted. The future fixed runtime entry must join all owners. */
export function openPrivacyBrowserPublicOwner(options) { return open(options,native); }
export function openPreparedPrivacyBrowserPublicOwner(options) { return open(options,native,true); }
export function openPreparedPrivacyBrowserPublicOwnerWithInvalid(options) { return open(options,native,true,true); }

/** PRIVATE FAKE factory seams for Node tests, never selected by CLI/env/IPC or runtime metadata. */
export function __openPrivacyBrowserPublicOwner(options, adapters) {
  return open(options,fields(adapters,['applicationReference','prepareFiles','openBrowser']));
}
export function __openPreparedPrivacyBrowserPublicOwner(options, adapters) {
  return open(options,fields(adapters,['applicationReference','prepareFiles','openBrowser']),true);
}
export function __openPreparedPrivacyBrowserPublicOwnerWithInvalid(options, adapters) {
  return open(options,fields(adapters,['applicationReference','prepareFiles','openBrowser']),true,true);
}
function open(options, dep, prepared=false, withInvalid=false) {
  let cfg, app, files, browser, capture, bridge, claim, browserMethods, closing=false, closed=false;
  let filesCreating=false, browserCreating=false, closeRequested=false, browserJoined=false, artifactsObserved=false, artifactSafe=false;
  let code='OK', cleanupCode=null, runnerState=null, originalsVerified=false, captureSourceComplete=false, registrations=0, counts=null, fullClose, closeView, browserBarrier, filesJoined=false, publicOriginalCheck;
  const unknown = new Promise(()=>{}); // Unreturned creators retain the capability/barrier, never manufacture NOT_CREATED.
  const fail = value => { if(code==='OK')code=value; };
  const active = () => {
    if(closing || code!=='OK')return false;
    try { if(cfg.stopGate()===true && cfg.originals.healthy()===true)return true; }catch{ /* Fixed projection only. */ }
    fail('PRIVACY_PUBLIC_OWNER_STOPPED');return false; // Observed STOP/health failure is monotonic, even if a caller flips back.
  };
  const gate = () => { if(!active()) { fail('PRIVACY_PUBLIC_OWNER_STOPPED'); throw error(code); } };
  const step = async action => { gate(); const value=await action(); gate(); return value; };
  const retainMethods = () => {
    // Retain original callable refs; a later summary.closed flag is not closure authority.
    // Closers survive a subsequent admission failure (e.g. a malformed page/capture method).
    browserMethods=Object.create(null);
    for(const key of ['close','awaitClosed','page','capture','drain','checkArtifacts','summary']){
      const fn=browser[key];if(typeof fn!=='function')throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');browserMethods[key]=fn;
    }
    Object.freeze(browserMethods);
  };
  const call = key => Reflect.apply(browserMethods[key],browser,[]);
  const requestBrowserClose = () => {
    if(!browserMethods || closeRequested)return;
    closeRequested=true;
    try { void Promise.resolve(call('close')).catch(()=>{cleanupCode='PRIVACY_PUBLIC_OWNER_CLOSE';fail(cleanupCode);}); }
    catch { cleanupCode='PRIVACY_PUBLIC_OWNER_CLOSE';fail(cleanupCode); }
    try { browserBarrier=Promise.resolve(call('awaitClosed'));void browserBarrier.catch(()=>{}); }
    catch { cleanupCode='PRIVACY_PUBLIC_OWNER_CLOSE';fail(cleanupCode);browserBarrier=unknown; }
  };
  const summary = () => {if(capture){try{registrations=secretState.call(capture).values;}catch{fail('PRIVACY_PUBLIC_OWNER_SOURCE');}}
    return Object.freeze({schema:1,scope:'OWN_PUBLIC_BROWSER_ONLY',code,cleanupCode,
    state:closed?'CLOSED_PARTIAL':closing?'CLOSING':'OPENING_OR_RUNNING',sequenceObserved:withInvalid
      ?runnerState==='PUBLIC_INVALID_VERIFICATION_SEQUENCE_OBSERVED'&&originalsVerified&&code==='OK'&&closed&&browserJoined&&filesJoined&&captureSourceComplete&&artifactsObserved&&artifactSafe
      :runnerState==='PUBLIC_SEQUENCE_OBSERVED',
    filesCreating,browserCreating,browserObserved:!!browser,browserJoined,filesJoined,closed,artifactsObserved,artifactSafe,
    captureSourceComplete,registrations,counts,c3:'INCOMPLETE',passed:false,controlPassed:false});};
  const startClose = () => {
    closing=true;try{bridge?.stop();claim?.stop();}catch{cleanupCode='PRIVACY_PUBLIC_OWNER_CLOSE';fail(cleanupCode);}
    requestBrowserClose();
    return fullClose??=(async()=>{
      await ready.catch(()=>{});requestBrowserClose();
      if(filesCreating&&!files || browserCreating&&!browser || browser&&!browserMethods)await unknown;
      if(browser){
        try { await browserBarrier;browserJoined=true; }
        catch { cleanupCode='PRIVACY_PUBLIC_OWNER_CLOSE';fail(cleanupCode);await unknown; }
        // Full lifetime and source completion are distinct. No artifact classification before BOTH observations.
        const state=sourceState.call(capture);captureSourceComplete=state.sourceComplete===true;
        if(!captureSourceComplete)fail('PRIVACY_PUBLIC_OWNER_SOURCE');
        if(captureSourceComplete){
          try { const observation=await call('checkArtifacts');artifactsObserved=observation.observed===true;
            artifactSafe=artifactsObserved&&observation.artifactSafe===true;
            if(!artifactSafe)fail('PRIVACY_PUBLIC_OWNER_ARTIFACTS');
          }catch{cleanupCode='PRIVACY_PUBLIC_OWNER_ARTIFACTS';fail(cleanupCode);}
          // Bounded artifact observation is NOT the lifetime of its cached enumeration/Dir handles.
          // Rejoin the SAME files capability, never an uncached walker or a second prefix.
          if(call('summary').code==='OK')await files.enumerate();
        }
        // No summary boolean can replace awaitClosed; genuine owner also reports its restoration state.
        const stateAfter=call('summary');
        if(stateAfter.code!=='OK')fail('PRIVACY_PUBLIC_OWNER_CLOSE');
        if(stateAfter.closeSettled!==true || stateAfter.environmentRestored!==true) { fail('PRIVACY_PUBLIC_OWNER_CLOSE');await unknown; }
      }
      if(files){const state=files.summary();
        if(state.openDirs!==0 || state.uncertainDirs!==0){fail('PRIVACY_PUBLIC_OWNER_CLOSE');await unknown;}
        filesJoined=true;if(state.code!=='OK')fail('PRIVACY_PUBLIC_OWNER_FILES');}
      if(capture)registrations=secretState.call(capture).values;
      closed=true;return summary();
    })().catch(async()=>{cleanupCode='PRIVACY_PUBLIC_OWNER_CLOSE';fail(cleanupCode);await unknown;});
  };
  const ready=Promise.resolve().then(async()=>{
    try {
      cfg=fields(options,['application','channel','binding','originals','actorDir','browserConfig','stopGate',...(prepared?['session']:[])]);
      if(cfg.originals&&!types.isProxy(cfg.originals))publicOriginalCheck=Object.getOwnPropertyDescriptor(cfg.originals,'checkPublicRegistry')?.value;
      const bindingReference=cfg.binding;
      cfg.binding=Object.freeze(fields(cfg.binding,['run','resource','operation','session','nonce']));
      if(typeof cfg.stopGate!=='function')throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');gate();
      // Same-run genuine app + SAME originals. A copied manifest or a caller URL is never proof.
      app=dep.applicationReference(cfg.application,cfg.binding.run,cfg.originals);gate();
      // Pure namespace admission BEFORE probes/channel/files effects. Authority is the private app proof,
      // not binding metadata alone. Physical owned/realpath/reparse/alias guards remain in prepareFiles.
      if(typeof cfg.actorDir!=='string' || !path.isAbsolute(cfg.actorDir) || cfg.actorDir!==path.resolve(cfg.actorDir)
        || path.dirname(cfg.actorDir)!==app.actorParent()
        || !/^actor-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(path.basename(cfg.actorDir)))throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');
      gate();
      await step(()=>app.ready);await step(()=>app.probe());
      if(await step(()=>app.check())!==true)throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');
      const origins=app.origins();gate();
      await step(()=>cfg.channel.ready);
      const wire=cfg.channel.wire();gate();
      if(prepared){claim=(withInvalid?claimPrivacyPublicAuthMailSessionWithInvalid:claimPrivacyPublicAuthMailSession)({session:cfg.session,wire,binding:bindingReference,origin:origins.origin,active});
        gate();if(claim.apiOrigin()!==origins.apiOrigin)throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');}
      const browserConfig=fields(cfg.browserConfig,['executable','executableSha256','env']);
      gate();filesCreating=true;
      files=await dep.prepareFiles(cfg.actorDir,active); // FIRST return retains even a late STOP prefix.
      if(!files || typeof files.summary!=='function' || typeof files.enumerate!=='function')throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');
      filesCreating=false;gate();
      const outputCapture=cfg.originals.browserCapture();gate();
      browserCreating=true;
      browser=dep.openBrowser({...browserConfig,files,outputCapture,
        origin:origins.origin,stopGate:active}); // FIRST return instruction retains original owner, BEFORE ready/checks.
      // Native factory is synchronous: do NOT await it and let its deferred ready run before retention.
      // Only explicit private fake factories may deliver an owner late; keep their creating slot meanwhile.
      if(types.isPromise(browser)){const pending=browser;browser=undefined;browser=await pending;}
      retainMethods();browserCreating=false;capture=call('capture');
      if(closing){requestBrowserClose();gate();}
      await step(()=>browser.ready);
      gate();bridge=await (prepared?claim.attachCapture(capture):createPrivacyPublicAuthMailBroker({wire,binding:cfg.binding,origin:origins.origin,capture,active}));
      gate();if(bridge.apiOrigin()!==origins.apiOrigin)throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');gate();
      const observed=await step(()=>(withInvalid?runPrivacyBrowserPublicAuthMailWithInvalid:runPrivacyBrowserPublicAuthMail)({page:call('page'),...origins,account:bridge.account,
        remember:bridge.remember,broker:bridge.broker,active}));
      runnerState=observed.state;counts=observed.counts;
      if(withInvalid&&runnerState!=='PUBLIC_INVALID_VERIFICATION_SEQUENCE_OBSERVED')throw error('PRIVACY_PUBLIC_OWNER_ADMISSION');
      await step(()=>call('drain')); // Drain the SAME owner's capture, not a second fresh registry.
      registrations=secretState.call(capture).values;
    }catch(caught){
      let projected='PRIVACY_PUBLIC_OWNER_FAILED';
      if(types.isNativeError(caught)&&!types.isProxy(caught)){
        const d=Object.getOwnPropertyDescriptor(caught,'message');if(d&&fixed.has(d.value))projected=d.value;
      }
      fail(projected);throw error(code);
    }finally{void startClose().catch(()=>{cleanupCode='PRIVACY_PUBLIC_OWNER_CLOSE';fail(cleanupCode);});}
  });
  void ready.catch(()=>{});
  const close=()=>{
    const full=startClose();
    return closeView??=(async()=>{let timer;
      try{await Promise.race([full,new Promise(resolve=>{timer=setTimeout(()=>{fail('PRIVACY_PUBLIC_OWNER_CLOSE_TIMEOUT');resolve();},15000);})]);}
      finally{clearTimeout(timer);}return summary();})();
  };
  const checkPublicOriginals=()=>{
    originalsVerified=false; // A prior success is never an early-return clean cache; this call must verify the current originals again.
    try{
      if(code!=='OK'||!closed||!browserJoined||!filesJoined||!captureSourceComplete||!artifactsObserved||!artifactSafe
        ||withInvalid&&runnerState!=='PUBLIC_INVALID_VERIFICATION_SEQUENCE_OBSERVED'
        ||!capture||types.isProxy(capture)||Object.getPrototypeOf(capture)!==PrivacyBrowserCapture.prototype
        ||typeof inspectPublic!=='function'||Object.getOwnPropertyDescriptor(PrivacyBrowserCapture.prototype,'inspectPublicCapture')?.value!==inspectPublic
        ||Object.hasOwn(capture,'inspectPublicCapture')||typeof publicOriginalCheck!=='function')throw error('PRIVACY_PUBLIC_OWNER_SOURCE');
      const observed=Reflect.apply(inspectPublic,capture,[]);
      if(observed.scope!=='PUBLIC_THREE_KINDS_ONLY'||observed.state!=='NOMATCH'||observed.sourceComplete!==true
        ||observed.complete!==false||observed.c3!=='INCOMPLETE'
        ||Reflect.apply(publicOriginalCheck,cfg.originals,[capture])!==true)throw error('PRIVACY_PUBLIC_OWNER_SOURCE');
      originalsVerified=true;return true;
    }catch{fail('PRIVACY_PUBLIC_OWNER_SOURCE');return false;}
  };
  const capability={};Object.defineProperties(capability,{ready:{value:ready},close:{value:close},
    awaitClosed:{value:startClose},summary:{value:summary},checkPublicOriginals:{value:checkPublicOriginals}});return Object.freeze(capability);
}
