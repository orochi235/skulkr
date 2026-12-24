/**
 * The page's reading of the defect states the server serves (`src/defectState.mjs`), and a ledger's headline counts from
 * its served tally: plain functions, no React or CSS, so the dev server sums each ledger up as the page reads it
 * (`listedLedgerOf`).
 */
import type { ShelfStatus, DefectState, DefectTally, FixStatusEntry, HeroCounts, ListedLedger, SaturationLedger } from './saturation.types';

export type { DefectState, ShelfStatus } from './saturation.types';

/** A ledger's defects' served states by id (`statesOf`); `stateAt` answers for an id it lacks. */
export type DefectStates = ReadonlyMap<string, DefectState>;

const NO_STATES: DefectStates = new Map();
const read = new WeakMap<object, DefectStates>();

/** A ledger's served states as a map, read once per served object; none for a set-aside ledger or one listed without them. */
export const statesOf = (ledger: { readonly states?: Readonly<Record<string, DefectState>> | null }): DefectStates => {
  const served = ledger.states;
  if (!served) return NO_STATES;
  if (!read.has(served)) read.set(served, new Map(Object.entries(served)));
  return read.get(served)!;
};

const WAITING: DefectState = { state: 'open', reason: null, run: null, tile: 'waiting' };

/** Defect `id`'s state in `states`: one no run, ruling or registry line has touched waits. */
export const stateAt = (states: DefectStates, id: string): DefectState => states.get(id) ?? WAITING;

/** What the original of duplicate `id` is colored by, following a duplicate of a duplicate; null where `id` is drawn as
 *  no duplicate, or its original is not known. */
export const originalTileOf = (statuses: Readonly<Record<string, FixStatusEntry>> | undefined, states: DefectStates, id: string): ShelfStatus | null => {
  if (stateAt(states, id).tile !== 'duplicate') return null;
  const seen = new Set<string>();
  for (let at: string | undefined = id; at && !seen.has(at); at = statuses?.[at]?.of) {
    const { tile } = stateAt(states, at);
    if (tile !== 'duplicate') return tile;
    seen.add(at);
  }
  return null;
};

/** Whether a state is fixed on a verified branch not yet on `main`: `fixed`, or `landing` while its run lands. */
export const isUnlanded = (st: DefectState): boolean => st.state === 'fixed' || st.state === 'landing';

const NO_TALLY: DefectTally = { open: 0, fixing: 0, fixed: 0, landing: 0, closed: 0, question: 0, closedBy: {} };

/** A served tally as the page counts it (`HeroCounts` but found and unseen): the one projection the queue, the hero and
 *  the map read. */
export const countsOfTally = (tally: DefectTally | null | undefined): Omit<HeroCounts, 'found' | 'unseen'> => {
  const t = tally ?? NO_TALLY;
  return { open: t.open + t.question - (t.folded ?? 0), ...(t.folded ? { folded: t.folded } : {}), questions: t.question, fixing: t.fixing, unlanded: t.fixed + t.landing, closed: t.closed, closedBy: t.closedBy };
};

/** The defects of a ledger's fix plan: its batches' in order; then those its last run gave a verdict that the plan no
 *  longer names, since the verdict closed them, though the run's own batches did (`ran`); then those it gave a verdict
 *  that neither names (`extra`), as a guided group's fixer fixing past its batch does. */
export const planIdsOf = (shelf: { readonly batches: readonly { readonly defects: readonly { readonly id: string }[] }[]; readonly statuses: Readonly<Record<string, FixStatusEntry>>; readonly lastRun?: { readonly n: number; readonly ids?: readonly string[] } | null }) => {
  const batched = shelf.batches.flatMap((b) => b.defects.map((d) => d.id));
  const inPlan = new Set(batched);
  const run = shelf.lastRun?.n;
  const handed = new Set(shelf.lastRun?.ids ?? []);
  const verdicts = run === undefined ? [] : Object.entries(shelf.statuses).filter(([id, e]) => e.run === run && !inPlan.has(id)).map(([id]) => id);
  const ran = verdicts.filter((id) => handed.has(id));
  const extra = verdicts.filter((id) => !handed.has(id));
  return { batched, ran, extra, all: [...batched, ...ran, ...extra] };
};

/** A ledger's headline counts: its served tally's (`countsOfTally`), with the defects found and the estimate of those
 *  no pass has found. */
export const heroCountsOf = (ledger: Pick<SaturationLedger, 'distinct' | 'unseen' | 'tally'>): HeroCounts =>
  ({ found: ledger.distinct, ...countsOfTally(ledger.tally), unseen: ledger.unseen });

/** Whether a listed ledger carries its defects, passes and fix shelf: one a live scour process holds does. */
export const isWhole = (ledger: ListedLedger): ledger is ListedLedger & SaturationLedger => 'defects' in ledger;

/** A ledger as the page's poll lists it: its counts and last fix run in place of its defects, passes, fix shelf and
 *  states, which a ledger a live scour process holds keeps. */
export const listedLedgerOf = (ledger: SaturationLedger): ListedLedger => {
  const listed = { ...ledger, counts: heroCountsOf(ledger), fixLastRun: ledger.fix?.lastRun ?? null };
  if (ledger.running) return listed;
  const summary: Partial<typeof listed> = { ...listed };
  delete summary.defects;
  delete summary.passes;
  delete summary.fix;
  delete summary.states;
  return summary as ListedLedger;
};

/** Whether `d`'s sighting in `pass` is settled, as the delve chart grays it: its state closed, or a spot or hand fix
 *  settled it after that pass; a sighting after a spot fix is a recurrence. */
export const settledAtFor = (ledger: SaturationLedger): ((d: SaturationLedger['defects'][number], pass: number) => boolean) => {
  const states = statesOf(ledger);
  const after = new Map((ledger.spotFixes ?? []).map((f) => [f.id, f.after]));
  return (d, pass) => stateAt(states, d.id).state === 'closed' || (after.get(d.id) ?? 0) >= pass;
};

/** A delve's found count: the defects with a sighting no fix has settled, so a ledger whose every defect is fixed has
 *  found none since. */
export const unsettledFoundOf = (ledger: SaturationLedger): number => {
  const settledAt = settledAtFor(ledger);
  return ledger.defects.filter((d) => d.seenAt.some((pass) => !settledAt(d, pass))).length;
};

/** Defect `id` of area `area` as a card over several areas names it, since ids repeat across areas: `<area> <id>`. */
export const tileIdOf = (area: string, id: string): string => `${area} ${id}`;

/** The ledger and defect a tile named `<area> <id>` (`tileIdOf`) stands for; null for a tile still to do, or an area whose
 *  whole ledger has not arrived. */
export const tileDefectOf = (ledgers: readonly SaturationLedger[], tile: string | null): { ledger: SaturationLedger; id: string } | null => {
  const [area, id] = tile?.split(' ') ?? [];
  const ledger = ledgers.find((l) => l.id === area);
  return ledger && id ? { ledger, id } : null;
};
