/**
 * `skulkr agents`: lists the agents table (`agentTable.mjs`, README "Agents"), or sets a stage's row or delve's
 * sources in it. Every project on this machine reads the one table, so a change reaches each at its next job. With
 * `--tenant <name>` (which `bin/skulkr.mjs` takes), all of it is over that repository's own rows, each over the
 * machine's. Only that flag picks a repository: running inside one never does.
 *
 *   skulkr agents [--json]
 *   skulkr agents set <stage> [--harness H] [--model M|none|inherit] [--effort E|none|inherit] [--json]
 *   skulkr agents sources <harness…> [--json]
 *   skulkr agents account <account> [--json]
 *   skulkr agents unset <stage…|account> [--json]
 *
 * `account` sets which of this machine's Claude accounts (`accountsHere`) jobs here run under, by label or directory; with
 * none set, a queue's drain runs as the dashboard does, and any other run keeps the one it was started under.
 *
 * A row keeps its harness and the model and effort set in it; one never set, or set to `inherit`, follows the table behind
 * it, a repository's the machine's and the machine's the built-in one.
 */
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { accountNameOf, accountsHere, dashboardAccountOf } from './account.mjs';
import { ACCOUNT, DEFAULT_ROWS, TABLE_STAGES, agentTable, agentsPath, behindFor, machineScope, removeAgentRows, rowWith, storedAccountOf, storedFieldsOf, tableFor, tenantAgentsPath, tenantRowsOf, withAgentRows, writeAccount, writeAgentRow, writeDelveSources } from './agentTable.mjs';
import { HARNESSES, agentFor, kindOf } from './agent/index.mjs';

export const AGENTS_USAGE = 'usage: skulkr agents [--json] | set <stage> [--harness <harness>] [--model <model>|none|inherit] [--effort <effort>|none|inherit] [--json] | sources <harness…> [--json] | account <account> [--json] | unset <stage…|account> [--json]';

/** Each flag `agents set` takes, by the row field it sets. */
const SET_FLAGS = { '--harness': 'harness', '--model': 'model', '--effort': 'effort' };

/** A scope: whose table a command reads and writes. `cfg` reads the table in force there, `path` is its own file, and
 *  `behind` is the table a field its file leaves out follows. */
const scopeOf = (cfg, tenant) => (tenant ? { cfg, path: tenantAgentsPath(cfg), behind: agentTable(), tenant } : { cfg: machineScope(cfg), path: agentsPath(), behind: DEFAULT_ROWS, tenant: null });

/** The account `cfg`'s own file sets, or null. */
const ownAccountOf = (cfg) => { const path = tenantAgentsPath(cfg); return path ? storedAccountOf(path) : null; };

/** Which of `tenants` (`[{ name, cfg }]`, `cfg` null for one that will not load) override which stages, and the account
 *  each sets of its own, or null. */
const overridesOf = (tenants) => tenants.map(({ name, cfg }) => ({ name, stages: cfg ? Object.keys(tenantRowsOf(cfg)) : [], account: cfg ? ownAccountOf(cfg) : null }));

/** The account `name` picks among those signed in here: its label, its directory, or that directory's name. */
const accountNamed = (name) => {
  const here = accountsHere();
  const found = here.find((a) => a.label.toLowerCase() === name.toLowerCase() || a.dir === name.replace(/^~(?=\/)/, homedir()) || basename(a.dir) === name);
  if (!found) throw new Error(`no Claude account ${name} signed in on this machine; there are ${here.map((a) => `${a.label} (${a.dir})`).join(', ') || 'none'}`);
  return found.dir;
};

/**
 * The scope's table as `--json` prints it: each stage in pipeline order with its kind and whether the scope's own file
 * sets it, delve's with its sources, and `defaults`, each stage's built-in row. A stored row, and each source of one,
 * lists the fields its file sets as `set`, and what its model and effort would follow otherwise as `inherits`. A repository's names it as `tenant` and
 * gives each row the machine's as `machine`; the machine's lists `tenants`, each with the stages it overrides. `account` is
 * the config directory the scope's own file sets, or null, a repository's with the machine's as `machineAccount`, and
 * `accounts` those there are to pick, with any set that is no longer signed in, and `drainAccount` the one drains run under
 * where none is set: the dashboard's, or null.
 */
const listOf = (scope, tenants) => {
  const table = tableFor(scope.cfg);
  const stored = storedFieldsOf(scope.path);
  const told = (stage, row, fields) => {
    const { model, effort } = behindFor(scope.behind, stage, row.harness);
    return { ...row, set: Object.keys(fields), inherits: { model, effort } };
  };
  const rows = TABLE_STAGES.map((stage) => {
    const own = stored[stage];
    const row = table[stage];
    const cells = !own ? row : stage === 'delve' ? { sources: row.sources.map((s, i) => told(stage, s, own.sources[i])) } : told(stage, row, own);
    return { stage, kind: kindOf(stage), stored: Boolean(own), ...cells, ...(scope.tenant ? { machine: scope.behind[stage] } : {}) };
  });
  const account = storedAccountOf(scope.path);
  const machineAccount = storedAccountOf();
  const drainAccount = dashboardAccountOf();
  const here = accountsHere();
  const accounts = [...here, ...[...new Set([account, machineAccount, drainAccount])].flatMap((dir) => (dir && !here.some((a) => a.dir === dir) ? [{ dir, label: accountNameOf(dir) }] : []))];
  return { path: scope.path, harnesses: HARNESSES, rows, defaults: DEFAULT_ROWS, account, drainAccount, accounts, ...(scope.tenant ? { tenant: scope.tenant, machineAccount } : { tenants: overridesOf(tenants) }) };
};

/** Throws unless `stage` is one the table holds. */
const requireTableStage = (stage) => {
  if (stage === 'scan') throw new Error("scan runs on LM Studio, set by the config's `lmstudio` block, not the agents table");
  if (!TABLE_STAGES.includes(stage)) throw new Error(`no stage ${stage ?? '(none named)'} in the agents table; its stages: ${TABLE_STAGES.join(', ')}`);
};

/** Throws unless `row` names a harness skulkr knows that can run `stage` under `cfg` (`problemFor`). */
const requireRunnable = (cfg, stage, row) => {
  if (!HARNESSES.includes(row.harness)) throw new Error(`no harness ${row.harness}; there are ${HARNESSES.join(', ')}`);
  const c = withAgentRows(cfg, stage === 'delve' ? { delve: row, review: row } : { [stage]: row });
  const problem = agentFor(c, stage).problemFor?.(c, stage);
  if (problem) throw new Error(problem);
};

/** A `--model` or `--effort` value as the table holds it: `none` (or empty) for the harness's own default. */
const settingFrom = (v) => (v === 'none' || v === '' ? null : v);

/**
 * The fields to store for a row of `stage` now running `current`, whose file sets `own` of it (null for none), with
 * `asked`, the flags' values, over them. A changed harness follows the table behind where that runs the stage on it, else
 * takes the row `rowWith` gives it.
 */
const nextFields = ({ cfg, behind }, stage, current, own, asked) => {
  const harness = asked.harness ?? current.harness;
  const isBehind = (stage === 'delve' ? behind.delve.sources : [behind[stage]]).some((r) => r.harness === harness);
  const { model, effort } = harness === current.harness ? own ?? {} : isBehind ? {} : rowWith(cfg, stage, harness);
  const next = { harness, model, effort };
  for (const f of /** @type {const} */ (['model', 'effort'])) if (asked[f] !== undefined) next[f] = asked[f] === 'inherit' ? undefined : settingFrom(asked[f]);
  return next;
};

/** `fields` as the whole row they run as over the scope's `behind`. */
const wholeRow = ({ behind }, stage, fields) => {
  const base = behindFor(behind, stage, fields.harness);
  return { harness: fields.harness, model: fields.model === undefined ? base.model : fields.model, effort: fields.effort === undefined ? base.effort : fields.effort };
};

/** Whether `rows`, a stage's fields, say nothing the table behind does not, after `asked` handed a field back to it: a
 *  harness kept only for that field's sake then goes with it. */
const isHandedBack = ({ behind }, stage, rows, asked) => {
  const there = stage === 'delve' ? behind.delve.sources : [behind[stage]];
  return asked.harness === undefined && Object.values(asked).includes('inherit') && rows.length === there.length
    && rows.every((r, i) => r.model === undefined && r.effort === undefined && r.harness === there[i].harness);
};

const cell = (v) => v ?? '–';

const inWords = (row) => (row.sources ?? [row]).map((r) => [r.harness, r.model, r.effort].filter(Boolean).join(' ')).join(', ');

/** Which of a stored row's fields are its own, where some follow the table behind: ` harness, effort`; none for delve's
 *  several sources, whose lines hold too much already. */
const ownIn = (row) => {
  const { set } = row.sources ? (row.sources.length === 1 ? row.sources[0] : { set: [] }) : row;
  return set.length && set.length < 3 ? ` ${set.join(', ')}` : '';
};

/** What a listing says after `row`: where it comes from, and who else has their own. */
const noteOn = (list, row) => {
  if (list.tenant) return row.stored ? `${list.tenant}'s own${ownIn(row)} (all repos: ${inWords(row.machine)})` : '';
  const differ = list.tenants.filter((t) => t.stages.includes(row.stage)).map((t) => t.name);
  return [
    row.stored ? '' : '*',
    row.sources?.length > 1 ? `(${row.sources.length} sources)` : '',
    differ.length ? `(${differ.join(', ')} ${differ.length > 1 ? 'differ' : 'differs'})` : '',
  ].filter(Boolean).join(' ');
};

/** The listing's line on the account. */
const accountLine = (list) => {
  const named = (dir) => `${accountNameOf(dir)} (${dir})`;
  const unset = `the account each run was started under${list.drainAccount ? `, a drain's as the dashboard's, ${named(list.drainAccount)}` : ''}`;
  const behind = list.machineAccount ? named(list.machineAccount) : unset;
  const differ = (list.tenants ?? []).filter((t) => t.account).map((t) => `${t.name}: ${accountNameOf(t.account)}`);
  const own = list.account ? `${named(list.account)}${list.tenant ? `, ${list.tenant}'s own (all repos: ${behind})` : ''}` : behind;
  return `Claude jobs on this machine run as ${own}${differ.length ? ` (${differ.join(', ')})` : ''}`;
};

const say = (out, list) => {
  out(list.tenant ? `${list.tenant}'s own rows: ${list.path}, over the agents table: ${agentsPath()}` : `agents table: ${list.path} (built in where it sets none: *)`);
  const lines = list.rows.flatMap((r) => (r.sources ?? [r]).map((s, i) => [i ? '' : r.stage, s.harness, cell(s.model), cell(s.effort), i ? '' : noteOn(list, r)]));
  const widths = [0, 1, 2, 3].map((i) => Math.max(...lines.map((l) => l[i].length)));
  for (const l of lines) out(l.map((c, i) => (i < 4 ? c.padEnd(widths[i]) : c)).join('  ').trimEnd());
  out('scan runs on LM Studio (the config\'s `lmstudio` block)');
  out(accountLine(list));
};

/**
 * `skulkr agents …` with `args` after the command, and `cfg` the config its harness settings are read from (codex's
 * prices). With `tenant`, `cfg` is that repository's and its own rows are what is listed and set; without, the
 * machine's table is, whatever repository `cfg` is of. `tenants` are the registered ones, for the machine's listing.
 * @param {any} cfgIn @param {string[]} args @param {(line: string) => void} [out]
 * @param {{ tenant?: string | null, tenants?: { name: string, cfg: any }[] }} [where]
 */
export const agentsCommand = (cfgIn, args, out = (l) => console.log(l), { tenant = null, tenants = [] } = {}) => {
  const scope = scopeOf(cfgIn, tenant);
  const { cfg, path } = scope;
  const json = args.includes('--json');
  const words = [];
  const fields = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') continue;
    if (Object.hasOwn(SET_FLAGS, a)) {
      if (args[i + 1] === undefined) throw new Error(`${a} takes a value\n${AGENTS_USAGE}`);
      fields[SET_FLAGS[a]] = args[++i];
    } else if (a.startsWith('--')) throw new Error(`unknown flag ${a}\n${AGENTS_USAGE}`);
    else words.push(a);
  }
  const [verb, ...rest] = words;
  if (verb === undefined || verb === 'ls') {
    if (rest.length || Object.keys(fields).length) throw new Error(AGENTS_USAGE);
  } else if (verb === 'set') {
    const [stage, ...extra] = rest;
    requireTableStage(stage);
    if (fields.harness === 'inherit') throw new Error(`a harness is handed back with its whole row: skulkr agents unset ${stage}`);
    if (extra.length || !Object.keys(fields).length) throw new Error(AGENTS_USAGE);
    if (stage === 'delve') setSource(scope, fields);
    else {
      const next = nextFields(scope, stage, tableFor(cfg)[stage], storedFieldsOf(path)[stage], fields);
      requireRunnable(cfg, stage, wholeRow(scope, stage, next));
      if (isHandedBack(scope, stage, [next], fields)) removeAgentRows([stage], path);
      else writeAgentRow(stage, next, path);
    }
  } else if (verb === 'sources') {
    if (!rest.length || Object.keys(fields).length) throw new Error(AGENTS_USAGE);
    if (new Set(rest).size !== rest.length) throw new Error(`a harness is a delve source once: ${rest.join(' ')}`);
    const own = ownSourcesIn(scope);
    const next = rest.map((h) => own.find((s) => s.harness === h) ?? nextFields(scope, 'delve', own[0], null, { harness: h }));
    for (const s of next) requireRunnable(cfg, 'delve', wholeRow(scope, 'delve', s));
    writeDelveSources(next, path);
  } else if (verb === 'account') {
    if (rest.length !== 1 || Object.keys(fields).length) throw new Error(AGENTS_USAGE);
    writeAccount(accountNamed(rest[0]), path);
  } else if (verb === 'unset') {
    if (!rest.length || Object.keys(fields).length) throw new Error(AGENTS_USAGE);
    rest.filter((s) => s !== ACCOUNT).forEach(requireTableStage);
    removeAgentRows(rest, path);
  } else throw new Error(AGENTS_USAGE);
  const list = listOf(scope, tenants);
  if (json) out(JSON.stringify(list));
  else say(out, list);
  return list;
};

/** The fields of each of delve's sources in force in a scope: its file's, else the harness alone of each behind it. */
const ownSourcesIn = ({ cfg, path }) => storedFieldsOf(path).delve?.sources ?? tableFor(cfg).delve.sources.map(({ harness }) => ({ harness }));

/** `agents set delve`: sets the model and effort of the source `--harness` names (the only one, when there is one and
 *  it names none); a harness that is not a source is added by `agents sources`. */
const setSource = (scope, { harness: named, ...asked }) => {
  const own = ownSourcesIn(scope);
  if (named === undefined && own.length > 1) throw new Error(`delve has ${own.length} sources: name the one to set with --harness`);
  const harness = named ?? own[0].harness;
  const at = own.findIndex((s) => s.harness === harness);
  if (at < 0) throw new Error(`${harness} is not one of delve's sources (${own.map((s) => s.harness).join(', ')}); add it with \`skulkr agents sources\``);
  const next = nextFields(scope, 'delve', own[at], own[at], asked);
  requireRunnable(scope.cfg, 'delve', wholeRow(scope, 'delve', next));
  const sources = own.map((s, i) => (i === at ? next : s));
  if (isHandedBack(scope, 'delve', sources, asked)) removeAgentRows(['delve'], scope.path);
  else writeDelveSources(sources, scope.path);
};
