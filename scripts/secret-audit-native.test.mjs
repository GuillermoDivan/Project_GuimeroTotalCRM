// Finite synthetic campaign. Never imports ignored helpers or scans CRM history.
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { OperationOwner, limits, serialize } from './secret-audit-operation.mjs';
import { anchors, owned, sourceBytes, verifyAssets, reserveReport, persist, session, scanText, audit, batchObjects, contentReason, readReceiptOutcome, scannerProfile } from './secret-audit-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = ok => { if (!ok) throw Error('NATIVE_CHECK_FAILED_SAFE'); };
const sha = b => createHash('sha256').update(b).digest('hex');
export async function binding(owner) {
  const rows = [];
  for (const file of anchors) { const p = await owner.read(await owned(file), { digestOnly: true, resolvePath: () => owned(file) }); rows.push({ file, sha256: p.sha256 }); }
  return { rows, sha256: sha(JSON.stringify(rows)) };
}
export async function preflight() {
  const owner = new OperationOwner();
  try {
    const p = await sourceBytes('config/secret-audit/pin.json', owner); check(sha(p) === '714f94ad49b430c1ecf312b2fd43e76d41f765d47e6fad2a89aa1644db4afdd9');
    const pin = JSON.parse(p); owner.release(p);
    const profile = scannerProfile(pin), base = `reports/tool-cache/${profile.directory}/`;
    const spec = [['config/secret-audit/pin.json', '714f94ad49b430c1ecf312b2fd43e76d41f765d47e6fad2a89aa1644db4afdd9'],
      ['config/secret-audit/strict.toml', pin.strictSha256], ['config/secret-audit/stdin.toml', pin.stdinSha256],
      ['config/secret-audit/LICENSE', pin.licenseSha256], [base + 'LICENSE', pin.licenseSha256], [base + 'official.toml', pin.officialSha256],
      [base + profile.archive, profile.archiveSha256], [base + profile.exe, profile.exeSha256]];
    const assets = [];
    for (const [file, expected] of spec) { const r = await owner.read(await owned(file), { digestOnly: true }); check(r.sha256 === expected); assets.push({ file, bytes: r.size, sha256: r.sha256 }); }
    const sum = assets.reduce((n, a) => n + a.bytes, 0);
    return { kind: 'NATIVE_PREFLIGHT_ONLY', engineCalls: 0, versionCalls: 0, assets, fourPassAssetBytes: 4 * sum,
      remainingBForAudit: limits.totalBytes - 4 * sum, binding: await binding(owner), runtime: { node: process.version, platform: process.platform, arch: process.arch } };
  } finally { owner.dispose(); }
}
function corpus(owner) {
  owner.retain(4 * 14 * limits.inputBytes);
  const smtp = 'ssssssssssssssss', key = 'fixture-jwt-key-only-052', auth = 'SyntHeticOnly9K2x4Q7z6P8m';
  const token = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"only@example.test","text":"á漢🙂","exp":1}').toString('base64url')}.${Buffer.from('synthetic-signature-only').toString('base64url')}`;
  const curl = `curl \\\n -H "Authorization: Bearer ${auth}" \\\n https://fixture.example.test/\n`, tail = '\nJWT_SECRET=edgekey123abcdef\n';
  const text = ['a harmless local sentence\n', `MAIL_PASSWORD=${smtp}\n`, `\t security.jwt.secret : ${key}\r\nJWT_SECRET=${key}`,
    `Authorization: Bearer ${token}\n`, `MAIL_PASSWORD=${smtp}\nMAIL_PASSWORD=${smtp}\n`, `MAIL_PASSWORD=${smtp}\n`, curl,
    'A'.repeat(96000 - Buffer.byteLength(tail)) + tail, '', "<?php\n'secret_key' => 'sk_ABCDEFGHIJKLMNOPQRSTUVWXYZ012'\n",
    'password = "abcdefgh12345678"\n', 'kind: Secret\ndata:\n  password: YWJjZGVmZ2hpamts\n',
    '<add key="ClearTextPassword" value="abcd1234efgh5678" />\n', `comentario á漢🙂\n${curl}`];
  const expected = [null, 'crm-smtp-password-assignment', 'crm-jwt-secret-assignment', 'crm-jwt-compact', 'crm-smtp-password-assignment',
    'crm-smtp-password-assignment', 'curl-auth-header', 'crm-jwt-secret-assignment', null, 'freemius-secret-key', 'hashicorp-tf-password', 'kubernetes-secret-yaml', 'nuget-config-password', 'curl-auth-header'];
  const lines = [[], [1], [1, 2], [1], [1, 2], [1], [1], [2], [], [2], [1], [1], [1], [2]];
  return text.map((s, i) => ({ bytes: Buffer.from(s), expected: expected[i], lines: lines[i], chunkBytes: i === 13 ? 7 : 65536 }));
}
function tuples(template) { return template.map(f => [f.ruleId, ...f.coords]); }
function multiset(rows) { const map = new Map(); for (const row of rows) { const s = JSON.stringify(row); map.set(s, (map.get(s) ?? 0) + 1); } return JSON.stringify([...map].sort()); }
function oracle(f, rows) {
  if (!f.expected) check(rows.length === 0);
  else for (const line of f.lines) check(rows.some(t => t[0] === f.expected && t[1] === line));
}
const object = (type, bytes) => ({ type, bytes, size: bytes.length, oid: createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex') });
// Generic frame server: fixture bytes arrive only through its private pipe, not argv.
const frameServer = `let b=Buffer.alloc(0),size=null,ready=false,frames=new Map();process.stdin.on('data',x=>{b=Buffer.concat([b,x]);
 if(size===null){let n=b.indexOf(10);if(n<0)return;size=Number(b.subarray(0,n).toString());b=b.subarray(n+1);}
 if(!ready){if(b.length<size)return;let p=b.subarray(0,size);b=b.subarray(size);while(p.length){let n=p.indexOf(10),h=p.subarray(0,n).toString().split(' '),len=n+1+Number(h[2])+1;frames.set(h[0],p.subarray(0,len));p=p.subarray(len);}ready=true;}
 for(let n;(n=b.indexOf(10))>=0;){let id=b.subarray(0,n).toString();b=b.subarray(n+1);let f=frames.get(id);if(!f){process.exitCode=2;return;}process.stdout.write(f);}});`;
async function fullFlow(mode, cache, input, calls) {
  const owner = new OperationOwner(); let dest; const observed = [];
  const b = object('blob', input), t = object('tree', Buffer.concat([Buffer.from('100644 same.txt\0'), Buffer.from(b.oid, 'hex')]));
  const c = object('commit', Buffer.from(`tree ${t.oid}\n\nsynthetic harmless commit\n`)), objects = [b, t, c];
  const services = { owner, cache,
    reserveReport: async (run, record) => { dest = await reserveReport(run, record); return dest; },
    inventory: async (_, ids) => ({ head: c.oid, refs: [], commits: [c.oid], objects: objects.map(x => x.oid),
      indexed: [{ mode: '100644', stage: 0, oid: b.oid, file: 'synthetic-public' }], files: ['synthetic-public'], privateFiles: ['synthetic-private'],
      others: [], privateExcluded: { nonTargetEntries: 0, generatedRoots: 0 }, signature: ids.id('snapshot', 'constant-virtual') }),
    sourceBytes: async file => {
      if (!file.startsWith('synthetic-')) return sourceBytes(file, owner);
      owner.account(input.length); const bytes = owner.buffer(input.length); input.copy(bytes); return bytes;
    },
    batchObjects: async (oids, cb, record, budget) => {
      owner.retain(65536);
      const frames = oids.map(oid => objects.find(x => x.oid === oid)).map(x => Buffer.concat([Buffer.from(`${x.oid} ${x.type} ${x.size}\n`), x.bytes, Buffer.from('\n')]));
      const framed = Buffer.concat(frames), seed = Buffer.concat([Buffer.from(`${framed.length}\n`), framed]);
      return batchObjects(oids, cb, record, budget, { exe: process.execPath, args: ['-e', frameServer], setup: (entry, o) => o.send(entry, seed, false) });
    },
    onConsume: r => observed.push({ source: r.source, tuples: tuples(r.template), bytes: r.bytes, count: r.findings.length })
  };
  // Count actual native ENGINE starts through the same production registry.
  const factory = owner.factory; owner.factory = (exe, args, opts) => {
    if (['gitleaks.exe', 'gitleaks'].includes(path.basename(exe)) && args[0] === 'stdin') check(++calls.n <= calls.max);
    return factory(exe, args, opts);
  };
  const exit = await audit(mode, () => {}, services);
  if (exit !== 1) console.error(JSON.stringify({ kind: 'NATIVE_FLOW_INCOMPLETE', run: path.basename(dest.relative), mode, cache, exit, code: owner.error }));
  check(exit === 1); const receipt = await readReceiptOutcome(path.basename(dest.relative), mode, 'fixture'); check(receipt.exit === exit);
  return { mode, cache, observed, run: receipt.run, snapshot: owner.snapshot() };
}
async function campaign() {
  const focal = process.argv.includes('--full-flow-focal');
  const owner = new OperationOwner(), ids = session(), calls = { n: 0, max: focal ? 14 : 46 }; let destination, docs;
  const report = () => {}; report.owner = owner;
  try {
    const before = await binding(owner); const toolsBefore = await verifyAssets(report);
    destination = await reserveReport(`crm052-${randomUUID()}`, report); docs = corpus(owner);
    const comparisons = [];
    for (let i = 0; !focal && i < docs.length; i++) {
      const f = docs[i], context = { source: 'SYNTHETIC', inputId: ids.id('fixture', String(i)) }; let referenceRows;
      const reference = await scanText(f.bytes, context, toolsBefore, ids, { cwd: destination.dir, owner, chunkBytes: f.chunkBytes,
        run: async (exe, args, opts) => {
          check(++calls.n <= calls.max); const response = await owner.capture(exe, args, opts);
          const release = owner.lease(8 * response.stdout.length + 32 * 1024 * 1024);
          try { const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(response.stdout));
            check(Array.isArray(raw) && raw.length <= 10000);
            referenceRows = raw.map(row => { check(toolsBefore.rules.has(row.RuleID) && row.Secret === 'REDACTED');
              const coords = [row.StartLine, row.EndLine, row.StartColumn, row.EndColumn]; check(coords.every(n => Number.isSafeInteger(n) && n >= 0)); return [row.RuleID, ...coords]; });
          } finally { release(); }
          return response;
        } });
      check(++calls.n <= calls.max);
      const integrated = await scanText(f.bytes, context, toolsBefore, ids, { cwd: destination.dir, owner, chunkBytes: f.chunkBytes });
      const actual = tuples(integrated.template); oracle(f, referenceRows); oracle(f, actual);
      check(reference.completed && integrated.completed && reference.findings.length === referenceRows.length && actual.length === referenceRows.length && multiset(actual) === multiset(referenceRows));
      comparisons.push({ document: i, bytes: f.bytes.length, rows: actual.length, equivalent: true });
    }
    check(contentReason(Buffer.alloc(96001, 65)) === 'FILE_TOO_LARGE' && contentReason(Buffer.from([80, 75, 3, 4])) === 'ARCHIVE_CONTENT');
    check(contentReason(Buffer.from([255])) === 'UTF8_INVALID' && contentReason(Buffer.from([0, 1])) === 'BINARY_CONTENT');
    check(contentReason(Buffer.from('QUJD'.repeat(20) + '==')) === 'ENCODED_LAYER_UNASSESSED');
    const toolsAfter = await verifyAssets(report), after = await binding(owner);
    check(before.sha256 === after.sha256 && JSON.stringify(toolsBefore.proofs) === JSON.stringify(toolsAfter.proofs));
    const flows = [];
    const cases = [['audit', false], ['audit', true], ['worktree', true], ...(!focal ? [['history', true]] : [])];
    for (const [mode, cache] of cases) flows.push(await fullFlow(mode, cache, docs[4].bytes, calls));
    check(calls.n === calls.max);
    check(JSON.stringify(flows[0].observed) === JSON.stringify(flows[1].observed));
    const final = await binding(owner); check(before.sha256 === final.sha256);
    const evidence = { kind: focal ? 'SYNTHETIC_INTEGRATED_CAP1_FOCAL' : 'SYNTHETIC_INTEGRATED_CAP1', realScan: false, engineCalls: calls.n, regressionEngineCallsPlannedSeparately: 7,
      before, after: final, comparisons, flows, tools: toolsAfter.proofs, ledger: owner.snapshot() };
    const encoded = serialize(owner, evidence);
    try { check(!encoded.bytes.includes('ssssssssssssssss') && !encoded.bytes.includes('fixture-jwt-key-only-052'));
      await persist(destination.relative, 'evidence.json', evidence, owner);
      console.log(JSON.stringify({ kind: evidence.kind, run: path.basename(destination.relative), engineCalls: calls.n, sourceSha256: before.sha256, evidenceSha256: encoded.sha256, bytes: encoded.bytes.length }));
    } finally { encoded.dispose(); }
  } catch (e) { console.error(`NATIVE_CAMPAIGN_INCOMPLETE code=${e instanceof Error && /^[A-Z_]+$/.test(e.message) ? e.message : 'UNEXPECTED_FAILURE'} calls=${calls.n}`); throw Error('NATIVE_FAILED_SAFE'); }
  finally { for (const f of docs ?? []) f.bytes.fill(0); ids.destroy(); owner.dispose(); }
}
if (process.argv.includes('--preflight')) console.log(JSON.stringify(await preflight()));
else test(process.argv.includes('--full-flow-focal') ? 'focal integrated cap1 native audit OFF/ON and worktree' : 'finite integrated cap1 native equivalence and four synthetic sources', campaign);
