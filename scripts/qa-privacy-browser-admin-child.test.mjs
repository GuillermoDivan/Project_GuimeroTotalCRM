import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DirectResources } from './qa-process-effects.mjs';
import { root } from './qa-runtime.mjs';
import { startPrivacyBrowserAdminChild,__startPrivacyBrowserAdminChild } from './qa-privacy-browser-admin-child.mjs';
const check=(v,label='ADMIN_CHILD_CONTRACT')=>assert.ok(v,label),tick=()=>new Promise(resolve=>setImmediate(resolve));
const run='20261028100000000-11111111-1111-4111-8111-111111111111',operation='22222222-2222-4222-8222-222222222222',session='33333333-3333-4333-8333-333333333333',actor='44444444-4444-4444-8444-444444444444',hash='a'.repeat(64);
const digest=v=>createHash('sha256').update(v).digest('hex');
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
const end=delta=>({schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
  sequenceObserved:true,adminSequenceObserved:true,captureComplete:true,originalsVerified:true,fdClosed:true,standbyProbes:1,indexProbeObserved:true,counts:{browser:9,options:2,responses:11,functional:9,assertions:7,auxiliary:null},helperJavaHttp:null,
  appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true,...delta});
const fakeChild=pid=>{const c=new EventEmitter();Object.assign(c,{pid,stdout:new EventEmitter(),stderr:new EventEmitter(),connected:true,disconnect(){c.connected=false;c.emit('disconnect');}});c.once('close',()=>c.disconnect());return c;};
async function fixture(config={}){
  const files=new Map(),readers=[],sent=[],launches=[];let count=0,now=100,epoch=1000000,timer,init,spawned=0;
  const controller=new DirectResources({runId:run,paused:()=>false,guard:async()=>{},openFile:async file=>{const ino=BigInt(++count),fd={text:'',closed:false,closeCalls:0,
    stat:async()=>({dev:1n,ino,size:BigInt(Buffer.byteLength(fd.text))}),write:async(bytes,offset,length,position)=>{fd.text=fd.text.slice(0,position)+bytes.subarray(offset,offset+length).toString();return {bytesWritten:length};},
    sync:async()=>{},close:async()=>{fd.closed=true;fd.closeCalls++;}};files.set(file,fd);return fd;}});
  const directory=path.join(root,'reports','privacy-browser',run),jvmCapability=await controller.prepare(path.join(directory,'admin-jvm-control.ctl')),jvmBinding=controller.binding(jvmCapability);
  const node=fakeChild(7891),jvm=fakeChild(7892);let jvmLaunch;
  const announcement=(binding,pid,phase)=>`CRM_QA_CONTROL run=${run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=${pid} phase=${phase}`;
  const nodeBinding=()=>{const row=controller.summary().resources.find(r=>r.pid===node.pid);return {CRM_QA_CONTROL_RESOURCE:row.resourceId,CRM_QA_CONTROL_HASH:row.controlHash};};
  node.send=(message,done)=>{sent.push(message);if(!init){init=message;const binding=nodeBinding();node.stdout.emit('data',Buffer.from(announcement(binding,config.wrongPid?9999:node.pid,'BOUND')+'\n'));
    if(!config.noBootstrap)node.emit('message',{schema:1,run,operation,nodeResource:message.nodeResource,jvmResource:message.jvmResource,caseId:'AUTH_MAIL',stage:config.publicStage?'PUBLIC_AUTH_MAIL':'ADMIN_AUTH_MAIL',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:45123',deadlineEpoch:message.deadlineEpoch,...config.bootstrap});}done();};
  const deps={spawn:(...args)=>{spawned++;launches.push(args);if(config.spawnThrow)throw new Error('PRIVATE_RAW');return node;},owned:async file=>{if(config.ownedWait)await config.ownedWait.promise;return file;},
    shaFile:async()=>hash,actorUUID:()=>actor,receiver:async(file,expectedRun,resource,controlHash)=>{const fd=files.get(file);check(expectedRun===run&&controlHash===digest(fd.text.split('\n')[0]+'\n'));
      const reader={closed:false};readers.push(reader);if(config.receiverThrow===readers.length)throw new Error('PRIVATE_RAW');
      return {bootstrapAllowed:async()=>fd.text.split('\n').length===2,stopped:async()=>fd.text.includes('STOP_RESOURCE'),close:async()=>{if(config.readerWait)await config.readerWait.promise;if(config.readerReject)throw new Error('PRIVATE_RAW');reader.closed=true;}};},
    now:()=>now,epoch:()=>epoch,schedule:fn=>{timer=fn;return 7;},cancel:()=>{}};
  const options={controller,directory,env:{PATH:'FAKE_PATH',NODE_OPTIONS:'not-forwarded'},run,operation,jvmCapability,deadlineEpoch:1600000};
  const finish=(value=end(),flags={})=>{if(!flags.noAck)node.stdout.emit('data',Buffer.from(announcement(nodeBinding(),node.pid,'CLOSED')+'\n'));
    if(!flags.noEnd)node.stdout.emit('data',Buffer.from('CRM_QA_PRIVACY_ADMIN_END '+JSON.stringify(value)+'\n'));
    if(!flags.noStdoutEnd)node.stdout.emit('end');if(!flags.noStderrEnd)node.stderr.emit('end');if(!flags.noStdoutClose)node.stdout.emit('close');if(!flags.noStderrClose)node.stderr.emit('close');
    if(!flags.noExit)node.emit('exit',flags.exitCode??0,null);if(!flags.noClose)node.emit('close',flags.exitCode??0,null);};
  const cleanupJvm=async()=>{if(jvmLaunch){controller.acknowledge(jvmCapability,announcement(jvmBinding,jvm.pid,'CLOSED'));jvm.emit('exit',0,null);jvm.emit('close',0,null);await jvmLaunch.done;}await controller.dispose(jvmCapability);};
  return {controller,options,deps,node,jvm,files,readers,sent,launches,nodeBinding,announcement,finish,cleanupJvm,get spawned(){return spawned;},get init(){return init;},
    start:()=>__startPrivacyBrowserAdminChild(options,deps),peer:()=>({run,operation,resource:jvmBinding.CRM_QA_CONTROL_RESOURCE,port:45124,session}),
    async bindJvm(){jvmLaunch=await controller.launch(jvmCapability,()=>jvm);check(controller.acknowledge(jvmCapability,announcement(jvmBinding,jvm.pid,'BOUND')));},clock:v=>{now=v;},epoch:v=>{epoch=v;},expire:()=>timer?.()};
}
const rejected=work=>assert.rejects(work,error=>error.message==='PRIVACY_ADMIN_CHILD_REJECTED'&&error.cause===undefined);
async function admitted(config){const f=await fixture(config),cap=f.start();await cap.ready;await f.bindJvm();await cap.handoffPeer(f.peer(),f.options.jvmCapability);return {f,cap};}
test('ADMIN child import safe source API fixes its own entry env and has no CLI profile selection',async()=>{
  check(typeof startPrivacyBrowserAdminChild==='function');const s=await readFile(new URL('./qa-privacy-browser-admin-child.mjs',import.meta.url),'utf8');
  check(s.includes('qa-privacy-browser-admin-entry.mjs')&&!s.includes('process.argv')&&!s.includes('process.env')&&!s.includes('PUBLIC_AUTH_MAIL'));
});
test('ADMIN child real controller binds fixed INIT10 bootstrap10 and PEER9 before genuine physical transport verdict',async()=>{
  const {f,cap}=await admitted();check(Object.keys(f.init).length===10&&f.init.stage==='ADMIN_AUTH_MAIL'&&Object.keys(f.sent[1]).length===9&&f.init.deadlineEpoch===f.options.deadlineEpoch);
  check(f.launches[0][1][0]===path.join(root,'scripts','qa-privacy-browser-admin-entry.mjs')&&f.launches[0][2].env.NODE_OPTIONS===undefined);
  f.finish();const s=await cap.done;check(s.transportVerified&&s.adminSequenceObserved&&!s.passed&&!s.controlPassed&&!s.privacyVerified);await cap.dispose();
  check(f.readers.every(r=>r.closed)&&cap.summary().disposed&&!f.controller.summary().resources.find(r=>r.resourceId===f.controller.binding(f.options.jvmCapability).CRM_QA_CONTROL_RESOURCE).disposed);await f.cleanupJvm();
});
test('ADMIN child schema profile identity and deadline drift or wrong PID cannot be accepted',async()=>{
  for(const config of [{publicStage:true},{wrongPid:true},{bootstrap:{deadlineEpoch:1600001}},{bootstrap:{extra:true}}]){const f=await fixture(config),cap=f.start();await rejected(cap.ready);f.finish();check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanupJvm();}
});
test('ADMIN child peer must be original live BOUND JVM capability not copied metadata',async()=>{
  const f=await fixture(),cap=f.start();await cap.ready;await f.bindJvm();await rejected(cap.handoffPeer(f.peer(),{}));f.finish();check(!(await cap.done).adminSequenceObserved);await cap.dispose();await f.cleanupJvm();
});
test('ADMIN child exit zero or nullable counts and partial full6 fields cannot certify sequence',async()=>{
  for(const delta of [null,{counts:null},{captureComplete:false},{originalsVerified:false},{counts:{browser:9,options:0,responses:9,functional:9,assertions:6,auxiliary:null}}]){
    const {f,cap}=await admitted();f.finish(end(delta??{}),{noEnd:delta===null});check(!(await cap.done).adminSequenceObserved);await cap.dispose();await f.cleanupJvm();}
});
test('ADMIN child failed physical pre BOUND process disposes only original Node control despite verified false',async()=>{
  const f=await fixture({wrongPid:true}),cap=f.start();await rejected(cap.ready);let disposed=false;const work=cap.dispose().then(()=>{disposed=true;});await tick();check(!disposed);
  f.finish(end(),{noAck:true,noEnd:true,exitCode:1});check(!(await cap.done).transportVerified);await work;check(cap.summary().disposed&&f.readers.every(r=>r.closed));await f.cleanupJvm();
});
test('ADMIN child six physical terminals are independent and missing pipe close retains original control FD',async()=>{
  for(const flag of ['noExit','noClose','noStdoutEnd','noStderrEnd','noStdoutClose','noStderrClose']){
    const {f,cap}=await admitted();let done=false;void cap.done.then(()=>{done=true;});f.finish(end(),{[flag]:true});await tick();check(!done&&!cap.summary().disposed);
    if(flag==='noExit')f.node.emit('exit',0,null);if(flag==='noClose')f.node.emit('close',0,null);if(flag==='noStdoutEnd')f.node.stdout.emit('end');if(flag==='noStderrEnd')f.node.stderr.emit('end');
    if(flag==='noStdoutClose')f.node.stdout.emit('close');if(flag==='noStderrClose')f.node.stderr.emit('close');await cap.done;await cap.dispose();await f.cleanupJvm();}
});
test('ADMIN child nonce partial UTF8 stderr extra and duplicate END fail closed without raw projection',async()=>{
  for(const mode of ['nonce','utf8','stderr','extra','duplicate']){const {f,cap}=await admitted();
    if(mode==='nonce')f.node.stdout.emit('data',Buffer.from('Q'.repeat(43)+'\n'));if(mode==='utf8')f.node.stdout.emit('data',Buffer.from([195,40]));if(mode==='stderr')f.node.stderr.emit('data',Buffer.from('PRIVATE_RAW'));
    if(mode==='extra')f.node.emit('message',{raw:'PRIVATE_RAW'});if(mode==='duplicate'){f.node.stdout.emit('data',Buffer.from(f.announcement(f.nodeBinding(),f.node.pid,'CLOSED')+'\n'));f.node.stdout.emit('data',Buffer.from('CRM_QA_PRIVACY_ADMIN_END '+JSON.stringify(end())+'\n'));}
    f.finish();const s=await cap.done;check(!s.transportVerified&&!s.adminSequenceObserved&&!JSON.stringify({s,state:cap.summary()}).includes('PRIVATE_RAW'));await cap.dispose();await f.cleanupJvm();}
});
test('ADMIN child deadline and clock regression cannot renew through awaited receipt preparation',async()=>{
  for(const now of [99,600100]){const wait=deferred(),f=await fixture({ownedWait:wait}),cap=f.start();await tick();f.epoch(-1000000);f.clock(now);wait.resolve();await rejected(cap.ready);
    await cap.done;await cap.dispose();check(f.spawned===0);await f.cleanupJvm();}
});
test('ADMIN child UNKNOWN spawn or observer creator does not dispose controller FD or borrowed JVM',async()=>{
  for(const config of [{spawnThrow:true},{receiverThrow:1},{receiverThrow:2}]){const f=await fixture(config),cap=f.start();await rejected(cap.ready);let done=false;void cap.done.then(()=>{done=true;});await tick();
    check(!done&&cap.summary().creationUnknown&&!cap.summary().disposed);await f.cleanupJvm();}
});
test('ADMIN child late observer close joins known siblings but cannot release pending reader lifetime',async()=>{
  const wait=deferred(),{f,cap}=await admitted({readerWait:wait});f.finish();await cap.done;let disposed=false;const work=cap.dispose().then(()=>{disposed=true;});await tick();
  check(!disposed&&f.readers.every(r=>!r.closed));wait.resolve();await work;check(f.readers.every(r=>r.closed));await f.cleanupJvm();
});
test('ADMIN child authentic CLOSED and current controller row are required beyond valid JSON END',async()=>{
  const {f,cap}=await admitted();f.finish(end(),{noAck:true});check(!(await cap.done).transportVerified);await cap.dispose();check(cap.summary().disposed);await f.cleanupJvm();
});
test('ADMIN child unobserved END remains denied and rejected observer close retains original Node FD',async()=>{
  const {f,cap}=await admitted();f.finish(end({sequenceObserved:false,adminSequenceObserved:false,counts:null}));check(!(await cap.done).transportVerified);await cap.dispose();await f.cleanupJvm();
  const second=await admitted({readerReject:true});second.f.finish();await second.cap.done;await rejected(second.cap.dispose());check(!second.cap.summary().disposed&&second.f.readers.every(r=>!r.closed));await second.f.cleanupJvm();
});
