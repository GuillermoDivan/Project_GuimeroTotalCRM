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
  let bytes = 0, nodes = 0, code = 'OK', nodeLimit = 1024, metadata = false;
  const fail = reason => { if (code === 'OK') code = reason; return false; };
  const result = () => Object.freeze({ parts: Object.freeze(parts), complete: code === 'OK', code, bytes, nodes });
  if (byteLimit !== null && typeof byteLimit === 'object') {
    try {
      const fields = Object.getOwnPropertyDescriptors(byteLimit);
      if (Reflect.ownKeys(fields).sort().join() !== 'bytes,nodes' || !('value' in fields.bytes) || !('value' in fields.nodes)) throw new Error();
      nodeLimit = fields.nodes.value; byteLimit = fields.bytes.value; metadata = true;
    } catch { fail('INVALID_LIMIT'); return result(); }
  }
  if (!Number.isSafeInteger(nodeLimit) || nodeLimit < 0 || nodeLimit > 1024) { fail('INVALID_LIMIT'); return result(); }
  if (!Number.isSafeInteger(byteLimit) || byteLimit < 0 || byteLimit > 65536) {
    fail('INVALID_LIMIT'); return result();
  }
  const text = original => {
    const remaining = byteLimit - bytes - (metadata ? 8 : 0);
    // Before encoding/copying: at most remaining/2 UTF16 units, scratch <= 3*floor(remaining/2).
    if (original.length > Math.floor(remaining / 2)) return fail('BYTE_LIMIT');
    if (!original.isWellFormed()) return fail('ENCODING');
    const cost = Math.max(new TextEncoder().encode(original).length, 2 * original.length);
    if (cost > remaining) return fail('BYTE_LIMIT');
    bytes += cost + (metadata ? 8 : 0); parts.push(original); return true;
  };
  const room = depth => depth > 8 ? fail('DEPTH_LIMIT') : nodes >= nodeLimit ? fail('NODE_LIMIT')
    : metadata && byteLimit - bytes < 16 ? fail('BYTE_LIMIT') : true;
  const visit = (item, depth) => {
    if (!room(depth)) return false;
    nodes++; if (metadata) bytes += 16;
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
        if (!room(depth + 1)) return false;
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
const ATTACHED_CONTEXTS = new WeakSet();
const SINK_NAMES = Object.freeze(['console', 'weberror', 'requestfailed']);
// One event reservation covers retention, transport/JSON expansion/copies, metadata and UTF8 scratch.
const EVENT_RESERVATION = 8 * 65536 + 98304 + 4096;
const CONSOLE_TYPES = Object.freeze('log debug info error warning dir dirxml table trace clear startGroup startGroupCollapsed endGroup assert profile profileEnd count time timeEnd verbose'.split(' '));

// Closed data only. Native own-key enumeration is not a heap/deadline guarantee; never read accessors.
function artifactData(value, allowed, required = allowed) {
  if (!value || typeof value !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error('ARTIFACT_INPUT');
  const keys = Reflect.ownKeys(value), data = Object.create(null);
  if (keys.length > allowed.length || keys.some(key => typeof key !== 'string' || !allowed.includes(key))) throw new Error('ARTIFACT_INPUT');
  for (const key of keys) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw new Error('ARTIFACT_INPUT'); data[key] = field.value; }
  if (required.some(key => !Object.hasOwn(data, key))) throw new Error('ARTIFACT_INPUT');
  return data;
}
function artifactArray(value, size) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || Object.getOwnPropertyDescriptor(value, 'length')?.value !== size
      || Reflect.ownKeys(value).length !== size + 1) throw new Error('ARTIFACT_INPUT');
  return Array.from({ length: size }, (_, index) => { const field = Object.getOwnPropertyDescriptor(value, String(index));
    if (!field || !('value' in field)) throw new Error('ARTIFACT_INPUT'); return field.value; });
}

/** Validate the EXACT future launchServer/newContext objects before effects; no ownership from a path.
 * Caller must not add/spread options afterwards. Empty args only; recording keys reject even false/'off'.
 */
export function assertPrivacyArtifactOptions(launchOptions, contextOptions) {
  try {
    const launch = artifactData(launchOptions, ['executablePath', 'headless', 'artifactsDir', 'host', 'port', 'env', 'args'], ['executablePath', 'headless', 'artifactsDir', 'env']);
    const context = artifactData(contextOptions, ['baseURL', 'acceptDownloads', 'serviceWorkers'], ['acceptDownloads', 'serviceWorkers']);
    let remaining = 65536;
    const text = (value, nonempty = true) => {
      if (typeof value !== 'string' || value.length > Math.floor(remaining / 2) || !value.isWellFormed() || nonempty && !value.trim()) throw new Error();
      remaining -= Math.max(2 * value.length, new TextEncoder().encode(value).length); if (remaining < 0) throw new Error();
    };
    text(launch.executablePath); text(launch.artifactsDir);
    if (launch.headless !== true || context.acceptDownloads !== false || context.serviceWorkers !== 'block'
        || Object.hasOwn(launch, 'host') && launch.host !== '127.0.0.1' || Object.hasOwn(launch, 'port') && launch.port !== 0) throw new Error();
    if (Object.hasOwn(launch, 'args')) artifactArray(launch.args, 0);
    if (Object.hasOwn(launch, 'env')) {
      // Caller filters browser env, separate from builder/JVM env. No DEBUG/PWDEBUG/NODE_OPTIONS/recording switches.
      const env = artifactData(launch.env, 'PATH Path SystemRoot SYSTEMROOT WINDIR windir SystemDrive ComSpec COMSPEC TEMP TMP TMPDIR HOME USERPROFILE APPDATA LOCALAPPDATA LANG LC_ALL PLAYWRIGHT_BROWSERS_PATH'.split(' '), []);
      for (const value of Object.values(env)) text(value, false);
    }
    if (Object.hasOwn(context, 'baseURL')) {
      text(context.baseURL); const url = new URL(context.baseURL);
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || Number(url.port) < 1 || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    }
    return true; // Type/construction guard only; not a launch capability or physical artifact observation.
  } catch { throw new Error('PRIVACY_BROWSER_ARTIFACT_OPTIONS'); }
}

/** Append-only originals/variants remain private RAM, never diagnostics.
 * One owner ledger (512 base metadata bytes), ready to share with later event admission.
 * Logical text/metadata accounting, NOT a V8/RSS guarantee or browser/global acceptance.
 */
export class PrivacyBrowserCapture {
  #secrets = new Map();
  #counts = SECRET_KINDS.map(() => 0);
  #retainedBytes = 512;
  #reservedBytes = 0;
  #variants = 0;
  #sealed = false;
  #code = 'OK';
  #sourceState = 'NEW';
  #captureCode = 'OK';
  #attempted = false;
  #pending = new Set();
  #sinks = Object.fromEntries(SINK_NAMES.map(name => [name, { events: 0, bytes: 0, held: 0, originals: [] }]));
  #closing;
  #closePromise;
  #deadlineMs = 15000;
  #evaluationMetadata = false;
  #artifacts = { enumerator: null, wait: null, observation: null, code: 'OK' };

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

  #invalid(code) { if (this.#captureCode === 'OK') this.#captureCode = code; }
  captureSummary() {
    return Object.freeze({ schema: 1, state: this.#sourceState, code: this.#captureCode !== 'OK' ? this.#captureCode : this.#code,
      sourceComplete: this.#sourceState === 'FROZEN' && this.#captureCode === 'OK' && this.#code === 'OK' && this.#pending.size === 0,
      pending: this.#pending.size, events: Object.freeze(Object.fromEntries(SINK_NAMES.map(name => [name,
        Object.freeze({ count: this.#sinks[name].events, bytes: this.#sinks[name].bytes })]))), secrets: this.secretSummary() });
  }
  /** Read-only query of the SAME append-only registry, for one collector-owned UTF8 original (<=8MiB).
   * No input/variant retention, cloning or regex; this scratch/input bound is not a new helper ledger or RSS guarantee.
   * Empty text is supported only with a genuine sealed, complete source; it does not certify C3 nonempty/CLEAN.
   */
  matchOriginal(text) {
    try {
      if (this.#code !== 'OK' || this.#captureCode !== 'OK' || !this.#sealed || this.#counts.some(count => count === 0)
          || this.#sourceState !== 'FROZEN' || this.#pending.size !== 0 || typeof text !== 'string'
          || text.length > 8 * 1024 * 1024 || !text.isWellFormed() || Buffer.byteLength(text, 'utf8') > 8 * 1024 * 1024) return 'INCOMPLETE';
      let matched = false;
      for (const secret of this.#secrets.values()) for (const variant of secret.variants) {
        if (variant.length <= text.length && text.includes(variant)) matched = true;
      }
      return matched ? 'MATCH' : 'NOMATCH';
    } catch { return 'INCOMPLETE'; } // Includes missing/private-field brand, proxies and unsupported inputs; never coerce/call hooks.
  }
  /** PUBLIC-only read of the SAME private registry; NOT the sealed six-kind/C3 matcher.
   * Source must already be frozen, with exactly email/password/verification kinds registered.
   * Same <=8MiB UTF8 input bound as matchOriginal; no raw copies, variant creation or retained cache.
   */
  matchPublicOriginal(text) {
    try {
      if (this.#code !== 'OK' || this.#captureCode !== 'OK' || this.#sealed
          || this.#counts[0] < 1 || this.#counts[1] < 1 || this.#counts[5] < 1
          || this.#counts[2] !== 0 || this.#counts[3] !== 0 || this.#counts[4] !== 0
          || this.#sourceState !== 'FROZEN' || this.#pending.size !== 0 || typeof text !== 'string'
          || text.length > 8 * 1024 * 1024 || !text.isWellFormed() || Buffer.byteLength(text, 'utf8') > 8 * 1024 * 1024) return 'INCOMPLETE';
      let matched = false;
      for (const secret of this.#secrets.values()) for (const variant of secret.variants) {
        if (variant.length <= text.length && text.includes(variant)) matched = true;
      }
      return matched ? 'MATCH' : 'NOMATCH';
    } catch { return 'INCOMPLETE'; } // Private brand and primitive-only validation; no caller hooks/coercion.
  }
  /** Retrospective, read-only inspection of this capture's three private original sinks.
   * NOMATCH means only no registered PUBLIC value found, including when originals are empty.
   * Ephemeral closed metadata only: no seal/evaluate, ledger mutation or retained verdict/raw cache.
   */
  inspectPublicCapture() {
    let state = 'INCOMPLETE', sourceComplete = false, kindsObserved = 0;
    try {
      sourceComplete = this.#sourceState === 'FROZEN' && this.#captureCode === 'OK' && this.#code === 'OK' && this.#pending.size === 0;
      kindsObserved = Number(this.#counts[0] > 0) + Number(this.#counts[1] > 0) + Number(this.#counts[5] > 0);
      if (sourceComplete && !this.#sealed && kindsObserved === 3
          && this.#counts[2] === 0 && this.#counts[3] === 0 && this.#counts[4] === 0) {
        state = 'NOMATCH';
        for (const name of SINK_NAMES) for (const original of this.#sinks[name].originals) for (const part of original) {
          for (const secret of this.#secrets.values()) for (const variant of secret.variants) {
            if (variant.length <= part.length && part.includes(variant)) state = 'LEAK';
          }
        }
      }
    } catch { state = 'INCOMPLETE'; sourceComplete = false; kindsObserved = 0; }
    return Object.freeze({ schema: 1, scope: 'PUBLIC_THREE_KINDS_ONLY', state, sourceComplete, kindsObserved,
      complete: false, c3: 'INCOMPLETE' });
  }
  evaluate() {
    if (!this.#evaluationMetadata) {
      // Fixed three-sink projection allowance in the SAME ledger, once; no retained verdict cache.
      if (!this.#reserve(1024)) this.#invalid('EVALUATE_BUDGET');
      else { this.#reservedBytes -= 1024; this.#retainedBytes += 1024; this.#evaluationMetadata = true; }
    }
    // Premature evaluation is sticky. It cannot later bless a prefix once its source finishes.
    if (this.#captureCode === 'OK' && this.#code === 'OK') {
      if (this.#sourceState !== 'FROZEN' || this.#pending.size) this.#invalid('EVALUATE_PREMATURE');
      else if (!this.#sealed) this.#invalid('EVALUATE_UNSEALED');
    }
    const source = this.captureSummary(), secrets = source.secrets;
    const ready = source.sourceComplete && secrets.complete;
    const sinks = {};
    let state = ready ? 'EMPTY' : 'INCOMPLETE', events = 0, bytes = 0;
    for (const name of SINK_NAMES) {
      const sink = this.#sinks[name]; let leak = false;
      if (ready) {
        // Visit EVERY retained original, including events predating registration. No concatenation/copies/regex.
        for (const original of sink.originals) for (const part of original) {
          for (const secret of this.#secrets.values()) for (const variant of secret.variants) {
            if (variant.length <= part.length && part.includes(variant)) leak = true;
          }
        }
      }
      const sinkState = !ready ? 'INCOMPLETE' : !sink.events ? 'EMPTY' : leak ? 'LEAK' : 'CLEAN';
      sinks[name] = Object.freeze({ state: sinkState, count: sink.events, bytes: sink.bytes });
      events += sink.events; bytes += sink.bytes;
      if (ready && sink.events) { if (leak) state = 'LEAK'; else if (state === 'EMPTY') state = 'CLEAN'; }
    }
    return Object.freeze({ schema: 1, state,
      code: !ready ? source.code : state === 'LEAK' ? 'SECRET_LEAK' : state === 'EMPTY' ? 'CAPTURE_EMPTY' : 'OK',
      captureSafe: state === 'CLEAN', sourceComplete: source.sourceComplete, events, bytes,
      secrets: Object.freeze({ complete: secrets.complete, sealed: secrets.sealed, values: secrets.values,
        variants: secrets.variants, counts: secrets.counts }), sinks: Object.freeze(sinks) });
  }
  async checkPrivacyArtifacts(enumerateOwn) {
    const artifacts = this.#artifacts;
    const fail = code => { if (artifacts.code === 'OK') artifacts.code = code; };
    const project = () => {
      if (!this.captureSummary().sourceComplete) fail('ARTIFACT_SOURCE');
      const data = artifacts.observation, found = data && (data.scopes[0] > 0 || data.unexpectedFiles > 0);
      const state = artifacts.code !== 'OK' || !data ? 'INCOMPLETE' : found ? 'FOUND' : 'EMPTY';
      return Object.freeze({ schema: 1, scope: 'OWN', state, code: artifacts.code !== 'OK' ? artifacts.code : found ? 'ARTIFACT_FOUND' : 'OK',
        artifactSafe: state === 'EMPTY', observed: data !== null, scopes: data?.scopes ?? Object.freeze([]),
        unexpectedFiles: data?.unexpectedFiles ?? 0, links: data?.links ?? 0, identityChanges: data?.identityChanges ?? 0 });
    };
    if (!this.captureSummary().sourceComplete || this.#sourceState !== 'FROZEN' || this.#pending.size) fail('ARTIFACT_PREMATURE');
    if (typeof enumerateOwn !== 'function') fail('ARTIFACT_CALLBACK');
    if (artifacts.enumerator && artifacts.enumerator !== enumerateOwn) fail('ARTIFACT_BINDING');
    if (artifacts.code !== 'OK') return project();
    if (!artifacts.wait) {
      if (!this.#reserve(2048)) { fail('ARTIFACT_BUDGET'); return project(); }
      artifacts.enumerator = enumerateOwn; // One live reference, one invocation/window; never a JSON/path authority.
      const deadline = performance.now() + this.#deadlineMs;
      const enumeration = Promise.resolve().then(() => enumerateOwn()).then(value => {
        const data = artifactData(value, ['schema', 'scopes', 'unexpectedFiles', 'links', 'identityChanges', 'complete']);
        const scopes = artifactArray(data.scopes, 2), counts = [...scopes, data.unexpectedFiles, data.links, data.identityChanges];
        if (data.schema !== 1 || typeof data.complete !== 'boolean' || counts.some(count => !Number.isSafeInteger(count) || count < 0 || count > 10000)
            || scopes[0] + scopes[1] > 10000 || data.unexpectedFiles > scopes[1]) throw new Error();
        artifacts.observation = Object.freeze({ scopes: Object.freeze(scopes), unexpectedFiles: data.unexpectedFiles, links: data.links, identityChanges: data.identityChanges });
        if (!data.complete || data.links || data.identityChanges) fail('ARTIFACT_INCOMPLETE');
        return true;
      }, () => { fail('ARTIFACT_ENUMERATION'); return false; }).catch(() => { fail('ARTIFACT_METADATA'); return false; }).then(value => {
        if (performance.now() > deadline) fail('ARTIFACT_TIMEOUT'); // A blocked event loop must not win the timer race late.
        this.#reservedBytes -= 2048; this.#retainedBytes += 1024; return value; // Settle only when enumeration REALLY finishes.
      });
      artifacts.wait = this.#until(enumeration, deadline).then(ok => { if (!ok) fail('ARTIFACT_TIMEOUT'); }, () => fail('ARTIFACT_WAIT'));
    }
    await artifacts.wait;
    return project(); // Fresh state check revokes a former EMPTY after late source/registry invalidation.
  }
  // deadlineMs is a technical test seam: integers 1..15000 can only shorten the default observation window.
  attach(context, deadlineMs = 15000) {
    if (this.#attempted) { this.#invalid('ATTACH_DUPLICATE'); return null; }
    this.#attempted = true;
    let binding;
    try {
      if (!context || typeof context !== 'object' || ATTACHED_CONTEXTS.has(context) || this.#code !== 'OK'
          || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 15000) throw new Error();
      const { on, off, close, pages } = context;
      if (![on, off, close, pages].every(method => typeof method === 'function')) throw new Error();
      const existing = pages.call(context); if (!Array.isArray(existing) || existing.length) throw new Error();
      if (!this.#reserve(1024)) { this.#invalid('BUDGET'); return null; }
      this.#reservedBytes -= 1024; this.#retainedBytes += 1024;
      binding = { context, off, close, callbacks: [], seen: false, settled: false, ok: false, finalize: false, cleaned: false };
      this.#closing = binding; this.#deadlineMs = deadlineMs; ATTACHED_CONTEXTS.add(context); this.#sourceState = 'LISTENING';
      for (const name of [...SINK_NAMES, 'close']) {
        const callback = name === 'close' ? () => {
          if (this.#sourceState !== 'CLOSING' || binding.seen) this.#invalid('UNEXPECTED_CLOSE'); binding.seen = true;
        } : event => this.#record(name, event);
        binding.callbacks.push([name, callback]); on.call(context, name, callback);
      }
      return Object.freeze({ drain: () => this.#drain(performance.now() + this.#deadlineMs).then(() => this.captureSummary()),
        close: () => this.#closePromise ??= this.#closeSource(binding) });
    } catch {
      this.#invalid('ATTACH');
      if (binding) for (const [name, callback] of binding.callbacks) { try { binding.off.call(context, name, callback); } catch { this.#invalid('OFF'); } }
      return null; // No capability minted. Caller still owns cleanup of a rejected fresh context.
    }
  }
  #snapshot(record, value) {
    const budget = { bytes: 65536 - record.bytes, nodes: 1024 - record.nodes };
    return this.#accept(record, snapshotDiagnosticValue(value, budget), budget);
  }
  #accept(record, snapshot, budget) {
    // Decode the bounded return from the remote realm; never trust an asserted byte/node count alone.
    const fields = Object.getOwnPropertyDescriptors(snapshot);
    if (Reflect.ownKeys(fields).sort().join() !== 'bytes,code,complete,nodes,parts' || Object.values(fields).some(field => !('value' in field))) throw new Error();
    const { parts, nodes, bytes, complete, code } = snapshot;
    if (!Array.isArray(parts) || parts.length > 2047 || !Number.isSafeInteger(nodes) || nodes < 0 || nodes > budget.nodes
        || typeof complete !== 'boolean' || typeof code !== 'string' || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > budget.bytes) throw new Error();
    let actual = 16 * nodes;
    for (const part of parts) {
      if (typeof part !== 'string' || part.length > Math.floor((budget.bytes - actual - 8) / 2) || !part.isWellFormed()) throw new Error();
      actual += 8 + Math.max(Buffer.byteLength(part, 'utf8'), 2 * part.length);
    }
    if (actual !== bytes || complete && (code !== 'OK' || nodes < 1)) throw new Error();
    record.bytes += bytes; record.nodes += nodes; record.parts.push(...parts);
    if (!complete) this.#invalid('SNAPSHOT_INCOMPLETE');
    return complete;
  }
  #location(value) {
    const fields = Object.getOwnPropertyDescriptors(value);
    if (!['url', 'line', 'column'].every(key => fields[key] && 'value' in fields[key]) || typeof fields.url.value !== 'string'
        || ![fields.line.value, fields.column.value].every(number => Number.isSafeInteger(number) && number >= 0)) throw new Error();
    return value;
  }
  #record(name, event) {
    if (!['LISTENING', 'CLOSING'].includes(this.#sourceState) || this.#closing?.cleaned) { this.#invalid('LATE_EVENT'); return; }
    const sink = this.#sinks[name];
    if (sink.events >= 256) { this.#invalid('EVENT_LIMIT'); return; }
    if (this.#pending.size >= 16) { this.#invalid('PENDING_LIMIT'); return; }
    if (sink.held + 65536 > 1048576) { this.#invalid('SINK_LIMIT'); return; }
    if (!this.#reserve(EVENT_RESERVATION)) { this.#invalid('BUDGET'); return; }
    sink.events++; sink.held += 65536;
    let settle;
    const record = { parts: [], bytes: 256, nodes: 0, done: new Promise(resolve => { settle = resolve; }) };
    this.#pending.add(record); // BEFORE callbacks/evaluate or any async work; unadmitted events acquire no handles.
    void this.#collect(name, event, record).catch(() => this.#invalid('EVENT')).then(() => {
      sink.originals.push(record.parts); sink.bytes += record.bytes; sink.held -= 65536 - record.bytes;
      this.#reservedBytes -= EVENT_RESERVATION; this.#retainedBytes += record.bytes; this.#pending.delete(record);
      this.#finalizeSource(); return true;
    }).then(settle, () => { this.#invalid('TASK'); settle(false); }); // Every derivative rejection is observed.
  }
  async #collect(name, event, record) {
    const ownedHandles = []; // Only independently created references, never ConsoleMessage's shared arguments.
    // Source-owned finite phase only; never derive diagnostics from the rejected value.
    let phase = name === 'console' ? 'CONSOLE_ARGS' : name === 'weberror' ? 'WEBERROR' : 'REQUESTFAILED';
    try {
      if (name === 'console') {
        const args = event.args(), count = Array.isArray(args) ? args.length : -1;
        if (!Number.isSafeInteger(count) || count < 0 || count > 16) throw new Error();
        const borrowed = []; // Bounded indexed copy: no input iterator/Set or work proportional to rejected N.
        for (let index = 0; index < count; index++) borrowed.push(args[index]);
        phase = 'CONSOLE_METADATA';
        const text = event.text(), type = event.type();
        phase = 'CONSOLE_LOCATION';
        const location = this.#location(event.location());
        phase = 'CONSOLE_METADATA';
        if (typeof text !== 'string' || !CONSOLE_TYPES.includes(type)) throw new Error();
        phase = 'CONSOLE_SNAPSHOT';
        let intact = this.#snapshot(record, { text, type, location });
        for (const original of borrowed) {
          if (!intact) break;
          phase = 'HANDLE_ACQUIRE';
          if (!record.nodes || record.nodes >= 1024 || record.bytes >= 65536) throw new Error();
          const acquire = original?.evaluateHandle;
          if (typeof acquire !== 'function') throw new Error();
          const handle = await acquire.call(original, value => {
            const envelope = Object.create(null); envelope.value = value; return envelope;
          }); // No inherited then: API awaitPromise must not assimilate the diagnostic value.
          if (!handle || typeof handle !== 'object' || borrowed.includes(handle) || ownedHandles.includes(handle)) throw new Error();
          ownedHandles.push(handle); // Register the returned own reference BEFORE any further await or inspection.
          phase = 'HANDLE_EVALUATE';
          const evaluate = handle?.evaluate;
          if (typeof evaluate !== 'function') throw new Error();
          const budget = { bytes: 65536 - record.bytes, nodes: 1024 - record.nodes };
          // Snapshot the envelope too: one extra node/depth and its 'value' key consume the SAME event budget.
          const snapshot = await evaluate.call(handle, snapshotDiagnosticValue, budget);
          phase = 'SNAPSHOT_ACCEPT';
          intact = this.#accept(record, snapshot, budget);
        }
      } else if (name === 'weberror') {
        const error = event.error(), location = this.#location(event.location());
        if (!(error instanceof Error)) throw new Error();
        this.#snapshot(record, { error, location }); // Only the Error delivered by Playwright, not unseen remote properties.
      } else {
        const failure = event.failure(), url = event.url();
        const field = failure && Object.getOwnPropertyDescriptor(failure, 'errorText');
        if (!field || !('value' in field) || typeof field.value !== 'string' || typeof url !== 'string') throw new Error();
        this.#snapshot(record, { failure, url }); // Includes cancellation during context.close.
      }
    } catch (error) {
      this.#invalid('EVENT_' + phase); // Sticky BEFORE disposal; original rejection remains private and uninspected.
      throw error; // Existing #record EVENT fallback still observes every collect rejection.
    } finally {
      await Promise.all(ownedHandles.map(async handle => {
        try { const dispose = handle?.dispose; if (typeof dispose !== 'function') throw new Error(); await dispose.call(handle); }
        catch { this.#invalid('DISPOSE'); }
      })); // <=16 bounded cleanup operations, independently attempted even if evaluation/another dispose fails.
    }
  }
  async #until(promise, deadline) {
    let timer;
    const observed = promise.then(value => value, () => { this.#invalid('WAIT'); return false; });
    try {
      const remaining = deadline - performance.now();
      if (remaining <= 0) { this.#invalid('TIMEOUT'); return false; }
      return await Promise.race([observed, new Promise(resolve => { timer = setTimeout(() => { this.#invalid('TIMEOUT'); resolve(false); }, remaining); })]);
    } finally { clearTimeout(timer); } // Timeout never releases a pending record's reservation or asserts completion.
  }
  async #drain(deadline) {
    while (this.#pending.size) if (!await this.#until(this.#pending.values().next().value.done, deadline)) return false;
    return true; // Re-read the live set, including work added during each wait, not one Set snapshot.
  }
  async #closeSource(binding) {
    this.#sourceState = 'CLOSING'; const deadline = performance.now() + this.#deadlineMs;
    try {
      await this.#drain(deadline);
      const closing = Promise.resolve().then(() => binding.close.call(binding.context)).then(() => {
        binding.settled = true; binding.ok = true; if (!binding.seen) this.#invalid('MISSING_CLOSE'); this.#finalizeSource(); return true;
      }, () => { binding.settled = true; this.#invalid('CLOSE'); this.#finalizeSource(); return false; });
      await this.#until(closing, deadline); await this.#drain(deadline);
    } catch { this.#invalid('CLOSE'); }
    finally { binding.finalize = true; this.#finalizeSource(); }
    return this.captureSummary();
  }
  #finalizeSource() {
    const binding = this.#closing;
    if (!binding?.finalize || !binding.settled || this.#pending.size || binding.cleaned) return;
    binding.cleaned = true;
    for (const [name, callback] of binding.callbacks) { try { binding.off.call(binding.context, name, callback); } catch { this.#invalid('OFF'); } }
    if (binding.ok && binding.seen) this.#sourceState = 'FROZEN';
    // Unfinished close/tasks retain listeners/reservations. Late settlement can clean up, never erase a timeout.
  }
}
