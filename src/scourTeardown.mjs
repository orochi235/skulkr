/**
 * What a delve leaves behind when it is killed, and its removal: the frozen worktree on SIGTERM, SIGINT or SIGHUP, and
 * the job directories no later delve would reuse, cleared as a delve starts and ends so a SIGKILL's leftovers go too.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ledgerDirOf } from './ledger.mjs';

const SIGNALS = ['SIGTERM', 'SIGINT', 'SIGHUP'];

/**
 * Runs `cleanup` (synchronous) if this process is signaled to stop, then lets the signal kill it as before. Answers a
 * function that takes the hook off again.
 */
export const onStopSignal = (cleanup) => {
  const handlers = SIGNALS.map((signal) => {
    const handler = () => {
      off();
      try {
        cleanup();
      } finally {
        // Every listener for this signal has run by the time it arrives again, so the default action kills the process.
        process.kill(process.pid, signal);
      }
    };
    process.once(signal, handler);
    return [signal, handler];
  });
  const off = () => {
    for (const [signal, handler] of handlers) process.off(signal, handler);
  };
  return off;
};

/**
 * Removes `area`'s job directories a later delve would not reuse: every step that did not come home with an `exit`, and
 * every ledger match, which is never reused. Occasion directories left empty go too, and so does `jobs/` itself.
 */
export const pruneJobs = (cfg, area) => {
  const jobs = join(ledgerDirOf(cfg, area), 'jobs');
  if (!existsSync(jobs)) return;
  for (const key of readdirSync(jobs)) {
    const occasion = join(jobs, key);
    for (const step of readdirSync(occasion, { withFileTypes: true })) {
      if (!step.isDirectory()) continue;
      if (step.name.startsWith('match') || !existsSync(join(occasion, step.name, 'exit'))) rmSync(join(occasion, step.name), { recursive: true, force: true });
    }
    if (!readdirSync(occasion, { withFileTypes: true }).some((e) => e.isDirectory())) rmSync(occasion, { recursive: true, force: true });
  }
  if (readdirSync(jobs).length === 0) rmSync(jobs, { recursive: true, force: true });
};
