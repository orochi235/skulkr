/** `skulkr scour gates`: prints the stop rule's gates (`stops.mjs`), or sets those its flags name first. */
import { COUNTED, GATES, setStops, stopGatesOf } from './stops.mjs';
import { limitSpecOf } from './scourPrice.mjs';

/** Each gate flag's `saturate` key; `--need`, `--min`, `--per-delve` and `--max` take a value only, the gates `on`, `off` or one. */
const FLAGS = {
  unseen: 'stopUnseenPerKloc', new: 'stopNextNew', price: 'stopUsdPerDefect', yield: 'stopNextYield', found: 'stopFoundShare', seen: 'stopSeen',
  need: 'stopGates', min: 'minPasses', 'per-delve': 'delveMin', max: 'max',
};

/** The flags `scour gates` takes, as `SATURATE_FLAGS` lists them. */
export const GATE_FLAGS = Object.keys(FLAGS).map((f) => `--${f}`);

const valueOf = (flag, text) => {
  const s = String(text).trim();
  if (flag === 'price') {
    const spec = limitSpecOf(s);
    return spec.times === undefined ? spec.usd : { times: spec.times };
  }
  if ((flag === 'new' || flag === 'found') && s.endsWith('%')) return Number(s.slice(0, -1)) / 100;
  return Number(s.replace(/^\$/, ''));
};

/** The patch `stops.json` takes for `given`, the gate flags named (`{ yield: 'on', new: '15%' }`), over `off`, the gates
 *  off now. */
export const stopsPatchFor = (given, off) => {
  const patch = {};
  const offNow = new Set(off);
  for (const [flag, text] of Object.entries(given)) {
    if (text === undefined) continue;
    if (text === 'on' || text === 'off') {
      if (!GATES.includes(flag)) throw new Error(`--${flag} takes a number, not ${text}`);
      if (text === 'on') offNow.delete(flag); else offNow.add(flag);
      patch.stopsOff = GATES.filter((g) => offNow.has(g));
    } else patch[FLAGS[flag]] = valueOf(flag, text);
  }
  return patch;
};

const word = (g, off) => (off.includes(g) ? 'off' : 'on');

/** The gates as lines for a person. */
export const gateLinesOf = (g) => [
  `unseen ${word('unseen', g.off)}: under ${g.unseen} per thousand lines (under 1 where an area's lines are not known)`,
  `new ${word('new', g.off)}: the next pass's chance of a new finding under ${Math.round(g.new * 100)}%`,
  `price ${word('price', g.off)}: the next defect over ${typeof g.price === 'object' ? `${g.price.times}× the going rate` : `$${g.price.toFixed(2)}`}`,
  `yield ${word('yield', g.off)}: the next pass expected to find under ${g.yield} new ${g.yield === 1 ? 'defect' : 'defects'}`,
  `found ${word('found', g.off)}: ${Math.round(g.found * 100)}% or more of the defects estimated found`,
  `stops once ${g.need} of the ${COUNTED.filter((c) => !g.off.includes(c)).length} on trip, from pass ${g.min}, and at ${g.max} passes`,
  `every delve runs at least ${g.perDelve} ${g.perDelve === 1 ? 'pass' : 'passes'} before a gate stops it, unless the pass limit, a dollar cap, or a spot fix pause does`,
  `seen ${word('seen', g.off)}: a delve paused for a spot fix once one defect is found ${g.seen ?? '–'} times`,
];

/** `skulkr scour gates [--unseen N|on|off] [--new N|on|off] [--price $|Nx|on|off] [--yield N|on|off] [--found N|on|off]
 *  [--seen N|on|off] [--need N] [--min N] [--per-delve N] [--max N] [--json]`. */
export const gatesCommand = (cfg, words, args, say) => {
  if (words.length) throw new Error(`scour gates takes flags, not ${words.join(' ')}`);
  const patch = stopsPatchFor(args.gates ?? {}, stopGatesOf(cfg).off);
  if (Object.keys(patch).length) setStops(cfg, patch);
  const gates = stopGatesOf(cfg);
  if (args.json) say(JSON.stringify(gates));
  else for (const line of gateLinesOf(gates)) say(line);
  return gates;
};
