// Pure admission tests: no JVM, compiler, HTTP, Docker or historic campaigns.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { root } from './qa-runtime.mjs';
import { perimeterEntries, detector } from './qa-privacy.mjs';
const manifestPath = 'backend/src/test/resources/privacy-selectors.json';
const manifest = JSON.parse(await readFile(path.join(root, manifestPath), 'utf8'));
const source = await readFile(path.join(root, 'scripts/qa-privacy.mjs'), 'utf8');
const java = await readFile(path.join(root, 'backend/src/test/java/com/Guimero/GestionTotal/PrivacyTestLauncher.java'), 'utf8');
const modes = JSON.parse(source.match(/const modes = (\[[^;]+\]);/)[1].replaceAll("'", '"'));
const entries = { 'perimeter-config': 4, 'perimeter-mvc': 20, 'perimeter-body-unit': 11, 'perimeter-policy-mvc': 5, 'perimeter-body-wire': 2, 'perimeter-replay-wire': 2, 'perimeter-contract-wire': 2, 'perimeter-contract-edge': 2, 'perimeter-lifecycle':2 };
const prefix = source.slice(source.indexOf('  if (!modes.includes(mode))'), source.indexOf('  const home = await owned(wrapperHome());'));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const admit = new AsyncFunction('mode', 'modes', 'perimeterEntries', 'readFile', 'owned', 'path', 'root', prefix + '\nreturn count;');
const count = (mode, data = manifest) => admit(mode, modes, perimeterEntries, async () => JSON.stringify(data), async value => value, path, root);
test('existing manifest entries remain exactly at HEAD', () => {
  const result = spawnSync('git', ['show', `HEAD:${manifestPath}`], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0); assert.equal(result.stderr, '');
  const previous = JSON.parse(result.stdout), current = { ...manifest };
  delete current['perimeter-body-unit']; delete current['perimeter-policy-mvc'];
  delete current['perimeter-body-wire']; delete current['perimeter-replay-wire'];
  delete current['perimeter-contract-wire'];
  delete current['perimeter-contract-edge'];
  delete current['perimeter-lifecycle'];
  assert.deepEqual(current, previous);
});
test('nine exact ordered perimeter selections admitted', async () => {
  for (const [mode, size] of Object.entries(entries)) { assert.deepEqual(manifest[mode], perimeterEntries(mode)); assert.equal(await count(mode), size); }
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
