// Fixed FD-bound PF02 entry, no CLI selectors, credentials or endpoint arguments.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPrivacyBuildRegistrationEntry } from './qa-privacy-browser-e2b-worker.mjs';
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))void runPrivacyBuildRegistrationEntry().catch(()=>{process.exitCode=1;});
