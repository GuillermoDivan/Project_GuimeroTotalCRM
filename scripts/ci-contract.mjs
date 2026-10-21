// Only fixed metadata crosses the export boundary. This is not a general log sanitizer.
import path from 'node:path';
import { open, lstat, readdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { root, owned } from './qa-runtime.mjs';

export const layers = Object.freeze([
  'backend-lint', 'frontend-typecheck', 'frontend-format', 'frontend-build',
  'node-controls', 'backend-default', 'mysql-it', 'frontend-unit',
  'e2e-mock', 'e2e-h2', 'privacy-backend', 'business-api', 'business-browser', 'secret-scan',
]);
export const linuxOnly = new Set(['mysql-it', 'privacy-backend', 'business-api', 'business-browser']);
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export const platform = () => {
  if (process.arch !== 'x64' || !['linux', 'win32'].includes(process.platform)) throw new Error('PLATFORM');
  return process.platform === 'linux' ? 'linux-x64' : 'windows-x64';
};
export function requireThat(value) { if (!value) throw new Error('CONTRACT'); }
export const integer = value => Number.isSafeInteger(value) && value >= 0 && value <= 1000000000;
export const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function keys(value, expected) {
  requireThat(value && !Array.isArray(value) && typeof value === 'object'
    && Object.keys(value).sort().join() === [...expected].sort().join());
}

// Reject duplicate keys before using JSON.parse's last-key-wins object. Bounded input/depth.
export function parse(text) {
  requireThat(typeof text === 'string' && Buffer.byteLength(text) <= 4 * 1024 * 1024);
  const result = JSON.parse(text); let i = 0;
  const whitespace = () => { while (/\s/.test(text[i] ?? '') && i < text.length) i++; };
  const string = () => {
    const start = i++;
    while (i < text.length) {
      if (text[i] === '\\') i += 2;
      else if (text[i++] === '"') return JSON.parse(text.slice(start, i));
    }
    throw new Error('JSON');
  };
  const value = depth => {
    requireThat(depth <= 64); whitespace();
    if (text[i] === '"') { string(); return; }
    if (text[i] === '{') {
      const seen = new Set(); i++; whitespace(); if (text[i] === '}') { i++; return; }
      for (;;) {
        whitespace(); const key = string(); requireThat(!seen.has(key)); seen.add(key);
        whitespace(); i++; value(depth + 1); whitespace(); if (text[i++] === '}') return;
      }
    }
    if (text[i] === '[') {
      i++; whitespace(); if (text[i] === ']') { i++; return; }
      for (;;) { value(depth + 1); whitespace(); if (text[i++] === ']') return; }
    }
    while (i < text.length && !/[\s,}\]]/.test(text[i])) i++;
  };
  value(0); whitespace(); requireThat(i === text.length); return result;
}

export async function readBytes(relative, window = null) {
  const file = await owned(path.join(root, relative));
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat();
    requireThat(before.isFile() && before.nlink === 1 && before.size <= 4 * 1024 * 1024);
    if (window) requireThat(before.mtimeMs >= window.start && before.mtimeMs <= window.end);
    const bytes = Buffer.alloc(before.size + 1); let length = 0;
    while (length < bytes.length) {
      const read = await handle.read(bytes, length, bytes.length - length, length);
      if (!read.bytesRead) break; length += read.bytesRead;
    }
    const after = await handle.stat(), named = await lstat(await owned(file));
    requireThat(length === before.size && [after, named].every(s => !s.isSymbolicLink()
      && s.dev === before.dev && s.ino === before.ino && s.size === before.size && s.mtimeMs === before.mtimeMs));
    return bytes.subarray(0, length);
  } finally { await handle.close(); }
}
export async function readPrivate(relative, window = null) {
  return parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(relative, window)));
}
export function binding() {
  const run = process.env.GITHUB_RUN_ID, attempt = process.env.GITHUB_RUN_ATTEMPT, commit = process.env.GITHUB_SHA;
  if (run !== undefined || attempt !== undefined || commit !== undefined) {
    requireThat(/^\d{1,20}$/.test(run ?? '') && /^\d{1,6}$/.test(attempt ?? '') && /^[a-f0-9]{40}$/.test(commit ?? ''));
    return digest(JSON.stringify([run, attempt, commit, platform()]));
  }
  return null;
}
export function validateSummary(report, expectedBinding) {
  keys(report, ['schema', 'platform', 'sourceSha256', 'runSha256', 'bindingSha256', 'status', 'layers']);
  requireThat(report.schema === 1 && report.platform === platform() && sha(report.sourceSha256)
    && sha(report.runSha256) && (report.bindingSha256 === null || sha(report.bindingSha256))
    && report.bindingSha256 === expectedBinding && Array.isArray(report.layers) && report.layers.length === layers.length);
  report.layers.forEach((row, index) => {
    keys(row, ['layer', 'required', 'status', 'reason', 'exitCode', 'tests', 'failed', 'skipped', 'violations', 'coverage', 'identitySha256']);
    requireThat(row.layer === layers[index] && row.required === !(report.platform === 'windows-x64' && linuxOnly.has(row.layer))
      && ['PASSED', 'FAILED', 'BLOCKED', 'INCOMPLETE', 'NOT_APPLICABLE'].includes(row.status)
      && ['NONE', 'PRODUCER_FAILED', 'SOURCE_HOLD', 'PLATFORM_SCOPE', 'ASSETS_REQUIRED', 'PREREQUISITE', 'REPORT_REJECTED', 'CAPTURE_REJECTED'].includes(row.reason)
      && (row.exitCode === null || integer(row.exitCode)) && ['tests', 'failed', 'skipped'].every(k => integer(row[k]))
      && (row.violations === null || integer(row.violations))
      && Array.isArray(row.coverage) && row.coverage.every(n => integer(n) && n <= 10000)
      && Array.isArray(row.identitySha256) && row.identitySha256.every(sha));
    requireThat(new Set(row.identitySha256).size === row.identitySha256.length);
    requireThat(row.required ? row.status !== 'NOT_APPLICABLE' : row.status === 'NOT_APPLICABLE');
    requireThat(row.status === 'PASSED' ? row.reason === 'NONE' : row.reason !== 'NONE');
    if (row.status === 'PASSED') {
      requireThat(row.exitCode === 0 && row.failed === 0 && row.skipped === 0 && row.reason === 'NONE');
      if (row.layer === 'backend-lint') requireThat(row.violations === 0);
      if (['node-controls', 'backend-default', 'mysql-it', 'frontend-unit', 'e2e-mock', 'e2e-h2', 'privacy-backend', 'business-api', 'business-browser'].includes(row.layer)) requireThat(row.tests > 0);
      if (['backend-default', 'frontend-unit'].includes(row.layer)) requireThat(row.coverage.length === 3 && row.coverage.every(n => n >= 8100));
    }
  });
  requireThat(report.status === (report.layers.every(r => !r.required || r.status === 'PASSED') ? 'PASSED' : 'FAILED'));
}
export async function assertExportDirectory(directory) {
  requireThat(JSON.stringify((await readdir(await owned(directory))).sort()) === '["summary.json"]');
}
