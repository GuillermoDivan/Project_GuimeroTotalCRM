import test from 'node:test';
import assert from 'node:assert/strict';
import { PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { createPrivacyPublicAuthMailBroker, openPrivacyPublicAuthMailSession, claimPrivacyPublicAuthMailSession } from './qa-privacy-browser-auth-mail-broker.mjs';

// FAKE wire/auth peer/Oracle only. No TCP, browser, SQL or SMTP result is asserted here.
const binding = () => ({ run: '20261024180000000-11111111-1111-4111-8111-111111111111', resource: '22222222-2222-4222-8222-222222222222',
  operation: '33333333-3333-4333-8333-333333333333', session: '44444444-4444-4444-8444-444444444444', nonce: 'n'.repeat(43) });
const account = Object.freeze({ username: 'bridge-fixture', email: 'bridge@example.invalid', name: 'Prueba', lastname: 'Usuario', password: 'Bridge-password!' });
const origin = 'http://127.0.0.1:14567', apiOrigin = 'http://127.0.0.1:14568', token = 'v'.repeat(43);
const need = (value, label = 'BRIDGE_CONTROL_FAILED') => assert.ok(value, label);
const rejected = work => assert.rejects(work, error => error instanceof Error && error.message === 'PRIVACY_PUBLIC_BRIDGE_REJECTED' && !error.cause);
function fixture(transform = ack => ack) {
  const capture = new PrivacyBrowserCapture(), state = { alive: true, frames: [], reads: 0, last: null, beforeReply: null };
  const counts = Object.fromEntries(['EMAIL','PASSWORD','BODY','ACCESS','REFRESH','VERIFICATION'].map(key => [key, 0]));
  const wire = {
    async send(frame) { state.last = frame; state.frames.push(frame); },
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
