// Pure diagnostic classifications ONLY, never action capabilities. No spawn, OS inspection, signals or cleanup.
// Fixed source state coordinated after QA§16 + architect632–661. No env/CLI override.
export const FIXTURE_PHASE = 'backend-default';
export const PROCESS_RUNNERS_PAUSED = false; // Direct capabilities enabled for the first real backend layer; not acceptance.
export const BROWSER_FIXTURES_PAUSED = true; // Angular/browser native validation remains in Parte2.
export function requireRunnerPhase(command) {
  if (!['backend', 'preflight', 'prepare', 'snapshot', 'privacy-backend'].includes(command))
    throw Object.assign(new Error('Layer held in backend-default fixture phase'), { code: 'FIXTURE_PHASE_HELD' });
}
export function parseCimObservation(output, capturedClock, status = 0) {
  const rows = [], gaps = [];
  if (status !== 0) gaps.push('CIM_QUERY_FAILED');
  for (const line of output.split(/\r?\n/).filter(Boolean)) {
    const match = line.match(/^(\d+)\|(\d+)\|(\d+)$/);
    if (match) rows.push({ pid: +match[1], parent: +match[2], born: match[3] });
    else { rows.push({ pid: -1, parent: -1, born: 'malformed', gap: true }); gaps.push('CIM_MALFORMED'); }
  }
  if (!rows.length) { gaps.push('CIM_EMPTY_UNPROVEN'); rows.push({ pid: -1, parent: -1, born: 'empty-unproven', gap: true }); }
  return { rows, clock: capturedClock, complete: gaps.length === 0, gaps };
}
function birth(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  return BigInt(value);
}
function identity(row) { return `${row.pid}:${row.born}`; }
function valid(row) {
  return Number.isSafeInteger(row?.pid) && row.pid > 0 && Number.isSafeInteger(row.parent) && row.parent >= 0 && birth(row.born) !== null;
}
function clock(value) {
  if (!value || typeof value !== 'object' || !['windows-utc-ticks', 'linux-boot-ticks', 'unit-test'].includes(value.domain)
      || typeof value.epoch !== 'string' || !value.epoch || birth(value.resolution) === null || birth(value.resolution) <= 0n
       || birth(value.before) === null || birth(value.after) === null || birth(value.before) > birth(value.after)) return null;
  return value;
}
export class OwnershipLedger {
  constructor(runId) { this.runId = runId; this.roots = new Map(); this.proofs = new Map(); this.incomplete = false; this.lastClock = null; this.reasons = new Set(); }
  deny(reason) { this.incomplete = true; this.reasons.add(reason); }
  registerRoot({ pid, parent, parentBorn, before, after, handle, clock: domain }) {
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isSafeInteger(parent) || birth(parentBorn) === null
        || birth(before) === null || birth(after) === null || birth(before) > birth(after) || !handle || this.roots.has(pid)) {
      this.deny('ROOT_REGISTRATION_INVALID'); throw new Error('Root ownership requires a native handle, parent birth and exact spawn window');
    }
    if (!clock(domain) || birth(after) - birth(before) > birth(domain.resolution) * 250n) { this.deny('ROOT_CLOCK_INVALID'); throw new Error('Root clock precision/epoch or spawn window is unproven'); }
    this.roots.set(pid, { pid, parent, parentBorn, before, after, handle, clock: domain, born: null, exited: false, invalid: false });
  }
  markRootExited(pid) { const root = this.roots.get(pid); if (root) root.exited = true; }
  observe(rows, observedAt, collector = { complete: false, gaps: ['NO_COLLECTOR_CONTRACT'] }) {
    const observation = clock(observedAt);
    if (!observation || !Array.isArray(rows)) { this.deny('INVALID_CLOCK'); return { owned: [], excluded: [], uncertain: [], inventoryComplete: false, processAbsence: false, reasons: [...this.reasons] }; }
    const now = birth(observation.before); // Never tolerate births later than the earliest trustworthy observation.
    if (this.lastClock && (observation.domain !== this.lastClock.domain || observation.epoch !== this.lastClock.epoch
        || observation.resolution !== this.lastClock.resolution || birth(observation.before) < birth(this.lastClock.after))) this.deny('CLOCK_REVERSE_OR_CHANGED');
    this.lastClock = observation;
    if (collector.complete !== true || collector.gaps?.length) this.deny('COLLECTOR_PARTIAL');
    for (const root of this.roots.values()) if (root.clock.domain !== observation.domain || root.clock.epoch !== observation.epoch || root.clock.resolution !== observation.resolution) this.deny('CLOCK_DOMAIN_MISMATCH');
    const table = new Map(), ambiguous = new Set();
    for (const row of rows) {
      if (!valid(row)) { this.deny('MALFORMED_ROW'); continue; }
      if (birth(row.born) > now) { this.deny('FUTURE_BIRTH'); continue; }
      if (table.has(row.pid)) { ambiguous.add(row.pid); table.delete(row.pid); this.incomplete = true; }
      else if (!ambiguous.has(row.pid)) table.set(row.pid, row);
    }
    const active = new Map(), excluded = [], uncertain = [];
    for (const root of this.roots.values()) {
      const row = table.get(root.pid), parent = table.get(root.parent);
      if (root.invalid || ambiguous.has(root.pid)) { this.incomplete = true; continue; }
      if (!parent || parent.born !== root.parentBorn) {
        root.invalid = true; this.incomplete = true; uncertain.push(root.pid); continue;
      }
      if (!root.born) {
        if (!row) { root.invalid = true; this.incomplete = true; continue; }
        if (!parent || parent.born !== root.parentBorn || row.parent !== root.parent || birth(row.born) <= birth(parent.born)
            || birth(row.born) - birth(parent.born) < birth(observation.resolution)
            || birth(row.born) < birth(root.before) || birth(row.born) > birth(root.after) || birth(row.born) > now) {
          root.invalid = true; this.incomplete = true; uncertain.push(root.pid); continue;
        }
        root.born = row.born;
        this.proofs.set(identity(row), { ...row, rootPid: root.pid, rootBorn: row.born, parentBorn: parent.born, root: true });
      }
      if (row && (row.born !== root.born || root.exited)) {
        root.invalid = true; this.incomplete = true; uncertain.push(root.pid); continue; // PID reused, never seed by numeric PID.
      }
      if (!row) { this.deny(root.exited ? 'EXITED_ROOT_TREE_COVERAGE_UNKNOWN' : 'MISSING_ROOT'); continue; }
      if (row) {
        if (!parent || parent.born !== root.parentBorn || row.parent !== root.parent) {
          root.invalid = true; this.incomplete = true; uncertain.push(root.pid); continue;
        }
        active.set(root.pid, this.proofs.get(identity(row)));
      }
    }
    // Only previously witnessed descendants can survive reparenting. Exact child birth and original root are required.
    for (const proof of this.proofs.values()) {
      if (proof.root) continue;
      const row = table.get(proof.pid), root = this.roots.get(proof.rootPid);
      if (!row || row.born !== proof.born) { this.deny('MISSING_OR_REUSED_CHILD'); continue; }
      if (!root || root.invalid || root.born !== proof.rootBorn) { this.incomplete = true; uncertain.push(row.pid); continue; }
      const previousParent = table.get(proof.parent);
      if (previousParent && previousParent.born !== proof.parentBorn) { this.incomplete = true; uncertain.push(row.pid); continue; }
      if (row.parent === proof.parent && previousParent?.born === proof.parentBorn && active.has(proof.parent)) active.set(row.pid, proof);
      else if (!previousParent) { this.deny('ORPHAN_PARENT_UNPROVEN'); uncertain.push(row.pid); }
      else { this.incomplete = true; uncertain.push(row.pid); }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const row of table.values()) {
        if (active.has(row.pid) || this.roots.has(row.pid)) continue;
        const parent = active.get(row.parent);
        if (!parent) {
          if (row.parent === 1 && [...this.roots.values()].some(root => root.born && birth(row.born) >= birth(root.born))) this.deny('UNOBSERVED_ORPHAN');
          continue;
        }
        const root = this.roots.get(parent.rootPid);
        if (birth(row.born) < birth(parent.born) || birth(row.born) < birth(root.born)) {
          excluded.push({ pid: row.pid, reason: 'PREDATES_VERIFIED_PARENT' }); continue;
        }
        // Equal/unknown precision cannot establish the new parent-child chronology conservatively.
        if (birth(row.born) === birth(parent.born) || birth(row.born) - birth(parent.born) < birth(observation.resolution) || birth(row.born) > now) {
          this.incomplete = true; uncertain.push(row.pid); continue;
        }
        const proof = { ...row, rootPid: root.pid, rootBorn: root.born, parentBorn: parent.born, root: false };
        this.proofs.set(identity(row), proof); active.set(row.pid, proof); changed = true;
      }
    }
    return { owned: this.incomplete ? [] : [...active.values()], excluded, uncertain: [...new Set(uncertain)], inventoryComplete: !this.incomplete,
      processAbsence: false, reasons: [...this.reasons] }; // Polling empty set is NOT containment/absence proof.
  }
  authorize(target, rows, observedAt, collector) {
    const decision = this.observe(rows, observedAt, collector);
    return decision.inventoryComplete && decision.owned.some(row => row.pid === target.pid && row.born === target.born
      && row.rootPid === target.rootPid && row.rootBorn === target.rootBorn);
  }
}
