/** `skulkr scour lanes`: prints each drain's lanes (`lanes.mjs`), or sets those its flags name first. */
import { lanesOf, setLanes } from './lanes.mjs';
import { requireSources } from './saturateJobs.mjs';

const FLAGS = { delves: 'delves', 'fix-runs': 'fixRuns', triage: 'triage', 'delve-refill': 'delveRefill', 'fix-refill': 'fixRefill', 'delve-sources': 'delveSources' };

/** `--delve-sources claude,codex`'s list. */
export const sourcesListOf = (text) => String(text).split(',').map((s) => s.trim()).filter(Boolean);

const valueOf = (key, text) => {
  if (key === 'delveSources') return sourcesListOf(text);
  if (key.endsWith('Refill')) {
    if (text === 'on' || text === 'off') return text === 'on';
    throw new Error(`--${Object.keys(FLAGS).find((f) => FLAGS[f] === key)} is on or off, not ${text}`);
  }
  return /^\d+$/.test(String(text)) ? Number(text) : NaN;
};

/** `skulkr scour lanes [--delves N] [--fix-runs N] [--triage N] [--delve-refill on|off] [--fix-refill on|off] [--delve-sources a,b] [--json]`. */
export const lanesCommand = (cfg, words, args, say) => {
  if (words.length) throw new Error(`scour lanes takes flags, not ${words.join(' ')}`);
  const patch = Object.fromEntries(Object.entries(FLAGS).filter(([flag]) => args[flag] !== undefined).map(([flag, key]) => [key, valueOf(key, args[flag])]));
  if (patch.delveSources) requireSources(cfg, patch.delveSources);
  if (Object.keys(patch).length) setLanes(cfg, patch);
  const lanes = lanesOf(cfg);
  if (args.json) say(JSON.stringify(lanes));
  else {
    say(`delves at once: ${lanes.delves}, ${lanes.delveRefill ? 'the next started as one ends' : 'none started as one ends'}, reviewing with ${lanes.delveSources.join(', ')}`);
    say(`fix runs at once: ${lanes.fixRuns}, ${lanes.fixRefill ? 'the next started as one ends' : 'none started as one ends'}`);
    say(`triage jobs at once: ${lanes.triage}`);
  }
  return lanes;
};
