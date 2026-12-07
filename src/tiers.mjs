/**
 * Tiers: each area's priority, 1 (highest) to 5, or `off`, set by the user per area id or id prefix and kept in
 * `<state>/tiers.json` as `{ prefix: level }`. README.md, "Tiers", is its documentation.
 *
 * Every queue and round orders areas by priority first. `1` (formerly `pin`) also forces an area into every round
 * until it settles; `5` (formerly `low`) also caps a delve at `saturate.minPasses`; `off` keeps it out of rounds and
 * of any scour that does not name it; `3` is the default. A prefix covers itself and every id under it
 * (`diagram-formats` covers `diagram-formats.drawXml`), and an area covers its scour subareas (`apps.site` covers
 * `apps.site_1`, and whatever the rename table renamed that to); the longest matching prefix wins.
 */
import { join } from 'node:path';
import { readJson, writeJson } from './json.mjs';
import { partitionAreaFor, renamesIn, slotFor } from './scourIds.mjs';

export const LEVELS = ['1', '2', '3', '4', '5', 'off'];

/** The words levels had before priorities replaced them (2026-12-06), still taken wherever a level is. */
export const LEVEL_WORDS = { pin: '1', normal: '3', low: '5' };

/** The level every area has with no rule. */
export const DEFAULT_LEVEL = '3';
/** Picked in every round until it settles. */
export const PINNED = '1';
/** After every other area, its delves capped at `saturate.minPasses`. */
export const LOW = '5';

/** `word` as a level (`'1'`…`'5'` or `'off'`), a former word or a number taken; undefined when it is neither. */
export const levelOf = (word) => {
  const w = String(word);
  return LEVELS.includes(w) ? w : LEVEL_WORDS[w];
};

/** The order levels are picked in: lower first. */
export const TIER_ORDER = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, off: 5 };

/** Compares two levels for a sort, higher priority first; an unknown one reads as the default. */
export const byLevel = (a, b) => (TIER_ORDER[a] ?? TIER_ORDER[DEFAULT_LEVEL]) - (TIER_ORDER[b] ?? TIER_ORDER[DEFAULT_LEVEL]);

/** What a `low` area's next defect is taken to cost, as a multiple of its price, when `scour run --by cheapest` ranks it. */
export const LOW_PRICE_FACTOR = 3;

/** The level of every area when no rule is set. @type {(id: string) => string} */
export const allNormal = () => DEFAULT_LEVEL;

export const tiersPath = (cfg) => join(cfg.state, 'tiers.json');
const pinsPath = (cfg) => join(cfg.state, 'pins.json');

/**
 * The tier rules, `prefix → level`, read fresh each call: `tiers.json`, else the pins of `pins.json` (the list this file
 * replaced, 2026-11-28) as `pin`; empty when neither holds a usable value.
 */
export const tierRulesOf = (cfg) => {
  const rules = readJson(tiersPath(cfg));
  if (rules && typeof rules === 'object' && !Array.isArray(rules)) {
    return new Map(Object.entries(rules).flatMap(([prefix, word]) => { const level = levelOf(word); return level ? [[prefix, level]] : []; }));
  }
  const pins = readJson(pinsPath(cfg));
  return new Map(Array.isArray(pins) ? pins.filter((id) => typeof id === 'string').map((id) => [id, PINNED]) : []);
};

const under = (prefix, id) => id === prefix || id.startsWith(`${prefix}.`);

/** Whether a rule on `prefix` covers area `id`: under it by its id, its computed id (through `renames`, the rename
 *  table), or the partition area it was cut from. */
const covers = (prefix, id, renames) => under(prefix, id) || under(prefix, slotFor(renames, id)) || under(prefix, partitionAreaFor(renames, id));

/** The level `rules` give area `id`: its longest covering prefix's, else the default. */
export const tierIn = (rules, id, renames = {}) => {
  let best;
  for (const prefix of rules.keys()) if (covers(prefix, id, renames) && (best === undefined || prefix.length > best.length)) best = prefix;
  return best === undefined ? DEFAULT_LEVEL : rules.get(best);
};

/** `tierIn` over `cfg`'s rules and the rename table under `cfg.root`, as read now, as a function of an area id. */
export const tierFor = (cfg) => {
  const rules = tierRulesOf(cfg);
  const renames = renamesIn(cfg, cfg.root);
  return (id) => tierIn(rules, id, renames);
};

const sortedOf = (rules) => [...rules].sort(([a], [b]) => (a < b ? -1 : 1));

/**
 * Sets `prefix` to `word` (a level or a former word); answers whether anything changed. The default removes `prefix`'s
 * rule, unless a shorter prefix would then give it another level: there it stays, to override that one. With `cascade`,
 * the rules under `prefix` (through `renames`, the rename table) go too, so every area it covers takes the new level;
 * an `off` one stays unless the new level is `off`.
 */
export const setTier = (cfg, prefix, word, { cascade = false, renames = {} } = {}) => {
  const level = levelOf(word);
  if (!level) throw new Error(`a priority is one of ${LEVELS.join(', ')} (or ${Object.keys(LEVEL_WORDS).join(', ')}), not ${word}`);
  const rules = tierRulesOf(cfg);
  const was = JSON.stringify(sortedOf(rules));
  if (cascade) for (const [key, had] of [...rules]) if (key !== prefix && covers(prefix, key, renames) && (level === 'off' || had !== 'off')) rules.delete(key);
  rules.delete(prefix);
  if (level !== DEFAULT_LEVEL || tierIn(rules, prefix) !== DEFAULT_LEVEL) rules.set(prefix, level);
  const sorted = sortedOf(rules);
  if (JSON.stringify(sorted) === was) return false;
  writeJson(tiersPath(cfg), Object.fromEntries(sorted), 1);
  return true;
};

/** The ids among `ids` some rule covers (through `renames`, the rename table), each with its level: what `skulkr tier
 *  ls` prints. */
export const tieredIn = (rules, ids, renames = {}) => ids.map((id) => [id, tierIn(rules, id, renames)]).filter(([, level]) => level !== DEFAULT_LEVEL);
