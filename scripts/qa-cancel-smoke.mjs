import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { root, environment, Processes, owned, freePorts } from './qa-runtime.mjs';

// Optional local developer smoke; Windows uses the owned stop-file protocol, not a fake SIGINT PASS.
if (process.argv.length !== 4 || process.argv[2] !== '--java-home') throw new Error('Usage: node scripts/qa-cancel-smoke.mjs --java-home <existing-jdk21>');
const javaHome = path.resolve(process.argv[3]);
const env = environment(javaHome, 'cancel-smoke-driver');
const manager = new Processes(env);
const sentinelManager = new Processes(env);
const sentinel = await sentinelManager.start(process.execPath, [path.join(root, 'scripts', 'qa.mjs'), '--owned-node'], root, undefined, { controlled: true });
let runId, request, result;
let timer;
let phase = 'START';
const started = Date.now();
try {
  const child = await manager.start(process.execPath, [path.join(root, 'scripts', 'qa.mjs'), 'e2e-h2', '--java-home', javaHome], root, line => {
    const match = line.match(/^CRM_QA_READY run=([a-zA-Z0-9-]+) pid=\d+ java=21 profile=ddos-e2e db=H2$/);
    if (!match || request) return;
    runId = match[1];
    request = (async () => {
      const manifest = JSON.parse(await readFile(path.join(root, 'reports', 'test-runs', runId, 'manifest.json'), 'utf8'));
      if (manifest.runId !== runId || manifest.command !== 'e2e-h2') throw new Error('Cancellation target identity mismatch');
       if (!(await manager.cooperativeStop(child.capability)).accepted) throw new Error('Direct cancellation capability denied');
    })();
    request.catch(() => console.error('INCIDENCIA: cancel request failed; raw diagnostics withheld'));
  }, { controlled: true });
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Cancellation smoke timeout; inspect own driver/run PIDs before scoped cleanup')), 180000); });
  phase = 'WAIT_RUN';
  result = await Promise.race([child.done, deadline]);
  phase = 'VERIFY_REQUEST';
  if (request) await request;
  phase = 'VERIFY_EXIT';
  if (!runId || result.code !== 130) throw new Error('Cancellation smoke did not produce owned handshake and exit130');
  const manifest = JSON.parse(await readFile(path.join(root, 'reports', 'test-runs', runId, 'manifest.json'), 'utf8'));
  phase = 'VERIFY_MANIFEST';
  if (manifest.result !== 'CANCELLED' || !manifest.cleanup.verified || !manifest.privacy.verified) throw new Error('Cancelled run manifest/cleanup/privacy incomplete');
  const cleanup = JSON.parse(await readFile(path.join(root, 'reports', 'test-runs', runId, 'e2e-h2', 'cleanup.json'), 'utf8'));
  phase = 'VERIFY_FIXTURE';
  if (!cleanup.verified || cleanup.orderedPoolClose !== true || sentinel.child.exitCode !== null) throw new Error('Owned cleanup failed or unrelated sentinel was affected');
  phase = 'VERIFY_PORTS';
  await freePorts([8080, 4200]);
  console.log(`Cancellation smoke verified: run=${runId}, originalExit=130, sentinelSurvived=true, platform=${process.platform}, protocol=own-stop-file. Console SIGINT is NOT certified.`);
} catch {
  console.error(`INCIDENCIA: cancellation smoke incomplete phase=${phase} elapsedMs=${Date.now() - started} handshake=${Boolean(runId)} childExit=${result?.code ?? 'unobserved'}; raw diagnostics withheld, no PASS`);
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  const cleanup = await manager.cleanup();
  if (!cleanup.verified) { console.error('INCIDENCIA cancellation driver cleanup incomplete; no PASS'); process.exitCode = 1; }
  await sentinelManager.cooperativeStop(sentinel.capability); await sentinel.done;
  await sentinelManager.cleanup();
}
