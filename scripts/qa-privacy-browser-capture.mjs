import { Buffer } from 'node:buffer';

const MAX_SECRET_UTF8_BYTES = 64 * 1024;
// Eight candidate texts: raw, URI, JSON, JSON interior, and four base64 forms.
// Cost(text) = max(UTF8 bytes, 2 * UTF16 units); worst retained text cost:
// raw 2N + URI 6N + JSON/interior (24N + 4) + base64 32*ceil(N/3).
const MAX_VARIANT_TEXT_BYTES = 32 * MAX_SECRET_UTF8_BYTES + 4 + 32 * Math.ceil(MAX_SECRET_UTF8_BYTES / 3);
const reject = code => { throw new Error(code); };

/** Known primitive string -> frozen finite variants, for internal RAM only; NEVER evidence/report output.
 * This local bound is not the future shared 4MiB capture/registry budget or a V8/RSS guarantee.
 * Text plus one largest-text scratch (12N+4) and UTF8 buffer (N) is <= 3,648,200 logical bytes.
 */
export function knownSecretVariants(value) {
  if (typeof value !== 'string') reject('PRIVACY_BROWSER_SECRET_TYPE');
  if (!value.length) reject('PRIVACY_BROWSER_SECRET_EMPTY');
  if (value.length > MAX_SECRET_UTF8_BYTES) reject('PRIVACY_BROWSER_SECRET_LIMIT');
  if (!value.isWellFormed()) reject('PRIVACY_BROWSER_SECRET_ENCODING');
  if (Buffer.byteLength(value, 'utf8') > MAX_SECRET_UTF8_BYTES) reject('PRIVACY_BROWSER_SECRET_LIMIT');

  let uri;
  try { uri = encodeURIComponent(value); }
  catch { reject('PRIVACY_BROWSER_SECRET_ENCODING'); }
  const json = JSON.stringify(value);
  const base64 = Buffer.from(value, 'utf8').toString('base64');
  const base64url = base64.replaceAll('+', '-').replaceAll('/', '_');
  const variants = [...new Set([
    value, uri, json, json.slice(1, -1),
    base64, base64.replace(/=+$/, ''), base64url, base64url.replace(/=+$/, ''),
  ])];
  const retained = variants.reduce((bytes, text) => bytes + Math.max(Buffer.byteLength(text, 'utf8'), 2 * text.length), 0);
  if (variants.length > 8 || retained > MAX_VARIANT_TEXT_BYTES) reject('PRIVACY_BROWSER_SECRET_LIMIT');
  return Object.freeze(variants);
}

/** UNSAFE original text parts: internal RAM only, NEVER persist/log as evidence.
 * Self-contained for later JSHandle.evaluate; no module bindings or Node APIs.
 * Bounds traversal, retained text and encoding scratch, not native enumeration,
 * getter duration, V8/RSS or the future shared capture/registry budget.
 */
export function snapshotDiagnosticValue(value, byteLimit = 65536) {
  const parts = [], active = new WeakSet();
  let bytes = 0, nodes = 0, code = 'OK';
  const fail = reason => { if (code === 'OK') code = reason; return false; };
  const result = () => Object.freeze({ parts: Object.freeze(parts), complete: code === 'OK', code, bytes, nodes });
  if (!Number.isSafeInteger(byteLimit) || byteLimit < 0 || byteLimit > 65536) {
    fail('INVALID_LIMIT'); return result();
  }
  const text = original => {
    const remaining = byteLimit - bytes;
    // Before encoding/copying: at most remaining/2 UTF16 units, scratch <= 3*floor(remaining/2).
    if (original.length > Math.floor(remaining / 2)) return fail('BYTE_LIMIT');
    if (!original.isWellFormed()) return fail('ENCODING');
    const cost = Math.max(new TextEncoder().encode(original).length, 2 * original.length);
    if (cost > remaining) return fail('BYTE_LIMIT');
    bytes += cost; parts.push(original); return true;
  };
  const room = depth => depth > 8 ? fail('DEPTH_LIMIT') : nodes >= 1024 ? fail('NODE_LIMIT') : true;
  const visit = (item, depth) => {
    if (!room(depth)) return false;
    nodes++;
    if (typeof item === 'string') return text(item);
    // Closed primitives only: String cannot invoke an object's coercion hooks here.
    if (item === null || item === undefined || typeof item === 'boolean' || typeof item === 'number') {
      return text(Object.is(item, -0) ? '-0' : String(item));
    }
    // BigInt text can expand without a bounded preflight; symbols/functions are not faithful text.
    if (typeof item !== 'object') return fail('UNSUPPORTED');
    if (active.has(item)) return fail('CYCLE');
    active.add(item);
    try {
      const prototype = Object.getPrototypeOf(item), isError = item instanceof Error;
      if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null && !isError) return fail('UNSUPPORTED');
      let names = Reflect.ownKeys(item); // Includes non-enumerables; enumerate once, no preview/toJSON.
      if (names.length > 128) return fail('PROPERTY_LIMIT');
      if (names.some(name => typeof name !== 'string')) return fail('UNSUPPORTED');
      if (isError) {
        const union = new Set(names);
        for (const name of ['name', 'message', 'stack', 'cause']) if (name in item) union.add(name);
        if (union.size > 128) return fail('PROPERTY_LIMIT');
        names = [...union];
      }
      for (const name of names) {
        if (!room(depth + 1) || !text(name)) return false;
        const original = item[name]; // Exactly one read for each own/inherited Error key in the union.
        if (!visit(original, depth + 1)) return false;
      }
      return true;
    } catch { return fail('ACCESS'); }
    finally { active.delete(item); } // Shared aliases are traversed again; only active-path cycles fail.
  };
  try { visit(value, 0); } catch { fail('ACCESS'); }
  // <=1024 value nodes and <=2047 text parts; incomplete prefixes never claim complete/CLEAN.
  return result();
}

const SECRET_KINDS = Object.freeze(['email', 'password', 'body', 'access', 'refresh', 'verification']);
const CAPTURE_LOGICAL_BYTES = 4 * 1024 * 1024;
const SECRET_ENTRY_BYTES = 256; // Logical metadata allowance: map entry, up to 8 references and 6-kind mask.

/** Registry subset only: append-only originals/variants remain private RAM, never diagnostics.
 * One owner ledger (512 base metadata bytes), ready to share with later event admission.
 * Logical text/metadata accounting, NOT a V8/RSS guarantee. No event/capture verdict yet.
 */
export class PrivacyBrowserCapture {
  #secrets = new Map();
  #counts = SECRET_KINDS.map(() => 0);
  #retainedBytes = 512;
  #reservedBytes = 0;
  #variants = 0;
  #sealed = false;
  #code = 'OK';

  #fail(code) { if (this.#code === 'OK') this.#code = code; return this.secretSummary(); }
  #reserve(bytes) {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > CAPTURE_LOGICAL_BYTES - this.#retainedBytes - this.#reservedBytes) return false;
    this.#reservedBytes += bytes; return true;
  }
  registerSecret(kind, value) {
    if (this.#code !== 'OK') return this.secretSummary();
    if (this.#sealed) return this.#fail('SEALED');
    const index = SECRET_KINDS.indexOf(kind);
    if (index < 0) return this.#fail('KIND');
    if (typeof value !== 'string') return this.#fail('TYPE');
    if (!value.length) return this.#fail('EMPTY');
    if (value.length > MAX_SECRET_UTF8_BYTES) return this.#fail('INPUT_LIMIT');
    if (!value.isWellFormed()) return this.#fail('ENCODING');
    const n = Buffer.byteLength(value, 'utf8');
    if (n > MAX_SECRET_UTF8_BYTES) return this.#fail('INPUT_LIMIT');
    const existing = this.#secrets.get(value), mask = 1 << index;
    if (existing) {
      if (!(existing.mask & mask)) { existing.mask |= mask; this.#counts[index]++; }
      return this.secretSummary(); // Same raw value shares variants; exact kind/value duplicates are no-ops.
    }
    if (this.#secrets.size >= 256) return this.#fail('VALUE_LIMIT');
    const retainedBound = 32 * n + 4 + 32 * Math.ceil(n / 3);
    const reservation = retainedBound + 13 * n + 4 + SECRET_ENTRY_BYTES;
    if (!this.#reserve(reservation)) return this.#fail('BUDGET'); // BEFORE encoding any variants.
    let committed = 0;
    try {
      const variants = knownSecretVariants(value);
      const textBytes = variants.reduce((sum, text) => sum + Math.max(Buffer.byteLength(text, 'utf8'), 2 * text.length), 0);
      if (textBytes > retainedBound) throw new Error('VARIANT_BOUND');
      this.#secrets.set(value, { variants, mask });
      this.#counts[index]++; this.#variants += variants.length;
      committed = textBytes + SECRET_ENTRY_BYTES;
    } catch { this.#code = 'VARIANTS'; }
    finally {
      // Synchronous settlement: keep only real retention, release unused bound and scratch, even on rejection.
      this.#reservedBytes -= reservation; this.#retainedBytes += committed;
    }
    return this.secretSummary();
  }
  sealSecrets() {
    if (this.#code !== 'OK') return this.secretSummary();
    if (this.#counts.some(count => count === 0)) return this.#fail('MISSING_KINDS');
    this.#sealed = true; return this.secretSummary();
  }
  secretSummary() {
    return Object.freeze({ schema: 1, state: this.#code !== 'OK' ? 'INVALID' : this.#sealed ? 'SEALED' : 'OPEN', code: this.#code,
      sealed: this.#sealed, complete: this.#sealed && this.#code === 'OK', values: this.#secrets.size, variants: this.#variants,
      counts: Object.freeze(Object.fromEntries(SECRET_KINDS.map((kind, index) => [kind, this.#counts[index]]))),
      retainedBytes: this.#retainedBytes, reservedBytes: this.#reservedBytes, budgetBytes: CAPTURE_LOGICAL_BYTES });
  }
}
