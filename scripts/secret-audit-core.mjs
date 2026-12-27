import { writeFile, rename, mkdir, opendir, lstat, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { isUtf8 } from 'node:buffer';
import { reviewedMedia } from './secret-audit-media.mjs';
import { OperationOwner, AuditFault, safeCode, limits, codes as CODES, environment, cancelOwned, serialize, parseBytes } from './secret-audit-operation.mjs';
export { OperationOwner, AuditFault, safeCode, limits, environment, cancelOwned } from './secret-audit-operation.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'config/secret-audit');
const PIN_HASH = '714f94ad49b430c1ecf312b2fd43e76d41f765d47e6fad2a89aa1644db4afdd9';
const SOURCES = new Set(['PUBLIC', 'PRIVATE', 'INDEX', 'HISTORY', 'SYNTHETIC']);
const fault = code => { throw new AuditFault(code); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const oidOK = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const utf8 = bytes => { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { fault('UTF8_INVALID'); } };
export function session() {
  const key = randomBytes(32);
  return { id: (domain, bytes) => createHmac('sha256', key).update(`secret-audit/${domain}\0`).update(bytes).digest('hex'),
    stream: domain => createHmac('sha256', key).update(`secret-audit/${domain}\0`),
    destroy: () => key.fill(0) };
}
// Raw buffers returned here are private transport only, never process records or diagnostics.
export async function capture(executable, args, { owner, cwd = ROOT, ...options } = {}) {
  const local = owner ?? new OperationOwner();
  try {
    const result = await local.capture(executable, args, { cwd, ...options });
    if (!owner) { local.dispose(); const dispose = result.dispose; result.dispose = () => { dispose(); }; }
    return result;
  } catch (e) { if (!owner) local.dispose(); throw e; }
}

function relativeOK(relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || !relative ||
      (process.platform !== 'win32' && relative.includes('\\')) ||
      relative.split(/[\\/]/).some(part => !part || part === '.' || part === '..' || /[:\x00-\x1f]/.test(part))) fault('PATH_REJECTED');
}
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
export async function owned(relative, root = ROOT) {
  relativeOK(relative);
  const physicalRoot = await realpath(root);
  if (!samePath(physicalRoot, path.resolve(root))) fault('LINK_REJECTED');
  let current = path.parse(physicalRoot).root;
  for (const part of path.relative(current, physicalRoot).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink()) fault('LINK_REJECTED');
  }
  current = physicalRoot;
  for (const part of relative.split(/[\\/]/)) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink()) fault('LINK_REJECTED');
    if (!samePath(await realpath(current), current)) fault('LINK_REJECTED');
  }
  return current;
}
async function present(relative) {
  try { await lstat(path.join(ROOT, relative)); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; fault('PATH_REJECTED'); }
}
export async function sourceBytes(relative, owner) {
  const local = owner ?? new OperationOwner();
  try { return (await local.read(await owned(relative), { resolvePath: () => owned(relative) })).bytes; }
  finally { if (!owner) local.dispose(); }
}

export function parsePin(owner, bytes, parse = JSON.parse) {
  if (sha(bytes) !== PIN_HASH) fault('PIN_MISMATCH');
  owner.retain(8 * bytes.length + 32768); // decode + parsed pin/rules coexist with bytes
  return parse(utf8(bytes));
}

// Common rules and license stay bound to pin.json; only the release binaries vary.
export function scannerProfile(pin, platform = process.platform, arch = process.arch) {
  if (arch !== 'x64' || !['win32', 'linux'].includes(platform)) fault('UNSUPPORTED_RUNTIME');
  if (platform === 'win32') return {
    directory: 'gitleaks/8.30.1/windows-x64', archive: 'gitleaks_8.30.1_windows_x64.zip', archiveSha256: pin.zipSha256,
    exe: 'gitleaks.exe', exeSha256: pin.exeSha256,
  };
  // v8.30.1 release checksums and SHA-256 of the gitleaks member of that archive.
  return {
    directory: 'gitleaks/8.30.1/linux-x64', archive: 'gitleaks_8.30.1_linux_x64.tar.gz',
    archiveSha256: '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb',
    exe: 'gitleaks', exeSha256: '88f91962aa2f93ac6ab281d553b9e125f5197bbbce38f9f2437f7299c32e5509',
  };
}
export async function verifyAssets(onRecord = () => {}) {
  const owner = onRecord.owner ?? new OperationOwner(), standalone = !onRecord.owner;
  try {
  if (process.version !== 'v24.14.1') fault('UNSUPPORTED_RUNTIME');
  const pinBytes = await sourceBytes('config/secret-audit/pin.json', owner);
  let pin;
  try { pin = parsePin(owner, pinBytes); } finally { owner.release(pinBytes); }
  const profile = scannerProfile(pin), base = `reports/tool-cache/${profile.directory}/`;
  const spec = [['config/secret-audit/pin.json', PIN_HASH],
    ['config/secret-audit/strict.toml', pin.strictSha256], ['config/secret-audit/stdin.toml', pin.stdinSha256],
    ['config/secret-audit/LICENSE', pin.licenseSha256], [base + 'LICENSE', pin.licenseSha256],
    [base + 'official.toml', pin.officialSha256], [base + profile.archive, profile.archiveSha256],
    [base + profile.exe, profile.exeSha256]];
  const readSet = async () => {
    const proofs = [];
    for (const [relative, expected] of spec) {
      const p = await owner.read(await owned(relative), { digestOnly: true, resolvePath: () => owned(relative) });
      if (p.sha256 !== expected) fault('PIN_MISMATCH'); proofs.push({ size: p.size, sha256: p.sha256, metadata: p.metadata });
    }
    return proofs;
  };
  const before = await readSet();
  const exe = await owned(base + profile.exe);
  const version = await capture(exe, ['--version'], { owner, onRecord, label: 'VERSION' });
  const good = version.exit === 0 && utf8(version.stdout).trim() === 'gitleaks version 8.30.1' && !version.stderr.length;
  version.dispose();
  if (!good) fault('PIN_MISMATCH');
  const after = await readSet();
  if (JSON.stringify(before) !== JSON.stringify(after)) fault('FILE_CHANGED');
  return { pin, profile, exe, rules: new Set(pin.ruleIds), proofs: before };
  } finally { if (standalone) owner.dispose(); }
}

// Content recognition is a transport guard, NOT a replacement secret detector.
export function contentReason(bytes) {
  if (bytes.length > limits.inputBytes) return 'FILE_TOO_LARGE';
  return layerReason(bytes);
}
const encodedRun = /(?:%[a-fA-F0-9]{2}){8,}|(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{48,}={1,2}(?![A-Za-z0-9+/])/;
function layerReason(bytes, digest = false) {
  // Search throughout the buffer, not only a filename/leading magic/NUL check.
  const signatures = [Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from([0x50, 0x4b, 5, 6]),
    // Random 64-byte SRI digests can contain the two magic bytes without the gzip method.
    Buffer.from(digest ? [0x1f, 0x8b, 8] : [0x1f, 0x8b]),
    Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]), Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]),
    Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])];
  if (signatures.some(sig => bytes.indexOf(sig) >= 0)) return 'ARCHIVE_CONTENT';
  if (bytes.subarray(257, 262).equals(Buffer.from('ustar')) || /^BZh[1-9]/.test(bytes.subarray(0, 4).toString('ascii'))) return 'ARCHIVE_CONTENT';
  if (bytes.includes(0) || bytes.some(c => c < 32 && ![9, 10, 13].includes(c)) || bytes.includes(127)) return 'BINARY_CONTENT';
  let text;
  try { text = utf8(bytes); } catch { return 'UTF8_INVALID'; }
  if (/^(?:%PDF-|MZ|SQLite format|GIF8[79]a|RIFF|\x7fELF)/.test(text)) return 'BINARY_CONTENT';
  if (encodedRun.test(text)) return 'ENCODED_LAYER_UNASSESSED';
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
  const projected = [], template = [], issues = new Set();
  for (let ordinal = 0; ordinal < findings.length; ordinal++) {
    const finding = findings[ordinal];
    if (!finding || typeof finding !== 'object' || Array.isArray(finding)) fault('ENGINE_JSON_INVALID');
    const known = typeof finding.RuleID === 'string' && rules.has(finding.RuleID);
    const rule = known ? finding.RuleID : 'UNKNOWN_RULE';
    if (!known) issues.add('UNKNOWN_RULE');
    if (finding.Secret !== 'REDACTED' && !(rule === 'pkcs12-file' && finding.Secret === '')) fault('ENGINE_REDACTION_FAILED');
    const line = Number.isInteger(finding.StartLine) && finding.StartLine >= 0 && finding.StartLine <= 1000000 ? finding.StartLine : null;
    if (line === null) issues.add('ENGINE_COORDINATES_INVALID');
    const coords = [finding.StartLine, finding.EndLine, finding.StartColumn, finding.EndColumn];
    if (!coords.every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1000000) || coords[0] > coords[1] || (coords[0] === coords[1] && coords[2] > coords[3])) issues.add('ENGINE_COORDINATES_INVALID');
    template.push({ ruleId: rule, coords: coords.map(n => Number.isSafeInteger(n) && n >= 0 && n <= 1000000 ? n : null) });
    // No spreads, raw metadata, secret/match/fragment, paths, refs or engine error strings.
    projected.push({ source: context.source, inputId: context.inputId,
      detectionId: ids.id('detection', `${context.source}\0${context.inputId}\0${ordinal}\0${rule}\0${line}`),
      ruleId: rule, unknownRuleId: known ? null : ids.id('unknown-rule', typeof finding.RuleID === 'string' ? finding.RuleID : 'invalid'),
      objectOid: oidOK(context.objectOid) ? context.objectOid : null, line,
      classification: 'UNKNOWN', reason: context.source === 'PRIVATE' ? 'PRIVATE_CONFIGURATION_PRESENCE_NOT_EXPOSURE' : 'REVIEW_REQUIRED', secretFingerprint: null,
      materialFingerprint: null, correlationReason: 'REDACTED_MATERIAL_NOT_AVAILABLE' });
  }
  return { findings: projected, issues: [...issues], template };
}
export function replayTemplate(template, context, ids) {
  return template.map((f, ordinal) => ({ source: context.source, inputId: context.inputId,
    detectionId: ids.id('detection', `${context.source}\0${context.inputId}\0${ordinal}\0${f.ruleId}\0${f.coords[0]}`),
    ruleId: f.ruleId, unknownRuleId: null, objectOid: oidOK(context.objectOid) ? context.objectOid : null, line: f.coords[0],
    classification: 'UNKNOWN', reason: context.source === 'PRIVATE' ? 'PRIVATE_CONFIGURATION_PRESENCE_NOT_EXPOSURE' : 'REVIEW_REQUIRED',
    secretFingerprint: null, materialFingerprint: null, correlationReason: 'REDACTED_MATERIAL_NOT_AVAILABLE' }));
}
export async function scanText(bytes, context, assets, ids, options = {}) {
  return scanWindow(bytes, context, assets, ids, options, false);
}
async function scanWindow(bytes, context, assets, ids, { cwd, onRecord = () => {}, run = capture, variant = 'stdin', owner = onRecord.owner, chunkBytes }, assessed) {
  if (!['stdin', 'strict'].includes(variant)) fault('CONFIG_MISMATCH');
  const standalone = !owner; owner ??= new OperationOwner();
  let result, parseRelease, parsing = false;
  try {
    if (bytes.length > limits.inputBytes) return { findings: [], issues: ['FILE_TOO_LARGE'], completed: false, engineStarted: false };
    const contentLease = owner.lease(4 * bytes.length + 8192); let reason;
    try { reason = assessed ? null : contentReason(bytes); } finally { contentLease(); }
    if (reason) return { findings: [], issues: [reason], completed: false, engineStarted: false };
    result = await run(assets.exe, engineArgs(path.join(CONFIG, `${variant}.toml`)),
      { cwd, input: bytes, timeout: limits.engineMs, label: 'ENGINE', onRecord, owner, chunkBytes });
    if (!result.closed) fault('PROCESS_CLOSURE_UNVERIFIED');
    if (result.record && (result.record.sentBytes !== bytes.length || !result.record.eof)) fault('ENGINE_PARTIAL');
    if (![0, 10].includes(result.exit)) fault('PROCESS_EXIT');
    if (owner) { owner.guard(); if (owner.parseHeld) owner.fail('ENGINE_JSON_INVALID'); owner.parseHeld++; parsing = true;
      parseRelease = owner.lease(8 * (result.stdout.length + result.stderr.length) + 32 * 1024 * 1024); }
    const projected = projectReport(result.stdout, context, assets.rules, ids);
    const diagnostic = diagnosticReason(result.stderr, result.exit, projected.findings.length, bytes.length);
    if (diagnostic) projected.issues.push(diagnostic);
    if ((result.exit === 10) !== (projected.findings.length > 0)) projected.issues.push('ENGINE_EXIT_MISMATCH');
    const rowsRelease = owner.lease(projected.findings.length * 2048 + 1024);
    return { findings: projected.findings, template: projected.template, issues: projected.issues, completed: projected.issues.length === 0, engineStarted: true, dispose: rowsRelease };
  } catch (e) { owner?.stop(safeCode(e)); throw e; }
  finally { if (parsing) owner.parseHeld--; parseRelease?.(); if (result) { result.stdout.fill(0); result.stderr.fill(0); result.dispose?.(); } if (standalone) owner.dispose(); }
}

// Scan printable bytes, UTF-8 and ASCII text embedded in either UTF-16 byte order.
// Binary separators become line boundaries so anchored assignment rules still apply.
function projectBinary(bytes, dest, at) {
  const printable = b => b >= 32 && b <= 126 || b === 9 || b === 10 || b === 13;
  dest[at++] = 10;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (printable(b)) { dest[at++] = b; continue; }
    const width = b >= 240 ? 4 : b >= 224 ? 3 : b >= 194 ? 2 : 0;
    if (width && i + width <= bytes.length && isUtf8(bytes.subarray(i, i + width))) {
      at += bytes.copy(dest, at, i, i + width); i += width - 1;
    } else if (dest[at - 1] !== 10) dest[at++] = 10;
  }
  dest[at++] = 10;
  for (let i = 0; i + 2 < bytes.length; i++) {
    if (!printable(bytes[i]) || bytes[i + 1] || !printable(bytes[i + 2])) continue;
    while (i + 2 < bytes.length && !bytes[i + 1] && printable(bytes[i + 2])) {
      dest[at++] = bytes[i]; i += 2;
    }
    dest[at++] = bytes[i]; dest[at++] = 10;
  }
  return at;
}

function decodedText(bytes, dest, issues) {
  const text = utf8(bytes);
  let at = 0;
  for (const match of text.matchAll(new RegExp(encodedRun.source, 'g'))) {
    const value = match[0];
    const prefix = text.slice(Math.max(0, match.index - 40), match.index);
    // JS equality after a long identifier is not Base64 padding.
    if (/\btypeof\s+$/.test(prefix) && /^[a-zA-Z][a-zA-Z0-9]*==$/.test(value) &&
        /^=['"](?:undefined|function|object|string|number|boolean|bigint|symbol)['"]/.test(text.slice(match.index + value.length, match.index + value.length + 20))) continue;
    const integrity = /"integrity"\s*:\s*"sha512-$/.test(prefix) && text[match.index + value.length] === '"';
    const percent = value.startsWith('%');
    const raw = percent ? Buffer.from(value.replaceAll('%', ''), 'hex') : Buffer.from(value, 'base64');
    try {
      if (!percent && raw.toString('base64') !== value) issues.add('ENCODED_LAYER_UNASSESSED');
      const digest = integrity && raw.length === 64 && !isUtf8(raw);
      const reason = layerReason(raw, digest);
      if (reason && !(digest && ['BINARY_CONTENT', 'UTF8_INVALID'].includes(reason))) issues.add(reason);
      if (reason && reason !== 'ENCODED_LAYER_UNASSESSED') at = projectBinary(raw, dest, at);
      else { dest[at++] = 10; at += raw.copy(dest, at); dest[at++] = 10; }
      if (at > dest.length) fault('TOTAL_BYTES_LIMIT');
    } finally { raw.fill(0); }
  }
  return at;
}

// Content admission happens on the entire source before any window is sent.
// The smaller stdin cap, EOF, count, diagnostic and redaction checks apply to every call.
export async function scanContent(bytes, context, assets, ids, options = {}) {
  const supplied = options.owner ?? options.onRecord?.owner, owner = supplied ?? new OperationOwner();
  const issues = new Set(), findings = [], template = [], credits = [];
  const dispose = () => { for (const release of credits) release(); credits.length = 0; };
  let engineRuns = 0, additional, release;
  async function windows(input, supplemental = false) {
    let offset = 0, line = 0;
    do {
      owner.guard();
      let end = Math.min(input.length, offset + limits.inputBytes);
      while (end < input.length && (input[end] & 192) === 128) end--;
      const window = input.subarray(offset, end);
      const result = await scanWindow(window, context, assets, ids, { ...options, owner }, true);
      if (result.engineStarted) engineRuns++;
      if (result.dispose) credits.push(result.dispose);
      for (const reason of result.issues) issues.add(reason);
      for (const [i, finding] of result.findings.entries()) {
        const item = result.template[i];
        for (const k of [0, 1]) {
          if (supplemental || item.coords[k] === null) item.coords[k] = null;
          else if ((item.coords[k] += line) > 1000000) { issues.add('ENGINE_COORDINATES_INVALID'); item.coords[k] = null; }
        }
        finding.line = item.coords[0];
        finding.detectionId = ids.id('detection', `${context.source}\0${context.inputId}\0${findings.length}\0${finding.ruleId}\0${finding.line}`);
        findings.push(finding); template.push(item);
      }
      if (end === input.length || result.issues.some(code => !coverageCodes.has(code))) break;
      let next = end - 8192;
      while ((input[next] & 192) === 128) next--;
      for (; offset < next; offset++) if (input[offset] === 10) line++;
    } while (offset < input.length);
  }
  try {
    if (bytes.length > limits.objectBytes) issues.add('FILE_TOO_LARGE');
    else if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
             bytes.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex'))) {
      // Visual evidence is bound to the exact original bytes, never to an extension or directory.
      if (!reviewedMedia(sha(bytes))) issues.add('BINARY_CONTENT');
      additional = owner.buffer(bytes.length * 2 + 4);
      const projected = additional.subarray(0, projectBinary(bytes, additional, 0));
      release = owner.lease(projected.length * 4 + 8192);
      const reason = layerReason(projected);
      release(); release = null;
      if (reason) issues.add(reason);
      await windows(projected, true);
    } else {
      release = owner.lease(bytes.length * 8 + 8192);
      const reason = layerReason(bytes);
      if (reason === 'ENCODED_LAYER_UNASSESSED') {
        additional = owner.buffer(bytes.length * 2 + 4);
        const n = decodedText(bytes, additional, issues);
        release(); release = null;
        await windows(bytes);
        if (n && [...issues].every(code => coverageCodes.has(code))) await windows(additional.subarray(0, n), true);
      } else if (reason) issues.add(reason);
      else { release(); release = null; await windows(bytes); }
    }
    return { findings, template, issues: [...issues], completed: engineRuns > 0 && !issues.size, engineStarted: !!engineRuns, engineRuns, dispose };
  } catch (error) { dispose(); throw error; }
  finally { release?.(); owner.release(additional); if (!supplied) owner.dispose(); }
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
  constructor(stream, owner, onBytes) { this.iterator = stream[Symbol.asyncIterator](); this.buffer = Buffer.alloc(0); this.owner = owner; this.onBytes = onBytes; }
  async next() {
    const next = await this.owner.wait(this.iterator.next()); this.owner.guard();
    this.release?.(); this.release = null;
    if (!next.done) { this.owner.account(next.value.length); this.release = this.owner.lease(next.value.length, true); this.buffer = next.value; this.onBytes(next.value.length); }
    return next;
  }
  async take(n) {
    const bytes = this.owner.buffer(n, true); let remaining = n;
    try { while (remaining) {
      if (!this.buffer.length) {
        const next = await this.next();
        if (next.done) fault('GIT_BATCH_INVALID');
      }
      const size = Math.min(remaining, this.buffer.length);
      this.owner.guard(); this.buffer.copy(bytes, n - remaining, 0, size);
      this.buffer = this.buffer.subarray(size); remaining -= size;
    }
    return bytes; } catch (e) { this.owner.release(bytes); throw e; }
  }
  async line() {
    const bytes = [];
    while (bytes.length <= 128) {
      const one = await this.take(1);
      const c = one[0]; this.owner.release(one);
      if (c === 10) return String.fromCharCode(...bytes);
      bytes.push(c);
    }
    fault('GIT_BATCH_INVALID');
  }
  async eof() {
    if (this.buffer.length) return false;
    return (await this.next()).done === true;
  }
  dispose() { this.release?.(); this.release = null; this.buffer = Buffer.alloc(0); }
}
// Exported parser is exercised with binary/chunked mock transports before real history.
export async function parseBatch(stream, requested, onObject, request = async () => {}, owner, onBytes = () => {}) {
  const local = owner ?? new OperationOwner(), reader = new BytesReader(stream, local, onBytes);
  const counts = { objects: 0, bytes: 0, blob: 0, tree: 0, commit: 0, tag: 0 };
  try {
  for (const expected of requested) {
    if (!oidOK(expected)) fault('GIT_INVENTORY_INVALID');
    await request(expected);
    const line = await reader.line();
    if (/ missing$/.test(line)) fault('GIT_MISSING_OBJECT');
    const match = /^([a-f0-9]{40}) (blob|tree|commit|tag) ([0-9]+)$/.exec(line);
    if (!match || match[1] !== expected) fault('GIT_BATCH_INVALID');
    const type = match[2], size = Number(match[3]);
    if (!Number.isSafeInteger(size) || size > limits.totalBytes || counts.bytes + size > limits.totalBytes) fault('TOTAL_BYTES_LIMIT');
    const hash = createHash('sha1').update(`${type} ${size}\0`);
    const payload = size <= limits.objectBytes ? local.buffer(size, true) : null;
    try {
    for (let remaining = size; remaining > 0;) {
      const bytes = await reader.take(Math.min(65536, remaining)); hash.update(bytes);
      if (payload) bytes.copy(payload, size - remaining);
      remaining -= bytes.length;
      local.release(bytes);
    }
    const separator = await reader.take(1);
    const validSeparator = separator[0] === 10; local.release(separator);
    if (!validSeparator) fault('GIT_BATCH_INVALID');
    if (hash.digest('hex') !== expected) fault('GIT_OBJECT_HASH_MISMATCH');
    counts.objects++; counts.bytes += size; counts[type]++;
    await onObject({ oid: expected, type, size, bytes: payload }); local.guard();
    } finally { local.release(payload); }
  }
  if (!(await reader.eof())) fault('GIT_BATCH_INVALID');
  return counts;
  } finally { reader.dispose(); if (!owner) local.dispose(); }
}
export function parseTree(bytes, owner) {
  owner?.retain(16 * bytes.length + 1024);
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
  const result = await capture('git', gitArgs(args), { input, onRecord, label: 'GIT', owner: onRecord?.owner });
  if (!allowed.includes(result.exit) || result.stderr.length) {
    result.stdout.fill(0); result.stderr.fill(0); fault('PROCESS_EXIT');
  }
  result.stderr.fill(0); return { bytes: result.stdout, exit: result.exit, dispose: result.dispose };
}
async function queryText(args, onRecord, allowed) {
  const result = await git(args, onRecord, allowed);
  try { onRecord?.owner?.retain(128 * result.bytes.length + 1024); return { text: utf8(result.bytes), exit: result.exit }; }
  finally { result.dispose(); }
}
export function gitSupported(version, platform = process.platform) {
  if (platform === 'win32') return ['git version 2.56.0.windows.2', 'git version 2.56.1.windows.2'].includes(version);
  return platform === 'linux' && version === 'git version 2.43.0';
}
export async function inventory(onRecord, ids, query = queryText) {
  const gitVersion = (await query(['--version'], onRecord)).text.trim();
  if (!gitSupported(gitVersion)) fault('UNSUPPORTED_RUNTIME');
  const top = (await query(['rev-parse', '--show-toplevel'], onRecord)).text.trim();
  if (!samePath(path.resolve(top), await realpath(ROOT))) fault('GIT_IDENTITY_FAILED');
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
    onRecord?.owner?.retain(65536); // one bounded native directory buffer before opening
    const directory = await opendir(dir, { bufferSize: 1 });
    for await (const entry of directory) {
      onRecord?.owner?.guard(); onRecord?.owner?.retain(512 + 4 * entry.name.length);
      const target = relative === 'backend/src/main/resources' ? /^application-(?:local|dev|prod)\.(?:properties|ya?ml)$/.test(entry.name) : /^\.env(?:\..*)?$/.test(entry.name);
      if (!target) { privateExcluded.nonTargetEntries++; if (entry.isDirectory() && ['reports', 'target', 'node_modules', '.opencode', 'openspec', '.git', 'dist'].includes(entry.name)) privateExcluded.generatedRoots++; continue; }
      const file = path.posix.join(relative.replaceAll('\\', '/'), entry.name);
      if (!files.includes(file)) privateFiles.push(file);
    }
  }
  const signature = ids.id('git-snapshot', JSON.stringify({ gitVersion, head, refsRaw, commitRaw, objectRaw, indexed, others, privateFiles, privateExcluded }));
  return { head, refs, commits, objects, indexed, files, others, privateFiles, privateExcluded, signature,
    gitVersion: gitVersion.slice('git version '.length) };
}

const ACL_CREATE = "$acl=New-Object System.Security.AccessControl.DirectorySecurity; $acl.SetOwner($sid); $acl.SetAccessRuleProtection($true,$false); foreach($s in @($sid.Value,'S-1-5-18','S-1-5-32-544')) { $identity=New-Object System.Security.Principal.SecurityIdentifier($s); $rule=New-Object System.Security.AccessControl.FileSystemAccessRule($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow'); $acl.AddAccessRule($rule) }; Set-Acl -LiteralPath '.' -AclObject $acl;";
const ACL_CHECK = "$actual=Get-Acl -LiteralPath '.'; $allowed=@($sid.Value,'S-1-5-18','S-1-5-32-544'); if(!$actual.AreAccessRulesProtected -or $actual.Owner -ne [System.Security.Principal.WindowsIdentity]::GetCurrent().Name) { exit 2 }; $own=$false; foreach($r in $actual.Access) { $rSid=$r.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value; if($r.AccessControlType -ne 'Allow' -or $allowed -notcontains $rSid) { exit 2 }; if($rSid -eq $sid.Value -and ($r.FileSystemRights -band [System.Security.AccessControl.FileSystemRights]::FullControl) -eq [System.Security.AccessControl.FileSystemRights]::FullControl) {$own=$true} }; if(!$own) {exit 2}; 'PRIVATE_OK'";
export function privateDirectory(stats, uid) {
  return Number.isSafeInteger(uid) && uid >= 0 && stats.isDirectory() && stats.uid === uid && (stats.mode & 0o7777) === 0o700;
}
async function privateAcl(dir, onRecord, create) {
  if (process.platform === 'linux') {
    if (!privateDirectory(await lstat(dir), process.geteuid())) fault('DESTINATION_NOT_PRIVATE');
    return;
  }
  if (process.platform !== 'win32') fault('UNSUPPORTED_RUNTIME');
  const script = "$ErrorActionPreference='Stop'; try { $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; " + (create ? ACL_CREATE : '') + ACL_CHECK + " } catch { exit 2 }";
   const result = await capture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { cwd: dir, onRecord, label: 'ACL', owner: onRecord?.owner });
  const ok = result.exit === 0 && !result.stderr.length && utf8(result.stdout).trim() === 'PRIVATE_OK';
  result.dispose();
  if (!ok) fault('DESTINATION_NOT_PRIVATE');
}
export async function reserveReport(run, onRecord) {
  if (!/^crm052-[a-f0-9-]{36}$/.test(run)) fault('REPORT_RESERVATION_FAILED');
  await owned('reports');
  for (const relative of ['reports/secret-audit', `reports/secret-audit/${run}`]) {
    const exists = await present(relative);
    if (exists && relative.endsWith(run)) fault('REPORT_RESERVATION_FAILED');
    if (!exists) await mkdir(path.join(ROOT, relative), { mode: 0o700 });
    await privateAcl(await owned(relative), onRecord, !exists);
  }
  const relative = `reports/secret-audit/${run}`;
  const tracked = await queryText(['ls-files', '-z', '--', relative], onRecord);
  if (tracked.text) fault('DESTINATION_TRACKED');
  const check = await queryText(['check-ignore', '-q', '--', `${relative}/summary.json`], onRecord, [0, 1]);
  if (check.exit !== 0) fault('DESTINATION_NOT_IGNORED');
  return { relative, dir: await owned(relative) };
}
export async function persist(relative, name, value, owner) {
  if (!['evidence.json', 'findings.json', 'summary.json', 'terminal.json', 'pending.json'].includes(name)) fault('PERSIST_FAILED');
  let temporary, encoded; const local = owner ?? new OperationOwner();
  try {
    encoded = serialize(local, value);
    const dir = await owned(relative), target = path.join(dir, name);
    // Exclusive, operation-owned staging; failed staging never becomes a canonical receipt.
    const staging = `.${name}.${randomUUID()}.tmp`;
    temporary = `${relative}/${staging}`;
    if (await present(`${relative}/${name}`)) await owned(`${relative}/${name}`);
    local.account(encoded.bytes.length, true);
    await writeFile(path.join(dir, staging), encoded.bytes, { flag: 'wx', mode: 0o600 });
    await rename(await owned(temporary), target);
    temporary = undefined;
    return { sha256: encoded.sha256 };
  } catch { fault('PERSIST_FAILED'); }
  finally {
    encoded?.dispose(); if (!owner) local.dispose();
    if (temporary) try { await unlink(await owned(temporary)); } catch { /* Storage may also prevent removal; never read raw or publish staging. */ }
  }
}
// Fixed local consumer; hashes bind a projected set, not authenticity or scan acceptance.
// No schema-1 conversion, raw fallback, arbitrary destination or fixture-as-real mode.
export async function readReceiptOutcome(run, mode, purpose = 'real', options = {}) {
  const owner = options.owner ?? new OperationOwner(), held = [];
  try {
    if (!/^crm052-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(run) ||
        !['audit', 'worktree', 'history'].includes(mode) || !['real', 'fixture'].includes(purpose)) throw 0;
    const relative = `reports/secret-audit/${run}`;
    if (await present(`${relative}/pending.json`)) throw 0;
    const read = async name => {
      const file = await owned(`${relative}/${name}`);
      const value = await owner.read(file, { cap: limits.outputBytes, resolvePath: () => owned(`${relative}/${name}`) });
      held.push(value.bytes); return value.bytes;
    };
    const parse = bytes => parseBytes(owner, bytes);
    const terminalBytes = await read('terminal.json');
    const evidenceBytes = await read('evidence.json'), summaryBytes = await read('summary.json'), findingsBytes = await read('findings.json');
    const terminal = parse(terminalBytes), evidence = parse(evidenceBytes);
    const summary = parse(summaryBytes), findings = parse(findingsBytes);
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
    const pinBytes = await sourceBytes('config/secret-audit/pin.json', owner);
    let pin;
    try { pin = parsePin(owner, pinBytes); } finally { owner.release(pinBytes); }
    const rules = new Set(pin.ruleIds);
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
  finally { for (const b of held) owner.release(b); if (!options.owner) owner.dispose(); }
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
  { began, now = Date.now, guard, write = persist, remove = unlink, owner }) {
  const count = findings.length;
  const unresolved = findings.filter(f => !['FIXTURE', 'FALSE_POSITIVE'].includes(f.classification)).length;
  let findingsPersisted = false;
  const check = () => { try { guard(); } catch (error) { issue(safeCode(error)); } };
  const update = () => {
    check(); evidence.durationMs = Math.max(0, Math.floor(now() - began));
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
      exit, durationMs: Math.max(0, Math.floor(now() - began)), syntheticFixture: evidence.syntheticFixture,
      counts: { findings: count, unresolved, issues: issues.size }, issues: [...issues], dependencies,
      sourceStable: evidence.sourceStable, gitStable: evidence.gitStable, closed: evidence.closed };
  };
  let summary = update(), committed, failed = false, durationMs = evidence.durationMs;
  try {
    if (!destination) fault('PERSIST_FAILED');
    await write(destination.relative, 'pending.json', { schema: 2, run: evidence.run, mode: evidence.mode,
      terminal: false, receiptState: 'PENDING', result: 'INCOMPLETE', exit: 2 }); check();
    const findingWrite = await write(destination.relative, 'findings.json', findings); findingsPersisted = true; check();
    summary = update();
    // One shared issue snapshot for all dependencies. A newly observed issue
    // during publication fails preparation; no unbounded check/rewrite chain.
    const preparedIssues = [...issues];
    await write(destination.relative, 'evidence.json', evidence); check();
    await write(destination.relative, 'summary.json', summary); check();
    const digest = async name => {
      const local = owner ?? new OperationOwner();
      try { return (await local.read(await owned(`${destination.relative}/${name}`), { digestOnly: true, recovery: true,
        resolvePath: () => owned(`${destination.relative}/${name}`) })).sha256; }
      finally { if (!owner) local.dispose(); }
    };
    const dependencies = { findingsSha256: findingWrite?.sha256 ?? await digest('findings.json'),
      evidenceSha256: await digest('evidence.json'), summarySha256: await digest('summary.json') };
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
      owner?.beginActivation();
      try { await remove(marker); owner?.endActivation(true); }
      catch (e) { owner?.endActivation(false); throw e; }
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

export async function batchObjects(oids, onObject, onRecord, budget, fixture) {
  if (!oids.length) return { objects: 0, bytes: 0, blob: 0, tree: 0, commit: 0, tag: 0 };
  const owner = onRecord.owner ?? new OperationOwner();
  // Fixture executable is a test seam only; CLI never supplies it.
  const entry = owner.openChild(fixture?.exe ?? 'git', fixture?.args ?? gitArgs(['cat-file', '--batch']),
    { cwd: ROOT, label: 'GIT', streaming: true, timeout: budget, onRecord });
  try {
    await fixture?.setup?.(entry, owner);
    const counts = await parseBatch(entry.child.stdout, oids, onObject, async oid => {
      owner.guard(); await owner.send(entry, Buffer.from(oid + '\n'), oid === oids.at(-1));
    }, owner, n => { entry.record.stdoutBytes += n; });
    await owner.wait(entry.closedPromise, { ms: Math.max(1, Math.min(budget, limits.totalMs)) });
    if (entry.record.exit !== 0) owner.fail('PROCESS_EXIT');
    return counts;
  } catch (e) { owner.stop(safeCode(e)); await owner.observeAll(); fault(owner.error); }
  finally { entry.seal(); entry.dispose(); if (!onRecord.owner) owner.dispose(); }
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

export const anchors = Object.freeze(['README.md', 'docs/local-secret-audit.md', 'scripts/secret-audit.mjs', 'scripts/secret-audit-core.mjs', 'scripts/secret-audit-media.mjs',
  'scripts/secret-audit.test.mjs', 'config/secret-audit/pin.json', 'config/secret-audit/strict.toml', 'config/secret-audit/stdin.toml',
  'config/secret-audit/LICENSE', '.gitattributes', 'scripts/secret-audit-operation.mjs', 'scripts/secret-audit-operation.test.mjs', 'scripts/secret-audit-native.test.mjs']);
const coverageCodes = new Set(['FILE_MISSING', 'FILE_NOT_REGULAR', 'PATH_REJECTED', 'LINK_REJECTED', 'FILE_TOO_LARGE',
  'UTF8_INVALID', 'BINARY_CONTENT', 'ARCHIVE_CONTENT', 'ENCODED_LAYER_UNASSESSED', 'UNKNOWN_RULE']);
export async function audit(mode, notify = line => process.stderr.write(line + '\n'), services = {}) {
  const owner = services.owner ?? new OperationOwner(services.now ? { now: services.now } : {});
  // Internal function seams for bounded synthetic full-flow tests, not CLI flags.
  const io = { now: owner.now, isCancelled: () => owner.error === 'CANCELLED', verifyAssets, reserveReport, privacyProbe,
    inventory, sourceBytes: r => sourceBytes(r, owner), batchObjects, scanText: scanContent,
    persist: (r, n, v) => persist(r, n, v, owner), remove: unlink, ...services };
    const ids = session(), run = `crm052-${randomUUID()}`, began = owner.began;
  const findings = [], issues = new Set(), records = [], beforeFiles = new Map(), trees = new Map(), commitTrees = new Map(), engineCache = new Map();
  const scopes = { PUBLIC: tally(), PRIVATE: tally(), INDEX: tally(), HISTORY: tally() };
  const evidence = { schema: 2, run, mode: ['audit', 'worktree', 'history'].includes(mode) ? mode : 'INVALID',
    startedAt: new Date().toISOString(), result: 'INCOMPLETE', limits, scopes, commands: records, findings: 0,
    sourceStable: false, gitStable: false, closed: false, issues: [], terminal: false, receiptState: 'PENDING',
    findingsPersisted: false, syntheticFixture: Object.keys(services).length > 0 };
  let destination, assets, before, historyCounts, indexCounts, privacy;
  let expectedSourceCount = 0;
  const onRecord = record => { if (owner.activation !== 'PREPARING') return; records.push(record); if (record.errorCode) notify(`SECRET_AUDIT code=${record.errorCode} impact=INCOMPLETE alternative=TECHNICAL_REVIEW_NO_RAW`); };
  onRecord.owner = owner;
  const issue = reason => { const code = CODES.has(reason) ? reason : 'UNEXPECTED_FAILURE';
    if (owner.activation !== 'PREPARING') return;
    if (!issues.has(code)) notify(`SECRET_AUDIT code=${code} impact=INCOMPLETE alternative=TECHNICAL_REVIEW_NO_RAW`); issues.add(code); };
  const guard = () => {
    if (io.isCancelled()) { owner.stop('CANCELLED'); fault('CANCELLED'); }
    // Preserve the first fatal in the owner, but also record a subsequently
    // observed operation deadline. Neither observation can erase the other.
    if (io.now() - began > limits.totalMs) { owner.stop('TOTAL_BUDGET'); fault('TOTAL_BUDGET'); }
    owner.guard();
  };
  let sourceDrift = false, pathOrdinal = 0;
  const remember = (file, bytes) => {
    const content = ids.id('source-content', bytes);
    if (beforeFiles.has(file)) { if (beforeFiles.get(file) !== content) { sourceDrift = true; owner.fail('SOURCE_UNSTABLE'); } }
    else { owner.retain(512 + 4 * file.length); beforeFiles.set(file, content); }
  };
  const skipObject = (source, object) => {
    owner.content(object.size);
    accountSkippedObject(scopes[source], object); issue('FILE_TOO_LARGE');
    if (Object.values(scopes).reduce((sum, stats) => sum + stats.bytes, 0) > limits.totalBytes) fault('TOTAL_BYTES_LIMIT');
  };
  const announced = new Set();
  const consume = async (source, input, label, oid) => {
    guard(); const stats = scopes[source]; stats.attempted++; stats.bytes += input.length;
    try {
      owner.content(input.length);
      const context = { source, inputId: ids.id('input', `${source}\0${label}`), objectOid: oid };
      // Exact byte-content reuse within this operation, not secret correlation.
      // Rebuild occurrence IDs for each source/oid/path, retaining all associations.
      const cacheId = ids.id('engine-input', input);
      let result;
      const cached = engineCache.get(cacheId);
      if (cached && cached.bytes.length === input.length && cached.bytes.equals(input)) {
        stats.reusedVerifiedInputs++;
        owner.retain(cached.template.length * 2048 + 1024);
        result = { completed: true, issues: [], template: cached.template, findings: replayTemplate(cached.template, context, ids) };
      } else {
        const beforeRecords = owner.records.length;
        try { result = await io.scanText(input, context, assets, ids, { cwd: destination.dir, onRecord, owner }); }
        catch (e) { for (let n = beforeRecords; n < owner.records.length; n++) if (owner.records[n].label === 'ENGINE') stats.engineRuns++; throw e; }
        if (result.engineStarted) stats.engineRuns += result.engineRuns ?? 1;
        owner.retain(result.findings.length * 2048 + 1024);
        result.dispose?.(); // transfer retained rows before dropping the response credit
        if (result.completed && services.cache !== false && Array.isArray(result.template) &&
            owner.canLease(input.length + result.template.length * 256 + 64 * 1024 * 1024)) {
          const copy = owner.buffer(input.length); input.copy(copy); owner.retain(result.template.length * 256 + 1024);
          engineCache.set(cacheId, { bytes: copy, template: result.template });
        }
      }
      for (const reason of result.issues) { addReason(stats, reason); issue(reason); }
      stats.findings += result.findings.length; findings.push(...result.findings);
      services.onConsume?.({ source, template: result.template, findings: result.findings, bytes: input.length, completed: result.completed });
      for (const code of result.issues) if (!coverageCodes.has(code)) owner.fail(code);
      if (result.completed) stats.completed++; else stats.skipped++;
      if (result.findings.length && !announced.has(source)) {
        announced.add(source); notify(`SECRET_AUDIT code=${source === 'PRIVATE' ? 'PRIVATE_CONFIGURATION_REVIEW' : 'POTENTIAL_EXPOSURE_REVIEW'} scope=${source} classification=UNKNOWN cause=DETECTOR_MATCH impact=${source === 'PRIVATE' ? 'PRIVATE_PRESENCE_NOT_EXPOSURE_PROOF' : 'POTENTIAL_PUBLIC_CONTENT_NOT_CONFIRMED'} alternative=REVIEW_WITHOUT_REMEDIATION`);
      }
    } catch (error) { stats.failed++; const code = safeCode(error); addReason(stats, code); issue(code); owner.stop(code); throw error; }
  };
  const pathFinding = (source, file, oid) => {
    if (!/\.(?:p12|pfx)$/i.test(file)) return;
    const inputId = ids.id('path', `${source}\0${file}`);
    owner.retain(2048);
    findings.push({ source, inputId, detectionId: ids.id('path-detection', `${source}\0${file}\0${oid ?? ''}\0${pathOrdinal++}`),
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
    evidence.runtime = { node: process.versions.node, git: before.gitVersion ?? null, platform: process.platform, arch: process.arch };
    expectedSourceCount = new Set([...anchors, ...(mode !== 'history' ? [...before.files, ...before.privateFiles] : [])]).size;
    for (const file of anchors) {
      const bytes = await io.sourceBytes(file); try { remember(file, bytes); } finally { owner.release(bytes); }
    }
    evidence.inventory = { publicFiles: before.files.length, versionableUntracked: before.others.length,
      privateTargetFiles: before.privateFiles.length, refs: before.refs.length, commits: before.commits.length,
      reachableObjects: before.objects.length, indexEntries: before.indexed.length, snapshotId: before.signature,
      refIds: before.refs.map(ref => ids.id('ref', ref.name)), privateOutOfScope: before.privateExcluded };
    if (mode !== 'history') {
      for (const [source, files] of [['PUBLIC', before.files], ['PRIVATE', before.privateFiles]]) {
        for (const file of files) {
          guard(); pathFinding(source, file);
          let bytes;
          try { bytes = await io.sourceBytes(file); remember(file, bytes); }
          catch (error) {
            scopes[source].attempted++; scopes[source].failed++; const code = safeCode(error); addReason(scopes[source], code); issue(code); owner.release(bytes);
            if (!coverageCodes.has(code)) { owner.stop(code); throw error; } continue;
          }
          // consume owns admission/termination. Never count its errors a second time.
          try { await consume(source, bytes, file); } finally { owner.release(bytes); }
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
      }, onRecord, Math.max(1, Math.floor(limits.totalMs - (io.now() - began))));
      for (const entry of before.indexed) pathFinding('INDEX', entry.file, entry.oid);
    }
    if (mode !== 'worktree') {
      historyCounts = await io.batchObjects(before.objects, async object => {
        guard();
        if (!object.bytes) { skipObject('HISTORY', object); return; }
        if (object.type === 'tree') { trees.set(object.oid, parseTree(object.bytes, owner)); return; }
        if (object.type === 'commit') {
          const match = /^tree ([a-f0-9]{40})\n/.exec(object.bytes.toString('utf8', 0, 46));
          if (!match) fault('GIT_INVENTORY_INVALID'); owner.retain(256); commitTrees.set(object.oid, match[1]);
        }
        await consume('HISTORY', object.bytes, object.oid, object.oid);
      }, onRecord, Math.max(1, Math.floor(limits.totalMs - (io.now() - began))));
      if (objectCountIssue(before.objects.length, historyCounts.objects, before.commits.length, historyCounts.commit)) fault('GIT_INVENTORY_INVALID');
      let associations = 0;
      // session exposes streaming HMAC with the same domain framing as id().
      const associationsId = ids.stream('associations');
      const walk = (treeOid, prefix, visiting = new Set()) => {
        if (visiting.has(treeOid) || !trees.has(treeOid)) fault('GIT_TREE_INVALID');
        visiting.add(treeOid);
        for (const entry of trees.get(treeOid)) {
          const file = prefix ? `${prefix}/${entry.name}` : entry.name;
          guard(); if (associations) associationsId.update('\n'); associationsId.update(ids.id('association', `${file}\0${entry.oid}`)); associations++;
          if (associations > 100000) fault('TOTAL_BYTES_LIMIT');
          if (entry.mode === '40000') walk(entry.oid, file, visiting);
          else if (entry.mode === '160000') issue('GITLINK_NOT_SCANNED');
          else { if (!before.objects.includes(entry.oid)) fault('GIT_INVENTORY_INVALID'); pathFinding('HISTORY', file, entry.oid); }
        }
        visiting.delete(treeOid);
      };
      for (const commit of before.commits) walk(commitTrees.get(commit), '');
      evidence.historyAssociations = { count: associations, id: associationsId.digest('hex') };
    }
    for (const cached of engineCache.values()) owner.release(cached.bytes); engineCache.clear();
    guard(); if (owner.children.size || owner.pending.size || owner.fileHandles.size || owner.parseHeld || owner.R) owner.fail('PROCESS_CLOSURE_UNVERIFIED');
    const after = await io.inventory(onRecord, ids);
    const changed = snapshotIssue(before.signature, after.signature);
    evidence.gitStable = !changed;
    if (changed) issue(changed);
    let stable = true;
    for (const [file, expected] of beforeFiles) {
      try { const bytes = await io.sourceBytes(file); if (ids.id('source-content', bytes) !== expected) stable = false; owner.release(bytes); }
      catch { stable = false; }
    }
    evidence.sourceStable = !sourceDrift && stable && beforeFiles.size === expectedSourceCount;
    if (!evidence.sourceStable) issue('SOURCE_UNSTABLE');
    evidence.byteInventory = { expected: expectedSourceCount, observed: beforeFiles.size,
      files: [...beforeFiles].map(([file, contentId]) => ({ fileId: ids.id('file', file), contentId,
        publicInputId: before.files.includes(file) ? ids.id('input', `PUBLIC\0${file}`) : null,
        privateInputId: before.privateFiles.includes(file) ? ids.id('input', `PRIVATE\0${file}`) : null })) };
    // Reverify tool/config bytes and version after the same source snapshot.
    await io.verifyAssets(onRecord);
    guard();
  } catch (error) { issue(safeCode(error)); owner.stop(safeCode(error)); }
  finally {
    for (const cached of engineCache.values()) owner.release(cached.bytes); engineCache.clear();
    if (owner.error) { owner.stop(owner.error); await owner.observeAll(); }
    evidence.closed = owner.children.size === 0 && owner.pending.size === 0 && owner.fileHandles.size === 0 && !owner.uncertain;
    if (!evidence.closed) issue('PROCESS_CLOSURE_UNVERIFIED');
    evidence.pin = assets ? { version: '8.30.1', manifestSha256: PIN_HASH, configSha256: assets.pin.stdinSha256,
      strictSha256: assets.pin.strictSha256, exeSha256: (assets.profile ?? assets.pin).exeSha256, licenseSha256: assets.pin.licenseSha256,
      ruleCount: assets.rules.size } : null;
    evidence.privacyProbe = privacy ?? null; evidence.historyObjects = historyCounts ?? null; evidence.indexObjects = indexCounts ?? null;
    evidence.scope = { publicWorktree: mode !== 'history', index: mode !== 'history', localReachableHistory: mode !== 'worktree',
      privateTargetedInputs: mode !== 'history', remote: false, reflogOrUnreachable: false,
      recursiveDecoding: false, supplementalText: ['BASE64_ONE_LEVEL', 'PERCENT_ONE_LEVEL', 'MEDIA_TEXT'],
      visualReview: ['PNG_CONTACT_SHEETS', 'WEBM_FRAME_SAMPLING'],
      windowBytes: limits.inputBytes, overlapBytes: 8192, archives: false,
      allSecretFormats: false, authenticationOrMailRuntimePrivacy: false };
    evidence.operation = owner.snapshot();
    const outcome = await finalizeReceipts(destination, evidence, findings, issues, issue,
      { began, now: io.now, guard, write: io.persist, remove: io.remove, owner });
    // Notification is not another commit gate; a throwing observer must not
    // change the activated result or prevent RAM key destruction.
    try { notify(`SECRET_AUDIT run=${run} result=${outcome.result} findings=${outcome.findings} issues=${issues.size} exit=${outcome.exit}`); }
    catch { /* Receipt authority/return remain frozen; no raw diagnostic fallback. */ }
    finally { ids.destroy(); owner.dispose(); }
    return outcome.exit;
  }
}
