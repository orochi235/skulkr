/**
 * Splitting an already-delved area's ledger among its subareas (docs/scour.md "Subareas"). Each part takes the parent's
 * open defects whose `where` falls in its files, numbered afresh with no sightings of its own, and keeps the parent's
 * passes as `carried`, for the record: they spread their attention over the whole area, so no estimate counts them.
 */
import { renameSync, existsSync } from 'node:fs';
import { ledgerDirOf, ledgerOf, withLedgerHeld, writeLedger } from './ledger.mjs';
import { emptyScourLedgerAt, requireScourAreaAt, scourAreasAt } from './scourAreas.mjs';
import { pinCut } from './scourCuts.mjs';
import { fixQueueOf, openTestFor, writeFixQueue } from './scourFixQueue.mjs';
import { fixRunsIn, registryFixedIn } from './scourFixStatus.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { rulingsUnder } from './scourRulings.mjs';
import { resolvedFile } from './scourTriage.mjs';

/**
 * Each part's share of `parent`'s ledger, by part id: `{ defects, carried }`. `parts` are `{ id, files }`; a defect goes
 * to the part holding the file its `where` names, or to the first part when it names none of theirs; `open` says which
 * defects to carry.
 * @param {(d: any) => boolean} [open]
 */
export const splitLedgerOf = (parent, parts, open = () => true) => {
  const owner = new Map(parts.flatMap((p) => p.files.map((f) => [f, p.id])));
  const known = parts.flatMap((p) => p.files);
  const shares = new Map(parts.map((p) => [p.id, []]));
  for (const d of parent.defects) {
    if (!open(d)) continue;
    const to = owner.get(resolvedFile(d.where, known)) ?? parts[0].id;
    const { sightings = [], sources: _, firstOccasion: __, ...rest } = d;
    const share = shares.get(to);
    share.push({ ...rest, id: `D${share.length + 1}`, sightings: [], sources: {}, carried: { area: parent.area, commit: parent.commit, id: d.id, sightings } });
  }
  const carried = { area: parent.area, commit: parent.commit, occasions: parent.occasions };
  return new Map([...shares].map(([id, defects]) => [id, { defects, carried }]));
};

/** The fix queue with `parent` replaced, in its place, by those of `parts` that carry a defect. */
export const queueAfterSplit = (queue, parent, carrying) => queue.flatMap((id) => (id === parent ? carrying.filter((p) => !queue.includes(p)) : [id]));

/**
 * The new ledger for scour area `id` at `commit`. A subarea whose parent has a ledger splits it: every part without a
 * ledger gets its share written, the parent's place in the fix queue goes to the parts carrying its defects, and the
 * parent's ledger is set aside to `<parent>.<its commit>`, so nothing fixes or delves it again. Otherwise it is empty.
 * A part's first ledger pins its parent's cut, so no later commit moves files between the parts.
 */
export const startScourLedger = async (cfg, root, id, commit) => {
  const empty = emptyScourLedgerAt(cfg, root, id, commit);
  const { parent } = requireScourAreaAt(cfg, root, id, commit);
  if (parent) pinCut(cfg, parent, scourAreasAt(cfg, root, commit).filter((a) => a.parent === parent).map((a) => a.files));
  if (!parent || !ledgerOf(cfg, parent)) return empty;
  const mine = await withLedgerHeld(cfg, parent, { about: { does: 'split' } }, async (held) => {
    if (!held) return empty;
    const parts = scourAreasAt(cfg, root, commit).filter((a) => a.parent === parent);
    const fixedElsewhere = registryFixedIn(registryLinesOf(held, registeredIn(cfg, root)));
    const shares = splitLedgerOf(held, parts, openTestFor(held, fixRunsIn(cfg), fixedElsewhere, rulingsUnder(cfg, root)));
    for (const p of parts) {
      if (p.id === id || ledgerOf(cfg, p.id)) continue;
      writeLedger(cfg, { ...emptyScourLedgerAt(cfg, root, p.id, commit), ...shares.get(p.id) });
    }
    const queue = fixQueueOf(cfg);
    if (queue.includes(parent)) writeFixQueue(cfg, queueAfterSplit(queue, parent, parts.filter((p) => shares.get(p.id).defects.length).map((p) => p.id)));
    return { ...empty, ...shares.get(id) };
  });
  const was = ledgerOf(cfg, parent);
  if (was) {
    const aside = ledgerDirOf(cfg, `${parent}.${was.commit.slice(0, 10)}`);
    renameSync(ledgerDirOf(cfg, parent), existsSync(aside) ? `${aside}-${Date.now()}` : aside);
  }
  return mine;
};
