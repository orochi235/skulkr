/**
 * The agents table (README "Agents"): which harness runs each stage of the pipeline, on which model and effort, one
 * table for every project on this machine. It lives in `~/.config/skulkr/agents.json` (`SKULKR_AGENTS` overrides the
 * path), `{ "<stage>": { harness, model, effort }, …, "delve": { "sources": [{ harness, model, effort }, …] } }`, set
 * by `skulkr agents` and the dashboard's Agents prefs. A stage the file leaves out, or holds a bad row for, takes its
 * built-in row (`DEFAULT_ROWS`), so an absent file runs as the tenants ran before the table (2026-12-21). Each use stats
 * it and reads it again once it changed, so a drain or the service already going takes a change at its next job.
 *
 * A scan runs on LM Studio, configured by the config's `lmstudio` block, and is not in the table. A command's own
 * choice (`--sources`, `--matcher`, a trial's configuration) lies in front of the table for that command alone
 * (`withAgentRows`). Behind that and ahead of the table lie a repository's own rows (`tenantRowsOf`) for the stages it
 * overrides, in its state directory's `agents.json`.
 *
 * Either file may also hold `account`, the Claude config directory jobs on this machine run under, a repository's over the
 * machine's (`accountSetFor`); with neither, a queue's drain runs as the dashboard does and any other run keeps the account it was started under.
 *
 * A row in either file holds its harness and the fields it sets; a model or effort it leaves out follows what lies behind
 * it (`behindFor`): the machine's table for a repository's, the built-in one for the machine's.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** The table's path: `SKULKR_AGENTS`, else `~/.config/skulkr/agents.json`. */
export const agentsPath = (env = process.env) => env.SKULKR_AGENTS || join(homedir(), '.config', 'skulkr', 'agents.json');

/** Where `withState` keeps the path of a config's own rows once its `state` is moved. */
const ROWS_AT = Symbol('agents.json');

/**
 * The path of `cfg`'s own rows: `agents.json` in its state directory, `<SKULKR_TENANT_AGENTS>/<name>.json` where that is
 * set (tests), or null for a config with no state directory, or none.
 * @returns {string | null}
 */
export const tenantAgentsPath = (cfg, env = process.env) => {
  if (cfg?.[ROWS_AT] !== undefined) return cfg[ROWS_AT];
  if (!cfg?.state || !cfg.name) return null;
  return env.SKULKR_TENANT_AGENTS ? join(env.SKULKR_TENANT_AGENTS, `${cfg.name}.json`) : join(cfg.state, 'agents.json');
};

/** `cfg` keeping its runs' state in `state`, its own agent rows still read from where they were. */
export const withState = (cfg, state) => ({ ...cfg, state, [ROWS_AT]: tenantAgentsPath(cfg) });

/** The stages the table holds, in pipeline order, as `skulkr agents` and the Agents tab list them. */
export const TABLE_STAGES = ['delve', 'review', 'match', 'fold', 'triage', 'fix', 'repair', 'conflict', 'causes', 'categorize', 'scanVerify', 'scanProve'];

const row = (harness, model = null, effort = null) => Object.freeze({ harness, model, effort });
const OPUS_MEDIUM = row('claude', 'opus', 'medium');

/**
 * Each stage's built-in row: what every tenant ran on 2026-12-21, read through their loaded configs (all five agreed).
 * Delve's is its list of sources, each one review a pass. Jobs start without the account's own settings, so the opus
 * at medium effort those gave is named (2026-11-20); the ledger matcher (fold) stays on opus: replaying 15 past
 * matches, haiku and sonnet each got one wrong where opus agreed on all, for a saving of about $0.05 a pass
 * (`scripts/matcherTrial.mjs`, 2026-11-26).
 */
export const DEFAULT_ROWS = Object.freeze({
  delve: Object.freeze({ sources: Object.freeze([row('codex', 'gpt-6.2-sol')]) }),
  review: OPUS_MEDIUM,
  match: row('claude', 'haiku'),
  fold: row('claude', 'opus'),
  triage: OPUS_MEDIUM,
  fix: OPUS_MEDIUM,
  repair: OPUS_MEDIUM,
  conflict: OPUS_MEDIUM,
  causes: row('claude', 'opus'),
  categorize: row('claude', 'haiku'),
  scanVerify: OPUS_MEDIUM,
  scanProve: OPUS_MEDIUM,
});

/** A scan's row: LM Studio, never the table's. */
const SCAN = row('lmstudio');

const NAME = /^[a-z][\w-]*$/;
/** A model or effort as the table holds one: a word with no spaces, or null for the harness's own default. */
const isSetting = (v) => v === null || (typeof v === 'string' && /^[\w.:/@[\]-]+$/.test(v));

/** The fields of a row, in the order a file holds them. */
const FIELDS = /** @type {const} */ (['harness', 'model', 'effort']);

/** The first row of `table` in pipeline order that runs on `harness`, delve's sources first, or null. */
const firstOn = (table, harness) => TABLE_STAGES.flatMap((s) => (s === 'delve' ? table.delve.sources : [table[s]])).find((r) => r.harness === harness) ?? null;

/**
 * What a row of `stage` on `harness` follows in `table`, the table behind it, for a model or effort it leaves out: the
 * stage's own row (delve's source) there where it is on that harness, else the first row that is, else the harness's own
 * defaults. So a model never follows a row of another harness.
 */
export const behindFor = (table, stage, harness) => {
  const own = stage === 'delve' ? table.delve.sources.find((r) => r.harness === harness) : table[stage].harness === harness ? table[stage] : null;
  return own ?? firstOn(table, harness) ?? row(harness);
};

/**
 * `raw` as the fields a file sets in a row, or null for a bad one: a harness name, and a model and effort each a word or
 * null (the harness's own default).
 */
const fieldsOf = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const set = Object.fromEntries(FIELDS.flatMap((f) => (raw[f] === undefined ? [] : [[f, raw[f]]])));
  if (set.harness !== undefined && (typeof set.harness !== 'string' || !NAME.test(set.harness))) return null;
  return isSetting(set.model ?? null) && isSetting(set.effort ?? null) ? Object.freeze(set) : null;
};

/** `fields` (`fieldsOf`'s) as a whole row of `stage`'s over the table `behind` it. */
const rowOver = (behind, stage, fields) => {
  const harness = fields.harness ?? (stage === 'delve' ? behind.delve.sources[0] : behind[stage]).harness;
  const base = behindFor(behind, stage, harness);
  return row(harness, fields.model !== undefined ? fields.model : base.model, fields.effort !== undefined ? fields.effort : base.effort);
};

/** `raw` as the fields of each of delve's sources, or null for a bad list: at least one, each naming its harness, none
 *  twice (a ledger names its passes' source by its harness). */
const sourceFieldsOf = (raw) => {
  const list = raw?.sources;
  if (!Array.isArray(list) || !list.length) return null;
  const rows = list.map(fieldsOf);
  if (rows.some((r) => !r?.harness)) return null;
  return new Set(rows.map((r) => r.harness)).size === rows.length ? Object.freeze(rows) : null;
};

const readRaw = (path) => {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
};

/** The fields of each good row `raw` (a file's parsed contents) holds, by stage, delve's as `{ sources }`: a bad one is
 *  left out. */
const goodFieldsIn = (raw) => Object.freeze(Object.fromEntries(TABLE_STAGES.flatMap((stage) => {
  if (stage !== 'delve') {
    const good = fieldsOf(raw?.[stage]);
    return good && Object.keys(good).length ? [[stage, good]] : [];
  }
  const sources = sourceFieldsOf(raw?.delve);
  return sources ? [[stage, Object.freeze({ sources })]] : [];
})));

/** `stored` (`goodFieldsIn`'s) as whole rows over the table `behind` them. */
const rowsOver = (behind, stored) => Object.fromEntries(Object.entries(stored).map(([stage, fields]) =>
  [stage, stage === 'delve' ? Object.freeze({ sources: Object.freeze(fields.sources.map((f) => rowOver(behind, stage, f))) }) : rowOver(behind, stage, fields)]));

/** The table in `raw` (a file's parsed contents): every stage's row, the built-in one where `raw` holds none, or a bad one. */
export const tableFrom = (raw) => ({ ...DEFAULT_ROWS, ...rowsOver(DEFAULT_ROWS, goodFieldsIn(raw)) });

/** What an agents file calls its Claude account, beside its stages. */
export const ACCOUNT = 'account';
/** A config directory as a file may hold one: a path with nothing the shell would read, since a job's line names it bare. */
const isAccount = (v) => typeof v === 'string' && /^(?:~\/|\/)[\w./@+-]+$/.test(v);

const NOTHING = Object.freeze({ rows: Object.freeze({}), account: null });
/** What each file sets as last read, by path, with the stat it was read at. */
const cache = new Map();

/** What the file at `path` sets now, `{ rows, account }`. Read again whenever its stat changes, so every use sees the latest. */
const storedIn = (path) => {
  let stamp;
  try {
    const st = statSync(path);
    stamp = `${st.mtimeMs}:${st.size}:${st.ino}`;
  } catch {
    cache.delete(path);
    return NOTHING;
  }
  const hit = cache.get(path);
  if (hit?.stamp === stamp) return hit.stored;
  const raw = readRaw(path);
  const stored = { rows: goodFieldsIn(raw), account: isAccount(raw[ACCOUNT]) ? raw[ACCOUNT] : null };
  cache.set(path, { stamp, stored });
  return stored;
};

/** Each good row's fields the file at `path` sets now, by stage, delve's as `{ sources }`. */
export const storedFieldsOf = (path = agentsPath()) => storedIn(path).rows;

/** The Claude config directory the file at `path` sets now, or null. */
export const storedAccountOf = (path = agentsPath()) => storedIn(path).account;

/** The table as the file at `path` holds it now: every stage's row, the built-in one where the file sets none. */
export const agentTable = (path = agentsPath()) => ({ ...DEFAULT_ROWS, ...rowsOver(DEFAULT_ROWS, storedFieldsOf(path)) });

/** Marks a config `machineScope` made. */
const MACHINE = Symbol('machine scope');

/** `cfg` read past its repository's own rows: the machine's table alone, for `skulkr agents` with no `--tenant`. */
export const machineScope = (cfg) => ({ ...cfg, [MACHINE]: true });

/** What `cfg`'s repository sets of its own ({@link storedFieldsOf}): nothing for most. */
const tenantFieldsOf = (cfg) => {
  const path = cfg?.[MACHINE] ? null : tenantAgentsPath(cfg);
  return path ? storedFieldsOf(path) : NOTHING.rows;
};

/** The Claude config directory `cfg`'s jobs on this machine are set to run under: its repository's, else the machine's,
 *  else null, for the dashboard's (a drain's) or the one each run was started under. */
export const accountSetFor = (cfg) => {
  const path = cfg?.[MACHINE] ? null : tenantAgentsPath(cfg);
  return (path ? storedAccountOf(path) : null) ?? storedAccountOf();
};

/** The rows `cfg`'s repository sets over the machine's table, whole, each field it leaves out the machine's. */
export const tenantRowsOf = (cfg) => rowsOver(agentTable(), tenantFieldsOf(cfg));

/** The table `cfg`'s repository runs: its own rows over the machine's. */
export const tableFor = (cfg) => ({ ...agentTable(), ...tenantRowsOf(cfg) });

/** Where `withAgentRows` keeps a command's own rows on a config. */
const OWN = Symbol('agent rows');

/** `cfg` with `rows` (`{ <stage>: { harness, model, effort } }`, and `delveSources`, a list of them) in front of the
 *  table for whatever reads it: one command's `--sources` or `--matcher`, a trial's configuration, a test's. */
export const withAgentRows = (cfg, rows) => ({ ...cfg, [OWN]: { ...cfg?.[OWN], ...rows } });

/**
 * `{ harness, model, effort }` for `stage`: the command's own row (`withAgentRows`), else its repository's, else the
 * machine's. A delve's is its first source's, a scan's LM Studio's.
 * @returns {{ harness: string, model: string | null, effort: string | null }}
 */
export const agentRowOf = (cfg, stage) => {
  const own = cfg?.[OWN]?.[stage];
  if (own) return own;
  if (stage === 'scan') return SCAN;
  if (stage === 'delve') return delveSourcesOf(cfg)[0];
  const table = tableFor(cfg);
  const found = table[stage];
  if (!found) throw new Error(`no stage ${stage} in the agents table; stages: ${TABLE_STAGES.join(', ')}`);
  return found;
};

/** Delve's sources, each `{ harness, model, effort }`, one review a pass each: the command's own, else its
 *  repository's, else the machine's. */
export const delveSourcesOf = (cfg) => cfg?.[OWN]?.delveSources ?? tableFor(cfg).delve.sources;

/** Delve's sources by name, the name a ledger records each pass's source under. */
export const delveSourceNamesOf = (cfg) => delveSourcesOf(cfg).map((s) => s.harness);

/**
 * The row `stage` runs on `harness` with, for a command that names the harness alone (`--sources`, `--matcher`): the
 * stage's own row where it is that harness's, else the first row in pipeline order, delve's sources first, that is,
 * else the harness with its own defaults.
 */
export const rowWith = (cfg, stage, harness) => {
  const own = agentRowOf(cfg, stage);
  if (own.harness === harness) return own;
  return firstOn({ ...tableFor(cfg), delve: { sources: delveSourcesOf(cfg) } }, harness) ?? row(harness);
};

/** The file's contents to write a change over: `{}` where there is none. Throws on one that does not parse, whose other
 *  rows the change would lose. */
const readToWrite = (path) => {
  if (!existsSync(path)) return {};
  let raw = null;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { /* refused below */ }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${path} does not parse as a table of agents; fix or remove it first`);
  return raw;
};

/** Writes `raw` as the table's file, whole, by rename so no reader sees half of it. */
const writeTable = (raw, path) => {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(raw, null, 2)}\n`);
  renameSync(tmp, path);
};

/** Sets `stage`'s row in the file to `next`, its harness and the fields it sets (checked by the caller), keeping its others. */
export const writeAgentRow = (stage, next, path = agentsPath()) => {
  const good = fieldsOf(next);
  if (!good?.harness || stage === 'delve') throw new Error(`not a row of ${stage}: ${JSON.stringify(next)}`);
  writeTable({ ...readToWrite(path), [stage]: good }, path);
};

/** Sets delve's sources in the file to `sources`, each its harness and the fields it sets (checked by the caller),
 *  keeping its other stages. */
export const writeDelveSources = (sources, path = agentsPath()) => {
  const good = sourceFieldsOf({ sources });
  if (!good) throw new Error(`not a list of delve sources: ${JSON.stringify(sources)}`);
  writeTable({ ...readToWrite(path), delve: { sources: good } }, path);
};

/** Sets the file's Claude account to config directory `dir`, keeping its rows. */
export const writeAccount = (dir, path = agentsPath()) => {
  if (!isAccount(dir)) throw new Error(`not a Claude config directory a job can name: ${JSON.stringify(dir)}`);
  writeTable({ ...readToWrite(path), [ACCOUNT]: dir }, path);
};

/** Clears `stages`' rows (or its account, {@link ACCOUNT}) from the file, keeping its others, so each runs what lies behind it. Writes nothing where it
 *  holds none of them. */
export const removeAgentRows = (stages, path = agentsPath()) => {
  const raw = readToWrite(path);
  if (!stages.some((s) => Object.hasOwn(raw, s))) return;
  writeTable(Object.fromEntries(Object.entries(raw).filter(([s]) => !stages.includes(s))), path);
};
