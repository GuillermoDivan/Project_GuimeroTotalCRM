import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from './qa-runtime.mjs';
const { Processes } = runtime;

test('frontend readiness is bound to its captured child and run', () => {
  assert.equal(typeof runtime.frontendBoundIdentity, 'function');
  assert.equal(runtime.frontendBoundIdentity('CRM_QA_FRONTEND port=4200', 'cleanup-test', 124),
    'CRM_QA_FRONTEND_SOURCE run=cleanup-test pid=124 port=4200');
  assert.equal(runtime.frontendBoundIdentity('CRM_QA_FRONTEND port=4201', 'cleanup-test', 124), null);
  assert.equal(runtime.frontendBoundIdentity('CRM_QA_FRONTEND port=4200', 'other run', 124), null);
  assert.equal(runtime.frontendBoundIdentity('CRM_QA_FRONTEND port=4200', 'cleanup-test', 0), null);
  assert.equal(runtime.safeLine('CRM_QA_FRONTEND_SOURCE run=cleanup-test pid=124 port=4200'), null);
});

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
