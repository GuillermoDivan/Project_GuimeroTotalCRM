import test from 'node:test';
import assert from 'node:assert/strict';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { createPrivacyPublicAuthMailBroker, openPrivacyPublicAuthMailSession, claimPrivacyPublicAuthMailSession,
  createPrivacyPublicAuthMailBrokerWithInvalid, claimPrivacyPublicAuthMailSessionWithInvalid } from './qa-privacy-browser-auth-mail-broker.mjs';

// FAKE wire/auth peer/Oracle only. No TCP, browser, SQL or SMTP result is asserted here.
const binding = () => ({ run: '20261024180000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222',
  operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'n'.repeat(43) });
const account = Object.freeze({ username: 'bridge-fixture', email: 'bridge@example.invalid', name: 'Prueba', lastname: 'Usuario', password: 'Bridge-password!' });
const origin = 'http://127.0.0.1:14567', apiOrigin = 'http://127.0.0.1:14568', token = 'v'.repeat(43);
const need = (value, label = 'BRIDGE_CONTROL_FAILED') => assert.ok(value, label);
const rejected = work => assert.rejects(work, error => error instanceof Error && error.message === 'PRIVACY_PUBLIC_BRIDGE_REJECTED' && !error.cause);
function fixture(transform = ack => ack) {
  const capture = new PrivacyBrowserCapture(), state = { alive: true, frames: [], reads: 0, last: null, beforeReply: null, afterSend: null };
  const counts = Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(key => [key, 0]));
  const wire = {
    async send(frame) { state.last = frame; state.frames.push(frame);if(state.afterSend)await state.afterSend(frame); },
    async next(timeout) {
      need(timeout === 5000); state.reads++; const frame = state.last; let ack;
      if (!frame.op) ack = { schema: 1, ok: true, caseId: 'AUTH_MAIL', source: 'PUBLIC', account, apiOrigin };
      else if (frame.op === 'register-known') {
        counts[frame.kind]++; ack = { schema: 1, ok: true, seq: frame.seq, kind: frame.kind, counts: { ...counts } };
      } else {
        ack = { schema: 1, ok: true, seq: frame.seq, action: frame.action };
        if (frame.action === 'mail') ack.mail = { to: account.email, url: origin + '/verificar-email?token=' + token };
      }
      if (state.beforeReply) await state.beforeReply(); return transform(ack, frame);
    },
    healthy() { return true; },
  };
  const options = { wire, capture, binding: binding(), origin, active: () => state.alive };
  return { state, options, capture, open: () => createPrivacyPublicAuthMailBroker(options),
    session: () => openPrivacyPublicAuthMailSession({wire, binding:options.binding, origin, active:options.active}) };
}
async function inputs(cap) { await cap.remember.remember('email', account.email); await cap.remember.remember('password', account.password); }
async function pending(cap) { await inputs(cap); need(await cap.broker.pending() === true); cap.remember.expectTokens(); }
async function confirmed(cap) { await pending(cap); await cap.broker.mail(); await cap.remember.remember('verification', token); need(await cap.broker.confirmed() === true); }

test('PUBLIC four actions and genuine remember registry share one private wire, separate exact sequences, no seal', async () => {
  const f = fixture(), cap = await f.open(); need(JSON.stringify(cap) === '{}' && JSON.stringify(cap.broker) === '{}' && JSON.stringify(cap.remember) === '{}');
  await confirmed(cap); need(await cap.broker.idempotent() === true);
  const actions = f.state.frames.filter(frame => frame.op === 'public-auth-mail');
  need(actions.length === 4 && actions.every((frame, index) => frame.seq === index + 1 && frame.source === 'PUBLIC'
    && frame.caseId === 'AUTH_MAIL' && Object.keys(frame).length === 10 && Buffer.byteLength(JSON.stringify(frame)) <= 4096));
  need(actions.map(frame => frame.action).join() === 'pending,mail,confirmed,idempotent');
  const registrations = f.state.frames.filter(frame => frame.op === 'register-known');
  need(registrations.map(frame => frame.seq).join() === '1,2,3' && registrations.map(frame => frame.phase).join() === 'INPUTS,INPUTS,TOKENS');
  need(registrations.every((frame, index) => frame.kind === ['EMAIL', 'PASSWORD', 'VERIFICATION'][index]
    && frame.value === [account.email, account.password, token][index]), 'PUBLIC_ASSIGNED_REGISTRATION_VALUES');
  const secrets = f.capture.secretSummary(), source = f.capture.captureSummary();
  need(secrets.code === 'OK' && secrets.state === 'OPEN' && secrets.values === 3 && !secrets.complete
    && ['email', 'password', 'verification'].every(kind => secrets.counts[kind] === 1)
    && ['body', 'access', 'refresh'].every(kind => secrets.counts[kind] === 0), 'PUBLIC_SAME_CAPTURE_REGISTRATION_COUNTS');
  need(source.state === 'NEW' && !source.sourceComplete && !secrets.sealed,
    'PUBLIC_SOURCE_UNFINISHED_AND_SECRET_KINDS_MISSING');
  need([account.email, account.password, token].every(value => f.capture.matchOriginal(value) === 'INCOMPLETE'),
    'PUBLIC_PARTIAL_CAPTURE_MATCHER_MUST_REMAIN_INCOMPLETE');
  need(!f.capture.secretSummary().sealed && cap.status().c3 === 'INCOMPLETE' && cap.status().actions === 4);
  need(!JSON.stringify(cap.status()).includes(token) && !JSON.stringify(cap.status()).includes(account.email));
});

test('auth must finish with exact strict ACK before any capability is returned', async () => {
  for (const transform of [ack => ({ ...ack, extra: true }), ack => ({ ...ack, ok: 1 }), ack => ({ ...ack, source: 'ADMIN' }),
    ack => ({ ...ack, account: { ...account, extra: 'ignored' } }), () => null]) {
    const f = fixture(transform); await rejected(f.open); need(f.state.frames.length === 1);
  }
  const f = fixture(); f.options.binding.nonce = '!'.repeat(43); await rejected(f.open); need(f.state.frames.length === 0);
});

test('strict ACK/mail To/canonical origin/seq/unknown fields fail sticky without retry', async () => {
  for (const change of [ack => ({ ...ack, seq: 1 }), ack => ({ ...ack, ok: 'true' }), ack => ({ ...ack, extra: true }),
    ack => ({ ...ack, mail: { ...ack.mail, to: 'foreign@example.invalid' } }),
    ack => ({ ...ack, mail: { ...ack.mail, url: 'http://127.0.0.1:14568/verificar-email?token=' + token } }),
    ack => ({ ...ack, mail: { ...ack.mail, url: origin + '/verificar-email?token=' + token + '&extra=1' } }),
    ack => ({ ...ack, mail: { ...ack.mail, extra: true } }), () => null]) {
    const f = fixture((ack, frame) => frame.action === 'mail' ? change(ack) : ack), cap = await f.open();
    await pending(cap); await rejected(() => cap.broker.mail()); const sent = f.state.frames.length;
    await rejected(() => cap.broker.mail()); need(f.state.frames.length === sent && cap.status().state === 'INVALID');
  }
});

test('registration phases, replay and premature confirmed cannot emit an extra action', async () => {
  for (const action of [cap => cap.broker.pending(), cap => cap.remember.remember('password', account.password),
    cap => cap.remember.remember('verification', token), cap => cap.broker.confirmed()]) {
    const f = fixture(), cap = await f.open(); await rejected(() => action(cap)); need(f.state.frames.length === 1);
  }
  const f = fixture(), cap = await f.open(); await inputs(cap); await cap.broker.pending();
  const sent = f.state.frames.length; await rejected(() => cap.broker.pending()); need(f.state.frames.length === sent);
  const g = fixture(), other = await g.open(); await pending(other); await other.broker.mail();
  const before = g.state.frames.length; await rejected(() => other.broker.confirmed()); need(g.state.frames.length === before);
});

test('STOP/deadline equivalent gate after response forbids ACK acceptance or later sends', async () => {
  const f = fixture(), cap = await f.open(); await inputs(cap);
  f.state.beforeReply = () => { f.state.alive = false; };
  await rejected(() => cap.broker.pending()); need(cap.status().actions === 0);
  const sent = f.state.frames.length; await rejected(() => cap.broker.mail()); need(f.state.frames.length === sent);
  const g = fixture(), other = await g.open(); other.stop(); await rejected(() => other.remember.remember('email', account.email)); need(g.state.frames.length === 1);
});

test('registration in flight and broker cannot collide; rejection poisons the outstanding late response', async () => {
  const f = fixture(), cap = await f.open(); let release;
  const waiting = new Promise(resolve => { release = resolve; }); f.state.beforeReply = () => waiting;
  const first = cap.remember.remember('email', account.email); const observed = rejected(() => first);
  await rejected(() => cap.broker.pending()); release(); await observed;
  need(f.state.frames.length === 2 && cap.status().state === 'INVALID');
});

test('prebuild session authenticates once without Remember or registrations; later capture is the only registry', {timeout:3000}, async () => {
  const f=fixture(),session=await f.session();need(JSON.stringify(session)==='{}'&&session.apiOrigin()===apiOrigin);
  need(session.status().state==='PREPARED'&&f.state.frames.length===1&&f.capture.secretSummary().values===0);
  const laterCapture=new PrivacyBrowserCapture();
  const cap=await createPrivacyPublicAuthMailBroker({...f.options,capture:laterCapture,session});
  need(f.state.frames.length===1&&session.status().state==='CONSUMED'&&cap.apiOrigin()===apiOrigin);
  await confirmed(cap);await cap.broker.idempotent();
  need(f.state.frames.filter(frame=>!frame.op).length===1,'ONE_AUTH_ONLY');
  need(f.state.frames.filter(frame=>frame.op==='register-known').map(frame=>frame.seq).join()==='1,2,3','ONE_REGISTRATION_SEQUENCE');
  need(f.state.frames.filter(frame=>frame.op==='public-auth-mail').map(frame=>frame.seq).join()==='1,2,3,4','ACTION_SEQUENCE_UNCHANGED');
  need(laterCapture.secretSummary().values===3&&f.capture.secretSummary().values===0&&!laterCapture.secretSummary().sealed);
  need(laterCapture.matchOriginal(account.email)==='INCOMPLETE'&&cap.status().c3==='INCOMPLETE');
});

test('session proofs cannot be cloned, reconstructed from JSON or borrowed methods', {timeout:3000}, async () => {
  const f=fixture(),session=await f.session();
  for(const forged of [{},JSON.parse(JSON.stringify(session)),{...session},Object.create(session),
    Object.freeze({apiOrigin:session.apiOrigin,status:session.status,stop:session.stop}),new Proxy(session,{})]){
    await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,session:forged}));need(f.state.frames.length===1);
  }
  need(session.status().state==='PREPARED');const cap=await createPrivacyPublicAuthMailBroker({...f.options,session});
  await inputs(cap);need(f.state.frames.length===3);
});

test('session consumption requires original binding/wire and exact frontend origin, not equivalent copies', {timeout:3000}, async () => {
  const f=fixture(),session=await f.session();
  for(const change of [{wire:{...f.options.wire}},{binding:{...f.options.binding}},{origin:'http://127.0.0.1:14569'}]){
    await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,...change,session}));need(f.state.frames.length===1);
  }
  need(session.status().state==='PREPARED');const cap=await createPrivacyPublicAuthMailBroker({...f.options,session});
  await inputs(cap);need(cap.status().state==='OPEN');
});

test('single consumption is atomic; repeated/concurrent broker attempts do not auth or reset seq', {timeout:3000}, async () => {
  const f=fixture(),session=await f.session();
  const results=await Promise.allSettled([createPrivacyPublicAuthMailBroker({...f.options,session}),createPrivacyPublicAuthMailBroker({...f.options,session})]);
  need(results.filter(result=>result.status==='fulfilled').length===1&&results.filter(result=>result.status==='rejected').length===1);
  const cap=results.find(result=>result.status==='fulfilled').value;await inputs(cap);
  const sent=f.state.frames.length;await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,session}));
  need(f.state.frames.length===sent&&session.status().state==='CONSUMED');await cap.broker.pending();
  need(f.state.frames.at(-1).seq===1&&f.state.frames.at(-1).action==='pending');
});

test('original wire admits only one auth attempt even while auth ACK is pending', {timeout:3000}, async () => {
  const f=fixture();let release;const hold=new Promise(resolve=>{release=resolve;});f.state.beforeReply=()=>hold;
  const first=f.session();await new Promise(resolve=>setImmediate(resolve));
  await rejected(f.session);need(f.state.frames.length===1);release();const session=await first;
  need(session.status().state==='PREPARED');await rejected(f.open);need(f.state.frames.length===1,'LEGACY_CANNOT_REAUTH_PREPARED_WIRE');
  const cap=await createPrivacyPublicAuthMailBroker({...f.options,session});need(cap.apiOrigin()===apiOrigin);
});

test('strict PUBLIC auth ACK includes canonical fixture API distinct from frontend, no missing/extra fields', {timeout:3000}, async () => {
  const changes=[ack=>{const copy={...ack};delete copy.apiOrigin;return copy;},ack=>({...ack,apiOrigin:origin}),
    ...['http://localhost:14568','https://127.0.0.1:14568','http://127.0.0.1:14568/','http://127.0.0.1:14568/api',
      'http://127.0.0.1:14568?token=synthetic','http://user@127.0.0.1:14568','http://127.0.0.1:8080','http://127.0.0.1:80',null]
      .map(api=>ack=>({...ack,apiOrigin:api})),ack=>({...ack,extra:true}),ack=>({...ack,source:'ADMIN'}),ack=>({...ack,ok:1})];
  for(const change of changes){const f=fixture(change);await rejected(f.session);need(f.state.frames.length===1);}
});

test('session account validation is exact and values never appear in status or fixed rejection', {timeout:3000}, async () => {
  for(const change of [value=>({...value,extra:true}),value=>({...value,email:'not-email'}),value=>({...value,password:'short'}),
    value=>({...value,name:'line\nbreak'}),value=>({...value,username:42}),()=>null]){
    const f=fixture(ack=>({...ack,account:change(ack.account)}));await rejected(f.session);need(f.state.frames.length===1);
  }
  const f=fixture(),session=await f.session(),projection=JSON.stringify(session.status());
  need(![account.email,account.password,apiOrigin,origin].some(value=>projection.includes(value))&&session.status().c3==='INCOMPLETE');
});

test('STOP after send forbids auth read; STOP after ACK await forbids prepared capability', {timeout:3000}, async () => {
  const f=fixture(),send=f.options.wire.send;f.options.wire.send=async frame=>{await send(frame);f.state.alive=false;};
  await rejected(f.session);need(f.state.frames.length===1&&f.state.reads===0);
  const g=fixture();g.state.beforeReply=()=>{g.state.alive=false;};await rejected(g.session);
  need(g.state.frames.length===1&&g.state.reads===1&&g.capture.secretSummary().values===0);
});

test('stopped prebuild session and its original activity remain authoritative after later broker consumption', {timeout:3000}, async () => {
  const f=fixture(),session=await f.session();session.stop();await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,session}));
  await rejected(async()=>session.apiOrigin());need(session.status().state==='INVALID'&&f.state.frames.length===1);
  const g=fixture(),prepared=await g.session(),cap=await createPrivacyPublicAuthMailBroker({...g.options,active:()=>true,session:prepared});
  g.state.alive=false;await rejected(()=>cap.remember.remember('email',account.email));g.state.alive=true;
  await rejected(()=>cap.remember.remember('email',account.email));need(g.state.frames.length===1&&cap.status().state==='INVALID');
});

test('binding or wire mutation invalidates original session without accepting a restored late clone', {timeout:3000}, async () => {
  for(const kind of ['binding','wire']){const f=fixture(),session=await f.session();
    const object=kind==='binding'?f.options.binding:f.options.wire,key=kind==='binding'?'nonce':'next',before=object[key];
    object[key]=kind==='binding'?'b'.repeat(43):async()=>({});await rejected(async()=>session.apiOrigin());object[key]=before;
    await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,session}));need(f.state.frames.length===1&&session.status().state==='INVALID');
  }
});

test('invalid binding, capture and admission shapes reject before authentication effects', {timeout:3000}, async () => {
  const f=fixture();f.options.capture={};await rejected(f.open);need(f.state.frames.length===0);
  for(const field of ['run','resource','operation','session','nonce']){const g=fixture();g.options.binding[field]='invalid';await rejected(g.session);need(g.state.frames.length===0);}
  const g=fixture();const options={wire:g.options.wire,binding:g.options.binding,origin,active:g.options.active};
  await rejected(()=>openPrivacyPublicAuthMailSession({...options,extra:true}));
  await rejected(()=>openPrivacyPublicAuthMailSession(new Proxy(options,{})));need(g.state.frames.length===0);
});

test('STOP at matching consumer admission burns the session without Remember or a later retry', {timeout:3000}, async () => {
  const f=fixture(),session=await f.session();await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,session,active:()=>false}));
  need(session.status().state==='CONSUMED'&&f.state.frames.length===1&&f.capture.secretSummary().values===0);
  await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,session}));need(f.state.frames.length===1);
});

test('finite claim consumes before capture exists, attaches the single later Remember and denies all replay',{timeout:3000},async()=>{
  const f=fixture(),session=await f.session(),claim=claimPrivacyPublicAuthMailSession({session,wire:f.options.wire,binding:f.options.binding,origin,active:f.options.active});
  need(JSON.stringify(claim)==='{}'&&f.capture.secretSummary().values===0&&session.status().state==='CONSUMED');
  await rejected(()=>createPrivacyPublicAuthMailBroker({...f.options,session}));
  const capture=new PrivacyBrowserCapture(),cap=await claim.attachCapture(capture);await confirmed(cap);await cap.broker.idempotent();
  await rejected(async()=>claim.attachCapture(new PrivacyBrowserCapture()));need(capture.secretSummary().values===3&&!capture.secretSummary().sealed);
  need(f.state.frames.filter(frame=>!frame.op).length===1&&f.capture.secretSummary().values===0);
});

test('claim STOP before attachment is sticky and never creates registrations or another auth',{timeout:3000},async()=>{
  const f=fixture(),session=await f.session(),claim=claimPrivacyPublicAuthMailSession({session,wire:f.options.wire,binding:f.options.binding,origin,active:f.options.active});
  f.state.alive=false;await rejected(async()=>claim.attachCapture(f.capture));f.state.alive=true;
  await rejected(async()=>claim.attachCapture(f.capture));need(f.state.frames.length===1&&f.capture.secretSummary().values===0);
});

// New source-fixed profile. This negative value is supplied by the EXPLICIT FAKE Java fixture mail ACK, never minted by broker SUT.
const negativeToken='x'.repeat(43);
function invalidFixture(transform=ack=>ack){
  const f=fixture((ack,frame)=>{
    if(frame.action==='mail')ack={...ack,mail:{...ack.mail,invalidUrl:origin+'/verificar-email?token='+negativeToken}};
    return transform(ack,frame);
  });
  f.open=()=>createPrivacyPublicAuthMailBrokerWithInvalid(f.options);
  f.claim=session=>claimPrivacyPublicAuthMailSessionWithInvalid({session,wire:f.options.wire,binding:f.options.binding,origin,active:f.options.active});return f;
}
async function invalidRegistrations(cap){await pending(cap);const mail=await cap.broker.mail();await cap.remember.remember('verification',token);await cap.remember.remember('verification',negativeToken);return mail;}
async function invalidConfirmed(cap){await invalidRegistrations(cap);need(await cap.broker.invalidUnchanged()===true);need(await cap.broker.confirmed()===true);}

test('PUBLIC WithInvalid has one AUTH four genuine registrations and five separate action seqs, always incomplete privacy',async()=>{
  const f=invalidFixture(),cap=await f.open();await invalidConfirmed(cap);need(await cap.broker.idempotent()===true);
  const registrations=f.state.frames.filter(frame=>frame.op==='register-known'),actions=f.state.frames.filter(frame=>frame.op==='public-auth-mail');
  need(f.state.frames.length===10&&f.state.reads===10&&f.state.frames.filter(frame=>!frame.op).length===1,'ONE_AUTH_NINE_DISPATCHES');
  need(registrations.map(frame=>frame.seq).join()==='1,2,3,4'&&registrations.map(frame=>frame.phase).join()==='INPUTS,INPUTS,TOKENS,TOKENS');
  need(registrations.every((frame,i)=>frame.kind===['EMAIL','PASSWORD','VERIFICATION','VERIFICATION'][i]
    &&frame.value===[account.email,account.password,token,negativeToken][i]),'ASSIGNED_REGISTRATION_ORDER');
  need(actions.map(frame=>frame.seq).join()==='1,2,3,4,5'&&actions.map(frame=>frame.action).join()==='pending,mail,invalid-unchanged,confirmed,idempotent');
  need(actions.every(frame=>frame.source==='PUBLIC'&&frame.caseId==='AUTH_MAIL'&&Object.keys(frame).length===10&&Buffer.byteLength(JSON.stringify(frame))<=4096));
  const secrets=f.capture.secretSummary();need(secrets.values===4&&secrets.counts.email===1&&secrets.counts.password===1&&secrets.counts.verification===2
    &&secrets.counts.body===0&&secrets.counts.access===0&&secrets.counts.refresh===0&&!secrets.complete&&!secrets.sealed);
  need(cap.status().actions===5&&cap.status().c3==='INCOMPLETE'&&Object.keys(cap.status()).sort().join()==='actions,c3,schema,state');
  need([token,negativeToken].every(value=>f.capture.matchOriginal(value)==='INCOMPLETE'));
  need(JSON.stringify(cap)==='{}'&&JSON.stringify(cap.broker)==='{}'&&JSON.stringify(cap.remember)==='{}');
  need(![account.email,account.password,token,negativeToken,origin,apiOrigin].some(value=>JSON.stringify(cap.status()).includes(value)));
});
test('PUBLIC profiles do not cross-expand mail fields actions registrations or JSON selector options',async()=>{
  const positive=fixture(),old=await positive.open();need(Object.getOwnPropertyNames(old.broker).sort().join()==='confirmed,idempotent,mail,pending');
  await confirmed(old);await rejected(()=>old.remember.remember('verification',negativeToken));
  const extra=invalidFixture();const legacy=await createPrivacyPublicAuthMailBroker(extra.options);await pending(legacy);await rejected(()=>legacy.broker.mail());
  const missing=fixture(),newCap=await createPrivacyPublicAuthMailBrokerWithInvalid(missing.options);await pending(newCap);await rejected(()=>newCap.broker.mail());
  for(const field of ['withInvalid','profile','invalidUrl','mode']){
    const f=invalidFixture();await rejected(()=>createPrivacyPublicAuthMailBrokerWithInvalid({...f.options,[field]:true}));need(f.state.frames.length===0);
  }
});
test('PUBLIC WithInvalid registers only assigned valid then negative values, denies wrong order value replay or extra registration before send',async()=>{
  for(const mode of ['wrong-email','wrong-password','negative-first','foreign-valid','valid-twice','foreign-negative','fifth']){
    const f=invalidFixture(),cap=await f.open();
    if(mode==='wrong-email'){await rejected(()=>cap.remember.remember('email','foreign@example.invalid'));need(f.state.frames.length===1);continue;}
    await cap.remember.remember('email',account.email);
    if(mode==='wrong-password'){await rejected(()=>cap.remember.remember('password','foreign-password'));need(f.state.frames.length===2);continue;}
    await cap.remember.remember('password',account.password);await cap.broker.pending();cap.remember.expectTokens();await cap.broker.mail();
    if(mode==='negative-first'||mode==='foreign-valid'){
      const count=f.state.frames.length;await rejected(()=>cap.remember.remember('verification',mode==='negative-first'?negativeToken:'z'.repeat(43)));need(f.state.frames.length===count);continue;
    }
    await cap.remember.remember('verification',token);
    if(mode==='valid-twice'||mode==='foreign-negative'){
      const count=f.state.frames.length;await rejected(()=>cap.remember.remember('verification',mode==='valid-twice'?token:'z'.repeat(43)));need(f.state.frames.length===count);continue;
    }
    await cap.remember.remember('verification',negativeToken);const count=f.state.frames.length;await rejected(()=>cap.remember.remember('verification','z'.repeat(43)));need(f.state.frames.length===count);
  }
});
test('PUBLIC WithInvalid cannot confirm before both token ACKs and invalid invariance checkpoint, or replay an action',async()=>{
  for(const mode of ['before-mail','one-token','confirm-before-checkpoint','idempotent-before-confirm','replay-checkpoint']){
    const f=invalidFixture(),cap=await f.open();await pending(cap);
    if(mode==='before-mail'){const count=f.state.frames.length;await rejected(()=>cap.broker.invalidUnchanged());need(f.state.frames.length===count);continue;}
    await cap.broker.mail();await cap.remember.remember('verification',token);
    if(mode==='one-token'){const count=f.state.frames.length;await rejected(()=>cap.broker.invalidUnchanged());need(f.state.frames.length===count);continue;}
    await cap.remember.remember('verification',negativeToken);
    if(mode==='confirm-before-checkpoint'){const count=f.state.frames.length;await rejected(()=>cap.broker.confirmed());need(f.state.frames.length===count);continue;}
    await cap.broker.invalidUnchanged();const count=f.state.frames.length;
    await rejected(()=>mode==='replay-checkpoint'?cap.broker.invalidUnchanged():cap.broker.idempotent());need(f.state.frames.length===count);
  }
});
test('PUBLIC WithInvalid mail exact three fields require distinct canonical absolute same-origin path single-token links',async()=>{
  const changes=[mail=>({to:mail.to,url:mail.url}),mail=>({...mail,extra:true}),mail=>({...mail,to:'foreign@example.invalid'}),
    ...['/verificar-email?token='+negativeToken,apiOrigin+'/verificar-email?token='+negativeToken,origin+'/other?token='+negativeToken,
      origin+'/verificar-email?token='+negativeToken+'&token='+token,origin+'/verificar-email?token='+negativeToken+'&extra=1',
      origin+'/verificar-email?token='+negativeToken+'#fragment',origin+'/verificar-email?token='+token,origin+'/verificar-email?token=short',
      origin+'/verificar-email?token='+negativeToken+'/',origin+'/verificar-email?token=%78'+negativeToken.slice(1)]
      .map(invalidUrl=>mail=>({...mail,invalidUrl})),mail=>({...mail,invalidUrl:{toString(){throw new Error('PRIVATE_COERCION');}}})];
  for(const change of changes){const f=invalidFixture((ack,frame)=>frame.action==='mail'?{...ack,mail:change(ack.mail)}:ack),cap=await f.open();await pending(cap);
    await rejected(()=>cap.broker.mail());const count=f.state.frames.length;await rejected(()=>cap.broker.confirmed());need(f.state.frames.length===count&&cap.status().state==='INVALID');}
});
test('PUBLIC WithInvalid checkpoint ACK is exact and an invariant rejection stays failed after optimistic later replies',async()=>{
  for(const change of [ack=>({...ack,ok:false}),ack=>({...ack,ok:1}),ack=>({...ack,seq:4}),ack=>({...ack,action:'confirmed'}),ack=>({...ack,action:'invalidUnchanged'}),ack=>({...ack,extra:true}),()=>({schema:1,ok:true}),()=>null]){
    let altered=true;const f=invalidFixture((ack,frame)=>altered&&frame.action==='invalid-unchanged'?change(ack):ack),cap=await f.open();await invalidRegistrations(cap);
    await rejected(()=>cap.broker.invalidUnchanged());altered=false;const count=f.state.frames.length;
    await rejected(()=>cap.broker.confirmed());await rejected(()=>cap.broker.invalidUnchanged());need(f.state.frames.length===count&&cap.status().actions===2&&cap.status().state==='INVALID');
  }
});
test('PUBLIC WithInvalid fourth registration requires genuine Remember exact ACK sequence kind and all counters including VERIFICATION2',async()=>{
  for(const change of [ack=>({...ack,seq:3}),ack=>({...ack,kind:'BODY'}),ack=>({...ack,counts:{...ack.counts,VERIFICATION:1}}),
    ack=>({...ack,counts:{...ack.counts,VERIFICATION:'2'}}),ack=>({...ack,counts:{...ack.counts,VERIFICATION:-1}}),
    ack=>({...ack,counts:{...ack.counts,VERIFICATION:2.5}}),ack=>({...ack,counts:{...ack.counts,BODY:1}}),
    ack=>{const counts={...ack.counts};delete counts.ACCESS;return {...ack,counts};},()=>({schema:1,ok:true})]){
    const f=invalidFixture((ack,frame)=>frame.op==='register-known'&&frame.seq===4?change(ack):ack),cap=await f.open();await pending(cap);await cap.broker.mail();await cap.remember.remember('verification',token);
    await rejected(()=>cap.remember.remember('verification',negativeToken));const count=f.state.frames.length;await rejected(()=>cap.broker.invalidUnchanged());need(f.state.frames.length===count&&cap.status().state==='INVALID');
  }
});
test('PUBLIC WithInvalid common AUTH claim consumes atomically before capture then attaches one original Remember without reauth',async()=>{
  const f=invalidFixture(),session=await f.session(),claim=f.claim(session);need(session.status().state==='CONSUMED'&&f.state.frames.length===1&&f.capture.secretSummary().values===0);
  await rejected(async()=>f.claim(session));await rejected(async()=>claimPrivacyPublicAuthMailSession({session,wire:f.options.wire,binding:f.options.binding,origin,active:f.options.active}));
  await rejected(()=>createPrivacyPublicAuthMailBrokerWithInvalid({...f.options,session}));
  const laterCapture=new PrivacyBrowserCapture(),cap=await claim.attachCapture(laterCapture);need(cap.apiOrigin()===apiOrigin&&claim.apiOrigin()===apiOrigin);
  await invalidConfirmed(cap);await cap.broker.idempotent();await rejected(async()=>claim.attachCapture(new PrivacyBrowserCapture()));
  need(f.state.frames.filter(frame=>!frame.op).length===1&&f.capture.secretSummary().values===0&&laterCapture.secretSummary().values===4);
});
test('PUBLIC WithInvalid claim rejects clones copied binding/wire and foreign origin without burning an unrelated genuine proof',async()=>{
  const f=invalidFixture(),session=await f.session();
  const cfg={session,wire:f.options.wire,binding:f.options.binding,origin,active:f.options.active};
  for(const delta of [{session:{}},{session:{...session}},{session:JSON.parse(JSON.stringify(session))},{session:Object.create(session)},
    {session:new Proxy(session,{})},{wire:{...f.options.wire}},{binding:{...f.options.binding}},{origin:apiOrigin},{profile:'invalid'}])await rejected(async()=>claimPrivacyPublicAuthMailSessionWithInvalid({...cfg,...delta}));
  need(session.status().state==='PREPARED'&&f.state.frames.length===1);const claim=f.claim(session),cap=await claim.attachCapture(f.capture);
  await rejected(f.session);await invalidConfirmed(cap);need(f.state.frames.filter(frame=>!frame.op).length===1);
});
test('PUBLIC WithInvalid claim keeps original session activity and binding identity after consumption, even when caller activity is optimistic',async()=>{
  for(const mode of ['stopped','binding','wire']){
    const f=invalidFixture(),session=await f.session(),claim=claimPrivacyPublicAuthMailSessionWithInvalid({session,wire:f.options.wire,binding:f.options.binding,origin,active:()=>true});
    if(mode==='stopped')f.state.alive=false;
    const object=mode==='binding'?f.options.binding:f.options.wire,key=mode==='binding'?'nonce':'next',original=object[key];
    if(mode!=='stopped')object[key]=mode==='binding'?'b'.repeat(43):async()=>({});
    await rejected(async()=>claim.attachCapture(f.capture));f.state.alive=true;if(mode!=='stopped')object[key]=original;
    await rejected(async()=>claim.attachCapture(f.capture));need(f.state.frames.length===1&&f.capture.secretSummary().values===0);
  }
});
test('PUBLIC WithInvalid STOP or expiry after checkpoint send/read denies every future action; partial or EOF peer is not SQL proof',async()=>{
  for(const at of ['send','read','eof']){
    const f=invalidFixture(),cap=await f.open();await invalidRegistrations(cap);
    const reads=f.state.reads;
    if(at==='send')f.state.afterSend=()=>{f.state.alive=false;};
    else f.state.beforeReply=()=>{if(at==='eof')throw new Error('PRIVATE_FAKE_EOF');f.state.alive=false;};
    await rejected(()=>cap.broker.invalidUnchanged());need(f.state.reads===reads+(at==='send'?0:1));
    f.state.alive=true;f.state.beforeReply=null;f.state.afterSend=null;const count=f.state.frames.length;
    await rejected(()=>cap.broker.confirmed());need(f.state.frames.length===count&&cap.status().state==='INVALID');
  }
});
test('PUBLIC WithInvalid overlapping fourth registration and checkpoint poison the late ACK without duplicate send or seq reset',async()=>{
  const f=invalidFixture(),cap=await f.open();await pending(cap);await cap.broker.mail();await cap.remember.remember('verification',token);
  let release;const hold=new Promise(resolve=>{release=resolve;});f.state.beforeReply=()=>hold;
  const fourth=cap.remember.remember('verification',negativeToken),observe=rejected(()=>fourth);await rejected(()=>cap.broker.invalidUnchanged());release();await observe;
  need(f.state.frames.filter(frame=>frame.op==='register-known').map(frame=>frame.seq).join()==='1,2,3,4');
  need(f.state.frames.filter(frame=>frame.op==='public-auth-mail').length===2&&cap.status().state==='INVALID');
});
test('PUBLIC WithInvalid Unicode assigned account stays exact, mail object cannot alias ACK mutations and diagnostics expose no values',async()=>{
  const assigned={...account,name:'Prueba ñ',password:'Bridge-contraseña-☕!'};let ackMail;
  const f=invalidFixture((ack,frame)=>{if(!frame.op)return {...ack,account:assigned};if(frame.action==='mail')ackMail=ack.mail;return ack;});
  const cap=await f.open();await cap.remember.remember('email',assigned.email);await cap.remember.remember('password',assigned.password);await cap.broker.pending();cap.remember.expectTokens();
  const mail=await cap.broker.mail();need(Object.isFrozen(mail));ackMail.invalidUrl=origin+'/verificar-email?token='+'z'.repeat(43);
  need(mail.invalidUrl===origin+'/verificar-email?token='+negativeToken);await cap.remember.remember('verification',token);await cap.remember.remember('verification',negativeToken);
  await cap.broker.invalidUnchanged();await cap.broker.confirmed();await cap.broker.idempotent();
  need(f.state.frames.every(frame=>Buffer.byteLength(JSON.stringify(frame))<=4096)&&cap.status().actions===5&&cap.status().c3==='INCOMPLETE');
  need(![assigned.email,assigned.password,token,negativeToken].some(value=>JSON.stringify(cap.status()).includes(value)));
});
