/**
 * The gates table (README "Stop gates"): the stop rule's gates and pass counts, one table for every project on this
 * machine and a repository's own rows over it, as the agents table (`agentTable.mjs`) holds models. The machine's is
 * `~/.config/skulkr/gates.json` (`SKULKR_GATES` overrides the path), a repository's `gates.json` in its state directory:
 * `{ "<gate>": { "on": true, "at": 5 }, …, "<count>": 3, … }`, each holding only the rows it sets. A row a file leaves
 * out, or holds a bad one for, comes from what lies behind it: the machine's table, then the built-in rows.
 * `skulkr gates` and the dashboard's Stop gates prefs set both. `liveStops` makes a config's `saturate` read the table
 * at every use, so a drain or service already going takes a change at its next check.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** The gates that switch on and off: those the stop rule counts toward `need`, and `seen`, the spot fix pause, which
 *  stops on its own. */
export const GATES = ['unseen', 'new', 'price', 'yield', 'found', 'seen'];

/** The gates `need` counts. */
export const COUNTED = ['unseen', 'new', 'price', 'yield', 'found'];

/** Every row, in the order `skulkr gates` and the prefs tab list them: the gates, then the counts, plain numbers. */
export const GATE_ROWS = [...GATES, 'need', 'min', 'perDelve', 'max'];

/** Each row's `saturate` key, where the stop rule reads it, and the kind of value it takes. */
const ROWS = {
  unseen: ['stopUnseenPerKloc', 'positive'], new: ['stopNextNew', 'share'], price: ['stopUsdPerDefect', 'limit'],
  yield: ['stopNextYield', 'positive'], found: ['stopFoundShare', 'share'], seen: ['stopSeen', 'count'],
  need: ['stopGates', 'count'], min: ['minPasses', 'whole'], perDelve: ['delveMin', 'whole'], max: ['max', 'count'],
};

const gate = (on, at) => Object.freeze({ on, at });

/** Each row built in, for a machine whose table does not set it. */
export const DEFAULT_GATES = Object.freeze({
  unseen: gate(true, 1), new: gate(false, 0.2), price: gate(true, Object.freeze({ times: 4 })), yield: gate(false, 1), found: gate(false, 0.9), seen: gate(true, 5),
  need: 1, min: 3, perDelve: 3, max: 40,
});

/** The `saturate` keys the table holds, which a config file may not set. */
export const STOP_KEYS = [...Object.values(ROWS).map(([key]) => key), 'stopsOff'];

const isGate = (row) => GATES.includes(row);

/** `table`'s rows as the `saturate` keys the stop rule reads: `stopsOff` names the gates off, and `stopSeen` is 0 while
 *  `seen` is one of them. */
export const saturateKeysOf = (table) => ({
  ...Object.fromEntries(Object.entries(ROWS).map(([row, [key]]) => [key, isGate(row) ? table[row].at : table[row]])),
  stopSeen: table.seen.on ? table.seen.at : 0,
  stopsOff: GATES.filter((g) => !table[g].on),
});

const isLimit = (v) => (typeof v === 'number' && v > 0) || (!!v && typeof v === 'object' && v.times > 0 && Object.keys(v).length === 1);

const good = (kind, v) => {
  if (kind === 'positive') return typeof v === 'number' && v > 0;
  if (kind === 'share') return typeof v === 'number' && v > 0 && v < 1;
  if (kind === 'count') return Number.isInteger(v) && v >= 1;
  if (kind === 'whole') return Number.isInteger(v) && v >= 0;
  return isLimit(v);
};

const WANTS = {
  positive: 'a number over 0', share: 'a share between 0 and 1', count: 'a whole number from 1', whole: 'a whole number',
  limit: 'dollars over 0 or a multiple of the going rate',
};

/** `raw` as `row`'s, or null for a bad one. A gate's `on` or `at` left out is the built-in's. */
const rowOf = (row, raw) => {
  const [, kind] = ROWS[row];
  if (!isGate(row)) return good(kind, raw) ? raw : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { on = DEFAULT_GATES[row].on, at = DEFAULT_GATES[row].at } = raw;
  return typeof on === 'boolean' && good(kind, at) ? gate(on, at) : null;
};

/** The machine's table's path: `SKULKR_GATES`, else `~/.config/skulkr/gates.json`. */
export const gatesPath = (env = process.env) => env.SKULKR_GATES || join(homedir(), '.config', 'skulkr', 'gates.json');

/** The path of `cfg`'s own rows: `gates.json` in its state directory, `<SKULKR_TENANT_GATES>/<name>.json` where that is
 *  set (tests), or null for no config, or one with no state directory. */
export const tenantGatesPath = (cfg, env = process.env) => {
  if (!cfg?.state) return null;
  return env.SKULKR_TENANT_GATES && cfg.name ? join(env.SKULKR_TENANT_GATES, `${cfg.name}.json`) : join(cfg.state, 'gates.json');
};

const NO_ROWS = Object.freeze({});
/** Each file's good rows as last read, by path, with the stat they were read at. */
const cache = new Map();

/** The good rows the file at `path` sets now, read again whenever its stat changes. */
export const storedGatesOf = (path = gatesPath()) => {
  if (!path) return NO_ROWS;
  let stamp;
  try {
    const st = statSync(path);
    stamp = `${st.mtimeMs}:${st.size}:${st.ino}`;
  } catch {
    cache.delete(path);
    return NO_ROWS;
  }
  const hit = cache.get(path);
  if (hit?.stamp === stamp) return hit.rows;
  let raw = {};
  try { raw = JSON.parse(readFileSync(path, 'utf8')) ?? {}; } catch { /* reads as setting nothing */ }
  const rows = Object.freeze(Object.fromEntries(GATE_ROWS.flatMap((row) => {
    const value = Object.hasOwn(raw, row) ? rowOf(row, raw[row]) : null;
    return value === null ? [] : [[row, value]];
  })));
  cache.set(path, { stamp, rows });
  return rows;
};

/** The machine's table: every row, the built-in one where its file sets none. */
export const machineGates = () => ({ ...DEFAULT_GATES, ...storedGatesOf() });

/** The table `cfg`'s repository runs: its own rows over the machine's; the machine's for no config. */
export const gatesFor = (cfg) => ({ ...machineGates(), ...storedGatesOf(tenantGatesPath(cfg)) });

/** The file's contents to write a change over: `{}` where there is none. Throws on one that does not parse, whose other
 *  rows the change would lose. */
const readToWrite = (path) => {
  if (!existsSync(path)) return {};
  let raw = null;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { /* refused below */ }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${path} does not parse as a table of gates; fix or remove it first`);
  return raw;
};

/** Throws where `table` has every counted gate off, which would leave only `max` to stop a delve. */
const requireOneOn = (table, whose) => {
  if (COUNTED.every((g) => !table[g].on)) throw new Error(`at least one of ${COUNTED.join(', ')} stays on${whose ? ` in ${whose}` : ''}`);
};

/**
 * Sets the rows `patch` names and clears those in `unset`, in `cfg`'s repository's own file, or the machine's for a null
 * `cfg`. A gate's patch may name `on` or `at` alone; the row written is whole, the rest of it as in force there. Refuses
 * an unknown row, a bad value, or every counted gate off, there or, for the machine's, in any of `tenants` (`[{ name,
 * cfg }]`) as its own rows leave it.
 */
export const setGates = (cfg, patch, { unset = [], tenants = [] } = {}) => {
  const path = cfg ? tenantGatesPath(cfg) : gatesPath();
  for (const row of [...Object.keys(patch), ...unset]) if (!GATE_ROWS.includes(row)) throw new Error(`no stop gate setting ${JSON.stringify(row)}; there are ${GATE_ROWS.join(', ')}`);
  const inForce = gatesFor(cfg);
  const set = Object.fromEntries(Object.entries(patch).map(([row, v]) => {
    const value = rowOf(row, isGate(row) ? { ...inForce[row], ...v } : v);
    if (value === null) throw new Error(`${row} is ${WANTS[ROWS[row][1]]}, not ${JSON.stringify(isGate(row) ? v.at : v)}`);
    return [row, value];
  }));
  const next = { ...Object.fromEntries(Object.entries(readToWrite(path)).filter(([row]) => !unset.includes(row))), ...set };
  const own = Object.fromEntries(GATE_ROWS.flatMap((row) => {
    const value = Object.hasOwn(next, row) ? rowOf(row, next[row]) : null;
    return value === null ? [] : [[row, value]];
  }));
  if (cfg) requireOneOn({ ...machineGates(), ...own });
  else {
    const machine = { ...DEFAULT_GATES, ...own };
    requireOneOn(machine);
    for (const t of tenants) if (t.cfg) requireOneOn({ ...machine, ...storedGatesOf(tenantGatesPath(t.cfg)) }, t.name);
  }
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tmp, path);
};

/** How long a read of the table stands before the next use stats its files again. */
const FRESH_MS = 1000;

/** Makes `cfg.saturate`'s stop keys read the gates table at each use, cached a second at a time. Returns `cfg`. */
export const liveStops = (cfg) => {
  // A copy of its own: a config that sets no `saturate` shares the defaults' object with every other tenant.
  cfg.saturate = { ...cfg.saturate };
  // The path as loaded: a run that moves its `state` still goes by its repository's rows.
  const at = { name: cfg.name, state: cfg.state };
  let read = { at: -Infinity, keys: {} };
  const now = () => {
    if (Date.now() - read.at >= FRESH_MS) read = { at: Date.now(), keys: saturateKeysOf(gatesFor(at)) };
    return read.keys;
  };
  for (const k of STOP_KEYS) Object.defineProperty(cfg.saturate, k, { enumerable: true, configurable: true, get: () => now()[k] });
  return cfg;
};

/** `saturate` with `patch` over it, its stop keys still read live where `liveStops` made them so: a spread would
 *  freeze them at the values they held then. */
export const saturateWith = (saturate, patch) =>
  Object.defineProperties(Object.defineProperties({}, Object.getOwnPropertyDescriptors(saturate)), Object.getOwnPropertyDescriptors(patch));
