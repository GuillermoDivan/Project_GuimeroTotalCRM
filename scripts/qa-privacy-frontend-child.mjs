import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { OriginalOutputCapture, owned, root } from './qa-runtime.mjs';
import { openControlReceiver } from './qa-process-effects.mjs';
import { frontendCanaries, frontendCheck as check, privacyFrontendModes, projectFrontendLifecycle } from './qa-privacy-frontend-contract.mjs';

export async function privacyFrontendChild() {
  let receiver, timer, worker, workerDone, drain, scheduled = false, cancelled = false, failure = false, resourceClosed = false;
  let scenario = 'INVALID'; const output = new OriginalOutputCapture(4 * 1024 * 1024);
  const protocol = process.stdout.write.bind(process.stdout), originalOut = process.stdout.write, originalErr = process.stderr.write;
  const captured = channel => function(value, encoding, callback) {
    try { output.write(channel, Buffer.isBuffer(value) ? value : Buffer.from(value, typeof encoding === 'string' ? encoding : 'utf8')); } catch { output.failed = true; }
    const done = typeof encoding === 'function' ? encoding : callback; if (done) queueMicrotask(done); return !output.failed;
  };
  const installedOut = process.stdout.write = captured('stdout'), installedErr = process.stderr.write = captured('stderr');
  let config;
  const stop = () => { cancelled = true; worker?.postMessage('STOP'); };
  try {
    check(process.argv.length === 2 && process.connected && process.env.CRM_QA_CHECKOUT_ROOT === await realpath(root));
    receiver = await openControlReceiver(process.env.CRM_QA_STOP_FILE, process.env.CRM_QA_RUN_ID, process.env.CRM_QA_CONTROL_RESOURCE, process.env.CRM_QA_CONTROL_HASH, owned);
    const ack = phase => protocol(`CRM_QA_CONTROL run=${process.env.CRM_QA_RUN_ID} resource=${process.env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${process.pid} phase=${phase}\n`);
    ack('BOUND');
    config = await new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(new Error('PRIVACY_FRONTEND_BOOTSTRAP_TIMEOUT')), 5000);
      process.once('message', value => { clearTimeout(timeout); resolve(value); }); });
    check(config && Object.keys(config).sort().join() === 'nonce,reportFile,scenario,workspace' && privacyFrontendModes.includes(config.scenario));
    scenario = config.scenario; frontendCanaries(config.nonce);
    const workspace = await owned(config.workspace); check(workspace.startsWith(path.join(root, 'reports', 'privacy-frontend') + path.sep));
    const reportFile = await owned(config.reportFile);
    check(path.dirname(reportFile) === path.join(workspace, 'reports') && /^units-[a-f0-9-]+\.json$/.test(path.basename(reportFile)));
    timer = setInterval(() => { void receiver.stopped().then(value => { if (value) stop(); }, () => { failure = true; stop(); }); }, 100);
    if (scenario === 'prebound-stop') {
      const deadline = Date.now() + 10000; while (!await receiver.stopped()) { check(Date.now() < deadline); await new Promise(resolve => setTimeout(resolve, 20)); }
      cancelled = true; resourceClosed = true;
    } else {
      check(await receiver.bootstrapAllowed() && !await receiver.stopped());
      const env = { ...process.env, CRM_QA_PRIVACY_NONCE: config.nonce, CRM_QA_PRIVACY_WORKSPACE: workspace, CRM_QA_REPORT_FILE: config.reportFile,
        NG_CLI_ANALYTICS: 'false', NG_BUILD_MAX_WORKERS: '1' };
      // The worker is an owned object, not a discovered PID or an external test executable.
      worker = new Worker(new URL('./qa-privacy-frontend-worker.mjs', import.meta.url), { workerData: { workspace, scenario }, env, stdout: true, stderr: true });
      const streamEnds = ['stdout', 'stderr'].map(name => new Promise((resolve, reject) => {
        worker[name].once('end', resolve); worker[name].once('error', () => { failure = true; reject(new Error('PRIVACY_FRONTEND_WORKER_STREAM')); });
      }));
      const streamsDone = Promise.all(streamEnds); streamsDone.catch(() => { failure = true; });
      worker.stdout.on('data', bytes => { try { output.write('stdout', bytes); } catch { output.failed = true; stop(); } });
      worker.stderr.on('data', bytes => { try { output.write('stderr', bytes); } catch { output.failed = true; stop(); } });
      worker.on('message', message => {
        if (message?.phase === 'SCHEDULED' && Object.keys(message).join() === 'phase' && !scheduled) {
          scheduled = true; protocol(`CRM_QA_FRONTEND_SCHEDULED scenario=${scenario}\n`);
        } else if (message?.phase === 'DRAINED' && !drain && Object.keys(message).sort().join() === 'closed,complete,failed,injectedFailure,lifecycle,native,phase,stopped'
          && ['closed', 'complete', 'failed', 'injectedFailure', 'stopped'].every(key => typeof message[key] === 'boolean') && message.native
          && projectFrontendLifecycle(message.lifecycle)
          && Object.keys(message.native).sort().join() === 'closed,errors,processes,threads' && typeof message.native.closed === 'boolean'
          && ['errors', 'processes', 'threads'].every(key => Number.isSafeInteger(message.native[key]) && message.native[key] >= 0 && message.native[key] <= 128)) drain = message;
        else { failure = true; stop(); }
      });
      workerDone = new Promise((resolve, reject) => { worker.once('error', () => { failure = true; reject(new Error('PRIVACY_FRONTEND_WORKER_ERROR')); }); worker.once('exit', code => resolve(code)); }).then(async code => { await streamsDone; return code; });
      const code = await workerDone;
      resourceClosed = code === 0 && scheduled && drain?.closed === true && drain.native?.closed === true && drain.lifecycle?.closeVerified === true;
    }
  } catch { failure = true; stop(); }
  finally {
    clearInterval(timer);
    if (worker && !resourceClosed) {
      worker.postMessage('STOP');
      // No terminate()/signal fallback: unconfirmed drain never grants CLOSED.
      if (workerDone) try { await workerDone; } catch { failure = true; }
    }
    let captureSafe = false;
    try {
      check(process.stdout.write === installedOut && process.stderr.write === installedErr);
      output.end('stdout'); output.end('stderr'); check(output.verified());
      const text = output.text('stdout') + output.text('stderr');
      for (const value of [config.nonce, ...Object.values(frontendCanaries(config.nonce))]) for (const variant of [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]) check(!text.includes(variant));
      captureSafe = true;
    } catch { captureSafe = false; }
    process.stdout.write = originalOut; process.stderr.write = originalErr;
    const passed = !failure && !drain?.failed && !cancelled && scenario === 'units' && resourceClosed && captureSafe && drain?.complete === true;
    try { await receiver?.close(); if (process.connected) process.disconnect(); } catch { resourceClosed = false; }
    if (receiver && resourceClosed) protocol(`CRM_QA_CONTROL run=${process.env.CRM_QA_RUN_ID} resource=${process.env.CRM_QA_CONTROL_RESOURCE} controlHash=${receiver.controlHash} receiver=${process.pid} phase=CLOSED\n`);
    protocol('CRM_QA_FRONTEND_END ' + JSON.stringify({ schema: 1, scenario, passed: passed && resourceClosed, resourceClosed, captureSafe, cancelled,
       failed: failure || !!drain?.failed || !!drain?.lifecycle?.producerFailed || !!drain?.lifecycle?.disposalFailed || !!drain?.lifecycle?.loggerErrors,
       scheduled, builderStopped: drain?.closed === true, injectedFailure: scenario === 'builder-failure' && drain?.injectedFailure === true && drain?.stopped === false,
      lifecycle: drain?.lifecycle ?? null, native: drain?.native ?? null }) + '\n');
    process.exitCode = passed && resourceClosed ? 0 : cancelled ? 130 : 1;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await privacyFrontendChild();
