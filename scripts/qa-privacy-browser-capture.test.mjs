import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { knownSecretVariants } from './qa-privacy-browser-capture.mjs';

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
