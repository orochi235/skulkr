/**
 * `skulkr scour unsight [areas…] [--dry]` (docs/scour.md "Fixed in the code reviewed"): takes out of every count each
 * sighting the matcher made of a defect on code that already held its landed fix, from before it was told which
 * defects those were. Each such sighting stays on its defect's `late` list. Set-aside ledgers are taken too, since a
 * split's part or a carry's receiver inherits their passes. A ledger another process holds is skipped.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { writeJson } from './json.mjs';
import { ledgerDirOf, ledgerOf } from './ledger.mjs';
import { takeLease } from './lease.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { lateSightingsOf, withoutLate } from './scourFixedHere.mjs';
import { rulingsUnder } from './scourRulings.mjs';

/** The ledger directories under the state directory, set-aside ones included, or `ids` alone. */
const ledgerDirsOf = (cfg, ids) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  const all = readdirSync(dir).filter((id) => ledgerOf(cfg, id)?.defects);
  return ids.length ? all.filter((id) => ids.includes(id) || ids.some((a) => id.startsWith(`${a}.`))) : all;
};

/** Answers `{ changed: [{ id, sightings, defects }], skipped: [{ id, why }] }`; writes nothing with `dry`. */
export const unsightIn = (cfg, root, ids = [], { dry = false } = {}) => {
  const runs = fixRunsIn(cfg);
  const rulings = rulingsUnder(cfg, root);
  const changed = [];
  const skipped = [];
  for (const id of ledgerDirsOf(cfg, ids)) {
    const ledger = ledgerOf(cfg, id);
    const late = lateSightingsOf(root, ledger, runs, rulings);
    if (!late.length) continue;
    const row = { id, sightings: late.length, defects: new Set(late.map((s) => s.id)).size };
    if (dry) { changed.push(row); continue; }
    const release = takeLease(join(ledgerDirOf(cfg, id), 'lock'), { does: 'unsight' });
    if (!release) { skipped.push({ id, why: 'another skulkr scour holds it' }); continue; }
    try {
      // Read again under the lease: a pass may have folded in meanwhile.
      const now = ledgerOf(cfg, id);
      writeJson(join(ledgerDirOf(cfg, id), 'ledger.json'), withoutLate(now, lateSightingsOf(root, now, runs, rulings)), 1);
      changed.push(row);
    } finally {
      release();
    }
  }
  return { changed, skipped };
};

/** Prints `unsightIn`'s answer. */
export const scourUnsightCommand = (cfg, root, ids, { dry }, say) => {
  const { changed, skipped } = unsightIn(cfg, root, ids, { dry });
  const verb = dry ? 'would take' : 'took';
  for (const c of changed) say(`${c.id}: ${verb} ${c.sightings} sighting${c.sightings === 1 ? '' : 's'} of ${c.defects} fixed defect${c.defects === 1 ? '' : 's'} out of the counts`);
  for (const s of skipped) say(`skipped ${s.id}: ${s.why}`);
  const total = changed.reduce((n, c) => n + c.sightings, 0);
  say(changed.length ? `${verb} ${total} sightings out of ${changed.length} ledgers${dry ? '; run without --dry to write them' : ''}` : 'no sighting of a fixed defect on code holding its fix');
  return { changed, skipped };
};
