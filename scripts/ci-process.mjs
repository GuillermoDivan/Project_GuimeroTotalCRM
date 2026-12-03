import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { root, cache, owned, environment, command, OriginalOutputCapture } from './qa-runtime.mjs';
import { requireThat } from './ci-contract.mjs';

// Infrastructure allowlist only. No Actions token, deploy/repository secret or ambient DB/SMTP/JVM input.
export async function childEnvironment(javaHome, run) {
  const env = environment(javaHome, run);
  for (const key of Object.keys(env)) if (/^(DOCKER|TESTCONTAINERS)_/.test(key)) delete env[key];
  for (const dir of ['tmp', 'npm', 'ci-home']) await mkdir(await owned(path.join(cache, dir)), { recursive: true, mode: 0o700 });
  env.HOME = env.USERPROFILE = path.join(cache, 'ci-home');
  return env;
}
// Captures ORIGINAL streams before any interpretation; no raw bytes printed or written.
// No process-discovery/signal/kill fallback. Existing QA producers retain their own lifecycle controls.
export function tapProgress(notify, step = 25) {
  const decoder = new StringDecoder('utf8');
  let line = '', last = 0;
  return bytes => {
    for (const char of decoder.write(bytes)) {
      if (char === '\n') {
        const match = /^(?:not )?ok (\d+) - /.exec(line);
        const ordinal = match ? Number(match[1]) : 0;
        if (ordinal === last + 1 && ordinal <= 100000) {
          last++;
          if (last % step === 0) notify(last);
        }
        line = '';
      } else if (line.length < 128) line += char;
    }
  };
}
export async function capture(executable, args, env, cwd = root, observeStdout) {
  const adapted = command(executable, args), output = new OriginalOutputCapture(16 * 1024 * 1024);
  return new Promise(resolve => {
    let error = false; const child = spawn(adapted.executable, adapted.args, {
      cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      windowsVerbatimArguments: adapted.windowsVerbatimArguments,
    });
    for (const channel of ['stdout', 'stderr']) {
      child[channel].on('data', bytes => {
        try { output.write(channel, bytes); } catch { error = true; }
        if (!error && channel === 'stdout' && observeStdout) try { observeStdout(bytes); } catch { /* Progress is diagnostic only. */ }
      });
      child[channel].on('end', () => { try { output.end(channel); } catch { error = true; } });
      child[channel].on('error', () => { error = true; });
    }
    child.on('error', () => { error = true; });
    child.on('close', (code, signal) => {
      const verified = !error && !signal && output.verified();
      if (output.channels.stderr.bytes) console.error(`CI055 code=CHILD_STDERR bytes=${output.channels.stderr.bytes}`);
      if (!verified) console.error('CI055 code=CAPTURE_REJECTED');
      else if (code !== 0) console.error(`CI055 code=CHILD_FAILED exit=${Number.isInteger(code) && code >= 0 ? code : 1}`);
      resolve({ code, verified, stdout: verified ? output.text('stdout') : null,
        stderr: verified ? output.text('stderr') : null, bytes: output.bytes });
    });
  });
}
export function successful(result) { requireThat(result.verified && result.code === 0); }
