import test from 'node:test';
import { businessAdmissionModes } from './qa-business-admission.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { businessApiEntries, validateBusinessManifest, parseBusinessManifest, requireBusinessApiRuntime } from './qa-business.mjs';
import { options, main, businessControlJavaMethods, preservePureJavaReports } from './qa.mjs';
import { root } from './qa-runtime.mjs';
import { requireRunnerPhase } from './qa-process-ownership.mjs';
import { businessNativeSelections, summaryShape } from './qa-business-runtime.mjs';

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
  try { for(const command of ['business-api','business-api-rest','business-browser'])await assert.rejects(main([command]), { code: 'BUSINESS_RUNTIME_NOT_READY' }); }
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
  assert.deepEqual(Object.keys(businessNativeSelections), ['fixture-controls', 'fixture-ready-control', 'fixture-stop-control', 'fixture-restart-stop-control', 'business-api', 'business-session-api', 'business-confirmation-api', 'business-contact-users-api', 'business-constraints-api', 'business-users-queries-api', 'business-uniqueness-api', 'business-concurrency-api','business-browser-fixture','business-browser-failure-control','business-browser-cancel-control','privacy-browser-ready-control','privacy-browser-auth-mail']);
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
        privacySetup:{functionalRegistrations:0,setupObserved:true,peerEof:true,brokerClosed:true,backendClosed:true}}:{}) };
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
