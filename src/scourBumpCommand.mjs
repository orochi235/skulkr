/** `skulkr scour bump <area>… [--fix] [--clear]`: puts areas at the head of the delve queue, or the fix queue with `--fix`. */
import { ledgerOf } from './ledger.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { bump } from './scourBumps.mjs';
import { fixQueueOf, setFixHold, withQueued, writeFixQueue } from './scourFixQueue.mjs';

const USAGE = 'usage: skulkr scour bump <area>… [--fix] [--clear]';

export const bumpCommand = (cfg, root, ids, args, say) => {
  if (ids.length === 0 || ids.some((id) => id.startsWith('-'))) throw new Error(USAGE);
  const which = args.fix ? 'fix' : 'delve';
  if (which === 'fix') {
    const missing = ids.filter((id) => !ledgerOf(cfg, id));
    if (missing.length) throw new Error(`no scour ledger for ${missing.join(', ')}`);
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
  const list = bump(cfg, which, ids, args.clear);
  say(list.length ? `${which} queue bumps, first first: ${list.join(', ')}` : `no ${which} queue bumps`);
  return list;
};
