// Closed child, controlled by original FD capability and bounded native IPC pipe. Never called by legacy browser routes.
import path from 'node:path';
import fs from 'node:fs';
import { cp, mkdir, readFile, writeFile, stat, realpath } from 'node:fs/promises';
import net from 'node:net';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { OriginalOutputCapture, root, frontend, owned, treeDigest, shaFile } from './qa-runtime.mjs';
import { openControlReceiver } from './qa-process-effects.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';

const raw = process.stdout.write.bind(process.stdout), out = process.stdout.write, err = process.stderr.write;
const capture = new OriginalOutputCapture();
const captureWrite = channel => function(value, encoding, callback) {
  try { capture.write(channel, Buffer.isBuffer(value) ? value : Buffer.from(value, typeof encoding === 'string' ? encoding : 'utf8')); }
  catch { capture.failed = true; }
  const done = typeof encoding === 'function' ? encoding : callback; if(done) queueMicrotask(done); return !capture.failed;
};
const installedOut = process.stdout.write = captureWrite('stdout'), installedErr = process.stderr.write = captureWrite('stderr');
const protocol = value => raw(value + '\n');
const secrets = new Set();
let receiver, controlTimer, config, server, browser, browserServer, context, broker, build, buildDone, ipc, closing;
let closed = false, cancelled = false, closeFailure = false, finishing=false, input, result, binding;
let injectedFailure=false,probeReached=false,resolveStop;
let flowComplete=false,wire;
let requests=0,consoleEvents=0;
const consoleCaptures=new Set();
const stopped=new Promise(resolve=>{resolveStop=resolve;});
class InjectedBrowserFailure extends Error { }
const check = value => { if(!value) throw new Error('BUSINESS_BROWSER_ASSERTION_FAILED'); };
function encode(value) { const data=Buffer.from(JSON.stringify(value));check(data.length>0 && data.length<=4096);const header=Buffer.alloc(4);header.writeUInt32BE(data.length);return Buffer.concat([header,data]); }
function channel(stream) {
  let buffered=Buffer.alloc(0), resolve, reject, timer, ended=false, incomplete=false;
  const messages=[];
  stream.on('data', bytes => {
    if(incomplete)return;
    if(buffered.length+bytes.length>8192){incomplete=true;reject?.(new Error('BROKER_FRAME_LIMIT'));stream.destroy();return;}
    buffered=Buffer.concat([buffered,bytes]);
    if(buffered.length && !timer)timer=setTimeout(()=>{incomplete=true;reject?.(new Error('BROKER_FRAME_TIMEOUT'));stream.destroy();},5000);
    try {
      while(buffered.length>=4) {
        const length=buffered.readUInt32BE();check(length>0 && length<=4096);
        if(buffered.length<length+4)break;
        const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffered.subarray(4,4+length)));
        buffered=buffered.subarray(4+length);if(resolve){const done=resolve;resolve=reject=null;done(value);}else{check(messages.length<2);messages.push(value);}
      }
      if(!buffered.length){clearTimeout(timer);timer=null;}
    } catch {incomplete=true;reject?.(new Error('BROKER_FRAME_INVALID'));stream.destroy();}
  });
  stream.on('end',()=>{ended=true;if(buffered.length)incomplete=true;reject?.(new Error('BROKER_EOF'));});
  stream.on('error',()=>{incomplete=true;reject?.(new Error('BROKER_IO_FAILED'));});
  return {
    send: value=>new Promise((done,fail)=>stream.write(encode(value),error=>error?fail(new Error('BROKER_WRITE_FAILED')):done())),
    next: (timeout=180000)=>messages.length?Promise.resolve(messages.shift()):new Promise((done,fail)=>{
      if(ended||incomplete||resolve){fail(new Error('BROKER_STATE_INVALID'));return;}resolve=done;reject=fail;
      const deadline=setTimeout(()=>{resolve=reject=null;fail(new Error('BROKER_OPERATION_TIMEOUT'));},timeout);
      resolve=value=>{clearTimeout(deadline);done(value);};reject=error=>{clearTimeout(deadline);fail(error);};
    }),
    healthy:()=>!incomplete && !buffered.length,
  };
}
function closeAll() { return closing ??= (async()=>{
  closed=true;
  try { await context?.close();await Promise.all([...consoleCaptures]); await browser?.close();await browserServer?.close();if(browser)check(!browser.isConnected());if(browserServer)check(browserServer.process().exitCode!==null); } catch { closeFailure=true; }
  if(build) { try { build.postMessage('STOP');await buildDone; } catch { closeFailure=true; } }
  if(server) {
    try { const port=server.address()?.port;await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeIdleConnections();});check(!server.listening);
      if(port)await new Promise((resolve,reject)=>{const probe=net.createConnection({host:'127.0.0.1',port});probe.once('connect',()=>{probe.destroy();reject(new Error('FRONTEND_LISTENER_REMAINS'));});probe.once('error',error=>error.code==='ECONNREFUSED'?resolve():reject(new Error('FRONTEND_LISTENER_UNCONFIRMED')));}); }
    catch { closeFailure=true; }
  }
  // EOF is the final private acknowledgement that all browser/frontend resources above have drained.
  if(broker) { try {
    if(flowComplete&&!closeFailure){await wire.send({...binding,op:'assert-row',caseId:config.caseId,alias:'channel',assertion:'closed'});const answer=await wire.next(5000);check(answer.ok===true&&answer.verified===true);}
    await new Promise(resolve=>broker.end(resolve));broker.destroy();
  } catch {closeFailure=true;broker.destroy();} }
})(); }
async function buildFrontend(directory, env) {
  let observation;
  build=new Worker(new URL('./qa-business-browser-build.mjs',import.meta.url),{workerData:{directory},env,stdout:true,stderr:true});
  build.stdout.on('data',bytes=>{try{capture.write('stdout',bytes);}catch{capture.failed=true;}});
  build.stderr.on('data',bytes=>{try{capture.write('stderr',bytes);}catch{capture.failed=true;}});
  build.on('message',value=>{if(value?.schema===1 && typeof value.complete==='boolean' && value.stopped===true)observation=value;});
  buildDone=new Promise((resolve,reject)=>{build.once('error',()=>reject(new Error('BUILDER_WORKER_FAILED')));build.once('exit',code=>code===0 && observation?.stopped?resolve(observation):reject(new Error('BUILDER_CLOSE_INCOMPLETE')));});
  const observed=await buildDone;check(observed.complete && !closed);build=null;return observed;
}
async function run() {
  check(process.argv.length===2 && process.env.CRM_QA_CHECKOUT_ROOT===await realpath(root));
  receiver=await openControlReceiver(process.env.CRM_QA_STOP_FILE,process.env.CRM_QA_RUN_ID,process.env.CRM_QA_CONTROL_RESOURCE,process.env.CRM_QA_CONTROL_HASH,owned);
  const ack=phase=>protocol(`CRM_QA_CONTROL run=${process.env.CRM_QA_RUN_ID} resource=${process.env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${process.pid} phase=${phase}`);
  ack('BOUND');check(await receiver.bootstrapAllowed() && !await receiver.stopped());
  controlTimer=setInterval(()=>{void receiver.stopped().then(stopped=>{if(stopped){cancelled=true;void closeAll().finally(resolveStop);}},()=>{if(!finishing){closeFailure=true;void closeAll().finally(resolveStop);}});},100);
  check(process.connected && typeof process.send==='function');ipc=process;input=privateMessages(process);config=await input.next(5000);
  check(Object.keys(config).sort().join() === 'caseId,controlMode,directory,executable,executableSha256,installationSha256,operation,resource,run');
  check(['NONE','FAILURE','CANCEL'].includes(config.controlMode)&&(config.controlMode==='NONE'||config.caseId==='B3'));
  check(/^B[1-6]$/.test(config.caseId) && config.run===process.env.CRM_QA_RUN_ID && /^[a-f0-9-]{36}$/.test(config.operation) && /^[a-f0-9-]{36}$/.test(config.resource));
  const directory=await owned(config.directory);check(directory.startsWith(path.join(root,'reports')+path.sep));
  const modules=path.join(frontend,'node_modules'), omitted=new Set(['.bin','.cache','.vite']);
  const before=await treeDigest(modules,omitted);
  check(before.sha256===config.installationSha256);
  await mkdir(directory,{recursive:false});
  for(const name of ['src','public','angular.json','package.json','package-lock.json','tsconfig.json','tsconfig.app.json'])
    await cp(await owned(path.join(frontend,name)),path.join(directory,name),{recursive:true,errorOnExist:true,force:false,filter:()=>{check(!closed);return true;}});
  await cp(modules,path.join(directory,'node_modules'),{recursive:true,errorOnExist:true,force:false,
    filter:source=>{check(!closed);return !source.split(path.sep).some(part=>omitted.has(part));}});
  check((await treeDigest(path.join(directory,'node_modules'),omitted)).sha256===before.sha256);
  const angular=JSON.parse(await readFile(path.join(directory,'angular.json'),'utf8'));
  angular.cli={...angular.cli,analytics:false,cache:{enabled:true,path:'.angular/cache'}};
  await writeFile(path.join(directory,'angular.json'),JSON.stringify(angular));
  let ready=false;
  server=http.createServer(async(request,response)=>{
    try {
      if(!ready || request.method!=='GET'){response.writeHead(503);response.end();return;}
      const url=new URL(request.url,'http://127.0.0.1');check(!url.pathname.includes('..'));
      let file=path.join(directory,'dist','browser',decodeURIComponent(url.pathname));
      if(!file.startsWith(path.join(directory,'dist','browser')+path.sep))file=path.join(directory,'dist','browser','index.html');
      try{check((await stat(file)).isFile());}catch{file=path.join(directory,'dist','browser','index.html');}
      const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'}[path.extname(file)]||'application/octet-stream';
      response.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});const stream=fs.createReadStream(file);stream.once('error',()=>response.destroy());stream.pipe(response);
    }catch{response.writeHead(500);response.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin=`http://127.0.0.1:${server.address().port}`;check(![8080,4200].includes(server.address().port));
  const nonce=randomBytes(32).toString('base64url');secrets.add(nonce);
  await input.send({caseId:config.caseId,nonce,origin});
  const peer=await input.next();check(Object.keys(peer).sort().join()==='port,session' && Number.isInteger(peer.port) && peer.port>0 && peer.port<65536 && /^[a-f0-9-]{36}$/.test(peer.session));
  broker=net.createConnection({host:'127.0.0.1',port:peer.port});await new Promise((resolve,reject)=>{broker.once('connect',resolve);broker.once('error',()=>reject(new Error('BROKER_CONNECT_FAILED')));});
  wire=channel(broker);binding={run:config.run,operation:config.operation,resource:config.resource,session:peer.session,nonce};
  await wire.send(binding);const setup=await wire.next(5000);check(setup.ok===true && setup.caseId===config.caseId);
  const api=new URL(setup.apiOrigin);check(api.protocol==='http:' && api.hostname==='127.0.0.1' && api.port && ![8080,4200].includes(+api.port));
  for(const a of Object.values(setup.accounts))for(const field of ['password','email']){check(typeof a[field]==='string');secrets.add(a[field]);}
  await writeFile(path.join(directory,'src/environments/environment.development.ts'),`export const environment = { production: false, apiUrl: ${JSON.stringify(setup.apiOrigin+'/api')} };\n`);
  const toolEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('CRM_QA_')&&!/^(DOCKER|TESTCONTAINERS)_/.test(key)));
  toolEnv.NG_BUILD_MAX_WORKERS='1';await buildFrontend(directory,toolEnv);check(!capture.failed);ready=true;
  check(await shaFile(config.executable)===config.executableSha256);
  const require=createRequire(path.join(directory,'package.json'));const {chromium,expect}=require('@playwright/test');
  browserServer=await chromium.launchServer({executablePath:config.executable,headless:true,env:toolEnv,host:'127.0.0.1',port:0});
  browser=await chromium.connect(browserServer.wsEndpoint());
  context=await browser.newContext({baseURL:origin,serviceWorkers:'block'});context.setDefaultTimeout(15000);
  const page=await context.newPage();let unexpected=false;
  page.on('console',message=>{
    const pending=(async()=>{
      try {
        check(message.text().length<=65536&&message.args().length<=16&&++consoleEvents<=256);
        capture.write('stdout',Buffer.from(message.text()+'\n'));
        for(const argument of message.args()){
          const original=await argument.evaluate(value=>{
            let nodes=0,characters=0;const seen=new WeakSet();
            const copy=(item,depth)=>{
              if(depth>8||++nodes>1024)throw new Error('CONSOLE_LIMIT');
              if(item===null||typeof item!=='object'){const text=String(item);characters+=text.length;if(characters>65536)throw new Error('CONSOLE_LIMIT');return text;}
              if(seen.has(item))throw new Error('CONSOLE_CYCLE');seen.add(item);
              const names=Object.getOwnPropertyNames(item);if(names.length>128)throw new Error('CONSOLE_LIMIT');const result={};
              for(const name of names)result[name]=copy(item[name],depth+1);return result;
            };
            const result=JSON.stringify(copy(value,0));if(result.length>65536)throw new Error('CONSOLE_LIMIT');return result;
          });capture.write('stdout',Buffer.from(original+'\n'));
        }
      }catch{capture.failed=true;}
    })();consoleCaptures.add(pending);void pending.finally(()=>consoleCaptures.delete(pending));
  });
  page.on('request',request=>{if(request.url().startsWith(setup.apiOrigin+'/api'))requests++;});
  page.on('response',response=>{if(response.url().startsWith(setup.apiOrigin+'/api') && (response.status()>=500 || response.status()===429))unexpected=true;});
  const sql=async(alias,assertion)=>{await wire.send({...binding,op:'assert-row',caseId:config.caseId,alias,assertion});const answer=await wire.next(5000);check(answer.ok===true && answer.verified===true);};
  const mail=async alias=>{await wire.send({...binding,op:'await-confirmation',caseId:config.caseId,alias});const answer=await wire.next(5000);check(answer.ok===true);const url=new URL(answer.url);check(url.origin===origin && url.pathname==='/verificar-email' && /^[A-Za-z0-9_-]{32,256}$/.test(url.searchParams.get('token')||''));secrets.add(url.searchParams.get('token'));return answer.url;};
  const response=async(path,method,status,action)=>{const pending=page.waitForResponse(r=>new URL(r.url()).pathname==='/api'+path && r.request().method()===method);await action();const observed=await pending;check(observed.status()===status);return observed;};
  const fill=async(scope,values)=>{for(const [field,value]of Object.entries(values))await scope.locator(`[formcontrolname="${field}"]`).fill(value);};
  const login=async(account,status=200)=>{
    await page.goto('/iniciar-sesion');await fill(page,{email:account.email,password:account.password});
    const observed=await response('/auth/login','POST',status,()=>page.getByRole('button',{name:/Iniciar Sesión/}).click());
    if(status===200){const body=await observed.json();for(const key of ['access','refresh']){check(typeof body[key]==='string');secrets.add(body[key]);}await expect(page).toHaveURL(/\/dashboard\/(usuarios|clientes)$/);}
    else check((await observed.json()).code==='EMAIL_NOT_VERIFIED');
  };
  const logout=async()=>{await page.getByRole('button',{name:/Cerrar sesión/}).click();await expect(page).toHaveURL(/\/iniciar-sesion$/);};
  const modal=title=>page.getByRole('dialog').filter({hasText:title});
  const rows=()=>page.locator('app-data-table tbody tr').filter({has:page.locator('button')});
  const editRecord = async (entity, route, field, original, replacement, submit) => {
    const row = rows().filter({ hasText: original });
    await expect(row).toHaveCount(1);
    await row.getByRole('button').nth(1).click();
    const edit = modal('Editar ' + entity);
    // The dialog opens before the GET populates the controls.
    const input = edit.locator(`[formcontrolname="${field}"]`);
    await expect(input).toHaveValue(original);
    await input.fill(replacement);
    if (route === 'tasks') await edit.locator('[formcontrolname="status"]').selectOption('DONE');
    const [updated] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PUT'
        && new URL(r.url()).pathname.startsWith('/api/' + route + '/')),
      edit.getByRole('button', { name: submit }).click(),
    ]);
    check(updated.status() === 200);
    await expect(edit).not.toBeVisible();
  };
  const createClient=async()=>{
    await page.goto('/dashboard/clientes');await page.getByRole('button',{name:'Nuevo Cliente'}).click();const form=modal('Crear Cliente');
    await fill(form,{name:'Browser',lastname:'Cliente',email:'browsercl@example.invalid',dni:'12345678',dateOfBirth:'1990-01-01',phone:'1234567890'});
    await form.locator('[formcontrolname="responsibleUserId"]').selectOption(setup.accounts.admin.id);
    await response('/clients','POST',201,()=>form.getByRole('button',{name:'Crear cliente'}).click());await expect(form).not.toBeVisible();
  };
  const erase=async(alias,route,hard)=>{
    const row=rows().first();const idPromise=page.waitForResponse(r=>new URL(r.url()).pathname.startsWith('/api/'+route+'/') && r.request().method()==='DELETE');
    await row.getByRole('button').nth(hard?3:2).click();const confirm=modal('Confirmar Eliminación');
    await confirm.getByRole('button',{name:hard?/Eliminar/:/Ocultar/}).click();check((await idPromise).status()===204);await expect(confirm).not.toBeVisible();
    if(hard)await expect(rows()).toHaveCount(0);else await page.reload();await sql(alias,hard?'absent':'hidden');
  };
  if(config.caseId==='B1') {
    const a=setup.accounts.public;await page.goto('/registrarse');await fill(page,{username:a.username,email:a.email,name:a.name,lastname:a.lastname,password:a.password,confirmPassword:a.password});
    await response('/auth/register','POST',201,()=>page.getByRole('button',{name:/Crear Cuenta/}).click());await sql('public','pending');await login(a,403);
    await page.goto(await mail('public'));await expect(page.getByRole('heading',{name:'Email confirmado'})).toBeVisible();await sql('public','confirmed');await login(a);await expect(page).toHaveURL(/\/dashboard\/clientes$/);
  } else if(config.caseId==='B2') {
    await login(setup.accounts.admin);await page.getByRole('button',{name:'Nuevo Usuario'}).click();const form=modal('Crear Usuario'),a=setup.accounts.created;
    await fill(form,{username:a.username,password:a.password,name:a.name,lastname:a.lastname,email:a.email});await response('/users','POST',201,()=>form.getByRole('button',{name:'Crear Usuario',exact:true}).click());
    await expect(form).not.toBeVisible();await sql('created','pending');await logout();await login(a,403);await page.goto(await mail('created'));
    await expect(page.getByRole('heading',{name:'Email confirmado'})).toBeVisible();await sql('created','confirmed');await login(a);await expect(page).toHaveURL(/\/dashboard\/clientes$/);
  } else if(['B3','B4','B5'].includes(config.caseId)) {
    await login(setup.accounts.admin);
    if(config.caseId==='B3') {
      await page.goto('/dashboard/empresas');await page.getByRole('button',{name:'Nueva Empresa'}).click();const form=modal('Crear Empresa');
      await fill(form,{name:'BrowserEmpresa',cuit:'20123456789',email:'browserco@example.invalid',phone:'1234567890'});await response('/companies','POST',201,()=>form.getByRole('button',{name:'Crear empresa'}).click());
      await expect(form).not.toBeVisible();await sql('company','created');
      if(config.controlMode==='FAILURE')throw new InjectedBrowserFailure();
      if(config.controlMode==='CANCEL'){
        probeReached=true;protocol(`CRM_QA_BROWSER_PROBE run=${process.env.CRM_QA_RUN_ID} resource=${process.env.CRM_QA_CONTROL_RESOURCE} phase=AFTER_COMPANY_SQL`);
        let timer;try{await Promise.race([stopped,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('BOUND_BROWSER_STOP_TIMEOUT')),5000);})]);}finally{clearTimeout(timer);}
        throw new Error('BOUND_BROWSER_CANCELLED');
      }
      await editRecord('Empresa', 'companies', 'name', 'BrowserEmpresa', 'BrowserEditada', 'Guardar cambios');
      await page.reload();
      await expect(rows().first()).toContainText('BrowserEditada');
      await response('/companies/search','GET',200,()=>page.getByPlaceholder('Buscar empresas...').fill('BrowserEditada'));
      await expect(rows()).toHaveCount(1);
      await sql('company','updated');
      await erase('company','companies',false);
      await erase('company','companies',true);
    } else {
      await createClient();if(config.caseId==='B4') {
        await sql('client','created');
        await editRecord('Cliente', 'clients', 'lastname', 'Cliente', 'Editado', 'Guardar cambios');
        await page.reload();
        await expect(rows().first()).toContainText('Editado');
        await response('/clients/search','GET',200,()=>page.getByPlaceholder(/Buscar por cliente/).fill('Editado'));
        await expect(rows()).toHaveCount(1);
        await sql('client','updated');
        await erase('client','clients',false);
        await erase('client','clients',true);
      } else {
        await page.goto('/dashboard/tareas');await page.getByRole('button',{name:'Nueva Tarea'}).click();const form=modal('Crear Tarea');await fill(form,{title:'BrowserTarea',description:'Prueba real',dueDate:'2099-01-01'});
        await form.locator('[formcontrolname="assignedUserId"]').selectOption(setup.accounts.admin.id);const option=form.locator('[formcontrolname="clientId"] option').filter({hasText:'Browser Cliente'});await expect(option).toHaveCount(1);await form.locator('[formcontrolname="clientId"]').selectOption(await option.getAttribute('value'));
        await response('/tasks','POST',201,()=>form.getByRole('button',{name:'Crear tarea'}).click());await expect(form).not.toBeVisible();await sql('task','created');
        await editRecord('Tarea', 'tasks', 'title', 'BrowserTarea', 'BrowserEditada', 'Actualizar tarea');
        await page.reload();
        await expect(rows().first()).toContainText('BrowserEditada');
        await response('/tasks/search','GET',200,()=>page.getByPlaceholder(/Buscar por título/).fill('BrowserEditada'));
        await expect(rows()).toHaveCount(1);
        await sql('task','updated');
        await erase('task','tasks',false);
        await erase('task','tasks',true);
      }
    }
  } else {
    await page.goto('/#contacto');await page.getByLabel('Nombre completo').fill('Visitante');await page.getByLabel('Email').fill('visitor@example.invalid');await page.getByLabel('Empresa').fill('Empresa');
    await page.getByLabel('Asunto').fill('BrowserConsulta');await page.getByLabel('Mensaje').fill('Mensaje real');await response('/contact-message','POST',201,()=>page.getByRole('button',{name:/Enviar Mensaje/}).click());await sql('contact','created');
    await login(setup.accounts.admin);await page.goto('/dashboard/contactos');await response('/contact-message/search','GET',200,()=>page.getByPlaceholder(/Buscar por nombre/).fill('BrowserConsulta'));await expect(rows()).toHaveCount(1);await page.getByRole('button',{name:'Leer mensaje'}).click();await expect(modal('Detalle del mensaje')).toContainText('Mensaje real');
    await modal('Detalle del mensaje').getByRole('button',{name:'Cerrar'}).click();await page.reload();await expect(rows().first()).toContainText('BrowserConsulta');await logout();await login(setup.accounts.regular);await page.goto('/dashboard/contactos');await expect(page).toHaveURL(/\/dashboard\/clientes$/);await expect(page.getByRole('link',{name:'Contactos',exact:true})).toHaveCount(0);
    const denied=await page.evaluate(async api=>{const response=await fetch(api+'/api/contact-message',{headers:{Authorization:'Bearer '+localStorage.getItem('crm_access_token')}});const body=await response.json();return {status:response.status,code:body.code};},setup.apiOrigin);
    check(denied.status===403 && denied.code==='ACCESS_DENIED');await sql('contact','complete');
  }
  check(!unexpected && requests>0 && requests<=100 && wire.healthy());
  flowComplete=true;
  await closeAll();check(!closeFailure && !cancelled);
  check((await treeDigest(modules,omitted)).sha256===before.sha256 && (await treeDigest(path.join(directory,'node_modules'),omitted)).sha256===before.sha256);
  result={schema:1,caseId:config.caseId,passed:true,resourcesClosed:true,captureSafe:false,requests,installationSha256:before.sha256};
}
try { await run(); }
catch(error) {
  injectedFailure=error instanceof InjectedBrowserFailure;
  const frame=String(error?.stack||'').split('\n').map(line=>line.match(/qa-business-browser-worker\.mjs:(\d+):/)).find(Boolean);
  result={schema:1,caseId:config?.caseId||'NONE',passed:false,resourcesClosed:false,captureSafe:false,requests,failureLine:frame?+frame[1]:0};
}
finally {
  await closeAll();finishing=true;clearInterval(controlTimer);
  try { if(ipc?.connected)ipc.disconnect();await receiver?.close(); } catch {closeFailure=true;}
  try {
    check(process.stdout.write===installedOut && process.stderr.write===installedErr);
    capture.end('stdout');capture.end('stderr');check(capture.verified());
    const text=capture.text('stdout')+'\n'+capture.text('stderr');
    for(const secret of secrets)for(const variant of [secret,encodeURIComponent(secret),JSON.stringify(secret).slice(1,-1)])check(!text.includes(variant));
    result.captureSafe=true;
  } catch {result.captureSafe=false;}
  result.resourcesClosed=!closeFailure && closed;result.cancelled=cancelled;result.injectedFailure=injectedFailure;result.probeReached=probeReached;result.passed=result.passed && result.resourcesClosed && result.captureSafe && !cancelled;
  result.consoleEvents=consoleEvents;
  if(browserServer){const process=browserServer.process();result.browserProcess={pid:process.pid,exitCode:process.exitCode,signal:process.signalCode};}
  process.stdout.write=out;process.stderr.write=err;
  if(receiver && result.resourcesClosed)protocol(`CRM_QA_CONTROL run=${process.env.CRM_QA_RUN_ID} resource=${process.env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${process.pid} phase=CLOSED`);
  protocol('CRM_QA_BROWSER_END '+JSON.stringify(result));process.exit(result.passed?0:cancelled?130:1);
}
