import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPublicFailureEvidence,classifyPublicIncident} from './qa-privacy-public-failure.mjs';
import {projectPublicObservation,decodePublicOriginal,cleanNativeDiagnostic,sameClosed} from './qa-privacy-public-observation.mjs';

const run='20261029123456789-12345678-1234-1234-1234-123456789abc';
const admission=()=>({tests:8,passed:true,scope:'NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP'});
const admissionLine='CRM-054 admission controls tests=8 result=PASS\n';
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
function nominal(){const e=failure();delete e.publicFailure;e.setup.summary.code='OK';e.setup.summary.result='INCOMPLETE_PRIVACY';
  e.result='INCOMPLETE_PRIVACY';e.publicSequenceObserved=true;e.reportFailures=[];
  Object.assign(e.summary,{failed:0,failureCode:'NONE',cases:{PF03:'PASS'}});return e;}
const observeNominal=e=>projectPublicObservation(e,{projectNominal:()=>({finite:true}),cleanNominal:p=>p});
test('source admission stdout with original exact metadata is classified before the PUBLIC terminal',()=>{
  const e=nominal();e.admission=admission();const o=observeNominal(e),t=text(o);
  const decoded=decodePublicOriginal('[INFO] BUILD SUCCESS\n'+admissionLine+t.stdout,'',o);
  assert.equal(decoded.status,'KNOWN_OUTPUT');assert.equal(decoded.allTokensClassified,true);assert.equal(decoded.acceptedPartialObservation,true);
  assert.equal(o.rootAcceptance,false);assert.equal(o.global052Acceptance,false);assert.equal(e.c3,'INCOMPLETE');assert.equal(e.passed,false);
});
test('admission metadata is an exact frozen own-data clone; absent legacy source gains no admission',()=>{
  const e=nominal(),legacy=observeNominal(e);assert.equal(Object.hasOwn(legacy.nativeDiagnostic,'admission'),false);
  e.admission=admission();const o=observeNominal(e);assert.deepEqual(o.nativeDiagnostic.admission,e.admission);assert.notEqual(o.nativeDiagnostic.admission,e.admission);
  assert.equal(Object.isFrozen(o.nativeDiagnostic.admission),true);assert.deepEqual(cleanNativeDiagnostic(o.nativeDiagnostic),o.nativeDiagnostic);
  const t=text(o);assert.equal(decodePublicOriginal(admissionLine+t.stdout,'',legacy).status,'UNKNOWN');
  assert.equal(decodePublicOriginal(text(legacy).stdout,'',legacy).status,'KNOWN_OUTPUT');
});
test('present invalid admission never disappears into a usable legacy diagnostic',()=>{
  for(const value of [null,undefined,{},8,{...admission(),tests:7},{...admission(),tests:9},{...admission(),tests:'8'},
    {...admission(),passed:false},{...admission(),passed:1},{...admission(),scope:'OTHER'},
    {...admission(),schema:1},{...admission(),cancelled:false},{...admission(),extra:'PRIVATE'}]){
    const e=nominal();e.admission=value;const o=observeNominal(e);assert.equal(o.kind,'NOMINAL');assert.equal(o.nativeDiagnostic,null);
    for(const stdout of [text(legacyObservation()).stdout,admissionLine+text(legacyObservation()).stdout])assert.equal(decodePublicOriginal(stdout,'',o).status,'UNKNOWN');
    assert.throws(()=>cleanNativeDiagnostic({...legacyObservation().nativeDiagnostic,admission:value}));
  }
});
function legacyObservation(){return observeNominal(nominal());}
test('admission accessors, symbols and Proxy traps are never invoked or laundered',()=>{let calls=0;
  const p=new Proxy(admission(),{get(){calls++;throw Error();},getPrototypeOf(){calls++;throw Error();},getOwnPropertyDescriptor(){calls++;throw Error();},ownKeys(){calls++;throw Error();}});
  for(const value of [p,Object.defineProperty(admission(),'tests',{get(){calls++;return 8;}}),{...admission(),[Symbol('extra')]:true}]){
    const e=nominal();e.admission=value;assert.equal(observeNominal(e).nativeDiagnostic,null);
    assert.throws(()=>cleanNativeDiagnostic({...legacyObservation().nativeDiagnostic,admission:value}));
  }
  const e=nominal();Object.defineProperty(e,'admission',{get(){calls++;return admission();}});assert.equal(observeNominal(e).nativeDiagnostic,null);
  const d={...legacyObservation().nativeDiagnostic};Object.defineProperty(d,'admission',{get(){calls++;return admission();}});assert.throws(()=>cleanNativeDiagnostic(d));assert.equal(calls,0);
});
test('absent own admission never reads an inherited getter or fabricates a banner requirement',()=>{let calls=0;const previous=Object.getOwnPropertyDescriptor(Object.prototype,'admission');
  try{Object.defineProperty(Object.prototype,'admission',{configurable:true,get(){calls++;throw Error();}});
    const o=legacyObservation();assert.equal(Object.hasOwn(o.nativeDiagnostic,'admission'),false);
    assert.equal(decodePublicOriginal(text(o).stdout,'',o).status,'KNOWN_OUTPUT');
    assert.equal(decodePublicOriginal(admissionLine+text(o).stdout,'',o).status,'UNKNOWN');assert.equal(calls,0);
  }finally{if(previous)Object.defineProperty(Object.prototype,'admission',previous);else delete Object.prototype.admission;}
});
test('admission stdout requires exactly one own matched banner after compiler banners and before terminal',()=>{
  const e=nominal();e.admission=admission();const o=observeNominal(e),s=text(o).stdout,b='[INFO] BUILD SUCCESS\n';
  for(const stdout of [s,admissionLine+admissionLine+s,admissionLine+b+s,s+admissionLine,
    admissionLine.replace('tests=8','tests=7')+s,admissionLine.replace('tests=8','tests=9')+s,
    admissionLine.replace('PASS','FAIL_OR_INCOMPLETE')+s,admissionLine.replace('tests=8','tests=08')+s,
    admissionLine.replace('CRM-054','CRM-052')+s,admissionLine.replace('\n',' extra\n')+s,
    admissionLine+s.slice(0,-1),admissionLine+s+s]){
    const d=decodePublicOriginal(stdout,'',o);assert.equal(d.status,'UNKNOWN');assert.equal(d.acceptedPartialObservation,false);
  }
  assert.equal(decodePublicOriginal((b+admissionLine+s).replaceAll('\n','\r\n'),'',o).status,'KNOWN_OUTPUT');
  assert.equal(decodePublicOriginal(b+admissionLine+s.replaceAll('/','\\'),'',o).status,'KNOWN_OUTPUT');
  assert.equal(decodePublicOriginal(admissionLine+s.replace(run,'20271029123456789-12345678-1234-1234-1234-123456789abc'),'',o).status,'UNKNOWN');
  assert.equal(decodePublicOriginal(admissionLine+s.replace('privacy-browser','Privacy-browser'),'',o).status,'UNKNOWN');
});
test('admission PASS is not business/global PASS and never hides known or unknown stderr',()=>{
  const e=failure();e.admission=admission();const o=projectPublicObservation(e),t=text(o),s=admissionLine+t.stdout;
  const d=decodePublicOriginal(s,t.stderr,o);assert.equal(d.status,'KNOWN_FAILURE');assert.equal(d.acceptedPartialObservation,false);
  assert.equal(decodePublicOriginal(s,t.stderr+'UNKNOWN\n',o).status,'UNKNOWN');assert.equal(decodePublicOriginal(s,'',o).status,'UNKNOWN');
  const n=nominal();n.admission=admission();n.reportFailures=[{phase:'privacy'}];const no=observeNominal(n),nt=text(no);
  const known='INCIDENCIA: business finalization failed at privacy; no raw diagnostic forwarded.\n';
  assert.equal(decodePublicOriginal(admissionLine+nt.stdout,known,no).status,'KNOWN_FAILURE');
  assert.equal(decodePublicOriginal(admissionLine+nt.stdout,known,no).acceptedPartialObservation,false);
  assert.equal(no.rootAcceptance,false);assert.equal(no.global052Acceptance,false);assert.equal(n.passed,false);assert.equal(n.controlPassed,false);assert.equal(n.privacy.verified,false);assert.equal(n.c3,'INCOMPLETE');
});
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
