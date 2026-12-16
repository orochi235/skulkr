import type { SaturationDefect, SaturationLedger } from '@dash/saturation/saturation.types';

/** `skulkr categorize --json`: the taxonomy, and by registry id each defect's category (null until `skulkr categorize`
 *  reads it) and its triage. */
export interface CategoryList {
  readonly version: number;
  readonly taxonomy: readonly { readonly id: string; readonly what: string }[];
  readonly byId: Readonly<Record<string, { readonly category: string | null; readonly cause: string | null; readonly scenario: string | null; readonly size: string | null }>>;
  readonly uncategorized: number;
}

/** What a defect not yet in the registry, or one `skulkr categorize` has not read, is filed under. */
export const UNCATEGORIZED = 'uncategorized';

/** Whether a defect is still to fix or done with, as the Scour page's served states say. */
export type CorpusState = 'open' | 'closed';

/** One defect of the corpus: its area's ledger, its own figures, its category and its triage. */
export interface CorpusRow {
  readonly key: string;
  readonly area: string;
  readonly id: string;
  readonly claim: string;
  readonly where: string;
  readonly severity: string;
  readonly sightings: number;
  readonly state: CorpusState;
  /** Why it is closed, where it is (`landed`, `dismissed`, …), from its served state. */
  readonly reason: string | null;
  readonly category: string;
  readonly registry: string | null;
  readonly cause: string | null;
  readonly scenario: string | null;
  readonly size: string | null;
  /** When a pass first sighted it, in ms: its own ledger's, or for a carried defect its donor's where that ledger is
   *  at hand; null where neither is. */
  readonly foundAt: number | null;
  /** When it closed, in ms (its registry line's date), for a closed defect; null for an open one, one closed by a move
   *  (its receiver holds it now), or one whose closing has no date yet. */
  readonly closedAt: number | null;
}

/** The time a pass of `ledger` first sighted `d`, following a carry back to its donor in `byArea` as far as one is
 *  there; null where the trail ends without a dated pass. */
export const foundAtOf = (ledger: SaturationLedger, d: SaturationDefect, byArea: ReadonlyMap<string, SaturationLedger>, depth = 0): number | null => {
  const at = (l: SaturationLedger, n: number | null | undefined) => {
    const iso = n == null ? null : l.passes.find((p) => p.n === n)?.at;
    return iso ? Date.parse(iso) : null;
  };
  const own = at(ledger, d.firstOccasion);
  if (own !== null || !d.carried || depth > 8) return own;
  const donor = byArea.get(d.carried.area);
  if (!donor) return null;
  const was = donor.defects.find((x) => x.id === d.carried!.id);
  return was ? foundAtOf(donor, was, byArea, depth + 1) ?? at(donor, d.carried.firstSeen) : at(donor, d.carried.firstSeen);
};

/** The corpus of `ledgers`' defects, each joined to its registry line's category and triage in `categories`. A defect is
 *  closed where its served state says so, else open. `donors` are other ledgers a carried defect's first sighting is
 *  looked up in. */
export const corpusRowsOf = (ledgers: readonly SaturationLedger[], categories: CategoryList | null, donors: readonly SaturationLedger[] = []): CorpusRow[] => {
  const byArea = new Map([...donors, ...ledgers].filter((l) => l.id === l.area).map((l) => [l.area, l]));
  return ledgers.flatMap((l) => l.defects.map((d): CorpusRow => {
    const line = d.registry ? categories?.byId[d.registry.id] : undefined;
    const state = l.states?.[d.id];
    const closed = state?.state === 'closed';
    return {
      key: `${l.id}/${d.id}`, area: l.area, id: d.id, claim: d.claim, where: d.where, severity: d.severity, sightings: d.sightings,
      state: state?.state === 'closed' ? 'closed' : 'open', reason: state?.state === 'closed' ? state.reason : null,
      category: line?.category ?? UNCATEGORIZED, registry: d.registry?.id ?? null,
      cause: line?.cause ?? null, scenario: line?.scenario ?? null, size: line?.size ?? null,
      foundAt: foundAtOf(l, d, byArea),
      closedAt: closed && state.reason !== 'moved' && d.registry?.date ? Date.parse(d.registry.date) : null,
    };
  }));
};

/** Which date a time range and the timeline go by: a defect's first sighting or its closing. */
export type TimelineMode = 'found' | 'closed';

/** A row's date as `mode` reads it. */
export const dateOf = (r: CorpusRow, mode: TimelineMode): number | null => (mode === 'found' ? r.foundAt : r.closedAt);

/** A span of time, in ms, both ends in it, over the date `mode` names. */
export interface TimeRange {
  readonly mode: TimelineMode;
  readonly from: number;
  readonly to: number;
}

/** What the corpus is narrowed to: categories, severities and areas (none of a kind: every one), a state, and a time
 *  range (none: all time; a row without the range's date falls outside it). */
export interface CorpusFilter {
  readonly categories: readonly string[];
  readonly severities: readonly string[];
  readonly areas: readonly string[];
  readonly state: CorpusState | 'all';
  readonly range: TimeRange | null;
}

export const NO_FILTER: CorpusFilter = { categories: [], severities: [], areas: [], state: 'all', range: null };

type Facet = 'categories' | 'severities' | 'areas' | 'state' | 'range';

const inRange = (r: CorpusRow, range: TimeRange): boolean => {
  const at = dateOf(r, range.mode);
  return at !== null && at >= range.from && at <= range.to;
};

/** `rows` narrowed by `filter`, leaving out the kinds named in `skip` so a facet's own counts ignore its own choice. */
export const filteredRows = (rows: readonly CorpusRow[], filter: CorpusFilter, skip: readonly Facet[] = []): CorpusRow[] => {
  const has = (kind: 'categories' | 'severities' | 'areas', value: string) => skip.includes(kind) || filter[kind].length === 0 || filter[kind].includes(value);
  return rows.filter((r) => has('categories', r.category) && has('severities', r.severity) && has('areas', r.area)
    && (skip.includes('state') || filter.state === 'all' || r.state === filter.state)
    && (skip.includes('range') || filter.range === null || inRange(r, filter.range)));
};

/** `rows` counted by `keyOf`, open and closed apart, most first, ties by name. */
export const tallyBy = (rows: readonly CorpusRow[], keyOf: (r: CorpusRow) => string): { key: string; open: number; closed: number; total: number }[] => {
  const by = new Map<string, { open: number; closed: number }>();
  for (const r of rows) {
    const k = keyOf(r);
    const t = by.get(k) ?? { open: 0, closed: 0 };
    t[r.state]++;
    by.set(k, t);
  }
  return [...by].map(([key, t]) => ({ key, ...t, total: t.open + t.closed })).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
};

/** `list` with `value` added, or taken out where it is in it already. */
export const toggled = (list: readonly string[], value: string): string[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** The severities in the order they read, worst first, then any other alphabetically. */
const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low'];
export const severityRank = (s: string): number => {
  const i = SEVERITY_ORDER.indexOf(s);
  return i < 0 ? SEVERITY_ORDER.length : i;
};
