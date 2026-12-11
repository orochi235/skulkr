import { describe, expect, it } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import { heatStopsOf } from '@dash/audits/heatSchemes';
import { HEAT_METRIC_SPECS } from '@dash/audits/heatMetrics';
import { queueMetricColumn, queueMetricOf, useQueueMetricColor } from './queueMetric';
import { QueueHead } from './QueueRows';
import type { ListedLedger } from './saturation.types';

describe('useQueueMetricColor', () => {
  const limit = { usd: 2, goingUsd: 0.5 };
  const done = { id: 'a', counts: { open: 0 }, limit, nextUsd: 1, stopped: 'settled' } as unknown as ListedLedger;
  const fresh = { id: 'b', counts: { open: 0 }, limit, nextUsd: null, stopped: null } as unknown as ListedLedger;
  const half = { id: 'c', counts: { open: 0 }, limit, nextUsd: 1.25, stopped: null } as unknown as ListedLedger;

  it("reads saturation as the map does: where the next defect's price sits between the going rate and the limit", () => {
    expect([done, fresh, half].map((l) => queueMetricOf('saturation', l))).toEqual([1, 0, 0.5]);
  });

  it("colors saturation from the map's saturation ramp, full at its cool end and none at its hot end", () => {
    const stops = heatStopsOf(HEAT_METRIC_SPECS.saturation.scheme)!;
    const { result } = renderHook(() => useQueueMetricColor('saturation', [done, fresh]));
    expect(result.current(done)).toBe(stops[0]);
    expect(result.current(fresh)).toBe(stops[4]);
  });

  it('leaves a metric with no ramp uncolored', () => {
    const { result } = renderHook(() => useQueueMetricColor('passes', [done]));
    expect(result.current(done)).toBeNull();
  });
});

describe('queueMetricColumn', () => {
  it("heads a saturation column with saturation's mark in place of its word, the word its name", () => {
    render(<QueueHead columns={[queueMetricColumn('saturation', undefined, 'Fix queue metric')]} sort={null} onSort={() => {}} />);
    const head = screen.getByRole('button', { name: 'Saturation' });
    expect(head.querySelector('svg')).not.toBeNull();
    expect(head.textContent).toBe('');
  });
});
