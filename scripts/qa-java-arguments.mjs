import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, open, lstat } from 'node:fs/promises';
import { owned } from './qa-runtime.mjs';

export function javaArgumentFile(argumentsList) {
  if (!Array.isArray(argumentsList) || argumentsList.some(value => typeof value !== 'string' || value.includes('\0'))) throw new Error('Invalid controlled Java arguments');
  return argumentsList.map(value => '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
    .replaceAll('\n', '\\n').replaceAll('\r', '\\r').replaceAll('\t', '\\t').replaceAll('\f', '\\f') + '"').join('\n') + '\n';
}
export function javaArgumentInvocation(executable, file) {
  return { executable, args: [`@${file}`] };
}
export async function writeJavaArguments(directory, argumentsList) {
  await owned(directory); await mkdir(directory, { recursive: true });
  const file = await owned(path.join(directory, `java-${randomUUID()}.args`));
  const fd = await open(file, 'wx+', 0o600);
  let identity;
  try {
    identity = await fd.stat({ bigint: true });
    await fd.writeFile(javaArgumentFile(argumentsList)); await fd.sync();
  } catch (error) { await fd.close(); throw error; }
  return { file, close: async () => {
    try {
      const current = await lstat(await owned(file), { bigint: true });
      if (current.dev !== identity.dev || current.ino !== identity.ino) throw new Error('Java argument file replaced; unknown file retained');
      // No pathname unlink race. Retain internal argfile and close only the creation FD.
    } finally { await fd.close(); }
  } };
}
