/**
 * Which areas a fresh `skulkr scour drive` opens (docs/scour.md "Guided groups"): with no area, the next hybrid group
 * the fix queue makes, else its top area; with one small area, that area widened to a hybrid group of its family.
 * The groups themselves are `scourHybrid.mjs`'s; this reads the fix queue and guided runs they are picked from.
 */
import { areasOfRun } from './fixRun.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { stackBranchFor } from './scourFixBase.mjs';
import { fixQueueIn } from './scourFixQueue.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { openGuidedRunsIn } from './scourGuideList.mjs';
import { lockOf } from './scourGuideRun.mjs';
import { hybridGroupFor, hybridPoolOf, nextHybridGroupOf, openOf } from './scourHybrid.mjs';
import { rulingsUnder } from './scourRulings.mjs';
import { ledgerListOf } from './saturationList.mjs';

/** The fix queue's rows no run holds, `{ area, open, batches }`, in the queue's order, and the areas an open guided
 *  run or a live fix run holds. */
const queueOf = (cfg, root, runs) => {
  const rows = fixQueueIn(cfg, ledgerListOf(cfg, root, runs), runs, rulingsUnder(cfg, root));
  const held = new Set([
    ...openGuidedRunsIn(runs).flatMap(({ run }) => areasOfRun(run).map((a) => a.area)),
    ...rows.filter((r) => r.running).map((r) => r.area),
  ]);
  return { rows: rows.filter((r) => !r.running).map(({ area, open, batches }) => ({ area, open, batches })), held };
};

/** Whether no live process holds `area`'s ledger. */
const freeOf = (cfg) => (area) => !heldAlive(leaseAt(lockOf(cfg, area)));

/** `pick(pool)`'s group with every area `groupable`: one that is not leaves the pool and `pick` runs again. */
const pickedIn = (pool, pick, groupable) => {
  for (let left = pool; ;) {
    const group = pick(left);
    const bad = group?.filter((r) => !groupable(r.area)) ?? [];
    if (!bad.length) return group;
    left = left.filter((r) => !bad.includes(r));
  }
};

/**
 * The areas a fresh drive opens, `{ ids, open, pooled }`, `pooled` true where it picked or widened rather than open
 * just the named area. With `area` null: the next hybrid group, else the fix queue's top area with a batch that no
 * run or live process holds, widened as a named one is; null when there is none. With an area: it and its family's
 * small, unheld siblings (`hybridGroupFor`), or just it when it is big, held, or has no sibling to pool.
 */
export const drivePickIn = (cfg, root, area = null, runs = fixRunsIn(cfg)) => {
  const { rows, held } = queueOf(cfg, root, runs);
  const free = freeOf(cfg);
  // One shared branch cannot stack on an area's unlanded fix branch.
  const groupable = (a) => free(a) && !stackBranchFor(cfg, root, a, runs);
  const pool = hybridPoolOf(rows, held);
  if (area === null) {
    const next = pickedIn(pool, nextHybridGroupOf, groupable);
    if (next) return { ids: next.map((r) => r.area), open: openOf(next), pooled: true };
    const top = rows.find((r) => r.batches > 0 && !held.has(r.area) && free(r.area));
    if (!top) return null;
    return { ...widenedIn(pool, top, groupable), pooled: true };
  }
  const row = rows.find((r) => r.area === area);
  if (!row || !pool.includes(row) || !groupable(area)) return { ids: [area], open: row?.open ?? null, pooled: false };
  const widened = widenedIn(pool, row, groupable);
  return { ...widened, pooled: widened.ids.length > 1 };
};

/** `row`'s area widened over `pool` (`hybridGroupFor`), its siblings each `groupable`; just it when it is not in `pool`. */
const widenedIn = (pool, row, groupable) => {
  const group = pool.includes(row) && groupable(row.area) ? pickedIn(pool, (left) => hybridGroupFor(left, row.area), groupable) : [row];
  return { ids: group.map((r) => r.area), open: openOf(group) };
};
