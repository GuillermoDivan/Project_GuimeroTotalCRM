// Local product operation only. No test/CI runner, host setup, credentials in argv, raw log exports or prune.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {mkdir,open,readFile,writeFile,realpath,lstat,unlink,rename} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import net from 'node:net';
import http from 'node:http';
import {localEndpoint,validateDockerSelection} from './qa-docker.mjs';
import {OriginalOutputCapture} from './qa-runtime.mjs';

const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const home=path.join(root,'reports','local-stack');
const compose=path.join(root,'compose.local.yaml');
const lowMemoryOverride=[
  'services:', '  secret-init:', '    mem_limit: 192m', '    environment:', '      JAVA_TOOL_OPTIONS: "-Xmx64m"',
  '  mysql:', '    mem_limit: 512m', '    healthcheck:', '      test:', '        - CMD-SHELL', '        - |',
  '          umask 077', '          f=$$(mktemp /dev/shm/crm-health.XXXXXX) || exit 1',
  `          trap 'rm -f "$$f"' EXIT`, '          cp /run/secrets/mysql-health "$$f" || exit 1',
  `          test "$$(mysql --defaults-extra-file="$$f" --connect-timeout=3 --batch --skip-column-names --execute='SELECT 1' 2>/dev/null)" = 1`,
  '  mail:', '    mem_limit: 256m', '    environment:', '      JAVA_TOOL_OPTIONS: "-Xmx64m"',
  '  api:', '    mem_limit: 768m', '    environment:', '      JAVA_TOOL_OPTIONS: "-Xmx256m"', ''
].join('\n');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
let current,currentHttp,cancelled=false;
const commandCapture={commands:0,stdoutBytes:0,stderrBytes:0,diagnosticCommands:0,last:null};
const infrastructureNames=new Set(['PATH','SYSTEMROOT','WINDIR','COMSPEC','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP','LANG','LC_ALL','LC_CTYPE',
  'PROGRAMFILES','PROGRAMFILES(X86)','PROGRAMW6432','PROGRAMDATA']);
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>infrastructureNames.has(key.toUpperCase())));
function fail(code){throw Object.assign(new Error(code),{code});}
async function safe(location){
  if(await realpath(root)!==root)fail('LINKED_CHECKOUT');
  const target=path.resolve(location);if(!target.startsWith(root+path.sep))fail('UNOWNED_PATH');
  let at=root;for(const part of path.relative(root,target).split(path.sep)){at=path.join(at,part);try{if((await lstat(at)).isSymbolicLink()||await realpath(at)!==at)fail('LINKED_PATH');}catch(error){if(error.code!=='ENOENT')throw error;}}
  return target;
}
function docker(args,{timeout=30000}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn('docker',args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});current=child;
    const capture=new OriginalOutputCapture(16*1024*1024);
    let timedOut=false,spawnError=false,stdoutBytes=0,stderrBytes=0,stderrAnnounced=false,captureAnnounced=false;
    const timer=setTimeout(()=>{timedOut=true;console.error(`INCIDENCIA LOCAL: Docker command deadline; own CLI PID=${child.pid??0}, waiting actual exit; no PID discovery/force fallback.`);child.kill('SIGINT');},timeout);
    for(const channel of ['stdout','stderr']){
      child[channel].on('data',data=>{
        if(channel==='stdout')stdoutBytes+=data.length;
        if(channel==='stderr'){
          stderrBytes+=data.length;
          if(!stderrAnnounced){stderrAnnounced=true;console.error(`INCIDENCIA LOCAL: Docker CLI stderr present; category=UNCLASSIFIED bytesSoFar=${stderrBytes}, exit pending; original retained only in RAM.`);}
        }
        try{capture.write(channel,data);}catch{if(!captureAnnounced){captureAnnounced=true;console.error(`INCIDENCIA LOCAL: original Docker capture incomplete code=${capture.failureCode}; no prefix/raw export.`);}}
      });
      child[channel].once('end',()=>{try{capture.end(channel);}catch{console.error(`INCIDENCIA LOCAL: original Docker ${channel} EOF/UTF8 incomplete code=${capture.failureCode}; no raw export.`);}});
      child[channel].once('error',()=>{capture.failed=true;if(capture.failureCode==='NONE')capture.failureCode='OUTPUT_STATE';});
    }
    child.once('error',()=>{spawnError=true;});
    child.once('close',(code,signal)=>{clearTimeout(timer);if(current===child)current=null;
      const verified=capture.verified(),overflow=capture.failureCode==='OUTPUT_LIMIT';
      commandCapture.commands++;commandCapture.stdoutBytes+=stdoutBytes;commandCapture.stderrBytes+=stderrBytes;if(stderrBytes)commandCapture.diagnosticCommands++;
      commandCapture.last={nativeExit:code??1,signal:signal??null,stdoutBytes,stderrBytes,capturedBytes:capture.bytes,captureComplete:verified,captureCode:capture.failureCode,timedOut,category:stderrBytes?'UNCLASSIFIED':'NONE'};
      if(stderrBytes)console.error(`INCIDENCIA LOCAL: Docker CLI diagnostic stream completed; category=UNCLASSIFIED bytes=${stderrBytes} nativeExit=${code??1}; no payload forwarded.`);
      if(code!==0||signal||spawnError||!verified||timedOut)reject(Object.assign(new Error('DOCKER_COMMAND_FAILED'),{code:'DOCKER_COMMAND_FAILED',nativeExit:code??1,timedOut,overflow,captureCode:capture.failureCode,stderrBytes}));else resolve(capture.text('stdout').trim());});
  });
}
function cancel(){cancelled=true;console.error('INCIDENCIA LOCAL: cancellation requested; own operation cleanup will run after CLI/request close.');currentHttp?.();current?.kill('SIGINT');}
process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
async function daemon(){
  const endpoint=await docker(['context','inspect','--format','{{.Endpoints.docker.Host}}']);localEndpoint(endpoint);
  const selected=await validateDockerSelection(endpoint);env.DOCKER_HOST=selected.endpoint;
  const info=JSON.parse(await docker(['info','--format','{{json .}}']));if(info.OSType!=='linux'||!info.ID)fail('LOCAL_LINUX_DOCKER_REQUIRED');
  return {id:info.ID,version:info.ServerVersion,endpointKind:selected.kind};
}
async function free(port){
  for(const host of ['127.0.0.1','::1'])await new Promise((resolve,reject)=>{
    const server=net.createServer();server.once('error',error=>{if(error.code==='EADDRNOTAVAIL'&&host==='::1')resolve();else reject(Object.assign(new Error('LOCAL_PORT_CONFLICT'),{code:'LOCAL_PORT_CONFLICT',port}));});
    server.listen({host,port,exclusive:true},()=>server.close(error=>error?reject(error):resolve()));
  });
}
async function persist(state){
  state.commandCapture=structuredClone(commandCapture);
  const file=await safe(path.join(home,state.run,'manifest.json')),temporary=await safe(path.join(home,state.run,`manifest-${randomUUID()}.tmp`));
  await writeFile(temporary,JSON.stringify(state,null,2)+'\n',{flag:'wx',mode:0o600});await rename(temporary,file);
}
function composeArgs(state,...args){return ['compose','--project-name',state.project,'--env-file',path.join(home,state.run,'runtime.env'),'-f',compose,...(state.dbPort?['-f',path.join(home,state.run,'db-port.yaml')]:[]),...(state.lowMemory?['-f',path.join(home,state.run,'low-memory.yaml')]:[]),...args];}
async function verifyLowMemoryProfile(state,action){if(action==='up'&&state.lowMemory&&await readFile(await safe(path.join(home,state.run,'low-memory.yaml')),'utf8')!==lowMemoryOverride)fail('LOW_MEMORY_PROFILE_CHANGED');}
const filters=s=>['--filter',`label=crm.local.run=${s.run}`,'--filter',`label=crm.local.owner=${s.owner}`,'--filter',`label=com.docker.compose.project=${s.project}`];
async function ids(kind,state){const result=await docker(kind==='container'?['ps','-aq','--no-trunc',...filters(state)]:kind==='network'?['network','ls','-q','--no-trunc',...filters(state)]:[kind,'ls','-q',...filters(state)]);return result.split(/\r?\n/).filter(Boolean);}
async function exists(kind,id){
  const args=kind==='container'?['ps','-aq','--no-trunc','--filter',`id=${id}`]:kind==='network'?['network','ls','-q','--no-trunc','--filter',`id=${id}`]:['volume','ls','-q','--filter',`name=^${id}$`];
  return (await docker(args)).split(/\r?\n/).filter(Boolean).some(value=>id===value||kind!=='volume'&&id.startsWith(value));
}
function own(labels,state){return labels?.['crm.local.run']===state.run&&labels?.['crm.local.owner']===state.owner&&labels?.['crm.local.stack']==='CRM-057'&&labels?.['com.docker.compose.project']===state.project;}
async function inventory(state){
  const containers=[];
  for(const id of await ids('container',state)){
    if(!/^[a-f0-9]{64}$/.test(id))fail('RESOURCE_ID_INVALID');
    const data=JSON.parse(await docker(['inspect',id]))[0],service=data.Config.Labels?.['com.docker.compose.service'];
    if(!own(data.Config.Labels,state)||!['api','mail','mysql','secret-init','log-purge'].includes(service))fail('RESOURCE_OWNERSHIP_CHANGED');
    const previous=state.containers?.find(row=>row.id===id);if(previous&&previous.image!==data.Image)fail('RESOURCE_IMAGE_CHANGED');
    if(service==='mysql'){
      if(data.Image!=='sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964')fail('MYSQL_IMAGE_CHANGED');
      const e=Object.fromEntries(data.Config.Env.map(value=>{const split=value.indexOf('=');return [value.slice(0,split),value.slice(split+1)];}));
      if(e.MYSQL_DATABASE!==state.database||e.MYSQL_USER!=='crm_local'||e.MYSQL_PASSWORD_FILE!=='/run/secrets/DB_PASSWORD')fail('MYSQL_DESTINATION_CHANGED');
      if(!data.HostConfig.PortBindings?.['8080/tcp']||!data.HostConfig.PortBindings?.['8025/tcp'])fail('PORT_BINDING_MISSING');
      for(const [port,bindings]of Object.entries(data.HostConfig.PortBindings||{})){
        const expected=port==='8080/tcp'?8080:port==='8025/tcp'?8025:port==='3306/tcp'?state.dbPort:null;
        if(!expected||bindings.length!==1||bindings[0].HostIp!=='127.0.0.1'||+bindings[0].HostPort!==expected)fail('PORT_BINDING_CHANGED');
      }
    }
    if(service==='api'){
      const e=Object.fromEntries(data.Config.Env.map(value=>{const split=value.indexOf('=');return [value.slice(0,split),value.slice(split+1)];}));
      if(e.SPRING_PROFILES_ACTIVE!=='local-migrated'||e.DB_USERNAME!=='crm_local'||e.DB_URL!==`jdbc:mysql://127.0.0.1:3306/${state.database}?useSSL=false&allowPublicKeyRetrieval=true&connectTimeout=5000&socketTimeout=10000`
        ||e.SPRING_CONFIG_IMPORT!=='configtree:/run/crm-secrets/'||e.SPRING_CONFIG_ADDITIONAL_LOCATION!=='file:/opt/crm/local.properties'||e.DB_PASSWORD!==undefined||e.JWT_SECRET!==undefined||data.Config.User!=='10001:10001')fail('API_DESTINATION_CHANGED');
      if(!data.Mounts.some(mount=>mount.Type==='volume'&&mount.Name===state.project+'_api-secrets'&&mount.Destination==='/run/crm-secrets'&&mount.RW===false))fail('API_SECRET_VOLUME_CHANGED');
      if(!data.Mounts.some(mount=>mount.Type==='volume'&&mount.Name===state.project+'_operational-logs'&&mount.Destination==='/var/lib/crm-operational'&&mount.RW===true))fail('API_LOG_VOLUME_CHANGED');
    }
    if(service==='secret-init'){
      if(data.Config.User!=='0:0'||data.HostConfig.NetworkMode!=='none'||!data.Mounts.some(mount=>mount.Type==='volume'&&mount.Name===state.project+'_api-secrets'&&mount.Destination==='/run/crm-secrets'&&mount.RW===true))fail('SECRET_INIT_CHANGED');
      if(!data.Mounts.some(mount=>mount.Type==='volume'&&mount.Name===state.project+'_operational-logs'&&mount.Destination==='/var/lib/crm-operational'&&mount.RW===true))fail('LOG_INIT_CHANGED');
    }
    if(service==='log-purge'){
      if(!state.maintenanceIntent||data.Config.Labels['crm.local.maintenance']!==state.maintenanceIntent||data.Config.User!=='10001:10001'||data.HostConfig.NetworkMode!=='none'||data.Image!==state.applicationImage
          ||!data.Mounts.some(mount=>mount.Type==='volume'&&mount.Name===state.project+'_operational-logs'&&mount.Destination==='/var/lib/crm-operational'&&mount.RW===true))fail('LOG_MAINTENANCE_CHANGED');
    }
    containers.push({id,service,image:data.Image,state:data.State.Status,health:data.State.Health?.Status??'none',exitCode:data.State.ExitCode});
  }
  const resources={containers,networks:[],volumes:[]};
  for(const kind of ['network','volume'])for(const id of await ids(kind,state)){
    if(kind==='network'?!/^[a-f0-9]{64}$/.test(id):!/^[a-z0-9_-]{1,100}$/.test(id))fail('RESOURCE_ID_INVALID');
    const data=JSON.parse(await docker([kind,'inspect',id]))[0];if(!own(data.Labels,state))fail('RESOURCE_OWNERSHIP_CHANGED');
    if(kind==='network'&&(data.Name!==state.project+'_local'||data.Driver!=='bridge'||data.Internal!==false
      ||data.Labels['com.docker.compose.network']!=='local'))fail('LOCAL_BRIDGE_POLICY_CHANGED');
    resources[kind==='network'?'networks':'volumes'].push(id);
  }
  for(const kind of ['container','network','volume']){
    const previous=kind==='container'?(state.containers||[]).map(row=>row.id):state[kind==='network'?'networks':'volumes']||[];
    const found=kind==='container'?resources.containers.map(row=>row.id):resources[kind==='network'?'networks':'volumes'];
    for(const id of previous)if(!found.includes(id)&&await exists(kind,id))fail('RECORDED_RESOURCE_OWNERSHIP_CHANGED');
  }
  return resources;
}
async function remember(state){const found=await inventory(state);const api=found.containers.find(row=>row.service==='api');if(api)state.applicationImage=api.image;state.containers=found.containers;state.networks=found.networks;state.volumes=[...new Set([...(state.volumes||[]),...found.volumes])];await persist(state);return found;}
async function verifyPublication(state,effective){
  const found=await remember(state),mysql=found.containers.find(row=>row.service==='mysql');
  if(!mysql||found.networks.length!==1)fail('PUBLICATION_NAMESPACE_MISSING');
  const network=found.networks[0],name=state.project+'_local';
  const data=JSON.parse(await docker(['inspect',mysql.id]))[0];
  if(data.Id!==mysql.id||!own(data.Config.Labels,state)||data.Image!==mysql.image
    ||![name,network].includes(data.HostConfig.NetworkMode))fail('PUBLICATION_NAMESPACE_CHANGED');
  for(const service of ['api','mail']){
    const row=found.containers.find(item=>item.service===service);if(!row)fail('PUBLICATION_SERVICE_MISSING');
    const shared=JSON.parse(await docker(['inspect',row.id]))[0];
    if(shared.Id!==row.id||!own(shared.Config.Labels,state)||shared.Image!==row.image
      ||shared.HostConfig.NetworkMode!=='container:'+mysql.id
      ||Object.keys(shared.HostConfig.PortBindings||{}).length)fail('NETWORK_NAMESPACE_CHANGED');
  }
  const expected={'8080/tcp':8080,'8025/tcp':8025,...(state.dbPort?{'3306/tcp':state.dbPort}:{})};
  const memberships=data.NetworkSettings?.Networks||{};
  if(Object.keys(memberships).length&&(Object.keys(memberships).join()!==name
    ||memberships[name].NetworkID&&memberships[name].NetworkID!==network))fail('NETWORK_NAMESPACE_CHANGED');
  const requested=data.HostConfig.PortBindings||{};
  if(Object.keys(requested).sort().join()!==Object.keys(expected).sort().join())fail('PORT_BINDING_CHANGED');
  const check=(port,bindings)=>Array.isArray(bindings)&&bindings.length===1&&bindings[0].HostIp==='127.0.0.1'
    &&String(bindings[0].HostPort)===String(expected[port]);
  for(const port of Object.keys(expected))if(!check(port,requested[port]))fail('PORT_BINDING_CHANGED');
  if(effective){
    if(!data.State.Running)fail('PUBLICATION_NAMESPACE_NOT_RUNNING');
    if(Object.keys(memberships).join()!==name||memberships[name].NetworkID!==network)fail('NETWORK_NAMESPACE_CHANGED');
    const actual=data.NetworkSettings?.Ports||{};
    for(const port of Object.keys(expected))if(!check(port,actual[port]))fail('PORT_PUBLICATION_NOT_EFFECTIVE');
    // Exposed-only MySQL ports (3306/33060 with null bindings) are NOT host publications.
    for(const [port,bindings]of Object.entries(actual)){
      if(bindings===null)continue;
      if(!Array.isArray(bindings)||bindings.length&&(!Object.hasOwn(expected,port)||!check(port,bindings)))fail('UNEXPECTED_EFFECTIVE_PUBLICATION');
    }
  }
  state.publication={requested:true,effective,namespaceOwned:true,bridgeEgress:true,apiPort:8080,mailboxPort:8025,databasePort:state.dbPort??null};
  await persist(state);
}
async function publishedHttp(service){
  if(!['api','mail'].includes(service))fail('CLOSED_HOST_PROBE_REQUIRED');if(cancelled)fail('CANCELLED');
  const api=service==='api',correlation=api?randomUUID():null;
  return new Promise((resolve,reject)=>{
    let response,requestClosed=false,responseClosed=false,complete=false,reason=null,bytes=0,status=null,correlationMatched=false,mailMatches=true;
    const finish=()=>{
      if(!requestClosed||response&&!responseClosed)return;
      clearTimeout(timer);if(currentHttp===abort)currentHttp=null;
      if(!reason&&!complete)reason='INCOMPLETE';
      if(reason)reject(Object.assign(new Error('PUBLISHED_HTTP_NOT_READY'),{code:'PUBLISHED_HTTP_NOT_READY',httpCause:reason}));
      else resolve({verified:true,status,bodyBytes:bytes,...(api?{correlationMatched}:{constantBodyMatched:mailMatches})});
    };
    const stop=code=>{reason??=code;request.destroy();response?.destroy();};
    const abort=()=>stop('CANCELLED');
    const request=http.request({hostname:'127.0.0.1',port:api?8080:8025,path:api?'/actuator/health':'/health',method:'GET',
      agent:false,proxyEnv:{},maxHeaderSize:8192,headers:{Connection:'close',...(api?{'X-Correlation-ID':correlation}:{})}},res=>{
      response=res;status=res.statusCode;
      res.once('close',()=>{responseClosed=true;finish();});
      res.once('error',()=>stop('RESPONSE_ERROR'));res.once('aborted',()=>stop('INCOMPLETE'));
      res.on('data',chunk=>{
        const previous=bytes;bytes+=chunk.length;if(bytes>16384){stop('BODY_LIMIT');return;}
        if(!api)for(let index=0;index<chunk.length;index++)if(previous+index>=2||chunk[index]!==[85,80][previous+index])mailMatches=false;
      });
      res.once('end',()=>{
        complete=res.complete&&!res.aborted;
        if(!api&&(!mailMatches||bytes!==2)){reason??='BODY_INVALID';mailMatches=false;}
      });
      if(status!==(api?401:200)){stop('STATUS');return;}
      if(api){
        const values=[];for(let i=0;i<res.rawHeaders.length;i+=2)if(res.rawHeaders[i].toLowerCase()==='x-correlation-id')values.push(res.rawHeaders[i+1]);
        correlationMatched=values.length===1&&values[0]===correlation;if(!correlationMatched)stop('CORRELATION');
      }
    });
    const timer=setTimeout(()=>stop('DEADLINE'),5000);
    currentHttp=abort;
    request.once('error',error=>{reason??=['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EHOSTUNREACH','ENETUNREACH'].includes(error.code)?error.code:'TRANSPORT_ERROR';response?.destroy();});
    request.once('close',()=>{requestClosed=true;finish();});
    if(cancelled)abort();else request.end();
  });
}
async function waitHealthy(state,service,seconds){
  const deadline=Date.now()+seconds*1000;
  while(Date.now()<deadline){if(cancelled)fail('CANCELLED');const found=await remember(state);const row=found.containers.find(row=>row.service===service);
    if(!row)fail('MISSING_OWN_SERVICE');if(row.state!=='running'||row.health==='unhealthy')fail('SERVICE_NOT_HEALTHY');if(row.health==='healthy')return;
    await new Promise(resolve=>setTimeout(resolve,500));}
  fail('READINESS_DEADLINE');
}
async function waitSecretInit(state){
  const deadline=Date.now()+30000;
  while(Date.now()<deadline){if(cancelled)fail('CANCELLED');const row=(await remember(state)).containers.find(row=>row.service==='secret-init');
    if(!row)fail('MISSING_OWN_SERVICE');if(row.state==='exited'){if(row.exitCode!==0)fail('SECRET_INIT_FAILED');return;}
    if(!['created','running'].includes(row.state))fail('SECRET_INIT_FAILED');await new Promise(resolve=>setTimeout(resolve,250));}
  fail('SECRET_INIT_DEADLINE');
}
async function cleanup(state,reset){
  const before=await remember(state);let incomplete=false;
  for(const service of ['api','log-purge','mail','secret-init','mysql'])for(const row of before.containers.filter(row=>row.service===service)){
    if(row.state==='running')await docker(['stop','--time','30',row.id],{timeout:45000});
    const data=JSON.parse(await docker(['inspect',row.id]))[0];if(!own(data.Config.Labels,state)||data.State.Running)fail('STOP_UNCONFIRMED');
    if(service==='api'&&data.State.ExitCode===137)incomplete=true; // Do not equate forced exit to graceful pool disposal.
    await docker(['rm',row.id]);
  }
  for(const id of before.networks){const data=JSON.parse(await docker(['network','inspect',id]))[0];if(!own(data.Labels,state))fail('RESOURCE_OWNERSHIP_CHANGED');await docker(['network','rm',id]);}
  if(reset)for(const id of before.volumes){const data=JSON.parse(await docker(['volume','inspect',id]))[0];if(!own(data.Labels,state))fail('RESOURCE_OWNERSHIP_CHANGED');await docker(['volume','rm',id]);}
  const after=await inventory(state);if(after.containers.length||after.networks.length||reset&&after.volumes.length)fail('CLEANUP_RESIDUE');
  for(const row of before.containers)if(await exists('container',row.id))fail('RECORDED_CONTAINER_REMAINS');
  for(const id of before.networks)if(await exists('network',id))fail('RECORDED_NETWORK_REMAINS');
  if(reset)for(const id of before.volumes)if(await exists('volume',id))fail('RECORDED_VOLUME_REMAINS');
  state.phase=reset?'RESET':'STOPPED';state.cleanup={containersAbsent:true,networksAbsent:true,volumesAbsent:reset?after.volumes.length===0:null,gracefulApiStop:!incomplete};await persist(state);
  if(incomplete)fail('API_FORCED_EXIT_CLEANUP_INCOMPLETE');
}
async function purgeLogs(state){
  const before=await remember(state),volume=state.project+'_operational-logs';
  if(before.containers.some(row=>row.service==='api'&&row.state==='running'))fail('LOG_WRITER_ACTIVE');
  if(!before.volumes.includes(volume)||!/^sha256:[a-f0-9]{64}$/.test(state.applicationImage||''))fail('LOG_STORE_NOT_AVAILABLE');
  state.maintenanceIntent=randomUUID();await persist(state);let id,primary;
  try{
    const labels={'crm.local.stack':'CRM-057','crm.local.run':state.run,'crm.local.owner':state.owner,'com.docker.compose.project':state.project,'com.docker.compose.service':'log-purge','crm.local.maintenance':state.maintenanceIntent};
    id=await docker(['create','--pull','never','--network','none','--read-only','--user','10001:10001','--tmpfs','/tmp:mode=1777',
      ...Object.entries(labels).flatMap(([key,value])=>['--label',key+'='+value]),'--volume',volume+':/var/lib/crm-operational','--entrypoint','java',state.applicationImage,
      '-cp','/opt/crm/tools','com.Guimero.GestionTotal.Observability.OperationalLogMaintenance','purge','/var/lib/crm-operational']);
    if(!/^[a-f0-9]{64}$/.test(id))fail('RESOURCE_ID_INVALID');await remember(state);
    const output=await docker(['start','--attach',id]);const info=JSON.parse(await docker(['inspect',id]))[0];
    if(!own(info.Config.Labels,state)||info.State.Running||info.State.ExitCode!==0||!/^OPERATIONAL_LOG_PURGE deleted=[0-9]{1,5}$/.test(output))fail('LOG_PURGE_INCOMPLETE');
    console.log(output);state.logMaintenance={complete:true,deleted:Number(output.split('=')[1])};
  }catch(error){primary=error;throw error;}finally{
    try{
      if(id&&/^[a-f0-9]{64}$/.test(id)&&await exists('container',id)){
        const info=JSON.parse(await docker(['inspect',id]))[0];if(!own(info.Config.Labels,state)||info.Config.Labels['crm.local.maintenance']!==state.maintenanceIntent)fail('RESOURCE_OWNERSHIP_CHANGED');
        if(info.State.Running)await docker(['stop','--time','10',id]);await docker(['rm',id]);
      }
      await remember(state);
    }catch(error){if(primary)primary.secondaryMaintenanceCode=error.code||'LOG_MAINTENANCE_CLEANUP_UNCONFIRMED';else throw error;}
  }
}
async function createState(dbPort,daemonIdentity,lowMemory=false){
  const run=randomUUID(),owner=randomUUID(),project='crm057-'+run.replaceAll('-',''),schema='crm057_'+run.replaceAll('-','');
  const directory=await safe(path.join(home,run));if(/['\r\n\x00]/.test(directory))fail('UNSUPPORTED_STATE_PATH');await mkdir(directory,{recursive:true,mode:0o700});await mkdir(path.join(directory,'secrets'),{mode:0o700});
  const password=randomBytes(24).toString('hex'),rootPassword=randomBytes(24).toString('hex'),jwt=randomBytes(32).toString('hex');
  for(const [name,value]of Object.entries({DB_PASSWORD:password,DB_ROOT_PASSWORD:rootPassword,JWT_SECRET:jwt,'mysql-health':`[client]\nhost=127.0.0.1\nprotocol=TCP\nuser=crm_local\npassword=${password}\ndatabase=${schema}\n`}))await writeFile(path.join(directory,'secrets',name),value,{flag:'wx',mode:0o600});
  const publicEnv={CRM_RUN_ID:run,CRM_OWNER:owner,CRM_PROJECT:project,CRM_SCHEMA:schema,CRM_STATE_DIR:directory.replaceAll('\\','/')};
  await writeFile(path.join(directory,'runtime.env'),Object.entries(publicEnv).map(([key,value])=>`${key}='${value}'`).join('\n')+'\n',{flag:'wx',mode:0o600});
  if(dbPort)await writeFile(path.join(directory,'db-port.yaml'),`services:\n  mysql:\n    ports:\n      - "127.0.0.1:${dbPort}:3306"\n`,{flag:'wx'});
  if(lowMemory)await writeFile(path.join(directory,'low-memory.yaml'),lowMemoryOverride,{flag:'wx',mode:0o600});
  const files=['Dockerfile','compose.local.yaml','ops/local/local.properties','ops/local/HealthProbe.java','ops/local/MailCapture.java','ops/local/SecretMaterializer.java',
    'backend/src/main/java/com/Guimero/GestionTotal/Observability/PrivateLogFiles.java','backend/src/main/java/com/Guimero/GestionTotal/Observability/OperationalLogMaintenance.java','scripts/local-stack.mjs'];
  const hashes={};for(const file of files)hashes[file]=createHash('sha256').update(await readFile(path.join(root,file))).digest('hex');
  const state={schema:2,scope:'LOCAL_ONLY_NOT_QA_PASS',networkPolicy:'LOCAL_BRIDGE_EGRESS',run,owner,project,database:schema,dbPort:dbPort??null,lowMemory,daemon:daemonIdentity,versions:{operator:2,node:process.versions.node,java:'21.0.12_8',maven:'3.9.16',mysql:'8.0.36',mailCapture:'1-local',secretInit:'2-local',operationalRetentionHours:168},phase:'PREPARED',createdAt:new Date().toISOString(),sources:hashes,containers:[],networks:[],volumes:[]};
  await persist(state);return state;
}
function parseUpOptions(args){let dbPort,lowMemory=false;while(args.length){const option=args.shift();if(option==='--low-memory'&&!lowMemory)lowMemory=true;else if(option==='--db-port'&&dbPort===undefined&&/^\d+$/.test(args[0]||'')){dbPort=+args.shift();if(dbPort<1024||dbPort>65535||[3306,4200,8025,8080].includes(dbPort))fail('INVALID_DB_PORT');}else fail('INVALID_UP_OPTION');}return {dbPort,lowMemory};}
async function main(){
  if(process.versions.node!=='24.14.1')fail('NODE_24_14_1_REQUIRED');
  if(['NODE_OPTIONS','NODE_DEBUG','DEBUG'].some(key=>process.env[key]))fail('AMBIENT_NODE_DEBUG_OPTIONS_UNSUPPORTED');
  const args=process.argv.slice(2),action=args.shift();if(!['up','status','down','reset','purge-logs'].includes(action))fail('USAGE_up_OR_status_down_reset_purge-logs_RUN_UUID');
  let run,dbPort,lowMemory=false;if(action==='up'){({dbPort,lowMemory}=parseUpOptions(args));}
  else {run=args.shift();if(!uuid.test(run||'')||args.length)fail('RUN_UUID_REQUIRED');}
  if(args.length)fail('UNKNOWN_OPTION');await safe(home);await mkdir(home,{recursive:true});const identity=await daemon();let state;
  if(action==='up'){
    // No adoption of occupied API/UI/mail ports, even if another CRM happens to answer there.
    for(const port of [8080,4200,8025,...(dbPort?[dbPort]:[])])await free(port);
    state=await createState(dbPort,identity,lowMemory);
  }else{
    state=JSON.parse(await readFile(await safe(path.join(home,run,'manifest.json')),'utf8'));
    if(state.schema!==2||state.networkPolicy!=='LOCAL_BRIDGE_EGRESS'||state.versions?.operator!==2)fail('RUN_NETWORK_POLICY_VERSION_UNSUPPORTED');
    if(state.run!==run||!uuid.test(state.owner)||state.project!=='crm057-'+run.replaceAll('-','')||state.daemon.id!==identity.id)fail('RUN_OR_DAEMON_CHANGED');
  }
  await verifyLowMemoryProfile(state,action);
  const lock=await open(await safe(path.join(home,state.run,'operation.lock')),'wx');
  const lockIdentity=await lock.stat();let primary=null,secondary=null;
  try {
    if(action==='up'){
      for(const kind of ['container','network','volume']){
        const selection=['--filter',`label=com.docker.compose.project=${state.project}`];
        const prior=await docker(kind==='container'?['ps','-aq',...selection]:[kind,'ls','-q',...selection]);if(prior)fail('NAMESPACE_NOT_EMPTY');
      }
      state.phase='CREATING';state.creationRequested=true;await persist(state);
      console.log(`LOCAL run=${state.run} phase=BUILD_CREATE estimated=2-10min (no services started yet)`);
      await verifyLowMemoryProfile(state,'up');await docker(composeArgs(state,'create','--build'),{timeout:900000});
      // Inventory IDs, labels, images, bindings and volume ownership BEFORE first SQL/start.
      const found=await remember(state);await persist(state);
      if(found.containers.length!==4)fail('SERVICE_INVENTORY_INCOMPLETE');
      await verifyPublication(state,false);
      state.phase='MATERIALIZING_SECRETS';await persist(state);console.log(`LOCAL run=${state.run} phase=${state.phase} estimated=up-to-30s`);await verifyLowMemoryProfile(state,'up');await docker(composeArgs(state,'start','secret-init'));await waitSecretInit(state);
      for(const service of ['mysql','mail','api']){if(cancelled)fail('CANCELLED');state.phase='STARTING_'+service.toUpperCase();await persist(state);console.log(`LOCAL run=${state.run} phase=${state.phase} estimated=up-to-180s`);await verifyLowMemoryProfile(state,'up');await docker(composeArgs(state,'start',service));if(service==='mysql')await verifyPublication(state,true);await waitHealthy(state,service,180);}
      state.phase='VERIFYING_HOST_PUBLICATION';await persist(state);await verifyPublication(state,true);
      state.phase='VERIFYING_HOST_API';await persist(state);const apiHost=await publishedHttp('api');
      state.phase='VERIFYING_HOST_MAIL';await persist(state);const mailHost=await publishedHttp('mail');
      state.hostHttp={api:apiHost,mail:mailHost};
      await verifyPublication(state,true);if(cancelled)fail('CANCELLED');
      state.phase='READY';state.readiness={mysql:'healthy',mail:'healthy',api:'healthy'};state.readinessScope='INTERNAL_HEALTH_AND_HOST_HTTP';await persist(state);if(cancelled)fail('CANCELLED');
      console.log(`LOCAL run=${state.run} READY scope=INTERNAL_HEALTH_AND_HOST_HTTP apiHostStatus=401 mailHostStatus=200 api=http://localhost:8080/api mailbox=http://localhost:8025 frontend=host:4200`);
    }else if(action==='purge-logs'){console.log(`LOCAL run=${state.run} phase=LOG_PURGE estimated=up-to-30s`);await purgeLogs(state);
    }else if(action==='status'){
      const current=await inventory(state);await persist(state);console.log(JSON.stringify({run:state.run,phase:state.phase,services:current.containers.map(({service,state,health})=>({service,state,health})),databaseHostPublished:!!state.dbPort},null,2));
    }else {console.log(`LOCAL run=${state.run} phase=${action.toUpperCase()} estimated=up-to-2min`);await cleanup(state,action==='reset');}
  }catch(error){primary={code:error.code||'LOCAL_OPERATION_FAILED',nativeExit:error.nativeExit??1,phase:state.phase,timedOut:error.timedOut??false,outputOverflow:error.overflow??false,captureCode:error.captureCode??'NONE',stderrBytes:error.stderrBytes??0,httpCause:error.httpCause??null};
    if(error.secondaryMaintenanceCode)secondary={code:error.secondaryMaintenanceCode};
    console.error(`INCIDENCIA LOCAL: ${primary.code} phase=${primary.phase}; no raw Docker/app logs exported.`);
    if(action==='up'&&state.creationRequested){try{await cleanup(state,true);}catch(cleanupError){secondary={code:cleanupError.code||'CLEANUP_UNCONFIRMED'};}}
    state.phase='FAILED';state.failure=primary;state.secondaryCleanup=secondary;await persist(state);
  }finally{
    const actual=await lstat(await safe(path.join(home,state.run,'operation.lock')));if(actual.dev!==lockIdentity.dev||actual.ino!==lockIdentity.ino)fail('LOCK_IDENTITY_CHANGED');
    await unlink(path.join(home,state.run,'operation.lock'));await lock.close();
  }
  if(primary)process.exitCode=cancelled?130:primary.nativeExit||1;
}
main().catch(error=>{console.error(`INCIDENCIA LOCAL: ${error.code||'LOCAL_OPERATION_FAILED'}${error.port?` port=${error.port}`:''}; no retry or raw diagnostic.`);process.exitCode=1;});
