import test from 'node:test';
import assert from 'node:assert/strict';
import { options, privacyDockerConfig, privacyRuntimeCases, validatePrivacyTranscript, sealPrivacyLayer } from './qa.mjs';
import { validateDockerSelection } from './qa-docker.mjs';
import { requireRunnerPhase, BROWSER_FIXTURES_PAUSED, FIXTURE_PHASE } from './qa-process-ownership.mjs';
import { parseIdentity } from './qa-runtime.mjs';
import { detector, notFoundEntries, otherNotFoundEntries, sqlErrorEntries, sqlWarningEntries, warningAccessEntries, warningTraversalEntries } from './qa-privacy.mjs';
import { readFile } from 'node:fs/promises';

const run = 'pure-preview';
const control = phase => `CRM_QA_CONTROL run=${run} resource=pure-capability controlHash=${'a'.repeat(64)} receiver=1 phase=${phase}`;
const transcript = () => [control('BOUND'),
  `CRM_QA_SQL_IDENTITY run=${run} container=${'b'.repeat(64)} schema=crm052_${'c'.repeat(24)} uuid=11111111-1111-1111-1111-111111111111 version=8.0.36`,
  `CRM_QA_DB run=${run} type=MySQL version=8.0.36 port=3307 container=${'b'.repeat(64)}`,
  `CRM_QA_BOUNDARY run=${run} pid=1 java=21 layer=privacy-runtime db=MySQL-owned mail=smtp-loopback-owned`,
  `CRM_QA_READY run=${run} pid=1 java=21 profile=crm052-privacy-real db=MySQL`,
  ...privacyRuntimeCases.map(id => `CRM_QA_PRIVACY_CASE run=${run} id=${id} result=PASS`), control('CLOSED'),
  `CRM_QA_PRIVACY_END run=${run} tests=10 passed=10 requests=29 capture=SAFE closed=true result=PASS`].join('\n');

test('not-found selects four fixed methods and preserves existing inventories', async () => {
  const manifest = JSON.parse(await readFile(new URL('../backend/src/test/resources/privacy-selectors.json', import.meta.url), 'utf8'));
  const entries = notFoundEntries();
  assert.deepEqual(entries.map(entry => entry.id), ['A19', 'A20', 'A21', 'A22']);
  assert.deepEqual(entries.map(entry => entry.method), ['a19MissingCompany', 'a20MissingClient', 'a21MissingResponsible', 'a22MissingCompanyReference']);
  assert.ok(entries.every(entry => entry.className === 'com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest'));
  assert.deepEqual(manifest['not-found'], entries);
  assert.equal(manifest['auth-mail'].length, 24); assert.equal(manifest['runtime-admission'].length, 8);
  await assert.rejects(detector('unused-fixture-jdk', 'not-found-extra'), /CLOSED_SELECTOR_ONLY/);
});
test('other-not-found fixes five methods without expanding prior selections', async () => {
  const manifest = JSON.parse(await readFile(new URL('../backend/src/test/resources/privacy-selectors.json', import.meta.url), 'utf8'));
  const entries = otherNotFoundEntries();
  assert.deepEqual(entries.map(entry => entry.id), ['A23', 'A24', 'A25', 'A26', 'A27']);
  assert.deepEqual(entries.map(entry => entry.method), ['a23MissingUser', 'a24MissingTask', 'a25MissingContact', 'a26MissingTaskClient', 'a27MissingTaskAssignee']);
  assert.ok(entries.every(entry => entry.className === 'com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest'));
  assert.deepEqual(manifest['other-not-found'], entries); assert.deepEqual(manifest['not-found'], notFoundEntries());
  assert.equal(manifest['auth-mail'].length, 24); assert.equal(manifest['runtime-admission'].length, 8);
  await assert.rejects(detector('unused-fixture-jdk', 'other-not-found-extra'), /CLOSED_SELECTOR_ONLY/);
});
test('SQL diagnostics selects three fixed component methods without expanding runtime cases', async () => {
  const manifest = JSON.parse(await readFile(new URL('../backend/src/test/resources/privacy-selectors.json', import.meta.url), 'utf8'));
  const entries = sqlErrorEntries();
  assert.deepEqual(entries.map(entry => entry.id), ['S01', 'S02', 'S03']);
  assert.deepEqual(entries.map(entry => entry.method), ['s01SqlExceptionOriginals', 's02SqlConversionAndWarnings', 's03SqlMetadataAndWarningBoundaries']);
  assert.ok(entries.every(entry => entry.className === 'com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest'));
  assert.deepEqual(manifest['sql-errors'], entries); assert.deepEqual(manifest['not-found'], notFoundEntries());
  assert.deepEqual(manifest['other-not-found'], otherNotFoundEntries()); assert.equal(privacyRuntimeCases.length, 10);
  await assert.rejects(detector('unused-fixture-jdk', 'sql-errors-extra'), /CLOSED_SELECTOR_ONLY/);
});
test('SQL warnings fixes two component methods and retains previous SQL cases', async () => {
  const manifest = JSON.parse(await readFile(new URL('../backend/src/test/resources/privacy-selectors.json', import.meta.url), 'utf8'));
  const entries = sqlWarningEntries();
  assert.deepEqual(entries.map(entry => entry.id), ['S04', 'S05']);
  assert.deepEqual(entries.map(entry => entry.method), ['s04DefaultSqlWarnings', 's05WarningPoliciesAndCustomHandlers']);
  assert.ok(entries.every(entry => entry.className === 'com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest'));
  assert.deepEqual(manifest['sql-warnings'], entries); assert.deepEqual(manifest['sql-errors'], sqlErrorEntries());
  assert.equal(privacyRuntimeCases.length, 10);
  await assert.rejects(detector('unused-fixture-jdk', 'sql-warnings-extra'), /CLOSED_SELECTOR_ONLY/);
});
test('warning access fixes two failure methods without changing warning or HTTP inventories', async () => {
  const manifest = JSON.parse(await readFile(new URL('../backend/src/test/resources/privacy-selectors.json', import.meta.url), 'utf8'));
  const entries = warningAccessEntries();
  assert.deepEqual(entries.map(entry => entry.id), ['S06', 'S07']);
  assert.deepEqual(entries.map(entry => entry.method), ['s06WarningReadFailures', 's07WarningClearFailures']);
  assert.ok(entries.every(entry => entry.className === 'com.Guimero.GestionTotal.Services.DiagnosticPrivacyTest'));
  assert.deepEqual(manifest['warning-access'], entries); assert.deepEqual(manifest['sql-warnings'], sqlWarningEntries());
  assert.equal(privacyRuntimeCases.length, 10);
  await assert.rejects(detector('unused-fixture-jdk', 'warning-access-extra'), /CLOSED_SELECTOR_ONLY/);
});
test('warning traversal fixes two bounded component methods and retains previous inventories', async () => {
  const manifest = JSON.parse(await readFile(new URL('../backend/src/test/resources/privacy-selectors.json', import.meta.url), 'utf8'));
  const entries = warningTraversalEntries();
  assert.deepEqual(entries.map(entry => entry.id), ['S08', 'S09']);
  assert.deepEqual(entries.map(entry => entry.method), ['s08FiniteWarningBoundary', 's09CyclicAndMalformedWarnings']);
  assert.ok(entries.every(entry => entry.className === 'com.Guimero.GestionTotal.SqlWarningTraversalTest'));
  assert.deepEqual(manifest['warning-traversal'], entries); assert.deepEqual(manifest['warning-access'], warningAccessEntries());
  assert.equal(privacyRuntimeCases.length, 10);
  await assert.rejects(detector('unused-fixture-jdk', 'warning-traversal-extra'), /CLOSED_SELECTOR_ONLY/);
});
test('privacy selection is explicit and does not authorize combined or arbitrary layers', () => {
  assert.equal(options(['privacy-backend']).command, 'privacy-backend'); requireRunnerPhase('privacy-backend');
  assert.equal(FIXTURE_PHASE, 'browser-validation'); assert.equal(BROWSER_FIXTURES_PAUSED, false);
  for (const layer of ['privacy-frontend', 'mysql-it', 'all', 'arbitrary']) assert.throws(() => requireRunnerPhase(layer));
  for (const flag of ['-DskipTests', '--spring-profile', '--downloads', '--selector']) assert.throws(() => options(['privacy-backend', flag]));
});
test('privacy selects IPv4 before binding without mutating config or the local daemon endpoint', async () => {
  for (const dockerHostAlias of [undefined, 'localhost', '127.0.0.1']) {
    const config = Object.freeze({ command: 'privacy-backend', javaHome: 'fixture-jdk', dockerApi: '1.44', dockerHostAlias });
    const selectedConfig = privacyDockerConfig(config);
    assert.notEqual(selectedConfig, config);
    assert.deepEqual(selectedConfig, { ...config, dockerHostAlias: '127.0.0.1' });
    assert.equal(config.dockerHostAlias, dockerHostAlias);
    for (const endpoint of ['npipe:////./pipe/docker_engine', 'tcp://localhost:2375', 'tcp://127.0.0.1:2375']) {
      const selected = await validateDockerSelection(endpoint, { hostAlias: selectedConfig.dockerHostAlias,
        gateway: 'unused-fixture-gateway', resolve: () => { throw new Error('DNS must not run'); } });
      assert.equal(selected.endpoint, endpoint);
      assert.equal(selected.routeHost, '127.0.0.1');
    }
  }
  const config = Object.freeze({ command: 'privacy-backend', dockerSocket: '/fixture/host-docker.sock' });
  assert.deepEqual(privacyDockerConfig(config), { ...config, dockerHostAlias: '127.0.0.1' });
});
test('privacy route admission rejects IPv6, gateways and non-local aliases rather than replacing them', () => {
  for (const dockerHostAlias of ['::1', '[::1]', '::ffff:127.0.0.1', '127.0.0.2', '0.0.0.0', '192.168.65.254',
    'host.docker.internal', 'gateway.docker.internal', 'sentinel.example', 'LOCALHOST', 'localhost.', '127.0.0.1:3306', '', 127, null]) {
    assert.throws(() => privacyDockerConfig({ dockerHostAlias }), /PRIVACY_LOOPBACK_ROUTE_REQUIRED/);
  }
});
test('REAL manifest is closed ten identities, not the unit regression namespace', () => {
  assert.ok(Object.isFrozen(privacyRuntimeCases) && privacyRuntimeCases.length === 10 && new Set(privacyRuntimeCases).size === 10);
  assert.ok(privacyRuntimeCases.every((id, i) => id === `REAL-R${String(i + 1).padStart(2, '0')}`));
});
test('pure transcript accepts fixed complete metadata, not a claim of actual runtime execution', () => {
  for (const requests of [29, 64]) {
    const report = validatePrivacyTranscript(transcript().replace('requests=29', `requests=${requests}`), '', run);
    assert.ok(report.tests === 10 && report.requests === requests && report.cases.length === 10);
  }
});
test('transcript refuses missing duplicate failed cases, stderr, premature close and quota65', () => {
  const valid = transcript();
  for (const changed of [valid.replace('id=REAL-R03 result=PASS', 'id=REAL-R02 result=PASS'),
    valid.replace('id=REAL-R01 result=PASS', 'id=REAL-R01 result=FAIL'), valid.replace('requests=29', 'requests=65'), valid.replace('requests=29', 'requests=0'),
    valid.replace(control('CLOSED'), ''), valid.replace(control('BOUND'), control('CLOSED')),
    valid.replace('schema=crm052_', 'schema=foreign_'),
    valid + `\nCRM_QA_PRIVACY_DIAGNOSTIC run=${run} stage=MYSQL_START code=UNCLASSIFIED type=OTHER role=PRIMARY`,
    valid + '\nunclassified raw line']) assert.throws(() => validatePrivacyTranscript(changed, '', run), /PRIVACY_TRANSCRIPT_REJECTED/);
  assert.throws(() => validatePrivacyTranscript(valid, 'unclassified', run), /PRIVACY_TRANSCRIPT_REJECTED/);
});
test('fixed identity schema rejects mixed mock/real profile and SMTP pairs', () => {
  assert.equal(parseIdentity(`CRM_QA_READY run=${run} pid=1 java=21 profile=crm052-privacy-real db=H2`), null);
  assert.equal(parseIdentity(`CRM_QA_BOUNDARY run=${run} pid=1 java=21 layer=default db=H2-memory mail=smtp-loopback-owned`), null);
  assert.ok(parseIdentity(`CRM_QA_BOUNDARY run=${run} pid=1 java=21 layer=privacy-runtime db=MySQL-owned mail=smtp-loopback-owned`));
});
test('diagnostics admit only fixed enums and never grant transcript authority', () => {
  const line = `CRM_QA_PRIVACY_DIAGNOSTIC run=${run} stage=MYSQL_START code=DOCKER_API_INCOMPATIBLE type=DOCKER_BAD_REQUEST role=PRIMARY`;
  const event = parseIdentity(line);
  assert.ok(parseIdentity(line.replace('MYSQL_START', 'MYSQL_POST_START')));
  assert.deepEqual(event?.fields, { run, stage: 'MYSQL_START', code: 'DOCKER_API_INCOMPATIBLE', type: 'DOCKER_BAD_REQUEST', role: 'PRIMARY' });
  for (const invalid of [line + ' message=private', line.replace('MYSQL_START', 'UNRECOGNIZED'), line.replace('DOCKER_API_INCOMPATIBLE', 'PASS'),
    line.replace('DOCKER_BAD_REQUEST', 'FreeException'), line.replace('PRIMARY', 'SUCCESS'), line + ' role=SECONDARY']) assert.equal(parseIdentity(invalid), null);
  for (const changed of [line, transcript() + '\n' + line, transcript() + '\n' + line.replace('role=PRIMARY', 'role=SECONDARY')]) {
    assert.throws(() => validatePrivacyTranscript(changed, '', run), /PRIVACY_TRANSCRIPT_REJECTED/);
  }
});
test('R10 cannot become authoritative until existing finalizer verifies control pools Docker and privacy', () => {
  const report = () => ({ layers: { 'privacy-backend': { cases: privacyRuntimeCases.map(identity => ({ identity, status: 'PASS' })) } },
    cleanup: { verified: true }, dockerCleanup: { verified: true }, privacy: { verified: true } });
  const valid = report(); sealPrivacyLayer(valid); assert.equal(valid.layers['privacy-backend'].result, 'PASS');
  for (const phase of ['cleanup', 'dockerCleanup', 'privacy']) {
    const invalid = report(); invalid[phase].verified = false; sealPrivacyLayer(invalid);
    assert.equal(invalid.layers['privacy-backend'].cases[9].status, 'INCOMPLETE');
    assert.equal(invalid.layers['privacy-backend'].result, 'INCOMPLETO');
  }
});
