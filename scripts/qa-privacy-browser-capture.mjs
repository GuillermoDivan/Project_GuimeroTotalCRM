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
