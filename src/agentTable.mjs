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
 * (`withAgentRows`); a repository's own layer, should one come, is one more lookup in the same place.
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** The table's path: `SKULKR_AGENTS`, else `~/.config/skulkr/agents.json`. */
export const agentsPath = (env = process.env) => env.SKULKR_AGENTS || join(homedir(), '.config', 'skulkr', 'agents.json');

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

/**
 * `raw` as a row of `stage`'s, or null for a bad one: a harness name, and a model and effort each a word or null. A
 * field left out takes the built-in row's where the harness is the built-in's, else the harness's own default (null).
 */
const rowOf = (stage, raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const base = DEFAULT_ROWS[stage]?.sources?.[0] ?? DEFAULT_ROWS[stage];
  const harness = raw.harness ?? base?.harness;
  if (typeof harness !== 'string' || !NAME.test(harness)) return null;
  const same = harness === base?.harness;
  const model = raw.model !== undefined ? raw.model : same ? base.model : null;
  const effort = raw.effort !== undefined ? raw.effort : same ? base.effort : null;
  return isSetting(model) && isSetting(effort) ? row(harness, model, effort) : null;
};

/** `raw` as delve's list of sources, or null for a bad one: at least one, each a good row, no harness twice (a
 *  ledger names its passes' source by its harness). */
const sourcesOf = (raw) => {
  const list = raw?.sources;
  if (!Array.isArray(list) || !list.length) return null;
  const rows = list.map((s) => rowOf('delve', s));
  if (rows.some((r) => !r)) return null;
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

/** The table in `raw` (a file's parsed contents): every stage's row, the built-in one where `raw` holds none, or a bad one. */
export const tableFrom = (raw) => Object.fromEntries(TABLE_STAGES.map((stage) => [
  stage,
  stage === 'delve' ? Object.freeze({ sources: sourcesOf(raw?.delve) ?? DEFAULT_ROWS.delve.sources }) : rowOf(stage, raw?.[stage]) ?? DEFAULT_ROWS[stage],
]));

let cache = { path: '', stamp: '', table: tableFrom({}) };

/** The table as the file at `path` holds it now: read again whenever its stat changes, so every use sees the latest. */
export const agentTable = (path = agentsPath()) => {
  let stamp = 'none';
  try {
    const st = statSync(path);
    stamp = `${st.mtimeMs}:${st.size}:${st.ino}`;
  } catch { /* none written */ }
  if (cache.path !== path || cache.stamp !== stamp) cache = { path, stamp, table: tableFrom(stamp === 'none' ? {} : readRaw(path)) };
  return cache.table;
};

/** Where `withAgentRows` keeps a command's own rows on a config. */
const OWN = Symbol('agent rows');

/** `cfg` with `rows` (`{ <stage>: { harness, model, effort } }`, and `delveSources`, a list of them) in front of the
 *  table for whatever reads it: one command's `--sources` or `--matcher`, a trial's configuration, a test's. */
export const withAgentRows = (cfg, rows) => ({ ...cfg, [OWN]: { ...cfg?.[OWN], ...rows } });

/**
 * `{ harness, model, effort }` for `stage`: the command's own row (`withAgentRows`), else the table's. A delve's is its
 * first source's, a scan's LM Studio's.
 * @returns {{ harness: string, model: string | null, effort: string | null }}
 */
export const agentRowOf = (cfg, stage) => {
  const own = cfg?.[OWN]?.[stage];
  if (own) return own;
  if (stage === 'scan') return SCAN;
  if (stage === 'delve') return delveSourcesOf(cfg)[0];
  const table = agentTable();
  const found = table[stage];
  if (!found) throw new Error(`no stage ${stage} in the agents table; stages: ${TABLE_STAGES.join(', ')}`);
  return found;
};

/** Delve's sources, each `{ harness, model, effort }`, one review a pass each: the command's own, else the table's. */
export const delveSourcesOf = (cfg) => cfg?.[OWN]?.delveSources ?? agentTable().delve.sources;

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
  const table = agentTable();
  for (const s of TABLE_STAGES) {
    const hit = s === 'delve' ? delveSourcesOf(cfg).find((r) => r.harness === harness) : table[s].harness === harness ? table[s] : null;
    if (hit) return hit;
  }
  return row(harness);
};

/** Writes `raw` as the table's file, whole, by rename so no reader sees half of it. */
const writeTable = (raw, path) => {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(raw, null, 2)}\n`);
  renameSync(tmp, path);
};

/** The file's stored rows, as written: the stages it sets. */
export const storedRowsOf = (path = agentsPath()) => readRaw(path);

/** Sets `stage`'s row in the file to `next` (`{ harness, model, effort }`, checked by the caller), keeping its others. */
export const writeAgentRow = (stage, next, path = agentsPath()) => {
  const good = rowOf(stage, next);
  if (!good || stage === 'delve') throw new Error(`not a row of ${stage}: ${JSON.stringify(next)}`);
  writeTable({ ...readRaw(path), [stage]: { ...good } }, path);
};

/** Sets delve's sources in the file to `sources` (checked by the caller), keeping its other stages. */
export const writeDelveSources = (sources, path = agentsPath()) => {
  const good = sourcesOf({ sources });
  if (!good) throw new Error(`not a list of delve sources: ${JSON.stringify(sources)}`);
  writeTable({ ...readRaw(path), delve: { sources: good.map((s) => ({ ...s })) } }, path);
};
