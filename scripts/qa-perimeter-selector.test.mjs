// Pure admission tests: no JVM, compiler, HTTP, Docker or historic campaigns.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { root } from './qa-runtime.mjs';
import { perimeterEntries, browserProtocolEntries, detector, notFoundEntries, otherNotFoundEntries, sqlErrorEntries, sqlWarningEntries, warningAccessEntries, warningTraversalEntries } from './qa-privacy.mjs';
const manifestPath = 'backend/src/test/resources/privacy-selectors.json';
const manifest = JSON.parse(await readFile(path.join(root, manifestPath), 'utf8'));
const source = await readFile(path.join(root, 'scripts/qa-privacy.mjs'), 'utf8');
const java = await readFile(path.join(root, 'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java'), 'utf8');
const modes = JSON.parse(source.match(/const modes = (\[[^;]+\]);/)[1].replaceAll("'", '"'));
const entries = { 'perimeter-config': 4, 'perimeter-mvc': 20, 'perimeter-body-unit': 11, 'perimeter-policy-mvc': 5, 'perimeter-body-wire': 2, 'perimeter-replay-wire': 2, 'perimeter-contract-wire': 2, 'perimeter-contract-edge': 2, 'perimeter-lifecycle':2 };
const laterEntries = { 'not-found': [notFoundEntries, 4], 'other-not-found': [otherNotFoundEntries, 5],
  'sql-errors': [sqlErrorEntries, 3], 'sql-warnings': [sqlWarningEntries, 2], 'warning-access': [warningAccessEntries, 2], 'warning-traversal': [warningTraversalEntries, 2] };
const prefix = source.slice(source.indexOf('  if (!modes.includes(mode))'), source.indexOf('  const home = await owned(wrapperHome());'));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const admit = new AsyncFunction('mode', 'modes', 'perimeterEntries', 'browserProtocolEntries', 'notFoundEntries', 'otherNotFoundEntries', 'sqlErrorEntries', 'sqlWarningEntries', 'warningAccessEntries', 'warningTraversalEntries', 'readFile', 'owned', 'path', 'root', prefix + '\nreturn count;');
const count = (mode, data = manifest) => admit(mode, modes, perimeterEntries, browserProtocolEntries, notFoundEntries, otherNotFoundEntries, sqlErrorEntries, sqlWarningEntries, warningAccessEntries, warningTraversalEntries, async () => JSON.stringify(data), async value => value, path, root);
// Stable content baseline of the original eight modes / 87 ordered bindings, NOT a Git OID.
// Normalize JSON object-key order only; retain every field, value, type and array position.
// Never derive the expected digest from the manifest under test or the moving HEAD.
const historicalModes = ['perimeter-config', 'perimeter-mvc', 'auth-mail', 'capture-controls',
  'wire-components', 'runtime-admission', 'runtime-diagnostics', 'regression'];
const historicalSha256 = '8e6ccb3c213802cee57a707f550e95900efefba74d0fb047ed6cef73ab12496c';
const canonical = value => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const historicalBytes = data => Buffer.from(JSON.stringify(canonical(Object.fromEntries(historicalModes.map(mode => [mode, data[mode]])))), 'utf8');
const assertHistoricalBaseline = data => assert.equal(createHash('sha256').update(historicalBytes(data)).digest('hex'), historicalSha256);
test('historical manifest bindings match a stable closed content baseline', t => {
  assert.deepEqual(Object.keys(manifest).sort(), [...new Set([...historicalModes, ...Object.keys(entries), ...Object.keys(laterEntries)])].sort());
  assertHistoricalBaseline(manifest);
  t.diagnostic(`historical modes=8 bindings=87 canonicalBytes=${historicalBytes(manifest).length} sha256=${historicalSha256}`);
});
test('historical baseline is independent of perimeter additions and JSON object formatting', () => {
  const historicalOnly = Object.fromEntries(historicalModes.map(mode => [mode, manifest[mode]]));
  assertHistoricalBaseline(historicalOnly); // Before adding the seven B selections.
  assertHistoricalBaseline(manifest); // After publication, with every B selection still present.
  const reorderedObjects = Object.fromEntries(Object.entries(historicalOnly).reverse().map(([mode, rows]) =>
    [mode, rows.map(row => Object.fromEntries(Object.entries(row).reverse()))]));
  assert.deepEqual(historicalBytes(reorderedObjects), historicalBytes(manifest));
});
test('historical baseline rejects missing extra duplicate reordered and altered complete bindings', () => {
  for (const mode of historicalModes) {
    const original = manifest[mode];
    const variants = [original.slice(1), [...original, original[0]], [original[0], ...original.slice(0, -1)], [...original].reverse()];
    for (const field of ['id', 'className', 'method']) variants.push(original.map((row, i) => i ? row : { ...row, [field]: 'changed' }));
    variants.push(original.map((row, i) => i ? row : { ...row, extra: true }));
    for (const rows of variants) assert.throws(() => assertHistoricalBaseline({ ...manifest, [mode]: rows }), { code: 'ERR_ASSERTION' });
    const missingMode = { ...manifest }; delete missingMode[mode];
    assert.throws(() => assertHistoricalBaseline(missingMode), { code: 'ERR_ASSERTION' });
  }
});
test('historical content baseline catches same-size method substitutions beyond current parser checks', async () => {
  // Non-perimeter parsers validate IDs/shape/classes/uniqueness and method syntax, not literal method bindings.
  // Demonstrate that limitation instead of claiming rejection based only on their admitted counts.
  for (const mode of historicalModes.filter(mode => !perimeterEntries(mode))) {
    const changed = structuredClone(manifest), method = changed[mode][0].method;
    changed[mode][0].method = (method[0] === 'x' ? 'y' : 'x') + method.slice(1);
    assert.equal(historicalBytes(changed).length, historicalBytes(manifest).length);
    assert.equal(await count(mode, changed), manifest[mode].length);
    assert.throws(() => assertHistoricalBaseline(changed), { code: 'ERR_ASSERTION' });
  }
});
test('nine exact ordered perimeter selections admitted', async () => {
  for (const [mode, size] of Object.entries(entries)) { assert.deepEqual(manifest[mode], perimeterEntries(mode)); assert.equal(await count(mode), size); }
});
test('six later backend namespaces retain exact closed bindings and reject changed inventories', async () => {
  for (const [mode, [expected, size]] of Object.entries(laterEntries)) {
    const original = manifest[mode];
    assert.deepEqual(original, expected()); assert.equal(await count(mode), size);
    const variants = [original.slice(1), [...original, original[0]], [original[0], ...original.slice(0, -1)], [...original].reverse()];
    for (const field of ['id', 'className', 'method']) variants.push(original.map((row, i) => i ? row : { ...row, [field]: 'changed' }));
    variants.push(original.map((row, i) => i ? row : { ...row, extra: true }));
    for (const rows of variants) await assert.rejects(count(mode, { ...manifest, [mode]: rows }), /CLOSED_MANIFEST_BINDING_CHANGED/);
  }
});
test('all perimeter selections reject omission extra duplicate reorder and altered binding', async () => {
  for (const mode of Object.keys(entries)) {
    const original = manifest[mode];
    const variants = [original.slice(1), [...original, original[0]], [original[0], ...original.slice(0, -1)], [...original].reverse()];
    for (const field of ['id', 'className', 'method']) variants.push(original.map((row, i) => i ? row : { ...row, [field]: 'changed' }));
    variants.push(original.map((row, i) => i ? row : { ...row, extra: true }));
    for (const rows of variants) await assert.rejects(count(mode, { ...manifest, [mode]: rows }), /CLOSED_MANIFEST_BINDING_CHANGED/);
  }
});
test('historical modes retain exact pure admission counts', async () => {
  for (const [mode, size] of Object.entries({ 'auth-mail': 24, regression: 17, conflicts: 2, 'capture-controls': 3, 'wire-components': 7, 'wire-framing': 1, 'runtime-admission': 8, 'runtime-diagnostics': 4, detector: 8 })) {
    assert.equal(perimeterEntries(mode), null); assert.equal(await count(mode), size);
  }
});
test('old namespaces cannot acquire B selections', async () => {
  for (const mode of ['auth-mail', 'regression', 'capture-controls', 'wire-components', 'runtime-admission', 'runtime-diagnostics']) {
    const changed = structuredClone(manifest); changed[mode][0] = manifest['perimeter-body-unit'][0];
    await assert.rejects(count(mode, changed), /CLOSED_MANIFEST_INVALID/);
  }
});
test('Java literal B bindings match JSON and retain method-only serial discovery', () => {
  const section = java.slice(java.indexOf('static List<Selection> perimeterSelections'), java.indexOf('private static String failureCode'));
  const bindings = [...section.matchAll(/new Selection\("(B\d+)", base \+ "([^"]+)", "([^"]+)"\)/g)].map(([, id, name, method]) => ({ id, className: 'com.Guimero.GestionTotal.' + name, method }));
  assert.deepEqual(bindings, [...manifest['perimeter-lifecycle'], ...manifest['perimeter-contract-edge'], ...manifest['perimeter-contract-wire'], ...manifest['perimeter-body-wire'], ...manifest['perimeter-replay-wire'], ...manifest['perimeter-policy-mvc'], ...manifest['perimeter-body-unit']]);
  for (const term of ['if (perimeter && !list.equals(perimeterSelections(mode)))', 'selectMethod(selection.className(), selection.method())', 'junit.jupiter.execution.parallel.enabled", "false', 'junit.platform.reporting.open.xml.enabled", "false']) assert.ok(java.includes(term));
});
test('unknown selection rejects before resource admission', async () => {
  await assert.rejects(detector('unused', 'perimeter-arbitrary'), /CLOSED_SELECTOR_ONLY/);
});
test('pure browser-protocol selector has ten literal Java bindings, preserving PB00-PB07 and adding only PB08-PB09 build input controls', async () => {
  const expected = browserProtocolEntries();
  assert.deepEqual(expected.map(entry => entry.id), ['PB00','PB01','PB02','PB03','PB04','PB05','PB06','PB07','PB08','PB09']);
  assert.deepEqual(expected.slice(6).map(entry => entry.method), ['setupBootstrapHasDistinctResourcesStrictTypesAndNoFreeOriginAuthority', 'setupReplyIsSingleAndOnlyAuthenticatedBootstrapEofIsExpectedIncomplete',
    'buildInputBridgeAcceptsOnlyThreeOrderedInputsAndOneAuthenticatedMilestone','buildInputBridgeRejectsTokensReplayEarlyEofAndMalformedMilestones']);
  assert.ok(expected.every(entry => !entry.id.startsWith('PF'))); // PF01 remains a separate infrastructure selection, not a pure protocol unit.
  const bindings = [...java.matchAll(/new Selection\("(PB\d+)", "([^"]+)", "([^"]+)"\)/g)]
    .map(([, id, className, method]) => ({ id, className, method }));
  assert.deepEqual(bindings, expected); assert.equal(await count('browser-protocol'), 10);
  assert.ok(!Object.hasOwn(manifest, 'browser-protocol')); // This pure selector is literal, not a new business/runtime catalogue.
  const tests = await readFile(path.join(root, 'backend/src/test/java/com/Guimero/GestionTotal/PrivacyBrowserProtocolTest.java'), 'utf8');
  assert.deepEqual([...tests.matchAll(/@Test void (\w+)\(/g)].map(match => match[1]), expected.slice(1).map(entry => entry.method));
  await assert.rejects(detector('unused', 'browser-protocol --unhold'), /CLOSED_SELECTOR_ONLY/);
});
