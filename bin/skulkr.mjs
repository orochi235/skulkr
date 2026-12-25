#!/usr/bin/env node
/**
 * skulkr's one command. Every subcommand reads the project's config (`--config <file>`, or `--tenant <name>` for a
 * registered tenant's, else `SKULKR_CONFIG`, else `.skulkr/config.mjs` or `skulkr.config.mjs` in `--root`, `SKULKR_ROOT` or the working
 * directory). README.md says what each does.
 *
 *   skulkr init                 writes a starter .skulkr/config.mjs for the repository here, and grants its Codex permissions
 *   skulkr beside               lists each source file beside a folder of its name (`x.ts` beside `x/`); needs no config
 *   skulkr grant                grants the project's Codex permissions in Codex's config
 *   skulkr registry             writes the defect registry, .skulkr/defects/, from the record, uncommitted
 *   skulkr q <sql> [--json]     queries the index of the record, built first when stale
 *   skulkr night [flags]        one run (a round); `--dry` prints its plan
 *   skulkr partition [--ref R] [--write]  writes the partition file; once committed, only with --write
 *   skulkr map [--out FILE] [--cached-jobs]   the dashboard's JSON
 *   skulkr fetch [--every S]    keeps the fleet listings `map --cached-jobs` reads fresh, until stdin closes
 *   skulkr defects <area>       one area's defects, every round's, as JSON
 *   skulkr tier [<prefix> <1-5|off>] sets the priority of the areas under a prefix, or lists the rules; `tier '*' <1-5>` ignores areas past a priority
 *   skulkr pin|unpin <area>     forces an area into every round until it settles, or stops
 *   skulkr scour <area> …    repeated blind reviews of one area into a ledger, until saturated (alias `sat`)
 *   skulkr trial                the preload trials' digest (`night --trial preload` runs one)
 *   skulkr service              the long-running service (requests on stdin): the config's project, or with
 *                              none named, every registered tenant
 *   skulkr config               the resolved config, as JSON
 *   skulkr categorize [--dry] [--limit N] [--json]  names each registry defect's kind of bug (src/defectCategories.mjs)
 *   skulkr causes [<cause>] [--read [--limit N] [--again]] [--file] [--done <cause> --in <sha>] [--dry] [--json]  what keeps making
 *                              the project's defects, over every area: lists the causes that recur, reads new defects
 *                              (a model, at a cost), files each as one to-do, or records its structural fix
 *   skulkr jams [--json]        landings deadlocked on each other's locks, and long-held locks; exits 1 on any
 *   skulkr tenants ls [--json]  the registered tenants
 *   skulkr tenants add <config> [--name n] [--read-only]
 *   skulkr tenants rm <name>
 *   skulkr agents [set <stage> … | sources <harness…> | account <account> | unset <stage…|account>] [--json]  the agents table: which harness
 *                              runs each stage, on which model and effort, and which Claude account jobs here run under, for
 *                              every project on this machine
 *   skulkr gates [--seen on|off|N …] [--unset <row,…>] [--json]  the gates table: what stops a delve, the same way
 *   skulkr quota [resume <account> | limit <account> [--5h N] [--week N]] [--json]  each Claude account's limits and what is held
 */
import { existsSync } from 'node:fs';
import { gitIn, mainCheckout } from '../src/batch.mjs';
import { besideLines } from '../src/besideFolder.mjs';
import { USAGE, asksHelp, helpFor, requireKnownFlags } from '../src/cliHelp.mjs';
import { exitAfterFlush, tolerateClosedOutput } from '../src/exit.mjs';
import { configPath, loadConfig, resolveConfig } from '../src/config.mjs';
import { defectsFor } from '../src/defects.mjs';
import { fetchCommand } from '../src/fetch.mjs';
import { initCommand } from '../src/init.mjs';
import { codexGrantsFor, grantCodex, grantLine } from '../src/codexGrant.mjs';
import { readRegistry, writeRegistry } from '../src/registry.mjs';
import { queryIndex, rowsText } from '../src/recordIndex.mjs';
import { mapCommand } from '../src/map.mjs';
import { runNight } from '../src/night.mjs';
import { partitionAt, partitionCommand } from '../src/partition.mjs';
import { CUTOFF, DEFAULT_LEVEL, LEVELS, LEVEL_WORDS, LOW, PINNED, byLevel, levelOf, priorityIn, setCutoff, setTier, tierRulesOf } from '../src/tiers.mjs';
import { loadRunner } from '../src/runner/index.mjs';
import { createLocalRunner } from '../src/runner/local.mjs';
import { saturateCommand } from '../src/saturate.mjs';
import { partitionAreaFor, renamesIn, slotFor } from '../src/scourIds.mjs';
import { withAreaIds } from '../src/scourNames.mjs';
import { serve } from '../src/service.mjs';
import { trialCommand } from '../src/trial.mjs';
import { addTenant, readTenants, removeTenant, requireTenant, tenantsPath } from '../src/tenants.mjs';


/** `argv` less `--config`, `--tenant` and `--root` and their values, and those values. */
const takeOptions = (argv) => {
  const rest = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--config' || argv[i] === '--root' || argv[i] === '--tenant') {
      // Left out, it would read as not asked for, and the command would run on another project or the machine's table.
      if (!argv[i + 1]) throw new Error(`${argv[i]} takes a value`);
      opts[argv[i].slice(2)] = argv[++i];
    }
    else if (argv[i] === '--local') opts.local = true;
    else rest.push(argv[i]);
  }
  if (opts.tenant !== undefined) {
    if (opts.config !== undefined) throw new Error('--tenant and --config both name a config; pass one');
    opts.config = requireTenant(opts.tenant).config;
  }
  return { opts, rest };
};

/** Grants `cfg`'s project the Codex permissions a session driving skulkr on it needs, and says so. */
const grantFor = (cfg) => console.log(grantLine(grantCodex(codexGrantsFor({ name: cfg.name, root: mainCheckout(cfg), state: cfg.state })), cfg.name));

/** Each registered tenant's name and loaded config, null for one that will not load. */
const tenantConfigs = () => {
  let list = [];
  try {
    list = readTenants();
  } catch (e) {
    // The agents table does not need the registry: only who overrides it goes unsaid.
    console.error(`skulkr: the tenant registry does not read (${tenantsPath()}): ${e.message}`);
  }
  return Promise.all(list.map(async ({ name, config }) => ({ name, cfg: await loadConfig({ config }).catch(() => null) })));
};

/** `skulkr tenants ls|add|rm`. */
const tenantsCommand = async ([verb, ...args]) => {
  const flag = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args.splice(at, 2)[1] : undefined;
  };
  if (verb === 'ls' || verb === undefined) {
    const list = readTenants();
    if (args.includes('--json')) console.log(JSON.stringify(list));
    else if (!list.length) console.log(`no tenants registered (${tenantsPath()})`);
    else for (const t of list) console.log(`${t.name}\t${t.config}${t.readOnly ? '\tread-only' : ''}`);
    return 0;
  }
  if (verb === 'add') {
    const name = flag('--name');
    const readOnly = args.includes('--read-only');
    const config = args.find((a) => !a.startsWith('--'));
    if (!config) throw new Error('usage: skulkr tenants add <config> [--name n] [--read-only]');
    const cfg = await loadConfig({ config });
    const entry = addTenant({ name: name ?? cfg.name, config: cfg.file, readOnly });
    console.log(`added ${entry.name}: ${entry.config}${entry.readOnly ? ' (read-only)' : ''}`);
    grantFor(cfg);
    return 0;
  }
  if (verb === 'rm') {
    if (!args[0]) throw new Error('usage: skulkr tenants rm <name>');
    removeTenant(args[0]);
    console.log(`removed ${args[0]}`);
    return 0;
  }
  throw new Error('usage: skulkr tenants <ls|add|rm>');
};

/**
 * `skulkr tier [ls]` lists each rule and how many areas it covers; `skulkr tier <prefix> <1-5|off|on>` sets a priority,
 * and `skulkr tier '*' <1-5>` the cutoff, past which areas are ignored (5 clears it);
 * or ignores the areas or takes that back, leaving the other as it was (the former pin, normal and low are 1, 3 and
 * 5). A prefix must
 * cover an area of the partition, unless it already has a rule, so one whose areas were recut away can still be cleared.
 */
const tierCommand = (cfg, root, words) => {
  const ids = partitionAt(cfg, root, cfg.git.main).map((a) => a.id);
  const rules = tierRulesOf(cfg);
  if (words.length === 0 || (words.length === 1 && words[0] === 'ls')) {
    if (rules.size === 0) console.log(`every area is at the default priority, ${DEFAULT_LEVEL}`);
    for (const [prefix, level] of rules) {
      if (prefix === CUTOFF) { console.log(`cutoff: areas past priority ${level} are ignored`); continue; }
      const n = ids.filter((id) => id === prefix || id.startsWith(`${prefix}.`)).length;
      console.log(`${level.padEnd(5)} ${prefix} (${n} ${n === 1 ? 'area' : 'areas'})`);
    }
    return;
  }
  if (words[0] === CUTOFF) {
    if (words.length !== 2 || !/^[1-5]$/.test(words[1])) throw new Error(`usage: skulkr tier '${CUTOFF}' <1-5>`);
    const ignored = ids.filter((id) => byLevel(priorityIn(rules, id), words[1]) > 0).length;
    console.log(setCutoff(cfg, words[1]) ? `cutoff: ${words[1]}${words[1] === LOW ? ' (every priority runs)' : ` (${ignored} ${ignored === 1 ? 'area' : 'areas'} past it ignored)`}` : `the cutoff was already ${words[1]}`);
    return;
  }
  const [prefix, level] = [ruleKeyFor(cfg, root, words[0]), ...words.slice(1)];
  if (words.length !== 2 || !(levelOf(level) || level === 'on')) throw new Error(`usage: skulkr tier [<prefix> <${[...LEVELS, 'on', ...Object.keys(LEVEL_WORDS)].join('|')}>]`);
  setLevel(cfg, root, ids, rules, prefix, level);
};

/** What a tier rule on the area `word` names keys by: the computed id behind any id the area has had, so rounds,
 *  which see the partition alone, read it too. */
const ruleKeyFor = (cfg, root, word) => slotFor(renamesIn(cfg, root), withAreaIds(cfg, root, [word])[0]);

const setLevel = (cfg, root, ids, rules, prefix, level) => {
  // A scour subarea (`apps.site_1`) is named by its partition area's id and its part.
  const named = partitionAreaFor(renamesIn(cfg, root), prefix);
  const covered = ids.filter((id) => id === named || id.startsWith(`${named}.`));
  if (covered.length === 0 && !rules.has(prefix)) throw new Error(`no area named ${prefix} or under it; see ${cfg.partition.path}`);
  const changed = setTier(cfg, prefix, level, { cascade: true, renames: renamesIn(cfg, root) });
  const said = levelOf(level) ?? level;
  console.log(changed ? `${prefix}: ${said} (${covered.length} ${covered.length === 1 ? 'area' : 'areas'})` : `${prefix} was already ${said}`);
};

/** `skulkr pin|unpin <area>`: `skulkr tier <area> 1|3`. */
const pinCommand = (cfg, root, verb, id) => {
  if (!id) throw new Error(`usage: skulkr ${verb} <area>`);
  setLevel(cfg, root, partitionAt(cfg, root, cfg.git.main).map((a) => a.id), tierRulesOf(cfg), ruleKeyFor(cfg, root, id), verb === 'pin' ? PINNED : DEFAULT_LEVEL);
};

const COMMAND_NAMES = Object.fromEntries(['init', 'beside', 'grant', 'night', 'partition', 'map', 'fetch', 'defects', 'registry', 'q', 'tier', 'pin', 'unpin', 'scour', 'saturate', 'sat', 'trial', 'service', 'config', 'tenants', 'agents', 'gates', 'quota', 'menu', 'jams', 'loc', 'categorize', 'causes'].map((c) => [c, true]));

/** Whether `skulkr service` hosts the registry: no config named and at least one tenant registered. */
const hostsRegistry = (opts) => opts.config === undefined && opts.root === undefined && !process.env.SKULKR_CONFIG && readTenants().length > 0;

const main = async () => {
  const [command, ...args] = process.argv.slice(2);
  if (!command || asksHelp([command])) {
    console.log(USAGE);
    return 0;
  }
  // Before anything else, so asking a command for help never runs it.
  if (asksHelp(args)) {
    console.log(helpFor(command));
    return 0;
  }
  const { opts, rest } = takeOptions(args);
  if (command in COMMAND_NAMES) requireKnownFlags(command, rest);
  if (command === 'tenants') return tenantsCommand(rest);
  if (command === 'agents') {
    // Only `--tenant` picks a repository's own rows. Any other config, named or here, gives only its harness settings.
    const { agentsCommand } = await import('../src/agentsCommand.mjs');
    const named = opts.config !== undefined || opts.root !== undefined || process.env.SKULKR_CONFIG;
    agentsCommand(named || existsSync(configPath(opts)) ? await loadConfig(opts) : resolveConfig({}), rest, undefined, { tenant: opts.tenant ?? null, tenants: opts.tenant ? [] : await tenantConfigs() });
    return 0;
  }
  if (command === 'quota') {
    const { quotaCommandFresh } = await import('../src/quotaCommand.mjs');
    await quotaCommandFresh(rest);
    return 0;
  }
  if (command === 'gates') {
    // As for agents, only `--tenant` picks a repository's own rows: running inside one never does.
    const { gatesArgsOf, gatesCommand } = await import('../src/gatesCommand.mjs');
    const { words, ...asked } = gatesArgsOf(rest);
    gatesCommand(opts.tenant ? await loadConfig(opts) : null, words, asked, (l) => console.log(l), { tenants: opts.tenant ? [] : await tenantConfigs() });
    return 0;
  }
  if (command === 'menu') {
    const { menuCommand } = await import('../src/menu.mjs');
    console.log(JSON.stringify(menuCommand()));
    return 0;
  }
  if (command === 'init') {
    const path = initCommand();
    console.log(`wrote ${path}; check its guesses, then run \`skulkr partition\` and \`skulkr night --dry\``);
    grantFor(await loadConfig({ config: path }));
    console.log('For guided drives in managed Codex, see docs/scour.md#managed-codex-sessions in the Skulkr checkout.');
    return 0;
  }
  if (command === 'beside') {
    const cfg = existsSync(configPath(opts)) ? await loadConfig(opts) : null;
    console.log(besideLines(cfg ? mainCheckout(cfg) : opts.root, cfg).join('\n'));
    return 0;
  }
  if (command === 'service' && hostsRegistry(opts)) {
    await serve(null);
    return undefined;
  }
  const cfg = await loadConfig(opts);
  if (command === 'config') {
    // `root` as every command finds it, so a reader opening the project's files needs no fallback of its own.
    console.log(JSON.stringify({ ...cfg, root: mainCheckout(cfg) }, (k, v) => (v instanceof RegExp ? String(v) : typeof v === 'function' ? '[function]' : v), 1));
    return 0;
  }
  if (command === 'grant') {
    grantFor(cfg);
    return 0;
  }
  const root = () => mainCheckout(cfg);
  if (command === 'jams') {
    const { jamLine, jamsIn } = await import('../src/jams.mjs');
    const jams = jamsIn(cfg);
    if (rest.includes('--json')) console.log(JSON.stringify(jams));
    else console.log(jams.length ? jams.map(jamLine).join('\n') : 'no jams');
    return jams.length ? 1 : 0;
  }
  if (command === 'categorize') {
    const { categorize, categoryListOf } = await import('../src/defectCategories.mjs');
    if (rest.includes('--json')) {
      process.stdout.write(`${JSON.stringify(categoryListOf(cfg, root()))}\n`);
      return 0;
    }
    const limit = rest.includes('--limit') ? Number(rest[rest.indexOf('--limit') + 1]) : Infinity;
    const got = categorize(cfg, root(), { limit, dry: rest.includes('--dry'), say: (l) => console.log(l) });
    console.log(`categorize: ${got.classified} classified, ${got.left} left, $${got.costUsd.toFixed(2)}`);
    return 0;
  }
  if (command === 'causes') {
    const { causesCommand } = await import('../src/causesCommand.mjs');
    return causesCommand(cfg, root(), rest);
  }
  if (command === 'loc') {
    const { locCommand } = await import('../src/loc.mjs');
    locCommand(cfg, root(), rest);
    return 0;
  }
  switch (command) {
    case 'night':
      tolerateClosedOutput();
      await runNight(cfg, await loadRunner(cfg), rest);
      return 0;
    case 'partition':
      partitionCommand(cfg, root(), rest);
      return 0;
    case 'map':
      mapCommand(cfg, root(), await loadRunner(cfg, { cached: rest.includes('--cached-jobs') }), rest);
      return 0;
    case 'fetch':
      await fetchCommand(cfg, await loadRunner(cfg), rest);
      return 0;
    case 'defects':
      process.stdout.write(`${JSON.stringify(defectsFor(cfg, root(), withAreaIds(cfg, root(), rest.slice(0, 1))[0] ?? ''))}\n`);
      return 0;
    case 'registry': {
      const at = root();
      const dir = writeRegistry(cfg, gitIn(at), at);
      const counts = new Map();
      for (const e of readRegistry(cfg, at)) counts.set(e.status, (counts.get(e.status) ?? 0) + 1);
      console.log(`wrote ${dir}: ${[...counts].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${n} ${k}`).join(', ')}`);
      return 0;
    }
    case 'q': {
      const sql = rest.filter((a) => a !== '--json').join(' ');
      if (!sql) throw new Error('usage: skulkr q <sql> [--json]');
      const at = root();
      const rows = queryIndex(cfg, gitIn(at), at, sql);
      if (rest.includes('--json')) console.log(JSON.stringify(rows));
      else for (const line of rowsText(rows)) console.log(line);
      return 0;
    }
    case 'tier':
      tierCommand(cfg, root(), rest);
      return 0;
    case 'pin':
    case 'unpin':
      pinCommand(cfg, root(), command, rest[0]);
      return 0;
    case 'scour':
    case 'saturate':
    case 'sat':
      tolerateClosedOutput();
      {
        // Fleet mode bills each node's signed-in account; otherwise passes run as `claude -p` jobs on this machine.
        const fleet = rest.includes('--fleet');
        // `ls` and `queue` read the configured runner too, for the progress of a fix run's verify on the fleet.
        const runner = fleet || rest[0] === 'ls' || rest[0] === 'queue' ? await loadRunner(cfg) : createLocalRunner(cfg);
        await saturateCommand(cfg, runner, root(), rest.filter((a) => a !== '--fleet'), undefined, { fleet });
      }
      return 0;
    case 'trial':
      trialCommand(cfg);
      return 0;
    case 'service':
      await serve(cfg);
      return undefined;
    default:
      console.error(USAGE);
      return 2;
  }
};

main().then(
  (code) => {
    if (code !== undefined) exitAfterFlush(code);
  },
  (error) => {
    // A refusal (a plain Error) says its message; anything else is a bug and keeps its stack. SKULKR_STACK=1 shows all.
    const refusal = error instanceof Error && error.constructor === Error && !process.env.SKULKR_STACK;
    console.error(`skulkr: ${refusal ? error.message : (error?.stack ?? error)}`);
    exitAfterFlush(error?.exitCode ?? 1);
  },
);
