import path from 'node:path';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { root, owned, sourceSnapshot } from './qa-runtime.mjs';

// Source-only metadata for a paused P0 phase. NEVER constructs Processes or calls runner/cleanup.
const source = await sourceSnapshot();
if (process.argv[2] === '--copy' && process.argv.length === 4) {
  const destination = await owned(path.resolve(process.argv[3]));
  if (destination === path.resolve(root) || !path.relative(root, destination).startsWith('reports' + path.sep)) throw new Error('Validation copy requires its own INREPO reports destination');
  await mkdir(await owned(path.dirname(destination)), { recursive: true });
  await mkdir(destination); // Must be NEW. Never mutate a frozen QA copy or reuse old generated state.
  for (const entry of source.files) {
    const output = await owned(path.join(destination, entry.file));
    await mkdir(await owned(path.dirname(output)), { recursive: true });
    const bytes = await readFile(await owned(path.join(root, entry.file)));
    const { createHash } = await import('node:crypto');
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error('Source changed during copy');
    await writeFile(output, bytes, { flag: 'wx' });
  }
  console.log(`Source-only fresh validation copy sha256=${source.sha256} files=${source.files.length}`);
  console.log(path.relative(root, destination));
}
const directory = await owned(path.join(root, 'reports', 'safety-snapshots', randomUUID()));
await mkdir(directory, { recursive: true });
await writeFile(await owned(path.join(directory, 'source.json')), JSON.stringify({ schema: 1, command: 'source-only-P0-phase',
  result: 'METADATA_ONLY', runnerExecution: false, cleanupExecution: false, sourceGitQueries: 'read-only', source }, null, 2) + '\n', { flag: 'wx' });
console.log(`Source-only metadata sha256=${source.sha256} files=${source.files.length} (no process runner/cleanup/suite execution)`);
console.log(path.relative(root, directory));
