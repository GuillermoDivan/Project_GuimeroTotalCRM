import test from 'node:test';
import { businessAdmissionModes } from './qa-business-admission.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { spawn,spawnSync } from 'node:child_process';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { businessApiEntries, validateBusinessManifest, parseBusinessManifest, requireBusinessApiRuntime } from './qa-business.mjs';
import { options, main, businessControlJavaMethods, preservePureJavaReports } from './qa.mjs';
import { root,OriginalOutputCapture } from './qa-runtime.mjs';
import { requireRunnerPhase } from './qa-process-ownership.mjs';
import * as businessRuntime from './qa-business-runtime.mjs';
import { businessNativeSelections, summaryShape, __createPrivacySetupParent, __privacyBuildInfrastructureEligible, __reconcilePrivacyBuildInfrastructure, __privacyBuildResult,
  runPrivacyBrowserPublicAuthMail, __privacyPublicNodeObserved, __privacyPublicSequenceCandidate, __privacyPublicSequenceEligible, __reconcilePrivacyPublicSequence, __privacyPublicResult,
  __finalizePrivacyPublicEvidence, runPrivacyBrowserAdminAuthMail, __privacyAdminNodeObserved, __privacyAdminSequenceCandidate,
  __privacyAdminSequenceEligible, __reconcilePrivacyAdminSequence, __privacyAdminResult, __privacyAdminRuntimeBootstrap,
  runPrivacyBrowserUserSession,observePrivacyBrowserUserSession,observePrivacyBrowserUserSessionFailure,__observePrivacyBrowserUserSessionFailure,observePrivacyBrowserUserSessionAttempt,__observePrivacyBrowserUserSessionAttempt,__runPrivacyBrowserUserSession,__privacySessionLaunchBinding,__privacySessionClosedBinding,__privacySessionJvmObservation,__privacySessionChildSource,__privacySessionSetupParent,__privacySessionNodeObserved,__privacySessionSequenceCandidate,__runPrivacySessionSourceContext } from './qa-business-runtime.mjs';
import { DirectResources } from './qa-process-effects.mjs';
import { cancellationState, admitCancellation, finalizeRun } from './qa-finalizer.mjs';
import { FrontendReservationOwner } from './qa-privacy-frontend-lifecycle.mjs';
import { retainPrivacyBrowserLifetime } from './qa-privacy-browser-child.mjs';
import { __startPrivacyBrowserSessionChild } from './qa-privacy-browser-session-child.mjs';
import { privateMessages } from './qa-business-browser-child.mjs';
import { privacySessionSource } from './qa-privacy-session-contract.mjs';
import { runPrivacyBrowserContact,observePrivacyBrowserContact,observePrivacyBrowserContactFailure,observePrivacyBrowserContactAttempt,__runPrivacyContactSourceContext,__observePrivacyBrowserContactAttempt,__privacyContactSequenceCandidate,__privacyContactChildSource } from './qa-business-runtime.mjs';
import { __startPrivacyBrowserContactChild } from './qa-privacy-browser-contact-child.mjs';
import { privacyContactSource } from './qa-privacy-browser-contact-contract.mjs';

const manifest = JSON.parse(await readFile(path.join(root, 'backend/src/test/resources/business-selectors.json'), 'utf8'));
test('exact closed method identities, not HTTP request count', () => {
  assert.deepEqual(validateBusinessManifest(manifest), businessApiEntries);
  assert.equal(businessApiEntries.length, 20);
  assert.throws(() => businessApiEntries[0].method = 'other');
});
test('missing extra duplicate reordered and mutated bindings rejected', () => {
  const original = manifest['business-api'];
  const variants = [[], new Array(3), [null, original[1], original[2]], original.slice(1), [...original, original[0]], [...original].reverse(), [original[0], original[0], original[2]]];
  for (const field of ['id', 'className', 'method']) variants.push(original.map((row, i) => i ? row : { ...row, [field]: 'changed' }));
  variants.push(original.map((row, i) => i ? row : { ...row, extra: true }));
  for (const rows of variants) assert.throws(() => validateBusinessManifest({ schema: 1, 'business-api': rows }), { code: 'BUSINESS_SELECTION_CHANGED' });
});
test('envelope and field types do not coerce arbitrary selections', () => {
  for (const value of [null, [], {}, { ...manifest, schema: '1' }, { ...manifest, extra: true }, { ...manifest, 'business-browser': [] }])
    assert.throws(() => validateBusinessManifest(value), { code: 'BUSINESS_MANIFEST_INVALID' });
  assert.throws(() => validateBusinessManifest({ ...manifest, 'business-api': 'BA01' }), { code: 'BUSINESS_SELECTION_CHANGED' });
});
test('text parser accepts escaped keys and punctuation inside strings without inventing duplicates', () => {
  const text = JSON.stringify(manifest);
  assert.deepEqual(parseBusinessManifest(text), businessApiEntries);
  assert.deepEqual(parseBusinessManifest(text.replace('"schema"', '"\\u0073chema"').replace('"id"', '"\\u0069d"')), businessApiEntries);
  // These are string contents, not object members. Parsing must reach the semantic contract rejection.
  for (const value of ['{"id":1,"id":1}', 'backslash\\ and quote" and comma, colon: brace}', '\\u0069d']) {
    const changed = structuredClone(manifest); changed['business-api'][0].method = value;
    assert.throws(() => parseBusinessManifest(JSON.stringify(changed)), { code: 'BUSINESS_SELECTION_CHANGED' });
  }
});
test('text parser rejects duplicate root keys with identical conflicting typed and escaped values', () => {
  const text = JSON.stringify(manifest);
  for (const key of ['schema', 'business-api']) {
    const value = JSON.stringify(manifest[key]), escaped = '\\u' + key.charCodeAt(0).toString(16).padStart(4, '0') + key.slice(1);
    for (const first of [value, 'null', 'false', '"different"', '{}', '[]']) {
      for (const [firstKey, repeated] of [[key, key], [key, escaped], [escaped, key], [escaped, escaped]]) {
        const changed = text.replace(JSON.stringify(key) + ':', '"' + firstKey + '":' + first + ',"' + repeated + '":');
        assert.throws(() => parseBusinessManifest(changed), { code: 'BUSINESS_DUPLICATE_KEY' });
      }
    }
  }
});
test('text parser rejects repeated id className and method in every entry including escaped equivalent names', () => {
  for (let ordinal = 0; ordinal < businessApiEntries.length; ordinal++) {
    const row = businessApiEntries[ordinal];
    for (const key of ['id', 'className', 'method']) {
      const value = JSON.stringify(row[key]), escaped = '\\u' + key.charCodeAt(0).toString(16).padStart(4, '0') + key.slice(1);
      for (const first of [value, 'null', 'false', '7', '"different"', '{}', '[]']) {
        for (const [firstKey, repeated] of [[key, key], [key, escaped], [escaped, key], [escaped, escaped]]) {
          const rows = businessApiEntries.map((entry, i) => i === ordinal
            ? JSON.stringify(entry).replace(JSON.stringify(key) + ':', '"' + firstKey + '":' + first + ',"' + repeated + '":') : JSON.stringify(entry));
          assert.throws(() => parseBusinessManifest('{"schema":1,"business-api":[' + rows.join(',') + ']}'), { code: 'BUSINESS_DUPLICATE_KEY' });
        }
      }
    }
  }
});
test('text parser checks unknown duplicate keys in all object scopes before semantic validation', () => {
  for (const fields of ['"unknown":1,"unknown":1', '"unknown":null,"\\u0075nknown":{}']) {
    assert.throws(() => parseBusinessManifest('{' + fields + ',"schema":1,"business-api":' + JSON.stringify(businessApiEntries) + '}'), { code: 'BUSINESS_DUPLICATE_KEY' });
    for (let ordinal = 0; ordinal < businessApiEntries.length; ordinal++) {
      const rows = businessApiEntries.map((row, i) => i === ordinal ? '{' + fields + ',' + JSON.stringify(row).slice(1) : JSON.stringify(row));
      assert.throws(() => parseBusinessManifest('{"schema":1,"business-api":[' + rows.join(',') + ']}'), { code: 'BUSINESS_DUPLICATE_KEY' });
    }
    assert.throws(() => parseBusinessManifest('{"unknown":{"nested":[{' + fields + '}]}}'), { code: 'BUSINESS_DUPLICATE_KEY' });
  }
});
test('text parser rejects malformed trailing and non-text inputs with a closed error', () => {
  for (const input of [null, {}, 1, '', '{', JSON.stringify(manifest) + '{}', '{"schema":1,}', '{"\\uZZZZ":1}'])
    assert.throws(() => parseBusinessManifest(input), { code: 'BUSINESS_MANIFEST_INVALID', message: 'BUSINESS_MANIFEST_INVALID' });
});
test('business command accepts only existing JDK location, never free runtime overrides', () => {
  assert.equal(options(['business-api', '--java-home', 'existing jdk']).javaHome, path.resolve('existing jdk'));
  for (const flag of ['--docker-api', '--docker-host-alias', '--docker-socket', '--profile', '--jdbc', '--smtp', '--ttl', '--selector', '--browserExecutable', '--skip', '--fallback', '--downloads', '-Dtest'])
    assert.throws(() => options(['business-api', flag, 'anything']));
  assert.equal(options(['business-browser']).command,'business-browser');
});
test('first business batch is closed, disjoint from remainder and identified separately', () => {
  assert.equal(options(['business-api-first', '--java-home', 'existing jdk']).command, 'business-api-first');
  for (const flag of ['--selector', '--skip', '--docker-api']) assert.throws(() => options(['business-api-first', flag, 'anything']));
  assert.equal(typeof businessRuntime.businessBatchPlan, 'function');
  const first = businessRuntime.businessBatchPlan('FIRST');
  const remainder = businessRuntime.businessBatchPlan('REMAINDER');
  const full = businessRuntime.businessBatchPlan('FULL');
  assert.equal(first.selection, 'FIRST');
  assert.equal(remainder.selection, 'REMAINDER');
  assert.equal(full.selection, 'FULL');
  assert.deepEqual(first.selectors, ['business-api', 'business-session-api', 'business-confirmation-api', 'business-contact-users-api']);
  const ids = plan => plan.selectors.flatMap(selector => businessNativeSelections[selector].ids);
  assert.deepEqual(ids(first), businessApiEntries.slice(0, 10).map(entry => entry.id));
  assert.deepEqual(new Set([...ids(first), ...ids(remainder)]), new Set(ids(full)));
  assert.equal(ids(first).length + ids(remainder).length, ids(full).length);
  assert.throws(() => businessRuntime.businessBatchPlan('ALL'));
});
test('unbound runtime rejects: no metadata flag is a capability', () => {
  assert.throws(() => requireBusinessApiRuntime(), { code: 'BUSINESS_RUNTIME_NOT_READY' });
  assert.throws(() => requireBusinessApiRuntime({ ready: true, admitted: true }), { code: 'BUSINESS_RUNTIME_NOT_READY' });
});
test('native admission inventory covers real binding, early rejections and disposed scope without aliases', () => {
  assert.deepEqual(businessAdmissionModes, ['bound', 'no-control', 'partial-control', 'early-stop', 'foreign-resource', 'foreign-operation', 'second-session', 'after-close']);
  assert.ok(Object.isFrozen(businessAdmissionModes));
});
test('pure XML gate rejects arbitrary inventories before reading or creating evidence', async () => {
  await assert.rejects(preservePureJavaReports('not-read', 'not-created', 0, 0, { OtherTest: ['method'] }), /Closed pure Java inventory only/);
});
test('unbound business command cannot reserve, spawn or silently pass as an unknown requested layer', async () => {
  // Observe the runner's namespace and reservation, not temporary reports from concurrent suites.
  const reports = path.join(root, 'reports', 'test-runs');
  const inventory = async () => {
    try { return (await readdir(reports)).sort(); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  const before = await inventory();
  const reservation = async () => {
    try { return await readFile(path.join(root, 'reports', 'qa-reservation.lock'), 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  const lock = await reservation();
  const savedJavaHome = process.env.JAVA_HOME;
  delete process.env.JAVA_HOME;
  try { for(const command of ['business-api','business-api-first','business-api-rest','business-browser'])await assert.rejects(main([command]), { code: 'BUSINESS_RUNTIME_NOT_READY' }); }
  finally { if (savedJavaHome !== undefined) process.env.JAVA_HOME = savedJavaHome; }
  assert.deepEqual(await inventory(), before);
  assert.equal(await reservation(), lock);
});
test('old holds and active backend phase stay unchanged', () => {
  for (const command of ['mysql-it', 'all', 'frontend', 'e2e-mock', 'e2e-h2', 'business-api', 'business-browser'])
    assert.throws(() => requireRunnerPhase(command), { code: 'FIXTURE_PHASE_HELD' });
  for (const command of ['backend', 'preflight', 'prepare', 'snapshot', 'privacy-backend']) assert.doesNotThrow(() => requireRunnerPhase(command));
});
test('Java literal bindings equal Node and JSON; technical selector is separate from business', async () => {
  const java = await readFile(path.join(root, 'backend/src/test/java/com/Guimero/GestionTotal/BusinessApiContract.java'), 'utf8');
  const rows = [...java.matchAll(/new Selection\("((?:BA|CA)\d+)", "([^"]+)", "([^"]+)"\)/g)]
    .map(([, id, className, method]) => ({ id, className, method }));
  assert.deepEqual(rows, businessApiEntries);
  assert.deepEqual(Object.keys(businessControlJavaMethods), ['BusinessApiContractTest']);
  assert.equal(businessControlJavaMethods.BusinessApiContractTest.length, 8);
  assert.equal(rows.some(row => row.className.endsWith('BusinessApiContractTest')), false);
});
test('native case inventories and deadlines are closed and cancellation is not business success', () => {
  assert.deepEqual(Object.keys(businessNativeSelections), ['fixture-controls', 'fixture-ready-control', 'fixture-stop-control', 'fixture-restart-stop-control', 'business-api', 'business-session-api', 'business-confirmation-api', 'business-contact-users-api', 'business-constraints-api', 'business-users-queries-api', 'business-uniqueness-api', 'business-concurrency-api','business-browser-fixture','business-browser-failure-control','business-browser-cancel-control','privacy-browser-ready-control','privacy-browser-auth-mail','privacy-browser-build-register-control','privacy-browser-public-auth-mail','privacy-browser-admin-auth-mail']);
  assert.deepEqual(businessNativeSelections['fixture-controls'].ids, ['BC01', 'BC02', 'BC03', 'BC05','BC07','BC08']);
  assert.deepEqual(businessNativeSelections['fixture-restart-stop-control'].ids, ['BC06']);
  assert.deepEqual(businessNativeSelections['business-api'].ids, ['BA01', 'BA02', 'BA03']);
  assert.deepEqual(Object.entries(businessNativeSelections).filter(([key]) => key.startsWith('business-')&&key.endsWith('api')).flatMap(([, value]) => value.ids), businessApiEntries.map(row => row.id));
  for (const [selector, selection] of Object.entries(businessNativeSelections)) {
    assert.ok(Object.isFrozen(selection) && Object.isFrozen(selection.ids));
    assert.ok(selection.deadlineMs >= 90000 && selection.deadlineMs <= 900000);
    assert.equal(selection.cancellation, ['fixture-stop-control', 'fixture-restart-stop-control'].includes(selector));
    const summary = { schema: 1, selector, tests: selection.ids.length, failed: 0, skipped: 0, complete: true,
      resourcesClosed: true, captureSafe: true, cancelled: selection.cancellation, stage: 'ASSERTION',
      expectedStatus: 0, observedStatus: 0, failureCode: 'NONE', failureLine: 0, failureCategory: 0, failureType: 'NONE', failureBean: 'NONE',
      cases: Object.fromEntries(selection.ids.map(id => [id, 'PASS'])), passed: !selection.cancellation,
      ...(selector==='privacy-browser-ready-control'?{scope:'PRIVACY_BACKEND_BROKER_READY_NOT_E2B',privacyReady:{manualHttp:2,fixtureHttp:0,nodeRequests:0,registered:6,graphObserved:true,originClosed:true,brokerClosed:true,backendClosed:true}}:{}),
      ...(selector==='privacy-browser-auth-mail'?{scope:'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL',stage:'FLOW_NOT_IMPLEMENTED',bootstrapStage:'ASSERTION',passed:false,controlPassed:true,expectedIncomplete:true,
        privacySetup:{functionalRegistrations:0,setupObserved:true,peerEof:true,brokerClosed:true,backendClosed:true}}:{}),
      ...(selector==='privacy-browser-build-register-control'?{scope:'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL',stage:'FLOW_NOT_IMPLEMENTED',bootstrapStage:'ASSERTION',passed:false,controlPassed:false,
         result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',javaInfrastructureObserved:true,privacyBuild:{inputs:3,tokenRegistrations:0,functionalRegistrations:0,phaseObserved:true,peerEof:true,brokerClosed:true,backendClosed:true}}:{}),
        ...(selector==='privacy-browser-public-auth-mail'?publicJavaSummary():{}),...(selector==='privacy-browser-admin-auth-mail'?adminJavaSummary():{}) };
    assert.equal(summaryShape(summary, selector), true);
    for (const ids of [[], [...selection.ids, 'FOREIGN'], selection.ids.slice(1), ['BA99'], [...selection.ids].reverse()]) {
      if (ids.join() === selection.ids.join()) continue;
      assert.equal(!!summaryShape({ ...summary, cases: Object.fromEntries(ids.map(id => [id, 'PASS'])) }, selector), false);
    }
    assert.equal(!!summaryShape({ ...summary, extra: true }, selector), false);
    assert.equal(!!summaryShape(summary, 'arbitrary'), false);
  }
});
test('privacy readiness is one PF00 infrastructure method, not a business/browser selector or metadata-only aggregate PASS', async () => {
  const selector='privacy-browser-ready-control';assert.deepEqual(businessNativeSelections[selector].ids,['PF00']);
  assert.equal(Object.keys(manifest).includes(selector),false);
  const launcher=await readFile(path.join(root,'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java'),'utf8');
  assert.ok(launcher.includes('new Selection("PF00",PrivacyBrowserFixtureIT.class.getName(),"backendReadinessAndBoundRegistrationBridge")'));
  const main=await readFile(path.join(root,'backend/src/test/java/com/Guimero/GestionTotal/BusinessFixtureMain.java'),'utf8');
  const branch=main.slice(main.indexOf('        if(privacyReady) {',main.indexOf('report.println("CRM_QA_BUSINESS_END')));
  assert.ok(branch.includes('privacyMayExit(resourcesClosed,privacyBootstrapSettled,privacyOutputSettled)')&&branch.indexOf('return;')<branch.indexOf('System.exit(passed'));
  const runtime=await readFile(path.join(root,'scripts/qa-business-runtime.mjs'),'utf8');
  assert.ok(runtime.includes('await owner.acquire(open, file)')&&runtime.includes('value.reservation?.removalVerified === true')
    &&runtime.includes('release: privacyReady ? () => release(evidence) : release')&&runtime.includes('dependencies.length !== 151'));
});

test('PF01 programmatic setup schema stays incomplete and rejects foreign fields statuses registrations or flow PASS',async()=>{
  const selector='privacy-browser-auth-mail',base={schema:1,selector,tests:1,failed:0,skipped:0,complete:true,resourcesClosed:true,captureSafe:true,cancelled:false,
    stage:'FLOW_NOT_IMPLEMENTED',bootstrapStage:'ASSERTION',expectedStatus:0,observedStatus:0,failureCode:'NONE',failureLine:0,failureCategory:0,failureType:'NONE',failureBean:'NONE',
    cases:{PF01:'PASS'},passed:false,scope:'INFRA_TRANSPORT_NOT_AUTH_MAIL_FULL',controlPassed:true,expectedIncomplete:true,
    privacySetup:{functionalRegistrations:0,setupObserved:true,peerEof:true,brokerClosed:true,backendClosed:true}};
  assert.ok(summaryShape(base,selector),'SETUP_SCHEMA_REJECTED');
  for(const delta of [{passed:true},{scope:'REAL_CHROMIUM_API_MYSQL_SMTP_NOT_MOCK_OR_H2'},{stage:'ASSERTION'},{bootstrapStage:'arbitrary'},{controlPassed:1},
    {nonce:'not-allowed'},{cases:{PF00:'PASS'}},{privacySetup:{...base.privacySetup,functionalRegistrations:1}},
    {privacySetup:{...base.privacySetup,peerEof:'true'}},{privacySetup:{...base.privacySetup,apiOrigin:'not-allowed'}}])
    assert.ok(!summaryShape({...base,...delta},selector),'SETUP_SCHEMA_ACCEPTED_FOREIGN_DATA');
  assert.ok(!summaryShape(base,'privacy-browser-ready-control'),'SETUP_REUSED_PF00_SCHEMA');
  for(const command of [selector,'privacy-browser-setup'])assert.throws(()=>options([command]));
  const launcher=await readFile(path.join(root,'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java'),'utf8');
  assert.ok(launcher.includes('new Selection("PF01",PrivacyBrowserFixtureIT.class.getName(),"nodeBootstrapOnlyEndsIncompleteWithoutBrowserTerminal")'),'SETUP_JAVA_LITERAL_CHANGED');
});

test('PF02 Java summary is a distinct literal selection with partial privacy and no CLI or metadata PASS',async()=>{
  const selector='privacy-browser-build-register-control',base={schema:1,selector,tests:1,failed:0,skipped:0,complete:true,resourcesClosed:true,captureSafe:true,cancelled:false,
    stage:'FLOW_NOT_IMPLEMENTED',bootstrapStage:'ASSERTION',expectedStatus:0,observedStatus:0,failureCode:'NONE',failureLine:0,failureCategory:0,failureType:'NONE',failureBean:'NONE',cases:{PF02:'PASS'},
    passed:false,scope:'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL',controlPassed:false,result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',javaInfrastructureObserved:true,
    privacyBuild:{inputs:3,tokenRegistrations:0,functionalRegistrations:0,phaseObserved:true,peerEof:true,brokerClosed:true,backendClosed:true}};
  assert.ok(summaryShape(base,selector),'BUILD_JAVA_SCHEMA_REJECTED');assert.deepEqual(businessNativeSelections[selector].ids,['PF02']);
  assert.equal(businessNativeSelections[selector].deadlineMs,600000);assert.throws(()=>options([selector]));
  for(const unchanged of ['privacy-browser-ready-control','privacy-browser-auth-mail'])assert.equal(businessNativeSelections[unchanged].deadlineMs,240000);
  for(const delta of [{passed:true},{controlPassed:true},{c3:'CLEAN'},{result:'PASS'},{sourceSafe:true},{javaInfrastructureObserved:1},
    {cases:{PF01:'PASS'}},{privacyBuild:{...base.privacyBuild,inputs:4}},{privacyBuild:{...base.privacyBuild,tokenRegistrations:1}}])
    assert.ok(!summaryShape({...base,...delta},selector),'BUILD_JAVA_SCHEMA_ACCEPTED_INVALID');
  assert.ok(!summaryShape(base,'privacy-browser-auth-mail'),'BUILD_SCHEMA_ALIASED_PF01');
  const java=await readFile(path.join(root,'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java'),'utf8');
  assert.ok(java.includes('new Selection("PF02",PrivacyBrowserFixtureIT.class.getName(),"ownedBuildAndInputRegistrationEndIncomplete")'),'BUILD_JAVA_METHOD_NOT_LITERAL');
});

// PF01 parent SUT seam: genuine DirectResources/finalizer/reservation owner and real Promise/event ordering.
// Root EventEmitters, Node capability, FileHandles, signals and clock are EXPLICIT FAKES; no spawn/JVM/FD/Docker/DB proof.
const parentDeferred = () => { let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject}; };
const parentTurn = () => new Promise(resolve=>setImmediate(resolve));
const parentKeepers = () => process.getActiveResourcesInfo().filter(value=>value==='Timeout').length;
async function privacyParentFixture(nodeObservation,selector='privacy-browser-auth-mail') {
  const counts={nodeStop:0,jvmStop:0,nodeDispose:0,jvmDispose:0,argsClose:0,launch:0,stdin:0,handoff:0,docker:0,release:0,remove:0};
  const ready=parentDeferred(),nodeTerminal=parentDeferred(),signals=new EventEmitter(),timers=new Map(),changes=[],incidents=[];
  let now=1000,monotonic=0,nodeClosed=false;const startArguments=[];
  const fd={stat:async()=>({dev:1n,ino:2n}),sync:async()=>{},
    write:async(bytes,offset,length)=>{if(bytes.subarray(offset,offset+length).toString().includes('STOP_RESOURCE'))counts.jvmStop++;return {bytesWritten:length};},
    close:async()=>{counts.jvmDispose++;}};
  const controller=new DirectResources({runId:'pf01-parent-fake',guard:async file=>file,paused:()=>false,openFile:async()=>fd});
  const capability=await controller.prepare(path.join(root,'reports','pf01-parent-fake.ctl'));
  const owner=new FrontendReservationOwner();
  await owner.acquire(async()=>({stat:async()=>({dev:3n,ino:4n}),close:async()=>{}}),'FAKE_RESERVATION_NO_FILE');
  const fakeNode={ready:ready.promise,done:nodeTerminal.promise,close:()=>{counts.nodeStop++;return nodeTerminal.promise;},
    dispose:async()=>{assert.ok(nodeClosed,'FAKE_NODE_DISPOSE_BEFORE_TERMINAL');counts.nodeDispose++;}};
  const state=cancellationState();
  const parent=__createPrivacySetupParent({controller,capability,state,nodeObservation,selector,startNode:(...args)=>{startArguments.push(args);
    assert.equal(signals.listenerCount('SIGINT'),1,'HANDLER_AFTER_NODE');assert.equal(signals.listenerCount('SIGTERM'),1,'HANDLER_AFTER_NODE');
    assert.equal(timers.size,1,'DEADLINE_AFTER_NODE');return fakeNode;
  },argumentFile:{close:async()=>{counts.argsClose++;}},changed:kind=>changes.push(kind),incident:phase=>incidents.push(phase)},
  {signals,now:()=>now,monotonicNow:()=>monotonic,setTimeout:(callback,ms)=>{assert.equal(ms,['privacy-browser-build-register-control','privacy-browser-public-auth-mail','privacy-browser-admin-auth-mail'].includes(selector)?600000:240000,'DEADLINE_CHANGED');timers.set(1,callback);return 1;},clearTimeout:id=>timers.delete(id)});
  const rootAdapter=Object.assign(new EventEmitter(),{pid:424242}); // NOT ChildProcess; PID/events are explicitly FAKE.
  const launch=()=>parent.launchJvm(()=>{counts.launch++;return rootAdapter;},()=>{});
  const manifest={passed:false,controlPassed:false,expectedIncomplete:false,result:'PASS'};
  const finalize=(overrides={})=>parent.finalize({manifest,state,originalExitCode:0,
    cleanup:async()=>{await parent.disposeRoots();return {verified:controller.summary().registeredResourcesClosed};},
    dockerCleanup:async()=>{counts.docker++;return {verified:true};},privacy:async()=>({verified:true}),
    release:async()=>{counts.release++;await owner.release(!parent.failed&&controller.summary().registeredResourcesClosed,async handle=>{counts.remove++;await handle.close();});},
    persist:async()=>{},incident:phase=>incidents.push(phase),...overrides});
  return {counts,parent,ready,signals,timers,changes,incidents,controller,capability,rootAdapter,state,owner,manifest,launch,finalize,startArguments,
    advance:(elapsed=240000)=>{now=1000+elapsed;monotonic=elapsed;},regressEpoch:()=>{now=1;},finishNode:(outcome={controlPassed:true})=>{nodeClosed=true;nodeTerminal.resolve(outcome);}};
}

test('PF01 parent seals retained Node preparation on cancel timeout overdue-ready or rejection, retaining lifetime/reservation until settlement',async()=>{
  for(const mode of ['cancel','timeout','overdue-ready','reject']) {
    const f=await privacyParentFixture(),keepers=parentKeepers();let settled=false;
    const work=retainPrivacyBrowserLifetime((async()=>{
      try {await f.parent.prepareNode();await f.launch();f.parent.admit(()=>{f.counts.handoff++;});}
      catch {await f.parent.rollback();}
      settled=true;
    })());
    assert.equal(parentKeepers(),keepers+1,'MISSING_NATIVE_LIFETIME_KEEPER');
    if(mode==='cancel')f.signals.emit('SIGTERM');
    if(mode==='cancel')f.signals.emit('SIGINT'); // Repeated cooperative cancellation must not restore default signal behavior.
    if(mode==='timeout'){f.advance();f.timers.get(1)();}
    if(mode==='reject')f.parent.reject();
    if(mode==='overdue-ready')f.advance();
    await parentTurn();
    if(mode!=='overdue-ready')assert.equal(f.counts.nodeStop,1,'OWN_NODE_NOT_STOPPED_DURING_PREPARATION');
    assert.equal(settled,false,'PREPARATION_UNCERTAINTY_LOST');
    f.ready.resolve({schema:1}); // A late ready is data, not renewed launch authority.
    await parentTurn();
    assert.equal(f.counts.nodeStop,1,'OWN_NODE_NOT_STOPPED');
    assert.equal(settled,false,'NODE_TERMINAL_WAS_FABRICATED');
    assert.equal(f.signals.listenerCount('SIGINT'),1,'HANDLER_REMOVED_WHILE_UNKNOWN');
    assert.equal(f.signals.listenerCount('SIGTERM'),1,'HANDLER_REMOVED_WHILE_UNKNOWN');
    assert.equal(f.timers.size,1,'DEADLINE_REMOVED_WHILE_UNKNOWN');
    assert.equal(parentKeepers(),keepers+1,'KEEPER_RELEASED_WHILE_UNKNOWN');
    assert.equal(f.owner.snapshot().removalVerified,false,'RESERVATION_RELEASED_WHILE_UNKNOWN');
    assert.equal(f.counts.release,0);assert.equal(f.counts.docker,0);assert.equal(f.counts.launch,0);assert.equal(f.counts.handoff,0);
    await assert.rejects(f.launch(),/PRIVACY_SETUP_ADMISSION_SEALED/);
    assert.throws(()=>f.parent.admit(()=>{f.counts.stdin++;}),/PRIVACY_SETUP_ADMISSION_SEALED/);
    assert.throws(()=>f.parent.admit(()=>{f.counts.handoff++;}),/PRIVACY_SETUP_ADMISSION_SEALED/);
    f.finishNode();await work;
    assert.equal(f.counts.nodeDispose,1);assert.equal(f.counts.jvmDispose,1,'PREPARED_JVM_FD_NOT_DISPOSED');assert.equal(f.counts.argsClose,1);
    assert.equal(f.counts.launch,0);assert.equal(f.counts.stdin,0);assert.equal(f.counts.handoff,0);assert.equal(f.parent.failed,true);
    assert.equal(f.signals.listenerCount('SIGINT'),0);assert.equal(f.signals.listenerCount('SIGTERM'),0);assert.equal(f.timers.size,0);
    assert.equal(parentKeepers(),keepers);await f.owner.close();
  }
});

test('PF01 parent async root error is not exit/close: STOP both, retain JVM FD and reserve, late terminals only permit failed cleanup',async()=>{
  for(const firstTerminal of ['exit','close']) {
    const f=await privacyParentFixture();f.ready.resolve({schema:1});await f.parent.prepareNode();
    const launched=await f.launch(),keepers=parentKeepers();
    f.rootAdapter.emit('spawn');assert.equal(f.controller.summary().resources[0].phase,'RUNNING','FAKE_ROOT_NOT_LAUNCHED');
    f.rootAdapter.emit('error',new Error('FAKE_ROOT_ASYNC_ERROR')); // After launch returned; genuine DirectResources.done rejects.
    await assert.rejects(launched.done,/Direct root startup failed/);
    let settled=false;
    const work=retainPrivacyBrowserLifetime(f.finalize().then(code=>{settled=true;return code;}));
    await parentTurn();
    assert.equal(f.counts.nodeStop,1);assert.equal(f.counts.jvmStop,1,'OWN_JVM_STOP_FD_NOT_WRITTEN');
    assert.equal(f.counts.argsClose,1,'SAFE_ARGFILE_CLOSURE_BLOCKED_BY_JVM');
    f.finishNode();await parentTurn();assert.equal(f.counts.nodeDispose,1,'SAFE_SIBLING_DISPOSAL_BLOCKED_BY_JVM');
    const stillUnknown=()=>{
      assert.equal(settled,false);assert.equal(f.counts.jvmDispose,0,'JVM_FD_DISPOSED_WITHOUT_BOTH_TERMINALS');
      assert.equal(f.counts.docker,0,'DOCKER_BEFORE_NATIVE_EXIT_CLOSE');assert.equal(f.counts.release,0,'RELEASE_BEFORE_NATIVE_EXIT_CLOSE');
      assert.equal(f.owner.snapshot().fdClosed,false);assert.equal(f.owner.snapshot().removalVerified,false);
      assert.equal(f.signals.listenerCount('SIGTERM'),1);assert.equal(f.timers.size,1);assert.equal(parentKeepers(),keepers+1);
    };
    stillUnknown();f.rootAdapter.emit(firstTerminal,0,null);await parentTurn();stillUnknown();
    f.rootAdapter.emit('error',new Error('FAKE_ROOT_SECOND_ERROR'));await parentTurn();stillUnknown();
    assert.throws(()=>f.parent.admit(()=>{f.counts.handoff++;}),/PRIVACY_SETUP_ADMISSION_SEALED/);
    Object.assign(f.manifest,{passed:true,controlPassed:true,expectedIncomplete:true}); // Optimistic metadata cannot erase a root error.
    f.rootAdapter.emit(firstTerminal==='exit'?'close':'exit',0,null);
    assert.notEqual(await work,0,'ASYNC_ERROR_BECAME_CONTROL_PASS');
    assert.equal(f.parent.failed,true);assert.equal(f.counts.jvmDispose,1);assert.equal(f.counts.docker,1);assert.equal(f.counts.release,1);
    assert.equal(f.counts.remove,0,'FAILED_ROOT_RESERVATION_REMOVED');assert.equal(f.owner.snapshot().retainedOrUncertain,true);
    assert.equal(f.manifest.passed,false);assert.equal(f.manifest.controlPassed,false);assert.equal(f.manifest.expectedIncomplete,false);
    assert.equal(f.manifest.result,'INCOMPLETO');assert.equal(f.counts.handoff,0);assert.equal(parentKeepers(),keepers);
    assert.equal(f.signals.listenerCount('SIGTERM'),0);assert.equal(f.timers.size,0);
  }
});

test('PF01 parent physical terminal barrier also permits normal owned cleanup without inventing a failure',async()=>{
  const f=await privacyParentFixture();f.ready.resolve({schema:1});await f.parent.prepareNode();await f.launch();
  assert.deepEqual(f.startArguments,[[]],'LEGACY_NODE_SIGNATURE_CHANGED');
  f.parent.admit(()=>{f.counts.stdin++;});f.parent.admit(()=>{f.counts.handoff++;});
  const binding=f.controller.binding(f.capability);
  for(const phase of ['BOUND','CLOSED'])assert.ok(f.controller.acknowledge(f.capability,
    `CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=${phase}`),'FAKE_CONTROL_FRAME_REJECTED');
  f.rootAdapter.emit('exit',0,null);f.rootAdapter.emit('close',0,null);f.finishNode();
  await f.parent.settleJvm();assert.equal(await f.finalize(),0);
  assert.equal(f.parent.failed,false);assert.equal(f.counts.jvmStop,0);assert.equal(f.counts.nodeStop,0);
  assert.equal(f.counts.nodeDispose,1);assert.equal(f.counts.jvmDispose,1);assert.equal(f.counts.argsClose,1);
  assert.equal(f.counts.docker,1);assert.equal(f.counts.remove,1);assert.equal(f.owner.snapshot().removalVerified,true);
  assert.equal(f.signals.listenerCount('SIGINT'),0);assert.equal(f.signals.listenerCount('SIGTERM'),0);assert.equal(f.timers.size,0);
  assert.equal(f.counts.stdin,1);assert.equal(f.counts.handoff,1);assert.equal(f.manifest.passed,false,'FIXTURE_IS_NOT_FUNCTIONAL_FLOW_PASS');
});

test('PF02 observation policy uses the SAME parent SUT without converting incomplete Node privacy to control PASS or an automatic STOP',async()=>{
  const f=await privacyParentFixture(outcome=>outcome?.infrastructureObserved===true,'privacy-browser-build-register-control');f.ready.resolve({schema:1});await f.parent.prepareNode();await f.launch();
  const binding=f.controller.binding(f.capability);
  for(const phase of ['BOUND','CLOSED'])assert.ok(f.controller.acknowledge(f.capability,
    `CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=${phase}`),'BUILD_FAKE_TERMINAL_ACK');
  f.finishNode({passed:false,controlPassed:false,infrastructureObserved:true});await parentTurn();
  assert.ok(!f.parent.failed&&f.counts.nodeStop===0&&f.counts.jvmStop===0,'BUILD_KNOWN_PARTIAL_PRIVACY_AUTO_STOPPED');
  f.rootAdapter.emit('exit',0,null);f.rootAdapter.emit('close',0,null);await f.parent.settleJvm();await f.finalize();
  assert.ok(!f.manifest.passed&&!f.manifest.controlPassed&&f.counts.jvmDispose===1&&f.counts.nodeDispose===1,'BUILD_PARTIAL_PRIVACY_BECAME_CONTROL_PASS');
});

test('PF02 fixed 600s parent deadline never renews on preparation handoff or progress; STOP retains both roots until terminals',async()=>{
  for(const mode of ['deadline','controller']){
  const f=await privacyParentFixture(outcome=>outcome?.infrastructureObserved===true,'privacy-browser-build-register-control');
  const deadline=f.parent.deadlineAt;assert.equal(deadline-f.parent.startedAt,600000);
  f.advance(240001);f.ready.resolve({schema:1});await f.parent.prepareNode();await f.launch();
  for(const elapsed of [300000,599999]){f.advance(elapsed);f.parent.admit(()=>{f.counts.handoff++;});assert.equal(f.parent.deadlineAt,deadline);assert.equal(f.timers.size,1);}
  if(mode==='deadline')f.advance(600000);else f.signals.emit('SIGTERM');
  assert.throws(()=>f.parent.admit(()=>{f.counts.stdin++;}),/PRIVACY_SETUP_ADMISSION_SEALED/);await parentTurn();
  assert.equal(f.state.cancelled,true);assert.equal(f.changes.includes('timedOut'),mode==='deadline');assert.equal(f.counts.stdin,0);
  assert.equal(f.counts.nodeStop,1);assert.equal(f.counts.jvmStop,1);assert.equal(f.counts.jvmDispose,0);assert.equal(f.counts.release,0);
  const work=f.finalize();f.finishNode({infrastructureObserved:true});f.rootAdapter.emit('exit',130,null);await parentTurn();assert.equal(f.counts.jvmDispose,0);
  f.rootAdapter.emit('close',130,null);assert.equal(await work,130);assert.equal(f.parent.failed,true);assert.equal(f.manifest.controlPassed,false);await f.owner.close();
  }
});

test('PF02 source-bound parent and fixed entry share budgets without new wire/CLI budget authority; Java long idle is only after flushed INPUTS ACKs',async()=>{
  const {privacySetupBudgets}=await import('./qa-business-browser-child.mjs');assert.deepEqual(privacySetupBudgets,{setup:240000,build:600000});assert.ok(Object.isFrozen(privacySetupBudgets));
  const runtime=await readFile(path.join(root,'scripts/qa-business-runtime.mjs'),'utf8'),entry=await readFile(path.join(root,'scripts/qa-privacy-browser-e2b-worker.mjs'),'utf8');
  assert.ok(runtime.includes('__createPrivacySetupParent({controller,capability,argumentFile,state,selector,'));
  assert.ok(entry.includes('buildInputs?privacySetupBudgets.build:privacySetupBudgets.setup'));
  assert.ok(entry.includes("process.argv.length!==2"));assert.ok(entry.includes("cfg.wire.next(180000)"));assert.ok(entry.includes('channel.wire().next(5000)'));
  const java=await readFile(path.join(root,'backend/src/test/java/com/Guimero/GestionTotal/PrivacyBrowserFixtureIT.java'),'utf8');
  assert.ok(java.includes('check(!buildInputs||BusinessFixtureMain.privacyBrowserBuild()&&buildPrepared)'));
  assert.ok(java.includes('new BuildInputExchange(binding,f.owner.registry,f.apiOrigin(),System::nanoTime,f::active)'));
  assert.ok(java.includes('var node=exchange.readNext(input,accepted);f.active();var ack=exchange.dispatch(node);f.active();BusinessBrowserProtocol.write(output,ack);if(step<3)exchange.inputAcknowledged();'));
  assert.ok(java.includes('exchange.authenticate(BusinessBrowserProtocol.read(input,null))'));
  assert.ok(java.includes('listener.setSoTimeout(5000)'));assert.ok(java.includes('accepted.close()'));
});

test('AR78-F1 post-finalizer PF02 projection revokes write or post-write stat failures without retry, while expected privacy exit1 is not infrastructure failure',async()=>{
  // Real finalizer + shared production predicates. Persistence/resource operations below are explicit memory adapters, NOT FS/native proof.
  for(const mode of ['normal','write-error','stat-error']){
    const state=cancellationState(),setupParent={failed:false},observations={candidate:true,state,setupParent};
    const value={passed:false,controlPassed:false,result:'INCOMPLETE_PRIVACY',infrastructureVerified:false,infrastructureSourcesVerified:true,
      stable:true,cancelled:false,nativeFailure:false,timedOut:false};
    const calls={persist:0,write:0,stat:0};let provisional;
    const write=async()=>{calls.write++;if(mode==='write-error')throw Object.assign(new Error('SYNTHETIC_REPORT_WRITE'),{code:'EIO'});provisional=value.infrastructureVerified;};
    const stat=async()=>{calls.stat++;if(mode==='stat-error')throw Object.assign(new Error('SYNTHETIC_REPORT_STAT'),{code:'ENOENT'});};
    const code=await finalizeRun({manifest:value,state,originalExitCode:1,
      cleanup:async()=>({verified:true}),dockerCleanup:async()=>({verified:true}),
      privacy:async()=>({verified:false,state:'INCOMPLETE',scope:'NODE_C3'}),
      release:async()=>{value.reservation={removalVerified:true,fdClosed:true};},
      persist:async()=>{calls.persist++;value.infrastructureVerified=__privacyBuildInfrastructureEligible(value,observations);await write();await stat();},
      dispose:()=>{},incident:()=>{}});
    const announced=__reconcilePrivacyBuildInfrastructure(value,observations,code); // Same post-await cut used BEFORE the production console/return.
    assert.equal(code,1);assert.equal(value.exitCode,1);assert.equal(calls.persist,1);assert.equal(calls.write,1);
    assert.equal(calls.stat,mode==='write-error'?0:1);assert.equal(value.passed,false);assert.equal(value.controlPassed,false);assert.equal(value.privacy.verified,false);
    assert.equal(value.infrastructureVerified,mode==='normal');assert.equal(announced,mode==='normal');
    if(mode==='normal'){
      assert.equal(value.reportFailures.length,0);assert.equal(value.result,'INCOMPLETE_PRIVACY');
      setupParent.failed=true;assert.equal(__reconcilePrivacyBuildInfrastructure(value,observations,code),false);
      setupParent.failed=false;assert.equal(__reconcilePrivacyBuildInfrastructure(value,observations,code),false,'INFRA_REVOCATION_WAS_NOT_MONOTONIC');
    }else{
      assert.deepEqual(value.reportFailures,[{phase:'report-write',code:mode==='write-error'?'EIO':'ENOENT'}]);
      assert.equal(value.result,'INCOMPLETO');
      if(mode==='stat-error')assert.equal(provisional,true,'FIXTURE_DID_NOT_REACH_PROVISIONAL_WRITE');
      // No rewrite of a failed/uncorroborated file to repair its provisional observation.
      assert.equal(calls.write,1);assert.equal(__reconcilePrivacyBuildInfrastructure(value,observations,code),false);
    }
  }
});

test('QA90-F2 PF02 persisted and final states agree for nominal cancellation and pre-persist failure; failed writes remain uncorroborated without retry',async()=>{
  for(const mode of ['nominal','deadline','source-error','failed-owner','write-error','stat-error']){
    const state=cancellationState(),setupParent={failed:mode==='failed-owner'},observations={candidate:true,state,setupParent};
    const value={passed:false,controlPassed:false,result:'INCOMPLETE_PRIVACY',infrastructureVerified:false,infrastructureSourcesVerified:true,
      stable:true,cancelled:false,timedOut:mode==='deadline',nativeFailure:false,unknownOutput:false};
    if(mode==='deadline')admitCancellation(state);
    let writes=0,stats=0,serialized;
    const code=await finalizeRun({manifest:value,state,originalExitCode:1,cleanup:async()=>({verified:true}),dockerCleanup:async()=>({verified:true}),
      privacy:async()=>{if(mode==='source-error')throw Object.assign(new Error('SYNTHETIC_SOURCE_FAILURE'),{code:'EIO'});return {verified:false,state:'INCOMPLETE'};},
      release:async()=>{value.reservation={removalVerified:true,fdClosed:true};},
      persist:async()=>{value.cancelled=state.cancelled;value.infrastructureVerified=__privacyBuildInfrastructureEligible(value,observations);value.result=__privacyBuildResult(value,observations);
        writes++;if(mode==='write-error')throw Object.assign(new Error('SYNTHETIC_WRITE_FAILURE'),{code:'EIO'});
        serialized=value.result;stats++;if(mode==='stat-error')throw Object.assign(new Error('SYNTHETIC_STAT_FAILURE'),{code:'ENOENT'});},dispose:()=>{},incident:()=>{}});
    __reconcilePrivacyBuildInfrastructure(value,observations,code);value.result=__privacyBuildResult(value,observations);
    const expected=mode==='nominal'?'INCOMPLETE_PRIVACY':mode==='deadline'?'CANCELLED':'INCOMPLETO';
    assert.equal(value.result,expected);assert.equal(writes,1);assert.equal(stats,mode==='write-error'?0:1);
    assert.equal(value.passed,false);assert.equal(value.controlPassed,false);assert.equal(value.privacy.verified,false);assert.equal(value.infrastructureVerified,mode==='nominal');
    assert.equal(code,mode==='deadline'?130:1);
    if(!['write-error','stat-error'].includes(mode))assert.equal(serialized,value.result,'CORROBORATED_REPORT_STATE_DIFFERS_FROM_RETURN');
    else assert.ok(value.reportFailures.some(failure=>failure.phase==='report-write'),'FAILED_FILE_TREATED_AS_CORROBORATED');
    if(mode==='source-error')assert.ok(value.reportFailures.some(failure=>failure.phase==='privacy'&&failure.code==='EIO'),'REAL_SOURCE_FAILURE_ABSORBED_AS_C3');
  }
});

// PF03 root/Node/Java summaries below are EXPLICIT FAKES. No adapter import, native actor, source verification or browser proof.
function publicJavaSummary() {
  const state={schema:1,scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',
    passed:false,controlPassed:false,publicSequenceObserved:true};
  return {...state,selector:'privacy-browser-public-auth-mail',tests:1,failed:0,skipped:0,complete:true,resourcesClosed:true,captureSafe:true,cancelled:false,
    expectedStatus:0,observedStatus:0,failureCode:'NONE',failureLine:0,failureCategory:0,failureType:'NONE',failureBean:'NONE',cases:{PF03:'PASS'},
    privacyPublic:{...state,peerEof:true,brokerClosed:true,backendClosed:true,helperHttp:0}};
}
function publicNodeOutcome() {
  return {passed:false,controlPassed:false,privacyVerified:false,transportVerified:true,publicSequenceObserved:true,exit:{code:0,signal:null},summary:{
    schema:1,scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'PUBLIC_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',
    passed:false,controlPassed:false,privacyVerified:false,sequenceObserved:true,publicSequenceObserved:true,indexProbeObserved:true,
    appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,
    channelEof:true,channelFinished:true,originalsVerified:true,fdClosed:true,standbyProbes:1,
    counts:{browser:6,options:2,responses:7,assertions:4,auxiliary:null},helperJavaHttp:null}};
}
// PF04 model exactly follows stable BusinessFixtureMain/PrivacyAdminBrowserFixtureIT literals.
// These summaries are FAKE metadata, not Java execution or socket/controller ownership proof.
function adminJavaSummary(){
  const shared={schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',passed:false,controlPassed:false,adminSequenceObserved:true};
  return {...shared,selector:'privacy-browser-admin-auth-mail',tests:1,failed:0,skipped:0,complete:true,resourcesClosed:true,captureSafe:true,cancelled:false,
    expectedStatus:0,observedStatus:0,failureCode:'NONE',failureLine:0,failureCategory:0,failureType:'NONE',failureBean:'NONE',cases:{PF04:'PASS'},
    privacyAdmin:{...shared,peerEof:true,brokerClosed:true,backendClosed:true,registrySixKindsObserved:true,helperHttp:0}};
}
function adminNodeOutcome(){return {passed:false,controlPassed:false,privacyVerified:false,transportVerified:true,adminSequenceObserved:true,exit:{code:0,signal:null},summary:{
  schema:1,scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
  sequenceObserved:true,adminSequenceObserved:true,captureComplete:true,originalsVerified:true,fdClosed:true,standbyProbes:1,indexProbeObserved:true,
  appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true,
  counts:{browser:11,options:2,responses:13,functional:9,assertions:7,auxiliary:null},helperJavaHttp:null}};}
const adminScopePrivacy=()=>({verified:false,state:'INCOMPLETE',scope:'OWNED_ADMIN_AUTH_MAIL_PARTIAL',reason:'ADMIN_SCOPE_NOT_GLOBAL_PRIVACY',sourceComplete:true,kindsComplete:true,captureComplete:true});
const adminCandidate=()=>({summary:adminJavaSummary(),setupOutcome:adminNodeOutcome(),exit:{code:0,signal:null},brokerReady:true,stdinFinished:true,stdinClosed:true});
test('PF04 fixed programmatic API and exact stable Java profile do not expand CLI or cross PF00 to PF03',async()=>{
  const base=adminJavaSummary(),selector=base.selector;assert.equal(typeof runPrivacyBrowserAdminAuthMail,'function');assert.deepEqual(businessNativeSelections[selector],{ids:['PF04'],deadlineMs:600000,cancellation:false});assert.throws(()=>options([selector]));assert.ok(summaryShape(base,selector));
  for(const legacy of ['privacy-browser-ready-control','privacy-browser-auth-mail','privacy-browser-build-register-control','privacy-browser-public-auth-mail'])assert.equal(summaryShape(base,legacy),false);
  const [main,fixture,launcher,source]=await Promise.all(['backend/src/test/java/com/Guimero/GestionTotal/BusinessFixtureMain.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyAdminBrowserFixtureIT.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java','scripts/qa-business-runtime.mjs'].map(file=>readFile(path.join(root,file),'utf8')));
  assert.ok(main.includes('privacy-browser-admin-auth-mail')&&main.includes('PrivacyAdminBrowserFixtureIT.adminSummaryJson(javaInfrastructureObserved)'));
  assert.ok(fixture.includes('registrySixKindsObserved')&&fixture.includes('for(int i=0;i<18;i++)')&&fixture.includes('exchange.authenticateAndWrite(auth,output)'));
  assert.ok(launcher.includes('new Selection("PF04",PrivacyAdminBrowserFixtureIT.class.getName(),"adminAuthMailEndsPartialAfterOwnedCleanup")'));
  assert.ok(source.includes("retainPrivacyBrowserLifetime(runPrivacyBrowserSelection(javaHome,'privacy-browser-admin-auth-mail',dockerOptions))")
    &&source.includes("const startAdmin=privacyAdmin?(await import('./qa-privacy-browser-admin-child.mjs')).startPrivacyBrowserAdminChild:null"));
  assert.ok(source.includes('privacyAdmin?startAdmin:privacyPublic?startPublic')&&source.includes('privacyAdmin?__privacyAdminNodeObserved(outcome)')
    &&source.includes('if(privacyAdmin)setupBootstrap=__privacyAdminRuntimeBootstrap(')&&source.includes('privacyAdmin ? __privacyAdminSequenceCandidate('));
  assert.ok(source.includes('const complete=privacyPublic?options=>__finalizePrivacyPublicEvidence(options,finalize):finalize;'),'ADMIN_MUST_NOT_USE_PUBLIC_FAILURE_ADAPTER');
  const postFence=source.indexOf('if(privacyAdmin){try{setupParent.gate();'),postReconcile=source.indexOf('__reconcilePrivacyAdminSequence(evidence,',postFence);
  assert.ok(postFence>0&&postReconcile>postFence&&source.includes("reason:'ADMIN_SCOPE_NOT_GLOBAL_PRIVACY',sourceComplete:true,kindsComplete:true,captureComplete:true"));
});
test('PF04 summary rejects missing extra mixed source stale full6 and unsafe descriptor fields without coercion',()=>{
  for(const delta of [{selector:'privacy-browser-public-auth-mail'},{scope:'OWNED_PUBLIC_AUTH_MAIL_PARTIAL'},{stage:'PUBLIC_AUTH_MAIL'},{adminSequenceObserved:1},{cases:{PF03:'PASS'}},{passed:true},{controlPassed:true},{privacyAdmin:{...adminJavaSummary().privacyAdmin,registrySixKindsObserved:1}},
    {privacyAdmin:{...adminJavaSummary().privacyAdmin,frameCount:18}},{privacyAdmin:{...adminJavaSummary().privacyAdmin,helperHttp:'0'}},{extra:true},{failureCode:{toString(){throw new Error('PRIVATE_RAW');}}}])assert.equal(summaryShape({...adminJavaSummary(),...delta},'privacy-browser-admin-auth-mail'),false);
  for(const key of Object.keys(adminJavaSummary())){const value=adminJavaSummary();delete value[key];assert.equal(summaryShape(value,'privacy-browser-admin-auth-mail'),false);}
  let touched=0;const trap=()=>{touched++;throw new Error('PRIVATE_RAW');};const proxy=new Proxy({},{get:trap,ownKeys:trap,getPrototypeOf:trap});
  for(const value of [proxy,Object.defineProperty(adminJavaSummary(),'privacyAdmin',{get:trap}),{...adminJavaSummary(),privacyAdmin:proxy},Object.create(adminJavaSummary())])assert.equal(summaryShape(value,'privacy-browser-admin-auth-mail'),false);
  assert.equal(touched,0);
});
test('PF04 candidate requires original Node full6 END Java PF04 and every distinct closure and no helper HTTP',()=>{
  assert.equal(__privacyAdminSequenceCandidate(adminCandidate()),true);assert.equal(__privacyAdminNodeObserved(adminNodeOutcome()),true);
  for(const key of ['brokerReady','stdinFinished','stdinClosed']){const o=adminCandidate();o[key]=false;assert.equal(__privacyAdminSequenceCandidate(o),false);}
  for(const delta of [{tests:0},{failed:1},{skipped:1},{cancelled:true},{complete:false},{captureSafe:false},{resourcesClosed:false},{failureCode:'BUSINESS_ASSERTION_FAILED'},{cases:{PF04:'FAIL'}}]){
    const o=adminCandidate();Object.assign(o.summary,delta);assert.equal(__privacyAdminSequenceCandidate(o),false);}
  for(const key of ['peerEof','brokerClosed','backendClosed','registrySixKindsObserved']){const o=adminCandidate();o.summary.privacyAdmin[key]=false;assert.equal(__privacyAdminSequenceCandidate(o),false);}
  const helper=adminCandidate();helper.summary.privacyAdmin.helperHttp=1;assert.equal(__privacyAdminSequenceCandidate(helper),false);
  for(const key of ['captureComplete','originalsVerified','fdClosed','browserJoined','channelEof','adminSequenceObserved']){const o=adminCandidate();o.setupOutcome.summary[key]=false;assert.equal(__privacyAdminSequenceCandidate(o),false);}
  for(const delta of [{transportVerified:1},{transportVerified:false},{adminSequenceObserved:false},{summary:publicNodeOutcome().summary},{passed:true},{exit:{code:1,signal:null}}]){
    const o=adminCandidate();Object.assign(o.setupOutcome,delta);assert.equal(__privacyAdminNodeObserved(o.setupOutcome),false);assert.equal(__privacyAdminSequenceCandidate(o),false);}
  for(const counts of [null,{browser:8,options:100,responses:100,functional:9,assertions:7,auxiliary:null},{browser:9,options:0,responses:9,functional:9,assertions:6,auxiliary:null}]){
    const o=adminCandidate();o.setupOutcome.summary.counts=counts;assert.equal(__privacyAdminSequenceCandidate(o),false);}
  const extras=adminCandidate();extras.setupOutcome.summary.counts={browser:15,options:3,responses:18,functional:9,assertions:7,auxiliary:null};assert.equal(__privacyAdminSequenceCandidate(extras),true);
});
test('PF04 runtime bootstrap uses genuine controller Node BOUND and JVM PREPARED records not claimed resource IDs',async()=>{
  const run='20261030010000000-11111111-1111-4111-8111-111111111111',operation='22222222-2222-4222-8222-222222222222';let serial=0;
  const controller=new DirectResources({runId:run,paused:()=>false,guard:async()=>{},openFile:async()=>{const ino=BigInt(++serial),fd={text:'',stat:async()=>({dev:1n,ino,size:BigInt(Buffer.byteLength(fd.text))}),
    write:async(bytes,offset,length,position)=>{fd.text=fd.text.slice(0,position)+bytes.subarray(offset,offset+length).toString();return {bytesWritten:length};},sync:async()=>{},close:async()=>{}};return fd;}});
  const jvm=await controller.prepare(path.join(root,'reports','pf04-jvm-fake.ctl')),node=await controller.prepare(path.join(root,'reports','pf04-node-fake.ctl')),child=Object.assign(new EventEmitter(),{pid:424243});
  const launched=await controller.launch(node,()=>child),binding=controller.binding(node),jvmBinding=controller.binding(jvm);
  assert.ok(controller.acknowledge(node,`CRM_QA_CONTROL run=${run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424243 phase=BOUND`));
  const frame={schema:1,run,operation,nodeResource:binding.CRM_QA_CONTROL_RESOURCE,jvmResource:jvmBinding.CRM_QA_CONTROL_RESOURCE,caseId:'AUTH_MAIL',stage:'ADMIN_AUTH_MAIL',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:14567',deadlineEpoch:1600000};
  const expected={controller,jvmCapability:jvm,run,operation,deadlineEpoch:1600000};assert.equal(__privacyAdminRuntimeBootstrap(frame,expected).nonce.length,43);
  for(const delta of [{nodeResource:frame.jvmResource},{nodeResource:'33333333-3333-4333-8333-333333333333'},{deadlineEpoch:1600001},{stage:'PUBLIC_AUTH_MAIL'}])assert.throws(()=>__privacyAdminRuntimeBootstrap({...frame,...delta},expected));
  assert.throws(()=>__privacyAdminRuntimeBootstrap(frame,{...expected,jvmCapability:{}}));
  controller.acknowledge(node,`CRM_QA_CONTROL run=${run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424243 phase=CLOSED`);child.emit('exit',0,null);child.emit('close',0,null);await launched.done;await controller.dispose(node);await controller.dispose(jvm);
});
test('PF04 parent source family keeps original monotonic 600s before Node and seals late preparation through epoch regression',async()=>{
  const f=await privacyParentFixture(__privacyAdminNodeObserved,'privacy-browser-admin-auth-mail'),deadline=f.parent.deadlineAt;const work=f.parent.prepareNode();assert.deepEqual(f.startArguments,[[deadline]]);
  f.advance(600000);f.regressEpoch();assert.throws(()=>f.parent.admit(()=>{}),/ADMISSION_SEALED/);f.ready.resolve({});await assert.rejects(work);f.finishNode(adminNodeOutcome());await f.parent.rollback();assert.equal(f.parent.failed,true);assert.equal(f.counts.jvmDispose,1);assert.equal(f.counts.nodeDispose,1);await f.owner.close();
});
test('PF04 genuine parent and finalizer wait both roots and source scope stays partial after cleanup release and persistence',async()=>{
  const f=await privacyParentFixture(__privacyAdminNodeObserved,'privacy-browser-admin-auth-mail');f.ready.resolve({});await f.parent.prepareNode();await f.launch();
  const binding=f.controller.binding(f.capability);for(const phase of ['BOUND','CLOSED'])assert.ok(f.controller.acknowledge(f.capability,`CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=${phase}`));
  f.finishNode(adminNodeOutcome());await parentTurn();Object.assign(f.manifest,{adminSequenceObserved:false,adminSourcesVerified:false,stable:true,cancelled:false,nativeFailure:false,timedOut:false,unknownOutput:false});
  const observations={candidate:true,state:f.state,setupParent:f.parent};let writes=0;
  const finishing=f.finalize({originalExitCode:1,privacy:async()=>{f.manifest.adminSourcesVerified=true;return adminScopePrivacy();},persist:async value=>{writes++;value.direct=f.controller.summary();value.reservation=f.owner.snapshot();
    value.adminSequenceObserved=__privacyAdminSequenceEligible(value,observations);value.result=__privacyAdminResult(value,observations);}});
  await parentTurn();assert.equal(f.counts.docker,0);assert.equal(f.counts.remove,0);f.rootAdapter.emit('exit',0,null);await parentTurn();assert.equal(f.counts.jvmDispose,0);
  f.rootAdapter.emit('close',0,null);const code=await finishing;__reconcilePrivacyAdminSequence(f.manifest,observations,code);f.manifest.result=__privacyAdminResult(f.manifest,observations);
  assert.equal(code,1);assert.equal(writes,1);assert.equal(f.manifest.adminSequenceObserved,true);assert.equal(f.manifest.result,'INCOMPLETE_PRIVACY');assert.equal(f.manifest.passed,false);assert.equal(f.manifest.controlPassed,false);assert.equal(f.manifest.privacy.verified,false);await f.owner.close();
});
test('PF04 finalizer cancellation write poststat source and owner failures never recover from optimistic metadata',async()=>{
  for(const mode of ['nominal','deadline','source','owner','write','stat','unstable','docker','reservation']){
    const state=cancellationState(),parent={failed:mode==='owner'},observations={candidate:true,state,setupParent:parent};if(mode==='deadline')admitCancellation(state);
    const value={passed:false,controlPassed:false,adminSequenceObserved:false,adminSourcesVerified:false,c3:'INCOMPLETE',stable:mode!=='unstable',cancelled:false,nativeFailure:false,timedOut:mode==='deadline',unknownOutput:false,direct:{registeredResourcesClosed:true}};
    let writes=0,stats=0;const code=await finalizeRun({manifest:value,state,originalExitCode:1,cleanup:async()=>({verified:true}),dockerCleanup:async()=>({verified:mode!=='docker'}),
      privacy:async()=>{if(mode==='source')throw Object.assign(new Error('PRIVATE_SOURCE'),{code:'EIO'});value.adminSourcesVerified=true;return adminScopePrivacy();},
      release:async()=>{value.reservation={removalVerified:mode!=='reservation',fdClosed:true};},persist:async v=>{v.cancelled=state.cancelled;v.adminSequenceObserved=__privacyAdminSequenceEligible(v,observations);v.result=__privacyAdminResult(v,observations);writes++;
        if(mode==='write')throw Object.assign(new Error('PRIVATE_WRITE'),{code:'EIO'});stats++;if(mode==='stat')throw Object.assign(new Error('PRIVATE_STAT'),{code:'ENOENT'});},dispose:()=>{},incident:()=>{}});
    __reconcilePrivacyAdminSequence(value,observations,code);value.result=__privacyAdminResult(value,observations);assert.equal(value.adminSequenceObserved,mode==='nominal');assert.equal(value.result,mode==='nominal'?'INCOMPLETE_PRIVACY':mode==='deadline'?'CANCELLED':'INCOMPLETO');
    assert.equal(code,mode==='deadline'?130:1);assert.equal(writes,1);assert.equal(stats,mode==='write'?0:1);assert.equal(value.passed,false);assert.equal(value.controlPassed,false);assert.equal(value.privacy.verified,false);
  }
});
test('PF04 revocation needs every source cleanup reservation finalizer field and never promotes historical false',()=>{
  const make=()=>({value:{adminSequenceObserved:true,adminSourcesVerified:true,stable:true,cancelled:false,nativeFailure:false,timedOut:false,unknownOutput:false,cleanup:{verified:true},direct:{registeredResourcesClosed:true},dockerCleanup:{verified:true},reservation:{removalVerified:true,fdClosed:true},reportFailures:[],exitCode:1,privacy:adminScopePrivacy()},observations:{candidate:true,state:cancellationState(),setupParent:{failed:false}}});
  for(const key of ['adminSourcesVerified','stable','cleanup.verified','direct.registeredResourcesClosed','dockerCleanup.verified','reservation.removalVerified','reservation.fdClosed','privacy.sourceComplete','privacy.kindsComplete','privacy.captureComplete']){
    const f=make(),parts=key.split('.');if(parts.length===1)f.value[key]=false;else f.value[parts[0]][parts[1]]=false;assert.equal(__reconcilePrivacyAdminSequence(f.value,f.observations,1),false,key);}
  for(const mutate of [f=>{f.value.reportFailures=[{phase:'report-write',code:'EIO'}];},f=>{f.value.adminSequenceObserved=false;},f=>{f.observations.setupParent.failed=true;},f=>{f.observations.candidate=false;},f=>{f.value.privacy.reason='PARTIAL_REGISTRY_NO_GLOBAL_SEAL';}]){
    const f=make();mutate(f);assert.equal(__reconcilePrivacyAdminSequence(f.value,f.observations,1),false);assert.equal(__privacyAdminResult(f.value,f.observations),'INCOMPLETO');}
  const f=make();assert.equal(__reconcilePrivacyAdminSequence(f.value,f.observations,0),false);assert.equal(__reconcilePrivacyAdminSequence(f.value,f.observations,1),false);
});
test('PF04 final source gate observes original parent deadline even after disarmed finalizer and cannot preserve a prior nominal',async()=>{
  const f=await privacyParentFixture(__privacyAdminNodeObserved,'privacy-browser-admin-auth-mail');f.ready.resolve({});await f.parent.prepareNode();await f.launch();
  const binding=f.controller.binding(f.capability);for(const phase of ['BOUND','CLOSED'])assert.ok(f.controller.acknowledge(f.capability,`CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=${phase}`));
  f.finishNode(adminNodeOutcome());f.rootAdapter.emit('exit',0,null);f.rootAdapter.emit('close',0,null);await f.parent.settleJvm();
  const value={adminSequenceObserved:true,adminSourcesVerified:true,stable:true,cancelled:false,nativeFailure:false,timedOut:false,unknownOutput:false,cleanup:{verified:true},direct:{registeredResourcesClosed:true},dockerCleanup:{verified:true},reservation:{removalVerified:true,fdClosed:true},reportFailures:[],exitCode:1,privacy:adminScopePrivacy()};
  await f.finalize({originalExitCode:1});f.advance(600000);f.regressEpoch();const observations={candidate:true,state:f.state,setupParent:f.parent};
  assert.equal(__reconcilePrivacyAdminSequence(value,observations,1),false);assert.equal(f.parent.failed,true);assert.ok(f.changes.includes('timedOut'));assert.equal(value.adminSourcesVerified,false);assert.equal(value.passed,false);
  assert.equal(value.exitCode,130);assert.equal(__privacyAdminResult(value,observations),'CANCELLED');
  await f.owner.close();
});
test('PF04 AR167 F1 last result cut revokes both success flags after prior valid reconcile for expiry cancellation and report uncertainty',async()=>{
  const make=()=>({adminSequenceObserved:true,adminSourcesVerified:true,stable:true,cancelled:false,nativeFailure:false,timedOut:false,unknownOutput:false,cleanup:{verified:true},direct:{registeredResourcesClosed:true},dockerCleanup:{verified:true},reservation:{removalVerified:true,fdClosed:true},reportFailures:[],exitCode:1,privacy:adminScopePrivacy()});
  const f=await privacyParentFixture(__privacyAdminNodeObserved,'privacy-browser-admin-auth-mail');
  try{f.ready.resolve({});await f.parent.prepareNode();await f.launch();const binding=f.controller.binding(f.capability);
    for(const phase of ['BOUND','CLOSED'])assert.ok(f.controller.acknowledge(f.capability,`CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=${phase}`));
    f.finishNode(adminNodeOutcome());f.rootAdapter.emit('exit',0,null);f.rootAdapter.emit('close',0,null);await f.parent.settleJvm();await f.finalize({originalExitCode:1});
    const value=make(),observations={candidate:true,state:f.state,setupParent:f.parent};assert.equal(__reconcilePrivacyAdminSequence(value,observations,1),true);
    f.advance(600000);f.regressEpoch(); // Expiry ONLY between successful reconcile and the final result read.
    value.result=__privacyAdminResult(value,observations);assert.equal(value.result,'CANCELLED');assert.equal(value.exitCode,130);
    assert.equal(value.adminSequenceObserved,false,'LAST_RESULT_MUST_REVOKE_SEQUENCE');assert.equal(value.adminSourcesVerified,false,'LAST_RESULT_MUST_REVOKE_SOURCES');
    const persisted=JSON.parse(JSON.stringify(value));assert.equal(persisted.adminSequenceObserved,false);assert.equal(persisted.adminSourcesVerified,false);
  }finally{await f.owner.close();}
  for(const mode of ['cancel-last-check','exit130','literal-cancelled','report-failed','late-admission','exit0']){
    const state=cancellationState();let flip=false;const parent={gate(){if(flip&&mode==='late-admission')throw new Error('PRIVATE_ADMISSION');},get failed(){if(flip&&mode==='cancel-last-check')admitCancellation(state);return false;},timedOut:false};
    const value=make(),observations={candidate:true,state,setupParent:parent};assert.equal(__reconcilePrivacyAdminSequence(value,observations,1),true);flip=true;
    if(mode==='exit130')value.exitCode=130;if(mode==='literal-cancelled')value.result='CANCELLED';if(mode==='report-failed')value.reportFailures.push({phase:'report-write',code:'EIO'});if(mode==='exit0')value.exitCode=0;
    value.result=__privacyAdminResult(value,observations);assert.equal(value.result,['report-failed','late-admission','exit0'].includes(mode)?'INCOMPLETO':'CANCELLED');
    assert.equal(value.adminSequenceObserved,false,mode);assert.equal(value.adminSourcesVerified,false,mode);
    if(value.result==='CANCELLED')assert.equal(value.exitCode,130);
    flip=false;state.cancelled=false;value.cancelled=false;value.timedOut=false;value.exitCode=1;value.result='INCOMPLETO';value.reportFailures=[];
    assert.equal(__reconcilePrivacyAdminSequence(value,observations,1),false,'NO_FALSE_TO_TRUE_RESTORE');
  }
});
test('PF03 literal selector and exact Java summary remain separate from PF01/PF02 and CLI, without importing preparing adapters',async()=>{
  const base=publicJavaSummary(),selector=base.selector;assert.equal(typeof runPrivacyBrowserPublicAuthMail,'function');
  assert.deepEqual(businessNativeSelections[selector],{ids:['PF03'],deadlineMs:600000,cancellation:false});assert.throws(()=>options([selector]));
  assert.ok(summaryShape(base,selector));
  for(const delta of [{passed:true},{controlPassed:true},{scope:'BUILD_REGISTER_INFRA_NOT_AUTH_MAIL'},{caseId:'OTHER'},
    {stage:'FLOW_NOT_IMPLEMENTED'},{bootstrapStage:'ASSERTION'},{javaInfrastructureObserved:true},{c3:'CLEAN'},{result:'PASS'},
    {publicSequenceObserved:1},{cases:{PF02:'PASS'}},{privacyPublic:{...base.privacyPublic,helperHttp:-1}},
    {privacyPublic:{...base.privacyPublic,helperHttp:1.5}},{privacyPublic:{...base.privacyPublic,helperHttp:2147483648}},
    {privacyPublic:{...base.privacyPublic,publicSequenceObserved:false}},{privacyPublic:{...base.privacyPublic,peerEof:1}},
    {privacyPublic:{...base.privacyPublic,bootstrapStage:'ASSERTION'}}])assert.ok(!summaryShape({...base,...delta},selector));
  for(const legacy of ['privacy-browser-auth-mail','privacy-browser-build-register-control'])assert.ok(!summaryShape(base,legacy));
  assert.ok(summaryShape({...base,privacyPublic:{...base.privacyPublic,helperHttp:5}},selector),'REAL_HELPER_COUNT_NOT_BROWSER_TOTAL');
  const java=await readFile(path.join(root,'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java'),'utf8');
  assert.ok(java.includes('new Selection("PF03",PrivacyBrowserFixtureIT.class.getName(),"publicAuthMailEndsPartialAfterOwnedCleanup")'));
  const fixture=await readFile(path.join(root,'backend/src/test/java/com/Guimero/GestionTotal/PrivacyBrowserFixtureIT.java'),'utf8');
  const active=fixture.slice(fixture.indexOf('private static final class NodePublicBroker'),fixture.indexOf('@Test',fixture.indexOf('private static final class NodePublicBroker')));
  assert.ok(active.includes('PrivacyPublicAuthMailBridge.forFixtureWithInvalid(f,binding,setup.origin(),deadline)')
    &&active.includes('PublicExchange.withInvalid(bridge,deadline,System::nanoTime,f::active)')
    &&active.includes('for(int i=0;i<9;i++)'),'PF03_ACTIVE_JAVA_PROFILE_MIXED'); // Static wiring only, not fixture/SQL execution.
});
test('PF03 candidate needs both exact sequences and original Node summary closures, never PF02 infrastructure or exit0 alone',()=>{
  const make=()=>({summary:publicJavaSummary(),setupOutcome:publicNodeOutcome(),exit:{code:0,signal:null},brokerReady:true,stdinFinished:true,stdinClosed:true});
  assert.equal(__privacyPublicSequenceCandidate(make()),true);
  for(const counts of [{browser:4,options:2,responses:4,assertions:3,auxiliary:null},
    {browser:5,options:2,responses:5,assertions:3,auxiliary:null},
    {browser:4,options:100,responses:100,assertions:4,auxiliary:null}]){
    const f=make();f.setupOutcome.summary.counts=counts;assert.equal(__privacyPublicSequenceCandidate(f),false,'LEGACY_OR_MISSING_CHECKPOINT_CANDIDATE');
  }
  for(const field of ['brokerReady','stdinFinished','stdinClosed']){const f=make();f[field]=false;assert.equal(__privacyPublicSequenceCandidate(f),false);}
  for(const field of ['publicSequenceObserved','complete','captureSafe','resourcesClosed']){const f=make();f.summary[field]=false;assert.equal(__privacyPublicSequenceCandidate(f),false);}
  for(const delta of [{tests:0},{failed:1},{skipped:1},{cancelled:true},{cases:{PF03:'FAIL'}},{failureCode:'BUSINESS_ASSERTION_FAILED'}]){
    const f=make();Object.assign(f.summary,delta);assert.equal(__privacyPublicSequenceCandidate(f),false);}
  for(const field of ['peerEof','brokerClosed','backendClosed']){const f=make();f.summary.privacyPublic[field]=false;assert.equal(__privacyPublicSequenceCandidate(f),false);}
  for(const field of ['publicSequenceObserved','originalsVerified','fdClosed','browserJoined','channelEof']){
    const f=make();f.setupOutcome.summary[field]=false;assert.equal(__privacyPublicSequenceCandidate(f),false);}
  for(const delta of [{publicSequenceObserved:false,infrastructureObserved:true},{passed:true},{controlPassed:true},{privacyVerified:true},
    {exit:{code:1,signal:null}},{summary:null}]){const f=make();Object.assign(f.setupOutcome,delta);assert.equal(__privacyPublicSequenceCandidate(f),false);}
  for(const transport of [false,undefined,null,1,'true',true]){
    const f=make();if(transport===undefined)delete f.setupOutcome.transportVerified;else f.setupOutcome.transportVerified=transport;
    if(transport===true)f.setupOutcome.publicSequenceObserved=false;
    assert.equal(__privacyPublicNodeObserved(f.setupOutcome),false);const candidate=__privacyPublicSequenceCandidate(f);assert.equal(candidate,false);
    const observations={candidate,state:cancellationState(),setupParent:{failed:false}};
    const value={publicSequenceObserved:true,publicSourcesVerified:true,stable:true,cancelled:false,nativeFailure:false,timedOut:false,unknownOutput:false,
      cleanup:{verified:true},direct:{registeredResourcesClosed:true},dockerCleanup:{verified:true},reservation:{removalVerified:true,fdClosed:true},reportFailures:[],exitCode:1,
      passed:false,controlPassed:false,c3:'INCOMPLETE',privacy:{verified:false}}; // Optimistic FAKE source/cleanup metadata cannot bypass candidate.
    assert.equal(__privacyPublicSequenceEligible(value,observations),false);assert.equal(__reconcilePrivacyPublicSequence(value,observations,1),false);
    assert.equal(__privacyPublicResult(value,observations),'INCOMPLETO');assert.equal(value.privacy.verified,false);
  }
  const noSequence=make();noSequence.setupOutcome.publicSequenceObserved=false;
  assert.equal(__privacyPublicNodeObserved(noSequence.setupOutcome),false);assert.equal(__privacyPublicSequenceCandidate(noSequence),false);
});
test('PF03 parent transports one deadline BEFORE first Node, retains monotonic expiry across epoch regression and rejects late actions',async()=>{
  const f=await privacyParentFixture(__privacyPublicNodeObserved,'privacy-browser-public-auth-mail');
  const deadline=f.parent.deadlineAt;assert.equal(deadline,601000);const work=f.parent.prepareNode();
  assert.deepEqual(f.startArguments,[[deadline]]);f.advance(300000);f.ready.resolve({deadlineEpoch:deadline});await work;await f.launch();
  f.parent.admit(()=>{f.counts.handoff++;});assert.equal(f.parent.deadlineAt,deadline);
  f.advance(600000);f.regressEpoch();assert.throws(()=>f.parent.admit(()=>{f.counts.stdin++;}),/ADMISSION_SEALED/);await parentTurn();
  assert.equal(f.state.cancelled,true);assert.equal(f.counts.nodeStop,1);assert.equal(f.counts.jvmStop,1);assert.equal(f.counts.stdin,0);
  const final=f.finalize();f.finishNode(publicNodeOutcome());f.rootAdapter.emit('exit',130,null);await parentTurn();assert.equal(f.counts.jvmDispose,0);
  f.rootAdapter.emit('close',130,null);assert.equal(await final,130);assert.equal(f.parent.failed,true);assert.equal(f.counts.remove,0);await f.owner.close();
});
test('PF03 parent accepts observed partial sequence without control PASS, but rejection remains sticky through late terminals',async()=>{
  for(const rejected of [false,true]){
    const f=await privacyParentFixture(__privacyPublicNodeObserved,'privacy-browser-public-auth-mail');
    f.ready.resolve({schema:1});await f.parent.prepareNode();await f.launch();const binding=f.controller.binding(f.capability);
    for(const phase of ['BOUND','CLOSED'])assert.ok(f.controller.acknowledge(f.capability,
      `CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=${phase}`));
    if(rejected)f.parent.reject();f.finishNode(publicNodeOutcome());await parentTurn();assert.equal(f.parent.failed,rejected);
    f.rootAdapter.emit('exit',0,null);f.rootAdapter.emit('close',0,null);await f.parent.settleJvm();await f.finalize();
    assert.equal(f.parent.failed,rejected);assert.equal(f.manifest.passed,false);assert.equal(f.manifest.controlPassed,false);
    assert.equal(f.counts.remove,rejected?0:1);await f.owner.close();
  }
});
test('PF03 parent requires transport and sequence jointly, retaining sticky failure through late success and terminals',async()=>{
  for(const transport of [false,undefined,null,1,'true',true]){
    const f=await privacyParentFixture(__privacyPublicNodeObserved,'privacy-browser-public-auth-mail');
    f.ready.resolve({schema:1});await f.parent.prepareNode();await f.launch();f.rootAdapter.emit('spawn');
    const binding=f.controller.binding(f.capability);
    assert.ok(f.controller.acknowledge(f.capability,
      `CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=BOUND`));
    const outcome=publicNodeOutcome();if(transport===undefined)delete outcome.transportVerified;else outcome.transportVerified=transport;
    if(transport===true)outcome.publicSequenceObserved=false;
    f.finishNode(outcome);await parentTurn();assert.equal(f.parent.failed,true);assert.equal(f.counts.nodeStop,1);assert.equal(f.counts.jvmStop,1);
    assert.throws(()=>f.parent.admit(()=>{f.counts.handoff++;}),/ADMISSION_SEALED/);
    let settled=false;const work=f.finalize().then(code=>{settled=true;return code;});await parentTurn();
    assert.equal(f.counts.nodeDispose,1,'SAFE_NODE_CLOSURE_BLOCKED');assert.equal(f.counts.argsClose,1);
    assert.equal(f.counts.jvmDispose,0);assert.equal(f.counts.docker,0);assert.equal(f.counts.release,0);assert.equal(settled,false);
    // Deliberately mutable FAKE metadata: a later optimistic success is not restored supervision authority.
    outcome.transportVerified=true;outcome.publicSequenceObserved=true;assert.equal(__privacyPublicNodeObserved(outcome),true);assert.equal(f.parent.failed,true);
    assert.ok(f.controller.acknowledge(f.capability,
      `CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=CLOSED`));
    f.rootAdapter.emit('exit',0,null);await parentTurn();assert.equal(settled,false);assert.equal(f.counts.jvmDispose,0);
    f.rootAdapter.emit('close',0,null);assert.notEqual(await work,0);assert.equal(f.parent.failed,true);assert.equal(f.counts.remove,0);
    assert.equal(f.counts.jvmDispose,1);assert.equal(f.counts.docker,1);assert.equal(f.counts.release,1);assert.equal(f.counts.handoff,0);
    assert.equal(f.manifest.result,'INCOMPLETO');assert.equal(f.manifest.passed,false);assert.equal(f.manifest.controlPassed,false);
    const observations={candidate:true,state:f.state,setupParent:f.parent}; // Even an optimistic late candidate cannot undo the sticky parent.
    f.manifest.publicSequenceObserved=true;
    assert.equal(__reconcilePrivacyPublicSequence(f.manifest,observations,1),false);assert.equal(f.manifest.privacy.verified,false);
    assert.equal(f.manifest.c3,'INCOMPLETE');assert.equal(__privacyPublicResult(f.manifest,observations),'INCOMPLETO');await f.owner.close();
  }
});
test('PF03 finalizer result and post-write revocation keep known failures distinct from nominal C3 and never retry reports',async()=>{
  for(const mode of ['nominal','deadline','source-error','failed-owner','unstable','docker-failed','reservation-failed','unknown','write-error','stat-error']){
    const state=cancellationState(),setupParent={failed:mode==='failed-owner'},observations={candidate:true,state,setupParent};
    const value={passed:false,controlPassed:false,c3:'INCOMPLETE',publicSequenceObserved:false,publicSourcesVerified:false,result:'INCOMPLETO',
      stable:mode!=='unstable',cancelled:false,timedOut:mode==='deadline',nativeFailure:false,unknownOutput:mode==='unknown',direct:{registeredResourcesClosed:true}};
    if(mode==='deadline')admitCancellation(state);let writes=0,stats=0,serialized;
    const code=await finalizeRun({manifest:value,state,originalExitCode:1,cleanup:async()=>({verified:true}),dockerCleanup:async()=>({verified:mode!=='docker-failed'}),
      privacy:async()=>{if(mode==='source-error')throw Object.assign(new Error('FAKE_SOURCE'),{code:'EIO'});value.publicSourcesVerified=true;return {verified:false,state:'INCOMPLETE'};},
      release:async()=>{value.reservation={removalVerified:mode!=='reservation-failed',fdClosed:true};},
      persist:async()=>{value.cancelled=state.cancelled;value.publicSequenceObserved=__privacyPublicSequenceEligible(value,observations);value.result=__privacyPublicResult(value,observations);
        writes++;if(mode==='write-error')throw Object.assign(new Error('FAKE_WRITE'),{code:'EIO'});serialized=value.result;
        stats++;if(mode==='stat-error')throw Object.assign(new Error('FAKE_STAT'),{code:'ENOENT'});},dispose:()=>{},incident:()=>{}});
    __reconcilePrivacyPublicSequence(value,observations,code);value.result=__privacyPublicResult(value,observations);
    assert.equal(value.result,mode==='nominal'?'INCOMPLETE_PRIVACY':mode==='deadline'?'CANCELLED':'INCOMPLETO');
    assert.equal(value.publicSequenceObserved,mode==='nominal');assert.equal(value.passed,false);assert.equal(value.controlPassed,false);
    assert.equal(value.privacy.verified,false);assert.equal(value.c3,'INCOMPLETE');assert.equal(code,mode==='deadline'?130:1);
    assert.equal(writes,1);assert.equal(stats,mode==='write-error'?0:1);
    if(!['write-error','stat-error'].includes(mode))assert.equal(serialized,value.result);else assert.equal(value.reportFailures[0].phase,'report-write');
    if(mode==='source-error')assert.equal(value.reportFailures[0].phase,'privacy');
    if(mode==='nominal'){
      setupParent.failed=true;assert.equal(__reconcilePrivacyPublicSequence(value,observations,1),false);
      setupParent.failed=false;assert.equal(__reconcilePrivacyPublicSequence(value,observations,1),false,'POSTFINALIZER_PROMOTED_FALSE');
    }
  }
});
test('PF03 eligibility gates are conjunctive and post-finalizer projection can only revoke, never promote from exit1',()=>{
  const make=()=>({value:{publicSequenceObserved:true,publicSourcesVerified:true,stable:true,cancelled:false,nativeFailure:false,timedOut:false,unknownOutput:false,
    cleanup:{verified:true},direct:{registeredResourcesClosed:true},dockerCleanup:{verified:true},reservation:{removalVerified:true,fdClosed:true},reportFailures:[],exitCode:1,
    passed:false,controlPassed:false,privacy:{verified:false}},observations:{candidate:true,state:cancellationState(),setupParent:{failed:false}}});
  const paths=['publicSourcesVerified','stable','cleanup.verified','direct.registeredResourcesClosed','dockerCleanup.verified','reservation.removalVerified','reservation.fdClosed'];
  for(const key of paths){const {value,observations}=make(),parts=key.split('.');if(parts.length===1)value[key]=false;else value[parts[0]][parts[1]]=false;
    assert.equal(__privacyPublicSequenceEligible(value,observations),false,key);assert.equal(__reconcilePrivacyPublicSequence(value,observations,1),false,key);}
  for(const key of ['cancelled','nativeFailure','timedOut','unknownOutput']){const {value,observations}=make();value[key]=true;assert.equal(__reconcilePrivacyPublicSequence(value,observations,1),false,key);}
  for(const code of [0,2,130,null]){const {value,observations}=make();assert.equal(__reconcilePrivacyPublicSequence(value,observations,code),false);}
  for(const mutate of [f=>{f.observations.candidate=false;},f=>{f.observations.state.cancelled=true;},f=>{f.observations.setupParent.failed=true;},
    f=>{f.value.reportFailures=[{phase:'report-write',code:'EIO'}];},f=>{f.value.reportFailures=null;},f=>{f.value.exitCode=0;},f=>{f.value.publicSequenceObserved=false;}]){
    const f=make();mutate(f);assert.equal(__reconcilePrivacyPublicSequence(f.value,f.observations,1),false);}
  const {value,observations}=make();assert.equal(__reconcilePrivacyPublicSequence(value,observations,1),true);
});
test('PF03 epoch regression during timer installation cannot extend retained monotonic 600s',async()=>{
  const signals=new EventEmitter(),timers=[];let reads=0,disposed=0,argsClosed=0;
  const parent=__createPrivacySetupParent({selector:'privacy-browser-public-auth-mail',controller:{dispose:async()=>{disposed++;}},capability:{},
    argumentFile:{close:async()=>{argsClosed++;}},state:cancellationState(),startNode:()=>{throw new Error('FAKE_NODE_MUST_NOT_START');},changed:()=>{},incident:()=>{}},
    {signals,now:()=>reads++===0?1000:1,monotonicNow:()=>0,setTimeout:(fn,ms)=>{timers.push(ms);return 1;},clearTimeout:()=>{}});
  assert.equal(parent.deadlineAt,601000);assert.deepEqual(timers,[600000]);await parent.rollback();
  assert.equal(disposed,1);assert.equal(argsClosed,1);assert.equal(signals.listenerCount('SIGINT'),0);
});

// PUBLIC reporting SUT + genuine finalizer. All phase IO/Node outcomes below are memory FAKES, not Native proof.
function publicFailedNodeOutcome() {
  const value=publicNodeOutcome();value.transportVerified=false;value.publicSequenceObserved=false;
  Object.assign(value.summary,{code:'PRIVACY_PUBLIC_SETUP_FAILED',result:'INCOMPLETE',counts:null,publicSequenceObserved:false,
    publicDiagnostic:{schema:1,stage:'OWNER_CHECK',owner:null}});
  return value;
}
async function publicFailureReportFixture({setup=publicFailedNodeOutcome(),before=()=>{},atRelease=()=>{},during=()=>{},after=()=>{},privacyError=false,writeError=false,statError=false}={}) {
  const state=cancellationState(),setupParent={failed:false},observations={candidate:setup?.publicSequenceObserved===true,state,setupParent};
  const value={schema:1,passed:false,controlPassed:false,c3:'INCOMPLETE',setup,publicSequenceObserved:false,publicSourcesVerified:true,
    result:'INCOMPLETO',stable:true,cancelled:false,timedOut:false,nativeFailure:false,unknownOutput:false,direct:{registeredResourcesClosed:true}};
  const writes=[],incidents=[];let stats=0,disposed=0,cleaned=0,released=0;
  before(value,state,observations);
  const code=await __finalizePrivacyPublicEvidence({manifest:value,state,originalExitCode:1,
    cleanup:async()=>{cleaned++;return {verified:true};},dockerCleanup:async()=>({verified:true}),
    privacy:async()=>{if(privacyError)throw Object.assign(new Error('FAKE_PRIVATE_EXCEPTION'),{code:'EIO'});return {verified:false,state:'INCOMPLETE'};},
    release:async()=>{released++;value.reservation={removalVerified:true,fdClosed:true};atRelease(value,state,observations);},
    persist:async current=>{
      // Mirrors the production status cut AFTER the wrapper projects, BEFORE serialization/write/poststat.
      current.cancelled=state.cancelled;current.publicSequenceObserved=__privacyPublicSequenceEligible(current,observations);
      current.passed=false;current.controlPassed=false;current.result=__privacyPublicResult(current,observations);
      if(writeError)throw Object.assign(new Error('FAKE_PRIVATE_WRITE'),{code:'EIO'});
      writes.push(JSON.parse(JSON.stringify(current)));await during(current,state,observations,writes.length);
      stats++;if(statError)throw Object.assign(new Error('FAKE_PRIVATE_STAT'),{code:'ENOENT'});
    },dispose:()=>{disposed++;},incident:phase=>incidents.push(phase)},async options=>{
      const code=await finalizeRun(options);after(value,state,observations);return code;
    });
  __reconcilePrivacyPublicSequence(value,observations,code);value.result=__privacyPublicResult(value,observations);
  return {value,state,observations,code,writes,stats,disposed,cleaned,released,incidents};
}
test('PF03 failure runtime persists and returns canonical finite diagnostic from original setup summary, not Java summary or raw extensions',async()=>{
  const setup=publicFailedNodeOutcome();let rawReads=0;
  Object.defineProperty(setup.summary,'rawException',{get(){rawReads++;throw new Error('FAKE_PRIVATE_RAW');}});
  const f=await publicFailureReportFixture({setup});
  for(const result of [f.writes[0],f.value]){
    assert.equal(result.publicFailure.status,'FAILURE');assert.equal(result.publicFailure.code,'PRIVACY_PUBLIC_SETUP_FAILED');
    assert.equal(result.publicFailure.counts,null);assert.deepEqual(result.publicFailure.publicDiagnostic,{schema:1,stage:'OWNER_CHECK',owner:null});
    assert.equal(result.publicFailure.rootAcceptance,false);assert.equal(result.publicFailure.acceptedPartialObservation,false);
    assert.equal(result.passed,false);assert.equal(result.controlPassed,false);assert.equal(result.privacy.verified,false);assert.equal(result.c3,'INCOMPLETE');
  }
  assert.equal(rawReads,0);assert.equal(f.writes.length,1);assert.equal(f.stats,1);assert.equal(f.cleaned,1);assert.equal(f.released,1);assert.equal(f.disposed,1);
});
test('PF03 failure runtime missing Node summary is honest UNKNOWN with no invented code counts or diagnostic',async()=>{
  for(const summary of [null,undefined]){
    const setup=publicFailedNodeOutcome();if(summary===undefined)delete setup.summary;else setup.summary=null;
    const f=await publicFailureReportFixture({setup});
    for(const result of [f.writes[0],f.value]){
      assert.equal(result.publicFailure.status,'UNKNOWN');assert.equal(result.publicFailure.code,null);assert.equal(result.publicFailure.codeKnown,false);
      assert.equal(result.publicFailure.counts,null);assert.equal(Object.hasOwn(result.publicFailure,'publicDiagnostic'),false);
    }
    assert.equal(f.value.result,'INCOMPLETO');
  }
});
test('PF03 failure runtime nominal partial Node observation omits field, including unrelated late root failure',async()=>{
  for(const privacyError of [false,true]){
    const f=await publicFailureReportFixture({setup:publicNodeOutcome(),privacyError});
    assert.equal(Object.hasOwn(f.writes[0],'publicFailure'),false);assert.equal(Object.hasOwn(f.value,'publicFailure'),false);
    assert.equal(f.value.result,privacyError?'INCOMPLETO':'INCOMPLETE_PRIVACY');assert.equal(f.value.publicSequenceObserved,!privacyError);
    assert.equal(f.value.passed,false);assert.equal(f.value.controlPassed,false);assert.equal(f.code,1);
  }
});
test('PF03 failure runtime privacy catch retains false source flags and report failure without losing Node context',async()=>{
  const f=await publicFailureReportFixture({privacyError:true});
  assert.equal(f.value.privacy.verified,false);assert.equal(f.value.publicFailure.code,'PRIVACY_PUBLIC_SETUP_FAILED');
  assert.equal(f.writes[0].publicFailure.code,f.value.publicFailure.code);assert.equal(f.value.result,'INCOMPLETO');
  assert.deepEqual(f.value.reportFailures,[{phase:'privacy',code:'EIO'}]);assert.deepEqual(f.incidents,['privacy']);
});
test('PF03 failure runtime failed write and poststat remain failed without retries, retaining fresh return diagnostic',async()=>{
  for(const mode of ['write','stat']){
    const f=await publicFailureReportFixture({writeError:mode==='write',statError:mode==='stat'});
    assert.equal(f.value.publicFailure.status,'FAILURE');assert.equal(f.code,1);assert.equal(f.value.result,'INCOMPLETO');
    assert.equal(f.writes.length,mode==='write'?0:1);assert.equal(f.stats,mode==='write'?0:1);
    assert.deepEqual(f.value.reportFailures,[{phase:'report-write',code:mode==='write'?'EIO':'ENOENT'}]);
    assert.equal(f.cleaned,1);assert.equal(f.released,1);assert.equal(f.disposed,1);
  }
});
test('PF03 failure runtime cancellation during persistence writes final cancelled state and preserves diagnostic without restoring sequence',async()=>{
  const f=await publicFailureReportFixture({during:(_value,state,_observations,count)=>{if(count===1)admitCancellation(state);}});
  assert.equal(f.writes.length,2);assert.equal(f.writes[0].result,'INCOMPLETO');assert.equal(f.writes[1].result,'CANCELLED');
  assert.equal(f.code,130);assert.equal(f.value.result,'CANCELLED');assert.equal(f.value.publicSequenceObserved,false);
  assert.deepEqual(f.writes[1].publicFailure,f.value.publicFailure);assert.equal(f.value.publicFailure.status,'FAILURE');
  assert.equal(f.state.accepting,false);assert.equal(f.cleaned,1);assert.equal(f.released,1);assert.equal(f.disposed,1);
});
test('PF03 failure runtime rejects original root setup summary promotions before fixed flags and never retains stale projected context on return',async()=>{
  const promotions=[v=>{v.passed=true;},v=>{v.controlPassed=true;},v=>{v.privacy.verified=true;},v=>{v.c3='CLEAN';},
    v=>{v.rootAcceptance=true;},v=>{v.setup.privacyVerified=true;},v=>{v.setup.summary.passed=true;},v=>{v.setup.summary.global052Acceptance=true;}];
  for(const promote of promotions){
    // Before persistence: root flags are selected BEFORE the production-style fixed false assignments.
    const early=await publicFailureReportFixture({atRelease:promote});
    assert.deepEqual(early.writes[0].publicFailure,{schema:1,status:'UNAVAILABLE'});
    assert.deepEqual(early.value.publicFailure,{schema:1,status:'UNAVAILABLE'},'FIXED_FLAGS_LAUNDERED_REJECTION');
    const late=await publicFailureReportFixture({after:promote});
    assert.equal(late.writes[0].publicFailure.status,'FAILURE');assert.deepEqual(late.value.publicFailure,{schema:1,status:'UNAVAILABLE'});
    assert.equal(Object.hasOwn(late.value.publicFailure,'publicDiagnostic'),false);
  }
});
test('PF03 failure runtime rejected getter Proxy prototype and unsafe diagnostic do not execute traps or suppress mandatory report/cleanup',async()=>{
  let reads=0;const unsafe=[setup=>Object.defineProperty(setup,'summary',{get(){reads++;throw new Error('FAKE_PRIVATE_GETTER');}}),
    setup=>{setup.summary=new Proxy({}, {get(){reads++;throw new Error('FAKE_PRIVATE_PROXY');},getPrototypeOf(){reads++;throw new Error('FAKE_PRIVATE_PROXY');}});},
    setup=>{setup.summary=Object.create({passed:false});},
    setup=>{setup.summary.publicDiagnostic={schema:1,stage:'RAW_PRIVATE_STAGE',owner:null};}];
  for(const corrupt of unsafe){const setup=publicFailedNodeOutcome();corrupt(setup);
    // Serialization below models the publicFailure field sink only: arbitrary hostile setup is NOT JSON-dumped.
    const state=cancellationState(),value={schema:1,passed:false,controlPassed:false,c3:'INCOMPLETE',setup,result:'INCOMPLETO'};
    let persisted,disposed=0,cleaned=0,released=0;
    const code=await __finalizePrivacyPublicEvidence({manifest:value,state,originalExitCode:1,
      cleanup:async()=>{cleaned++;return {verified:true};},privacy:async()=>({verified:false}),release:async()=>{released++;},
      persist:async current=>{persisted=JSON.parse(JSON.stringify(current.publicFailure));},dispose:()=>{disposed++;}});
    assert.deepEqual(persisted,{schema:1,status:'UNAVAILABLE'});assert.deepEqual(value.publicFailure,persisted);
    assert.equal(code,1);assert.equal(cleaned,1);assert.equal(released,1);assert.equal(disposed,1);
  }
  assert.equal(reads,0);
});
test('PF03 failure runtime boundary uses genuine parent controller terminal cleanup and finalizer persistence before returning failure',async()=>{
  const f=await privacyParentFixture(__privacyPublicNodeObserved,'privacy-browser-public-auth-mail');
  f.ready.resolve({schema:1});await f.parent.prepareNode();await f.launch();f.rootAdapter.emit('spawn');
  const binding=f.controller.binding(f.capability);
  for(const phase of ['BOUND','CLOSED'])assert.ok(f.controller.acknowledge(f.capability,
    `CRM_QA_CONTROL run=pf01-parent-fake resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=424242 phase=${phase}`));
  const setup=publicFailedNodeOutcome();f.finishNode(setup);await parentTurn();
  const value={schema:1,passed:false,controlPassed:false,c3:'INCOMPLETE',result:'INCOMPLETO',setup};let persisted;
  let returned=false;const work=__finalizePrivacyPublicEvidence({manifest:value,originalExitCode:1,
    privacy:async()=>({verified:false}),persist:async current=>{persisted=JSON.parse(JSON.stringify(current.publicFailure));}},options=>f.finalize(options)).then(code=>{returned=true;return code;});
  await parentTurn();assert.equal(returned,false);assert.equal(persisted,undefined);assert.equal(f.counts.docker,0);
  f.rootAdapter.emit('exit',1,null);await parentTurn();assert.equal(returned,false);
  f.rootAdapter.emit('close',1,null);assert.equal(await work,1);
  assert.equal(persisted.code,'PRIVACY_PUBLIC_SETUP_FAILED');assert.deepEqual(value.publicFailure,persisted);
  assert.equal(f.parent.failed,true);assert.equal(f.counts.nodeDispose,1);assert.equal(f.counts.jvmDispose,1);
  assert.equal(f.counts.docker,1);assert.equal(f.counts.release,1);assert.equal(f.counts.remove,0);assert.equal(f.signals.listenerCount('SIGTERM'),0);
  await f.owner.close();
});
test('PF03 failure runtime production call routes PUBLIC finalization through canonical reporting boundary only',async()=>{
  const source=await readFile(path.join(root,'scripts/qa-business-runtime.mjs'),'utf8');
  assert.ok(source.includes("import { projectPublicFailureEvidence } from './qa-privacy-public-failure.mjs'"));
  assert.ok(source.includes('const complete=privacyPublic?options=>__finalizePrivacyPublicEvidence(options,finalize):finalize;'));
  assert.ok(source.includes('const code = await complete({ manifest: evidence, state,'));
  assert.ok(source.indexOf('project(options.manifest)')<source.indexOf('export function summaryShape'));
});

// Prepared SESSION source algorithm only. DR/WeakMap are genuine; directory/FD/launcher/argfile effects are FAKE.
function sessionSourceFixture(action,config={}){
  const state={now:100,epoch:1000000,allowed:true,files:[],argument:null,argumentCloses:0,writes:0,controller:null,scope:null,order:[]};
  let entered;const argumentEntered=new Promise(resolve=>{entered=resolve;});
  const dependencies={validate:async()=>{},admit:()=>state.allowed,now:()=>state.now,epoch:()=>state.epoch,directory:async()=>{state.order.push('directory');},
    controller:cfg=>{state.controller=new DirectResources({runId:cfg.runId,checkoutRoot:config.checkout?root:undefined,guard:async()=>{},paused:()=>false,openFile:async()=>{
      const ino=BigInt(state.files.length+1),fd={text:'',closed:false,stat:async()=>({dev:1n,ino,size:BigInt(Buffer.byteLength(fd.text))}),
        write:async(bytes,offset,length,position)=>{fd.text=fd.text.slice(0,position)+bytes.subarray(offset,offset+length).toString();return {bytesWritten:length};},sync:async()=>{},close:async()=>{fd.closed=true;}};
      state.files.push(fd);state.order.push('prepare');return fd;}});if(config.preexisting)state.borrowedPreparation=state.controller.prepare(path.join(root,'reports','borrowed-session-test-fake.ctl'));return state.controller;},
    classpath:async()=>{if(config.stopAtClasspath)state.allowed=false;return (await readFile(path.join(root,'backend/target/qa-classpath.txt'),'utf8')).trim().split(path.delimiter);},
    launcher:async executable=>({executable,encoding:'UTF-8'}),
    arguments:async(directory,vector,launcher)=>{state.writes++;state.order.push('arguments');entered();if(config.argumentThrow)throw new Error('PRIVATE_ARGUMENT_ERROR');
      assert.equal(state.files.length,2);assert.ok(state.controller.summary().resources.every(r=>r.phase==='PREPARED'&&r.pid===null));
      const current=config.reusedArgument??{file:path.join(directory,'java-session-fake.args'),encoding:launcher.encoding,close:async()=>{state.argumentCloses++;}};
      state.argument=current;state.vector=vector;if(config.argumentElapsed){state.now+=config.argumentElapsed;state.epoch+=config.argumentElapsed;}return current;},
    usePrepared:async scope=>{state.scope=scope;return action({state,scope,lookup:delta=>scope.lookup({controller:scope.controller,launchProof:scope.launchProof,jvmCapability:scope.jvmCapability,run:scope.run,operation:scope.operation,deadlineEpoch:scope.deadlineEpoch,...delta})});}};
  return {state,dependencies,argumentEntered,run:()=>__runPrivacyBrowserUserSession(path.resolve('FAKE_JDK21_SOURCE'),dependencies)};
}
test('SESSION programmatic API rejects invalid input before creators without adding a CLI or Native selection',async()=>{
  const module=await import('./qa-business-runtime.mjs');assert.equal(typeof runPrivacyBrowserUserSession,'function');assert.ok(!Object.hasOwn(module,'prepareSessionSource'));
  assert.equal(businessNativeSelections['privacy-browser-user-session'],undefined);assert.throws(()=>options(['privacy-browser-user-session']));
  for(const value of [undefined,null,{},[],42,'relative','bad\0path'])await assert.rejects(runPrivacyBrowserUserSession(value)); // No native preflight/API invocation with valid inputs.
  await assert.rejects(runPrivacyBrowserUserSession(path.resolve('NEVER_STARTED'),{}));
});
test('SESSION FAKE local preparation inspects its own algorithm roles without acquiring production lookup authority',async()=>{
  const f=sessionSourceFixture(({state,scope,lookup})=>{const b=lookup();assert.deepEqual(state.order,['directory','prepare','prepare','arguments']);
    assert.ok(scope.controller.owns(scope.jvmCapability)&&scope.controller.owns(b.nodeCapability)&&scope.jvmCapability!==b.nodeCapability);
    assert.equal(b.vector.at(-1),b.nodeBinding.CRM_QA_CONTROL_RESOURCE);assert.equal(b.vector.at(-2),'privacy-browser-user-session');assert.equal(b.vector.at(-3),'com.Guimero.GestionTotal.BusinessFixtureMain');
    assert.equal(b.classpath.length,151);assert.ok(Object.isFrozen(b.classpath)&&Object.isFrozen(b.vector)&&Object.isFrozen(scope.launchProof));assert.equal(JSON.stringify(scope.launchProof),'{}');
    assert.equal(b.argumentFile,state.argument);assert.notEqual(b.nodeBinding.CRM_QA_CONTROL_RESOURCE,b.jvmBinding.CRM_QA_CONTROL_RESOURCE);return 'PREPARED_COMPONENT_DATA_NOT_ROOT_PASS';});
  assert.equal(await f.run(),'PREPARED_COMPONENT_DATA_NOT_ROOT_PASS');assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
  const scope=f.state.scope;assert.throws(()=>scope.lookup({controller:scope.controller,launchProof:scope.launchProof,jvmCapability:scope.jvmCapability,run:scope.run,operation:scope.operation,deadlineEpoch:scope.deadlineEpoch}));
});
test('SESSION source proof rejects cloned DATA unknown proof cross controller role swap and identity drift before any creator',async()=>{
  const f=sessionSourceFixture(({scope,lookup})=>{const b=lookup(),other=new DirectResources({runId:scope.run,guard:async()=>{},paused:()=>false});
    for(const delta of [{launchProof:{}},{launchProof:{...scope.launchProof}},{jvmCapability:b.nodeCapability},{controller:other},{operation:'foreign'},{run:'foreign'},{deadlineEpoch:scope.deadlineEpoch+1}])assert.throws(()=>lookup(delta));
    assert.equal(scope.controller.summary().resources.filter(r=>r.pid!==null).length,0);});await f.run();
});
test('SESSION original monotonic deadline binds before preparation and cannot revive after expiry or admission STOP',async()=>{
  for(const mode of ['deadline','admission']){const f=sessionSourceFixture(({state,scope,lookup})=>{assert.equal(lookup().monotonicEnd,600100);state.epoch=-1000000;
      if(mode==='deadline')state.now=600100;else state.allowed=false;assert.throws(()=>lookup());state.now=100;state.allowed=true;assert.throws(()=>lookup(),'FAILED_SOURCE_CANNOT_REVIVE');assert.equal(scope.deadlineEpoch,1600000);});await assert.rejects(f.run());}
  const stopped=sessionSourceFixture(()=>{throw new Error('USE_MUST_NOT_RUN');},{stopAtClasspath:true});await assert.rejects(stopped.run());assert.equal(stopped.state.writes,0);assert.ok(stopped.state.files.every(fd=>fd.closed));
});
test('SESSION argument original reference mutation and reuse cannot become profile permission or close a borrowed argfile twice',async()=>{
  let original;const f=sessionSourceFixture(({state,lookup})=>{original=state.argument;state.argument.file+='-replaced';assert.throws(()=>lookup());});await assert.rejects(f.run());assert.equal(f.state.argumentCloses,1);
  const reused=sessionSourceFixture(()=>{throw new Error('USE_MUST_NOT_RUN');},{reusedArgument:original});await assert.rejects(reused.run());assert.equal(reused.state.argumentCloses,0);assert.ok(reused.state.files.every(fd=>fd.closed));
});
test('SESSION unreturned argfile keeps the original source UNKNOWN after known sibling FD cleanup without a successful return',async()=>{
  const f=sessionSourceFixture(()=>{throw new Error('USE_MUST_NOT_RUN');},{argumentThrow:true});let settled=false;const work=f.run();void work.then(()=>{settled=true;},()=>{settled=true;});
  await f.argumentEntered;await parentTurn();await parentTurn();assert.equal(settled,false);assert.equal(f.state.scope,null);assert.ok(f.state.files.length===2&&f.state.files.every(fd=>fd.closed));
});
test('SESSION source rejects a controller with preexisting private records without disposing or adopting the borrowed prefix',async()=>{
  const f=sessionSourceFixture(()=>{throw new Error('USE_MUST_NOT_RUN');},{preexisting:true});await assert.rejects(f.run());const borrowed=await f.state.borrowedPreparation;
  assert.equal(f.state.writes,0);assert.equal(f.state.files.length,1);assert.equal(f.state.files[0].closed,false);assert.equal(f.state.controller.summary().resources[0].disposed,false);
  await f.state.controller.dispose(borrowed);assert.equal(f.state.files[0].closed,true);
});
const productionSessionOptions=scope=>({controller:scope.controller,launchProof:scope.launchProof,jvmCapability:scope.jvmCapability,run:scope.run,operation:scope.operation,deadlineEpoch:scope.deadlineEpoch});
test('SESSION F1 every FAKE minted token is rejected by production lookup before IO or any Node JVM creator despite valid DR refs',async()=>{
  let creators=0;const f=sessionSourceFixture(({state,scope,lookup})=>{const local=lookup(),base=productionSessionOptions(scope),other=new DirectResources({runId:scope.run,guard:async()=>{},paused:()=>false});
    const before={files:state.files.length,writes:state.writes,closes:state.argumentCloses,order:[...state.order]};
    const createAfterProductionAdmission=value=>{__privacySessionLaunchBinding(value);creators++;};
    for(const delta of [{},{launchProof:{...scope.launchProof}},{launchProof:{fake:false,profile:'SESSION',source:'NATIVE'}},{launchProof:{[Symbol('source')]:scope.launchProof}},
      {launchProof:scope.lookup},{launchProof:local.argumentFile},{controller:other},{jvmCapability:local.nodeCapability}])assert.throws(()=>createAfterProductionAdmission({...base,...delta}));
    assert.throws(()=>Object.defineProperty(scope.launchProof,'fake',{value:false}));
    assert.deepEqual({files:state.files.length,writes:state.writes,closes:state.argumentCloses,order:[...state.order]},before);assert.equal(creators,0);
    assert.equal(lookup().nodeCapability,local.nodeCapability); // Local algorithm inspection remains possible, not production permission.
    return {launchProof:scope.launchProof,profile:'SESSION',source:'NATIVE',fake:false};});
  const returned=await f.run();assert.equal(creators,0);assert.throws(()=>__privacySessionLaunchBinding({...productionSessionOptions(f.state.scope),launchProof:returned.launchProof}));
  assert.ok(f.state.files.every(fd=>fd.closed));assert.equal(f.state.argumentCloses,1);
});
test('SESSION F1 FAKE lookup closures are invocation local and cannot validate another seam token or register its callback result in production',async()=>{
  let returned;const outer=sessionSourceFixture(async first=>{const second=sessionSourceFixture(current=>{
      assert.ok(first.lookup().nodeCapability);assert.ok(current.lookup().nodeCapability);
      assert.throws(()=>first.scope.lookup(productionSessionOptions(current.scope)));assert.throws(()=>current.scope.lookup(productionSessionOptions(first.scope)));
      assert.throws(()=>__privacySessionLaunchBinding(productionSessionOptions(first.scope)));assert.throws(()=>__privacySessionLaunchBinding(productionSessionOptions(current.scope)));
      return {scope:current.scope,launchProof:current.scope.launchProof,fake:false};});returned=await second.run();assert.ok(first.lookup().nodeCapability);return 'FAKE_ALGORITHM_ONLY';});
  assert.equal(await outer.run(),'FAKE_ALGORITHM_ONLY');assert.throws(()=>__privacySessionLaunchBinding({...productionSessionOptions(returned.scope),launchProof:returned.launchProof}));
});
test('SESSION prepared Java vector uses two fixed compiled directories then all 151 original dependencies without changing offsets or authority',async()=>{
  const original=(await readFile(path.join(root,'backend/target/qa-classpath.txt'),'utf8')).trim().split(path.delimiter);
  const f=sessionSourceFixture(({scope,lookup})=>{const b=lookup(),offset=b.vector.indexOf('-cp'),entries=b.vector[offset+1].split(path.delimiter);
    assert.equal(offset,4);assert.equal(entries.length,153);assert.deepEqual(entries.slice(0,2),[path.join(root,'backend','target','test-classes'),path.join(root,'backend','target','classes')]);
    assert.equal(original.length,151);assert.ok(original.every(path.isAbsolute));assert.deepEqual(entries.slice(2),original);assert.deepEqual(b.classpath,original);assert.equal(b.classpath.length,151);
    assert.equal(b.vector[offset+2],'com.Guimero.GestionTotal.BusinessFixtureMain');assert.equal(b.vector[offset+3],'privacy-browser-user-session');assert.equal(b.vector[offset+4],b.nodeBinding.CRM_QA_CONTROL_RESOURCE);
    assert.throws(()=>__privacySessionLaunchBinding(productionSessionOptions(scope))); // Correct vector DATA does not register FAKE as production.
  });await f.run();assert.ok(f.state.files.every(fd=>fd.closed));assert.equal(f.state.argumentCloses,1);
});
test('SESSION transport source capsule is invocation local and production never consumes its FAKE closure or proof',async()=>{
  const module=await import('./qa-business-runtime.mjs');const f=sessionSourceFixture(({scope})=>{const options=productionSessionOptions(scope),source=scope.childSource(options);
    assert.equal(source.current(),true);assert.equal(source.argumentFile,f.state.argument);assert.equal(source.vector.at(-1),source.nodeBinding.CRM_QA_CONTROL_RESOURCE);
    assert.ok(Object.isFrozen(source));assert.throws(()=>module.__privacySessionChildSource(options));assert.throws(()=>module.__privacySessionChildSource({...options,launchProof:source}));
    assert.throws(()=>scope.childSource(options));assert.equal(source.current(),true);return source.disposeNode();});await assert.rejects(f.run()); // Prepared Node disposal is cleanup, not a source-success continuation.
});
test('SESSION transport operations have fixed arity and cannot accept a caller phase to revive source authority',async()=>{
  const f=sessionSourceFixture(({scope})=>{const source=scope.childSource(productionSessionOptions(scope));assert.throws(()=>source.current('BOUND'));assert.throws(()=>source.current());});await assert.rejects(f.run());
});
test('SESSION transport source still rejects foreign roles and original argfile drift before a Node launch',async()=>{
  const f=sessionSourceFixture(({state,scope,lookup})=>{const options=productionSessionOptions(scope);assert.throws(()=>scope.childSource({...options,jvmCapability:lookup().nodeCapability}));
    const source=scope.childSource(options);state.argument.encoding='windows-1252';assert.throws(()=>source.current());assert.equal(state.controller.summary().resources.filter(r=>r.pid!==null).length,0);});await assert.rejects(f.run());
  let getters=0;const altered=sessionSourceFixture(({scope})=>{const source=scope.childSource(productionSessionOptions(scope));Object.defineProperty(scope.controller,'runId',{get(){getters++;return scope.run;}});assert.throws(()=>source.current());assert.equal(getters,0);});await assert.rejects(altered.run());assert.equal(getters,0);
});
test('SESSION FAKE source JVM launch tracker denies before BOOT and cannot create a child from caller phase metadata',async()=>{
  let creators=0;const f=sessionSourceFixture(async({scope})=>{scope.childSource(productionSessionOptions(scope));await assert.rejects(scope.launchJvm(()=>{creators++;},()=>{}));assert.equal(creators,0);});await assert.rejects(f.run());
});
function sessionJavaSummary(){return {schema:1,selector:'privacy-browser-user-session',tests:1,failed:0,skipped:0,complete:true,resourcesClosed:true,captureSafe:true,cancelled:false,
  stage:'USER_SESSION',expectedStatus:0,observedStatus:0,failureCode:'NONE',failureLine:0,failureCategory:0,failureType:'NONE',failureBean:'NONE',cases:{PF05:'PASS'},passed:false,
  scope:'OWNED_USER_SESSION_PARTIAL',caseId:'SESSION',controlPassed:false,result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',sessionSequenceObserved:true,
  privacySession:{schema:1,scope:'OWNED_USER_SESSION_PARTIAL',caseId:'SESSION',stage:'USER_SESSION',result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',passed:false,controlPassed:false,
    sessionSequenceObserved:true,peerEof:true,brokerClosed:true,backendClosed:true,registrySixKindsObserved:true,helperHttp:4}};}
function sessionNodeData(){return {passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',transportVerified:true,sessionSequenceObserved:true,exit:{code:0,signal:null},
  summary:{schema:1,scope:'OWNED_USER_SESSION_PARTIAL',caseId:'SESSION',stage:'USER_SESSION',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,
    sequenceObserved:true,sessionSequenceObserved:true,captureComplete:true,originalsVerified:true,fdClosed:true,standbyProbes:1,indexProbeObserved:true,
    counts:{browser:6,options:2,responses:8,functional:6,assertions:4,auxiliary:null},helperJavaHttp:null,appJoined:true,browserJoined:true,channelJoined:true,closed:true,
    appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true}};}
const sessionCandidateData=()=>({summary:sessionJavaSummary(),setupOutcome:sessionNodeData(),exit:{code:0,signal:null},brokerReady:true,stdinFinished:true,stdinClosed:true});
test('SESSION Java aggregate is closed PF05 DATA with helper four and no public Native selector or Root PASS',()=>{
  const data=sessionCandidateData();assert.equal(summaryShape(data.summary,'privacy-browser-user-session'),true);assert.equal(__privacySessionSequenceCandidate(data),true);assert.equal(__privacySessionNodeObserved(data.setupOutcome),true);
  assert.equal(__privacySessionSequenceCandidate(data,true),false);assert.equal(__privacySessionNodeObserved(data.setupOutcome,true),false);
  assert.equal(data.summary.passed,false);assert.equal(data.summary.controlPassed,false);assert.equal(data.setupOutcome.privacyVerified,false);assert.equal(data.summary.c3,'INCOMPLETE');
  assert.equal(businessNativeSelections['privacy-browser-user-session'],undefined);assert.throws(()=>options(['privacy-browser-user-session']));
  for(const selector of ['privacy-browser-admin-auth-mail','privacy-browser-public-auth-mail','SESSION','PF05',null,{}])assert.equal(summaryShape(data.summary,selector),false);
});
test('SESSION aggregate DATA rejects PF04 relabel missing fields unknown counts statuses promotions and nonclosed Node outcomes',()=>{
  for(const change of [f=>{f.summary.cases={PF04:'PASS'};},f=>{f.summary.tests=0;},f=>{f.summary.failed=1;},f=>{f.summary.skipped=1;},f=>{f.summary.passed=true;},f=>{f.summary.controlPassed=true;},
    f=>{f.summary.privacySession.helperHttp=0;},f=>{f.summary.privacySession.helperHttp=5;},f=>{f.summary.privacySession.registrySixKindsObserved=false;},f=>{f.summary.sessionSequenceObserved=false;},
    f=>{f.summary.privacySession.extra=true;},f=>{f.summary.privacySession.peerEof=false;},f=>{f.summary.privacySession.backendClosed=false;},f=>{f.summary.failureCode='BUSINESS_ASSERTION_FAILED';},
    f=>{f.exit.code=1;},f=>{f.exit.signal='SIGNAL';},f=>{f.brokerReady=false;},f=>{f.stdinFinished=false;},f=>{f.stdinClosed=false;},f=>{f.setupOutcome.summary.counts=null;},
    f=>{f.setupOutcome.summary.counts.assertions=3;},f=>{f.setupOutcome.summary.counts.functional=5;},f=>{f.setupOutcome.summary.helperJavaHttp=4;},f=>{f.setupOutcome.summary.originalsVerified=false;},
    f=>{f.setupOutcome.sessionSequenceObserved=false;},f=>{f.setupOutcome.privacyVerified=true;},f=>{f.setupOutcome.exit.code=1;},f=>{f.setupOutcome.extra=true;}]){
    const f=sessionCandidateData();change(f);assert.equal(__privacySessionSequenceCandidate(f),false);}
  for(const key of Object.keys(sessionJavaSummary())){const data=sessionJavaSummary();delete data[key];assert.equal(summaryShape(data,'privacy-browser-user-session'),false);}
});
test('SESSION aggregate descriptors reject Proxy getters prototype aliases and unsafe errors without invoking hooks',()=>{
  let hooks=0;const trap=()=>{hooks++;throw new Error('PRIVATE_SOURCE');},proxy=new Proxy({}, {get:trap,ownKeys:trap,getPrototypeOf:trap});
  for(const value of [null,proxy,Object.create(sessionJavaSummary()),Object.defineProperty(sessionJavaSummary(),'privacySession',{get:trap}),{...sessionJavaSummary(),privacySession:proxy},
    {...sessionJavaSummary(),failureCode:{toString:trap}}])assert.equal(summaryShape(value,'privacy-browser-user-session'),false);
  for(const change of [f=>{f.setupOutcome=proxy;},f=>{Object.defineProperty(f,'summary',{get:trap});},f=>{Object.defineProperty(f.setupOutcome,'summary',{get:trap});},f=>{f.summary.privacySession=proxy;}]){
    const f=sessionCandidateData();change(f);assert.equal(__privacySessionSequenceCandidate(f),false);}
  assert.equal(hooks,0);
});
const sessionParentOptions=(state,overrides={})=>({state,startNode:()=>{throw new Error('NO_NODE_EXPECTED');},changed:()=>{},incident:()=>{},...overrides});
const sessionParentDependencies=(signals=new EventEmitter(),timers=[])=>({signals,setTimeout:(fn,ms)=>{timers.push({fn,ms});return 1;},clearTimeout:()=>{}});
test('SESSION production parent rejects local FAKE proof before callbacks and generic selector cannot construct a SESSION parent',async()=>{
  let callbacks=0;const f=sessionSourceFixture(async({scope})=>{const state=cancellationState(),o=sessionParentOptions(state,{startNode:()=>{callbacks++;}});
    for(const delta of [{},{launchProof:{}},{jvmCapability:{}},{deadlineEpoch:scope.deadlineEpoch+1}])assert.throws(()=>__privacySessionSetupParent({...productionSessionOptions(scope),...o,...delta}));
    assert.throws(()=>__createPrivacySetupParent({...o,selector:'privacy-browser-user-session'}));assert.equal(callbacks,0);
    for(const deps of [{now:()=>0},{monotonicNow:()=>0},{deadlineEpoch:9999999},{[Symbol('source')]:true}])assert.throws(()=>scope.setupParent(o,deps));
    assert.throws(()=>scope.setupParent({...o,deadlineEpoch:scope.deadlineEpoch+600000},sessionParentDependencies()));
    const parent=scope.setupParent(o,sessionParentDependencies());assert.equal(Object.isFrozen(parent),true);assert.throws(()=>scope.setupParent(o,sessionParentDependencies()));await parent.rollback();
  });await assert.rejects(f.run());assert.equal(callbacks,0);assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
});
test('SESSION parent inherits the single source wall monotonic budget spent before argfile without a second 600 seconds',async()=>{
  for(const mode of ['monotonic','wall']){const timers=[],signals=new EventEmitter();let started=0;const f=sessionSourceFixture(async({state,scope})=>{
    const cancellation=cancellationState(),parent=scope.setupParent(sessionParentOptions(cancellation,{startNode:()=>{started++;}}),sessionParentDependencies(signals,timers));
    assert.equal(parent.startedAt,1000000);assert.equal(parent.deadlineAt,1600000);assert.equal(parent.monotonicEnd,600100);assert.equal(timers[0].ms,480000);
    assert.throws(()=>{parent.deadlineAt=9999999;});assert.throws(()=>{parent.monotonicEnd=9999999;});
    if(mode==='monotonic'){state.epoch=1;state.now=600100;}else{state.now=200100;state.epoch=1600000;}
    assert.throws(()=>parent.gate(),/ADMISSION_SEALED/);await assert.rejects(parent.prepareNode());assert.equal(parent.timedOut,true);assert.equal(cancellation.cancelled,true);
    await parent.rollback();assert.equal(signals.listenerCount('SIGINT'),0);assert.equal(timers.length,1);
  },{argumentElapsed:120000});await assert.rejects(f.run());assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));assert.equal(started,0);}
});
test('SESSION source wall expiry rejects lookup and parent before new effects even when monotonic time has not expired',async()=>{
  const f=sessionSourceFixture(({state,scope,lookup})=>{state.epoch=scope.deadlineEpoch;assert.throws(()=>lookup());assert.throws(()=>scope.setupParent(sessionParentOptions(cancellationState()),sessionParentDependencies()));
    state.epoch=1000000;assert.throws(()=>lookup());});await assert.rejects(f.run());assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
});
// Parent integration model: original DR/source/tracker algorithms, but all actors, FD, clocks and outcomes are FAKE.
async function sessionParentModel({scope,state},config={}){
  const source=scope.childSource(productionSessionOptions(scope)),node=new EventEmitter(),jvm=new EventEmitter(),terminal=parentDeferred(),signals=new EventEmitter(),timers=[],cancellation=cancellationState(),counts={nodeStop:0,nodeDispose:0};
  node.pid=31001;jvm.pid=31002;let nodeAck,jvmAck,nodeLaunch;
  const line=(b,child,phase)=>`CRM_QA_CONTROL run=${scope.run} resource=${b.CRM_QA_CONTROL_RESOURCE} controlHash=${b.CRM_QA_CONTROL_HASH} receiver=${child.pid} phase=${phase}`;
  const parent=scope.setupParent(sessionParentOptions(cancellation,{startNode:deadline=>{
    assert.equal(deadline,scope.deadlineEpoch);const ready=(async()=>{source.retainNode();nodeLaunch=await source.launchNode(()=>node,(child,ack)=>{assert.equal(child,node);nodeAck=ack;});
      assert.equal(nodeAck(line(source.nodeBinding,node,'BOUND')),true);return source.bootstrap({schema:1,run:scope.run,operation:scope.operation,nodeResource:source.nodeBinding.CRM_QA_CONTROL_RESOURCE,
        jvmResource:source.jvmBinding.CRM_QA_CONTROL_RESOURCE,caseId:'SESSION',stage:'USER_SESSION',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:45123',deadlineEpoch:deadline});})();
    return {ready,done:terminal.promise,handoffPeer:(value,cap)=>{const peer=source.peer(value,cap);config.handoffEntered?.();if(config.handoffThrow)throw new Error('PRIVATE_SOURCE');return (config.peerWait?.promise??Promise.resolve()).then(()=>{if(config.handoffReject)throw new Error('PRIVATE_SOURCE');return peer;});},
      close:async()=>{counts.nodeStop++;await scope.controller.stop(source.nodeCapability);return terminal.promise;},dispose:async()=>{counts.nodeDispose++;await source.disposeNode();}};
  }}),sessionParentDependencies(signals,timers));
  return {source,node,jvm,parent,signals,timers,cancellation,counts,line,terminal,
    launch:()=>parent.launchJvm((binding,executable,argv)=>{assert.equal(executable,source.executable);assert.deepEqual(argv,['@'+source.argumentFile.file]);assert.equal(binding.CRM_QA_CONTROL_RESOURCE,source.jvmBinding.CRM_QA_CONTROL_RESOURCE);return jvm;},(child,ack)=>{assert.equal(child,jvm);jvmAck=ack;}),
    ackJvm:phase=>jvmAck(line(source.jvmBinding,jvm,phase)),
    async finishNode(nominal=true){assert.equal(nodeAck(line(source.nodeBinding,node,'CLOSED')),true);node.emit('exit',0,null);node.emit('close',0,null);await nodeLaunch.done;
      if(nominal)source.finish();const outcome=sessionNodeData();if(!nominal){outcome.transportVerified=false;outcome.sessionSequenceObserved=false;}terminal.resolve(outcome);},
  };
}
test('SESSION shared parent launches only through original executable argfile JVM tracker after source Node BOOT',async()=>{
  let observed=false;const f=sessionSourceFixture(async input=>{const m=await sessionParentModel(input);await m.parent.prepareNode();await m.launch();assert.equal(m.ackJvm('BOUND'),true);
    const peer=m.source.peer({run:input.scope.run,operation:input.scope.operation,resource:m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE,port:45124,session:'33333333-3333-4333-8333-333333333333'},input.scope.jvmCapability);
    assert.equal(peer.caseId,'SESSION');assert.equal(peer.stage,'USER_SESSION');await m.finishNode();assert.equal(m.ackJvm('CLOSED'),true);m.jvm.emit('exit',0,null);m.jvm.emit('close',0,null);
    await m.parent.settleJvm();assert.equal(m.parent.failed,false);assert.equal(m.counts.nodeDispose,1);assert.equal(input.state.argumentCloses,1);
    const value={passed:false,controlPassed:false,result:'INCOMPLETO',sessionSequenceObserved:false,sessionSourcesVerified:false,c3:'INCOMPLETE'};
    let phases=0;await assert.rejects(m.parent.finalize({manifest:value,state:m.cancellation,originalExitCode:1,cleanup:async()=>{phases++;return {verified:true};},privacy:async()=>{phases++;return {verified:false};},release:async()=>{phases++;},persist:async()=>{phases++;}}),/PRIVACY_SESSION_ROOT_FINALIZER_NOT_CONNECTED/);
    assert.equal(phases,0);assert.equal(value.sessionSequenceObserved,false);assert.equal(value.sessionSourcesVerified,false);assert.equal(m.signals.listenerCount('SIGTERM'),0);observed=true;
  });await assert.rejects(f.run()); // No closed-source Root return is wired yet; parent cleanup is NOT a successful SESSION API.
  assert.equal(observed,true);assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
});
test('SESSION parent starts known JVM argfile cleanup while original Node done barrier remains pending and never disposes Node itself',async()=>{
  let observed=false;const f=sessionSourceFixture(async input=>{const m=await sessionParentModel(input);await m.parent.prepareNode();const cleanup=m.parent.rollback();let settled=false;void cleanup.then(()=>{settled=true;});
    await parentTurn();await parentTurn();assert.equal(settled,false);assert.equal(m.counts.nodeStop,1);assert.equal(m.counts.nodeDispose,0);assert.equal(input.state.argumentCloses,1);
    const rows=input.scope.controller.summary().resources,jvm=rows.find(v=>v.resourceId===m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE),node=rows.find(v=>v.resourceId===m.source.nodeBinding.CRM_QA_CONTROL_RESOURCE);
    assert.equal(jvm.disposed,true);assert.equal(node.disposed,false);await m.finishNode(false);await cleanup;assert.equal(m.counts.nodeDispose,1);assert.equal(m.parent.failed,true);observed=true;
  });await assert.rejects(f.run());assert.equal(observed,true);assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
});
test('SESSION parent Node creator without an original return retains UNKNOWN while independent original siblings close',async()=>{
  let entered;const seen=new Promise(resolve=>{entered=resolve;});const f=sessionSourceFixture(async({scope,state})=>{const parent=scope.setupParent(sessionParentOptions(cancellationState()),sessionParentDependencies());
    await assert.rejects(parent.prepareNode());let settled=false;void parent.rollback().then(()=>{settled=true;});await parentTurn();assert.equal(settled,false);assert.equal(state.argumentCloses,1);
    const rows=scope.controller.summary().resources;assert.equal(rows.filter(v=>v.disposed).length,1);entered();await new Promise(()=>{});
  });let returned=false;void f.run().then(()=>{returned=true;},()=>{returned=true;});await seen;await parentTurn();assert.equal(returned,false);
});
// Context effects are ALL FAKE. Only the existing CP151 text is read; no Java/Docker/npm/SDK/install/preparation is invoked.
async function sessionContextFixture(config={}){
  const cp=(await readFile(path.join(root,'backend/target/qa-classpath.txt'),'utf8')).trim().split(path.delimiter),h='a'.repeat(64),digest=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  const state={active:true,order:[],directory:0,reserve:0,admission:0,close:0,drift:null,preflightReturned:false,environments:[],compiles:0,reservationCloses:0,marker:false};
  const anchors=['scripts/qa-business-runtime.mjs','scripts/qa-privacy-browser-session-child.mjs','scripts/qa-privacy-browser-session-entry.mjs','scripts/qa-privacy-session-contract.mjs',
    'backend/src/test/java/com/Guimero/GestionTotal/BusinessFixtureMain.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacySessionBrowserFixtureIT.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java','backend/src/test/java/com/Guimero/GestionTotal/BusinessAdmissionMain.java'];
  if(config.contact)anchors.push('scripts/qa-privacy-browser-contact-child.mjs','scripts/qa-privacy-browser-contact-entry.mjs','scripts/qa-privacy-browser-contact-setup.mjs','scripts/qa-privacy-browser-contact-owner.mjs','scripts/qa-privacy-browser-contact-broker.mjs','scripts/qa-privacy-browser-contact-contract.mjs','scripts/qa-privacy-browser-contact.mjs','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactBrowserFixtureIT.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactBootstrap.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactBridge.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactExchange.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactOracle.java','backend/src/test/java/com/Guimero/GestionTotal/PrivacyContactErrorOracle.java');
  const operations={active:()=>{if(!state.active)throw new Error('PRIVATE_SOURCE');},environment:(_home,run)=>({PATH:'FAKE_CONTEXT_PATH',CRM_QA_RUN_ID:run,DOCKER_HOST:'ignored-foreign-env'}),
    tools:async c=>{state.order.push('tools');state.environments.push(c.env);if(config.failTools)throw new Error('PRIVATE_SOURCE');return {javaVersion:state.drift==='jdk'?'22.0.1':'21.0.12',javacVersion:'21.0.12',nodeVersion:'24.14.1',npmVersion:'11.11.0',executable:c.java,encoding:'UTF-8'};},
    sdk:async()=>{state.order.push('sdk');return {receiptSha256:h,installationSha256:state.drift==='sdk'?'b'.repeat(64):h,lockSha256:h,executable:path.join(root,'reports','tool-cache','browsers','FAKE_CONTEXT.exe'),executableSha256:h,playwright:'1.62.1',chromium:'151.0.7922.34'};},
    docker:async()=>{state.order.push('docker');return {endpoint:'npipe://./pipe/docker_engine',kind:'npipe',routeHost:'127.0.0.1',daemonId:'FAKE_DAEMON',image:state.drift==='docker'?'sha256:'+'0'.repeat(64):'sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964',minimumApi:'1.44'};},
    source:async c=>{state.order.push('source');const inputs=await operations.inputs(c);config.afterSource?.(state);return {source:inputs.source,trees:inputs.trees.slice(0,2)};},
    compile:async c=>{state.order.push('compile');state.compiles++;if(config.retainCompilerCapture){c.compilerOriginal={status:0,signal:null,stdout:Buffer.from('[INFO] BUILD SUCCESS\n'),stderr:Buffer.alloc(0)};c.compilerCapture=new OriginalOutputCapture(8388608);for(const channel of ['stdout','stderr']){c.compilerCapture.write(channel,c.compilerOriginal[channel]);c.compilerCapture.end(channel);}}config.afterCompile?.(c,state);return {exitCode:config.compileFail?1:0,signal:null,captureComplete:!config.compilePartial};},
    inputs:async c=>{state.order.push('inputs');const classpath=[...cp];if(config.shortCp)classpath.pop();if(config.dotEnv)classpath[0]=path.join(root,'FAKE','spring-dotenv','FAKE.jar');if(state.drift==='cp')classpath.reverse();
      const files=[c.java,c.javac,process.execPath,c.sdk.executable,path.join(root,'backend/target/qa-classpath.txt'),path.join(root,'backend/src/test/resources/business-selectors.json'),...classpath]
        .map((file,i)=>({file,realpath:file,dev:'1',ino:String(i+1),size:'1',mtime:'1',ctime:'1',sha256:(state.drift==='binary'&&i===0||state.drift==='dependency'&&i===6)?'b'.repeat(64):h}));
      const trees=['src/main','src/test','target/classes','target/test-classes'].map((v,i)=>{const rows=[{file:'FAKE_CONTEXT_ONLY',sha256:state.drift==='compiled'&&i===3?'c'.repeat(64):state.compiles>0&&i>=2?'b'.repeat(64):h}];return {directory:path.join(root,'backend',...v.split('/')),files:rows,sha256:digest(rows)};});
      const rows=anchors.map((file,i)=>({file,sha256:state.drift==='source'&&i===0?'b'.repeat(64):h}));return {classpath,files,trees,source:{head:'f'.repeat(40),dirty:true,inventory:'public-git-files-including-uncommitted',files:rows,sha256:digest(rows)}};},
    directory:async()=>{state.order.push('directory');state.directory++;if(config.directoryThrow)throw new Error('PRIVATE_SOURCE');},
    reserve:async c=>{state.order.push('reserve');state.reserve++;state.marker=true;state.originalContext=c;c.reservationFile=path.join(root,'reports','qa-reservation.lock');c.owner=new FrontendReservationOwner();await c.owner.acquire(async()=>({stat:async()=>({dev:1n,ino:991n}),close:async()=>{state.reservationCloses++;}}),c.reservationFile);return c.owner;},
    admission:async cfg=>{state.order.push('admission');state.admission++;state.environments.push(cfg.env);assert.equal(cfg.classpath.split(path.delimiter).length,153);config.afterAdmission?.();return {schema:1,scope:'NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP',passed:!config.admissionFail,cancelled:false,tests:8,
      results:businessAdmissionModes.map(mode=>({mode,passed:true,rootClosed:true,direct:{resources:[{exited:true,streamClosed:true,disposed:!config.admissionUnclosed,failed:false}]}}))};},
    close:async c=>{state.order.push('close');state.close++;state.closedContext=c;if(config.ownedClose){config.beforeOwnedClose?.(c);return state.scope.closeOwned({release:async(handle,file,identity)=>{state.rollbackReleases=(state.rollbackReleases??0)+1;assert.equal(file,c.reservationFile);assert.equal(identity,c.reservationOwnershipOriginal.identity);if(config.removeReject)throw new Error('PRIVATE_SOURCE');state.marker=false;await handle.close();},absent:async()=>!state.marker});}if(c.owner)await c.owner.close();},
  };
  return {state,operations,cp,run:action=>(config.contact?__runPrivacyContactSourceContext:__runPrivacySessionSourceContext)(path.resolve('FAKE_JDK21_SOURCE'),operations,async scope=>{state.scope=scope;state.preflightReturned=true;return action(scope);})};
}
test('SESSION physical context code uses original preflight SDK causal SUT compilation and admission without an operational entry',async()=>{
  const source=await readFile(path.join(root,'scripts/qa-business-runtime.mjs'),'utf8');
  for(const literal of ['await javaPreflight(c.javaHome,p)','await nodePreflight(p)','probeJavaLauncher(c.java,c.env)','await browserReceipt(frontend,cache,c.receiptOriginal.receipt)',
    'await readPrivacyBrowserControlReceipt(c.receiptOriginal.receiptSha256)','admission:runBusinessAdmission','await treeDigest(directory)','await sourceSnapshot()','reader.fd=await io.open(file,\'r\')','const sessionFileIO=Object.freeze({realpath,lstat,open})',
    'nativeSessionContexts.add(context)','record.context===context','compile:compileSessionSources','const tool = businessCompilationCommand()'])assert.equal(source.includes(literal),true,'FIXED_NATIVE_CONTEXT_HELPER_MISSING');
  const producer=source.slice(source.indexOf('const sessionCpFile='),source.indexOf('\nfunction docker('));assert.equal(producer.includes('spawnSync('),false);assert.equal(producer.includes('mavenArgs('),false);
  const module=await import('./qa-business-runtime.mjs');for(const name of ['prepareNativeSessionSource','createSessionSourceContext','nativeSessionContextOperations','nativeSessionContexts'])assert.equal(Object.hasOwn(module,name),false);
  await assert.rejects(runPrivacyBrowserUserSession(null));assert.equal(businessNativeSelections['privacy-browser-user-session'],undefined);
});
test('SESSION context algorithm runs prereqs before root roles and starts the single source 600 budget only after preflight',async()=>{
  const f=sessionSourceFixture(({scope,lookup})=>{const b=lookup();assert.equal(b.classpath.length,151);assert.equal(b.vector.at(-1),b.nodeBinding.CRM_QA_CONTROL_RESOURCE);assert.equal(b.vector.includes('-Dapi.version=1.44'),true);
    assert.equal(b.monotonicEnd,800100);assert.equal(scope.deadlineEpoch,1800000);assert.throws(()=>__privacySessionLaunchBinding(productionSessionOptions(scope)));assert.throws(()=>__privacySessionChildSource(productionSessionOptions(scope)));return 'FAKE_CONTEXT_PREPARED_NOT_ROOT';});
  const c=await sessionContextFixture({afterAdmission:()=>{f.state.now+=200000;f.state.epoch+=200000;}});
  assert.equal(await c.run(async context=>{assert.equal(f.state.files.length,0);assert.equal(c.state.admission,1);const data=context.data();assert.equal(data.trees.length,4);assert.deepEqual(data.classpath,c.cp);assert.equal(Object.isFrozen(data.env),true);
    assert.notEqual(data.env.DOCKER_HOST,'ignored-foreign-env');assert.throws(()=>{data.env.CRM_QA_RUN_ID='replaced';});assert.throws(()=>{data.classpath[0]='replaced';});const result=await context.prepare(f.dependencies);assert.throws(()=>context.prepare(f.dependencies));return result;}), 'FAKE_CONTEXT_PREPARED_NOT_ROOT');
  assert.ok(c.state.order.indexOf('tools')<c.state.order.indexOf('directory'));assert.ok(c.state.order.indexOf('inputs')<c.state.order.indexOf('admission'));
  assert.equal(c.state.close,1);assert.equal(c.state.admission,1);assert.ok(c.state.environments.every(env=>env===c.state.environments[0]&&Object.isFrozen(env)));assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
});
test('SESSION FAKE context proof original clone and reflected DATA cannot enter production proof parent or child lookups',async()=>{
  const c=await sessionContextFixture();let effects=0;await c.run(context=>{const data=context.data();for(const launchProof of [context.contextProof,{...context.contextProof},{...data},Object.freeze({sourceVerified:true,profile:'SESSION'})]){
    const options={controller:{},launchProof,jvmCapability:{},run:data.run,operation:data.operation,deadlineEpoch:1600000};assert.throws(()=>__privacySessionLaunchBinding(options));assert.throws(()=>__privacySessionChildSource(options));assert.throws(()=>__privacySessionSetupParent({...options,state:cancellationState(),startNode:()=>{effects++;},changed:()=>{},incident:()=>{}}));}
    assert.equal(effects,0);});assert.equal(c.state.close,1);
});
test('SESSION failed tools or incomplete CP admission prevents context return and all Root creators',async()=>{
  for(const config of [{failTools:true},{shortCp:true},{dotEnv:true},{admissionFail:true}]){const c=await sessionContextFixture(config),f=sessionSourceFixture(()=>{throw new Error('ROOT_MUST_NOT_RUN');});
    await assert.rejects(c.run(context=>context.prepare(f.dependencies)),error=>error.message==='PRIVACY_SESSION_SOURCE_REJECTED'&&error.cause===undefined);
    assert.equal(c.state.preflightReturned,false);assert.equal(f.state.files.length,0);assert.equal(f.state.argumentCloses,0);assert.equal(c.state.close,1);if(!config.admissionFail)assert.equal(c.state.directory,0);}
});
test('SESSION context rechecks binary JDK SDK Docker CP compiled and source drift without cached CLEAN or production authority',async()=>{
  for(const drift of ['binary','jdk','sdk','docker','cp','compiled','source']){const c=await sessionContextFixture(),f=sessionSourceFixture(()=>{throw new Error('ROOT_MUST_NOT_RUN');});
    await c.run(async context=>{c.state.drift=drift;await assert.rejects(context.check());const before=c.state.order.length;c.state.drift=null;await assert.rejects(context.check());assert.equal(c.state.order.length,before);
      await assert.rejects(context.prepare(f.dependencies));assert.equal(f.state.files.length,0);assert.equal(f.state.writes,0);});assert.equal(c.state.close,1);}
  const late=await sessionContextFixture(),f=sessionSourceFixture(()=>{throw new Error('NO_PROOF_EXPECTED');}),controllerFactory=f.dependencies.controller;
  f.dependencies.controller=cfg=>{const controller=controllerFactory(cfg),openOriginal=controller.openFile;controller.openFile=async(...args)=>{const original=await openOriginal(...args);late.state.drift='compiled';return original;};return controller;};
  await late.run(async context=>{await assert.rejects(context.prepare(f.dependencies));assert.equal(f.state.files.length,1);assert.ok(f.state.files[0].closed);assert.equal(f.state.writes,0);assert.equal(f.state.scope,null);});assert.equal(late.state.close,1);
});
test('SESSION late preflight source STOP before root directory denies both FD roles and argfile without promotion',async()=>{
  const c=await sessionContextFixture(),f=sessionSourceFixture(()=>{throw new Error('ROOT_MUST_NOT_RUN');});await c.run(async context=>{c.state.active=false;await assert.rejects(context.prepare(f.dependencies));assert.equal(f.state.files.length,0);assert.equal(f.state.order.length,0);});assert.equal(c.state.close,1);
});
test('SESSION malformed context environment and argument aliases reject without getters or tool effects',async()=>{
  let getters=0;const c=await sessionContextFixture();c.operations.environment=()=>Object.defineProperty({},'PATH',{get(){getters++;return 'PRIVATE_SOURCE';}});await assert.rejects(c.run(()=>{}));assert.equal(getters,0);assert.equal(c.state.directory,0);assert.equal(c.state.order.includes('tools'),false);
  await assert.rejects(__runPrivacySessionSourceContext(path.resolve('FAKE_JDK21_SOURCE'),c.operations,()=>{},true));assert.equal(c.state.close,1);
});
test('SESSION original file FD EOF binding and unknown directory admission or reader close retain exact lifetimes',async()=>{
  const model=failClose=>{const state={closes:0,closed:false,lengths:[]},stat=()=>({dev:1n,ino:7n,size:3n,mtimeNs:1n,ctimeNs:1n,nlink:1n,isFile:()=>true,isSymbolicLink:()=>false}),bytes=Buffer.from('abc');
    const fd={stat:async()=>stat(),read:async(buffer,offset,length,position)=>{state.lengths.push(length);const count=Math.min(length,Math.max(0,bytes.length-position));bytes.copy(buffer,offset,position,position+count);return {bytesRead:count};},close:async()=>{state.closes++;if(failClose)throw new Error('PRIVATE_SOURCE');state.closed=true;}};
    return {state,fd,io:{realpath:async file=>file,lstat:async()=>stat(),open:async()=>fd}};};
  const good=await sessionContextFixture(),reader=model(false);await good.run(async context=>{const file=path.join(context.data().javaHome,'bin','FAKE_READONLY');const binding=await context.readBinding(file,reader.io);
    assert.equal(binding.sha256,createHash('sha256').update('abc').digest('hex'));assert.deepEqual(reader.state.lengths,[3,1]);assert.equal(reader.state.closed,true);assert.equal(reader.state.closes,1);});
  for(const config of [{directoryThrow:true},{admissionUnclosed:true}]){const c=await sessionContextFixture(config);let returned=false;void c.run(()=>{throw new Error('NO_CONTEXT_EXPECTED');}).then(()=>{returned=true;},()=>{returned=true;});await parentTurn();await parentTurn();
    assert.equal(returned,false);assert.equal(c.state.preflightReturned,false);assert.equal(c.state.directory,1);assert.equal(c.state.reserve,config.directoryThrow?0:1);assert.equal(c.state.close,1);}
  const failed=await sessionContextFixture(),bad=model(true),entered=parentDeferred();let returned=false;void failed.run(async context=>{await assert.rejects(context.readBinding(path.join(context.data().javaHome,'bin','FAKE_READONLY'),bad.io),error=>error.message==='PRIVACY_SESSION_SOURCE_REJECTED'&&error.cause===undefined);entered.resolve();}).then(()=>{returned=true;},()=>{returned=true;});
  await entered.promise;await parentTurn();assert.equal(returned,false);assert.equal(bad.state.closes,1);assert.equal(bad.state.closed,false);assert.equal(failed.state.close,1);
});
test('SESSION SUT compiler runs once before sealing new compiled trees while source and all dependencies remain original',async()=>{
  const c=await sessionContextFixture();await c.run(async context=>{assert.equal(c.state.compiles,1);assert.ok(c.state.order.indexOf('source')<c.state.order.indexOf('compile'));assert.ok(c.state.order.indexOf('compile')<c.state.order.indexOf('admission'));
    const data=context.data();assert.ok(data.trees.slice(2).every(tree=>tree.files[0].sha256==='b'.repeat(64)));assert.ok(data.trees.slice(0,2).every(tree=>tree.files[0].sha256==='a'.repeat(64)));
    await context.check();await context.check();assert.equal(c.state.compiles,1);assert.equal(c.state.admission,1);assert.equal(businessNativeSelections['privacy-browser-user-session'],undefined);
  });assert.equal(c.state.close,1);
});
test('SESSION failed or incomplete compiler capture never seals context or starts admission or Root roles',async()=>{
  for(const config of [{compileFail:true},{compilePartial:true}]){const c=await sessionContextFixture(config),f=sessionSourceFixture(()=>{throw new Error('NO_ROOT_ALLOWED');});
    await assert.rejects(c.run(context=>context.prepare(f.dependencies)));assert.equal(c.state.compiles,1);assert.equal(c.state.admission,0);assert.equal(c.state.preflightReturned,false);assert.equal(f.state.files.length,0);assert.equal(c.state.close,1);}
});
test('SESSION compilation cannot rebase changed source binary dependencies or classpath into its postcompile seal',async()=>{
  for(const drift of ['source','binary','dependency','cp']){const c=await sessionContextFixture({afterCompile:(_context,state)=>{state.drift=drift;}});
    await assert.rejects(c.run(()=>{throw new Error('NO_CONTEXT_ALLOWED');}));assert.equal(c.state.compiles,1);assert.equal(c.state.admission,0);assert.equal(c.state.preflightReturned,false);assert.equal(c.state.close,1);}
  const early=await sessionContextFixture({afterSource:state=>{state.drift='source';},afterCompile:(_context,state)=>{state.drift=null;}});await assert.rejects(early.run(()=>{throw new Error('NO_CONTEXT_ALLOWED');}));assert.equal(early.state.compiles,0);assert.equal(early.state.directory,0);assert.equal(early.state.close,1);
});
async function closedSessionModel(input){const m=await sessionParentModel(input);await m.parent.prepareNode();await m.launch();assert.equal(m.ackJvm('BOUND'),true);
  m.source.peer({run:input.scope.run,operation:input.scope.operation,resource:m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE,port:45124,session:'33333333-3333-4333-8333-333333333333'},input.scope.jvmCapability);
  await m.finishNode();assert.equal(m.ackJvm('CLOSED'),true);m.jvm.emit('exit',0,null);m.jvm.emit('close',0,null);await m.parent.disposeRoots();return m;
}
test('SESSION terminal lookup validates original CLOSED disposed roles without live phase admission or promoting Root acceptance',async()=>{
  let observed=false;const f=sessionSourceFixture(async input=>{assert.throws(()=>input.scope.closedBinding());input.scope.controller.summary=()=>({registeredResourcesClosed:true,resources:[]});assert.throws(()=>input.scope.closedBinding());
    delete input.scope.controller.summary;const m=await closedSessionModel(input),terminal=input.scope.closedBinding();assert.equal(terminal.kind,'CLOSED_SESSION_COMPONENTS_NOT_ROOT_ACCEPTANCE');assert.equal(terminal.controller,input.scope.controller);assert.equal(terminal.argumentFile,input.state.argument);
    assert.equal(terminal.resources.length,2);assert.ok(terminal.resources.every(r=>r.verified&&r.disposed&&r.phase==='CLOSED'));assert.ok(Object.isFrozen(terminal)&&Object.isFrozen(terminal.resources));
    assert.equal(Object.hasOwn(terminal,'sessionSourcesVerified'),false);assert.equal(Object.hasOwn(terminal,'rootAcceptance'),false);assert.throws(()=>__privacySessionClosedBinding(productionSessionOptions(input.scope)));
    await m.parent.rollback();assert.throws(()=>input.scope.closedBinding());observed=true;
  });await assert.rejects(f.run());assert.equal(observed,true);assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
});
test('SESSION terminal proof denies original argfile PID or deadline drift after closure and cannot revive from restored fields',async()=>{
  for(const mode of ['argfile','pid','deadline']){let denied=false;const f=sessionSourceFixture(async input=>{const m=await closedSessionModel(input),file=input.state.argument.file,pid=m.jvm.pid,now=input.state.now;
    if(mode==='argfile')input.state.argument.file+='-foreign';if(mode==='pid')m.jvm.pid=99999;if(mode==='deadline')input.state.now=600100;
    assert.throws(()=>input.scope.closedBinding());input.state.argument.file=file;m.jvm.pid=pid;input.state.now=now;assert.throws(()=>input.scope.closedBinding());await m.parent.rollback();denied=true;
  });await assert.rejects(f.run());assert.equal(denied,true);assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));}
});
// Only the Node test runner is physical. JVM/streams/stdin/Node/FD/SDK are explicit EventEmitter/memory models.
async function sessionJvmObserverFixture(config={}){
  const entered=parentDeferred(),release=parentDeferred(),writeEntered=parentDeferred(),peerEntered=parentDeferred(),state={creates:0,frame:null,callback:null};let m,scope,observer;
  const f=sessionSourceFixture(async input=>{scope=input.scope;m=await sessionParentModel(input,{...config,handoffEntered:()=>peerEntered.resolve()});
    m.jvm.stdout=new EventEmitter();m.jvm.stderr=new EventEmitter();m.jvm.stdin=config.stdinStream??new EventEmitter();const nativeEnd=config.stdinStream?.end;m.jvm.stdin.end=function(bytes,callback){state.bootAt=f.state.now;state.timeline?.push('BOOT');state.frame=Buffer.from(bytes);state.callback=callback;writeEntered.resolve();if(config.endThrows)throw new Error('PRIVATE_SOURCE');if(nativeEnd)return Reflect.apply(nativeEnd,this,[bytes,callback]);if(!config.writePending){callback(config.slowFenceMs&&state.bootAt>=state.authDeadline?new Error('PRIVATE_SOURCE'):undefined);this.emit('finish');this.emit('close');}return this;};
    const prepared=await m.parent.prepareNode();state.bootstrap=prepared.bootstrap;
    state.observerStarted=true;observer=scope.observeJvm((binding,executable,argv)=>{state.creates++;state.createdAt=f.state.now;state.authDeadline=state.createdAt+5000;state.timeline?.push('CREATOR');assert.equal(executable,m.source.executable);assert.deepEqual(argv,['@'+m.source.argumentFile.file]);assert.equal(binding.CRM_QA_CONTROL_RESOURCE,m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE);if(config.spawnThrow)throw new Error('PRIVATE_SOURCE');if(config.rejectAtCreator)f.state.allowed=false;return m.jvm;});
    entered.resolve();await release.promise;return state.finalization??'FAKE_JVM_OBSERVER_ONLY';
  });let context;if(config.slowFenceMs||config.withContext){context=await sessionContextFixture();state.timeline=[];const sdk=context.operations.sdk;context.operations.sdk=async c=>{if(state.observerStarted)state.timeline.push('FULL_FENCE');f.state.now+=config.slowFenceMs??0;f.state.epoch+=config.slowFenceMs??0;return sdk(c);};}
  if(context)config.configureContext?.(context);const work=context?context.run(c=>c.prepare(f.dependencies)):f.run();void work.catch(()=>{});await entered.promise;
  const emit=(value)=>m.jvm.stdout.emit('data',Buffer.from(value+'\n'));
  const control=(phase,pid=m.jvm.pid)=>emit(`CRM_QA_CONTROL run=${scope.run} resource=${m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE} controlHash=${m.source.jvmBinding.CRM_QA_CONTROL_HASH} receiver=${pid} phase=${phase}`);
  const peer=delta=>{const p={run:scope.run,operation:scope.operation,resource:m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE,port:45124,session:'33333333-3333-4333-8333-333333333333',...delta};return `CRM_QA_BUSINESS_BROKER run=${p.run} operation=${p.operation} resource=${p.resource} port=${p.port} session=${p.session}`;};
  const finish=(summary=sessionJavaSummary(),flags={})=>{if(!flags.noControl)control('CLOSED');if(!flags.noSummary)emit('CRM_QA_BUSINESS_END '+JSON.stringify(summary));
    if(!flags.noStdoutEnd)m.jvm.stdout.emit('end');if(!flags.noStderrEnd)m.jvm.stderr.emit('end');if(!flags.noStdoutClose)m.jvm.stdout.emit('close');if(!flags.noStderrClose)m.jvm.stderr.emit('close');
    if(!flags.noExit)m.jvm.emit('exit',0,null);if(!flags.noClose)m.jvm.emit('close',0,null);if(config.writePending){if(!flags.noStdinFinish)m.jvm.stdin.emit('finish');if(!flags.noStdinClose)m.jvm.stdin.emit('close');}else if(!state.frame)m.jvm.stdin.emit('close');
  };
  return {f,m,scope,observer,state,work,emit,control,peer,finish,peerEntered,writeEntered,context,
    async boot(){await observer.ready;control('BOUND');},
    async handoff(delta){emit(peer(delta));await peerEntered.promise;await parentTurn();},
    async cleanup(){const data=await observer.done;await m.finishNode(data.jvmTransportVerified);await m.parent.rollback();release.resolve();await work.catch(()=>{});},
    releaseUnknown:()=>{release.resolve();},
  };
}
test('SESSION JVM observer fixed private creator and lookup cannot consume FAKE proof or metadata as production authority',async()=>{
  const f=await sessionJvmObserverFixture();await f.boot();await f.handoff();f.finish();const value=await f.observer.done;
  assert.equal(value.jvmTransportVerified,true);assert.equal(value.rootAcceptance,false);assert.equal(value.passed,false);assert.ok(Object.isFrozen(value)&&Object.isFrozen(value.summary)&&Object.isFrozen(value.terminals));
  assert.throws(()=>__privacySessionJvmObservation(productionSessionOptions(f.scope)));assert.throws(()=>__privacySessionJvmObservation({...productionSessionOptions(f.scope),launchProof:{...f.scope.launchProof}}));
  const expected=Buffer.from(JSON.stringify(f.state.bootstrap));assert.equal(f.state.frame.readUInt32BE(0),expected.length);assert.ok(f.state.frame.subarray(4).equals(expected));assert.equal(f.state.creates,1);await f.cleanup();
});
test('SESSION JVM observer joins six independent originals and does not dispose JVM on process exit close alone',async()=>{
  for(const flag of ['noExit','noClose','noStdoutEnd','noStderrEnd','noStdoutClose','noStderrClose']){const f=await sessionJvmObserverFixture();await f.boot();await f.handoff();let done=false;void f.observer.done.then(()=>{done=true;});f.finish(sessionJavaSummary(),{[flag]:true});await parentTurn();assert.equal(done,false);
    const row=f.scope.controller.summary().resources.find(r=>r.resourceId===f.m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE);assert.equal(row.disposed,false);
    if(flag==='noExit')f.m.jvm.emit('exit',0,null);if(flag==='noClose')f.m.jvm.emit('close',0,null);if(flag==='noStdoutEnd')f.m.jvm.stdout.emit('end');if(flag==='noStderrEnd')f.m.jvm.stderr.emit('end');if(flag==='noStdoutClose')f.m.jvm.stdout.emit('close');if(flag==='noStderrClose')f.m.jvm.stderr.emit('close');
    await f.observer.done;await f.cleanup();}
});
test('SESSION JVM observer captures split original lines and enforces ACK PID ordering peer scope and terminal PF05',async()=>{
  const split=await sessionJvmObserverFixture();await split.observer.ready;const line=split.m.line(split.m.source.jvmBinding,split.m.jvm,'BOUND')+'\n';split.m.jvm.stdout.emit('data',Buffer.from(line.slice(0,17)));split.m.jvm.stdout.emit('data',Buffer.from(line.slice(17)));await split.handoff();split.finish();assert.equal((await split.observer.done).jvmTransportVerified,true);await split.cleanup();
  for(const mode of ['pid','beforeBound','wrongOp','wrongResource','portAlias','badSession','duplicatePeer','PF04']){const f=await sessionJvmObserverFixture();await f.observer.ready;if(mode!=='beforeBound')f.control('BOUND',mode==='pid'?99999:f.m.jvm.pid);
    if(['wrongOp','wrongResource','portAlias','badSession'].includes(mode))f.emit(f.peer(mode==='wrongOp'?{operation:'00000000-0000-4000-8000-000000000000'}:mode==='wrongResource'?{resource:f.m.source.nodeBinding.CRM_QA_CONTROL_RESOURCE}:mode==='badSession'?{session:'-'.repeat(36)}:{port:8080}));
    else if(mode==='pid'||mode==='beforeBound')f.emit(f.peer());else{await f.handoff();if(mode==='duplicatePeer')f.emit(f.peer());}
    f.finish(mode==='PF04'?adminJavaSummary():sessionJavaSummary(),{noSummary:mode!=='PF04',noControl:mode==='pid'||mode==='beforeBound'});assert.equal((await f.observer.done).jvmTransportVerified,false);await f.cleanup();}
});
test('SESSION JVM original stderr unknown trailing duplicate nonce invalid UTF8 and aggregate quota never become clean output',async()=>{
  for(const mode of ['stderr','unknown','trailing','duplicate','nonce','utf8','quota']){const f=await sessionJvmObserverFixture();await f.boot();await f.handoff();
    if(mode==='stderr')f.m.jvm.stderr.emit('data',Buffer.from('PRIVATE_SOURCE'));if(mode==='unknown')f.emit('PRIVATE_SOURCE');if(mode==='trailing')f.m.jvm.stdout.emit('data',Buffer.from('CRM_QA_BUSINESS_END '));if(mode==='nonce')f.emit('Q'.repeat(43));if(mode==='utf8')f.m.jvm.stdout.emit('data',Buffer.from([195,40]));if(mode==='quota')f.m.jvm.stdout.emit('data',Buffer.alloc(8388609,65));
    if(mode==='duplicate'){f.control('CLOSED');f.emit('CRM_QA_BUSINESS_END '+JSON.stringify(sessionJavaSummary()));}
    f.finish(sessionJavaSummary(),{noSummary:mode!=='duplicate',noControl:mode==='duplicate'});const value=await f.observer.done;assert.equal(value.jvmTransportVerified,false);assert.equal(JSON.stringify(value).includes('PRIVATE_SOURCE'),false);await f.cleanup();}
});
test('SESSION JVM handoff original promise remains retained after all terminals and source fault until its real settlement',async()=>{
  for(const fault of [false,true]){const wait=parentDeferred(),f=await sessionJvmObserverFixture({peerWait:wait});await f.boot();await f.handoff();let done=false;void f.observer.done.then(()=>{done=true;});f.finish();if(fault)f.f.state.allowed=false;await parentTurn();assert.equal(done,false);assert.equal(f.observer.summary().peerPending,true);
    wait.resolve();const value=await f.observer.done;assert.equal(value.jvmTransportVerified,!fault);await f.cleanup();}
  const unknown=await sessionJvmObserverFixture({handoffThrow:true});await unknown.boot();unknown.emit(unknown.peer());await unknown.peerEntered.promise;unknown.finish();await unknown.m.finishNode(false);
  let done=false,returned=false,rolledBack=false;void unknown.observer.done.then(()=>{done=true;});void unknown.m.parent.rollback().then(()=>{rolledBack=true;});unknown.releaseUnknown();void unknown.work.then(()=>{returned=true;},()=>{returned=true;});await parentTurn();await parentTurn();
  assert.equal(done,false);assert.equal(returned,false);assert.equal(rolledBack,false);assert.equal(unknown.m.counts.nodeDispose,1);assert.equal(unknown.f.state.argumentCloses,1);assert.equal(unknown.scope.controller.summary().resources.find(r=>r.resourceId===unknown.m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE).disposed,false);
});
test('SESSION JVM stdin original callback and close are barriers independent of six process and reader terminals',async()=>{
  // A failed closed stdin without finish is the negative QA267 barrier, not an unreturned-callback substitute.
  for(const flag of ['callback','close']){const f=await sessionJvmObserverFixture({writePending:true});await f.writeEntered.promise;f.control('BOUND');await f.handoff();let done=false;void f.observer.done.then(()=>{done=true;});if(flag!=='callback')f.state.callback();
    f.finish(sessionJavaSummary(),{noStdinFinish:flag==='finish',noStdinClose:flag==='close'});await parentTurn();assert.equal(done,false);
    if(flag==='callback')f.state.callback();if(flag==='finish')f.m.jvm.stdin.emit('finish');if(flag==='close')f.m.jvm.stdin.emit('close');await f.observer.done;await f.cleanup();}
  const early=await sessionJvmObserverFixture({writePending:true});await early.writeEntered.promise;early.control('BOUND');early.finish(sessionJavaSummary(),{noSummary:true});let done=false;void early.observer.done.then(()=>{done=true;});early.f.state.allowed=false;await parentTurn();assert.equal(done,false);
  early.state.callback();await assert.rejects(early.observer.ready);assert.equal((await early.observer.done).jvmTransportVerified,false);await early.cleanup();
});
test('SESSION JVM pending peer blocks JVM FD disposal while parent closes known argfile and child-owned Node independently',async()=>{
  const wait=parentDeferred(),f=await sessionJvmObserverFixture({peerWait:wait});await f.boot();await f.handoff();f.finish();let closed=false;const rollback=f.m.parent.rollback().then(()=>{closed=true;});await f.m.finishNode(false);await parentTurn();await parentTurn();
  assert.equal(closed,false);assert.equal(f.f.state.argumentCloses,1);assert.equal(f.m.counts.nodeDispose,1);assert.equal(f.scope.controller.summary().resources.find(r=>r.resourceId===f.m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE).disposed,false);
  wait.resolve();await f.observer.done;await rollback;f.releaseUnknown();await f.work.catch(()=>{});assert.ok(f.f.state.files.every(fd=>fd.closed));
});
test('SESSION JVM late source PID or deadline faults revoke a prior transport projection and cannot revive it',async()=>{
  for(const mode of ['source','pid','deadline']){const f=await sessionJvmObserverFixture();await f.boot();await f.handoff();f.finish();assert.equal((await f.observer.done).jvmTransportVerified,true);
    if(mode==='source')f.f.state.allowed=false;if(mode==='pid')f.m.jvm.pid=99999;if(mode==='deadline')f.f.state.now=600100;
    assert.equal(f.observer.result().jvmTransportVerified,false);f.f.state.allowed=true;f.m.jvm.pid=31002;f.f.state.now=100;assert.equal(f.observer.result().jvmTransportVerified,false);await f.cleanup();}
});
test('SESSION JVM AUTH window keeps slow full SDK fences before creator and after original BOOT with fast source revocation intact',async()=>{
  const f=await sessionJvmObserverFixture({slowFenceMs:6001});let ready=true;try{await f.observer.ready;}catch{ready=false;}
  if(ready){f.control('BOUND');await f.handoff();f.finish();}else{f.control('BOUND');f.finish(sessionJavaSummary(),{noSummary:true});}
  const data=await f.observer.done,timeline=[...f.state.timeline],delta=f.state.bootAt-f.state.createdAt;await f.cleanup();
  assert.equal(ready,true,'BOOT_AUTH_WINDOW_EXPIRED');assert.ok(delta<5000,'BOOT_LATER_THAN_ORIGINAL_AUTH_DEADLINE');assert.equal(f.state.authDeadline-f.state.createdAt,5000);
  assert.equal(timeline[0],'FULL_FENCE');assert.deepEqual(timeline.slice(timeline.indexOf('CREATOR'),timeline.indexOf('BOOT')+1),['CREATOR','BOOT']);assert.ok(timeline.indexOf('FULL_FENCE',timeline.indexOf('BOOT'))>timeline.indexOf('BOOT'));assert.equal(data.jvmTransportVerified,true);
  const denied=await sessionJvmObserverFixture({slowFenceMs:6001,rejectAtCreator:true});await assert.rejects(denied.observer.ready);assert.equal(denied.state.frame,null);assert.equal(denied.state.creates,1);denied.finish(sessionJavaSummary(),{noControl:true,noSummary:true});assert.equal((await denied.observer.done).jvmTransportVerified,false);await denied.cleanup();
});
// End-semantics model: memory journal + original ReservationOwner/DR/observer algorithms, never Native publication authority.
async function sessionPublicationFixture(config={}){
  const f=await sessionJvmObserverFixture({withContext:true,...config.observer}),{state,operations}=sessionPublicationIO(f,config);
  return {f,state,operations,async finish(){await f.boot();await f.handoff();f.finish(config.javaSummary??sessionJavaSummary());await f.observer.done;await f.m.finishNode(true);config.beforeFinalize?.(f);},
    async prepare(){const cap=await f.scope.finalizeRoot(operations);f.state.finalization=cap;return cap;},async complete(){f.releaseUnknown();return f.work;}};
}
function sessionPublicationIO(f,config={}){const state={visible:null,stage:null,opens:0,writes:0,reads:0,closes:0,publishes:0,withdraws:0,releases:0};let fd;
  const hook=phase=>{if(config.cancelAt===phase)f.m.signals.emit('SIGTERM');if(config.sourceAt===phase)f.context.state.drift=config.drift??'compiled';};
  const metadata=()=>({dev:2n,ino:883n,nlink:1n,size:BigInt(state.stage?.length??0),mtimeNs:1n,ctimeNs:1n,isFile:()=>true,isSymbolicLink:()=>false});
  const operations={docker:async()=>{hook('docker');return {verified:!config.dockerFail,forced:false,remainingVolumes:0,remainingNetworks:0};},
    release:async(handle,_file,identity)=>{state.releases++;assert.equal(identity.ino,991n);hook('release');if(config.releaseFail)throw new Error('PRIVATE_SOURCE');f.context.state.marker=false;await handle.close();},
    absent:async file=>{if(file.endsWith('summary.json')){config.targetAbsentEntered?.();if(config.targetAbsentWait)await config.targetAbsentWait.promise;return state.visible===null;}return !f.context.state.marker;},
    open:async()=>{state.opens++;hook('open');fd={stat:async()=>{hook('fdstat');return metadata();},writeFile:async bytes=>{state.writes++;state.stage=Buffer.from(bytes);hook('write');if(config.writeFail)throw new Error('PRIVATE_SOURCE');},sync:async()=>{hook('sync');},
      read:async(buffer,offset,length,position)=>{state.reads++;hook('readback');const bytes=config.badRead?Buffer.from('x'.repeat(state.stage.length)):state.stage,count=Math.min(length,Math.max(0,bytes.length-position));bytes.copy(buffer,offset,position,position+count);return {bytesRead:count};},
      close:async()=>{state.closes++;hook('close');if(config.closeFail)throw new Error('PRIVATE_SOURCE');}};return fd;},
    stat:async()=>{hook('poststat');const s=metadata();if(config.badIdentity)s.ino=884n;return s;},
    publish:(_file,_target,identity)=>{const current=metadata();assert.equal(current.ino,identity.ino);assert.equal(current.size,identity.size);assert.equal(current.mtimeNs,identity.mtimeNs);state.publishes++;state.visible=Buffer.from(state.stage);state.visibleIdentity=config.pathSwap?{dev:2n,ino:999n}:identity;hook('beforeReturn');if(config.publishFail)throw new Error('PRIVATE_SOURCE');},
    withdraw:(_file,identity)=>{state.withdraws++;config.withdrawEntered?.();if(config.withdrawThrow||state.visibleIdentity?.ino!==identity.ino)throw new Error('PRIVATE_SOURCE');if(!config.withdrawNoop)state.visible=null;},
  };
  return {state,operations};
}
test('SESSION end semantics publishes one exact PF05 partial report only after original source context closure',async()=>{
  const p=await sessionPublicationFixture();await p.finish();const cap=await p.prepare();assert.equal(cap.kind,'SESSION_FINALIZATION_PENDING_ORIGINAL_SOURCE_CLOSE');assert.equal(p.state.visible,null);assert.equal(p.state.opens,0);
  const value=await p.complete();assert.equal(value.result,'INCOMPLETE_PRIVACY');assert.equal(value.exitCode,1);assert.equal(value.sessionSequenceObserved,true);assert.equal(value.sessionSourcesVerified,true);assert.equal(value.passed,false);assert.equal(value.controlPassed,false);assert.equal(value.privacyVerified,false);assert.equal(value.acceptedPartialObservation,false);assert.equal(value.rootAcceptance,false);assert.equal(value.c3,'INCOMPLETE');
  assert.equal(value.javaHelperHttp,4);assert.equal(value.nodeCounts.functional,6);assert.equal(value.nodeCounts.assertions,4);assert.deepEqual(JSON.parse(p.state.visible.toString()),JSON.parse(JSON.stringify(value)));assert.equal(p.state.publishes,1);assert.equal(p.state.closes,1);assert.equal(p.state.releases,1);assert.equal(p.f.context.state.reservationCloses,1);assert.equal(p.f.context.state.marker,false);assert.equal(p.f.m.signals.listenerCount('SIGTERM'),0);
  assert.throws(()=>__privacySessionJvmObservation(productionSessionOptions(p.f.scope)));assert.equal(Object.isFrozen(value),true);
});
test('SESSION end semantics refuses DATA helper four or Node six assertions as a replacement for retained original outcomes',async()=>{
  for(const mutate of [f=>{f.m.terminal.promise.then(()=>{});f.state.bootstrap={};f.f.state.allowed=false;},f=>{f.context.state.drift='sdk';}]){const p=await sessionPublicationFixture({beforeFinalize:mutate});await p.finish();await p.prepare();const value=await p.complete();assert.equal(value.sessionSequenceObserved,false);assert.equal(value.sessionSourcesVerified,false);assert.equal(value.reportState,'UNPUBLISHED');assert.equal(p.state.visible,null);}
  for(const mode of ['helper','nodeCount','fiveKinds']){const summary=sessionJavaSummary();if(mode==='helper')summary.privacySession.helperHttp=3;if(mode==='fiveKinds')summary.privacySession.registrySixKindsObserved=false;
    const p=await sessionPublicationFixture({javaSummary:summary,beforeFinalize:mode==='nodeCount'?f=>{f.m.terminal.promise.then(o=>{o.summary.counts.assertions=3;});}:undefined});await p.finish();await p.prepare();const value=await p.complete();assert.equal(value.sessionSequenceObserved,false);assert.equal(value.sessionSourcesVerified,false);}
});
test('SESSION release waits original Node done and child dispose before removing reservation or opening journal',async()=>{
  const p=await sessionPublicationFixture();await p.f.boot();await p.f.handoff();p.f.finish();await p.f.observer.done;let prepared=false;const work=p.prepare().then(()=>{prepared=true;});await parentTurn();assert.equal(prepared,false);assert.equal(p.f.context.state.marker,true);assert.equal(p.state.releases,0);assert.equal(p.state.opens,0);assert.equal(p.f.f.state.argumentCloses,1);
  await p.f.m.finishNode(true);await work;const value=await p.complete();assert.equal(value.sessionSequenceObserved,true);assert.equal(p.state.releases,1);
});
test('SESSION release also waits JVM peer original and six pipe terminals despite exit close metadata',async()=>{
  const wait=parentDeferred(),p=await sessionPublicationFixture({observer:{peerWait:wait}});await p.f.boot();await p.f.handoff();p.f.finish();let prepared=false;const work=p.prepare().then(()=>{prepared=true;});await parentTurn();assert.equal(prepared,false);assert.equal(p.state.releases,0);assert.equal(p.f.context.state.marker,true);wait.resolve();await p.f.observer.done;await p.f.m.finishNode(true);await work;assert.equal((await p.complete()).sessionSourcesVerified,true);
});
test('SESSION cancellation in Docker release journal readback close or final synchronous publication revokes both flags',async()=>{
  for(const phase of ['docker','release','write','readback','poststat','close','beforeReturn']){const p=await sessionPublicationFixture({cancelAt:phase});await p.finish();await p.prepare();const value=await p.complete();assert.equal(value.exitCode,130,phase);assert.equal(value.sessionSequenceObserved,false,phase);assert.equal(value.sessionSourcesVerified,false,phase);assert.equal(value.reportState,'UNPUBLISHED');assert.equal(p.state.visible,null,phase);assert.equal(p.f.m.signals.listenerCount('SIGTERM'),0);}
});
test('SESSION journal write identity or readback failure never fabricates matched publication or retries the write',async()=>{
  for(const config of [{writeFail:true},{badIdentity:true},{badRead:true},{publishFail:true},{releaseFail:true},{dockerFail:true}]){const p=await sessionPublicationFixture(config);await p.finish();await p.prepare();const value=await p.complete();assert.equal(value.sessionSequenceObserved,false);assert.equal(value.sessionSourcesVerified,false);if(value.reportState==='PUBLISHED')assert.deepEqual(JSON.parse(p.state.visible.toString()),JSON.parse(JSON.stringify(value)));else assert.equal(p.state.visible,null);assert.ok(p.state.writes<=1);assert.ok(p.state.publishes<=1);}
});
test('SESSION postclosure source and compiled SDK or dependency drift after journal write prevents stale positive publication',async()=>{
  for(const drift of ['compiled','sdk','source','dependency']){const p=await sessionPublicationFixture({sourceAt:'write',drift});await p.finish();await p.prepare();const value=await p.complete();assert.equal(value.sessionSourcesVerified,false);assert.equal(value.sessionSequenceObserved,false);assert.equal(value.reportState,'UNPUBLISHED');assert.equal(p.state.visible,null);assert.equal(p.state.closes,1);}
});
test('SESSION journal original close rejection remains UNKNOWN with one close attempt and no visible report',async()=>{
  const p=await sessionPublicationFixture({closeFail:true});await p.finish();await p.prepare();let returned=false;void p.complete().then(()=>{returned=true;},()=>{returned=true;});await parentTurn();await parentTurn();assert.equal(returned,false);assert.equal(p.state.closes,1);assert.equal(p.state.visible,null);assert.equal(p.state.publishes,0);
});
test('SESSION AR210 F1 uncertain withdrawal keeps the visible positive original and completion context pending',async()=>{
  for(const config of [{publishFail:true,withdrawThrow:true},{cancelAt:'beforeReturn',withdrawNoop:true},{publishFail:true,pathSwap:true}]){const witness=parentDeferred(),p=await sessionPublicationFixture({...config,withdrawEntered:()=>witness.resolve()});await p.finish();await p.prepare();let returned=false;void p.complete().then(()=>{returned=true;},()=>{returned=true;});await witness.promise;await parentTurn();await parentTurn();
    const c=p.f.context.state.closedContext;assert.equal(returned,false);assert.ok(p.state.visible);assert.equal(JSON.parse(p.state.visible.toString()).sessionSequenceObserved,true);assert.equal(p.state.publishes,1);assert.equal(p.state.withdraws,1);assert.equal(p.state.writes,1);
    assert.equal(c.pending.has(c),true);assert.equal(c.finalization.source.context,c);assert.equal(c.finalization.fd!==null,true);assert.equal(c.finalization.identity.ino,883n);assert.equal(c.finalization.withdrawalUnknown,true);assert.equal(p.f.m.signals.listenerCount('SIGTERM'),1);
    if(config.pathSwap)assert.equal(p.state.visibleIdentity.ino,999n); // No deletion of the replacement identity.
  }
});
test('SESSION AR210 F1 UNPUBLISHED waits for actual absence witness after the original withdrawal',async()=>{
  for(const absent of [true,false]){const wait=parentDeferred(),entered=parentDeferred(),p=await sessionPublicationFixture({publishFail:true,targetAbsentWait:wait,targetAbsentEntered:()=>entered.resolve()});await p.finish();await p.prepare();let returned=false;const work=p.complete().then(value=>{returned=true;return value;});void work.catch(()=>{});await entered.promise;await parentTurn();
    const c=p.f.context.state.closedContext;assert.equal(returned,false);assert.equal(p.state.visible,null);assert.equal(c.pending.has(c),true);assert.equal(p.state.withdraws,1);
    if(!absent)p.state.visible=Buffer.from(p.state.stage);wait.resolve();await parentTurn();await parentTurn();
    if(absent){const value=await work;assert.equal(value.reportState,'UNPUBLISHED');assert.equal(value.sessionSourcesVerified,false);assert.equal(c.pending.has(c),false);}else{assert.equal(returned,false);assert.equal(c.pending.has(c),true);assert.equal(c.finalization.withdrawalUnknown,true);}
    assert.equal(p.state.writes,1);assert.equal(p.state.publishes,1);
  }
});
async function publicationLateReaderFixture(timing,kind){let p;const state={closes:0,entered:parentDeferred(),reader:null,fd:null};
  p=await sessionPublicationFixture({observer:{configureContext:context=>{const inputs=context.operations.inputs;context.operations.inputs=async view=>{if(view.closing&&view.finalization&&!state.reader&&(timing==='beforeJournal'||p.state.writes>0)){
      const reader=state.reader={attempted:true,fd:null,closed:false};view.readers.push(reader);if(kind==='noReturn'){state.entered.resolve();throw new Error('PRIVATE_SOURCE');}
      reader.fd=state.fd={close:async()=>{state.closes++;throw new Error('PRIVATE_SOURCE');}};reader.closeOriginal=reader.fd.close();state.entered.resolve();await reader.closeOriginal;
    }return inputs(view);};}}});
  await p.finish();await p.prepare();return {p,state};
}
test('SESSION AR210 F2 terminal readers opened after context close cannot be forgotten before journal publication',async()=>{
  for(const kind of ['closeReject','noReturn']){const {p,state}=await publicationLateReaderFixture('beforeJournal',kind);let returned=false;void p.complete().then(()=>{returned=true;},()=>{returned=true;});await state.entered.promise;await parentTurn();await parentTurn();
    const c=p.f.context.state.closedContext;assert.equal(c.closing,true);assert.equal(c.pending.has(c),true);assert.ok(c.readers.includes(state.reader));assert.equal(state.reader.closed,false);assert.equal(returned,false);assert.equal(p.state.opens,0);assert.equal(p.state.visible,null);assert.equal(p.state.publishes,0);
    assert.equal(state.closes,kind==='closeReject'?1:0);if(state.fd)assert.equal(state.reader.fd,state.fd);assert.equal(p.f.m.signals.listenerCount('SIGTERM'),1);
  }
});
test('SESSION AR210 F2 known journal close joins independently before waiting UNKNOWN late source readers',async()=>{
  for(const kind of ['closeReject','noReturn']){const {p,state}=await publicationLateReaderFixture('afterWrite',kind);let returned=false;void p.complete().then(()=>{returned=true;},()=>{returned=true;});await state.entered.promise;await parentTurn();await parentTurn();
    const c=p.f.context.state.closedContext;assert.equal(returned,false);assert.equal(c.pending.has(c),true);assert.equal(c.finalization.inputsUnknown,true);assert.equal(state.reader.closed,false);assert.equal(c.finalization.closed,true);assert.equal(p.state.closes,1);assert.equal(p.state.writes,1);assert.equal(p.state.publishes,0);assert.equal(p.state.visible,null);assert.equal(state.closes,kind==='closeReject'?1:0);
  }
});
// Full callsite model. No native API is called with valid inputs; all actors/tool/filesystem operations remain memory FAKES.
async function sessionCallsiteFixture(config={}){
    const context=await sessionContextFixture({...config.context,...(config.contact?{contact:true}:{})}),signals=new EventEmitter(),timers=[],entered=parentDeferred(),writeEntered=parentDeferred(),peerEntered=parentDeferred(),nodeDone=parentDeferred(),state={order:[],nodeCreates:0,jvmCreates:0,frame:null},node=new EventEmitter(),jvm=new EventEmitter();node.pid=41001;jvm.pid=41002;
  config.configureContext?.(context,state);
  let scope,source,nodeLaunch,nodeAck;const f=sessionSourceFixture(async input=>{scope=input.scope;state.order.push('prepared');entered.resolve();return scope.runRoot({loadChild:async()=>{state.order.push('load');if(config.loadFail)throw new Error('PRIVATE_SOURCE');if(config.loadWait)await config.loadWait.promise;
       return options=>{state.nodeCreates++;state.order.push('node');assert.equal(options.controller,scope.controller);assert.equal(options.jvmCapability,scope.jvmCapability);assert.equal(options.launchProof,scope.launchProof);assert.equal(options.deadlineEpoch,scope.deadlineEpoch);
         if(config.sourceWire){node.stdout=new EventEmitter();node.stderr=new EventEmitter();node.connected=true;node.send=(message,callback)=>{if(!state.init){state.init=message;node.stdout.emit('data',Buffer.from(control(source.nodeBinding,node,'BOUND')+'\n'));state.bootstrap={schema:1,run:scope.run,operation:scope.operation,nodeResource:source.nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:source.jvmBinding.CRM_QA_CONTROL_RESOURCE,caseId:config.contact?'CONTACT':'SESSION',stage:config.contact?'CONTACT':'USER_SESSION',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:45123',deadlineEpoch:scope.deadlineEpoch};if(!config.bootRead)node.emit('message',state.bootstrap);state.order.push('nodeBOOT');}else state.order.push('peer');callback();};
           state.originalChild=(config.contact?__startPrivacyBrowserContactChild:__startPrivacyBrowserSessionChild)(options,{source:opts=>{source=scope.childSource(opts);return source;},messages:endpoint=>{const original=privateMessages(endpoint);return config.bootRead?{send:original.send,healthy:original.healthy,next:timeout=>{state.bootTimeout=timeout;return config.bootRead.promise;}}:original;},spawn:()=>node,owned:async file=>file,
            pin:async()=>({checkout:path.resolve(root),executable:process.execPath,nodeSha256:'a'.repeat(64),temp:path.resolve('FAKE_TEMP_OPENCODE'),receiptSha256:'a'.repeat(64),browserSha256:'a'.repeat(64)}),actorUUID:()=> '44444444-4444-4444-8444-444444444444',receiver:async(_file,_run,_resource,controlHash)=>({controlHash,bootstrapAllowed:async()=>true,stopped:async()=>false,close:async()=>{if(config.receiverCloseWait)await config.receiverCloseWait.promise;}}),now:()=>f.state.now,epoch:()=>f.state.epoch,schedule:()=>0,cancel:()=>{}});return state.originalChild;}
        if(config.nodeThrow)throw new Error('PRIVATE_SOURCE');source=scope.childSource(productionSessionOptions(scope));
        const ready=(async()=>{source.retainNode();nodeLaunch=await source.launchNode(()=>node,(original,ack)=>{assert.equal(original,node);nodeAck=ack;});assert.equal(nodeAck(control(source.nodeBinding,node,'BOUND')),true);const value=source.bootstrap({schema:1,run:scope.run,operation:scope.operation,nodeResource:source.nodeBinding.CRM_QA_CONTROL_RESOURCE,jvmResource:source.jvmBinding.CRM_QA_CONTROL_RESOURCE,
           caseId:config.contact?'CONTACT':'SESSION',stage:config.contact?'CONTACT':'USER_SESSION',nonce:'Q'.repeat(43),origin:'http://127.0.0.1:45123',deadlineEpoch:scope.deadlineEpoch});state.bootstrap=value;state.order.push('nodeBOOT');return value;})();
        return {ready,done:nodeDone.promise,handoffPeer:(peer,cap)=>{state.order.push('peer');const value=source.peer(peer,cap);peerEntered.resolve();return (config.peerWait?.promise??Promise.resolve()).then(()=>value);},close:async()=>{state.order.push('nodeStop');await scope.controller.stop(source.nodeCapability);return nodeDone.promise;},dispose:async()=>{state.order.push('nodeDispose');await source.disposeNode();state.nodeDisposed=true;},
            summary:()=>({schema:1,scope:config.contact?'OWNED_CONTACT_PARTIAL':'OWNED_USER_SESSION_PARTIAL',stage:config.contact?'CONTACT':'USER_SESSION',code:'OK',passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',attempted:true,childObserved:true,creationUnknown:false,peerSent:state.order.includes('peer'),stopping:false,
            exited:state.order.includes('nodeDone'),closed:state.order.includes('nodeDone'),stdoutEof:true,stderrEof:true,stdoutClosed:true,stderrClosed:true,disconnectObserved:true,boundObserved:true,fdClosedObserved:true,terminalObserved:state.order.includes('nodeDone'),outputBytes:0,disposed:state.nodeDisposed===true,
            observers:[0,1].map(()=>({invoked:true,returned:true,closeStarted:true,closed:true,closeFailed:false}))})};
            };},createJvm:(binding,executable,argv)=>{state.jvmCreates++;state.order.push('jvm');config.jvmCreated?.();assert.equal(executable,source.executable);assert.deepEqual(argv,['@'+source.argumentFile.file]);assert.equal(source.vector.at(-1),source.nodeBinding.CRM_QA_CONTROL_RESOURCE);assert.equal(binding.CRM_QA_CONTROL_RESOURCE,source.jvmBinding.CRM_QA_CONTROL_RESOURCE);if(config.jvmThrow)throw new Error('PRIVATE_SOURCE');return jvm;},publication:io.operations},sessionParentDependencies(signals,timers));},{checkout:config.sourceWire,argumentElapsed:config.argumentElapsed});
  const holder={context,m:{signals}},io=sessionPublicationIO(holder,config);jvm.stdout=new EventEmitter();jvm.stderr=new EventEmitter();jvm.stdin=new EventEmitter();jvm.stdin.end=function(bytes,callback){state.frame=Buffer.from(bytes);state.order.push('stdin');callback();config.afterBoot?.(context,state);this.emit('finish');this.emit('close');writeEntered.resolve();return this;};
  const control=(binding,child,phase)=>`CRM_QA_CONTROL run=${scope.run} resource=${binding.CRM_QA_CONTROL_RESOURCE} controlHash=${binding.CRM_QA_CONTROL_HASH} receiver=${child.pid} phase=${phase}`;
  const work=context.run(c=>c.prepare(f.dependencies));void work.catch(()=>{});await entered.promise;
  const emit=value=>jvm.stdout.emit('data',Buffer.from(value+'\n'));
  return {f,context,signals,timers,state,work,io,node,jvm,get scope(){return scope;},get source(){return source;},
    finishPreJvmNode(flags={}){if(!flags.noAck)node.stdout.emit('data',Buffer.from(control(source.nodeBinding,node,'CLOSED')+'\n'));node.stdout.emit('end');node.stderr.emit('end');node.stdout.emit('close');node.stderr.emit('close');node.connected=false;node.emit('disconnect');node.emit('exit',1,null);node.emit('close',1,null);},
    async boot(){await writeEntered.promise;emit(control(source.jvmBinding,jvm,'BOUND'));},
    async peer(){emit(`CRM_QA_BUSINESS_BROKER run=${scope.run} operation=${scope.operation} resource=${source.jvmBinding.CRM_QA_CONTROL_RESOURCE} port=45124 session=33333333-3333-4333-8333-333333333333`);if(config.sourceWire){await parentTurn();assert.ok(state.order.includes('peer'));}else await peerEntered.promise;await parentTurn();},
    async finishNode(nominal=true){if(config.sourceWire){node.stdout.emit('data',Buffer.from(control(source.nodeBinding,node,'CLOSED')+'\n'));const frame=runtimeSourceFrame(scope,node.pid,config.contact);if(!config.noSource)node.stdout.emit('data',Buffer.from((config.contact?'CRM_QA_PRIVACY_CONTACT_SOURCE ':'CRM_QA_PRIVACY_SESSION_SOURCE ')+JSON.stringify(frame)+'\n'));node.stdout.emit('data',Buffer.from((config.contact?'CRM_QA_PRIVACY_CONTACT_END ':'CRM_QA_PRIVACY_SESSION_END ')+JSON.stringify(config.nodeEnd??(config.contact?contactNodeData():sessionNodeData()).summary)+'\n'));node.stdout.emit('end');node.stderr.emit('end');node.stdout.emit('close');node.stderr.emit('close');node.connected=false;node.emit('disconnect');node.emit('exit',config.nodeEnd?1:0,null);node.emit('close',config.nodeEnd?1:0,null);state.order.push('nodeDone');return state.originalChild.done;}
      assert.equal(nodeAck(control(source.nodeBinding,node,'CLOSED')),true);node.emit('exit',0,null);node.emit('close',0,null);await nodeLaunch.done;if(nominal)source.finish();state.order.push('nodeDone');const outcome=config.contact?contactNodeData():sessionNodeData();if(!nominal){outcome.transportVerified=false;outcome[config.contact?'contactSequenceObserved':'sessionSequenceObserved']=false;}nodeDone.resolve(outcome);},
    finishJvm(flags={}){if(!flags.noControl)emit(control(source.jvmBinding,jvm,'CLOSED'));if(!flags.noSummary)emit('CRM_QA_BUSINESS_END '+JSON.stringify(config.javaSummary??(config.contact?contactJavaSummary():sessionJavaSummary())));jvm.stdout.emit('end');jvm.stderr.emit('end');if(!flags.noStdoutClose)jvm.stdout.emit('close');jvm.stderr.emit('close');jvm.emit('exit',0,null);jvm.emit('close',0,null);state.order.push('jvmDone');},
  };
}
test('SESSION fixed callsite composes original Node BOOT JVM observer finalizer context close and exact publication once',async()=>{
  const f=await sessionCallsiteFixture();await f.boot();await f.peer();await f.finishNode();f.finishJvm();const value=await f.work;
  assert.equal(value.result,'INCOMPLETE_PRIVACY');assert.equal(value.exitCode,1);assert.equal(value.sessionSequenceObserved,true);assert.equal(value.sessionSourcesVerified,true);assert.equal(value.passed,false);assert.equal(value.controlPassed,false);assert.equal(value.privacyVerified,false);assert.equal(value.rootAcceptance,false);assert.equal(value.acceptedPartialObservation,false);assert.equal(value.c3,'INCOMPLETE');
  assert.deepEqual(f.state.order.slice(0,7),['prepared','load','node','nodeBOOT','jvm','stdin','peer']);assert.equal(f.state.nodeCreates,1);assert.equal(f.state.jvmCreates,1);assert.equal(f.io.state.publishes,1);assert.equal(f.io.state.closes,1);assert.equal(f.context.state.reservationCloses,1);assert.equal(f.f.state.argumentCloses,1);assert.deepEqual(JSON.parse(f.io.state.visible.toString()),JSON.parse(JSON.stringify(value)));
  const bytes=Buffer.from(JSON.stringify(f.state.bootstrap));assert.ok(f.state.frame.subarray(4).equals(bytes));assert.equal(f.state.frame.readUInt32BE(0),bytes.length);assert.equal(f.signals.listenerCount('SIGTERM'),0);assert.throws(()=>__privacySessionJvmObservation(productionSessionOptions(f.scope)));
});
test('SESSION callsite cannot reenter or accept missing context dependencies or DATA from a different source realm',async()=>{
  const wait=parentDeferred(),f=await sessionCallsiteFixture({loadWait:wait});await parentTurn();assert.throws(()=>f.scope.runRoot({loadChild:()=>{},createJvm:()=>{},publication:{}}));
  await assert.rejects(f.scope.runRoot({loadChild:async()=>()=>{},createJvm:()=>f.jvm,publication:f.io.operations},sessionParentDependencies()));assert.equal(f.state.nodeCreates,0);wait.resolve();await f.boot();await f.peer();await f.finishNode();f.finishJvm();await f.work;assert.equal(f.state.nodeCreates,1);assert.equal(f.state.jvmCreates,1);
  const absent=sessionSourceFixture(async({scope})=>{await assert.rejects(scope.runRoot({loadChild:async()=>()=>{},createJvm:()=>{},publication:f.io.operations},sessionParentDependencies()));});await absent.run();assert.ok(absent.state.files.every(fd=>fd.closed));
});
test('SESSION source callsite failed child factory loads deny Node and JVM creators and retain only owned cleanup',async()=>{
  const f=await sessionCallsiteFixture({loadFail:true});await assert.rejects(f.work,error=>error.message==='PRIVACY_SESSION_SOURCE_REJECTED'&&error.cause===undefined);assert.equal(f.state.nodeCreates,0);assert.equal(f.state.jvmCreates,0);assert.equal(f.f.state.argumentCloses,1);assert.ok(f.f.state.files.every(fd=>fd.closed));assert.equal(f.io.state.publishes,0);
});
test('SESSION source callsite Node creator without return retains UNKNOWN before JVM with original known siblings cleaned',async()=>{
  const f=await sessionCallsiteFixture({nodeThrow:true});let returned=false;void f.work.then(()=>{returned=true;},()=>{returned=true;});await parentTurn();await parentTurn();assert.equal(returned,false);assert.equal(f.state.nodeCreates,1);assert.equal(f.state.jvmCreates,0);assert.equal(f.f.state.argumentCloses,1);assert.equal(f.context.state.marker,true);assert.equal(f.io.state.opens,0);
});
test('SESSION source callsite waits original peer promise and Node done rather than creating a synthetic terminal',async()=>{
  const wait=parentDeferred(),f=await sessionCallsiteFixture({peerWait:wait});await f.boot();await f.peer();f.finishJvm();let returned=false;void f.work.then(()=>{returned=true;},()=>{returned=true;});await parentTurn();assert.equal(returned,false);assert.equal(f.io.state.releases,0);assert.equal(f.context.state.marker,true);wait.resolve();await parentTurn();assert.equal(returned,false);await f.finishNode();const value=await f.work;assert.equal(value.sessionSourcesVerified,true);assert.equal(f.io.state.publishes,1);
});
test('SESSION source callsite preserves last-cut cancel publication and withdrawal UNKNOWN barriers end to end',async()=>{
  const f=await sessionCallsiteFixture({cancelAt:'beforeReturn'});await f.boot();await f.peer();await f.finishNode();f.finishJvm();const value=await f.work;assert.equal(value.exitCode,130);assert.equal(value.sessionSequenceObserved,false);assert.equal(value.sessionSourcesVerified,false);assert.equal(f.io.state.visible,null);
  const witness=parentDeferred(),u=await sessionCallsiteFixture({publishFail:true,withdrawThrow:true,withdrawEntered:()=>witness.resolve()});await u.boot();await u.peer();await u.finishNode();u.finishJvm();let returned=false;void u.work.then(()=>{returned=true;},()=>{returned=true;});await witness.promise;await parentTurn();assert.equal(returned,false);assert.ok(u.io.state.visible);assert.equal(u.context.state.closedContext.pending.has(u.context.state.closedContext),true);
});
test('SESSION programmatic connection has no user profile callback or dependency override and denies invalid inputs before effects',async()=>{
  let traps=0;const proxy=new Proxy({}, {get(){traps++;throw new Error('PRIVATE_SOURCE');}});for(const input of [null,proxy,{},false,0,'relative','C:\\bad\0path'])await assert.rejects(runPrivacyBrowserUserSession(input));
  await assert.rejects(runPrivacyBrowserUserSession(path.resolve('NEVER_STARTED'),{ready:true,profile:'SESSION'}));assert.equal(traps,0);assert.throws(()=>options(['privacy-browser-user-session']));assert.equal(businessNativeSelections['privacy-browser-user-session'],undefined);
  const source=await readFile(path.join(root,'scripts/qa-business-runtime.mjs'),'utf8');assert.ok(source.includes("import('./qa-privacy-browser-session-child.mjs')"));assert.ok(source.includes('runPreparedSessionCallsite(r,nativeSessionCallsiteOperations)'));assert.equal(source.includes("usePrepared:async()=>{throw new Error('PRIVACY_SESSION_ROOT_NOT_CONNECTED');}"),false);
});
async function sessionObservedModel(config={}){const f=await sessionCallsiteFixture(config);await f.boot();await f.peer();await f.finishNode();f.finishJvm();const result=await f.work;return {f,result,source:f.scope.observeResult(result),context:f.context.state.closedContext};}
function runtimeSourceFrame(scope,pid,contact=false){const binding=scope.controller.capabilities().map(cap=>scope.controller.binding(cap)),jvm=binding.find(b=>b.CRM_QA_CONTROL_RESOURCE===scope.controller.binding(scope.jvmCapability).CRM_QA_CONTROL_RESOURCE),node=binding.find(b=>b!==jvm);const ids={run:scope.run,operation:scope.operation,nodeResource:node.CRM_QA_CONTROL_RESOURCE,jvmResource:jvm.CRM_QA_CONTROL_RESOURCE,receiver:pid};return (contact?privacyContactSource:privacySessionSource)({schema:1,collectorLocation:'OWNER',collectorInvokedInOwner:true,collectorVerifiedInOwner:true,collectorDirectlyAvailableInRoot:false,captureState:'FROZEN',pending:0,sealed:true,evaluation:'CLEAN',captureSafe:true,sourceComplete:true,EMAIL:contact?3:1,PASSWORD:2,ACCESS:2,REFRESH:2,VERIFICATION:1,BODY:1,registrations:contact?11:9,captureEvents:1,captureBytes:23,checkerCalls:1,appClosed:true,channelClosed:true,watcherClosed:true,probesClosed:true,peerReaderJoined:true,...ids,caseId:contact?'CONTACT':'SESSION',stage:contact?'CONTACT':'USER_SESSION',entryFdClosed:true,entryWatcherClosed:true,wrapperEof:true,ipcDisconnected:true},ids);}
test('SESSION production result observation rejects caller data JSON root lookalikes and proxies without reading them or creating effects',()=>{
  let reads=0;const data=Object.freeze({sessionSourcesVerified:true,rootAcceptance:true,reportState:'PUBLISHED'}),getter=Object.defineProperty({},'run',{get(){reads++;throw new Error('PRIVATE_SOURCE');}}),proxy=new Proxy(data,{get(){reads++;throw new Error('PRIVATE_SOURCE');},ownKeys(){reads++;throw new Error('PRIVATE_SOURCE');},getPrototypeOf(){reads++;throw new Error('PRIVATE_SOURCE');}});
  for(const value of [undefined,null,false,42,'PUBLISHED',data,JSON.parse(JSON.stringify(data)),getter,proxy])assert.throws(()=>observePrivacyBrowserUserSession(value),/PRIVACY_SESSION_SOURCE_REJECTED/);
  assert.throws(()=>observePrivacyBrowserUserSession(data,()=>{reads++;}));assert.equal(reads,0);
});
test('SESSION isolated observation closure reads exact original model references with frozen safe cut and no IO or production authority',async()=>{
  const {f,result,source,context}=await sessionObservedModel(),cut=source.snapshot(),before={order:[...f.context.state.order],closes:f.io.state.closes,reads:f.io.state.reads,publishes:f.io.state.publishes,files:f.f.state.files.length};
  assert.equal(source,f.scope.observeResult(result));assert.deepEqual(Object.keys(source),['snapshot','verify']);assert.ok(Object.isFrozen(source));assert.equal(source.verify(result).currentRootReferencesVerified,true);assert.throws(()=>source.verify({...result}));assert.equal(source.verify(result).currentRootReferencesVerified,true);
  assert.equal(cut.sourceVerifiedAtCut,true);assert.equal(cut.roles.length,2);assert.ok(cut.roles.every(r=>r.verified&&r.phase==='CLOSED'&&r.bindings===1&&r.closures===1&&r.disposed));assert.ok(Object.values(cut.jvm.terminals).every(Boolean));assert.equal(cut.jvm.summary.privacySession.helperHttp,4);assert.equal(cut.jvm.summary.tests,1);assert.equal(cut.jvm.summary.failed,0);assert.equal(cut.jvm.summary.skipped,0);assert.equal(cut.node.end.counts.functional,6);assert.equal(cut.node.end.counts.assertions,4);assert.equal(cut.node.end.helperJavaHttp,null);
  assert.equal(cut.source.classpath.length,151);assert.equal(cut.source.trees.length,4);assert.equal(cut.source.bindings.length,157);assert.equal(cut.source.files.length,8);assert.equal(cut.protocol.bootstrapNodeMatchesArgv,true);assert.equal(cut.protocol.sameRoles,true);assert.equal(cut.journal.sameReturnedDocument,true);assert.equal(cut.journal.fullRecordMatches,true);assert.equal(cut.journal.originalWriteRetained,true);assert.equal(cut.journal.originalSyncRetained,true);assert.equal(cut.journal.originalCloseRetained,true);assert.equal(cut.cleanup.nodeDisposeOriginalSettled,true);assert.equal(cut.cleanup.reservation.fdClosed,true);assert.equal(cut.cleanup.reservation.removalVerified,true);assert.equal(cut.node.ownerObservation.disposed,true);assert.ok(cut.node.ownerObservation.observers.every(v=>v.closed&&!v.closeFailed));
  const check=value=>{if(value&&typeof value==='object'){assert.ok(Object.isFrozen(value));for(const item of Object.values(value))check(item);}else assert.ok(['string','number','boolean','undefined'].includes(typeof value)||value===null);};check(cut);assert.throws(()=>{cut.roles[0].verified=false;});assert.throws(()=>{cut.source.files[0].sha256='foreign';});assert.notEqual(cut.source.trees,context.inputs.trees);
  const output=JSON.stringify({cut,verification:source.verify(result)});for(const value of ['Q'.repeat(43),'PRIVATE_SOURCE','FAKE_CONTEXT_PATH','CRMCTRL1','CRM_QA_BUSINESS_BROKER','http://127.0.0.1:45123'])assert.equal(output.includes(value),false);for(const key of ['controller','nodeCapability','jvmCapability','nonce','bootstrapBytes','writeCallback','handle','factories'])assert.equal(Object.hasOwn(cut,key),false);
  assert.throws(()=>observePrivacyBrowserUserSession(result));assert.throws(()=>observePrivacyBrowserUserSession(cut));assert.throws(()=>observePrivacyBrowserUserSession(source));assert.deepEqual({order:f.context.state.order,closes:f.io.state.closes,reads:f.io.state.reads,publishes:f.io.state.publishes,files:f.f.state.files.length},before);
});
test('SESSION original observation methods cannot substitute another run exact result clone or source closure and expire without budget renewal',async()=>{
  const a=await sessionObservedModel(),b=await sessionObservedModel();assert.notEqual(a.result.run,b.result.run);assert.throws(()=>a.source.verify(b.result));assert.throws(()=>a.f.scope.observeResult(b.result));assert.throws(()=>b.f.scope.observeResult(a.result));assert.throws(()=>b.source.verify(a.result));assert.throws(()=>a.f.scope.observeResult(JSON.parse(JSON.stringify(a.result))));assert.equal(a.source.verify(a.result).currentRootReferencesVerified,true);
  const now=a.f.f.state.now;a.f.f.state.now+=600000;assert.equal(a.source.verify(a.result).status,'REVOKED');a.f.f.state.now=now;assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);assert.equal(a.source.snapshot().sourceVerifiedAtCut,true);assert.equal(b.source.verify(b.result).currentRootReferencesVerified,true);
});
test('SESSION retained original observation PID drift revokes sticky without restoring or touching the physical actor',async()=>{
  for(const role of ['node','jvm']){const a=await sessionObservedModel(),child=a.f[role],pid=child.pid;child.pid=99999;assert.equal(a.source.verify(a.result).status,'REVOKED');child.pid=pid;assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);assert.equal(a.f.io.state.publishes,1);assert.equal(a.f.io.state.withdraws,0);}
});
test('SESSION observation rejects changed intrinsics control row facades and capture class methods rather than trusting all true data',async()=>{
  for(const mode of ['control','prototype','captureClass','captureMethod','stdin','fdMethod']){const a=await sessionObservedModel(),r=a.context.record,o=r.jvmObserver;let restore;
    if(mode==='control'){r.controller.summary=()=>({registeredResourcesClosed:true,resources:a.source.snapshot().roles});restore=()=>{delete r.controller.summary;};}
    if(mode==='prototype'){const original=DirectResources.prototype.summary;DirectResources.prototype.summary=()=>({registeredResourcesClosed:true,resources:[]});restore=()=>{DirectResources.prototype.summary=original;};}
    if(mode==='captureClass'){const original=Object.getPrototypeOf(o.capture);Object.setPrototypeOf(o.capture,{});restore=()=>Object.setPrototypeOf(o.capture,original);}
    if(mode==='captureMethod'){o.capture.verified=()=>true;restore=()=>{delete o.capture.verified;};}
    if(mode==='stdin'){const original=o.stdin.end;o.stdin.end=()=>o.stdin;restore=()=>{o.stdin.end=original;};}
    if(mode==='fdMethod'){const original=r.finalization.fd.read;r.finalization.fd.read=async()=>({bytesRead:0});restore=()=>{r.finalization.fd.read=original;};}
    try{assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);}finally{restore();}assert.equal(a.source.verify(a.result).status,'REVOKED');}
});
test('SESSION current observation revokes on missing original joins unknown late reader cancel or owner references with no cleanup effects',async()=>{
  for(const mode of ['done','dispose','reader','cancel','owner','peer','child','nodeSummary']){const a=await sessionObservedModel(),r=a.context.record;let restore;
    if(mode==='done'){const old=r.nodeOwner.done;r.nodeOwner.done=Promise.resolve(r.nodeOutcome);restore=()=>{r.nodeOwner.done=old;};}
    if(mode==='dispose'){const old=r.nodeDisposeOriginal;r.nodeDisposeOriginal=Promise.resolve();restore=()=>{r.nodeDisposeOriginal=old;};}
    if(mode==='reader'){a.context.readers.push({attempted:true,closed:false,fd:{}});restore=()=>{a.context.readers.pop();};}
    if(mode==='cancel'){r.parentState.cancelled=true;restore=()=>{r.parentState.cancelled=false;};}
    if(mode==='owner'){const old=a.context.owner.closing;a.context.owner.closing=Promise.resolve();restore=()=>{a.context.owner.closing=old;};}
    if(mode==='peer'){const old=r.jvmObserver.peerOriginal;r.jvmObserver.peerOriginal=Promise.resolve();restore=()=>{r.jvmObserver.peerOriginal=old;};}
    if(mode==='child'){const old=r.transport.child;r.transport.child={pid:old.pid};restore=()=>{r.transport.child=old;};}
    if(mode==='nodeSummary'){const old=r.nodeOwner.summary;r.nodeOwner.summary=()=>({...a.source.snapshot().node.ownerObservation,creationUnknown:true});restore=()=>{r.nodeOwner.summary=old;};}
    assert.equal(a.source.verify(a.result).status,'REVOKED');restore();assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);assert.equal(a.f.io.state.closes,1);assert.equal(a.f.io.state.withdraws,0);}
});
test('SESSION source original capture must stay readable and byte identical with collector full6 BODY truth explicitly unavailable',async()=>{
  for(const mode of ['failed','bytes','chunks']){const a=await sessionObservedModel(),capture=a.context.record.jvmObserver.capture,chunks=capture.channels.stdout.chunks;assert.equal(a.source.verify(a.result).currentRootReferencesVerified,true);assert.equal(a.source.verify(a.result).sourceProofComplete,false);assert.equal(a.source.verify(a.result).full6CollectorVerified,false);assert.equal(a.source.snapshot().localFull6.originalCollectorAvailable,false);assert.match(a.source.snapshot().localFull6.gap,/Node process/);
    if(mode==='failed')capture.failed=true;else if(mode==='bytes')chunks[0][0]^=1;else capture.channels.stdout.chunks=chunks.map(b=>Buffer.from(b));assert.equal(a.source.verify(a.result).status,'REVOKED');if(mode==='failed')capture.failed=false;else if(mode==='bytes')chunks[0][0]^=1;else capture.channels.stdout.chunks=chunks;assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);}
});
test('SESSION source anchors env and compiled seals are retained by identity not accepted as substituted DTOs',async()=>{
  for(const mode of ['source','env','compiled']){const a=await sessionObservedModel(),c=a.context,r=c.record,original=c.inputs,env=c.env;
    if(mode==='source')c.inputs={...c.inputs,source:{...c.inputs.source,files:c.inputs.source.files.map((row,i)=>i?row:{...row,sha256:'b'.repeat(64)})}};
    if(mode==='compiled')c.inputs={...c.inputs,trees:[...c.inputs.trees]};if(mode==='env'){c.env=Object.freeze({...c.env});r.env=c.env;}
    assert.equal(a.source.verify(a.result).status,'REVOKED');c.inputs=original;c.env=env;r.env=env;assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);assert.equal(a.source.verify(a.result).currentFilesystemVerified,false);assert.equal(a.source.verify(a.result).currentSdkProbePerformed,false);}
});
test('SESSION publication original document FD identity and readback bytes cannot be replaced or repaired by observation',async()=>{
  for(const mode of ['document','identity','readback','bytes','published']){const a=await sessionObservedModel(),f=a.context.finalization;let restore;
    if(mode==='document'){const old=f.document;f.document=Object.freeze({...old});restore=()=>{f.document=old;};}
    if(mode==='identity'){const old=f.publishIdentity;f.publishIdentity={...old};restore=()=>{f.publishIdentity=old;};}
    if(mode==='readback'){const old=f.readbackReportBytes;f.readbackReportBytes=Buffer.from(old);restore=()=>{f.readbackReportBytes=old;};}
    if(mode==='bytes'){f.expectedReportBytes[0]^=1;f.readbackReportBytes[0]^=1;restore=()=>{f.expectedReportBytes[0]^=1;f.readbackReportBytes[0]^=1;};}
    if(mode==='published'){f.published=false;restore=()=>{f.published=true;};}
    assert.equal(a.source.verify(a.result).status,'REVOKED');restore();assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);assert.equal(a.f.io.state.writes,1);assert.equal(a.f.io.state.publishes,1);assert.equal(a.f.io.state.withdraws,0);}
});
test('SESSION result observation is not registered while pending unpublished withdrawn or visible withdrawal unknown',async()=>{
  const pending=await sessionCallsiteFixture(),lookalike=Object.freeze({run:pending.scope.run,reportState:'PUBLISHED',sessionSourcesVerified:true});assert.throws(()=>pending.scope.observeResult(lookalike));await pending.boot();await pending.peer();await pending.finishNode();pending.finishJvm();const valid=await pending.work;assert.equal(pending.scope.observeResult(valid).verify(valid).currentRootReferencesVerified,true);
  const cancelled=await sessionCallsiteFixture({cancelAt:'beforeReturn'});await cancelled.boot();await cancelled.peer();await cancelled.finishNode();cancelled.finishJvm();const result=await cancelled.work;assert.equal(result.reportState,'UNPUBLISHED');assert.throws(()=>cancelled.scope.observeResult(result));
  const entered=parentDeferred(),u=await sessionCallsiteFixture({publishFail:true,withdrawThrow:true,withdrawEntered:()=>entered.resolve()});await u.boot();await u.peer();await u.finishNode();u.finishJvm();let returned=false;void u.work.then(()=>{returned=true;},()=>{returned=true;});await entered.promise;await parentTurn();assert.equal(returned,false);assert.equal(u.context.state.closedContext.finalization.withdrawalUnknown,true);assert.ok(u.io.state.visible);assert.throws(()=>u.scope.observeResult(JSON.parse(u.io.state.visible.toString())));assert.throws(()=>observePrivacyBrowserUserSession(valid));
});
test('SESSION observation checks retained compiler capture originals but does not claim new external published file or collector reads',async()=>{
  const a=await sessionObservedModel({context:{retainCompilerCapture:true}}),cut=a.source.snapshot();assert.equal(cut.source.compilerCaptureOriginalAvailable,true);assert.equal(cut.source.compilerCaptureVerified,true);assert.equal(a.source.verify(a.result).currentRootReferencesVerified,true);assert.equal(cut.protocol.peerOriginalTrace,true);assert.equal(cut.journal.lastCut.exactDocument,true);assert.match(cut.journal.file,/^reports\/privacy-browser\/.+\/summary\.json$/);
  // An external file edit cannot be discovered from retained RAM. QA must compare its own current readonly FD against cut.journal.
  a.f.io.state.visible=Buffer.from('{}');assert.equal(a.source.verify(a.result).currentFilesystemVerified,false);assert.equal(a.source.verify(a.result).sourceProofComplete,false);assert.equal(a.source.verify(a.result).rootAcceptance,false);assert.notEqual(createHash('sha256').update(a.f.io.state.visible).digest('hex'),cut.journal.sha256);
  const old=a.context.compilerOriginal.stdout[0];a.context.compilerOriginal.stdout[0]^=1;assert.equal(a.source.verify(a.result).status,'REVOKED');a.context.compilerOriginal.stdout[0]=old;assert.equal(a.source.verify(a.result).currentRootReferencesVerified,false);
});
test('SESSION Root consumes genuine child source wire algorithm and exact original observation rather than copied witness DATA',async()=>{
  const a=await sessionObservedModel({sourceWire:true,context:{retainCompilerCapture:true}});assert.equal(a.source.verify(a.result).sourceProofComplete,true);assert.equal(a.source.verify(a.result).collectorVerifiedInOwner,true);assert.equal(a.source.verify(a.result).collectorDirectlyAvailableInRoot,false);assert.equal(a.source.verify(a.result).collectorInvokedByThisQuery,false);assert.equal(a.source.verify(a.result).currentFilesystemVerified,false);assert.equal(a.source.snapshot().localFull6.source.BODY,1);assert.equal(a.source.snapshot().localFull6.bootstrapReaderJoined,true);assert.equal(a.source.snapshot().localFull6.receiverOriginalsClosed,true);assert.throws(()=>observePrivacyBrowserUserSession(a.result));
  const b=await sessionObservedModel();b.context.record.nodeOutcome.sourceWitness=a.source.snapshot().localFull6.source;assert.equal(b.source.verify(b.result).sourceProofComplete,false);assert.throws(()=>observePrivacyBrowserUserSession(b.result));
});
test('SESSION Root fresh original child method and phase identities cannot be replaced with all true frame summaries',async()=>{
  const a=await sessionObservedModel({sourceWire:true}),r=a.context.record,method=r.nodeSourceObservationMethod;r.nodeSourceObservationMethod=()=>a.source.snapshot().localFull6;assert.equal(a.source.verify(a.result).status,'REVOKED');r.nodeSourceObservationMethod=method;assert.equal(a.source.verify(a.result).sourceProofComplete,false);
});
async function sessionFailureOf(work){let error;try{await work;}catch(e){error=e;}assert.ok(error instanceof Error);return error;}
function negativeSessionFailure(value){assert.equal(value.accepted,false);assert.equal(value.sourceProofComplete,false);assert.equal(value.rootAcceptance,false);assert.equal(value.global052Acceptance,false);assert.equal(value.causalDiagnosis,'UNKNOWN');assert.equal(value.phaseIsCause,false);assert.equal(value.allActorCount,null);assert.equal(value.cleanup.r10,'UNKNOWN');assert.ok(Object.isFrozen(value));}
test('SESSION failure API observes exact finite invalid input errors at ADMISSION before context without reading original Error fields',async()=>{
  for(const value of [null,undefined,{},'relative']){const error=await sessionFailureOf(runPrivacyBrowserUserSession(value));let reads=0;for(const key of ['message','stack','cause','nativeDiagnostic'])Object.defineProperty(error,key,{configurable:true,get(){reads++;throw new Error('PRIVATE_PHASE_RAW');}});
    const observed=observePrivacyBrowserUserSessionFailure(error);negativeSessionFailure(observed);assert.equal(observed.kind,'SESSION_SOURCE_FAILURE');assert.equal(observed.phase,'ADMISSION');assert.equal(observed.action,'FAILED');assert.equal(observed.valueReturned,false);assert.equal(observed.sourceContextStarted,false);assert.equal(observed.rootRecordStarted,false);assert.equal(observed.rootActorOriginalCount,null);assert.equal(observed.cleanup.context,'NOT_STARTED');assert.equal(reads,0);assert.throws(()=>__observePrivacyBrowserUserSessionFailure(error));}
});
test('SESSION failure API denies clones frozen lookalike Error Proxy getters and caller metadata before property reads or effects',()=>{
  let reads=0;const getter=Object.defineProperty({},'message',{get(){reads++;throw new Error('PRIVATE_PHASE_RAW');}}),proxy=new Proxy(new Error(),{get(){reads++;throw new Error('PRIVATE_PHASE_RAW');},getPrototypeOf(){reads++;throw new Error('PRIVATE_PHASE_RAW');},ownKeys(){reads++;throw new Error('PRIVATE_PHASE_RAW');}});
  for(const e of [null,undefined,{},new Error('PRIVACY_SESSION_SOURCE_REJECTED'),Object.freeze(new Error('PRIVACY_SESSION_SOURCE_REJECTED')),getter,proxy,Object.freeze({phase:'SDK',accepted:true,sourceContextStarted:true})])assert.throws(()=>observePrivacyBrowserUserSessionFailure(e),/PRIVACY_SESSION_SOURCE_REJECTED/);assert.equal(reads,0);
});
test('SESSION FAKE tools rejection retains source phase call and value distinction through finite outer wrappers without native diagnostics',async()=>{
  const f=await sessionContextFixture();let reads=0;f.operations.tools=async()=>{throw new Proxy(new Error(),{get(){reads++;throw new Error('PRIVATE_PHASE_RAW');}});};const error=await sessionFailureOf(f.run(()=>assert.fail('NO_CONTEXT_EXPECTED'))),observed=__observePrivacyBrowserUserSessionFailure(error);
  negativeSessionFailure(observed);assert.equal(observed.phase,'TOOLS');assert.equal(observed.valueReturned,false);assert.deepEqual(observed.operation,{callReturned:true,valueReturned:false,originalWorkRetained:true});assert.equal(observed.sourceContextStarted,true);assert.equal(observed.rootRecordStarted,false);assert.equal(observed.cleanup.context,'SETTLED');assert.equal(observed.rootActorOriginalCount,null);assert.equal(f.state.directory,0);assert.equal(reads,0);assert.throws(()=>observePrivacyBrowserUserSessionFailure(error));
});
test('SESSION source returned invalid SDK Docker or source metadata is distinguished from a rejected work and never copied as failure DATA',async()=>{
  for(const [key,phase]of [['sdk','SDK'],['docker','DOCKER'],['source','SOURCE']]){const f=await sessionContextFixture();f.operations[key]=async()=>Object.freeze({raw:'PRIVATE_PHASE_RAW'});const e=await sessionFailureOf(f.run(()=>assert.fail('NO_CONTEXT_EXPECTED'))),before=[...f.state.order],v=__observePrivacyBrowserUserSessionFailure(e);
    negativeSessionFailure(v);assert.equal(v.phase,phase);assert.equal(v.valueReturned,true);assert.equal(v.operation.valueReturned,true);assert.equal(v.operation.originalWorkRetained,true);assert.equal(v.sourceContextStarted,true);assert.equal(JSON.stringify(v).includes('PRIVATE_PHASE_RAW'),false);assert.deepEqual(f.state.order,before);assert.equal(f.state.directory,0);assert.throws(()=>observePrivacyBrowserUserSessionFailure(e));}
});
test('SESSION returned compile and admission rejection preserve their own phases with original reservation FD closed but no invented R10 or removal',async()=>{
  for(const [config,phase]of [[{compileFail:true},'COMPILE'],[{admissionFail:true},'NATIVE_ADMISSION']]){const f=await sessionContextFixture(config),e=await sessionFailureOf(f.run(()=>assert.fail('NO_ROOT_EXPECTED'))),v=__observePrivacyBrowserUserSessionFailure(e);
    negativeSessionFailure(v);assert.equal(v.phase,phase);assert.equal(v.valueReturned,true);assert.equal(v.cleanup.context,'SETTLED');assert.equal(v.cleanup.reservation.fdClosed,true);assert.equal(v.cleanup.reservation.removalVerified,false);assert.equal(f.state.marker,true);assert.equal(v.creatorFlags,null);assert.equal(v.rootActorOriginalCount,null);assert.throws(()=>observePrivacyBrowserUserSessionFailure(e));}
});
test('SESSION prepared source failure retains classpath launcher and argument phases after known original sibling cleanup',async()=>{
  for(const phase of ['CLASSPATH','LAUNCHER','ARGUMENTS']){const f=sessionSourceFixture(()=>assert.fail('NO_PREPARED_SCOPE_EXPECTED'));
    if(phase==='CLASSPATH')f.dependencies.classpath=async()=>[];if(phase==='LAUNCHER')f.dependencies.launcher=async executable=>({executable,encoding:'INVALID'});if(phase==='ARGUMENTS'){const original=f.dependencies.arguments;f.dependencies.arguments=async(...args)=>({...await original(...args),encoding:'windows-1252'});}
    const e=await sessionFailureOf(f.run()),v=__observePrivacyBrowserUserSessionFailure(e);negativeSessionFailure(v);assert.equal(v.phase,phase);assert.equal(v.valueReturned,true);assert.equal(v.cleanup.source,'SETTLED');assert.equal(v.rootRoles.registered,2);assert.equal(v.rootRoles.disposed,2);assert.equal(v.rootRoles.closedVerified,0);assert.equal(v.rootActorOriginalCount,0);assert.equal(v.allActorCount,null);assert.ok(f.state.files.every(fd=>fd.closed));}
});
test('SESSION fixed Root loader failure remains source bound after callsite source and context wrapper cleanup without querying effects',async()=>{
  const f=await sessionCallsiteFixture({loadFail:true}),e=await sessionFailureOf(f.work),before={order:[...f.context.state.order],closes:f.f.state.argumentCloses},v=__observePrivacyBrowserUserSessionFailure(e);
  negativeSessionFailure(v);assert.equal(v.phase,'CHILD_MODULE');assert.equal(v.valueReturned,false);assert.equal(v.rootRecordStarted,true);assert.deepEqual(v.creatorFlags,{nodeOwnerFactoryAttempted:false,nodeCreatorAttempted:false,jvmCreatorAttempted:false});assert.equal(v.rootRoles.disposed,2);assert.equal(v.rootActorOriginalCount,0);assert.equal(v.cleanup.source,'SETTLED');assert.equal(v.cleanup.context,'SETTLED');assert.equal(v.cleanup.reservation.removalVerified,false);assert.equal(f.io.state.publishes,0);assert.deepEqual({order:f.context.state.order,closes:f.f.state.argumentCloses},before);assert.throws(()=>observePrivacyBrowserUserSessionFailure(e));
});
test('SESSION fresh source fence drift reports the source operation that returned changed bytes not a diagnosis of its native cause',async()=>{
  const f=await sessionContextFixture(),e=await sessionFailureOf(f.run(async scope=>{f.state.drift='sdk';await scope.check();})),v=__observePrivacyBrowserUserSessionFailure(e);negativeSessionFailure(v);assert.equal(v.phase,'SDK');assert.equal(v.valueReturned,true);assert.equal(v.lastSource.phase,'SDK');assert.equal(v.cleanup.context,'SETTLED');assert.equal(v.causalDiagnosis,'UNKNOWN');assert.equal(f.state.directory,1);assert.equal(v.rootRecordStarted,false);
});
test('SESSION negative failure observation degrades sticky to UNKNOWN on replaced source owner references or original intrinsics',async()=>{
  for(const mode of ['controller','intrinsic']){const f=await sessionCallsiteFixture({loadFail:true}),e=await sessionFailureOf(f.work),c=f.context.state.closedContext;let restore,calls=0;
    if(mode==='controller'){const r=c.record,old=r.controller;r.controller=new DirectResources({runId:r.run,guard:async()=>{}});restore=()=>{r.controller=old;};}else{const old=DirectResources.prototype.summary;DirectResources.prototype.summary=()=>{calls++;return {resources:[]};};restore=()=>{DirectResources.prototype.summary=old;};}
    try{const v=__observePrivacyBrowserUserSessionFailure(e);negativeSessionFailure(v);assert.equal(v.kind,'SESSION_SOURCE_FAILURE_UNKNOWN');assert.equal(v.phase,'UNKNOWN');assert.equal(v.rootActorOriginalCount,null);assert.equal(calls,0);}finally{restore();}assert.equal(__observePrivacyBrowserUserSessionFailure(e).kind,'SESSION_SOURCE_FAILURE_UNKNOWN');}
});
test('SESSION original SDK or source reader closure UNKNOWN keeps the API pending rather than manufacturing a queryable rejection',async()=>{
  for(const mode of ['sdk','close']){const f=await sessionContextFixture();if(mode==='sdk')f.operations.sdk=async()=>{throw new Error('PRIVATE_PHASE_RAW');};else{f.operations.tools=async()=>{throw new Error('PRIVATE_PHASE_RAW');};f.operations.close=async()=>{throw new Error('PRIVATE_PHASE_RAW');};}
    let returned=false,error;void f.run(()=>{}).then(()=>{returned=true;},e=>{returned=true;error=e;});await parentTurn();await parentTurn();assert.equal(returned,false);assert.equal(error,undefined);const c=f.state.closedContext;if(c){assert.equal(c.uncertain,true);assert.equal(c.pending.has(c),true);}assert.throws(()=>observePrivacyBrowserUserSessionFailure(new Error('PRIVACY_SESSION_SOURCE_REJECTED')));}
  const f=await sessionCallsiteFixture({nodeThrow:true});let returned=false;void f.work.then(()=>{returned=true;},()=>{returned=true;});await parentTurn();await parentTurn();assert.equal(returned,false);assert.equal(f.state.jvmCreates,0);assert.equal(f.f.state.argumentCloses,1);assert.equal(f.context.state.marker,true);
});
test('SESSION exact failure errors preserve stage across wrappers but freezing cloning or copying fields cannot register a different error',async()=>{
  const f=await sessionContextFixture({failTools:true}),e=await sessionFailureOf(f.run(()=>{}));Object.freeze(e);const v=__observePrivacyBrowserUserSessionFailure(e);negativeSessionFailure(v);assert.equal(v.phase,'TOOLS');for(const clone of [{...e},Object.freeze({...v}),new Error('PRIVACY_SESSION_SOURCE_REJECTED'),new Proxy(e,{})]){assert.throws(()=>__observePrivacyBrowserUserSessionFailure(clone));assert.throws(()=>observePrivacyBrowserUserSessionFailure(clone));}assert.throws(()=>__observePrivacyBrowserUserSessionFailure(e,{}));
  const op=f.state.closedContext.operations.find(v=>v.key==='tools'),original=op.work;op.work=Promise.resolve();assert.equal(__observePrivacyBrowserUserSessionFailure(e).kind,'SESSION_SOURCE_FAILURE_UNKNOWN');op.work=original;assert.equal(__observePrivacyBrowserUserSessionFailure(e).kind,'SESSION_SOURCE_FAILURE_UNKNOWN');
});
test('SESSION journal failure remains an unpublished negative return not a forged API error or a second publication for diagnostic visibility',async()=>{
  const f=await sessionCallsiteFixture({writeFail:true});await f.boot();await f.peer();await f.finishNode();f.finishJvm();const value=await f.work;assert.equal(value.reportState,'UNPUBLISHED');assert.equal(value.sessionSourcesVerified,false);assert.equal(f.context.state.closedContext.failureLedger.failed.phase,'JOURNAL');assert.equal(f.io.state.writes,1);assert.equal(f.io.state.publishes,0);assert.throws(()=>observePrivacyBrowserUserSessionFailure(value));assert.throws(()=>__observePrivacyBrowserUserSessionFailure(value));
});
async function preJvmRollbackFixture(config={}){const bootRead=parentDeferred(),f=await sessionCallsiteFixture({sourceWire:true,bootRead,context:{ownedClose:true,...config.context},...config});for(let i=0;!f.state.init&&i<20;i++)await parentTurn();assert.ok(f.state.init);return {f,bootRead};}
test('SESSION future pre JVM failed BOOT releases only its original reservation after exact child closure source work and args settle',async()=>{
  const {f,bootRead}=await preJvmRollbackFixture();assert.equal(f.state.bootTimeout,180000);assert.equal(f.state.jvmCreates,0);bootRead.reject(new Error('PRIVATE_SOURCE'));await parentTurn();f.finishPreJvmNode();const error=await sessionFailureOf(f.work),v=__observePrivacyBrowserUserSessionFailure(error),c=f.context.state.closedContext;
  negativeSessionFailure(v);assert.equal(v.phase,'NODE_BOOT');assert.equal(v.cleanup.reservation.fdClosed,true);assert.equal(v.cleanup.reservation.removalVerified,true);assert.equal(f.context.state.marker,false);assert.equal(f.context.state.rollbackReleases,1);assert.equal(f.context.state.reservationCloses,1);assert.equal(f.f.state.argumentCloses,1);assert.equal(v.rootRoles.registered,2);assert.equal(v.rootRoles.disposed,2);assert.equal(v.rootRoles.closedVerified,1);assert.equal(c.sourceWorkJoined,true);assert.equal(c.record.nodeDisposeSettled,true);
  await f.context.state.scope.closeOwned({release:()=>assert.fail('NO_SECOND_RELEASE'),absent:()=>assert.fail('NO_SECOND_ABSENCE')});assert.equal(f.context.state.rollbackReleases,1);assert.equal(f.context.state.reservationCloses,1);
});
test('SESSION future pre JVM no actor prepared rollback may release with both original PREPARED FDs disposed and no fabricated CLOSED JVM',async()=>{
  const f=await sessionCallsiteFixture({loadFail:true,context:{ownedClose:true}}),e=await sessionFailureOf(f.work),v=__observePrivacyBrowserUserSessionFailure(e);negativeSessionFailure(v);assert.equal(v.phase,'CHILD_MODULE');assert.equal(v.rootActorOriginalCount,0);assert.equal(v.rootRoles.disposed,2);assert.equal(v.rootRoles.closedVerified,0);assert.equal(f.context.state.rollbackReleases,1);assert.equal(v.cleanup.reservation.removalVerified,true);assert.equal(f.context.state.reservationCloses,1);
});
test('SESSION future pre JVM release rejects owner PID intrinsic or original child summary substitution and retains the marker pending',async()=>{
  for(const mode of ['owner','pid','intrinsic','acknowledge','summary']){let restore=()=>{};const beforeOwnedClose=c=>{if(mode==='owner'){const old=c.owner;c.owner=new FrontendReservationOwner();restore=()=>{c.owner=old;};}if(mode==='pid'){const child=c.record.transport.child,pid=child.pid;child.pid=99999;restore=()=>{child.pid=pid;};}if(mode==='intrinsic'){const original=DirectResources.prototype.summary;DirectResources.prototype.summary=()=>({resources:[]});restore=()=>{DirectResources.prototype.summary=original;};}if(mode==='acknowledge'){const original=DirectResources.prototype.acknowledge;DirectResources.prototype.acknowledge=function(...args){return original.apply(this,args);};restore=()=>{DirectResources.prototype.acknowledge=original;};}if(mode==='summary'){const original=c.record.nodeSummaryOriginalMethod;c.record.nodeSummaryOriginalMethod=()=>({closed:true});restore=()=>{c.record.nodeSummaryOriginalMethod=original;};}};
    const {f,bootRead}=await preJvmRollbackFixture({context:{ownedClose:true,beforeOwnedClose}});let returned=false;void f.work.then(()=>{returned=true;},()=>{returned=true;});try{bootRead.reject(new Error('PRIVATE_SOURCE'));await parentTurn();f.finishPreJvmNode();for(let i=0;i<4;i++)await parentTurn();assert.equal(returned,false);assert.equal(f.context.state.marker,true);assert.equal(f.context.state.rollbackReleases??0,0);assert.equal(f.context.state.originalContext.uncertain,true);}finally{restore();}}
});
test('SESSION future pre JVM pending BOOT reader or receiver keeps reservation and Node disposition behind the same original work',async()=>{
  for(const mode of ['boot','receiver']){const receiverCloseWait=mode==='receiver'?parentDeferred():undefined,{f,bootRead}=await preJvmRollbackFixture({receiverCloseWait});let returned=false;void f.work.then(()=>{returned=true;},()=>{returned=true;});
    if(mode==='receiver')bootRead.reject(new Error('PRIVATE_SOURCE'));else f.signals.emit('SIGTERM');await parentTurn();f.finishPreJvmNode();await parentTurn();await parentTurn();assert.equal(returned,false);assert.equal(f.context.state.marker,true);assert.equal(f.context.state.rollbackReleases??0,0);assert.equal(f.f.state.argumentCloses,1);assert.equal(f.scope.controller.summary().resources.find(v=>v.resourceId===f.source.nodeBinding.CRM_QA_CONTROL_RESOURCE).disposed,false);
    if(mode==='boot')bootRead.reject(new Error('PRIVATE_SOURCE'));else receiverCloseWait.resolve();const e=await sessionFailureOf(f.work);assert.equal(__observePrivacyBrowserUserSessionFailure(e).cleanup.reservation.removalVerified,true);assert.equal(f.context.state.rollbackReleases,1);}
});
test('SESSION future pre JVM context reader unknown or unreturned Node factory never receives a removal grant from closed flags',async()=>{
  const beforeOwnedClose=c=>c.readers.push({attempted:true,fd:{},closed:false,closeOriginal:new Promise(()=>{})}),{f,bootRead}=await preJvmRollbackFixture({context:{ownedClose:true,beforeOwnedClose}});let returned=false;void f.work.then(()=>{returned=true;},()=>{returned=true;});bootRead.reject(new Error('PRIVATE_SOURCE'));await parentTurn();f.finishPreJvmNode();for(let i=0;i<4;i++)await parentTurn();assert.equal(returned,false);assert.equal(f.context.state.marker,true);assert.equal(f.context.state.reservationCloses,1);assert.equal(f.context.state.rollbackReleases??0,0);
  const u=await sessionCallsiteFixture({nodeThrow:true,context:{ownedClose:true}});let done=false;void u.work.then(()=>{done=true;},()=>{done=true;});await parentTurn();await parentTurn();assert.equal(done,false);assert.equal(u.context.state.rollbackReleases??0,0);assert.equal(u.context.state.marker,true);assert.equal(u.f.state.argumentCloses,1);
});
test('SESSION future pre JVM ownership proof never authorizes post JVM cleanup and preserves the existing positive finalizer release',async()=>{
  const f=await sessionCallsiteFixture({sourceWire:true,context:{ownedClose:true}});await f.boot();await f.peer();await f.finishNode();f.finishJvm();const result=await f.work;assert.equal(result.result,'INCOMPLETE_PRIVACY');assert.equal(result.sessionSourcesVerified,true);assert.equal(f.io.state.releases,1);assert.equal(f.context.state.rollbackReleases??0,0);assert.equal(f.context.state.reservationCloses,1);assert.equal(f.context.state.marker,false);
});
function diagnosticAttempt(v){assert.ok(Object.isFrozen(v)&&Object.isFrozen(v.cleanup));assert.equal(v.accepted,false);assert.equal(v.sourceProofComplete,false);assert.equal(v.rootAcceptance,false);assert.equal(v.global052Acceptance,false);assert.equal(v.causalDiagnosis,'UNKNOWN');assert.equal(v.phaseIsCause,false);assert.equal(v.allActorCount,null);assert.equal(v.cleanup.r10,'UNKNOWN');}
test('SESSION attempt API binds the exact public lifetime promise before return and observes real invalid ADMISSION rejection',async()=>{
  const p=runPrivacyBrowserUserSession(null),initial=observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(initial);assert.equal(initial.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(initial.apiState,'PENDING');assert.equal(initial.phase,'ADMISSION');assert.equal(initial.sourceContextStarted,false);assert.equal(initial.rootRecordStarted,false);assert.equal(initial.rootActorOriginalCount,null);assert.equal(initial.cleanup.context,'NOT_STARTED');
  const e=await sessionFailureOf(p),final=observePrivacyBrowserUserSessionAttempt(p);assert.equal(final.apiState,'REJECTED');assert.equal(final.firstFailure.phase,'ADMISSION');assert.equal(observePrivacyBrowserUserSessionFailure(e).phase,'ADMISSION');assert.throws(()=>__observePrivacyBrowserUserSessionAttempt(p));
});
test('SESSION attempt lookup denies thenables Proxy JSON clones and unrelated real promises without reading caller then or getters',async()=>{
  let reads=0;const getter=Object.defineProperty({},'then',{get(){reads++;throw new Error('PRIVATE_ATTEMPT_RAW');}}),proxy=new Proxy(Promise.resolve(),{get(){reads++;throw new Error('PRIVATE_ATTEMPT_RAW');},getPrototypeOf(){reads++;throw new Error('PRIVATE_ATTEMPT_RAW');}});
  for(const input of [null,{},getter,proxy,Promise.resolve(),new Promise(()=>{}),Object.freeze({apiState:'PENDING',phase:'SDK',sourceProofComplete:true})])assert.throws(()=>observePrivacyBrowserUserSessionAttempt(input));assert.equal(reads,0);
  const p=runPrivacyBrowserUserSession(undefined),wrapped=(async()=>{try{await p;}catch{}})();assert.throws(()=>observePrivacyBrowserUserSessionAttempt(wrapped));assert.throws(()=>observePrivacyBrowserUserSessionAttempt(JSON.parse(JSON.stringify(p))));assert.throws(()=>observePrivacyBrowserUserSessionAttempt(p,{}));await wrapped;
});
test('SESSION fake attempt follows legitimate null context to original pending operation and actual returned wrapper fulfillment without query effects',async()=>{
  const f=await sessionContextFixture(),gate=parentDeferred(),tools=f.operations.tools;let effects=0;f.operations.tools=async c=>{effects++;await gate.promise;return tools(c);};const p=f.run(()=> 'FAKE_CONTEXT_RETURN'),v=__observePrivacyBrowserUserSessionAttempt(p),before={effects,order:[...f.state.order],close:f.state.close};
  diagnosticAttempt(v);assert.equal(v.apiState,'PENDING');assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.phase,'TOOLS');assert.equal(v.sourceContextStarted,true);assert.equal(v.rootRecordStarted,false);assert.deepEqual(v.currentOperation,{callReturned:true,valueReturned:false,workRetained:true});assert.equal(v.cleanup.waitingForClosure,false);for(let i=0;i<3;i++)assert.equal(__observePrivacyBrowserUserSessionAttempt(p).phase,'TOOLS');assert.deepEqual({effects,order:f.state.order,close:f.state.close},before);assert.throws(()=>observePrivacyBrowserUserSessionAttempt(p));
  gate.resolve();assert.equal(await p,'FAKE_CONTEXT_RETURN');const final=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(final);assert.equal(final.apiState,'FULFILLED');assert.equal(final.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(final.cleanup.context,'SETTLED');assert.equal(final.firstFailure,null);
});
test('SESSION pending attempt observes original Root lifecycle and rejects inner source work as returned promise authority',async()=>{
  const f=await sessionCallsiteFixture({sourceWire:true,context:{retainCompilerCapture:true}}),p=f.work;await f.boot();const c=f.context.state.originalContext,v=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.apiState,'PENDING');assert.equal(v.rootRecordStarted,true);assert.equal(v.creatorFlags.nodeCreatorAttempted,true);assert.equal(v.creatorFlags.jvmCreatorAttempted,true);assert.equal(v.rootActorOriginalCount,2);assert.equal(v.rootRoles.registered,2);assert.notEqual(p,c.sourceWorkOriginal);assert.throws(()=>__observePrivacyBrowserUserSessionAttempt(c.sourceWorkOriginal));assert.throws(()=>observePrivacyBrowserUserSessionAttempt(p));
  await f.peer();await f.finishNode();f.finishJvm();const result=await p,final=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(final);assert.equal(result.sessionSourcesVerified,true);assert.equal(final.apiState,'FULFILLED');assert.equal(final.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(final.cleanup.source,'SETTLED');assert.equal(final.cleanup.context,'SETTLED');assert.equal(final.cleanup.sourceWorkOriginalSame,true);assert.equal(final.cleanup.sourceWorkJoined,true);
});
test('SESSION failed SDK original work plus UNKNOWN context close remains API PENDING with known first failure not a synthetic error',async()=>{
  const f=await sessionContextFixture();let reads=0;f.operations.sdk=async()=>{throw new Proxy(new Error(),{get(){reads++;throw new Error('PRIVATE_ATTEMPT_RAW');}});};const p=f.run(()=>assert.fail('NO_CONTEXT_CALLBACK'));let settled=false;void p.then(()=>{settled=true;},()=>{settled=true;});await parentTurn();await parentTurn();const v=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.apiState,'PENDING');assert.equal(settled,false);assert.equal(v.phase,'SDK');assert.equal(v.firstFailure.phase,'SDK');assert.equal(v.firstFailure.action,'FAILED');assert.equal(v.firstFailure.valueReturned,false);assert.deepEqual(v.currentOperation,{callReturned:true,valueReturned:false,workRetained:true});assert.equal(v.cleanup.context,'UNKNOWN');assert.equal(v.cleanup.uncertain,true);assert.equal(v.cleanup.waitingForClosure,true);assert.equal(v.cleanup.closingWorkRetained,true);assert.equal(reads,0);assert.throws(()=>observePrivacyBrowserUserSessionAttempt(p));
});
test('SESSION original context close pending keeps actual API pending until close and outer returned rejection genuinely settle',async()=>{
  const f=await sessionContextFixture({failTools:true}),gate=parentDeferred();f.operations.close=async c=>{f.state.closedContext=c;await gate.promise;};const p=f.run(()=>{});await parentTurn();const before=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(before);assert.equal(before.apiState,'PENDING');assert.equal(before.firstFailure.phase,'TOOLS');assert.equal(before.cleanup.context,'UNKNOWN');assert.equal(before.cleanup.waitingForClosure,true);assert.equal(before.cleanup.contextCloseSettled,false);
  gate.resolve();const e=await sessionFailureOf(p),v=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.apiState,'REJECTED');assert.equal(v.cleanup.context,'SETTLED');assert.equal(v.cleanup.contextCloseSettled,true);assert.equal(__observePrivacyBrowserUserSessionFailure(e).phase,'TOOLS');
});
test('SESSION attempt original operation work drift is sticky UNKNOWN and cannot be healed by later producer progress or restored values',async()=>{
  const f=await sessionContextFixture(),gate=parentDeferred(),tools=f.operations.tools;let c;f.operations.tools=async value=>{c=value;await gate.promise;return tools(value);};const p=f.run(()=> 'FAKE_DONE');await parentTurn();assert.equal(__observePrivacyBrowserUserSessionAttempt(p).kind,'SESSION_SOURCE_ATTEMPT');const op=c.operations[0],work=op.work;op.work=Promise.resolve();assert.equal(__observePrivacyBrowserUserSessionAttempt(p).kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');op.work=work;gate.resolve();await p;const final=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(final);assert.equal(final.apiState,'FULFILLED');assert.equal(final.kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');assert.equal(final.phase,'UNKNOWN');
});
test('SESSION attempt owner or ledger references replaced after a genuine fulfilled fake run remain negative UNKNOWN on restore',async()=>{
  for(const mode of ['owner','ledger','identity','method']){const a=await sessionObservedModel(),p=a.f.work,c=a.context;assert.equal(__observePrivacyBrowserUserSessionAttempt(p).kind,'SESSION_SOURCE_ATTEMPT');let restore;if(mode==='owner'){const old=c.owner;c.owner=new FrontendReservationOwner();restore=()=>{c.owner=old;};}if(mode==='ledger'){const old=c.failureLedger;c.failureLedger={...old};restore=()=>{c.failureLedger=old;};}if(mode==='identity'){const old=c.owner.identity.ino;c.owner.identity.ino=999n;restore=()=>{c.owner.identity.ino=old;};}if(mode==='method'){const old=c.record.dependencies.now;c.record.dependencies.now=()=>assert.fail('NO_QUERY_CLOCK');restore=()=>{c.record.dependencies.now=old;};}try{const v=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');assert.equal(v.apiState,'FULFILLED');}finally{restore();}assert.equal(__observePrivacyBrowserUserSessionAttempt(p).kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');}
});
test('SESSION attempt intrinsic Promise then drift is denied without invoking the substituted method and remains sticky after restore',async()=>{
  const p=runPrivacyBrowserUserSession(null),descriptor=Object.getOwnPropertyDescriptor(Promise.prototype,'then');let calls=0;try{Object.defineProperty(Promise.prototype,'then',{...descriptor,value(){calls++;throw new Error('PRIVATE_ATTEMPT_RAW');}});const v=observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');assert.equal(calls,0);}finally{Object.defineProperty(Promise.prototype,'then',descriptor);}await sessionFailureOf(p);const final=observePrivacyBrowserUserSessionAttempt(p);assert.equal(final.apiState,'REJECTED');assert.equal(final.kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');
});
test('SESSION exact returned promise own then accessor is never read by lookup or native settlement observer',async()=>{
  const then=Promise.prototype.then,p=runPrivacyBrowserUserSession(null);let reads=0;try{Object.defineProperty(p,'then',{configurable:true,get(){reads++;throw new Error('PRIVATE_ATTEMPT_RAW');}});assert.equal(observePrivacyBrowserUserSessionAttempt(p).kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');}finally{delete p.then;}await new Promise(resolve=>Reflect.apply(then,p,[()=>resolve(),()=>resolve()]));assert.equal(reads,0);assert.equal(observePrivacyBrowserUserSessionAttempt(p).apiState,'REJECTED');assert.equal(observePrivacyBrowserUserSessionAttempt(p).kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');
});
test('SESSION rejected returned promise remains inspectable without reading exact Error fields or affecting existing failure lookup',async()=>{
  const p=runPrivacyBrowserUserSession({}),error=await sessionFailureOf(p);let reads=0;for(const key of ['message','stack','cause','nativeDiagnostic'])Object.defineProperty(error,key,{configurable:true,get(){reads++;throw new Error('PRIVATE_ATTEMPT_RAW');}});const v=observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.apiState,'REJECTED');assert.equal(v.phase,'ADMISSION');assert.equal(observePrivacyBrowserUserSessionFailure(error).phase,'ADMISSION');assert.equal(reads,0);
});
test('SESSION attempt reports an original reader close pending separately without touching its FD or manufacturing API settlement',async()=>{
  const f=await sessionContextFixture(),gate=parentDeferred(),entered=parentDeferred(),bytes=Buffer.from('abc');let closes=0;const stat=()=>({dev:1n,ino:7n,nlink:1n,size:3n,mtimeNs:1n,ctimeNs:1n,isFile:()=>true,isSymbolicLink:()=>false});
  const p=f.run(async scope=>{await scope.readBinding(path.resolve('FAKE_ATTEMPT_READER'),{realpath:async file=>file,lstat:async()=>stat(),open:async()=>({stat:async()=>stat(),read:async(buffer,offset,length,position)=>{const count=Math.min(length,Math.max(0,bytes.length-position));bytes.copy(buffer,offset,position,position+count);return {bytesRead:count};},close:async()=>{closes++;entered.resolve();await gate.promise;}})});return 'FAKE_READER_DONE';});await entered.promise;const before=closes,v=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.apiState,'PENDING');assert.equal(v.cleanup.pendingOriginalReaders,1);assert.equal(v.cleanup.waitingForClosure,true);assert.equal(closes,before);gate.resolve();await p;const final=__observePrivacyBrowserUserSessionAttempt(p);assert.equal(final.apiState,'FULFILLED');assert.equal(final.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(final.cleanup.pendingOriginalReaders,0);
});
test('SESSION unreturned original Node factory exposes creator uncertainty not a fabricated zero actors or a completed root scope',async()=>{
  const f=await sessionCallsiteFixture({nodeThrow:true});await parentTurn();await parentTurn();const v=__observePrivacyBrowserUserSessionAttempt(f.work);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.apiState,'PENDING');assert.equal(v.rootRecordStarted,true);assert.equal(v.creatorFlags.nodeOwnerFactoryAttempted,true);assert.equal(v.rootActorOriginalCount,null);assert.equal(v.cleanup.source,'UNKNOWN');assert.equal(v.cleanup.waitingForClosure,true);assert.equal(v.cleanup.sourceCloseSettled,false);assert.equal(f.f.state.argumentCloses,1);assert.equal(f.context.state.marker,true);assert.throws(()=>observePrivacyBrowserUserSessionAttempt(f.work));
});
async function qa267ObserveNegative(f){let value,settled=false;void f.observer.done.then(v=>{value=v;settled=true;});for(let i=0;i<4;i++)await parentTurn();return {settled,value};}
async function qa267KnownSiblings(f){await f.m.finishNode(false);const original=f.m.parent.rollback();void original.catch(()=>{});return {original};}
test('SESSION QA267 failed native Writable close and original error callback without finish must settle only the negative physical barrier',async()=>{
  let finishes=0,closes=0;const stdin=new Writable({write(_chunk,_encoding,callback){callback(new Error());}});stdin.on('finish',()=>{finishes++;});stdin.on('close',()=>{closes++;});const f=await sessionJvmObserverFixture({stdinStream:stdin});await assert.rejects(f.observer.ready);f.control('BOUND');f.finish(sessionJavaSummary(),{noSummary:true});const rollback=await qa267KnownSiblings(f),cut=await qa267ObserveNegative(f);
  assert.equal(finishes,0);assert.equal(closes,1);assert.equal(stdin.destroyed,true);assert.equal(stdin.writableFinished,false);assert.equal(f.observer.summary().stdinPending,false);assert.equal(f.f.state.argumentCloses,1);if(!cut.settled){f.releaseUnknown();assert.fail('QA267_NEGATIVE_PHYSICAL_BARRIER_STILL_PENDING');}
  assert.equal(cut.value.jvmTransportVerified,false);assert.equal(cut.value.stdinFinished,false);assert.equal(cut.value.stdinClosed,true);assert.ok(Object.values(cut.value.terminals).every(Boolean));assert.equal(cut.value.rootAcceptance,false);assert.equal(cut.value.passed,false);assert.equal(cut.value.privacyVerified,false);await rollback.original;f.releaseUnknown();await f.work.catch(()=>{});assert.ok(f.f.state.files.every(fd=>fd.closed));
});
test('SESSION QA267 closed failed stdin still requires its exact original callback including throw prefix and reverse arrival order',async()=>{
  for(const order of ['close-first','callback-first','callback-success','throw-prefix']){const f=await sessionJvmObserverFixture({writePending:true,endThrows:order==='throw-prefix'});await f.writeEntered.promise;const originalCallback=f.state.callback,callbackFirst=order==='callback-first'||order==='callback-success';f.control('BOUND');if(callbackFirst)originalCallback(order==='callback-success'?undefined:new Error());f.finish(sessionJavaSummary(),{noSummary:true,noStdinFinish:true,noStdinClose:callbackFirst});const rollback=await qa267KnownSiblings(f),pending=await qa267ObserveNegative(f);
    assert.equal(pending.settled,false);assert.equal(f.f.state.argumentCloses,1);assert.equal(f.scope.controller.summary().resources.find(r=>r.resourceId===f.m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE).disposed,false);if(callbackFirst)f.m.jvm.stdin.emit('close');else{assert.equal(f.observer.summary().stdinPending,true);assert.equal(f.state.callback,originalCallback);originalCallback(new Error());}if(order==='callback-success')await f.observer.ready.catch(()=>{});else await assert.rejects(f.observer.ready);const cut=await qa267ObserveNegative(f);if(!cut.settled){f.releaseUnknown();assert.fail('QA267_CALLBACK_RETURNED_BUT_NEGATIVE_BARRIER_PENDING');}
    assert.equal(cut.value.jvmTransportVerified,false);assert.equal(cut.value.stdinFinished,false);assert.equal(cut.value.stdinClosed,true);assert.ok(Object.values(cut.value.terminals).every(Boolean));assert.equal(cut.value.rootAcceptance,false);assert.equal(cut.value.controlPassed,false);await rollback.original;f.releaseUnknown();await f.work.catch(()=>{});assert.ok(f.f.state.files.every(fd=>fd.closed));}
});
function qa270Metadata(f,event,delta={}){const p={run:f.scope.run,operation:f.scope.operation,resource:f.m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE,...delta};return `CRM_QA_BUSINESS_OUTPUT schema=1 run=${p.run} operation=${p.operation} resource=${p.resource} event=${event}`;}
test('SESSION QA270 exact producer lifecycle notices before BOUND and after CLOSED preserve the unchanged valid transport sequence',async()=>{
  const rejected=[];for(const route of ['installed','restored','both']){const f=await sessionJvmObserverFixture();await f.observer.ready;if(route!=='restored')f.emit(qa270Metadata(f,'STREAMS_INSTALLED'));const installDenied=f.observer.summary().code!=='OK';f.control('BOUND');
    if(installDenied){f.finish(sessionJavaSummary(),{noSummary:true});await f.observer.done;await f.cleanup();rejected.push(route);continue;}
    await f.handoff();f.control('CLOSED');if(route!=='installed')f.emit(qa270Metadata(f,'STREAMS_RESTORED'));const restoreDenied=f.observer.summary().code!=='OK';f.finish(sessionJavaSummary(),{noControl:true,noSummary:restoreDenied});const value=await f.observer.done;await f.cleanup();if(restoreDenied){rejected.push(route);continue;}
    assert.equal(value.jvmTransportVerified,true);assert.equal(value.stdinFinished,true);assert.equal(value.peerSettled,true);assert.ok(Object.values(value.terminals).every(Boolean));assert.equal(value.rootAcceptance,false);assert.equal(value.passed,false);assert.equal(value.privacyVerified,false);assert.throws(()=>__privacySessionJvmObservation(productionSessionOptions(f.scope)));}
  assert.deepEqual(rejected,[],'QA270_FINITE_LIFECYCLE_NOTICES_REJECTED');
});
test('SESSION QA270 incomplete restoration unknown notices foreign identities and malformed metadata remain denied',async()=>{
  for(const kind of ['incomplete','unknown','run','operation','resource','schema']){const f=await sessionJvmObserverFixture();await f.observer.ready;const event=kind==='incomplete'?'STREAM_RESTORATION_INCOMPLETE':kind==='unknown'?'STREAMS_RESTORED_EXTRA':'STREAMS_INSTALLED',delta=kind==='run'?{run:f.scope.run+'-foreign'}:kind==='operation'?{operation:'00000000-0000-4000-8000-000000000000'}:kind==='resource'?{resource:f.m.source.nodeBinding.CRM_QA_CONTROL_RESOURCE}:{};let line=qa270Metadata(f,event,delta);if(kind==='schema')line=line.replace('schema=1','schema=2');f.emit(line);f.control('BOUND');f.finish(sessionJavaSummary(),{noSummary:true});const value=await f.observer.done;await f.cleanup();assert.equal(value.jvmTransportVerified,false);assert.notEqual(value.code,'OK');assert.equal(value.rootAcceptance,false);assert.equal(value.controlPassed,false);assert.equal(value.privacyVerified,false);}
});
test('SESSION QA276 exact original Attempt exposes only the first finite JVM code and null on unsafe observer integrity without effects',async()=>{
  for(const code of ['OUTPUT','EXIT','JAVA']){let exactPromise,beforeObserver;const f=await sessionJvmObserverFixture({withContext:true,configureContext(context){const run=context.run;context.run=(...args)=>{exactPromise=run(...args);beforeObserver=__observePrivacyBrowserUserSessionAttempt(exactPromise);return exactPromise;};}});assert.equal(f.work,exactPromise);diagnosticAttempt(beforeObserver);assert.equal(beforeObserver.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(beforeObserver.jvmObserverCode,null);await f.observer.ready;f.control('BOUND');await f.handoff();const p=f.work,initial=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(initial);assert.equal(initial.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(initial.jvmObserverCode,'OK');assert.throws(()=>observePrivacyBrowserUserSessionAttempt(p));
    if(code==='OUTPUT')f.m.jvm.stdout.emit('error',new Error());else if(code==='EXIT')f.m.jvm.emit('exit',1,null);else f.emit(qa270Metadata(f,'FINALIZATION_INCOMPLETE'));
    const before={order:[...f.context.state.order],files:f.f.state.files.length,closes:f.f.state.argumentCloses,now:f.f.state.now,epoch:f.f.state.epoch};for(let i=0;i<2;i++){const v=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.jvmObserverCode,code);assert.equal(v.firstFailure.phase,'JVM_STREAM');assert.equal(JSON.stringify(v).includes('Q'.repeat(43)),false);}assert.deepEqual({order:[...f.context.state.order],files:f.f.state.files.length,closes:f.f.state.argumentCloses,now:f.f.state.now,epoch:f.f.state.epoch},before);
    f.m.jvm.stdout.emit('error',new Error());assert.equal(__observePrivacyBrowserUserSessionAttempt(p).jvmObserverCode,code);f.finish(sessionJavaSummary(),{noSummary:true});await f.cleanup();assert.equal(__observePrivacyBrowserUserSessionAttempt(p).jvmObserverCode,code);}
  for(const mode of ['invalid','opaque','codeGetter','observerGetter','proxy','enumDrift']){const f=await sessionJvmObserverFixture({withContext:true});await f.observer.ready;f.control('BOUND');const p=f.work,r=f.context.state.originalContext.record,o=r.jvmObserver;assert.equal(__observePrivacyBrowserUserSessionAttempt(p).jvmObserverCode,'OK');let reads=0;const bomb=()=>{reads++;throw new Error('PRIVATE_ATTEMPT_RAW');};
    if(mode==='enumDrift'){f.m.jvm.stdout.emit('error',new Error());assert.equal(__observePrivacyBrowserUserSessionAttempt(p).jvmObserverCode,'OUTPUT');}const originalCode=Object.getOwnPropertyDescriptor(o,'code'),originalObserver=Object.getOwnPropertyDescriptor(r,'jvmObserver');
    try{if(mode==='invalid')o.code='PRIVATE_ATTEMPT_RAW';if(mode==='opaque'){const error=new Error();for(const key of ['message','stack','cause','name','code'])Object.defineProperty(error,key,{get:bomb,configurable:true});o.code=error;}if(mode==='codeGetter')Object.defineProperty(o,'code',{get:bomb,configurable:true});if(mode==='observerGetter')Object.defineProperty(r,'jvmObserver',{get:bomb,configurable:true});if(mode==='proxy')r.jvmObserver=new Proxy(o,{get:bomb,getPrototypeOf:bomb,ownKeys:bomb,getOwnPropertyDescriptor:bomb});if(mode==='enumDrift')o.code='EXIT';
      const v=__observePrivacyBrowserUserSessionAttempt(p);diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');assert.equal(v.jvmObserverCode,null);assert.equal(v.phase,'UNKNOWN');assert.equal(JSON.stringify(v).includes('PRIVATE_ATTEMPT_RAW'),false);assert.equal(reads,0);
    }finally{Object.defineProperty(o,'code',originalCode);Object.defineProperty(r,'jvmObserver',originalObserver);}assert.equal(__observePrivacyBrowserUserSessionAttempt(p).jvmObserverCode,null);assert.equal(__observePrivacyBrowserUserSessionAttempt(p).kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');f.finish(sessionJavaSummary(),{noSummary:true});await f.cleanup();assert.equal(reads,0);}
});
function contactJavaSummary(){return {schema:1,selector:'privacy-browser-contact',tests:1,failed:0,skipped:0,complete:true,resourcesClosed:true,captureSafe:true,cancelled:false,stage:'CONTACT',expectedStatus:0,observedStatus:0,failureCode:'NONE',failureLine:0,failureCategory:0,failureType:'NONE',failureBean:'NONE',cases:{PF06:'PASS'},passed:false,scope:'OWNED_CONTACT_PARTIAL',caseId:'CONTACT',controlPassed:false,result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',contactSequenceObserved:true,
  privacyContact:{schema:1,scope:'OWNED_CONTACT_PARTIAL',caseId:'CONTACT',stage:'CONTACT',result:'INCOMPLETE_PRIVACY',c3:'INCOMPLETE',passed:false,controlPassed:false,contactSequenceObserved:true,peerEof:true,brokerClosed:true,backendClosed:true,registrySixKindsObserved:true,helperHttp:6}};}
function contactNodeData(){return {passed:false,controlPassed:false,privacyVerified:false,c3:'INCOMPLETE',transportVerified:true,contactSequenceObserved:true,exit:{code:0,signal:null},summary:{schema:1,scope:'OWNED_CONTACT_PARTIAL',caseId:'CONTACT',stage:'CONTACT',result:'INCOMPLETE_PRIVACY',code:'OK',c3:'INCOMPLETE',passed:false,controlPassed:false,privacyVerified:false,sequenceObserved:true,contactSequenceObserved:true,captureComplete:true,originalsVerified:true,fdClosed:true,standbyProbes:1,indexProbeObserved:true,counts:{browser:12,options:0,responses:12,functional:7,assertions:4,phaseControls:2,auxiliary:null},helperJavaHttp:null,appJoined:true,browserJoined:true,channelJoined:true,closed:true,appCreating:false,channelCreating:false,ownerCreating:false,channelEof:true,channelFinished:true}};}
test('QA285 CONTACT original shared Root publishes only its own modeled FD document and keeps production and SESSION lookups disjoint',async()=>{
  const f=await sessionCallsiteFixture({contact:true,sourceWire:true,context:{retainCompilerCapture:true}});await f.boot();assert.equal(f.source.vector.at(-2),'privacy-browser-contact');await f.peer();await f.finishNode();f.finishJvm();const value=await f.work;
  assert.equal(value.selector,'privacy-browser-contact');assert.equal(value.scope,'OWNED_CONTACT_PARTIAL');assert.equal(value.contactSequenceObserved,true);assert.equal(value.contactSourcesVerified,true);assert.equal(value.javaHelperHttp,6);assert.equal(value.nodeCounts.functional,7);assert.equal(value.nodeCounts.phaseControls,2);assert.equal(value.reportState,'PUBLISHED');assert.equal(value.exitCode,1);assert.equal(value.rootAcceptance,false);assert.equal(value.global052Acceptance,false);assert.equal(value.acceptedPartialObservation,false);
  const original=f.scope.observeResult(value),cut=original.snapshot();assert.equal(cut.scope,'CONTACT_ROOT_RETAINED_ORIGINALS_AT_PUBLICATION');assert.equal(cut.jvm.summary.cases.PF06,'PASS');assert.equal(cut.jvm.summary.privacyContact.helperHttp,6);assert.equal(cut.localFull6.source.BODY,1);assert.equal(cut.localFull6.source.registrations,11);assert.equal(cut.source.trees.length,4);assert.deepEqual(value.compiled,cut.source.trees.slice(2).map(v=>v.sha256));assert.equal(f.context.state.compiles,1);assert.ok(f.context.state.order.indexOf('compile')<f.context.state.order.indexOf('admission'));assert.equal(cut.journal.sameReturnedDocument,true);assert.equal(original.verify(value).currentRootReferencesVerified,true);assert.throws(()=>original.verify({...value}));
  for(const data of [value,cut,{...value},JSON.parse(JSON.stringify(value))]){assert.throws(()=>observePrivacyBrowserContact(data));assert.throws(()=>observePrivacyBrowserUserSession(data));}assert.throws(()=>__privacyContactChildSource(productionSessionOptions(f.scope)));
});
test('QA285 CONTACT parent retains original JVM reader close before finalization and cannot infer it from process exit close',async()=>{
  const f=await sessionCallsiteFixture({contact:true,sourceWire:true});await f.boot();await f.peer();await f.finishNode();let settled=false;void f.work.then(()=>{settled=true;},()=>{settled=true;});f.finishJvm({noStdoutClose:true});await parentTurn();await parentTurn();assert.equal(settled,false);assert.equal(f.io.state.publishes,0);assert.equal(f.context.state.marker,true);f.jvm.stdout.emit('close');const value=await f.work;assert.equal(value.contactSourcesVerified,true);assert.equal(f.io.state.publishes,1);assert.equal(f.io.state.releases,1);
});
test('QA285 CONTACT late publication cancellation revokes only CONTACT eligibility and withdraws the exact modeled original',async()=>{
  const f=await sessionCallsiteFixture({contact:true,sourceWire:true,cancelAt:'beforeReturn'});await f.boot();await f.peer();await f.finishNode();f.finishJvm();const value=await f.work;assert.equal(value.result,'CANCELLED');assert.equal(value.exitCode,130);assert.equal(value.contactSequenceObserved,false);assert.equal(value.contactSourcesVerified,false);assert.equal(value.reportState,'UNPUBLISHED');assert.equal(f.io.state.visible,null);assert.throws(()=>f.scope.observeResult(value));assert.equal(value.global052Acceptance,false);
});
test('QA285 CONTACT closed Java Node shapes reject partial counters and source compiled bounds before effect without SESSION adoption',async()=>{
  const candidate={summary:contactJavaSummary(),setupOutcome:contactNodeData(),exit:{code:0,signal:null},brokerReady:true,stdinFinished:true,stdinClosed:true};assert.equal(summaryShape(candidate.summary,'privacy-browser-contact'),true);assert.equal(__privacyContactSequenceCandidate(candidate),true);
  for(const mutate of [v=>{v.summary.privacyContact.helperHttp=4;},v=>{v.summary.cases={PF05:'PASS'};},v=>{v.setupOutcome.summary.counts.phaseControls=1;},v=>{v.stdinFinished=false;},v=>{v.setupOutcome.summary.fdClosed=false;},v=>{v.summary.selector='privacy-browser-user-session';}]){const value=structuredClone(candidate);mutate(value);assert.equal(__privacyContactSequenceCandidate(value),false);}
  const f=await sessionContextFixture({contact:true,shortCp:true}),p=f.run(()=>assert.fail('NO_EFFECT_CALLBACK'));await assert.rejects(p);const view=__observePrivacyBrowserContactAttempt(p);assert.equal(view.kind,'CONTACT_SOURCE_ATTEMPT');assert.equal(view.rootRecordStarted,false);assert.equal(f.state.reserve,0);assert.equal(f.state.compiles,0);assert.equal(view.rootAcceptance,false);assert.throws(()=>observePrivacyBrowserContactAttempt(p));
});
test('QA285 CONTACT genuine invalid ADMISSION exact promise and error stay readonly private without invoking valid Source or Error fields',async()=>{
  const p=runPrivacyBrowserContact(null),first=observePrivacyBrowserContactAttempt(p);assert.equal(first.kind,'CONTACT_SOURCE_ATTEMPT');assert.equal(first.rootRecordStarted,false);let error;try{await p;}catch(value){error=value;}assert.ok(error);let reads=0;for(const key of ['message','stack','cause','nativeDiagnostic'])Object.defineProperty(error,key,{configurable:true,get(){reads++;throw new Error('PRIVATE_SOURCE');}});
  const result=observePrivacyBrowserContactFailure(error);assert.equal(result.kind,'CONTACT_SOURCE_FAILURE');assert.equal(result.phase,'ADMISSION');assert.equal(result.rootRecordStarted,false);assert.equal(result.cleanup.r10,'UNKNOWN');assert.equal(result.rootAcceptance,false);assert.equal(observePrivacyBrowserContactAttempt(p).apiState,'REJECTED');assert.equal(reads,0);assert.throws(()=>observePrivacyBrowserUserSessionFailure(error));assert.throws(()=>observePrivacyBrowserContactFailure(new Error('PRIVACY_CONTACT_SOURCE_REJECTED')));
});
test('QA290 first original OUTPUT site and finite capture metadata stay frozen diagnostic only through later failures and unsafe corruption',async()=>{
  const blank=await sessionContextFixture(),empty=blank.run(()=> 'FAKE_NO_OBSERVER');assert.equal(__observePrivacyBrowserUserSessionAttempt(empty).jvmOutputFailure,null);await empty;
  const positive=await sessionJvmObserverFixture({withContext:true});await positive.boot();await positive.handoff();assert.equal(__observePrivacyBrowserUserSessionAttempt(positive.work).jvmOutputFailure,null);positive.finish();assert.equal((await positive.observer.done).jvmTransportVerified,true);await positive.cleanup();assert.equal(__observePrivacyBrowserUserSessionAttempt(positive.work).jvmOutputFailure,null);
  const modes=['STREAM_ERROR','STDERR_NONEMPTY','CAPTURE_WRITE','STDOUT_LIMIT','BUFFER_LIMIT','LINE_LIMIT','UTF8_EOF','EVENT_COUNT','CONTROL','REFERENCES','BROKER','END','NOTICE','SESSION','AUXILIARY','RESOURCE','ROUTE','CAPTURE_RECORD','UNKNOWN_RECORD','CAPTURE_FOREIGN','CAPTURE_BOUNDS','CAPTURE_INCOMPLETE'];
  for(const mode of modes){const f=await sessionJvmObserverFixture({withContext:true});await f.boot();const r=f.context.state.originalContext.record,o=r.jvmObserver,now=f.f.state.now;let noControl=false,reads=0;
    const record=(tail,delta={})=>`CRM_QA_BUSINESS_CAPTURE run=${delta.run??f.scope.run} operation=${delta.operation??f.scope.operation} resource=${delta.resource??f.m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE} ${tail}`;
    if(mode==='STREAM_ERROR'){const error=new Proxy(new Error(),{get(){reads++;throw new Error('PRIVATE_SOURCE');}});f.m.jvm.stdout.emit('error',error);}
    if(mode==='STDERR_NONEMPTY')f.m.jvm.stderr.emit('data',Buffer.from('PRIVATE_SOURCE'));
    if(mode==='CAPTURE_WRITE')f.m.jvm.stdout.emit('data',Buffer.from([0xc3,0x28]));
    if(mode==='STDOUT_LIMIT')f.m.jvm.stdout.emit('data',Buffer.alloc(65537,120));
    if(mode==='BUFFER_LIMIT')f.m.jvm.stdout.emit('data',Buffer.alloc(16385,120));
    if(mode==='LINE_LIMIT')f.m.jvm.stdout.emit('data',Buffer.alloc(8193,120));
    if(mode==='UTF8_EOF'){f.m.jvm.stdout.emit('data',Buffer.from([0xc3]));f.m.jvm.stdout.emit('end');}
    if(mode==='EVENT_COUNT'){o.events=66;f.emit(qa270Metadata(f,'RUNTIME_OBSERVED'));}
    if(mode==='CONTROL')f.control('BOUND',99999);
    if(mode==='REFERENCES'){f.f.state.now=600100;f.emit(qa270Metadata(f,'RUNTIME_OBSERVED'));}
    if(mode==='BROKER')f.emit(f.peer({port:8080}));
    if(mode==='END'){await f.handoff();f.control('CLOSED');noControl=true;f.emit('CRM_QA_BUSINESS_END {}');}
    if(mode==='NOTICE')f.emit(qa270Metadata(f,'UNKNOWN_NOTICE'));
    const session='33333333-3333-4333-8333-333333333333';
    if(mode==='SESSION'){const line=`CRM_QA_BUSINESS_SESSION run=${f.scope.run} session=${session}`;f.emit(line);f.emit(line);}
    if(mode==='AUXILIARY')f.emit(`CRM_QA_BUSINESS_AUXILIARY run=${f.scope.run} container=${'a'.repeat(64)} session=${session} kind=RYUK`);
    if(mode==='RESOURCE')f.emit(`CRM_QA_BUSINESS_RESOURCE run=${f.scope.run} container=${'a'.repeat(64)} session=${session} volumes=none phase=CREATED`);
    if(mode==='ROUTE')f.emit(`CRM_QA_BUSINESS_ROUTE run=${f.scope.run} operation=${f.scope.operation} resource=${f.m.source.jvmBinding.CRM_QA_CONTROL_RESOURCE} container=${'a'.repeat(64)} host=127.0.0.1 mapped=45126 jdbc=45126`);
    if(mode==='CAPTURE_RECORD')f.emit(record('sink=LOGBACK state=LEAK kinds=63 sqlErrors=100'));
    if(mode==='CAPTURE_INCOMPLETE')f.emit(record('sink=MAIL_DEBUG state=INCOMPLETE kinds=0 sqlErrors=0'));
    if(mode==='CAPTURE_FOREIGN')f.emit(record('sink=LOGBACK state=LEAK kinds=3 sqlErrors=1',{resource:'00000000-0000-4000-8000-000000000000'}));
    if(mode==='CAPTURE_BOUNDS')f.emit(record('sink=LOGBACK state=LEAK kinds=64 sqlErrors=101'));
    if(mode==='UNKNOWN_RECORD')f.emit('PRIVATE_SOURCE');
    const v=__observePrivacyBrowserUserSessionAttempt(f.work),expected=mode.startsWith('CAPTURE_')&&!['CAPTURE_WRITE'].includes(mode)?'CAPTURE_RECORD':mode;diagnosticAttempt(v);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT');assert.equal(v.jvmObserverCode,'OUTPUT');assert.equal(v.firstFailure.phase,'JVM_STREAM');assert.equal(v.jvmOutputFailure.site,expected);assert.ok(Object.isFrozen(v.jvmOutputFailure));assert.equal(reads,0);
    if(mode==='CAPTURE_RECORD')assert.deepEqual(v.jvmOutputFailure.capture,{sink:'LOGBACK',state:'LEAK',kinds:63,sqlErrors:100});else if(mode==='CAPTURE_INCOMPLETE')assert.deepEqual(v.jvmOutputFailure.capture,{sink:'MAIL_DEBUG',state:'INCOMPLETE',kinds:0,sqlErrors:0});else assert.equal(v.jvmOutputFailure.capture,null);
    if(v.jvmOutputFailure.capture)assert.ok(Object.isFrozen(v.jvmOutputFailure.capture));const saved=JSON.stringify(v.jvmOutputFailure);assert.equal(saved.includes('PRIVATE_SOURCE'),false);assert.equal(saved.includes(f.scope.run),false);
    f.m.jvm.stdout.emit('error',new Error());assert.equal(JSON.stringify(__observePrivacyBrowserUserSessionAttempt(f.work).jvmOutputFailure),saved);f.f.state.now=now;f.finish(sessionJavaSummary(),{noSummary:true,noControl});await f.cleanup();assert.equal(JSON.stringify(__observePrivacyBrowserUserSessionAttempt(f.work).jvmOutputFailure),saved);
  }
  for(const mode of ['getter','proxy','forged']){const f=await sessionJvmObserverFixture({withContext:true});await f.boot();f.m.jvm.stdout.emit('error',new Error());const o=f.context.state.originalContext.record.jvmObserver,descriptor=Object.getOwnPropertyDescriptor(o,'outputFailure');let reads=0;const bomb=()=>{reads++;throw new Error('PRIVATE_SOURCE');};
    try{if(mode==='getter')Object.defineProperty(o,'outputFailure',{get:bomb,configurable:true});else o.outputFailure=mode==='proxy'?new Proxy({}, {get:bomb,ownKeys:bomb,getPrototypeOf:bomb}):Object.freeze({site:'NOTICE',capture:null});const v=__observePrivacyBrowserUserSessionAttempt(f.work);assert.equal(v.kind,'SESSION_SOURCE_ATTEMPT_UNKNOWN');assert.equal(v.jvmObserverCode,null);assert.equal(v.jvmOutputFailure,null);assert.equal(reads,0);}finally{Object.defineProperty(o,'outputFailure',descriptor);}assert.equal(__observePrivacyBrowserUserSessionAttempt(f.work).jvmOutputFailure,null);f.finish(sessionJavaSummary(),{noSummary:true});await f.cleanup();assert.equal(reads,0);}
  const contact=await sessionCallsiteFixture({contact:true,sourceWire:true});await contact.boot();await contact.peer();const r=contact.context.state.originalContext.record;contact.jvm.stdout.emit('data',Buffer.from(`CRM_QA_BUSINESS_CAPTURE run=${r.run} operation=${r.operation} resource=${r.jvmResource} sink=LOGBACK state=LEAK kinds=1 sqlErrors=1\n`));const view=__observePrivacyBrowserContactAttempt(contact.work);assert.equal(view.jvmObserverCode,'OUTPUT');assert.equal(view.jvmOutputFailure.site,'CAPTURE_RECORD');assert.equal(view.rootAcceptance,false);await contact.finishNode();contact.finishJvm({noSummary:true});await contact.work.catch(()=>{});
});
const expectedSourceRejectionFacts = overrides => ({
  invalid:false,closing:false,finite:null,notBackwards:null,beforeDeadline:null,exited:null,streamClosed:null,
  disposed:null,verified:null,admitted:null,cancelObserved:null,parentFailed:null,parentTimedOut:null,
  parentCancelled:null,contextInvalid:null,contextClosing:null,contextBound:null,environmentBound:null,...overrides,
});
test('QA298 original accepted negative CONTACT terminal statuses and Node code survive Source closure without granting proof or reading corrupt originals',async()=>{
  const blank=await sessionContextFixture(),empty=blank.run(()=> 'FAKE_NO_TERMINALS');assert.equal(__observePrivacyBrowserUserSessionAttempt(empty).terminalDiagnostics,null);await empty;
  const nodeEnd={...contactNodeData().summary,code:'CONTACT_DOM',result:'INCOMPLETE',sequenceObserved:false,contactSequenceObserved:false,captureComplete:false,originalsVerified:false,counts:null};
  const fixture=async(observed=403)=>{const java=contactJavaSummary();Object.assign(java,{expectedStatus:200,observedStatus:observed,failed:1,complete:false,contactSequenceObserved:false});java.cases.PF06='FAIL';java.privacyContact={...java.privacyContact,contactSequenceObserved:false,helperHttp:3};return sessionCallsiteFixture({contact:true,sourceWire:true,noSource:true,nodeEnd,javaSummary:java});};
  for(const observed of [403,500,200]){const f=await fixture(observed);await f.boot();await f.peer();assert.equal(__observePrivacyBrowserContactAttempt(f.work).terminalDiagnostics,null);f.finishJvm();await parentTurn();const before=__observePrivacyBrowserContactAttempt(f.work);assert.deepEqual(before.terminalDiagnostics,{java:{expectedStatus:200,observedStatus:observed},node:null});await f.finishNode();await f.work;const v=__observePrivacyBrowserContactAttempt(f.work);diagnosticAttempt(v);assert.equal(v.kind,'CONTACT_SOURCE_ATTEMPT');assert.equal(v.apiState,'FULFILLED');assert.deepEqual(v.terminalDiagnostics,{java:{expectedStatus:200,observedStatus:observed},node:{code:'CONTACT_DOM',counts:null,closed:true,appJoined:true,browserJoined:true,channelJoined:true},sourceRejection:{component:'RootCurrent',guard:'record-state',key:null,returned:null,side:null,phase:null,facts:expectedSourceRejectionFacts({cancelObserved:false,parentFailed:true}),matches:null}});assert.ok(Object.isFrozen(v.terminalDiagnostics)&&Object.isFrozen(v.terminalDiagnostics.java)&&Object.isFrozen(v.terminalDiagnostics.node)&&Object.isFrozen(v.terminalDiagnostics.sourceRejection)&&Object.isFrozen(v.terminalDiagnostics.sourceRejection.facts));const saved=JSON.stringify(v.terminalDiagnostics),creates=[f.state.nodeCreates,f.state.jvmCreates];assert.equal(JSON.stringify(__observePrivacyBrowserContactAttempt(f.work).terminalDiagnostics),saved);assert.deepEqual([f.state.nodeCreates,f.state.jvmCreates],creates);assert.equal(v.causalDiagnosis,'UNKNOWN');assert.equal(v.cleanup.r10,'UNKNOWN');}
  for(const mode of ['java-getter','java-proxy','java-foreign','node-getter','node-proxy']){const f=await fixture();await f.boot();await f.peer();f.finishJvm();await f.finishNode();await f.work;const r=f.context.state.originalContext.record;let reads=0;const bomb=()=>{reads++;throw new Error('PRIVATE_SOURCE');},object=mode.startsWith('java')?r.jvmObserver:r,key=mode.startsWith('java')?'summary':'nodeOutcomeOriginal',original=Object.getOwnPropertyDescriptor(object,key);
    try{if(mode.endsWith('getter'))Object.defineProperty(object,key,{get:bomb,configurable:true});else object[key]=mode.endsWith('proxy')?new Proxy({}, {get:bomb,ownKeys:bomb,getPrototypeOf:bomb}):Object.freeze({...original.value,observedStatus:500});const v=__observePrivacyBrowserContactAttempt(f.work);assert.equal(v.kind,'CONTACT_SOURCE_ATTEMPT_UNKNOWN');assert.equal(v.terminalDiagnostics,null);assert.equal(reads,0);}finally{Object.defineProperty(object,key,original);}assert.equal(__observePrivacyBrowserContactAttempt(f.work).terminalDiagnostics,null);assert.equal(reads,0);}
});
// QA301: private FAKE source context/actors only, never Source API admission or physical Root proof.
async function qa301TerminalFixture(observedStatus=403){
  const java=contactJavaSummary();Object.assign(java,{expectedStatus:200,observedStatus,failed:1,complete:false,cancelled:true,contactSequenceObserved:false});java.cases.PF06='FAIL';java.privacyContact={...java.privacyContact,contactSequenceObserved:false,helperHttp:3};
  const nodeEnd={...contactNodeData().summary,code:'PRIVACY_CONTACT_SETUP_STOPPED',result:'INCOMPLETE',sequenceObserved:false,contactSequenceObserved:false,captureComplete:false,originalsVerified:false,counts:null,browserJoined:false};
  const f=await sessionCallsiteFixture({contact:true,sourceWire:true,noSource:true,nodeEnd,javaSummary:java});await f.boot();await f.peer();return f;
}
function qa301Notice(f,delta={}){const r=f.context.state.originalContext.record,p={run:r.run,operation:r.operation,resource:r.jvmResource,event:'STREAMS_RESTORED',...delta};return `CRM_QA_BUSINESS_OUTPUT schema=1 run=${p.run} operation=${p.operation} resource=${p.resource} event=${p.event}`;}
test('QA301 original negative CONTACT END remains observable after functional revocation without new peer effects or positive publication',async()=>{
  for(const mode of ['deadline','cancel','invalid'])for(const status of [403,500]){
    const f=await qa301TerminalFixture(status),r=f.context.state.originalContext.record,originals={child:r.jvmChild,observer:r.jvmObserver,stdout:f.jvm.stdout,stderr:f.jvm.stderr,stdin:f.jvm.stdin,nodeWork:r.nodeDoneOriginal},before=[f.state.nodeCreates,f.state.jvmCreates],peerEffects=f.state.order.filter(v=>v==='peer').length;
    if(mode==='deadline'){f.f.state.now=r.monotonicEnd;f.f.state.epoch=r.deadlineEpoch;}else if(mode==='cancel')f.signals.emit('SIGTERM');else{r.invalid=true;r.context.invalid=true;f.signals.emit('SIGTERM');}
    f.jvm.stdout.emit('data',Buffer.from(qa301Notice(f)+'\n'));f.finishJvm();await f.finishNode();const result=await f.work,v=__observePrivacyBrowserContactAttempt(f.work);
    assert.ok(['exit','close','stdoutEnd','stdoutClose','stderrEnd','stderrClose'].every(k=>r.jvmObserver[k]===true),'QA301_ORIGINAL_SIX_TERMINALS');
    assert.equal(r.jvmChild,originals.child);assert.equal(r.jvmObserver,originals.observer);assert.equal(f.jvm.stdout,originals.stdout);assert.equal(f.jvm.stderr,originals.stderr);assert.equal(f.jvm.stdin,originals.stdin);assert.equal(r.nodeDoneOriginal,originals.nodeWork);
    assert.deepEqual([f.state.nodeCreates,f.state.jvmCreates],before);assert.equal(f.state.order.filter(v=>v==='peer').length,peerEffects);assert.equal(result.result,'CANCELLED');assert.equal(result.reportState,'UNPUBLISHED');assert.equal(result.rootAcceptance,false);assert.equal(result.contactSourcesVerified,false);assert.equal(v.rootAcceptance,false);assert.equal(v.cleanup.r10,'UNKNOWN');
    if(r.jvmObserver.summary===null&&v.jvmOutputFailure?.site==='REFERENCES'&&v.terminalDiagnostics?.java==null)throw new Error('QA301_ORIGINAL_END_REJECTED_REFERENCES');
    assert.deepEqual(v.terminalDiagnostics.java,{expectedStatus:200,observedStatus:status});assert.equal(v.terminalDiagnostics.node.code,'PRIVACY_CONTACT_SETUP_STOPPED');assert.equal(v.terminalDiagnostics.node.counts,null);assert.equal(v.terminalDiagnostics.node.browserJoined,false);assert.equal(v.jvmOutputFailure,null);assert.equal(r.jvmObserver.value.jvmTransportVerified,false);assert.throws(()=>f.scope.observeResult(result));
  }
});
test('QA301 revoked CONTACT observation still rejects foreign immutable references and malformed terminal records without reading hostile getters',async()=>{
  for(const mode of ['controller','controller-prototype','controller-method','argument-close','pid','stdout','stdin-end','origin','context-env','context-record','header-run','header-operation','header-resource','extra','truncated','duplicate','new-peer','getter','proxy']){
    const f=await qa301TerminalFixture(),r=f.context.state.originalContext.record,o=r.jvmObserver,peerEffects=f.state.order.filter(v=>v==='peer').length;f.f.state.now=r.monotonicEnd;f.f.state.epoch=r.deadlineEpoch;let restore=()=>{},reads=0,noSummary=false,noControl=false;
    const swap=(object,key,value)=>{const d=Object.getOwnPropertyDescriptor(object,key);Object.defineProperty(object,key,{value,writable:true,configurable:true});restore=()=>Object.defineProperty(object,key,d);};
    const bomb=()=>{reads++;throw new Error('PRIVATE_SOURCE');};
    if(mode==='controller')swap(r,'controller',Object.assign(Object.create(Object.getPrototypeOf(r.controller)),r.controller));
    if(mode==='controller-prototype'){const p=Object.getPrototypeOf(r.controller);Object.setPrototypeOf(r.controller,{});restore=()=>Object.setPrototypeOf(r.controller,p);}
    if(mode==='controller-method')swap(r.controller,'guard',()=>{});
    if(mode==='argument-close')swap(r.argumentFile,'close',async()=>{});
    if(mode==='pid')swap(f.jvm,'pid',99999);
    if(mode==='stdout')swap(f.jvm,'stdout',new EventEmitter());
    if(mode==='stdin-end')swap(f.jvm.stdin,'end',function(){return this;});
    if(mode==='origin')swap(r,'nodeBootstrap',Object.freeze({...r.nodeBootstrap,origin:'http://127.0.0.1:45124'}));
    if(mode==='context-env')swap(r.context,'env',Object.freeze({...r.env}));
    if(mode==='context-record')swap(r.context,'record',{...r});
    if(mode==='getter'){const d=Object.getOwnPropertyDescriptor(f.jvm,'stdout');Object.defineProperty(f.jvm,'stdout',{get:bomb,configurable:true});restore=()=>Object.defineProperty(f.jvm,'stdout',d);}
    if(mode==='proxy')swap(r,'controller',new Proxy(r.controller,{get:bomb,ownKeys:bomb,getPrototypeOf:bomb}));
    const originalStdout=o.stdout;
    if(mode.startsWith('header-'))originalStdout.emit('data',Buffer.from(qa301Notice(f,{[mode.slice(7)]:mode==='header-run'?'foreign-run':'00000000-0000-4000-8000-000000000000'})+'\n'));
    else if(mode==='new-peer')originalStdout.emit('data',Buffer.from(`CRM_QA_BUSINESS_BROKER run=${r.run} operation=${r.operation} resource=${r.jvmResource} port=45124 session=33333333-3333-4333-8333-333333333333\n`));
    else if(!['extra','truncated','duplicate'].includes(mode))originalStdout.emit('data',Buffer.from(qa301Notice(f)+'\n'));
    assert.equal(reads,0);restore();
    if(['extra','truncated'].includes(mode)){const b=f.source.jvmBinding;f.jvm.stdout.emit('data',Buffer.from(`CRM_QA_CONTROL run=${r.run} resource=${r.jvmResource} controlHash=${b.CRM_QA_CONTROL_HASH} receiver=${r.jvmPid} phase=CLOSED\n`));noControl=true;}
    if(mode==='extra'){const s=contactJavaSummary();s.unexpected=true;f.jvm.stdout.emit('data',Buffer.from('CRM_QA_BUSINESS_END '+JSON.stringify(s)+'\n'));noSummary=true;}
    if(mode==='truncated'){f.jvm.stdout.emit('data',Buffer.from('CRM_QA_BUSINESS_END {\n'));noSummary=true;}
    if(mode==='duplicate'){f.finishJvm();f.jvm.stdout.emit('data',Buffer.from('CRM_QA_BUSINESS_END '+JSON.stringify(contactJavaSummary())+'\n'));noSummary=true;noControl=true;}
    const first=o.outputFailure,phase=r.failureLedger.failed;f.jvm.stderr.emit('error',new Error());assert.equal(o.outputFailure,first);assert.equal(r.failureLedger.failed,phase);
    if(mode!=='duplicate')f.finishJvm({noSummary,noControl});await f.finishNode();const result=await f.work,v=__observePrivacyBrowserContactAttempt(f.work);assert.equal(result.reportState,'UNPUBLISHED');assert.equal(result.rootAcceptance,false);assert.equal(o.value.jvmTransportVerified,false);assert.equal(reads,0);assert.ok(o.code!=='OK');assert.equal(f.state.order.filter(v=>v==='peer').length,peerEffects);
    if(['controller','controller-prototype','controller-method','argument-close','pid','stdout','stdin-end','origin','context-env','context-record','getter','proxy'].includes(mode)){assert.equal(o.outputFailure?.site,'REFERENCES');if(v.kind==='CONTACT_SOURCE_ATTEMPT_UNKNOWN')assert.equal(v.jvmOutputFailure,null);else assert.equal(v.jvmOutputFailure?.site,'REFERENCES');assert.equal(v.terminalDiagnostics?.java??null,null);}
    if(mode==='duplicate')assert.deepEqual(v.terminalDiagnostics.java,{expectedStatus:200,observedStatus:403});
    assert.equal(v.causalDiagnosis,'UNKNOWN');assert.equal(v.rootAcceptance,false);
  }
});
// QA313 real harmless TCP/AUTH5 actor; JVM/CRM/FD/Source remain the existing explicit FAKE realm.
function qa313AuthActor(){
  const ready=parentDeferred(),result=parentDeferred(),capture=new OriginalOutputCapture(8388608),terms={exit:false,close:false,stdoutEnd:false,stdoutClose:false,stderrEnd:false,stderrClose:false};let port,exitCode,closeCode,invalid=false,request;
  const script=String.raw`const net=require('node:net');let expired=false,timer,watchdog,finished=false,current;const finish=accepted=>{if(finished)return;finished=true;clearTimeout(timer);clearTimeout(watchdog);server.close(()=>process.send({kind:'DONE',accepted,expired},()=>process.disconnect()));};const server=net.createServer(socket=>{current=socket;let data='';socket.on('error',()=>{socket.destroy();finish(false);});socket.on('data',bytes=>{data+=bytes.toString('ascii');if(data.length<4)return;if(finished)return;const accepted=data==='AUTH'&&!expired;socket.end(accepted?'A':'N');finish(accepted);});});server.on('error',()=>{clearTimeout(timer);clearTimeout(watchdog);if(process.connected)process.disconnect();process.exitCode=2;});server.listen(0,'127.0.0.1',()=>{timer=setTimeout(()=>{expired=true;},5000);watchdog=setTimeout(()=>{current?.destroy();finish(false);},15000);process.send({kind:'READY',port:server.address().port});});`;
  const env=Object.fromEntries(['SystemRoot','WINDIR','PATH','TEMP','TMP'].filter(k=>typeof process.env[k]==='string').map(k=>[k,process.env[k]]));
  const child=spawn(process.execPath,['-e',script],{env,stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});
  child.on('message',m=>{if(m?.kind==='READY'&&Number.isSafeInteger(m.port)&&m.port>=1024&&m.port<=65535){port=m.port;ready.resolve();}else if(m?.kind==='DONE'&&typeof m.accepted==='boolean'&&typeof m.expired==='boolean')result.resolve({accepted:m.accepted,expired:m.expired});else invalid=true;});
  child.on('error',()=>{invalid=true;ready.resolve();result.resolve({accepted:false,expired:false});});child.on('exit',c=>{terms.exit=true;exitCode=c;});const closed=new Promise(resolve=>child.on('close',c=>{terms.close=true;closeCode=c;if(!port){ready.resolve();result.resolve({accepted:false,expired:false});}resolve();}));
  for(const k of ['stdout','stderr']){child[k].on('data',b=>{try{capture.write(k,b);}catch{invalid=true;}});child[k].on('end',()=>{terms[k+'End']=true;try{capture.end(k);}catch{invalid=true;}});child[k].on('close',()=>{terms[k+'Close']=true;});child[k].on('error',()=>{invalid=true;});}
  return {ready:ready.promise,async authenticate(){await ready.promise;if(!request)request=(async()=>{assert.ok(port,'QA313_AUTH_ACTOR_READY');const socket=net.createConnection({host:'127.0.0.1',port});let reply='';await new Promise((resolve,reject)=>{socket.on('connect',()=>socket.end('AUTH'));socket.on('data',b=>{reply+=b.toString('ascii');});socket.on('error',()=>reject(new Error('QA313_AUTH_SOCKET')));socket.on('close',resolve);});const value=await result.promise;await closed;assert.equal(invalid,false);assert.equal(exitCode,0);assert.equal(closeCode,0);assert.ok(Object.values(terms).every(Boolean),'QA313_AUTH_ACTOR_SIX_TERMS');assert.equal(capture.verified(),true);assert.equal(capture.bytes,0);assert.equal(reply,value.accepted?'A':'N');return value;})();return request;},closed};
}
function qa313FenceTrace(context,state,trace,criticalWork){for(const key of ['tools','sdk','docker','inputs']){const original=context.operations[key];context.operations[key]=async c=>{const phase=state.jvmCreates===0?'PRE_CREATOR':state.order.includes('jvmDone')?'AFTER_JVM_TERMINALS':'AUTH_WINDOW';trace.push({key,phase});if(phase==='AUTH_WINDOW'&&criticalWork)await criticalWork();return original(c);};}}
test('QA313 CONTACT full fences stay outside the real AUTH5 parent responsiveness window and remain full before creator and after terminals',async()=>{
  const trace=[];let actor,blocked=false,blockerVerified=true;
  const f=await sessionCallsiteFixture({contact:true,sourceWire:true,context:{retainCompilerCapture:true},jvmCreated:()=>{actor=qa313AuthActor();},configureContext:(c,s)=>qa313FenceTrace(c,s,trace,async()=>{if(blocked)return;blocked=true;await actor.ready;const r=spawnSync(process.execPath,['-e','setTimeout(()=>{},6000)'],{timeout:10000,maxBuffer:8388608,windowsHide:true,env:Object.fromEntries(['SystemRoot','WINDIR','PATH','TEMP','TMP'].filter(k=>typeof process.env[k]==='string').map(k=>[k,process.env[k]]))}),cap=new OriginalOutputCapture(8388608);for(const k of ['stdout','stderr']){if(!Buffer.isBuffer(r[k])){blockerVerified=false;continue;}cap.write(k,r[k]);cap.end(k);}blockerVerified=blockerVerified&&cap.verified()&&cap.bytes===0&&r.status===0&&r.signal===null&&!r.error;})});
  await f.boot();await actor.ready;await parentTurn();await f.peer();const auth=await actor.authenticate();if(!auth.accepted)f.signals.emit('SIGTERM');await f.finishNode();f.finishJvm();const value=await f.work;
  assert.equal(blockerVerified,true,'QA313_BLOCKING_COLLECTOR_COMPLETE');const critical=trace.filter(v=>v.phase==='AUTH_WINDOW');
  if(critical.length>0&&blocked&&auth.expired&&!auth.accepted)throw new Error('QA313_CRITICAL_FULL_FENCE_BLOCKED_AUTH5');
  assert.equal(critical.length,0);assert.equal(blocked,false);assert.equal(auth.accepted,true);assert.equal(auth.expired,false);
  for(const phase of ['PRE_CREATOR','AFTER_JVM_TERMINALS'])for(const key of ['tools','sdk','docker','inputs'])assert.ok(trace.some(v=>v.phase===phase&&v.key===key),'QA313_MANDATORY_FULL_FENCE');
  assert.equal(value.contactSequenceObserved,true);assert.equal(value.contactSourcesVerified,true);assert.equal(value.reportState,'PUBLISHED');assert.equal(value.rootAcceptance,false);assert.equal(value.global052Acceptance,false);assert.ok(f.scope.observeResult(value).verify(value).currentRootReferencesVerified); // MODELED originals only, not physical Source/APP.
});
test('QA313 CONTACT deferred full checks still deny drift and fast admission identity or cancellation never gain publication',async()=>{
  for(const mode of ['source','cp','compiled','sdk','docker','cancel','admission','identity']){
    const trace=[];let restore=()=>{};const f=await sessionCallsiteFixture({contact:true,sourceWire:true,context:{retainCompilerCapture:true},configureContext:(c,s)=>qa313FenceTrace(c,s,trace),afterBoot:mode==='admission'?(c)=>{c.state.active=false;}:mode==='identity'?(c)=>{const r=c.state.originalContext.record,old=r.argumentFile.close;r.argumentFile.close=async()=>{};restore=()=>{r.argumentFile.close=old;};}:undefined});
    await f.boot();await parentTurn();if(['admission','identity'].includes(mode)){restore();await f.finishNode();f.finishJvm();await f.work.catch(()=>{});assert.equal(f.state.order.includes('peer'),false);assert.equal(f.io.state.publishes,0);assert.equal(f.context.state.originalContext.record.jvmObserver.value.jvmTransportVerified,false);}else{
      await f.peer();if(mode==='cancel')f.signals.emit('SIGTERM');else f.context.state.drift=mode;await f.finishNode();f.finishJvm();const value=await f.work;assert.equal(value.reportState,'UNPUBLISHED');assert.equal(value.contactSequenceObserved,false);assert.equal(value.contactSourcesVerified,false);assert.equal(value.rootAcceptance,false);assert.equal(f.io.state.publishes,0);assert.throws(()=>f.scope.observeResult(value));
    }
    assert.equal(trace.some(v=>v.phase==='AUTH_WINDOW'),false);assert.ok(trace.some(v=>v.phase==='PRE_CREATOR'&&v.key==='inputs'));
  }
});
test('QA316 original Docker return rejection retains its local stage flags and six comparisons without revalidation or unsafe reads',async()=>{
  const fields=['endpoint','kind','routeHost','daemonId','image','minimumApi'];
  const fixture=async(mode='extra')=>{const f=await sessionContextFixture({contact:true});let armed=false,raw,baseline,op,reads=0,inside;const docker=f.operations.docker,active=f.operations.active,counts={docker:0,active:0};
    f.operations.active=()=>{counts.active++;return active();};f.operations.docker=async c=>{counts.docker++;const value=await docker(c);if(!armed)return value;raw={...value};baseline=c.docker;
      if(mode==='post')f.state.active=false;else if(mode==='cli')throw new Error('PRIVATE_SOURCE');else if(mode==='missing')delete raw.kind;else if(mode==='getter')Object.defineProperty(raw,'image',{get(){reads++;throw new Error('PRIVATE_SOURCE');},enumerable:true});else if(mode==='type')raw.daemonId=7;else if(mode==='extra')raw.privateExtra='PRIVATE_SOURCE';else if(fields.includes(mode))raw[mode]=({endpoint:'npipe://./pipe/FAKE_OTHER',kind:'tcp',routeHost:'127.0.0.2',daemonId:'FAKE_DIFFERENT',image:'sha256:'+'0'.repeat(64),minimumApi:'1.45'})[mode];return raw;};
    const work=f.run(async scope=>{armed=true;try{await scope.check();}catch(original){op=f.state.originalContext.operations.filter(v=>v.key==='docker').at(-1);inside=__observePrivacyBrowserContactAttempt(work);try{await scope.check();}catch{}throw original;}});await work.catch(()=>{});return{f,work,raw,baseline,op,counts,inside,get reads(){return reads;}};};
  for(const mode of ['post','extra','missing','type',...fields]){const x=await fixture(mode),v=__observePrivacyBrowserContactAttempt(x.work),d=v.terminalDiagnostics.dockerFailure,shape=['extra','missing','type','routeHost','image'].includes(mode),expectedStage=mode==='post'?'POST_RETURN_ADMISSION':shape?'SHAPE':'COMPARISON';diagnosticAttempt(v);assert.equal(v.kind,'CONTACT_SOURCE_ATTEMPT');assert.equal(d.stage,expectedStage);assert.equal(d.valueReturned,true);assert.deepEqual(d.context,{invalid:mode==='post',closing:false});assert.equal(x.f.state.originalContext.closing,true);assert.equal(x.f.state.originalContext.invalid,true);assert.deepEqual(d,x.inside.terminalDiagnostics.dockerFailure);assert.ok(Object.isFrozen(d)&&Object.isFrozen(d.context)&&Object.isFrozen(d.matches));const matches=Object.fromEntries(fields.map(k=>[k,k===mode||mode==='type'&&k==='daemonId'?false:mode==='missing'&&k==='kind'?null:true]));assert.deepEqual(d.matches,matches);const before={...x.counts},saved=JSON.stringify(d);assert.equal(JSON.stringify(__observePrivacyBrowserContactAttempt(x.work).terminalDiagnostics.dockerFailure),saved);assert.deepEqual(x.counts,before);assert.equal(saved.includes('PRIVATE_SOURCE'),false);assert.equal(saved.includes(x.baseline.endpoint),false);assert.equal(x.reads,0);}
  const unsafe=await fixture('getter');assert.equal(__observePrivacyBrowserContactAttempt(unsafe.work).kind,'CONTACT_SOURCE_ATTEMPT_UNKNOWN');assert.equal(__observePrivacyBrowserContactAttempt(unsafe.work).terminalDiagnostics,null);assert.equal(unsafe.reads,0);
  for(const mode of ['raw-getter','op-proxy','baseline-clone','forged-context']){const x=await fixture('extra'),c=x.f.state.originalContext;let reads=0,restore=()=>{};const bomb=()=>{reads++;throw new Error('PRIVATE_SOURCE');};
    if(mode==='raw-getter'){const d=Object.getOwnPropertyDescriptor(x.raw,'endpoint');Object.defineProperty(x.raw,'endpoint',{get:bomb,configurable:true});restore=()=>Object.defineProperty(x.raw,'endpoint',d);}
    if(mode==='op-proxy'){const v=x.op.value;x.op.value=new Proxy(v,{get:bomb,ownKeys:bomb,getPrototypeOf:bomb});restore=()=>{x.op.value=v;};}
    if(mode==='baseline-clone'){const v=c.docker;c.docker=Object.freeze({...v});restore=()=>{c.docker=v;};}
    if(mode==='forged-context'){c.record={};restore=()=>{delete c.record;};}
    const v=__observePrivacyBrowserContactAttempt(x.work);assert.equal(v.kind,'CONTACT_SOURCE_ATTEMPT_UNKNOWN');assert.equal(v.terminalDiagnostics,null);assert.equal(reads,0);restore();assert.equal(__observePrivacyBrowserContactAttempt(x.work).terminalDiagnostics,null);assert.equal(reads,0);
  }
  const cli=await fixture('cli'),cliView=__observePrivacyBrowserContactAttempt(cli.work),cliCounts={...cli.counts};
  assert.deepEqual(cliView.terminalDiagnostics,{java:null,node:null,sourceRejection:{component:'ContextValidation',guard:'operation',key:'docker',returned:false,side:null,phase:null,facts:expectedSourceRejectionFacts({}),matches:null}});
  assert.equal(cliView.terminalDiagnostics.dockerFailure??null,null);assert.ok(Object.isFrozen(cliView.terminalDiagnostics.sourceRejection)&&Object.isFrozen(cliView.terminalDiagnostics.sourceRejection.facts));
  assert.deepEqual(__observePrivacyBrowserContactAttempt(cli.work).terminalDiagnostics,cliView.terminalDiagnostics);assert.deepEqual(cli.counts,cliCounts);assert.equal(cli.reads,0);
  const positive=await sessionContextFixture({contact:true});const w=positive.run(async scope=>{const before=positive.state.originalContext.operations.filter(v=>v.key==='docker').length;await scope.check();await scope.check();assert.equal(positive.state.originalContext.operations.filter(v=>v.key==='docker').length,before+2);});await w;assert.equal(__observePrivacyBrowserContactAttempt(w).terminalDiagnostics,null);
  const clock=await qa301TerminalFixture();clock.f.state.now=clock.context.state.originalContext.record.monotonicEnd;clock.f.state.epoch=clock.context.state.originalContext.record.deadlineEpoch;clock.finishJvm();await clock.finishNode();await clock.work;assert.equal(__observePrivacyBrowserContactAttempt(clock.work).terminalDiagnostics?.dockerFailure??null,null);
  const terminalView=await sessionCallsiteFixture({contact:true,sourceWire:true,context:{retainCompilerCapture:true},sourceAt:'docker',drift:'docker'});await terminalView.boot();await terminalView.peer();await terminalView.finishNode();terminalView.finishJvm();const result=await terminalView.work;assert.equal(result.reportState,'UNPUBLISHED');assert.equal(__observePrivacyBrowserContactAttempt(terminalView.work).terminalDiagnostics.dockerFailure.stage,'SHAPE');
});
test('QA319 first rejection keeps local SDK work origin when another original check moves the shared phase to INPUTS',async()=>{
  const f=await sessionContextFixture({contact:true}),sdk=f.operations.sdk,inputs=f.operations.inputs,sdkEntered=parentDeferred(),inputsEntered=parentDeferred(),releaseInputs=parentDeferred(),actionFinished=parentDeferred();let armed=false,sdkCalls=0,rejectSdk,inside,originalOp;
  f.operations.sdk=async c=>{if(!armed)return sdk(c);if(++sdkCalls===1){sdkEntered.resolve();return new Promise((_,reject)=>{rejectSdk=reject;});}return sdk(c);};
  f.operations.inputs=async c=>{const v=await inputs(c);if(armed){inputsEntered.resolve();await releaseInputs.promise;}return v;};
  const work=f.run(async scope=>{armed=true;const a=scope.check();void a.catch(()=>{});await sdkEntered.promise;const b=scope.check();void b.catch(()=>{});await inputsEntered.promise;rejectSdk(new Error('PRIVATE_SOURCE'));try{await a;}catch(original){originalOp=f.state.originalContext.operations.filter(v=>v.key==='sdk').at(-2);inside=__observePrivacyBrowserContactAttempt(work);releaseInputs.resolve();await b.catch(()=>{});throw original;}finally{releaseInputs.resolve();actionFinished.resolve();}});void work.catch(()=>{});await actionFinished.promise;await parentTurn();await parentTurn();
  const v=__observePrivacyBrowserContactAttempt(work);assert.equal(v.firstFailure.phase,'INPUTS');assert.equal(v.firstFailure.valueReturned,false);assert.equal(originalOp.returned,false);assert.equal(f.state.closedContext,f.state.originalContext);assert.equal(v.apiState,'PENDING');assert.equal(v.cleanup.context,'UNKNOWN'); // Original SDK work did not return: retain uncertainty, never manufacture closure.
  if(v.terminalDiagnostics?.sourceRejection==null)throw new Error('QA319_SHARED_PHASE_LOST_LOCAL_SDK_REJECTION');
  const origin=v.terminalDiagnostics.sourceRejection;assert.equal(origin.component,'ContextValidation');assert.equal(origin.guard,'operation');assert.equal(origin.key,'sdk');assert.equal(origin.returned,false);assert.deepEqual(origin,inside.terminalDiagnostics.sourceRejection);assert.equal(origin.facts.invalid,false);assert.equal(origin.facts.closing,false);diagnosticAttempt(v);
});
test('QA319 local guards retain original flags comparisons and call order while later callbacks and hostile queries never replace the first rejection',async()=>{
  const query=__observePrivacyBrowserContactAttempt;
  for(const mode of ['admit','nan','backwards','expired','epoch','controller','argument','closing','context']){
    let completed=false;const c=await sessionContextFixture({contact:true}),counts={admit:0,now:0,epoch:0},f=sessionSourceFixture(({scope})=>{
      const r=c.state.originalContext.record,restore=[];let guard;
      if(mode==='admit'){f.state.allowed=false;guard='admission';}
      if(['nan','backwards','expired'].includes(mode)){f.state.now=mode==='nan'?NaN:mode==='backwards'?r.lastNow-1:r.monotonicEnd;guard='monotonic';}
      if(mode==='epoch'){f.state.epoch=r.deadlineEpoch;guard='epoch';}
      if(mode==='controller'){const v=r.controller.runId;r.controller.runId='PRIVATE_SOURCE';restore.push(()=>{r.controller.runId=v;});guard='controller-identity';}
      if(mode==='argument'){const v=r.argumentFile.file;r.argumentFile.file='PRIVATE_SOURCE';restore.push(()=>{r.argumentFile.file=v;});guard='argument-identity';}
      if(mode==='closing'){r.closing=true;restore.push(()=>{r.closing=false;});guard='record-state';}
      if(mode==='context'){const v=r.context.env;r.context.env={};restore.push(()=>{r.context.env=v;});guard='context-binding';}
      const before={...counts};assert.throws(()=>scope.lookup(productionSessionOptions(scope)));const after={...counts};for(const restoreOriginal of restore)restoreOriginal();
      assert.equal(after.admit-before.admit,mode==='closing'?0:1);assert.equal(after.now-before.now,['admit','closing','context'].includes(mode)?0:1);assert.equal(after.epoch-before.epoch,['admit','closing','context','nan','backwards','expired'].includes(mode)?0:1);
      const v=query(work),d=v.terminalDiagnostics.sourceRejection;diagnosticAttempt(v);assert.equal(d.guard,guard);assert.equal(d.facts.invalid,false);assert.equal(d.facts.closing,mode==='closing');assert.ok(Object.isFrozen(d)&&Object.isFrozen(d.facts));
      if(mode==='admit')assert.equal(d.facts.admitted,false);if(mode==='context'){assert.equal(d.facts.contextInvalid,false);assert.equal(d.facts.contextClosing,false);assert.equal(d.facts.contextBound,true);assert.equal(d.facts.environmentBound,false);}
      if(mode==='nan'){assert.equal(d.facts.finite,false);assert.equal(d.facts.notBackwards,null);assert.equal(d.facts.beforeDeadline,null);}if(mode==='backwards'){assert.equal(d.facts.notBackwards,false);assert.equal(d.facts.beforeDeadline,null);}if(mode==='expired'||mode==='epoch')assert.equal(d.facts.beforeDeadline,false);
      assert.throws(()=>scope.lookup(productionSessionOptions(scope)));const current={...counts};assert.deepEqual(query(work).terminalDiagnostics.sourceRejection,d);assert.deepEqual(counts,current);completed=true;return 'FAKE_LOCAL_GUARD_NOT_ROOT_PROOF';
    });for(const key of Object.keys(counts)){const original=f.dependencies[key];f.dependencies[key]=()=>{counts[key]++;return original();};}
    const work=c.run(context=>context.prepare(f.dependencies));await work.catch(()=>{});assert.equal(c.state.close,1);assert.equal(completed,true,'QA319_ROOT_'+mode);
  }
  for(const mode of ['shape','comparison','post-return','getter','proxy','op-getter','other-op-getter','nested-getter','foreign']){
    const f=await sessionContextFixture({contact:true}),original=f.operations.inputs;let armed=false,raw,reads=0,saved,assertionError;
    f.operations.inputs=async c=>{const v=await original(c);if(!armed)return v;raw=v;if(mode==='shape')delete raw.files;else if(mode==='post-return')f.state.active=false;else raw.source.head='e'.repeat(40);return raw;};
    const work=f.run(async scope=>{try{armed=true;await assert.rejects(scope.check());const v=query(work),d=v.terminalDiagnostics.sourceRejection;saved=d;assert.equal(d.component,'ContextValidation');assert.equal(d.key,'inputs');assert.equal(d.returned,true);assert.equal(d.guard,mode==='shape'?'schema':mode==='post-return'?'post-return':'comparison');assert.equal(d.facts.invalid,false);assert.equal(d.facts.closing,false);
      if(d.guard==='comparison')assert.deepEqual(d.matches,{classpath:true,files:true,trees:true,source:false});const before=[...f.state.order];assert.deepEqual(query(work).terminalDiagnostics.sourceRejection,d);assert.deepEqual(f.state.order,before);await assert.rejects(scope.check());assert.deepEqual(query(work).terminalDiagnostics.sourceRejection,d);}catch(error){assertionError=error;throw error;}});await work.catch(()=>{});if(assertionError)throw assertionError;
    if(['getter','proxy','op-getter','other-op-getter','nested-getter','foreign'].includes(mode)){const c=f.state.originalContext,op=c.operations.filter(v=>v.key==='inputs').at(-1),bomb=()=>{reads++;throw new Error('PRIVATE_SOURCE');};let restore;
      if(mode==='getter'){const desc=Object.getOwnPropertyDescriptor(raw,'classpath');Object.defineProperty(raw,'classpath',{get:bomb,configurable:true});restore=()=>Object.defineProperty(raw,'classpath',desc);}
      if(mode==='proxy'){const v=op.value;op.value=new Proxy(v,{get:bomb,ownKeys:bomb,getPrototypeOf:bomb});restore=()=>{op.value=v;};}
      if(mode==='op-getter'){const desc=Object.getOwnPropertyDescriptor(op,'work');Object.defineProperty(op,'work',{get:bomb,configurable:true});restore=()=>Object.defineProperty(op,'work',desc);}
      if(mode==='other-op-getter'){const other=c.operations[0],desc=Object.getOwnPropertyDescriptor(other,'work');Object.defineProperty(other,'work',{get:bomb,configurable:true});restore=()=>Object.defineProperty(other,'work',desc);}
      if(mode==='nested-getter'){const desc=Object.getOwnPropertyDescriptor(raw.files[0],'sha256');Object.defineProperty(raw.files[0],'sha256',{get:bomb,configurable:true});restore=()=>Object.defineProperty(raw.files[0],'sha256',desc);}
      if(mode==='foreign'){const old=c.failureLedger;c.failureLedger={...old};restore=()=>{c.failureLedger=old;};}
      assert.equal(query(work).kind,'CONTACT_SOURCE_ATTEMPT_UNKNOWN');assert.equal(query(work).terminalDiagnostics,null);assert.equal(reads,0);restore();assert.equal(query(work).terminalDiagnostics,null);assert.equal(reads,0);
    }else assert.deepEqual(query(work).terminalDiagnostics.sourceRejection,saved);
  }
  // The original role row is fetched by the live/bound guard; later JVM/Node callbacks cannot overwrite it.
  const child=await sessionCallsiteFixture({contact:true});await child.boot();child.node.emit('exit',0,null);assert.throws(()=>child.source.current());const origin=query(child.work).terminalDiagnostics.sourceRejection;assert.equal(origin.component,'ChildSourceBinding');assert.equal(origin.guard,'role-state');assert.equal(origin.side,'NODE');assert.equal(origin.facts.exited,true);await child.finishNode(false);child.finishJvm();await child.work.catch(()=>{});assert.deepEqual(query(child.work).terminalDiagnostics.sourceRejection,origin);
  const good=await sessionContextFixture({contact:true});const positive=good.run(async scope=>{const before=[...good.state.order];await scope.check();await scope.check();assert.deepEqual(good.state.order.slice(before.length),['tools','sdk','docker','inputs','tools','sdk','docker','inputs']);});await positive;assert.equal(query(positive).terminalDiagnostics,null);
  const unknown=await sessionContextFixture({contact:true});const unobserved=unknown.run(async scope=>{unknown.state.originalContext.invalid=true;await assert.rejects(scope.check());assert.equal(query(unobserved).terminalDiagnostics,null);});await unobserved;assert.equal(query(unobserved).terminalDiagnostics,null); // A transformed latch without an original guard capture is not an origin.
  let reads=0;for(const p of [Promise.resolve(),new Proxy(Promise.resolve(),{get(){reads++;throw new Error();}}),Object.defineProperty({},'then',{get(){reads++;throw new Error();}})])assert.throws(()=>query(p));assert.equal(reads,0);
});
test('QA326 CONTACT negative framed END retains the same finite diagnostic in original Root terminals after stop without proof or query effects',async()=>{
  const {privacyContactEnd,projectContactDiagnostic}=await import('./qa-privacy-browser-contact-contract.mjs'),{privacyApplicationStages}=await import('./qa-business-browser-child.mjs');
  const app={schema:1,trigger:'ERROR',stage:'SOURCE_RECHECK',operation:'READ',pending:true,elapsedMs:42,operationMs:2,completedOperations:7,sourceFiles:2,sourceBytes:20,copiedFiles:2,copiedBytes:20,filesRead:4,bytesRead:40,errorCode:'UNKNOWN',waitMsByStage:Object.fromEntries(privacyApplicationStages.map(k=>[k,0]))},diagnostic=projectContactDiagnostic({schema:1,stage:'APP_BUILD',owner:null,application:app});
  const nodeEnd={...contactNodeData().summary,code:'PRIVACY_CONTACT_SETUP_STOPPED',result:'INCOMPLETE',sequenceObserved:false,contactSequenceObserved:false,captureComplete:false,originalsVerified:false,counts:null,browserJoined:false,contactDiagnostic:diagnostic};
  assert.deepEqual(privacyContactEnd(JSON.parse(JSON.stringify(nodeEnd))).contactDiagnostic,diagnostic);assert.throws(()=>privacyContactEnd({...contactNodeData().summary,contactDiagnostic:null}));
  let reads=0;const bomb=()=>{reads++;throw new Error('PRIVATE_SOURCE');};for(const mode of ['getter','proxy','extra','stage']){let bad={...diagnostic};if(mode==='getter')Object.defineProperty(bad,'application',{get:bomb});if(mode==='proxy')bad=new Proxy(bad,{get:bomb,ownKeys:bomb,getPrototypeOf:bomb});if(mode==='extra')bad.nonce='PRIVATE_SOURCE';if(mode==='stage')bad.stage='PRIVATE_SOURCE';assert.throws(()=>privacyContactEnd({...nodeEnd,contactDiagnostic:bad}));}assert.equal(reads,0);
  const java=contactJavaSummary();Object.assign(java,{expectedStatus:200,observedStatus:200,failed:1,complete:false,cancelled:true,contactSequenceObserved:false});java.cases.PF06='FAIL';java.privacyContact={...java.privacyContact,contactSequenceObserved:false,helperHttp:2};
  const f=await sessionCallsiteFixture({contact:true,sourceWire:true,noSource:true,nodeEnd,javaSummary:java});await f.boot();await f.peer();const r=f.context.state.originalContext.record;f.f.state.now=r.monotonicEnd;f.f.state.epoch=r.deadlineEpoch;f.finishJvm();await f.finishNode();const result=await f.work,v=__observePrivacyBrowserContactAttempt(f.work);diagnosticAttempt(v);
  assert.equal(result.reportState,'UNPUBLISHED');assert.equal(result.contactSourcesVerified,false);assert.deepEqual(v.terminalDiagnostics.java,{expectedStatus:200,observedStatus:200});assert.deepEqual(v.terminalDiagnostics.node.contactDiagnostic,diagnostic);assert.equal(v.terminalDiagnostics.node.counts,null);assert.equal(v.terminalDiagnostics.node.browserJoined,false);assert.ok(Object.isFrozen(v.terminalDiagnostics.node.contactDiagnostic.application.waitMsByStage));const saved=JSON.stringify(v.terminalDiagnostics),reason=JSON.stringify(v.terminalDiagnostics.sourceRejection??null),before=[...f.context.state.order];
  for(let i=0;i<3;i++){assert.equal(JSON.stringify(__observePrivacyBrowserContactAttempt(f.work).terminalDiagnostics),saved);assert.equal(JSON.stringify(__observePrivacyBrowserContactAttempt(f.work).terminalDiagnostics.sourceRejection??null),reason);}assert.deepEqual(f.context.state.order,before);assert.throws(()=>f.scope.observeResult(result));
  const original=r.nodeOutcomeOriginal;r.nodeOutcomeOriginal={...original,summary:Object.defineProperty({},'contactDiagnostic',{get:bomb})};assert.equal(__observePrivacyBrowserContactAttempt(f.work).kind,'CONTACT_SOURCE_ATTEMPT_UNKNOWN');assert.equal(__observePrivacyBrowserContactAttempt(f.work).terminalDiagnostics,null);r.nodeOutcomeOriginal=original;assert.equal(__observePrivacyBrowserContactAttempt(f.work).terminalDiagnostics,null);assert.equal(reads,0);
});
test('QA337 original CONTACT Root has twenty minutes once while SESSION stays ten and parent child BOOT inherit only the remaining clocks',async()=>{
  for(const contact of [false,true])for(const fault of ['monotonic','epoch','backwards']){
    const budget=contact?1200000:600000,timers=[],context=await sessionContextFixture({contact});
    const f=sessionSourceFixture(async({state,scope,lookup})=>{
      assert.equal(scope.deadlineEpoch,1000000+budget);assert.equal(lookup().monotonicEnd,100+budget);
      const parent=scope.setupParent(sessionParentOptions(cancellationState()),sessionParentDependencies(new EventEmitter(),timers));
      assert.equal(parent.startedAt,1000000);assert.equal(parent.deadlineAt,1000000+budget);assert.equal(parent.monotonicEnd,100+budget);assert.equal(timers.length,1);assert.equal(timers[0].ms,budget-120000);
      if(fault==='monotonic')state.now=100+budget;else if(fault==='epoch')state.epoch=1000000+budget;else state.now--;
      assert.throws(()=>lookup());assert.throws(()=>parent.gate());state.now=120100;state.epoch=1120000;assert.throws(()=>lookup());await parent.rollback();
    },{argumentElapsed:120000});
    await assert.rejects(context.run(c=>c.prepare(f.dependencies)));assert.equal(f.state.argumentCloses,1);assert.ok(f.state.files.every(fd=>fd.closed));
  }
  for(const spent of [120000,1100000]){
    const read=parentDeferred(),f=await sessionCallsiteFixture({contact:true,sourceWire:true,argumentElapsed:spent,bootRead:read,context:{retainCompilerCapture:true}});
    for(let n=0;!f.state.bootstrap&&n<100;n++)await parentTurn();assert.ok(f.state.bootstrap);assert.equal(f.scope.deadlineEpoch,2200000);assert.equal(f.state.bootstrap.deadlineEpoch,2200000);
    assert.equal(f.state.bootTimeout,Math.min(180000,1200000-spent));assert.equal(f.timers[0].ms,1200000-spent);assert.equal(f.state.nodeCreates,1);
    read.resolve(f.state.bootstrap);await f.boot();await f.peer();await f.finishNode();f.finishJvm();const result=await f.work;
    assert.equal(result.passed,false);assert.equal(result.global052Acceptance,false);assert.equal(f.f.state.argumentCloses,1);assert.ok(f.f.state.files.every(fd=>fd.closed));assert.equal(f.signals.listenerCount('SIGTERM'),0);
  }
});
