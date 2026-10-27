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
const inputManifests=new WeakMap(),snapshotOwners=new WeakSet(),outputObservers=new WeakSet();
const typedByteLength=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get;
const fixedInputs=new Set(['angular.json','package.json','package-lock.json','tsconfig.json','tsconfig.app.json','src','public','node_modules']);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const nativeOutputWindows=process.platform==='win32'; // Trusted runtime, never workerData/CLI/dependency selection.
const outputFailures=new WeakSet();
const outputReasons=new Set(['OUTPUT_ROWS_SHAPE','OUTPUT_ROOT','OUTPUT_KEY','PATH_BOUND','FILE_RECORD','FILE_TYPE','MEMORY_CONTENTS','MEMORY_SIZE','MEMORY_HASH','DISK_INPUT','OUTPUT_BYTES','FINGERPRINT_IO','ALIAS','METADATA_LIMIT','OUTPUT_CALLBACK','OUTPUT_REENTRY','OUTPUT_DISPATCH','OUTPUT_OBSERVER','OUTPUT_RESTORE','UNKNOWN']);
// Negative-only metadata. Never read message/cause/name or invoke stack accessors/formatters.
const buildStages=new Set(['SETUP','VERIFY','INSTALL_GUARD','INPUT_SNAPSHOT','SDK_RESOLVE','DISPATCHER','WORKSPACE','TARGET_SCHEDULE','GENERATOR','JOB','LOGGER','OUTPUT_FINGERPRINT','NATIVE','CLEANUP']);
const errorClasses=new Map([[Error.prototype,'Error'],[TypeError.prototype,'TypeError'],[RangeError.prototype,'RangeError'],[SyntaxError.prototype,'SyntaxError'],[AggregateError.prototype,'AggregateError']]);
const errorCodes=new Set(['ENOENT','EACCES','EPERM','EEXIST','ENOTDIR','EISDIR','ELOOP','EMFILE','ENFILE','ENOMEM','ENOSPC','EINVAL','EIO','EBADF','ETIMEDOUT','ECONNRESET','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_REQUIRE_ESM','ERR_WORKER_INIT_FAILED','ERR_WORKER_OUT_OF_MEMORY','ERR_INVALID_ARG_TYPE']);
const diagnosticScripts=new Set(['qa-business-browser-build.mjs','qa-privacy-frontend-lifecycle.mjs','qa-privacy-frontend-native.mjs','qa-runtime.mjs','qa-process-effects.mjs','qa-path-identity.mjs'].map(name=>path.join(root,'scripts',name)));
function buildDiagnostics(directory) {
  let stage='SETUP',incident=null,exception=null,verified=false,inputs,outputGuard;
  const own=(value,key)=>{const d=Object.getOwnPropertyDescriptor(value,key);return d&&'value'in d?d.value:undefined;};
  const frames=error=>{
    const stack=own(error,'stack'),result=[];if(typeof stack!=='string'||stack.length>65536)return Object.freeze(result);
    let start=stack.indexOf('\n')+1;
    for(let count=0;start>0&&start<stack.length&&count<64&&result.length<4;count++){
      const end=stack.indexOf('\n',start),line=stack.slice(start,end<0?stack.length:end);start=end<0?0:end+1;if(line.length>2048)continue;
      const match=/^\s+at (?:[^()\r\n]{1,256} \()?([^()\r\n]+):([0-9]{1,7}):([0-9]{1,7})\)?$/.exec(line);if(!match)continue;
      let file=match[1];try{if(file.startsWith('file:///')){file=decodeURIComponent(file.slice(7));if(path.sep==='\\'&&/^\/[a-zA-Z]:\//.test(file))file=file.slice(1);}
        const normalized=file.replaceAll('/',path.sep);if(!path.isAbsolute(normalized)||normalized!==path.resolve(normalized))continue;
        let relative;if(diagnosticScripts.has(normalized))relative='scripts/'+path.basename(normalized);
        else if(verified&&inputs?.complete&&inputs.files.has(normalized)&&normalized.startsWith(path.join(directory,'node_modules')+path.sep))relative=path.relative(directory,normalized).replaceAll(path.sep,'/');
        else continue;
        if(relative.length>512||Buffer.byteLength(relative)>512||canonicalOutput(relative)!==relative||!relative.endsWith('.js')&&!relative.endsWith('.mjs')&&!relative.endsWith('.cjs')&&!relative.endsWith('.ts'))continue;
        const row=Number(match[2]),column=Number(match[3]);if(row<1||column<1)continue;result.push(Object.freeze({path:relative,line:row,column}));
      }catch{/* Unavailable location is UNKNOWN, never a fallback to raw stack/path. */}
    }return Object.freeze(result);
  };
  const record=(at,level,error)=>{
    let errorClass='UNKNOWN',errorCode='UNKNOWN',locations=Object.freeze([]);
    try{if(error&&!types.isProxy(error)&&types.isNativeError(error)){errorClass=errorClasses.get(Object.getPrototypeOf(error))??'UNKNOWN';
      const code=own(error,'code');if(typeof code==='string'&&code.length<=64&&errorCodes.has(code))errorCode=code;locations=frames(error);}}
    catch{/* Metadata inspection never replaces the original failure. */}
    return Object.freeze({stage:buildStages.has(at)?at:'SETUP',level:['warn','error','fatal'].includes(level)?level:'UNKNOWN',errorClass,errorCode,frames:locations});
  };
  return Object.freeze({stage(value){if(!buildStages.has(value))throw rejectBuild();stage=value;},verified(){verified=true;},inputs(value){inputs=inputManifests.get(value);},
    incident(level,at=stage){if(!incident)incident=record(at,level);},exception(error,at=stage){if(!exception)exception=record(at,'UNKNOWN',error);},
    output(value){if(!outputGuard&&outputFailures.has(value))outputGuard=value;},
    snapshot:()=>Object.freeze({schema:1,incident,exception,...(outputGuard?{outputGuard}:{})})});
}
function canonicalOutput(value) {
  if(typeof value!=='string'||!value.length||value.length>1024||!value.isWellFormed()||Buffer.byteLength(value)>1024
    ||value!==value.normalize('NFC')||path.posix.isAbsolute(value)||/[\\:%?#<>"|*\x00-\x1f\x7f]/.test(value)
    ||value.split('/').some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))throw rejectBuild();
  return value;
}
function producerKey(key,check,checked) {
  check('OUTPUT_KEY',typeof key==='string');check('PATH_BOUND',key.length<=1024&&Buffer.byteLength(key)<=1024);
  check('OUTPUT_KEY',!key.includes('\\')||nativeOutputWindows&&!key.includes('/'));
  return checked('OUTPUT_KEY',()=>canonicalOutput(nativeOutputWindows?key.replaceAll('\\','/'):key));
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

const snapshotIO=Object.freeze({owned,lstat,realpath,readdir,open,allocate:()=>Buffer.allocUnsafe(65536)});
/** Known verified COPY before SDK execution, not an allowlist of generated output. Contents are never retained.
 * Function-reference IO seam only; substituted IO never creates an SDK-authoritative input manifest. */
export function snapshotPrivacyBuildInputs(directory,retain=()=>{},dependencies={}) {
  return snapshotWithDependencies(directory,retain,dependencies,()=>true);
}
function snapshotWithDependencies(directory,retain,dependencies,active) {
  const data=recordData(dependencies,Reflect.ownKeys(dependencies));
  if(Reflect.ownKeys(data).some(key=>key!=='io'))throw rejectBuild();
  const custom=data.io===undefined?{}:recordData(data.io,Reflect.ownKeys(data.io));
  if(Reflect.ownKeys(custom).some(key=>!Object.hasOwn(snapshotIO,key)||typeof custom[key]!=='function'))throw rejectBuild();
  return snapshotBuildInputs(directory,retain,{...snapshotIO,...custom},data.io===undefined,active);
}
async function snapshotBuildInputs(directory,retain,fs,trusted,active) {
  const files=new Map(),aliases=new Set();let entries=0,bytes=0,settledFiles=0;
  const state={directory,files,identity:null,io:new Set(),finished:false,complete:false,promise:null,resolve:null};
  const jobs=new Set();let firstError,failed=false;
  const fail=error=>{if(!failed){failed=true;firstError=error;}};
  const check=()=>{if(!failed&&!active())fail(rejectBuild());if(failed)throw firstError;};
  // One producer, no per-directory pool or promise for every input. Metadata takes the same window as hashing.
  const capacity=async()=>{check();while(jobs.size>=16){await Promise.race(jobs);check();}check();};
  const pending=()=>!state.finished||state.io.size>0;
  const notify=()=>{if(!pending()&&state.resolve){state.resolve();state.resolve=null;state.promise=null;}};
  const capability={};Object.defineProperties(capability,{status:{value:()=>Object.freeze({files:settledFiles,entries,bytes,pending:pending(),complete:state.complete})},
    inventory:{value:()=>Object.freeze([...files].map(([file,row])=>Object.freeze({file,sha256:row?.sha256??null,
      dev:row?.stat.dev??null,ino:row?.stat.ino??null,size:row?.stat.size??null,mtimeNs:row?.stat.mtimeNs??null,ctimeNs:row?.stat.ctimeNs??null})))},
    awaitClosed:{value:()=>pending()?(state.promise??=new Promise(resolve=>{state.resolve=resolve;})):Promise.resolve()}});
  snapshotOwners.add(capability);if(trusted)inputManifests.set(capability,state);Object.freeze(capability);
  const hashFile=async(file,before)=>{
    const io={handle:null};state.io.add(io);let handle,row,closed=false;
    try{
      try{io.handle=handle=await fs.open(file,'r');}catch(error){if(fs.open===snapshotIO.open)state.io.delete(io);throw error;}
      if(!handle||!sameFile(before,safeStat(await handle.stat({bigint:true}))))throw rejectBuild();
      const hash=createHash('sha256'),scratch=fs.allocate(65536,file); // Credit and accepted same-FD stat precede allocation/read.
      if(!Buffer.isBuffer(scratch)||scratch.length!==65536)throw rejectBuild();
      for(let position=0;position<Number(before.size);){
        const length=Math.min(scratch.length,Number(before.size)-position),result=await handle.read(scratch,0,length,position);
        if(!Number.isInteger(result.bytesRead)||result.bytesRead<1||result.bytesRead>length)throw rejectBuild();
        position+=result.bytesRead;hash.update(scratch.subarray(0,result.bytesRead));
      }
      if(!sameFile(before,safeStat(await handle.stat({bigint:true}))))throw rejectBuild();
      row=Object.freeze({stat:before,sha256:hash.digest('hex')});
    }catch(error){fail(error);}
    finally{if(handle){try{await handle.close();closed=true;state.io.delete(io);notify();}catch(error){fail(error);}}} // Failed/unreturned close keeps the ORIGINAL ref, even after external cleanup.
    if(row&&closed)try{
      if(!sameFile(before,safeStat(await fs.lstat(file,{bigint:true}))))throw rejectBuild();
      // Fill the reserved DFS slot; completion order never changes Map insertion order.
      files.set(file,row);settledFiles++;
    }catch(error){fail(error);}
  };
  try {
  if(typeof retain!=='function')throw rejectBuild();retain(capability); // Owner keeps the input creator before any IO/await.
  check();await fs.owned(directory);check();const base=await fs.lstat(directory,{bigint:true});check();
  if(!base.isDirectory()||base.isSymbolicLink()||!samePhysicalPath(directory,await fs.realpath(directory)))throw rejectBuild();check();
  const walk=async(folder,depth)=>{
    check();if(depth>64)throw rejectBuild();await capacity();check();
    const children=await fs.readdir(folder,{withFileTypes:true});check();
    for(const entry of children){
      await capacity();check();
      if(++entries>100000||entry.name.startsWith('.env')||['.bin','.cache','.vite'].includes(entry.name))throw rejectBuild();
      if(depth===0&&!fixedInputs.has(entry.name))throw rejectBuild();
      const file=path.join(folder,entry.name),alias=file.toLowerCase();if(aliases.has(alias))throw rejectBuild();aliases.add(alias);
      const before=await fs.lstat(file,{bigint:true});check();if(before.isSymbolicLink()||!samePhysicalPath(file,await fs.realpath(file)))throw rejectBuild();check();
      if(before.isDirectory()){await walk(file,depth+1);continue;}safeStat(before);
      if(before.size>2147483648n||Number(before.size)>2147483648-bytes)throw rejectBuild();bytes+=Number(before.size);
      files.set(file,null);const job=hashFile(file,before);jobs.add(job);void job.then(()=>jobs.delete(job));
    }
  };
  await walk(directory,0);
  await Promise.all(jobs);check();
  const after=await fs.lstat(directory,{bigint:true});check();if(after.dev!==base.dev||after.ino!==base.ino||after.isSymbolicLink())throw rejectBuild();
  state.identity=base;state.complete=true;return capability;
  }catch(error){fail(error);await Promise.all(jobs);throw firstError;}
  finally{state.finished=true;notify();}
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
  let started=false,invalid=false,pending=false,settled=false,restored=false,manifest,resolve,failure=null,rowIndex=null,rowType='UNKNOWN',count=null;
  const settlement=new Promise(done=>{resolve=done;});
  const remember=reason=>{if(!failure){failure=Object.freeze({reason:outputReasons.has(reason)?reason:'UNKNOWN',rowIndex,type:rowType,count});outputFailures.add(failure);}return failure;};
  const check=(reason,condition)=>{if(!condition){remember(reason);throw rejectBuild();}};
  const checked=(reason,work)=>{try{return work();}catch(error){remember(reason);throw error;}};
  const fail=(...errors)=>{invalid=true;remember('UNKNOWN');try{cfg.onFailure(errors[0],failure);}catch{};return rejectBuild();};
  const fingerprint=files=>{
    check('OUTPUT_ROWS_SHAPE',!types.isProxy(files)&&Array.isArray(files));
    if(files.length>=1&&files.length<=2048)count=files.length;check('OUTPUT_ROWS_SHAPE',count!==null);checked('OUTPUT_ROWS_SHAPE',()=>tupleArray(files,count));
    const directoryStat=checked('FINGERPRINT_IO',()=>lstatSync(cfg.directory,{bigint:true}));
    check('OUTPUT_ROOT',directoryStat.isDirectory()&&!directoryStat.isSymbolicLink()&&directoryStat.dev===inputs.identity.dev&&directoryStat.ino===inputs.identity.ino
      &&samePhysicalPath(cfg.directory,checked('FINGERPRINT_IO',()=>realpathSync(cfg.directory))));
    for(const name of checked('FINGERPRINT_IO',readdirSyncRoot))check('OUTPUT_ROOT',fixedInputs.has(name)||name==='dist');
    const rows=[],seen=new Set();let bytes=0,metadata=128;
    for(let index=0;index<count;index++){rowIndex=index;rowType='UNKNOWN';const entry=files[index];checked('OUTPUT_ROWS_SHAPE',()=>tupleArray(entry,2));
      // Only the private SDK KEY has a native dialect. Never rewrite the row or a writer/HTTP argument.
      const name=producerKey(entry[0],check,checked);
      const file=entry[1];check('FILE_RECORD',!!file&&typeof file==='object'&&!types.isProxy(file));
      const typeDescriptor=Object.getOwnPropertyDescriptor(file,'type');if(typeDescriptor&&'value'in typeDescriptor&&[0,1,2,3,4].includes(typeDescriptor.value))rowType=typeDescriptor.value;
      const disk=Object.getOwnPropertyDescriptor(file,'origin')?.value==='disk';
      const row=checked('FILE_RECORD',()=>recordData(file,disk?['origin','type','inputPath']:['origin','type','contents','hash']));
      check('FILE_RECORD',['disk','memory'].includes(row.origin));check('FILE_TYPE',[0,1,4].includes(row.type));
      const target=checked('PATH_BOUND',()=>canonicalOutput((row.type===4?'dist/':'dist/browser/')+name)),alias=target.toLowerCase();check('ALIAS',!seen.has(alias));seen.add(alias);
      let size,digest;
      if(row.origin==='memory'){
        check('MEMORY_CONTENTS',!types.isProxy(row.contents)&&types.isUint8Array(row.contents));check('FILE_RECORD',typeof row.hash==='string');
        size=checked('MEMORY_CONTENTS',()=>typedByteLength.call(row.contents));check('MEMORY_SIZE',size<=33554432);check('OUTPUT_BYTES',size<=268435456-bytes);
        digest=checked('MEMORY_HASH',()=>sha(row.contents)); // SDK hash is data only, never proof.
      }else{const expected=inputs.files.get(row.inputPath);check('DISK_INPUT',!!expected);check('OUTPUT_BYTES',expected.stat.size<=BigInt(268435456-bytes));
        const verified=checked('DISK_INPUT',()=>verifiedDiskInput(cfg.directory,row.inputPath,inputs));size=verified.size;digest=verified.sha256;}
      check('OUTPUT_BYTES',size<=268435456-bytes);bytes+=size;
      metadata+=Buffer.byteLength(target)*6+160;check('METADATA_LIMIT',metadata<=1048576);
      rows.push(Object.freeze({path:target,type:row.type,size,sha256:digest}));
    }
    rowIndex=null;rowType='UNKNOWN';
    rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);Object.freeze(rows);
    const base={schema:1,version:cfg.version,rows},text=JSON.stringify(base);
    const result=Object.freeze({...base,fingerprint:sha(Buffer.from(text))});check('METADATA_LIMIT',Buffer.byteLength(JSON.stringify(result))<=1048576);return result;
  };
  // The input root is preexisting and only dist may be introduced by the public generator's documented clean step.
  const readdirSyncRoot=()=>readdirSync(cfg.directory);
  const wrapper=function(files,callback){
    if(started||restored){remember('OUTPUT_REENTRY');throw fail();}started=true;
    try{check('OUTPUT_CALLBACK',typeof callback==='function');manifest=fingerprint(files);}catch(error){resolve();throw fail(error);}
    pending=true;let dispatched;
    try{dispatched=checked('OUTPUT_DISPATCH',()=>Reflect.apply(original.value,this,[files,callback]));check('OUTPUT_DISPATCH',types.isPromise(dispatched));}
    catch(error){throw fail(error);} // An unreturned dispatcher/callback prefix is UNKNOWN, never restored from a throw.
    void dispatched.then(()=>{pending=false;settled=true;resolve();},error=>{remember('OUTPUT_DISPATCH');fail(error);}).catch(error=>{remember('OUTPUT_DISPATCH');fail(error);});
    return dispatched; // SAME Promise, this/array/row/callback identities; no FS callback implementation.
  };
  const installed={...original,value:wrapper};Object.defineProperty(cfg.sdkModule,'emitFilesToDisk',installed);
  const intact=(descriptor=installed)=>{const d=Object.getOwnPropertyDescriptor(cfg.sdkModule,'emitFilesToDisk');return !!d&&d.value===descriptor.value&&d.writable===descriptor.writable&&d.enumerable===descriptor.enumerable&&d.configurable===descriptor.configurable;};
  const status=()=>{if(!intact(restored?original:installed)){remember('OUTPUT_OBSERVER');fail();}return Object.freeze({schema:1,code:invalid?'INVALID':'OK',emitted:started,dispatchSettled:settled,pending:pending||inputs.io.size>0,restored,valid:!invalid&&settled&&!!manifest});};
  const restore=barrier=>{try{if(typeof barrier!=='function'||barrier()!==true||pending||inputs.io.size||!intact(restored?original:installed))throw rejectBuild();
    if(!restored)Object.defineProperty(cfg.sdkModule,'emitFilesToDisk',original);restored=true;}catch(error){remember('OUTPUT_RESTORE');throw fail(error);}};
  const capability={};Object.defineProperties(capability,{status:{value:status},settlement:{value:settlement},restore:{value:restore},manifest:{value:()=>manifest??null},failure:{value:()=>failure}});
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
      diagnostic.stage('INPUT_SNAPSHOT');
      const inputs=await diagnostic.snapshotInputs();if(!diagnostic.active())throw rejectBuild();
      diagnostic.stage('SDK_RESOLVE');
      for(const name of ['@angular-devkit/core','@angular-devkit/core/node','@angular-devkit/architect','@angular-devkit/architect/node','@angular/build'])
        if(!require.resolve(name).startsWith(modules))throw rejectBuild(); // No implicit ancestor/global SDK fallback; A7b supplies the verified copy.
      const packageFile=require.resolve('@angular/build/package.json');verifiedDiskInput(directory,packageFile,inputManifests.get(inputs));
      const packageData=JSON.parse(await readFile(packageFile,'utf8'));
      if(packageData.name!=='@angular/build'||packageData.version!=='21.2.7'||!diagnostic.active())throw rejectBuild();
      diagnostic.stage('DISPATCHER');const dispatcherFile=path.join(path.dirname(packageFile),'src','tools','esbuild','utils.js');verifiedDiskInput(directory,dispatcherFile,inputManifests.get(inputs));
      diagnostic.bindObserver(createPrivacyOutputObserver({directory,sdkModule:require(dispatcherFile),inputs,version:packageData.version,onFailure:diagnostic.outputFailed}));
      diagnostic.stage('SDK_RESOLVE');const {workspaces,logging}=require('@angular-devkit/core'),{NodeJsSyncHost}=require('@angular-devkit/core/node');
      const {Architect,createBuilder}=require('@angular-devkit/architect');
      const {WorkspaceNodeModulesArchitectHost}=require('@angular-devkit/architect/node');
      const {buildApplication}=require('@angular/build');if(typeof buildApplication!=='function')throw rejectBuild();
      diagnostic.stage('WORKSPACE');const {workspace}=await workspaces.readWorkspace(directory,workspaces.createWorkspaceHost(new NodeJsSyncHost()));
      if(!diagnostic.active())throw rejectBuild();
      const logger=new logging.Logger('crm052-application-build');
      logger.subscribe(entry=>{diagnostic.logger(entry);lifetime.logger(entry.level);if(['error','fatal'].includes(entry.level))diagnostic.failed();diagnostic.text(entry.message);});
      const host=new WorkspaceNodeModulesArchitectHost(workspace,directory), builder=createBuilder(lifetime.wrapExecute(diagnostic.wrapGenerator(buildApplication)));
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
  const lifetime=new FrontendBuilderLifetime(), records=[], stops=new Set(),telemetry=buildDiagnostics(cfg.directory);
  let code='OK',stopped=false,closed=false,creationSettled=false,scheduleAttempt=false,run,subscription,guard,nativeSealed=false,cleanupWork,closeView,outputObserver,inputSnapshot;
  let signalStop,signalDone;const stopSignal=new Promise(resolve=>{signalStop=resolve;}),settlement=new Promise(resolve=>{signalDone=resolve;});
  const fail=(value,...errors)=>{telemetry.incident('error');if(errors.length)telemetry.exception(errors[0]);if(code==='OK')code=value;signalStop();try{dep.onFailure();}catch{};};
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
      try{handle.once(event,callback);}catch(error){record.error=true;telemetry.exception(error,'NATIVE');fail('NATIVE_OBSERVER');
        // A throwing SDK hook cannot erase the retained genuine Node emitter. Observe its actual event without clearing the error.
        try{if(!(handle instanceof EventEmitter))return;const listener=(...args)=>{EventEmitter.prototype.removeListener.call(handle,event,listener);callback(...args);};
          EventEmitter.prototype.on.call(handle,event,listener);}catch{record.error=true;}
      }
    };
    const watch=(record,handle,event)=>{record.handle=handle;
      listenOnce(record,handle,'error',error=>{record.error=true;telemetry.exception(error,'NATIVE');fail('NATIVE_ERROR');});
      listenOnce(record,handle,event,()=>{record.closed=true;record.resolve();});return handle;};
    cp.spawn=function(...args){const record=before('process');try{record.handle=Reflect.apply(spawn,this,args);return watch(record,record.handle,'close');}
      catch(error){record.error=true;telemetry.exception(error,'NATIVE');fail(record.handle?'NATIVE_OBSERVER':'NATIVE_UNKNOWN');throw rejectBuild();}};
    threads.Worker=class extends Worker{constructor(...args){const record=before('thread');try{super(...args);record.handle=this;watch(record,this,'exit');}
      catch(error){record.error=true;telemetry.exception(error,'NATIVE');fail(record.handle?'NATIVE_OBSERVER':'NATIVE_UNKNOWN');throw rejectBuild();}}};
    guard=installFrontendNativeGuard(cp,threads,dep.synchronize);
    const guardedSpawn=cp.spawn,GuardedWorker=threads.Worker;
    cp.spawn=function(...args){try{if(nativeSealed||code!=='OK')throw rejectBuild();return Reflect.apply(guardedSpawn,this,args);}
      catch(error){telemetry.exception(error,'NATIVE');fail('NATIVE_CALL');throw rejectBuild();}};
    threads.Worker=class extends GuardedWorker{constructor(...args){try{if(nativeSealed||code!=='OK')throw rejectBuild();super(...args);}
      catch(error){telemetry.exception(error,'NATIVE');fail('NATIVE_CALL');throw rejectBuild();}}};
    for(const key of ['exec','execFile','fork','spawnSync','execSync','execFileSync']){const blocked=cp[key];cp[key]=function(...args){fail('NATIVE_ADMISSION');return Reflect.apply(blocked,this,args);};}
    dep.synchronize(); // Keep both guards sealed until this isolate exits, including after a timeout or terminal metadata.
  };
  const diagnostic={snapshotInputs:(dependencies={})=>snapshotWithDependencies(cfg.directory,diagnostic.bindInputs,dependencies,diagnostic.active),
    stage:telemetry.stage,logger:entry=>{if(entry&&typeof entry==='object'&&!types.isProxy(entry)){const d=Object.getOwnPropertyDescriptor(entry,'level');
      if(d&&'value'in d&&['warn','error','fatal'].includes(d.value))telemetry.incident(d.value,'LOGGER');}},
    wrapGenerator:execute=>async function*(...args){telemetry.stage('GENERATOR');try{yield* execute(...args);}catch(error){telemetry.exception(error,'GENERATOR');throw error;}},
    failed:()=>{telemetry.incident('error','LOGGER');fail('LOGGER');signalStop();},text:message=>{try{if(typeof message!=='string')throw rejectBuild();dep.diagnostic(message);}catch(error){fail('DIAGNOSTIC',error);}},
    active:()=>!stopped&&code==='OK',bindInputs:inputs=>{if(inputSnapshot||!snapshotOwners.has(inputs))throw rejectBuild();inputSnapshot=inputs;telemetry.inputs(inputs);},outputFailed:(error,reason)=>{telemetry.stage('OUTPUT_FINGERPRINT');telemetry.output(reason);if(error===undefined)fail('OUTPUT_MANIFEST');else fail('OUTPUT_MANIFEST',error);},bindObserver:observer=>{
      if(outputObserver||!outputObservers.has(observer))throw rejectBuild();outputObserver=observer;
    }};
  const creation=Promise.resolve().then(async()=>{
    if(stopped)return;telemetry.stage('VERIFY');await dep.verifyDirectory(cfg.directory);telemetry.verified();if(stopped)return;telemetry.stage('INSTALL_GUARD');installStrict();
    telemetry.stage('SDK_RESOLVE');
    const sdk=await dep.loadSdk(lifetime,diagnostic);if(stopped||code!=='OK')return;
    telemetry.stage('TARGET_SCHEDULE');scheduleAttempt=true;run=await sdk.schedule();
    const output=run.output;subscription=lifetime.observeJob({subscribe:observer=>output.subscribe({next:value=>observer.next(value),
      complete:()=>observer.complete(),error:error=>{telemetry.exception(error,'JOB');observer.error(error);}})});
  }).catch(error=>{fail(scheduleAttempt&&!run?'SCHEDULE_UNKNOWN':'PREPARATION',error);}).finally(()=>{creationSettled=true;});
  let stopWork;
  const stopRun=()=>stopWork??=Promise.resolve().then(()=>run.stop()).catch(error=>{fail('STOP',error);});
  const stopSdk=async deadline=>{let loaded;try{loaded=dep.loadedEsbuild();if(!Array.isArray(loaded)||loaded.length>128)throw rejectBuild();}catch(error){fail('SDK_STOP',error);return;}
    const work=[];for(const sdk of loaded)if(!stops.has(sdk)){stops.add(sdk);try{if(typeof sdk?.stop!=='function')throw rejectBuild();work.push(Promise.resolve(sdk.stop()).catch(error=>{fail('SDK_STOP',error);}));}catch(error){fail('SDK_STOP',error);}}
    const all=Promise.all(work);try{await bounded(all,deadline-Date.now());}catch(error){fail('SDK_STOP_TIMEOUT',error);}return all;};
  const beginCleanup=cancel=>{
    if(cleanupWork)return;telemetry.stage('CLEANUP');if(cancel)stopped=true;lifetime.seal();signalStop();
    cleanupWork=(async()=>{
      const deadline=Date.now()+dep.observationMs;
      try{await bounded(creation,deadline-Date.now());}catch(error){fail('CREATION_TIMEOUT',error);}
      if(run){try{await lifetime.awaitStopReady(Math.max(1,deadline-Date.now()));}catch(error){fail('STOP_READY',error);}
        try{await bounded(stopRun(),deadline-Date.now());}catch(error){fail('STOP_TIMEOUT',error);}}
      // Attempt independent SDK/native cleanup even when creator/job/stop observation failed or timed out.
      const sdkClosing=stopSdk(deadline);nativeSealed=true;
      try{await guard?.drain(Math.max(1,deadline-Date.now()));}catch(error){fail('NATIVE_TIMEOUT',error);}
      await creation;
      if(scheduleAttempt&&!run)await new Promise(()=>{}); // Unreturned job is UNKNOWN, not a zero-effect bootstrap.
      if(run){try{await lifetime.awaitStopReady(dep.observationMs);}catch(error){fail('STOP_READY',error);}await stopRun();
        await lifetime.finished.promise;await lifetime.jobFinished.promise;try{await lifetime.awaitClosed(dep.observationMs);}catch(error){fail('PRODUCER_CLOSE',error);}}
      await sdkClosing;await stopSdk(Date.now()+dep.observationMs);
      await Promise.all(records.map(record=>record.done)); // Real CP.close/Worker.exit refs; an unreturned native factory never resolves.
      try{const s=await guard?.drain(1);if(guard&&(!s.closed||s.errors))fail('NATIVE');}catch(error){fail('NATIVE',error);}
      try{subscription?.unsubscribe();lifetime.restore();}catch(error){fail('RESTORE',error);}
      const life=lifetime.snapshot();if(run&&(life.producerFailed||life.loggerErrors||!life.outputs||!life.jobOutputs||!life.terminalSuccess))fail('PRODUCER');
      await inputSnapshot?.awaitClosed();
      if(outputObserver){if(outputObserver.status().pending)await outputObserver.settlement;
        try{outputObserver.restore(()=>creationSettled&&nativeClosed()&&(!run||life.iteratorClosed&&life.jobClosed));}
        catch(error){fail('OUTPUT_RESTORE',error);await new Promise(()=>{});}}
      if(!nativeClosed())return;closed=true;signalDone();
    })().catch(error=>{fail('CLOSE',error);});
    void cleanupWork.catch(()=>{});
  };
  void creation.then(async()=>{if(run&&!stopped&&code==='OK')await Promise.race([lifetime.jobFinished.promise,stopSignal]);beginCleanup(false);}).catch(error=>{fail('BUILD',error);beginCleanup(false);});
  const close=()=>{if(!closed){stopped=true;signalStop();}beginCleanup(true);
    return closeView??=bounded(settlement,dep.observationMs).then(summary,error=>{fail('CLOSE_TIMEOUT',error);return summary();});};
  const outputManifest=()=>{if(!closed||!outputObserver)return null;const s=outputObserver.status();return s.valid&&s.restored?outputObserver.manifest():null;};
  const producerResult=()=>{const state=summary(),producerManifest=outputManifest(),complete=state.complete&&producerManifest!==null;
    return Object.freeze({...state,complete,producerManifest,...(!complete?{diagnostics:telemetry.snapshot()}:{})});};
  const capability={};Object.defineProperties(capability,{ready:{value:creation},settlement:{value:settlement},close:{value:close},summary:{value:summary},outputManifest:{value:outputManifest},diagnostics:{value:telemetry.snapshot},producerResult:{value:producerResult}});return Object.freeze(capability);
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
  let mode;try{mode=privacyBuildWorkerMode(workerData);}catch(error){const boot=buildDiagnostics();boot.exception(error);parentPort.postMessage({schema:1,scope:'PRIVACY_BUILD_ISOLATE_OBSERVED_ONLY',complete:false,closed:true,code:'ADMISSION',diagnostics:boot.snapshot()});parentPort.close();process.exitCode=1;}
  if(mode==='BUSINESS')await runBusinessBuild();
  if(mode==='PRIVACY'){
    let build,queuedStop=false,posted=false;const hold=setInterval(()=>{},1000),boot=buildDiagnostics();
    parentPort.on('message',message=>{queuedStop=true;if(message!=='STOP')process.exitCode=1;void build?.close();});
    try{build=createPrivacyApplicationBuild(workerData,{onFailure:()=>{process.exitCode=1;}});if(queuedStop)void build.close();
      await build.settlement;const result=build.producerResult(),{complete,producerManifest,...state}=result;
      posted=true;if(complete)parentPort.postMessage({...state,complete,producerManifest});else parentPort.postMessage(result);
      if(!complete)process.exitCode=1;parentPort.close();clearInterval(hold);
    }catch(error){
      boot.exception(error);
      process.exitCode=1;
      if(!build||build.summary().closed){if(!posted){posted=true;const prior=build?.diagnostics(),setup=boot.snapshot();
          parentPort.postMessage({...(build?.summary()??{schema:1,scope:'PRIVACY_BUILD_ISOLATE_OBSERVED_ONLY',code:'ADMISSION',closed:true}),complete:false,producerManifest:null,
            diagnostics:{schema:1,incident:prior?.incident??setup.incident,exception:prior?.exception??setup.exception,...(prior?.outputGuard?{outputGuard:prior.outputGuard}:{})}});}
        parentPort.close();clearInterval(hold);} // No creator or actually closed; never exit an UNKNOWN prefix for telemetry.
      else await new Promise(()=>{}); // Referenced timer retains unconfirmed prefixes; no EOF/END manufactured.
    }
  }
}
