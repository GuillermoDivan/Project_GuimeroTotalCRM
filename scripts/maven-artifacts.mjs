import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { owned, guardToolPaths } from './qa-runtime.mjs';

export const mavenUrl = 'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.16/apache-maven-3.9.16-bin.zip';
const official = {
  zip: 'ed41650d42485cfc243fad22158caf9cbb5dc408ce7a09ddb94dd42a019de929ca43065bfa450612cf12bf78b5cafa3884b96c090de326ff590448c933454af3',
  'tar.gz': '831a8591fe20c8243b1dbe7d71e3244f31d1665b0804b2e825e38cbbe5ce0cafb8338851f90780735568773e0a6cd07bbec107cda0b896b008b861075358b6f6',
};
export async function acquireMaven(directory) {
  guardToolPaths();
  await owned(directory);
  await mkdir(directory, { recursive: true });
  const receipts = [];
  for (const format of ['zip', 'tar.gz']) {
    const url = mavenUrl.replace(/zip$/, format);
    const destination = await owned(path.join(directory, path.basename(url)));
    let bytes;
    let source = 'reused-archive';
    try { bytes = await readFile(destination); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      console.log(`Preparación explícita: download Maven 3.9.16 ${format}`);
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!response.ok) throw new Error(`Maven download HTTP ${response.status}; check Maven Central connectivity`);
      bytes = Buffer.from(await response.arrayBuffer());
      source = 'downloaded';
    }
    if (createHash('sha512').update(bytes).digest('hex') !== official[format]) {
      throw new Error(`Maven ${format}: official SHA-512 mismatch; archive not extracted/executed`);
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (source === 'downloaded') await writeFile(await owned(destination), bytes, { flag: 'wx' });
    receipts.push({ format, url, sha256, sha512: official[format], source });
  }
  return receipts;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await acquireMaven(fileURLToPath(new URL('../reports/tool-cache/archives/', import.meta.url))), null, 2));
}
