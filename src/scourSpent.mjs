/**
 * The fix queue's upkeep by what rulings and other rounds have closed or opened since an area was queued. It takes off
 * an area with nothing left to fix, its defects closed by rulings, hand fixes or another round's fixer. An area held
 * for a spot fix by hand stays: its hold lets go when that defect settles (`settleRuledSpots`). And it queues an area
 * holding a defect ruled `fix` that is still open, whatever its delve's state: only a stopped or paused delve queues
 * its area, so a ruling on an area never delved to a stop would wait for nothing.
 */
import { isSetAside, ledgerOf } from './ledger.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { dropFromFixQueue, fixHoldsOf, fixQueueOf, liveFixesIn, openToFixOf, withQueued, writeFixQueue } from './scourFixQueue.mjs';
import { fixRunsIn, openTestFor, registryFixedIn } from './scourFixStatus.mjs';
import { rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { tierFor } from './tiers.mjs';

/** Drops from the fix queue each unheld area whose fix plan is empty, saying so; answers their ids. */
export const dropSpentFromFixQueue = (cfg, root, say) => {
  if (!root) return [];
  const holds = fixHoldsOf(cfg);
  const queued = fixQueueOf(cfg).filter((id) => !(id in holds));
  if (queued.length === 0) return [];
  const runs = fixRunsIn(cfg);
  const rulings = rulingsUnder(cfg, root);
  let registered = null;
  const spent = queued.filter((id) => openToFixOf(cfg, id, root, { runs, rulings, registered: registered ??= registeredIn(cfg, root) }) === 0);
  if (spent.length === 0) return [];
  dropFromFixQueue(cfg, spent);
  say(`fix queue: dropped ${spent.join(', ')}, nothing left to fix`);
  return spent;
};

/** Queues at the fix queue's end each area, not queued, not held by a live fix run or guided run, and not tiered off, holding a defect whose standing ruling
 *  (`rulingsOn`'s) sends it to fix and that is still open, saying so; answers their ids. */
export const queueRuledToFix = (cfg, root, say) => {
  if (!root) return [];
  const rulings = rulingsUnder(cfg, root);
  const queued = new Set(fixQueueOf(cfg));
  const live = new Set(liveFixesIn(cfg));
  const tier = tierFor(cfg);
  const candidates = [...new Set(rulings.filter((r) => r.ruling === 'fix').map((r) => r.area))]
    .filter((a) => !queued.has(a) && !live.has(a) && tier(a) !== 'off' && !isSetAside(cfg, a));
  if (candidates.length === 0) return [];
  const runs = fixRunsIn(cfg);
  let registered = null;
  const due = candidates.filter((area) => {
    const ledger = ledgerOf(cfg, area);
    if (!ledger) return false;
    const fixed = registryFixedIn(registryLinesOf(ledger, registered ??= registeredIn(cfg, root)));
    const open = openTestFor(ledger, runs, fixed, rulings);
    const ruled = new Set(Object.values(rulingsOn(ledger, rulings)).filter((r) => r.ruling === 'fix').map((r) => r.id));
    return ledger.defects.some((d) => ruled.has(d.id) && open(d));
  });
  if (due.length === 0) return [];
  writeFixQueue(cfg, withQueued(fixQueueOf(cfg), due));
  say(`fix queue: queued ${due.join(', ')}, ${due.length === 1 ? 'its' : 'each one\'s'} defect ruled fix still open`);
  return due;
};
