import { useMemo, type ReactNode } from 'react';
import { QuantityText } from '@weasel-js/ui/components/QuantityText';
import { useDashPref } from '@dash/audits/dashPrefs';
import { rampAt } from '@dash/audits/heat';
import { metricScaleOf, type HeatMetric } from '@dash/audits/heatMetrics';
import { metricStopsFor, SCHEME_RAMPS, type HeatScheme, type HeatStops } from '@dash/audits/heatSchemes';
import { estimate, usd, WHOLE_PERCENT } from './format';
import type { ListedLedger } from './saturation.types';
import s from './ScourQueue.module.css';

/** A metric the fix queue's last column can show: its word, its value for a ledger, how that value reads, and the map
 *  metric (`heat`) whose ramp colors its cells, a share taken as that metric's percent. */
interface Metric { readonly id: string; readonly label: string; readonly of: (l: ListedLedger) => number | null; readonly show: (n: number) => ReactNode; readonly heat?: Exclude<HeatMetric, 'left'> }

const share = (n: number) => <QuantityText value={n} display={WHOLE_PERCENT} />;
const whole = (n: number) => n.toLocaleString('en-US');

/** The metrics, saturation first: the share of Chao2's estimate of its defects an area's reviews have found. */
export const FIX_METRICS: readonly Metric[] = [
  { id: 'saturation', label: 'Saturation', of: (l) => (l.total ? Math.min(1, l.distinct / l.total) : null), show: share, heat: 'saturation' },
  { id: 'chance', label: 'Chance', of: (l) => l.nextNew, show: share },
  { id: 'left', label: 'Left', of: (l) => l.unseen, show: (n) => estimate(n, 0) },
  { id: 'next', label: 'Next $', of: (l) => l.nextUsd, show: (n) => usd(n) },
  { id: 'spent', label: 'Spent', of: (l) => l.costUsd, show: (n) => usd(n, 0) },
  { id: 'passes', label: 'Passes', of: (l) => l.occasions, show: whole },
  { id: 'lines', label: 'Lines', of: (l) => l.lines, show: whole },
  { id: 'found', label: 'Found', of: (l) => l.distinct, show: whole },
];

export const DEFAULT_FIX_METRIC = 'saturation';

/** A stored metric id, when it is one. */
export const readFixMetric = (stored: string): string | undefined => (FIX_METRICS.some((m) => m.id === stored) ? stored : undefined);

const metricAt = (id: string): Metric => FIX_METRICS.find((m) => m.id === id) ?? FIX_METRICS[0]!;

/** `id`'s value for `ledger`, null where it has none. */
export const fixMetricOf = (id: string, ledger: ListedLedger | undefined): number | null => (ledger ? metricAt(id).of(ledger) : null);

/** `id`'s value for `ledger` as its cell shows it, a dash where it has none. */
export const fixMetricText = (id: string, ledger: ListedLedger | undefined): ReactNode => {
  const n = fixMetricOf(id, ledger);
  return n === null ? '–' : metricAt(id).show(n);
};

/** Each ledger's cell color for metric `id`: the color the map gives its value on its `heat` metric's ramp, scale,
 *  chosen scheme and inversion; null for every ledger when the metric has no ramp. */
export function useFixMetricColor(id: string, ledgers: readonly ListedLedger[]): (ledger: ListedLedger | undefined) => string | null {
  const metric = metricAt(id);
  const heat = metric.heat ?? 'saturation';
  const [scheme] = useDashPref(`map.schemes.${heat}`) as [HeatScheme, unknown];
  const [invert] = useDashPref('map.invert');
  return useMemo(() => {
    if (!metric.heat) return () => null;
    const values = new Map(ledgers.map((l) => [l.id, percentOf(metric.of(l))]));
    const scale = metricScaleOf(heat, values);
    const stops = metricStopsFor(scheme, SCHEME_RAMPS.thermal as HeatStops, invert);
    return (ledger: ListedLedger | undefined) => {
      const v = ledger ? percentOf(metric.of(ledger)) : null;
      return v === null ? null : rampAt(stops, scale.at(v));
    };
  }, [metric, heat, scheme, invert, ledgers]);
}

const percentOf = (share: number | null): number | null => (share === null ? null : share * 100);

/** The metric column's head: a menu of the metrics. */
export function FixMetricHead({ metric, onMetric }: { metric: string; onMetric: (id: string) => void }) {
  return (
    <select className={s.metricHead} aria-label="Fix queue metric" value={metric} onChange={(e) => onMetric(e.target.value)}>
      {FIX_METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
    </select>
  );
}
