import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { __runPrivacyBrowserPublicEntry } from './qa-privacy-browser-public-entry.mjs';
import { createPrivacyBrowserOriginals, installPrivacyBrowserNativeGuard } from './qa-privacy-browser-child.mjs';
import { privacyPublicEnd } from './qa-business-browser-child.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';

// Explicit process/control/receipt/setup fakes. No FD, Chrome, JVM, SDK, HTTP, SQL or SMTP.
const id=n=>`${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const run='20261028120000000-'+id(1),nonce='n'.repeat(43),hash='a'.repeat(64);
const publicValues=Object.freeze({email:'entry@example.invalid',password:'Entry-secret-password!',verification:'v'.repeat(43)});
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
  const events=[],lines=[],runtime=new EventEmitter();let config,setupOptions,originals,clock=100,epoch=1000000,stop=false;
  const summary={schema:1,scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',
    result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
    sequenceObserved:true,publicSequenceObserved:true,standbyProbes:1,indexProbeObserved:true,
    counts:{browser:4,options:2,responses:6,assertions:3,auxiliary:null},helperJavaHttp:null,
    appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,
    channelEof:true,channelFinished:true};
  Object.assign(runtime,{argv:['node','fixed-entry.mjs'],versions:{node:'24.14.1'},pid:100,connected:true,
    env:{CRM_QA_RUN_ID:run,CRM_QA_BUSINESS_OPERATION:id(2),CRM_QA_CONTROL_RESOURCE:id(3),CRM_QA_CONTROL_HASH:hash,
      PATH:'fake-path',NODE_OPTIONS:'not-propagated',DEBUG:'not-propagated'},
    disconnect(){events.push('disconnect');this.connected=false;this.emit('disconnect');}});
  for(const channel of ['stdout','stderr'])runtime[channel]={write(text,callback){lines.push({channel,text});events.push(text.startsWith('CRM_QA_CONTROL ')?text.includes('phase=BOUND')?'BOUND':'CLOSED':'END');callback?.();return true;}};
  const stdout=runtime.stdout.write,stderr=runtime.stderr.write;
  config={schema:1,run,operation:id(2),nodeResource:id(3),jvmResource:id(4),caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',
    deadlineEpoch:epoch+600000,receiptSha256:hash,actorId:id(5)};
  const receiver={controlHash:hash,bootstrapAllowed:async()=>!stop,stopped:async()=>stop,close:async()=>{events.push('FDclose');}};
  const wire={healthy:()=>true,send:async()=>{},next:async()=>{events.push('config');runtime.emit('message',config);return config;}};
  const capture=new PrivacyBrowserCapture(),context=new EventEmitter();context.pages=()=>[];context.close=async()=>context.emit('close');
  const attachment=capture.attach(context);for(const [kind,value]of Object.entries(publicValues))capture.registerSecret(kind,value);
  const setup={done:Promise.resolve(),close:async()=>{events.push('setupClose');},awaitClosed:async()=>{await attachment.close();events.push('physicalSettlement');},
    summary:()=>summary,nonceRef:()=>nonce,checkPublicOriginals:()=>{events.push('checkOriginals');
      return capture.inspectPublicCapture().state==='NOMATCH'&&originals.checkPublicRegistry(capture);}};
  let stopCallback,timerCallback;
  const dep={originals:()=>{events.push('originals');originals=createPrivacyBrowserOriginals();return originals;},
    messages:()=>wire,validate:async()=>{events.push('validate');assert.ok(runtime.stdout.write!==stdout&&runtime.stderr.write!==stderr,'CAPTURE_NOT_INSTALLED');},
    receiver:async()=>{events.push('bind');return receiver;},
    watch:(_receiver,onStop)=>{events.push('watch');stopCallback=onStop;return {close:async()=>{events.push('watchJoined');},summary:()=>({readFailed:false})};},
    browser:async()=>{events.push('receipt');return {executable:path.resolve('fake-pinned-browser.exe'),executableSha256:hash};},
    createSetup:options=>{events.push('setup');setupOptions=options;runtime.emit('message',{});return setup;},
    epoch:()=>epoch,now:()=>clock,schedule:callback=>{events.push('timer');timerCallback=callback;return 7;},cancel:()=>events.push('timerCancelled')};
  return {runtime,dep,events,lines,receiver,wire,setup,summary,stdout,stderr,capture,context,
    get config(){return config;},set config(value){config=value;},get options(){return setupOptions;},get originals(){return originals;},
    clock:value=>{clock=value;},epoch:value=>{epoch=value;},stop:()=>{stop=true;stopCallback?.();},expire:()=>timerCallback?.()};
}
const terminal=f=>{const line=f.lines.find(value=>value.text.startsWith('CRM_QA_PRIVACY_PUBLIC_END '));
  return line?privacyPublicEnd(JSON.parse(line.text.slice('CRM_QA_PRIVACY_PUBLIC_END '.length))):null;};
const start=f=>__runPrivacyBrowserPublicEntry(f.runtime,f.dep);

test('PUBLIC entry import is inert and its native entry is source-fixed without CLI selectors',async()=>{
  const stdout=process.stdout.write,stderr=process.stderr.write;
  await import('./qa-privacy-browser-public-entry.mjs');assert.ok(process.stdout.write===stdout&&process.stderr.write===stderr);
  const source=await readFile(new URL('./qa-privacy-browser-public-entry.mjs',import.meta.url),'utf8');
  assert.ok(source.includes("runtime.argv.length===2")&&source.includes("runtime.versions.node==='24.14.1'")
    &&source.includes('readPrivacyBrowserControlReceipt(receiptSha256)')&&source.includes('browserReceipt(frontend,cache,binding.receipt)')
    &&source.includes('retainPrivacyBrowserLifetime(run(process,native))'),'FIXED_ENTRY_OR_PIN_GUARD_MISSING');
});
test('PUBLIC entry binds control and receipt before setup and passes exact original references',async()=>{
  const f=fixture(),outcome=await start(f),keys=['runId','operation','nodeResource','jvmResource','receiver','wire','originals','browserConfig','actorId','deadlineEpoch','admitEntry'];
  assert.ok(Object.keys(f.options).sort().join()===keys.sort().join(),'SETUP_SCHEMA_CHANGED');
  assert.ok(f.options.receiver===f.receiver&&f.options.wire===f.wire&&f.options.originals===f.originals,'ORIGINAL_REFERENCE_REPLACED');
  assert.ok(f.options.actorId===f.config.actorId&&f.options.deadlineEpoch===f.config.deadlineEpoch,'PARENT_BINDING_CHANGED');
  assert.ok(typeof f.options.admitEntry==='function'&&f.options.admitEntry()===true,'PRIVATE_MONOTONIC_ADMISSION_MISSING');
  assert.ok(Object.keys(f.options.browserConfig).sort().join()==='env,executable,executableSha256'
    &&Object.keys(f.options.browserConfig.env).join()==='PATH','UNTRUSTED_BROWSER_CONFIGURATION');
  assert.ok(f.events.indexOf('bind')<f.events.indexOf('BOUND')&&f.events.indexOf('BOUND')<f.events.indexOf('receipt')
    &&f.events.indexOf('receipt')<f.events.indexOf('setup'),'EFFECT_BEFORE_BINDING');
  assert.ok(outcome?.result==='INCOMPLETE_PRIVACY','NOMINAL_RESULT_CHANGED');
});
test('PUBLIC settlement then watcher IPC FD CLOSED and original check precede END; partial observation is not C3',async()=>{
  const f=fixture();await start(f);const result=terminal(f);
  const ordered=['physicalSettlement','watchJoined','disconnect','FDclose','CLOSED','checkOriginals','END'].map(value=>f.events.indexOf(value));
  assert.ok(ordered.every((value,index)=>value>=0&&(!index||value>ordered[index-1])),'CLOSE_ORDER_INVALID');
  assert.ok(result.code==='OK'&&result.sequenceObserved&&result.publicSequenceObserved&&result.originalsVerified&&result.fdClosed
    &&result.c3==='INCOMPLETE'&&!result.passed&&!result.controlPassed&&!result.privacyVerified,'PARTIAL_PROMOTED_TO_PRIVACY');
  assert.ok(f.runtime.stdout.write===f.stdout&&f.runtime.stderr.write===f.stderr&&f.runtime.exitCode===0,'RESTORATION_OR_EXIT_INVALID');
});
test('PUBLIC admission rejects extra accessors proxies foreign stages identities and deadline renewal before receipt/effects',async()=>{
  const changes=[{extra:true},{stage:'BUILD_REGISTER_INPUTS'},{stage:'BOOTSTRAP_ONLY'},{nodeResource:id(4)},{jvmResource:id(3)},
    {actorId:'invalid'},{receiptSha256:'invalid'},{deadlineEpoch:1600001},{deadlineEpoch:1000000},{deadlineEpoch:1000001.5},{deadlineEpoch:'1600000'}];
  for(const change of changes){const f=fixture();f.config={...f.config,...change};await start(f);
    assert.ok(!f.events.includes('receipt')&&!f.events.includes('setup')&&terminal(f).code==='PRIVACY_PUBLIC_ENTRY_ADMISSION','INVALID_CONFIG_ADMITTED');}
  let touched=0;const trap=()=>{touched++;throw new Error('PRIVATE_TEST_ERROR');};
  for(const make of [value=>Object.defineProperty(value,'deadlineEpoch',{get:trap})]){
    const f=fixture();f.config=make(f.config);await start(f);assert.ok(!f.events.includes('receipt')&&!f.events.includes('setup'),'ACCESSOR_ADMITTED');}
  const f=fixture();assert.throws(()=>__runPrivacyBrowserPublicEntry(f.runtime,new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap})),
    {message:'PRIVACY_PUBLIC_ENTRY_REJECTED'});
  assert.ok(touched===0,'GETTER_OR_PROXY_EXECUTED');
});
test('PUBLIC postawait STOP and expiry cannot admit setup or renew the parent deadline',async()=>{
  for(const mode of ['STOP','MONOTONIC','TIMER']){const f=fixture();f.dep.browser=async()=>{
      f.events.push('receipt');if(mode==='STOP')f.stop();if(mode==='MONOTONIC')f.clock(600101);
      if(mode==='TIMER'){f.epoch(1);f.expire();}
      return {executable:path.resolve('fake-browser.exe'),executableSha256:hash};};
    await start(f);assert.ok(!f.events.includes('setup')&&terminal(f).result==='INCOMPLETE'&&f.runtime.exitCode===1,'LATE_ADMISSION');
    assert.ok(!JSON.stringify(f.lines).includes('PRIVATE_RECEIPT_ERROR'),'RAW_ERROR_FORWARDED');}
});
test('PUBLIC pending physical settlement retains wrapper watcher FD and no END until the same barrier settles',async()=>{
  const f=fixture(),barrier=deferred(),close=f.setup.awaitClosed;f.setup.awaitClosed=async()=>{f.events.push('joining');await barrier.promise;await close();};
  const work=start(f);await tick();assert.ok(f.events.includes('joining')&&!f.events.includes('watchJoined')&&!f.events.includes('FDclose')&&!terminal(f)
    &&f.runtime.stdout.write!==f.stdout,'UNKNOWN_RELEASED_EARLY');
  barrier.resolve();await work;assert.ok(terminal(f).fdClosed,'LATE_PHYSICAL_CLOSE_NOT_JOINED');
});
test('PUBLIC rejected close or unreturned creator retains captures control and lifetime without fabricated END',async()=>{
  for(const mode of ['CREATOR','SETTLEMENT','RECEIVER','RECEIPT','FD']){const f=fixture();
    if(mode==='CREATOR')f.dep.createSetup=()=>{throw new Error('PRIVATE_CREATOR_ERROR');};
    if(mode==='SETTLEMENT')f.setup.awaitClosed=async()=>{throw new Error('PRIVATE_BARRIER_ERROR');};
    if(mode==='RECEIVER')f.dep.receiver=async()=>{throw new Error('PRIVATE_RECEIVER_ERROR');};
    if(mode==='RECEIPT')f.dep.browser=async()=>{throw new Error('PRIVATE_RECEIPT_ERROR');};
    if(mode==='FD')f.receiver.close=async()=>{throw new Error('PRIVATE_FD_ERROR');};
    let settled=false;void start(f).then(()=>{settled=true;});await tick();
    assert.ok(!settled&&!terminal(f)&&!f.events.includes('CLOSED')&&f.runtime.stdout.write!==f.stdout,'UNKNOWN_MANUFACTURED_CLOSED');
    if(mode!=='FD')assert.ok(!f.events.includes('FDclose'),'FD_CLOSED_WITH_UNKNOWN_PREFIX');
    assert.ok(!JSON.stringify(f.lines).includes('PRIVATE_'),'RAW_CLOSE_ERROR_FORWARDED');}
});
test('PUBLIC known setup source failures remain sticky after all late successful closure flags',async()=>{
  for(const mode of ['SETUP','SOURCE','IPC','WATCH']){const f=fixture();
    if(mode==='SETUP'){f.summary.code='PRIVACY_PUBLIC_SETUP_FAILED';f.summary.result='INCOMPLETE';f.summary.publicSequenceObserved=false;}
    if(mode==='SOURCE')f.dep.createSetup=options=>{f.runtime.emit('message',{});f.runtime.stdout.write(nonce.slice(0,20));f.runtime.stdout.write(nonce.slice(20));return f.setup;};
    if(mode==='IPC')f.dep.createSetup=()=>{f.runtime.emit('message',{});f.runtime.emit('message',{});return f.setup;};
    if(mode==='WATCH')f.dep.watch=()=>({close:async()=>{},summary:()=>({readFailed:true})});
    await start(f);const result=terminal(f);assert.ok(result.result==='INCOMPLETE'&&result.code!=='OK'&&!result.publicSequenceObserved
      &&!result.originalsVerified&&f.runtime.exitCode===1,'KNOWN_FAILURE_BECAME_NOMINAL');
    assert.ok(!JSON.stringify(f.lines).includes(nonce),'ORIGINAL_NONCE_PERSISTED');}
});
test('PUBLIC raw wrapper values and raw validation errors never reach the protocol or stderr',async()=>{
  const f=fixture();f.dep.validate=async()=>{f.runtime.stderr.write('PRIVATE_RAW_DIAGNOSTIC');throw new Error('PRIVATE_RAW_FAILURE');};
  await start(f);assert.ok(f.lines.every(value=>value.channel==='stdout')&&!JSON.stringify(f.lines).includes('PRIVATE_RAW_')
    &&terminal(f).result==='INCOMPLETE','RAW_DATA_PERSISTED');
});
test('PUBLIC receipt and live control rejection precede setup and FD close failure cannot emit CLOSED or END',async()=>{
  for(const mode of ['CONTROL','PIN']){const f=fixture();
    if(mode==='CONTROL')f.receiver.bootstrapAllowed=async()=>false;
    else f.dep.browser=async()=>({executable:'relative.exe',executableSha256:hash});
    await start(f);assert.ok(!f.events.includes('setup')&&terminal(f).result==='INCOMPLETE','CONTROL_OR_PIN_BYPASSED');}
});

test('PUBLIC entry refuses genuine registered wrapper or browser sink leakage despite nominal closed setup',async()=>{
  for(const target of ['wrapper','capture','missingKind']){const f=fixture(),create=f.dep.createSetup;
    f.dep.createSetup=options=>{const setup=create(options);
      if(target==='wrapper')f.runtime.stdout.write(publicValues.email);
      else if(target==='capture')f.context.emit('requestfailed',{failure:()=>({errorText:publicValues.password}),url:()=>'/ordinary'});
      else f.capture.registerSecret('body','unexpected-public-kind');
      return setup;};
    await start(f);const result=terminal(f);
    assert.ok(result.code==='PRIVACY_PUBLIC_ENTRY_SOURCE'&&result.result==='INCOMPLETE'&&!result.originalsVerified&&!result.publicSequenceObserved
      &&f.runtime.exitCode===1&&!f.capture.secretSummary().sealed,'PARTIAL_ORIGINAL_LEAK_ACCEPTED');
    assert.ok(Object.values(publicValues).every(value=>!JSON.stringify(f.lines).includes(value)),'PUBLIC_VALUES_FORWARDED');}
});

async function frozenPublicCapture(){const capture=new PrivacyBrowserCapture(),context=new EventEmitter();
  context.pages=()=>[];context.close=async()=>context.emit('close');const attachment=capture.attach(context);
  for(const [kind,value]of Object.entries(publicValues))capture.registerSecret(kind,value);
  await attachment.close();return capture;}
async function originalProducers(){
  // FAKE Worker/native ChildProcess and streams; genuine collector/native guard readers, no OS spawn.
  const originals=createPrivacyBrowserOriginals(),worker=new EventEmitter();worker.stdout=new EventEmitter();worker.stderr=new EventEmitter();
  const builder=originals.startBuilder(()=>worker);await builder.ready;
  const finishBuilder=async()=>{worker.emit('exit',0);worker.stdout.emit('end');worker.stderr.emit('end');await builder.settlement;};
  let browser,guard;
  const startBrowser=()=>{class FakeChild extends EventEmitter{stdout=new EventEmitter();stderr=new EventEmitter();kill(){throw new Error('NO_FAKE_KILL');}}
    browser=new FakeChild();const childProcess={ChildProcess:FakeChild,spawn:()=>browser};
    for(const key of ['exec','execFile','fork','spawnSync','execSync','execFileSync'])childProcess[key]=()=>{};
    guard=installPrivacyBrowserNativeGuard({childProcess,workerThreads:{Worker:class{}},runtimeProcess:{kill(){}},capture:originals.browserCapture(),executable:'fake-pinned',syncExports:()=>{}});
    childProcess.spawn('fake-pinned',[],{shell:false,stdio:['ignore','pipe','pipe']});};
  const write=(producer,channel,value)=>{if(producer==='wrapper')originals.writeWrapper(channel,value);
    else (producer==='builder'?worker:browser)[channel].emit('data',Buffer.from(value));};
  const finish=async()=>{browser.stdout.emit('end');browser.stderr.emit('end');browser.emit('exit',0,null);browser.emit('close',0,null);
    await guard.awaitSettlement();assert.ok(guard.restore().restored,'FAKE_BROWSER_PHYSICAL_CLEANUP');
    originals.endWrapper('stdout');originals.endWrapper('stderr');};
  return {originals,builder,worker,finishBuilder,startBrowser,write,finish};
}
test('PUBLIC collector detects retrospective split values on EACH of six genuine original streams and keeps failures sticky',async()=>{
  for(const producer of ['wrapper','builder','browser'])for(const channel of ['stdout','stderr']){const f=await originalProducers();
    if(producer!=='browser'){f.write(producer,channel,publicValues.verification.slice(0,17));f.write(producer,channel,publicValues.verification.slice(17));}
    await f.finishBuilder();f.startBrowser();
    if(producer==='browser'){f.write(producer,channel,publicValues.email.slice(0,7));f.write(producer,channel,publicValues.email.slice(7));}
    await f.finish();const capture=await frozenPublicCapture(); // Registration AFTER the original bytes, not a pre-redacted fake capture.
    assert.ok(!f.originals.checkPublicRegistry(capture)&&!f.originals.healthy()&&!f.originals.checkPublicRegistry(capture)
      &&!capture.secretSummary().sealed,'PUBLIC_SIX_STREAM_RETROSPECTIVE_LEAK_MISSED');}
});
test('PUBLIC collector NOMATCH uses same private registry and six complete sources without changing full six-kind matcher',async()=>{
  const f=await originalProducers();f.write('builder','stdout','ordinary-builder');await f.finishBuilder();f.startBrowser();
  f.write('browser','stderr','ordinary-browser');f.write('wrapper','stdout','ordinary-wrapper');await f.finish();
  const capture=await frozenPublicCapture();assert.ok(f.originals.checkPublicRegistry(capture)&&f.originals.checkPublicRegistry(capture)
    &&capture.matchOriginal('ordinary')==='INCOMPLETE'&&!capture.secretSummary().sealed&&!capture.secretSummary().complete,'PUBLIC_NOMATCH_RELAXED_FULL_MATCHER');
  assert.ok(!f.originals.checkPublicRegistry(await frozenPublicCapture())&&!f.originals.healthy(),'PUBLIC_REGISTRY_REFERENCE_REPLACED');
});
test('PUBLIC collector denies clones overrides missing source EOF and shared-quota overflow',async()=>{
  const capture=await frozenPublicCapture();
  for(const registry of [{...capture},Object.create(PrivacyBrowserCapture.prototype),new Proxy(capture,{})]){
    const originals=createPrivacyBrowserOriginals();originals.endWrapper('stdout');originals.endWrapper('stderr');
    assert.ok(!originals.checkPublicRegistry(registry),'PUBLIC_CLONED_REGISTRY_ACCEPTED');}
  const unbound=createPrivacyBrowserOriginals();assert.ok(!unbound.checkPublicRegistry(capture),'PUBLIC_MISSING_WRAPPER_EOF_ACCEPTED');
  const pending=await originalProducers();assert.ok(!pending.originals.checkPublicRegistry(capture),'PUBLIC_PENDING_BUILDER_ACCEPTED');
  await pending.finishBuilder();
  for(const channel of ['stdout','stderr'])assert.throws(()=>pending.originals.endWrapper(channel),
    {message:'PRIVACY_BROWSER_ORIGINALS_INCOMPLETE'},'PUBLIC_PENDING_INVALIDATED_EOF_MUST_REJECT');
  assert.ok(!pending.builder.summary().pending&&pending.builder.summary().stdoutEof&&pending.builder.summary().stderrEof
    &&!pending.builder.summary().sourceComplete&&!pending.originals.summary().wrapperStdoutEof&&!pending.originals.summary().wrapperStderrEof,
    'PUBLIC_PHYSICAL_BUILDER_EOF_IS_NOT_VERIFIED_CAPTURE');
  assert.ok(!pending.originals.checkPublicRegistry(capture),'PUBLIC_PENDING_SOURCE_RECOVERED_AS_CLEAN');
  const override=await frozenPublicCapture();Object.defineProperty(override,'matchPublicOriginal',{value:()=> 'NOMATCH'});
  const originals=createPrivacyBrowserOriginals();originals.endWrapper('stdout');originals.endWrapper('stderr');assert.ok(!originals.checkPublicRegistry(override),'PUBLIC_OVERRIDE_ACCEPTED');
  const overflow=createPrivacyBrowserOriginals();overflow.writeWrapper('stdout',Buffer.alloc(8*1024*1024,0x78));
  assert.ok(overflow.healthy()&&overflow.summary().bytes===8*1024*1024,'PUBLIC_EXACT_SHARED_QUOTA_MUST_BE_ADMITTED');
  assert.throws(()=>overflow.writeWrapper('stderr','x'),{message:'PRIVACY_BROWSER_ORIGINALS_INCOMPLETE'});
  for(const channel of ['stdout','stderr'])assert.throws(()=>overflow.endWrapper(channel),
    {message:'PRIVACY_BROWSER_ORIGINALS_INCOMPLETE'},'PUBLIC_OVERFLOW_INVALIDATED_EOF_MUST_REJECT');
  assert.ok(!overflow.checkPublicRegistry(capture)&&!overflow.healthy()&&overflow.summary().bytes===8*1024*1024
    &&!overflow.summary().wrapperStdoutEof&&!overflow.summary().wrapperStderrEof,'PUBLIC_SHARED_QUOTA_RENEWED');
});

test('PUBLIC entry rejects deadline objects without valueOf coercion before receipt or setup',async()=>{
  const f=fixture();let coerced=0;f.config.deadlineEpoch={valueOf(){coerced++;return 1600000;}};
  await start(f);assert.ok(coerced===0&&!f.events.includes('receipt')&&!f.events.includes('setup')
    &&terminal(f).code==='PRIVACY_PUBLIC_ENTRY_ADMISSION','DEADLINE_OBJECT_COERCED');
});
test('PUBLIC entry revalidates late done and every physical finalizer without a dispatched timer',async()=>{
  for(const at of ['done','awaitClosed','watcher','disconnect','FDclose']){const f=fixture();
    if(at==='done'){const create=f.dep.createSetup;f.dep.createSetup=options=>{const cap=create(options);cap.done=Promise.resolve().then(()=>f.clock(600100));return cap;};}
    if(at==='awaitClosed'){const close=f.setup.awaitClosed;f.setup.awaitClosed=async()=>{await close();f.clock(600100);};}
    if(at==='watcher')f.dep.watch=()=>({close:async()=>f.clock(600100),summary:()=>({readFailed:false})});
    if(at==='disconnect'){const disconnect=f.runtime.disconnect;f.runtime.disconnect=function(){f.clock(600100);disconnect.call(this);};}
    if(at==='FDclose'){const close=f.receiver.close;f.receiver.close=async()=>{await close();f.clock(600100);};}
    await start(f);const result=terminal(f);
    assert.ok(result.code==='PRIVACY_PUBLIC_SETUP_STOPPED'&&result.result==='INCOMPLETE'&&!result.publicSequenceObserved&&!result.originalsVerified
      &&result.closed&&result.fdClosed&&f.runtime.exitCode===1,'LATE_FINALIZER_ACCEPTED_WITHOUT_TIMER');
    assert.ok(f.events.indexOf('timerCancelled')>f.events.indexOf('END'),'SUPERVISION_CANCELLED_BEFORE_CLASSIFICATION');}
});
test('PUBLIC entry checker crossing deadline denies nominal END and a post-END crossing only fails exit without rewriting',async()=>{
  const f=fixture(),check=f.setup.checkPublicOriginals;f.setup.checkPublicOriginals=()=>{const verified=check();f.clock(600100);return verified;};
  await start(f);assert.ok(terminal(f).code==='PRIVACY_PUBLIC_SETUP_STOPPED'&&!terminal(f).publicSequenceObserved&&!terminal(f).originalsVerified
    &&f.runtime.exitCode===1,'SYNCHRONOUS_CHECKER_CROSSED_DEADLINE');
  const late=fixture(),write=late.runtime.stdout.write;
  late.runtime.stdout.write=function(text,callback){if(text.startsWith('CRM_QA_PRIVACY_PUBLIC_END '))late.clock(600100);return write.call(this,text,callback);};
  await start(late);assert.ok(terminal(late).code==='OK'&&late.runtime.exitCode===1
    &&late.lines.filter(line=>line.text.startsWith('CRM_QA_PRIVACY_PUBLIC_END ')).length===1,'POST_END_FAILURE_REWROTE_OR_REEMITTED_HISTORY');
});
test('PUBLIC entry expiry keeps a pending physical barrier and closes only after its genuine late settlement',async()=>{
  const f=fixture(),barrier=deferred(),close=f.setup.awaitClosed;f.setup.awaitClosed=async()=>{await barrier.promise;await close();};
  const work=start(f);await tick();f.clock(600100);assert.ok(f.options.admitEntry()===false&&f.options.admitEntry()===false,'ENTRY_EXPIRY_NOT_STICKY');
  f.clock(101);assert.ok(f.options.admitEntry()===false&&!f.events.includes('FDclose')&&!terminal(f),'EXPIRY_RELEASED_UNKNOWN_OR_RECOVERED');
  barrier.resolve();await work;assert.ok(terminal(f).fdClosed&&terminal(f).code==='PRIVACY_PUBLIC_SETUP_STOPPED'&&f.runtime.exitCode===1,'LATE_BARRIER_PROMOTED_TO_NOMINAL');
});
