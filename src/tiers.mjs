/**
 * Tiers: each area's priority, 1 (highest) to 5, and whether it is ignored (`off`), set by the user per area id or id
 * prefix and kept in `<state>/tiers.json` as `{ prefix: rule }`. README.md, "Tiers", is its documentation.
 *
 * A rule carries a priority, an ignore stance, or both: `"2"`, `"off"`, `"off 2"`, or `"on"` (taking back an `off` a
 * shorter prefix sets). The two resolve apart, each by the longest covering prefix that has one, so an ignored area
 * keeps a priority it takes up again once it is no longer ignored.
 *
 * Every queue and round orders areas by priority first. `1` (formerly `pin`) also forces an area into every round
 * until it settles; `5` (formerly `low`) also caps a delve at `saturate.minPasses`; `off` keeps it out of rounds and
 * of any scour that does not name it; `3` is the default. A prefix covers itself and every id under it
 * (`diagram-formats` covers `diagram-formats.drawXml`), and an area covers its scour subareas (`apps.site` covers
 * `apps.site_1`, and whatever the rename table renamed that to). The rule on `*` is no prefix but the cutoff: an area
 * whose priority is past it is ignored, unless a stance of its own says `on`.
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

/** A stored rule's words as `{ priority?, off? }`: a level or former word, `off`, `on`, or `off`/`on` and a priority;
 *  undefined for anything else. */
export const ruleOf = (word) => {
  const rule = {};
  for (const w of String(word).trim().split(/\s+/)) {
    if (w === 'off' || w === 'on') { if ('off' in rule) return undefined; rule.off = w === 'off'; continue; }
    const level = levelOf(w);
    if (!level || 'priority' in rule) return undefined;
    rule.priority = level;
  }
  return 'off' in rule || 'priority' in rule ? rule : undefined;
};

/** `rule` as it is stored: its stance, then its priority. */
const wordOf = (rule) => [...('off' in rule ? [rule.off ? 'off' : 'on'] : []), ...(rule.priority ? [rule.priority] : [])].join(' ');

/**
 * The tier rules, `prefix → rule` (`"2"`, `"off"`, `"off 2"`, `"on"`), read fresh each call: `tiers.json`, else the pins
 * of `pins.json` (the list this file replaced, 2026-11-28) as `1`; empty when neither holds a usable value.
 */
export const tierRulesOf = (cfg) => {
  const rules = readJson(tiersPath(cfg));
  if (rules && typeof rules === 'object' && !Array.isArray(rules)) {
    return new Map(Object.entries(rules).flatMap(([prefix, word]) => { const rule = ruleOf(word); return rule ? [[prefix, wordOf(rule)]] : []; }));
  }
  const pins = readJson(pinsPath(cfg));
  return new Map(Array.isArray(pins) ? pins.filter((id) => typeof id === 'string').map((id) => [id, PINNED]) : []);
};

const under = (prefix, id) => id === prefix || id.startsWith(`${prefix}.`);

/** Whether a rule on `prefix` covers area `id`: under it by its id, its computed id (through `renames`, the rename
 *  table), or the partition area it was cut from. */
const covers = (prefix, id, renames) => under(prefix, id) || under(prefix, slotFor(renames, id)) || under(prefix, partitionAreaFor(renames, id));

/** The longest prefix among `rules` covering `id` whose rule has `field`; undefined for none. */
const decidingIn = (rules, id, field, renames) => {
  let best;
  for (const [prefix, word] of rules) if (prefix !== CUTOFF && field in ruleOf(word) && covers(prefix, id, renames) && (best === undefined || prefix.length > best.length)) best = prefix;
  return best;
};

/** The priority `rules` give area `id`, whether or not it is ignored: its longest covering priority's, else the default. */
export const priorityIn = (rules, id, renames = {}) => {
  const prefix = decidingIn(rules, id, 'priority', renames);
  return prefix === undefined ? DEFAULT_LEVEL : ruleOf(rules.get(prefix)).priority;
};

/** The rule key holding the priority cutoff: an area whose priority is past it (a higher number) is ignored. */
export const CUTOFF = '*';

/** The lowest priority `rules` still run, `'1'`…`'5'`; `'5'`, every priority, when no cutoff is set. */
export const cutoffIn = (rules) => (rules.has(CUTOFF) ? ruleOf(rules.get(CUTOFF))?.priority ?? LOW : LOW);

/** Whether `rules` ignore area `id`: its longest covering stance, else whether its priority is past the cutoff. An
 *  `on` stance takes an area back from under the cutoff, as it does from a shorter prefix's `off`. */
export const ignoredIn = (rules, id, renames = {}) => {
  const prefix = decidingIn(rules, id, 'off', renames);
  if (prefix !== undefined) return ruleOf(rules.get(prefix)).off;
  return byLevel(priorityIn(rules, id, renames), cutoffIn(rules)) > 0;
};

/** Sets the priority cutoff to `level` (`'5'` clears it); answers whether anything changed. */
export const setCutoff = (cfg, level) => {
  const at = levelOf(level);
  if (!at || at === 'off') throw new Error(`a cutoff is a priority, 1 to 5, not ${level}`);
  const rules = tierRulesOf(cfg);
  if (cutoffIn(rules) === at) return false;
  if (at === LOW) rules.delete(CUTOFF);
  else rules.set(CUTOFF, at);
  writeJson(tiersPath(cfg), Object.fromEntries(sortedOf(rules)), 1);
  return true;
};

/** The level `rules` give area `id`: `off` where it is ignored, else its priority. */
export const tierIn = (rules, id, renames = {}) => (ignoredIn(rules, id, renames) ? 'off' : priorityIn(rules, id, renames));

/** Area `id`'s level as the dashboard lists it: its priority, `off`, or `off` and a priority off the default. */
export const listedIn = (rules, id, renames = {}) => {
  const priority = priorityIn(rules, id, renames);
  return ignoredIn(rules, id, renames) ? (priority === DEFAULT_LEVEL ? 'off' : `off ${priority}`) : priority;
};

/** `tierIn` over `cfg`'s rules and the rename table under `cfg.root`, as read now, as a function of an area id. */
export const tierFor = (cfg) => {
  const rules = tierRulesOf(cfg);
  const renames = renamesIn(cfg, cfg.root);
  return (id) => tierIn(rules, id, renames);
};

/** `priorityIn` as `tierFor` reads it. */
export const priorityFor = (cfg) => {
  const rules = tierRulesOf(cfg);
  const renames = renamesIn(cfg, cfg.root);
  return (id) => priorityIn(rules, id, renames);
};

const sortedOf = (rules) => [...rules].sort(([a], [b]) => (a < b ? -1 : 1));

/** What `word` sets: `{ priority }` for a level or former word, `{ off: true }` for `off`, `{ off: false }` for `on`. */
const settingOf = (word) => {
  if (word === 'on') return { off: false };
  const level = levelOf(word);
  if (!level) throw new Error(`a priority is one of ${LEVELS.join(', ')} or on (or ${Object.keys(LEVEL_WORDS).join(', ')}), not ${word}`);
  return level === 'off' ? { off: true } : { priority: level };
};

/**
 * Sets `prefix`'s priority, or ignores it (`off`) or takes that back (`on`), leaving the other as it was; answers
 * whether anything changed. A priority at the default, or `on`, is dropped from `prefix`'s rule unless a shorter
 * prefix would then give it another: there it stays, to override that one. With `cascade`, the rules under `prefix`
 * (through `renames`, the rename table) lose the same part, priority or stance, so every area it covers takes it.
 */
export const setTier = (cfg, prefix, word, { cascade = false, renames = {} } = {}) => {
  const setting = settingOf(String(word));
  const field = 'off' in setting ? 'off' : 'priority';
  const rules = new Map([...tierRulesOf(cfg)].map(([key, w]) => [key, ruleOf(w)]));
  const was = JSON.stringify(sortedOf([...rules].map(([key, rule]) => [key, wordOf(rule)])));
  if (cascade) for (const [key, rule] of rules) if (key !== prefix && covers(prefix, key, renames)) delete rule[field];
  const own = { ...rules.get(prefix) };
  delete own[field];
  rules.set(prefix, own);
  const asWords = (m) => new Map([...m].filter(([, rule]) => Object.keys(rule).length).map(([key, rule]) => [key, wordOf(rule)]));
  const inherited = field === 'off' ? ignoredIn(asWords(rules), prefix) : priorityIn(asWords(rules), prefix);
  const fallback = field === 'off' ? false : DEFAULT_LEVEL;
  if (setting[field] !== fallback || inherited !== fallback) own[field] = setting[field];
  const sorted = sortedOf(asWords(rules));
  if (JSON.stringify(sorted) === was) return false;
  writeJson(tiersPath(cfg), Object.fromEntries(sorted), 1);
  return true;
};

/** The ids among `ids` off the default (through `renames`, the rename table), each with its level as `listedIn` gives
 *  it: what the dashboard reads. */
export const tieredIn = (rules, ids, renames = {}) => ids.map((id) => [id, listedIn(rules, id, renames)]).filter(([, level]) => level !== DEFAULT_LEVEL);

/** `tieredIn`, with the cutoff under `CUTOFF` where one is set: the dashboard's `tiers`. */
export const servedTiersIn = (rules, ids, renames = {}) => ({
  ...Object.fromEntries(tieredIn(rules, ids, renames)),
  ...(cutoffIn(rules) === LOW ? {} : { [CUTOFF]: cutoffIn(rules) }),
});
