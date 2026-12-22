/**
 * `skulkr agents`: lists the agents table (`agentTable.mjs`, README "Agents"), or sets a stage's row or delve's
 * sources in it. Every project on this machine reads the one table, so a change reaches each at its next job. With
 * `--tenant <name>` (which `bin/skulkr.mjs` takes), all of it is over that repository's own rows, each over the
 * machine's. Only that flag picks a repository: running inside one never does.
 *
 *   skulkr agents [--json]
 *   skulkr agents set <stage> [--harness H] [--model M|none] [--effort E|none] [--json]
 *   skulkr agents sources <harness…> [--json]
 *   skulkr agents unset <stage…> [--json]
 */
import { DEFAULT_ROWS, TABLE_STAGES, agentTable, agentsPath, machineScope, removeAgentRows, rowWith, storedRowsOf, tableFor, tenantAgentsPath, tenantRowsOf, withAgentRows, writeAgentRow, writeDelveSources } from './agentTable.mjs';
import { HARNESSES, agentFor, kindOf } from './agent/index.mjs';

export const AGENTS_USAGE = 'usage: skulkr agents [--json] | set <stage> [--harness <harness>] [--model <model>|none] [--effort <effort>|none] [--json] | sources <harness…> [--json] | unset <stage…> [--json]';

/** Each flag `agents set` takes, by the row field it sets. */
const SET_FLAGS = { '--harness': 'harness', '--model': 'model', '--effort': 'effort' };

/** A scope: whose table a command reads and writes. `cfg` reads the table in force there, and `path` is its own file. */
const scopeOf = (cfg, tenant) => (tenant ? { cfg, path: tenantAgentsPath(cfg), tenant } : { cfg: machineScope(cfg), path: agentsPath(), tenant: null });

/** Which of `tenants` (`[{ name, cfg }]`, `cfg` null for one that will not load) override which stages. */
const overridesOf = (tenants) => tenants.map(({ name, cfg }) => ({ name, stages: cfg ? Object.keys(tenantRowsOf(cfg)) : [] }));

/**
 * The scope's table as `--json` prints it: each stage in pipeline order with its kind and whether the scope's own file
 * sets it, delve's with its sources, and `defaults`, each stage's built-in row. A repository's names it as `tenant` and
 * gives each row the machine's as `machine`; the machine's lists `tenants`, each with the stages it overrides.
 */
const listOf = (scope, tenants) => {
  const table = tableFor(scope.cfg);
  const machine = agentTable();
  const stored = storedRowsOf(scope.path);
  const rows = TABLE_STAGES.map((stage) => ({
    stage, kind: kindOf(stage), stored: Object.hasOwn(stored, stage), ...table[stage], ...(scope.tenant ? { machine: machine[stage] } : {}),
  }));
  return { path: scope.path, harnesses: HARNESSES, rows, defaults: DEFAULT_ROWS, ...(scope.tenant ? { tenant: scope.tenant } : { tenants: overridesOf(tenants) }) };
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

/** `flags`' fields over `current`; a changed harness takes its other fields from the row `rowWith` gives it unless named. */
const nextRow = (cfg, stage, current, fields) => {
  const harness = fields.harness ?? current.harness;
  const base = harness === current.harness ? current : rowWith(cfg, stage, harness);
  return {
    harness,
    model: fields.model !== undefined ? settingFrom(fields.model) : base.model,
    effort: fields.effort !== undefined ? settingFrom(fields.effort) : base.effort,
  };
};

const cell = (v) => v ?? '–';

const inWords = (row) => (row.sources ?? [row]).map((r) => [r.harness, r.model, r.effort].filter(Boolean).join(' ')).join(', ');

/** What a listing says after `row`: where it comes from, and who else has their own. */
const noteOn = (list, row) => {
  if (list.tenant) return row.stored ? `${list.tenant}'s own (all repos: ${inWords(row.machine)})` : '';
  const differ = list.tenants.filter((t) => t.stages.includes(row.stage)).map((t) => t.name);
  return [
    row.stored ? '' : '*',
    row.sources?.length > 1 ? `(${row.sources.length} sources)` : '',
    differ.length ? `(${differ.join(', ')} ${differ.length > 1 ? 'differ' : 'differs'})` : '',
  ].filter(Boolean).join(' ');
};

const say = (out, list) => {
  out(list.tenant ? `${list.tenant}'s own rows: ${list.path}, over the agents table: ${agentsPath()}` : `agents table: ${list.path} (built in where it sets none: *)`);
  const lines = list.rows.flatMap((r) => (r.sources ?? [r]).map((s, i) => [i ? '' : r.stage, s.harness, cell(s.model), cell(s.effort), i ? '' : noteOn(list, r)]));
  const widths = [0, 1, 2, 3].map((i) => Math.max(...lines.map((l) => l[i].length)));
  for (const l of lines) out(l.map((c, i) => (i < 4 ? c.padEnd(widths[i]) : c)).join('  ').trimEnd());
  out('scan runs on LM Studio (the config\'s `lmstudio` block)');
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
    if (extra.length || !Object.keys(fields).length) throw new Error(AGENTS_USAGE);
    if (stage === 'delve') setSource(scope, fields);
    else {
      const next = nextRow(cfg, stage, tableFor(cfg)[stage], fields);
      requireRunnable(cfg, stage, next);
      writeAgentRow(stage, next, path);
    }
  } else if (verb === 'sources') {
    if (!rest.length || Object.keys(fields).length) throw new Error(AGENTS_USAGE);
    if (new Set(rest).size !== rest.length) throw new Error(`a harness is a delve source once: ${rest.join(' ')}`);
    const current = tableFor(cfg).delve.sources;
    const next = rest.map((h) => current.find((s) => s.harness === h) ?? rowWith(cfg, 'delve', h));
    for (const s of next) requireRunnable(cfg, 'delve', s);
    writeDelveSources(next, path);
  } else if (verb === 'unset') {
    if (!rest.length || Object.keys(fields).length) throw new Error(AGENTS_USAGE);
    rest.forEach(requireTableStage);
    removeAgentRows(rest, path);
  } else throw new Error(AGENTS_USAGE);
  const list = listOf(scope, tenants);
  if (json) out(JSON.stringify(list));
  else say(out, list);
  return list;
};

/** `agents set delve`: sets the model and effort of the source `--harness` names (the only one, when there is one and
 *  it names none); a harness that is not a source is added by `agents sources`. */
const setSource = ({ cfg, path }, fields) => {
  const current = tableFor(cfg).delve.sources;
  if (fields.harness === undefined && current.length > 1) throw new Error(`delve has ${current.length} sources: name the one to set with --harness`);
  const harness = fields.harness ?? current[0].harness;
  const at = current.findIndex((s) => s.harness === harness);
  if (at < 0) throw new Error(`${harness} is not one of delve's sources (${current.map((s) => s.harness).join(', ')}); add it with \`skulkr agents sources\``);
  const next = nextRow(cfg, 'delve', current[at], fields);
  requireRunnable(cfg, 'delve', next);
  writeDelveSources(current.map((s, i) => (i === at ? next : s)), path);
};
