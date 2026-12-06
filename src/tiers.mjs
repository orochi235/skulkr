/**
 * Tiers: how much of the project's audit and scour budget each area gets, set by the user per area id or id prefix and
 * kept in `<state>/tiers.json` as `{ prefix: level }`. README.md, "Tiers", is its documentation.
 *
 * `pin` forces an area into every round until it settles; `low` puts it after every normal area and caps a delve at
 * `saturate.minPasses`; `off` keeps it out of rounds and of any scour that does not name it. A prefix covers itself and
 * every id under it (`diagram-formats` covers `diagram-formats.drawXml`), and an area covers its scour subareas
 * (`apps.site` covers `apps.site_1`, and whatever the rename table renamed that to); the longest matching prefix wins.
 */
import { join } from 'node:path';
import { readJson, writeJson } from './json.mjs';
import { partitionAreaFor, renamesIn, slotFor } from './scourIds.mjs';

export const LEVELS = ['pin', 'normal', 'low', 'off'];

/** The order levels are picked in: lower first. */
export const TIER_ORDER = { pin: 0, normal: 1, low: 2, off: 3 };

/** What a `low` area's next defect is taken to cost, as a multiple of its price, when `scour run --by cheapest` ranks it. */
export const LOW_PRICE_FACTOR = 3;

/** The tier of every area when no rule is set. @type {(id: string) => string} */
export const allNormal = () => 'normal';

export const tiersPath = (cfg) => join(cfg.state, 'tiers.json');
const pinsPath = (cfg) => join(cfg.state, 'pins.json');

/**
 * The tier rules, `prefix → level`, read fresh each call: `tiers.json`, else the pins of `pins.json` (the list this file
 * replaced, 2026-11-28) as `pin`; empty when neither holds a usable value.
 */
export const tierRulesOf = (cfg) => {
  const rules = readJson(tiersPath(cfg));
  if (rules && typeof rules === 'object' && !Array.isArray(rules)) {
    return new Map(Object.entries(rules).filter(([, level]) => LEVELS.includes(level)));
  }
  const pins = readJson(pinsPath(cfg));
  return new Map(Array.isArray(pins) ? pins.filter((id) => typeof id === 'string').map((id) => [id, 'pin']) : []);
};

const under = (prefix, id) => id === prefix || id.startsWith(`${prefix}.`);

/** Whether a rule on `prefix` covers area `id`: under it by its id, its computed id (through `renames`, the rename
 *  table), or the partition area it was cut from. */
const covers = (prefix, id, renames) => under(prefix, id) || under(prefix, slotFor(renames, id)) || under(prefix, partitionAreaFor(renames, id));

/** The level `rules` give area `id`: its longest covering prefix's, else `normal`. */
export const tierIn = (rules, id, renames = {}) => {
  let best;
  for (const prefix of rules.keys()) if (covers(prefix, id, renames) && (best === undefined || prefix.length > best.length)) best = prefix;
  return best === undefined ? 'normal' : rules.get(best);
};

/** `tierIn` over `cfg`'s rules and the rename table under `cfg.root`, as read now, as a function of an area id. */
export const tierFor = (cfg) => {
  const rules = tierRulesOf(cfg);
  const renames = renamesIn(cfg, cfg.root);
  return (id) => tierIn(rules, id, renames);
};

/**
 * Sets `prefix` to `level`; answers whether anything changed. `normal` removes `prefix`'s rule, unless a shorter prefix
 * would then give it another level: there it stays, as `normal`, to override that one.
 */
export const setTier = (cfg, prefix, level) => {
  if (!LEVELS.includes(level)) throw new Error(`a tier is one of ${LEVELS.join(', ')}, not ${level}`);
  const rules = tierRulesOf(cfg);
  const before = tierIn(rules, prefix);
  const had = rules.get(prefix);
  rules.delete(prefix);
  if (level !== 'normal' || tierIn(rules, prefix) !== 'normal') rules.set(prefix, level);
  if (rules.get(prefix) === had && tierIn(rules, prefix) === before) return false;
  writeJson(tiersPath(cfg), Object.fromEntries([...rules].sort(([a], [b]) => (a < b ? -1 : 1))), 1);
  return true;
};

/** The ids among `ids` some rule covers (through `renames`, the rename table), each with its level. */
export const tieredIn = (rules, ids, renames = {}) => ids.map((id) => [id, tierIn(rules, id, renames)]).filter(([, level]) => level !== 'normal');
