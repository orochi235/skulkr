import { joinSegment, segmentLabelOf, segmentsOf } from '@dash/audits/areaTree';
import type { ListedLedger } from './saturation.types';

/** One row of the ledger tree: a run of an area id's dotted parts, the ledgers there, and the totals beneath it. */
export interface LedgerTreeNode {
  /** The area id up to this row. */
  readonly id: string;
  readonly label: string;
  /** The ledger this row stands for, if any. */
  readonly ledger: ListedLedger | null;
  /** Whether this row is an area of the partition, with a ledger or without. */
  readonly area: boolean;
  /** How many ledgers this row and the rows beneath it hold. */
  readonly ledgers: number;
  /** How many areas the rows beneath it are, at any depth. */
  readonly within: number;
  readonly children: readonly LedgerTreeNode[];
  /** Distinct defects in this row's ledger and every ledger beneath it. */
  readonly defects: number;
  /** Of them, those still open and those fixed (`HeroCounts`), over the same ledgers. */
  readonly open: number;
  readonly fixed: number;
  /** Their estimated unseen defects, summed over those that have an estimate; null where none does. */
  readonly unseen: number | null;
  readonly costUsd: number;
}

interface Draft {
  id: string | null;
  ledger: ListedLedger | null;
  area: boolean;
  kids: Map<string, Draft>;
}

const draft = (): Draft => ({ id: null, ledger: null, area: false, kids: new Map() });

const addUnseen = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b);

const finish = (path: string, label: string, d: Draft): LedgerTreeNode => {
  const kids = [...d.kids].sort(([a], [b]) => a.localeCompare(b)).map(([part, k]) => finish(joinSegment(path, part), segmentLabelOf(part), k));
  const children = kids;
  // A row that is no area and has one row beneath it says nothing: it merges into that row.
  if (!d.ledger && !d.area && kids.length === 1) {
    const [only] = kids;
    return { ...only!, label: `${label}.${only!.label}` };
  }
  return {
    id: d.id ?? path, label, ledger: d.ledger, area: d.area || d.ledger !== null, children,
    ledgers: (d.ledger ? 1 : 0) + children.reduce((n, c) => n + c.ledgers, 0),
    within: children.reduce((n, c) => n + (c.area ? 1 : 0) + c.within, 0),
    defects: (d.ledger?.distinct ?? 0) + children.reduce((n, c) => n + c.defects, 0),
    open: (d.ledger?.counts.open ?? 0) + children.reduce((n, c) => n + c.open, 0),
    fixed: (d.ledger?.counts.fixed ?? 0) + children.reduce((n, c) => n + c.fixed, 0),
    unseen: children.reduce((n, c) => addUnseen(n, c.unseen), d.ledger?.unseen ?? null),
    costUsd: (d.ledger?.costUsd ?? 0) + children.reduce((n, c) => n + c.costUsd, 0),
  };
};

/**
 * The ledgers as a tree by their areas' dotted parts (of each one's name, by `nameOf`, the row keeping its id), with a
 * row as well for each of `areas` that has no ledger. A
 * set-aside ledger has no row: its defects are its parts' now (docs/scour.md "Subareas").
 */
export function ledgerTreeOf(ledgers: readonly ListedLedger[], areas: readonly string[] = [], nameOf: (id: string) => string = (id) => id): readonly LedgerTreeNode[] {
  const root = draft();
  const reach = (area: string) => {
    let at = root;
    for (const part of segmentsOf(nameOf(area))) {
      if (!at.kids.has(part)) at.kids.set(part, draft());
      at = at.kids.get(part)!;
    }
    at.id = area;
    return at;
  };
  for (const area of areas) reach(area).area = true;
  for (const l of ledgers) if (l.id === l.area) reach(l.area).ledger = l;
  return [...root.kids].sort(([a], [b]) => a.localeCompare(b)).map(([part, d]) => finish(part, part, d));
}

/** The ids of the rows above `id`, for opening the tree down to it. */
export function ancestorIdsOf(nodes: readonly LedgerTreeNode[], id: string): string[] {
  for (const n of nodes) {
    if (n.id === id) return [];
    const below = ancestorIdsOf(n.children, id);
    if (below.length || n.children.some((c) => c.id === id)) return [n.id, ...below];
  }
  return [];
}
