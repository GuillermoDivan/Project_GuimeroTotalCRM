import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { frontend, cache, owned, exists, shaFile, hash, json, guardToolPaths } from './qa-runtime.mjs';
import { installedFrontend, browserReceipt } from './qa-frontend.mjs';
import { requireProcessEffectsActive } from './qa-process-effects.mjs';
import { BROWSER_FIXTURES_PAUSED } from './qa-process-ownership.mjs';

export async function browserProbe({ paused = BROWSER_FIXTURES_PAUSED, prepare = false, adapters } = {}) {
  requireProcessEffectsActive(paused); // BEFORE FS initialization, module loading, launch, close or descriptor write.
  if (adapters) { await adapters.initialize(); const browser = await adapters.launch(); await adapters.close(browser); await adapters.write(); return; }
  guardToolPaths();
  const require = createRequire(path.join(frontend, 'package.json'));
  const binding = prepare ? { actual: await installedFrontend() } : await browserReceipt();
  const actual = binding.actual, playwright = require('playwright');
  const executable = prepare ? await owned(playwright.chromium.executablePath()) : binding.executable;
  if (!executable.startsWith(path.join(cache, 'browsers') + path.sep) || !await exists(executable)) throw new Error('Own browser cache missing');
  const browser = await playwright.chromium.launch({ headless: true, executablePath: executable });
  const chromium = browser.version();
  await browser.close();
  if (chromium !== actual.chromium) throw new Error('Launched browser differs from locked metadata');
  const descriptor = { playwright: actual.installed.playwright, chromium, executable: path.relative(cache, executable).replaceAll(path.sep, '/'),
    executableSha256: await shaFile(executable), executableId: hash(path.relative(cache, executable).replaceAll(path.sep, '/')) };
  await json(path.join(cache, 'browser-observed.json'), descriptor);
  console.log(`CRM_QA_BROWSER playwright=${descriptor.playwright} chromium=${chromium} sha256=${descriptor.executableSha256} executableId=${descriptor.executableId}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  browserProbe({ prepare: process.argv[2] === '--prepare' }).catch(() => { console.error('Error: browser entry held or prerequisite invalid; no raw payload or automatic install'); process.exitCode = 1; });
}
