// Worker-thread target, reachable only from the bound frontend child. No application/browser bootstrap.
import path from 'node:path';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { realpath } from 'node:fs/promises';
import { closeFrontendBuilder, frontendCheck as check, frontendCanaries } from './qa-privacy-frontend-contract.mjs';
import { installFrontendNativeGuard } from './qa-privacy-frontend-native.mjs';
import { openControlReceiver } from './qa-process-effects.mjs';
import { owned, root } from './qa-runtime.mjs';
import { FrontendBuilderLifetime, FrontendFailureInjection } from './qa-privacy-frontend-lifecycle.mjs';

if (parentPort) {
  let run, receiver, stopped = false, primary = false, complete = false, closed = false, guard;
  const stopState = {}; let signalStop;
  const lifetime = new FrontendBuilderLifetime(), injection = new FrontendFailureInjection(); let jobSubscription;
  const stop = new Promise(resolve => { signalStop = resolve; });
  parentPort.on('message', message => { if (message !== 'STOP') { primary = true; } stopped = true; signalStop(); });
  try {
    check(workerData && Object.keys(workerData).sort().join() === 'scenario,workspace' && ['units', 'builder-stop', 'builder-failure'].includes(workerData.scenario));
    check(process.env.CRM_QA_CHECKOUT_ROOT === await realpath(root));
    const workspaceRoot = await owned(workerData.workspace); check(workspaceRoot.startsWith(path.join(root, 'reports', 'privacy-frontend') + path.sep));
    receiver = await openControlReceiver(process.env.CRM_QA_STOP_FILE, process.env.CRM_QA_RUN_ID, process.env.CRM_QA_CONTROL_RESOURCE, process.env.CRM_QA_CONTROL_HASH, owned);
    check(!await receiver.stopped() && await receiver.bootstrapAllowed()); // Retain a bound read FD before importing Angular/Vitest.
    const require = createRequire(path.join(workerData.workspace, 'frontend', 'package.json'));
    guard = installFrontendNativeGuard(require('node:child_process'), require('node:worker_threads'), syncBuiltinESMExports);
    const { workspaces, logging } = require('@angular-devkit/core');
    const { NodeJsSyncHost } = require('@angular-devkit/core/node');
    const { Architect, createBuilder } = require('@angular-devkit/architect');
    const { WorkspaceNodeModulesArchitectHost } = require('@angular-devkit/architect/node');
    const directory = path.join(workerData.workspace, 'frontend');
    const { workspace } = await workspaces.readWorkspace(directory, workspaces.createWorkspaceHost(new NodeJsSyncHost()));
    const logger = new logging.Logger('crm052-frontend');
    logger.subscribe(entry => { lifetime.logger(entry.level); if (['warn', 'error', 'fatal'].includes(entry.level)) process.stderr.write(entry.message + '\n'); });
    const host = new WorkspaceNodeModulesArchitectHost(workspace, directory), load = host.loadBuilder.bind(host);
    const buildPackage = path.dirname(require.resolve('@angular/build/package.json'));
    const unitIndex = path.join(buildPackage, 'src', 'builders', 'unit-test', 'index.js');
    const execute = require(unitIndex).execute; check(typeof execute === 'function');
    // Installed experimental execute API + ArchitectHost/createBuilder. Observe the REAL generator through final disposal,
    // including return() results after job unsubscription. No installed file, runner or Vitest implementation is replaced.
    const observedBuilder = createBuilder(lifetime.wrapExecute(execute));
    host.loadBuilder = info => info.name === '@angular/build:unit-test' ? Promise.resolve(observedBuilder) : load(info);
    globalThis[Symbol.for('crm052.frontend.builder.lifetime')] = lifetime;
    const architect = new Architect(host);
    check(!stopped);
    run = await architect.scheduleTarget({ project: 'gestion-crm', target: 'test' }, {
      runner: 'vitest', include: ['src/app/diagnostic-privacy.native.ts'], tsConfig: 'tsconfig.privacy.json', runnerConfig: 'vitest.privacy.config.ts',
      reporters: [path.join(workerData.workspace, 'scripts', 'qa-privacy-frontend-reporter.mjs')],
      watch: false, coverage: false, progress: false,
    }, { logger });
    jobSubscription = lifetime.observeJob(run.output); // Consume all outputs/errors/terminal, never firstValueFrom(run.result).
    parentPort.postMessage({ phase: 'SCHEDULED' });
    if (workerData.scenario === 'builder-failure') injection.raise();
    if (workerData.scenario === 'builder-stop') { await stop; }
    else {
      await Promise.race([lifetime.jobFinished.promise, stop.then(() => { throw new Error('PRIVACY_FRONTEND_CANCELLED'); })]);
      complete = !stopped;
    }
  } catch (error) { if (!injection.consume(error)) primary = true; }
  finally {
    let closeFailed = false;
    lifetime.seal(); // Prevent a not-yet-entered producer from bootstrapping after stop.
    if (run) try { await lifetime.awaitStopReady(); } catch { closeFailed = true; }
    try { await closeFrontendBuilder(run, stopState); } catch { closeFailed = true; }
    try { await lifetime.awaitClosed(); } catch { closeFailed = true; }
    // Attempt independent owned cleanup even if BuilderRun.stop failed; retain that failure permanently.
    if (guard) try {
      const require = createRequire(path.join(workerData.workspace, 'frontend', 'package.json'));
      const modules = path.join(workerData.workspace, 'frontend', 'node_modules') + path.sep;
      // Stop already-loaded worker-local esbuild services, including a nested locked version; never import a new tool during cleanup.
      for (const [file, loaded] of Object.entries(require.cache)) if (file.startsWith(modules) && /[\\/]esbuild[\\/]lib[\\/]main\.js$/.test(file)) {
        check(typeof loaded?.exports?.stop === 'function'); loaded.exports.stop();
      }
    } catch { closeFailed = true; }
    try { const native = await guard?.drain(); check(native?.closed === true); } catch { closeFailed = true; }
    finally {
      try { jobSubscription?.unsubscribe(); } catch { closeFailed = true; }
      try { lifetime.restore(); } catch { closeFailed = true; }
      try { guard?.restore(); } catch { closeFailed = true; }
      try { await receiver?.close(); } catch { closeFailed = true; }
    }
    try { if (!lifetime.diagnosticsClean(Object.values(frontendCanaries(process.env.CRM_QA_PRIVACY_NONCE)))) closeFailed = true; }
    catch { closeFailed = true; }
    closed = !closeFailed && lifetime.snapshot().closeVerified;
    if (workerData?.scenario === 'units') {
      const report = globalThis[Symbol.for('crm052.frontend.reporter')];
      complete = complete && report?.calls === 1 && report.complete === true && report.invalid === false;
    }
    const lifecycle = lifetime.snapshot();
    complete = complete && lifecycle.outputs > 0 && lifecycle.terminalSuccess && !lifecycle.producerFailed && !lifecycle.loggerErrors
      && lifecycle.vitestCreated > 0 && lifecycle.vitestCreated === lifecycle.vitestClosed && lifecycle.closeVerified;
    parentPort.postMessage({ phase: 'DRAINED', complete, closed, stopped, failed: primary, injectedFailure: injection.observed,
      lifecycle, native: guard?.summary() ?? { closed: false, processes: 0, threads: 0, errors: 0 } });
    parentPort.close(); process.exitCode = closed ? 0 : 1;
  }
}
