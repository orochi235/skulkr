/**
 * Bringing over what splits and carries left behind (docs/scour.md "Carry"): until 2026-12-07 a split or a carry moved
 * only a ledger's open defects, so the ledger it set aside kept the closed ones, and the areas that took its files showed
 * none of them. `skulkr scour carry --closed` moves each such defect to the live ledger of the area holding its file now,
 * as a carry does today; one already carried, by any link of a chain, stays where it is.
 */
import { existsSync, readdirSync } from 'node:fs';
import { freezeCommitOf, ledgerOf, withLedgerHeld, writeLedger } from './ledger.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { carriedDefectOf, carriedLinksOf, ledgerKeyOf } from './scourCarried.mjs';
import { numberOf, ownersOf } from './scourCarry.mjs';
import { recordedLinesOf } from './scourHistory.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { resolvedFile } from './scourFixPlan.mjs';

/** How far a set-aside directory's `-<ms>` suffix may sit from its split line's end and still be that split's. */
const NEAR_MS = 2 * 60 * 1000;

/**
 * The ledger directories, of `ids`, that a split or a carry set aside: each history `split` line's `<ledger>.<commit>`,
 * the `-<ms>` one the line ended beside where a clash gave it one; and any set-aside ledger another ledger's passes or
 * defects say they were carried from, where only one directory has its area and commit. A fresh delve's is neither.
 * @param {{ kind: string, ledger?: string, commit?: string, ended?: string }[]} lines
 * @param {[string, any][]} ledgers every ledger, `[id, ledger]`, set-aside ones included
 */
export const setAsideDonorsIn = (lines, ledgers) => {
  const ids = ledgers.map(([id]) => id);
  const out = new Set();
  for (const line of lines) {
    if (line.kind !== 'split' || !line.ledger || !line.commit) continue;
    const base = `${line.ledger}.${line.commit.slice(0, 10)}`;
    const ended = Date.parse(line.ended ?? '');
    const near = ids.filter((id) => id.startsWith(`${base}-`))
      .map((id) => [id, Math.abs(Number(id.slice(base.length + 1)) - ended)])
      .filter(([, dt]) => dt < NEAR_MS).sort((a, b) => a[1] - b[1])[0]?.[0];
    const id = near ?? (ids.includes(base) ? base : null);
    if (id) out.add(id);
  }
  const aside = ledgers.filter(([id, l]) => l.area !== id);
  const byKey = new Map();
  for (const [id, l] of aside) byKey.set(ledgerKeyOf(l.area, l.commit), [...(byKey.get(ledgerKeyOf(l.area, l.commit)) ?? []), id]);
  const named = new Set(ledgers.flatMap(([, l]) => [
    ...(l.carried?.area ? [ledgerKeyOf(l.carried.area, l.carried.commit)] : []),
    ...(l.defects ?? []).flatMap((d) => carriedLinksOf(d).map((c) => ledgerKeyOf(c.area, c.commit))),
  ]));
  for (const key of named) if (byKey.get(key)?.length === 1) out.add(byKey.get(key)[0]);
  return [...out].sort();
};

/**
 * What `scour carry --closed` moves, with nothing written: over every ledger (`[id, ledger]`, set-aside ones included),
 * scour's `areas` now, the `parents` cut into parts, and the set-aside `donors` (`setAsideDonorsIn`'s). Each donor's
 * defect that no ledger holds as carried from it goes to the area holding the file its `where` names, else to the one
 * holding most of the donor's files. Answers `{ receivers: [{ id, defects, from }], unplaced: [{ from, id, to }] }`:
 * a receiver's defects numbered after its highest, `from` the donors giving them; `unplaced` those whose area has no
 * live ledger (`to` null where no area holds any of the donor's files).
 */
export const leftBehindPlanOf = (ledgers, areas, parents, donors) => {
  const byId = new Map(ledgers);
  const live = new Map(ledgers.filter(([id, l]) => l.area === id));
  const owner = ownersOf(areas, new Set(parents.filter((p) => live.has(p))));
  const taken = new Set(ledgers.flatMap(([, l]) => (l.defects ?? []).flatMap((d) => carriedLinksOf(d).map((c) => `${ledgerKeyOf(c.area, c.commit)}/${c.id}`))));
  const moves = new Map();
  const unplaced = [];
  for (const id of donors) {
    const s = byId.get(id);
    if (!s || s.area === id) continue;
    const left = (s.defects ?? []).filter((d) => !d.movedTo && !taken.has(`${ledgerKeyOf(s.area, s.commit)}/${d.id}`));
    if (!left.length) continue;
    const counts = new Map();
    for (const f of s.files ?? []) if (owner.has(f)) counts.set(owner.get(f), (counts.get(owner.get(f)) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
    for (const d of left) {
      const to = owner.get(resolvedFile(d.where, s.files ?? [])) ?? top;
      if (!to || !live.has(to)) unplaced.push({ from: id, id: d.id, to });
      else moves.set(to, [...(moves.get(to) ?? []), { from: id, d }]);
    }
  }
  const receivers = [...moves].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, list]) => {
    let n = Math.max(0, ...live.get(id).defects.map(numberOf));
    return { id, defects: list.map(({ from, d }) => carriedDefectOf(d, byId.get(from), `D${++n}`)), from: [...new Set(list.map((x) => x.from))] };
  });
  return { receivers, unplaced };
};

/** Every ledger in the state directory, set-aside ones included, `[id, ledger]`. */
const allLedgersOf = (cfg) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((id) => {
    const l = ledgerOf(cfg, id);
    return l?.defects ? [[id, l]] : [];
  });
};

/**
 * Moves what splits and carries left behind into the live ledgers of the areas holding it at `main`'s tip, each
 * receiver held while it is written; one another process holds is skipped, to be taken by a later run. Answers
 * `{ moved: [{ to, from, defects }], skipped: [{ area, why }], unplaced }`.
 */
export const carryLeftBehindIn = async (cfg, root, { commit = freezeCommitOf(cfg, root) } = {}) => {
  const areas = scourAreasAt(cfg, root, commit);
  const parents = [...new Set(areas.flatMap((a) => (a.parent ? [a.parent] : [])))];
  const planNow = () => {
    const ledgers = allLedgersOf(cfg);
    return leftBehindPlanOf(ledgers, areas, parents, setAsideDonorsIn(recordedLinesOf(cfg), ledgers));
  };
  const { receivers, unplaced } = planNow();
  const moved = [];
  const skipped = [];
  for (const { id } of receivers) {
    try {
      await withLedgerHeld(cfg, id, { about: { does: 'carry' } }, (held) => {
        // Planned again under the hold, so a pass that landed meanwhile numbers nothing twice.
        const r = planNow().receivers.find((x) => x.id === id);
        if (!held || !r) return;
        writeLedger(cfg, { ...held, defects: [...held.defects, ...r.defects] });
        moved.push({ to: id, from: r.from, defects: r.defects.length });
      });
    } catch (e) {
      skipped.push({ area: id, why: e.message });
    }
  }
  return { moved, skipped, unplaced };
};

/** `skulkr scour carry --closed`: brings every set-aside ledger's left-behind defects over, and prints what moved. */
export const scourCarryClosedCommand = async (cfg, root, say) => {
  const done = await carryLeftBehindIn(cfg, root);
  for (const m of done.moved) say(`carried ${m.from.join(', ')} → ${m.to}: ${m.defects} defect${m.defects === 1 ? '' : 's'}`);
  for (const s of done.skipped) say(`skipped ${s.area}: ${s.why}`);
  const byArea = new Map();
  for (const u of done.unplaced) byArea.set(u.to ?? '(no area)', (byArea.get(u.to ?? '(no area)') ?? 0) + 1);
  for (const [area, n] of byArea) say(`left ${n} defect${n === 1 ? '' : 's'} for ${area}, which has no live ledger`);
  if (!done.moved.length && !done.skipped.length && !done.unplaced.length) say('nothing left behind');
  return done;
};
