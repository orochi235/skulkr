/** `skulkr scour bump <area>… [--fix] [--clear] [--keep <area>,…]`: puts areas at the head of the delve queue, or the fix
 *  queue with `--fix`; those `--keep` names only hold their place, unmarked. */
import { scourAreasAt } from './scourAreas.mjs';
import { bump } from './scourBumps.mjs';
import { fixQueueOf, requireFixable, setFixHold, withQueued, writeFixQueue } from './scourFixQueue.mjs';

const USAGE = 'usage: skulkr scour bump <area>… [--fix] [--clear] [--keep <area>,…]';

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
  say(list.length ? `${which} queue bumps, first first: ${list.join(', ')}` : `no ${which} queue bumps`);
  return list;
};
