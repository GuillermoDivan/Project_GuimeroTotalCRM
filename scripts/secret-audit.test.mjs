import test from 'node:test';
import { Readable } from 'node:stream';
import { readFile, readdir, mkdir, writeFile, rm, symlink, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as scanner from './secret-audit-core.mjs';
import * as preparation from './ci-prepare.mjs';
import { AuditFault, safeCode, session, capture, environment, owned, verifyAssets, contentReason, engineArgs,
  projectReport, scanText, parseBatch, parseTree, resultExit, classifySynthetic, reserveReport, persist, limits,
  inventory, objectCountIssue, snapshotIssue, accountSkippedObject, tally, audit, finalizeReceipts, readReceiptOutcome } from './secret-audit-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = (ok, code = 'TEST_CONTRACT_FAILED') => { if (!ok) throw Error(code); };
// Never let assertion diffs or arbitrary harness errors serialize sensitive buffers/strings.
let completedCases = 0;
const safeTest = (name, fn) => test(name, async () => { try { await fn(); completedCases++; } catch { throw Error('TEST_FAILED_SAFE'); } });
const rejects = async (fn, code) => { let caught; try { await fn(); } catch (e) { caught = safeCode(e); } check(caught === code); };
const secret = 'synthetic-052-private-password-only';
const email = 'synthetic-052-only@example.test';
const body = 'synthetic-052-private-body-only';
const guid = '550e8400-e29b-41d4-a716-446655440052';
const sentinels = [secret, email, body, guid];
const safeBytes = bytes => check(sentinels.every(value => !bytes.includes(value)));
const ids = session();
const context = { source: 'SYNTHETIC', inputId: ids.id('test', 'input') };
const rules = new Set(['crm-smtp-password-assignment', 'crm-jwt-secret-assignment', 'crm-jwt-compact', 'jwt', 'generic-api-key']);
const rawFinding = extra => ({ RuleID: 'crm-smtp-password-assignment', Secret: 'REDACTED', StartLine: 1, EndLine: 1, StartColumn: 1, EndColumn: 12,
  File: secret, SymlinkFile: email, Description: body, Fingerprint: secret, Message: email, Author: body,
  Match: `REDACTED ${secret}`, Line: email, Fragment: { Raw: body }, Tags: [secret], Link: email, ...extra });
const report = rows => Buffer.from(JSON.stringify(rows));
const fakeEngine = (stdout, stderr = '', exit = 10) => async () => ({ stdout: Buffer.from(stdout), stderr: Buffer.from(stderr), exit, closed: true });
const object = (type, bytes) => {
  const oid = createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex');
  return { oid, type, bytes, framed: Buffer.concat([Buffer.from(`${oid} ${type} ${bytes.length}\n`), bytes, Buffer.from('\n')]) };
};

safeTest('fixed scanner profiles bind the archive, executable, Git and permissions to the platform', async () => {
  const pin = JSON.parse(await readFile(path.join(root, 'config/secret-audit/pin.json')));
  const win = scanner.scannerProfile(pin, 'win32', 'x64'), linux = scanner.scannerProfile(pin, 'linux', 'x64');
  check(win.exe === 'gitleaks.exe' && win.archiveSha256 === pin.zipSha256 && win.exeSha256 === pin.exeSha256);
  check(linux.exe === 'gitleaks' && linux.archive === 'gitleaks_8.30.1_linux_x64.tar.gz');
  check(linux.archiveSha256 === '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb');
  check(linux.exeSha256 === '88f91962aa2f93ac6ab281d553b9e125f5197bbbce38f9f2437f7299c32e5509');
  await rejects(() => scanner.scannerProfile(pin, 'linux', 'arm64'), 'UNSUPPORTED_RUNTIME');
  await rejects(() => scanner.scannerProfile(pin, 'darwin', 'x64'), 'UNSUPPORTED_RUNTIME');
  check(scanner.gitSupported('git version 2.56.1.windows.2', 'win32') && scanner.gitSupported('git version 2.56.0.windows.2', 'win32'));
  check(scanner.gitSupported('git version 2.43.0', 'linux') && !scanner.gitSupported('git version 2.43.0', 'win32'));
  check(!scanner.gitSupported('git version 2.56.1.windows.2', 'linux') && !scanner.gitSupported('git version 2.43.0-other', 'linux'));
  const dir = { mode: 0o40700, uid: 12, isDirectory: () => true };
  check(scanner.privateDirectory(dir, 12) && !scanner.privateDirectory(dir, 13));
  check(!scanner.privateDirectory({ ...dir, mode: 0o40750 }, 12) && !scanner.privateDirectory({ ...dir, isDirectory: () => false }, 12));
});

safeTest('CI preparation needs fresh successful QA plus checked Maven and browser bindings', async () => {
  const good = { verified: true, code: 0 };
  const checks = { maven: async () => true, frontend: async () => true };
  const ok = await preparation.preparedTools(good, checks);
  check(ok.maven && ok.frontend);
  for (const result of [{ verified: false, code: 0 }, { verified: true, code: 1 }]) {
    const failed = await preparation.preparedTools(result, checks);
    check(!failed.maven && !failed.frontend);
  }
  for (const field of ['maven', 'frontend']) {
    const failed = await preparation.preparedTools(good, { ...checks, [field]: async () => { throw Error('INVALID'); } });
    check(!failed[field]);
  }
});

async function contentFixture(bytes) {
  const marker = Buffer.from('synthetic-only-canary');
  const calls = [];
  const result = await scanner.scanContent(bytes, context, { exe: 'synthetic', rules }, ids, {
    run: async (_, __, { input }) => {
      check(input.length <= limits.inputBytes && !input.includes(0));
      new TextDecoder('utf-8', { fatal: true }).decode(input);
      calls.push(input.length);
      const found = input.includes(marker);
      return { closed: true, exit: found ? 10 : 0, stdout: report(found ? [rawFinding()] : []),
        stderr: Buffer.from(`12:00PM INF scanned ~${input.length} bytes (1 KB) in 1ms\n12:00PM ${found ? 'WRN leaks found: 1' : 'INF no leaks found'}\n`) };
    },
  });
  try {
    safeBytes(JSON.stringify(result));
    check(result.engineRuns === calls.length);
    return { result, calls };
  } finally { result.dispose?.(); }
}
safeTest('bounded UTF-8 windows include a split marker and preserve overlapping detections', async () => {
  const b = Buffer.from('x'.repeat(95989) + 'synthetic-only-canary' + ('á🙂'.repeat(22000)) + 'synthetic-only-canary');
  const { result, calls } = await contentFixture(b);
  check(result.completed && calls.length >= 3 && calls.reduce((s, n) => s + n, 0) > b.length);
  check(result.findings.length >= 2 && new Set(result.findings.map(f => f.detectionId)).size === result.findings.length);
});
safeTest('unreviewed media remains incomplete while both plain and wide text reach the engine', async () => {
  for (const encoding of ['utf8', 'utf16le']) {
    const b = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.alloc(100000), Buffer.from('synthetic-only-canary', encoding)]);
    const { result } = await contentFixture(b);
    check(!result.completed && result.issues.includes('BINARY_CONTENT') && result.findings.length > 0);
  }
});
safeTest('visual review binds exact image bytes and does not bypass the content scanner', async () => {
  const image = await readFile(path.join(root, 'docs/portfolio/contacto.png'));
  const original = await contentFixture(image);
  check(original.result.completed && original.calls.length > 0);
  const changed = await contentFixture(Buffer.concat([image, Buffer.from('synthetic-only-canary')]));
  check(!changed.result.completed && changed.result.findings.length > 0 && changed.result.issues.includes('BINARY_CONTENT'));
});
safeTest('encoded layers, package integrity and equality syntax preserve original and supplementary scans', async () => {
  for (const bytes of [
    Buffer.from(Buffer.from('synthetic-only-canary'.padEnd(64, 'x')).toString('base64')),
    Buffer.from(JSON.stringify({ integrity: 'sha512-' + Buffer.from('synthetic-only-canary'.padEnd(64, 'x')).toString('base64') })),
    Buffer.from([...Buffer.from('synthetic-only-canary')].map(n => '%' + n.toString(16)).join('')),
  ]) {
    const { result, calls } = await contentFixture(bytes);
    check(result.completed && result.findings.length > 0 && calls[0] === bytes.length && calls.length > 1);
  }
  const equality = Buffer.from('typeof ' + 'x'.repeat(48) + "==='function'");
  check((await contentFixture(equality)).result.completed);
  const malformed = await contentFixture(Buffer.from('x'.repeat(48) + '=='));
  check(!malformed.result.completed && malformed.result.issues.includes('ENCODED_LAYER_UNASSESSED'));
  const nested = Buffer.from(Buffer.from('QUJD'.repeat(20) + '==').toString('base64'));
  check(!(await contentFixture(nested)).result.completed);
  const archive = Buffer.alloc(64, 255);
  archive.set([80, 75, 3, 4]);
  const disguised = await contentFixture(Buffer.from(JSON.stringify({ integrity: 'sha512-' + archive.toString('base64') })));
  check(!disguised.result.completed && disguised.result.issues.includes('ARCHIVE_CONTENT'));
});
safeTest('a large archive hidden across a window boundary is rejected before scanning', async () => {
  const b = Buffer.concat([Buffer.alloc(95999, 65), Buffer.from([80, 75, 3, 4])]);
  const { result, calls } = await contentFixture(b);
  check(!result.completed && result.issues.includes('ARCHIVE_CONTENT') && !calls.length);
});

safeTest('secondary projection drops every raw matcher and metadata field', async () => {
  const bytes = report([rawFinding()]);
  const projected = projectReport(bytes, context, rules, ids);
  safeBytes(JSON.stringify(projected));
  check(projected.findings[0].secretFingerprint === null && projected.findings[0].materialFingerprint === null);
  check(projected.findings[0].classification === 'UNKNOWN' && projected.issues.length === 0);
  check(Object.keys(projected.findings[0]).length === 12);
});
safeTest('unknown rule becomes opaque enum and incomplete, never echoed', async () => {
  const projected = projectReport(report([rawFinding({ RuleID: secret })]), context, rules, ids);
  safeBytes(JSON.stringify(projected)); check(projected.issues.includes('UNKNOWN_RULE'));
  check(projected.findings[0].ruleId === 'UNKNOWN_RULE' && projected.findings[0].unknownRuleId.length === 64);
  check(resultExit(projected.issues, projected.findings) === 2);
});
safeTest('ordinal keeps detections with same coordinates distinct', async () => {
  const projected = projectReport(report([rawFinding(), rawFinding()]), context, rules, ids);
  check(projected.findings.length === 2 && projected.findings[0].detectionId !== projected.findings[1].detectionId);
});
safeTest('JSON/UTF8/redaction failures have safe codes and no raw messages', async () => {
  await rejects(() => projectReport(Buffer.from(secret), context, rules, ids), 'ENGINE_JSON_INVALID');
  await rejects(() => projectReport(Buffer.from([0xff]), context, rules, ids), 'ENGINE_JSON_INVALID');
  await rejects(() => projectReport(report([rawFinding({ Secret: secret })]), context, rules, ids), 'ENGINE_REDACTION_FAILED');
  check(safeCode(Error(secret)) === 'UNEXPECTED_FAILURE');
  safeBytes(new AuditFault(secret).message);
});
safeTest('untrusted numeric coordinates are not reflected or coerced', async () => {
  const projected = projectReport(report([rawFinding({ StartLine: secret })]), context, rules, ids);
  safeBytes(JSON.stringify(projected)); check(projected.issues.includes('ENGINE_COORDINATES_INVALID'));
  check(projected.findings[0].line === null);
});
safeTest('HMAC IDs are operation/domain specific and never a secret fingerprint', async () => {
  const other = session();
  try {
    check(ids.id('path', secret) === ids.id('path', secret));
    check(ids.id('path', secret) !== other.id('path', secret));
    check(ids.id('path', secret) !== ids.id('ref', secret));
    safeBytes(JSON.stringify({ pathId: ids.id('path', secret), refId: ids.id('ref', email) }));
  } finally { other.destroy(); }
});
safeTest('process environment excludes tool/provider/Git inherited overrides', async () => {
  process.env.GITLEAKS_CONFIG_TOML = secret; process.env.NODE_OPTIONS = secret; process.env.GIT_SSH_COMMAND = secret;
  try { const env = environment(); check(!env.GITLEAKS_CONFIG_TOML && !env.NODE_OPTIONS && !env.GIT_SSH_COMMAND); safeBytes(JSON.stringify(env)); }
  finally { delete process.env.GITLEAKS_CONFIG_TOML; delete process.env.NODE_OPTIONS; delete process.env.GIT_SSH_COMMAND; }
});
safeTest('engine flags are fixed JSON stdout and full redact with no archive/decode traversal', async () => {
  const args = engineArgs('controlled-config');
  check(args.includes('--report-format=json') && args.includes('--redact=100') && args.includes('--max-archive-depth=0') && args.includes('--max-decode-depth=0'));
  check(args[args.indexOf('--report-path') + 1] === '-' && !args.includes('--verbose') && !args.includes('--diagnostics'));
});
safeTest('archive signatures including embedded ZIP never reach scanner', async () => {
  const assets = { exe: 'unused', rules };
  let invoked = 0;
  const bytes = Buffer.concat([Buffer.from('prefix'), Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(secret)]);
  const result = await scanText(bytes, context, assets, ids, { run: async () => { invoked++; } });
  check(invoked === 0 && !result.completed && result.issues.includes('ARCHIVE_CONTENT'));
  safeBytes(JSON.stringify(result));
});
safeTest('binary/non-UTF8/oversize/encoded text remain incomplete before scanner', async () => {
  check(contentReason(Buffer.from([0, 1, 2])) === 'BINARY_CONTENT');
  check(contentReason(Buffer.from([0xff, 0xfe])) === 'UTF8_INVALID');
  check(contentReason(Buffer.alloc(limits.inputBytes + 1, 65)) === 'FILE_TOO_LARGE');
  check(contentReason(Buffer.from('%PDF-1.7')) === 'BINARY_CONTENT');
  check(contentReason(Buffer.from(Buffer.from('synthetic long encoded input '.repeat(4)).toString('base64'))) === 'ENCODED_LAYER_UNASSESSED');
});
safeTest('unknown stderr and partial diagnostics cannot be clean or leak', async () => {
  const bytes = Buffer.from('harmless');
  for (const diagnostic of [secret, `12:34AM ERR ${email}`, `12:34AM WRN partial scan ${body}`]) {
    const result = await scanText(bytes, context, { exe: 'unused', rules }, ids, { run: fakeEngine('[]', diagnostic, 0) });
    check(!result.completed && resultExit(result.issues, result.findings) === 2); safeBytes(JSON.stringify(result));
  }
});
safeTest('engine byte count detects even a silent binary skip', async () => {
  const result = await scanText(Buffer.from('harmless'), context, { exe: 'unused', rules }, ids,
    { run: fakeEngine('[]', '12:34AM INF scanned ~0 bytes (0) in 1ms\n12:34AM INF no leaks found\n', 0) });
  check(!result.completed && result.issues.includes('ENGINE_PARTIAL'));
});
safeTest('process transport captures privately, records only numeric/enum data and closes', async () => {
  const records = [];
  const result = await capture(process.execPath, ['-e', 'process.stdin.on("data",b=>{process.stdout.write(b);process.stderr.write(b)});'],
    { input: Buffer.from(secret), onRecord: r => records.push(r) });
  check(result.closed && result.stdout.toString() === secret && result.stderr.toString() === secret);
  safeBytes(JSON.stringify(records)); result.stdout.fill(0); result.stderr.fill(0);
});
safeTest('timeouts/output overflow/spawn failure close with safe failures', async () => {
  const records = [];
  await rejects(() => capture(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 100, onRecord: r => records.push(r) }), 'PROCESS_TIMEOUT');
  await rejects(() => capture(process.execPath, ['-e', 'process.stdout.write("x".repeat(10000));'], { cap: 100, onRecord: r => records.push(r) }), 'PROCESS_OUTPUT_LIMIT');
  await rejects(() => capture('crm052-nonexistent-executable', [], { onRecord: r => records.push(r) }), 'SPAWN_FAILED');
  check(records.every(r => r.closed)); safeBytes(JSON.stringify(records));
});
safeTest('cat-file parser handles binary framing and arbitrary chunk boundaries', async () => {
  const first = object('blob', Buffer.concat([Buffer.from(secret), Buffer.from([0, 10, 255])]));
  const second = object('blob', Buffer.from('merge-only synthetic blob\n'));
  const framed = Buffer.concat([first.framed, second.framed]);
  const chunks = [...framed].map(c => Buffer.from([c]));
  const seen = [];
  const counts = await parseBatch(Readable.from(chunks), [first.oid, second.oid], async item => { seen.push(item.oid); check(item.bytes.length === item.size); });
  check(counts.objects === 2 && counts.blob === 2 && seen[0] === first.oid && seen[1] === second.oid);
  safeBytes(JSON.stringify(counts));
});
safeTest('cat-file missing/truncated/corrupt/extra object frames fail closed', async () => {
  const item = object('blob', Buffer.from('synthetic payload'));
  await rejects(() => parseBatch(Readable.from([Buffer.from(`${item.oid} missing\n`)]), [item.oid], async () => {}), 'GIT_MISSING_OBJECT');
  await rejects(() => parseBatch(Readable.from([item.framed.subarray(0, -1)]), [item.oid], async () => {}), 'GIT_BATCH_INVALID');
  const corrupt = Buffer.from(item.framed); corrupt[corrupt.length - 3] ^= 1;
  await rejects(() => parseBatch(Readable.from([corrupt]), [item.oid], async () => {}), 'GIT_OBJECT_HASH_MISMATCH');
  await rejects(() => parseBatch(Readable.from([Buffer.concat([item.framed, Buffer.from('extra')])]), [item.oid], async () => {}), 'GIT_BATCH_INVALID');
});
safeTest('tree framing retains associations in memory and no path escapes are followed', async () => {
  const blob = object('blob', Buffer.from('synthetic'));
  const bytes = Buffer.concat([Buffer.from(`100644 ${secret}\0`), Buffer.from(blob.oid, 'hex')]);
  const entries = parseTree(bytes); check(entries.length === 1 && entries[0].oid === blob.oid);
  await rejects(() => parseTree(bytes.subarray(0, -1)), 'GIT_TREE_INVALID');
  await rejects(() => owned('../outside'), 'PATH_REJECTED');
  await rejects(() => owned('reports:stream'), 'PATH_REJECTED');
});
safeTest('incomplete precedes unresolved and fixture/FP never erase detections', async () => {
  const positive = Buffer.from('MAIL_PASSWORD=synthetic-value-only');
  const projected = projectReport(report([rawFinding()]), context, rules, ids);
  check(resultExit([], projected.findings) === 1);
  check(classifySynthetic(projected, positive, positive, context.inputId, 'FIXTURE'));
  check(projected.findings.length === 1 && resultExit([], projected.findings) === 0);
  check(resultExit(['GIT_SHALLOW'], projected.findings) === 2);
  const changed = Buffer.from(positive); changed[changed.length - 1] ^= 1;
  check(!classifySynthetic(projectReport(report([rawFinding()]), context, rules, ids), changed, positive, context.inputId, 'FIXTURE'));
  check(!classifySynthetic(projected, positive, positive, ids.id('other', 'origin'), 'FALSE_POSITIVE'));
});
safeTest('mocked inventory blocks shallow/promisor/replacements/alternates without scanner', async () => {
  const oid = 'a'.repeat(40);
  const mock = flag => async args => {
    const key = args.join(' ');
    if (key === '--version') return { text: process.platform === 'linux' ? 'git version 2.43.0' : 'git version 2.56.0.windows.2', exit: 0 };
    if (key === 'rev-parse --show-toplevel') return { text: root, exit: 0 };
    if (key === 'rev-parse --show-object-format') return { text: 'sha1', exit: 0 };
    if (key === 'rev-parse --is-shallow-repository') return { text: flag === 'shallow' ? 'true' : 'false', exit: 0 };
    if (args[0] === 'config') return { text: '', exit: flag === 'promisor' ? 0 : 1 };
    if (args.includes('refs/replace')) return { text: flag === 'replace' ? oid : '', exit: 0 };
    if (args[0] === 'count-objects') return { text: flag === 'alternates' ? `alternate: ${secret}` : 'count: 1', exit: 0 };
    if (key === 'rev-parse --absolute-git-dir') return { text: path.join(root, '.git'), exit: 0 };
    if (key === 'rev-parse HEAD') return { text: oid, exit: 0 };
    if (args[0] === 'for-each-ref') return { text: `refs/heads/${secret}\0${oid}\n`, exit: 0 };
    if (args[0] === 'rev-list') return { text: `${oid}\n`, exit: 0 };
    if (args.includes('--stage')) return { text: `100644 ${oid} 0\treports/tracked-ignored-fixture.json\0`, exit: 0 };
    if (args[0] === 'ls-files') return { text: 'synthetic-new-public.txt\0', exit: 0 };
    throw Error('MOCK_FAILED_SAFE');
  };
  for (const [flag, code] of [['shallow', 'GIT_SHALLOW'], ['promisor', 'GIT_PROMISOR'], ['replace', 'GIT_REPLACEMENTS'], ['alternates', 'GIT_ALTERNATES']])
    await rejects(() => inventory(() => {}, ids, mock(flag)), code);
  const snapshot = await inventory(() => {}, ids, mock('complete'));
  check(snapshot.files.includes('reports/tracked-ignored-fixture.json') && snapshot.files.includes('synthetic-new-public.txt'));
  safeBytes(JSON.stringify({ snapshotId: snapshot.signature, publicCount: snapshot.files.length }));
  check(snapshotIssue(snapshot.signature, ids.id('drift', 'changed')) === 'GIT_SNAPSHOT_CHANGED');
  check(snapshotIssue(snapshot.signature, snapshot.signature) === null);
  check(objectCountIssue(2, 1, 1, 1) === 'GIT_INVENTORY_INVALID' && objectCountIssue(2, 2, 1, 1) === null);
});
safeTest('actual own-Git reachable type inventory is readonly metadata, not a history scan', async () => {
  const listing = await capture('git', ['--no-optional-locks', 'rev-list', '--objects', '--no-object-names', '--all', 'HEAD']);
  check(listing.exit === 0 && !listing.stderr.length);
  const objects = listing.stdout.toString('utf8').trim().split(/\r?\n/);
  check(objects.every(oid => /^[a-f0-9]{40}$/.test(oid)));
  listing.stdout.fill(0); listing.stderr.fill(0);
  const checked = await capture('git', ['--no-optional-locks', 'cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'],
    { input: Buffer.from(objects.join('\n') + '\n') });
  check(checked.exit === 0 && !checked.stderr.length);
  const counts = { blob: 0, tree: 0, commit: 0, tag: 0 };
  for (const line of checked.stdout.toString('utf8').trim().split(/\r?\n/)) {
    const match = /^([a-f0-9]{40}) (blob|tree|commit|tag) ([0-9]+)$/.exec(line); check(Boolean(match)); counts[match[2]]++;
  }
  checked.stdout.fill(0); checked.stderr.fill(0);
  check(Object.values(counts).reduce((a, b) => a + b, 0) === objects.length);
  console.log(`TYPE_INVENTORY objects=${objects.length} blobs=${counts.blob} trees=${counts.tree} commits=${counts.commit} tags=${counts.tag}`);
});
safeTest('static config hashes, complete upstream IDs and reviewed derivation match pin', async () => {
  const pin = JSON.parse(await readFile(path.join(root, 'config/secret-audit/pin.json'), 'utf8'));
  const strict = await readFile(path.join(root, 'config/secret-audit/strict.toml'));
  const stdin = await readFile(path.join(root, 'config/secret-audit/stdin.toml'));
  const original = await readFile(path.join(root, 'reports/tool-cache', scanner.scannerProfile(pin).directory, 'official.toml'), 'utf8');
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  check(hash(strict) === pin.strictSha256 && hash(stdin) === pin.stdinSha256 && pin.upstreamRuleCount === 222 && pin.ruleIds.length === 225);
  check(!/^\[{1,2}(?:allowlist|rules\.allowlist)/m.test(strict.toString()) && !/^\[{1,2}(?:allowlist|rules\.allowlist)/m.test(stdin.toString()));
  const upstreamIds = [...original.matchAll(/^id = "([a-z0-9-]+)"$/gm)].map(m => m[1]);
  check(upstreamIds.every(id => pin.ruleIds.includes(id)) && !strict.toString().includes('[extend]'));
  check(pin.removedAllowlistTables === 14 && pin.broadenedContentPaths === 4);
  const stripped = original.split(/(?=^\[{1,2}(?:allowlist|rules)[^\r\n]*\r?$)/m)
    .filter(s => !/^\[allowlist\]|^\[\[rules\.allowlists\]\]/.test(s)).join('');
  check(strict.toString().startsWith(stripped));
  check(stdin.toString() === strict.toString().split(/(?=^\[\[rules\]\])/m).map(s =>
    /^regex = /m.test(s) ? s.replace(/^path = [^\r\n]*\r?\n/m, '') : s).join(''));
  check(stdin.toString().includes('id = "pkcs12-file"') && (stdin.toString().match(/^path = /gm) ?? []).length === 1);
});

let assets, destination;
safeTest('portable hash/license/version and effective report ACL are verified', async () => {
  assets = await verifyAssets();
  destination = await reserveReport(`crm052-${randomUUID()}`, () => {});
  check(assets.rules.size === 225 && destination.relative.startsWith('reports/secret-audit/'));
  await rejects(() => reserveReport(path.basename(destination.relative), () => {}), 'REPORT_RESERVATION_FAILED');
});
safeTest('real pinned engine loads strict and stdin configs with positive/negative fixtures', async () => {
  check(Boolean(assets && destination));
  const positive = Buffer.from(`MAIL_PASSWORD=${secret}\nJWT_SECRET=synthetic-jwt-key-only\n`);
  for (const variant of ['strict', 'stdin']) {
    const result = await scanText(positive, context, assets, ids, { cwd: destination.dir, variant });
    check(result.completed && result.findings.some(f => f.ruleId === 'crm-smtp-password-assignment') && result.findings.some(f => f.ruleId === 'crm-jwt-secret-assignment'));
    safeBytes(JSON.stringify(result));
  }
  const negative = await scanText(Buffer.from('a harmless local sentence\n'), context, assets, ids, { cwd: destination.dir });
  check(negative.completed && negative.findings.length === 0);
  const empty = await scanText(Buffer.alloc(0), context, assets, ids, { cwd: destination.dir });
  check(empty.completed && empty.findings.length === 0);
});
safeTest('real compact JWT and low entropy SMTP candidates remain visible', async () => {
  const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: email, exp: 1, body })).toString('base64url');
  const token = `${header}.${payload}.${Buffer.from('synthetic-only-signature').toString('base64url')}`;
  const result = await scanText(Buffer.from(`MAIL_PASSWORD=x\nAuthorization: Bearer ${token}\n`), context, assets, ids, { cwd: destination.dir });
  check(result.completed && result.findings.some(f => f.ruleId === 'crm-smtp-password-assignment') && result.findings.some(f => f.ruleId === 'crm-jwt-compact'));
  safeBytes(JSON.stringify(result)); check(!JSON.stringify(result).includes(token));
});
safeTest('real fixture/reference FP classification is exact and findings stay persisted', async () => {
  for (const [classification, bytes] of [['FIXTURE', Buffer.from(`MAIL_PASSWORD=${secret}\n`)], ['FALSE_POSITIVE', Buffer.from('JWT_SECRET=${JWT_SECRET}\n')]]) {
    const result = await scanText(bytes, context, assets, ids, { cwd: destination.dir });
    check(result.completed && result.findings.length > 0 && classifySynthetic(result, bytes, bytes, context.inputId, classification));
    check(result.findings.length > 0 && resultExit([], result.findings) === 0);
    await persist(destination.relative, 'findings.json', result.findings);
    const persisted = await readFile(path.join(destination.dir, 'findings.json'), 'utf8'); safeBytes(persisted);
    check(JSON.parse(persisted).length === result.findings.length);
  }
});
safeTest('every persisted artifact and failure path contains no raw centinels', async () => {
  const projection = projectReport(report([rawFinding()]), context, rules, ids);
  await persist(destination.relative, 'evidence.json', { schema: 1, result: 'INCOMPLETE', findings: projection.findings, issues: ['GIT_SHALLOW'] });
  await persist(destination.relative, 'summary.json', { schema: 1, result: 'INCOMPLETE', count: 1 });
  for (const file of await readdir(destination.dir)) safeBytes(await readFile(path.join(destination.dir, file), 'utf8'));
  await rejects(() => persist(destination.relative, secret, { raw: secret }), 'PERSIST_FAILED');
  const invalid = await capture(process.execPath, [path.join(root, 'scripts/secret-audit.mjs'), secret]);
  check(invalid.exit === 2); safeBytes(invalid.stdout.toString()); safeBytes(invalid.stderr.toString()); invalid.stdout.fill(0); invalid.stderr.fill(0);
});
safeTest('linked destinations are rejected without opening or deleting linked content', async () => {
  const relative = `reports/secret-audit-link-${randomUUID()}`;
  const target = path.join(root, relative);
  await symlink(destination.dir, target, 'junction');
  try { await rejects(() => owned(relative), 'LINK_REJECTED'); }
  finally { await rm(target); }
});
// Every dependency except reservation/persistence is synthetic. No real private
// inputs, history, engine, SMTP or daemon are exercised by these full-flow modes.
async function fixtureAudit(mode, scenario = 'normal', withFindings = true) {
  const pin = JSON.parse(await readFile(path.join(root, 'config/secret-audit/pin.json'), 'utf8'));
  const input = Buffer.from(withFindings ? `MAIL_PASSWORD=${secret}\n` : 'harmless fixture source\n');
  const blob = object('blob', input), tree = object('tree', Buffer.alloc(0));
  const commit = object('commit', Buffer.from(`tree ${tree.oid}\n\nsynthetic commit\n`));
  const objects = [blob, tree, commit];
  const publicFile = `public/${secret}.txt`, privateFile = `private/${email}.env`;
  let clock = 0, stop = false, checks = 0, dir, failedOnce = false;
  const notices = [];
  const services = {
    now: () => clock, isCancelled: () => stop,
    verifyAssets: async () => { if (++checks === 2 && scenario === 'after-tool') clock = limits.totalMs + 1;
      return { exe: 'SYNTHETIC_ONLY', pin, rules: new Set(pin.ruleIds) }; },
    reserveReport: async (run, record) => { dir = await reserveReport(run, record); return dir; },
    privacyProbe: async () => ({ positive: true, negative: true, redaction: true, archiveTraversal: false, decodedTraversal: false }),
    inventory: async (_, localIds) => ({ head: commit.oid, signature: localIds.id('snapshot', 'synthetic'),
      refs: [{ name: `refs/heads/${body}`, oid: commit.oid }], commits: [commit.oid], objects: objects.map(o => o.oid),
      indexed: [{ mode: '100644', stage: 0, oid: blob.oid, file: publicFile }], files: [publicFile], others: [],
      privateFiles: [privateFile], privateExcluded: { nonTargetEntries: 0, generatedRoots: 0 } }),
    sourceBytes: async () => Buffer.from(input),
    batchObjects: async (oids, onObject, record) => {
      const selected = oids.map(oid => objects.find(o => o.oid === oid)); check(selected.every(Boolean));
      return parseBatch(Readable.from(selected.map(o => o.framed)), oids, async item => {
        await onObject(item);
        if (scenario === 'process-timeout') {
          clock = limits.totalMs + 1;
          record({ label: 'GIT', durationMs: 1, exit: null, stdoutBytes: item.size, stderrBytes: 0,
            closed: true, errorCode: 'PROCESS_TIMEOUT' });
          throw new AuditFault('PROCESS_TIMEOUT');
        }
      });
    },
    scanText: async (bytes, ctx, tool, localIds) => {
      const rows = withFindings ? [rawFinding({ UUID: guid, Error: `${body}/${secret}`, Match: `${guid} ${secret}` })] : [];
      const stdout = JSON.stringify(rows);
      const stderr = `12:34AM INF scanned ~${bytes.length} bytes (${bytes.length} bytes) in 1ms\n` +
        (rows.length ? '12:34AM WRN leaks found: 1\n' : '12:34AM INF no leaks found\n');
      const result = await scanText(bytes, ctx, tool, localIds, { cwd: dir.dir, run: fakeEngine(stdout, stderr, rows.length ? 10 : 0) });
      if (scenario === 'cancel') stop = true;
      return result;
    },
    persist: async (relative, name, value) => {
      if (scenario === 'partial-findings' && name === 'findings.json' && !failedOnce) {
        failedOnce = true;
        await persist(relative, name, value.slice(0, 1));
        throw Object.assign(new Error(body), { path: secret, stderr: email });
      }
      if (scenario === 'error-poison' && name === 'summary.json' && !failedOnce) {
        failedOnce = true;
        throw Object.assign(new Error(`${secret}/${guid}`), { path: email, stderr: body, metadata: { raw: secret } });
      }
      if (scenario === 'persist' && name === 'summary.json' && !failedOnce) {
        failedOnce = true;
        // Real filesystem fault confined to this fixture's reserved run.
        await mkdir(path.join(dir.dir, name));
      }
      await persist(relative, name, value);
      if (scenario === 'after-summary' && name === 'summary.json') clock = limits.totalMs + 1;
      if (scenario === 'after-terminal' && name === 'terminal.json') clock = limits.totalMs + 1;
    }
  };
  const exit = await audit(mode, line => { if (scenario === 'final-observer-failed' && line.startsWith('SECRET_AUDIT run=')) throw Error(body);
    notices.push(line); }, services);
  input.fill(0);
  const artifacts = {};
  for (const entry of await readdir(dir.dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const bytes = await readFile(path.join(dir.dir, entry.name), 'utf8'); safeBytes(bytes);
    if (['evidence.json', 'summary.json', 'findings.json', 'terminal.json'].includes(entry.name)) artifacts[entry.name] = JSON.parse(bytes);
  }
  safeBytes(notices.join('\n'));
  return { exit, dir, artifacts, notices };
}

safeTest('oversized blob/tree/commit/tag framing counts exact skipped bytes and reason', async () => {
  const payload = Buffer.alloc(limits.objectBytes + 17, 97);
  try {
    for (const type of ['blob', 'tree', 'commit', 'tag']) {
      const oid = createHash('sha1').update(`${type} ${payload.length}\0`).update(payload).digest('hex');
      const stats = tally();
      async function* chunks() {
        yield Buffer.from(`${oid} ${type} ${payload.length}\n`);
        for (let at = 0; at < payload.length; at += 65536) yield payload.subarray(at, at + 65536);
        yield Buffer.from('\n');
      }
      const counts = await parseBatch(Readable.from(chunks()), [oid], async item => {
        check(item.bytes === null && item.size === payload.length); accountSkippedObject(stats, item);
      });
      check(stats.attempted === 1 && stats.skipped === 1 && stats.completed === 0 && stats.failed === 0);
      check(stats.bytes === payload.length && stats.reasons.FILE_TOO_LARGE === 1 && stats.skippedObjectTypes[type] === 1);
      check(counts.objects === 1 && counts.bytes === payload.length && resultExit(['FILE_TOO_LARGE'], []) === 2);
      safeBytes(JSON.stringify({ stats, counts }));
    }
  } finally { payload.fill(0); }
});

for (const mode of ['audit', 'worktree', 'history']) {
  safeTest(`synthetic full ${mode} commits only a terminal with verified dependencies`, async () => {
    const fixture = await fixtureAudit(mode, 'normal', false);
    check(fixture.exit === 0);
    const terminal = fixture.artifacts['terminal.json'];
    check(terminal.terminal && terminal.receiptState === 'COMMITTED' && terminal.exit === 0 && terminal.syntheticFixture);
    check(!(await readdir(fixture.dir.dir)).includes('pending.json'));
    for (const name of ['evidence.json', 'summary.json']) check(!fixture.artifacts[name].terminal && fixture.artifacts[name].result === 'INCOMPLETE');
    for (const [name, field] of [['findings.json', 'findingsSha256'], ['evidence.json', 'evidenceSha256'], ['summary.json', 'summarySha256']]) {
      const hash = createHash('sha256').update(await readFile(path.join(fixture.dir.dir, name))).digest('hex');
      check(terminal.dependencies[field] === hash);
    }
    check(fixture.artifacts['evidence.json'].sourceStable && fixture.artifacts['evidence.json'].gitStable);
    const accepted = await readReceiptOutcome(path.basename(fixture.dir.relative), mode, 'fixture');
    check(accepted.exit === fixture.exit && accepted.provenance === 'SYNTHETIC_FIXTURE');
    await rejects(() => readReceiptOutcome(path.basename(fixture.dir.relative), mode), 'RECEIPT_REJECTED');
  });
  safeTest(`synthetic full ${mode} cancel timeout and persistence failures preserve UNKNOWN counts`, async () => {
    for (const scenario of ['cancel', 'process-timeout', 'persist', 'error-poison', 'partial-findings']) {
      const fixture = await fixtureAudit(mode, scenario);
      check(fixture.exit === 2 && fixture.artifacts['findings.json'].length > 0);
      const terminal = fixture.artifacts['terminal.json'];
      check(terminal.result === 'INCOMPLETE' && terminal.exit === 2 && terminal.counts.unresolved >= fixture.artifacts['findings.json'].length);
      if (scenario !== 'partial-findings') check(terminal.counts.unresolved === fixture.artifacts['findings.json'].length);
      check(terminal.issues.includes(scenario === 'cancel' ? 'CANCELLED' : scenario === 'process-timeout' ? 'PROCESS_TIMEOUT' : 'PERSIST_FAILED'));
      for (const name of ['evidence.json', 'summary.json']) if (fixture.artifacts[name]) check(fixture.artifacts[name].result === 'INCOMPLETE');
      if (['persist', 'error-poison', 'partial-findings'].includes(scenario)) check(terminal.receiptState === 'FAILED' && terminal.dependencies === null);
      if (['persist', 'error-poison', 'partial-findings'].includes(scenario)) check((await readdir(fixture.dir.dir)).includes('pending.json'));
      if (scenario === 'partial-findings') check(fixture.artifacts['findings.json'].length === 1 &&
        terminal.counts.unresolved > 1 && !fixture.artifacts['evidence.json'].findingsPersisted);
      if (scenario === 'process-timeout') {
        check(!fixture.artifacts['evidence.json'].sourceStable && !fixture.artifacts['evidence.json'].gitStable);
        check(terminal.issues.includes('TOTAL_BUDGET'));
      }
      check(fixture.artifacts['findings.json'].every(f => f.classification === 'UNKNOWN'));
      if (terminal.receiptState === 'COMMITTED') check((await readReceiptOutcome(path.basename(fixture.dir.relative), mode, 'fixture')).exit === 2);
    }
  });
  safeTest(`synthetic full ${mode} catches budget expiry after verification and receipt publication`, async () => {
    for (const scenario of ['after-tool', 'after-summary', 'after-terminal']) {
      const fixture = await fixtureAudit(mode, scenario);
      const terminal = fixture.artifacts['terminal.json'];
      check(fixture.exit === 2 && terminal.exit === 2 && terminal.result === 'INCOMPLETE');
      check(terminal.issues.includes('TOTAL_BUDGET') && terminal.durationMs > limits.totalMs);
      check(terminal.counts.unresolved > 0 && fixture.artifacts['evidence.json'].result === 'INCOMPLETE');
      check(fixture.artifacts['summary.json'].result === 'INCOMPLETE');
    }
  });
}
safeTest('terminal filesystem failure invalidates prior SUCCESS evidence without clearing findings', async () => {
  const reserved = await reserveReport(`crm052-${randomUUID()}`, () => {});
  const projected = projectReport(report([rawFinding({ UUID: guid })]), context, rules, ids).findings;
  await persist(reserved.relative, 'findings.json', projected);
  await persist(reserved.relative, 'evidence.json', { schema: 1, result: 'COMPLETE_NO_UNRESOLVED_FINDINGS', findings: 0 });
  await mkdir(path.join(reserved.dir, 'terminal.json'));
  const evidence = { schema: 2, run: path.basename(reserved.relative), mode: 'audit', result: 'INCOMPLETE',
    syntheticFixture: true, scopes: {}, sourceStable: false, gitStable: false, closed: true };
  const issues = new Set(), notices = [];
  const outcome = await finalizeReceipts(reserved, evidence, projected, issues, code => { issues.add(code); notices.push(code); },
    { began: 0, now: () => 1, guard: () => {} });
  check(outcome.exit === 2 && issues.has('PERSIST_FAILED') && outcome.unresolved === 1);
  const durable = JSON.parse(await readFile(path.join(reserved.dir, 'evidence.json'), 'utf8'));
  const retained = JSON.parse(await readFile(path.join(reserved.dir, 'findings.json'), 'utf8'));
  check(durable.result === 'INCOMPLETE' && durable.receiptState === 'FAILED' && durable.findings === 1 && retained.length === 1);
  check((await readdir(reserved.dir)).includes('pending.json'));
  for (const entry of await readdir(reserved.dir, { withFileTypes: true })) if (entry.isFile()) safeBytes(await readFile(path.join(reserved.dir, entry.name), 'utf8'));
  safeBytes(notices.join('\n'));
});
safeTest('isolated cancellation closes only owned Node controls and emits no raw stderr', async () => {
  const moduleUrl = new URL('./secret-audit-core.mjs', import.meta.url).href;
  const code = `import(${JSON.stringify(moduleUrl)}).then(async m=>{setTimeout(m.cancelOwned,100);try{await m.capture(process.execPath,['-e','process.stdin.on("data",b=>process.stderr.write(b));setInterval(()=>{},1000)'],{input:Buffer.from('synthetic-child-only')});console.log('CONTROL_FAILED_SAFE')}catch(e){console.log(m.safeCode(e)==='CANCELLED'?'CANCELLED_SAFE':'CONTROL_FAILED_SAFE')}}).catch(()=>console.log('CONTROL_FAILED_SAFE'));`;
  const result = await capture(process.execPath, ['--input-type=module', '-e', code]);
  check(result.exit === 0 && result.closed && result.stdout.toString().trim() === 'CANCELLED_SAFE' && !result.stderr.length);
  safeBytes(result.stdout.toString()); result.stdout.fill(0); result.stderr.fill(0);
});

safeTest('receipt consumer rejects corruption bindings incomplete sets and fixture-as-real', async () => {
  const fixture = await fixtureAudit('audit');
  const run = path.basename(fixture.dir.relative);
  const names = ['findings.json', 'evidence.json', 'summary.json', 'terminal.json'];
  const original = Object.fromEntries(await Promise.all(names.map(async name => [name, await readFile(path.join(fixture.dir.dir, name))])));
  const restore = async () => { for (const name of names) await writeFile(path.join(fixture.dir.dir, name), original[name]);
    await rm(path.join(fixture.dir.dir, 'pending.json'), { force: true }); };
  const change = async (name, mutate, rehash = true) => {
    const value = JSON.parse(original[name]); mutate(value);
    const bytes = Buffer.from(JSON.stringify(value) + '\n'); await writeFile(path.join(fixture.dir.dir, name), bytes);
    if (rehash && name !== 'terminal.json') {
      const terminal = JSON.parse(original['terminal.json']);
      terminal.dependencies[`${name.split('.')[0]}Sha256`] = createHash('sha256').update(bytes).digest('hex');
      await writeFile(path.join(fixture.dir.dir, 'terminal.json'), JSON.stringify(terminal) + '\n');
    }
  };
  const cases = [
    () => persist(fixture.dir.relative, 'pending.json', { schema: 2 }),
    () => rm(path.join(fixture.dir.dir, 'terminal.json')),
    () => change('terminal.json', t => { t.schema = 1; }),
    () => change('evidence.json', e => { e.schema = 1; }),
    () => change('summary.json', s => { s.schema = 1; }),
    () => change('terminal.json', t => { t.receiptState = 'FAILED'; }),
    () => change('terminal.json', t => { t.terminal = false; }),
    () => change('terminal.json', t => { t.run = `crm052-${randomUUID()}`; }),
    () => change('evidence.json', e => { e.run = `crm052-${randomUUID()}`; }),
    () => change('summary.json', s => { s.mode = 'history'; }),
    () => change('terminal.json', t => { delete t.dependencies.findingsSha256; }),
    () => change('terminal.json', t => { t.dependencies.evidenceSha256 = '0'.repeat(64); }),
    () => change('findings.json', f => { f.pop(); }, false),
    () => change('findings.json', f => { f.pop(); }),
    () => change('evidence.json', e => { e.findingsPersisted = false; }),
    () => change('summary.json', s => { s.counts.unresolved++; }),
    () => change('terminal.json', t => { t.exit = 0; t.result = 'COMPLETE_NO_UNRESOLVED_FINDINGS'; }),
    () => change('terminal.json', t => { t.syntheticFixture = false; }),
    () => change('summary.json', s => { s.sourceStable = false; }),
    () => change('summary.json', s => { s.issues = ['CANCELLED']; }),
    async () => { await writeFile(path.join(fixture.dir.dir, '.terminal.json.staging.tmp'), original['terminal.json']);
      await rm(path.join(fixture.dir.dir, 'terminal.json')); },
    () => writeFile(path.join(fixture.dir.dir, 'terminal.json'), '{'),
  ];
  try {
    const accepted = await readReceiptOutcome(run, 'audit', 'fixture'); check(accepted.exit === 1 && accepted.unresolved > 0);
    await rejects(() => readReceiptOutcome(run, 'audit'), 'RECEIPT_REJECTED');
    await rejects(() => readReceiptOutcome(run, 'history', 'fixture'), 'RECEIPT_REJECTED');
    await rejects(() => readReceiptOutcome(run, 'audit', 'unsupported'), 'RECEIPT_REJECTED');
    for (const corrupt of cases) { await restore(); await corrupt();
      await rejects(() => readReceiptOutcome(run, 'audit', 'fixture'), 'RECEIPT_REJECTED'); }
    await restore();
    // Deliberately fabricated provenance only tests the reader's real branch;
    // this is NOT evidence that a real audit ran (hashes are not signatures).
    for (const name of ['evidence.json', 'summary.json', 'terminal.json']) await change(name, r => { r.syntheticFixture = false; }, false);
    const terminal = JSON.parse(await readFile(path.join(fixture.dir.dir, 'terminal.json')));
    for (const name of ['evidence.json', 'summary.json']) terminal.dependencies[`${name.split('.')[0]}Sha256`] =
      createHash('sha256').update(await readFile(path.join(fixture.dir.dir, name))).digest('hex');
    await writeFile(path.join(fixture.dir.dir, 'terminal.json'), JSON.stringify(terminal) + '\n');
    const realBranch = await readReceiptOutcome(run, 'audit'); check(realBranch.exit === 1 && realBranch.provenance === 'REAL_LOCAL_RUN');
    await rejects(() => readReceiptOutcome(run, 'audit', 'fixture'), 'RECEIPT_REJECTED');
  } finally { await restore(); }
  // Versionable export exercised in a separate Node consumer. Its process exit
  // means successful reading, not outcome.exit (which remains 1/2).
  const helper = `import {readReceiptOutcome} from ${JSON.stringify(new URL('./secret-audit-core.mjs', import.meta.url).href)};
    const a=process.argv.slice(1); try { if(a.length!==3) throw 0; const o=await readReceiptOutcome(...a);
    console.log(JSON.stringify({code:'RUN_OUTCOME',...o})); } catch { console.error('EVIDENCE_HELPER_FAILED_SAFE'); process.exitCode=2; }`;
  for (const [args, success] of [[[run, 'audit', 'fixture'], true], [[run, 'audit'], false], [[run], false]]) {
    const result = await capture(process.execPath, ['--input-type=module', '-e', helper, ...args]);
    check(result.exit === (success ? 0 : 2)); safeBytes(result.stdout.toString()); safeBytes(result.stderr.toString());
    if (success) { const output = JSON.parse(result.stdout); check(output.code === 'RUN_OUTCOME' && output.exit === 1 && output.provenance === 'SYNTHETIC_FIXTURE'); }
    else check(!result.stdout.length && result.stderr.toString().trim() === 'EVIDENCE_HELPER_FAILED_SAFE');
    result.stdout.fill(0); result.stderr.fill(0);
  }
  for (const entry of await readdir(fixture.dir.dir)) safeBytes(await readFile(path.join(fixture.dir.dir, entry), 'utf8'));
});

// These direct finalizer controls use real operation-owned storage, synthetic
// projected state and internal seams. They do not scan private inputs/history.
async function activationFixture(scenario, withFindings = true) {
  const reserved = await reserveReport(`crm052-${randomUUID()}`, () => {});
  const projected = withFindings ? projectReport(report([rawFinding()]), { source: 'PUBLIC', inputId: context.inputId }, rules, ids).findings : [];
  const scopes = { PUBLIC: tally(), PRIVATE: tally(), INDEX: tally(), HISTORY: tally() };
  scopes.PUBLIC.findings = projected.length;
  const evidence = { schema: 2, run: path.basename(reserved.relative), mode: 'audit', syntheticFixture: true,
    scopes, sourceStable: true, gitStable: true, closed: true };
  let clock = 1, stop = false, blocked = false, postCommitWrites = 0, postCommitGuards = 0, activated = false;
  const issues = new Set(), notices = [];
  const issue = code => { issues.add(code); notices.push(code); };
  const write = async (...args) => {
    if (activated) postCommitWrites++;
    if (blocked) throw Object.assign(Error(body), { path: secret, stderr: email });
    await persist(...args);
    if (scenario.startsWith('before-unlink-') && args[1] === 'terminal.json') {
      if (scenario === 'before-unlink-budget-recovery-failed') clock = limits.totalMs + 1; else stop = true;
      blocked = true;
    }
  };
  const remove = async file => {
    if (scenario === 'unlink-recovery-failed') { blocked = true; throw Error(secret); }
    if (scenario === 'unlink-failed' && path.basename(file) === 'pending.json') throw Error(secret);
    if (blocked) throw Error(email);
    await unlink(file);
    if (path.basename(file) === 'pending.json') {
      activated = true;
      if (scenario.includes('after-unlink')) { clock = limits.totalMs + 1; stop = true; blocked = true; }
    }
  };
  const outcome = await finalizeReceipts(reserved, evidence, projected, issues, issue, { began: 0, now: () => clock, write, remove,
    guard: () => { if (activated) postCommitGuards++; if (stop) throw new AuditFault('CANCELLED');
      if (clock > limits.totalMs) throw new AuditFault('TOTAL_BUDGET'); } });
  for (const entry of await readdir(reserved.dir, { withFileTypes: true })) if (entry.isFile()) safeBytes(await readFile(path.join(reserved.dir, entry.name), 'utf8'));
  safeBytes(notices.join('\n'));
  return { reserved, outcome, issues, activated, postCommitWrites, postCommitGuards };
}
safeTest('activation cutoff freezes authority despite late cancel budget and blocked recovery storage', async () => {
  for (const withFindings of [false, true]) {
    const f = await activationFixture('after-unlink-storage-blocked', withFindings);
    const accepted = await readReceiptOutcome(path.basename(f.reserved.relative), 'audit', 'fixture');
    check(f.activated && f.outcome.exit === (withFindings ? 1 : 0) && f.outcome.exit === accepted.exit && f.outcome.result === accepted.result);
    check(f.issues.size === 0 && f.postCommitWrites === 0 && f.postCommitGuards === 0);
  }
});
safeTest('unlink failure never activates and FAILED recovery preserves unresolved authority', async () => {
  const f = await activationFixture('unlink-failed');
  check(!f.activated && f.outcome.exit === 2 && f.outcome.unresolved === 1 && f.issues.has('PERSIST_FAILED'));
  check((await readdir(f.reserved.dir)).includes('pending.json'));
  const terminal = JSON.parse(await readFile(path.join(f.reserved.dir, 'terminal.json')));
  check(terminal.receiptState === 'FAILED' && terminal.exit === 2 && terminal.counts.unresolved === 1);
  await rejects(() => readReceiptOutcome(path.basename(f.reserved.relative), 'audit', 'fixture'), 'RECEIPT_REJECTED');
});
safeTest('unlink and recovery storage failures leave candidate gated and return incomplete', async () => {
  for (const scenario of ['unlink-recovery-failed', 'before-unlink-recovery-failed', 'before-unlink-budget-recovery-failed']) {
    const f = await activationFixture(scenario, false);
    check(!f.activated && f.outcome.exit === 2 && f.issues.has('PERSIST_FAILED'));
    check((await readdir(f.reserved.dir)).includes('pending.json'));
    const candidate = JSON.parse(await readFile(path.join(f.reserved.dir, 'terminal.json')));
    check(candidate.receiptState === 'COMMITTED' && candidate.exit === 0);
    await rejects(() => readReceiptOutcome(path.basename(f.reserved.relative), 'audit', 'fixture'), 'RECEIPT_REJECTED');
    if (scenario === 'before-unlink-recovery-failed') check(f.issues.has('CANCELLED'));
    if (scenario === 'before-unlink-budget-recovery-failed') check(f.issues.has('TOTAL_BUDGET'));
  }
});
safeTest('throwing final observer cannot turn activated authority into an incomplete return', async () => {
  const f = await fixtureAudit('audit', 'final-observer-failed', false);
  check(f.exit === 0 && (await readReceiptOutcome(path.basename(f.dir.relative), 'audit', 'fixture')).exit === 0);
});

safeTest('finish synthetic test run with only safe numeric evidence', async () => {
  await persist(destination.relative, 'summary.json', { schema: 1, result: 'SYNTHETIC_CONTRACT_TESTS', cases: completedCases + 1,
    realHistoryScan: false, realPrivateInputs: false, independentAcceptance: false });
  ids.destroy();
});
