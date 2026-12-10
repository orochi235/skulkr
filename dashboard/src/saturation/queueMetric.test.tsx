import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { heatStopsOf } from '@dash/audits/heatSchemes';
import { HEAT_METRIC_SPECS } from '@dash/audits/heatMetrics';
import { useQueueMetricColor } from './queueMetric';
import type { ListedLedger } from './saturation.types';

describe('useQueueMetricColor', () => {
  const done = { id: 'a', distinct: 10, total: 10 } as unknown as ListedLedger;
  const fresh = { id: 'b', distinct: 0, total: 10 } as unknown as ListedLedger;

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
