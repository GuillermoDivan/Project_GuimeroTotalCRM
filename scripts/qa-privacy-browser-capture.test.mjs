import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { knownSecretVariants, snapshotDiagnosticValue, PrivacyBrowserCapture, assertPrivacyArtifactOptions } from './qa-privacy-browser-capture.mjs';
import { runInNewContext } from 'node:vm';
import { EventEmitter } from 'node:events';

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

// Explicit Node fakes only: no Playwright import, browser, application or native resource claim.
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
class FakeBrowserContext extends EventEmitter {
  closeCalls = 0;
  activePages = [];
  constructor(action = async () => {}) { super(); this.action = action; }
  pages() { return this.activePages; }
  async close() { this.closeCalls++; await this.action(this); this.emit('close'); }
}
function fakeHandle(value, hooks = {}) {
  const reference = (material, actions = {}) => ({ evaluations: 0, disposals: 0, budgets: [], snapshots: [], disposed: false,
    async evaluate(fn, budget) { this.evaluations++; this.budgets.push(budget); if (this.disposed) throw new Error('FAKE_DISPOSED_REFERENCE');
      await actions.evaluate?.(); if (this.disposed) throw new Error('FAKE_DISPOSED_REFERENCE'); const result = fn(material, budget);
      if (fn === snapshotDiagnosticValue) this.snapshots.push({ complete: result.complete, code: result.code, bytes: result.bytes, nodes: result.nodes }); return result; },
    async dispose() { this.disposals++; this.disposed = true; await actions.dispose?.(); } });
  const borrowed = reference(value); borrowed.acquisitions = 0; borrowed.owned = [];
  borrowed.evaluateHandle = async function(fn) {
    this.acquisitions++; await hooks.acquire?.(); if (this.disposed) throw new Error('FAKE_DISPOSED_REFERENCE');
    const returned = fn(value); hooks.returned?.(returned);
    const material = await returned; // Explicit API awaitPromise semantics, not a direct handle of fn(value).
    const owned = reference(material, hooks); this.owned.push(owned); return owned;
  };
  return borrowed;
}
const ownDisposedOnce = handle => handle.disposals === 0 && handle.owned.length === 1 && handle.owned[0].disposals === 1;
const fakeConsole = (handles = [], text = 'synthetic-console', url = 'http://127.0.0.1/synthetic-location') => ({
  args: () => handles, text: () => text, type: () => 'error', location: () => ({ url, line: 0, column: 0, lineNumber: 0, columnNumber: 0 }),
});
const fakeFailure = () => ({ failure: () => ({ errorText: 'synthetic-cancelled' }), url: () => 'http://127.0.0.1/?token=synthetic-failed' });

test('console metadata SDK Chromium verbose level retains original type text and owned arguments', async () => {
  // Playwright 1.62.1 CR Log.entryAdded forwards protocol LogEntry.level, including verbose, unchanged.
  for (const material of ['type', 'text', 'argument']) {
    const context = new FakeBrowserContext(), capture = registeredFixture(), owner = capture.attach(context);
    const borrowed = fakeHandle(material === 'argument' ? registryFixtures.password : 'ordinary-sdk-argument');
    const event = fakeConsole([borrowed], material === 'text' ? registryFixtures.body : 'ordinary-sdk-text');
    event.type = () => 'verbose';
    context.emit('console', event); await owner.close();
    if (material === 'type') capture.registerSecret('body', 'verbose');
    capture.sealSecrets(); const verdict = capture.evaluate();
    assert.ok(verdict.state === 'LEAK' && verdict.sourceComplete && !verdict.captureSafe && verdict.events === 1
      && ownDisposedOnce(borrowed) && capture.secretSummary().reservedBytes === 0, 'SDK_VERBOSE_ORIGINAL_NOT_CAPTURED');
    const output = JSON.stringify(verdict);
    assert.ok(!output.includes('verbose') && Object.values(registryFixtures).every(value => !output.includes(value)), 'SDK_VERBOSE_RAW_PROJECTION');
  }
  const context = new FakeBrowserContext(), capture = registeredFixture(), owner = capture.attach(context);
  context.emit('console', { ...fakeConsole(), type: () => 'verbose' }); await owner.close(); capture.sealSecrets();
  assert.ok(capture.evaluate().state === 'CLEAN' && capture.evaluate().captureSafe, 'SDK_VERBOSE_NEGATIVE_CONTROL');
});

test('console metadata SDK addition never accepts arbitrary or coerced kinds', async () => {
  let reads = 0;
  const proxy = new Proxy({}, { get() { reads++; throw new Error('synthetic-sdk-private'); } });
  for (const type of ['', 'warn', 'Verbose', 'unknown', 'synthetic-sdk-private', null, proxy]) {
    const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), owner = capture.attach(context);
    context.emit('console', { ...fakeConsole(), type: () => type }); await owner.close();
    const summary = capture.captureSummary();
    assert.ok(summary.code === 'EVENT_CONSOLE_METADATA' && !summary.sourceComplete && summary.pending === 0
      && !JSON.stringify(summary).includes('synthetic-sdk-private'), 'SDK_CONSOLE_KIND_NOT_CLOSED');
  }
  assert.ok(reads === 0, 'SDK_CONSOLE_KIND_COERCED');
});

// Phase diagnostics only: real collector with explicit Node fakes, never a native-cause claim.
for (const phase of ['CONSOLE_ARGS', 'CONSOLE_METADATA', 'CONSOLE_LOCATION', 'HANDLE_ACQUIRE', 'HANDLE_EVALUATE', 'SNAPSHOT_ACCEPT', 'WEBERROR', 'REQUESTFAILED']) {
  test('collection phase ' + phase + ' identifies rejected operation without raw payload', async () => {
    let errorReads = 0;
    const privateFailure = new Proxy({}, { get() { errorReads++; throw new Error('synthetic-phase-private'); } });
    const rejectPrivate = () => { throw privateFailure; };
    const context = new FakeBrowserContext(), capture = registeredFixture(), owner = capture.attach(context);
    const borrowed = fakeHandle('ordinary-phase-original');
    let event = fakeConsole([borrowed]), sink = 'console';
    if (phase === 'CONSOLE_ARGS') event.args = rejectPrivate;
    if (phase === 'CONSOLE_METADATA') event.text = rejectPrivate;
    if (phase === 'CONSOLE_LOCATION') event.location = rejectPrivate;
    if (phase === 'HANDLE_ACQUIRE') borrowed.evaluateHandle = rejectPrivate;
    if (phase === 'HANDLE_EVALUATE' || phase === 'SNAPSHOT_ACCEPT') {
      const acquire = borrowed.evaluateHandle;
      borrowed.evaluateHandle = async function(fn) {
        const owned = await acquire.call(this, fn);
        owned.evaluate = phase === 'HANDLE_EVALUATE' ? rejectPrivate : async () => ({ parts: [], complete: true, code: 'OK', bytes: 0, nodes: 0 });
        return owned;
      };
    }
    if (phase === 'WEBERROR') { sink = 'weberror'; event = { error: rejectPrivate }; }
    if (phase === 'REQUESTFAILED') { sink = 'requestfailed'; event = { failure: rejectPrivate }; }
    context.emit(sink, event); await owner.drain(); const summary = await owner.close();
    assert.ok(summary.code === 'EVENT_' + phase && !summary.sourceComplete && summary.pending === 0
      && summary.events[sink].count === 1 && summary.secrets.reservedBytes === 0, 'COLLECTION_PHASE_NOT_PRESERVED');
    assert.ok(borrowed.disposals === 0 && borrowed.owned.every(owned => owned.disposals === 1)
      && borrowed.owned.length === (['HANDLE_EVALUATE', 'SNAPSHOT_ACCEPT'].includes(phase) ? 1 : 0), 'COLLECTION_PHASE_OWNERSHIP');
    capture.sealSecrets(); const verdict = capture.evaluate();
    assert.ok(verdict.state === 'INCOMPLETE' && !verdict.captureSafe && verdict.code === 'EVENT_' + phase
      && context.closeCalls === 1 && ['console', 'weberror', 'requestfailed', 'close'].every(name => context.listenerCount(name) === 0), 'COLLECTION_PHASE_PREFIX_BLESSED');
    const output = JSON.stringify(summary) + JSON.stringify(verdict);
    assert.ok(errorReads === 0 && !output.includes('synthetic-phase-private') && !output.includes('ordinary-phase-original')
      && Object.values(registryFixtures).every(value => !output.includes(value)), 'COLLECTION_PHASE_RAW_OR_ERROR_ACCESS');
  });
}

test('collection phase primary rejection precedes asynchronous dispose failure and retains pending credits', async () => {
  const gate = deferred(), disposing = deferred(), context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), owner = capture.attach(context);
  const borrowed = fakeHandle('ordinary', { evaluate: async () => { throw new Error('synthetic-phase-private'); },
    dispose: async () => { disposing.resolve(); await gate.promise; throw new Error('synthetic-phase-dispose'); } });
  context.emit('console', fakeConsole([borrowed])); await disposing.promise;
  try {
    const pending = capture.captureSummary();
    assert.ok(pending.code === 'EVENT_HANDLE_EVALUATE' && pending.pending === 1 && pending.secrets.reservedBytes > 0
      && ownDisposedOnce(borrowed), 'COLLECTION_PHASE_PRIMARY_OR_CREDITS_LOST');
  } finally { gate.resolve(); await owner.close(); }
  assert.ok(capture.captureSummary().code === 'EVENT_HANDLE_EVALUATE' && capture.captureSummary().pending === 0
    && capture.secretSummary().reservedBytes === 0, 'COLLECTION_PHASE_DISPOSE_REPLACED_PRIMARY');
});

test('collection phase later failures never replace an earlier phase or snapshot invalidity', async () => {
  for (const snapshotFirst of [false, true]) {
    const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), owner = capture.attach(context);
    if (snapshotFirst) context.emit('console', fakeConsole([fakeHandle(Promise.resolve('ordinary'))]));
    else context.emit('console', { ...fakeConsole(), args() { throw new Error('synthetic-phase-first'); } });
    await owner.drain();
    const first = snapshotFirst ? 'SNAPSHOT_INCOMPLETE' : 'EVENT_CONSOLE_ARGS';
    context.emit('weberror', { error() { throw new Error('synthetic-phase-second'); } });
    await owner.close();
    assert.ok(capture.captureSummary().code === first && !capture.captureSummary().sourceComplete
      && capture.captureSummary().pending === 0, 'COLLECTION_PHASE_FIRST_FAILURE_REPLACED');
  }
});

test('collection phase malformed location descriptors and negative coordinates stay invalid without reading getters', async () => {
  let reads = 0;
  const getter = Object.defineProperty({ line: 0, column: 0 }, 'url', { get() { reads++; return 'synthetic-phase-private'; } });
  for (const location of [getter, { url: '', line: -1, column: 0 }, { url: '', line: 0, column: -1 }, { url: '', lineNumber: 0, columnNumber: 0 }]) {
    const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), owner = capture.attach(context);
    context.emit('console', { ...fakeConsole(), location: () => location }); await owner.close();
    assert.ok(capture.captureSummary().code === 'EVENT_CONSOLE_LOCATION' && !capture.captureSummary().sourceComplete, 'COLLECTION_PHASE_BAD_LOCATION_ACCEPTED');
  }
  assert.ok(reads === 0, 'COLLECTION_PHASE_LOCATION_GETTER_READ');
});

test('attachment binds all context callbacks before actions and mints only a live reference capability', async () => {
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture();
  const attachment = capture.attach(context);
  assert.ok(attachment && Object.isFrozen(attachment) && ['console', 'weberror', 'requestfailed', 'close'].every(name => context.listenerCount(name) === 1), 'ATTACH_BEFORE_ACTIONS');
  assert.ok(context.listenerCount('pageerror') === 0, 'ATTACH_DUPLICATE_ERROR_SOURCE');
  assert.ok(typeof JSON.parse(JSON.stringify(attachment)).close === 'undefined' && JSON.stringify(capture) === '{}', 'ATTACH_JSON_CAPABILITY');
  assert.ok(new PrivacyBrowserCapture().attach(context) === null, 'ATTACH_CONTEXT_ALREADY_CLAIMED');
  await attachment.close();
  assert.ok(capture.attach(new FakeBrowserContext()) === null && capture.captureSummary().code === 'ATTACH_DUPLICATE', 'ATTACH_OWNER_REUSED');
  for (const candidate of [null, {}, { pages: [], close: true }, Object.assign(new FakeBrowserContext(), { activePages: [{}] })]) {
    const rejected = new PrivacyBrowserCapture();
    assert.ok(rejected.attach(candidate) === null && rejected.captureSummary().code === 'ATTACH', 'ATTACH_NOT_FRESH_OR_LIVE');
  }
  for (const deadline of [0, -1, 15001, '1', NaN]) assert.ok(new PrivacyBrowserCapture().attach(new FakeBrowserContext(), deadline) === null, 'ATTACH_DEADLINE_BYPASS');
  const broken = new FakeBrowserContext(), foreign = () => {}; broken.on('console', foreign);
  broken.on = function(name, callback) { EventEmitter.prototype.on.call(this, name, callback); if (name === 'weberror') throw new Error('synthetic-on-private'); return this; };
  const partial = new PrivacyBrowserCapture();
  assert.ok(partial.attach(broken) === null && partial.captureSummary().code === 'ATTACH' && broken.listenerCount('console') === 1
    && broken.listeners('console')[0] === foreign && broken.listenerCount('weberror') === 0, 'ATTACH_PARTIAL_ROLLBACK');
});

test('structured snapshot budget shares nodes and charges text metadata without changing numeric calls', () => {
  const exact = snapshotDiagnosticValue('ñ', { bytes: 26, nodes: 1 });
  assert.ok(exact.complete && exact.bytes === 26 && exact.nodes === 1 && snapshotDiagnosticValue('ñ', 4).bytes === 2, 'CAPTURE_STRUCTURED_BUDGET');
  assert.ok(!snapshotDiagnosticValue('ñ', { bytes: 25, nodes: 1 }).complete && snapshotDiagnosticValue({ n: 1 }, { bytes: 65536, nodes: 1 }).code === 'NODE_LIMIT', 'CAPTURE_STRUCTURED_EXCESS');
  let read = false;
  const getter = Object.defineProperty({ nodes: 1 }, 'bytes', { get() { read = true; return 28; } });
  for (const budget of [getter, { bytes: 28, nodes: 1025 }, { bytes: 28, nodes: -1 }, { bytes: 28, nodes: 1, extra: true }]) {
    assert.ok(snapshotDiagnosticValue('synthetic', budget).code === 'INVALID_LIMIT', 'CAPTURE_STRUCTURED_OPEN_LIMIT');
  }
  assert.ok(!read, 'CAPTURE_STRUCTURED_LIMIT_GETTER');
});

test('three sinks retain original field metadata and allow retrospective secret registration after source close', async () => {
  let foreign = 0;
  const context = new FakeBrowserContext(async own => { own.emit('requestfailed', fakeFailure()); });
  const foreignListener = () => { foreign++; }; context.on('console', foreignListener);
  const capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const error = new Error('synthetic-error', { cause: new Error('synthetic-cause') });
  Object.defineProperty(error, 'privateDetail', { value: 'synthetic-hidden' });
  const handle = fakeHandle(error);
  context.emit('console', fakeConsole([handle]));
  context.emit('weberror', { error: () => error, location: () => ({ url: 'http://127.0.0.1/synthetic-error', line: 1, column: 2 }) });
  context.emit('requestfailed', fakeFailure());
  await attachment.drain(); const before = capture.captureSummary();
  assert.ok(before.events.console.bytes > 256 && before.events.weberror.bytes > 256 && before.events.requestfailed.bytes > 256, 'CAPTURE_EMPTY_ORIGINAL_FIELDS');
  assert.ok(handle.evaluations === 0 && handle.owned[0].evaluations === 1 && ownDisposedOnce(handle) && before.pending === 0, 'CAPTURE_HANDLE_NOT_OBSERVED');
  const closed = await attachment.close();
  assert.ok(closed.sourceComplete && closed.state === 'FROZEN' && closed.events.requestfailed.count === 2 && context.closeCalls === 1, 'CAPTURE_SOURCE_CLOSE_EVENTS');
  assert.ok(context.listeners('console').length === 1 && context.listeners('console')[0] === foreignListener && foreign === 1, 'CAPTURE_FOREIGN_LISTENER_REMOVED');
  for (const [kind, value] of Object.entries(registryFixtures)) capture.registerSecret(kind, value);
  assert.ok(capture.sealSecrets().complete && capture.captureSummary().secrets.complete, 'CAPTURE_RETROSPECTIVE_REGISTRY');
  const projection = capture.captureSummary();
  assert.ok(!('captureSafe' in projection) && !('passed' in projection) && !('resourcesClosed' in projection) && JSON.stringify(capture) === '{}', 'CAPTURE_GLOBAL_OR_RAW_CLAIM');
});

test('owned dispose failure still attempts every acquired reference independently and drains asynchronous disposal', async () => {
  const gate = deferred(), started = deferred(), context = new FakeBrowserContext();
  const capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const first = fakeHandle('synthetic', { dispose: async () => { throw new Error('synthetic-private-dispose'); } });
  const second = fakeHandle('synthetic');
  const third = fakeHandle('synthetic', { dispose: async () => { started.resolve(); await gate.promise; } });
  const foreign = fakeHandle('synthetic-foreign');
  context.emit('console', fakeConsole([first, second, third]));
  let drained = false; const draining = attachment.drain().then(() => { drained = true; });
  await started.promise;
  assert.ok(!drained && [first, second, third].every(ownDisposedOnce) && foreign.disposals === 0 && foreign.acquisitions === 0, 'CAPTURE_DISPOSE_INDEPENDENCE');
  gate.resolve(); await draining;
  assert.ok(second.owned[0].evaluations === 1 && capture.captureSummary().code !== 'OK' && capture.captureSummary().pending === 0, 'CAPTURE_FAILURE_NOT_STICKY');
  assert.ok(!(await attachment.close()).sourceComplete && context.closeCalls === 1, 'CAPTURE_FAILURE_SKIPPED_CLOSE');
});

test('the same borrowed console argument remains usable by a foreign asynchronous listener after own disposal', async () => {
  const context = new FakeBrowserContext(), gate = deferred(), handle = fakeHandle('synthetic-shared');
  let saved, consumption;
  const foreign = message => { saved = message.args()[0]; consumption = gate.promise.then(() => saved.evaluate(value => value === 'synthetic-shared')); };
  context.on('console', foreign);
  const capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  context.emit('console', fakeConsole([handle])); await attachment.drain();
  assert.ok(saved === handle && ownDisposedOnce(handle) && !handle.disposed && handle.owned[0] !== handle, 'CAPTURE_BORROWED_HANDLE_DISPOSED');
  gate.resolve(); assert.ok(await consumption, 'CAPTURE_FOREIGN_ASYNC_ARGUMENT_INVALIDATED');
  assert.ok(handle.evaluations === 1 && handle.disposals === 0 && handle.acquisitions === 1, 'CAPTURE_FOREIGN_ARGUMENT_OWNERSHIP');
  await attachment.close();
  assert.ok(context.listeners('console').includes(foreign), 'CAPTURE_FOREIGN_LISTENER_LOST');
});

test('acquisition, evaluation and alias failures dispose only references already independently acquired', async () => {
  for (const mode of ['acquire', 'evaluate', 'borrowed-alias', 'owned-alias']) {
    const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
    const first = fakeHandle('synthetic-first');
    const second = fakeHandle('synthetic-second', { [mode]: async () => { throw new Error('synthetic-private-failure'); } });
    if (mode.endsWith('alias')) second.evaluateHandle = async function() { this.acquisitions++; return mode === 'borrowed-alias' ? this : first.owned[0]; };
    const third = fakeHandle('synthetic-unreached');
    context.emit('console', fakeConsole([first, second, third])); await attachment.drain();
    assert.ok(ownDisposedOnce(first) && first.acquisitions === 1 && second.acquisitions === 1 && third.acquisitions === 0, 'CAPTURE_ACQUIRED_PREFIX_CLEANUP');
    assert.ok(second.disposals === 0 && third.disposals === 0 && second.owned.length === (mode === 'evaluate' ? 1 : 0)
      && second.owned.every(owned => owned.disposals === 1) && third.owned.length === 0, 'CAPTURE_FAILURE_TOUCHES_BORROWED');
    assert.ok(capture.captureSummary().code !== 'OK' && capture.captureSummary().pending === 0 && !(await attachment.close()).sourceComplete, 'CAPTURE_FAILURE_NOT_INVALID');
  }
});

test('fake evaluateHandle assimilates callback promises while a null-prototype envelope preserves original type and costs', async () => {
  const original = Promise.resolve({ marker: 'synthetic-fulfilled' }), borrowed = fakeHandle(original);
  let identity, wrapped;
  try {
    identity = await borrowed.evaluateHandle(value => value);
    assert.ok(await identity.evaluate(value => value.marker === 'synthetic-fulfilled'), 'FAKE_API_DID_NOT_AWAIT_RESULT');
    wrapped = await borrowed.evaluateHandle(value => { const box = Object.create(null); box.value = value; return box; });
    const budget = { bytes: 65536, nodes: 1024 }, base = snapshotDiagnosticValue(original, budget);
    const result = await wrapped.evaluate(snapshotDiagnosticValue, budget);
    assert.ok(!result.complete && result.code === 'UNSUPPORTED' && result.nodes === base.nodes + 1 && result.bytes === base.bytes + 34, 'CAPTURE_ENVELOPE_NOT_CHARGED');
  } finally { if (wrapped) await wrapped.dispose(); if (identity) await identity.dispose(); }
  assert.ok(borrowed.disposals === 0 && borrowed.owned.every(handle => handle.disposals === 1), 'FAKE_API_OWNERSHIP');
});

test('pending and differently fulfilled original promises stay unsupported without awaiting or substituting the original', async () => {
  for (const pending of [true, false]) {
    const original = deferred(), value = pending ? original.promise : Promise.resolve({ marker: 'synthetic-different-result' });
    let safeEnvelope = false;
    const borrowed = fakeHandle(value, { returned: box => { safeEnvelope = Object.getPrototypeOf(box) === null
      && !('then' in box) && Object.getOwnPropertyDescriptor(box, 'value')?.value === value; } });
    const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context, 100);
    try {
      context.emit('console', fakeConsole([borrowed])); await attachment.drain();
      const snapshot = borrowed.owned[0]?.snapshots[0];
      assert.ok(safeEnvelope && snapshot?.code === 'UNSUPPORTED' && !snapshot.complete && ownDisposedOnce(borrowed), 'CAPTURE_PROMISE_ORIGINAL_SUBSTITUTED');
      assert.ok(capture.captureSummary().code === 'SNAPSHOT_INCOMPLETE' && capture.captureSummary().pending === 0, 'CAPTURE_PROMISE_ACQUISITION_WAITED');
    } finally { original.resolve({ marker: 'synthetic-cleanup-only' }); await attachment.close(); }
  }
});

test('thenable callbacks are never invoked and then getters are observed only inside the snapshot', async () => {
  let capturing = false, calls = 0, reads = 0, earlyReads = 0, releaseAssimilated;
  const original = Object.create(null);
  Object.defineProperty(original, 'then', { get() { reads++; if (!capturing) earlyReads++;
    return resolve => { calls++; releaseAssimilated = resolve; }; } });
  let safeEnvelope = false;
  const borrowed = fakeHandle(original, { returned: box => { safeEnvelope = Object.getPrototypeOf(box) === null && !('then' in box); },
    evaluate: async () => { capturing = true; } });
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context, 100);
  try {
    context.emit('console', fakeConsole([borrowed])); await attachment.drain();
    const snapshot = borrowed.owned[0]?.snapshots[0];
    assert.ok(safeEnvelope && calls === 0 && earlyReads === 0 && reads === 1 && snapshot?.code === 'UNSUPPORTED'
      && !snapshot.complete && ownDisposedOnce(borrowed), 'CAPTURE_THENABLE_ASSIMILATED');
    assert.ok(capture.captureSummary().code === 'SNAPSHOT_INCOMPLETE', 'CAPTURE_THENABLE_NOT_INVALID');
  } finally { releaseAssimilated?.({ marker: 'synthetic-cleanup-only' }); await attachment.close(); }
});

test('drain follows tasks added during an earlier disposal instead of taking one pending snapshot', async () => {
  const firstGate = deferred(), secondGate = deferred(), secondStarted = deferred();
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const second = fakeHandle('second-synthetic', { evaluate: async () => { secondStarted.resolve(); await secondGate.promise; } });
  const first = fakeHandle('first-synthetic', { evaluate: () => firstGate.promise, dispose: async () => { context.emit('console', fakeConsole([second])); } });
  context.emit('console', fakeConsole([first]));
  let drained = false; const draining = attachment.drain().then(() => { drained = true; });
  firstGate.resolve(); await secondStarted.promise;
  assert.ok(!drained && capture.captureSummary().pending > 0, 'CAPTURE_DRAIN_IGNORES_ADDED_TASK');
  secondGate.resolve(); await draining;
  assert.ok(ownDisposedOnce(first) && ownDisposedOnce(second) && capture.captureSummary().pending === 0, 'CAPTURE_LIVE_DRAIN_INCOMPLETE');
  await attachment.close();
});

test('close is the same promise once and keeps listeners until closing callbacks and disposals finish', async () => {
  const gate = deferred(), disposalStarted = deferred();
  const handle = fakeHandle('closing-synthetic', { dispose: async () => { disposalStarted.resolve(); await gate.promise; } });
  const context = new FakeBrowserContext(async own => { own.emit('console', fakeConsole([handle])); });
  const capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const first = attachment.close(), second = attachment.close();
  await disposalStarted.promise;
  assert.ok(first === second && context.closeCalls === 1 && context.listenerCount('console') === 1 && capture.captureSummary().state === 'CLOSING', 'CAPTURE_CLOSE_PREMATURE');
  gate.resolve(); const result = await first;
  assert.ok(result.sourceComplete && ownDisposedOnce(handle) && context.listenerCount('console') === 0 && context.listenerCount('close') === 0, 'CAPTURE_CLOSE_NOT_FROZEN');
});

test('event arguments share decreasing byte and node budgets and oversized events never become complete', async () => {
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const handles = Array.from({ length: 3 }, () => fakeHandle('a'.repeat(15000)));
  context.emit('console', fakeConsole(handles)); await attachment.drain();
  assert.ok(handles.every(ownDisposedOnce) && handles[1].owned[0].budgets[0].bytes < handles[0].owned[0].budgets[0].bytes
    && handles[2].owned[0].budgets[0].bytes < handles[1].owned[0].budgets[0].bytes, 'CAPTURE_RENEWED_ARG_BYTES');
  assert.ok(capture.captureSummary().code === 'SNAPSHOT_INCOMPLETE' && capture.captureSummary().events.console.bytes <= 65536, 'CAPTURE_EVENT_BYTE_EXCESS');
  assert.ok(!(await attachment.close()).sourceComplete, 'CAPTURE_TRUNCATED_PREFIX_COMPLETE');
  const next = new FakeBrowserContext(), nodeCapture = new PrivacyBrowserCapture(), nodeAttachment = nodeCapture.attach(next);
  const wide = Object.fromEntries(Array.from({ length: 120 }, (_, index) => ['p' + index, 1]));
  const many = Array.from({ length: 9 }, () => fakeHandle(wide));
  next.emit('console', fakeConsole(many)); await nodeAttachment.drain();
  assert.ok(many.every(ownDisposedOnce) && many[8].owned[0].budgets[0].nodes < 121 && nodeCapture.captureSummary().code === 'SNAPSHOT_INCOMPLETE', 'CAPTURE_RENEWED_ARG_NODES');
  await nodeAttachment.close();
  const extra = new FakeBrowserContext(), extraCapture = new PrivacyBrowserCapture(), extraAttachment = extraCapture.attach(extra);
  const excessive = Array.from({ length: 17 }, () => fakeHandle('synthetic'));
  extra.emit('console', fakeConsole(excessive)); await extraAttachment.drain();
  assert.ok(excessive.every(handle => handle.acquisitions === 0 && handle.evaluations === 0 && handle.disposals === 0 && handle.owned.length === 0)
    && extraCapture.captureSummary().code !== 'OK', 'CAPTURE_ARG_LIMIT_OR_CLEANUP');
  await extraAttachment.close();
  const hugeContext = new FakeBrowserContext(), hugeCapture = new PrivacyBrowserCapture(), hugeAttachment = hugeCapture.attach(hugeContext);
  let indexed = false, iterated = false; const borrowed = fakeHandle('synthetic-large-list'), huge = new Array(1000000);
  Object.defineProperty(huge, '0', { get() { indexed = true; return borrowed; } });
  huge[Symbol.iterator] = function() { iterated = true; throw new Error('SYNTHETIC_UNBOUNDED_ITERATOR'); };
  hugeContext.emit('console', fakeConsole(huge)); await hugeAttachment.drain();
  assert.ok(!indexed && !iterated && borrowed.acquisitions === 0 && borrowed.disposals === 0 && borrowed.owned.length === 0
    && hugeCapture.captureSummary().code !== 'OK' && hugeCapture.captureSummary().pending === 0, 'CAPTURE_UNBOUNDED_REJECTED_INPUT_WORK');
  await hugeAttachment.close();
});

test('one shared ledger reserves pending work before acquisition and does not create per-event secret budgets', async () => {
  const gate = deferred(), context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const handles = Array.from({ length: 6 }, () => fakeHandle('synthetic', { evaluate: () => gate.promise }));
  for (const handle of handles) context.emit('console', fakeConsole([handle]));
  let acquired = false; const rejected = fakeConsole(); rejected.args = () => { acquired = true; return []; };
  context.emit('console', rejected);
  const pending = capture.captureSummary();
  assert.ok(!acquired && pending.pending <= 16 && pending.code === 'BUDGET' && pending.secrets.reservedBytes > 0, 'CAPTURE_PENDING_NOT_PRE_RESERVED');
  assert.ok(capture.registerSecret('body', 'a'.repeat(65536)).code === 'BUDGET', 'CAPTURE_MINTED_ANOTHER_LEDGER');
  gate.resolve(); await attachment.drain();
  assert.ok(handles.every(ownDisposedOnce) && capture.secretSummary().reservedBytes === 0 && capture.captureSummary().code === 'BUDGET', 'CAPTURE_PENDING_CREDITS_OR_STICKY');
  await attachment.close();
});

test('per-sink count and retained bytes are cumulative across drains and bounded independently', async () => {
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  for (let index = 0; index < 257; index++) { context.emit('requestfailed', fakeFailure()); await attachment.drain(); }
  assert.ok(capture.captureSummary().code === 'EVENT_LIMIT' && capture.captureSummary().events.requestfailed.count === 256, 'CAPTURE_EVENT_COUNT_RESET');
  await attachment.close();
  const second = new FakeBrowserContext(), large = new PrivacyBrowserCapture(), owner = large.attach(second);
  for (let index = 0; index < 32 && large.captureSummary().code === 'OK'; index++) { second.emit('console', fakeConsole([], 'a'.repeat(30000))); await owner.drain(); }
  assert.ok(large.captureSummary().code === 'SINK_LIMIT' && large.captureSummary().events.console.bytes <= 1048576, 'CAPTURE_SINK_BYTES_RESET');
  await owner.close();
});

test('unexpected close, missing close event, close rejection and off failures remain invalid while cleanup is attempted', async () => {
  const unexpected = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(unexpected);
  unexpected.emit('close'); await attachment.close();
  assert.ok(capture.captureSummary().code === 'UNEXPECTED_CLOSE' && !capture.captureSummary().sourceComplete, 'CAPTURE_UNEXPECTED_CLOSE_ACCEPTED');
  const missing = new FakeBrowserContext(); missing.close = async () => { missing.closeCalls++; };
  const missingCapture = new PrivacyBrowserCapture(), missingOwner = missingCapture.attach(missing); await missingOwner.close();
  assert.ok(missingCapture.captureSummary().code === 'MISSING_CLOSE' && !missingCapture.captureSummary().sourceComplete, 'CAPTURE_CLOSE_EVENT_NOT_REQUIRED');
  const failing = new FakeBrowserContext(async () => { throw new Error('synthetic-close-private'); });
  const failedCapture = new PrivacyBrowserCapture(), failedOwner = failedCapture.attach(failing); await failedOwner.close();
  assert.ok(failedCapture.captureSummary().code === 'CLOSE' && failing.listenerCount('requestfailed') === 0, 'CAPTURE_CLOSE_REJECTION_OR_OFF_SKIPPED');
  const off = new FakeBrowserContext(); let attempts = 0;
  off.off = function(name, callback) { attempts++; if (name === 'console') throw new Error('synthetic-off-private'); return EventEmitter.prototype.off.call(this, name, callback); };
  const offCapture = new PrivacyBrowserCapture(), offOwner = offCapture.attach(off); await offOwner.close();
  assert.ok(attempts === 4 && offCapture.captureSummary().code === 'OFF' && !offCapture.captureSummary().sourceComplete, 'CAPTURE_OFF_CLEANUP_NOT_INDEPENDENT');
});

test('shortened observation deadline never frees unfinished credits or confuses later cleanup with success', async () => {
  const gate = deferred(), context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context, 1);
  const handle = fakeHandle('synthetic-pending', { evaluate: () => gate.promise });
  context.emit('console', fakeConsole([handle]));
  const result = await attachment.close();
  assert.ok(result.code === 'TIMEOUT' && !result.sourceComplete && result.pending === 1 && result.secrets.reservedBytes > 0 && context.listenerCount('console') === 1, 'CAPTURE_TIMEOUT_FAKE_CLOSURE');
  gate.resolve(); await new Promise(resolve => setImmediate(resolve));
  const later = capture.captureSummary();
  assert.ok(later.code === 'TIMEOUT' && !later.sourceComplete && later.pending === 0 && later.secrets.reservedBytes === 0 && ownDisposedOnce(handle) && context.closeCalls === 1, 'CAPTURE_TIMEOUT_RETAGGED_OR_LEAKED');
});

test('late owned callback and unexpected event shapes never produce a conforming source', async () => {
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const late = context.listeners('requestfailed')[0]; await attachment.close(); late(fakeFailure());
  assert.ok(capture.captureSummary().code === 'LATE_EVENT' && !capture.captureSummary().sourceComplete, 'CAPTURE_LATE_EVENT_IGNORED');
  const cases = [ ['console', { ...fakeConsole(), text: () => ({}) }], ['weberror', { error: () => ({}), location: () => ({ url: '', line: 0, column: 0 }) }],
    ['weberror', { error: () => { throw new Error('synthetic-event-private'); } }], ['requestfailed', { failure: () => null, url: () => 'synthetic' }],
    ['requestfailed', { failure: () => ({ errorText: '\ud800' }), url: () => 'synthetic' }] ];
  for (const [name, event] of cases) {
    const own = new FakeBrowserContext(), observed = new PrivacyBrowserCapture(), live = observed.attach(own);
    own.emit(name, event); await live.drain(); const summary = await live.close();
    assert.ok(summary.code !== 'OK' && !summary.sourceComplete && summary.pending === 0, 'CAPTURE_EVENT_INVALIDITY_LOST');
  }
});

// C3 tests remain synthetic Node observations, NOT browser listener/transport or global acceptance.
function emitPrivacySink(context, sink, value) {
  if (sink === 'console') context.emit(sink, fakeConsole([], value));
  else if (sink === 'weberror') context.emit(sink, { error: () => new Error(value), location: () => ({ url: 'http://127.0.0.1/diagnostic', line: 0, column: 0 }) });
  else context.emit(sink, { failure: () => ({ errorText: value }), url: () => 'http://127.0.0.1/diagnostic' });
}

test('each observed sink has positive and nonempty negative original controls without granting native coverage', async () => {
  for (const sink of ['console', 'weberror', 'requestfailed']) for (const leak of [false, true]) {
    const context = new FakeBrowserContext(), capture = registeredFixture(), attachment = capture.attach(context);
    emitPrivacySink(context, sink, leak ? registryFixtures.body : 'ordinary-diagnostic');
    await attachment.close(); capture.sealSecrets(); const result = capture.evaluate();
    assert.ok(result.state === (leak ? 'LEAK' : 'CLEAN') && result.captureSafe === !leak && result.sourceComplete && result.events === 1, 'PRIVACY_SINK_CONTROL');
    assert.ok(result.sinks[sink].state === result.state && Object.entries(result.sinks).every(([name, row]) => name === sink || row.state === 'EMPTY'), 'PRIVACY_EMPTY_SINK_IS_NOT_PASSED');
  }
});

test('secondary console locations, non-enumerables, Error causes and failed-request URLs are checked as originals', async () => {
  const privateError = value => Object.defineProperty(new Error('ordinary-error'), 'privateDetail', { value });
  const causeError = value => new Error('ordinary-error', { cause: new Error(value) });
  const location = value => ({ url: 'http://127.0.0.1/?token=' + value, line: 0, column: 0 });
  const cases = [ ['console', () => fakeConsole([], 'ordinary-diagnostic', location(registryFixtures.verification).url)],
    ['console', () => fakeConsole([fakeHandle(privateError(registryFixtures.body))])],
    ['console', () => fakeConsole([fakeHandle(causeError(registryFixtures.password))])],
    ['weberror', () => ({ error: () => new Error('ordinary-error'), location: () => location(registryFixtures.verification) })],
    ['weberror', () => ({ error: () => privateError(registryFixtures.email), location: () => location('ordinary-token') })],
    ['weberror', () => ({ error: () => causeError(registryFixtures.refresh), location: () => location('ordinary-token') })],
    ['requestfailed', () => ({ failure: () => ({ errorText: 'ordinary-failure' }), url: () => location(registryFixtures.access).url })] ];
  for (const [sink, event] of cases) {
    const context = new FakeBrowserContext(), capture = registeredFixture(), attachment = capture.attach(context);
    context.emit(sink, event()); await attachment.close(); capture.sealSecrets(); const result = capture.evaluate();
    assert.ok(result.state === 'LEAK' && !result.captureSafe && result.sinks[sink].state === 'LEAK', 'PRIVACY_SECONDARY_ORIGINAL_MISSED');
  }
});

test('all six known classes and finite codifications are detected across registration before and after retained events', async () => {
  const extra = '\u083e?\n"x', entries = [...Object.entries(registryFixtures), ['body', extra]];
  assert.ok(knownSecretVariants(extra).length === 8, 'PRIVACY_VARIANT_CONTROL_INCOMPLETE');
  for (const [, value] of entries) for (const variant of knownSecretVariants(value)) for (const late of [false, true]) {
    const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
    if (!late) for (const [kind, secret] of entries) capture.registerSecret(kind, secret);
    context.emit('console', fakeConsole([], 'ordinary-prefix')); context.emit('console', fakeConsole([], variant));
    context.emit('console', fakeConsole([], 'ordinary-suffix')); await attachment.close();
    if (late) for (const [kind, secret] of entries) capture.registerSecret(kind, secret);
    capture.sealSecrets(); const result = capture.evaluate();
    assert.ok(result.state === 'LEAK' && !result.captureSafe && result.events === 3 && result.secrets.complete
      && result.secrets.values === 7 && result.secrets.counts.body === 2, 'PRIVACY_RETROSPECTIVE_VARIANT_MISSED');
  }
});

test('premature, pending, unsealed and missing-class evaluation never blesses a later completed prefix', async () => {
  const premature = registeredFixture(); premature.sealSecrets();
  assert.ok(premature.evaluate().state === 'INCOMPLETE', 'PRIVACY_PREMATURE_CLEAN');
  const laterContext = new FakeBrowserContext(), later = premature.attach(laterContext);
  emitPrivacySink(laterContext, 'console', 'ordinary-diagnostic'); await later.close();
  assert.ok(premature.evaluate().code === 'EVALUATE_PREMATURE' && !premature.evaluate().captureSafe, 'PRIVACY_PREMATURE_NOT_STICKY');
  for (const missing of [false, true]) {
    const context = new FakeBrowserContext(), capture = missing ? new PrivacyBrowserCapture() : registeredFixture(), attachment = capture.attach(context);
    if (missing) capture.registerSecret('email', registryFixtures.email);
    emitPrivacySink(context, 'console', 'ordinary-diagnostic'); await attachment.close();
    if (missing) capture.sealSecrets(); const result = capture.evaluate();
    assert.ok(result.state === 'INCOMPLETE' && !result.captureSafe && Object.values(result.sinks).every(row => row.state === 'INCOMPLETE'), 'PRIVACY_MISSING_OR_UNSEALED_CLEAN');
    capture.sealSecrets(); assert.ok(capture.evaluate().state === 'INCOMPLETE', 'PRIVACY_LATE_SEAL_REPAIRS_FAILED_EVALUATION');
  }
  const gate = deferred(), context = new FakeBrowserContext(), capture = registeredFixture(), attachment = capture.attach(context);
  capture.sealSecrets(); context.emit('console', fakeConsole([fakeHandle('ordinary', { evaluate: () => gate.promise })]));
  try { assert.ok(capture.evaluate().state === 'INCOMPLETE' && capture.captureSummary().pending > 0, 'PRIVACY_PENDING_CLEAN'); }
  finally { gate.resolve(); await attachment.close(); }
  assert.ok(!capture.evaluate().captureSafe, 'PRIVACY_PENDING_PREFIX_RETAGGED');
});

test('empty capture differs from empty individual sinks and current reevaluation revokes historical CLEAN after invalidation', async () => {
  const empty = registeredFixture(), emptyContext = new FakeBrowserContext();
  await empty.attach(emptyContext).close(); empty.sealSecrets(); const absent = empty.evaluate();
  assert.ok(absent.state === 'EMPTY' && !absent.captureSafe && absent.events === 0 && Object.values(absent.sinks).every(row => row.state === 'EMPTY'), 'PRIVACY_EMPTY_VACUOUS_CLEAN');
  for (const late of ['event', 'registration']) {
    const context = new FakeBrowserContext(), capture = registeredFixture(), attachment = capture.attach(context);
    const callback = context.listeners('requestfailed')[0]; emitPrivacySink(context, 'console', 'ordinary-diagnostic');
    await attachment.close(); capture.sealSecrets(); const before = capture.secretSummary().retainedBytes, clean = capture.evaluate();
    const charged = capture.secretSummary().retainedBytes, repeated = capture.evaluate();
    assert.ok(clean.state === 'CLEAN' && repeated.state === 'CLEAN' && repeated !== clean && charged === before + 1024
      && capture.secretSummary().retainedBytes === charged, 'PRIVACY_METADATA_OR_CACHED_VERDICT');
    assert.ok(Object.isFrozen(clean) && Object.isFrozen(clean.sinks) && Object.values(clean.sinks).every(Object.isFrozen)
      && Object.isFrozen(clean.secrets.counts), 'PRIVACY_MUTABLE_PROJECTION');
    assert.ok(Object.keys(clean).sort().join() === 'bytes,captureSafe,code,events,schema,secrets,sinks,sourceComplete,state'
      && !('resourcesClosed' in clean) && !('passed' in clean) && JSON.stringify(capture) === '{}', 'PRIVACY_OPEN_OR_GLOBAL_PROJECTION');
    const text = JSON.stringify(clean);
    assert.ok(Object.values(registryFixtures).every(value => knownSecretVariants(value).every(variant => !text.includes(variant))), 'PRIVACY_PROJECTION_EXPOSES_MATERIAL');
    if (late === 'event') callback(fakeFailure()); else capture.registerSecret('body', 'post-seal-known-value');
    const current = capture.evaluate();
    assert.ok(current.state === 'INCOMPLETE' && !current.captureSafe && current !== clean && clean.state === 'CLEAN', 'PRIVACY_STALE_CLEAN_REUSED');
  }
});

test('failed original capture, oversize and timed-out work remain incomplete after prefix retention or later settlement', async () => {
  const invalid = [fakeConsole([], 'a'.repeat(32768)), { ...fakeConsole(), text: () => { throw new Error('synthetic-original-private'); } }];
  for (const event of invalid) {
    const context = new FakeBrowserContext(), capture = registeredFixture(), attachment = capture.attach(context);
    emitPrivacySink(context, 'requestfailed', 'ordinary-prefix'); context.emit('console', event);
    await attachment.close(); capture.sealSecrets(); const result = capture.evaluate();
    assert.ok(result.state === 'INCOMPLETE' && !result.captureSafe && result.sinks.requestfailed.state === 'INCOMPLETE', 'PRIVACY_FAILED_PREFIX_CLEAN');
  }
  const gate = deferred(), context = new FakeBrowserContext(), capture = registeredFixture(), attachment = capture.attach(context, 1);
  capture.sealSecrets(); context.emit('console', fakeConsole([fakeHandle('ordinary', { evaluate: () => gate.promise })]));
  await attachment.close(); assert.ok(capture.evaluate().state === 'INCOMPLETE', 'PRIVACY_TIMEOUT_CLEAN');
  gate.resolve(); await new Promise(resolve => setImmediate(resolve));
  assert.ok(capture.evaluate().state === 'INCOMPLETE' && capture.evaluate().code === 'TIMEOUT' && !capture.evaluate().captureSafe, 'PRIVACY_TIMEOUT_SETTLEMENT_RETAGGED');
});

// C4 options and enumeration closures are Node fakes only. No filesystem/native ownership is tested here.
const artifactOptions = () => ({ launch: { executablePath: 'own-chromium', headless: true, artifactsDir: 'own-artifacts',
  host: '127.0.0.1', port: 0, args: [], env: { PATH: 'own-tools', TEMP: 'own-temp' } },
  context: { baseURL: 'http://127.0.0.1:12345', acceptDownloads: false, serviceWorkers: 'block' } });
function rejectsArtifactOptions(launch, context) {
  let failure; try { assertPrivacyArtifactOptions(launch, context); } catch (error) { failure = error; }
  assert.ok(failure instanceof Error && failure.message === 'PRIVACY_BROWSER_ARTIFACT_OPTIONS' && failure.cause === undefined, 'ARTIFACT_OPTIONS_NOT_CLOSED');
}
const artifactFrame = (overrides = {}) => ({ schema: 1, scopes: [0, 3], unexpectedFiles: 0, links: 0, identityChanges: 0, complete: true, ...overrides });
async function artifactCapture(deadlineMs = 15000) {
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context, deadlineMs);
  await attachment.close(); return { context, capture, attachment };
}

test('programmatic artifact options use a minimal non-recording whitelist and reject even falsy recording keys before effects', () => {
  const valid = artifactOptions(); let effects = 0;
  assert.ok(assertPrivacyArtifactOptions(valid.launch, valid.context) === true && !Object.isFrozen(valid.launch), 'ARTIFACT_OPTIONS_VALID');
  const ambient = { ...valid.launch }; delete ambient.env; rejectsArtifactOptions(ambient, valid.context);
  const forbidden = ['recordVideo', 'recordHar', 'tracing', 'trace', 'screenshot', 'screenshots', 'video', 'outputDir', 'outputPath', 'tracesDir', 'downloadsPath', 'logger'];
  for (const key of forbidden) for (const value of [undefined, null, false, 0, '', 'off']) {
    rejectsArtifactOptions({ ...valid.launch, [key]: value }, valid.context);
    rejectsArtifactOptions(valid.launch, { ...valid.context, [key]: value });
  }
  try { assertPrivacyArtifactOptions({ ...valid.launch, args: ['--log-net-log=synthetic-private'] }, valid.context); effects++; } catch { /* fixed failure, no raw diagnostic */ }
  assert.ok(effects === 0, 'ARTIFACT_OPTIONS_EFFECT_BEFORE_GUARD');
  for (const launch of [{ ...valid.launch, ignoreDefaultArgs: false }, { ...valid.launch, headless: false },
    { ...valid.launch, env: { DEBUG: 'synthetic' } }, { ...valid.launch, env: { NODE_OPTIONS: 'synthetic' } },
    { ...valid.launch, env: { CHROME_LOG_FILE: 'synthetic-private' } }, { ...valid.launch, executablePath: 'a'.repeat(32769) },
    { ...valid.launch, artifactsDir: '\ud800' }, { ...valid.launch, artifactsDir: '' }, Object.assign(Object.create({ inherited: true }), valid.launch)]) rejectsArtifactOptions(launch, valid.context);
  for (const context of [{ baseURL: valid.context.baseURL }, { ...valid.context, acceptDownloads: true }, { ...valid.context, serviceWorkers: 'allow' },
    { ...valid.context, baseURL: 'http://example.invalid' }, { ...valid.context, baseURL: 'http://127.0.0.1:0/' },
    { ...valid.context, baseURL: 'http://user@127.0.0.1:12345/' }]) rejectsArtifactOptions(valid.launch, context);
  let read = false;
  const getter = Object.defineProperty({ ...valid.launch }, 'executablePath', { get() { read = true; throw new Error('synthetic-private'); } });
  rejectsArtifactOptions(getter, valid.context);
  rejectsArtifactOptions(Object.defineProperty({ ...valid.launch }, 'constructor', { get() { read = true; return Object; } }), valid.context);
  rejectsArtifactOptions({ ...valid.launch, env: Object.defineProperty({}, 'PATH', { get() { read = true; return 'synthetic'; } }) }, valid.context);
  assert.ok(!read, 'ARTIFACT_OPTIONS_GETTER_READ');
});

test('artifact callback starts after source close and its owner closure awaits all other fake closers before enumeration', async () => {
  const { context, capture } = await artifactCapture(100), started = deferred(), browser = deferred(), server = deferred(), disposed = deferred();
  let calls = 0, enumerations = 0, sourceClosed = false;
  const enumerateOwn = async () => { calls++; sourceClosed = context.closeCalls === 1 && capture.captureSummary().state === 'FROZEN';
    started.resolve(); await browser.promise; await server.promise; await disposed.promise; enumerations++; return artifactFrame(); };
  const before = capture.secretSummary().retainedBytes, first = capture.checkPrivacyArtifacts(enumerateOwn), second = capture.checkPrivacyArtifacts(enumerateOwn);
  try {
    await Promise.race([started.promise, first]);
    assert.ok(sourceClosed && calls === 1 && enumerations === 0 && capture.secretSummary().reservedBytes === 2048, 'ARTIFACT_ENUMERATION_ORDER');
    browser.resolve(); server.resolve(); await new Promise(resolve => setImmediate(resolve));
    assert.ok(enumerations === 0 && capture.secretSummary().reservedBytes === 2048, 'ARTIFACT_ENUMERATED_BEFORE_OWNER_DISPOSE');
  } finally { browser.resolve(); server.resolve(); disposed.resolve(); }
  const [a, b] = await Promise.all([first, second]);
  assert.ok(a.state === 'EMPTY' && a.artifactSafe && b.artifactSafe && a.observed && a.scopes[0] === 0 && a.scopes[1] === 3
    && calls === 1 && enumerations === 1 && capture.secretSummary().retainedBytes === before + 1024 && capture.secretSummary().reservedBytes === 0, 'ARTIFACT_OBSERVATION_OR_SETTLEMENT');
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.scopes) && a.scope === 'OWN' && !('resourcesClosed' in a) && !('passed' in a)
    && !('captureSafe' in a) && JSON.stringify(capture) === '{}', 'ARTIFACT_GLOBAL_OR_RAW_CLAIM');
});

test('any artifact file or unexpected output is FOUND regardless of extension and cannot be cleared by retries', async () => {
  for (const file of ['arbitrary.bin', 'no-extension', 'capture.zip']) {
    const { capture } = await artifactCapture(); let calls = 0;
    const enumerateOwn = async () => { calls++; return artifactFrame({ scopes: [file.length > 0 ? 1 : 0, 0] }); };
    const result = await capture.checkPrivacyArtifacts(enumerateOwn), again = await capture.checkPrivacyArtifacts(enumerateOwn);
    assert.ok(result.state === 'FOUND' && !result.artifactSafe && again.state === 'FOUND' && calls === 1 && !JSON.stringify(result).includes(file), 'ARTIFACT_EXTENSION_ALLOWLIST_OR_RETRY');
    let replacement = false;
    const refused = await capture.checkPrivacyArtifacts(async () => { replacement = true; return artifactFrame(); });
    assert.ok(refused.state === 'INCOMPLETE' && !refused.artifactSafe && !replacement, 'ARTIFACT_REPLACEMENT_CALLBACK_ACCEPTED');
  }
  const { capture } = await artifactCapture();
  assert.ok((await capture.checkPrivacyArtifacts(async () => artifactFrame({ unexpectedFiles: 1 }))).state === 'FOUND', 'ARTIFACT_UNEXPECTED_OUTPUT_IGNORED');
});

test('incomplete, drift, links, malformed counts, unknown keys and thrown metadata never imply an empty directory', async () => {
  let read = false;
  const getter = Object.defineProperty(artifactFrame(), 'complete', { get() { read = true; throw new Error('synthetic-private'); } });
  const arrayGetter = Object.defineProperty([0, 3], '0', { get() { read = true; return 0; } });
  const missing = artifactFrame(); delete missing.complete;
  const cases = [artifactFrame({ complete: false }), artifactFrame({ links: 1 }), artifactFrame({ identityChanges: 1 }), missing, getter,
    artifactFrame({ scopes: arrayGetter }), artifactFrame({ scopes: [0, '3'] }), artifactFrame({ scopes: [0, -1] }), artifactFrame({ scopes: [0, NaN] }),
    artifactFrame({ scopes: [0, 1.5] }), artifactFrame({ scopes: [0, 10001] }), artifactFrame({ scopes: [0, 3, 0] }), artifactFrame({ unexpectedFiles: 4 }),
    artifactFrame({ schema: 2 }), artifactFrame({ path: 'synthetic-private-name', ownerClosed: true }), new Error('synthetic-private-error'),
    Object.assign(Object.create({ inherited: true }), artifactFrame())];
  for (const frame of cases) {
    const { capture } = await artifactCapture(), enumerateOwn = async () => frame;
    const result = await capture.checkPrivacyArtifacts(enumerateOwn);
    assert.ok(result.state === 'INCOMPLETE' && !result.artifactSafe && !JSON.stringify(result).includes('synthetic-private'), 'ARTIFACT_INVALID_METADATA_SAFE');
  }
  assert.ok(!read, 'ARTIFACT_METADATA_GETTER_READ');
  const { capture } = await artifactCapture();
  const result = await capture.checkPrivacyArtifacts(async () => { throw new Error('synthetic-private-path'); });
  assert.ok(result.code === 'ARTIFACT_ENUMERATION' && result.state === 'INCOMPLETE' && !result.observed && result.scopes.length === 0, 'ARTIFACT_THROWN_PAYLOAD_OR_EMPTY_INFERENCE');
});

test('artifact checks require a live callback and frozen source, and current invalidation revokes a historical EMPTY', async () => {
  let called = false; const premature = new PrivacyBrowserCapture();
  const rejected = await premature.checkPrivacyArtifacts(async () => { called = true; return artifactFrame(); });
  assert.ok(!called && rejected.state === 'INCOMPLETE' && !rejected.artifactSafe && premature.captureSummary().code === 'OK', 'ARTIFACT_PREMATURE_FALLBACK');
  for (const input of [null, {}, artifactFrame(), JSON.parse(JSON.stringify(artifactFrame()))]) {
    const { capture } = await artifactCapture();
    assert.ok(!(await capture.checkPrivacyArtifacts(input)).artifactSafe, 'ARTIFACT_JSON_IS_CAPABILITY');
  }
  const context = new FakeBrowserContext(), capture = new PrivacyBrowserCapture(), attachment = capture.attach(context);
  const late = context.listeners('requestfailed')[0]; await attachment.close();
  let calls = 0; const enumerateOwn = async () => { calls++; return artifactFrame(); };
  const old = await capture.checkPrivacyArtifacts(enumerateOwn); late(fakeFailure());
  const current = await capture.checkPrivacyArtifacts(enumerateOwn);
  assert.ok(old.artifactSafe && !current.artifactSafe && current.state === 'INCOMPLETE' && calls === 1, 'ARTIFACT_STALE_EMPTY_REUSED');
});

test('artifact EMPTY is independent of secret LEAK or capture EMPTY and grants no global acceptance', async () => {
  for (const leak of [false, true]) {
    const context = new FakeBrowserContext(), capture = registeredFixture(), attachment = capture.attach(context);
    if (leak) context.emit('console', fakeConsole([], registryFixtures.body));
    await attachment.close(); capture.sealSecrets(); const privacy = capture.evaluate();
    const artifacts = await capture.checkPrivacyArtifacts(async () => artifactFrame({ scopes: [0, 0] }));
    assert.ok(privacy.state === (leak ? 'LEAK' : 'EMPTY') && !privacy.captureSafe && artifacts.state === 'EMPTY' && artifacts.artifactSafe
      && artifacts.observed && !('resourcesClosed' in artifacts), 'ARTIFACT_AND_CAPTURE_EMPTY_CONFLATED');
  }
});

test('artifact timeout retains credits until real callback settlement and never declares late cleanup or safe observation', async () => {
  const { capture } = await artifactCapture(25), gate = deferred(); let calls = 0;
  const enumerateOwn = async () => { calls++; return gate.promise; };
  const before = capture.secretSummary().retainedBytes, result = await capture.checkPrivacyArtifacts(enumerateOwn);
  assert.ok(result.state === 'INCOMPLETE' && result.code === 'ARTIFACT_TIMEOUT' && !result.artifactSafe && !result.observed
    && capture.secretSummary().reservedBytes === 2048 && capture.secretSummary().retainedBytes === before, 'ARTIFACT_TIMEOUT_FAKE_SETTLEMENT');
  gate.resolve(artifactFrame()); await new Promise(resolve => setImmediate(resolve));
  const later = await capture.checkPrivacyArtifacts(enumerateOwn);
  assert.ok(!later.artifactSafe && later.state === 'INCOMPLETE' && calls === 1 && capture.secretSummary().reservedBytes === 0
    && capture.secretSummary().retainedBytes === before + 1024 && !('cleanupVerified' in later), 'ARTIFACT_TIMEOUT_RETAGGED');
});

test('artifact reservation uses the same private ledger and refuses enumeration without metadata headroom', async () => {
  const { capture } = await artifactCapture(); let rounds = 0;
  while (4194304 - capture.secretSummary().retainedBytes >= 2048 && rounds < 128) {
    const available = 4194304 - capture.secretSummary().retainedBytes;
    const n = Math.min(65536, Math.floor((available - 300) / 56));
    const result = capture.registerSecret('body', 'a'.repeat(n - 6) + String(rounds++).padStart(6, '0'));
    assert.ok(result.code === 'OK', 'ARTIFACT_HEADROOM_PREPARATION_REJECTED');
  }
  assert.ok(rounds < 128 && 4194304 - capture.secretSummary().retainedBytes < 2048 && capture.captureSummary().sourceComplete, 'ARTIFACT_HEADROOM_NOT_EXERCISED');
  let called = false; const result = await capture.checkPrivacyArtifacts(async () => { called = true; return artifactFrame(); });
  assert.ok(!called && result.code === 'ARTIFACT_BUDGET' && !result.artifactSafe && result.state === 'INCOMPLETE', 'ARTIFACT_MINTED_ANOTHER_BUDGET');
});

// A1: runtime-shaped synthetic credentials, deliberately unrelated to the N4 nonce; never actual HTTP/JWT credentials.
const runtimeValues = { ...registryFixtures,
  access: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLWEifQ.ZnV0dXJlLXJ1bnRpbWUtc2lnbmF0dXJl',
  refresh: '9wRn4gT_v3rC5ZsX2nL6yQK8hE1oI0pB', verification: '26c02ffe-32c6-499f-a738-31f3e86e346c' };
async function closedRuntimeRegistry(text = 'ordinary-original') {
  const capture = new PrivacyBrowserCapture(), context = new FakeBrowserContext(), attachment = capture.attach(context);
  context.emit('console', fakeConsole([], text)); await attachment.close();
  for (const [kind, value] of Object.entries(runtimeValues)) capture.registerSecret(kind, value);
  capture.sealSecrets(); return capture;
}

test('A1 matcher finds every known variant of runtime-shaped JWT refresh and verification registered after original capture', async () => {
  for (const value of [runtimeValues.access, runtimeValues.refresh, runtimeValues.verification]) for (const variant of knownSecretVariants(value)) {
    const capture = await closedRuntimeRegistry(variant);
    assert.ok(capture.matchOriginal('ordinary-prefix ' + variant + ' ordinary-suffix') === 'MATCH'
      && capture.evaluate().state === 'LEAK', 'REGISTRY_ORIGINAL_RETROSPECTIVE_VARIANT_MISSED');
  }
});

test('A1 matcher is read-only, closed enum-only and distinct from a C3 LEAK verdict', async () => {
  const capture = await closedRuntimeRegistry(runtimeValues.access), before = JSON.stringify(capture.secretSummary());
  for (let count = 0; count < 3; count++) {
    assert.ok(capture.matchOriginal('ordinary-unrelated-diagnostic') === 'NOMATCH' && capture.matchOriginal(runtimeValues.access) === 'MATCH', 'REGISTRY_ORIGINAL_ENUM');
  }
  assert.ok(JSON.stringify(capture.secretSummary()) === before && capture.evaluate().state === 'LEAK' && !capture.evaluate().captureSafe
    && JSON.stringify(capture) === '{}', 'REGISTRY_ORIGINAL_QUERY_MUTATED_OR_RELABELED_C3');
  assert.ok(capture.matchOriginal('') === 'NOMATCH' && new PrivacyBrowserCapture().matchOriginal('') === 'INCOMPLETE', 'REGISTRY_EMPTY_TEXT_BYPASSED_VALID_STATE');
});

test('A1 missing kinds unsealed source-incomplete and postseal-invalid registries never return NOMATCH', async () => {
  const missing = new PrivacyBrowserCapture(); missing.registerSecret('access', runtimeValues.access); missing.sealSecrets();
  const unsealed = registeredFixture(), sourceMissing = registeredFixture(); sourceMissing.sealSecrets();
  const late = await closedRuntimeRegistry(); late.registerSecret('refresh', 'additional-private-value');
  const invalidSource = await closedRuntimeRegistry(); invalidSource.attach(new FakeBrowserContext());
  for (const capture of [missing, unsealed, sourceMissing, late, invalidSource]) {
    assert.ok(capture.matchOriginal('ordinary-unrelated-diagnostic') === 'INCOMPLETE' && capture.matchOriginal('') === 'INCOMPLETE', 'REGISTRY_ORIGINAL_INVALID_STATE_NOMATCH');
  }
});

test('A1 original matcher rejects nonprimitive getter proxy malformed Unicode and overlimit text without exposing material or calling hooks', async () => {
  const capture = await closedRuntimeRegistry(); let touched = false;
  const object = { toString() { touched = true; return 'ordinary'; }, get text() { touched = true; return 'ordinary'; } };
  const proxy = new Proxy(object, { get() { touched = true; throw new Error('synthetic-hook'); } });
  for (const value of [undefined, null, 7, Symbol('synthetic'), () => {}, object, proxy, new String('ordinary'), '\ud800',
    'x'.repeat(8 * 1024 * 1024 + 1), 'é'.repeat(4 * 1024 * 1024 + 1)]) {
    assert.ok(capture.matchOriginal(value) === 'INCOMPLETE', 'REGISTRY_ORIGINAL_UNSUPPORTED_INPUT_NOMATCH');
  }
  for (const receiver of [undefined, {}, Object.create(PrivacyBrowserCapture.prototype), new Proxy(capture, { get() { touched = true; throw new Error('synthetic-hook'); } })]) {
    assert.ok(PrivacyBrowserCapture.prototype.matchOriginal.call(receiver, 'ordinary') === 'INCOMPLETE', 'REGISTRY_ORIGINAL_FAKE_BRAND_NOMATCH');
  }
  assert.ok(!touched && capture.matchOriginal('ordinary-unrelated-diagnostic') === 'NOMATCH', 'REGISTRY_ORIGINAL_COERCED_OR_MUTATED_INPUT');
});

test('A1 pending source returns INCOMPLETE without mutation and becomes queryable only after actual drain close and seal', async () => {
  const capture = registeredFixture(), context = new FakeBrowserContext(), gate = deferred(), attachment = capture.attach(context);
  context.emit('console', fakeConsole([fakeHandle('ordinary-pending', { acquire: () => gate.promise })])); capture.sealSecrets();
  try { assert.ok(capture.captureSummary().pending === 1 && capture.matchOriginal('ordinary') === 'INCOMPLETE', 'REGISTRY_ORIGINAL_PENDING_ACCEPTED'); }
  finally { gate.resolve(); await attachment.close(); }
  assert.ok(capture.captureSummary().sourceComplete && capture.matchOriginal('ordinary-unrelated-diagnostic') === 'NOMATCH', 'REGISTRY_ORIGINAL_QUERY_CHANGED_SOURCE_LIFETIME');
});
