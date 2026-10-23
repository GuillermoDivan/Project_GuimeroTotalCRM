import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { knownSecretVariants, snapshotDiagnosticValue, PrivacyBrowserCapture } from './qa-privacy-browser-capture.mjs';
import { runInNewContext } from 'node:vm';

// Synthetic values stay in RAM. Assertions expose only booleans and fixed codes, never actual/expected material.
const textCost = value => Math.max(Buffer.byteLength(value, 'utf8'), 2 * value.length);
function rejects(value, code) {
  let failure;
  try { knownSecretVariants(value); } catch (error) { failure = error; }
  assert.ok(failure instanceof Error, 'SECRET_REJECTION_REQUIRED');
  assert.ok(failure.message === code && failure.cause === undefined && Object.keys(failure).length === 0, 'SECRET_REJECTION_NOT_CLOSED');
}

test('six synthetic secret classes preserve exact finite known encodings', () => {
  const fixtures = {
    email: 'browser-fixture@example.invalid', password: 'Pwd-fixture/+#%!', body: 'Body "fixture"\nñ',
    access: 'eyJmaXh0dXJl.access.signature', refresh: 'refresh-fixture/+==', verification: 'verify-fixture_-token',
  };
  for (const value of Object.values(fixtures)) {
    const variants = knownSecretVariants(value);
    const encoded = Buffer.from(value, 'utf8').toString('base64');
    const url = encoded.replaceAll('+', '-').replaceAll('/', '_');
    const expected = [value, encodeURIComponent(value), JSON.stringify(value), JSON.stringify(value).slice(1, -1),
      encoded, encoded.replace(/=+$/, ''), url, url.replace(/=+$/, '')];
    assert.ok(expected.every(item => variants.includes(item)) && variants.length === new Set(expected).size, 'SECRET_VARIANTS_MISSING_OR_EXTRA');
    assert.ok(variants.length <= 8 && variants.every(item => typeof item === 'string'), 'SECRET_VARIANTS_NOT_FINITE');
  }
});

test('multibyte ñ has exact URI and UTF8 base64, not a bytewise or lossy encoding', () => {
  const variants = knownSecretVariants('ñ');
  assert.ok(variants.length === 5 && ['ñ', '%C3%B1', '"ñ"', 'w7E=', 'w7E'].every(item => variants.includes(item)), 'SECRET_MULTIBYTE_VARIANTS');
});

test('all eight candidates can differ including escaped JSON and padded base64url', () => {
  const value = '\u083e?\n"x';
  const variants = knownSecretVariants(value);
  assert.ok(variants.length === 8 && new Set(variants).size === 8, 'SECRET_EIGHT_VARIANTS');
  assert.ok(variants.includes('4KC+PwoieA==') && variants.includes('4KC-PwoieA==') && variants.includes('4KC-PwoieA'), 'SECRET_BASE64URL_PADDING');
  assert.ok(variants.includes('࠾?\\n\\"x') && variants.includes('%E0%A0%BE%3F%0A%22x'), 'SECRET_JSON_URI_VARIANTS');
});

test('dedupe is exact and output is immutable without recursive encodings', () => {
  const variants = knownSecretVariants('abc');
  assert.ok(variants.length === 3 && ['abc', '"abc"', 'YWJj'].every(item => variants.includes(item)), 'SECRET_DEDUPE');
  assert.ok(Object.isFrozen(variants) && !variants.includes('%22abc%22') && !variants.includes('WVdKag=='), 'SECRET_FINITE_IMMUTABLE');
  let blocked = false;
  try { variants[0] = 'synthetic-replacement'; } catch (error) { blocked = error instanceof TypeError; }
  assert.ok(blocked && variants[0] === 'abc', 'SECRET_MUTATION_ACCEPTED');
});

test('URI-shaped raw input is encoded once without decoding or unlimited composition', () => {
  const variants = knownSecretVariants('%C3%B1');
  assert.ok(variants.includes('%C3%B1') && variants.includes('%25C3%25B1') && !variants.includes('ñ') && !variants.includes('%2525C3%2525B1'), 'SECRET_NO_RECURSIVE_CODEC');
});

test('exact 64KiB UTF8 inputs and maximum escaping remain logically bounded', () => {
  for (const value of ['a'.repeat(65536), 'ñ'.repeat(32768), '\u0000'.repeat(65536), 'a'.repeat(65532) + '😀']) {
    const variants = knownSecretVariants(value);
    assert.ok(Buffer.byteLength(value, 'utf8') === 65536 && variants.includes(value), 'SECRET_EXACT_INPUT_LIMIT');
    assert.ok(variants.length <= 8 && variants.reduce((sum, item) => sum + textCost(item), 0) <= 2796228, 'SECRET_RETAINED_TEXT_LIMIT');
    assert.ok(variants.every(item => item.isWellFormed()), 'SECRET_LOSSY_OUTPUT');
  }
  const escaped = knownSecretVariants('\u0000'.repeat(65536));
  assert.ok(escaped.some(item => item.length === 393218) && escaped.some(item => item.length === 393216), 'SECRET_JSON_EXPANSION_LIMIT');
});

test('oversize ASCII, multibyte and astral boundary inputs reject with a constant code', () => {
  for (const value of ['a'.repeat(65537), 'ñ'.repeat(32769), 'a'.repeat(65533) + '😀']) rejects(value, 'PRIVACY_BROWSER_SECRET_LIMIT');
});

test('unpaired and reversed surrogates reject rather than accepting replacement UTF8', () => {
  for (const value of ['\ud800', '\udc00', 'x\ud800y', 'x\udc00y', '\udc00\ud800', 'a'.repeat(65535) + '\ud800']) {
    rejects(value, 'PRIVACY_BROWSER_SECRET_ENCODING');
  }
  const variants = knownSecretVariants('😀');
  assert.ok(variants.includes('%F0%9F%98%80') && variants.includes('8J+YgA==') && variants.includes('8J-YgA'), 'SECRET_SURROGATE_PAIR');
});

test('only nonempty primitive strings are admitted without coercion or object hooks', () => {
  let touched = false;
  const hooks = { get toJSON() { touched = true; throw new Error('SYNTHETIC_HOOK'); },
    toString() { touched = true; throw new Error('SYNTHETIC_HOOK'); },
    [Symbol.toPrimitive]() { touched = true; throw new Error('SYNTHETIC_HOOK'); } };
  const proxy = new Proxy({}, { get() { touched = true; throw new Error('SYNTHETIC_HOOK'); } });
  for (const value of [undefined, null, false, 0, NaN, 1n, Symbol('synthetic'), [], {}, Object.create(null),
    new String('synthetic'), new Uint8Array([1]), () => 'synthetic', hooks, proxy]) rejects(value, 'PRIVACY_BROWSER_SECRET_TYPE');
  assert.ok(!touched, 'SECRET_OBJECT_HOOK_INVOKED');
  rejects('', 'PRIVACY_BROWSER_SECRET_EMPTY');
  assert.ok(knownSecretVariants(' ').includes(' '), 'SECRET_RAW_SPACE_WAS_NORMALIZED');
});

test('snapshot preserves original non-enumerable fields, Error causes, headers and location text', () => {
  const cause = new Error('synthetic-cause');
  const error = new Error('synthetic-message', { cause });
  Object.defineProperty(error, 'privateDetail', { value: 'synthetic-private' });
  const value = { error, headers: { Authorization: 'Bearer synthetic-access' }, location: { url: 'http://127.0.0.1/?token=synthetic-verification' } };
  const snapshot = snapshotDiagnosticValue(value);
  assert.ok(snapshot.complete && snapshot.code === 'OK' && snapshot.nodes > 1, 'SNAPSHOT_ORIGINAL_INCOMPLETE');
  assert.ok(['privateDetail', 'synthetic-private', 'synthetic-cause', 'synthetic-message', 'Bearer synthetic-access', value.location.url]
    .every(part => snapshot.parts.includes(part)), 'SNAPSHOT_ORIGINAL_FIELDS_MISSING');
  assert.ok(snapshot.parts.includes(error.stack) && Object.isFrozen(snapshot) && Object.isFrozen(snapshot.parts), 'SNAPSHOT_STACK_OR_FREEZE');
  const ordinary = snapshotDiagnosticValue({ status: 429, ok: false, missing: undefined, empty: null, list: [1, -0, NaN, Infinity] });
  assert.ok(ordinary.complete && ['429', 'false', 'undefined', 'null', '-0', 'NaN', 'Infinity'].every(part => ordinary.parts.includes(part)), 'SNAPSHOT_CLOSED_PRIMITIVES');
});

test('snapshot unions own and inherited Error fields without reading any getter twice', () => {
  const reads = { name: 0, message: 0, stack: 0, cause: 0 };
  const prototype = Object.create(Error.prototype);
  for (const key of ['name', 'message', 'stack', 'cause']) Object.defineProperty(prototype, key, {
    get() { reads[key]++; return 'synthetic-' + key; },
  });
  const inherited = Object.create(prototype);
  const first = snapshotDiagnosticValue(inherited);
  assert.ok(first.complete && Object.values(reads).every(count => count === 1), 'SNAPSHOT_INHERITED_READ_COUNT');
  for (const key of Object.keys(reads)) reads[key] = 0;
  const own = Object.create(prototype);
  for (const key of Object.keys(reads)) Object.defineProperty(own, key, { get() { reads[key]++; return 'synthetic-own-' + key; } });
  const second = snapshotDiagnosticValue(own);
  assert.ok(second.complete && Object.values(reads).every(count => count === 1), 'SNAPSHOT_OWN_UNION_READ_COUNT');
});

test('snapshot accepts shared aliases and null prototypes but rejects active-path cycles', () => {
  const alias = Object.assign(Object.create(null), { hidden: 'synthetic-alias' });
  const snapshot = snapshotDiagnosticValue({ left: alias, right: alias });
  assert.ok(snapshot.complete && snapshot.parts.filter(part => part === 'synthetic-alias').length === 2, 'SNAPSHOT_ALIAS_REJECTED');
  const cycle = { before: 'synthetic-prefix' }; cycle.self = cycle;
  const rejected = snapshotDiagnosticValue(cycle);
  assert.ok(!rejected.complete && rejected.code === 'CYCLE' && rejected.parts.includes('synthetic-prefix'), 'SNAPSHOT_CYCLE_ACCEPTED');
});

test('snapshot enforces byte limits before encoding or property getters without lossy text', () => {
  for (const value of ['a'.repeat(32768), 'ñ'.repeat(32768), '漢'.repeat(21845), '😀'.repeat(16384)]) {
    const result = snapshotDiagnosticValue(value);
    assert.ok(result.complete && result.bytes === textCost(value) && result.bytes <= 65536, 'SNAPSHOT_EXACT_TEXT_BOUND');
    assert.ok(!snapshotDiagnosticValue(value, textCost(value) - 1).complete, 'SNAPSHOT_TEXT_EXCESS_ACCEPTED');
  }
  assert.ok(snapshotDiagnosticValue('', 0).complete && snapshotDiagnosticValue('a', 2).bytes === 2, 'SNAPSHOT_ZERO_OR_EXACT_SMALL');
  assert.ok(snapshotDiagnosticValue('a'.repeat(32769)).code === 'BYTE_LIMIT', 'SNAPSHOT_LENGTH_PREFLIGHT');
  let read = false;
  const value = Object.defineProperty({}, 'oversized-name', { get() { read = true; return 'synthetic'; } });
  assert.ok(snapshotDiagnosticValue(value, 1).code === 'BYTE_LIMIT' && !read, 'SNAPSHOT_GETTER_BEFORE_BUDGET');
  for (const value of ['\ud800', '\udc00', { ['\ud800']: 'synthetic' }]) {
    const result = snapshotDiagnosticValue(value);
    assert.ok(!result.complete && result.code === 'ENCODING', 'SNAPSHOT_INVALID_UTF16_ACCEPTED');
  }
  for (const limit of [-1, 65537, 1.5, NaN, Infinity, '65536', null, {}]) {
    const result = snapshotDiagnosticValue('synthetic', limit);
    assert.ok(!result.complete && result.code === 'INVALID_LIMIT' && result.nodes === 0 && result.parts.length === 0, 'SNAPSHOT_INVALID_LIMIT');
  }
});

test('snapshot depth, node, property and part bounds reject excess before dependent reads', () => {
  const chain = depth => { let value = 'synthetic-leaf'; while (depth--) value = { next: value }; return value; };
  assert.ok(snapshotDiagnosticValue(chain(8)).complete && snapshotDiagnosticValue(chain(9)).code === 'DEPTH_LIMIT', 'SNAPSHOT_DEPTH_BOUND');
  const wide = count => Object.fromEntries(Array.from({ length: count }, (_, index) => ['p' + index, 1]));
  assert.ok(snapshotDiagnosticValue(wide(128)).complete && snapshotDiagnosticValue(wide(129)).code === 'PROPERTY_LIMIT', 'SNAPSHOT_PROPERTY_BOUND');
  const graph = { a: wide(128), b: wide(128), c: wide(128), d: wide(128), e: wide(128), f: wide(128), g: wide(128), h: wide(119) };
  const exact = snapshotDiagnosticValue(graph);
  assert.ok(exact.complete && exact.nodes === 1024 && exact.parts.length <= 2047, 'SNAPSHOT_NODE_EXACT');
  let read = false;
  Object.defineProperty(graph.h, 'overflow', { get() { read = true; return 1; } });
  const excess = snapshotDiagnosticValue(graph);
  assert.ok(!excess.complete && excess.code === 'NODE_LIMIT' && excess.nodes === 1024 && !read, 'SNAPSHOT_NODE_EXCESS');
  let depthRead = false; const deepest = Object.defineProperty({}, 'value', { get() { depthRead = true; return 1; } });
  let wrapped = deepest; for (let index = 0; index < 8; index++) wrapped = { next: wrapped };
  assert.ok(snapshotDiagnosticValue(wrapped).code === 'DEPTH_LIMIT' && !depthRead, 'SNAPSHOT_DEPTH_READ_PREFLIGHT');
});

test('snapshot access failures return only a fixed code and never a complete prefix', () => {
  const throwing = () => { throw new Error('synthetic-private-exception'); };
  for (const value of [Object.defineProperty({ before: 'synthetic-prefix' }, 'failure', { get: throwing }),
    new Proxy({}, { ownKeys: throwing }), new Proxy({}, { getPrototypeOf: throwing })]) {
    const result = snapshotDiagnosticValue(value);
    assert.ok(!result.complete && result.code === 'ACCESS' && !result.parts.includes('synthetic-private-exception'), 'SNAPSHOT_ACCESS_PAYLOAD');
    assert.ok(Object.keys(result).sort().join() === 'bytes,code,complete,nodes,parts', 'SNAPSHOT_OPEN_RESULT_SHAPE');
  }
});

test('snapshot rejects unsupported types and symbol keys without invoking serializers or coercion', () => {
  let invoked = false;
  const hooks = { toJSON() { invoked = true; }, toString() { invoked = true; } };
  for (const value of [() => 1, Symbol('synthetic'), 1n, new Date(0), new Map(), new Set(), /synthetic/,
    new Uint8Array([1]), new String('synthetic'), Object.create({ custom: true }), hooks, { [Symbol('synthetic')]: 'private' }]) {
    const result = snapshotDiagnosticValue(value);
    assert.ok(!result.complete && result.code === 'UNSUPPORTED', 'SNAPSHOT_UNSUPPORTED_ACCEPTED');
  }
  assert.ok(!invoked, 'SNAPSHOT_ARBITRARY_COERCION');
});

test('snapshot source runs in a fresh realm with only standard TextEncoder supplied, no module closure', () => {
  const result = runInNewContext('(' + snapshotDiagnosticValue.toString() + ')({ message: "synthetic-remote", error: new Error("synthetic-realm") }, 65536)', { TextEncoder });
  assert.ok(result.complete && result.code === 'OK' && result.parts.includes('synthetic-remote') && result.parts.includes('synthetic-realm'), 'SNAPSHOT_NOT_PORTABLE');
});

const registryFixtures = Object.freeze({ email: 'registry-fixture@example.invalid', password: 'Pwd-registry/+!',
  body: 'Body "registry"\nñ', access: 'eyJmaXh0dXJl.registry.signature', refresh: 'refresh-registry/+==', verification: 'verify-registry_-token' });
function registeredFixture() {
  const capture = new PrivacyBrowserCapture();
  for (const [kind, value] of Object.entries(registryFixtures)) capture.registerSecret(kind, value);
  return capture;
}

test('secret registry starts incomplete, appends multiple identities and seals all six kinds', () => {
  const capture = new PrivacyBrowserCapture(), initial = capture.secretSummary();
  assert.ok(initial.state === 'OPEN' && !initial.complete && initial.values === 0 && initial.retainedBytes === 512, 'REGISTRY_EMPTY_VERDICT');
  for (const [kind, value] of Object.entries(registryFixtures)) {
    const result = capture.registerSecret(kind, value);
    assert.ok(result.code === 'OK' && !result.complete && result.reservedBytes === 0, 'REGISTRY_PREMATURE_COMPLETENESS');
  }
  const extra = capture.registerSecret('body', 'second-known-body');
  assert.ok(extra.values === 7 && extra.counts.body === 2 && extra.counts.email === 1, 'REGISTRY_APPEND_MISSING');
  const sealed = capture.sealSecrets();
  assert.ok(sealed.state === 'SEALED' && sealed.complete && sealed.sealed && Object.values(sealed.counts).every(count => count > 0), 'REGISTRY_SEAL_INCOMPLETE');
  assert.ok(capture.sealSecrets().complete, 'REGISTRY_SEAL_NOT_IDEMPOTENT');
});

test('secret registry duplicates do not inflate values, variants, metadata or kind counts', () => {
  const capture = new PrivacyBrowserCapture(), first = capture.registerSecret('email', registryFixtures.email);
  const duplicate = capture.registerSecret('email', registryFixtures.email);
  assert.ok(duplicate.values === first.values && duplicate.variants === first.variants && duplicate.retainedBytes === first.retainedBytes && duplicate.counts.email === 1, 'REGISTRY_DUPLICATE_INFLATES');
  const shared = capture.registerSecret('body', registryFixtures.email);
  assert.ok(shared.values === 1 && shared.counts.body === 1 && shared.counts.email === 1 && shared.retainedBytes === first.retainedBytes, 'REGISTRY_SHARED_VALUE_INFLATES');
});

test('secret summary and owner serialization expose only closed metadata, never raw or variants', () => {
  const capture = registeredFixture(), summary = capture.sealSecrets();
  assert.ok(Object.isFrozen(summary) && Object.isFrozen(summary.counts) && Object.keys(capture).length === 0, 'REGISTRY_PRIVATE_OR_IMMUTABLE');
  assert.ok(Object.keys(summary).sort().join() === 'budgetBytes,code,complete,counts,reservedBytes,retainedBytes,schema,sealed,state,values,variants', 'REGISTRY_OPEN_PROJECTION');
  assert.ok(Object.keys(summary.counts).sort().join() === 'access,body,email,password,refresh,verification', 'REGISTRY_OPEN_KINDS');
  const encoded = JSON.stringify(summary) + JSON.stringify(capture);
  assert.ok(Object.values(registryFixtures).every(value => knownSecretVariants(value).every(variant => !encoded.includes(variant))), 'REGISTRY_SECRET_PROJECTION');
  assert.ok(!('captureSafe' in summary) && !('resourcesClosed' in summary) && !('passed' in summary), 'REGISTRY_CAPTURE_AUTHORITY');
});

test('secret retention charges exact text expansion plus bounded metadata and releases scratch', () => {
  const capture = new PrivacyBrowserCapture(); let expected = 512;
  for (const value of ['a', 'ñ', '\u0000'.repeat(64), '\u083e?\n"x']) {
    const variants = knownSecretVariants(value); expected += 256 + variants.reduce((sum, text) => sum + textCost(text), 0);
    const summary = capture.registerSecret('body', value);
    assert.ok(summary.code === 'OK' && summary.retainedBytes === expected && summary.reservedBytes === 0 && summary.budgetBytes === 4194304, 'REGISTRY_SETTLEMENT');
  }
  assert.ok(capture.secretSummary().values === 4, 'REGISTRY_SMALL_VALUE_PREFLIGHT_PARALYZED');
});

test('one private budget admits an exact maximum input then rejects insufficient worst-case headroom', () => {
  const capture = new PrivacyBrowserCapture();
  const accepted = capture.registerSecret('body', 'a'.repeat(65536));
  assert.ok(accepted.code === 'OK' && accepted.values === 1 && accepted.reservedBytes === 0, 'REGISTRY_MAX_INPUT_REJECTED');
  const rejected = capture.registerSecret('password', 'b'.repeat(65536));
  assert.ok(rejected.state === 'INVALID' && rejected.code === 'BUDGET' && !rejected.complete && rejected.values === 1, 'REGISTRY_BUDGET_BYPASS');
  assert.ok(rejected.retainedBytes === accepted.retainedBytes && rejected.reservedBytes === 0, 'REGISTRY_REJECTION_CREDIT_LEAK');
  assert.ok(capture.registerSecret('email', registryFixtures.email).values === 1 && capture.sealSecrets().code === 'BUDGET', 'REGISTRY_BUDGET_FAILURE_NOT_STICKY');
});

test('secret registry caps distinct values at 256 without minting a separate kind budget', () => {
  const capture = new PrivacyBrowserCapture();
  for (let index = 0; index < 256; index++) capture.registerSecret('body', 'synthetic-value-' + index);
  const exact = capture.secretSummary();
  assert.ok(exact.code === 'OK' && exact.values === 256 && exact.counts.body === 256 && exact.variants <= 2048 && exact.reservedBytes === 0, 'REGISTRY_VALUE_EXACT_BOUND');
  const duplicate = capture.registerSecret('body', 'synthetic-value-0');
  assert.ok(duplicate.retainedBytes === exact.retainedBytes && duplicate.code === 'OK', 'REGISTRY_FULL_DUPLICATE_REJECTED');
  const excess = capture.registerSecret('email', registryFixtures.email);
  assert.ok(excess.code === 'VALUE_LIMIT' && excess.values === 256 && excess.counts.email === 0 && excess.retainedBytes === exact.retainedBytes, 'REGISTRY_VALUE_BOUND_PER_KIND');
});

test('missing kinds, invalid values and post-seal registration invalidate sticky with safe codes', () => {
  const incomplete = new PrivacyBrowserCapture(); incomplete.registerSecret('email', registryFixtures.email);
  assert.ok(incomplete.sealSecrets().code === 'MISSING_KINDS' && incomplete.registerSecret('body', registryFixtures.body).values === 1, 'REGISTRY_MISSING_NOT_STICKY');
  let invoked = false; const object = { toString() { invoked = true; }, toJSON() { invoked = true; } };
  for (const [kind, value, code] of [['EMAIL', 'synthetic', 'KIND'], [object, 'synthetic', 'KIND'], ['body', object, 'TYPE'],
    ['body', undefined, 'TYPE'], ['body', '', 'EMPTY'], ['body', '\ud800', 'ENCODING'], ['body', '\udc00', 'ENCODING'],
    ['body', 'a'.repeat(65537), 'INPUT_LIMIT'], ['body', 'ñ'.repeat(32769), 'INPUT_LIMIT']]) {
    const capture = new PrivacyBrowserCapture(), result = capture.registerSecret(kind, value);
    assert.ok(result.code === code && result.state === 'INVALID' && !result.complete && result.values === 0 && result.retainedBytes === 512 && result.reservedBytes === 0, 'REGISTRY_INVALID_ADMITTED');
    assert.ok(capture.registerSecret('email', registryFixtures.email).code === code && capture.sealSecrets().code === code, 'REGISTRY_INVALID_NOT_STICKY');
  }
  assert.ok(!invoked, 'REGISTRY_COERCION_INVOKED');
  const sealed = registeredFixture(); const before = sealed.sealSecrets();
  const after = sealed.registerSecret('email', registryFixtures.email);
  assert.ok(after.code === 'SEALED' && after.state === 'INVALID' && !after.complete && after.sealed && after.retainedBytes === before.retainedBytes, 'REGISTRY_POST_SEAL_ACCEPTED');
});
