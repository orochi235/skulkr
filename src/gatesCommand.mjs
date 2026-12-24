/**
 * `skulkr gates`: lists the gates table (`stops.mjs`, README "Stop gates"), or sets the rows its flags name and clears
 * those `--unset` does. It is the machine's, which every project follows, unless `--tenant <name>` names a repository,
 * whose own rows lie over it. `skulkr scour gates` is the same over the repository it runs in.
 */
import { COUNTED, GATES, GATE_ROWS, gatesFor, gatesPath, machineGates, setGates, storedGatesOf, tenantGatesPath } from './stops.mjs';
import { limitSpecOf } from './scourPrice.mjs';

/** Each row's flag: its name, but for `perDelve`. */
const flagOf = (row) => (row === 'perDelve' ? 'per-delve' : row);

/** The flags that take a value, as `SATURATE_FLAGS` lists them. */
export const GATE_FLAGS = [...GATE_ROWS.map((row) => `--${flagOf(row)}`), '--unset'];

const SETS = '[--unseen N|on|off] [--new N|on|off] [--price $|Nx|on|off] [--yield N|on|off] [--found N|on|off] [--seen N|on|off] [--need N] [--min N] [--per-delve N] [--max N] [--unset <row,…>] [--json]';
export const GATES_USAGE = `usage: skulkr gates ${SETS}`;

const valueOf = (row, text) => {
  const s = String(text).trim();
  if (row === 'price') {
    const spec = limitSpecOf(s);
    return spec.times === undefined ? spec.usd : { times: spec.times };
  }
  if ((row === 'new' || row === 'found') && s.endsWith('%')) return Number(s.slice(0, -1)) / 100;
  return Number(s.replace(/^\$/, ''));
};

/** The patch `setGates` takes for `given`, the flags named (`{ yield: 'on', new: '15%' }`): a gate's `on` or `off`
 *  switches it and a number moves its threshold, each leaving the other as it is. */
export const gatesPatchFor = (given) => Object.fromEntries(GATE_ROWS.flatMap((row) => {
  const text = given[flagOf(row)];
  if (text === undefined) return [];
  const switched = text === 'on' || text === 'off';
  if (!GATES.includes(row)) {
    if (switched) throw new Error(`--${flagOf(row)} takes a number, not ${text}`);
    return [[row, valueOf(row, text)]];
  }
  return [[row, switched ? { on: text === 'on' } : { at: valueOf(row, text) }]];
}));

/** The rows `--unset seen,per-delve` names. */
const unsetOf = (text) => (text === undefined ? [] : String(text).split(',').map((w) => (w === 'per-delve' ? 'perDelve' : w)));

/**
 * The table as `--json` prints it: each row with its value (`{ on, at }`, or a count's `at` alone) and whether the
 * scope's own file sets it. A repository's names it as `tenant` and gives each row the machine's as `machine`; the
 * machine's lists `tenants`, each with the rows it overrides.
 */
const listOf = (cfg, tenants) => {
  const path = cfg ? tenantGatesPath(cfg) : gatesPath();
  const [table, machine, stored] = [gatesFor(cfg), machineGates(), storedGatesOf(path)];
  const cells = (t, row) => (GATES.includes(row) ? t[row] : { at: t[row] });
  const rows = GATE_ROWS.map((row) => ({ row, stored: Object.hasOwn(stored, row), ...cells(table, row), ...(cfg ? { machine: cells(machine, row) } : {}) }));
  const overrides = () => tenants.map((t) => ({ name: t.name, rows: t.cfg ? Object.keys(storedGatesOf(tenantGatesPath(t.cfg))) : [] }));
  return { path, rows, ...(cfg ? { tenant: cfg.name } : { tenants: overrides() }) };
};

const times = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const priceIn = (at) => (typeof at === 'object' ? `${at.times}× the going rate` : `$${at.toFixed(2)}`);

/** What each row says at `at`, `on` the counted gates switched on. */
const SAYS = {
  unseen: (at) => `under ${at} per thousand lines (under 1 where an area's lines are not known)`,
  new: (at) => `the next pass's chance of a new finding under ${Math.round(at * 100)}%`,
  price: (at) => `the next defect over ${priceIn(at)}`,
  yield: (at) => `the next pass expected to find under ${times(at, 'new defect', 'new defects')}`,
  found: (at) => `${Math.round(at * 100)}% or more of the defects estimated found`,
  seen: (at) => `a delve paused for a spot fix once one defect is found ${times(at, 'time', 'times')}`,
  need: (at, on) => `stops once ${at} of the ${on} gates on trip`,
  min: (at) => `no gate counts before pass ${at}`,
  perDelve: (at) => `every delve runs at least ${times(at, 'pass', 'passes')} before a gate stops it, unless the pass limit, a dollar cap, or a spot fix pause does`,
  max: (at) => `a delve stops at ${times(at, 'pass', 'passes')}`,
};

const wordsOf = (row, cells) => (cells.on === undefined ? '' : cells.on ? 'on' : 'off') + (cells.on === undefined ? cells.at : ` at ${row === 'price' ? priceIn(cells.at) : cells.at}`);

/** The table as lines for a person: `*` on a built-in row, a repository's own beside the machine's. */
export const gateLinesOf = (list) => {
  const on = list.rows.filter((r) => COUNTED.includes(r.row) && r.on).length;
  const head = list.tenant ? `${list.tenant}'s own gates: ${list.path}, over the gates table: ${gatesPath()}` : `gates table: ${list.path} (built in where it sets none: *)`;
  return [head, ...list.rows.map((r) => {
    const differ = list.tenant ? [] : list.tenants.filter((t) => t.rows.includes(r.row)).map((t) => t.name);
    const notes = [
      list.tenant && r.stored ? `(${list.tenant}'s own; all repos: ${wordsOf(r.row, r.machine)})` : '',
      !list.tenant && !r.stored ? '*' : '',
      differ.length ? `(${differ.join(', ')} ${differ.length > 1 ? 'differ' : 'differs'})` : '',
    ].filter(Boolean);
    return [`${flagOf(r.row)}${r.on === undefined ? '' : r.on ? ' on' : ' off'}: ${SAYS[r.row](r.at, on)}`, ...notes].join('  ');
  })];
};

/** Sets and clears what `given` (each flag's value by its name) asks in `cfg`'s repository's rows, or the machine's for
 *  a null `cfg`, then prints the table. `tenants` are the registered ones, for the machine's. */
export const gatesCommand = (cfg, words, { gates: given = {}, json = false }, say, { tenants = [] } = {}) => {
  if (words.length) throw new Error(`gates takes flags, not ${words.join(' ')}\n${GATES_USAGE}`);
  const patch = gatesPatchFor(given);
  const unset = unsetOf(given.unset);
  const both = unset.find((row) => Object.hasOwn(patch, row));
  if (both) throw new Error(`--unset ${both} and --${flagOf(both)} cannot both be asked`);
  if (Object.keys(patch).length || unset.length) setGates(cfg, patch, { unset, tenants });
  const list = listOf(cfg, tenants);
  if (json) say(JSON.stringify(list));
  else for (const line of gateLinesOf(list)) say(line);
  return list;
};

/** `skulkr gates …` with `args` after the command: the flags, read as `scour gates` reads them. */
export const gatesArgsOf = (args) => {
  const given = {};
  const words = [];
  let json = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') json = true;
    else if (GATE_FLAGS.includes(args[i])) {
      if (args[i + 1] === undefined) throw new Error(`${args[i]} takes a value\n${GATES_USAGE}`);
      given[args[i].slice(2)] = args[++i];
    } else if (args[i].startsWith('--')) throw new Error(`unknown flag ${args[i]}\n${GATES_USAGE}`);
    else words.push(args[i]);
  }
  return { words, gates: given, json };
};
