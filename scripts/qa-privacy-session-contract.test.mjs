import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { privacySessionBootstrap, privacySessionPeer, projectSessionOwnerDiagnostic, projectSessionDiagnostic, privacySessionEnd,privacySessionOwnerSource,privacySessionSetupSource,privacySessionSource } from './qa-privacy-session-contract.mjs';

// Pure DATA only. All joins/FD/checker/registry/source flags below are LITERAL FAKES, not ownership or runtime evidence.
const check = (value, label = 'SESSION_CONTRACT_DATA') => assert.ok(value, label);
const bound = () => ({ run: '20261030090000000-11111111-1111-4111-8111-111111111111', operation: '22222222-2222-4222-8222-222222222222', nodeResource: '33333333-3333-4333-8333-333333333333', jvmResource: '44444444-4444-4444-8444-444444444444', deadlineEpoch: 1793400000000 });
const identity = () => { const { deadlineEpoch, ...ids } = bound(); return ids; };
const bootstrap = () => ({ schema: 1, ...bound(), caseId: 'SESSION', stage: 'USER_SESSION', nonce: 'Q'.repeat(43), origin: 'http://127.0.0.1:45787' });
const peer = () => ({ schema: 1, ...identity(), caseId: 'SESSION', stage: 'USER_SESSION', port: 45788, session: '55555555-5555-4555-8555-555555555555' });
const counts = () => ({ browser: 8, options: 0, responses: 8, functional: 6, assertions: 4, auxiliary: null });
const owner = () => ({ schema: 1, scope: 'OWN_SESSION_BROWSER_ONLY', code: 'OK', cleanupCode: null, state: 'CLOSED_PARTIAL', sequenceObserved: true,
  filesCreating: false, browserCreating: false, browserObserved: true, browserJoined: true, filesJoined: true, closed: true, artifactsObserved: true, artifactSafe: true,
  captureSourceComplete: true, captureComplete: true, originalsVerified: true, registrations: 9, counts: counts(), c3: 'INCOMPLETE', passed: false, controlPassed: false, privacyVerified: false });
const end = () => ({ schema: 1, scope: 'OWNED_USER_SESSION_PARTIAL', caseId: 'SESSION', stage: 'USER_SESSION', result: 'INCOMPLETE_PRIVACY', code: 'OK', c3: 'INCOMPLETE', passed: false, controlPassed: false, privacyVerified: false,
  sequenceObserved: true, sessionSequenceObserved: true, indexProbeObserved: true, appJoined: true, browserJoined: true, channelJoined: true, closed: true, appCreating: false, channelCreating: false, ownerCreating: false,
  channelEof: true, channelFinished: true, captureComplete: true, originalsVerified: true, fdClosed: true, standbyProbes: 1, counts: counts(), helperJavaHttp: null });
const partialEnd = delta => ({ ...end(), sequenceObserved: false, sessionSequenceObserved: false, captureComplete: false, originalsVerified: false, ...delta });
const partialOwner = delta => ({ ...owner(), sequenceObserved: false, captureComplete: false, originalsVerified: false, ...delta });
const diagnostic = () => ({ schema: 1, stage: 'OWNER_CHECK', owner: owner() });
const failure = delta => partialEnd({ code: 'PRIVACY_SESSION_SETUP_FAILED', result: 'INCOMPLETE', ...delta });
const secret = 'PRIVATE_RAW_SESSION_CONTRACT';
const ownerSource=()=>({schema:1,collectorLocation:'OWNER',collectorInvokedInOwner:true,collectorVerifiedInOwner:true,collectorDirectlyAvailableInRoot:false,captureState:'FROZEN',pending:0,sealed:true,evaluation:'CLEAN',captureSafe:true,sourceComplete:true,EMAIL:1,PASSWORD:2,ACCESS:2,REFRESH:2,VERIFICATION:1,BODY:1,registrations:9,captureEvents:1,captureBytes:23,checkerCalls:1});
const setupSource=()=>({...ownerSource(),appClosed:true,channelClosed:true,watcherClosed:true,probesClosed:true,peerReaderJoined:true});
const sourceFrame=()=>({...setupSource(),...identity(),receiver:100,caseId:'SESSION',stage:'USER_SESSION',entryFdClosed:true,entryWatcherClosed:true,wrapperEof:true,ipcDisconnected:true});
const rejected = work => { let e; try { work(); } catch (error) { e = error; } check(e instanceof Error && e.message === 'PRIVACY_SESSION_MESSAGE' && e.cause === undefined, 'FINITE_CONTRACT_REJECTION');
  check(!JSON.stringify({ message: e.message, stack: e.stack }).includes(secret), 'NO_RAW_DIAGNOSTIC_DATA'); };

test('SESSION contract import is inert exactly eight exports and no activation ownership or source evaluation', async () => {
  const m = await import('./qa-privacy-session-contract.mjs?inert'); check(Object.keys(m).sort().join() === 'privacySessionBootstrap,privacySessionEnd,privacySessionOwnerSource,privacySessionPeer,privacySessionSetupSource,privacySessionSource,projectSessionDiagnostic,projectSessionOwnerDiagnostic');
  const source = await readFile(new URL('./qa-privacy-session-contract.mjs', import.meta.url), 'utf8');
  check(!/process\.|spawn|createServer|createConnection|writeFile|readFile|console\.|\.seal\(|\.evaluate\(|checkRegistry|Date\.now|WeakMap/.test(source), 'PARSER_NOT_OWNER_OR_VERDICT_CACHE');
});
test('SESSION bootstrap freezes exact ten fields and retains assigned identities deadline and nonce without granting a cap', () => {
  const input = bootstrap(), result = privacySessionBootstrap(input, bound()); input.nonce = 'changed';
  check(Object.keys(result).length === 10 && Object.isFrozen(result) && Object.getPrototypeOf(result) === null && result.nonce.length === 43 && result.deadlineEpoch === bound().deadlineEpoch);
  check(!Object.hasOwn(result, 'healthy') && !Object.hasOwn(result, 'pid'));
});
test('SESSION source grammar is flat finite frozen OWNER attestation not remote pointers or caller authority',()=>{const a=privacySessionOwnerSource(ownerSource()),b=privacySessionSetupSource(setupSource()),c=privacySessionSource(sourceFrame(),{...identity(),receiver:100});check(Object.isFrozen(a)&&Object.isFrozen(b)&&Object.isFrozen(c)&&c.BODY===1&&c.collectorDirectlyAvailableInRoot===false);check(!Object.hasOwn(c,'nonce')&&!Object.hasOwn(c,'controller'));});
test('SESSION source grammar rejects missing BODY unsealed pending unknown kinds values proxies getters and mismatched identities',()=>{
  for(const delta of [{BODY:0},{BODY:'1'},{pending:1},{sealed:false},{evaluation:'EMPTY'},{collectorLocation:'ROOT'},{collectorDirectlyAvailableInRoot:true},{captureEvents:0},{captureBytes:8388609},{checkerCalls:0},{nonce:secret},{EMAIL:257}])rejected(()=>privacySessionOwnerSource({...ownerSource(),...delta}));
  let reads=0;const accessor=Object.defineProperty(ownerSource(),'BODY',{get(){reads++;return 1;}});rejected(()=>privacySessionOwnerSource(accessor));rejected(()=>privacySessionOwnerSource(new Proxy(ownerSource(),{ownKeys(){reads++;return [];}})));check(reads===0);
  for(const delta of [{run:'wrong'},{operation:peer().session},{receiver:101},{nodeResource:identity().jvmResource},{entryFdClosed:false},{wrapperEof:false}])rejected(()=>privacySessionSource({...sourceFrame(),...delta},{...identity(),receiver:100}));
});
test('SESSION bootstrap must match every original expected identity and absolute deadline', () => {
  for (const key of Object.keys(bound())) rejected(() => privacySessionBootstrap({ ...bootstrap(), [key]: key === 'deadlineEpoch' ? bound()[key] + 1 : 'foreign' }, bound()));
  for (const key of Object.keys(bound())) rejected(() => privacySessionBootstrap(bootstrap(), { ...bound(), [key]: key === 'deadlineEpoch' ? 1 : 'foreign' }));
});
test('SESSION both bootstrap and peer require distinct valid Node JVM resources not interchangeable metadata', () => {
  for (const which of ['nodeResource', 'jvmResource']) {
    const b = bound(); b[which] = b[which === 'nodeResource' ? 'jvmResource' : 'nodeResource'];
    rejected(() => privacySessionBootstrap({ ...bootstrap(), ...b }, b)); const { deadlineEpoch, ...e } = b; rejected(() => privacySessionPeer({ ...peer(), ...e }, e));
  }
});
test('SESSION bootstrap shape schema scalar nonce and expected fields reject aliases functions coercion and extras', () => {
  for (const delta of [{ schema: 2 }, { schema: '1' }, { nonce: 'Q'.repeat(32) }, { nonce: 'Q'.repeat(44) }, { nonce: ' '.repeat(43) }, { deadlineEpoch: '1793400000000' }, { extra: true }, { source: 'USER' }]) rejected(() => privacySessionBootstrap({ ...bootstrap(), ...delta }, bound()));
  rejected(() => privacySessionBootstrap(bootstrap(), { ...bound(), actorId: peer().session }));
});
test('SESSION bootstrap origin is canonical loopback ephemeral with native URL failures projected to fixed code', () => {
  for (const origin of ['not a URL', 'http://localhost:45787', 'https://127.0.0.1:45787', 'http://127.0.0.1:8080', 'http://127.0.0.1:4200', 'http://127.0.0.1:1023', 'http://127.0.0.1:65536', 'http://127.0.0.1:45787/', 'http://127.0.0.1:45787?x=1', 'http://user@127.0.0.1:45787', 'http://2130706433:45787']) rejected(() => privacySessionBootstrap({ ...bootstrap(), origin }, bound()));
  check(privacySessionBootstrap({ ...bootstrap(), origin: 'http://127.0.0.1:65535' }, bound()).origin.endsWith(':65535'));
});
test('SESSION deadline parse is structural equality not a live clock generation readiness or admission proof', () => {
  const past = { ...bound(), deadlineEpoch: 1 }, r = privacySessionBootstrap({ ...bootstrap(), deadlineEpoch: 1 }, past); check(r.deadlineEpoch === 1);
  for (const deadlineEpoch of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) rejected(() => privacySessionBootstrap({ ...bootstrap(), deadlineEpoch }, { ...bound(), deadlineEpoch }));
});
test('SESSION peer exact nine fields freezes original source identities and port session data without owners or API origin', () => {
  const input = peer(), result = privacySessionPeer(input, identity()); input.port = 1;
  check(Object.isFrozen(result) && Object.keys(result).length === 9 && result.port === 45788 && !Object.hasOwn(result, 'apiOrigin') && !Object.hasOwn(result, 'close'));
});
test('SESSION peer matches all four parent identities and rejects run UUID formats or expected extras', () => {
  for (const key of Object.keys(identity())) { rejected(() => privacySessionPeer({ ...peer(), [key]: 'foreign' }, identity())); rejected(() => privacySessionPeer(peer(), { ...identity(), [key]: 'foreign' })); }
  rejected(() => privacySessionPeer(peer(), bound())); rejected(() => privacySessionPeer({ ...peer(), schema: false }, identity()));
});
test('SESSION peer port and session are bounded primitive values with no route credentials or free profile', () => {
  for (const port of [0, 1023, 4200, 8080, 65536, -1, 1.5, NaN, Infinity, '45788', new Number(45788)]) rejected(() => privacySessionPeer({ ...peer(), port }, identity()));
  for (const session of ['', 'wrong', 1, '55555555-5555-4555-8555-55555555555G']) rejected(() => privacySessionPeer({ ...peer(), session }, identity()));
  for (const port of [1024, 65535]) check(privacySessionPeer({ ...peer(), port }, identity()).port === port);
});
test('SESSION fixed labels exclude ADMIN PUBLIC PF04 count18 and all flow selector aliases', () => {
  for (const delta of [{ caseId: 'AUTH_MAIL' }, { stage: 'ADMIN_AUTH_MAIL' }, { stage: 'PUBLIC_AUTH_MAIL' }, { stage: 'PF04' }, { flow: 'SESSION' }, { dispatches: 18 }]) {
    rejected(() => privacySessionBootstrap({ ...bootstrap(), ...delta }, bound())); rejected(() => privacySessionPeer({ ...peer(), ...delta }, identity()));
  }
  for (const delta of [{ scope: 'OWNED_ADMIN_AUTH_MAIL_PARTIAL' }, { caseId: 'AUTH_MAIL' }, { stage: 'ADMIN_AUTH_MAIL' }]) rejected(() => privacySessionEnd({ ...end(), ...delta }));
});
test('SESSION owner diagnostic exact frozen shape is browser only partial DATA and six four counts not global PASS', () => {
  const result = projectSessionOwnerDiagnostic(owner()); check(result.scope === 'OWN_SESSION_BROWSER_ONLY' && result.counts.functional === 6 && result.counts.assertions === 4
    && Object.isFrozen(result) && Object.isFrozen(result.counts) && !result.passed && !result.controlPassed && !result.privacyVerified);
});
test('SESSION owner observation requires all joins source artifacts checker and no creating flags', () => {
  for (const key of ['browserObserved', 'browserJoined', 'filesJoined', 'closed', 'artifactsObserved', 'artifactSafe', 'captureSourceComplete', 'captureComplete', 'originalsVerified']) rejected(() => projectSessionOwnerDiagnostic({ ...owner(), [key]: false }));
  for (const key of ['filesCreating', 'browserCreating']) rejected(() => projectSessionOwnerDiagnostic({ ...owner(), [key]: true }));
  rejected(() => projectSessionOwnerDiagnostic({ ...owner(), counts: null }));
});
test('SESSION owner state cleanup and nonobserved verdicts cannot contradict closure or promote failure', () => {
  for (const delta of [{ state: 'OPENING_OR_RUNNING' }, { cleanupCode: 'PRIVACY_SESSION_OWNER_CLOSE' }, { code: 'SESSION_ROTATION' }, { scope: 'OWN_ADMIN_BROWSER_ONLY' }, { code: secret }]) rejected(() => projectSessionOwnerDiagnostic({ ...owner(), ...delta }));
  rejected(() => projectSessionOwnerDiagnostic(partialOwner({ captureComplete: true })));
  check(projectSessionOwnerDiagnostic(partialOwner({ code: 'SESSION_ROTATION' })).code === 'SESSION_ROTATION');
});
test('SESSION registration count is finite metadata not nine globally unique values or a full6 check', () => {
  for (const registrations of [0, 8, 9, 256]) { const r = projectSessionOwnerDiagnostic({ ...owner(), registrations }); check(r.registrations === registrations && !r.privacyVerified); }
  for (const registrations of [-1, 257, 1.5, NaN, Infinity, '9']) rejected(() => projectSessionOwnerDiagnostic({ ...owner(), registrations }));
});
test('SESSION owner partial diagnostic may retain null counts and closed historical facts but no positive checker verdict', () => {
  const r = projectSessionOwnerDiagnostic(partialOwner({ code: 'PRIVACY_SESSION_OWNER_FAILED', counts: null })); check(r.counts === null && !r.sequenceObserved && !r.captureComplete && !r.originalsVerified && r.closed);
  rejected(() => projectSessionOwnerDiagnostic(partialOwner({ originalsVerified: true })));
});
test('SESSION diagnostic stage and nested owner are closed frozen DATA with null owner permitted', () => {
  for (const stage of ['BOOTSTRAP', 'AUTH_SESSION', 'INDEX_CHECK', 'OWNER_CHECK', 'ORIGINALS_CHECK', 'CLOSE']) check(projectSessionDiagnostic({ schema: 1, stage, owner: null }).stage === stage);
  const r = projectSessionDiagnostic(diagnostic()); check(Object.isFrozen(r) && Object.isFrozen(r.owner) && Object.isFrozen(r.owner.counts));
  for (const delta of [{ schema: 2 }, { stage: secret }, { stage: 'SESSION_ROTATION' }, { extra: true }]) rejected(() => projectSessionDiagnostic({ ...diagnostic(), ...delta }));
});
test('SESSION core finite codes include ROTATION and reject B2 mail codes arbitrary raw errors or new aliases', () => {
  for (const suffix of ['INVALID', 'STOPPED', 'HTTP', 'STATUS', 'REGISTRATION', 'RESPONSE', 'DENIAL', 'ROTATION', 'BROKER', 'SUBMIT', 'FORM', 'NAVIGATION', 'DOM', 'DETACH']) check(projectSessionOwnerDiagnostic(partialOwner({ code: 'SESSION_' + suffix })).code === 'SESSION_' + suffix);
  for (const code of ['SESSION_MAIL', 'SESSION_CREATION', 'ADMIN_AUTH_MAIL_ROTATION', secret, new Error(secret)]) rejected(() => projectSessionOwnerDiagnostic(partialOwner({ code })));
});
test('SESSION END nominal is frozen six four partial INCOMPLETE_PRIVACY and every global acceptance flag remains false', () => {
  const r = privacySessionEnd(end()); check(r.scope === 'OWNED_USER_SESSION_PARTIAL' && r.caseId === 'SESSION' && r.stage === 'USER_SESSION' && r.sessionSequenceObserved && r.c3 === 'INCOMPLETE'
    && r.result === 'INCOMPLETE_PRIVACY' && r.counts.functional === 6 && r.counts.assertions === 4 && Object.isFrozen(r) && Object.isFrozen(r.counts) && !r.passed && !r.controlPassed && !r.privacyVerified);
});
test('SESSION observed END requires every actual join EOF FD capture checker and both sequence flags to agree', () => {
  for (const key of ['sequenceObserved', 'sessionSequenceObserved', 'indexProbeObserved', 'appJoined', 'browserJoined', 'channelJoined', 'closed', 'channelEof', 'channelFinished', 'captureComplete', 'originalsVerified', 'fdClosed']) rejected(() => privacySessionEnd({ ...end(), [key]: false }));
  rejected(() => privacySessionEnd({ ...end(), standbyProbes: 0 }));
});
test('SESSION observed END cannot coexist with creating lifetimes null counts or incomplete functional and assertion observations', () => {
  for (const key of ['appCreating', 'channelCreating', 'ownerCreating']) rejected(() => privacySessionEnd({ ...end(), [key]: true }));
  rejected(() => privacySessionEnd({ ...end(), counts: null }));
  for (const delta of [{ functional: 5 }, { assertions: 3 }, { browser: 5 }, { responses: 5 }]) rejected(() => privacySessionEnd({ ...end(), counts: { ...counts(), ...delta } }));
});
test('SESSION extra GET OPTIONS responses remain independent bounded totals not a fabricated equality to six requests', () => {
  const r = privacySessionEnd({ ...end(), counts: { ...counts(), browser: 13, options: 7, responses: 20 } }); check(r.counts.browser === 13 && r.counts.options === 7 && r.counts.responses === 20 && r.counts.functional === 6);
  check(privacySessionEnd({ ...end(), counts: { ...counts(), browser: 6, responses: 6 } }).counts.browser === 6, 'STRUCTURAL_MINIMUM_NOT_ACTUAL_UI_REQUEST_PROOF');
});
test('SESSION all six count keys have primitive bounds without coercion and forbidden profile or BODY count fields', () => {
  for (const [key, max] of [['browser', 100], ['options', 100], ['responses', 200], ['functional', 6], ['assertions', 4]]) for (const value of [-1, max + 1, 1.5, NaN, Infinity, '1']) rejected(() => privacySessionEnd(partialEnd({ counts: { ...counts(), [key]: value } })));
  for (const delta of [{ extra: true }, { BODY: 1 }, { phaseControls: 1 }, { functional: 9 }, { assertions: 7 }]) rejected(() => privacySessionEnd(partialEnd({ counts: { ...counts(), ...delta } })));
});
test('SESSION helperJavaHttp and auxiliary must remain null not invented zero four queries or HTTP proof from hooks', () => {
  for (const helperJavaHttp of [0, 4, '4', false, {}, undefined]) rejected(() => privacySessionEnd({ ...end(), helperJavaHttp }));
  for (const auxiliary of [0, 2, 4, false, undefined]) rejected(() => privacySessionEnd({ ...end(), counts: { ...counts(), auxiliary } }));
});
test('SESSION known setup entry failures stay INCOMPLETE false leaf and never inherit a positive owner diagnostic', () => {
  for (const code of ['PRIVACY_SESSION_SETUP_STOPPED', 'PRIVACY_SESSION_SETUP_CLOSE', 'PRIVACY_SESSION_SETUP_BOOTSTRAP', 'PRIVACY_SESSION_SETUP_FAILED', 'PRIVACY_SESSION_ENTRY_ADMISSION', 'PRIVACY_SESSION_ENTRY_SOURCE', 'PRIVACY_SESSION_ENTRY_CLOSE']) {
    const input = failure({ code, sessionDiagnostic: diagnostic() }), r = privacySessionEnd(input); check(r.code === code && !r.sequenceObserved && !r.sessionSequenceObserved && !r.captureComplete && r.sessionDiagnostic.owner.sequenceObserved && !r.passed);
    rejected(() => privacySessionEnd({ ...input, result: 'INCOMPLETE_PRIVACY' })); rejected(() => privacySessionEnd({ ...input, sequenceObserved: true, sessionSequenceObserved: true }));
  }
});
test('SESSION optional failure diagnostic accepts only finite nested DATA and never code OK arbitrary errors or unknown status labels', () => {
  for (const sessionDiagnostic of [{ schema: 1, stage: secret, owner: null }, { ...diagnostic(), raw: secret }, new Error(secret), { schema: 1, stage: 'CLOSE', owner: { ...owner(), raw: secret } }]) rejected(() => privacySessionEnd(failure({ sessionDiagnostic })));
  rejected(() => privacySessionEnd({ ...end(), sessionDiagnostic: diagnostic() }));
  for (const code of ['UNKNOWN', 'CANCELLED', 'FAIL', 'SESSION_ROTATION', secret]) rejected(() => privacySessionEnd(failure({ code })));
});
test('SESSION B2 style OK precheck false observation is not a nominal source verdict or permission to keep positive checker flags', () => {
  const r = privacySessionEnd(partialEnd({ counts: null, fdClosed: false })); check(r.code === 'OK' && r.result === 'INCOMPLETE_PRIVACY' && r.counts === null && !r.sequenceObserved && !r.captureComplete && !r.originalsVerified);
  for (const delta of [{ captureComplete: true }, { originalsVerified: true }]) rejected(() => privacySessionEnd(partialEnd(delta)));
});
test('SESSION getters Proxy prototypes functions symbols toJSON and boxed scalars never execute hostile callbacks', () => {
  let reads = 0; const trap = () => { reads++; throw new Error(secret); }, proxy = new Proxy({}, { get: trap, ownKeys: trap, getPrototypeOf: trap });
  for (const work of [() => privacySessionBootstrap(proxy, bound()), () => privacySessionBootstrap(bootstrap(), proxy), () => privacySessionPeer(proxy, identity()), () => privacySessionPeer(peer(), proxy), () => projectSessionOwnerDiagnostic(proxy), () => projectSessionDiagnostic(proxy), () => privacySessionEnd(proxy)]) rejected(work);
  const poisoned = { ...end() }; Object.defineProperty(poisoned, 'code', { get: trap, enumerable: true }); rejected(() => privacySessionEnd(poisoned));
  const nested = counts(); Object.defineProperty(nested, 'functional', { get: trap, enumerable: true }); rejected(() => privacySessionEnd({ ...end(), counts: nested }));
  for (const value of [Object.create(end()), new Error(secret), [], () => end(), { ...end(), toJSON: trap }, { ...end(), [Symbol('extra')]: true }, { ...end(), schema: { valueOf: trap } }]) rejected(() => privacySessionEnd(value));
  rejected(() => privacySessionBootstrap({ ...bootstrap(), origin: { toString: trap } }, bound())); check(reads === 0);
});
test('SESSION immutable snapshots detach nested inputs expected objects and diagnostics without caching a live proof', () => {
  const input = failure({ sessionDiagnostic: diagnostic() }), expected = bound(), b = privacySessionBootstrap(bootstrap(), expected), r = privacySessionEnd(input);
  input.counts.functional = 0; input.sessionDiagnostic.owner.counts.assertions = 0; input.sessionDiagnostic.stage = 'changed'; expected.run = 'changed';
  check(r.counts.functional === 6 && r.sessionDiagnostic.owner.counts.assertions === 4 && r.sessionDiagnostic.stage === 'OWNER_CHECK' && b.run === bound().run);
  check(Object.isFrozen(r.sessionDiagnostic) && Object.isFrozen(r.sessionDiagnostic.owner) && Object.isFrozen(r.sessionDiagnostic.owner.counts));
});
test('SESSION every export rejects missing extra or trailing function arguments with no fallback identity generation or route selector', () => {
  for (const [source, parse] of [[bootstrap(), v => privacySessionBootstrap(v, bound())], [peer(), v => privacySessionPeer(v, identity())], [owner(), projectSessionOwnerDiagnostic], [diagnostic(), projectSessionDiagnostic], [end(), privacySessionEnd]]) {
    for (const key of Object.keys(source)) { const copy = { ...source }; delete copy[key]; rejected(() => parse(copy)); }
    rejected(() => parse({ ...source, profile: 'SESSION' }));
  }
  for (const work of [() => privacySessionBootstrap(bootstrap(), bound(), true), () => privacySessionPeer(peer(), identity(), true), () => projectSessionOwnerDiagnostic(owner(), false), () => projectSessionDiagnostic(diagnostic(), false), () => privacySessionEnd(end(), false)]) rejected(work);
});
test('SESSION contract pins direct B2 metadata pattern current core six four and fresh full registry owner obligation as source only', async () => {
  const read = file => readFile(new URL('./' + file, import.meta.url), 'utf8');
  const [admin, core, ownerSource] = await Promise.all(['qa-privacy-admin-contract.mjs', 'qa-privacy-browser-session.mjs', 'qa-privacy-browser-admin-owner.mjs'].map(read));
  check(admin.includes("['browser','options','responses','functional','assertions','auxiliary']") && admin.includes('s.helperJavaHttp===null'));
  check(core.includes('counts.functional===6&&counts.assertions===4') && core.includes("need(rotated.access!==access1&&rotated.refresh!==refresh1,'ROTATION')"));
  check(ownerSource.includes("originalCheck=method(cfg.originals,'checkRegistry')") && ownerSource.includes("state.source.state==='FROZEN'") && ownerSource.includes('Object.values(state.secrets.counts).every(value=>value>0)'));
});
