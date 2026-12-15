/**
 * What sits above a scour queue's cut: the ids its cut lists that the queue still holds. The fix cut keeps an area the
 * queue has since dropped (taken by hand, or fixed) and the split cut a parent split since, until a drain prunes them;
 * the delve cut holds only what is still to delve. Each drain starts from it, and `jams` counts a stalled queue by it.
 */
import { mainCheckout } from './batch.mjs';
import { cutOf, writeCut } from './scourCut.mjs';
import { fixQueueOf } from './scourFixQueue.mjs';
import { pendingSplitsAt } from './scourSplit.mjs';

/** The ids still due in queue `kind`, or null where all its cut lists are. */
const dueIn = (cfg, kind, root) => (kind === 'fix' ? new Set(fixQueueOf(cfg))
  : kind === 'split' ? new Set(pendingSplitsAt(cfg, root ?? mainCheckout(cfg), cfg.git.main).map((p) => p.parent))
  : null);

/** The ids above queue `kind`'s cut, in its order; with `prune`, the cut written without those no longer due. */
export const aboveCutOf = (cfg, kind, { root, prune = false } = {}) => {
  const cut = cutOf(cfg, kind);
  if (cut.length === 0) return [];
  const due = dueIn(cfg, kind, root);
  if (!due) return cut;
  const above = cut.filter((id) => due.has(id));
  if (prune && above.length < cut.length) writeCut(cfg, kind, above);
  return above;
};
