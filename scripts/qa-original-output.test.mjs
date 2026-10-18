import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { root, cache, owned, environment, Processes, OriginalOutputCapture } from './qa-runtime.mjs';
import { writeFile } from 'node:fs/promises';

test('original channels preserve split UTF8 and EOF without joining sinks', () => {
  const capture = new OriginalOutputCapture(64);
  const bytes = Buffer.from('control-界'); let decoded = '';
  for (const byte of bytes) decoded += capture.write('stdout', Buffer.from([byte]));
  decoded += capture.end('stdout');
  capture.write('stderr', Buffer.from('other')); capture.end('stderr');
  assert.ok(capture.verified() && decoded === 'control-界' && capture.text('stdout') === decoded && capture.text('stderr') === 'other');
});
test('missing EOF and malformed UTF8 cannot be interpreted as a clean capture', () => {
  const missing = new OriginalOutputCapture(); missing.write('stdout', Buffer.from('benign')); missing.end('stdout');
  assert.ok(!missing.verified()); assert.throws(() => missing.text('stderr'), /ORIGINAL_CAPTURE_NOT_COMPLETE/);
  const malformed = new OriginalOutputCapture(); malformed.write('stdout', Buffer.from([0xc3]));
  assert.throws(() => malformed.end('stdout'), /ORIGINAL_CAPTURE_UTF8_INVALID/); assert.ok(!malformed.verified());
  assert.equal(malformed.failureCode, 'OUTPUT_UTF8');
});
test('combined reservation rejects overflow irreversibly before retaining rejected bytes', () => {
  const capture = new OriginalOutputCapture(8);
  capture.write('stdout', Buffer.alloc(4)); capture.write('stderr', Buffer.alloc(4));
  assert.throws(() => capture.write('stdout', Buffer.from('x')), /ORIGINAL_CAPTURE_INCOMPLETE/);
  assert.throws(() => capture.write('stderr', Buffer.alloc(0)), /ORIGINAL_CAPTURE_INCOMPLETE/);
  assert.ok(capture.bytes === 8 && capture.failed);
  assert.equal(capture.failureCode, 'OUTPUT_LIMIT'); // The second rejection preserves the original cause.
});
test('writes after EOF fail and cannot be recovered as verified', () => {
  const capture = new OriginalOutputCapture(); capture.end('stdout'); capture.end('stderr');
  assert.ok(capture.verified()); assert.throws(() => capture.write('stdout', Buffer.from('x')), /ORIGINAL_CAPTURE_INCOMPLETE/);
  assert.ok(!capture.verified());
});
test('Processes observes original RAM before safeLine and uses its existing direct resource scope', async () => {
  const run = `raw-control-${randomUUID()}`;
  const manager = new Processes(environment(undefined, run)); const capture = new OriginalOutputCapture();
  // Canary generated only inside the child; never its literal value in argv/env/report/assertion diff.
  const script = "process.stdout.write('p'+require('node:crypto').randomUUID()+'@example.invalid');process.stderr.write('control-界')";
  const launched = await manager.start(process.execPath, ['-e', script], root, () => {}, { originalOutput: capture });
  const result = await launched.done;
  assert.ok(result.code === 0 && capture.verified() && /@example\.invalid$/.test(capture.text('stdout')));
  assert.ok(capture.text('stderr') === 'control-界' && !result.text.includes('@example.invalid'));
  const cleanup = await manager.cleanup(); assert.ok(cleanup.verified && cleanup.registeredResourcesClosed);
});
test('Processes flushes a safe EOF tail through the same captured child without a newline', async () => {
  const manager = new Processes(environment(undefined, `eof-control-${randomUUID()}`));
  const launched = await manager.start(process.execPath, ['-e', "process.stdout.write('[INFO] BUILD SUCCESS')"], root);
  const result = await launched.done;
  assert.ok(result.code === 0 && result.text === '[INFO] BUILD SUCCESS\n');
  assert.ok((await manager.cleanup()).verified);
});
test('original-output hook preserves the existing BOUND STOP CLOSED direct capability', { timeout: 20000 }, async () => {
  const manager = new Processes(environment(undefined, `bound-control-${randomUUID()}`));
  const capture = new OriginalOutputCapture(); let observedBound;
  const bound = new Promise(resolve => { observedBound = resolve; });
  const launched = await manager.start(process.execPath, [path.join(root, 'scripts', 'qa.mjs'), '--native-control-dummy', 'normal'], root,
    line => { if (line.endsWith('phase=BOUND')) observedBound(); }, { controlled: true, originalOutput: capture });
  try {
    await Promise.race([bound, launched.done.then(() => { throw new Error('BOUND_NOT_OBSERVED'); })]);
    assert.ok((await manager.cooperativeStop(launched.capability)).accepted);
    const result = await launched.done;
    assert.ok(result.code === 0 && capture.verified() && capture.text('stdout').includes('phase=CLOSED'));
  } finally {
    const cleanup = await manager.cleanup(); assert.ok(cleanup.verified && cleanup.registeredResourcesClosed);
  }
});
test('capture failure cannot promote a CLOSED prefix or invoke observers at EOF', { timeout: 20000 }, async () => {
  const run = `prefix-control-${randomUUID()}`, manager = new Processes(environment(undefined, run));
  const capture = new OriginalOutputCapture(1024); let callbacksAfterFailure = 0;
  const script = `(async () => {
    const fs = require('node:fs'), path = require('node:path');
    const { openControlReceiver } = await import('./scripts/qa-process-effects.mjs');
    const { owned } = await import('./scripts/qa-runtime.mjs');
    const env = process.env, directory = path.dirname(env.CRM_QA_STOP_FILE);
    const receiver = await openControlReceiver(env.CRM_QA_STOP_FILE, env.CRM_QA_RUN_ID, env.CRM_QA_CONTROL_RESOURCE, env.CRM_QA_CONTROL_HASH, owned);
    const line = phase => 'CRM_QA_CONTROL run=' + env.CRM_QA_RUN_ID + ' resource=' + env.CRM_QA_CONTROL_RESOURCE + ' controlHash=' + receiver.controlHash + ' receiver=' + process.pid + ' phase=' + phase;
    const pause = () => new Promise(resolve => setTimeout(resolve, 10)), deadline = Date.now() + 10000;
    const wait = async name => { while (!fs.existsSync(path.join(directory, name))) { if (await receiver.stopped()) return false; if (Date.now() > deadline) throw new Error('CONTROL_DEADLINE'); await pause(); } return true; };
    const write = (stream, text) => new Promise((resolve, reject) => stream.write(text, error => error ? reject(error) : resolve()));
    try {
      const bound = line('BOUND') + '\\n', prefix = line('CLOSED');
      await write(process.stdout, bound);
      if (!await wait('prefix-ready')) return;
      await write(process.stdout, prefix);
      await write(process.stderr, 'x'.repeat(1024 - Buffer.byteLength(bound) - Buffer.byteLength(prefix)));
      if (!await wait('suffix-ready')) return;
      await write(process.stdout, ' invalid-suffix\\n');
      while (!await receiver.stopped()) { if (Date.now() > deadline) throw new Error('STOP_DEADLINE'); await pause(); }
    } finally { await receiver.close(); }
  })().catch(() => { process.exitCode = 2; });`;
  const launched = await manager.start(process.execPath, ['-e', script], root,
    () => { if (capture.failed) callbacksAfterFailure++; }, { controlled: true, originalOutput: capture });
  // Observe a possible early rejection immediately, while retaining the original done promise.
  const done = launched.done.then(result => ({ result }), error => ({ code: error.message }));
  const wait = async predicate => {
    const deadline = Date.now() + 5000;
    while (!predicate()) {
      if (launched.child.exitCode !== null || Date.now() > deadline) throw new Error('CONTROL_PHASE_NOT_OBSERVED');
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  let outcome, cleanup;
  try {
    await wait(() => manager.resources.summary().resources[0]?.bindings === 1);
    await writeFile(await owned(path.join(cache, 'tmp', run, 'prefix-ready')), 'ready', { flag: 'wx' });
    await wait(() => capture.bytes === 1024);
    await writeFile(await owned(path.join(cache, 'tmp', run, 'suffix-ready')), 'ready', { flag: 'wx' });
    await wait(() => capture.failed);
    outcome = await done;
  } finally { cleanup = await manager.cleanup(); }
  const resource = manager.resources.summary().resources[0];
  console.log(JSON.stringify({ case: 'O1_PREFIX', captureFailed: capture.failed, bytes: capture.bytes,
    doneCode: outcome?.code ?? 'UNEXPECTED_SUCCESS', childExit: launched.child.exitCode, callbacksAfterFailure,
    bindings: resource.bindings, closures: resource.closures, exited: resource.exited, streamClosed: resource.streamClosed,
    cleanupVerified: cleanup.verified })); // Closed metadata only, never captured bytes.
  assert.ok(capture.failed && outcome?.code === 'ORIGINAL_PROCESS_CAPTURE_INCOMPLETE' && launched.child.exitCode === 0);
  assert.ok(resource.bindings === 1 && resource.exited && resource.streamClosed);
  assert.equal(callbacksAfterFailure, 0);
  assert.equal(resource.closures, 0);
  assert.equal(cleanup.registeredResourcesClosed, false);
  assert.equal(cleanup.verified, false);
});
