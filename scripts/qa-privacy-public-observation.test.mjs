import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPublicFailureEvidence,classifyPublicIncident} from './qa-privacy-public-failure.mjs';
import {projectPublicObservation,decodePublicOriginal,cleanNativeDiagnostic,sameClosed} from './qa-privacy-public-observation.mjs';

const run='20261029123456789-12345678-1234-1234-1234-123456789abc';
function failure(){const e={schema:1,run,passed:false,controlPassed:false,privacy:{verified:false},c3:'INCOMPLETE',result:'INCOMPLETO',
  setup:{passed:false,controlPassed:false,privacyVerified:false,summary:{schema:1,passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',
    code:'PRIVACY_PUBLIC_SETUP_FAILED',result:'INCOMPLETE',counts:null,publicDiagnostic:{schema:1,stage:'OWNER_JOIN',owner:null}}},
  summary:{tests:1,failed:1,stage:'PUBLIC_AUTH_MAIL',failureCode:'BUSINESS_ASSERTION_FAILED',failureType:'NONE',failureBean:'NONE',failureLine:0,cases:{PF03:'FAIL'}},
  cleanup:{verified:true},dockerCleanup:{verified:true},publicSequenceObserved:false,reportFailures:[{phase:'privacy',code:'FINALIZATION_FAILED'}]};
  e.publicFailure=projectPublicFailureEvidence(e);return e;}
function text(o){const d=o.nativeDiagnostic;return {
  stdout:`CRM-052 privacy-browser-public-auth-mail result=${d.result} tests=${d.tests} failed=${d.failed} stage=${d.stage} cleanup=${d.cleanup} publicSequenceObserved=${d.sequence} report=reports/privacy-browser/${o.run}/summary.json\n`,
  stderr:d.finalization.map(p=>`INCIDENCIA: business finalization failed at ${p}; no raw diagnostic forwarded.\n`).join('')+
    `INCIDENCIA: native validation failed/incomplete; code=${d.code} type=${d.type} bean=${d.bean} line=${d.line} cases=${d.cases}; no raw diagnostics forwarded.\n`};}
test('failed actual flags and original marker cloned, null counts retained; nominal callback never runs',()=>{
  const e=failure(),o=projectPublicObservation(e,{projectNominal:()=>assert.fail('NO_NOMINAL')});
  assert.equal(o.kind,'FAILURE');assert.equal(o.expectedPartial,false);assert.equal(o.publicFailure.counts,null);
  assert.notEqual(o.publicFailure,e.publicFailure);assert.deepEqual(o.publicFailure,e.publicFailure);assert.equal(o.publicFailure.publicDiagnostic.stage,'OWNER_JOIN');
});
test('UNKNOWN uses validated absent summary, not nominal or reconstructed owner',()=>{const e=failure();e.setup.summary=null;e.publicFailure=projectPublicFailureEvidence(e);
  const o=projectPublicObservation(e);assert.equal(o.kind,'UNKNOWN');assert.equal(o.failureSource.counts,null);assert.equal(o.expectedPartial,false);});
test('UNAVAILABLE has exactly two fields, never infers cause or manufactures source flags',()=>{const e=failure();e.publicFailure={schema:1,status:'UNAVAILABLE'};
  const o=projectPublicObservation(e);assert.equal(o.kind,'UNAVAILABLE');assert.equal(o.failureSource,null);assert.equal(o.expectedPartial,false);
  e.publicFailure.cause='PRIVATE';assert.throws(()=>projectPublicObservation(e));});
test('missing, drifted and extra original markers reject instead of losing failed data',()=>{for(const mode of ['missing','drift','extra']){
  const e=failure();if(mode==='missing')delete e.publicFailure;else{e.publicFailure=structuredClone(e.publicFailure);e.publicFailure[mode==='extra'?'extra':'code']='PRIVATE';}
  assert.throws(()=>projectPublicObservation(e));}});
test('known acceptance aliases at root/setup/summary reject without rewriting true flags',()=>{for(const level of ['root','setup','summary'])for(const field of ['passed','controlPassed','privacyVerified','acceptedPartialObservation','rootAcceptance','global052Acceptance']){
  const e=failure(),target=level==='root'?e:level==='setup'?e.setup:e.setup.summary;target[field]=true;assert.throws(()=>projectPublicObservation(e));assert.equal(target[field],true);
}});
test('getters and Proxy traps never run on source, marker, owner or diagnostic fields',()=>{let calls=0;const proxy=new Proxy({},{get(){calls++;throw Error();},getOwnPropertyDescriptor(){calls++;throw Error();},getPrototypeOf(){calls++;throw Error();},ownKeys(){calls++;throw Error();}});
  for(const level of ['root','setup','summary','marker']){const e=failure();if(level==='root')assert.throws(()=>projectPublicObservation(proxy));else{if(level==='setup')e.setup=proxy;if(level==='summary')e.setup.summary=proxy;if(level==='marker')e.publicFailure=proxy;assert.throws(()=>projectPublicObservation(e));}}
  const e=failure();Object.defineProperty(e.setup.summary,'counts',{get(){calls++;return null;}});assert.throws(()=>projectPublicObservation(e));assert.equal(calls,0);
});
test('unrelated raw/Error/getter fields are not enumerated or exported',()=>{const e=failure();let touched=0;Object.defineProperty(e,'raw',{get(){touched++;throw Error();}});e.error=Error('PRIVATE_CANARY');
  const o=projectPublicObservation(e);assert.equal(touched,0);assert.equal(JSON.stringify(o).includes('PRIVATE_CANARY'),false);});
test('nominal only after canonical nominal rejection and absent failure marker',()=>{const e=failure();e.setup.summary.code='OK';e.setup.summary.result='INCOMPLETE_PRIVACY';delete e.publicFailure;
  const nominal=Object.freeze({finite:true});let cleaned=0;const o=projectPublicObservation(e,{projectNominal:()=>nominal,cleanNominal:p=>{cleaned++;return p;}});
  assert.equal(o.kind,'NOMINAL');assert.equal(o.expectedPartial,true);assert.equal(o.acceptedPartialObservation,false);assert.equal(cleaned,1);
  e.publicFailure={schema:1,status:'UNAVAILABLE'};assert.equal(projectPublicObservation(e).expectedPartial,false);
});
test('entire current safe stderr grammar classifies known failure but NEVER partial acceptance',()=>{const o=projectPublicObservation(failure()),t=text(o),d=decodePublicOriginal(t.stdout,t.stderr,o);
  assert.equal(d.status,'KNOWN_FAILURE');assert.equal(d.allTokensClassified,true);assert.equal(d.acceptedPartialObservation,false);assert.equal(d.stderrObserved,true);
  assert.equal(JSON.stringify(d).includes('code='),false);
});
test('extra/unknown text, wrong path/line/case/phase, missing terminal/newline are UNKNOWN',()=>{const o=projectPublicObservation(failure()),t=text(o);
  for(const [out,err]of [[t.stdout,t.stderr+'PRIVATE\n'],['PRIVATE\n'+t.stdout,t.stderr],[t.stdout.replace(run,'other'),t.stderr],
    [t.stdout,t.stderr.replace('line=0','line=1')],[t.stdout,t.stderr.replace('PF03:FAIL','PF03:PASS')],[t.stdout,t.stderr.replace('at privacy','at UNKNOWN')],
    ['',t.stderr],[t.stdout.slice(0,-1),t.stderr],[t.stdout,t.stderr.slice(0,-1)],[t.stdout+t.stdout,t.stderr],
    ['[INFO] BUILD SUCCESS\n[INFO] BUILD SUCCESS\n'+t.stdout,t.stderr]]){
    const d=decodePublicOriginal(out,err,o);assert.equal(d.status,'UNKNOWN');assert.equal(d.acceptedPartialObservation,false);
  }
});
test('closed diagnostic rejects open code/type/bean/cases and extra fields, not regex acceptance',()=>{const o=projectPublicObservation(failure());for(const [k,v]of [['code','CRM_SCHEMA_PRIVATE'],['type','PrivateException'],['bean','privateBean'],['cases','PF03:FAIL,OTHER:PASS'],['line',10001],['raw','PRIVATE']]){
  assert.throws(()=>cleanNativeDiagnostic({...o.nativeDiagnostic,[k]:v}));
}});
test('diagnostic failure preserves context but decoder remains UNKNOWN',()=>{const e=failure();e.summary.failureCode='CRM_SCHEMA_UNCLASSIFIED';const o=projectPublicObservation(e);
  assert.equal(o.kind,'FAILURE');assert.equal(o.nativeDiagnostic,null);assert.equal(decodePublicOriginal('','',o).status,'UNKNOWN');});
test('catalogue recognizes actual emitted incidents, never arbitrary QA125 prefix or stderr text',()=>{for(const c of ['QA125_STDERR_OBSERVED','QA125_ORIGINAL_EOF_FAILED','QA125_TERMINAL_LINE_MISSING'])assert.equal(classifyPublicIncident(c).recognized,true);
  for(const c of ['QA125_ANYTHING','QA125_STDERR_OBSERVED extra','INCIDENCIA: PRIVATE'])assert.equal(classifyPublicIncident(c).recognized,false);});
test('closed array/object clone rejects accessors, extras and Proxy without trap execution',()=>{let touched=0;const a=[1];Object.defineProperty(a,'0',{get(){touched++;return 1;}});assert.throws(()=>sameClosed(a,[1]));
  assert.throws(()=>sameClosed({a:1,extra:true},{a:1}));
  const o=projectPublicObservation(failure()),t=text(o),p=new Proxy(o,{get(){touched++;throw Error();},getPrototypeOf(){touched++;throw Error();}});
  assert.equal(decodePublicOriginal(t.stdout,t.stderr,p).status,'UNKNOWN');assert.equal(touched,0);});
