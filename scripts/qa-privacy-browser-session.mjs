// Import-safe USER SESSION core only. Borrowed Page/hooks never establish fixture, SQL or source ownership.
import { types } from 'node:util';
const codes=new WeakMap(),fail=code=>{const e=new Error('SESSION_'+code);codes.set(e,code);return e;};
const need=(value,code='INVALID')=>{if(!value)throw fail(code);},codeOf=(e,fallback='INVALID')=>codes.get(e)??fallback;
const hooks=['inputsComplete','advanceAccessExpiry','oldRefreshRejectedUnchanged','logoutRefreshRejectedUnchanged'];
const searchText='SessionProbe';
function data(v,keys,code='INVALID'){need(v&&typeof v==='object'&&!types.isProxy(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v)),code);
  const names=Reflect.ownKeys(v);need(names.length<=32&&names.every(k=>typeof k==='string')&&(!keys||names.length===keys.length&&names.every(k=>keys.includes(k))),code);
  const out=Object.create(null);for(const k of names){const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d,code);out[k]=d.value;}return out;}
function originOnly(v){need(typeof v==='string'&&v.length<=64);const u=new URL(v),p=Number(u.port);need(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&p>=1024&&p<=65535&&![8080,4200].includes(p)&&v===u.origin);return v;}
function input(v,max){need(typeof v==='string'&&v.length>=8&&v.length<=max&&v.isWellFormed()&&v.trim()!==''&&!/[\r\n\0]/.test(v));return v;}
function method(v,k){need(v&&!types.isProxy(v));const d=Object.getOwnPropertyDescriptor(v,k);need(d&&'value'in d&&typeof d.value==='function');return d.value;}

/** advanceAccessExpiry is a future fixture closure: effective TTL2h + existing skew60s +1s,
 * no argument/Clock/HTTP endpoint is minted here. Replay/revoked checks are Java AUX, not UI requests.
 * Caller installs the SAME original capture before entry; no seal/evaluate/closure of borrowed resources. */
export async function runPrivacyBrowserSession(options){
  let page,origin,apiOrigin,account,invalidPassword,verification,remember,broker,active,on,off,rememberFn,expectFn,brokerFns;
  let stopped=false,observerCode=null,attached=false,primary,phase='INPUTS',slot=null,chain=null,waiter=null,bodyMatched=false;
  let access1,refresh1,access2,refresh2,negativeBody,loginBody;
  const requests=new Map(),responses=new WeakSet(),initial={companies:null,clients:null};
  const counts={browser:0,options:0,responses:0,functional:0,assertions:0};
  const controlGate=()=>{try{if(active()!==true)stopped=true;}catch{stopped=true;}need(!stopped,'STOPPED');};
  const gate=()=>{controlGate();need(!observerCode,observerCode??'HTTP');};
  const step=async(fn,fallback='INVALID')=>{gate();let v;try{v=await fn();}catch(e){throw fail(codeOf(e,fallback));}gate();return v;};
  // Preservation only, never UI/hooks/progression: an already validated auth response may outlive an observation fault.
  const preserveStep=async(fn,fallback)=>{controlGate();let v;try{v=await fn();}catch(e){throw fail(codeOf(e,fallback));}controlGate();return v;};
  const signal=()=>{if(observerCode)waiter?.finish(false);else if(waiter?.predicate())waiter.finish(true);};
  const bad=e=>{observerCode??=codeOf(e,'HTTP');signal();};
  const inspect=v=>{need(typeof v==='string'&&v.length<=4096,'HTTP');const u=new URL(v);need(!u.username&&!u.password&&!u.hash,'HTTP');return u;};
  const authHeader=request=>{need(typeof request.headers==='function','HTTP');const h=data(request.headers(),undefined,'HTTP');
    need(!Object.keys(h).some(k=>k.toLowerCase()==='authorization'&&k!=='authorization'),'HTTP');const v=h.authorization;
    need(v===undefined||typeof v==='string'&&v.length<=4200&&v.isWellFormed(),'HTTP');return v??null;};
  const bodyIs=(request,expected)=>{need(typeof request.postData==='function','HTTP');const v=request.postData();gate();need(typeof v==='string'&&v===expected,'HTTP');};
  const params=(u,expected)=>{const entries=[...u.searchParams];return entries.length===Object.keys(expected).length&&entries.every(([k,v])=>Object.hasOwn(expected,k)&&expected[k]===v)
    &&new Set(entries.map(([k])=>k)).size===entries.length;};
  const initialKind=u=>u.pathname==='/api/companies'&&params(u,{page:'0',size:'1000'})?'companies':u.pathname==='/api/clients'&&params(u,{page:'0',size:'10'})?'clients':null;
  const onRequest=request=>{try{
    gate();const u=inspect(request.url()),path=u.pathname,known=['/api/auth/login','/api/auth/refresh','/api/auth/logout','/api/clients','/api/clients/search','/api/companies'].includes(path);
    if(known)need(u.origin===apiOrigin,'HTTP');if(u.origin!==apiOrigin||!path.startsWith('/api/'))return;
    need(!requests.has(request)&&requests.size<200,'HTTP');const verb=request.method();let kind='aux',row={request,url:request.url(),path,verb,response:null};
    if(verb==='OPTIONS'){need(++counts.options<=100,'HTTP');kind='options';}
    else{
      need(++counts.browser<=100&&(verb==='GET'||verb==='POST'),'HTTP');row.auth=authHeader(request);
      if(verb==='POST'){
        need(!u.search&&row.auth===null,'HTTP');
        if(path==='/api/auth/refresh'){
          need(phase==='CHAIN'&&chain?.first?.response&&chain.first.status===401&&!chain.refresh,'HTTP');bodyIs(request,JSON.stringify({refresh:refresh1}));kind='refresh';chain.refresh=row;
        }else{
          need(slot&&path===slot.path&&!slot.row&&(phase==='NEGATIVE'||phase==='LOGIN'||phase==='LOGOUT'),'HTTP');kind=slot.kind;slot.row=row;
          bodyIs(request,kind==='negative'?negativeBody:kind==='login'?loginBody:JSON.stringify({refresh:refresh2}));if(kind==='negative'){need(!bodyMatched,'HTTP');bodyMatched=true;}
        }
      }else if(path==='/api/clients/search'){
        need(phase==='CHAIN'&&chain&&params(u,{query:searchText,page:'0',size:'10'}),'HTTP');
        if(!chain.first){need(row.auth==='Bearer '+access1,'HTTP');kind='expired-get';chain.first=row;}
        else{need(chain.first.response&&chain.first.status===401&&chain.refresh?.response&&chain.refresh.status===200&&!chain.retry&&row.url===chain.first.url,'HTTP');kind='retry-get';chain.retry=row;}
      }else{
        const key=initialKind(u);
        if(key){need((phase==='LOGIN'||phase==='INITIAL')&&slot?.kind==='login'&&slot.row?.response&&slot.row.status===200&&!initial[key],'HTTP');kind=key;initial[key]=row;}
      }
    }
    row.kind=kind;requests.set(request,row);
  }catch(e){bad(e);}};
  const onResponse=response=>{try{
    gate();const u=inspect(response.url());if(['/api/auth/login','/api/auth/refresh','/api/auth/logout','/api/clients/search','/api/clients','/api/companies'].includes(u.pathname))need(u.origin===apiOrigin,'HTTP');
    if(u.origin!==apiOrigin||!u.pathname.startsWith('/api/'))return;const request=response.request(),row=requests.get(request);
    need(row&&!responses.has(response)&&!row.response&&row.url===response.url()&&row.verb===request.method(),'HTTP');responses.add(response);need(++counts.responses<=200,'HTTP');
    row.response=response;row.status=response.status();
    if(row.kind==='options'){need(Number.isInteger(row.status)&&row.status<400,'HTTP');signal();return;}
    if(row.kind==='negative')need(bodyMatched,'HTTP');
    if(row.kind==='refresh')need(chain?.first?.response&&chain.first.status===401,'HTTP');
    row.trustedAuth=['negative','login','refresh','logout'].includes(row.kind); // Set ONLY after original source/ref/request validation, before status interpretation.
    const status=row.kind==='negative'||row.kind==='expired-get'?401:row.kind==='logout'?204:200;
    need(row.status===status,row.kind==='aux'?'HTTP':'STATUS');
    if(row.kind==='retry-get')need(chain?.refresh?.response&&chain.refresh.status===200,'HTTP');signal();
  }catch(e){bad(e);}};
  const register=async(kind,v,runStep=step)=>{need(typeof v==='string'&&v.length>=8&&v.length<=4096&&v.isWellFormed(),'REGISTRATION');
    const ack=data(await runStep(()=>Reflect.apply(rememberFn,remember,[kind,v]),'REGISTRATION'),undefined,'REGISTRATION');need(ack.schema===1&&ack.ok===true,'REGISTRATION');};
  const recordTokens=async b=>{for(const k of ['access','refresh'])if(Object.hasOwn(b,k)){need(typeof b[k]==='string','RESPONSE');await register(k,b[k]);}};
  const json=async row=>{need(row?.response,'HTTP');return data(await step(()=>row.response.json(),'RESPONSE'),undefined,'RESPONSE');};
  const preserveAuth=async row=>{need(row?.trustedAuth&&row.response,'HTTP');
    const b=data(await preserveStep(()=>row.response.json(),'RESPONSE'),undefined,'RESPONSE');let invalid=false;
    for(const k of ['access','refresh'])if(Object.hasOwn(b,k)){
      const v=b[k];if(typeof v!=='string'||v.length<8||v.length>4096||!v.isWellFormed())invalid=true;else await register(k,v,preserveStep);
    }
    need(!invalid,'RESPONSE');return b;
  };
  const finished=async row=>{need(row?.response&&typeof row.response.finished==='function','HTTP');need(await step(()=>row.response.finished(),'HTTP')===null,'HTTP');};
  const denial=(b,text)=>{data(b,['status','code','message','errors'],'DENIAL');data(b.errors,[],'DENIAL');need(b.status===401&&b.code==='AUTHENTICATION_FAILED'&&b.message===text,'DENIAL');};
  const noTokens=b=>need(!Object.hasOwn(b,'access')&&!Object.hasOwn(b,'refresh'),'RESPONSE');
  const authBody=b=>{data(b,['access','refresh','role'],'RESPONSE');need(typeof b.access==='string'&&typeof b.refresh==='string'&&b.role==='USER','DENIAL');};
  const watchAction=async(predicate,action,fallback)=>{
    gate();need(!waiter,'HTTP');let resolve,timer,settled=false;const pending=new Promise(done=>{resolve=done;});
    const current={predicate,finish(value){if(!settled){settled=true;clearTimeout(timer);resolve(value);}}};waiter=current;timer=setTimeout(()=>current.finish(false),15000);
    try{let error;try{await step(action,fallback);}catch(e){error=fail(codeOf(e,fallback));}
      signal();if(error&&!predicate())current.finish(false);const complete=await preserveStep(()=>pending,'HTTP');
      error??=observerCode?fail(observerCode):undefined;return {complete,error};
    }finally{current.finish(false);clearTimeout(timer);await pending;if(waiter===current)waiter=null;}
  };
  const responseAction=async(kind,path,status,action)=>{
    need(!slot,'HTTP');slot={kind,path,row:null};try{
      const result=await watchAction(()=>!!slot.row?.response,action,'SUBMIT');let b=Object.create(null);
      if(slot.row?.trustedAuth){if(status===204&&slot.row.status===204){await finished(slot.row);}else b=await preserveAuth(slot.row);}
      if(result.error)throw result.error;gate();need(result.complete&&slot.row?.status===status,'STATUS');counts.functional++;return b;
    }finally{if(kind!=='login')slot=null;}
  };
  const hook=async name=>{need(hooks.includes(name));need(await step(()=>Reflect.apply(brokerFns[name],broker,[]),'BROKER')===true,'BROKER');counts.assertions++;};
  const button=name=>step(()=>{need(['Iniciar Sesión','Cerrar sesión'].includes(name),'SUBMIT');const literal=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
    return page.getByRole('button').filter({hasText:new RegExp('^\\s*'+literal+'\\s*$')}).click({timeout:15000});},'SUBMIT');
  const fill=(key,value)=>step(()=>page.locator(`[formcontrolname="${key}"]`).fill(value,{timeout:15000}),'FORM');
  try{
    ({page,origin,apiOrigin,account,invalidPassword,verification,remember,broker,active}=data(options,['page','origin','apiOrigin','account','invalidPassword','verification','remember','broker','active']));
    need(typeof active==='function');gate();origin=originOnly(origin);apiOrigin=originOnly(apiOrigin);need(origin!==apiOrigin);
    account=data(account,['email','password']);input(account.email,150);need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email));input(account.password,50);input(invalidPassword,50);need(invalidPassword!==account.password);
    need(typeof verification==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(verification));negativeBody=JSON.stringify({email:account.email,password:invalidPassword});loginBody=JSON.stringify({email:account.email,password:account.password});
    need(page&&!types.isProxy(page)&&['on','off','goto','waitForURL','locator','getByRole','getByPlaceholder'].every(k=>typeof page[k]==='function'));
    on=page.on;off=page.off;rememberFn=method(remember,'remember');expectFn=method(remember,'expectTokens');brokerFns=Object.freeze(Object.fromEntries(hooks.map(k=>[k,method(broker,k)])));
    attached=true;Reflect.apply(on,page,['request',onRequest]);gate();Reflect.apply(on,page,['response',onResponse]);
    await register('email',account.email);await register('password',account.password);await register('password',invalidPassword);await register('body',negativeBody);
    await hook('inputsComplete');await step(()=>Reflect.apply(expectFn,remember,[]),'REGISTRATION');await register('verification',verification);
    phase='NEGATIVE';await step(()=>page.goto(origin+'/iniciar-sesion',{timeout:15000}),'NAVIGATION');await fill('email',account.email);await fill('password',invalidPassword);
    const rejected=await responseAction('negative','/api/auth/login',401,()=>button('Iniciar Sesión'));noTokens(rejected);denial(rejected,'Autenticación inválida');
    const error=page.locator('.auth-card [role="alert"] .small');await step(()=>error.waitFor({state:'visible',timeout:15000}),'DOM');
    need(await step(()=>error.textContent({timeout:15000}),'DOM')==='Autenticación inválida','DOM');
    phase='LOGIN';await fill('password',account.password);const login=await responseAction('login','/api/auth/login',200,()=>button('Iniciar Sesión'));authBody(login);access1=login.access;refresh1=login.refresh;
    phase='INITIAL';await step(()=>page.waitForURL(origin+'/dashboard/clientes',{timeout:15000}),'NAVIGATION');
    await step(()=>page.getByRole('heading',{name:'Clientes',exact:true}).waitFor({state:'visible',timeout:15000}),'DOM');
    const loads=await watchAction(()=>!!initial.companies?.response&&!!initial.clients?.response,async()=>{},'HTTP');if(loads.error)throw loads.error;need(loads.complete,'HTTP');
    for(const key of ['companies','clients']){need(initial[key].auth==='Bearer '+access1,'HTTP');await finished(initial[key]);}slot=null;
    phase='READY';await hook('advanceAccessExpiry');phase='CHAIN';chain={first:null,refresh:null,retry:null};
    const chainResult=await watchAction(()=>!!chain.first?.response&&!!chain.refresh?.response&&!!chain.retry?.response,
      ()=>page.getByPlaceholder('Buscar por cliente o responsable...',{exact:true}).fill(searchText,{timeout:15000}),'FORM');
    let rotated;if(chain.refresh?.trustedAuth)rotated=await preserveAuth(chain.refresh);
    if(chainResult.error)throw chainResult.error;gate();need(chainResult.complete&&chain.first?.status===401&&chain.refresh?.status===200&&chain.retry?.status===200,'HTTP');
    const expired=await json(chain.first);await recordTokens(expired);noTokens(expired);denial(expired,'Autenticación requerida');authBody(rotated);
    need(rotated.access!==access1&&rotated.refresh!==refresh1,'ROTATION');access2=rotated.access;refresh2=rotated.refresh;
    need(chain.retry.auth==='Bearer '+access2&&chain.retry.request!==chain.first.request,'HTTP');await finished(chain.retry);counts.functional+=3;phase='AFTER_CHAIN';
    await step(()=>page.waitForURL(origin+'/dashboard/clientes',{timeout:15000}),'NAVIGATION');await hook('oldRefreshRejectedUnchanged');
    phase='LOGOUT';await responseAction('logout','/api/auth/logout',204,()=>button('Cerrar sesión'));await step(()=>page.waitForURL(origin+'/iniciar-sesion',{timeout:15000}),'NAVIGATION');
    await hook('logoutRefreshRejectedUnchanged');phase='DONE';gate();need(bodyMatched&&counts.functional===6&&counts.assertions===4,'HTTP');
  }catch(e){primary=fail(codeOf(e));throw primary;}
  finally{
    waiter?.finish(false);
    if(attached){let failed=false;try{await Reflect.apply(off,page,['request',onRequest]);}catch{failed=true;}try{await Reflect.apply(off,page,['response',onResponse]);}catch{failed=true;}
      if(failed){if(primary)Object.defineProperty(primary,'cleanupCode',{value:'SESSION_DETACH',enumerable:true});else throw fail('DETACH');}if(!primary)gate();}
  }
  return Object.freeze({schema:1,flow:'SESSION',caseId:'USER',state:'SESSION_SEQUENCE_OBSERVED',counts:Object.freeze({...counts,auxiliary:null}),c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false});
}
