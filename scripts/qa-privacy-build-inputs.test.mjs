import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, readFile, readdir, lstat, realpath, open, rm, symlink, link } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { root, owned } from './qa-runtime.mjs';
import { snapshotPrivacyBuildInputs, createPrivacyOutputObserver, createPrivacyApplicationBuild } from './qa-business-browser-build.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
async function until(check){for(let i=0;i<10000&&!check();i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(check(),'INPUT_IO_MILESTONE');}
async function fixture(action,count=24){
  await mkdir(await owned(path.join(root,'reports')),{recursive:true});
  const directory=await mkdtemp(path.join(root,'reports','crm052-inputs-')),identity=await lstat(directory);
  try{
    await mkdir(path.join(directory,'src'));
    for(let i=0;i<count;i++){
      const folder=path.join(directory,'src','part'+String(i).padStart(2,'0'));await mkdir(folder);
      await writeFile(path.join(folder,'value.bin'),i===0?Buffer.alloc(131089,0xa5):Buffer.from([i,0,255]));
    }
    await action(directory);
  }finally{
    const after=await lstat(directory);assert.ok(after.dev===identity.dev&&after.ino===identity.ino&&!after.isSymbolicLink());
    assert.equal(await realpath(directory),directory);await rm(await owned(directory),{recursive:true});
  }
}
// Finite native metadata/byte oracle only, not a second SDK snapshot implementation.
async function expected(directory){
  const rows=[];let entries=0,bytes=0;
  async function walk(folder){for(const entry of await readdir(folder,{withFileTypes:true})){
    entries++;const file=path.join(folder,entry.name),stat=await lstat(file,{bigint:true});
    if(stat.isDirectory())await walk(file);else{bytes+=Number(stat.size);rows.push(Object.freeze({file,sha256:digest(await readFile(file)),
      dev:stat.dev,ino:stat.ino,size:stat.size,mtimeNs:stat.mtimeNs,ctimeNs:stat.ctimeNs}));}
  }}
  await walk(directory);return {rows,entries,bytes};
}
test('native finite inputs preserve DFS absolute identities bytes and hashes; readonly inventory confers no authority',async()=>{
  await fixture(async directory=>{
    await mkdir(path.join(directory,'node_modules','@angular','build'),{recursive:true});const manifest=path.join(directory,'node_modules','@angular','build','package.json');
    await writeFile(manifest,'{"name":"@angular/build","version":"21.2.7"}');
    await writeFile(path.join(directory,'src','é-empty.bin'),Buffer.alloc(0));await writeFile(path.join(directory,'src','Ω.bin'),Buffer.from([0,255,128,10]));
    const old=await expected(directory);let retained;
    const inputs=await snapshotPrivacyBuildInputs(directory,cap=>{retained=cap;assert.equal(cap.status().pending,true);});
    assert.equal(inputs,retained);assert.deepEqual(inputs.inventory(),old.rows);
    assert.deepEqual(inputs.status(),{files:old.rows.length,entries:old.entries,bytes:old.bytes,pending:false,complete:true});await inputs.awaitClosed();
    const rows=inputs.inventory();assert.ok(Object.isFrozen(rows)&&rows.every(Object.isFrozen));assert.throws(()=>{rows[0].sha256='forged';});
    let dispatches=0;const sdkModule={emitFilesToDisk:function(files,callback){dispatches++;return Promise.resolve();}};
    assert.throws(()=>createPrivacyOutputObserver({directory,inputs:{inventory:()=>rows},sdkModule,version:'21.2.7',onFailure(){}}));
    const observer=createPrivacyOutputObserver({directory,inputs,sdkModule,version:'21.2.7',onFailure(){}});
    await sdkModule.emitFilesToDisk([['sdk.json',{origin:'disk',type:0,inputPath:manifest}]],()=>{});
    await observer.settlement;assert.equal(dispatches,1);assert.equal(observer.manifest().rows[0].sha256,digest(await readFile(manifest)));observer.restore(()=>true);
    await writeFile(manifest,'{"name":"@angular/build","version":"21.2.8"}');
    const drift=createPrivacyOutputObserver({directory,inputs,sdkModule,version:'21.2.7',onFailure(){}});
    assert.throws(()=>sdkModule.emitFilesToDisk([['sdk.json',{origin:'disk',type:0,inputPath:manifest}]],()=>{}));
    assert.equal(dispatches,1);assert.equal(drift.status().valid,false);drift.restore(()=>true);
  });
});

// Native FS/bytes/FDs below. Only delay/error adapters are FAKE; they cannot brand an SDK manifest.
function delayedIO(){
  const gates=new Map(),handles=new Set(),buffers=new Set(),events=[];let maximum=0,metadata=0,retained=false;
  const bound=()=>{maximum=Math.max(maximum,handles.size+metadata);assert.ok(handles.size+metadata<=16,'INPUT_WINDOW_NOT_GLOBAL');};
  const io={};
  for(const [name,work] of Object.entries({owned,lstat,realpath,readdir}))io[name]=async(...args)=>{
    assert.ok(retained,'INPUT_IO_BEFORE_OWNER');metadata++;bound();events.push([name,args[0]]);
    try{return await work(...args);}finally{metadata--;}
  };
  io.open=async(file,...args)=>{
    assert.ok(retained);const record={file,handle:null};handles.add(record);bound();events.push(['open',file]);
    const handle=record.handle=await open(file,...args),gate=deferred();gates.set(file,gate);
    return {stat:async options=>{events.push(['fdstat',file]);return handle.stat(options);},
      read:async(...args)=>{events.push(['read',file]);await gate.promise;return handle.read(...args);},
      close:async()=>{events.push(['close',file]);await handle.close();handles.delete(record);buffers.delete(file);}};
  };
  io.allocate=(size,file)=>{assert.equal(size,65536);assert.ok(events.some(([event,name])=>event==='fdstat'&&name===file));buffers.add(file);assert.ok(buffers.size<=16);return Buffer.allocUnsafe(size);};
  return {io,gates,handles,buffers,events,retain(){retained=true;},get maximum(){return maximum;},release(){for(const gate of gates.values())gate.resolve();}};
}
test('FAKE delayed native reads: one global 16-window across directories; inverted completion keeps native DFS Map order',async()=>{
  await fixture(async directory=>{
    const old=await expected(directory),f=delayedIO();let cap,settled=false;
    const work=snapshotPrivacyBuildInputs(directory,value=>{cap=value;f.retain();},{io:f.io}).finally(()=>{settled=true;});
    try{
      await until(()=>f.gates.size===16);assert.equal(f.maximum,16);assert.equal(settled,false);assert.equal(cap.status().complete,false);
      const opened=[...f.gates.keys()];f.gates.get(opened.at(-1)).resolve();
      await until(()=>f.gates.size===17);assert.equal(f.events.filter(([event])=>event==='open').length,17);
      for(const file of opened.slice(0,-1).reverse())f.gates.get(file).resolve();
      while(f.gates.size<24){f.release();await new Promise(resolve=>setImmediate(resolve));}f.release();await work;
      assert.deepEqual(cap.inventory(),old.rows);assert.equal(cap.status().bytes,old.bytes);assert.equal(cap.status().entries,old.entries);
      assert.equal(f.handles.size,0);assert.equal(f.buffers.size,0);await cap.awaitClosed();
      assert.throws(()=>createPrivacyOutputObserver({directory,inputs:cap,sdkModule:{emitFilesToDisk:function(a,b){}},version:'21.2.7',onFailure(){}}),'FAKE_IO_GAINED_SDK_AUTHORITY');
    }finally{f.release();await work;}
  });
});

test('FAKE observed byte boundary: GLOBAL 2GiB reservation rejects N+1 before extra open/allocate; admitted peers drain',async()=>{
  await fixture(async directory=>{
    const release=deferred();let cap,opens=0,allocations=0,settled=false;
    const io={lstat:async(file,options)=>{const stat=await lstat(file,options);if(stat.isFile())return new Proxy(stat,{get(target,key){return key==='size'?(file.includes('part00')?2147483647n:1n):Reflect.get(target,key);}});return stat;},
      open:async(...args)=>{opens++;await release.promise;return open(...args);},allocate(){allocations++;throw new Error('UNEXPECTED_ALLOCATION');}};
    const work=snapshotPrivacyBuildInputs(directory,value=>{cap=value;},{io}).finally(()=>{settled=true;});const rejected=assert.rejects(work,/PRIVACY_APPLICATION_BUILD_INVALID/);
    try{
      await until(()=>cap?.status().entries===7);assert.equal(opens,2);assert.equal(allocations,0);assert.equal(settled,false);
      assert.equal(cap.status().bytes,2147483648);assert.equal(cap.status().pending,true);release.resolve();await rejected;
      assert.equal(cap.status().complete,false);assert.equal(cap.status().pending,false);await cap.awaitClosed();assert.equal(allocations,0);
    }finally{release.resolve();await rejected;}
  },3);
});

test('FAKE metadata entry boundary: 100001st rejects before its lstat/readdir/open/allocation, not per-directory quotas',async()=>{
  await fixture(async directory=>{
    const stat=await lstat(directory,{bigint:true});let stats=0,opens=0,allocations=0,cap;
    const io={owned:async()=>directory,realpath:async file=>file,lstat:async()=>{stats++;return stat;},
      readdir:async folder=>folder===directory?[{name:'src'}]:folder===path.join(directory,'src')?Array.from({length:100000},(_,i)=>({name:'d'+i})):[],
      open:async()=>{opens++;throw new Error('UNEXPECTED_OPEN');},allocate(){allocations++;throw new Error('UNEXPECTED_ALLOCATION');}};
    await assert.rejects(snapshotPrivacyBuildInputs(directory,value=>{cap=value;},{io}),/PRIVACY_APPLICATION_BUILD_INVALID/);
    assert.equal(cap.status().entries,100001);assert.equal(stats,100001);assert.equal(opens,0);assert.equal(allocations,0);
    assert.equal(cap.status().pending,false);assert.equal(cap.status().complete,false);
  },0);
});

test('FAKE read error drains all admitted native FDs; first error wins and no late admissions',async()=>{
  await fixture(async directory=>{
    const f=delayedIO(),original=f.io.open,first=new Error('FIRST_READ'),second=new Error('SECOND_CLOSE');let cap,settled=false;
    f.io.open=async(...args)=>{const h=await original(...args),file=args[0],read=h.read,close=h.close;
      return {...h,read:async(...values)=>{await f.gates.get(file).promise;if(file.includes('part00'))throw first;return read(...values);},
        close:async()=>{await close();if(file.includes('part01'))throw second;}};};
    const work=snapshotPrivacyBuildInputs(directory,value=>{cap=value;f.retain();},{io:f.io}).finally(()=>{settled=true;});
    const rejected=assert.rejects(work,error=>error===first);
    try{
      await until(()=>f.gates.size===16);const before=f.events.length;
      f.gates.get([...f.gates.keys()].find(file=>file.includes('part00'))).resolve();
      await until(()=>f.events.slice(before).some(([event])=>event==='close'));await new Promise(resolve=>setImmediate(resolve));
      assert.equal(f.gates.size,16);assert.equal(settled,false);assert.equal(cap.status().pending,true);f.release();await rejected;
      assert.equal(f.handles.size,0);assert.equal(f.buffers.size,0);assert.equal(f.gates.size,16);assert.equal(cap.status().complete,false);
      // close adapter threw after native close: UNKNOWN remains. External fixture cleanup is NOT adopted.
      let closed=false;void cap.awaitClosed().then(()=>{closed=true;});await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,false);assert.equal(cap.status().pending,true);
    }finally{f.release();await rejected;}
  });
});

test('FAKE open rejection/unreturned/close uncertainty cannot claim physical closure from errno or external cleanup',async()=>{
  for(const mode of ['reject','unreturned','close'])await fixture(async directory=>{
    let cap,external;const release=deferred();
    const io={open:async(...args)=>{
      if(mode==='reject')throw Object.assign(new Error('FAKE_ENOENT'),{code:'ENOENT'});
      external=await open(...args);
      if(mode==='unreturned')throw new Error('UNRETURNED_NATIVE_REF');
      return {stat:options=>external.stat(options),read:(...values)=>external.read(...values),close:async()=>{await release.promise;throw new Error('UNKNOWN_CLOSE');}};
    }};
    const work=snapshotPrivacyBuildInputs(directory,value=>{cap=value;},{io});const rejected=assert.rejects(work);
    try{
      if(mode==='close'){await until(()=>!!external);assert.equal(cap.status().pending,true);release.resolve();}await rejected;
      if(external)await external.close();let closed=false;void cap.awaitClosed().then(()=>{closed=true;});await new Promise(resolve=>setImmediate(resolve));
      assert.equal(closed,false);assert.equal(cap.status().pending,true);assert.equal(cap.status().complete,false);
    }finally{release.resolve();await rejected;}
  },1);
  // Synthetic discovery metadata, but the captured NATIVE opener really rejects an absent file without a handle.
  await fixture(async directory=>{
    const source=path.join(directory,'src','part00','value.bin'),stat=await lstat(source,{bigint:true}),missing=path.join(directory,'src','missing');let cap;
    await assert.rejects(snapshotPrivacyBuildInputs(directory,value=>{cap=value;},{io:{
      readdir:async(folder,options)=>folder===path.join(directory,'src')?[{name:'missing'}]:readdir(folder,options),
      lstat:async(file,options)=>file===missing?stat:lstat(file,options),realpath:async file=>file===missing?file:realpath(file),
    }}));
    assert.equal(cap.status().pending,false);assert.equal(cap.status().complete,false);await cap.awaitClosed();
  },1);
});

test('native growth before accepted FD stat denies allocation/read; path post-close mutation denies completion',async()=>{
  for(const mode of ['grow','postclose'])await fixture(async directory=>{
    let allocations=0,reads=0,closed=0,cap;
    const io={allocate:size=>{allocations++;return Buffer.allocUnsafe(size);},open:async(file,...args)=>{
      const h=await open(file,...args);if(mode==='grow')await writeFile(file,'grew');
      return {stat:options=>h.stat(options),read:(...values)=>{reads++;return h.read(...values);},close:async()=>{await h.close();closed++;if(mode==='postclose')await writeFile(file,'mutated');}};
    }};
    await assert.rejects(snapshotPrivacyBuildInputs(directory,value=>{cap=value;},{io}));
    assert.equal(closed,1);assert.equal(cap.status().pending,false);assert.equal(cap.status().complete,false);
    if(mode==='grow'){assert.equal(allocations,0);assert.equal(reads,0);}else assert.ok(reads>0);
  },1);
});

test('native link/env/root guards and FAKE casefold/depth65 admission remain fail-closed',async()=>{
  for(const mode of ['env','cache','root','hardlink','symlink','casefold','depth'])await fixture(async directory=>{
    const source=path.join(directory,'src','part00','value.bin');let dependencies={},cap;
    if(mode==='env')await writeFile(path.join(directory,'src','.env.local'),'not admitted');
    if(mode==='cache')await mkdir(path.join(directory,'src','.cache'));
    if(mode==='root')await writeFile(path.join(directory,'stats.json'),'{}');
    if(mode==='hardlink')await link(source,path.join(directory,'src','linked'));
    if(mode==='symlink')await symlink(path.join(directory,'src','part00'),path.join(directory,'src','linked'),process.platform==='win32'?'junction':'dir');
    if(mode==='casefold')dependencies={io:{readdir:async(folder,options)=>folder===path.join(directory,'src')?[{name:'part00'},{name:'PART00'}]:readdir(folder,options)}};
    if(mode==='depth'){
      const stat=await lstat(directory,{bigint:true});dependencies={io:{lstat:async()=>stat,realpath:async file=>file,
        readdir:async folder=>[{name:folder===directory?'src':'nested'}]}};
    }
    await assert.rejects(snapshotPrivacyBuildInputs(directory,value=>{cap=value;},dependencies));
    assert.equal(cap.status().complete,false);assert.equal(cap.status().pending,false);await cap.awaitClosed();
    if(mode==='symlink')await rm(path.join(directory,'src','linked')); // Unlink our own junction before recursive fixture disposal.
  },1);
});

test('source-owned SUT active context: STOP halts snapshot admission, drains peers and never schedules SDK',async()=>{
  await fixture(async directory=>{
    const f=delayedIO();let schedules=0;
    const cp={spawn(){throw new Error('NO_NATIVE');}};for(const name of ['exec','execFile','fork','spawnSync','execSync','execFileSync'])cp[name]=()=>{};
    const build=createPrivacyApplicationBuild({directory,privacyBuild:true},{verifyDirectory:async()=>{},childProcess:cp,workerThreads:{Worker:class{}},synchronize(){},loadedEsbuild:()=>[],diagnostic(){},
      loadSdk:async(_life,diagnostic)=>{f.retain();await diagnostic.snapshotInputs({io:f.io});return {schedule(){schedules++;}};},observationMs:15000});
    try{
      await until(()=>f.gates.size===16);const closing=build.close();assert.equal(build.summary().stopped,true);f.release();
      await build.settlement;await closing;assert.equal(f.gates.size,16);assert.equal(f.handles.size,0);assert.equal(f.buffers.size,0);
      assert.equal(schedules,0);assert.equal(build.summary().closed,true);assert.equal(build.summary().complete,false);
    }finally{f.release();await build.close();}
  });
});
