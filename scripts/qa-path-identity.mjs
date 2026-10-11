import path from 'node:path';

export function samePhysicalPath(logical, physical, platform = process.platform) {
  const adapter = platform === 'win32' ? path.win32 : path.posix;
  const a = adapter.resolve(logical), b = adapter.resolve(physical);
  return platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}
export function requirePhysicalPath(logical, physical, platform = process.platform) {
  if (!samePhysicalPath(logical, physical, platform)) throw new Error('Physical checkout identity differs; operation rejected before effects');
}
