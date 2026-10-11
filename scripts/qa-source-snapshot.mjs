import path from 'node:path';
import { realpath, lstat, readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { samePhysicalPath, requirePhysicalPath } from './qa-path-identity.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const ignoredDirectories = new Set(['target', 'node_modules', 'dist', 'coverage', '.angular', 'reports', 'test-results', 'playwright-report',
  '.git', '.idea', '.vscode', '.opencode', 'openspec', 'logs', 'build', 'out', 'tmp', '.settings', '.cache', '.vite']);
const required = ['README.md', '.gitignore', 'backend/pom.xml', 'backend/mvnw', 'backend/mvnw.cmd',
  'backend/.mvn/wrapper/maven-wrapper.properties', 'backend/src/main/resources/application.properties',
  'backend/src/test/resources/application.properties', 'frontend/package.json', 'frontend/package-lock.json', 'frontend/angular.json', 'scripts/qa.mjs'];
function ignoredFile(name) {
  return name.startsWith('.env') || /\.(?:log|tmp|temp|iml|pid|lock|class|jar|db|sqlite|bak)$/i.test(name)
    || /^application-(?:local|dev|prod)\.(?:properties|ya?ml)$/.test(name);
}
export async function sourceSnapshotFor({ checkoutRoot, gitQuery, platform = process.platform }) {
  const root = path.resolve(checkoutRoot), physical = await realpath(root);
  requirePhysicalPath(root, physical, platform);
  const owned = async file => {
    const target = path.resolve(root, file), relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative) || relative.split(/[\\/]/).some(part => /[:\x00-\x1f]/.test(part))) throw new Error('Unowned source path rejected');
    let current = root;
    for (const part of ['', ...relative.split(path.sep).filter(Boolean)]) {
      current = path.join(current, part);
      if ((await lstat(current)).isSymbolicLink()) throw new Error('Linked source rejected');
    }
    return target;
  };
  const physicalFiles = new Set();
  async function walk(directory) {
    await owned(directory);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (ignoredDirectories.has(entry.name) || ignoredFile(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Linked source entry rejected');
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile()) physicalFiles.add(path.relative(root, file).replaceAll(path.sep, '/'));
    }
  }
  for (const directory of ['backend', 'frontend', 'scripts', 'docs']) {
    try { await walk(path.join(root, directory)); }
    catch (error) { if (error.code !== 'ENOENT' || directory !== 'docs') throw error; }
  }
  for (const file of ['README.md', '.gitignore']) { await owned(file); physicalFiles.add(file); }
  const top = gitQuery(['rev-parse', '--show-toplevel']);
  let ownGit = false;
  if (top.status === 0 && top.stdout?.trim()) {
    const gitPhysical = await realpath(top.stdout.trim());
    ownGit = samePhysicalPath(root, gitPhysical, platform);
  }
  let names, head = 'not-a-git-checkout', dirty = null;
  if (ownGit) {
    const inventory = gitQuery(['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'backend', 'frontend', 'scripts', 'docs', 'README.md', '.gitignore']);
    if (inventory.status !== 0) throw new Error('Own Git inventory query failed; no bypass or alternate Git flags');
    names = [...new Set(inventory.stdout.split('\0').filter(Boolean).map(file => file.replaceAll('\\', '/')))];
    if (!names.length) throw new Error('Source inventory is empty');
    // A successful partial Git list is not evidence of complete public application/tooling sources.
    for (const file of physicalFiles) if (/^(?:backend\/src\/|frontend\/src\/|scripts\/)/.test(file) && !names.includes(file)) throw new Error('Source inventory is incomplete');
    head = gitQuery(['rev-parse', 'HEAD']).stdout?.trim() || 'head-unobserved';
    const status = gitQuery(['status', '--porcelain']);
    dirty = status.status === 0 ? Boolean(status.stdout.trim()) : null;
  } else names = [...physicalFiles]; // Parent Git is not consulted for inventory/HEAD/dirty, no GIT_* workaround.
  if (!names.length || required.some(file => !names.includes(file))) throw new Error('Source inventory missing required project anchors');
  const files = [];
  for (const file of names.sort()) {
    if (file.split('/').some(part => ignoredDirectories.has(part) || ignoredFile(part))) throw new Error('Private/generated entry in source inventory');
    files.push({ file, sha256: digest(await readFile(await owned(file))) });
  }
  return { head, dirty, inventory: ownGit ? 'public-git-files-including-uncommitted' : 'clean-source-copy-without-git', sha256: digest(JSON.stringify(files)), files };
}
