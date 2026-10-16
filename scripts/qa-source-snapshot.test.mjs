import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, mkdtemp, writeFile, rm, realpath, symlink, link } from 'node:fs/promises';
import { rmSync, mkdirSync, symlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sourceSnapshotFor } from './qa-source-snapshot.mjs';
import { root as checkoutRoot, sourceSnapshot } from './qa-runtime.mjs';

const base = fileURLToPath(new URL('../reports/', import.meta.url));
const template = 'backend/.env.example';
const anchors = ['README.md', '.gitignore', 'backend/pom.xml', 'backend/mvnw', 'backend/mvnw.cmd',
  'backend/.mvn/wrapper/maven-wrapper.properties', 'backend/src/main/resources/application.properties',
  'backend/src/test/resources/application.properties', 'frontend/package.json', 'frontend/package-lock.json', 'frontend/angular.json',
  'scripts/qa.mjs', 'scripts/qa-source-snapshot.mjs', 'backend/src/main/java/Example.java', template];
const hash = value => createHash('sha256').update(value).digest('hex');
async function fixture(action) {
  const temporary = await mkdtemp(path.join(base, 'source-policy-'));
  const directory = path.join(temporary, 'copy with spaces');
  try {
    for (const file of anchors) { await mkdir(path.dirname(path.join(directory, file)), { recursive: true }); await writeFile(path.join(directory, file), 'documentary fixture\n'); }
    const root = await realpath(directory);
    const state = { names: [...anchors], stage: `100644 ${'a'.repeat(40)} 0\t${template}\0`, ignored: false, statusHook: null };
    const calls = [];
    const query = args => {
      calls.push(args);
      if (args[0] === 'rev-parse') return { status: 0, stdout: args[1] === '--show-toplevel' ? root : 'a'.repeat(40) };
      if (args[0] === 'ls-files' && args.includes('--stage')) return { status: 0, stdout: state.stage };
      if (args[0] === 'ls-files') return { status: 0, stdout: state.names.join('\0') + '\0' };
      if (args[0] === 'check-ignore') return { status: state.ignored ? 0 : 1, stdout: '' };
      if (args[0] === 'status') { state.statusHook?.(); return { status: 0, stdout: '' }; }
      throw new Error('UNEXPECTED_MOCK_GIT_QUERY');
    };
    await action({ root, temporary, state, calls, snapshot: () => sourceSnapshotFor({ checkoutRoot: root, gitQuery: query }) });
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
const rejects = (snapshot, code) => assert.rejects(snapshot, error => error.code === code
  && /^SOURCE_/.test(error.phase) && !error.message.includes('copy with spaces') && error.cause === undefined);

test('exact public tracked template is a normal hashed source and content changes alter the binding', async () => {
  await fixture(async ({ root, snapshot }) => {
    const first = await snapshot();
    const entry = first.files.find(file => file.file === template);
    assert.ok(entry && entry.sha256 === hash('documentary fixture\n'));
    await writeFile(path.join(root, template), 'changed documentary fixture\n');
    const changed = await snapshot();
    assert.ok(changed.files.some(file => file.file === template && file.sha256 === hash('changed documentary fixture\n')) && first.sha256 !== changed.sha256);
  });
});
test('private env and other example paths never acquire PUBLIC status from the filename', async () => {
  await fixture(async ({ root, state, snapshot }) => {
    for (const file of ['backend/.env', 'backend/.env.local', 'backend/.env.production', 'frontend/.env.example', 'backend/nested/.env.example']) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true }); await writeFile(path.join(root, file), 'private fixture');
      state.names = [...anchors, file]; await rejects(snapshot, 'SOURCE_PRIVATE_GENERATED_ENTRY');
    }
  });
});
test('untracked conflicted executable or linked index entries cannot bless the public template', async () => {
  await fixture(async ({ state, snapshot }) => {
    state.stage = ''; await rejects(snapshot, 'SOURCE_TEMPLATE_NOT_TRACKED');
    for (const line of [`120000 ${'a'.repeat(40)} 0\t${template}\0`, `100755 ${'a'.repeat(40)} 0\t${template}\0`,
      `100644 ${'a'.repeat(40)} 1\t${template}\0`, `100644 ${'a'.repeat(40)} 0\tfrontend/.env.example\0`]) {
      state.stage = line; await rejects(snapshot, 'SOURCE_TEMPLATE_INDEX_INVALID');
    }
  });
});
test('tracked but ignored template is rejected, not omitted or admitted by cached status', async () => {
  await fixture(async ({ state, snapshot, calls }) => {
    state.ignored = true; await rejects(snapshot, 'SOURCE_TEMPLATE_IGNORED');
    assert.ok(calls.some(args => args[0] === 'check-ignore' && args.includes('--no-index')));
  });
});
test('physical template junction/link is rejected before following its target', async () => {
  await fixture(async ({ root, temporary, snapshot }) => {
    const target = path.join(temporary, 'private-target'); await mkdir(target); await writeFile(path.join(target, 'fixture.txt'), 'private fixture');
    await rm(path.join(root, template)); await symlink(target, path.join(root, template), process.platform === 'win32' ? 'junction' : 'dir');
    await rejects(snapshot, 'SOURCE_LINK_REJECTED');
  });
});
test('tracked template cannot be a hard-link alias of a private env file', async () => {
  await fixture(async ({ root, snapshot }) => {
    const privateFile = path.join(root, 'backend', '.env'); await writeFile(privateFile, 'private fixture');
    await rm(path.join(root, template)); await link(privateFile, path.join(root, template));
    await rejects(snapshot, 'SOURCE_LINK_REJECTED');
  });
});
test('missing template anchor partial inventory and traversal are rejected without path payloads', async () => {
  await fixture(async ({ root, state, snapshot }) => {
    state.names = anchors.filter(file => file !== template); await rejects(snapshot, 'SOURCE_ANCHORS_MISSING');
    state.names = [...anchors, '../private-target']; await rejects(snapshot, 'SOURCE_PATH_INVALID');
    await writeFile(path.join(root, 'backend/src/main/java/NotListed.java'), 'public source'); state.names = [...anchors];
    await rejects(snapshot, 'SOURCE_INVENTORY_INCOMPLETE');
  });
});
test('path replacement after walking cannot turn the tracked template into a linked hash input', async () => {
  await fixture(async ({ root, temporary, state, snapshot }) => {
    const target = path.join(temporary, 'late-target'); mkdirSync(target);
    state.statusHook = () => {
      rmSync(path.join(root, template)); symlinkSync(target, path.join(root, template), process.platform === 'win32' ? 'junction' : 'dir');
    };
    await rejects(snapshot, 'SOURCE_LINK_REJECTED');
  });
});
test('a source copy without own Git cannot self-classify an env example as tracked PUBLIC', async () => {
  await fixture(async ({ root }) => {
    await rejects(() => sourceSnapshotFor({ checkoutRoot: root, gitQuery: () => ({ status: 128, stdout: '' }) }), 'SOURCE_TEMPLATE_NOT_TRACKED');
  });
});
test('tracking removal ignore change or new index object during hashing cannot bless a stale PUBLIC proof', async () => {
  for (const [mutate, code] of [
    [state => { state.stage = ''; }, 'SOURCE_TEMPLATE_NOT_TRACKED'],
    [state => { state.ignored = true; }, 'SOURCE_TEMPLATE_IGNORED'],
    [state => { state.stage = `100644 ${'b'.repeat(40)} 0\t${template}\0`; }, 'SOURCE_TEMPLATE_TRACKING_CHANGED'],
  ]) await fixture(async ({ state, snapshot }) => {
    state.statusHook = () => mutate(state); await rejects(snapshot, code);
  });
});
test('actual read-only source inventory includes the tracked public template without private-env entries', async () => {
  const snapshot = await sourceSnapshot();
  const entry = snapshot.files.find(item => item.file === template);
  assert.ok(snapshot.inventory === 'public-git-files-including-uncommitted' && entry
    && snapshot.files.some(item => item.file === 'scripts/qa-source-snapshot.mjs'));
  assert.ok(snapshot.files.every(item => !item.file.split('/').some(part => part.startsWith('.env')) || item.file === template));
  const directory = await mkdtemp(path.join(checkoutRoot, 'reports', 'source-inventory-'));
  const evidence = { scope: 'READONLY_PUBLIC_SOURCE_NOT_REAL', snapshot };
  await writeFile(path.join(directory, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ scope: evidence.scope, files: snapshot.files.length, templateIncluded: true,
    sourceSha256: snapshot.sha256, templateSha256: entry.sha256, report: path.relative(checkoutRoot, path.join(directory, 'evidence.json')).replaceAll(path.sep, '/') }));
});
