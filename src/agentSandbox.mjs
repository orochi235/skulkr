/**
 * A model job started from inside Codex's sandbox inherits it, and an agent that cannot write its own home fails in
 * seconds: Codex with `failed to initialize in-process app-server client: Operation not permitted`, Claude on
 * `~/.config/anthropic/credentials.lock`. Codex marks its sandboxed commands with `CODEX_SANDBOX`; a sandbox profile can
 * grant those homes, so they are tried rather than assumed.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The homes a local Codex or Claude job writes. */
export const agentHomesFor = (env = process.env) => [env.CODEX_HOME || join(homedir(), '.codex'), join(homedir(), '.config', 'anthropic')];

/** Whether a directory can be made in `dir` here; a home not there yet is the agent's to make, so it passes. */
const writable = (dir) => {
  try {
    rmSync(mkdtempSync(join(dir, '.skulkr-probe-')), { recursive: true, force: true });
    return true;
  } catch (e) {
    return e.code === 'ENOENT';
  }
};

/** Throws, naming what to do instead, where `what` would run model jobs through `runner`, the local runner
 *  (`createLocalRunner`'s, marked `onThisMachine`), from inside a Codex sandbox that keeps an agent's home read-only. */
export const requireUnsandboxed = (runner, what, env = process.env, canWrite = writable) => {
  if (!runner?.onThisMachine || !env.CODEX_SANDBOX) return;
  const shut = agentHomesFor(env).filter((dir) => !canWrite(dir));
  if (!shut.length) return;
  throw new Error(`${what}: this shell is inside Codex's sandbox (CODEX_SANDBOX=${env.CODEX_SANDBOX}), which cannot write ${shut.join(' or ')}, so a local Codex or Claude job would fail in seconds; grant ${shut.length > 1 ? 'them' : 'it'} in the sandbox profile, or run it with escalated permissions, from a terminal, or on the fleet`);
};
