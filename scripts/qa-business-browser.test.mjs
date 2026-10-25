import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {PassThrough} from 'node:stream';
import {businessBrowserCases,privateFrames,privateMessages,browserOutcomeAccepted,startPrivacyBrowserE2BChild,privacySetupEnd,privacySetupBootstrap,privacySetupJvmBinding} from './qa-business-browser-child.mjs';
import {DirectResources} from './qa-process-effects.mjs';
import {EventEmitter} from 'node:events';
import {mkdir,lstat,open,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {root,owned} from './qa-runtime.mjs';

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
      if(fault==='disposed')await controller.dispose(cap);else{assert.ok(ack('CLOSED')&&ack('BOUND'),'SETUP_FAKE_CLOSED_OBSERVATION');}
      const row=controller.summary().resources.find(value=>value.resourceId===binding.CRM_QA_CONTROL_RESOURCE);let writes=0;
      rejected(()=>{privacySetupJvmBinding(controller,cap,'BOUND');writes++;}); // EXACT helper used immediately before the real handoff's IPC write.
      assert.ok(!row.exited&&row.phase==='BOUND'&&row.pid===child.pid&&writes===0&&(fault==='disposed'?row.disposed:row.closures===1),'SETUP_CLOSED_CONTROL_REGAINED_AUTHORITY');
    }
  }finally{
    for(const value of fakeRoots){value.child.emit('exit',0,null);value.child.emit('close',0,null);await value.done;}
    for(const cap of controller.capabilities())await controller.dispose(cap);
    for(const handle of handles){let closed=false;try{await handle.stat();}catch(error){closed=error.code==='EBADF';}assert.ok(closed,'SETUP_FIXTURE_FD_NOT_CLOSED');}
    const current=await lstat(directory);assert.ok(current.dev===identity.dev&&current.ino===identity.ino&&!current.isSymbolicLink(),'SETUP_FD_FIXTURE_IDENTITY');await rm(directory,{recursive:true,force:false});
  }
});
