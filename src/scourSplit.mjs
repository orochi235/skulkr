/**
 * Splitting an already-delved area's ledger among its subareas (docs/scour.md "Subareas"). Each part takes the parent's
 * defects whose `where` falls in its files, open or closed, numbered afresh with no sightings of its own
 * (`scourCarried.mjs`), and keeps the parent's passes as `carried`; estimates read them through `withInherited` (`saturation.mjs`), and pass limits count those since the parent's code last moved.
 */
import { renameSync, existsSync } from 'node:fs';
import { freezeCommitOf, ledgerDirOf, ledgerOf, withLedgerHeld, writeLedger } from './ledger.mjs';
import { emptyScourLedgerAt, requireScourAreaAt, scourAreasAt } from './scourAreas.mjs';
import { carriedAtOf } from './scourMove.mjs';
import { pinCut } from './scourCuts.mjs';
import { renamesIn, slotFor } from './scourIds.mjs';
import { fixQueueOf, openTestFor, writeFixQueue } from './scourFixQueue.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { rulingsUnder } from './scourRulings.mjs';
import { resolvedFile } from './scourFixPlan.mjs';
import { appendHistory } from './scourHistory.mjs';
import { carryPendingIn, moveWhyOrNone } from './scourCarry.mjs';
import { fileLinesFor } from './scourMoveWhy.mjs';
import { carriedDefectOf, carriedPassesOf } from './scourCarried.mjs';
import { movedAfterOf } from './saturation.mjs';
import { successorsFor } from './scourSuccessors.mjs';

/**
 * Each part's share of `parent`'s ledger, by part id: `{ defects, carried, open }`. `parts` are `{ id, files }`; every
 * defect goes to the part holding the file its `where` names, or, for a file that is gone, the file `successors`
 * (`successorsFor`'s answer) says took the code it names, else to the first part; `open` says which are open, and a
 * share's `open` how many of its defects are.
 * @param {(d: any) => boolean} [open]
 * @param {{ fileFor: (f: string, where: string) => string | undefined } | null} [successors]
 */
export const splitLedgerOf = (parent, parts, open = () => true, successors = null) => {
  const owner = new Map(parts.flatMap((p) => p.files.map((f) => [f, p.id])));
  const known = parts.flatMap((p) => p.files);
  const shares = new Map(parts.map((p) => [p.id, { defects: [], open: 0 }]));
  const partOf = (d) => {
    const at = owner.get(resolvedFile(d.where, known));
    if (at || !successors) return at;
    const file = resolvedFile(d.where, parent.files ?? []);
    if (!file || !(parent.files ?? []).includes(file)) return undefined;
    try { return owner.get(successors.fileFor(file, d.where)); } catch { return undefined; }
  };
  for (const d of parent.defects) {
    if (d.movedTo) continue;
    const share = shares.get(partOf(d) ?? parts[0].id);
    share.defects.push(carriedDefectOf(d, parent, `D${share.defects.length + 1}`));
    if (open(d)) share.open += 1;
  }
  const carried = carriedPassesOf(parent, movedAfterOf(parent));
  return new Map([...shares].map(([id, { defects, open: n }]) => [id, { defects, carried, open: n }]));
};

/** A part's share as its ledger holds it, without the count of its open defects. */
const ledgerShareOf = ({ open: _, ...share }) => share;

/** The fix queue with `parent` replaced, in its place, by those of `parts` that carry a defect. */
export const queueAfterSplit = (queue, parent, carrying) => queue.flatMap((id) => (id === parent ? carrying.filter((p) => !queue.includes(p)) : [id]));

/**
 * The new ledger for scour area `id` at `commit`. A subarea whose parent has a ledger splits it: every part without a
 * ledger gets its share written, the parent's place in the fix queue goes to the parts carrying its defects, and the
 * parent's ledger is set aside to `<parent>.<its commit>`, so nothing fixes or delves it again. Otherwise ledgers whose
 * files it now holds carry into it (`carryPendingIn`), or it is empty.
 * A part's first ledger pins its parent's cut, so no later commit moves files between the parts. `by` says what started
 * it, for the split's or carry's History line.
 */
export const startScourLedger = async (cfg, root, id, commit, by = `starting ${id}'s first ledger`) => {
  const empty = emptyScourLedgerAt(cfg, root, id, commit);
  const { parent } = requireScourAreaAt(cfg, root, id, commit);
  // Cuts are pinned by the parent's computed id, which a rename leaves alone.
  if (parent) pinCut(cfg, slotFor(renamesIn(cfg, root), parent), scourAreasAt(cfg, root, commit).filter((a) => a.parent === parent).map((a) => a.files));
  if (!parent || !ledgerOf(cfg, parent)) {
    // An area whose files other ledgers cover takes their open defects in them, and its main donor's passes.
    const { carried } = await carryPendingIn(cfg, root, { into: id, commit, by });
    return carried.length ? ledgerOf(cfg, id) ?? empty : empty;
  }
  const started = new Date().toISOString();
  const mine = await withLedgerHeld(cfg, parent, { about: { does: 'split' } }, async (held) => {
    if (!held) return empty;
    const parts = scourAreasAt(cfg, root, commit).filter((a) => a.parent === parent);
    const registry = registryLinesOf(held, registeredIn(cfg, root));
    const runs = fixRunsIn(cfg);
    const shares = splitLedgerOf(held, parts, openTestFor(held, runs, registry, rulingsUnder(cfg, root)), held.commit ? successorsFor(root, held.commit, commit) : null);
    for (const p of parts) {
      if (p.id === id || ledgerOf(cfg, p.id)) continue;
      const share = ledgerShareOf(shares.get(p.id));
      writeLedger(cfg, { ...emptyScourLedgerAt(cfg, root, p.id, commit), ...share, carried: carriedAtOf(root, share.carried, p.files, commit, runs) });
    }
    const queue = fixQueueOf(cfg);
    if (queue.includes(parent)) writeFixQueue(cfg, queueAfterSplit(queue, parent, parts.filter((p) => shares.get(p.id).open).map((p) => p.id)));
    const files = parts.flatMap((p) => p.files);
    let linesOf = {};
    try { linesOf = fileLinesFor(root, commit, files); } catch { /* recorded without lines */ }
    appendHistory(cfg, {
      kind: 'split', ledger: parent, area: parent, commit: held.commit, parts: parts.map((p) => p.id),
      defects: parts.reduce((n, p) => n + shares.get(p.id).defects.length, 0), retired: true,
      moves: parts.map((p) => ({
        to: p.id, files: p.files, fileLines: Object.fromEntries(p.files.map((f) => [f, linesOf[f] ?? 0])),
        defects: shares.get(p.id).defects.map((d) => ({ from: d.carried.id, to: d.id })),
      })),
      by, ...moveWhyOrNone(cfg, root, parent, held.commit, commit, files), started, ended: new Date().toISOString(), usd: 0,
    });
    return { ...empty, ...ledgerShareOf(shares.get(id)) };
  });
  const was = ledgerOf(cfg, parent);
  if (was) {
    const aside = ledgerDirOf(cfg, `${parent}.${was.commit.slice(0, 10)}`);
    renameSync(ledgerDirOf(cfg, parent), existsSync(aside) ? `${aside}-${Date.now()}` : aside);
  }
  return mine;
};

/** The delved parents whose parts have no ledger yet, at `commit`, each `{ parent, parts }` (part ids in order). */
export const pendingSplitsAt = (cfg, root, commit) => {
  const byParent = new Map();
  for (const a of scourAreasAt(cfg, root, commit)) if (a.parent) byParent.set(a.parent, [...(byParent.get(a.parent) ?? []), a.id]);
  return [...byParent].filter(([parent, parts]) => ledgerOf(cfg, parent) && !parts.some((p) => ledgerOf(cfg, p))).map(([parent, parts]) => ({ parent, parts }));
};

/**
 * Splits every delved parent whose parts have no ledger yet (or only those of `only`), at `main`'s tip, so each part's
 * figures are its own before any part is delved (`skulkr scour split`). A parent another process holds is skipped.
 * Answers `{ split: [{ parent, parts }], skipped: [{ parent, why }] }`. `by` says what started it, for each split's
 * History line.
 */
export const splitPendingIn = async (cfg, root, only = [], by = 'skulkr scour split') => {
  if (!cfg.saturate?.subareas?.arms?.length && !only.length) return { split: [], skipped: [] };
  const commit = freezeCommitOf(cfg, root);
  const cutUp = new Set(scourAreasAt(cfg, root, commit).flatMap((a) => (a.parent ? [a.parent] : [])));
  const unknown = only.filter((p) => !cutUp.has(p));
  if (unknown.length) throw new Error(`scour split: ${unknown.join(', ')} ${unknown.length > 1 ? 'are' : 'is'} not cut into parts at ${cfg.git.main}`);
  const split = [];
  const skipped = [];
  for (const { parent, parts } of pendingSplitsAt(cfg, root, commit)) {
    if (only.length && !only.includes(parent)) continue;
    try {
      writeLedger(cfg, await startScourLedger(cfg, root, parts[0], commit, by));
      split.push({ parent, parts });
    } catch (e) {
      skipped.push({ parent, why: e.message });
    }
  }
  return { split, skipped };
};
