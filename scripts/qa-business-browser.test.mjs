import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {PassThrough} from 'node:stream';
import {businessBrowserCases,privateFrames,privateMessages,browserOutcomeAccepted} from './qa-business-browser-child.mjs';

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
