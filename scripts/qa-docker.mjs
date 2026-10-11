import path from 'node:path';
import { realpath, stat, readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';

export function localEndpoint(endpoint) {
  if (/^npipe:\/{2,4}\.\/pipe\/[A-Za-z0-9_.-]+$/.test(endpoint)) return { kind: 'npipe', endpoint };
  const unix = endpoint.match(/^unix:\/\/(\/[^\x00\r\n?#%]+)$/);
  if (unix && path.posix.isAbsolute(unix[1])) return { kind: 'unix', endpoint, socket: unix[1] };
  if (/^tcp:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9][0-9]{0,4}$/.test(endpoint)) {
    const url = new URL(endpoint);
    if (+url.port > 65535) throw new Error('Invalid local Docker port');
    return { kind: 'tcp', endpoint };
  }
  throw new Error('Docker endpoint must be an exact local pipe/socket/loopback TCP URI; remote selection rejected');
}
export function privateAddress(address) {
  return /^(127\.|10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(address) || ['::1', '::ffff:127.0.0.1'].includes(address);
}
export async function routeHost(host, { resolve = lookup, gateway, platform = process.platform } = {}) {
  if (['localhost', '127.0.0.1', '::1'].includes(host)) return host;
  if (platform !== 'linux') throw new Error('Docker host alias requires an explicit local Linux runner route');
  if (!['host.docker.internal', 'gateway.docker.internal'].includes(host) && host !== gateway) throw new Error('Docker host override is not a selected local runner gateway');
  const addresses = await resolve(host, { all: true });
  if (!addresses.length || addresses.some(item => !privateAddress(item.address))) throw new Error('Docker runner alias resolves outside own local routing');
  return host;
}
export async function linuxGateway() {
  if (process.platform !== 'linux') return undefined;
  const routes = await readFile('/proc/net/route', 'utf8'); // Read-only local routing; never host configuration changes.
  const row = routes.split('\n').map(line => line.trim().split(/\s+/)).find(parts => parts[1] === '00000000');
  if (!row || !/^[a-f0-9]{8}$/i.test(row[2])) return undefined;
  return row[2].match(/../g).reverse().map(byte => parseInt(byte, 16)).join('.');
}
export function mappedSocketOverride(endpointSocket, socketOverride, mounts) {
  if (!path.posix.isAbsolute(socketOverride) || path.posix.normalize(socketOverride) !== socketOverride || /[\x00\r\n?#%]/.test(socketOverride)) throw new Error('Invalid explicit host-side Docker socket path');
  if (!(mounts || []).some(mount => mount.Type === 'bind' && mount.Destination === endpointSocket && mount.Source === socketOverride)) throw new Error('Host-side socket override is not bound to the own runner socket mount');
  return socketOverride;
}
export async function validateDockerSelection(endpoint, { hostAlias, socketOverride, resolve = lookup, gateway, runnerMounts } = {}) {
  const selected = localEndpoint(endpoint);
  if (selected.kind === 'unix') {
    const socket = await realpath(selected.socket);
    if (!(await stat(socket)).isSocket()) throw new Error('Docker unix endpoint is not a real local socket');
    selected.endpoint = `unix://${socket}`;
  }
  if (socketOverride) {
    if (selected.kind !== 'unix' || !path.posix.isAbsolute(socketOverride) || /[\x00\r\n?#%]/.test(socketOverride)) throw new Error('Socket override requires an explicit local Unix socket');
    let socket;
    try { socket = await realpath(socketOverride); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (socket === selected.endpoint.slice('unix://'.length) && (await stat(socket)).isSocket()) selected.socketOverride = socket;
    else selected.socketOverride = mappedSocketOverride(selected.endpoint.slice('unix://'.length), socketOverride, runnerMounts);
  }
  selected.routeHost = await routeHost(hostAlias || 'localhost', { resolve, gateway: gateway ?? await linuxGateway() });
  return selected;
}
