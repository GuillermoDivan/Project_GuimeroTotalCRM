import test from 'node:test';
import assert from 'node:assert/strict';
import * as receipts from './ci-receipts.mjs';

const run = '20261202000000000-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const identity = 'a'.repeat(64);
const report = () => ({ layer: 'frontend', runId: run, reason: 'passed', errors: 0,
  cases: [{ identity, result: 'passed', durationMs: 1 }] });

test('admits unique successful frontend cases bound to the run', () => {
  assert.equal(typeof receipts.frontendTestReceipt, 'function');
  assert.deepEqual(receipts.frontendTestReceipt(report(), run), { tests: 1, failed: 0, skipped: 0, identitySha256: [identity] });
});

test('rejects mismatched runs, repeated cases and non-passing results', () => {
  const wrong = report(); wrong.runId = 'other';
  const duplicate = report(); duplicate.cases.push({ ...duplicate.cases[0] });
  const skipped = report(); skipped.cases[0].result = 'skipped';
  const empty = report(); empty.cases = [];
  const interrupted = report(); interrupted.reason = 'interrupted';
  const invalidDuration = report(); invalidDuration.cases[0].durationMs = -1;
  const extra = report(); extra.cases[0].unexpected = true;
  for (const value of [wrong, duplicate, skipped, empty, interrupted, invalidDuration, extra])
    assert.throws(() => receipts.frontendTestReceipt(value, run));
});

test('checks frontend coverage counts and the required threshold', () => {
  const metric = { total: 100, covered: 82, skipped: 0, pct: 82 };
  const coverage = { scope: 'frontend-only', minimum: 81,
    counters: { statements: { ...metric }, branches: { ...metric }, functions: { ...metric }, lines: { ...metric } } };
  assert.equal(typeof receipts.frontendCoverageReceipt, 'function');
  assert.deepEqual(receipts.frontendCoverageReceipt(coverage), [8200, 8200, 8200]);
  const istanbul = structuredClone(coverage);
  istanbul.counters.branchesTrue = { total: 0, covered: 0, skipped: 0, pct: 'Unknown' };
  assert.deepEqual(receipts.frontendCoverageReceipt(istanbul), [8200, 8200, 8200]);
  const incorrect = structuredClone(coverage); incorrect.counters.branches.pct = 99;
  const low = structuredClone(coverage); low.counters.lines.covered = 80; low.counters.lines.pct = 80;
  const skipped = structuredClone(coverage); skipped.counters.lines.skipped = 1;
  for (const value of [incorrect, low, skipped]) assert.throws(() => receipts.frontendCoverageReceipt(value));
});

test('accepts only a successful frontend layer with a successful build', () => {
  const metric = { total: 100, covered: 82, skipped: 0, pct: 82 };
  const layer = { result: 'PASS', tests: 1, buildExitCode: 0,
    coverage: { statements: { ...metric }, branches: { ...metric }, functions: { ...metric }, lines: { ...metric } } };
  assert.equal(typeof receipts.frontendLayerReceipt, 'function');
  assert.doesNotThrow(() => receipts.frontendLayerReceipt(layer));
  assert.throws(() => receipts.frontendLayerReceipt({ ...layer, buildExitCode: 1 }));
  assert.throws(() => receipts.frontendLayerReceipt({ ...layer, unexpected: true }));
});

test('requires matching tests, coverage and verified cleanup before admitting a frontend outcome', () => {
  const metric = { total: 100, covered: 82, skipped: 0, pct: 82 };
  const counters = { statements: { ...metric }, branches: { ...metric }, functions: { ...metric }, lines: { ...metric } };
  const coverage = { scope: 'frontend-only', minimum: 81, counters };
  const manifest = { result: 'PASS', originalExitCode: 0, reportFailures: [], lockSha256: identity, installationSha256: identity, cleanup: { verified: true },
    privacy: { verified: true }, layers: { frontend: { result: 'PASS', tests: 1, buildExitCode: 0, coverage: counters } } };
  assert.equal(typeof receipts.frontendOutcome, 'function');
  assert.deepEqual(receipts.frontendOutcome(manifest, report(), coverage, run, identity),
    { tests: 1, failed: 0, skipped: 0, identitySha256: [identity], coverage: [8200, 8200, 8200] });
  for (const change of [m => { m.cleanup.verified = false; }, m => { m.privacy.verified = false; },
    m => { m.layers.frontend.tests = 2; }, m => { m.layers.frontend.coverage.lines.pct = 83; }, m => { m.lockSha256 = 'b'.repeat(64); }]) {
    const invalid = structuredClone(manifest); change(invalid);
    assert.throws(() => receipts.frontendOutcome(invalid, report(), coverage, run, identity));
  }
});
