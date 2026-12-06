/**
 * What a finished job gives up: a delve or fix job that ends takes its area off that kind's queue, as `releaseFinished`
 * says (Mike, 2026-12-03). docs/scour.md, "Bumps", is its documentation.
 */
import { bump, bumpsOf } from './scourBumps.mjs';
import { cutOf, writeCut } from './scourCut.mjs';
import { fixHoldsOf, fixQueueOf, withDropped, writeFixQueue } from './scourFixQueue.mjs';
import { PINNED, tierFor } from './tiers.mjs';

/**
 * Takes area `id` off queue `kind` ('delve' or 'fix') once a job of that kind on it finishes: its place above the cut,
 * its bump, and for 'fix' its place on the fix queue. A pinned area keeps them, and so does one a fix hold keeps
 * queued until a ruling closes it. Answers whether it took anything.
 */
export const releaseFinished = (cfg, kind, id) => {
  if (tierFor(cfg)(id) === PINNED) return false;
  if (kind === 'fix' && Object.hasOwn(fixHoldsOf(cfg), id)) return false;
  let took = false;
  const cut = cutOf(cfg, kind);
  if (cut.includes(id)) { writeCut(cfg, kind, cut.filter((x) => x !== id)); took = true; }
  if (bumpsOf(cfg)[kind].includes(id)) { bump(cfg, kind, [id], true); took = true; }
  if (kind === 'fix' && fixQueueOf(cfg).includes(id)) { writeFixQueue(cfg, withDropped(fixQueueOf(cfg), [id])); took = true; }
  return took;
};
