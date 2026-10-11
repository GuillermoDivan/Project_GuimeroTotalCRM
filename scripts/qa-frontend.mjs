import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { frontend, cache, owned, shaFile, treeDigest, exists } from './qa-runtime.mjs';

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
    installationSha256: (await treeDigest(path.join(directory, 'node_modules'), new Set(['.bin', '.cache', '.vite']))).sha256 };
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
