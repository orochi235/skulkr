/**
 * Carrying ledgers across recuts (docs/scour.md "Carry"): when a file a ledger covers is held by another area now, its
 * defects in that file, open or closed, go to the area holding it, and an area left with no files retires, set aside as a split sets
 * a parent aside. `scour split` (`scourSplit.mjs`) carries a delved parent into its own parts; this carries the rest.
 */
import { existsSync, readdirSync, renameSync } from 'node:fs';
import { freezeCommitOf, ledgerDirOf, ledgerOf, withLedgerHeld, writeLedger } from './ledger.mjs';
import { emptyScourLedgerAt, scourAreasAt } from './scourAreas.mjs';
import { fixQueueOf, openTestFor, writeFixQueue } from './scourFixQueue.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { appendHistory } from './scourHistory.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { rulingsUnder } from './scourRulings.mjs';
import { carriedDefectOf, carriedLinksOf, carriedPassesOf } from './scourCarried.mjs';
import { movedAfterOf } from './saturation.mjs';
import { carriedAtOf } from './scourMove.mjs';
import { queueAfterSplit } from './scourSplit.mjs';
import { resolvedFile } from './scourFixPlan.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { fileLinesFor, moveWhyOf } from './scourMoveWhy.mjs';
import { successorsFor } from './scourSuccessors.mjs';

/** A ledger directory set aside by a split, a carry or a fresh delve: `<area>.<10 hex>`, `-<ms>` after it on a clash. */
const SET_ASIDE = /\.[0-9a-f]{10}(-\d+)?$/;

export const numberOf = (d) => Number(String(d.id).slice(1)) || 0;

/** Who holds each file among scour's `areas` now: a part of a parent in `unsplit` (cut, its ledger standing) holds none. */
export const ownersOf = (areas, unsplit) => {
  const owner = new Map();
  for (const a of areas) if (!(a.parent && unsplit.has(a.parent))) for (const f of a.files) owner.set(f, a.id);
  return owner;
};

/**
 * What a carry does, at no cost and with nothing written: over the live `ledgers` (`[id, ledger]`), scour's `areas` now
 * (`{ id, files, parent? }`), the `parents` cut into parts (split's to carry, so neither donors nor, while their own
 * ledger stands, their parts' receivers), and `isOpenOf(ledger)`, which of its defects are open, which says only which
 * receivers join the fix queue. `held` names ledgers not
 * to touch: a donor among them, or one carrying into one, is left out; so is one `isDonor({ id, to })` refuses.
 * `successorsOf(ledger)` (`successorsFor`'s answer, or none) follows a listed file that is gone to the files that took
 * its code: they count as its files, and each defect naming it goes where the one its `where` names is held.
 * @param {[string, any][]} ledgers
 * @param {{ id: string, files: string[], parent?: string }[]} areas
 * @param {string[]} parents
 * @param {(ledger: any) => (d: any) => boolean} isOpenOf
 * @param {{ held?: Set<string>, isDonor?: (d: { id: string, to: string[] }) => boolean, successorsOf?: (ledger: object) => ({ filesOf: (f: string) => string[], fileFor: (f: string, where: string) => string | undefined } | null) }} [opts]
 *
 * Answers `{ donors, receivers }`. A donor is a ledger some of whose files another area holds now: `retires` when its
 * area is gone or holds no files, `to` the areas taking its files, `filesTo` the files each takes, `taking` those taking
 * an open defect, `movedTo` each carried defect's new place by its id here. Each defect whose `where` names a moved file goes to the area holding it,
 * open or closed, keeping how it closed through `carried` (`scourCarried.mjs`); a retiring donor's others go to the area
 * that took most of its files. A receiver is `{ id, fresh, defects, carried }`:
 * one with no ledger (`fresh`) takes `carried` from its main donor, the one that moved it the most files (more passes on
 * a tie), and its defects numbered from D1; one with a ledger, its defects numbered after its highest.
 * A carried defect whose `where` names a file another area holds, or a gone file whose code another area holds (followed
 * from the commit it was found at), goes there too, wherever an earlier split or carry put it. A file a donor lists that a live
 * ledger carrying its defects or passes also lists is that ledger's: the donor gave it away and its list froze before. A donor with nothing to carry, no retirement, and no receiver to start is no donor: a carry run twice does nothing more.
 */
export const carryPlanOf = (ledgers, areas, parents, isOpenOf, { held = new Set(), isDonor = () => true, successorsOf = () => null } = {}) => {
  const live = ledgers.filter(([id, l]) => l.area === id && !SET_ASIDE.test(id));
  const byLedger = new Map(live);
  const cut = new Set(parents);
  const unsplit = new Set([...cut].filter((p) => byLedger.has(p)));
  const owner = ownersOf(areas, unsplit);
  const filesOf = new Map(areas.map((a) => [a.id, a.files.length]));

  // A live ledger that carried a donor's defects or passes took over the files both list: the donor's own list
  // froze before it gave them away, so its claim on them is stale.
  const listedByHeirs = new Map();
  for (const [heir, l] of live) {
    const from = new Set([l.carried?.area, ...l.defects.flatMap((d) => carriedLinksOf(d).map((c) => c.area))]);
    for (const a of from) if (a && a !== heir) listedByHeirs.set(a, new Set([...(listedByHeirs.get(a) ?? []), ...(l.files ?? [])]));
  }

  let allFiles;
  const donors = [];
  for (const [id, ledger] of live) {
    if (cut.has(id) || held.has(id)) continue;
    const next = successorsOf(ledger);
    const given = listedByHeirs.get(id);
    const listed = given ? (ledger.files ?? []).filter((f) => !given.has(f)) : (ledger.files ?? []);
    // A listed file no area holds may be gone: the files that took its code stand in for it.
    const gone = new Map(listed.flatMap((f) => (!owner.has(f) && next ? [[f, next.filesOf(f).filter((g) => owner.get(g) && owner.get(g) !== id)]] : [])).filter(([, s]) => s.length));
    const moved = new Map(listed.flatMap((f) => (owner.get(f) && owner.get(f) !== id ? [[f, owner.get(f)]] : [])));
    const taken = [...moved, ...[...gone.values()].flat().map((g) => [g, owner.get(g)])];
    const files = new Map();
    for (const [, to] of taken) files.set(to, (files.get(to) ?? 0) + 1);
    // A carried-in defect naming a file another area holds, which an earlier split or carry put here, follows it.
    const strays = new Map(ledger.defects.flatMap((d) => {
      if (d.movedTo || !d.carried) return [];
      allFiles ??= [...owner.keys()];
      const file = resolvedFile(d.where, ledger.files);
      let at = owner.get(file) ?? owner.get(resolvedFile(d.where, allFiles));
      // A file gone before this ledger froze is followed from the commit its defect was found at.
      const found = carriedLinksOf(d).at(-1)?.commit;
      if (!at && file && found) try { at = owner.get(successorsOf({ commit: found })?.fileFor(file, d.where)); } catch { /* history unreadable: stays */ }
      return at && at !== id ? [[d.id, at]] : [];
    }));
    for (const to of strays.values()) if (!files.has(to)) files.set(to, 0);
    if (!files.size || !isDonor({ id, to: [...files.keys()] })) continue;
    const retires = !filesOf.get(id);
    const top = [...files].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    const open = isOpenOf(ledger);
    const carries = new Map();
    const taking = new Set();
    for (const d of ledger.defects) {
      if (d.movedTo) continue;
      const file = resolvedFile(d.where, ledger.files);
      const successor = gone.has(file) ? next.fileFor(file, d.where) : undefined;
      const to = moved.get(file) ?? (gone.get(file)?.includes(successor) ? owner.get(successor) : undefined) ?? strays.get(d.id) ?? (retires ? top : undefined);
      if (!to) continue;
      carries.set(to, [...(carries.get(to) ?? []), d]);
      if (open(d)) taking.add(to);
    }
    const to = [...files.keys()];
    if ([...carries.keys()].some((r) => held.has(r))) continue;
    if (!retires && !carries.size && to.every((r) => byLedger.has(r))) continue;
    const filesTo = new Map(to.map((r) => [r, taken.flatMap(([f, at]) => (at === r ? [f] : []))]));
    donors.push({ id, ledger, retires, files, filesTo, carries, taking, to });
  }

  const receivers = new Map();
  for (const donor of donors) {
    for (const r of donor.to) {
      const at = receivers.get(r) ?? { id: r, fresh: !byLedger.has(r), from: [] };
      at.from.push(donor);
      receivers.set(r, at);
    }
  }
  const movedTo = new Map(donors.map((d) => [d.id, new Map()]));
  const out = [...receivers.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ id, fresh, from }) => {
    const main = fresh ? [...from].sort((a, b) => b.files.get(id) - a.files.get(id) || b.ledger.occasions.length - a.ledger.occasions.length)[0] : null;
    // The main donor's defects first, so a fresh ledger's D1 onward read as its passes saw them.
    const order = main ? [main, ...from.filter((d) => d !== main)] : from;
    let n = fresh ? 0 : Math.max(0, ...byLedger.get(id).defects.map(numberOf));
    const defects = order.flatMap((donor) => (donor.carries.get(id) ?? []).map((d) => {
      const to = `D${++n}`;
      movedTo.get(donor.id).set(d.id, { area: id, id: to });
      return carriedDefectOf(d, donor.ledger, to);
    }));
    return { id, fresh, defects, ...(main ? { carried: carriedPassesOf(main.ledger, movedAfterOf(main.ledger)) } : {}) };
  });
  return {
    donors: donors.map((d) => ({ id: d.id, retires: d.retires, to: d.to, taking: [...d.taking], movedTo: movedTo.get(d.id), filesTo: d.filesTo })),
    receivers: out,
  };
};

/** What donor `d` (`carryPlanOf`'s) moved into each of its receivers, as its History line records it (`SplitMove`): the
 *  files, each one's lines by `linesOf` where given, and each defect's id there and here. */
export const carryMovesOf = (d, linesOf = null) => d.to.map((r) => {
  const files = d.filesTo.get(r) ?? [];
  return {
    to: r,
    files,
    ...(linesOf ? { fileLines: Object.fromEntries(files.map((f) => [f, linesOf[f] ?? 0])) } : {}),
    defects: [...d.movedTo].flatMap(([from, at]) => (at.area === r ? [{ from, to: at.id }] : [])),
  };
});

/** `moveWhyOf`'s answer, or none where reading it fails: a History line's account never stops a carry or a split. */
export const moveWhyOrNone = (...args) => {
  try { return { cause: moveWhyOf(...args) }; } catch { return {}; }
};

/** The fix queue after donor `d` (`carryPlanOf`'s) carries: its place goes to the receivers taking an open defect, after
 *  itself where it keeps its area, as a split hands its parent's place to its parts. */
export const queueAfterCarry = (queue, d) => (d.retires ? queueAfterSplit(queue, d.id, d.taking)
  : queue.flatMap((id) => (id === d.id ? [id, ...d.taking.filter((r) => !queue.includes(r))] : [id])));

/** Every live ledger in the state directory, `[id, ledger]`. */
const liveLedgersOf = (cfg) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((id) => !SET_ASIDE.test(id)).flatMap((id) => {
    const l = ledgerOf(cfg, id);
    return l && l.area === id ? [[id, l]] : [];
  });
};

/** Runs `work(skipped)` holding each of `ids` it can; one another process holds goes in `skipped` with why. */
const holdingAll = async (cfg, ids, work, skipped = []) => {
  if (!ids.length) return work(skipped);
  const [id, ...rest] = ids;
  let entered = false;
  try {
    return await withLedgerHeld(cfg, id, { about: { does: 'carry' } }, () => {
      entered = true;
      return holdingAll(cfg, rest, work, skipped);
    });
  } catch (e) {
    if (entered) throw e;
    return holdingAll(cfg, rest, work, [...skipped, { area: id, why: e.message }]);
  }
};

/**
 * Carries every ledger whose files another area holds at `commit` (`main`'s tip by default), or only the donors in
 * `only`, or only those moving files `into` one area (`skulkr scour carry`, and before an area's first ledger starts).
 * Donors and receivers with a ledger are held while it runs; one another process holds is skipped. Answers
 * `{ carried: [{ from, to, defects }], skipped: [{ area, why }] }`. `by` says what started it, for its History line.
 * @param {{ only?: string[], into?: string, commit?: string, by?: string }} [opts]
 */
export const carryPendingIn = async (cfg, root, { only = [], into, commit = freezeCommitOf(cfg, root), by } = {}) => {
  const areas = scourAreasAt(cfg, root, commit);
  const parents = [...new Set(areas.flatMap((a) => (a.parent ? [a.parent] : [])))];
  // Read once a donor needs them: most calls, before an area's first ledger, find none.
  let read;
  const isOpenOf = (ledger) => {
    read ??= { runs: fixRunsIn(cfg), registered: registeredIn(cfg, root), rulings: rulingsUnder(cfg, root) };
    return openTestFor(ledger, read.runs, registryLinesOf(ledger, read.registered), read.rulings);
  };
  const isDonor = (d) => (!only.length || only.includes(d.id)) && (!into || d.to.includes(into));
  const successors = new Map();
  const successorsOf = (ledger) => {
    if (!ledger.commit) return null;
    if (!successors.has(ledger.commit)) successors.set(ledger.commit, successorsFor(root, ledger.commit, commit));
    return successors.get(ledger.commit);
  };
  const chosen = carryPlanOf(liveLedgersOf(cfg), areas, parents, isOpenOf, { isDonor, successorsOf }).donors;
  if (!chosen.length) return { carried: [], skipped: [] };
  const ids = [...new Set(chosen.flatMap((d) => [d.id, ...d.to.filter((r) => ledgerOf(cfg, r))]))].sort();
  const done = await holdingAll(cfg, ids, async (skipped) => {
    const started = new Date().toISOString();
    const ledgers = liveLedgersOf(cfg);
    const byId = new Map(ledgers);
    const { donors, receivers } = carryPlanOf(ledgers, areas, parents, isOpenOf, { isDonor, successorsOf, held: new Set(skipped.map((s) => s.area)) });
    const added = new Map(receivers.map((r) => [r.id, r]));
    for (const r of receivers) {
      if (!r.fresh) continue;
      const empty = emptyScourLedgerAt(cfg, root, r.id, commit);
      writeLedger(cfg, { ...empty, defects: r.defects, ...(r.carried ? { carried: carriedAtOf(root, r.carried, empty.files, commit, (read ??= { runs: fixRunsIn(cfg), registered: registeredIn(cfg, root), rulings: rulingsUnder(cfg, root) }).runs) } : {}) });
    }
    const touched = new Set([...receivers.filter((r) => !r.fresh).map((r) => r.id), ...donors.filter((d) => !d.retires).map((d) => d.id)]);
    for (const id of touched) {
      const ledger = byId.get(id);
      const moved = donors.find((d) => d.id === id)?.movedTo ?? new Map();
      const defects = ledger.defects.map((d) => (moved.has(d.id) ? { ...d, movedTo: moved.get(d.id) } : d));
      writeLedger(cfg, { ...ledger, defects: [...defects, ...(added.get(id)?.defects ?? [])] });
    }
    const queue = fixQueueOf(cfg);
    const queued = donors.reduce((q, d) => queueAfterCarry(q, d), queue);
    if (queued.join('\n') !== queue.join('\n')) writeFixQueue(cfg, queued);
    const ended = new Date().toISOString();
    const carried = donors.map((d) => {
      const was = byId.get(d.id);
      const files = d.to.flatMap((r) => d.filesTo.get(r) ?? []);
      let linesOf = null;
      try { linesOf = fileLinesFor(root, commit, files); } catch { /* recorded without lines */ }
      appendHistory(cfg, {
        kind: 'split', moved: true, ledger: d.id, area: d.id, commit: was.commit, parts: d.to, defects: d.movedTo.size, retired: d.retires,
        moves: carryMovesOf(d, linesOf), ...(by ? { by } : {}), ...moveWhyOrNone(cfg, root, d.id, was.commit, commit, files), started, ended, usd: 0,
      });
      return { from: d.id, to: d.to, defects: d.movedTo.size, ...(d.retires ? { retired: true, commit: was.commit } : {}) };
    });
    return { carried, skipped };
  });
  // Set aside once let go, as a split sets its parent aside: the hold's lease lives in the directory.
  for (const c of done.carried) {
    if (!c.retired) continue;
    const aside = ledgerDirOf(cfg, `${c.from}.${c.commit.slice(0, 10)}`);
    renameSync(ledgerDirOf(cfg, c.from), existsSync(aside) ? `${aside}-${Date.now()}` : aside);
  }
  return { carried: done.carried.map(({ commit: _, ...c }) => c), skipped: done.skipped };
};

/** `skulkr scour carry [areas…]`: carries every donor now, or those named, and prints what moved where. */
export const scourCarryCommand = async (cfg, root, ids, say) => {
  const missing = ids.filter((id) => !ledgerOf(cfg, id) || ledgerOf(cfg, id).area !== id);
  if (missing.length) throw new Error(`scour carry: ${missing.join(', ')} ${missing.length > 1 ? 'have' : 'has'} no live ledger`);
  const done = await carryPendingIn(cfg, root, { only: ids, by: 'skulkr scour carry' });
  for (const c of done.carried) say(`carried ${c.from} → ${c.to.join(', ')}: ${c.defects} defect${c.defects === 1 ? '' : 's'}${c.retired ? `; ${c.from} retired` : ''}`);
  for (const s of done.skipped) say(`skipped ${s.area}: ${s.why}`);
  if (!done.carried.length && !done.skipped.length) say('no ledger lists files another area holds now');
  return done;
};
