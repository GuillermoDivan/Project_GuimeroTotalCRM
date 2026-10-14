// Dynamic import keeps module-load failures inside the safe diagnostic boundary.
let stop = () => {};
const fail = () => { process.stderr.write('SECRET_AUDIT code=UNEXPECTED_FAILURE\n'); process.exitCode = 2; stop(); };
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
try {
  const module = await import('./secret-audit-core.mjs');
  stop = module.cancelOwned;
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const mode = process.argv[2] ?? 'audit';
  if (process.argv.length > 3 || !['audit', 'worktree', 'history'].includes(mode)) {
    process.stderr.write('SECRET_AUDIT code=INVALID_MODE\n'); process.exitCode = 2;
  } else process.exitCode = await module.audit(mode);
} catch { fail(); }
