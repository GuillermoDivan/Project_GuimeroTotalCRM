import path from 'node:path';
import { realpath, lstat, readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { samePhysicalPath, requirePhysicalPath } from './qa-path-identity.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const ignoredDirectories = new Set(['target', 'node_modules', 'dist', 'coverage', '.angular', 'reports', 'test-results', 'playwright-report',
  '.git', '.idea', '.vscode', '.opencode', 'openspec', 'logs', 'build', 'out', 'tmp', '.settings', '.cache', '.vite']);
const required = ['README.md', '.gitignore', 'backend/pom.xml', 'backend/mvnw', 'backend/mvnw.cmd',
  'backend/.mvn/wrapper/maven-wrapper.properties', 'backend/src/main/resources/application.properties',
  'backend/src/test/resources/application.properties', 'frontend/package.json', 'frontend/package-lock.json', 'frontend/angular.json', 'scripts/qa.mjs', 'scripts/qa-source-snapshot.mjs'];
const publicTemplate = 'backend/.env.example'; // Exact documentary product050 source, never a generic .env exception.
const messages = {
  SOURCE_PATH_INVALID: 'Unowned or noncanonical source path rejected', SOURCE_LINK_REJECTED: 'Linked source rejected',
  SOURCE_GIT_QUERY_FAILED: 'Own Git source query failed; no alternate inventory', SOURCE_INVENTORY_EMPTY: 'Source inventory is empty',
  SOURCE_INVENTORY_INCOMPLETE: 'Source inventory is incomplete', SOURCE_ANCHORS_MISSING: 'Source inventory missing required project anchors',
  SOURCE_PRIVATE_GENERATED_ENTRY: 'Private/generated entry in source inventory', SOURCE_TEMPLATE_NOT_TRACKED: 'Public template requires own tracked entry',
  SOURCE_TEMPLATE_INDEX_INVALID: 'Public template index identity rejected', SOURCE_TEMPLATE_IGNORED: 'Public template is ignored by current rules',
  SOURCE_TEMPLATE_TRACKING_CHANGED: 'Public template tracking changed during snapshot',
  SOURCE_TEMPLATE_NOT_REGULAR: 'Public template must be a regular file', SOURCE_IO_FAILED: 'Source snapshot filesystem or identity check failed',
};
const failure = (code, phase) => Object.assign(new Error(messages[code]), { code, phase });
function ignoredFile(name) {
  return name.startsWith('.env') || /\.(?:log|tmp|temp|iml|pid|lock|class|jar|db|sqlite|bak)$/i.test(name)
    || /^application-(?:local|dev|prod)\.(?:properties|ya?ml)$/.test(name);
}
export async function sourceSnapshotFor({ checkoutRoot, gitQuery, platform = process.platform }) {
  let phase = 'SOURCE_ROOT';
  try {
  const root = path.resolve(checkoutRoot), physical = await realpath(root);
  requirePhysicalPath(root, physical, platform);
  const query = args => {
    try {
      const result = gitQuery(args);
      if (!result || !Number.isInteger(result.status) || typeof result.stdout !== 'string') throw new Error();
      return result;
    } catch { throw failure('SOURCE_GIT_QUERY_FAILED', phase); }
  };
  const owned = async file => {
    const target = path.resolve(root, file), relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative) || relative.split(/[\\/]/).some(part => /[:\x00-\x1f]/.test(part))) throw failure('SOURCE_PATH_INVALID', phase);
    let current = root;
    for (const part of ['', ...relative.split(path.sep).filter(Boolean)]) {
      current = path.join(current, part);
      if ((await lstat(current)).isSymbolicLink()) throw failure('SOURCE_LINK_REJECTED', phase);
    }
    return target;
  };
  phase = 'SOURCE_GIT';
  const top = query(['rev-parse', '--show-toplevel']);
  let ownGit = false;
  if (top.status === 0 && top.stdout.trim()) ownGit = samePhysicalPath(root, await realpath(top.stdout.trim()), platform);
  let names, templateIndex, head = 'not-a-git-checkout', dirty = null;
  const trackedTemplate = () => {
    const tracked = query(['ls-files', '--stage', '-z', '--', publicTemplate]);
    if (tracked.status !== 0) throw failure('SOURCE_GIT_QUERY_FAILED', phase);
    if (!tracked.stdout) throw failure('SOURCE_TEMPLATE_NOT_TRACKED', phase);
    if (!/^100644 (?:[a-f0-9]{40}|[a-f0-9]{64}) 0\tbackend\/\.env\.example\0$/.test(tracked.stdout)) throw failure('SOURCE_TEMPLATE_INDEX_INVALID', phase);
    const ignored = query(['check-ignore', '--no-index', '--quiet', '--', publicTemplate]);
    if (ignored.status === 0) throw failure('SOURCE_TEMPLATE_IGNORED', phase);
    if (ignored.status !== 1) throw failure('SOURCE_GIT_QUERY_FAILED', phase);
    return tracked.stdout;
  };
  if (ownGit) {
    const inventory = query(['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'backend', 'frontend', 'scripts', 'docs', 'README.md', '.gitignore']);
    if (inventory.status !== 0) throw failure('SOURCE_GIT_QUERY_FAILED', phase);
    names = [...new Set(inventory.stdout.split('\0').filter(Boolean).map(file => file.replaceAll('\\', '/')))];
    if (!names.length) throw failure('SOURCE_INVENTORY_EMPTY', phase);
    for (const file of names) if (path.posix.isAbsolute(file) || file.split('/').some(part => !part || part === '.' || part === '..' || /[:\x00-\x1f]/.test(part)))
      throw failure('SOURCE_PATH_INVALID', phase);
    phase = 'SOURCE_ANCHORS';
    if ([...required, publicTemplate].some(file => !names.includes(file))) throw failure('SOURCE_ANCHORS_MISSING', phase);
    phase = 'SOURCE_TEMPLATE';
    templateIndex = trackedTemplate();
  }
  phase = 'SOURCE_WALK';
  const physicalFiles = new Set();
  async function walk(directory) {
    await owned(directory);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      const relative = path.relative(root, file).replaceAll(path.sep, '/');
      const exactTemplate = relative === publicTemplate;
      if (ignoredDirectories.has(entry.name) || ignoredFile(entry.name) && !exactTemplate) continue;
      if (entry.isSymbolicLink()) throw failure('SOURCE_LINK_REJECTED', phase);
      if (exactTemplate && !entry.isFile()) throw failure('SOURCE_TEMPLATE_NOT_REGULAR', phase);
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile()) physicalFiles.add(path.relative(root, file).replaceAll(path.sep, '/'));
    }
  }
  for (const directory of ['backend', 'frontend', 'scripts', 'docs']) {
    try { await walk(path.join(root, directory)); }
    catch (error) { if (error.code !== 'ENOENT' || directory !== 'docs') throw error; }
  }
  for (const file of ['README.md', '.gitignore']) { await owned(file); physicalFiles.add(file); }
  phase = 'SOURCE_VALIDATE';
  if (ownGit) {
    // A successful partial Git list is not evidence of complete public application/tooling sources.
    for (const file of physicalFiles) if ((file === publicTemplate || /^(?:backend\/src\/|frontend\/src\/|scripts\/)/.test(file)) && !names.includes(file)) throw failure('SOURCE_INVENTORY_INCOMPLETE', phase);
    const revision = query(['rev-parse', 'HEAD']); head = revision.status === 0 && /^[a-f0-9]{40,64}$/.test(revision.stdout.trim()) ? revision.stdout.trim() : 'head-unobserved';
    const status = query(['status', '--porcelain']);
    dirty = status.status === 0 ? Boolean(status.stdout.trim()) : null;
  } else {
    if (physicalFiles.has(publicTemplate)) throw failure('SOURCE_TEMPLATE_NOT_TRACKED', phase);
    names = [...physicalFiles]; // Parent Git is never used as proof that a copy's template is tracked.
  }
  if (!names.length || required.some(file => !names.includes(file))) throw failure('SOURCE_ANCHORS_MISSING', phase);
  const files = [];
  phase = 'SOURCE_HASH';
  for (const file of names.sort()) {
    if (file.split('/').some((part, index, parts) => ignoredDirectories.has(part)
        || ignoredFile(part) && !(ownGit && file === publicTemplate && index === parts.length - 1))) throw failure('SOURCE_PRIVATE_GENERATED_ENTRY', phase);
    const target = await owned(file);
    const metadata = await lstat(target);
    if (!metadata.isFile()) throw failure(file === publicTemplate ? 'SOURCE_TEMPLATE_NOT_REGULAR' : 'SOURCE_PATH_INVALID', phase);
    if (file === publicTemplate && metadata.nlink !== 1) throw failure('SOURCE_LINK_REJECTED', phase);
    files.push({ file, sha256: digest(await readFile(target)) });
  }
  if (ownGit) {
    phase = 'SOURCE_TEMPLATE';
    if (trackedTemplate() !== templateIndex) throw failure('SOURCE_TEMPLATE_TRACKING_CHANGED', phase);
  }
  return { head, dirty, inventory: ownGit ? 'public-git-files-including-uncommitted' : 'clean-source-copy-without-git', sha256: digest(JSON.stringify(files)), files };
  } catch (error) {
    // Fixed codes/phases only: never forward a native path, environment value, stack/cause or arbitrary Git stderr.
    throw failure(Object.hasOwn(messages, error?.code) ? error.code : 'SOURCE_IO_FAILED', phase);
  }
}
