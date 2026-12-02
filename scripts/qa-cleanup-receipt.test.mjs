import test from 'node:test';
import assert from 'node:assert/strict';
import { Processes } from './qa-runtime.mjs';

test('cleanup reports the resource state after disposal completes', async () => {
  const processes = new Processes({ CRM_QA_RUN_ID: 'cleanup-test' }, undefined, { paused: () => false });
  const capability = {}; let disposed = false;
  processes.resources = {
    capabilities: () => [capability],
    dispose: async () => { await Promise.resolve(); disposed = true; },
    summary: () => ({ registeredResourcesClosed: true, diagnosticScope: 'registered-direct-resources-only',
      resources: [{ resourceId: 'test', verified: true, disposed }] }),
  };
  processes.cooperativeStop = async () => {};
  const result = await processes.cleanup();
  assert.equal(result.verified, true);
  assert.equal(result.resources[0].disposed, true);
});

test('cleanup remains unverified if disposal fails', async () => {
  const processes = new Processes({ CRM_QA_RUN_ID: 'cleanup-test' }, undefined, { paused: () => false });
  processes.resources = {
    capabilities: () => [{}],
    dispose: async () => { throw new Error('close failed'); },
    summary: () => ({ registeredResourcesClosed: true, diagnosticScope: 'registered-direct-resources-only',
      resources: [{ resourceId: 'test', verified: true, disposed: false }] }),
  };
  processes.cooperativeStop = async () => {};
  const result = await processes.cleanup();
  assert.equal(result.verified, false);
  assert.equal(result.resources[0].disposed, false);
});
