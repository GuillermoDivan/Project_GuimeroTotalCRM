// Own worker thread only. No broker nonce, credentials, token, Angular/page session or external env input.
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { types } from 'node:util';
import { EventEmitter } from 'node:events';
import { lstat, realpath, readdir, open, readFile } from 'node:fs/promises';
import { lstatSync, realpathSync, readdirSync, openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { owned, root } from './qa-runtime.mjs';
import { samePhysicalPath } from './qa-path-identity.mjs';
import { requireProcessEffectsActive } from './qa-process-effects.mjs';
import { FrontendBuilderLifetime } from './qa-privacy-frontend-lifecycle.mjs';
import { installFrontendNativeGuard } from './qa-privacy-frontend-native.mjs';

const rejectBuild = () => new Error('PRIVACY_APPLICATION_BUILD_INVALID');
const inputManifests=new WeakMap(),outputObservers=new WeakSet();
const typedByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
const fixedInputs=new Set(['angular.json','package.json','package-lock.json','tsconfig.json','tsconfig.app.json','src','public','node_modules']);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function canonicalOutput(value) {
  if(typeof value!=='string'||!value.length||value.length>1024||!value.isWellFormed()||Buffer.byteLength(value)>1024
    ||value!==value.normalize('NFC')||path.posix.isAbsolute(value)||/[\\:%?#<>"|*\x00-\x1f\x7f]/.test(value)
    ||value.split('/').some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))throw rejectBuild();
  return value;
}
function recordData(value,keys) {
  if(!value||typeof value!=='object'||types.isProxy(value)||![null,Object.prototype].includes(Object.getPrototypeOf(value)))throw rejectBuild();
  const names=Reflect.ownKeys(value);if(names.length!==keys.length||names.some(key=>!keys.includes(key)))throw rejectBuild();
  const result=Object.create(null);for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!('value'in d))throw rejectBuild();result[key]=d.value;}return result;
}
function tupleArray(value,length) {
  if(!Array.isArray(value)||types.isProxy(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length!==length)throw rejectBuild();
  const keys=Reflect.ownKeys(value);if(keys.length!==length+1)throw rejectBuild();
  for(let i=0;i<length;i++){const d=Object.getOwnPropertyDescriptor(value,String(i));if(!d||!('value'in d))throw rejectBuild();}return value;
}
const sameFile=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
function safeStat(stat){if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n)throw rejectBuild();return stat;}

/** Known verified COPY before SDK execution, not an allowlist of generated output. Contents are never retained. */
export async function snapshotPrivacyBuildInputs(directory,retain=()=>{}) {
  const files=new Map(),aliases=new Set();let entries=0,bytes=0;
  const state={directory,files,identity:null,io:new Set(),finished:false,complete:false,promise:null,resolve:null};
  const pending=()=>!state.finished||state.io.size>0;
  const notify=()=>{if(!pending()&&state.resolve){state.resolve();state.resolve=null;state.promise=null;}};
  const capability={};Object.defineProperties(capability,{status:{value:()=>Object.freeze({files:files.size,entries,bytes,pending:pending(),complete:state.complete})},
    awaitClosed:{value:()=>pending()?(state.promise??=new Promise(resolve=>{state.resolve=resolve;})):Promise.resolve()}});
  inputManifests.set(capability,state);Object.freeze(capability);
  try {
  if(typeof retain!=='function')throw rejectBuild();retain(capability); // Owner keeps the input creator before any IO/await.
  await owned(directory);const base=await lstat(directory,{bigint:true});if(!base.isDirectory()||base.isSymbolicLink()||!samePhysicalPath(directory,await realpath(directory)))throw rejectBuild();
  const walk=async(folder,depth)=>{
    if(depth>64)throw rejectBuild();
    for(const entry of await readdir(folder,{withFileTypes:true})){
      if(++entries>100000||entry.name.startsWith('.env')||['.bin','.cache','.vite'].includes(entry.name))throw rejectBuild();
      if(depth===0&&!fixedInputs.has(entry.name))throw rejectBuild();
      const file=path.join(folder,entry.name),alias=file.toLowerCase();if(aliases.has(alias))throw rejectBuild();aliases.add(alias);
      const before=await lstat(file,{bigint:true});if(before.isSymbolicLink()||!samePhysicalPath(file,await realpath(file)))throw rejectBuild();
      if(before.isDirectory()){await walk(file,depth+1);continue;}safeStat(before);
      if(before.size>2147483648n||Number(before.size)>2147483648-bytes)throw rejectBuild();bytes+=Number(before.size);
      let handle;const io={handle:null};state.io.add(io);const hash=createHash('sha256'),scratch=Buffer.allocUnsafe(65536);
      try{io.handle=handle=await open(file,'r');if(!sameFile(before,safeStat(await handle.stat({bigint:true}))))throw rejectBuild();
        for(let position=0;position<Number(before.size);){const result=await handle.read(scratch,0,Math.min(scratch.length,Number(before.size)-position),position);if(!result.bytesRead)throw rejectBuild();position+=result.bytesRead;hash.update(scratch.subarray(0,result.bytesRead));}
        if(!sameFile(before,safeStat(await handle.stat({bigint:true}))))throw rejectBuild();
      }finally{if(handle){await handle.close();state.io.delete(io);notify();}} // A failed/unreturned close is retained, never GC proof.
      if(!sameFile(before,safeStat(await lstat(file,{bigint:true}))))throw rejectBuild();
      files.set(file,Object.freeze({stat:before,sha256:hash.digest('hex')}));
    }
  };
  await walk(directory,0);
  const after=await lstat(directory,{bigint:true});if(after.dev!==base.dev||after.ino!==base.ino||after.isSymbolicLink())throw rejectBuild();
  state.identity=base;state.complete=true;return capability;
  }finally{state.finished=true;notify();}
}
function verifiedDiskInput(directory,file,inputs) {
  if(typeof file!=='string'||file!==path.resolve(file)||!file.startsWith(directory+path.sep)||!inputs.files.has(file))throw rejectBuild();
  for(let current=directory;;){const s=lstatSync(current);if(s.isSymbolicLink()||!samePhysicalPath(current,realpathSync(current)))throw rejectBuild();
    if(current===file)break;const relative=path.relative(current,file).split(path.sep);current=path.join(current,relative[0]);}
  const expected=inputs.files.get(file),before=safeStat(lstatSync(file,{bigint:true}));if(!sameFile(before,expected.stat)||before.size>33554432n)throw rejectBuild();
  let fd;const io={handle:null};inputs.io.add(io);const hash=createHash('sha256'),scratch=Buffer.allocUnsafe(65536);
  try{io.handle=fd=openSync(file,'r');if(!sameFile(before,safeStat(fstatSync(fd,{bigint:true}))))throw rejectBuild();
    for(let position=0;position<Number(before.size);){const count=readSync(fd,scratch,0,Math.min(scratch.length,Number(before.size)-position),position);if(!count)throw rejectBuild();position+=count;hash.update(scratch.subarray(0,count));}
    if(!sameFile(before,safeStat(fstatSync(fd,{bigint:true}))))throw rejectBuild();
  }finally{if(fd!==undefined){closeSync(fd);inputs.io.delete(io);}}
  const digest=hash.digest('hex');if(!sameFile(before,safeStat(lstatSync(file,{bigint:true})))||digest!==expected.sha256)throw rejectBuild();
  return {size:Number(before.size),sha256:digest};
}

/** Observe the REAL dispatcher data export. No file writer replacement, ResultKind invention or JSON resource capability. */
export function createPrivacyOutputObserver(options) {
  const cfg=recordData(options,['directory','sdkModule','inputs','version','onFailure']),inputs=inputManifests.get(cfg.inputs);
  if(!inputs||!inputs.complete||inputs.io.size||inputs.directory!==cfg.directory||cfg.version!=='21.2.7'||typeof cfg.onFailure!=='function'||!cfg.sdkModule||typeof cfg.sdkModule!=='object'
    ||types.isProxy(cfg.sdkModule)||![null,Object.prototype].includes(Object.getPrototypeOf(cfg.sdkModule)))throw rejectBuild();
  const original=Object.getOwnPropertyDescriptor(cfg.sdkModule,'emitFilesToDisk');
  if(!original||!('value'in original)||typeof original.value!=='function'||original.value.length!==2||!original.writable&&!original.configurable)throw rejectBuild();
  let started=false,invalid=false,pending=false,settled=false,restored=false,manifest,resolve;
  const settlement=new Promise(done=>{resolve=done;});
  const fail=()=>{invalid=true;try{cfg.onFailure();}catch{};return rejectBuild();};
  const fingerprint=files=>{
    if(types.isProxy(files)||!Array.isArray(files)||files.length<1||files.length>2048)throw rejectBuild();tupleArray(files,files.length);
    const directoryStat=lstatSync(cfg.directory,{bigint:true});if(!directoryStat.isDirectory()||directoryStat.isSymbolicLink()||directoryStat.dev!==inputs.identity.dev||directoryStat.ino!==inputs.identity.ino
      ||!samePhysicalPath(cfg.directory,realpathSync(cfg.directory)))throw rejectBuild();
    for(const name of readdirSyncRoot())if(!fixedInputs.has(name)&&name!=='dist')throw rejectBuild();
    const rows=[],seen=new Set();let bytes=0,metadata=128;
    for(const entry of files){tupleArray(entry,2);const name=canonicalOutput(entry[0]);
      const file=entry[1];if(!file||typeof file!=='object'||types.isProxy(file))throw rejectBuild();
      const disk=Object.getOwnPropertyDescriptor(file,'origin')?.value==='disk';
      const row=recordData(file,disk?['origin','type','inputPath']:['origin','type','contents','hash']);
      if(![0,1,4].includes(row.type)||!['disk','memory'].includes(row.origin))throw rejectBuild();
      const target=canonicalOutput((row.type===4?'dist/':'dist/browser/')+name),alias=target.toLowerCase();if(seen.has(alias))throw rejectBuild();seen.add(alias);
      let size,digest;
      if(row.origin==='memory'){
        if(types.isProxy(row.contents)||!types.isUint8Array(row.contents)||typeof row.hash!=='string')throw rejectBuild();
        size=typedByteLength.call(row.contents);if(size>33554432||size>268435456-bytes)throw rejectBuild();
        digest=sha(row.contents); // SDK hash is data only, never proof.
      }else{const expected=inputs.files.get(row.inputPath);if(!expected||expected.stat.size>BigInt(268435456-bytes))throw rejectBuild();
        const verified=verifiedDiskInput(cfg.directory,row.inputPath,inputs);size=verified.size;digest=verified.sha256;}
      if(size>268435456-bytes)throw rejectBuild();bytes+=size;
      metadata+=Buffer.byteLength(target)*6+160;if(metadata>1048576)throw rejectBuild();
      rows.push(Object.freeze({path:target,type:row.type,size,sha256:digest}));
    }
    rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);Object.freeze(rows);
    const base={schema:1,version:cfg.version,rows},text=JSON.stringify(base);
    const result=Object.freeze({...base,fingerprint:sha(Buffer.from(text))});if(Buffer.byteLength(JSON.stringify(result))>1048576)throw rejectBuild();return result;
  };
  // The input root is preexisting and only dist may be introduced by the public generator's documented clean step.
  const readdirSyncRoot=()=>readdirSync(cfg.directory);
  const wrapper=function(files,callback){
    if(started||restored)throw fail();started=true;
    try{if(typeof callback!=='function')throw rejectBuild();manifest=fingerprint(files);}catch{resolve();throw fail();}
    pending=true;let dispatched;
    try{dispatched=Reflect.apply(original.value,this,[files,callback]);if(!types.isPromise(dispatched))throw rejectBuild();}
    catch{throw fail();} // An unreturned dispatcher/callback prefix is UNKNOWN, never restored from a throw.
    void dispatched.then(()=>{pending=false;settled=true;resolve();},()=>{fail();}).catch(()=>{fail();});
    return dispatched; // SAME Promise, this/array/row/callback identities; no FS callback implementation.
  };
  const installed={...original,value:wrapper};Object.defineProperty(cfg.sdkModule,'emitFilesToDisk',installed);
  const intact=(descriptor=installed)=>{const d=Object.getOwnPropertyDescriptor(cfg.sdkModule,'emitFilesToDisk');return !!d&&d.value===descriptor.value&&d.writable===descriptor.writable&&d.enumerable===descriptor.enumerable&&d.configurable===descriptor.configurable;};
  const status=()=>{if(!intact(restored?original:installed))fail();return Object.freeze({schema:1,code:invalid?'INVALID':'OK',emitted:started,dispatchSettled:settled,pending:pending||inputs.io.size>0,restored,valid:!invalid&&settled&&!!manifest});};
  const restore=barrier=>{try{if(typeof barrier!=='function'||barrier()!==true||pending||inputs.io.size||!intact(restored?original:installed))throw rejectBuild();
    if(!restored)Object.defineProperty(cfg.sdkModule,'emitFilesToDisk',original);restored=true;}catch{throw fail();}};
  const capability={};Object.defineProperties(capability,{status:{value:status},settlement:{value:settlement},restore:{value:restore},manifest:{value:()=>manifest??null}});
  outputObservers.add(capability);return Object.freeze(capability);
}
function buildData(value) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || ![null,Object.prototype].includes(Object.getPrototypeOf(value))) throw rejectBuild();
  const keys=Reflect.ownKeys(value), result=Object.create(null);
  if(keys.some(key=>!['directory','privacyBuild'].includes(key)))throw rejectBuild();
  for(const key of keys){const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!('value'in d))throw rejectBuild();result[key]=d.value;}
  if(typeof result.directory!=='string'||!result.directory.length||result.directory.length>32768||!result.directory.isWellFormed())throw rejectBuild();
  if(keys.includes('privacyBuild')&&(result.privacyBuild!==true||keys.length!==2))throw rejectBuild();
  if(!keys.includes('privacyBuild')&&keys.length!==1)throw rejectBuild();return result;
}
export function privacyBuildWorkerMode(value){return buildData(value).privacyBuild===true?'PRIVACY':'BUSINESS';}
async function verifyPrivacyDirectory(directory) {
  requireProcessEffectsActive();if(process.versions.node!=='24.14.1')throw rejectBuild();
  if(!parentPort||privacyBuildWorkerMode(workerData)!=='PRIVACY'||workerData.directory!==directory)throw rejectBuild();
  const base=path.join(root,'reports','privacy-browser'), relative=path.relative(base,directory).split(path.sep);
  if(!path.isAbsolute(directory)||directory!==path.resolve(directory)||relative.length!==2||relative[1]!=='application'
    ||!/^\d{17}-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(relative[0]))throw rejectBuild();
  await owned(directory);
  for(const file of [root,path.join(root,'reports'),base,path.dirname(directory),directory]){
    const stat=await lstat(file);if(!stat.isDirectory()||stat.isSymbolicLink()||!samePhysicalPath(file,await realpath(file)))throw rejectBuild();
  }
}
function defaultBuildDependencies(directory) {
  const require=createRequire(path.join(directory,'package.json')), modules=path.join(directory,'node_modules')+path.sep;
  return {
    verifyDirectory:verifyPrivacyDirectory, childProcess:require('node:child_process'), workerThreads:require('node:worker_threads'), synchronize:syncBuiltinESMExports,
    diagnostic:message=>process.stderr.write(message+'\n'), onFailure:()=>{},
    loadedEsbuild:()=>Object.entries(require.cache).filter(([file])=>file.startsWith(modules)&&/[\\/]esbuild[\\/]lib[\\/]main\.js$/.test(file)).map(([,entry])=>entry.exports),
    async loadSdk(lifetime,diagnostic) {
      const inputs=await snapshotPrivacyBuildInputs(directory,diagnostic.bindInputs);if(!diagnostic.active())throw rejectBuild();
      for(const name of ['@angular-devkit/core','@angular-devkit/core/node','@angular-devkit/architect','@angular-devkit/architect/node','@angular/build'])
        if(!require.resolve(name).startsWith(modules))throw rejectBuild(); // No implicit ancestor/global SDK fallback; A7b supplies the verified copy.
      const packageFile=require.resolve('@angular/build/package.json');verifiedDiskInput(directory,packageFile,inputManifests.get(inputs));
      const packageData=JSON.parse(await readFile(packageFile,'utf8'));
      if(packageData.name!=='@angular/build'||packageData.version!=='21.2.7'||!diagnostic.active())throw rejectBuild();
      const dispatcherFile=path.join(path.dirname(packageFile),'src','tools','esbuild','utils.js');verifiedDiskInput(directory,dispatcherFile,inputManifests.get(inputs));
      diagnostic.bindObserver(createPrivacyOutputObserver({directory,sdkModule:require(dispatcherFile),inputs,version:packageData.version,onFailure:diagnostic.outputFailed}));
      const {workspaces,logging}=require('@angular-devkit/core'),{NodeJsSyncHost}=require('@angular-devkit/core/node');
      const {Architect,createBuilder}=require('@angular-devkit/architect');
      const {WorkspaceNodeModulesArchitectHost}=require('@angular-devkit/architect/node');
      const {buildApplication}=require('@angular/build');if(typeof buildApplication!=='function')throw rejectBuild();
      const {workspace}=await workspaces.readWorkspace(directory,workspaces.createWorkspaceHost(new NodeJsSyncHost()));
      if(!diagnostic.active())throw rejectBuild();
      const logger=new logging.Logger('crm052-application-build');
      logger.subscribe(entry=>{lifetime.logger(entry.level);if(['error','fatal'].includes(entry.level))diagnostic.failed();diagnostic.text(entry.message);});
      const host=new WorkspaceNodeModulesArchitectHost(workspace,directory), builder=createBuilder(lifetime.wrapExecute(buildApplication));
      host.loadBuilder=async info=>{if(info.name!=='@angular/build:application')throw rejectBuild();return builder;};
      const architect=new Architect(host);
      return {schedule:()=>architect.scheduleTarget({project:'gestion-crm',target:'build',configuration:'development'},
        {sourceMap:false,watch:false,progress:false,preserveSymlinks:true,ssr:false,prerender:false,appShell:false,outputPath:path.join(directory,'dist'),deleteOutputPath:true},{logger})};
    },
  };
}

/** Builder-only A7a. Private dependency refs are Node-test seams, never workerData/CLI commands or launch permissions. */
export function createPrivacyApplicationBuild(config, dependencies={}) {
  const cfg=buildData(config);if(cfg.privacyBuild!==true||!path.isAbsolute(cfg.directory)||cfg.directory!==path.resolve(cfg.directory))throw rejectBuild();
  if(!dependencies||types.isProxy(dependencies)||![null,Object.prototype].includes(Object.getPrototypeOf(dependencies)))throw rejectBuild();
  const extra=Object.create(null),allowed=['verifyDirectory','childProcess','workerThreads','synchronize','loadSdk','loadedEsbuild','diagnostic','onFailure','observationMs'];
  for(const key of Reflect.ownKeys(dependencies)){const d=Object.getOwnPropertyDescriptor(dependencies,key);if(!allowed.includes(key)||!d||!('value'in d))throw rejectBuild();extra[key]=d.value;}
  const dep={...defaultBuildDependencies(cfg.directory),observationMs:15000,...extra};
  if(!Number.isInteger(dep.observationMs)||dep.observationMs<1||dep.observationMs>15000)throw rejectBuild();
  for(const key of ['verifyDirectory','synchronize','loadSdk','loadedEsbuild','diagnostic','onFailure'])if(typeof dep[key]!=='function')throw rejectBuild();
  if(!dep.childProcess||!dep.workerThreads)throw rejectBuild();
  const lifetime=new FrontendBuilderLifetime(), records=[], stops=new Set();
  let code='OK',stopped=false,closed=false,creationSettled=false,scheduleAttempt=false,run,subscription,guard,nativeSealed=false,cleanupWork,closeView,outputObserver,inputSnapshot;
  let signalStop,signalDone;const stopSignal=new Promise(resolve=>{signalStop=resolve;}),settlement=new Promise(resolve=>{signalDone=resolve;});
  const fail=value=>{if(code==='OK')code=value;signalStop();try{dep.onFailure();}catch{};};
  const nativeClosed=()=>records.every(record=>!!record.handle&&record.closed);
  const nativeSummary=()=>Object.freeze({processes:records.filter(r=>r.kind==='process').length,threads:records.filter(r=>r.kind==='thread').length,
    unknown:records.filter(r=>!r.handle).length,closed:nativeSealed&&nativeClosed(),errors:records.filter(r=>r.error).length});
  const summary=()=>{const life=lifetime.snapshot(),native=nativeSummary(),shared=guard?.summary();
    return Object.freeze({schema:1,scope:'PRIVACY_BUILD_ISOLATE_OBSERVED_ONLY',code,stopped,closed,
      complete:closed&&code==='OK'&&!stopped&&life.outputs>0&&life.jobOutputs>0&&life.terminalSuccess&&!life.producerFailed&&!life.loggerErrors
        &&life.closeVerified&&native.closed&&native.errors===0&&shared?.closed===true&&shared.errors===0,
      outputs:Math.min(65535,life.outputs),jobOutputs:Math.min(65535,life.jobOutputs),loggerErrors:Math.min(65535,life.loggerErrors),
      iteratorClosed:life.iteratorClosed,jobClosed:life.jobClosed,creationSettled,native});};
  const bounded=async(work,ms)=>{let timer;try{return await Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(rejectBuild()),Math.max(1,ms));})]);}finally{clearTimeout(timer);}};
  const installStrict=()=>{
    const cp=dep.childProcess,threads=dep.workerThreads,spawn=cp.spawn,Worker=threads.Worker;
    const before=kind=>{if(nativeSealed||code!=='OK'||records.length>=128){fail('NATIVE_ADMISSION');throw rejectBuild();}
      let resolve;const record={kind,handle:null,closed:false,error:false,done:new Promise(done=>{resolve=done;})};record.resolve=resolve;records.push(record);return record;};
    const listenOnce=(record,handle,event,callback)=>{
      try{handle.once(event,callback);}catch{record.error=true;fail('NATIVE_OBSERVER');
        // A throwing SDK hook cannot erase the retained genuine Node emitter. Observe its actual event without clearing the error.
        try{if(!(handle instanceof EventEmitter))return;const listener=(...args)=>{EventEmitter.prototype.removeListener.call(handle,event,listener);callback(...args);};
          EventEmitter.prototype.on.call(handle,event,listener);}catch{record.error=true;}
      }
    };
    const watch=(record,handle,event)=>{record.handle=handle;
      listenOnce(record,handle,'error',()=>{record.error=true;fail('NATIVE_ERROR');});
      listenOnce(record,handle,event,()=>{record.closed=true;record.resolve();});return handle;};
    cp.spawn=function(...args){const record=before('process');try{record.handle=Reflect.apply(spawn,this,args);return watch(record,record.handle,'close');}
      catch{record.error=true;fail(record.handle?'NATIVE_OBSERVER':'NATIVE_UNKNOWN');throw rejectBuild();}};
    threads.Worker=class extends Worker{constructor(...args){const record=before('thread');try{super(...args);record.handle=this;watch(record,this,'exit');}
      catch{record.error=true;fail(record.handle?'NATIVE_OBSERVER':'NATIVE_UNKNOWN');throw rejectBuild();}}};
    guard=installFrontendNativeGuard(cp,threads,dep.synchronize);
    const guardedSpawn=cp.spawn,GuardedWorker=threads.Worker;
    cp.spawn=function(...args){try{if(nativeSealed||code!=='OK')throw rejectBuild();return Reflect.apply(guardedSpawn,this,args);}
      catch{fail('NATIVE_CALL');throw rejectBuild();}};
    threads.Worker=class extends GuardedWorker{constructor(...args){try{if(nativeSealed||code!=='OK')throw rejectBuild();super(...args);}
      catch{fail('NATIVE_CALL');throw rejectBuild();}}};
    for(const key of ['exec','execFile','fork','spawnSync','execSync','execFileSync']){const blocked=cp[key];cp[key]=function(...args){fail('NATIVE_ADMISSION');return Reflect.apply(blocked,this,args);};}
    dep.synchronize(); // Keep both guards sealed until this isolate exits, including after a timeout or terminal metadata.
  };
  const diagnostic={failed:()=>{fail('LOGGER');signalStop();},text:message=>{try{if(typeof message!=='string')throw rejectBuild();dep.diagnostic(message);}catch{fail('DIAGNOSTIC');}},
    active:()=>!stopped&&code==='OK',bindInputs:inputs=>{if(inputSnapshot||!inputManifests.has(inputs))throw rejectBuild();inputSnapshot=inputs;},outputFailed:()=>fail('OUTPUT_MANIFEST'),bindObserver:observer=>{
      if(outputObserver||!outputObservers.has(observer))throw rejectBuild();outputObserver=observer;
    }};
  const creation=Promise.resolve().then(async()=>{
    if(stopped)return;await dep.verifyDirectory(cfg.directory);if(stopped)return;installStrict();
    const sdk=await dep.loadSdk(lifetime,diagnostic);if(stopped||code!=='OK')return;
    scheduleAttempt=true;run=await sdk.schedule();subscription=lifetime.observeJob(run.output);
  }).catch(()=>{fail(scheduleAttempt&&!run?'SCHEDULE_UNKNOWN':'PREPARATION');}).finally(()=>{creationSettled=true;});
  let stopWork;
  const stopRun=()=>stopWork??=Promise.resolve().then(()=>run.stop()).catch(()=>{fail('STOP');});
  const stopSdk=async deadline=>{let loaded;try{loaded=dep.loadedEsbuild();if(!Array.isArray(loaded)||loaded.length>128)throw rejectBuild();}catch{fail('SDK_STOP');return;}
    const work=[];for(const sdk of loaded)if(!stops.has(sdk)){stops.add(sdk);try{if(typeof sdk?.stop!=='function')throw rejectBuild();work.push(Promise.resolve(sdk.stop()).catch(()=>{fail('SDK_STOP');}));}catch{fail('SDK_STOP');}}
    const all=Promise.all(work);try{await bounded(all,deadline-Date.now());}catch{fail('SDK_STOP_TIMEOUT');}return all;};
  const beginCleanup=cancel=>{
    if(cleanupWork)return;if(cancel)stopped=true;lifetime.seal();signalStop();
    cleanupWork=(async()=>{
      const deadline=Date.now()+dep.observationMs;
      try{await bounded(creation,deadline-Date.now());}catch{fail('CREATION_TIMEOUT');}
      if(run){try{await lifetime.awaitStopReady(Math.max(1,deadline-Date.now()));}catch{fail('STOP_READY');}
        try{await bounded(stopRun(),deadline-Date.now());}catch{fail('STOP_TIMEOUT');}}
      // Attempt independent SDK/native cleanup even when creator/job/stop observation failed or timed out.
      const sdkClosing=stopSdk(deadline);nativeSealed=true;
      try{await guard?.drain(Math.max(1,deadline-Date.now()));}catch{fail('NATIVE_TIMEOUT');}
      await creation;
      if(scheduleAttempt&&!run)await new Promise(()=>{}); // Unreturned job is UNKNOWN, not a zero-effect bootstrap.
      if(run){try{await lifetime.awaitStopReady(dep.observationMs);}catch{fail('STOP_READY');}await stopRun();
        await lifetime.finished.promise;await lifetime.jobFinished.promise;try{await lifetime.awaitClosed(dep.observationMs);}catch{fail('PRODUCER_CLOSE');}}
      await sdkClosing;await stopSdk(Date.now()+dep.observationMs);
      await Promise.all(records.map(record=>record.done)); // Real CP.close/Worker.exit refs; an unreturned native factory never resolves.
      try{const s=await guard?.drain(1);if(guard&&(!s.closed||s.errors))fail('NATIVE');}catch{fail('NATIVE');}
      try{subscription?.unsubscribe();lifetime.restore();}catch{fail('RESTORE');}
      const life=lifetime.snapshot();if(run&&(life.producerFailed||life.loggerErrors||!life.outputs||!life.jobOutputs||!life.terminalSuccess))fail('PRODUCER');
      await inputSnapshot?.awaitClosed();
      if(outputObserver){if(outputObserver.status().pending)await outputObserver.settlement;
        try{outputObserver.restore(()=>creationSettled&&nativeClosed()&&(!run||life.iteratorClosed&&life.jobClosed));}
        catch{fail('OUTPUT_RESTORE');await new Promise(()=>{});}}
      if(!nativeClosed())return;closed=true;signalDone();
    })().catch(()=>{fail('CLOSE');});
    void cleanupWork.catch(()=>{});
  };
  void creation.then(async()=>{if(run&&!stopped&&code==='OK')await Promise.race([lifetime.jobFinished.promise,stopSignal]);beginCleanup(false);}).catch(()=>{fail('BUILD');beginCleanup(false);});
  const close=()=>{if(!closed){stopped=true;signalStop();}beginCleanup(true);
    return closeView??=bounded(settlement,dep.observationMs).then(summary,()=>{fail('CLOSE_TIMEOUT');return summary();});};
  const outputManifest=()=>{if(!closed||!outputObserver)return null;const s=outputObserver.status();return s.valid&&s.restored?outputObserver.manifest():null;};
  const capability={};Object.defineProperties(capability,{ready:{value:creation},settlement:{value:settlement},close:{value:close},summary:{value:summary},outputManifest:{value:outputManifest}});return Object.freeze(capability);
}

async function runBusinessBuild() {
let run, subscription, stopping, completed = false,stopRequested=false,resolveStop;
const stopped=new Promise(resolve=>{resolveStop=resolve;});
const stop = () => run?(stopping ??= (async () => { await run.stop(); subscription?.unsubscribe(); })()):Promise.resolve();
parentPort.on('message', value => { if (value === 'STOP'){stopRequested=true;resolveStop();void stop().catch(() => {});} });
try {
  const require = createRequire(path.join(workerData.directory, 'package.json'));
  const { workspaces, logging } = require('@angular-devkit/core');
  const { NodeJsSyncHost } = require('@angular-devkit/core/node');
  const { Architect } = require('@angular-devkit/architect');
  const { WorkspaceNodeModulesArchitectHost } = require('@angular-devkit/architect/node');
  const { workspace } = await workspaces.readWorkspace(workerData.directory, workspaces.createWorkspaceHost(new NodeJsSyncHost()));
  const logger = new logging.Logger('crm054-build');
  logger.subscribe(entry => { if (['warn', 'error', 'fatal'].includes(entry.level)) process.stderr.write(entry.message + '\n'); });
  const architect = new Architect(new WorkspaceNodeModulesArchitectHost(workspace, workerData.directory));
  run = await architect.scheduleTarget({ project: 'gestion-crm', target: 'build', configuration: 'development' },
    { sourceMap: false, progress: false, outputPath: path.join(workerData.directory, 'dist'), deleteOutputPath: true }, { logger });
  if(stopRequested){await stop();throw new Error('BUSINESS_ANGULAR_BUILD_CANCELLED');}
  const result = await Promise.race([run.result,stopped.then(()=>{throw new Error('BUSINESS_ANGULAR_BUILD_CANCELLED');})]);
  if (!result.success || stopRequested) throw new Error('BUSINESS_ANGULAR_BUILD_FAILED');
  completed = true;
} catch { completed = false; }
finally {
  try { await stop(); } catch { completed = false; }
  parentPort.postMessage({ schema: 1, complete: completed, stopped: true }); parentPort.close();
}
}

if(parentPort){
  let mode;try{mode=privacyBuildWorkerMode(workerData);}catch{parentPort.postMessage({schema:1,scope:'PRIVACY_BUILD_ISOLATE_OBSERVED_ONLY',complete:false,closed:true,code:'ADMISSION'});parentPort.close();process.exitCode=1;}
  if(mode==='BUSINESS')await runBusinessBuild();
  if(mode==='PRIVACY'){
    let build,queuedStop=false;const hold=setInterval(()=>{},1000);
    parentPort.on('message',message=>{queuedStop=true;if(message!=='STOP')process.exitCode=1;void build?.close();});
    try{build=createPrivacyApplicationBuild(workerData,{onFailure:()=>{process.exitCode=1;}});if(queuedStop)void build.close();
      await build.settlement;const state=build.summary(),producerManifest=build.outputManifest();
      const complete=state.complete&&producerManifest!==null;parentPort.postMessage({...state,complete,producerManifest});if(!complete)process.exitCode=1;parentPort.close();clearInterval(hold);
    }catch{
      process.exitCode=1;
      if(!build||build.summary().closed){parentPort.close();clearInterval(hold);} // Synchronous admission has not crossed any creator; known settled failure may exit.
      else await new Promise(()=>{}); // Referenced timer retains unconfirmed prefixes; no EOF/END manufactured.
    }
  }
}
