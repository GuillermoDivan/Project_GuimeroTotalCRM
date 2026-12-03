import test from 'node:test';
import assert from 'node:assert/strict';
import { capture, tapProgress } from './ci-process.mjs';

test('reports only complete test ordinals across chunks, without test data', () => {
  const observed = [];
  const progress = tapProgress(number => observed.push(number), 1);
  progress(Buffer.from('TAP version 13\nok 1 - fictitious sec'));
  assert.deepEqual(observed, []);
  progress(Buffer.from('ret\nnot ok 2 - another private value\n'));
  progress(Buffer.from('  ok 3 - nested\nok 999999999999 - private\nok 4 - out of order\n'));
  progress(Buffer.from('ok 3 - complete\n'));
  assert.deepEqual(observed, [1, 2, 3]);
  assert.ok(observed.every(Number.isSafeInteger));
});

test('a failing progress observer does not change captured output or result', async () => {
  const args = ['-e', 'process.stdout.write("ok 1 - safe\\n")'];
  const normal = await capture(process.execPath, args, process.env);
  const observed = await capture(process.execPath, args, process.env, undefined, () => { throw new Error('observer'); });
  assert.equal(normal.verified, true);
  assert.equal(observed.verified, true);
  assert.equal(observed.code, normal.code);
  assert.equal(observed.stdout, normal.stdout);
  assert.equal(observed.stderr, normal.stderr);
});

test('rejected output is never passed to the progress observer', async () => {
  let observations = 0;
  const args = ['-e', 'process.stdout.write(Buffer.from([255])); setTimeout(() => process.stdout.write("ok 1 - hidden\\n"), 30)'];
  const result = await capture(process.execPath, args, process.env, undefined, () => observations++);
  assert.equal(result.verified, false);
  assert.equal(observations, 0);
});
