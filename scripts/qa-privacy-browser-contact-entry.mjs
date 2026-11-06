// Fixed CONTACT FD entry, selected only by the original Source parent after its private Root lookup.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPrivacyBrowserContactEntry } from './qa-privacy-browser-session-entry.mjs';
export { runPrivacyBrowserContactEntry, __runPrivacyBrowserContactEntry } from './qa-privacy-browser-session-entry.mjs';
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))void runPrivacyBrowserContactEntry().catch(()=>{process.exitCode=1;});
