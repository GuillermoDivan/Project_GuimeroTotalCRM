import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { nodeControlArguments } from './ci-validation.mjs';

test('a cooperative stalled control fails within its time limit', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'crm-node-timeout-'));
  try {
    const fixture = path.join(directory, 'stalled.test.mjs');
    await writeFile(fixture, `import test from 'node:test';\ntest('stalled', async t => { await new Promise(resolve => { const timer = setTimeout(resolve, 5000); t.signal.addEventListener('abort', () => clearTimeout(timer), { once: true }); }); });\n`);
    assert.ok(nodeControlArguments([fixture]).includes('--test-timeout=600000'));
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const args = nodeControlArguments([fixture], 100);
    args.splice(args.length - 1, 0, '--test-isolation=none');
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 3000, env });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.ok(Number.isInteger(result.status) && result.status !== 0, result.stdout + result.stderr);
    assert.match(result.stdout, /test timed out/i);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
