import path from 'node:path';
import {randomUUID, createHash} from 'node:crypto';
import {mkdir, readFile, writeFile, readdir, lstat, rmdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {root, owned} from './qa-runtime.mjs';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[a-f0-9-]{36}$/;
const runPattern = /^privacy-perimeter-(?:body-wire|replay-wire|contract-wire|contract-edge|lifecycle)-[a-f0-9-]{36}$/;
// The capability is the actual object issued in this parent process, never a JSON replica.
const anchors = new WeakMap();
async function identity(file) {
  const stat = await lstat(await owned(file), {bigint:true});
  if (stat.isSymbolicLink()) throw new Error('TEMP_LINK');
  return {kind:stat.isDirectory()?'directory':stat.isFile()?'file':'other',dev:String(stat.dev),ino:String(stat.ino),bytes:String(stat.size)};
}
export async function reserveTemporaries(directory) {
  directory = await owned(directory);
  if (!runPattern.test(path.basename(directory)) || path.dirname(directory) !== path.join(root,'reports')) throw new Error('TEMP_RUN');
  const operation = randomUUID(), namespace = `temporary-${operation}`, ledger = `temporary-ledger-${operation}`;
  await mkdir(await owned(path.join(directory,namespace)),{mode:0o700}); await mkdir(await owned(path.join(directory,ledger)),{mode:0o700});
  const reservation = {schema:2,run:path.basename(directory),operation,namespace,ledger,identity:await identity(path.join(directory,namespace)),ledgerIdentity:await identity(path.join(directory,ledger))};
  const bytes=Buffer.from(JSON.stringify(reservation,null,2)+'\n');
  await writeFile(await owned(path.join(directory,'temporary-reservation.json')),bytes,{flag:'wx',mode:0o600});
  const token=Object.freeze({directory,...reservation,identity:Object.freeze({...reservation.identity}),ledgerIdentity:Object.freeze({...reservation.ledgerIdentity}),reservationSha256:sha(bytes)});
  anchors.set(token,Object.freeze({directory,operation,namespace,ledger,reservationSha256:sha(bytes),identity:token.identity,ledgerIdentity:token.ledgerIdentity}));
  return token;
}
async function load(directory, anchor=null) {
  directory = await owned(directory);
  if (!runPattern.test(path.basename(directory)) || path.dirname(directory) !== path.join(root,'reports')) throw new Error('TEMP_RUN');
  const reservationBytes=await readFile(await owned(path.join(directory,'temporary-reservation.json')));
  if(anchor&&(directory!==anchor.directory||sha(reservationBytes)!==anchor.reservationSha256))throw new Error('TEMP_ANCHOR_CHANGED');
  const value = JSON.parse(reservationBytes.toString('utf8'));
  if(Object.keys(value).sort().join()!==(value.schema===2?'identity,ledger,ledgerIdentity,namespace,operation,run,schema':'identity,ledger,namespace,operation,run,schema')||!value.identity||Object.keys(value.identity).sort().join()!=='bytes,dev,ino,kind')throw new Error('TEMP_RESERVATION_FIELDS');
  if (![1,2].includes(value.schema) || value.run!==path.basename(directory) || !uuid.test(value.operation) || value.namespace!==`temporary-${value.operation}` || value.ledger!==`temporary-ledger-${value.operation}`) throw new Error('TEMP_RESERVATION');
  if(value.schema===2&&(!value.ledgerIdentity||Object.keys(value.ledgerIdentity).sort().join()!=='bytes,dev,ino,kind'))throw new Error('TEMP_RESERVATION_FIELDS');
  if(anchor&&(value.operation!==anchor.operation||value.namespace!==anchor.namespace||value.ledger!==anchor.ledger||JSON.stringify(value.identity)!==JSON.stringify(anchor.identity)||JSON.stringify(value.ledgerIdentity)!==JSON.stringify(anchor.ledgerIdentity)))throw new Error('TEMP_ANCHOR_CHANGED');
  return {schema:value.schema,run:value.run,operation:value.operation,namespace:value.namespace,ledger:value.ledger,identity:value.identity,ledgerIdentity:value.ledgerIdentity,directory,reservationSha256:sha(reservationBytes)};
}
export async function inspectTemporaries(reservation) {
  const r=await load(reservation.directory,anchors.get(reservation)??null);
  return inspectLoaded(r);
}
async function inspectLoaded(r){
  const directory=r.directory, base=await owned(path.join(directory,r.namespace)), ledger=await owned(path.join(directory,r.ledger));
  if(r.ledgerIdentity){const actual=await identity(ledger);if(actual.kind!=='directory'||actual.dev!==r.ledgerIdentity.dev||actual.ino!==r.ledgerIdentity.ino)throw new Error('TEMP_LEDGER_ROOT_CHANGED');}
  const created=[], closed=new Map(); const names=await readdir(ledger);
  if(names.length>32)throw new Error('TEMP_LEDGER_LIMIT');
  for(const name of names.sort()) {
    if(!/^(created|closed)-[1-9][0-9]?\.json$/.test(name))throw new Error('TEMP_LEDGER_ENTRY');
    const file=await owned(path.join(ledger,name)); if((await identity(file)).kind!=='file')throw new Error('TEMP_LEDGER_TYPE');
    const bytes=await readFile(file); if(bytes.length>8192)throw new Error('TEMP_LEDGER_SIZE');
    const row=JSON.parse(bytes.toString('utf8'));
    if(row.schema!==1||row.operation!==r.operation||!Number.isInteger(row.index)||row.index<1||row.index>16||!/^crm-perimeter-[0-9]+$/.test(row.base)||!['FIXTURE','CAUSE'].includes(row.kind)||name!==`${row.stage}-${row.index}.json`)throw new Error('TEMP_LEDGER_BINDING');
    if(row.stage==='created')created.push({...row,sha256:sha(bytes)}); else if(row.stage==='closed'&&row.absent===true)closed.set(row.index,{...row,sha256:sha(bytes)}); else throw new Error('TEMP_LEDGER_CLOSE');
  }
  if(new Set(created.map(row=>row.index)).size!==created.length||new Set(created.map(row=>row.base)).size!==created.length)throw new Error('TEMP_LEDGER_DUPLICATE');
  for(const [index,row] of closed){
    const initial=created.find(item=>item.index===index);if(!initial||initial.base!==row.base||initial.kind!==row.kind)throw new Error('TEMP_LEDGER_PAIR');
    if(initial.generation!==undefined){
      if(initial.generation!==1||![1,2].includes(row.generation))throw new Error('TEMP_GENERATION');
      if(row.generation===1&&row.fileKey!==initial.fileKey)throw new Error('TEMP_GENERATION');
      if(row.generation===2){const proof=row.generationProof,creator=created.find(item=>item.index===proof?.creatorIndex);if(row.kind!=='CAUSE'||!proof||proof.cause!=='TOMCAT_INIT_BASE_DIR_CATALINA_HOME'||proof.previousIdentity!==initial.fileKey||proof.serverStillNew!==true||!creator||creator.index===index||creator.kind!=='CAUSE')throw new Error('TEMP_GENERATION');}
    }
  }
  let current=null, children=[];
  try {current=await identity(base);children=await readdir(base);} catch(error){if(error.code!=='ENOENT')throw error;}
  if(current&&(current.kind!=='directory'||current.dev!==r.identity.dev||current.ino!==r.identity.ino))throw new Error('TEMP_ROOT_CHANGED');
  const entries=[];
  for(const name of children.sort()) {
    const row=created.find(row=>row.base===name); if(!row)throw new Error('TEMP_UNREGISTERED');
    const file=await owned(path.join(base,name)), actual=await identity(file);
    if(actual.kind!=='directory')throw new Error('TEMP_BASE_TYPE');
    const content=await readdir(file); if(content.length>64)throw new Error('TEMP_CONTENT_LIMIT');
    entries.push({index:row.index,base:name,identity:actual,children:content.length,closedRecorded:closed.has(row.index)});
  }
  return {schema:1,operation:r.operation,run:r.run,registered:created.length,closed:closed.size,created,closedRecords:[...closed.values()],entries,namespaceExists:!!current};
}
export async function finalizeTemporaries(reservation, processClosed) {
  if(processClosed!==true)throw new Error('TEMP_PROCESS_NOT_CLOSED');
  const anchor=anchors.get(reservation);if(!anchor)throw new Error('TEMP_PARENT_ANCHOR_REQUIRED');
  const r=await load(anchor.directory,anchor), before=await inspectLoaded(r);
  if(before.closed!==before.registered||before.registered===0)throw new Error('TEMP_CLOSE_MISSING');
  let removed=0;
  for(const entry of before.entries) {
    await load(anchor.directory,anchor);
    if(entry.children!==0||!entry.closedRecorded)throw new Error('TEMP_NOT_EMPTY');
    const target=await owned(path.join(r.directory,r.namespace,entry.base)), actual=await identity(target);
    if(JSON.stringify(actual)!==JSON.stringify(entry.identity))throw new Error('TEMP_BASE_CHANGED');
    await rmdir(target); removed++;
  }
  await load(anchor.directory,anchor);
  if(before.namespaceExists){const actual=await identity(path.join(r.directory,r.namespace));if(actual.dev!==anchor.identity.dev||actual.ino!==anchor.identity.ino)throw new Error('TEMP_ROOT_CHANGED');await rmdir(await owned(path.join(r.directory,r.namespace)));}
  const after=await inspectLoaded(await load(anchor.directory,anchor));
  const verified=!after.namespaceExists&&after.entries.length===0;
  const value={schema:1,operation:r.operation,run:r.run,reservationSha256:anchor.reservationSha256,parentAnchorAuthenticated:true,processClosed:true,before,removed,after,verified};
  const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n'),file=await owned(path.join(r.directory,'temporary-cleanup.json'));
  await writeFile(file,bytes,{flag:'wx',mode:0o600});
  if(!verified)throw new Error('TEMP_FINAL_INCOMPLETE');
  return {schema:1,operation:r.operation,reservationSha256:anchor.reservationSha256,parentAnchorAuthenticated:true,registered:before.registered,beforeRemaining:before.entries.length,removed,remaining:after.entries.length,verified,receiptSha256:sha(bytes)};
}
export async function verifyTemporaries(run) {
  if(!runPattern.test(run))throw new Error('TEMP_RUN');
  const directory=await owned(path.join(root,'reports',run)), r=await load(directory), current=await inspectLoaded(r);
  const bytes=await readFile(await owned(path.join(directory,'temporary-cleanup.json'))), receipt=JSON.parse(bytes.toString('utf8'));
  const summary=JSON.parse(await readFile(await owned(path.join(directory,'summary.json')),'utf8'));
  const verified=receipt.operation===r.operation&&receipt.reservationSha256===r.reservationSha256&&receipt.verified===true&&summary.processClosed===true&&summary.temporaryCleanup?.receiptSha256===sha(bytes)&&summary.temporaryCleanup.operation===r.operation&&summary.temporaryCleanup.reservationSha256===r.reservationSha256&&summary.temporaryCleanup.verified===true
    &&JSON.stringify(current.created)===JSON.stringify(receipt.after.created)&&JSON.stringify(current.closedRecords)===JSON.stringify(receipt.after.closedRecords)&&!current.namespaceExists&&current.entries.length===0;
  return {run,operation:r.operation,registered:current.registered,closed:current.closed,remaining:current.entries.length,namespaceExists:current.namespaceExists,verified,anchorAuthenticated:false,authority:'READ_ONLY_SELF_CONSISTENCY_NOT_PARENT_CAPABILITY'};
}
// Read-only identity bridge for Java on providers whose public fileKey is null (prepared Windows JDK21).
export async function probeTemporaryIdentity(run,operation,base,relative){
 if(!runPattern.test(run)||!uuid.test(operation))throw new Error('TEMP_QUERY_SCOPE');
 const directory=await owned(path.join(root,'reports',run)),namespace=await owned(path.join(directory,`temporary-${operation}`));
 let target=namespace;
 if(base!=='-'){
  if(!/^crm-perimeter-[0-9]+$/.test(base)||relative.split(/[\\/]/).some(part=>part==='..'||part==='.'))throw new Error('TEMP_QUERY_PATH');
  target=await owned(path.join(namespace,base,relative==='-'?'':relative));
  if(path.relative(namespace,target).startsWith('..'))throw new Error('TEMP_QUERY_PATH');
 }else if(relative!=='-')throw new Error('TEMP_QUERY_PATH');
 const ns=await identity(namespace),actual=await identity(target);if(ns.kind!=='directory'||actual.kind==='other'||actual.ino==='0')throw new Error('TEMP_IDENTITY_UNAVAILABLE');
 const links=String((await lstat(target,{bigint:true})).nlink);
 return {schema:1,queryOnly:true,namespace:ns,target:actual,links};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try {if(process.argv.length===7&&process.argv[2]==='probe'){console.log(JSON.stringify(await probeTemporaryIdentity(...process.argv.slice(3))));}
  else{if(process.argv.length!==4||process.argv[2]!=='verify')throw new Error('TEMP_COMMAND');const result=await verifyTemporaries(process.argv[3]);console.log(JSON.stringify(result));if(!result.verified)process.exitCode=1;}}
  catch {console.error('INCIDENCIA: perimeter temporary evidence incomplete; no raw output or cleanup of unknown resources.');process.exitCode=1;}
}
