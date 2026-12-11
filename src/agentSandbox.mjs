/**
 * A model job started from inside Codex's sandbox inherits it, and neither agent can then write its own home: Codex dies
 * in seconds (`failed to initialize in-process app-server client: Operation not permitted`), Claude on
 * `~/.config/anthropic/credentials.lock`. Codex marks its sandboxed commands with `CODEX_SANDBOX`.
 */

/** Throws, naming what to do instead, where `what` would run model jobs through `runner`, the local runner
 *  (`createLocalRunner`'s, marked `onThisMachine`), from inside Codex's sandbox. */
export const requireUnsandboxed = (runner, what, env = process.env) => {
  if (!runner?.onThisMachine || !env.CODEX_SANDBOX) return;
  throw new Error(`${what}: this shell is inside Codex's sandbox (CODEX_SANDBOX=${env.CODEX_SANDBOX}), where a local Codex or Claude job cannot write its own home and fails in seconds; run it with escalated permissions, from a terminal, or on the fleet`);
};
