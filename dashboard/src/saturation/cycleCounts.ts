import { cycleLabelsOf, cyclesOf } from './Cycles';
import type { ListedLedger, ScourHistoryRow } from './saturation.types';

/** How many cycles each area has been through, numbered as its Cycles table numbers them (`cycleLabelsOf`: full fix
 *  runs, a stretch a spot fix ended lettered within its cycle, an unfinished last cycle counted), by area. `rows` is the
 *  history; each area's rows are taken from an index rather than the whole history once per area. */
export const cycleCountsOf = (rows: readonly ScourHistoryRow[], ledgers: readonly Pick<ListedLedger, 'id' | 'area' | 'carriedFrom'>[]): ReadonlyMap<string, number> => {
  const byArea = new Map<string, ScourHistoryRow[]>();
  const add = (id: string | null | undefined, r: ScourHistoryRow) => {
    if (!id) return;
    const list = byArea.get(id);
    if (list) {
      if (list.at(-1) !== r) list.push(r);
    } else byArea.set(id, [r]);
  };
  for (const r of rows) {
    add(r.area ?? r.ledger, r);
    if (r.kind === 'fix') for (const a of r.areas ?? []) add(a, r);
  }
  const counts = new Map<string, number>();
  for (const l of ledgers) {
    if (l.id !== l.area) continue;
    const from = l.carriedFrom ?? null;
    const own = byArea.get(l.area) ?? [];
    const mine = from === null ? own : [...new Set([...own, ...(byArea.get(from) ?? [])])];
    const label = cycleLabelsOf(cyclesOf(mine, l.area, from)).at(-1);
    counts.set(l.area, label === undefined ? 0 : Number.parseInt(label, 10));
  }
  return counts;
};
