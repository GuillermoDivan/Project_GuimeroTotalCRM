import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDockerReadProjection } from './qa-docker-read-projection.mjs';
const rejected = () => ({ schema: 2, scope: 'REAL_DOCKER_CLIENT_READONLY_NOT_HISTORICAL_CAUSE', phase: 'CLIENT_FACTORY', cause: 'DOCKER_ENV_NOT_FOUND', signals: ['DOCKER_ENV_NOT_FOUND'],
  clientApi: 'UNKNOWN', minimumApi: 'UNKNOWN', serverApi: 'UNKNOWN', factoryCalled: true, infoCalled: false, versionCalled: false, daemonVerified: false,
  clientClosed: false, ownership: 'NOT_OBTAINED', clientClose: 'NOT_OBTAINED', captureSafe: true, readOnlyGuards: true, providers: [], result: 'REJECTED',
  discovery: { applicable: 'YES', configuredEndpoint: 'MATCH', selectedStrategy: 'UNKNOWN', selectedEndpoint: 'UNKNOWN', endpointKind: 'NPIPE', transport: 'UNKNOWN', firstInfo: 'UNKNOWN', ownInfo: 'NOT_CALLED', rootClass: 'ILLEGAL_STATE' } });
const connected = () => ({ ...rejected(), phase: 'DAEMON_VERSION', cause: 'UNCLASSIFIED', signals: [], serverApi: '1.51', ownership: 'GLOBAL_FACTORY_NONOWNED', clientClose: 'NOT_OWNED_NOT_CLOSED',
  infoCalled: true, versionCalled: true, daemonVerified: true, result: 'CONNECTED', discovery: { ...rejected().discovery, selectedStrategy: 'ENVIRONMENT', selectedEndpoint: 'MATCH', rootClass: 'NONE', transport: 'AVAILABLE', firstInfo: 'SUCCEEDED', ownInfo: 'SUCCEEDED' } });
test('readonly rejection stays valid without a returned client or invented API', () => {
  const value = rejected(); assert.equal(validateDockerReadProjection(value), value);
});
test('scoped connection does not claim global ownership or physical client close', () => {
  const value = connected(); assert.equal(validateDockerReadProjection(value), value); assert.equal(value.clientClosed, false);
  for (const patch of [{ clientClosed: true }, { ownership: 'PRIVATE_OWNED' }, { clientClose: 'CLOSED' }, { infoCalled: false }, { versionCalled: false }, { daemonVerified: false }, { captureSafe: false }, { readOnlyGuards: false }])
    assert.throws(() => validateDockerReadProjection({ ...connected(), ...patch }), /PROBE_PROJECTION_REJECTED/);
  assert.throws(() => validateDockerReadProjection({ ...rejected(), result: 'CONNECTED' }), /PROBE_PROJECTION_REJECTED/);
});
test('closed discovery fields reject raw endpoints roots and sentinels before publication', () => {
  for (const field of Object.keys(rejected().discovery)) assert.throws(() => validateDockerReadProjection({ ...rejected(), discovery: { ...rejected().discovery, [field]: 'fixture-private-value' } }), /PROBE_PROJECTION_REJECTED/);
  for (const patch of [{ message: 'fixture-private-value' }, { phase: 'FREE_PHASE' }, { schema: 1 }, { signals: ['unclassified error'] }, { providers: ['FreeProvider'] }])
    assert.throws(() => validateDockerReadProjection({ ...rejected(), ...patch }), /PROBE_PROJECTION_REJECTED/);
});
test('API evidence requires a signal paired with bounded versions, not metadata defaults', () => {
  const observed = { ...rejected(), cause: 'API_TOO_OLD', signals: ['API_TOO_OLD'], clientApi: '1.32', minimumApi: '1.40' };
  assert.equal(validateDockerReadProjection(observed), observed); // Fabricated wire shape, not a daemon observation.
  for (const patch of [{ signals: ['DOCKER_ENV_NOT_FOUND'] }, { clientApi: 'UNKNOWN' }, { minimumApi: 'UNKNOWN' }, { clientApi: '1.44' }, { clientApi: '1.32 fixture-private-value' }])
    assert.throws(() => validateDockerReadProjection({ ...observed, ...patch }), /PROBE_PROJECTION_REJECTED/);
});
test('own info failure is a rejection, never an unobserved daemon identity or connection', () => {
  const failed = { ...rejected(), phase: 'DAEMON_INFO', infoCalled: true, ownership: 'GLOBAL_FACTORY_NONOWNED', clientClose: 'NOT_OWNED_NOT_CLOSED',
    discovery: { ...rejected().discovery, ownInfo: 'FAILED', rootClass: 'SOCKET' } };
  assert.equal(validateDockerReadProjection(failed), failed);
  assert.throws(() => validateDockerReadProjection({ ...failed, daemonVerified: true }), /PROBE_PROJECTION_REJECTED/);
  assert.throws(() => validateDockerReadProjection({ ...failed, result: 'CONNECTED' }), /PROBE_PROJECTION_REJECTED/);
});
