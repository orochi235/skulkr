/**
 * What a defect's fix status reads as, and a ledger's headline counts from those: plain functions, no React or CSS, so
 * the dev server sums each ledger up with the same rules the page draws by (`summedListingOf`).
 */
import type { FixStage, FixStatus, FixStatusEntry, HeroCounts, ListedLedger, SaturationLedger } from './saturation.types';

/** What a defect's tile is colored by: its fix status, its stage while its batch is out (`fixing` where none was
 *  read), `merging` once it is fixed on a verified branch whose run has not landed, `waiting` before any run has
 *  touched it, `stale` for a fixer's `not a defect (no longer applies)` no ruling stands over. */
export type ShelfStatus = FixStatus | FixStage | 'waiting' | 'merging' | 'stale';

/** The one answer to what a defect's tile and chip show, from its shelf entry and the ledger's `landed` fix runs
 *  (`landedRunsOf`); with no `landed` given, a fix waiting to land reads `fixed`. */
export const shelfStatusOf = (entry: FixStatusEntry | undefined, landed: ReadonlySet<number> | null = null): ShelfStatus =>
  !entry ? 'waiting' : entry.status === 'fixing' ? entry.stage ?? 'fixing'
    : landed && entry.status === 'fixed' && entry.verified === true && entry.run !== null && !landed.has(entry.run) ? 'merging'
    : entry.status === 'not a defect' && !entry.ruled && entry.why?.startsWith('(no longer applies)') ? 'stale'
    : entry.status;

/** The fix runs that landed for a ledger, by number, its carried defects' runs on their former area included: a fix
 *  counts as done only once its run is on `main`. */
export const landedRunsOf = (ledger: { readonly fixLandings?: readonly { readonly run: number }[]; readonly carriedLandings?: readonly number[] }): ReadonlySet<number> =>
  new Set([...(ledger.fixLandings ?? []).map((f) => f.run), ...(ledger.carriedLandings ?? [])]);

/** Whether a defect's fix is done with: fixed on a verified branch whose run has landed (`landed`, `landedRunsOf`'s), ruled
 *  fixed outside a fix run, or fixed in the registry. A fix waiting to land leaves its defect open. */
export const isFixSettled = (entry: FixStatusEntry | undefined, registry: { readonly status: string } | null, landed: ReadonlySet<number>): boolean =>
  (entry?.status === 'fixed' && entry.branch !== null && entry.verified === true && entry.run !== null && landed.has(entry.run))
  || entry?.ruled?.ruling === 'fixed' || registry?.status === 'fixed';

/** Whether a defect waits on a person's decision rather than a fixer: set aside to ask (design-sized) with no ruling
 *  yet, or answered with a question. */
export const isDefectHeld = (fix: { readonly ask: readonly string[]; readonly statuses: Readonly<Record<string, FixStatusEntry>> } | null | undefined, id: string): boolean =>
  Boolean(fix && ((fix.ask.includes(id) && !fix.statuses[id]?.ruled) || fix.statuses[id]?.status === 'question'));

/** Whether a defect is closed: its fix settled, a verified run (or a ruling) calling it no defect or a duplicate, a
 *  ruling filing it elsewhere, or its registry line past `open`. */
export const isDefectClosed = (entry: FixStatusEntry | undefined, registry: { readonly status: string } | null, landed: ReadonlySet<number>): boolean =>
  isFixSettled(entry, registry, landed)
  || (entry?.verified === true && (entry.status === 'not a defect' || entry.status === 'duplicate'))
  || entry?.status === 'filed'
  || entry?.status === 'moved'
  || (registry !== null && registry.status !== 'open');

/** A ledger's headline counts: defects found, fixed (every closed one: settled by a fix, or closed without one, as stale,
 *  no defect, a duplicate or filed, Mike's ruling of 2026-12-02 for the statistics), of those closed without a fix
 *  (`ignored`), out in a fix batch now, fixed on a verified branch whose run has not landed (`merging`, still open),
 *  still open, open and waiting on a person's answer (`questions`, `isDefectHeld`), and the estimate of those no pass
 *  has found. */
export const heroCountsOf = (ledger: SaturationLedger): HeroCounts => {
  const statuses = ledger.fix?.statuses ?? {};
  const landed = landedRunsOf(ledger);
  let fixed = 0, fixing = 0, merging = 0, ignored = 0, questions = 0;
  for (const d of ledger.defects) {
    const at = statuses[d.id];
    if (isFixSettled(at, d.registry, landed)) fixed++;
    else if (isDefectClosed(at, d.registry, landed)) { fixed++; ignored++; }
    else if (at?.status === 'fixing') fixing++;
    else if (isDefectMerging(at, d.registry, landed)) merging++;
    if (!isDefectClosed(at, d.registry, landed) && isDefectHeld(ledger.fix, d.id)) questions++;
  }
  // Open until resolved: a defect out in a fix batch, or fixed on a branch not yet landed, is still open.
  return { found: ledger.distinct, fixed, fixing, merging, open: ledger.defects.length - fixed, ignored, questions, unseen: ledger.unseen };
};

/** Whether a defect's fix waits only on its run landing: fixed on a verified branch whose run is not on `main`. */
export const isDefectMerging = (entry: FixStatusEntry | undefined, registry: { readonly status: string } | null, landed: ReadonlySet<number>): boolean =>
  !isDefectClosed(entry, registry, landed) && shelfStatusOf(entry, landed) === 'merging';

/** Whether a listed ledger carries its defects, passes and fix shelf: one a live scour process holds does. */
export const isWhole = (ledger: ListedLedger): ledger is ListedLedger & SaturationLedger => 'defects' in ledger;

/** A ledger as the page's poll lists it: its counts and last fix run in place of its defects, passes and fix shelf,
 *  which a ledger a live scour process holds keeps. */
export const listedLedgerOf = (ledger: SaturationLedger): ListedLedger => {
  const listed = { ...ledger, counts: heroCountsOf(ledger), fixLastRun: ledger.fix?.lastRun ?? null };
  if (ledger.running) return listed;
  const summary: Partial<typeof listed> = { ...listed };
  delete summary.defects;
  delete summary.passes;
  delete summary.fix;
  return summary as ListedLedger;
};

/** Whether `d`'s sighting in `pass` is settled, as the delve chart grays it: its fix closed (`isDefectClosed`), or a spot
 *  or hand fix settled it after that pass; a sighting after a spot fix is a recurrence. */
export const settledAtFor = (ledger: SaturationLedger): ((d: SaturationLedger['defects'][number], pass: number) => boolean) => {
  const landed = landedRunsOf(ledger);
  const after = new Map((ledger.spotFixes ?? []).map((f) => [f.id, f.after]));
  return (d, pass) => isDefectClosed(ledger.fix?.statuses[d.id], d.registry, landed) || (after.get(d.id) ?? 0) >= pass;
};

/** A delve's found count: the defects with a sighting no fix has settled, so a ledger whose every defect is fixed has
 *  found none since. */
export const unsettledFoundOf = (ledger: SaturationLedger): number => {
  const settledAt = settledAtFor(ledger);
  return ledger.defects.filter((d) => d.seenAt.some((pass) => !settledAt(d, pass))).length;
};
