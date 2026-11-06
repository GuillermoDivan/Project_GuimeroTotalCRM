import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { root,OriginalOutputCapture } from './qa-runtime.mjs';
import { TextDecoder as NativeTextDecoder } from 'node:util';
import { DirectResources } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { __runPrivacyBrowserUserSession,__privacySessionChildSource } from './qa-business-runtime.mjs';
import { startPrivacyBrowserSessionChild,__startPrivacyBrowserSessionChild } from './qa-privacy-browser-session-child.mjs';
import { privacySessionSource } from './qa-privacy-session-contract.mjs';
const check=(v,label='SESSION_CHILD_CONTRACT')=>assert.ok(v,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
const operation='22222222-2222-4222-8222-222222222222',session='33333333-3333-4333-8333-333333333333',actor='44444444-4444-4444-8444-444444444444',hash='a'.repeat(64);
const digest=v=>createHash('sha256').update(v).digest('hex');
function deferred(){let resolve,reject;const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});return {promise,resolve,reject};}
const end=delta=>({schema:1,scope:'OWNED_USER_SESSION_PARTIAL',caseId:'SESSION',stage:'USER_SESSION',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
  sequenceObserved:true,sessionSequenceObserved:true,captureComplete:true,originalsVerified:true,fdClosed:true,standbyProbes:1,indexProbeObserved:true,counts:{browser:6,options:2,responses:8,functional:6,assertions:4,auxiliary:null},helperJavaHttp:null,
  appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true,...delta});
const fakeChild=pid=>{const c=new EventEmitter();Object.assign(c,{pid,stdout:new EventEmitter(),stderr:new EventEmitter(),connected:true,disconnect(){c.connected=false;c.emit('disconnect');}});c.once('close',()=>{if(c.connected)c.disconnect();});return c;};
// DR/source validation algorithm is real; all FD/directory/argfile/SDK/JVM/Node actors below are FAKE.
async function fixture(config={}){
  const files=new Map(),readers=[],sent=[],launches=[],prepared=deferred(),release=deferred();let count=0,now=100,epoch=1000000,timer,init,spawned=0,pins=0,io=0,argument,argumentCloses=0,controller,scope;
  const sourceWork=__runPrivacyBrowserUserSession(path.resolve('FAKE_JDK21_SESSION'),{validate:async()=>{},admit:()=>config.allowed!==false,now:()=>now,epoch:()=>epoch,directory:async()=>{},
    controller:cfg=>{controller=new DirectResources({runId:cfg.runId,checkoutRoot:root,paused:()=>false,guard:async()=>{},openFile:async file=>{const ino=BigInt(++count),fd={text:'',closed:false,closeCalls:0,
      stat:async()=>({dev:1n,ino,size:BigInt(Buffer.byteLength(fd.text))}),write:async(bytes,offset,length,position)=>{fd.text=fd.text.slice(0,position)+bytes.subarray(offset,offset+length).toString();return {bytesWritten:length};},
      sync:async()=>{},close:async()=>{fd.closed=true;fd.closeCalls++;}};files.set(file,fd);return fd;}});return controller;},
    classpath:async()=>(await readFile(path.join(root,'backend/target/qa-classpath.txt'),'utf8')).trim().split(path.delimiter),launcher:async executable=>({executable,encoding:'UTF-8'}),
    arguments:async(directory,vector,launcher)=>argument={file:path.join(directory,'FAKE_SESSION.args'),encoding:launcher.encoding,close:async()=>{argumentCloses++;}},
    usePrepared:async value=>{scope=value;prepared.resolve();await release.promise;return 'FAKE_COMPONENT_ONLY';}});
  void sourceWork.catch(()=>{});await prepared.promise;
  const lookupOptions={controller,launchProof:scope.launchProof,jvmCapability:scope.jvmCapability,run:scope.run,operation:scope.operation,deadlineEpoch:scope.deadlineEpoch};
  const binding=scope.lookup(lookupOptions),node=fakeChild(7891),jvm=fakeChild(7892);let jvmLaunch,jvmAck;
  const announcement=(b,pid,phase)=>`CRM_QA_CONTROL run=${scope.run} resource=${b.CRM_QA_CONTROL_RESOURCE} controlHash=${b.CRM_QA_CONTROL_HASH} receiver=${pid} phase=${phase}`;
  node.send=(message,done)=>{sent.push(message);if(!init){init=message;node.stdout.emit('data',Buffer.from(announcement(binding.nodeBinding,config.wrongPid?9999:node.pid,'BOUND')+'\n'));if(config.bootDelay){now+=config.bootDelay;epoch+=config.bootDelay;}
    if(!config.noBootstrap)node.emit('message',{schema:1,run:scope.run,operation:scope.operation,nodeResource:message.nodeResource,jvmResource:message.jvmResource,caseId:'SESSION',stage:'USER_SESSION',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:45123',deadlineEpoch:message.deadlineEpoch,...config.bootstrap});}done();};
  const deps={source:scope.childSource,messages:endpoint=>{if(!config.bootRead){const original=privateMessages(endpoint);return {send:original.send,healthy:original.healthy,next:timeout=>{config.bootTimeout=timeout;const cap=config.legacyBootWait?Math.min(5000,timeout):timeout,work=original.next(cap);return config.bootDelay?work.then(value=>{if(config.bootDelay>cap)throw new Error('PRIVATE_RAW');return value;}):work;}};}const read=config.bootRead;
      return {next:timeout=>{read.calls++;read.timeout=timeout;if(read.throwBeforeReturn)throw new Error('PRIVATE_RAW');read.returned=read.pending.promise;return read.returned;},
        send:()=>{read.sends++;check(read.returned===read.pending.promise);endpoint.stdout.emit('data',Buffer.from(announcement(binding.nodeBinding,node.pid,'BOUND')+'\n'));
          if(read.failSend)throw new Error('PRIVATE_RAW');config.allowed=false;},healthy:()=>true};},
    spawn:(...args)=>{spawned++;launches.push(args);if(config.spawnThrow)throw new Error('PRIVATE_RAW');return node;},owned:async file=>{io++;if(config.ownedWait)await config.ownedWait.promise;return file;},
    pin:async()=>{pins++;if(config.pinWait)await config.pinWait.promise;return {checkout:path.resolve(root),executable:process.execPath,nodeSha256:hash,temp:path.resolve('FAKE_TEMP_OPENCODE'),receiptSha256:hash,browserSha256:config.pinDrift&&pins===2?'b'.repeat(64):hash};},actorUUID:()=>actor,
    receiver:async(file,run,resource,controlHash)=>{io++;const fd=files.get(file);check(run===scope.run&&controlHash===digest(fd.text.split('\n')[0]+'\n'));const reader={closed:false};readers.push(reader);if(config.receiverThrow===readers.length)throw new Error('PRIVATE_RAW');
      reader.ref={controlHash,bootstrapAllowed:async()=>fd.text.split('\n').length===2,stopped:async()=>fd.text.includes('STOP_RESOURCE'),close:async()=>{if(config.readerWait)await config.readerWait.promise;if(config.readerReject)throw new Error('PRIVATE_RAW');reader.closed=true;}};return reader.ref;},
    now:()=>now,epoch:()=>epoch,schedule:fn=>{timer=fn;return 7;},cancel:()=>{if(config.cancelFault)config.allowed=false;}};
  const options={controller,directory:scope.directory,env:{PATH:'FAKE_PATH',NODE_OPTIONS:'not-forwarded',CRM_QA_PROFILE:'PF04',TEMP:'not-forwarded'},run:scope.run,operation:scope.operation,jvmCapability:scope.jvmCapability,deadlineEpoch:scope.deadlineEpoch,launchProof:scope.launchProof};
  const sourceFrame=delta=>privacySessionSource({schema:1,collectorLocation:'OWNER',collectorInvokedInOwner:true,collectorVerifiedInOwner:true,collectorDirectlyAvailableInRoot:false,captureState:'FROZEN',pending:0,sealed:true,evaluation:'CLEAN',captureSafe:true,sourceComplete:true,EMAIL:1,PASSWORD:2,ACCESS:2,REFRESH:2,VERIFICATION:1,BODY:1,registrations:9,captureEvents:1,captureBytes:23,checkerCalls:1,appClosed:true,channelClosed:true,watcherClosed:true,probesClosed:true,peerReaderJoined:true,run:scope.run,operation:scope.operation,nodeResource:binding.nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:binding.jvmBinding.CRM_QA_CONTROL_RESOURCE,receiver:node.pid,caseId:'SESSION',stage:'USER_SESSION',entryFdClosed:true,entryWatcherClosed:true,wrapperEof:true,ipcDisconnected:true,...delta},{run:scope.run,operation:scope.operation,nodeResource:binding.nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:binding.jvmBinding.CRM_QA_CONTROL_RESOURCE,receiver:node.pid});
  const emitSource=value=>node.stdout.emit('data',Buffer.from('CRM_QA_PRIVACY_SESSION_SOURCE '+JSON.stringify(value??sourceFrame())+'\n'));
  const finish=(value=end(),flags={})=>{if(!flags.noAck)node.stdout.emit('data',Buffer.from(announcement(binding.nodeBinding,node.pid,'CLOSED')+'\n'));
    if(!flags.noSource&&!flags.noEnd)emitSource(flags.source??sourceFrame());
    if(!flags.noEnd)node.stdout.emit('data',Buffer.from('CRM_QA_PRIVACY_SESSION_END '+JSON.stringify(value)+'\n'));
    if(!flags.noStdoutEnd)node.stdout.emit('end');if(!flags.noStderrEnd)node.stderr.emit('end');if(!flags.noStdoutClose)node.stdout.emit('close');if(!flags.noStderrClose)node.stderr.emit('close');
    if(!flags.noExit)node.emit('exit',flags.exitCode??0,null);if(!flags.noClose)node.emit('close',flags.exitCode??0,null);};
  const cleanup=async()=>{if(jvmLaunch){jvmAck(announcement(binding.jvmBinding,jvm.pid,'CLOSED'));jvm.emit('exit',0,null);jvm.emit('close',0,null);await jvmLaunch.done;}
    release.resolve();await Promise.race([sourceWork.catch(()=>{}),tick()]);};
  return {controller,options,deps,node,jvm,files,readers,sent,launches,binding,lookupOptions,scope,announcement,finish,sourceFrame,emitSource,cleanup,sourceWork,get argument(){return argument;},get argumentCloses(){return argumentCloses;},get spawned(){return spawned;},get io(){return io;},get init(){return init;},
    start:()=>__startPrivacyBrowserSessionChild(options,deps),peer:()=>({run:scope.run,operation:scope.operation,resource:binding.jvmBinding.CRM_QA_CONTROL_RESOURCE,port:45124,session}),
    async bindJvm(){jvmLaunch=await scope.launchJvm((executable,args)=>{check(executable.endsWith(path.join('bin',process.platform==='win32'?'java.exe':'java'))&&args.length===1&&args[0]==='@'+argument.file);return jvm;},(child,ack)=>{check(child===jvm);jvmAck=ack;});
      const accepted=jvmAck(announcement(binding.jvmBinding,config.jvmWrongPid?9999:jvm.pid,'BOUND'));check(accepted===!config.jvmWrongPid);},clock:v=>{now=v;},epoch:v=>{epoch=v;},expire:()=>timer?.()};
}
const rejected=work=>assert.rejects(work,error=>error.message==='PRIVACY_SESSION_CHILD_REJECTED'&&error.cause===undefined&&!error.message.includes('PRIVATE_RAW'));
async function admitted(config={}){const f=await fixture(config),cap=f.start();await cap.ready;await f.bindJvm();await cap.handoffPeer(f.peer(),f.options.jvmCapability);return {f,cap};}
// Test-only constructor-field observation. No production seam/export/factory exposes the private capture or decoders.
function captureStart(f){const previous=Object.getOwnPropertyDescriptor(OriginalOutputCapture.prototype,'channels');let capture;
  Object.defineProperty(OriginalOutputCapture.prototype,'channels',{configurable:true,set(value){assert.equal(capture,undefined);capture=this;Object.defineProperty(this,'channels',{value,writable:true,enumerable:true,configurable:true});}});
  let cap;try{cap=f.start();}finally{if(previous)Object.defineProperty(OriginalOutputCapture.prototype,'channels',previous);else delete OriginalOutputCapture.prototype.channels;}
  check(capture instanceof OriginalOutputCapture);return {f,cap,capture};}
async function decoderModel(){const r=captureStart(await fixture());await r.cap.ready;await r.f.bindJvm();await r.cap.handoffPeer(r.f.peer(),r.f.options.jvmCapability);return r;}
async function closedDecoderModel(){const r=await decoderModel();r.f.finish();r.result=await r.cap.done;await r.cap.dispose();return r;}
test('SESSION child import safe API fixes SESSION entry and never adds a CLI or PF04 selector',async()=>{
  check(typeof startPrivacyBrowserSessionChild==='function');const s=await readFile(new URL('./qa-privacy-browser-session-child.mjs',import.meta.url),'utf8');check(s.includes('qa-privacy-browser-session-entry.mjs')&&!s.includes('process.argv')&&!s.includes('ADMIN_AUTH_MAIL')&&!s.includes('m.prepare'));
});
test('SESSION production child rejects FAKE source token and caller lookup closure before any IO or spawn',async()=>{
  const f=await fixture(),before=f.io;for(const o of [f.options,{...f.options,launchProof:{...f.options.launchProof}},{...f.options,source:f.deps.source}])assert.throws(()=>startPrivacyBrowserSessionChild(o),/PRIVACY_SESSION_CHILD_REJECTED/);
  assert.throws(()=>startPrivacyBrowserSessionChild(f.options,f.deps),/PRIVACY_SESSION_CHILD_REJECTED/);assert.throws(()=>__privacySessionChildSource(f.lookupOptions));check(f.spawned===0&&f.io===before&&f.files.size===2);await f.cleanup();
});
test('SESSION FAKE local source transports INIT10 BOOT10 PEER9 and six terminals without Root authority',async()=>{
  const {f,cap}=await admitted();check(Object.keys(f.init).length===10&&f.init.caseId==='SESSION'&&f.init.stage==='USER_SESSION'&&Object.keys(f.sent[1]).length===9&&f.files.size===2);
  check(f.launches[0][1][0]===path.join(root,'scripts','qa-privacy-browser-session-entry.mjs')&&f.launches[0][2].env.NODE_OPTIONS===undefined&&f.launches[0][2].env.CRM_QA_PROFILE===undefined&&f.launches[0][2].env.TEMP===path.resolve('FAKE_TEMP_OPENCODE'));
  f.finish();const s=await cap.done;check(s.transportVerified&&s.sessionSequenceObserved&&!s.passed&&!s.controlPassed&&!s.privacyVerified&&s.c3==='INCOMPLETE');await cap.dispose();
  check(f.readers.every(r=>r.closed)&&cap.summary().disposed&&f.argumentCloses===0&&!f.controller.summary().resources.find(r=>r.resourceId===f.binding.jvmBinding.CRM_QA_CONTROL_RESOURCE).disposed);await f.cleanup();await f.sourceWork;
});
test('SESSION child source observation requires exact outcome original readers captures headers and disposed Node with no new IO',async()=>{
  const {f,cap}=await admitted();f.finish();const result=await cap.done;await cap.dispose();const io=f.io,w=cap.sourceObservation(result);check(w.verified&&w.source.BODY===1&&w.source.collectorVerifiedInOwner&&!w.collectorDirectlyAvailableInRoot&&w.bootstrapReaderJoined&&w.receiverOriginalsClosed&&w.capture.limit===8388608&&f.io===io);assert.throws(()=>cap.sourceObservation({...result}));await f.cleanup();
});
test('SESSION child missing duplicate wrong SOURCE identities kinds PID or ordering never become source from a valid END',async()=>{
  for(const mode of ['missing','duplicate','run','operation','pid','BODY','beforeClosed','afterEnd','trailing']){const {f,cap}=await admitted(),w={...f.sourceFrame()};if(mode==='run')w.run=runWrong();if(mode==='operation')w.operation=actor;if(mode==='pid')w.receiver=9999;if(mode==='BODY')w.BODY=0;
    if(mode==='beforeClosed')f.emitSource(w);if(mode==='duplicate'){f.node.stdout.emit('data',Buffer.from(f.announcement(f.binding.nodeBinding,f.node.pid,'CLOSED')+'\n'));f.emitSource(w);}
    if(mode==='afterEnd'){f.node.stdout.emit('data',Buffer.from(f.announcement(f.binding.nodeBinding,f.node.pid,'CLOSED')+'\n'+'CRM_QA_PRIVACY_SESSION_END '+JSON.stringify(end())+'\n'));f.emitSource(w);}
    f.finish(end(),{noSource:mode==='missing',source:w});if(mode==='trailing')f.node.stdout.emit('data',Buffer.from('PRIVATE_RAW\n'));const result=await cap.done;check(!result.transportVerified);await cap.dispose();assert.throws(()=>cap.sourceObservation(result));await f.cleanup();}
  function runWrong(){return '20261030010000000-'+actor;}
});
test('SESSION child source inspection pending reader closures or BOOT never substitutes DTO flags for original joins',async()=>{
  const wait=deferred(),{f,cap}=await admitted({readerWait:wait});f.finish();await tick();assert.throws(()=>cap.sourceObservation({...end(),transportVerified:true}));check(!cap.summary().disposed);wait.resolve();await cap.done;await cap.dispose();await f.cleanup();
});
test('SESSION child source observation revokes sticky on PID method header or original whole capture drift after nominal return',async()=>{
  for(const mode of ['pid','receiverHash','receiverMethod','captureExtra','intrinsic']){const {f,cap}=await admitted();f.finish();const result=await cap.done;await cap.dispose();check(cap.sourceObservation(result).verified);let restore;
    if(mode==='pid'){const pid=f.node.pid;f.node.pid=9999;restore=()=>{f.node.pid=pid;};}if(mode==='receiverHash'){const ref=f.readers[0].ref,old=ref.controlHash;ref.controlHash='b'.repeat(64);restore=()=>{ref.controlHash=old;};}
    if(mode==='receiverMethod'){const ref=f.readers[0].ref,old=ref.close;ref.close=async()=>{};restore=()=>{ref.close=old;};}if(mode==='captureExtra'){f.node.stdout.emit('data',Buffer.from('PRIVATE_RAW\n'));restore=()=>{};}
    if(mode==='intrinsic'){const old=DirectResources.prototype.summary;DirectResources.prototype.summary=()=>({resources:[]});restore=()=>{DirectResources.prototype.summary=old;};}
    try{assert.throws(()=>cap.sourceObservation(result));}finally{restore();}assert.throws(()=>cap.sourceObservation(result));await f.cleanup();}
});
test('SESSION AR213 F1 both original fatal UTF8 decoders remain exact from creation through source observation without query decoding',async()=>{
  const r=await decoderModel(),originals=['stdout','stderr'].map(k=>r.capture.channels[k].decoder);check(originals[0]!==originals[1]&&originals.every(d=>Object.getPrototypeOf(d)===NativeTextDecoder.prototype&&d.encoding==='utf-8'&&d.fatal&&!d.ignoreBOM));r.f.finish();const result=await r.cap.done;await r.cap.dispose();
  check(r.cap.sourceObservation(result).verified&&r.cap.sourceObservation(result).verified&&['stdout','stderr'].every((k,i)=>r.capture.channels[k].decoder===originals[i]));
  const source=await readFile(new URL('./qa-privacy-browser-session-child.mjs',import.meta.url),'utf8'),query=source.slice(source.indexOf('const sourceObservation='));check(!query.includes('new TextDecoder')&&!query.includes('new NativeTextDecoder')&&!query.includes('capture.text(')&&!query.includes('observationIntrinsics.text.call('));await r.f.cleanup();
});
test('SESSION AR213 F1 per channel fresh fatal lossy proxy or class shaped decoder replacement denies before and after first lookup and restore stays revoked',async()=>{
  for(const channel of ['stdout','stderr'])for(const phase of ['before','after'])for(const kind of ['fatal','lossy','shaped','proxy']){const r=await closedDecoderModel(),state=r.capture.channels[channel],old=Object.getOwnPropertyDescriptor(state,'decoder');if(phase==='after')check(r.cap.sourceObservation(r.result).verified);
    const replacement=kind==='fatal'?new NativeTextDecoder('utf-8',{fatal:true}):kind==='lossy'?new NativeTextDecoder('utf-8'):kind==='proxy'?new Proxy(old.value,{}):Object.create(NativeTextDecoder.prototype,{decode:{value:()=>''},encoding:{value:'utf-8'},fatal:{value:true}});
    try{state.decoder=replacement;assert.throws(()=>r.cap.sourceObservation(r.result),/PRIVACY_SESSION_CHILD_REJECTED/);}finally{Object.defineProperty(state,'decoder',old);}assert.throws(()=>r.cap.sourceObservation(r.result));await r.f.cleanup();}
});
test('SESSION AR213 F1 decoder reference descriptor accessor or attributes changed denies without invoking getters and cannot revive',async()=>{
  for(const channel of ['stdout','stderr'])for(const mode of ['accessor','attributes']){const r=await closedDecoderModel(),state=r.capture.channels[channel],old=Object.getOwnPropertyDescriptor(state,'decoder');let reads=0;
    try{Object.defineProperty(state,'decoder',mode==='accessor'?{get(){reads++;return old.value;},enumerable:old.enumerable,configurable:true}:{...old,writable:!old.writable});assert.throws(()=>r.cap.sourceObservation(r.result));assert.equal(reads,0);}finally{Object.defineProperty(state,'decoder',old);}assert.throws(()=>r.cap.sourceObservation(r.result));await r.f.cleanup();}
});
test('SESSION AR213 F1 decoder own decode override and mutable prototype intrinsics including input clearing or descriptor changes revoke sticky',async()=>{
  for(const mode of ['ownDecode','prototypeDecode','encodingGetter','fatalGetter','ignoreBOMGetter','decodeDescriptor']){const r=await closedDecoderModel(),decoder=r.capture.channels.stderr.decoder,key=mode==='encodingGetter'?'encoding':mode==='fatalGetter'?'fatal':mode==='ignoreBOMGetter'?'ignoreBOM':'decode',proto=NativeTextDecoder.prototype,old=Object.getOwnPropertyDescriptor(proto,key);let calls=0;
    try{if(mode==='ownDecode')Object.defineProperty(decoder,'decode',{value:()=>{calls++;return '';},configurable:true});else if(mode==='decodeDescriptor')Object.defineProperty(proto,key,{...old,writable:!old.writable});else if(mode==='prototypeDecode')Object.defineProperty(proto,key,{...old,value:function(){calls++;return Reflect.apply(old.value,this,[Buffer.alloc(0)]);}});else Object.defineProperty(proto,key,{...old,get(){calls++;return key==='encoding'?'utf-8':key==='fatal';}});
      assert.throws(()=>r.cap.sourceObservation(r.result));assert.equal(calls,0);
    }finally{delete decoder.decode;Object.defineProperty(proto,key,old);}assert.throws(()=>r.cap.sourceObservation(r.result));await r.f.cleanup();}
});
test('SESSION AR213 F1 replacement before processing or between source data and EOF never becomes a nominal source from valid bytes',async()=>{
  for(const channel of ['stdout','stderr'])for(const phase of ['before','late']){const r=phase==='before'?captureStart(await fixture()):await decoderModel(),state=r.capture.channels[channel],old=Object.getOwnPropertyDescriptor(state,'decoder');if(phase==='late'){r.f.node.stdout.emit('data',Buffer.from(r.f.announcement(r.f.binding.nodeBinding,r.f.node.pid,'CLOSED')+'\n'));r.f.emitSource();}state.decoder=new NativeTextDecoder('utf-8',{fatal:true});
    if(phase==='before'){await rejected(r.cap.ready);check(r.f.spawned===0);}else r.f.finish(end(),{noAck:true,noSource:true});const outcome=await r.cap.done;Object.defineProperty(state,'decoder',old);check(!outcome.transportVerified&&!outcome.sessionSequenceObserved);await r.cap.dispose();assert.throws(()=>r.cap.sourceObservation(outcome));await r.f.cleanup();}
});
test('SESSION AR213 F1 equal content copied buffers or channel state cannot substitute original capture refs while genuine decoders stay intact',async()=>{
  for(const channel of ['stdout','stderr']){const r=await closedDecoderModel(),state=r.capture.channels[channel],old=state.chunks,decoder=state.decoder;check(r.cap.sourceObservation(r.result).verified);state.chunks=old.map(bytes=>Buffer.from(bytes));assert.equal(state.decoder,decoder);assert.throws(()=>r.cap.sourceObservation(r.result));state.chunks=old;assert.throws(()=>r.cap.sourceObservation(r.result));await r.f.cleanup();}
});
test('SESSION child exact options arity aliases nullable Proxy and getters deny without invoking hooks',async()=>{
  const f=await fixture();let hooks=0;const getter={...f.options};Object.defineProperty(getter,'run',{get(){hooks++;return f.options.run;}});
  for(const o of [null,new Proxy(f.options,{ownKeys(){hooks++;return [];}}),getter,{...f.options,profile:'SESSION'},{...f.options,launchProof:null}])assert.throws(()=>__startPrivacyBrowserSessionChild(o,f.deps),/PRIVACY_SESSION_CHILD_REJECTED/);
  assert.throws(()=>__startPrivacyBrowserSessionChild(f.options,f.deps,true));check(hooks===0&&f.spawned===0);await f.cleanup();
});
test('SESSION child foreign controller swapped roles and PF04-like unregistered proof are denied before IO',async()=>{
  for(const kind of ['controller','role','proof']){const f=await fixture();if(kind==='controller')f.options.controller=new DirectResources({runId:f.options.run,guard:async()=>{}});if(kind==='role')f.options.jvmCapability=f.binding.nodeCapability;if(kind==='proof')f.options.launchProof=Object.freeze({profile:'PF04'});
    assert.throws(()=>f.start(),/PRIVACY_SESSION_CHILD_REJECTED/);check(f.spawned===0&&f.io===0);await f.cleanup();}
});
test('SESSION child rejects expired source deadline and changed original argfile before creator',async()=>{
  for(const kind of ['deadline','argument']){const f=await fixture();if(kind==='deadline')f.clock(600100);else f.argument.file+='-mutated';assert.throws(()=>f.start(),/PRIVACY_SESSION_CHILD_REJECTED/);check(f.spawned===0&&f.io===0);await f.cleanup();}
});
test('SESSION child cannot claim a source twice or consume a Node capability that is no longer PREPARED',async()=>{
  const wait=deferred(),f=await fixture({ownedWait:wait}),cap=f.start();assert.throws(()=>f.start(),/PRIVACY_SESSION_CHILD_REJECTED/);wait.resolve();await cap.ready;await f.bindJvm();await cap.handoffPeer(f.peer(),f.options.jvmCapability);f.finish();await cap.done;await cap.dispose();await f.cleanup();
  const second=await fixture();await second.controller.dispose(second.binding.nodeCapability);assert.throws(()=>second.start());check(second.spawned===0);await second.cleanup();
});
test('SESSION child BOOT requires source Node role external argv id and exact SESSION identity',async()=>{
  for(const bootstrap of [{nodeResource:actor},{jvmResource:actor},{stage:'ADMIN_AUTH_MAIL'},{caseId:'AUTH_MAIL'},{deadlineEpoch:1600001},{extra:true}]){const f=await fixture({bootstrap}),cap=f.start();await rejected(cap.ready);f.finish(end(),{noEnd:true});check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanup();}
});
test('SESSION child BOUND ACK wrong PID cannot be promoted by a valid bootstrap frame',async()=>{
  const f=await fixture({wrongPid:true}),cap=f.start();await rejected(cap.ready);f.finish(end(),{noAck:true,noEnd:true,exitCode:1});check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanup();
  const drift=await fixture(),other=drift.start();await other.ready;drift.node.pid=9999;await rejected(other.handoffPeer(drift.peer(),drift.options.jvmCapability));drift.finish(end(),{noEnd:true});check(!(await other.done).transportVerified);await other.dispose();await drift.cleanup();
});
test('SESSION child PEER requires original JVM BOUND capability and never accepts origin from metadata',async()=>{
  for(const kind of ['unbound','foreign','origin','resource','wrongJvmPid']){const f=await fixture({jvmWrongPid:kind==='wrongJvmPid'}),cap=f.start();await cap.ready;if(kind!=='unbound')await f.bindJvm();const peer=f.peer();if(kind==='origin')peer.apiOrigin='http://127.0.0.1:45124';if(kind==='resource')peer.resource=f.binding.nodeBinding.CRM_QA_CONTROL_RESOURCE;
    await rejected(cap.handoffPeer(peer,kind==='foreign'?{}:f.options.jvmCapability));f.finish(end(),{noEnd:true});check(!(await cap.done).sessionSequenceObserved);await cap.dispose();await f.cleanup();}
});
test('SESSION child six physical terminals remain independent and missing EOF close retains Node FD',async()=>{
  for(const flag of ['noExit','noClose','noStdoutEnd','noStderrEnd','noStdoutClose','noStderrClose']){const {f,cap}=await admitted();let done=false;void cap.done.then(()=>{done=true;});f.finish(end(),{[flag]:true});await tick();check(!done&&!cap.summary().disposed);
    if(flag==='noExit')f.node.emit('exit',0,null);if(flag==='noClose')f.node.emit('close',0,null);if(flag==='noStdoutEnd')f.node.stdout.emit('end');if(flag==='noStderrEnd')f.node.stderr.emit('end');if(flag==='noStdoutClose')f.node.stdout.emit('close');if(flag==='noStderrClose')f.node.stderr.emit('close');
    await cap.done;await cap.dispose();await f.cleanup();}
});
test('SESSION child CLOSED ACK original and current DR row are necessary beyond valid JSON END',async()=>{
  const {f,cap}=await admitted();f.finish(end(),{noAck:true});check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanup();
});
test('SESSION child unknown stdout stderr duplicate END nonce and partial UTF8 fail without raw projection',async()=>{
  for(const mode of ['stdout','stderr','duplicate','nonce','utf8','extraIPC']){const {f,cap}=await admitted();if(mode==='stdout')f.node.stdout.emit('data',Buffer.from('PRIVATE_RAW\n'));if(mode==='stderr')f.node.stderr.emit('data',Buffer.from('PRIVATE_RAW'));
    if(mode==='nonce')f.node.stdout.emit('data',Buffer.from('Q'.repeat(43)+'\n'));if(mode==='utf8')f.node.stdout.emit('data',Buffer.from([195,40]));if(mode==='extraIPC')f.node.emit('message',{raw:'PRIVATE_RAW'});
    if(mode==='duplicate'){f.node.stdout.emit('data',Buffer.from(f.announcement(f.binding.nodeBinding,f.node.pid,'CLOSED')+'\n'));f.node.stdout.emit('data',Buffer.from('CRM_QA_PRIVACY_SESSION_END '+JSON.stringify(end())+'\n'));}
    f.finish();const s=await cap.done;check(!s.transportVerified&&!s.sessionSequenceObserved&&!JSON.stringify({s,state:cap.summary()}).includes('PRIVATE_RAW'));await cap.dispose();await f.cleanup();}
});
test('SESSION child END rejects incomplete full6 checker join BODY source gates and wrong functional counts',async()=>{
  for(const delta of [{captureComplete:false},{originalsVerified:false},{channelFinished:false},{fdClosed:false},{counts:null},{counts:{browser:6,options:0,responses:6,functional:6,assertions:3,auxiliary:null}}]){const {f,cap}=await admitted();f.finish(end(delta));check(!(await cap.done).sessionSequenceObserved);await cap.dispose();await f.cleanup();}
});
test('SESSION child unobserved partial END never becomes a positive sequence from exit zero',async()=>{
  const {f,cap}=await admitted();f.finish(end({sequenceObserved:false,sessionSequenceObserved:false,captureComplete:false,originalsVerified:false,counts:null}));check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanup();
});
test('SESSION child aggregate bounded output and unterminated prefix cannot become an END',async()=>{
  for(const mode of ['limit','prefix']){const {f,cap}=await admitted();f.node.stdout.emit('data',mode==='limit'?Buffer.alloc(8388609,65):Buffer.from('CRM_QA_PRIVACY_SESSION_END '));f.finish(end(),{noEnd:true});check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanup();}
});
test('SESSION child original SDK pin drift or deadline during awaited pin denies before spawn',async()=>{
  const f=await fixture({pinDrift:true}),cap=f.start();await rejected(cap.ready);await cap.done;await cap.dispose();check(f.spawned===0);await f.cleanup();
  for(const now of [99,600100]){const wait=deferred(),other=await fixture({pinWait:wait}),c=other.start();await tick();other.epoch(-1000000);other.clock(now);wait.resolve();await rejected(c.ready);await c.done;await c.dispose();check(other.spawned===0);await other.cleanup();}
});
test('SESSION child unreturned spawn or receiver retains UNKNOWN without disposing borrowed siblings',async()=>{
  for(const config of [{spawnThrow:true},{receiverThrow:1},{receiverThrow:2}]){const f=await fixture(config),cap=f.start();await rejected(cap.ready);let settled=false;void cap.done.then(()=>{settled=true;});await tick();check(!settled&&cap.summary().creationUnknown&&!cap.summary().disposed&&f.argumentCloses===0);await f.cleanup();}
});
test('SESSION child close is idempotent and late observer close keeps Node FD until all known readers settle',async()=>{
  const wait=deferred(),{f,cap}=await admitted({readerWait:wait});f.finish();let disposed=false,done=false;void cap.done.then(()=>{done=true;});const work=cap.dispose().then(()=>{disposed=true;});check(cap.dispose()!==undefined);await tick();check(!done&&!disposed&&f.readers.every(r=>!r.closed));wait.resolve();await work;check(f.readers.every(r=>r.closed));check(cap.close() instanceof Promise);await f.cleanup();
});
test('SESSION child observer close rejection preserves original Node FD and sanitizes raw errors',async()=>{
  const {f,cap}=await admitted({readerReject:true});f.finish();check(!(await cap.done).transportVerified);await rejected(cap.dispose());check(!cap.summary().disposed&&f.readers.every(r=>!r.closed));await f.cleanup();
  check(!f.files.get(f.binding.nodeBinding.CRM_QA_STOP_FILE).closed); // Root may close known siblings, never this reader-retained Node FD.
});
test('SESSION child final source fault during cancel revokes transport observation despite earlier nominal END',async()=>{
  const {f,cap}=await admitted({cancelFault:true});f.finish();const s=await cap.done;check(!s.transportVerified&&!s.sessionSequenceObserved&&!s.passed);await cap.dispose();await f.cleanup();
});
test('SESSION child closes only its Node role and cannot stop or dispose root JVM and argfile',async()=>{
  const {f,cap}=await admitted();const jvmFd=f.files.get(f.binding.jvmBinding.CRM_QA_STOP_FILE);const stopping=cap.close();check(cap.close()===stopping);f.finish(end(),{noEnd:true});await stopping;check(!(await cap.done).transportVerified);await cap.dispose();
  check(!jvmFd.closed&&!jvmFd.text.includes('STOP_RESOURCE')&&f.argumentCloses===0);await f.cleanup();
});
test('SESSION child rejects generic JVM BOUND without original source argfile launch return despite the same capability',async()=>{
  const f=await fixture(),cap=f.start();await cap.ready;const generic=await f.controller.launch(f.options.jvmCapability,()=>f.jvm);check(f.controller.acknowledge(f.options.jvmCapability,f.announcement(f.binding.jvmBinding,f.jvm.pid,'BOUND')));
  await rejected(cap.handoffPeer(f.peer(),f.options.jvmCapability));f.finish(end(),{noEnd:true});check(!(await cap.done).transportVerified);await cap.dispose();
  f.controller.acknowledge(f.options.jvmCapability,f.announcement(f.binding.jvmBinding,f.jvm.pid,'CLOSED'));f.jvm.emit('exit',0,null);f.jvm.emit('close',0,null);await generic.done;await f.cleanup();
});
test('SESSION child unexpected IPC disconnect before PEER denies even with eventual exit close and EOF',async()=>{
  const f=await fixture(),cap=f.start();await cap.ready;f.node.disconnect();f.finish(end(),{noEnd:true});check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanup();
});
test('SESSION child requires original IPC disconnect in addition to the six process and pipe terminals',async()=>{
  const {f,cap}=await admitted();f.node.disconnect=()=>{};f.finish();check(!(await cap.done).transportVerified&&!cap.summary().disconnectObserved);await cap.dispose();await f.cleanup();
});
test('SESSION F1 failed INIT or postgate joins the original pending BOOT even after six terminals and disconnect before Node disposal',async()=>{
  for(const failSend of [true,false])for(const outcome of ['reject','resolve']){const read={pending:deferred(),calls:0,sends:0,failSend},f=await fixture({bootRead:read}),cap=f.start();await rejected(cap.ready);
    check(read.calls===1&&read.sends===1&&read.timeout===180000&&read.returned===read.pending.promise&&f.spawned===1);assert.equal(cap.summary().code,'PREPARATION');
    let done=false,disposed=false,closed=false;void cap.done.then(()=>{done=true;});const disposing=cap.dispose().then(()=>{disposed=true;}),closing=cap.close().then(()=>{closed=true;});
    f.finish(end(),{noEnd:true});await tick();await tick();const nodeFd=f.files.get(f.binding.nodeBinding.CRM_QA_STOP_FILE),jvmFd=f.files.get(f.binding.jvmBinding.CRM_QA_STOP_FILE),state=cap.summary();
    check(state.exited&&state.closed&&state.stdoutEof&&state.stderrEof&&state.stdoutClosed&&state.stderrClosed&&state.disconnectObserved&&state.fdClosedObserved);
    check(!done&&!disposed&&!closed&&!nodeFd.closed&&nodeFd.closeCalls===0&&nodeFd.text.includes('STOP_RESOURCE')); // STOP did not wait for BOOT.
    check(!jvmFd.closed&&!jvmFd.text.includes('STOP_RESOURCE')&&f.argumentCloses===0);
    if(outcome==='reject')read.pending.reject(new Error('PRIVATE_RAW'));else read.pending.resolve({schema:1,run:f.options.run,operation:f.options.operation,nodeResource:f.binding.nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:f.binding.jvmBinding.CRM_QA_CONTROL_RESOURCE,
      caseId:'SESSION',stage:'USER_SESSION',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:45123',deadlineEpoch:f.options.deadlineEpoch});
    const observed=await cap.done;await Promise.all([disposing,closing]);check(!observed.transportVerified&&!observed.sessionSequenceObserved&&!observed.passed&&observed.summary===null);
    assert.equal(cap.summary().code,'PREPARATION');check(read.calls===1&&read.sends===1&&nodeFd.closeCalls===1&&cap.summary().disposed&&f.readers.every(r=>r.closed));
    await cap.dispose();await cap.close();check(nodeFd.closeCalls===1&&f.argumentCloses===0&&!jvmFd.closed);await f.cleanup();check(f.argumentCloses===1&&jvmFd.closeCalls===1);
  }
});
test('SESSION F1 next throwing without an original return remains UNKNOWN after physical Node closure while Root closes known siblings',async()=>{
  const read={calls:0,sends:0,throwBeforeReturn:true},f=await fixture({bootRead:read}),cap=f.start();await rejected(cap.ready);check(read.calls===1&&read.sends===0&&read.returned===undefined);
  let done=false,disposed=false;void cap.done.then(()=>{done=true;});void cap.dispose().then(()=>{disposed=true;});f.finish(end(),{noAck:true,noEnd:true});await tick();await f.cleanup();
  const nodeFd=f.files.get(f.binding.nodeBinding.CRM_QA_STOP_FILE),jvmFd=f.files.get(f.binding.jvmBinding.CRM_QA_STOP_FILE);check(!done&&!disposed&&cap.summary().creationUnknown&&!nodeFd.closed&&nodeFd.closeCalls===0);
  check(jvmFd.closed&&jvmFd.closeCalls===1&&f.argumentCloses===1);assert.equal(cap.summary().code,'PREPARATION');
});
test('SESSION startup BOOT permits controlled SDK APP readiness over five seconds while the old five second reader rejects the same model',async()=>{
  const config={bootDelay:6001},f=await fixture(config),cap=f.start(),boot=await cap.ready;check(config.bootTimeout===180000&&config.bootDelay>5000&&boot.nodeResource===f.binding.nodeBinding.CRM_QA_CONTROL_RESOURCE);check(f.controller.summary().resources.find(v=>v.resourceId===f.binding.jvmBinding.CRM_QA_CONTROL_RESOURCE).pid===null);f.finish(end(),{noEnd:true});await cap.done;await cap.dispose();await f.cleanup();
  const old={bootDelay:6001,legacyBootWait:true},o=await fixture(old),denied=o.start();await rejected(denied.ready);o.finish(end(),{noEnd:true});check(!(await denied.done).transportVerified);await denied.dispose();await o.cleanup();
});
test('SESSION startup BOOT cap is bounded by the same original wall and monotonic remaining deadline without renewal',async()=>{
  for(const [mono,wall,expected]of [[45000,90000,45000],[90000,45000,45000],[200000,210000,180000]]){const config={},f=await fixture(config);f.clock(600100-mono);f.epoch(1600000-wall);const cap=f.start();await cap.ready;check(config.bootTimeout===expected&&f.scope.deadlineEpoch===1600000);f.finish(end(),{noEnd:true});await cap.done;await cap.dispose();await f.cleanup();}
  const config={},f=await fixture(config);f.clock(600099.5);f.epoch(1599999);const cap=f.start();await rejected(cap.ready);check(config.bootTimeout===undefined);f.finish(end(),{noAck:true,noEnd:true});await cap.done;await cap.dispose();await f.cleanup();
});
test('SESSION pre JVM child closure proof allows negative STOPPED only after exact done dispose BOOT join and both original receivers close',async()=>{
  const read={pending:deferred(),calls:0,sends:0,failSend:true},f=await fixture({bootRead:read}),cap=f.start();await rejected(cap.ready);f.finish(end(),{noEnd:true});let disposed=false;const closing=cap.dispose().then(()=>{disposed=true;});await tick();check(!disposed&&read.timeout===180000&&!cap.summary().disposed);read.pending.reject(new Error('PRIVATE_RAW'));const outcome=await cap.done;await closing;const proof=cap.rollbackObservation(outcome);check(proof.closed&&proof.nodeCreated&&proof.bootstrapReaderJoined&&proof.receiversClosed&&!proof.passed&&!proof.rootAcceptance&&cap.summary().code!=='OK');assert.throws(()=>cap.rollbackObservation({...outcome}));await f.cleanup();
});
test('SESSION pre JVM closure proof denies receiver method or PID substitution even after all physical model terminals',async()=>{
  for(const mode of ['pid','reader','stream','lateCapture']){const read={pending:deferred(),calls:0,sends:0,failSend:true},f=await fixture({bootRead:read}),cap=f.start();await rejected(cap.ready);f.finish(end(),{noEnd:true});read.pending.reject(new Error('PRIVATE_RAW'));const outcome=await cap.done;await cap.dispose();check(cap.rollbackObservation(outcome).closed);let restore;
    if(mode==='pid'){const pid=f.node.pid;f.node.pid=9999;restore=()=>{f.node.pid=pid;};}else if(mode==='reader'){const ref=f.readers[0].ref,method=ref.close;ref.close=async()=>{};restore=()=>{ref.close=method;};}else if(mode==='stream'){const stream=f.node.stdout;f.node.stdout=new EventEmitter();restore=()=>{f.node.stdout=stream;};}else{f.node.stdout.emit('data',Buffer.from('PRIVATE_RAW\n'));restore=()=>{};}try{assert.throws(()=>cap.rollbackObservation(outcome));}finally{restore();}assert.throws(()=>cap.rollbackObservation(outcome));await f.cleanup();}
});
