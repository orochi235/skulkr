import { useMemo, type ReactNode } from 'react';
import { QuantityText } from '@weasel-js/ui/components/QuantityText';
import { useDashPref } from '@dash/audits/dashPrefs';
import { rampAt } from '@dash/audits/heat';
import { metricScaleOf, saturationOf, type HeatMetric } from '@dash/audits/heatMetrics';
import { metricStopsFor, SCHEME_RAMPS, type HeatScheme, type HeatStops } from '@dash/audits/heatSchemes';
import { estimate, usd, WHOLE_PERCENT } from './format';
import { nextNewFigureClassOf } from './LedgerHero';
import type { QueueColumn } from './QueueRows';
import { SaturatedGlyph } from './SaturatedGlyph';
import type { ListedLedger } from './saturation.types';
import s from './ScourQueue.module.css';

/** A metric a queue's last column can show: its word, its value for a ledger, how that value reads, the map metric
 *  (`heat`) whose ramp colors its cells, a share taken as that metric's percent, the class a cell takes where no
 *  ramp colors it (`tone`), and the mark its column's head shows in place of the word. */
interface Metric {
  readonly id: string; readonly label: string; readonly of: (l: ListedLedger) => number | null; readonly show: (n: number) => ReactNode;
  readonly heat?: Exclude<HeatMetric, 'left'>; readonly tone?: (l: ListedLedger) => string; readonly mark?: ReactNode;
}

const saturationShareOf = (l: ListedLedger): number | null => {
  const percent = saturationOf({ ...l, open: l.counts.open, limitUsd: l.limit.usd, goingUsd: l.limit.goingUsd });
  return percent === null ? null : percent / 100;
};

const share = (n: number) => <QuantityText value={n} display={WHOLE_PERCENT} />;
const whole = (n: number) => n.toLocaleString('en-US');

/** The metrics, saturation first: how spent an area's scour is, as the map reads it (`saturationOf`), as a share. */
export const QUEUE_METRICS: readonly Metric[] = [
  { id: 'saturation', label: 'Saturation', of: (l) => saturationShareOf(l), show: share, heat: 'saturation', mark: <SaturatedGlyph size={12} /> },
  { id: 'chance', label: 'Chance', of: (l) => l.nextNew, show: share, tone: nextNewFigureClassOf },
  { id: 'yield', label: 'Yield', of: (l) => l.nextYield ?? null, show: (n) => estimate(n, 1), tone: () => s.left! },
  { id: 'left', label: 'Left', of: (l) => l.unseen, show: (n) => estimate(n, 0), tone: () => s.left! },
  { id: 'next', label: 'Next $', of: (l) => l.nextUsd, show: (n) => usd(n) },
  { id: 'spent', label: 'Spent', of: (l) => l.costUsd, show: (n) => usd(n, 0) },
  { id: 'passes', label: 'Passes', of: (l) => l.occasions, show: whole },
  { id: 'lines', label: 'Lines', of: (l) => l.lines, show: whole },
  { id: 'found', label: 'Found', of: (l) => l.distinct, show: whole },
];

/** Each queue's metric until a viewer picks one: the fix queue's saturation, the delve queue's chance of a new defect. */
export const DEFAULT_FIX_METRIC = 'saturation';
export const DEFAULT_DELVE_METRIC = 'chance';

/** A stored metric id, when it is one. */
export const readQueueMetric = (stored: string): string | undefined => (QUEUE_METRICS.some((m) => m.id === stored) ? stored : undefined);

const metricAt = (id: string): Metric => QUEUE_METRICS.find((m) => m.id === id) ?? QUEUE_METRICS[0]!;

/** `id`'s value for `ledger`, null where it has none. */
export const queueMetricOf = (id: string, ledger: ListedLedger | undefined): number | null => (ledger ? metricAt(id).of(ledger) : null);

/** `id`'s value for `ledger` as its cell shows it, a dash where it has none. */
export const queueMetricText = (id: string, ledger: ListedLedger | undefined): ReactNode => {
  const n = queueMetricOf(id, ledger);
  if (n === null) return '–';
  const { show, tone } = metricAt(id);
  return tone ? <span className={tone(ledger!)}>{show(n)}</span> : show(n);
};

/** Each ledger's cell color for metric `id`: the color the map gives its value on its `heat` metric's ramp, scale,
 *  chosen scheme and inversion; null for every ledger when the metric has no ramp. */
export function useQueueMetricColor(id: string, ledgers: readonly ListedLedger[]): (ledger: ListedLedger | undefined) => string | null {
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

/** The metric column of a queue showing `id`: its word, or its mark in the word's place, and the menu choosing it
 *  (named `label`) where `onMetric` can change it. */
export const queueMetricColumn = (id: string, onMetric: ((id: string) => void) | undefined, label: string): QueueColumn => {
  const { label: word, mark } = metricAt(id);
  return { id: 'metric', label: word, mark, num: true, head: onMetric && <QueueMetricMenu metric={id} onMetric={onMetric} label={label} /> };
};

/** The metric column's menu: a vertical ellipsis after its sort button, a native menu of the metrics laid over it, named `label`
 *  for a screen reader. */
export function QueueMetricMenu({ metric, onMetric, label }: { metric: string; onMetric: (id: string) => void; label: string }) {
  return (
    <span className={s.metricMenu}>
      <span className={s.metricGlyph} aria-hidden>⋮</span>
      <select className={s.metricPick} aria-label={label} title="Choose what this column shows" value={metric} onChange={(e) => onMetric(e.target.value)}>
        {QUEUE_METRICS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
    </span>
  );
}
