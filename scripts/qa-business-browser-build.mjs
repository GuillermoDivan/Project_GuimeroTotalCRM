// Own worker thread only. No broker nonce, credentials, token, Angular/page session or external env input.
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import path from 'node:path';
let run, subscription, stopping, completed = false,stopRequested=false,resolveStop;
const stopped=new Promise(resolve=>{resolveStop=resolve;});
const stop = () => run?(stopping ??= (async () => { await run.stop(); subscription?.unsubscribe(); })()):Promise.resolve();
parentPort.on('message', value => { if (value === 'STOP'){stopRequested=true;resolveStop();void stop().catch(() => {});} });
try {
  const require = createRequire(path.join(workerData.directory, 'package.json'));
  const { workspaces, logging } = require('@angular-devkit/core');
  const { NodeJsSyncHost } = require('@angular-devkit/core/node');
  const { Architect } = require('@angular-devkit/architect');
  const { WorkspaceNodeModulesArchitectHost } = require('@angular-devkit/architect/node');
  const { workspace } = await workspaces.readWorkspace(workerData.directory, workspaces.createWorkspaceHost(new NodeJsSyncHost()));
  const logger = new logging.Logger('crm054-build');
  logger.subscribe(entry => { if (['warn', 'error', 'fatal'].includes(entry.level)) process.stderr.write(entry.message + '\n'); });
  const architect = new Architect(new WorkspaceNodeModulesArchitectHost(workspace, workerData.directory));
  run = await architect.scheduleTarget({ project: 'gestion-crm', target: 'build', configuration: 'development' },
    { sourceMap: false, progress: false, outputPath: path.join(workerData.directory, 'dist'), deleteOutputPath: true }, { logger });
  if(stopRequested){await stop();throw new Error('BUSINESS_ANGULAR_BUILD_CANCELLED');}
  const result = await Promise.race([run.result,stopped.then(()=>{throw new Error('BUSINESS_ANGULAR_BUILD_CANCELLED');})]);
  if (!result.success || stopRequested) throw new Error('BUSINESS_ANGULAR_BUILD_FAILED');
  completed = true;
} catch { completed = false; }
finally {
  try { await stop(); } catch { completed = false; }
  parentPort.postMessage({ schema: 1, complete: completed, stopped: true }); parentPort.close();
}
