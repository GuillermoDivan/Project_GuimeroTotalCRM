// Future explicit preparation only, shared by the local adapter and Actions. No module-load effects.
import path from 'node:path';
import { mkdir, readFile, writeFile, lstat } from 'node:fs/promises';
import { root, owned, cache } from './qa-runtime.mjs';
import { capture, successful } from './ci-process.mjs';
import { digest, requireThat } from './ci-contract.mjs';

async function acquire(url, destination, expected) {
  const file = await owned(destination); let present = false;
  try { present = (await lstat(file)).isFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!present) {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
    requireThat(response.ok && response.body);
    const reader = response.body.getReader(), chunks = []; let size = 0;
    try {
      for (;;) {
        const next = await reader.read(); if (next.done) break;
        size += next.value.byteLength; requireThat(size <= 32 * 1024 * 1024); chunks.push(Buffer.from(next.value));
      }
    } finally { await reader.cancel(); }
    const bytes = Buffer.concat(chunks); requireThat(digest(bytes) === expected);
    await writeFile(await owned(file), bytes, { flag: 'wx', mode: 0o600 });
  }
  requireThat(digest(await readFile(await owned(file))) === expected);
}
export async function prepareScanner(env, run = (exe, args) => capture(exe, args, env)) {
  requireThat(process.platform === 'win32' && process.arch === 'x64');
  const pinBytes = await readFile(await owned(path.join(root, 'config/secret-audit/pin.json')));
  requireThat(digest(pinBytes) === '714f94ad49b430c1ecf312b2fd43e76d41f765d47e6fad2a89aa1644db4afdd9');
  const pin = JSON.parse(pinBytes), directory = await owned(path.join(cache, 'gitleaks/8.30.1/windows-x64'));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const zip = path.join(directory, 'gitleaks_8.30.1_windows_x64.zip');
  await acquire('https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_windows_x64.zip', zip, pin.zipSha256);
  let extracted = false;
  try { extracted = (await lstat(await owned(path.join(directory, 'gitleaks.exe')))).isFile(); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  // Verified official archive only; no caller-selected archive, destination or executable.
  if (!extracted) successful(await run('tar.exe', ['-xf', zip, '-C', directory]));
  for (const [file, expected] of [['gitleaks.exe', pin.exeSha256], ['LICENSE', pin.licenseSha256]])
    requireThat(digest(await readFile(await owned(path.join(directory, file)))) === expected);
  await acquire('https://raw.githubusercontent.com/gitleaks/gitleaks/v8.30.1/config/gitleaks.toml', path.join(directory, 'official.toml'), pin.officialSha256);
  // The original scanner re-verifies all assets, rules and executable version before/after scanning.
}

export async function prepare(javaHome, env) {
  const state = { maven: false, frontend: false, scanner: false, mysql: false, captureVerified: true };
  const run = async (exe, args, cwd) => {
    const result = await capture(exe, args, env, cwd);
    if (!result.verified) state.captureVerified = false;
    return result;
  };
  requireThat(process.version === 'v24.14.1');
  const java = await run(path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'), ['-version']);
  const npm = await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--version']);
  requireThat(java.verified && java.code === 0 && /version "21\.0\.12"/.test(java.stderr)
    && /21\.0\.12\+8/.test(java.stderr) && npm.verified && npm.code === 0 && npm.stdout.trim() === '11.11.0');
  const maven = await run(process.execPath, [path.join(root, 'scripts/qa.mjs'), 'prepare', '--downloads', '--java-home', javaHome]);
  state.maven = maven.verified && maven.code === 0;
  // Tooling installation is explicit preparation; no global npm/JDK/OS installation or browser hold bypass.
  const install = await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--no-audit', '--no-fund'], path.join(root, 'frontend'));
  state.frontend = install.verified && install.code === 0;
  if (process.platform === 'linux') {
    const image = 'mysql:8.0.36@sha256:a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964';
    const pulled = await run('docker', ['pull', image]);
    if (pulled.verified && pulled.code === 0) {
      const tagged = await run('docker', ['tag', image, 'mysql:8.0.36']);
      state.mysql = tagged.verified && tagged.code === 0;
    }
  }
  if (process.platform === 'win32') {
    try { await prepareScanner(env, run); state.scanner = true; }
    catch { state.captureVerified = false; console.error('CI055 code=SCANNER_ASSETS_REJECTED_EXPORT_BLOCKED'); }
  }
  return state;
}
