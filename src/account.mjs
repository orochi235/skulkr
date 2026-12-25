/**
 * Which Claude account a scour process runs its jobs under, for the dashboard's badge on a live card. A ledger's lease
 * records the process's Claude config directory (`configDir`) and its jobs' agent; `leaseBadgeOf` turns it into the badge's text.
 * Nothing here goes in a repository: leases live in the state directory, labels in `~/.config/skulkr/accounts.json`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { accountSetFor, storedAccountOf } from './agentTable.mjs';
import { writeJson } from './json.mjs';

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

/** What to call the account at `dir`: its badge, or `CLAUDE` for one with none. */
export const accountNameOf = (dir) => accountLabelFor(dir) ?? 'CLAUDE';

/** The accounts signed in on this machine, `[{ dir, label }]`: each `~/.claude` or `~/.claude-<name>` whose Claude Code
 *  state names one. Plain `~/.claude`'s state is kept beside it, in `~/.claude.json`. */
export const accountsHere = (home = homedir()) => {
  const isSignedIn = (name) => {
    try {
      return Boolean(JSON.parse(readFileSync(name === '.claude' ? join(home, '.claude.json') : join(home, name, '.claude.json'), 'utf8')).oauthAccount);
    } catch {
      return false;
    }
  };
  let names = [];
  try { names = readdirSync(home); } catch { /* none */ }
  return names.filter((n) => /^\.claude(-[\w.@+-]+)?$/.test(n) && isSignedIn(n)).sort()
    .map((n) => ({ dir: join(home, n), label: accountNameOf(join(home, n)) }));
};

/** Where the dashboard's server keeps the account it runs as: `SKULKR_DASHBOARD_ACCOUNT`, else
 *  `~/.local/state/skulkr/dashboard.json`. */
export const dashboardAccountPath = (env = process.env) => env.SKULKR_DASHBOARD_ACCOUNT ?? join(homedir(), '.local', 'state', 'skulkr', 'dashboard.json');

/** Records this process's account as the dashboard's, for the drains to follow. */
export const recordDashboardAccount = (env = process.env) => writeJson(dashboardAccountPath(env), { account: configDir(env) });

/** The account the dashboard last started as, or null where none is recorded. */
export const dashboardAccountOf = () => storedAccountOf(dashboardAccountPath());

/** Set in the environment of each job a queue's drain starts, which takes its account as the drain does. */
export const DRAIN_ENV = 'SKULKR_DRAIN';

/**
 * The Claude config directory `cfg`'s jobs run under. On this machine (`here`) that is the agents table's account
 * (`accountSetFor`), else for a drain and the jobs it starts (`claude.drain`) the dashboard's, both read at each call, unless
 * `cfg`'s is fixed ({@link withAccount}); else, and on a fleet node, which uses its own sign-in, `claude.configDir`.
 * Undefined for whatever Claude Code finds by itself.
 * @returns {string | undefined}
 */
export const claudeDirOf = (cfg, here = true) => {
  const { fixed, drain, configDir: own } = cfg?.claude ?? {};
  if (!here || fixed) return own;
  return accountSetFor(cfg) ?? (drain ? dashboardAccountOf() : null) ?? own;
};

/** `cfg` with its Claude jobs on the account at `dir` whatever the agents table says: a command's `--account`, a session's
 *  own, or a job's from its launch until it ends. */
export const withAccount = (cfg, dir) => ({ ...cfg, claude: { ...cfg?.claude, configDir: dir, fixed: true } });

/** The words that start another scour command on the account `cfg` is fixed on, its command's `--account`; none otherwise. */
export const accountArgsOf = (cfg) => (cfg?.claude?.fixed && cfg.claude.configDir ? ['--account', cfg.claude.configDir] : []);

/** `cfg` fixed on the account its Claude jobs would run under now. */
export const pinAccount = (cfg, here = true) => withAccount(cfg, claudeDirOf(cfg, here));

/**
 * How a fixer or repair runs on this machine under `--local-fix` (`localFixOf`): `account`, the `CLAUDE_CONFIG_DIR` the run
 * was started under, which the agents table's goes ahead of, as does an account already fixed.
 */
export const localCfg = (cfg, local) => (local && !cfg.claude?.fixed ? { ...cfg, claude: { ...cfg.claude, configDir: local.account } } : cfg);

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
