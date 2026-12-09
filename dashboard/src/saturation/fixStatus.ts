/**
 * What a defect's fix status reads as, and a ledger's headline counts from those: plain functions, no React or CSS, so
 * the dev server sums each ledger up with the same rules the page draws by (`summedListingOf`).
 */
import type { FixStage, FixStatus, FixStatusEntry, HeroCounts, ListedLedger, SaturationLedger } from './saturation.types';

/** What a defect's tile is colored by: its fix status, its stage while its batch is out (`fixing` where none was
 *  read), `merging` once it is fixed on a verified branch whose run has not landed, `waiting` before any run has
 *  touched it, `stale` for a fixer's `not a defect (no longer applies)` no ruling stands over, `declined` for a
 *  registry line a fixer's `not fixed` closed. */
export type ShelfStatus = FixStatus | FixStage | 'waiting' | 'merging' | 'stale' | 'declined';

/** Where one defect stands, decided once (`defectStatesOf`) for every view: its tile, and whether it is closed, closed by a
 *  fix, waiting only on its run landing, out in a live fix batch, or open on a person's answer. */
export interface DefectState {
  readonly tile: ShelfStatus;
  /** Fixed on a verified branch whose run landed, ruled fixed, or fixed in the registry. */
  readonly settled: boolean;
  /** Settled, or closed without a fix: no defect or a duplicate by a verified run or a ruling, filed, moved, or a registry
   *  line past `open` and `question`. */
  readonly closed: boolean;
  /** Open, fixed on a verified branch whose run is not on `main`. */
  readonly merging: boolean;
  /** Open, out in a fix batch now. */
  readonly fixing: boolean;
  /** Open, waiting on a person: set aside to ask with no ruling yet, or answered with a question. */
  readonly held: boolean;
}

/** The defects' states of a ledger by id (`defectStatesOf`); `stateAt` answers for an id it lacks. */
export type DefectStates = ReadonlyMap<string, DefectState>;

/** What a ledger needs for its defects' states. */
export interface StateSource {
  readonly fix?: { readonly ask: readonly string[]; readonly statuses: Readonly<Record<string, FixStatusEntry>> } | null;
  readonly defects: readonly { readonly id: string; readonly registry: { readonly status: string } | null }[];
  readonly fixLandings?: readonly { readonly run: number }[];
  readonly carriedLandings?: readonly number[];
}

/** The fix runs that landed for a ledger, by number, its carried defects' runs on their former area included: a fix
 *  counts as done only once its run is on `main`. */
export const landedRunsOf = (ledger: Pick<StateSource, 'fixLandings' | 'carriedLandings'>): ReadonlySet<number> =>
  new Set([...(ledger.fixLandings ?? []).map((f) => f.run), ...(ledger.carriedLandings ?? [])]);

/** Registry statuses that leave a defect open: `question` waits on a person, as the fix run's own question does. */
const OPEN_IN_REGISTRY: ReadonlySet<string> = new Set(['open', 'question']);

/** A closing registry status's tile, where the defect's own fix entry does not close it. */
const REGISTRY_TILE: Readonly<Record<string, ShelfStatus>> = { fixed: 'fixed', dismissed: 'not a defect', duplicate: 'duplicate', declined: 'declined', filed: 'filed', moved: 'moved' };

/** A fix entry's own tile, before the registry or a landing has a say. */
const entryTileOf = (entry: FixStatusEntry): ShelfStatus =>
  entry.status === 'fixing' ? entry.stage ?? 'fixing'
    : entry.status === 'not a defect' && !entry.ruled && entry.why?.startsWith('(no longer applies)') ? 'stale'
    : entry.status === 'fixed' && entry.verified === false ? 'not fixed'
    : entry.status;

/** One defect's state, from its fix entry, its registry line, the ledger's ask list, and its landed runs. */
export const defectStateFor = (entry: FixStatusEntry | undefined, registry: { readonly status: string } | null, ask: readonly string[], id: string, landed: ReadonlySet<number>): DefectState => {
  const verifiedFix = entry?.status === 'fixed' && entry.verified === true && entry.run !== null;
  const settled = (verifiedFix && entry.branch !== null && landed.has(entry.run!)) || entry?.ruled?.ruling === 'fixed' || registry?.status === 'fixed';
  const entryCloses = (entry?.verified === true && (entry.status === 'not a defect' || entry.status === 'duplicate')) || entry?.status === 'filed' || entry?.status === 'moved';
  const registryCloses = registry !== null && !OPEN_IN_REGISTRY.has(registry.status);
  const closed = settled || entryCloses || registryCloses;
  const merging = !closed && verifiedFix && !landed.has(entry.run!);
  const fixing = !closed && entry?.status === 'fixing';
  const held = !closed && ((ask.includes(id) && !entry?.ruled) || entry?.status === 'question' || registry?.status === 'question');
  const tile: ShelfStatus = settled ? 'fixed'
    : entryCloses ? entryTileOf(entry!)
    : registryCloses ? REGISTRY_TILE[registry.status] ?? 'filed'
    : merging ? 'merging'
    : entry ? entryTileOf(entry)
    : 'waiting';
  return { tile, settled, closed, merging, fixing, held };
};

/** Every defect's state in a ledger, by id: its defects', every fix entry's, and every one set aside to ask, the
 *  ledger's landed runs deciding `merging` (`landed`, `landedRunsOf`'s unless given). The one answer every count, tile,
 *  chip and chart reads. */
export const defectStatesOf = (ledger: StateSource, landed: ReadonlySet<number> = landedRunsOf(ledger)): DefectStates => {
  const statuses = ledger.fix?.statuses ?? {};
  const ask = ledger.fix?.ask ?? [];
  const registry = new Map(ledger.defects.map((d) => [d.id, d.registry]));
  const ids = new Set([...ledger.defects.map((d) => d.id), ...Object.keys(statuses), ...ask]);
  return new Map([...ids].map((id) => [id, defectStateFor(statuses[id], registry.get(id) ?? null, ask, id, landed)]));
};

const WAITING: DefectState = { tile: 'waiting', settled: false, closed: false, merging: false, fixing: false, held: false };

/** Defect `id`'s state in `states`: one no run, ruling or registry line has touched waits. */
export const stateAt = (states: DefectStates, id: string): DefectState => states.get(id) ?? WAITING;

/** The tallies of defects `ids`: closed (every closed one, Mike's ruling of 2026-12-02 for the statistics, as `fixed`),
 *  of those closed without a fix (`ignored`), out in a fix batch, merging, and held on a person's answer. */
export const stateCountsOf = (states: DefectStates, ids: readonly string[]) => {
  let fixed = 0, fixing = 0, merging = 0, ignored = 0, questions = 0;
  for (const id of ids) {
    const st = stateAt(states, id);
    if (st.closed) { fixed++; if (!st.settled) ignored++; }
    if (st.fixing) fixing++;
    if (st.merging) merging++;
    if (st.held) questions++;
  }
  return { fixed, fixing, merging, open: ids.length - fixed, ignored, questions };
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

/** A ledger's headline counts (`stateCountsOf` over every defect), with the defects found and the estimate of those no
 *  pass has found. */
export const heroCountsOf = (ledger: SaturationLedger, states: DefectStates = defectStatesOf(ledger)): HeroCounts =>
  ({ found: ledger.distinct, ...stateCountsOf(states, ledger.defects.map((d) => d.id)), unseen: ledger.unseen });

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

/** Whether `d`'s sighting in `pass` is settled, as the delve chart grays it: its fix closed (`DefectState.closed`), or a spot
 *  or hand fix settled it after that pass; a sighting after a spot fix is a recurrence. */
export const settledAtFor = (ledger: SaturationLedger): ((d: SaturationLedger['defects'][number], pass: number) => boolean) => {
  const states = defectStatesOf(ledger);
  const after = new Map((ledger.spotFixes ?? []).map((f) => [f.id, f.after]));
  return (d, pass) => stateAt(states, d.id).closed || (after.get(d.id) ?? 0) >= pass;
};

/** A delve's found count: the defects with a sighting no fix has settled, so a ledger whose every defect is fixed has
 *  found none since. */
export const unsettledFoundOf = (ledger: SaturationLedger): number => {
  const settledAt = settledAtFor(ledger);
  return ledger.defects.filter((d) => d.seenAt.some((pass) => !settledAt(d, pass))).length;
};
