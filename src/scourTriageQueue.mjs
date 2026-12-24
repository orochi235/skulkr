/**
 * The triage queue (docs/scour.md "Triage"): every area with something to triage (`scourTriageWork.mjs`), those on the
 * fix queue first in its order, then the rest by priority, then id. Like the split queue it has no `add` or `drop`:
 * `skulkr scour triage run <areas…>` sets those above its cut and starts the drain, `scour triage drain`, which starts
 * `skulkr scour triage <area>` detached for each, as many at once as its lanes say (`lanes.mjs`'s `triage`). Every area
 * with a defect awaiting a ruling is above the cut without being put there (`saturate.triageAuto`, on by default), and
 * a fix run or a delve that ends starts the drain for it (`startTriageWhenDue`): every question goes through triage
 * (Mike, 2026-12-22).
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { agentFor } from './agent/index.mjs';
import { indexLockOf, lockText } from './batch.mjs';
import { holderOf } from './delveLive.mjs';
import { aboveCutOf } from './scourAbove.mjs';
import { quotaHoldOf } from './quotaGate.mjs';
import { quotaNodeOf } from './quotaStore.mjs';
import { lanesOf, liveScoursIn, setLanes } from './lanes.mjs';
import { leaseAt } from './lease.mjs';
import { ledgerDirOf, ledgerOf } from './ledger.mjs';
import { cutOf, drainCut, liveDrainOf, spawnScour, startDrainOf, withRunFirst, withStamps, writeCut } from './scourCut.mjs';
import { fixQueueOf } from './scourFixQueue.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { triageArea } from './scourTriageStage.mjs';
import { askLines, askListIn, awaitsTriage, holdsFix, triageStateOf, triageWorksIn } from './scourTriageWork.mjs';
import { byLevel, tierFor } from './tiers.mjs';

/** Every area with a ledger of its own, by id. */
const ledgeredAreasOf = (cfg) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort().filter((a) => ledgerOf(cfg, a)?.area === a);
};

/** What every area the queue can list holds for triage (`triageWorksIn`'s), each one not off: `triageQueueIn` takes
 *  it as `works`, so a caller that wants the ids too reads them once. */
export const triageQueueWorksIn = (cfg, root, opts = {}) => {
  const tier = tierFor(cfg);
  return triageWorksIn(cfg, root, ledgeredAreasOf(cfg).filter((a) => tier(a) !== 'off'), opts);
};

/** Whether the drain takes every area with a defect awaiting a ruling without being asked (`saturate.triageAuto`). */
export const triageAutoOf = (cfg) => cfg.saturate?.triageAuto !== false;

/** The areas of `ids` the fix drain passes over until triage has read them (`holdsFix`), so one cause reaches its fixer
 *  as one fix; none with `triageAuto` off, where nothing would read them unasked. */
export const heldForTriageIn = (cfg, root, ids) => {
  if (!triageAutoOf(cfg) || ids.length === 0) return new Set();
  const state = triageStateOf(cfg);
  return new Set([...triageWorksIn(cfg, root, ids)].filter(([, w]) => holdsFix(w, state)).map(([area]) => area));
};

/** The areas of `works` (`triageQueueWorksIn`'s) the drain takes without being asked, in the queue's order: each with
 *  a defect awaiting a ruling that fewer than `TRIAGE_TRIES` failed jobs were handed, and each above the fix queue's cut
 *  that triage holds from its fixer (`holdsFix`); none with `triageAuto` off. */
const dueAreasOf = (cfg, works) => {
  if (!triageAutoOf(cfg)) return [];
  const state = triageStateOf(cfg);
  const toFix = new Set(aboveCutOf(cfg, 'fix'));
  const due = new Set([...works.values()].filter((w) => awaitsTriage(w, state) || (toFix.has(w.ledger.area) && holdsFix(w, state))).map((w) => w.ledger.area));
  return queueOrderOf(cfg, [...due]);
};

/** `areas` in the queue's order: the fix queue's first, in its order, then by priority, then id. */
const queueOrderOf = (cfg, areas) => {
  const tier = tierFor(cfg);
  const fixAt = new Map(fixQueueOf(cfg).map((id, i) => [id, i]));
  return [...areas].sort((a, b) => {
    const [fa, fb] = [fixAt.get(a), fixAt.get(b)];
    if (fa !== undefined || fb !== undefined) return (fa ?? Infinity) - (fb ?? Infinity);
    return byLevel(tier(a), tier(b)) || (a < b ? -1 : 1);
  });
};

/**
 * The queue as `scour triage ls` and the Scour page show it: each area not off with something to triage, its
 * `awaiting` and `unread` counts and what `held` it now (null when nothing does), with `since` when a triage job does,
 * those above the cut first, marked `run`: the cut's, then those due by themselves (`triageAuto`).
 */
export const triageQueueIn = (cfg, root, { works = undefined, ...opts } = {}) => {
  works ??= triageQueueWorksIn(cfg, root, opts);
  const rows = [...works.values()].map(({ ledger, awaiting, unread }) => {
    const held = holderOf(cfg, ledger.area);
    // A triage job's start, for the page's live row.
    const since = held === 'triage' ? leaseAt(join(ledgerDirOf(cfg, ledger.area), 'lock'))?.at ?? null : null;
    return { area: ledger.area, awaiting: awaiting.length, unread: unread.length, held, ...(since ? { since } : {}) };
  });
  const at = new Map(queueOrderOf(cfg, rows.map((r) => r.area)).map((id, i) => [id, i]));
  rows.sort((a, b) => at.get(a.area) - at.get(b.area));
  const cut = cutOf(cfg, 'triage');
  return withRunFirst(rows, [...cut, ...dueAreasOf(cfg, works).filter((id) => !cut.includes(id))]);
};

/** The queue as terminal lines, the numbers right-aligned, the cut drawn under the rows above it. */
export const triageQueueLines = (rows) => {
  if (rows.length === 0) return ['no area has anything to triage'];
  const width = Math.max(4, ...rows.map((r) => r.area.length));
  return [
    `${'area'.padEnd(width)}  ${'awaiting'.padStart(8)}  ${'unread'.padStart(6)}  held by`,
    ...rows.flatMap((r, i) => [
      ...(!r.run && (i === 0 || rows[i - 1].run) ? [`${'── cut: the drain triages the areas above '.padEnd(width + 28, '─')}`] : []),
      `${r.area.padEnd(width)}  ${String(r.awaiting).padStart(8)}  ${String(r.unread).padStart(6)}  ${r.held ?? ''}`.trimEnd(),
    ]),
  ];
};

/** The areas above the triage cut that still have something to triage, in its order, then those due by themselves
 *  (`triageAuto`: a defect awaiting a ruling) in the queue's; the cut written without the rest. */
export const triageAboveOf = (cfg, root) => {
  const cut = cutOf(cfg, 'triage');
  const works = triageAutoOf(cfg) ? triageQueueWorksIn(cfg, root) : null;
  const cutWorks = cut.length ? triageWorksIn(cfg, root, cut) : new Map();
  const above = cut.filter((id) => cutWorks.has(id));
  if (above.length < cut.length) writeCut(cfg, 'triage', above);
  return [...above, ...(works ? dueAreasOf(cfg, works).filter((id) => !above.includes(id)) : [])];
};

/**
 * Starts the triage drain (`startDrainOf`) where none is live and an area is above the cut, its own or due by itself:
 * what a fix run or a delve does as it ends, so a question it leaves goes to triage with no one asking. Off with
 * `saturate.triageAuto: false`, and for a config with no file to start it with. Never throws: a failure to start is
 * said, and the run that called it stands. Answers the drain's pid where it started one, else null.
 */
export const startTriageWhenDue = (cfg, root, say, { start = startDrainOf } = {}) => {
  try {
    if (!triageAutoOf(cfg) || !cfg.file || liveTriageDrainOf(cfg)) return null;
    const above = triageAboveOf(cfg, root);
    if (above.length === 0) return null;
    const drain = start(cfg, root, 'triage', ['triage', 'drain']);
    if (!drain.started) return null;
    say(`triage drain started (pid ${drain.pid}) for ${above.join(', ')}: ${above.length === 1 ? 'it holds' : 'they hold'} defects to rule on or read`);
    return drain.pid;
  } catch (e) {
    say(`triage drain: not started: ${e?.message ?? e}`);
    return null;
  }
};

/** The live triage drain's pid, or null. */
export const liveTriageDrainOf = (cfg) => liveDrainOf(cfg, 'triage');

/** How old a lock on git's index is before it holds the triage drain: a git at work lets go well within it. */
const LOCK_HOLDS_MS = 30_000;

/** Why the triage drain starts no job now: its account is near a limit, or `root`'s index has stayed locked, so no job
 *  could commit its rulings. Null where neither holds. */
export const triageHoldOf = (cfg, root) => {
  const lock = indexLockOf(root);
  if (lock && lock.ageMs >= LOCK_HOLDS_MS) return `${lockText(lock)}, so no ruling could be committed; if no git is running there, delete the lock`;
  return quotaHoldOf(cfg, agentFor(cfg, 'triage'), { node: quotaNodeOf(cfg) });
};

/**
 * `skulkr scour triage drain`: whenever fewer triage jobs than `lanes()` are live, takes the first area above the cut no
 * scour holds, off the cut, and starts `skulkr scour triage <area>` detached, its log `<state>/scour/triage-<area>.log`;
 * ends once the cut is empty and its jobs are done. A job that dies before its lease goes back to the cut's head; a
 * second such death in a row stops the drain. It starts none while `triageHoldOf` gives a reason.
 */
export const drainTriageCut = async (cfg, { root, say, lanes = () => lanesOf(cfg).triage, pollMs = 30_000 }) => {
  if (!cfg.file) throw new Error('the triage drain starts its jobs with --config, and this config has no file');
  const logOf = (area) => join(scourStateDirOf(cfg), `triage-${area}.log`);
  return drainCut(cfg, 'triage', {
    label: 'triage cut', logOf, lanes, refill: () => true, say, pollMs,
    live: () => liveScoursIn(cfg, 'triage'),
    heldBy: () => {
      const why = triageHoldOf(cfg, root);
      return () => why;
    },
    above: () => triageAboveOf(cfg, root),
    pick: (ids, busy) => ids.find((id) => !busy.includes(id) && holderOf(cfg, id) === null),
    putBack: (area) => writeCut(cfg, 'triage', [area, ...cutOf(cfg, 'triage')]),
    start: async (area) => {
      writeCut(cfg, 'triage', cutOf(cfg, 'triage').filter((id) => id !== area));
      const child = spawnScour(cfg, root, ['triage', area], logOf(area));
      say(`triage cut: started ${area} (pid ${child.pid}); log ${logOf(area)}`);
      return child;
    },
  });
};

/**
 * `skulkr scour triage run [areas…] | ls | drain [--lanes N] | <area>`: sets the areas above the cut (none clears it)
 * and starts the drain, lists the queue, runs the drain, or triages one area now.
 */
export const scourTriageCommand = async (cfg, root, words, args, say) => {
  const [verb, ...ids] = words;
  if (verb === 'drain') {
    if (ids.length) throw new Error('scour triage drain takes no areas');
    if (args.lanes !== undefined) setLanes(cfg, { triage: Number(args.lanes) });
    return drainTriageCut(cfg, { root, say: withStamps(say) });
  }
  if (verb === 'run') {
    const works = triageWorksIn(cfg, root, ids);
    const none = ids.filter((id) => !works.has(id));
    if (none.length) throw new Error(`scour triage run: ${none.join(', ')} ${none.length > 1 ? 'have' : 'has'} nothing to triage`);
    writeCut(cfg, 'triage', ids);
    if (ids.length) {
      const drain = startDrainOf(cfg, root, 'triage', ['triage', 'drain']);
      say(drain.started ? `triage drain started (pid ${drain.pid})` : `triage drain live (pid ${drain.pid})`);
    }
  }
  if (verb === 'run' || verb === 'ls') {
    if (verb === 'ls' && ids.length) throw new Error('scour triage ls takes no areas');
    const rows = triageQueueIn(cfg, root);
    for (const line of [...triageQueueLines(rows), ...askLines(askListIn(cfg, root))]) say(line);
    return rows;
  }
  if (!verb || ids.length) throw new Error('usage: skulkr scour triage <area> | triage run [areas…] | triage ls | triage drain [--lanes N]');
  return triageArea(cfg, root, verb, say);
};
