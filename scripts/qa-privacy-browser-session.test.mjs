import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { runPrivacyBrowserSession } from './qa-privacy-browser-session.mjs';
import { createPrivacyBrowserRemember } from './qa-privacy-browser-e2b-worker.mjs';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
// Real SESSION core, Remember/capture/Map. Page/Angular/HTTP/backend/Clock/SQL/Java AUX/wire are FAKE.
// Never use secret assertion operands or emit frames/headers/body/native error detail to TAP.
const check=(v,label='SESSION_FAKE_CONTRACT')=>assert.ok(v,label),origin='http://127.0.0.1:45127',apiOrigin='http://127.0.0.1:45128';
const account=Object.freeze({email:'session-user@example.invalid',password:'Session-correct-password!'}),invalidPassword='Session-negative-password!';
const verification='V'.repeat(48),a1='session-actual-ui-access-one',r1='session-actual-ui-refresh-one',a2='session-actual-ui-access-two',r2='session-actual-ui-refresh-two';
const negativeBody=JSON.stringify({email:account.email,password:invalidPassword}),loginBody=JSON.stringify(account);
const secrets=[account.email,account.password,invalidPassword,verification,a1,r1,a2,r2,negativeBody];
const rawError=()=>new Error(secrets.join(' ')),deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};},tick=()=>new Promise(resolve=>setImmediate(resolve));
const binding=()=>({run:'20261030010000000-11111111-1111-4111-8111-111111111111',resource:'22222222-2222-4222-8222-222222222222',operation:'33333333-3333-4333-8333-333333333333',session:'44444444-4444-4444-8444-444444444444',nonce:'Q'.repeat(43)});
const denial=text=>({status:401,code:'AUTHENTICATION_FAILED',message:text,errors:{}});
function fixture(config={}){
  const events=[],http=new EventEmitter(),context=new EventEmitter(),capture=new PrivacyBrowserCapture();context.pages=()=>[];context.close=async()=>context.emit('close');const attachment=capture.attach(context);
  context.emit('console',{args:()=>[],text:()=> 'ordinary SESSION diagnostic',type:()=> 'log',location:()=>({url:'',line:0,column:0})});
  const state={alive:true,expired:false,completed:{companies:false,clients:false},frames:[],requests:[],responses:[],route:'',email:'',password:'',login:0,searches:0,hookCalls:[],access:a1,refresh:r1};
  const mark=async name=>{events.push(name);if(config.touch)await config.touch(name);};
  const emit=(name,method,path,status,body,auth=null,postData=null)=>{
    const selected=config.phase===name;if(selected&&Object.hasOwn(config,'status'))status=config.status;if(selected&&Object.hasOwn(config,'body'))body=config.body;
    const request={url:()=> (selected&&config.wrongOrigin?origin:apiOrigin)+(selected&&config.url?config.url:path),method:()=>selected&&config.method?config.method:method,
      headers:()=>selected&&Object.hasOwn(config,'headers')?config.headers:auth?{authorization:auth}:{},postData:()=>selected&&Object.hasOwn(config,'postData')?config.postData:postData};
    if(selected&&config.missingPostData)delete request.postData;if(selected&&config.missingHeaders)delete request.headers;
    state.requests.push({name,request});http.emit('request',request);
    const response={url:request.url,request:()=>selected&&config.clone?{...request}:request,status:()=>status,
      async json(){await mark('json:'+name);if(config.jsonWait&&name===config.phase)await config.jsonWait.promise;return body;},async finished(){await mark('finished:'+name);if(config.initialWait&&name===config.initialWaitKind)await config.initialWait.promise;
        if(name==='companies'||name==='clients')state.completed[name]=true;return selected&&config.finishedError?rawError():null;}};
    const send=()=>http.emit('response',response);state.responses.push({name,response,send});if(!(selected&&config.suppress)){send();if(selected&&config.duplicate)send();}return {request,response,send};
  };
  const traffic=(path='/api/other',method='GET')=>emit('aux',method,path,200,{},method==='GET'?'Bearer '+state.access:null);
  const button=name=>({async click(options){check(Object.keys(options).join()==='timeout'&&options.timeout===15000,'STRICT_CLICK_OPTIONS');await mark('click:'+name);
    if(name==='Iniciar Sesión'){
      check(state.route==='/iniciar-sesion'&&state.email===account.email,'ACTUAL_FAKE_LOGIN_ROUTE');state.login++;
      if(state.login===1){check(state.password===invalidPassword);emit('negative','POST','/api/auth/login',401,denial('Autenticación inválida'),null,negativeBody);}
      else{check(state.password===account.password);const loginResponse=emit('login','POST','/api/auth/login',200,{access:a1,refresh:r1,role:'USER'},null,loginBody);if(loginResponse.response.status()===200){state.route='/dashboard/clientes';
        emit('companies','GET','/api/companies?page=0&size=1000',200,{content:[]},'Bearer '+a1);emit('clients','GET','/api/clients?page=0&size=10',200,{content:[]},'Bearer '+a1);
        if(config.extraTraffic){traffic();traffic('/api/clients','OPTIONS');}}}
    }else{check(name==='Cerrar sesión'&&state.refresh===r2);emit('logout','POST','/api/auth/logout',204,{},null,JSON.stringify({refresh:r2}));state.route='/iniciar-sesion';}
    await mark('action:'+ (name==='Cerrar sesión'?'logout':state.login===1?'negative':'login'));
  }});
  const page={on:(name,fn)=>{events.push('on:'+name);http.on(name,fn);},off:(name,fn)=>{events.push('off:'+name);http.off(name,fn);},
    async goto(url,options){check(url===origin+'/iniciar-sesion'&&options.timeout===15000);state.route='/iniciar-sesion';await mark('goto');},
    async waitForURL(url,options){check(url===origin+state.route&&options.timeout===15000,'OBSERVED_FAKE_ROUTE');await mark('url:'+state.route);},
    locator(selector){if(selector.startsWith('[formcontrolname='))return {async fill(value,options){check(options.timeout===15000);check(capture.secretSummary().counts.body===1&&capture.secretSummary().counts.verification===1,'INPUTS_AND_VERIFICATION_BEFORE_UI');
      if(selector.includes('email'))state.email=value;else state.password=value;await mark('fill:credentials');}};
      check(selector==='.auth-card [role="alert"] .small','ACTUAL_ERROR_SELECTOR');return {async waitFor(options){check(options.timeout===15000&&options.state==='visible');await mark('error:visible');},async textContent(){await mark('error:text');return config.errorText??'Autenticación inválida';}};},
    getByRole(role,options){if(role==='heading'){check(options.name==='Clientes'&&options.exact===true);return {async waitFor(settings){check(settings.timeout===15000&&state.route==='/dashboard/clientes');await mark('heading:Clientes');}};}
      check(role==='button'&&options===undefined,'ROLE_ONLY_WITHOUT_ACCESSIBLE_ICON_NAME');return {filter(value){const regex=value.hasText;check(Object.keys(value).join()==='hasText'&&regex instanceof RegExp&&regex.flags===''&&regex.source.startsWith('^\\s*')&&regex.source.endsWith('\\s*$'),'ANCHORED_DOM_LABEL');
        const names=['Iniciar Sesión','Cerrar sesión'].filter(n=>regex.test('\n '+n.replaceAll(' ',' \n ')+' '));check(names.length===1&&!regex.test('No '+names[0])&&!regex.test(names[0]+' extra'));
        return {async click(settings){check(!config.ambiguousButton,'SDK_STRICT_UNIQUE');await button(names[0]).click(settings);}};}};},
    getByPlaceholder(text,options){check(text==='Buscar por cliente o responsable...'&&options.exact===true);return {async fill(value,settings){check(value==='SessionProbe'&&settings.timeout===15000&&state.expired&&state.completed.companies&&state.completed.clients,'ONE_SEARCH_ONLY_AFTER_INITIAL_BODY_COMPLETION');
      check(++state.searches===1,'NO_SEARCH_RETRY');await mark('search:start');const path='/api/clients/search?query=SessionProbe&page=0&size=10';
      if(config.preflight)traffic(path,'OPTIONS');emit('first','GET',path,401,denial('Autenticación requerida'),'Bearer '+a1);
      if(config.unrelated401)emit('unrelated','GET','/api/other',401,denial('Autenticación requerida'),'Bearer '+a1);
      if(config.earlyRetry)emit('retry','GET',path,200,{content:[]},'Bearer '+a2);
      const refreshed=emit('refresh','POST','/api/auth/refresh',200,{access:a2,refresh:r2,role:'USER'},null,JSON.stringify({refresh:r1}));
      if(refreshed.response.status()===200){
      state.access=a2;state.refresh=r2;if(config.secondRefresh)emit('refresh2','POST','/api/auth/refresh',200,{access:a2,refresh:r2,role:'USER'},null,JSON.stringify({refresh:r1}));
      emit('retry','GET',path,200,{content:[]},'Bearer '+a2);if(config.thirdGet)emit('third','GET',path,200,{content:[]},'Bearer '+a2);}
      await mark('search:action');
    }};},};
  let last;const counters=Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(k=>[k,0]));
  const wire={async send(frame){last=frame;state.frames.push(frame);await mark('register:'+frame.kind);},async next(timeout){check(timeout===5000);if(config.registerWait&&last.seq===config.registerWaitAt)await config.registerWait.promise;
    counters[last.kind]++;let ack={schema:1,ok:true,seq:last.seq,kind:last.kind,counts:{...counters}};if(config.ack)ack=config.ack(ack,last);await mark('ack:'+last.kind);return ack;},healthy:()=>true};
  const remember=createPrivacyBrowserRemember({wire,capture,binding:binding(),flow:'SESSION'});
  const broker={inputsComplete:async()=>{state.hookCalls.push('inputsComplete');await mark('hook:inputsComplete');check(state.frames.length===4);return config.falseHook!=='inputsComplete';},
    advanceAccessExpiry:async(...args)=>{check(args.length===0&&state.completed.companies&&state.completed.clients&&state.frames.length===7,'FIXED_CLOCK_AFTER_BOTH_INITIALS_AND_TOKEN_ACKS');state.hookCalls.push('advanceAccessExpiry');await mark('hook:advanceAccessExpiry');state.expired=true;return config.falseHook!=='advanceAccessExpiry';},
    oldRefreshRejectedUnchanged:async(...args)=>{check(args.length===0&&state.frames.length===9,'ROTATION_ACKS_BEFORE_AUX_REPLAY');state.hookCalls.push('oldRefreshRejectedUnchanged');await mark('hook:oldRefreshRejectedUnchanged');return config.falseHook!=='oldRefreshRejectedUnchanged';},
    logoutRefreshRejectedUnchanged:async(...args)=>{check(args.length===0&&state.route==='/iniciar-sesion');state.hookCalls.push('logoutRefreshRejectedUnchanged');await mark('hook:logoutRefreshRejectedUnchanged');return config.falseHook!=='logoutRefreshRejectedUnchanged';}};
  return {page,state,events,http,capture,attachment,remember,broker,traffic,stop(){state.alive=false;},run(overrides={}){return runPrivacyBrowserSession({page,origin,apiOrigin,account,invalidPassword,verification,remember,broker,active:()=>state.alive,...overrides});}};
}
async function rejects(f,overrides={},expected){let error;try{await f.run(overrides);}catch(e){error=e;}check(error instanceof Error&&/^SESSION_[A-Z_]+$/.test(error.message)&&!error.cause,'FINITE_SESSION_FAILURE');
  if(expected)check(error.message==='SESSION_'+expected,'EXPECTED_PRIVATE_CODE');check(secrets.every(v=>!JSON.stringify({message:error.message,stack:error.stack,cause:error.cause}).includes(v)),'NO_PRIVATE_ERROR_DATA');
  check(f.http.listenerCount('request')+f.http.listenerCount('response')===0,'ALL_LISTENERS_DETACHED');return error;}

test('SESSION import is inert one source-fixed export and no borrowed ownership or early privacy evaluation',async()=>{
  const module=await import('./qa-privacy-browser-session.mjs?inert');check(Object.keys(module).join()==='runPrivacyBrowserSession');const source=await readFile(new URL('./qa-privacy-browser-session.mjs',import.meta.url),'utf8');
  check(!/process\.|spawn|createServer|writeFile|console\.|\.seal\(|\.sealSecrets\(|\.evaluate\(|inspectPublic|matchPublic|localStorage/.test(source),'NO_ACTIVATION_OR_STORAGE_DUMP');
});
test('SESSION nominal six functional transactions four hooks and genuine Remember six kinds retain only scoped metadata',async()=>{
  const f=fixture(),result=await f.run();check(result.schema===1&&result.flow==='SESSION'&&result.caseId==='USER'&&result.state==='SESSION_SEQUENCE_OBSERVED'
    &&result.counts.functional===6&&result.counts.assertions===4&&result.counts.browser===8&&result.counts.responses===8&&result.counts.auxiliary===null&&result.c3==='INCOMPLETE'&&!result.passed&&!result.controlPassed&&!result.privacyVerified,'CLOSED_SCOPED_RESULT');
  check(Object.isFrozen(result)&&Object.isFrozen(result.counts)&&secrets.every(v=>!JSON.stringify(result).includes(v)));
  check(f.state.frames.length===9&&f.state.frames.map(r=>r.kind).join()==='EMAIL,PASSWORD,PASSWORD,BODY,VERIFICATION,ACCESS,REFRESH,ACCESS,REFRESH'
    &&f.state.frames.map(r=>r.phase).join()==='INPUTS,INPUTS,INPUTS,INPUTS,TOKENS,TOKENS,TOKENS,TOKENS,TOKENS','ACTUAL_PHASES_AND_NINE_ACKS');
  check(f.state.frames[3].value===negativeBody&&f.state.frames[4].value===verification&&f.state.searches===1,'FUNCTIONAL_BODY_ASSIGNED_VERIFICATION');
  await f.attachment.close();const s=f.capture.secretSummary();check(s.counts.body===1&&s.counts.password===2&&s.counts.access===2&&s.counts.refresh===2&&s.counts.verification===1
    &&s.counts.email===1&&!s.sealed&&!s.complete&&f.capture.captureSummary().sourceComplete,'GENUINE_SIX_CLASSES_FROZEN_BUT_OPEN_NOT_C3');
});
test('SESSION exact original negative BODY is mandatory not preregistration JSON aliases or coercion',async()=>{
  for(const postData of [null,negativeBody+' ',JSON.stringify({password:invalidPassword,email:account.email}),JSON.stringify({email:account.email,password:invalidPassword,role:'USER'}),new String(negativeBody)]){
    const f=fixture({phase:'negative',postData});await rejects(f,{},'HTTP');check(!f.state.hookCalls.includes('advanceAccessExpiry')&&f.capture.secretSummary().counts.body===1);
  }
  const f=fixture({phase:'negative',missingPostData:true});await rejects(f,{},'HTTP');
});
test('SESSION public login refresh logout requests never accept Bearer and original refresh and logout payloads are exact',async()=>{
  for(const phase of ['negative','login','refresh','logout']){const f=fixture({phase,headers:{authorization:'Bearer '+a1}});await rejects(f,{},'HTTP');}
  for(const [phase,postData]of [['refresh',JSON.stringify({refresh:r2})],['refresh',JSON.stringify({refresh:r1,extra:true})],['logout',JSON.stringify({refresh:r1})]]){
    const f=fixture({phase,postData});await rejects(f,{},'HTTP');}
});
test('SESSION initial companies and clients original bodies both finish before any Clock expiry even if headers arrived',async()=>{
  for(const key of ['companies','clients']){const wait=deferred(),f=fixture({initialWait:wait,initialWaitKind:key});let done=false;const work=f.run().then(v=>{done=true;return v;});
    try{while(!f.events.includes('finished:'+key))await tick();check(!done&&!f.state.expired&&!f.state.hookCalls.includes('advanceAccessExpiry'),'NO_CLOCK_ON_HEADER_ONLY');wait.resolve();await work;}finally{wait.resolve();}}
});
test('SESSION initial response not yet observed cannot be replaced by other200 OPTIONS or a heading',async()=>{
  const f=fixture({phase:'clients',suppress:true,extraTraffic:true});let done=false;const work=f.run().then(v=>{done=true;return v;});
  while(!f.events.includes('heading:Clientes'))await tick();await tick();check(!done&&!f.state.expired&&!f.state.hookCalls.includes('advanceAccessExpiry'));
  f.state.responses.find(row=>row.name==='clients').send();await work;check(f.state.expired);
});
test('SESSION unrelated initial401 OPTIONS and extra GET cannot compensate for missing protected refresh chain',async()=>{
  const ok=fixture({extraTraffic:true,preflight:true}),result=await ok.run();check(result.counts.browser===9&&result.counts.options===2&&result.counts.responses===11&&result.counts.functional===6);
  const initial=fixture({phase:'companies',status:401});await rejects(initial);check(!initial.state.expired);
  const unrelated=fixture({unrelated401:true});await rejects(unrelated,{},'HTTP');check(!unrelated.state.hookCalls.includes('oldRefreshRejectedUnchanged'));
});
test('SESSION request response references reject foreign clone duplicate origin method and wrong query rather than matching metadata',async()=>{
  for(const phase of ['negative','login','companies','clients','first','refresh','retry','logout'])for(const mutation of ['clone','duplicate','wrongOrigin']){
    const f=fixture({phase,[mutation]:true});await rejects(f);check(!f.state.hookCalls.includes('logoutRefreshRejectedUnchanged'));}
  const method=fixture({phase:'first',method:'POST'});await rejects(method,{},'HTTP');
  const query=fixture({phase:'retry',url:'/api/clients/search?query=Other&page=0&size=10'});await rejects(query,{},'HTTP');
});
test('SESSION retry must follow actual first401 then refresh200 with distinct request same URL and new original access',async()=>{
  for(const config of [{earlyRetry:true},{thirdGet:true},{secondRefresh:true},{phase:'retry',headers:{authorization:'Bearer '+a1}},{phase:'first',headers:{authorization:'Bearer '+a2}}]){
    const f=fixture(config);await rejects(f,{},'HTTP');check(f.state.searches===1&&!f.state.hookCalls.includes('oldRefreshRejectedUnchanged'));}
});
test('SESSION auth success and rotation exact USER strings require both new tokens and no unsafe extra fields',async()=>{
  for(const phase of ['login','refresh'])for(const body of [{access:a2,refresh:r2,role:'ADMIN'},{access:a2,role:'USER'},{access:a2,refresh:r2,role:'USER',extra:true},{access:5,refresh:r2,role:'USER'}]){
    const f=fixture({phase,body});await rejects(f);check(!f.state.hookCalls.includes('logoutRefreshRejectedUnchanged'));}
  for(const body of [{access:a1,refresh:r2,role:'USER'},{access:a2,refresh:r1,role:'USER'}]){const f=fixture({phase:'refresh',body});await rejects(f,{},'ROTATION');}
});
test('SESSION unexpected429 or wrong status is terminal with no harness retry new navigation or extra logout',async()=>{
  for(const phase of ['negative','login','companies','clients','first','refresh','retry','logout']){const f=fixture({phase,status:429});await rejects(f);check(f.state.searches<=1&&!f.state.hookCalls.includes('logoutRefreshRejectedUnchanged'));}
  for(const [phase,status]of [['negative',400],['login',401],['first',200],['refresh',401],['retry',401],['logout',200]]){const f=fixture({phase,status});await rejects(f);}
});
test('SESSION logout redirect alone cannot replace original HTTP204 and false Java AUX hooks cannot yield nominal',async()=>{
  const logout=fixture({phase:'logout',status:500});await rejects(logout);check(!logout.state.hookCalls.includes('logoutRefreshRejectedUnchanged'));
  for(const name of ['inputsComplete','advanceAccessExpiry','oldRefreshRejectedUnchanged','logoutRefreshRejectedUnchanged']){const f=fixture({falseHook:name});await rejects(f,{},'BROKER');}
});
test('SESSION every genuine Remember ACK inputs verification login and rotated tokens gates later steps',async()=>{
  for(let target=1;target<=9;target++){const f=fixture({ack:(ack,frame)=>frame.seq===target?{...ack,seq:target+1}:ack});await rejects(f,{},'REGISTRATION');
    check(f.capture.secretSummary().values===target&&!f.state.hookCalls.includes('logoutRefreshRejectedUnchanged'),'ACK_FAILURE_RETAINS_ORIGINAL_NOT_ROLLBACK');
    if(target<=5)check(!f.events.includes('goto'));if(target>=8)check(!f.state.hookCalls.includes('oldRefreshRejectedUnchanged'));}
});
test('SESSION STOP is sticky at original async boundaries with no future hook or input after false active',async()=>{
  for(const point of ['register:EMAIL','hook:inputsComplete','fill:credentials','json:login','finished:companies','hook:advanceAccessExpiry','search:action','json:refresh','hook:oldRefreshRejectedUnchanged','hook:logoutRefreshRejectedUnchanged']){
    let f;f=fixture({touch:async name=>{if(name===point)f.stop();}});await rejects(f,{},'STOPPED');check(!f.state.hookCalls.includes('logoutRefreshRejectedUnchanged')||point==='hook:logoutRefreshRejectedUnchanged');}
});
test('SESSION pending real registration ACK is not abandoned by STOP and never advances the harness after late settlement',async()=>{
  const wait=deferred(),f=fixture({registerWait:wait,registerWaitAt:8});let done=false;const work=rejects(f,{},'STOPPED').then(()=>{done=true;});
  try{while(!f.events.includes('register:ACCESS')||f.state.frames.length<8)await tick();f.stop();await tick();check(!done&&!f.state.hookCalls.includes('oldRefreshRejectedUnchanged'));wait.resolve();await work;}finally{wait.resolve();}
});
test('SESSION finite response timer never abandons original SDK action and retains observed refresh strings on partial chain',async t=>{
  const set=[],release=deferred(),reached=deferred();let done=false;
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{check(ms===15000);set.push(fn);return {};});t.mock.method(globalThis,'clearTimeout',()=>{});
  const f=fixture({phase:'retry',suppress:true,touch:async name=>{if(name==='search:action'){reached.resolve();await release.promise;}}});
  const work=rejects(f,{},'HTTP').then(()=>{done=true;});try{await reached.promise;set.at(-1)();await tick();check(!done&&!f.state.hookCalls.includes('oldRefreshRejectedUnchanged'),'SDK_ACTION_MUST_STILL_SETTLE');
    release.resolve();await work;check(f.capture.secretSummary().counts.access===2&&f.capture.secretSummary().counts.refresh===2,'PARTIAL_AUTH_ORIGINALS_RETAINED');
  }finally{release.resolve();}
});
test('SESSION descriptors getters Proxy and native errors never become raw diagnostics or execute untrusted response accessors',async()=>{
  let reads=0;const trap=()=>{reads++;throw rawError();};const body={refresh:r2,role:'USER'};Object.defineProperty(body,'access',{get:trap,enumerable:true});
  const f=fixture({phase:'refresh',body});await rejects(f,{},'RESPONSE');
  const hdr={};Object.defineProperty(hdr,'authorization',{get:trap,enumerable:true});await rejects(fixture({phase:'first',headers:hdr}),{},'HTTP');
  const proxy=new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap});await rejects(fixture(),{account:proxy});check(reads===0);
  const thrown=fixture({touch:async name=>{if(name==='search:action')throw proxy;}});await rejects(thrown,{},'FORM');check(reads===0);
});
test('SESSION strict admission and missing hook capability reject before listeners or effects',async()=>{
  for(const delta of [{profile:'SESSION'},{origin:origin+'/'},{apiOrigin:origin},{account:{...account,role:'USER'}},{invalidPassword:account.password},{verification:'invented-short'}]){
    const f=fixture();await rejects(f,delta);check(f.events.length===0);}
  const f=fixture();delete f.broker.advanceAccessExpiry;await rejects(f);check(f.events.length===0);
});
test('SESSION detach attempts both listeners preserves primary error and snapshots late original traffic only afterward',async()=>{
  const f=fixture({phase:'aux',suppress:true}),off=f.page.off,oldHook=f.broker.oldRefreshRejectedUnchanged;let late;
  f.broker.oldRefreshRejectedUnchanged=async()=>{const ok=await oldHook();late=f.traffic('/api/late-completion');return ok;};
  f.page.off=async(name,fn)=>{off(name,fn);if(name==='request'){await Promise.resolve();check(f.http.listenerCount('response')===1);late.send();}};
  const result=await f.run();check(Object.isFrozen(result.counts)&&result.counts.browser===9&&result.counts.responses===9&&result.counts.functional===6,'FINAL_COUNTS_INCLUDE_ORIGINAL_LATE_RESPONSE');
  const failed=fixture({phase:'logout',status:500}),remove=failed.page.off;failed.page.off=async(name,fn)=>{remove(name,fn);throw rawError();};
  const error=await rejects(failed);check(error.cleanupCode==='SESSION_DETACH');check(failed.events.includes('off:request')&&failed.events.includes('off:response'));
});
test('SESSION STOP or duplicate source observed during first detach denies nominal even when preceding sequence completed',async()=>{
  for(const mode of ['STOP','REPLAY']){const f=fixture(),off=f.page.off;f.page.off=async(name,fn)=>{off(name,fn);if(name==='request'){
      if(mode==='STOP')f.stop();else{const row=f.state.responses.find(r=>r.name==='retry');f.http.emit('response',row.response);}}};await rejects(f,{},mode==='STOP'?'STOPPED':'HTTP');}
});
test('SESSION source contracts bind current login body public refresh exemption retry once and USER client search without fixture TTL override',async()=>{
  const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');const [auth,interceptor,login,clients,html,navbar,jwt,properties]=await Promise.all([
    'frontend/src/app/services/auth/auth.service.ts','frontend/src/app/interceptors/auth.interceptor.ts','frontend/src/app/pages/auth/login/login.html',
    'frontend/src/app/pages/user-dashboard/client/client-list-view/client-list-view.ts','frontend/src/app/pages/user-dashboard/client/client-list-view/client-list-view.html',
    'frontend/src/app/pages/user-dashboard/user-navbar/user-navbar.ts','backend/src/main/java/com/Guimero/GestionTotal/Security/JwtService.java','backend/src/main/resources/application.properties'].map(read));
  check(auth.includes('{ email, password }')&&auth.includes('sessionGeneration')&&interceptor.includes("'/api/auth/refresh'")&&/return\s+next\s*\(\s*req\.clone\s*\(\s*\{/.test(interceptor)&&interceptor.includes('response.access'));
  check(login.includes('formControlName="password"')&&login.includes('Iniciar Sesión')&&clients.includes('this.loadCompanies()')&&clients.includes('timer(100)')&&html.includes('Buscar por cliente o responsable...'));
  check(navbar.includes('error.status !== 429')&&jwt.includes('now.plusMillis(expiration)')&&properties.includes('access-token-expiration=7200000')&&properties.includes('refresh-token-expiration=172800000'));
});
test('SESSION AR176 F1 actual auth strings on unexpected login or refresh status are ACKed before terminal rejection',async()=>{
  for(const phase of ['login','refresh'])for(const status of [401,403,429]){const f=fixture({phase,status});await rejects(f,{},'STATUS');const s=f.capture.secretSummary();
    check(s.counts.access===(phase==='login'?1:2)&&s.counts.refresh===(phase==='login'?1:2),'AUTH_ORIGINALS_MUST_NOT_DISAPPEAR_ON_STATUS');
    check(f.state.frames.length===(phase==='login'?7:9)&&!f.state.hookCalls.includes(phase==='login'?'advanceAccessExpiry':'oldRefreshRejectedUnchanged')&&!s.sealed,'NO_STATUS_ACCEPTANCE_OR_NEXT_HARNESS_ACTION');
  }
  const denied=fixture({phase:'negative',status:403,body:{access:a1,refresh:r1,role:'USER'}});await rejects(denied,{},'STATUS');check(denied.state.frames.length===7,'NEGATIVE_AUTH_ORIGINALS_RETAINED');
  for(const phase of ['login','refresh'])for(const body of [{access:a2,refresh:r2,role:false},{access:a2,refresh:r2,role:'USER',ok:'true'}]){
    const f=fixture({phase,status:403,body});await rejects(f,{},'STATUS');check(f.capture.secretSummary().counts.access===(phase==='login'?1:2)&&f.capture.secretSummary().counts.refresh===(phase==='login'?1:2),'SAFE_STRINGS_PRECEDE_STATUS_AND_PAYLOAD_INTERPRETATION');
  }
});
test('SESSION AR176 F1 original auth body and ACK remain retained across a later observation fault without resuming',async()=>{
  for(const phase of ['login','refresh'])for(const at of ['body','ack']){const wait=deferred(),target=phase==='login'?6:8,f=fixture(at==='body'?{phase,jsonWait:wait}:{registerWait:wait,registerWaitAt:target});let done=false;
    const work=rejects(f,{},'HTTP').then(()=>{done=true;});try{
      while(at==='body'?!f.events.includes('json:'+phase):f.state.frames.length<target)await tick();
      const original=f.state.responses.find(row=>row.name===phase);f.http.emit('response',original.response);await tick();check(!done,'ORIGINAL_BODY_OR_ACK_NOT_ABANDONED');
      wait.resolve();await work;check(f.capture.secretSummary().counts.access===(phase==='login'?1:2)&&f.capture.secretSummary().counts.refresh===(phase==='login'?1:2)
        &&!f.state.hookCalls.includes(phase==='login'?'advanceAccessExpiry':'oldRefreshRejectedUnchanged'),'FAULT_RETAINS_ONLY_TRUSTED_AUTH_SOURCE');
    }finally{wait.resolve();}
  }
});
test('SESSION AR176 F1 STOP and untrusted auth response identities never grant preservation registration IO',async()=>{
  for(const phase of ['login','refresh'])for(const mutation of ['clone','wrongOrigin']){const f=fixture({phase,status:403,[mutation]:true});await rejects(f,{},'HTTP');
    check(f.capture.secretSummary().counts.access===(phase==='login'?0:1)&&f.capture.secretSummary().counts.refresh===(phase==='login'?0:1),'NO_FOREIGN_AUTH_SOURCE');}
  let f;f=fixture({phase:'login',status:429,touch:async name=>{if(name==='action:login')f.stop();}});await rejects(f,{},'STOPPED');
  check(f.state.frames.length===5&&!f.events.includes('json:login'),'NO_BODY_OR_REGISTRATION_AFTER_CONTROL_STOP');
  const wait=deferred(),pending=fixture({phase:'login',status:429,jsonWait:wait});const work=rejects(pending,{},'STOPPED');
  try{while(!pending.events.includes('json:login'))await tick();pending.stop();wait.resolve();await work;check(pending.state.frames.length===5,'NO_NEW_REGISTRATION_WHEN_STOP_ARRIVES_DURING_ORIGINAL_BODY');}finally{wait.resolve();}
});
