import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {PassThrough} from 'node:stream';
import {businessBrowserCases,privateFrames,privateMessages,browserOutcomeAccepted,startPrivacyBrowserE2BChild,startPrivacyBrowserBuildChild,privacySetupEnd,privacySetupBootstrap,privacyBuildBootstrap,privacyBuildEnd,privacySetupJvmBinding} from './qa-business-browser-child.mjs';
import {DirectResources} from './qa-process-effects.mjs';
import {EventEmitter} from 'node:events';
import net from 'node:net';
import {mkdir,lstat,open,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {root,owned,environment} from './qa-runtime.mjs';

test('browser case inventory remains six closed identities, not legacy mock or H2 selections',()=>{
  assert.deepEqual(businessBrowserCases,['B1','B2','B3','B4','B5','B6']);assert.ok(Object.isFrozen(businessBrowserCases));
});
test('browser negative controls require exclusive injection or the bound accepted cancellation, not generic failure',()=>{
  const evidence={exit:{code:1,signal:null},transportVerified:true,summary:{passed:false,resourcesClosed:true,captureSafe:true,cancelled:false,injectedFailure:false,probeReached:false}};
  assert.equal(browserOutcomeAccepted(evidence,'FAILURE'),false);
  assert.equal(browserOutcomeAccepted({...evidence,summary:{...evidence.summary,injectedFailure:true}},'FAILURE'),true);
  const cancel={...evidence,exit:{code:130,signal:null},summary:{...evidence.summary,cancelled:true,probeReached:true}};
  assert.equal(browserOutcomeAccepted(cancel,'CANCEL'),false);assert.equal(browserOutcomeAccepted({...cancel,probeAccepted:true},'CANCEL'),true);
  for(const key of ['resourcesClosed','captureSafe','probeReached'])assert.equal(browserOutcomeAccepted({...cancel,probeAccepted:true,summary:{...cancel.summary,[key]:false}},'CANCEL'),false);
});
test('private channel rejects oversize and malformed frames without accepting a prefix',async()=>{
  for(const bytes of [Buffer.from([0,0,16,1]),Buffer.from([0,0,0,0]),Buffer.from([0,0,0,1,255])]) {
    const stream=new PassThrough();const wire=privateFrames(stream);const result=wire.next(1000);stream.write(bytes);
    await assert.rejects(result);assert.equal(wire.healthy(),false);stream.destroy();
  }
});
test('native own IPC private pipe roundtrips bounded messages and closes on this platform',async()=>{
  const source=`const timer=setTimeout(()=>{process.exitCode=2;if(process.connected)process.disconnect();},5000);process.on('message',value=>{process.send(value,()=>{clearTimeout(timer);process.disconnect();});});`;
  const env={...process.env};delete env.NODE_TEST_CONTEXT;delete env.NODE_OPTIONS;
  const child=spawn(process.execPath,['-e',source],{env,windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],serialization:'json'});let stderrBytes=0;
  child.stderr.on('data',bytes=>{stderrBytes+=bytes.length;});child.stdout.resume();
  const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
  const wire=privateMessages(child);await wire.send({schema:1,private:true});
  assert.deepEqual(await wire.next(6000),{schema:1,private:true});assert.deepEqual(await closed,{code:0,signal:null});
  assert.equal(stderrBytes,0);assert.equal(wire.healthy(),true);assert.equal(child.connected,false);
});
test('A8a child cannot launch from JSON controller/capability and setup metadata never grants full flow PASS',()=>{
  let effects=0;const controller=new DirectResources({runId:'20261025090000000-11111111-1111-4111-8111-111111111111',guard:async()=>{effects++;}});
  assert.throws(()=>startPrivacyBrowserE2BChild({controller,directory:'unused',env:{},run:controller.runId,operation:'11111111-1111-4111-8111-111111111111',jvmCapability:{}}));assert.equal(effects,0);
  const result={schema:1,scope:'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL',caseId:'AUTH_MAIL',stage:'FLOW_NOT_IMPLEMENTED',code:'OK',passed:false,setupObserved:true,standbyObserved:true,
    applicationClosed:true,channelClosed:true,channelEof:false,channelFinished:true,closed:true,controlPassed:false,expectedIncomplete:true,sourceSafe:true,fdClosed:true};
  assert.equal(privacySetupEnd(result).passed,false);assert.throws(()=>privacySetupEnd({...result,passed:true}));assert.throws(()=>privacySetupEnd({...result,controlPassed:true}));
  assert.throws(()=>privacySetupEnd({...result,nonce:'not-public'}));assert.throws(()=>privacySetupEnd({...result,stage:'PASSED'}));
  const expected={run:controller.runId,operation:'11111111-1111-4111-8111-111111111111',nodeResource:'22222222-2222-4222-8222-222222222222',jvmResource:'33333333-3333-4333-8333-333333333333'};
  const boot={...expected,schema:1,caseId:'AUTH_MAIL',stage:'BOOTSTRAP_ONLY',nonce:'n'.repeat(43),origin:'http://127.0.0.1:45123'};
  assert.equal(privacySetupBootstrap(boot,expected).nonce.length,43);for(const delta of [{nonce:'n'.repeat(32)},{jvmResource:expected.nodeResource},{caseId:'B1'},{origin:'http://127.0.0.1:45123/?private'}])assert.throws(()=>privacySetupBootstrap({...boot,...delta},expected));
  let touched=false;const getter=Object.defineProperty({...boot},'nonce',{get(){touched=true;throw new Error();}});assert.throws(()=>privacySetupBootstrap(getter,expected));assert.equal(touched,false);
});

test('PF02 source-fixed wrapper schemas cannot accept PF01 stage aliases secrets or any privacy/control PASS',()=>{
  const run='20261025090000000-11111111-1111-4111-8111-111111111111',expected={run,operation:'11111111-1111-4111-8111-111111111111',nodeResource:'22222222-2222-4222-8222-222222222222',jvmResource:'33333333-3333-4333-8333-333333333333'};
  const boot={schema:1,...expected,caseId:'AUTH_MAIL',stage:'BUILD_REGISTER_INPUTS',nonce:'n'.repeat(43),origin:'http://127.0.0.1:45123'};
  assert.ok(privacyBuildBootstrap(boot,expected).stage==='BUILD_REGISTER_INPUTS','BUILD_BOOTSTRAP_REJECTED');
  assert.throws(()=>privacySetupBootstrap(boot,expected));assert.throws(()=>privacyBuildBootstrap({...boot,stage:'BOOTSTRAP_ONLY'},expected));
  const end={schema:1,scope:'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL',caseId:'AUTH_MAIL',stage:'BUILD_REGISTER_INPUTS',result:'INCOMPLETE_PRIVACY',passed:false,controlPassed:false,
    c3:'INCOMPLETE',c3Reason:'BROWSER_SOURCE_AND_TOKEN_KINDS_MISSING',c3SourceComplete:false,c3KindsComplete:false,code:'OK',inputs:3,phase:'TOKENS',tokenRegistrations:0,functionalRegistrations:0,
    setupObserved:true,standbyObserved:true,buildObserved:true,phaseObserved:true,applicationClosed:true,channelClosed:true,channelEof:true,channelFinished:true,channelSourceClosed:true,closed:true,originalsVerified:true,fdClosed:true};
  assert.ok(!privacyBuildEnd(end).controlPassed,'BUILD_INFRA_BECAME_CONTROL_PASS');
  for(const delta of [{passed:true},{controlPassed:true},{sourceSafe:true},{transportVerified:true},{c3:'CLEAN'},{c3KindsComplete:true},{c3SourceComplete:true},{inputs:4},{tokenRegistrations:1},{nonce:'not-public'},{stage:'BOOTSTRAP_ONLY'}])
    assert.throws(()=>privacyBuildEnd({...end,...delta}));
  const controller=new DirectResources({runId:run,guard:async()=>{throw new Error('BUILD_EFFECT_BEFORE_CAPABILITY');}});
  assert.throws(()=>startPrivacyBrowserBuildChild({controller,directory:'unused',env:{},run,operation:expected.operation,jvmCapability:{}}));
});
test('AR74-F1 genuine DirectResources FD disposed or CLOSED-before-exit rejects the real admission/handoff gate with zero new effects',async()=>{
  const base=path.join(root,'reports','privacy-browser');for(const folder of [path.join(root,'reports'),base]){try{await mkdir(folder);}catch(error){if(error.code!=='EEXIST')throw error;}const stat=await lstat(folder);assert.ok(stat.isDirectory()&&!stat.isSymbolicLink(),'SETUP_FD_NAMESPACE');}
  const run=new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID(),directory=path.join(base,run);await mkdir(directory);const identity=await lstat(directory),handles=[];
  const controller=new DirectResources({runId:run,guard:owned,paused:()=>false,openFile:async(...args)=>{const handle=await open(...args);handles.push(handle);return handle;}}),fakeRoots=[];
  const options=jvmCapability=>({controller,directory,env:{},run,operation:'11111111-1111-4111-8111-111111111111',jvmCapability});
  const rejected=work=>{let failed=false;try{work();}catch(error){failed=error.message==='PRIVACY_SETUP_PEER';}assert.ok(failed,'SETUP_STALE_FD_ADMITTED');};
  try{
    const uncontrolled=await controller.prepare(path.join(directory,'uncontrolled.ctl'),false),disposed=await controller.prepare(path.join(directory,'disposed.ctl'));
    privacySetupJvmBinding(controller,disposed,'PREPARED');await controller.dispose(disposed);
    for(const cap of [uncontrolled,disposed]){const before=controller.capabilities().length,opened=handles.length;rejected(()=>startPrivacyBrowserE2BChild(options(cap)));
      assert.ok(controller.capabilities().length===before&&handles.length===opened,'SETUP_BAD_JVM_PREPARED_NODE_FD');}
    for(const fault of ['disposed','closed']){
      const cap=await controller.prepare(path.join(directory,fault+'-alive.ctl')),child=new EventEmitter();child.pid=98765; // Explicit fake process adapter, NOT a native child/JVM.
      const launched=await controller.launch(cap,()=>child);fakeRoots.push({child,done:launched.done});child.emit('spawn');
      const binding=controller.binding(cap),ack=phase=>controller.acknowledge(cap,`CRM_QA_CONTROL run=${run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=${child.pid} phase=${phase}`);
      assert.ok(ack('BOUND'),'SETUP_FAKE_BOUND');privacySetupJvmBinding(controller,cap,'BOUND');
      if(fault==='disposed'){await assert.rejects(controller.dispose(cap),/LIFETIME_PENDING/);privacySetupJvmBinding(controller,cap,'BOUND');
        child.emit('exit',0,null);child.emit('close',0,null);await launched.done;await controller.dispose(cap);
      }else{assert.ok(ack('CLOSED')&&ack('BOUND'),'SETUP_FAKE_CLOSED_OBSERVATION');}
      const row=controller.summary().resources.find(value=>value.resourceId===binding.CRM_QA_CONTROL_RESOURCE);let writes=0;
      rejected(()=>{privacySetupJvmBinding(controller,cap,'BOUND');writes++;}); // EXACT helper used immediately before the real handoff's IPC write.
      assert.ok(row.pid===child.pid&&writes===0&&(fault==='disposed'?row.disposed&&row.exited&&row.streamClosed:!row.exited&&row.phase==='BOUND'&&row.closures===1),'SETUP_CLOSED_CONTROL_REGAINED_AUTHORITY');
    }
  }finally{
    for(const value of fakeRoots){value.child.emit('exit',0,null);value.child.emit('close',0,null);await value.done;}
    for(const cap of controller.capabilities())await controller.dispose(cap);
    for(const handle of handles){let closed=false;try{await handle.stat();}catch(error){closed=error.code==='EBADF';}assert.ok(closed,'SETUP_FIXTURE_FD_NOT_CLOSED');}
    const current=await lstat(directory);assert.ok(current.dev===identity.dev&&current.ino===identity.ino&&!current.isSymbolicLink(),'SETUP_FD_FIXTURE_IDENTITY');await rm(directory,{recursive:true,force:false});
  }
});

test('PF01 wrapper owns a REAL Node child IPC FD and EOF while the JVM record and TCP protocol peer are explicit Node fakes',async()=>{
  // This is NOT the runtime parent, a JVM process, Spring, MySQL, SMTP or E2-B.
  const base=path.join(root,'reports','privacy-browser');await mkdir(base,{recursive:true});
  const run=new Date().toISOString().replace(/\D/g,'')+'-'+randomUUID(),directory=path.join(base,run);await mkdir(directory);
  const identity=await lstat(directory),handles=[],peers=new Set(),peerCloses=[],jobs=[];
  const controller=new DirectResources({runId:run,guard:owned,checkoutRoot:root,paused:()=>false,openFile:async(...args)=>{const handle=await open(...args);handles.push(handle);return handle;}});
  const operation=randomUUID(),session=randomUUID();let node,jvm,bootstrap,jvmRoot,jvmDone,auth=0,peerFailed=false;
  const server=net.createServer({allowHalfOpen:true},peer=>{
    peers.add(peer);peerCloses.push(new Promise(resolve=>peer.once('close',resolve)));peer.on('error',()=>{});
    peer.on('end',()=>{if(!peer.writableEnded)peer.end();});const frames=privateFrames(peer);
    jobs.push((async()=>{
      const frame=await frames.next(1000),expected={run,operation,resource:controller.binding(jvm).CRM_QA_CONTROL_RESOURCE,session,nonce:bootstrap.nonce};
      assert.ok(Object.keys(frame).length===5&&Object.keys(expected).every(key=>frame[key]===expected[key]),'SETUP_WRAPPER_PEER_AUTH');auth++;
      // Only a typed setup reply: no API operation is attempted and no Java ownership is asserted.
      await frames.send({schema:1,ok:true,caseId:'AUTH_MAIL',stage:'BOOTSTRAP_ONLY',apiOrigin:bootstrap.origin});
    })().catch(()=>{peerFailed=true;peer.destroy();}));
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try{
    jvm=await controller.prepare(path.join(directory,'jvm-fake-control.ctl'));
    node=startPrivacyBrowserE2BChild({controller,directory,env:environment(undefined,run),run,operation,jvmCapability:jvm});bootstrap=await node.ready;
    assert.ok(bootstrap.nodeResource!==bootstrap.jvmResource&&bootstrap.jvmResource===controller.binding(jvm).CRM_QA_CONTROL_RESOURCE,'SETUP_WRAPPER_RESOURCE_ALIAS');
    jvmRoot=new EventEmitter();jvmRoot.pid=98765; // Fake process only, never an OS PID to signal/discover.
    jvmDone=(await controller.launch(jvm,()=>jvmRoot)).done;jvmRoot.emit('spawn');const binding=controller.binding(jvm);
    assert.ok(controller.acknowledge(jvm,`CRM_QA_CONTROL run=${run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=${jvmRoot.pid} phase=BOUND`),'SETUP_WRAPPER_FAKE_BOUND');
    await node.handoffPeer({run,operation,resource:binding.CRM_QA_CONTROL_RESOURCE,port:server.address().port,session},jvm);
    const result=await node.done,row=controller.summary().resources.find(value=>value.resourceId===bootstrap.nodeResource);
    assert.ok(result.controlPassed&&result.transportVerified&&!result.passed&&result.exit.code===0&&result.exit.signal===null&&result.summary.sourceSafe&&result.summary.fdClosed
      &&result.summary.channelEof&&result.summary.channelFinished&&result.summary.closed&&row.verified&&row.bindings===1&&row.closures===1&&row.exited&&row.streamClosed
      &&row.pid!==98765&&auth===1&&!peerFailed,'SETUP_WRAPPER_NATIVE_NODE_NOT_CLOSED_OR_FABRICATED_PASS');
    await node.dispose();assert.ok(controller.summary().resources.find(value=>value.resourceId===bootstrap.nodeResource).disposed,'SETUP_WRAPPER_NODE_FD_NOT_DISPOSED');
  }finally{
    await node?.close();await node?.dispose();
    if(jvmRoot){const binding=controller.binding(jvm);controller.acknowledge(jvm,`CRM_QA_CONTROL run=${run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=${jvmRoot.pid} phase=CLOSED`);
      jvmRoot.emit('exit',0,null);jvmRoot.emit('close',0,null);await jvmDone;}
    for(const capability of controller.capabilities())await controller.dispose(capability);
    for(const peer of peers)if(!peer.destroyed)peer.destroy();await Promise.all(peerCloses);await Promise.all(jobs);
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    for(const handle of handles){let closed=false;try{await handle.stat();}catch(error){closed=error.code==='EBADF';}assert.ok(closed,'SETUP_WRAPPER_FIXTURE_FD_STILL_OPEN');}
    const current=await lstat(directory);assert.ok(current.dev===identity.dev&&current.ino===identity.ino&&!current.isSymbolicLink()&&!server.listening&&!peerFailed,'SETUP_WRAPPER_FIXTURE_CLEANUP');
    await rm(directory,{recursive:true,force:false});
  }
});
