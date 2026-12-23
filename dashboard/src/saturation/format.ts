import { percent as percentDisplay } from '@weasel-js/quantity';

/** `n` to `places` decimals with thousands separators, without the dollar sign. */
export const usdDigits = (n: number, places = 2): string => n.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });

/** Dollars to the cent (or to `places`), with thousands separators. */
export const usd = (n: number, places = 2): string => `$${usdDigits(n, places)}`;

/** Dollars to the cent, or a dash where there is no figure. */
export const usdOrDash = (n: number | null): string => (n === null ? '–' : usd(n));

/** An estimate to `places` decimals (one by default), or a dash where there is none yet. */
export const estimate = (n: number | null, places = 1): string => (n === null ? '–' : n.toFixed(places));

/** A chance as a percent to `places` decimals (one by default), or a dash. */
export const percent = (n: number | null, places = 1): string => (n === null ? '–' : `${(n * 100).toFixed(places)}%`);

/** A chance's `QuantityText` display: whole percent, its `%` set small and raised. */
export const WHOLE_PERCENT = percentDisplay({ places: 0, fixed: true });

const SEVERITY_RANK: Readonly<Record<string, number>> = { critical: 4, high: 3, medium: 2, low: 1 };

/** A severity's rank for sorting, highest first; an unknown or missing one ranks last. */
export const severityRank = (severity: string): number => SEVERITY_RANK[severity.toLowerCase()] ?? 0;

/** Occasions by source as prose: `claude 22, codex 1`. */
export const sourcesText = (sources: Readonly<Record<string, number>>): string =>
  Object.entries(sources).map(([source, n]) => `${source} ${n}`).join(', ');

/** Lines of code compactly: thousands to one decimal (`11.2k`), fewer as they are, or a dash where there is no count. */
export const linesText = (n: number | null | undefined): string =>
  (n == null ? '–' : n >= 1000 ? `${klocText(n)}k` : String(n));

/** The size the page shows for a ledger's area: its lines of code, or every line where no code count is served. */
export const sizeOf = (l: { readonly lines: number | null; readonly code?: number | null }): number | null => l.code ?? l.lines;

/** A line count in thousands to one place at any size (`0.4`, `2.1`), a dash for none: an area's size beside its name. */
export const klocText = (n: number | null | undefined): string => (n == null ? '–' : (n / 1000).toFixed(1));

/** How long before `now` an ISO time was, in its largest whole unit: `40s`, `12m`, `3h`, `4d`; a dash for none. */
export const ageText = (iso: string | null | undefined, now: number): string => {
  if (!iso) return '–';
  const seconds = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
};

/** {@link ageText} as a time ago: `just now` under a minute, else `12m ago`, `4d ago`; a dash for none. */
export const agoText = (iso: string | null | undefined, now: number): string => {
  if (!iso) return '–';
  return now - Date.parse(iso) < 60_000 ? 'just now' : `${ageText(iso, now)} ago`;
};
