import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { root, frontend, owned, environment, sourceSnapshot, treeDigest, shaFile, hash, json, OriginalOutputCapture, guardToolPaths } from './qa-runtime.mjs';
import { DirectResources, requireProcessEffectsActive } from './qa-process-effects.mjs';
import { frontendReceipt } from './qa-frontend.mjs';
import { cancellationState, admitCancellation, finalizeRun, releaseReservation } from './qa-finalizer.mjs';
import { frontendCanaries, frontendCheck as check, privacyFrontendModes, privacyFrontendSuite, validateFrontendReport, validateFrontendChild, projectFrontendChild } from './qa-privacy-frontend-contract.mjs';
import { FrontendReservationOwner } from './qa-privacy-frontend-lifecycle.mjs';

const omissions = new Set(['.bin', '.cache', '.vite']); // Exactly the existing installation-receipt hash domain, not public source exclusions.
const deadline = (promise, timeoutMs) => {
  let timer; return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('PRIVACY_FRONTEND_DEADLINE')), timeoutMs); })]).finally(() => clearTimeout(timer));
};
async function workspaceBindings(workspace) {
  const bindings = [];
  for (const name of ['frontend/src', 'frontend/public', 'scripts']) bindings.push({ name, ...(await treeDigest(path.join(workspace, name))) });
  for (const name of ['angular.json', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.spec.json', 'tsconfig.privacy.json', 'vitest.privacy.config.ts'])
    bindings.push({ name: `frontend/${name}`, sha256: await shaFile(path.join(workspace, 'frontend', name)) });
  return bindings;
}
async function copyWorkspace(directory, installed) {
  const workspace = await owned(path.join(directory, 'workspace')); await mkdir(workspace);
  const destination = path.join(workspace, 'frontend'); await mkdir(destination);
  for (const name of ['src', 'public', 'angular.json', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.spec.json', 'tsconfig.privacy.json', 'vitest.privacy.config.ts'])
    await cp(await owned(path.join(frontend, name)), path.join(destination, name), { recursive: true, errorOnExist: true, force: false,
      filter: source => !path.basename(source).startsWith('.env') });
  await cp(await owned(path.join(root, 'scripts')), path.join(workspace, 'scripts'), { recursive: true, errorOnExist: true, force: false,
    filter: source => !path.basename(source).startsWith('.env') });
  for (const [source, copied] of [[path.join(frontend, 'src'), path.join(destination, 'src')], [path.join(frontend, 'public'), path.join(destination, 'public')],
    [path.join(root, 'scripts'), path.join(workspace, 'scripts')]])
    check((await treeDigest(source)).sha256 === (await treeDigest(copied)).sha256, 'PRIVACY_FRONTEND_COPY_SOURCE_CHANGED');
  for (const name of ['angular.json', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.spec.json', 'tsconfig.privacy.json', 'vitest.privacy.config.ts'])
    check(await shaFile(path.join(frontend, name)) === await shaFile(path.join(destination, name)), 'PRIVACY_FRONTEND_COPY_SOURCE_CHANGED');
  await cp(await owned(path.join(frontend, 'node_modules')), path.join(destination, 'node_modules'), { recursive: true, errorOnExist: true, force: false,
    filter: source => !source.split(path.sep).some(part => omissions.has(part) || part.startsWith('.env')) });
  check((await treeDigest(path.join(destination, 'node_modules'), omissions)).sha256 === installed.installationSha256, 'PRIVACY_FRONTEND_COPY_CHANGED');
  const angular = JSON.parse(await readFile(path.join(destination, 'angular.json'), 'utf8'));
  angular.cli = { ...angular.cli, analytics: false, cache: { enabled: true, path: '.angular/cache' } };
  await writeFile(path.join(destination, 'angular.json'), JSON.stringify(angular)); // Own QA copy only; primary remains byte-bound.
  await mkdir(path.join(workspace, 'reports')); return workspace;
}
async function runActor({ controller, directory, workspace, env, run, nonce, scenario, state, actors }) {
  check(!state.cancelled, 'PRIVACY_FRONTEND_CANCELLED');
  const evidence = { scenario, scope: scenario === 'units' ? 'FOCAL_MOCK_JSDOM' : 'NATIVE_CONTROL_NOT_FRONTEND_PASS', status: 'PREPARED',
    exit: null, summary: null, report: null, reportFile: null, transportVerified: false };
  actors.push(evidence); // Keep incomplete/failed attempts, not only successfully returned actors.
  const capability = await controller.prepare(path.join(directory, `control-${scenario}.ctl`));
  if (scenario === 'prebound-stop') await controller.prime(capability, 'stop');
  const capture = new OriginalOutputCapture(4 * 1024 * 1024); let child, summary, invalid = false, scheduledSeen = false, buffer = '', stopPromise;
  const requestStop = () => stopPromise ??= controller.stop(capability);
  const acceptLine = line => {
    if (controller.acknowledge(capability, line)) return;
    if (line === `CRM_QA_FRONTEND_SCHEDULED scenario=${scenario}`) {
      if (scheduledSeen) { invalid = true; return; } scheduledSeen = true;
      if (scenario === 'builder-stop') { stopPromise = requestStop(); stopPromise.catch(() => { invalid = true; }); } return;
    }
    if (line.startsWith('CRM_QA_FRONTEND_END ') && !summary) {
      try { summary = JSON.parse(line.slice('CRM_QA_FRONTEND_END '.length)); } catch { invalid = true; } return;
    }
    invalid = true;
  };
  const reportFile = path.join(workspace, 'reports', `units-${randomUUID()}.json`);
  evidence.reportFile = path.relative(root, reportFile).replaceAll(path.sep, '/');
  try {
    child = await controller.launch(capability, binding => { check(!state.cancelled, 'PRIVACY_FRONTEND_CANCELLED'); return spawn(process.execPath, [path.join(root, 'scripts', 'qa-privacy-frontend-child.mjs')], {
      cwd: path.join(workspace, 'frontend'), env: { ...env, ...binding }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], serialization: 'json',
    }); }, process => {
      process.stdout.on('data', bytes => {
        try {
          buffer += capture.write('stdout', bytes); check(buffer.length <= 16384);
          for (let end; (end = buffer.indexOf('\n')) >= 0;) { const line = buffer.slice(0, end).replace(/\r$/, ''); buffer = buffer.slice(end + 1); acceptLine(line); }
        } catch { invalid = true; void requestStop().catch(() => {}); }
      });
      process.stderr.on('data', bytes => { try { capture.write('stderr', bytes); } catch { invalid = true; } });
      for (const name of ['stdout', 'stderr']) {
        process[name].once('end', () => { try { capture.end(name); } catch { invalid = true; } });
        process[name].once('error', () => { invalid = true; void requestStop().catch(() => {}); });
      }
    });
    await deadline(new Promise((resolve, reject) => child.child.send({ scenario, workspace, reportFile, nonce }, error => error ? reject(new Error('PRIVACY_FRONTEND_CONFIG_SEND')) : resolve())), 5000);
    const cancelled = setInterval(() => { if (state.cancelled) void requestStop().catch(() => { invalid = true; }); }, 50);
    let exit;
    try { exit = await deadline(child.done, 180000); }
    catch (error) { await requestStop(); try { await deadline(child.done, 20000); } catch { /* Keep incomplete actor/reservation; no signal fallback. */ } throw error; }
    finally { clearInterval(cancelled); }
    if (stopPromise) await stopPromise;
    evidence.exit = exit; evidence.summary = projectFrontendChild(summary);
    check(capture.verified() && !invalid && !buffer, 'PRIVACY_FRONTEND_TRANSPORT_INCOMPLETE');
    check(evidence.summary && evidence.summary.scheduled === scheduledSeen, 'PRIVACY_FRONTEND_SCHEDULE_IDENTITY');
    const original = capture.text('stdout') + capture.text('stderr');
    for (const value of [nonce, ...Object.values(frontendCanaries(nonce))]) for (const variant of [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]) check(!original.includes(variant), 'PRIVACY_FRONTEND_OUTPUT_LEAK');
    check(capture.channels.stderr.bytes === 0, 'PRIVACY_FRONTEND_UNCLASSIFIED_STDERR');
    evidence.transportVerified = true;
    validateFrontendChild(summary, scenario, exit);
    let report = null;
    if (scenario === 'units') {
      const bytes = await readFile(await owned(reportFile)); check(bytes.length > 0 && bytes.length <= 65536, 'PRIVACY_FRONTEND_REPORT_LIMIT');
      report = validateFrontendReport(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), run);
      check(report.cases.every(row => row.identity === hash(`${privacyFrontendSuite} ${row.id}`)), 'PRIVACY_FRONTEND_CASE_IDENTITY');
    }
    evidence.report = report; evidence.status = 'CONFORME'; return evidence;
  } finally {
    if (evidence.status !== 'CONFORME') { evidence.status = 'FAILED_OR_INCOMPLETE'; evidence.summary ??= projectFrontendChild(summary); }
    if (child && !controller.summary().resources.find(row => row.resourceId === controller.binding(capability).CRM_QA_CONTROL_RESOURCE)?.streamClosed)
      try { await requestStop(); await deadline(child.done, 20000); } catch { /* Summary remains unverified; never manufacture CLOSED. */ }
    await controller.dispose(capability);
  }
}
export async function runPrivacyFrontend() {
  requireProcessEffectsActive(); guardToolPaths();
  check(process.versions.node === '24.14.1', 'PRIVACY_FRONTEND_NODE_REQUIRED');
  const run = `frontend-${randomUUID()}`, directory = await owned(path.join(root, 'reports', 'privacy-frontend', run));
  const reservation = await owned(path.join(root, 'reports', 'qa-reservation.lock'));
  await mkdir(path.dirname(reservation), { recursive: true });
  const state = cancellationState(), controller = new DirectResources({ runId: run, guard: owned, checkoutRoot: root });
  const reservationOwner = new FrontendReservationOwner();
  const manifest = { schema: 1, run, scope: 'CRM052_FRONTEND_MOCK_JSDOM_FOCAL', result: 'INCOMPLETO', browser: 'NO EJECUTADO', database: 'MOCK_HTTP_ONLY',
    coverage: 'NO_FULL_COVERAGE_CLAIM', actors: [], sourceBindings: null, preparation: null };
  let source, installation, workspace, bindings, originalExitCode = 1;
  const cancel = () => admitCancellation(state, async () => { for (const capability of controller.capabilities()) await controller.stop(capability); });
  process.on('SIGINT', cancel); process.on('SIGTERM', cancel);
  try {
  try {
    manifest.phase = 'RESERVATION';
    const lock = await reservationOwner.acquire(open, reservation);
    await lock.writeFile(JSON.stringify({ run, pid: process.pid })); await mkdir(directory, { recursive: true });
    manifest.phase = 'SOURCE_BINDING'; source = await sourceSnapshot(); manifest.sourceBindings = source;
    manifest.phase = 'FRONTEND_RECEIPT'; const prepared = await frontendReceipt(); installation = prepared.actual;
    manifest.preparation = { lockSha256: installation.lockSha256, installationSha256: installation.installationSha256, versions: installation.installed,
      node: process.versions.node, npmReceiptOnly: prepared.receipt.npm };
    manifest.phase = 'WORKSPACE_COPY'; workspace = await copyWorkspace(directory, installation); bindings = await workspaceBindings(workspace);
    manifest.workspaceBindings = bindings;
    const env = environment(undefined, run);
    for (const key of Object.keys(env)) if (/^(DOCKER|TESTCONTAINERS)_/.test(key)) delete env[key];
    env.TEMP = env.TMP = env.TMPDIR = directory;
    const nonce = randomBytes(16).toString('hex');
    for (const scenario of privacyFrontendModes) {
      check(!state.cancelled, 'PRIVACY_FRONTEND_CANCELLED');
      manifest.phase = scenario;
      await runActor({ controller, directory, workspace, env, run, nonce, scenario, state, actors: manifest.actors });
    }
    manifest.result = 'PASS'; originalExitCode = 0;
  } catch (error) {
    manifest.failure = { phase: manifest.phase ?? 'RESERVATION', code: error?.code === 'FRONTEND_RECEIPT_STALE' ? 'FRONTEND_RECEIPT_STALE'
      : reservationOwner.conflict ? 'RESERVATION_CONFLICT' : reservationOwner.created && !reservationOwner.identity ? 'RESERVATION_IDENTITY_FAILED' : 'FAILED_OR_INCOMPLETE' };
    console.error('INCIDENCIA: privacy-frontend failed/held/incomplete; no raw assertion, URL or credential exported; no automatic retry.');
  }
  const code = await finalizeRun({ manifest, state, originalExitCode,
    cleanup: async () => {
      for (const capability of controller.capabilities()) await controller.dispose(capability);
      manifest.direct = controller.summary(); return { verified: manifest.direct.registeredResourcesClosed };
    },
    privacy: async () => {
      const after = await sourceSnapshot(); check(source && source.sha256 === after.sha256, 'PRIVACY_FRONTEND_SOURCE_CHANGED');
      if (workspace) {
        check(JSON.stringify(bindings) === JSON.stringify(await workspaceBindings(workspace)), 'PRIVACY_FRONTEND_WORKSPACE_CHANGED');
        const current = await frontendReceipt();
        check(current.actual.installationSha256 === installation.installationSha256 &&
          (await treeDigest(path.join(workspace, 'frontend', 'node_modules'), omissions)).sha256 === installation.installationSha256, 'PRIVACY_FRONTEND_INSTALLATION_CHANGED');
      }
      check(manifest.actors.length > 0 && manifest.actors.every(actor => actor.transportVerified && actor.summary?.captureSafe === true &&
        actor.summary.resourceClosed === true && (actor.scenario !== 'units' || actor.report?.captureSafe === true)), 'PRIVACY_FRONTEND_CAPTURE_NOT_VERIFIED');
      return { verified: true };
    },
    release: async () => {
      try { await reservationOwner.release(controller.summary().registeredResourcesClosed, (handle, identity) => releaseReservation(handle, reservation, identity)); }
      finally { manifest.reservation = reservationOwner.snapshot(); }
    },
    persist: value => json(path.join(directory, 'summary.json'), value),
    dispose: () => { process.off('SIGINT', cancel); process.off('SIGTERM', cancel); },
  });
  console.log(`CRM052 privacy-frontend result=${manifest.result} exit=${code}; focal mock-jsdom only.`); return code;
  } finally {
    try { await reservationOwner.close(); }
    finally { process.off('SIGINT', cancel); process.off('SIGTERM', cancel); }
  }
}
