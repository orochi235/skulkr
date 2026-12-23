import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { QuantityText } from '@weasel-js/ui/components/QuantityText';
import { useDashPref } from '@dash/audits/dashPrefs';
import { rampAt } from '@dash/audits/heat';
import { metricScaleOf, saturationOf, type HeatMetric } from '@dash/audits/heatMetrics';
import { metricStopsFor, SCHEME_RAMPS, type HeatScheme, type HeatStops } from '@dash/audits/heatSchemes';
import { estimate, sizeOf, usd, WHOLE_PERCENT } from './format';
import { nextNewFigureClassOf } from './LedgerHero';
import type { QueueColumn } from './QueueRows';
import { RampTint } from './RampTint';
import { SaturatedGlyph } from './SaturatedGlyph';
import type { ListedLedger } from './saturation.types';
import { priorityOf } from './priority';
import s from './ScourQueue.module.css';

/** A metric a queue's last column can show: its word, its value for a ledger, how that value reads, the map metric
 *  (`heat`) whose ramp colors its cells, a share taken as that metric's percent, the class a cell takes where no
 *  ramp colors it (`tone`). */
interface Metric {
  readonly id: string; readonly label: string; readonly of: (l: ListedLedger) => number | null; readonly show: (n: number) => ReactNode;
  readonly heat?: Exclude<HeatMetric, 'left'>; readonly tone?: (l: ListedLedger) => string;
}

const saturationShareOf = (l: ListedLedger): number | null => {
  const percent = saturationOf({ ...l, open: l.counts.open, limitUsd: l.limit.usd, goingUsd: l.limit.goingUsd });
  return percent === null ? null : percent / 100;
};

const share = (n: number) => <QuantityText value={n} display={WHOLE_PERCENT} />;
const whole = (n: number) => n.toLocaleString('en-US');

/** How spent an area's scour is, as the map reads it (`saturationOf`), as a share: a column of its own in both queues,
 *  read and colored as a metric is. */
const SATURATION: Metric = { id: 'saturation', label: 'Saturation', of: (l) => saturationShareOf(l), show: share, heat: 'saturation' };

/** The metrics a queue's last column can be set to. */
export const QUEUE_METRICS: readonly Metric[] = [
  { id: 'chance', label: 'Chance', of: (l) => l.nextNew, show: share, tone: nextNewFigureClassOf },
  { id: 'yield', label: 'Yield', of: (l) => l.nextYield ?? null, show: (n) => estimate(n, 1), tone: () => s.left! },
  { id: 'left', label: 'Left', of: (l) => l.unseen, show: (n) => estimate(n, 0), tone: () => s.left! },
  { id: 'next', label: 'Next $', of: (l) => l.nextUsd, show: (n) => usd(n) },
  { id: 'spent', label: 'Spent', of: (l) => l.costUsd, show: (n) => usd(n, 0) },
  { id: 'passes', label: 'Passes', of: (l) => l.occasions, show: whole },
  { id: 'lines', label: 'Lines of code', of: sizeOf, show: whole },
  { id: 'found', label: 'Found', of: (l) => l.distinct, show: whole },
  // Read off the tenant's tiers by area (`QueueTiers`), not the ledger, so an area no delve has read has one too.
  { id: 'priority', label: 'Priority', of: () => null, show: whole },
];

const PRIORITY = 'priority';

/** The tenant's tiers by area, as the tier route lists them, for the queues' priority metric; null until they load. */
const QueueTiers = createContext<Readonly<Record<string, string>> | null>(null);
export const QueueTiersProvider = QueueTiers.Provider;

/** An area's priority (1 first), null until the tiers load. */
export type PriorityLookup = (area: string) => number | null;

/** The priority lookup the queues' metric reads, from the nearest `QueueTiersProvider`. */
export function useQueuePriority(): PriorityLookup {
  const tiers = useContext(QueueTiers);
  return useMemo(() => (area: string) => (tiers ? priorityOf(tiers[area]) : null), [tiers]);
}

/** Each queue's metric until a viewer picks one: the chance of a new defect, in both. */
export const DEFAULT_FIX_METRIC = 'chance';
export const DEFAULT_DELVE_METRIC = 'chance';

/** A stored metric id, when it is one. */
export const readQueueMetric = (stored: string): string | undefined => (QUEUE_METRICS.some((m) => m.id === stored) ? stored : undefined);

const metricAt = (id: string): Metric => (id === SATURATION.id ? SATURATION : QUEUE_METRICS.find((m) => m.id === id) ?? QUEUE_METRICS[0]!);

/** `id`'s value for `ledger`, the row of `area`, null where it has none; priority reads `priority` by `area`. */
export const queueMetricOf = (id: string, ledger: ListedLedger | undefined, area = ledger?.area, priority?: PriorityLookup): number | null =>
  id === PRIORITY ? (area !== undefined && priority ? priority(area) : null) : ledger ? metricAt(id).of(ledger) : null;

/** `id`'s value for `ledger` as its cell shows it, a dash where it has none. */
export const queueMetricText = (id: string, ledger: ListedLedger | undefined, area = ledger?.area, priority?: PriorityLookup): ReactNode => {
  const n = queueMetricOf(id, ledger, area, priority);
  if (n === null) return '–';
  const { show, tone } = metricAt(id);
  return tone && ledger ? <span className={tone(ledger)}>{show(n)}</span> : show(n);
};

/** Each ledger's cell color for metric `id`: the color the map gives its value on its `heat` metric's ramp, scale,
 *  chosen scheme and inversion; null for every ledger when the metric has no ramp. */
export function useQueueMetricColor(id: string, ledgers: readonly ListedLedger[]): (ledger: ListedLedger | undefined) => string | null {
  const colorAt = useMetricRamp(id, ledgers);
  const { of } = metricAt(id);
  return useMemo(() => (ledger: ListedLedger | undefined) => colorAt(ledger ? percentOf(of(ledger)) : null), [colorAt, of]);
}

/** The color metric `id`'s ramp gives a percent over `ledgers`, as `useQueueMetricColor` reads it; null for every
 *  value when the metric has no ramp. */
function useMetricRamp(id: string, ledgers: readonly ListedLedger[]): (percent: number | null) => string | null {
  const metric = metricAt(id);
  const heat = metric.heat ?? 'saturation';
  const [scheme] = useDashPref(`map.schemes.${heat}`) as [HeatScheme, unknown];
  const [invert] = useDashPref('map.invert');
  return useMemo(() => {
    if (!metric.heat) return () => null;
    const values = new Map(ledgers.map((l) => [l.id, percentOf(metric.of(l))]));
    const scale = metricScaleOf(heat, values);
    const stops = metricStopsFor(scheme, SCHEME_RAMPS.thermal as HeatStops, invert);
    return (v: number | null) => (v === null ? null : rampAt(stops, scale.at(v)));
  }, [metric, heat, scheme, invert, ledgers]);
}

const percentOf = (share: number | null): number | null => (share === null ? null : share * 100);

/** The metric column of a queue showing `id`: its word, and the menu choosing it (named `label`) where `onMetric` can
 *  change it. */
export const queueMetricColumn = (id: string, onMetric: ((id: string) => void) | undefined, label: string): QueueColumn =>
  ({ id: 'metric', label: metricAt(id).label, num: true, head: onMetric && <QueueMetricMenu metric={id} onMetric={onMetric} label={label} /> });

/** Both queues' saturation column, headed by saturation's drop in the color its ramp gives 100% over `ledgers`, at full
 *  strength. */
export const saturationColumn = (ledgers: readonly ListedLedger[]): QueueColumn =>
  ({ id: SATURATION.id, label: SATURATION.label, num: true, mark: <SaturationHeadMark ledgers={ledgers} /> });

function SaturationHeadMark({ ledgers }: { ledgers: readonly ListedLedger[] }) {
  const color = useMetricRamp(SATURATION.id, ledgers)(100);
  return (
    <span className={s.headRamp} ref={(el) => { if (color) el?.style.setProperty('--ramp-color', color); else el?.style.removeProperty('--ramp-color'); }}>
      <SaturatedGlyph size={12} />
    </span>
  );
}

/** `ledger`'s saturation cell: its share, in its ramp color over the queue's ledgers (`color`), a dash where it has none. */
export const SaturationCell = ({ ledger, color }: { ledger: ListedLedger | undefined; color: (l: ListedLedger | undefined) => string | null }) =>
  <RampTint color={color(ledger)}>{queueMetricText(SATURATION.id, ledger)}</RampTint>;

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
