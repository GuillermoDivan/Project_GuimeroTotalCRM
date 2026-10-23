import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { knownSecretVariants, snapshotDiagnosticValue } from './qa-privacy-browser-capture.mjs';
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
