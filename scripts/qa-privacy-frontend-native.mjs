// Local to the dedicated Angular worker. Observe ONLY creation-returned handles; never discover/adopt/kill by PID.
export function installFrontendNativeGuard(childProcess, workerThreads, synchronize) {
  const records = []; const originals = new Map(); let sealed = false, restored = false;
  const before = () => { if (sealed || records.length >= 128) throw new Error('PRIVACY_FRONTEND_NATIVE_ADMISSION'); };
  const watch = (record, handle, event) => {
    record.handle = handle; // First statement after the creation call returns.
    handle.once('error', () => { record.error = true; });
    handle.once(event, code => { record.closed = true; record.exitCode = Number.isInteger(code) ? code : null; });
    return handle;
  };
  const save = (object, key, next) => { const old = object[key]; originals.set(key, { object, old }); object[key] = next; };
  const spawn = childProcess.spawn;
  save(childProcess, 'spawn', function(...args) {
    before(); const record = { kind: 'process', closed: false, error: false }; records.push(record);
    try { return watch(record, spawn.apply(this, args), 'close'); } catch (error) { record.error = true; record.closed = !record.handle; throw error; }
  });
  const Worker = workerThreads.Worker;
  save(workerThreads, 'Worker', class OwnedFrontendWorker extends Worker {
    constructor(...args) {
      before(); const record = { kind: 'thread', closed: false, error: false }; records.push(record);
      try { super(...args); watch(record, this, 'exit'); } catch (error) { record.error = true; record.closed = !record.handle; throw error; }
    }
  });
  // Unsupported launch forms fail BEFORE effects rather than hiding a helper outside the recorded scope.
  for (const key of ['exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync'])
    save(childProcess, key, () => { throw new Error('PRIVACY_FRONTEND_UNREGISTERED_LAUNCH'); });
  synchronize();
  return {
    async drain(timeoutMs = 15000) {
      sealed = true; const deadline = Date.now() + timeoutMs;
      while (records.some(record => !record.closed)) {
        if (Date.now() >= deadline) throw new Error('PRIVACY_FRONTEND_NATIVE_CLOSE_UNCONFIRMED');
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      return { processes: records.filter(record => record.kind === 'process').length, threads: records.filter(record => record.kind === 'thread').length,
        closed: records.every(record => record.closed), errors: records.filter(record => record.error).length };
    },
    restore() { if (!restored) { restored = true; for (const [key, { object, old }] of originals) object[key] = old; synchronize(); } },
    summary() { return { processes: records.filter(record => record.kind === 'process').length, threads: records.filter(record => record.kind === 'thread').length,
      closed: sealed && records.every(record => record.closed), errors: records.filter(record => record.error).length }; },
  };
}
