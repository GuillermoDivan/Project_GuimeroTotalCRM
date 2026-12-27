// Safe CLI boundary, including module-load failures. No raw Error/path/message forwarding.
const fail = () => { console.error('CI055 code=INCOMPLETE_EXPORT_BLOCKED'); process.exitCode = 1; };
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
try {
  const mode = process.argv.length === 3 ? process.argv[2] : null;
  if (!['run', 'verify', 'scanner', 'browser-audit'].includes(mode)) throw new Error();
  const adapter = await import('./ci-validation.mjs');
  process.exitCode = mode === 'browser-audit' ? await adapter.browserAudit() : await adapter[mode]();
} catch { fail(); }
