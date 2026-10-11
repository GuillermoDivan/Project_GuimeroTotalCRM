import { lstat, rm } from 'node:fs/promises';
import { owned } from './qa-runtime.mjs';

// One lifecycle boundary. Tests inject phase operations, never change host tools/permissions.
export async function releaseReservation(handle, file, identity) {
  try {
    const current = await lstat(await owned(file));
    if (current.dev !== identity.dev || current.ino !== identity.ino) throw new Error('Reservation identity changed; unknown reservation retained');
    await rm(file);
  } finally { await handle.close(); }
}
export function cancellationState() {
  return { cancelled: false, accepting: true, revision: 0, pending: [] };
}
export function admitCancellation(state, close, incident = () => {}) {
  if (!state.accepting || state.cancelled) return false;
  state.cancelled = true; state.revision++;
  // Observe rejection immediately: the finalizer may still be awaiting the active layer.
  // Keep the error as an outcome for final reconciliation; do not swallow or emit its raw message.
  if (close) state.pending.push(Promise.resolve().then(close).then(
    value => ({ value }), error => { incident(); return { failed: true, error }; }));
  return true;
}
export async function finalizeRun({ manifest, state, originalExitCode, cleanup, dockerCleanup, persist, privacy, release, dispose, incident = () => {} }) {
  let exitCode = originalExitCode;
  let canPersist = true;
  const failures = [];
  const failed = (phase, error) => {
    failures.push({ phase, code: ['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EIO', 'EEXIST'].includes(error?.code) ? error.code : 'FINALIZATION_FAILED' });
    exitCode ||= 1;
    incident(phase); // No native exception/path/payload dump; never retry a denied/failed write.
  };
  const reconcile = () => {
    if (state.cancelled) { exitCode = 130; manifest.result = 'CANCELLED'; }
    else if (failures.length || !manifest.cleanup?.verified || (manifest.dockerCleanup && !manifest.dockerCleanup.verified)) {
      exitCode ||= 1; manifest.result = 'INCOMPLETO';
    }
    manifest.exitCode = exitCode;
    manifest.originalExitCode = originalExitCode;
    manifest.reportFailures = failures;
    manifest.finishedAt = new Date().toISOString();
  };
  const pendingClose = async () => {
    for (const promise of state.pending.splice(0)) {
      const outcome = await promise;
      if (outcome.failed) failed('cancel-close', outcome.error);
    }
  };
  try {
    try { manifest.cleanup = await cleanup(); } catch (error) { manifest.cleanup = { verified: false }; failed('cleanup', error); }
    if (dockerCleanup) try { manifest.dockerCleanup = await dockerCleanup(); } catch (error) { manifest.dockerCleanup = { verified: false }; failed('docker-cleanup', error); }
    await pendingClose();
    try { manifest.privacy = await privacy(); } catch (error) {
      manifest.privacy = { verified: false, blockedForExport: true }; failed('privacy', error);
    }
  } finally {
    // Reservation release is independent of every reporting/cleanup failure, including cancellation during release.
    try { await release(); } catch (error) { failed('reservation-release', error); }
  }
  try {
    // Cancellation stays admitted through the FINAL write. If accepted during it, drain closure and write the new state.
    // At most one cancellation transition is admitted; no automatic retries after filesystem/permission errors.
    let revision;
    do {
      await pendingClose();
      revision = state.revision;
      reconcile();
      if (canPersist) try { await persist(manifest); } catch (error) { canPersist = false; failed('report-write', error); }
    } while (state.revision !== revision || state.pending.length);
    reconcile();
  } finally {
    // Synchronous completion point: no more awaits after cancel admission ends.
    state.accepting = false;
    dispose();
  }
  return exitCode;
}
