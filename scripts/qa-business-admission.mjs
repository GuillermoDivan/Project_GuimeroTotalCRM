import path from 'node:path';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { DirectResources } from './qa-process-effects.mjs';
import { writeJavaArguments } from './qa-java-arguments.mjs';
import { root, owned } from './qa-runtime.mjs';

const modes = Object.freeze(['bound', 'no-control', 'partial-control', 'early-stop', 'foreign-resource', 'foreign-operation', 'second-session', 'after-close']);
// Pure inventory, exported only so unit tests can reject drift without launching a child.
export const businessAdmissionModes = modes;
export async function runBusinessAdmission({ java, env, launcher, classpath, directory }) {
  const results = [];
  let cancelled = false, current = null;
  const cancel = () => { cancelled = true; const scope = current; if (scope) scope.controller.stop(scope.capability).catch(() => { scope.failed = true; }); };
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    for (const mode of modes) {
      if (cancelled) break;
      const run = `${new Date().toISOString().replace(/[^0-9]/g, '')}-${randomUUID()}`;
      const target = await owned(path.join(directory, `admission-${mode}`)); await mkdir(target);
      const controller = new DirectResources({ runId: run, guard: owned, checkoutRoot: root });
      const capability = await controller.prepare(path.join(target, 'control.ctl'));
      if (mode === 'partial-control' || mode === 'early-stop') await controller.prime(capability, mode === 'early-stop' ? 'stop' : 'partial');
      const operation = randomUUID();
      const argumentsFile = await writeJavaArguments(path.join(target, 'arguments'), ['-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8', '-Dspring.dotenv.enabled=false',
        '-cp', classpath, 'com.Guimero.GestionTotal.BusinessAdmissionMain', mode], launcher);
      let summary = null, unknown = false, bytes = 0, tail = '', stderrBytes = 0;
      const scope = { controller, capability, failed: false }; current = scope;
      let exit;
      try {
        const child = await controller.launch(capability, binding => {
          const environment = { ...env, ...binding, CRM_QA_RUN_ID: run, CRM_QA_BUSINESS_OPERATION: operation };
          if (mode === 'no-control') delete environment.CRM_QA_STOP_FILE;
          return spawn(java, [`@${argumentsFile.file}`], { env: environment, cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        }, (child, acknowledge) => {
          child.stdout.setEncoding('utf8');
          child.stdout.on('data', value => {
            bytes += Buffer.byteLength(value);
            if (bytes > 16384) { unknown = true; return; }
            tail += value;
            for (let end; (end = tail.indexOf('\n')) >= 0;) {
              const line = tail.slice(0, end).replace(/\r$/, ''); tail = tail.slice(end + 1);
              if (acknowledge(line)) continue;
              const notice = line.match(/^CRM_QA_BUSINESS_OUTPUT schema=1 run=([a-z0-9-]+) operation=([a-f0-9-]{36}) resource=([a-f0-9-]{36}) event=(RUNTIME_OBSERVED|STREAMS_INSTALLED|STREAMS_RESTORED|STREAM_RESTORATION_INCOMPLETE)$/);
              if (notice && notice[1] === run && notice[2] === operation && notice[3] === controller.binding(capability).CRM_QA_CONTROL_RESOURCE) continue;
              if (line.startsWith('CRM_QA_ADMISSION ') && summary === null) {
                try {
                  const parsed = JSON.parse(line.slice('CRM_QA_ADMISSION '.length));
                  if (Object.keys(parsed).sort().join() === 'captureSafe,closed,mode,observed,passed,schema' && parsed.schema === 1 && parsed.mode === mode
                    && ['observed', 'closed', 'captureSafe', 'passed'].every(key => typeof parsed[key] === 'boolean')) { summary = parsed; continue; }
                } catch { /* Unknown original output never grants authority. */ }
              }
              unknown = true;
            }
          });
          child.stderr.on('data', value => { stderrBytes += value.length; });
        });
        const deadline = setTimeout(() => { scope.failed = true; console.error('INCIDENCIA: native admission deadline; own cooperative stop requested.'); controller.stop(capability).catch(() => {}); }, 15000);
        try { exit = await child.done; } finally { clearTimeout(deadline); }
      } finally {
        current = null;
        try { await controller.dispose(capability); } finally { await argumentsFile.close(); }
      }
      const direct = controller.summary(), record = direct.resources[0];
      const bound = ['bound', 'second-session', 'after-close'].includes(mode);
      const rootClosed = record.exited && record.streamClosed && record.disposed && !record.failed;
      const protocolExpected = bound ? record.verified : record.bindings === 0 && record.closures === 0;
      // Rejected-before-BOUND is deliberately NOT represented as registeredResourcesClosed=true.
      const passed = !cancelled && !scope.failed && !!summary?.passed && summary.observed && summary.closed && summary.captureSafe
        && rootClosed && protocolExpected && exit.code === 0 && !exit.signal && !unknown && !tail && stderrBytes === 0;
      results.push({ mode, passed, expectedRejectedBeforeBinding: !bound, rootClosed, protocolExpected, direct, summary, exit, unknownOutput: unknown || !!tail, stderrBytes });
      if (!passed) { console.error(`INCIDENCIA: business admission control failed at ${mode}; no fixture startup authorized.`); break; }
    }
  } finally { process.off('SIGINT', cancel); process.off('SIGTERM', cancel); }
  const passed = !cancelled && results.length === modes.length && results.every(result => result.passed);
  const evidence = { schema: 1, scope: 'NATIVE_SESSION_ONLY_NO_JUNIT_DOCKER_OR_APP', passed, cancelled, tests: results.length, results };
  await writeFile(await owned(path.join(directory, 'admission-summary.json')), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  console.log(`CRM-054 admission controls tests=${results.length} result=${passed ? 'PASS' : 'FAIL_OR_INCOMPLETE'}`);
  return evidence;
}
