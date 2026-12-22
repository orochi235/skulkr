/** `skulkr scour bump <area>… [--fix] [--clear] [--keep <area>,…] [--below]`: puts areas at the head of the delve queue, or
 *  the fix queue with `--fix`, above its cut where the cut has any above it; `--below` orders only the rows below the cut,
 *  as a drag there does. Those `--keep` names only hold their place, unmarked. */
import { scourAreasAt } from './scourAreas.mjs';
import { bump } from './scourBumps.mjs';
import { cutOf, writeCut } from './scourCut.mjs';
import { fixQueueOf, requireFixable, setFixHold, withQueued, writeFixQueue } from './scourFixQueue.mjs';

const USAGE = 'usage: skulkr scour bump <area>… [--fix] [--clear] [--keep <area>,…] [--below]';

export const bumpCommand = (cfg, root, ids, args, say) => {
  if (ids.length === 0 || ids.some((id) => id.startsWith('-'))) throw new Error(USAGE);
  const which = args.fix ? 'fix' : 'delve';
  if (which === 'fix') {
    requireFixable(cfg, ids);
    // A fix bump queues the area too; clearing one leaves it queued in its usual place.
    // Bumped to fix, an area held for a spot fix by hand is queued whole.
    if (!args.clear) {
      writeFixQueue(cfg, withQueued(fixQueueOf(cfg), ids));
      for (const id of ids) setFixHold(cfg, id, null);
    }
  } else {
    const known = new Set(scourAreasAt(cfg, root, cfg.git.main).map((a) => a.id));
    const missing = ids.filter((id) => !known.has(id));
    if (missing.length) throw new Error(`no area ${missing.join(', ')} among scour's areas at ${cfg.git.main}`);
  }
  const keep = args.keep ? String(args.keep).split(',').filter(Boolean) : [];
  const stray = keep.filter((id) => !ids.includes(id));
  if (stray.length) throw new Error(`--keep names ${stray.join(', ')}, not bumped here`);
  const list = bump(cfg, which, ids, args.clear, { keep });
  // The rows above the cut run before every bump, so the head of the queue is the head of those. With none above it,
  // nothing is set to run, and a bump starts nothing.
  const cut = args.clear || args.below ? [] : cutOf(cfg, which);
  if (cut.length) writeCut(cfg, which, [...ids, ...cut]);
  say(list.length ? `${which} queue bumps, first first: ${list.join(', ')}` : `no ${which} queue bumps`);
  return list;
};
