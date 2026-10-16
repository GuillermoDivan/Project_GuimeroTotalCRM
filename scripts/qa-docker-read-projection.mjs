// Closed wire projection of the test-only readonly factory probe. No Docker/process/file effects.
export const dockerReadSignals = Object.freeze(['API_TOO_OLD', 'DOCKER_ENV_NOT_FOUND', 'AUTH_REJECTED', 'SOCKET_FAILURE', 'HOST_ROUTE_REJECTED', 'UNCLASSIFIED']);
const providers = ['TestcontainersHostPropertyClientProviderStrategy', 'EnvironmentAndSystemPropertyClientProviderStrategy', 'NpipeSocketClientProviderStrategy',
  'UnixSocketClientProviderStrategy', 'DockerDesktopClientProviderStrategy', 'RootlessDockerClientProviderStrategy', 'DockerMachineClientProviderStrategy'];
const phases = ['CAPTURE', 'ADMISSION', 'METADATA', 'GUARDS', 'CLIENT_FACTORY', 'SELECTED_ENDPOINT', 'DAEMON_INFO', 'DAEMON_VERSION', 'CLIENT_CLOSE'];
const fields = ['schema', 'scope', 'phase', 'cause', 'signals', 'clientApi', 'minimumApi', 'serverApi', 'factoryCalled', 'infoCalled', 'versionCalled',
  'daemonVerified', 'clientClosed', 'ownership', 'clientClose', 'discovery', 'captureSafe', 'readOnlyGuards', 'providers', 'result'];
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join() === [...keys].sort().join();
const oneOf = (value, allowed) => typeof value === 'string' && allowed.includes(value);
const versions = value => typeof value === 'string' && /^(UNKNOWN|1\.\d{1,3})$/.test(value);
export function validateDockerReadProjection(report) {
  const reject = () => { throw Object.assign(new Error('PROBE_PROJECTION_REJECTED'), { code: 'PROBE_PROJECTION_REJECTED' }); };
  if (!exact(report, fields) || report.schema !== 2 || report.scope !== 'REAL_DOCKER_CLIENT_READONLY_NOT_HISTORICAL_CAUSE'
    || !oneOf(report.phase, phases) || !oneOf(report.cause, dockerReadSignals) || !oneOf(report.result, ['CONNECTED', 'REJECTED'])
    || !Array.isArray(report.signals) || report.signals.length > 6 || new Set(report.signals).size !== report.signals.length || report.signals.some(code => !oneOf(code, dockerReadSignals))
    || !Array.isArray(report.providers) || report.providers.length > 7 || new Set(report.providers).size !== report.providers.length || report.providers.some(code => !oneOf(code, providers))
    || ['clientApi', 'minimumApi', 'serverApi'].some(key => !versions(report[key]))
    || ['factoryCalled', 'infoCalled', 'versionCalled', 'daemonVerified', 'clientClosed', 'captureSafe', 'readOnlyGuards'].some(key => typeof report[key] !== 'boolean')) reject();
  const d = report.discovery;
  if (!exact(d, ['applicable', 'configuredEndpoint', 'selectedStrategy', 'selectedEndpoint', 'endpointKind', 'transport', 'firstInfo', 'ownInfo', 'rootClass'])
    || !oneOf(d.applicable, ['UNKNOWN', 'YES', 'NO']) || !oneOf(d.configuredEndpoint, ['UNKNOWN', 'MATCH', 'MISMATCH'])
    || !oneOf(d.selectedEndpoint, ['UNKNOWN', 'MATCH', 'MISMATCH']) || !oneOf(d.selectedStrategy, ['UNKNOWN', 'ENVIRONMENT', 'OTHER'])
    || !oneOf(d.endpointKind, ['UNKNOWN', 'NPIPE', 'UNIX', 'TCP', 'OTHER']) || !oneOf(d.transport, ['UNKNOWN', 'ATTEMPTED', 'AVAILABLE', 'UNAVAILABLE'])
    || !oneOf(d.firstInfo, ['UNKNOWN', 'SUCCEEDED']) || !oneOf(d.ownInfo, ['NOT_CALLED', 'CALLED', 'SUCCEEDED', 'FAILED'])
    || !oneOf(d.rootClass, ['NONE', 'ILLEGAL_STATE', 'BAD_REQUEST', 'SOCKET', 'IO', 'AUTH', 'LINKAGE', 'OTHER'])) reject();
  // This entry never owns a private client/transport. Process exit is a separate parent fact.
  if (!oneOf(report.ownership, ['NOT_OBTAINED', 'GLOBAL_FACTORY_NONOWNED']) || report.clientClosed
    || report.clientClose !== (report.ownership === 'NOT_OBTAINED' ? 'NOT_OBTAINED' : 'NOT_OWNED_NOT_CLOSED')
    || report.ownership === 'NOT_OBTAINED' && (report.infoCalled || report.versionCalled || report.daemonVerified)
    || report.ownership === 'GLOBAL_FACTORY_NONOWNED' && !report.factoryCalled
    || report.daemonVerified && !report.infoCalled || report.versionCalled && !report.daemonVerified
    || report.infoCalled !== (d.ownInfo !== 'NOT_CALLED') || report.daemonVerified !== (d.ownInfo === 'SUCCEEDED')) reject();
  if (report.signals.includes('API_TOO_OLD')
    ? report.clientApi === 'UNKNOWN' || report.minimumApi === 'UNKNOWN' || Number(report.clientApi.slice(2)) >= Number(report.minimumApi.slice(2))
    : report.clientApi !== 'UNKNOWN' || report.minimumApi !== 'UNKNOWN') reject();
  if (report.cause !== 'UNCLASSIFIED' && !report.signals.includes(report.cause)) reject();
  if (report.result === 'CONNECTED' && (!report.captureSafe || !report.readOnlyGuards || !report.factoryCalled || !report.infoCalled || !report.versionCalled || !report.daemonVerified
    || report.ownership !== 'GLOBAL_FACTORY_NONOWNED' || report.serverApi === 'UNKNOWN' || report.signals.length || report.cause !== 'UNCLASSIFIED'
    || d.configuredEndpoint !== 'MATCH' || d.selectedEndpoint !== 'MATCH' || d.selectedStrategy !== 'ENVIRONMENT')) reject();
  return report;
}
