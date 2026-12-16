/**
 * The stop rule's gates as a tenant sets them (README "Stop gates"): `<state>/stops.json` over the config's
 * `saturate` keys, set by `skulkr scour gates` and the dashboard's Stop gates prefs. `liveStops` makes the config read
 * them at every use, so a drain or service already going takes a change at its next check.
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The gates `saturate.stopsOff` can switch off, by name: those the stop rule counts toward `stopGates`, and `seen`,
 *  the spot fix pause, which stops on its own. */
export const GATES = ['unseen', 'new', 'price', 'yield', 'found', 'seen'];

/** The gates `stopGates` counts. */
export const COUNTED = ['unseen', 'new', 'price', 'yield', 'found'];

/** The `saturate` keys `stops.json` may set, each with its kind. */
const KEYS = {
  stopUnseenPerKloc: 'positive', stopNextNew: 'share', stopUsdPerDefect: 'limit', stopNextYield: 'positive', stopFoundShare: 'share',
  stopGates: 'count', minPasses: 'whole', delveMin: 'whole', max: 'count', stopSeen: 'count', stopsOff: 'off',
};

const pathOf = (cfg) => join(cfg.state, 'stops.json');

const readStops = (cfg) => {
  try { return JSON.parse(readFileSync(pathOf(cfg), 'utf8')) ?? {}; } catch { return {}; }
};

const isLimit = (v) => (typeof v === 'number' && v > 0) || (v && typeof v === 'object' && v.times > 0 && Object.keys(v).length === 1);

const good = (kind, v) => {
  if (kind === 'positive') return typeof v === 'number' && v > 0;
  if (kind === 'share') return typeof v === 'number' && v > 0 && v < 1;
  if (kind === 'count') return Number.isInteger(v) && v >= 1;
  if (kind === 'whole') return Number.isInteger(v) && v >= 0;
  if (kind === 'limit') return isLimit(v);
  return Array.isArray(v) && v.every((g) => GATES.includes(g));
};

const WANTS = {
  positive: 'a number over 0', share: 'a share between 0 and 1', count: 'a whole number from 1', whole: 'a whole number',
  limit: 'dollars or { times }', off: `a list of ${GATES.join(', ')}`,
};

/** The gates a `stops.json` written before it named `stopsKnown` knew: every gate but those added since. */
const KNOWN_BEFORE = ['unseen', 'new', 'price', 'yield', 'seen'];

/** `stops.json`'s keys that hold a good value: a bad one is the config's, as an unknown one is ignored. Its `stopsOff`
 *  speaks only for the gates it knew (`stopsKnown`): a gate added since is on or off as the config has it. */
export const storedStopsOf = (cfg) => {
  const raw = readStops(cfg);
  const stored = Object.fromEntries(Object.entries(raw).filter(([k, v]) => KEYS[k] && good(KEYS[k], v)));
  if (stored.stopsOff) {
    const known = Array.isArray(raw.stopsKnown) ? raw.stopsKnown : KNOWN_BEFORE;
    const configuredOff = (cfg.saturate[CONFIGURED] ?? cfg.saturate).stopsOff ?? [];
    stored.stopsOff = GATES.filter((g) => stored.stopsOff.includes(g) || (!known.includes(g) && configuredOff.includes(g)));
  }
  return stored;
};

/** Sets keys of `stops.json` from `patch`, keeping its others; refuses an unknown key, a bad value, or every counted
 *  gate off, which would leave only `max` to stop a delve. */
export const setStops = (cfg, patch) => {
  for (const [k, v] of Object.entries(patch)) {
    if (!KEYS[k]) throw new Error(`no stop setting ${JSON.stringify(k)}; there are ${Object.keys(KEYS).join(', ')}`);
    if (!good(KEYS[k], v)) throw new Error(`${k} is ${WANTS[KEYS[k]]}, not ${JSON.stringify(v)}`);
  }
  const next = { ...readStops(cfg), ...patch, ...(patch.stopsOff ? { stopsKnown: GATES } : {}) };
  const off = next.stopsOff ?? cfg.saturate.stopsOff ?? [];
  if (COUNTED.every((g) => off.includes(g))) throw new Error(`at least one of ${COUNTED.join(', ')} stays on`);
  mkdirSync(cfg.state, { recursive: true });
  const tmp = `${pathOf(cfg)}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tmp, pathOf(cfg));
};

/** Where `liveStops` keeps the config's own values, under the file's. */
const CONFIGURED = Symbol('configured stops');

/** How long a read of `stops.json` stands before the next use stats it again. */
const FRESH_MS = 1000;

/**
 * Makes `cfg.saturate`'s stop keys read `stops.json` at each use, cached a second at a time, the config's value where
 * it sets none; `stopSeen` reads 0 while `seen` is off. Returns `cfg`.
 */
export const liveStops = (cfg) => {
  // A copy of its own: a config that sets no `saturate` shares the defaults' object with every other tenant.
  cfg.saturate = { ...cfg.saturate };
  const base = Object.fromEntries(Object.keys(KEYS).map((k) => [k, cfg.saturate[k]]));
  Object.defineProperty(cfg.saturate, CONFIGURED, { value: base });
  let read = { at: -Infinity, mtime: null, stops: {} };
  const now = () => {
    if (Date.now() - read.at < FRESH_MS) return read.stops;
    let mtime = null;
    try { mtime = statSync(pathOf(cfg)).mtimeMs; } catch { /* none set */ }
    read = { at: Date.now(), mtime, stops: mtime === read.mtime ? read.stops : mtime === null ? {} : storedStopsOf(cfg) };
    return read.stops;
  };
  const valueOf = (k) => (k in now() ? now()[k] : base[k]);
  for (const k of Object.keys(KEYS)) {
    Object.defineProperty(cfg.saturate, k, {
      enumerable: true, configurable: true,
      get: k === 'stopSeen' ? () => ((valueOf('stopsOff') ?? []).includes('seen') ? 0 : valueOf(k)) : () => valueOf(k),
    });
  }
  return cfg;
};

/** `saturate` with `patch` over it, its stop keys still read live where `liveStops` made them so: a spread would
 *  freeze them at the values they held then. */
export const saturateWith = (saturate, patch) =>
  Object.defineProperties(Object.defineProperties({}, Object.getOwnPropertyDescriptors(saturate)), Object.getOwnPropertyDescriptors(patch));

/** The gates as `scour gates --json` and the dashboard read them: each threshold, and `off`, the gates switched off.
 *  A `stopSeen` of 0, the config's old way to switch it off, reads as `seen` off. */
export const stopGatesOf = (cfg) => {
  const stored = storedStopsOf(cfg);
  const configured = cfg.saturate[CONFIGURED] ?? cfg.saturate;
  const at = (k) => (k in stored ? stored[k] : configured[k]);
  const seen = at('stopSeen');
  const off = [...(at('stopsOff') ?? [])];
  if (!seen && !off.includes('seen')) off.push('seen');
  return {
    unseen: at('stopUnseenPerKloc'), new: at('stopNextNew'), price: at('stopUsdPerDefect'), yield: at('stopNextYield'), found: at('stopFoundShare'),
    need: at('stopGates'), min: at('minPasses'), perDelve: at('delveMin') ?? 0, max: at('max'), seen: seen || null, off,
  };
};
