/**
 * Pausing scour (docs/scour.md "Pausing"): `skulkr scour pause [delve|fix]` holds every delve before its next pass and
 * every fix run before its next batch, and keeps each drain from starting another, until `scour pause --clear`. A held
 * run keeps its lease and goes on where it stopped; the pause lives in `<state>/scour/pause.json`.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from './json.mjs';
import { createWaker } from './scourCut.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

export const PAUSE_KINDS = ['delve', 'fix'];

const pauseFileOf = (cfg) => join(scourStateDirOf(cfg), 'pause.json');

/** `{ delve?: <iso>, fix?: <iso> }`, when each kind was paused. */
export const pausesOf = (cfg) => {
  const p = readJson(pauseFileOf(cfg));
  return p && typeof p === 'object' ? Object.fromEntries(PAUSE_KINDS.filter((k) => typeof p[k] === 'string').map((k) => [k, p[k]])) : {};
};

/** Whether runs of `kind` (`delve`, `fix`) are paused. */
export const isPaused = (cfg, kind) => Boolean(pausesOf(cfg)[kind]);

const RESUME = '`skulkr scour pause --clear`';

/** Why a session's `scour next` hands out nothing, or null while delves are not paused. */
export const pauseWhyFor = (cfg, kind) => (isPaused(cfg, kind) ? `paused by \`skulkr scour pause\` until ${RESUME}` : null);

/**
 * Waits while `kind` is paused, or until `until()` holds (a halt); answers whether it waited. Wakes on `pause.json`,
 * and on `watches` too, at once rather than at its next poll.
 */
export const waitWhilePaused = async (cfg, kind, { say, label, until = () => false, watches = [], pollMs = 30_000 }) => {
  if (!isPaused(cfg, kind) || until()) return false;
  say(`${label}: paused; waiting for ${RESUME}`);
  const waker = createWaker([{ dir: scourStateDirOf(cfg), names: ['pause.json'] }, ...watches]);
  try {
    while (isPaused(cfg, kind) && !until()) await waker.sleepFor(pollMs);
  } finally { waker.close(); }
  say(`${label}: ${until() ? 'paused, then halted' : 'resumed'}`);
  return true;
};

const USAGE = 'usage: skulkr scour pause [delve|fix]… [--clear]';

/** `skulkr scour pause [delve|fix]… [--clear]`: pauses the kinds named, or takes the pause back (both kinds when
 *  `--clear` names none). Named nothing, it pauses nothing and says what is paused: a bare `scour pause` paused both
 *  queues by mistake (2026-12-15). `liveOf(kind)` names the areas a live run of that kind holds. */
export const pauseCommand = (cfg, words, args, say, liveOf) => {
  const bad = words.filter((w) => !PAUSE_KINDS.includes(w));
  if (bad.length) throw new Error(`${USAGE}; not ${bad.join(' ')}`);
  const was = pausesOf(cfg);
  if (!words.length && !args.clear) {
    for (const kind of PAUSE_KINDS) say(`${kind}: ${was[kind] ? `paused since ${was[kind]}` : 'not paused'}`);
    say(`pause one with \`skulkr scour pause ${PAUSE_KINDS.join('|')}\`, both with \`skulkr scour pause ${PAUSE_KINDS.join(' ')}\``);
    return was;
  }
  const kinds = words.length ? [...new Set(words)] : PAUSE_KINDS;
  const now = new Date().toISOString();
  const next = args.clear ? Object.fromEntries(Object.entries(was).filter(([k]) => !kinds.includes(k))) : { ...Object.fromEntries(kinds.map((k) => [k, now])), ...was };
  if (Object.keys(next).length) writeJson(pauseFileOf(cfg), next);
  else rmSync(pauseFileOf(cfg), { force: true });
  for (const kind of kinds) {
    const live = liveOf(kind);
    const unit = kind === 'fix' ? 'batch' : 'pass';
    if (args.clear) say(`${kind}: ${was[kind] ? 'goes on' : 'was not paused'}`);
    else say(`${kind}: paused${was[kind] ? ` since ${was[kind]}` : ''}; ${live.length ? `${live.join(', ')} ${live.length === 1 ? 'holds' : 'hold'} after ${live.length === 1 ? 'its' : 'their'} current ${unit}` : `no ${kind} is live`}, and the drain starts none`);
  }
  return next;
};
