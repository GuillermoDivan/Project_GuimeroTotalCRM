import path from 'node:path';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { owned, root, frontend, shaFile } from './qa-runtime.mjs';

export const businessBrowserCases=Object.freeze(['B1','B2','B3','B4','B5','B6']);
export function browserOutcomeAccepted(outcome,mode='NONE') {
  const s=outcome?.summary;
  if(!s?.resourcesClosed||!s.captureSafe||!outcome.transportVerified||outcome.exit?.signal)return false;
  if(mode==='FAILURE')return outcome.exit.code===1&&s.passed===false&&s.injectedFailure===true&&s.probeReached===false&&s.cancelled===false;
  if(mode==='CANCEL')return outcome.exit.code===130&&s.passed===false&&s.injectedFailure===false&&s.probeReached===true&&s.cancelled===true&&outcome.probeAccepted===true;
  return mode==='NONE'&&outcome.passed===true;
}
export function privateMessages(endpoint) {
  let pending,ended=false,failed=false;const queued=[];
  endpoint.on('message',value=>{
    try {
      const bytes=Buffer.byteLength(JSON.stringify(value));if(bytes<1||bytes>4096||!value||typeof value!=='object'||Array.isArray(value))throw new Error();
      if(pending){const done=pending.resolve;pending=null;done(value);}else{if(queued.length>1)throw new Error();queued.push(value);}
    }catch{failed=true;pending?.reject(new Error('BUSINESS_PRIVATE_MESSAGE_REJECTED'));pending=null;if(endpoint.connected)endpoint.disconnect();}
  });
  endpoint.on('disconnect',()=>{ended=true;pending?.reject(new Error('BUSINESS_PRIVATE_CHANNEL_EOF'));pending=null;});
  return {
    send:value=>new Promise((resolve,reject)=>{
      let size;try{size=Buffer.byteLength(JSON.stringify(value));}catch{reject(new Error('BUSINESS_PRIVATE_MESSAGE_REJECTED'));return;}
      if(size<1||size>4096||!endpoint.connected){reject(new Error('BUSINESS_PRIVATE_MESSAGE_REJECTED'));return;}
      const timer=setTimeout(()=>reject(new Error('BUSINESS_PRIVATE_SEND_TIMEOUT')),5000);
      endpoint.send(value,error=>{clearTimeout(timer);error?reject(new Error('BUSINESS_PRIVATE_SEND_FAILED')):resolve();});
    }),
    next:(timeout=180000)=>queued.length?Promise.resolve(queued.shift()):new Promise((resolve,reject)=>{
      if(failed||ended||pending){reject(new Error('BUSINESS_PRIVATE_CHANNEL_STATE'));return;}const timer=setTimeout(()=>{pending=null;reject(new Error('BUSINESS_PRIVATE_CHANNEL_TIMEOUT'));},timeout);
      pending={resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}};
    }),healthy:()=>!failed&&queued.length===0,
  };
}
export function privateFrames(stream) {
  let buffer=Buffer.alloc(0),pending,failed=false,ended=false,timer;
  const queued=[];
  const reject=()=>{failed=true;pending?.reject(new Error('BUSINESS_PRIVATE_CHANNEL_INCOMPLETE'));pending=null;};
  stream.on('data',bytes=>{
    try {
      if(failed || buffer.length+bytes.length>8192)throw new Error();buffer=Buffer.concat([buffer,bytes]);
      if(buffer.length && !timer)timer=setTimeout(()=>{reject();stream.destroy();},5000);
      while(buffer.length>=4){const length=buffer.readUInt32BE();if(length<1 || length>4096)throw new Error();if(buffer.length<length+4)break;
        const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(4,length+4)));buffer=buffer.subarray(length+4);
        if(pending){const done=pending.resolve;pending=null;done(value);}else{if(queued.length>1)throw new Error();queued.push(value);}}
      if(!buffer.length){clearTimeout(timer);timer=null;}
    }catch{reject();stream.destroy();}
  });
  stream.on('error',reject);stream.on('end',()=>{ended=true;if(buffer.length)reject();pending?.reject(new Error('BUSINESS_PRIVATE_CHANNEL_EOF'));pending=null;});
  return {
    send: value=>new Promise((resolve,reject)=>{const bytes=Buffer.from(JSON.stringify(value));if(bytes.length<1||bytes.length>4096){reject(new Error('BUSINESS_PRIVATE_FRAME_REJECTED'));return;}const header=Buffer.alloc(4);header.writeUInt32BE(bytes.length);stream.write(Buffer.concat([header,bytes]),error=>error?reject(new Error('BUSINESS_PRIVATE_WRITE_FAILED')):resolve());}),
    next: (timeout=600000)=>queued.length?Promise.resolve(queued.shift()):new Promise((resolve,reject)=>{
      if(failed||ended||pending){reject(new Error('BUSINESS_PRIVATE_CHANNEL_STATE'));return;}const deadline=setTimeout(()=>{pending=null;reject(new Error('BUSINESS_PRIVATE_CHANNEL_TIMEOUT'));},timeout);
      pending={resolve:value=>{clearTimeout(deadline);resolve(value);},reject:error=>{clearTimeout(deadline);reject(error);}};
    }), healthy:()=>!failed&&!buffer.length,
    sourceStatus:()=>Object.freeze({schema:1,ended,failed,queuedCount:queued.length,bufferedBytes:buffer.length,pendingRead:!!pending}),
  };
}
export async function startBusinessBrowserChild({controller,directory,env,run,operation,resource,caseId,controlMode='NONE'}) {
  if(!businessBrowserCases.includes(caseId))throw new Error('BUSINESS_BROWSER_SELECTION_REJECTED');
  if(!['NONE','FAILURE','CANCEL'].includes(controlMode)||controlMode!=='NONE'&&caseId!=='B3')throw new Error('BUSINESS_BROWSER_CONTROL_REJECTED');
  // Receipt proves exact locked executable; a missing/stale receipt fails, never a fallback browser.
  const receipt=JSON.parse(await readFile(await owned(path.join(root,'reports/tool-cache/frontend-receipt.json')),'utf8'));
  const lock=JSON.parse(await readFile(path.join(frontend,'package-lock.json'),'utf8'));
  if(receipt.schema!==2 || receipt.node!==process.versions.node || receipt.lockSha256!==await shaFile(path.join(frontend,'package-lock.json'))
      || receipt.browser.playwright!==lock.packages['node_modules/playwright'].version)throw new Error('BUSINESS_BROWSER_RECEIPT_STALE');
  for(const name of ['@angular/cli','@angular/build','vitest','@vitest/coverage-v8','@playwright/test','playwright','playwright-core']) {
    const installed=JSON.parse(await readFile(await owned(path.join(frontend,'node_modules',name,'package.json')),'utf8')).version;
    if(installed!==lock.packages[`node_modules/${name}`]?.version||installed!==receipt.installed[name])throw new Error('BUSINESS_BROWSER_DEPENDENCY_CHANGED');
  }
  const chromium=JSON.parse(await readFile(path.join(frontend,'node_modules/playwright-core/browsers.json'),'utf8')).browsers.find(row=>row.name==='chromium');
  if(!chromium||chromium.revision!==receipt.revision||chromium.browserVersion!==receipt.browser.chromium||!/^[a-f0-9]{64}$/.test(receipt.installationSha256))throw new Error('BUSINESS_BROWSER_REVISION_CHANGED');
  const executable=await owned(path.join(root,'reports/tool-cache',receipt.browser.executable));
  if(!executable.startsWith(path.join(root,'reports/tool-cache/browsers')+path.sep) || await shaFile(executable)!==receipt.browser.executableSha256)throw new Error('BUSINESS_BROWSER_BINARY_CHANGED');
  const capability=await controller.prepare(path.join(directory,'browser-control.ctl'));
  let summary=null,unknown=false,stderrBytes=0,buffer='',bytes=0,wire,child,probeRequest=null,probeAccepted=false;
  try {
    child=await controller.launch(capability,binding=>spawn(process.execPath,[fileURLToPath(new URL('./qa-business-browser-worker.mjs',import.meta.url))],{
      cwd:root,env:{...env,...binding},windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],serialization:'json',
    }),(process,acknowledge)=>{
      process.stdout.setEncoding('utf8');process.stdout.on('data',text=>{
        bytes+=Buffer.byteLength(text);if(bytes>16384){unknown=true;return;}buffer+=text;
        for(let end;(end=buffer.indexOf('\n'))>=0;){const line=buffer.slice(0,end).replace(/\r$/,'');buffer=buffer.slice(end+1);if(acknowledge(line))continue;
          if(line===`CRM_QA_BROWSER_PROBE run=${run} resource=${controller.binding(capability).CRM_QA_CONTROL_RESOURCE} phase=AFTER_COMPANY_SQL`&&controlMode==='CANCEL'&&!probeRequest){probeRequest=controller.stop(capability).then(value=>{probeAccepted=value.accepted===true;},()=>{unknown=true;});continue;}
          if(line.startsWith('CRM_QA_BROWSER_END ')&&!summary){try{const value=JSON.parse(line.slice('CRM_QA_BROWSER_END '.length));
            if(value.schema===1&&value.caseId===caseId&&['passed','resourcesClosed','captureSafe','cancelled'].every(key=>typeof value[key]==='boolean')
              &&Object.keys(value).every(key=>['schema','caseId','passed','resourcesClosed','captureSafe','cancelled','requests','installationSha256','failureLine','injectedFailure','probeReached','consoleEvents','browserProcess'].includes(key))
              &&typeof value.injectedFailure==='boolean'&&typeof value.probeReached==='boolean'
              &&Number.isInteger(value.consoleEvents)&&value.consoleEvents>=0&&value.consoleEvents<=256
              &&(value.installationSha256===undefined||/^[a-f0-9]{64}$/.test(value.installationSha256))
              &&(value.failureLine===undefined||Number.isInteger(value.failureLine)&&value.failureLine>=0&&value.failureLine<=10000)
              &&(value.browserProcess===undefined||value.browserProcess&&Object.keys(value.browserProcess).sort().join()==='exitCode,pid,signal'
                &&Number.isSafeInteger(value.browserProcess.pid)&&value.browserProcess.pid>0
                &&(value.browserProcess.exitCode===null||Number.isInteger(value.browserProcess.exitCode)&&value.browserProcess.exitCode>=0&&value.browserProcess.exitCode<=255)
                &&(value.browserProcess.signal===null||/^SIG[A-Z0-9]{1,12}$/.test(value.browserProcess.signal)))
              &&Number.isInteger(value.requests)&&value.requests>=0&&value.requests<=100){summary=value;if(!value.passed&&controlMode==='NONE')console.error(`INCIDENCIA: ${caseId} browser failed/incomplete at source line ${value.failureLine||0}; no raw error forwarded.`);continue;}}
            catch{}}
          unknown=true;
        }
      });process.stderr.on('data',data=>{stderrBytes+=data.length;});
    });
    wire=privateMessages(child.child);
    await wire.send({run,operation,resource,caseId,controlMode,directory:path.join(directory,'frontend'),executable,executableSha256:receipt.browser.executableSha256,installationSha256:receipt.installationSha256});
    const bootstrap=await wire.next();
    if(Object.keys(bootstrap).sort().join()!=='caseId,nonce,origin' || bootstrap.caseId!==caseId || !/^[A-Za-z0-9_-]{43}$/.test(bootstrap.nonce)
      || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(bootstrap.origin))throw new Error('BUSINESS_BROWSER_BOOTSTRAP_REJECTED');
    let observed;
    const done=child.done.then(async exit=>{if(probeRequest)await probeRequest;const transportVerified=!unknown&&!stderrBytes&&!buffer&&wire.healthy();observed={exit,summary,probeAccepted,transportVerified,passed:exit.code===0&&!exit.signal&&summary?.passed&&summary.resourcesClosed&&summary.captureSafe&&!summary.cancelled&&transportVerified};return observed;});
    return {bootstrap,done,ready:peer=>wire.send(peer),
      close:async()=>{if(!observed){await controller.stop(capability);await done;}},
      dispose:async()=>{await done;await controller.dispose(capability);},
      evidence:()=>observed ?? {summary,passed:false},
    };
  }catch(error){
    let exit=null,cleanupFailed=false;
    try{if(child){await controller.stop(capability);exit=await child.done;}}catch{cleanupFailed=true;}
    try{await controller.dispose(capability);}catch{cleanupFailed=true;}
    const failure=new Error('BUSINESS_BROWSER_PREPARATION_FAILED');failure.browserEvidence={summary,exit,cleanupFailed,unknownOutput:unknown||!!buffer,stderrBytes};throw failure;
  }
}
