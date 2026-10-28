import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import { PrivacyBrowserCapture, knownSecretVariants } from './qa-privacy-browser-capture.mjs';

// Node-only synthetic controls. No Playwright/browser/Java/native resources or global C3 claim.
// Assertions compare booleans/fixed codes only: never dump raw expected/actual material.
const publicValues = Object.freeze({ email: 'public-capture@example.invalid', password: 'Pwd-public/+"\nñ!', verification: '\u083e?\n"x-public-token' });
const otherValues = Object.freeze({ body: 'private-body-fixture', access: 'private-access-fixture', refresh: 'private-refresh-fixture' });
const match = PrivacyBrowserCapture.prototype.matchPublicOriginal;
const inspect = PrivacyBrowserCapture.prototype.inspectPublicCapture;
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
class FakeContext extends EventEmitter {
  pages() { return []; }
  async close() { this.emit('close'); }
}
const location = url => ({ url, line: 0, column: 0 });
const consoleEvent = (text, args = [], url = 'http://127.0.0.1/diagnostic') => ({
  args: () => args, text: () => text, type: () => 'error', location: () => location(url),
});
const failureEvent = text => ({ failure: () => ({ errorText: text }), url: () => 'http://127.0.0.1/diagnostic' });
function emit(context, sink, text) {
  if (sink === 'console') context.emit(sink, consoleEvent(text));
  else if (sink === 'weberror') context.emit(sink, { error: () => new Error(text), location: () => location('http://127.0.0.1/diagnostic') });
  else context.emit(sink, failureEvent(text));
}
function register(capture, entries = publicValues) {
  for (const [kind, value] of Object.entries(entries)) capture.registerSecret(kind, value);
}
async function frozen({ entries = publicValues, sink, text } = {}) {
  const capture = new PrivacyBrowserCapture(), context = new FakeContext(), attachment = capture.attach(context);
  if (sink) emit(context, sink, text);
  await attachment.close(); register(capture, entries);
  return { capture, context, attachment };
}
function closedProjection(row) {
  assert.ok(Object.isFrozen(row) && Object.keys(row).sort().join() === 'c3,complete,kindsObserved,schema,scope,sourceComplete,state', 'PUBLIC_PROJECTION_OPEN');
  assert.ok(row.schema === 1 && row.scope === 'PUBLIC_THREE_KINDS_ONLY' && row.complete === false && row.c3 === 'INCOMPLETE'
    && ['LEAK', 'NOMATCH', 'INCOMPLETE'].includes(row.state) && typeof row.sourceComplete === 'boolean'
    && Number.isInteger(row.kindsObserved) && row.kindsObserved >= 0 && row.kindsObserved <= 3, 'PUBLIC_PROJECTION_CONTRACT');
  const text = JSON.stringify(row);
  assert.ok(Object.values(publicValues).every(value => knownSecretVariants(value).every(variant => !text.includes(variant)))
    && !text.includes('CLEAN') && !text.includes('PASS'), 'PUBLIC_PROJECTION_RAW_OR_GLOBAL_CLAIM');
}

test('PUBLIC exact three kinds and empty authentic frozen originals mean only scoped NOMATCH, never C3', async () => {
  const { capture } = await frozen(), before = JSON.stringify(capture.captureSummary());
  const row = capture.inspectPublicCapture(); closedProjection(row);
  assert.ok(row.state === 'NOMATCH' && row.sourceComplete && row.kindsObserved === 3, 'PUBLIC_EMPTY_NOT_SCOPED');
  assert.ok(capture.matchPublicOriginal('') === 'NOMATCH' && capture.matchPublicOriginal('ordinary-diagnostic') === 'NOMATCH'
    && capture.matchPublicOriginal(publicValues.email) === 'MATCH', 'PUBLIC_MATCH_ENUM');
  assert.ok(capture.matchOriginal(publicValues.email) === 'INCOMPLETE' && !capture.secretSummary().sealed
    && !capture.secretSummary().complete && JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_PROMOTED_OR_MUTATED_FULL');
});

test('every PUBLIC class and finite raw URL JSON base64 variant matches retrospectively before or after registration', async () => {
  assert.ok(knownSecretVariants(publicValues.verification).length === 8, 'PUBLIC_VARIANT_CONTROL_NOT_DISTINCT');
  for (const value of Object.values(publicValues)) for (const variant of knownSecretVariants(value)) for (const late of [false, true]) {
    const capture = new PrivacyBrowserCapture(), context = new FakeContext(), attachment = capture.attach(context);
    if (!late) register(capture);
    context.emit('console', consoleEvent('ordinary-prefix ' + variant + ' ordinary-suffix'));
    await attachment.close();
    if (late) register(capture);
    const before = JSON.stringify(capture.captureSummary()), row = capture.inspectPublicCapture(); closedProjection(row);
    assert.ok(capture.matchPublicOriginal('ordinary-prefix ' + variant + ' ordinary-suffix') === 'MATCH'
      && row.state === 'LEAK' && row.sourceComplete && row.kindsObserved === 3, 'PUBLIC_RETROSPECTIVE_VARIANT_MISSED');
    assert.ok(capture.matchOriginal(variant) === 'INCOMPLETE' && JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_VARIANT_MUTATED_FULL');
  }
});

test('each private sink has positive leak and nonempty negative controls with PUBLIC-only projection', async () => {
  for (const sink of ['console', 'weberror', 'requestfailed']) for (const leak of [false, true]) {
    const { capture } = await frozen({ sink, text: leak ? publicValues.password : 'ordinary-nonempty-diagnostic' });
    const row = capture.inspectPublicCapture(); closedProjection(row);
    assert.ok(row.state === (leak ? 'LEAK' : 'NOMATCH') && row.sourceComplete && capture.captureSummary().events[sink].count === 1, 'PUBLIC_SINK_CONTROL');
    assert.ok(capture.matchPublicOriginal(leak ? publicValues.password : 'ordinary-nonempty-diagnostic') === (leak ? 'MATCH' : 'NOMATCH'), 'PUBLIC_ORIGINAL_CONTROL');
  }
});

test('retrospective inspection covers original console args, Error causes, hidden fields and secondary URLs', async () => {
  const owned = value => ({ async evaluate(fn, budget) { return fn(value, budget); }, async dispose() {} });
  const handle = value => ({ async evaluateHandle(fn) { return owned(fn(value)); } });
  const hidden = () => Object.defineProperty(new Error('ordinary-error'), 'privateDetail', { value: publicValues.email });
  const cause = () => new Error('ordinary-error', { cause: new Error(publicValues.password) });
  const url = () => 'http://127.0.0.1/?token=' + encodeURIComponent(publicValues.verification);
  const events = [
    ['console', () => consoleEvent('ordinary-console', [handle(hidden())])],
    ['console', () => consoleEvent('ordinary-console', [handle(cause())])],
    ['console', () => consoleEvent('ordinary-console', [], url())],
    ['weberror', () => ({ error: hidden, location: () => location('http://127.0.0.1/diagnostic') })],
    ['weberror', () => ({ error: cause, location: () => location('http://127.0.0.1/diagnostic') })],
    ['weberror', () => ({ error: () => new Error('ordinary-error'), location: () => location(url()) })],
    ['requestfailed', () => ({ failure: () => ({ errorText: 'ordinary-failure' }), url })],
  ];
  for (const [sink, event] of events) {
    const capture = new PrivacyBrowserCapture(), context = new FakeContext(), attachment = capture.attach(context);
    context.emit(sink, event()); await attachment.close(); register(capture);
    assert.ok(capture.inspectPublicCapture().state === 'LEAK' && capture.captureSummary().events[sink].count === 1, 'PUBLIC_SECONDARY_ORIGINAL_MISSED');
  }
});

test('missing PUBLIC kinds remain incomplete and premature read-only calls do not poison later valid registration', async () => {
  const { capture } = await frozen({ entries: {} });
  let observed = 0;
  for (const [kind, value] of Object.entries(publicValues)) {
    const before = JSON.stringify(capture.captureSummary()), row = capture.inspectPublicCapture(); closedProjection(row);
    assert.ok(row.state === 'INCOMPLETE' && row.sourceComplete && row.kindsObserved === observed
      && capture.matchPublicOriginal(value) === 'INCOMPLETE' && capture.matchPublicOriginal('') === 'INCOMPLETE', 'PUBLIC_MISSING_KIND_ACCEPTED');
    assert.ok(JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_MISSING_READ_MUTATED');
    capture.registerSecret(kind, value); observed++;
  }
  assert.ok(capture.inspectPublicCapture().state === 'NOMATCH' && capture.matchPublicOriginal(publicValues.verification) === 'MATCH', 'PUBLIC_LATE_REGISTRATION_POISONED');
  for (const missing of Object.keys(publicValues)) {
    const entries = Object.fromEntries(Object.entries(publicValues).filter(([kind]) => kind !== missing));
    const next = (await frozen({ entries })).capture;
    assert.ok(next.inspectPublicCapture().state === 'INCOMPLETE' && next.inspectPublicCapture().kindsObserved === 2
      && next.matchPublicOriginal(publicValues.email) === 'INCOMPLETE', 'PUBLIC_SPECIFIC_MISSING_KIND_ACCEPTED');
  }
});

test('body access or refresh excludes strict PUBLIC even when sharing a registered raw value', async () => {
  for (const kind of Object.keys(otherValues)) {
    const { capture } = await frozen(); capture.registerSecret(kind, publicValues.email);
    const before = JSON.stringify(capture.captureSummary()), row = capture.inspectPublicCapture(); closedProjection(row);
    assert.ok(row.state === 'INCOMPLETE' && row.sourceComplete && row.kindsObserved === 3
      && capture.matchPublicOriginal(publicValues.email) === 'INCOMPLETE' && capture.matchPublicOriginal('') === 'INCOMPLETE', 'PUBLIC_FORBIDDEN_KIND_ACCEPTED');
    assert.ok(JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_FORBIDDEN_KIND_READ_MUTATED');
  }
});

test('six-kind sealed matching and evaluation stay independent and PUBLIC cannot replace full C3', async () => {
  const { capture } = await frozen({ entries: { ...publicValues, ...otherValues }, sink: 'console', text: publicValues.email });
  assert.ok(capture.inspectPublicCapture().state === 'INCOMPLETE' && capture.matchPublicOriginal(publicValues.email) === 'INCOMPLETE'
    && capture.matchOriginal(publicValues.email) === 'INCOMPLETE', 'PUBLIC_SIX_UNSEALED_ACCEPTED');
  capture.sealSecrets();
  const before = JSON.stringify(capture.captureSummary());
  assert.ok(capture.matchOriginal(publicValues.email) === 'MATCH' && capture.matchPublicOriginal(publicValues.email) === 'INCOMPLETE'
    && capture.inspectPublicCapture().state === 'INCOMPLETE' && JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_SIX_SEALED_RULE_CHANGED');
  const full = capture.evaluate();
  assert.ok(full.state === 'LEAK' && full.secrets.complete && full.secrets.sealed && !full.captureSafe, 'PUBLIC_CHANGED_FULL_EVALUATION');
  const partial = (await frozen()).capture;
  assert.ok(partial.inspectPublicCapture().state === 'NOMATCH' && partial.evaluate().state === 'INCOMPLETE'
    && partial.captureSummary().code === 'EVALUATE_UNSEALED' && partial.inspectPublicCapture().state === 'INCOMPLETE', 'PUBLIC_REPLACED_FULL_C3');
});

test('NEW LISTENING pending and CLOSING sources reject until real settlement and freeze without read mutations', async () => {
  const capture = new PrivacyBrowserCapture(); register(capture);
  const check = () => {
    const before = JSON.stringify(capture.captureSummary()), row = capture.inspectPublicCapture(); closedProjection(row);
    assert.ok(row.state === 'INCOMPLETE' && !row.sourceComplete && capture.matchPublicOriginal(publicValues.email) === 'INCOMPLETE'
      && JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_SOURCE_PREFIX_ACCEPTED_OR_MUTATED');
  };
  check();
  const context = new FakeContext(), attachment = capture.attach(context), gate = deferred(), started = deferred();
  check();
  const borrowed = { async evaluateHandle(fn) { return { async evaluate(snapshot, budget) { started.resolve(); await gate.promise; return snapshot(fn('ordinary-argument'), budget); }, async dispose() {} }; } };
  context.emit('console', consoleEvent('ordinary-console', [borrowed]));
  await started.promise; check();
  const closing = attachment.close();
  try {
    assert.ok(capture.captureSummary().state === 'CLOSING' && capture.captureSummary().pending === 1, 'PUBLIC_PENDING_CONTROL_MISSING');
    check();
  } finally { gate.resolve(); await closing; }
  assert.ok(capture.inspectPublicCapture().state === 'NOMATCH' && capture.inspectPublicCapture().sourceComplete
    && capture.matchPublicOriginal(publicValues.email) === 'MATCH', 'PUBLIC_PREMATURE_READ_POISONED_SOURCE');
});

test('private brand rejects clones JSON prototypes proxies and getters without touching caller hooks', async () => {
  const { capture } = await frozen(); let touched = false;
  const throwing = () => { touched = true; throw new Error('SYNTHETIC_HOOK'); };
  const forged = Object.create(PrivacyBrowserCapture.prototype);
  for (const name of ['sourceComplete', 'sealed', 'counts', 'secrets', 'captureSummary', 'secretSummary', 'matchPublicOriginal', 'inspectPublicCapture']) {
    Object.defineProperty(forged, name, { get: throwing });
  }
  const revoked = Proxy.revocable(capture, {}); revoked.revoke();
  for (const receiver of [undefined, null, true, 1, '', {}, { ...capture }, JSON.parse(JSON.stringify(capture)),
    Object.create(capture), forged, new Proxy(capture, { get: throwing, getPrototypeOf: throwing }), revoked.proxy]) {
    assert.ok(match.call(receiver, publicValues.email) === 'INCOMPLETE', 'PUBLIC_FOREIGN_BRAND_MATCH');
    const row = inspect.call(receiver); closedProjection(row);
    assert.ok(row.state === 'INCOMPLETE' && !row.sourceComplete && row.kindsObserved === 0, 'PUBLIC_FOREIGN_BRAND_INSPECT');
  }
  assert.ok(!touched, 'PUBLIC_FOREIGN_BRAND_CALLED_HOOK');
});

test('original matcher rejects nonprimitive inputs and invalid Unicode without coercion getters or serializers', async () => {
  const { capture } = await frozen(); let touched = false;
  const hook = () => { touched = true; throw new Error('SYNTHETIC_HOOK'); };
  const object = { get length() { return hook(); }, get toJSON() { return hook(); }, toString: hook, [Symbol.toPrimitive]: hook };
  const revoked = Proxy.revocable({}, {}); revoked.revoke();
  const before = JSON.stringify(capture.captureSummary());
  for (const input of [undefined, null, false, 0, NaN, 1n, Symbol('synthetic'), [], {}, Object.create(null), new String(publicValues.email),
    Buffer.from('synthetic'), () => publicValues.email, object, new Proxy({}, { get: hook }), revoked.proxy,
    '\ud800', '\udc00', 'before\ud800after', '\udc00\ud800']) {
    assert.ok(capture.matchPublicOriginal(input) === 'INCOMPLETE', 'PUBLIC_ORIGINAL_TYPE_OR_ENCODING_ACCEPTED');
  }
  assert.ok(!touched && JSON.stringify(capture.captureSummary()) === before && capture.inspectPublicCapture().state === 'NOMATCH', 'PUBLIC_INPUT_HOOK_OR_MUTATION');
});

test('PUBLIC original input bound is exactly 8MiB UTF8 for ASCII multibyte and astral text, without truncation', async () => {
  const { capture } = await frozen(), limit = 8 * 1024 * 1024, before = JSON.stringify(capture.captureSummary());
  for (const text of ['z'.repeat(limit), 'ñ'.repeat(limit / 2), '漢'.repeat(Math.floor(limit / 3)) + 'zz', '😀'.repeat(limit / 4)]) {
    assert.ok(Buffer.byteLength(text, 'utf8') === limit && capture.matchPublicOriginal(text) === 'NOMATCH', 'PUBLIC_UTF8_EXACT_BOUND');
    assert.ok(capture.matchPublicOriginal(text + 'z') === 'INCOMPLETE', 'PUBLIC_UTF8_OVERFLOW_ACCEPTED');
  }
  const prefix = 'z'.repeat(limit - Buffer.byteLength(publicValues.email, 'utf8'));
  assert.ok(capture.matchPublicOriginal(prefix + publicValues.email) === 'MATCH'
    && capture.matchPublicOriginal(prefix + publicValues.email + 'z') === 'INCOMPLETE', 'PUBLIC_UTF8_TRUNCATED_OR_SUFFIX_MISSED');
  assert.ok(JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_UTF8_BOUND_CHANGED_LEDGER');
});

test('same append-only Map and retained originals are re-read, never a stale verdict or independent catalog', async () => {
  const additional = 'later-public-fixture@example.invalid';
  const { capture } = await frozen({ sink: 'console', text: encodeURIComponent(additional) });
  const historical = capture.inspectPublicCapture();
  assert.ok(historical.state === 'NOMATCH' && capture.matchPublicOriginal(additional) === 'NOMATCH', 'PUBLIC_APPEND_CONTROL_ALREADY_MATCHED');
  capture.registerSecret('email', additional);
  const before = JSON.stringify(capture.captureSummary()), current = capture.inspectPublicCapture(); closedProjection(current);
  assert.ok(current !== historical && historical.state === 'NOMATCH' && current.state === 'LEAK' && current.kindsObserved === 3
    && capture.matchPublicOriginal(additional) === 'MATCH' && capture.secretSummary().counts.email === 2, 'PUBLIC_APPEND_STALE_CATALOG_OR_CACHE');
  for (let index = 0; index < 5; index++) {
    assert.ok(capture.inspectPublicCapture().state === 'LEAK' && capture.matchPublicOriginal(additional) === 'MATCH', 'PUBLIC_REPEATED_QUERY_CHANGED');
  }
  assert.ok(JSON.stringify(capture.captureSummary()) === before && JSON.stringify(capture) === '{}', 'PUBLIC_READ_CHANGED_LEDGER_OR_EXPOSED_RAW');
});

test('methods do not call overridable public evaluate seal matcher or summaries and allocate no retained metadata', async () => {
  const { capture } = await frozen({ sink: 'console', text: publicValues.email });
  const summary = PrivacyBrowserCapture.prototype.captureSummary, before = JSON.stringify(summary.call(capture));
  let touched = false;
  for (const name of ['evaluate', 'sealSecrets', 'matchOriginal', 'matchPublicOriginal', 'captureSummary', 'secretSummary']) {
    Object.defineProperty(capture, name, { configurable: true, get() { touched = true; throw new Error('SYNTHETIC_HOOK'); } });
  }
  try {
    const row = inspect.call(capture); closedProjection(row);
    assert.ok(row.state === 'LEAK' && match.call(capture, publicValues.email) === 'MATCH' && !touched, 'PUBLIC_QUERY_CALLED_OVERRIDABLE_METHOD');
  } finally { for (const name of ['evaluate', 'sealSecrets', 'matchOriginal', 'matchPublicOriginal', 'captureSummary', 'secretSummary']) delete capture[name]; }
  assert.ok(JSON.stringify(summary.call(capture)) === before, 'PUBLIC_READ_RETAINED_METADATA');
});

test('sticky registry and capture errors deny both reads and cannot be repaired by later registrations or settlement', async () => {
  for (const invalid of ['registry', 'partial-seal', 'premature-evaluate', 'late-event', 'duplicate-attach', 'event', 'snapshot', 'missing-close']) {
    const capture = new PrivacyBrowserCapture(), context = new FakeContext(), attachment = capture.attach(context);
    const late = context.listeners('requestfailed')[0];
    register(capture);
    if (invalid === 'premature-evaluate') capture.evaluate();
    if (invalid === 'event') context.emit('console', { ...consoleEvent('ordinary'), text() { throw new Error('SYNTHETIC_EVENT'); } });
    if (invalid === 'snapshot') context.emit('console', consoleEvent('z'.repeat(32768)));
    if (invalid === 'missing-close') context.close = async () => {}; // attach already retained close; override its observable event instead.
    if (invalid === 'missing-close') context.emit = function(name, ...args) { return name === 'close' ? false : EventEmitter.prototype.emit.call(this, name, ...args); };
    await attachment.close();
    if (invalid === 'registry') capture.registerSecret('email', {});
    if (invalid === 'partial-seal') capture.sealSecrets();
    if (invalid === 'late-event') late(failureEvent('ordinary-late'));
    if (invalid === 'duplicate-attach') capture.attach(new FakeContext());
    const code = capture.captureSummary().code;
    assert.ok(code !== 'OK', 'PUBLIC_STICKY_ERROR_CONTROL_MISSING');
    for (let repeat = 0; repeat < 2; repeat++) {
      const before = JSON.stringify(capture.captureSummary()), row = capture.inspectPublicCapture(); closedProjection(row);
      assert.ok(row.state === 'INCOMPLETE' && !row.sourceComplete && capture.matchPublicOriginal(publicValues.email) === 'INCOMPLETE'
        && capture.matchPublicOriginal('') === 'INCOMPLETE' && JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_STICKY_ERROR_ACCEPTED_OR_MUTATED');
      register(capture);
      assert.ok(capture.captureSummary().code === code, 'PUBLIC_STICKY_ERROR_CLEARED');
    }
  }
});

test('real timeout observation stays incomplete after late fake work drains and releases its existing credits', async () => {
  const capture = new PrivacyBrowserCapture(), context = new FakeContext(), gate = deferred(); register(capture);
  const attachment = capture.attach(context, 1);
  const borrowed = { async evaluateHandle(fn) { return { async evaluate(snapshot, budget) { await gate.promise; return snapshot(fn('ordinary-argument'), budget); }, async dispose() {} }; } };
  context.emit('console', consoleEvent('ordinary-console', [borrowed]));
  try {
    await attachment.close();
    assert.ok(capture.captureSummary().code === 'TIMEOUT' && capture.captureSummary().pending === 1
      && capture.inspectPublicCapture().state === 'INCOMPLETE' && capture.matchPublicOriginal(publicValues.email) === 'INCOMPLETE', 'PUBLIC_TIMEOUT_PREFIX_ACCEPTED');
  } finally { gate.resolve(); await new Promise(resolve => setImmediate(resolve)); }
  const before = JSON.stringify(capture.captureSummary());
  assert.ok(capture.captureSummary().pending === 0 && capture.secretSummary().reservedBytes === 0 && capture.captureSummary().code === 'TIMEOUT'
    && capture.inspectPublicCapture().state === 'INCOMPLETE' && !capture.inspectPublicCapture().sourceComplete
    && capture.matchPublicOriginal(publicValues.email) === 'INCOMPLETE' && JSON.stringify(capture.captureSummary()) === before, 'PUBLIC_LATE_SETTLEMENT_RETAGGED');
});
