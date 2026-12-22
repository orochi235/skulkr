/** `skulkr scour lanes`: prints each drain's lanes (`lanes.mjs`), or sets those its flags name first. */
import { delveSourceNamesOf } from './agentTable.mjs';
import { lanesOf, setLanes } from './lanes.mjs';

const FLAGS = { delves: 'delves', 'fix-runs': 'fixRuns', triage: 'triage', 'delve-refill': 'delveRefill', 'fix-refill': 'fixRefill' };

const valueOf = (key, text) => {
  if (key.endsWith('Refill')) {
    if (text === 'on' || text === 'off') return text === 'on';
    throw new Error(`--${Object.keys(FLAGS).find((f) => FLAGS[f] === key)} is on or off, not ${text}`);
  }
  return /^\d+$/.test(String(text)) ? Number(text) : NaN;
};

/** `skulkr scour lanes [--delves N] [--fix-runs N] [--triage N] [--delve-refill on|off] [--fix-refill on|off] [--json]`. */
export const lanesCommand = (cfg, words, args, say) => {
  if (words.length) throw new Error(`scour lanes takes flags, not ${words.join(' ')}`);
  if (args['delve-sources'] !== undefined) throw new Error("--delve-sources is gone: delve's sources are the agents table's, set by `skulkr agents sources <harness…>`");
  const patch = Object.fromEntries(Object.entries(FLAGS).filter(([flag]) => args[flag] !== undefined).map(([flag, key]) => [key, valueOf(key, args[flag])]));
  if (Object.keys(patch).length) setLanes(cfg, patch);
  const lanes = lanesOf(cfg);
  if (args.json) say(JSON.stringify(lanes));
  else {
    say(`delves at once: ${lanes.delves}, ${lanes.delveRefill ? 'the next started as one ends' : 'none started as one ends'}, reviewing with ${delveSourceNamesOf(cfg).join(', ')} (the agents table's)`);
    say(`fix runs at once: ${lanes.fixRuns}, ${lanes.fixRefill ? 'the next started as one ends' : 'none started as one ends'}`);
    say(`triage jobs at once: ${lanes.triage}`);
  }
  return lanes;
};
