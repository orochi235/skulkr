/**
 * Which Claude account a scour process runs its jobs under, for the dashboard's badge on a live card. A ledger's lease
 * records the process's Claude config directory (`configDir`) and its jobs' agent; `leaseBadgeOf` turns it into the badge's text.
 * Nothing here goes in a repository: leases live in the state directory, labels in `~/.config/skulkr/accounts.json`.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

/** The Claude config directory this process's jobs run under: `CLAUDE_CONFIG_DIR`, else `~/.claude`. */
export const configDir = (env = process.env) => env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');

/** The labels file: `SKULKR_ACCOUNTS`, else `~/.config/skulkr/accounts.json`, mapping a config directory's path or
 *  name to its label (an empty label hides the badge). */
export const accountsPath = (env = process.env) => env.SKULKR_ACCOUNTS ?? join(homedir(), '.config', 'skulkr', 'accounts.json');

const overridesAt = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
};

/**
 * The badge for config directory `dir`: its override by path or name where the labels file has one, else
 * `.claude-<name>` as `<NAME>`; null for plain `.claude`, an unknown shape, or no directory (a lease from before
 * leases recorded one).
 */
export const accountLabelFor = (dir, overrides = overridesAt(accountsPath())) => {
  if (!dir) return null;
  const name = basename(dir);
  const label = overrides[dir] ?? overrides[name];
  if (label !== undefined) return label || null;
  const m = /^\.claude-(.+)$/.exec(name);
  return m ? m[1].toUpperCase() : null;
};

/** What a lease's holder `does`, for each holder that runs model jobs, to the role those jobs take. A carry, split,
 *  ingest or other bookkeeping holder runs none, so it has no agent and no badge. */
export const JOB_ROLES = /** @type {Record<string, string>} */ ({ delve: 'review', fold: 'match', fix: 'fix', triage: 'triage' });

/** A lease's badge: `GPT` where its jobs run on Codex, else its Claude account's label (`accountLabelFor`); null for a
 *  holder that runs no model jobs. */
export const leaseBadgeOf = (lease, overrides = /** @type {Record<string, string> | undefined} */ (undefined)) => {
  if (lease?.does && !Object.hasOwn(JOB_ROLES, lease.does)) return null;
  // A guided lease from before 2026-12-05 records the session's display name, `Codex`.
  return lease?.agent?.toLowerCase() === 'codex' ? 'GPT' : accountLabelFor(lease?.configDir, ...(overrides === undefined ? [] : [overrides]));
};
