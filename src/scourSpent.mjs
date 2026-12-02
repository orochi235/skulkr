/**
 * The fix queue keeps an area until a run takes it or it is dropped; this takes off one with nothing left to fix, its
 * defects closed by rulings, hand fixes or another round's fixer since it was queued. An area held for a spot fix by
 * hand stays: its hold lets go when that defect settles (`settleRuledSpots`).
 */
import { ledgerOf } from './ledger.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { dropFromFixQueue, fixHoldsOf, fixQueueOf, fixWorkOf } from './scourFixQueue.mjs';
import { fixRunsIn, registryFixedIn } from './scourFixStatus.mjs';
import { rulingsUnder } from './scourRulings.mjs';

/** Drops from the fix queue each unheld area whose fix plan is empty, saying so; answers their ids. */
export const dropSpentFromFixQueue = (cfg, root, say) => {
  if (!root) return [];
  const holds = fixHoldsOf(cfg);
  const queued = fixQueueOf(cfg).filter((id) => !(id in holds));
  if (queued.length === 0) return [];
  const runs = fixRunsIn(cfg);
  const rulings = rulingsUnder(cfg, root);
  let registered = null;
  const spent = queued.filter((id) => {
    const ledger = ledgerOf(cfg, id);
    if (!ledger) return false;
    const elsewhere = registryFixedIn(registryLinesOf(ledger, registered ??= registeredIn(cfg, root)));
    return fixWorkOf(cfg, id, runs, elsewhere, rulings)?.open === 0;
  });
  if (spent.length === 0) return [];
  dropFromFixQueue(cfg, spent);
  say(`fix queue: dropped ${spent.join(', ')}, nothing left to fix`);
  return spent;
};
