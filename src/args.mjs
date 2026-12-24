/** `skulkr night`'s flags, read against the config's defaults. README.md, "A run", lists them. */
import { claudeDirOf, localCfg } from './account.mjs';
import { startingAccountOf } from './config.mjs';
import { fixOnlyArg } from './fixOnly.mjs';

/** A run's dollar cap when none is given: `budget.areaCapUsd` for each of its `areas`, or else `budget.capUsd`. */
export const capFor = (budget, areas) => (budget.areaCapUsd == null ? budget.capUsd : budget.areaCapUsd * areas);

/**
 * Under `--local-fix`, how fixers and repairs run on this machine: as `account`, the `CLAUDE_CONFIG_DIR` the run was
 * started under, else the config's `claude.configDir` (unset: the CLI's default account), where the agents table sets
 * none (`localCfg`). Null otherwise.
 */
export const localFixOf = (cfg, args, env = process.env) =>
  (args.localFix ? { account: startingAccountOf(cfg, env) } : null);

/** The log's and the dry plan's line for a run in local mode (README "Local mode"). */
export const localLine = (cfg) =>
  `local: every job on this machine, as ${claudeDirOf(cfg) ?? "the CLI's default account"}; nothing pushed, no web tools, npm offline`;

/** The log's and the dry plan's line for a run's local fixers (`localFixOf`). */
export const localFixLine = (cfg, local) =>
  `fixers: on this machine, ${cfg.localFix.slots} at once, as ${claudeDirOf(localCfg(cfg, local)) ?? "the CLI's default account"}; their verify on the runner`;

export const parseArgs = (cfg, argv) => {
  const value = (flag) => {
    const i = argv.indexOf(flag);
    return i < 0 ? undefined : argv[i + 1];
  };
  const number = (flag, fallback) => {
    const v = value(flag);
    if (v === undefined) return fallback;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${flag} wants a non-negative number, not ${v}`);
    return n;
  };
  const fixOnly = argv.indexOf('--fix-only');
  const areas = number('--areas', cfg.areasPerRound);
  return {
    fixOnly: fixOnly < 0 ? undefined : fixOnlyArg(argv[fixOnly + 1]?.startsWith('--') ? '' : argv[fixOnly + 1] ?? ''),
    areas,
    only: value('--only')?.split(',').filter(Boolean),
    nodes: value('--nodes')?.split(',').filter(Boolean),
    dry: argv.includes('--dry'),
    resume: value('--resume') === undefined ? undefined : number('--resume', 0),
    merge: !argv.includes('--no-merge'),
    sweep: argv.includes('--sweep'),
    anyway: argv.includes('--anyway'),
    scheduled: argv.includes('--scheduled'),
    trial: value('--trial'),
    localFix: argv.includes('--local-fix') || Boolean(cfg.localFix?.enabled),
    capUsd: number('--cap-usd', capFor(cfg.budget, areas)),
    budget: {
      review: number('--budget-review', cfg.budget.review),
      match: number('--budget-match', cfg.budget.match),
      fix: number('--budget-fix', cfg.budget.fix),
    },
  };
};
