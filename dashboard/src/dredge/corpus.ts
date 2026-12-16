import type { SaturationLedger } from '@dash/saturation/saturation.types';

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
}

/** The corpus of `ledgers`' defects, each joined to its registry line's category and triage in `categories`. A defect is
 *  closed where its served state says so, else open. */
export const corpusRowsOf = (ledgers: readonly SaturationLedger[], categories: CategoryList | null): CorpusRow[] =>
  ledgers.flatMap((l) => l.defects.map((d): CorpusRow => {
    const line = d.registry ? categories?.byId[d.registry.id] : undefined;
    const state = l.states?.[d.id];
    return {
      key: `${l.id}/${d.id}`, area: l.area, id: d.id, claim: d.claim, where: d.where, severity: d.severity, sightings: d.sightings,
      state: state?.state === 'closed' ? 'closed' : 'open', reason: state?.state === 'closed' ? state.reason : null,
      category: line?.category ?? UNCATEGORIZED, registry: d.registry?.id ?? null,
      cause: line?.cause ?? null, scenario: line?.scenario ?? null, size: line?.size ?? null,
    };
  }));

/** What the corpus is narrowed to: categories, severities and areas (none of a kind: every one), and a state. */
export interface CorpusFilter {
  readonly categories: readonly string[];
  readonly severities: readonly string[];
  readonly areas: readonly string[];
  readonly state: CorpusState | 'all';
}

export const NO_FILTER: CorpusFilter = { categories: [], severities: [], areas: [], state: 'all' };

/** `rows` narrowed by `filter`, leaving out the kinds named in `skip` so a facet's own counts ignore its own choice. */
export const filteredRows = (rows: readonly CorpusRow[], filter: CorpusFilter, skip: readonly ('categories' | 'severities' | 'areas' | 'state')[] = []): CorpusRow[] => {
  const has = (kind: 'categories' | 'severities' | 'areas', value: string) => skip.includes(kind) || filter[kind].length === 0 || filter[kind].includes(value);
  return rows.filter((r) => has('categories', r.category) && has('severities', r.severity) && has('areas', r.area) && (skip.includes('state') || filter.state === 'all' || r.state === filter.state));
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
