// Pure N3a data contract only: no CLI, parent launch, paths, receipt reads or native control execution.
import { Buffer } from 'node:buffer';
import { types } from 'node:util';

export const privacyBrowserControlScope = 'NATIVE_BROWSER_CONTROL_NOT_E2B';
export const privacyBrowserControls = Object.freeze([
  'prebound-stop', 'invalid-config', 'console-negative', 'console-positive', 'weberror-negative',
  'weberror-positive', 'requestfailed-negative', 'requestfailed-positive', 'failure', 'cancel',
]);
const bootstrapKeys = Object.freeze(['schema', 'runId', 'actorId', 'scenario', 'nonce', 'sourceSha256', 'receiptSha256']);
const uuid = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}';
const actorPattern = new RegExp('^' + uuid + '$'), runPattern = new RegExp('^\\d{17}-' + uuid + '$');
const hex32 = /^[a-f0-9]{32}$/, hex64 = /^[a-f0-9]{64}$/;

/** Project already received Node-IPC data; <=4096 bytes is admission, NOT FD/ownership/launch authority.
 * Future receiver derives root/reports/privacy-browser/<runId>/actor-<actorId>, never a supplied path,
 * and hashes fixed receipt bytes BEFORE parsing/deriving its executable. FD validation remains independent.
 * Native key enumeration is not a heap guarantee. No stringify/toJSON on the unknown original.
 */
export function projectPrivacyBrowserBootstrap(value) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value) || types.isProxy(value)
        || ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw new Error();
    const keys = Reflect.ownKeys(value);
    if (keys.length !== 7 || keys.some(key => typeof key !== 'string' || !bootstrapKeys.includes(key))) throw new Error();
    const projected = Object.create(null);
    for (const key of bootstrapKeys) {
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (!field || !('value' in field)) throw new Error();
      const item = field.value, limit = key === 'runId' ? 54 : key === 'actorId' ? 36 : key === 'scenario' ? 22 : key === 'nonce' ? 32 : 64;
      if (key === 'schema' ? item !== 1 : typeof item !== 'string' || item.length < 1 || item.length > limit) throw new Error();
      projected[key] = item;
    }
    if (!runPattern.test(projected.runId) || !actorPattern.test(projected.actorId) || !privacyBrowserControls.includes(projected.scenario)
        || !hex32.test(projected.nonce) || !hex64.test(projected.sourceSha256) || !hex64.test(projected.receiptSha256)) throw new Error();
    // Null prototype + validated bounded primitives only: serialization cannot call input hooks or coerce objects.
    if (Buffer.byteLength(JSON.stringify(projected), 'utf8') > 4096) throw new Error();
    return Object.freeze(projected);
  } catch { throw new Error('PRIVACY_BROWSER_BOOTSTRAP_INVALID'); }
}

/** Fictitious known values, internal RAM ONLY; never argv/env/reports/TAP. Not actual credentials.
 * Future controls register emitted access/refresh/verification retrospectively AFTER browser observation.
 */
export function privacyBrowserCanaries(nonce) {
  if (typeof nonce !== 'string' || nonce.length !== 32 || !hex32.test(nonce)) throw new Error('PRIVACY_BROWSER_CANARIES_INVALID');
  return Object.freeze(Object.assign(Object.create(null), {
    email: `p${nonce}@example.invalid`, password: `Pw-${nonce}!`, body: `private-body-${nonce}`,
    access: `eyJ${nonce}.${nonce}.${nonce}`, refresh: `refresh-${nonce}`, verification: `verify-${nonce}`,
  }));
}
