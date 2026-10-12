import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, open, lstat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { owned } from './qa-runtime.mjs';

function transportError(code, encoding) {
  return Object.assign(new Error(`${code}: selected JDK21 launcher charset ${encoding ?? 'unknown'} cannot transport these arguments/paths exactly; select a compatible existing JDK/environment (no substitution or host change)`), { code, encoding });
}
export function javaLauncherCharset(value) {
  if (/^utf-?8$/i.test(value ?? '')) return 'UTF-8';
  if (/^(?:cp1252|windows-1252)$/i.test(value ?? '')) return 'windows-1252';
  throw transportError('UNSUPPORTED_LAUNCHER_CHARSET');
}
const cp1252Special = [0x20ac, null, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, null, 0x017d, null,
  null, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, null, 0x017e, 0x0178];
// Exact inverse of the JDK Cp1252 decoder. Undefined bytes and C1 controls are NOT Latin1 fallbacks.
export function strictJavaBytes(value, encoding) {
  encoding = javaLauncherCharset(encoding);
  if (typeof value !== 'string' || value.includes('\0') || !value.isWellFormed()) throw transportError('UNICODE_UNREPRESENTABLE', encoding);
  if (encoding === 'UTF-8') {
    const bytes = Buffer.from(value, 'utf8');
    if (bytes.toString('utf8') !== value) throw transportError('UNICODE_UNREPRESENTABLE', encoding);
    return bytes;
  }
  const bytes = [];
  for (const character of value) {
    const code = character.codePointAt(0), special = cp1252Special.indexOf(code);
    const byte = code <= 0x7f || code >= 0xa0 && code <= 0xff ? code : special >= 0 ? special + 0x80 : -1;
    if (byte < 0) throw transportError('UNICODE_UNREPRESENTABLE', encoding);
    const decoded = byte >= 0x80 && byte <= 0x9f ? cp1252Special[byte - 0x80] : byte;
    if (decoded !== code) throw transportError('UNICODE_UNREPRESENTABLE', encoding);
    bytes.push(byte);
  }
  return Buffer.from(bytes);
}
export function javaEncodingProperties(text) {
  const property = key => text.match(new RegExp(`^\\s*${key.replaceAll('.', '\\.')} = ([^\\r\\n]+)`, 'm'))?.[1].trim();
  const nativeEncoding = property('native.encoding'), jnuEncoding = property('sun.jnu.encoding');
  const encoding = javaLauncherCharset(jnuEncoding);
  if (javaLauncherCharset(nativeEncoding) !== encoding) throw transportError('INCONSISTENT_LAUNCHER_CHARSET', encoding);
  return { encoding, nativeEncoding, jnuEncoding };
}
export function probeJavaLauncher(executable, env) {
  // ASCII argv, selected exact executable, EXACT child environment. file.encoding/chcp/Node charset are irrelevant.
  const result = spawnSync(executable, ['-XshowSettings:properties', '-version'], { env, encoding: 'utf8', windowsHide: true, timeout: 12000 });
  const text = (result.stderr ?? '') + (result.stdout ?? '');
  if (result.error || result.status !== 0 || !/version "21\./.test(text)) throw transportError('JDK21_LAUNCHER_PROBE_FAILED');
  const observed = javaEncodingProperties(text);
  strictJavaBytes(executable, observed.encoding);
  return Object.freeze({ executable, ...observed });
}
export const originalJavaUnicodeVector = 'área con espacios / 界 / 😀';
export function nativeJavaVector(encoding) {
  return javaLauncherCharset(encoding) === 'UTF-8' ? originalJavaUnicodeVector : 'área con espacios / €';
}
export function javaArgumentFile(argumentsList) {
  if (!Array.isArray(argumentsList) || argumentsList.some(value => typeof value !== 'string' || value.includes('\0') || !value.isWellFormed())) throw new Error('Invalid controlled Java arguments');
  return argumentsList.map(value => '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
    .replaceAll('\n', '\\n').replaceAll('\r', '\\r').replaceAll('\t', '\\t').replaceAll('\f', '\\f') + '"').join('\n') + '\n';
}
export function javaArgumentInvocation(executable, file, encoding) {
  strictJavaBytes(executable, encoding); strictJavaBytes(`@${file}`, encoding);
  return { executable, args: [`@${file}`] };
}
export async function writeJavaArguments(directory, argumentsList, launcher) {
  const file = await owned(path.join(directory, `java-${randomUUID()}.args`));
  const encoding = javaLauncherCharset(launcher?.encoding);
  javaArgumentInvocation(launcher.executable, file, encoding);
  for (const value of argumentsList) strictJavaBytes(value, encoding);
  const bytes = strictJavaBytes(javaArgumentFile(argumentsList), encoding);
  // All tokens/executable/@pathname validated BEFORE creating the directory, FD, control resource or target.
  await owned(directory); await mkdir(directory, { recursive: true });
  const fd = await open(file, 'wx+', 0o600);
  let identity;
  try {
    identity = await fd.stat({ bigint: true });
    await fd.writeFile(bytes); await fd.sync();
  } catch (error) { await fd.close(); throw error; }
  return { file, encoding, close: async () => {
    try {
      const current = await lstat(await owned(file), { bigint: true });
      if (current.dev !== identity.dev || current.ino !== identity.ino) throw new Error('Java argument file replaced; unknown file retained');
      // No pathname unlink race. Retain internal argfile and close only the creation FD.
    } finally { await fd.close(); }
  } };
}
