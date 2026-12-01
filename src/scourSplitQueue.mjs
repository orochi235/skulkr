/**
 * The split queue (docs/scour.md "Queues"): delved parents whose parts have no ledger yet, each waiting to be split. Its
 * cut works as the fix and delve queues' do (`scourCut.mjs`): `skulkr scour split cut <parents…>` sets the parents above
 * it and starts the drain, `scour split --queue`, which splits each as soon as no process holds it.
 */
import { liveScourOf } from './delveLive.mjs';
import { ledgerOf } from './ledger.mjs';
import { cutOf, drainCut, liveDrainOf, startDrainOf, withRunFirst, withStamps, writeCut } from './scourCut.mjs';
import { openTestFor } from './scourFixQueue.mjs';
import { fixRunsIn, registryFixedIn } from './scourFixStatus.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { rulingsUnder } from './scourRulings.mjs';
import { pendingSplitsAt, splitPendingIn } from './scourSplit.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { join } from 'node:path';

/** What holds `parent`'s ledger now (`fix`, `delve`, …), or null. */
const holderOf = (cfg, parent) => liveScourOf(cfg, parent, 0)?.does ?? null;

/**
 * The split queue as the Scour page and `scour split ls` show it: each pending parent (`area`), its `parts`, the `open`
 * defects its parts would carry, what `held` it now (null when nothing does), those above the cut first, marked `run`.
 */
export const splitQueueIn = (cfg, root) => {
  const pending = pendingSplitsAt(cfg, root, cfg.git.main);
  if (pending.length === 0) return [];
  const runs = fixRunsIn(cfg);
  const registered = registeredIn(cfg, root);
  const rulings = rulingsUnder(cfg, root);
  const rows = pending.map(({ parent, parts }) => {
    const ledger = ledgerOf(cfg, parent);
    const open = openTestFor(ledger, runs, registryFixedIn(registryLinesOf(ledger, registered)), rulings);
    return { area: parent, parts, open: ledger.defects.filter(open).length, held: holderOf(cfg, parent) };
  });
  return withRunFirst(rows, cutOf(cfg, 'split'));
};

/** The queue as terminal lines, the numbers right-aligned, the cut drawn under the rows above it. */
export const splitQueueLines = (rows) => {
  if (rows.length === 0) return ['no delved parent waits to split'];
  const width = Math.max(4, ...rows.map((r) => r.area.length));
  return [
    `${'parent'.padEnd(width)}  ${'parts'.padStart(5)}  ${'open'.padStart(4)}  held by`,
    ...rows.flatMap((r, i) => [
      ...(!r.run && (i === 0 || rows[i - 1].run) ? [`${'── cut: the drain splits the parents above '.padEnd(width + 21, '─')}`] : []),
      `${r.area.padEnd(width)}  ${String(r.parts.length).padStart(5)}  ${String(r.open).padStart(4)}  ${r.held ?? ''}`.trimEnd(),
    ]),
  ];
};

/**
 * `skulkr scour split --queue`, the split drain: takes the first parent above the cut that no process holds, off the cut,
 * and splits it in this process; waits while every one is held; ends once the cut holds no pending parent.
 */
export const drainSplitCut = async (cfg, { root, say, pollMs = 30_000 }) => {
  const pending = () => new Set(pendingSplitsAt(cfg, root, cfg.git.main).map((p) => p.parent));
  return drainCut(cfg, 'split', {
    label: 'split cut', logOf: () => join(scourStateDirOf(cfg), 'split-drain.log'), lanes: () => 1, refill: () => true, say, pollMs,
    live: () => [],
    above: () => {
      const cut = cutOf(cfg, 'split');
      if (cut.length === 0) return [];
      const waiting = pending();
      if (cut.some((id) => !waiting.has(id))) writeCut(cfg, 'split', cut.filter((id) => waiting.has(id)));
      return cut.filter((id) => waiting.has(id));
    },
    pick: (above) => above.find((parent) => holderOf(cfg, parent) === null),
    putBack: (parent) => writeCut(cfg, 'split', [parent, ...cutOf(cfg, 'split')]),
    start: async (parent) => {
      writeCut(cfg, 'split', cutOf(cfg, 'split').filter((id) => id !== parent));
      try {
        const { split, skipped } = await splitPendingIn(cfg, root, [parent]);
        for (const s of split) say(`split cut: split ${s.parent} into ${s.parts.join(', ')}`);
        for (const s of skipped) say(`split cut: skipped ${s.parent}: ${s.why}`);
      } catch (e) {
        say(`split cut: ${parent} failed: ${e.message}`);
      }
      return { exitCode: 0 };
    },
  });
};

/**
 * `skulkr scour split [parents…] | split ls | split cut <parents…> | split cut --clear | split --queue`: splits now, lists
 * the queue, sets the parents above its cut (starting the drain when any are), or runs the drain.
 */
export const scourSplitCommand = async (cfg, root, rest, args, say) => {
  if (args.queue) return drainSplitCut(cfg, { root, say: withStamps(say) });
  const [verb, ...ids] = rest;
  if (verb === 'cut') {
    if (args.clear && ids.length) throw new Error('scour split cut takes parents or --clear, not both');
    if (!args.clear && !ids.length) throw new Error('scour split cut takes parents, or --clear');
    const waiting = new Set(pendingSplitsAt(cfg, root, cfg.git.main).map((p) => p.parent));
    const unknown = ids.filter((id) => !waiting.has(id));
    if (unknown.length) throw new Error(`scour split cut: ${unknown.join(', ')} ${unknown.length > 1 ? 'do' : 'does'} not wait to split`);
    writeCut(cfg, 'split', ids);
    if (ids.length) {
      const drain = startDrainOf(cfg, root, 'split', ['split', '--queue']);
      say(drain.started ? `split drain started (pid ${drain.pid})` : `split drain live (pid ${drain.pid})`);
    }
  }
  if (verb === 'cut' || verb === 'ls') {
    const rows = splitQueueIn(cfg, root);
    for (const line of splitQueueLines(rows)) say(line);
    return rows;
  }
  const done = await splitPendingIn(cfg, root, rest);
  for (const { parent, parts } of done.split) say(`split ${parent} into ${parts.join(', ')}`);
  for (const { parent, why } of done.skipped) say(`skipped ${parent}: ${why}`);
  if (!done.split.length && !done.skipped.length) say('no delved parent waits to split');
  return done;
};

/** The live split drain's pid, or null. */
export const liveSplitDrainOf = (cfg) => liveDrainOf(cfg, 'split');
