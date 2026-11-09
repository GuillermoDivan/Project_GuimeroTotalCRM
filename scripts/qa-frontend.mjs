import path from 'node:path';
import { readFile, readdir, open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { frontend, cache, owned, shaFile, hash, exists } from './qa-runtime.mjs';

// Frontend only: one global pool (including directory jobs), not one pool per directory.
// Sixteen jobs limit handles/read buffers (<=16 x 64KiB); this is not a total RSS guarantee.
export function frontendInstallationDigest(directory, { io = { owned, readdir, open } } = {}) {
  const ignore = new Set(['.bin', '.cache', '.vite']);
  const tree = { directory, children: [] };
  let queue = [tree], next = 0, active = 0, failed = false;
  const fail = error => { if (!failed) { failed = true; tree.failure = error; queue = []; next = 0; } };
  const operation = digest();
  // The caller's pending operation retains the original handles even if a close rejects.
  // A private, non-enumerable anchor, not an external closure/adoption API.
  Object.defineProperty(operation, Symbol('frontend-digest-retention'), { value: tree });
  return operation;

  async function digest() {
  await io.owned(directory);
  await new Promise((resolve, reject) => {
    async function run(job) {
      try {
        if (job.directory) {
          await io.owned(job.directory);
          if (failed) return;
          const entries = await io.readdir(job.directory, { withFileTypes: true });
          if (failed) return;
          for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            if (ignore.has(entry.name) || entry.name.startsWith('.env')) continue;
            const file = path.join(job.directory, entry.name);
            if (entry.isSymbolicLink()) throw new Error('Linked source/cache entry rejected');
            const child = entry.isDirectory() ? { directory: file, children: [] } : entry.isFile() ? { file } : null;
            if (child) { job.children.push(child); queue.push(child); }
          }
        } else {
          const handle = job.handle = await io.open(job.file, 'r');
          job.closeState = 'OPEN';
          try {
            if (failed) return;
            const digest = createHash('sha256'), buffer = Buffer.allocUnsafe(64 * 1024);
            while (!failed) {
              const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
              if (failed) return;
              if (!bytesRead) break;
              digest.update(buffer.subarray(0, bytesRead));
            }
            if (!failed) job.row = { file: path.relative(directory, job.file).replaceAll(path.sep, '/'), sha256: digest.digest('hex') };
          } catch (error) {
            // Stop admission before awaiting close, not only when this worker settles.
            fail(error); throw error;
          } finally {
            job.closeState = 'CLOSING';
            try {
              await handle.close();
              job.closeState = 'CLOSED'; delete job.handle;
            } catch (error) {
              job.closeState = 'UNKNOWN'; job.closeError = error;
              fail(error); // No retry or interpretation of errno as proof of closure.
            }
          }
        }
      } catch (error) { fail(error); }
      finally {
        // UNKNOWN retains its slot and original handle; peers still drain normally.
        if (job.closeState !== 'UNKNOWN') active--;
        pump();
      }
    }
    function pump() {
      while (!failed && active < 16 && next < queue.length) {
        const job = queue[next]; queue[next++] = null; active++;
        void run(job); // run observes every failure and drains all admitted jobs before settlement.
      }
      if (!active && (failed || next === queue.length)) {
        if (failed) reject(tree.failure); else resolve();
      }
    }
    pump();
  });
  // Ordinal tree flattening preserves the old per-directory localeCompare + DFS order.
  // Sorting complete relative paths would not preserve that contract.
  const files = [];
  function flatten(node) {
    if (node.children) node.children.forEach(flatten);
    else files.push(node.row);
  }
  flatten(tree);
  return { sha256: hash(JSON.stringify(files)), files };
  }
}

const required = ['@angular/cli', '@angular/build', 'vitest', '@vitest/coverage-v8', '@playwright/test', 'playwright', 'playwright-core'];
export async function installedFrontend(directory = frontend) {
  await owned(directory);
  const lockFile = await owned(path.join(directory, 'package-lock.json'));
  const lock = JSON.parse(await readFile(lockFile, 'utf8'));
  const installed = {};
  for (const name of required) {
    const expected = lock.packages?.[`node_modules/${name}`]?.version;
    const file = await owned(path.join(directory, 'node_modules', name, 'package.json'));
    if (!expected || !await exists(file)) throw new Error('Locked frontend dependency missing; explicit preparation required');
    const actual = JSON.parse(await readFile(file, 'utf8')).version;
    if (actual !== expected) throw new Error('Installed frontend dependency differs from lock; explicit preparation required');
    installed[name] = actual;
  }
  const browsers = JSON.parse(await readFile(await owned(path.join(directory, 'node_modules', 'playwright-core', 'browsers.json')), 'utf8'));
  const chromium = browsers.browsers.find(browser => browser.name === 'chromium');
  if (!chromium) throw new Error('Locked Chromium metadata missing');
  return { lockSha256: await shaFile(lockFile), installed, revision: chromium.revision, chromium: chromium.browserVersion,
    installationSha256: (await frontendInstallationDigest(path.join(directory, 'node_modules'))).sha256 };
}
export async function frontendReceipt(directory = frontend, cacheDirectory = cache, receiptOverride) {
  const actual = await installedFrontend(directory);
  const receipt = receiptOverride || JSON.parse(await readFile(await owned(path.join(cacheDirectory, 'frontend-receipt.json')), 'utf8'));
  if (receipt.schema !== 2 || receipt.node !== '24.14.1' || receipt.npm !== '11.11.0'
      || receipt.lockSha256 !== actual.lockSha256 || receipt.installationSha256 !== actual.installationSha256
      || JSON.stringify(receipt.installed) !== JSON.stringify(actual.installed) || receipt.revision !== actual.revision) {
    throw Object.assign(new Error('Frontend preparation receipt stale/missing; run explicit prepare --downloads, no automatic install'), { code: 'FRONTEND_RECEIPT_STALE' });
  }
  return { actual, receipt };
}
export async function browserReceipt(directory = frontend, cacheDirectory = cache, receiptOverride) {
  const { actual, receipt } = await frontendReceipt(directory, cacheDirectory, receiptOverride);
  const executable = await owned(path.join(cacheDirectory, receipt.browser.executable));
  if (!executable.startsWith(path.join(cacheDirectory, 'browsers') + path.sep) || !await exists(executable)
      || receipt.browser.playwright !== actual.installed.playwright || receipt.browser.chromium !== actual.chromium
      || await shaFile(executable) !== receipt.browser.executableSha256) {
    throw new Error('Prepared Chromium binding changed; explicit preparation required before browser suite');
  }
  return { executable, browser: receipt.browser, actual };
}
