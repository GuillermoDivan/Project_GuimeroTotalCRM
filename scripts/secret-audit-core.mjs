import { spawn } from 'node:child_process';
import { readFile, writeFile, rename, mkdir, readdir, lstat, realpath, open, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { TextDecoder } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'config/secret-audit');
const CACHE = path.join(ROOT, 'reports/tool-cache/gitleaks/8.30.1/windows-x64');
const PIN_HASH = '714f94ad49b430c1ecf312b2fd43e76d41f765d47e6fad2a89aa1644db4afdd9';
export const limits = Object.freeze({ commandMs: 30000, engineMs: 120000, totalMs: 600000,
  outputBytes: 16 * 1024 * 1024, objectBytes: 16 * 1024 * 1024, inputBytes: 96000, totalBytes: 256 * 1024 * 1024 });
const SOURCES = new Set(['PUBLIC', 'PRIVATE', 'INDEX', 'HISTORY', 'SYNTHETIC']);
const CODES = new Set(['INVALID_MODE', 'UNSUPPORTED_RUNTIME', 'PIN_MISMATCH', 'CONFIG_MISMATCH', 'LICENSE_MISMATCH',
  'PATH_REJECTED', 'LINK_REJECTED', 'FILE_CHANGED', 'FILE_NOT_REGULAR', 'FILE_MISSING', 'FILE_TOO_LARGE',
  'DESTINATION_NOT_PRIVATE', 'DESTINATION_TRACKED', 'DESTINATION_NOT_IGNORED', 'REPORT_RESERVATION_FAILED', 'PERSIST_FAILED',
  'SPAWN_FAILED', 'PROCESS_IO_FAILED', 'PROCESS_TIMEOUT', 'PROCESS_OUTPUT_LIMIT', 'PROCESS_EXIT', 'PROCESS_CLOSURE_UNVERIFIED',
  'CANCELLED', 'TOTAL_BUDGET', 'TOTAL_BYTES_LIMIT', 'UTF8_INVALID', 'BINARY_CONTENT', 'ARCHIVE_CONTENT', 'ENCODED_LAYER_UNASSESSED',
  'ENGINE_JSON_INVALID', 'ENGINE_REDACTION_FAILED', 'ENGINE_DIAGNOSTIC_UNCLASSIFIED', 'ENGINE_PARTIAL', 'UNKNOWN_RULE',
  'ENGINE_EXIT_MISMATCH', 'ENGINE_COORDINATES_INVALID', 'PRIVACY_PROBE_FAILED', 'GIT_IDENTITY_FAILED', 'GIT_FORMAT_UNSUPPORTED',
  'GIT_INVENTORY_INVALID', 'GIT_SHALLOW', 'GIT_PROMISOR', 'GIT_REPLACEMENTS', 'GIT_GRAFTS', 'GIT_ALTERNATES',
  'GIT_SNAPSHOT_CHANGED', 'GIT_MISSING_OBJECT', 'GIT_BATCH_INVALID', 'GIT_OBJECT_HASH_MISMATCH', 'GIT_TREE_INVALID',
  'GITLINK_NOT_SCANNED', 'INDEX_UNMERGED', 'SOURCE_UNSTABLE', 'RECEIPT_REJECTED', 'UNEXPECTED_FAILURE']);
export class AuditFault extends Error { constructor(code) { super(CODES.has(code) ? code : 'UNEXPECTED_FAILURE'); this.code = this.message; } }
export const safeCode = error => error instanceof AuditFault && CODES.has(error.code) ? error.code : 'UNEXPECTED_FAILURE';
const fault = code => { throw new AuditFault(code); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const oidOK = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const children = new Set();
let cancelled = false;
export function cancelOwned() { cancelled = true; for (const child of children) child.kill(); }
const utf8 = bytes => { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { fault('UTF8_INVALID'); } };
export function session() {
  const key = randomBytes(32);
  return { id: (domain, bytes) => createHmac('sha256', key).update(`secret-audit/${domain}\0`).update(bytes).digest('hex'),
    destroy: () => key.fill(0) };
}
export function environment() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SystemRoot|WINDIR|PATH|PATHEXT|OS)$/i.test(k)));
  // Explicit process-local read-only settings; no inherited Git/provider/tool configuration.
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
  return env;
}

// Raw buffers returned here are private transport only, never process records or diagnostics.
export async function capture(executable, args, { cwd = ROOT, input, timeout = limits.commandMs,
  cap = limits.outputBytes, env = environment(), onRecord = () => {}, label = 'PROBE' } = {}) {
  const started = Date.now();
  let child;
  try { child = spawn(executable, args, { cwd, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
  catch { fault('SPAWN_FAILED'); }
  children.add(child);
  const chunks = [], errors = [];
  let outSize = 0, errSize = 0, code, closed = false, exit = null;
  const fail = reason => { code ??= reason; child.kill(); };
  const append = (list, bytes, stderr) => {
    if (stderr) errSize += bytes.length; else outSize += bytes.length;
    if (outSize + errSize > cap) { fail('PROCESS_OUTPUT_LIMIT'); return; }
    list.push(Buffer.from(bytes));
  };
  let fallback;
  const done = new Promise(resolve => {
    child.on('error', () => fail('SPAWN_FAILED'));
    child.stdout.on('data', bytes => append(chunks, bytes, false));
    child.stderr.on('data', bytes => append(errors, bytes, true));
    child.stdout.on('error', () => fail('PROCESS_IO_FAILED'));
    child.stderr.on('error', () => fail('PROCESS_IO_FAILED'));
    child.stdin.on('error', () => fail('PROCESS_IO_FAILED'));
    child.on('close', status => { closed = true; exit = status; resolve(); });
    fallback = setTimeout(() => { fail('PROCESS_TIMEOUT'); fallback = setTimeout(resolve, 5000); }, timeout);
  });
  try { child.stdin.end(input); } catch { fail('PROCESS_IO_FAILED'); }
  await done; clearTimeout(fallback);
  if (closed) children.delete(child); else code = 'PROCESS_CLOSURE_UNVERIFIED';
  if (cancelled) code = 'CANCELLED';
  const record = { label: ['GIT', 'ENGINE', 'ACL', 'VERSION', 'PROBE'].includes(label) ? label : 'PROBE',
    durationMs: Date.now() - started, exit: Number.isInteger(exit) && exit >= 0 && exit <= 255 ? exit : null,
    stdoutBytes: outSize, stderrBytes: errSize, closed, errorCode: code ?? null };
  onRecord(record);
  const stdout = Buffer.concat(chunks), stderr = Buffer.concat(errors);
  for (const chunk of [...chunks, ...errors]) chunk.fill(0);
  if (code) { stdout.fill(0); stderr.fill(0); fault(code); }
  return { stdout, stderr, exit, closed, record };
}

function relativeOK(relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || !relative ||
      relative.split(/[\\/]/).some(part => !part || part === '.' || part === '..' || /[:\x00-\x1f]/.test(part))) fault('PATH_REJECTED');
}
export async function owned(relative, root = ROOT) {
  relativeOK(relative);
  const physicalRoot = await realpath(root);
  if (physicalRoot.toLowerCase() !== path.resolve(root).toLowerCase()) fault('LINK_REJECTED');
  let current = path.parse(physicalRoot).root;
  for (const part of path.relative(current, physicalRoot).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink()) fault('LINK_REJECTED');
  }
  current = physicalRoot;
  for (const part of relative.split(/[\\/]/)) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink()) fault('LINK_REJECTED');
    if ((await realpath(current)).toLowerCase() !== current.toLowerCase()) fault('LINK_REJECTED');
  }
  return current;
}
async function present(relative) {
  try { await lstat(path.join(ROOT, relative)); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; fault('PATH_REJECTED'); }
}
async function sourceBytes(relative) {
  let handle;
  try {
    const file = await owned(relative);
    const before = await lstat(file);
    if (!before.isFile()) fault('FILE_NOT_REGULAR');
    if (before.size > limits.objectBytes) fault('FILE_TOO_LARGE');
    handle = await open(file, 'r');
    const bytes = await handle.readFile(), stat = await handle.stat(), after = await lstat(await owned(relative));
    if (stat.ino !== before.ino || stat.size !== before.size || after.ino !== before.ino || after.size !== before.size ||
        after.mtimeMs !== before.mtimeMs || bytes.length !== before.size) { bytes.fill(0); fault('FILE_CHANGED'); }
    return bytes;
  } catch (error) { if (error instanceof AuditFault) throw error; fault(error.code === 'ENOENT' ? 'FILE_MISSING' : 'PATH_REJECTED'); }
  finally { if (handle) try { await handle.close(); } catch { fault('PROCESS_CLOSURE_UNVERIFIED'); } }
}

export async function verifyAssets(onRecord = () => {}) {
  if (process.platform !== 'win32' || process.arch !== 'x64' || process.version !== 'v24.14.1') fault('UNSUPPORTED_RUNTIME');
  const pinBytes = await sourceBytes('config/secret-audit/pin.json');
  if (sha(pinBytes) !== PIN_HASH) fault('PIN_MISMATCH');
  const pin = JSON.parse(utf8(pinBytes)); pinBytes.fill(0);
  for (const [relative, expected] of [
    ['config/secret-audit/strict.toml', pin.strictSha256], ['config/secret-audit/stdin.toml', pin.stdinSha256],
    ['config/secret-audit/LICENSE', pin.licenseSha256], ['reports/tool-cache/gitleaks/8.30.1/windows-x64/LICENSE', pin.licenseSha256],
    ['reports/tool-cache/gitleaks/8.30.1/windows-x64/official.toml', pin.officialSha256],
    ['reports/tool-cache/gitleaks/8.30.1/windows-x64/gitleaks_8.30.1_windows_x64.zip', pin.zipSha256]]) {
    const bytes = await sourceBytes(relative); const matches = sha(bytes) === expected; bytes.fill(0);
    if (!matches) fault('CONFIG_MISMATCH');
  }
  // The executable exceeds the source-buffer cap; stream its digest through the file handle.
  const exe = await owned('reports/tool-cache/gitleaks/8.30.1/windows-x64/gitleaks.exe');
  const exeHash = createHash('sha256');
  const handle = await open(exe, 'r');
  try { for await (const bytes of handle.createReadStream({ autoClose: false })) { exeHash.update(bytes); bytes.fill(0); } }
  finally { await handle.close(); }
  if (exeHash.digest('hex') !== pin.exeSha256) fault('PIN_MISMATCH');
  const version = await capture(exe, ['--version'], { onRecord, label: 'VERSION' });
  const good = version.exit === 0 && utf8(version.stdout).trim() === 'gitleaks version 8.30.1' && !version.stderr.length;
  version.stdout.fill(0); version.stderr.fill(0);
  if (!good) fault('PIN_MISMATCH');
  return { pin, exe, rules: new Set(pin.ruleIds) };
}

// Content recognition is a transport guard, NOT a replacement secret detector.
export function contentReason(bytes) {
  if (bytes.length > limits.inputBytes) return 'FILE_TOO_LARGE';
  // Search throughout the buffer, not only a filename/leading magic/NUL check.
  const signatures = [Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from([0x50, 0x4b, 5, 6]), Buffer.from([0x1f, 0x8b]),
    Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]), Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]),
    Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])];
  if (signatures.some(sig => bytes.indexOf(sig) >= 0)) return 'ARCHIVE_CONTENT';
  if (bytes.subarray(257, 262).equals(Buffer.from('ustar')) || /^BZh[1-9]/.test(bytes.subarray(0, 4).toString('ascii'))) return 'ARCHIVE_CONTENT';
  if (bytes.includes(0) || bytes.some(c => c < 32 && ![9, 10, 13].includes(c)) || bytes.includes(127)) return 'BINARY_CONTENT';
  let text;
  try { text = utf8(bytes); } catch { return 'UTF8_INVALID'; }
  if (/^(?:%PDF-|MZ|SQLite format|GIF8[79]a|RIFF|\x7fELF)/.test(text)) return 'BINARY_CONTENT';
  // Encoded layers are deliberately not decoded by Gitleaks in this cut.
  // Potential encoded runs remain visible as incomplete rather than silently omitted.
  if (/(?:%[a-fA-F0-9]{2}){8,}|\b[A-Za-z0-9+/]{48,}={1,2}(?![A-Za-z0-9+/])/.test(text)) return 'ENCODED_LAYER_UNASSESSED';
  return null;
}
export function engineArgs(config) {
  return ['stdin', '--config', config, '--report-format=json', '--report-path', '-', '--redact=100', '--no-banner',
    '--no-color', '--ignore-gitleaks-allow', '--log-level=info', '--exit-code=10', '--max-decode-depth=0',
    '--max-archive-depth=0', '--max-target-megabytes=0', '--timeout=120'];
}
function diagnosticReason(bytes, exit, count, expectedBytes) {
  let lines;
  try { lines = utf8(bytes).split(/\r?\n/).filter(Boolean); } catch { return 'ENGINE_DIAGNOSTIC_UNCLASSIFIED'; }
  let scanned = false, outcome = false;
  for (const line of lines) {
    if (/partial|skipping|skipped|exceed|timeout/i.test(line)) return 'ENGINE_PARTIAL';
    // Only exact upstream messages with bounded time/count syntax; never echo the line.
    const scan = /^(?:\d{1,2}:\d{2}(?:AM|PM)|\d{2}:\d{2}:\d{2}) INF scanned ~([0-9]+) bytes \((?:0|[0-9.]+ (?:bytes|KB|MB|GB))\) in [0-9.hmsµu]+$/.exec(line);
    if (scan) { if (scanned || Number(scan[1]) !== expectedBytes) return 'ENGINE_PARTIAL'; scanned = true; continue; }
    if (/^(?:\d{1,2}:\d{2}(?:AM|PM)|\d{2}:\d{2}:\d{2}) INF no leaks found$/.test(line) && count === 0 && exit === 0) { outcome = true; continue; }
    if (/^(?:\d{1,2}:\d{2}(?:AM|PM)|\d{2}:\d{2}:\d{2}) WRN leaks found: \d+$/.test(line) && count > 0 && exit === 10 &&
        Number(line.match(/\d+$/)[0]) === count) { outcome = true; continue; }
    return 'ENGINE_DIAGNOSTIC_UNCLASSIFIED';
  }
  return scanned && outcome ? null : 'ENGINE_DIAGNOSTIC_UNCLASSIFIED';
}
export function projectReport(bytes, context, rules, ids) {
  if (!SOURCES.has(context.source) || !/^[a-f0-9]{64}$/.test(context.inputId)) fault('ENGINE_JSON_INVALID');
  let findings;
  try { findings = JSON.parse(utf8(bytes)); } catch { fault('ENGINE_JSON_INVALID'); }
  if (!Array.isArray(findings) || findings.length > 10000) fault('ENGINE_JSON_INVALID');
  const projected = [], issues = new Set();
  for (let ordinal = 0; ordinal < findings.length; ordinal++) {
    const finding = findings[ordinal];
    if (!finding || typeof finding !== 'object' || Array.isArray(finding)) fault('ENGINE_JSON_INVALID');
    const known = typeof finding.RuleID === 'string' && rules.has(finding.RuleID);
    const rule = known ? finding.RuleID : 'UNKNOWN_RULE';
    if (!known) issues.add('UNKNOWN_RULE');
    if (finding.Secret !== 'REDACTED' && !(rule === 'pkcs12-file' && finding.Secret === '')) fault('ENGINE_REDACTION_FAILED');
    const line = Number.isInteger(finding.StartLine) && finding.StartLine >= 0 && finding.StartLine <= 1000000 ? finding.StartLine : null;
    if (line === null) issues.add('ENGINE_COORDINATES_INVALID');
    // No spreads, raw metadata, secret/match/fragment, paths, refs or engine error strings.
    projected.push({ source: context.source, inputId: context.inputId,
      detectionId: ids.id('detection', `${context.source}\0${context.inputId}\0${ordinal}\0${rule}\0${line}`),
      ruleId: rule, unknownRuleId: known ? null : ids.id('unknown-rule', typeof finding.RuleID === 'string' ? finding.RuleID : 'invalid'),
      objectOid: oidOK(context.objectOid) ? context.objectOid : null, line,
      classification: 'UNKNOWN', reason: context.source === 'PRIVATE' ? 'PRIVATE_CONFIGURATION_PRESENCE_NOT_EXPOSURE' : 'REVIEW_REQUIRED', secretFingerprint: null,
      materialFingerprint: null, correlationReason: 'REDACTED_MATERIAL_NOT_AVAILABLE' });
  }
  return { findings: projected, issues: [...issues] };
}
export async function scanText(bytes, context, assets, ids, { cwd, onRecord = () => {}, run = capture, variant = 'stdin' } = {}) {
  const reason = contentReason(bytes);
  if (reason) return { findings: [], issues: [reason], completed: false, engineStarted: false };
  if (!['stdin', 'strict'].includes(variant)) fault('CONFIG_MISMATCH');
  const result = await run(assets.exe, engineArgs(path.join(CONFIG, `${variant}.toml`)),
    { cwd, input: bytes, timeout: limits.engineMs, label: 'ENGINE', onRecord });
  try {
    if (![0, 10].includes(result.exit)) fault('PROCESS_EXIT');
    const projected = projectReport(result.stdout, context, assets.rules, ids);
    const diagnostic = diagnosticReason(result.stderr, result.exit, projected.findings.length, bytes.length);
    if (diagnostic) projected.issues.push(diagnostic);
    if ((result.exit === 10) !== (projected.findings.length > 0)) projected.issues.push('ENGINE_EXIT_MISMATCH');
    return { findings: projected.findings, issues: projected.issues, completed: projected.issues.length === 0, engineStarted: true };
  } finally { result.stdout.fill(0); result.stderr.fill(0); }
}

// Only synthetic fixtures with exact input AND provenance may be classified here.
// Real audit inputs never use this function; no detection is removed.
export function classifySynthetic(result, bytes, registered, inputId, classification) {
  if (!['FIXTURE', 'FALSE_POSITIVE'].includes(classification) || !bytes.equals(registered) ||
      result.findings.some(f => f.source !== 'SYNTHETIC' || f.inputId !== inputId)) return false;
  for (const finding of result.findings) {
    finding.classification = classification;
    finding.reason = classification === 'FIXTURE' ? 'EXACT_SYNTHETIC_PROVENANCE' : 'EXACT_SYNTHETIC_REFERENCE';
  }
  return true;
}

class BytesReader {
  constructor(stream) { this.iterator = stream[Symbol.asyncIterator](); this.buffer = Buffer.alloc(0); }
  async take(n) {
    const parts = [];
    let remaining = n;
    while (remaining) {
      if (!this.buffer.length) {
        let timer;
        const next = await Promise.race([this.iterator.next(), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new AuditFault('PROCESS_TIMEOUT')), limits.commandMs); timer.unref();
        })]).finally(() => clearTimeout(timer));
        if (next.done) fault('GIT_BATCH_INVALID');
        this.buffer = next.value;
      }
      const size = Math.min(remaining, this.buffer.length);
      parts.push(Buffer.from(this.buffer.subarray(0, size)));
      this.buffer = this.buffer.subarray(size); remaining -= size;
    }
    const bytes = Buffer.concat(parts); for (const part of parts) part.fill(0); return bytes;
  }
  async line() {
    const bytes = [];
    while (bytes.length <= 128) {
      const one = await this.take(1);
      if (one[0] === 10) return Buffer.from(bytes).toString('ascii');
      bytes.push(one[0]);
    }
    fault('GIT_BATCH_INVALID');
  }
  async eof() {
    if (this.buffer.length) return false;
    return (await this.iterator.next()).done === true;
  }
}
// Exported parser is exercised with binary/chunked mock transports before real history.
export async function parseBatch(stream, requested, onObject, request = async () => {}) {
  const reader = new BytesReader(stream);
  const counts = { objects: 0, bytes: 0, blob: 0, tree: 0, commit: 0, tag: 0 };
  for (const expected of requested) {
    if (!oidOK(expected)) fault('GIT_INVENTORY_INVALID');
    await request(expected);
    const line = await reader.line();
    if (/ missing$/.test(line)) fault('GIT_MISSING_OBJECT');
    const match = /^([a-f0-9]{40}) (blob|tree|commit|tag) ([0-9]+)$/.exec(line);
    if (!match || match[1] !== expected) fault('GIT_BATCH_INVALID');
    const type = match[2], size = Number(match[3]);
    if (!Number.isSafeInteger(size) || size > limits.totalBytes || counts.bytes + size > limits.totalBytes) fault('TOTAL_BYTES_LIMIT');
    const hash = createHash('sha1').update(`${type} ${size}\0`), pieces = [];
    for (let remaining = size; remaining > 0;) {
      const bytes = await reader.take(Math.min(65536, remaining)); hash.update(bytes);
      if (size <= limits.objectBytes) pieces.push(bytes); else bytes.fill(0);
      remaining -= bytes.length;
    }
    const separator = await reader.take(1);
    if (separator[0] !== 10) fault('GIT_BATCH_INVALID');
    if (hash.digest('hex') !== expected) fault('GIT_OBJECT_HASH_MISMATCH');
    counts.objects++; counts.bytes += size; counts[type]++;
    const payload = size <= limits.objectBytes ? Buffer.concat(pieces) : null;
    for (const bytes of pieces) bytes.fill(0);
    try { await onObject({ oid: expected, type, size, bytes: payload }); }
    finally { payload?.fill(0); }
  }
  if (!(await reader.eof())) fault('GIT_BATCH_INVALID');
  return counts;
}
export function parseTree(bytes) {
  const entries = [];
  let offset = 0;
  while (offset < bytes.length) {
    const space = bytes.indexOf(32, offset), nul = bytes.indexOf(0, space + 1);
    if (space <= offset || nul < space || nul + 21 > bytes.length) fault('GIT_TREE_INVALID');
    const mode = bytes.subarray(offset, space).toString('ascii');
    if (!['40000', '100644', '100755', '120000', '160000'].includes(mode)) fault('GIT_TREE_INVALID');
    const name = utf8(bytes.subarray(space + 1, nul));
    if (!name || name === '.' || name === '..' || name.includes('/')) fault('GIT_TREE_INVALID');
    entries.push({ mode, name, oid: bytes.subarray(nul + 1, nul + 21).toString('hex') }); offset = nul + 21;
  }
  return entries;
}

const gitArgs = args => ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', ...args];
async function git(args, onRecord, allowed = [0], input) {
  const result = await capture('git', gitArgs(args), { input, onRecord, label: 'GIT' });
  if (!allowed.includes(result.exit) || result.stderr.length) {
    result.stdout.fill(0); result.stderr.fill(0); fault('PROCESS_EXIT');
  }
  result.stderr.fill(0); return { bytes: result.stdout, exit: result.exit };
}
async function queryText(args, onRecord, allowed) {
  const result = await git(args, onRecord, allowed);
  try { return { text: utf8(result.bytes), exit: result.exit }; } finally { result.bytes.fill(0); }
}
export async function inventory(onRecord, ids, query = queryText) {
  const gitVersion = (await query(['--version'], onRecord)).text.trim();
  if (gitVersion !== 'git version 2.56.0.windows.2') fault('UNSUPPORTED_RUNTIME');
  const top = (await query(['rev-parse', '--show-toplevel'], onRecord)).text.trim();
  if (path.resolve(top).toLowerCase() !== (await realpath(ROOT)).toLowerCase()) fault('GIT_IDENTITY_FAILED');
  if ((await query(['rev-parse', '--show-object-format'], onRecord)).text.trim() !== 'sha1') fault('GIT_FORMAT_UNSUPPORTED');
  if ((await query(['rev-parse', '--is-shallow-repository'], onRecord)).text.trim() !== 'false') fault('GIT_SHALLOW');
  if ((await query(['config', '--get-regexp', '^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter))$'], onRecord, [0, 1])).exit === 0) fault('GIT_PROMISOR');
  if ((await query(['for-each-ref', '--format=%(objectname)', 'refs/replace'], onRecord)).text.trim()) fault('GIT_REPLACEMENTS');
  if ((await query(['count-objects', '-v'], onRecord)).text.split(/\r?\n/).some(line => line.startsWith('alternate:'))) fault('GIT_ALTERNATES');
  const gitDir = (await query(['rev-parse', '--absolute-git-dir'], onRecord)).text.trim();
  const relativeDir = path.relative(ROOT, gitDir); await owned(relativeDir);
  if (await present(path.join(relativeDir, 'info/grafts'))) fault('GIT_GRAFTS');
  const head = (await query(['rev-parse', 'HEAD'], onRecord)).text.trim();
  if (!oidOK(head)) fault('GIT_INVENTORY_INVALID');
  const refsRaw = (await query(['for-each-ref', '--format=%(refname)%00%(objectname)'], onRecord)).text;
  const refs = refsRaw.split(/\r?\n/).filter(Boolean).map(line => {
    const at = line.lastIndexOf('\0'), oid = line.slice(at + 1);
    if (at < 1 || !oidOK(oid)) fault('GIT_INVENTORY_INVALID');
    return { name: line.slice(0, at), oid };
  });
  const commitRaw = (await query(['rev-list', '--all', 'HEAD'], onRecord)).text;
  const commits = commitRaw.split(/\r?\n/).filter(Boolean);
  const objectRaw = (await query(['rev-list', '--objects', '--no-object-names', '--all', 'HEAD', '--missing=print'], onRecord)).text;
  const objects = objectRaw.split(/\r?\n/).filter(Boolean);
  if ([...objects, ...commits].some(oid => !oidOK(oid)) || new Set(objects).size !== objects.length || new Set(commits).size !== commits.length) fault('GIT_INVENTORY_INVALID');
  const indexed = (await query(['ls-files', '--stage', '-z'], onRecord)).text.split('\0').filter(Boolean).map(line => {
    const match = /^(\d{6}) ([a-f0-9]{40}) ([0-3])\t([\s\S]+)$/.exec(line);
    if (!match) fault('GIT_INVENTORY_INVALID');
    return { mode: match[1], oid: match[2], stage: Number(match[3]), file: match[4] };
  });
  const others = (await query(['ls-files', '--others', '--exclude-standard', '-z'], onRecord)).text.split('\0').filter(Boolean);
  const files = [...new Set([...indexed.map(item => item.file), ...others])].sort();
  const privateFiles = [], privateExcluded = { nonTargetEntries: 0, generatedRoots: 0 };
  for (const relative of ['', 'backend', 'frontend', 'backend/src/main/resources']) {
    const dir = relative ? await owned(relative) : ROOT;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const target = relative === 'backend/src/main/resources' ? /^application-(?:local|dev|prod)\.(?:properties|ya?ml)$/.test(entry.name) : /^\.env(?:\..*)?$/.test(entry.name);
      if (!target) { privateExcluded.nonTargetEntries++; if (entry.isDirectory() && ['reports', 'target', 'node_modules', '.opencode', 'openspec', '.git', 'dist'].includes(entry.name)) privateExcluded.generatedRoots++; continue; }
      const file = path.posix.join(relative.replaceAll('\\', '/'), entry.name);
      if (!files.includes(file)) privateFiles.push(file);
    }
  }
  const signature = ids.id('git-snapshot', JSON.stringify({ head, refsRaw, commitRaw, objectRaw, indexed, others, privateFiles, privateExcluded }));
  return { head, refs, commits, objects, indexed, files, others, privateFiles, privateExcluded, signature,
    gitVersion: '2.56.0.windows.2' };
}

const ACL_CREATE = "$acl=New-Object System.Security.AccessControl.DirectorySecurity; $acl.SetOwner($sid); $acl.SetAccessRuleProtection($true,$false); foreach($s in @($sid.Value,'S-1-5-18','S-1-5-32-544')) { $identity=New-Object System.Security.Principal.SecurityIdentifier($s); $rule=New-Object System.Security.AccessControl.FileSystemAccessRule($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow'); $acl.AddAccessRule($rule) }; Set-Acl -LiteralPath '.' -AclObject $acl;";
const ACL_CHECK = "$actual=Get-Acl -LiteralPath '.'; $allowed=@($sid.Value,'S-1-5-18','S-1-5-32-544'); if(!$actual.AreAccessRulesProtected -or $actual.Owner -ne [System.Security.Principal.WindowsIdentity]::GetCurrent().Name) { exit 2 }; $own=$false; foreach($r in $actual.Access) { $rSid=$r.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value; if($r.AccessControlType -ne 'Allow' -or $allowed -notcontains $rSid) { exit 2 }; if($rSid -eq $sid.Value -and ($r.FileSystemRights -band [System.Security.AccessControl.FileSystemRights]::FullControl) -eq [System.Security.AccessControl.FileSystemRights]::FullControl) {$own=$true} }; if(!$own) {exit 2}; 'PRIVATE_OK'";
async function privateAcl(dir, onRecord, create) {
  const script = "$ErrorActionPreference='Stop'; try { $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; " + (create ? ACL_CREATE : '') + ACL_CHECK + " } catch { exit 2 }";
  const result = await capture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { cwd: dir, onRecord, label: 'ACL' });
  const ok = result.exit === 0 && !result.stderr.length && utf8(result.stdout).trim() === 'PRIVATE_OK';
  result.stdout.fill(0); result.stderr.fill(0);
  if (!ok) fault('DESTINATION_NOT_PRIVATE');
}
export async function reserveReport(run, onRecord) {
  if (!/^crm052-[a-f0-9-]{36}$/.test(run)) fault('REPORT_RESERVATION_FAILED');
  await owned('reports');
  for (const relative of ['reports/secret-audit', `reports/secret-audit/${run}`]) {
    const exists = await present(relative);
    if (exists && relative.endsWith(run)) fault('REPORT_RESERVATION_FAILED');
    if (!exists) await mkdir(path.join(ROOT, relative));
    await privateAcl(await owned(relative), onRecord, !exists);
  }
  const relative = `reports/secret-audit/${run}`;
  const tracked = await queryText(['ls-files', '-z', '--', relative], onRecord);
  if (tracked.text) fault('DESTINATION_TRACKED');
  const check = await queryText(['check-ignore', '-q', '--', `${relative}/summary.json`], onRecord, [0, 1]);
  if (check.exit !== 0) fault('DESTINATION_NOT_IGNORED');
  return { relative, dir: await owned(relative) };
}
export async function persist(relative, name, value) {
  if (!['evidence.json', 'findings.json', 'summary.json', 'terminal.json', 'pending.json'].includes(name)) fault('PERSIST_FAILED');
  let temporary;
  try {
    const dir = await owned(relative), target = path.join(dir, name);
    // Exclusive, operation-owned staging; failed staging never becomes a canonical receipt.
    const staging = `.${name}.${randomUUID()}.tmp`;
    temporary = `${relative}/${staging}`;
    if (await present(`${relative}/${name}`)) await owned(`${relative}/${name}`);
    await writeFile(path.join(dir, staging), receiptBytes(value), { flag: 'wx' });
    await rename(await owned(temporary), target);
    temporary = undefined;
  } catch { fault('PERSIST_FAILED'); }
  finally {
    if (temporary) try { await unlink(await owned(temporary)); } catch { /* Storage may also prevent removal; never read raw or publish staging. */ }
  }
}
const receiptBytes = value => JSON.stringify(value, null, 2) + '\n';
// Fixed local consumer; hashes bind a projected set, not authenticity or scan acceptance.
// No schema-1 conversion, raw fallback, arbitrary destination or fixture-as-real mode.
export async function readReceiptOutcome(run, mode, purpose = 'real') {
  try {
    if (!/^crm052-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(run) ||
        !['audit', 'worktree', 'history'].includes(mode) || !['real', 'fixture'].includes(purpose)) throw 0;
    const relative = `reports/secret-audit/${run}`;
    if (await present(`${relative}/pending.json`)) throw 0;
    const read = async name => {
      const file = await owned(`${relative}/${name}`), stat = await lstat(file);
      if (!stat.isFile() || stat.size > limits.outputBytes) throw 0;
      const bytes = await readFile(file);
      if (bytes.length !== stat.size || bytes.length > limits.outputBytes) throw 0;
      return bytes;
    };
    const terminalBytes = await read('terminal.json');
    const evidenceBytes = await read('evidence.json'), summaryBytes = await read('summary.json'), findingsBytes = await read('findings.json');
    const terminal = JSON.parse(utf8(terminalBytes)), evidence = JSON.parse(utf8(evidenceBytes));
    const summary = JSON.parse(utf8(summaryBytes)), findings = JSON.parse(utf8(findingsBytes));
    const require = ok => { if (!ok) throw 0; };
    const numeric = n => Number.isSafeInteger(n) && n >= 0;
    const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const receipt of [terminal, evidence, summary]) require(receipt?.schema === 2 && receipt.run === run &&
      receipt.mode === mode && receipt.syntheticFixture === (purpose === 'fixture') && numeric(receipt.durationMs));
    require(terminal.terminal === true && terminal.receiptState === 'COMMITTED');
    require(exactKeys(terminal.dependencies, ['findingsSha256', 'evidenceSha256', 'summarySha256']));
    for (const [field, bytes] of [['findingsSha256', findingsBytes], ['evidenceSha256', evidenceBytes], ['summarySha256', summaryBytes]])
      require(terminal.dependencies[field] === sha(bytes));
    for (const receipt of [evidence, summary]) require(receipt.terminal === false && receipt.receiptState === 'PENDING' && receipt.result === 'INCOMPLETE');
    require(summary.exit === 2 && evidence.findingsPersisted === true);
    require(Array.isArray(terminal.issues) && terminal.issues.every(code => CODES.has(code)) &&
      new Set(terminal.issues).size === terminal.issues.length && same(terminal.issues, evidence.issues) && same(terminal.issues, summary.issues));
    require(exactKeys(terminal.counts, ['findings', 'unresolved', 'issues']) && Object.values(terminal.counts).every(numeric) &&
      same(terminal.counts, summary.counts) && evidence.findings === terminal.counts.findings && terminal.counts.issues === terminal.issues.length);
    require(Array.isArray(findings) && findings.length === terminal.counts.findings);
    const pinBytes = await sourceBytes('config/secret-audit/pin.json');
    require(sha(pinBytes) === PIN_HASH);
    const rules = new Set(JSON.parse(utf8(pinBytes)).ruleIds); pinBytes.fill(0);
    const detectionIds = new Set(), findingCounts = { PUBLIC: 0, PRIVATE: 0, INDEX: 0, HISTORY: 0 };
    for (const f of findings) {
      require(exactKeys(f, ['source', 'inputId', 'detectionId', 'ruleId', 'unknownRuleId', 'objectOid', 'line',
        'classification', 'reason', 'secretFingerprint', 'materialFingerprint', 'correlationReason']));
      require(Object.hasOwn(findingCounts, f.source) && typeof f.inputId === 'string' && typeof f.detectionId === 'string' &&
        /^[a-f0-9]{64}$/.test(f.inputId) && /^[a-f0-9]{64}$/.test(f.detectionId) && !detectionIds.has(f.detectionId));
      detectionIds.add(f.detectionId); findingCounts[f.source]++;
      require((rules.has(f.ruleId) && f.unknownRuleId === null) ||
        (f.ruleId === 'UNKNOWN_RULE' && typeof f.unknownRuleId === 'string' && /^[a-f0-9]{64}$/.test(f.unknownRuleId) && terminal.issues.includes('UNKNOWN_RULE')));
      require((f.objectOid === null || oidOK(f.objectOid)) && (f.line === null || (numeric(f.line) && f.line <= 1000000)) &&
        f.classification === 'UNKNOWN' && ['PRIVATE_CONFIGURATION_PRESENCE_NOT_EXPOSURE', 'REVIEW_REQUIRED', 'PATH_RULE_REVIEW_REQUIRED'].includes(f.reason) &&
        f.secretFingerprint === null && f.materialFingerprint === null &&
        ['REDACTED_MATERIAL_NOT_AVAILABLE', 'PATH_ONLY_NO_SECRET_MATERIAL'].includes(f.correlationReason));
    }
    require(terminal.counts.unresolved === findings.length && same(evidence.scopes, summary.scopes) &&
      exactKeys(evidence.scopes, ['PUBLIC', 'PRIVATE', 'INDEX', 'HISTORY']));
    for (const source of Object.keys(findingCounts)) {
      const stats = evidence.scopes[source];
      require(stats && ['attempted', 'completed', 'skipped', 'failed', 'bytes', 'findings', 'engineRuns', 'reusedVerifiedInputs'].every(k => numeric(stats[k])) &&
        stats.attempted === stats.completed + stats.skipped + stats.failed && stats.findings === findingCounts[source]);
      require(stats.reasons && Object.entries(stats.reasons).every(([code, n]) => CODES.has(code) && numeric(n) && n > 0 && terminal.issues.includes(code)));
    }
    for (const field of ['sourceStable', 'gitStable', 'closed']) require(typeof terminal[field] === 'boolean' && terminal[field] === evidence[field] && terminal[field] === summary[field]);
    const exit = resultExit(terminal.issues, findings);
    require(terminal.exit === exit && terminal.result === (exit === 2 ? 'INCOMPLETE' : exit === 1 ? 'FINDINGS_UNRESOLVED' : 'COMPLETE_NO_UNRESOLVED_FINDINGS'));
    if (exit !== 2) require(terminal.sourceStable && terminal.gitStable && terminal.closed && terminal.durationMs <= limits.totalMs &&
      Object.values(evidence.scopes).every(s => s.skipped === 0 && s.failed === 0));
    // A bounded repeat detects ordinary replacement while reading; not an OS-wide lock.
    require(terminalBytes.equals(await read('terminal.json')) && !(await present(`${relative}/pending.json`)));
    return { schema: 2, run, mode, provenance: purpose === 'fixture' ? 'SYNTHETIC_FIXTURE' : 'REAL_LOCAL_RUN',
      result: terminal.result, exit, durationMs: terminal.durationMs, findings: findings.length,
      unresolved: terminal.counts.unresolved, issueCount: terminal.issues.length };
  } catch { fault('RECEIPT_REJECTED'); }
}
export function tally() { return { attempted: 0, completed: 0, skipped: 0, failed: 0, bytes: 0, findings: 0,
  engineRuns: 0, reusedVerifiedInputs: 0, skippedObjectTypes: { blob: 0, tree: 0, commit: 0, tag: 0 }, reasons: {} }; }
function addReason(stats, reason) { if (!CODES.has(reason)) reason = 'UNEXPECTED_FAILURE'; stats.reasons[reason] = (stats.reasons[reason] ?? 0) + 1; }
export function accountSkippedObject(stats, object) {
  if (object.bytes !== null || !['blob', 'tree', 'commit', 'tag'].includes(object.type) ||
      !Number.isSafeInteger(object.size) || object.size <= limits.objectBytes) fault('GIT_BATCH_INVALID');
  stats.attempted++; stats.skipped++; stats.bytes += object.size;
  stats.skippedObjectTypes[object.type]++;
  addReason(stats, 'FILE_TOO_LARGE');
}
export function resultExit(issues, findings) {
  return issues.length ? 2 : findings.some(f => !['FIXTURE', 'FALSE_POSITIVE'].includes(f.classification)) ? 1 : 0;
}
export function snapshotIssue(expected, actual) {
  return typeof expected === 'string' && /^[a-f0-9]{64}$/.test(expected) && expected === actual ? null : 'GIT_SNAPSHOT_CHANGED';
}
export function objectCountIssue(expectedObjects, actualObjects, expectedCommits, actualCommits) {
  return [expectedObjects, actualObjects, expectedCommits, actualCommits].every(n => Number.isSafeInteger(n) && n >= 0) &&
    expectedObjects === actualObjects && expectedCommits === actualCommits ? null : 'GIT_INVENTORY_INVALID';
}

// Canonical terminal.json is the only authoritative schema-2 outcome. Other
// receipts remain explicitly nonterminal/INCOMPLETE, even during successful staging.
// Inputs here are the producer's projected state, never engine output or Error objects.
export async function finalizeReceipts(destination, evidence, findings, issues, issue,
  { began, now = Date.now, guard, write = persist, remove = unlink }) {
  const count = findings.length;
  const unresolved = findings.filter(f => !['FIXTURE', 'FALSE_POSITIVE'].includes(f.classification)).length;
  let findingsPersisted = false;
  const check = () => { try { guard(); } catch (error) { issue(safeCode(error)); } };
  const update = () => {
    check(); evidence.durationMs = Math.max(0, now() - began);
    evidence.issues = [...issues]; evidence.findings = count; evidence.findingsPersisted = findingsPersisted;
    evidence.result = 'INCOMPLETE'; evidence.terminal = false; evidence.receiptState = 'PENDING';
    return { schema: 2, run: evidence.run, mode: evidence.mode, result: 'INCOMPLETE', exit: 2,
      durationMs: evidence.durationMs, terminal: false, receiptState: 'PENDING', syntheticFixture: evidence.syntheticFixture,
      counts: { findings: count, unresolved, issues: issues.size }, scopes: evidence.scopes, issues: [...issues],
      sourceStable: evidence.sourceStable, gitStable: evidence.gitStable, closed: evidence.closed };
  };
  const terminal = (state, dependencies) => {
    const exit = state === 'FAILED' ? 2 : resultExit([...issues], findings);
    return { schema: 2, run: evidence.run, mode: evidence.mode, terminal: true, receiptState: state,
      result: exit === 2 ? 'INCOMPLETE' : exit === 1 ? 'FINDINGS_UNRESOLVED' : 'COMPLETE_NO_UNRESOLVED_FINDINGS',
      exit, durationMs: Math.max(0, now() - began), syntheticFixture: evidence.syntheticFixture,
      counts: { findings: count, unresolved, issues: issues.size }, issues: [...issues], dependencies,
      sourceStable: evidence.sourceStable, gitStable: evidence.gitStable, closed: evidence.closed };
  };
  let summary = update(), committed, failed = false, durationMs = evidence.durationMs;
  try {
    if (!destination) fault('PERSIST_FAILED');
    await write(destination.relative, 'pending.json', { schema: 2, run: evidence.run, mode: evidence.mode,
      terminal: false, receiptState: 'PENDING', result: 'INCOMPLETE', exit: 2 }); check();
    await write(destination.relative, 'findings.json', findings); findingsPersisted = true; check();
    summary = update();
    // One shared issue snapshot for all dependencies. A newly observed issue
    // during publication fails preparation; no unbounded check/rewrite chain.
    const preparedIssues = [...issues];
    await write(destination.relative, 'evidence.json', evidence); check();
    await write(destination.relative, 'summary.json', summary); check();
    const dependencies = { findingsSha256: sha(receiptBytes(findings)),
      evidenceSha256: sha(await readFile(await owned(`${destination.relative}/evidence.json`))),
      summarySha256: sha(await readFile(await owned(`${destination.relative}/summary.json`))) };
    check();
    committed = terminal('COMMITTED', dependencies);
    await write(destination.relative, 'terminal.json', committed);
    const marker = await owned(`${destination.relative}/pending.json`);
    check(); durationMs = Math.max(0, now() - began);
    if (durationMs > limits.totalMs) issue('TOTAL_BUDGET');
    if (issues.size !== preparedIssues.length || committed.durationMs > limits.totalMs) failed = true;
    if (!failed) {
      // Single namespace commit point. The preceding synchronous observation
      // is the cancel/budget cutoff. No guard/recovery may revoke after success:
      // a late signal or slow unlink cannot make return contradict authority.
      await remove(marker);
    }
  } catch { issue('PERSIST_FAILED'); failed = true; }
  if (failed) {
    // No rewrite of findings: retain every projected UNKNOWN, even if only a
    // prefix of the receipt set is durable. Recovery is bounded and best effort.
    summary = update(); evidence.receiptState = 'FAILED'; summary.receiptState = 'FAILED';
    committed = terminal('FAILED', null);
    if (destination) {
      try { await write(destination.relative, 'pending.json', { schema: 2, run: evidence.run, mode: evidence.mode,
        terminal: false, receiptState: 'FAILED', result: 'INCOMPLETE', exit: 2 }); } catch { issue('PERSIST_FAILED'); }
      // Preparation/unlink failed: marker has not been successfully removed.
      try { if (await present(`${destination.relative}/terminal.json`)) await remove(await owned(`${destination.relative}/terminal.json`)); }
      catch { issue('PERSIST_FAILED'); }
      for (const name of ['evidence.json', 'summary.json', 'terminal.json']) {
        summary = update(); evidence.receiptState = 'FAILED'; summary.receiptState = 'FAILED';
        committed = terminal('FAILED', null);
        const value = name === 'evidence.json' ? evidence : name === 'summary.json' ? summary : committed;
        try { await write(destination.relative, name, value); } catch { issue('PERSIST_FAILED'); }
      }
      durationMs = Math.max(0, now() - began);
    }
  }
  // Activated outcome is frozen. Failed preparation never inherits a candidate.
  return { exit: failed ? 2 : committed.exit, result: failed ? 'INCOMPLETE' : committed.result,
    findings: count, unresolved, durationMs };
}

async function batchObjects(oids, onObject, onRecord, budget) {
  if (!oids.length) return { objects: 0, bytes: 0, blob: 0, tree: 0, commit: 0, tag: 0 };
  const child = spawn('git', gitArgs(['cat-file', '--batch']), { cwd: ROOT, env: environment(), shell: false,
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  children.add(child);
  const began = Date.now();
  let stderrBytes = 0, errorCode, closed = false, exit = null;
  child.stderr.on('data', bytes => { stderrBytes += bytes.length; if (stderrBytes) errorCode = 'PROCESS_IO_FAILED'; });
  child.on('error', () => { errorCode = 'SPAWN_FAILED'; });
  child.stdin.on('error', () => { errorCode = 'PROCESS_IO_FAILED'; });
  const closing = new Promise(resolve => child.on('close', code => { exit = code; closed = true; resolve(); }));
  const timer = setTimeout(() => { errorCode = 'PROCESS_TIMEOUT'; child.kill(); }, budget);
  let counts;
  try {
    counts = await parseBatch(child.stdout, oids, onObject, async oid => {
      if (cancelled) fault('CANCELLED'); if (errorCode) fault(errorCode);
      child.stdin.write(oid + '\n'); if (oid === oids.at(-1)) child.stdin.end();
    });
  } catch (error) { errorCode ??= safeCode(error); child.kill(); }
  await Promise.race([closing, new Promise(resolve => { const t = setTimeout(resolve, 5000); t.unref(); })]);
  clearTimeout(timer);
  if (closed) children.delete(child); else errorCode = 'PROCESS_CLOSURE_UNVERIFIED';
  onRecord({ label: 'GIT', durationMs: Date.now() - began, exit: Number.isInteger(exit) ? exit : null,
    stdoutBytes: counts?.bytes ?? null, stderrBytes, closed, errorCode: errorCode ?? null });
  if (errorCode) fault(errorCode); if (exit !== 0) fault('PROCESS_EXIT');
  return counts;
}

async function privacyProbe(assets, ids, dir, onRecord) {
  const positive = Buffer.from('MAIL_PASSWORD=synthetic-only-052\nJWT_SECRET=synthetic-only-jwt-052\n');
  const negative = Buffer.from('a harmless local sentence\n');
  try {
    const first = await scanText(positive, { source: 'SYNTHETIC', inputId: ids.id('probe', 'positive') }, assets, ids, { cwd: dir, onRecord });
    const second = await scanText(negative, { source: 'SYNTHETIC', inputId: ids.id('probe', 'negative') }, assets, ids, { cwd: dir, onRecord });
    if (!first.completed || !first.findings.some(f => f.ruleId === 'crm-smtp-password-assignment') ||
        !first.findings.some(f => f.ruleId === 'crm-jwt-secret-assignment') || !second.completed || second.findings.length ||
        JSON.stringify(first).includes('synthetic-only')) fault('PRIVACY_PROBE_FAILED');
    return { positive: true, negative: true, redaction: true, archiveTraversal: false, decodedTraversal: false };
  } finally { positive.fill(0); negative.fill(0); }
}

export async function audit(mode, notify = line => process.stderr.write(line + '\n'), services = {}) {
  // Internal function seams for bounded synthetic full-flow tests, not CLI flags.
  const io = { now: Date.now, isCancelled: () => cancelled, verifyAssets, reserveReport, privacyProbe,
    inventory, sourceBytes, batchObjects, scanText, persist, remove: unlink, ...services };
  const ids = session(), run = `crm052-${randomUUID()}`, began = io.now();
  const findings = [], issues = new Set(), records = [], beforeFiles = new Map(), trees = new Map(), commitTrees = new Map(), engineCache = new Map();
  const scopes = { PUBLIC: tally(), PRIVATE: tally(), INDEX: tally(), HISTORY: tally() };
  const evidence = { schema: 2, run, mode: ['audit', 'worktree', 'history'].includes(mode) ? mode : 'INVALID',
    startedAt: new Date().toISOString(), result: 'INCOMPLETE', limits, scopes, commands: records, findings: 0,
    sourceStable: false, gitStable: false, closed: false, issues: [], terminal: false, receiptState: 'PENDING',
    findingsPersisted: false, syntheticFixture: Object.keys(services).length > 0 };
  let destination, assets, before, historyCounts, indexCounts, privacy;
  let expectedSourceCount = 0;
  const onRecord = record => { records.push(record); if (record.errorCode) notify(`SECRET_AUDIT code=${record.errorCode} impact=INCOMPLETE alternative=TECHNICAL_REVIEW_NO_RAW`); };
  const issue = reason => { const code = CODES.has(reason) ? reason : 'UNEXPECTED_FAILURE';
    if (!issues.has(code)) notify(`SECRET_AUDIT code=${code} impact=INCOMPLETE alternative=TECHNICAL_REVIEW_NO_RAW`); issues.add(code); };
  const guard = () => { if (io.isCancelled()) fault('CANCELLED'); if (io.now() - began > limits.totalMs) fault('TOTAL_BUDGET'); };
  const skipObject = (source, object) => {
    accountSkippedObject(scopes[source], object); issue('FILE_TOO_LARGE');
    if (Object.values(scopes).reduce((sum, stats) => sum + stats.bytes, 0) > limits.totalBytes) fault('TOTAL_BYTES_LIMIT');
  };
  const announced = new Set();
  const consume = async (source, input, label, oid) => {
    guard(); const stats = scopes[source]; stats.attempted++; stats.bytes += input.length;
    if (Object.values(scopes).reduce((n, s) => n + s.bytes, 0) > limits.totalBytes) fault('TOTAL_BYTES_LIMIT');
    const context = { source, inputId: ids.id('input', `${source}\0${label}`), objectOid: oid };
    try {
      // Exact byte-content reuse within this operation, not secret correlation.
      // Rebuild occurrence IDs for each source/oid/path, retaining all associations.
      const cacheId = ids.id('engine-input', input);
      let result;
      if (engineCache.has(cacheId)) {
        const cached = engineCache.get(cacheId); stats.reusedVerifiedInputs++;
        result = { completed: true, issues: [], findings: cached.map((f, ordinal) => ({ source, inputId: context.inputId,
          detectionId: ids.id('detection', `${source}\0${context.inputId}\0${ordinal}\0${f.ruleId}\0${f.line}`),
          ruleId: f.ruleId, unknownRuleId: null, objectOid: oidOK(oid) ? oid : null, line: f.line, classification: 'UNKNOWN',
          reason: source === 'PRIVATE' ? 'PRIVATE_CONFIGURATION_PRESENCE_NOT_EXPOSURE' : 'REVIEW_REQUIRED',
          secretFingerprint: null, materialFingerprint: null, correlationReason: 'REDACTED_MATERIAL_NOT_AVAILABLE' })) };
      } else {
        result = await io.scanText(input, context, assets, ids, { cwd: destination.dir, onRecord });
        if (result.engineStarted) stats.engineRuns++;
        if (result.completed) engineCache.set(cacheId, result.findings.map(f => ({ ruleId: f.ruleId, line: f.line })));
      }
      if (result.completed) stats.completed++; else stats.skipped++;
      for (const reason of result.issues) { addReason(stats, reason); issue(reason); }
      stats.findings += result.findings.length; findings.push(...result.findings);
      if (result.findings.length && !announced.has(source)) {
        announced.add(source); notify(`SECRET_AUDIT code=${source === 'PRIVATE' ? 'PRIVATE_CONFIGURATION_REVIEW' : 'POTENTIAL_EXPOSURE_REVIEW'} scope=${source} classification=UNKNOWN cause=DETECTOR_MATCH impact=${source === 'PRIVATE' ? 'PRIVATE_PRESENCE_NOT_EXPOSURE_PROOF' : 'POTENTIAL_PUBLIC_CONTENT_NOT_CONFIRMED'} alternative=REVIEW_WITHOUT_REMEDIATION`);
      }
    } catch (error) { stats.failed++; const code = safeCode(error); addReason(stats, code); issue(code); }
  };
  const pathFinding = (source, file, oid) => {
    if (!/\.(?:p12|pfx)$/i.test(file)) return;
    const inputId = ids.id('path', `${source}\0${file}`);
    findings.push({ source, inputId, detectionId: ids.id('path-detection', `${source}\0${file}\0${oid ?? ''}`),
      ruleId: 'pkcs12-file', unknownRuleId: null, objectOid: oidOK(oid) ? oid : null, line: null,
      classification: 'UNKNOWN', reason: 'PATH_RULE_REVIEW_REQUIRED', materialFingerprint: null, secretFingerprint: null,
      correlationReason: 'PATH_ONLY_NO_SECRET_MATERIAL' });
    scopes[source].findings++; issue('BINARY_CONTENT');
    if (!announced.has(source)) { announced.add(source); notify(`SECRET_AUDIT code=POTENTIAL_SECRET_REVIEW scope=${source} classification=UNKNOWN`); }
  };
  try {
    if (!['audit', 'worktree', 'history'].includes(mode)) fault('INVALID_MODE');
    assets = await io.verifyAssets(onRecord);
    destination = await io.reserveReport(run, onRecord);
    await io.persist(destination.relative, 'evidence.json', evidence);
    privacy = await io.privacyProbe(assets, ids, destination.dir, onRecord);
    before = await io.inventory(onRecord, ids);
    evidence.head = before.head;
    evidence.runtime = { node: '24.14.1', git: '2.56.0.windows.2', platform: 'win32', arch: 'x64' };
    const anchors = ['README.md', 'docs/local-secret-audit.md', 'scripts/secret-audit.mjs', 'scripts/secret-audit-core.mjs',
      'scripts/secret-audit.test.mjs', 'config/secret-audit/pin.json', 'config/secret-audit/strict.toml',
      'config/secret-audit/stdin.toml', 'config/secret-audit/LICENSE'];
    expectedSourceCount = new Set([...anchors, ...(mode !== 'history' ? [...before.files, ...before.privateFiles] : [])]).size;
    for (const file of anchors) {
      const bytes = await io.sourceBytes(file); beforeFiles.set(file, ids.id('source-content', bytes)); bytes.fill(0);
    }
    evidence.inventory = { publicFiles: before.files.length, versionableUntracked: before.others.length,
      privateTargetFiles: before.privateFiles.length, refs: before.refs.length, commits: before.commits.length,
      reachableObjects: before.objects.length, indexEntries: before.indexed.length, snapshotId: before.signature,
      refIds: before.refs.map(ref => ids.id('ref', ref.name)), privateOutOfScope: before.privateExcluded };
    if (mode !== 'history') {
      for (const [source, files] of [['PUBLIC', before.files], ['PRIVATE', before.privateFiles]]) {
        for (const file of files) {
          guard(); pathFinding(source, file);
          try {
            const bytes = await io.sourceBytes(file);
            beforeFiles.set(file, ids.id('source-content', bytes));
            try { await consume(source, bytes, file); } finally { bytes.fill(0); }
          } catch (error) { scopes[source].attempted++; scopes[source].failed++; const code = safeCode(error); addReason(scopes[source], code); issue(code); }
        }
      }
      if (before.indexed.some(entry => entry.stage !== 0)) issue('INDEX_UNMERGED');
      const indexOids = [...new Set(before.indexed.filter(entry => entry.mode !== '160000').map(entry => entry.oid))];
      if (before.indexed.some(entry => entry.mode === '160000')) issue('GITLINK_NOT_SCANNED');
      indexCounts = await io.batchObjects(indexOids, async object => {
        guard();
        if (object.type !== 'blob') fault('GIT_BATCH_INVALID');
        if (!object.bytes) { skipObject('INDEX', object); return; }
        await consume('INDEX', object.bytes, object.oid, object.oid);
      }, onRecord, Math.max(1, limits.totalMs - (io.now() - began)));
      for (const entry of before.indexed) pathFinding('INDEX', entry.file, entry.oid);
    }
    if (mode !== 'worktree') {
      historyCounts = await io.batchObjects(before.objects, async object => {
        guard();
        if (!object.bytes) { skipObject('HISTORY', object); return; }
        if (object.type === 'tree') { trees.set(object.oid, parseTree(object.bytes)); return; }
        if (object.type === 'commit') {
          const match = /^tree ([a-f0-9]{40})\n/.exec(object.bytes.toString('utf8', 0, 46));
          if (!match) fault('GIT_INVENTORY_INVALID'); commitTrees.set(object.oid, match[1]);
        }
        await consume('HISTORY', object.bytes, object.oid, object.oid);
      }, onRecord, Math.max(1, limits.totalMs - (io.now() - began)));
      if (objectCountIssue(before.objects.length, historyCounts.objects, before.commits.length, historyCounts.commit)) fault('GIT_INVENTORY_INVALID');
      let associations = 0;
      const associationParts = [];
      const walk = (treeOid, prefix, visiting = new Set()) => {
        if (visiting.has(treeOid) || !trees.has(treeOid)) fault('GIT_TREE_INVALID');
        visiting.add(treeOid);
        for (const entry of trees.get(treeOid)) {
          const file = prefix ? `${prefix}/${entry.name}` : entry.name;
          associationParts.push(ids.id('association', `${file}\0${entry.oid}`)); associations++;
          if (associations > 100000) fault('TOTAL_BYTES_LIMIT');
          if (entry.mode === '40000') walk(entry.oid, file, visiting);
          else if (entry.mode === '160000') issue('GITLINK_NOT_SCANNED');
          else { if (!before.objects.includes(entry.oid)) fault('GIT_INVENTORY_INVALID'); pathFinding('HISTORY', file, entry.oid); }
        }
        visiting.delete(treeOid);
      };
      for (const commit of before.commits) walk(commitTrees.get(commit), '');
      evidence.historyAssociations = { count: associations, id: ids.id('associations', associationParts.join('\n')) };
    }
    guard();
    const after = await io.inventory(onRecord, ids);
    const changed = snapshotIssue(before.signature, after.signature);
    evidence.gitStable = !changed;
    if (changed) issue(changed);
    let stable = true;
    for (const [file, expected] of beforeFiles) {
      try { const bytes = await io.sourceBytes(file); if (ids.id('source-content', bytes) !== expected) stable = false; bytes.fill(0); }
      catch { stable = false; }
    }
    evidence.sourceStable = stable && beforeFiles.size === expectedSourceCount;
    if (!evidence.sourceStable) issue('SOURCE_UNSTABLE');
    evidence.byteInventory = { expected: expectedSourceCount, observed: beforeFiles.size,
      files: [...beforeFiles].map(([file, contentId]) => ({ fileId: ids.id('file', file), contentId,
        publicInputId: before.files.includes(file) ? ids.id('input', `PUBLIC\0${file}`) : null,
        privateInputId: before.privateFiles.includes(file) ? ids.id('input', `PRIVATE\0${file}`) : null })) };
    // Reverify tool/config bytes and version after the same source snapshot.
    await io.verifyAssets(onRecord);
    guard();
  } catch (error) { issue(safeCode(error)); }
  finally {
    for (const child of children) child.kill();
    evidence.closed = children.size === 0;
    if (!evidence.closed) issue('PROCESS_CLOSURE_UNVERIFIED');
    evidence.pin = assets ? { version: '8.30.1', manifestSha256: PIN_HASH, configSha256: assets.pin.stdinSha256,
      strictSha256: assets.pin.strictSha256, exeSha256: assets.pin.exeSha256, licenseSha256: assets.pin.licenseSha256,
      ruleCount: assets.rules.size } : null;
    evidence.privacyProbe = privacy ?? null; evidence.historyObjects = historyCounts ?? null; evidence.indexObjects = indexCounts ?? null;
    evidence.scope = { publicWorktree: mode !== 'history', index: mode !== 'history', localReachableHistory: mode !== 'worktree',
      privateTargetedInputs: mode !== 'history', remote: false, reflogOrUnreachable: false, decodedLayers: false, archives: false,
      allSecretFormats: false, authenticationOrMailRuntimePrivacy: false };
    const outcome = await finalizeReceipts(destination, evidence, findings, issues, issue,
      { began, now: io.now, guard, write: io.persist, remove: io.remove });
    // Notification is not another commit gate; a throwing observer must not
    // change the activated result or prevent RAM key destruction.
    try { notify(`SECRET_AUDIT run=${run} result=${outcome.result} findings=${outcome.findings} issues=${issues.size} exit=${outcome.exit}`); }
    catch { /* Receipt authority/return remain frozen; no raw diagnostic fallback. */ }
    finally { ids.destroy(); }
    return outcome.exit;
  }
}
