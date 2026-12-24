import { describe, expect, it } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import { projectStopsOf } from '@dash/audits/heatSchemes';
import { setProjectColors } from '@dash/audits/projectRamp';
import { createElement, type ReactNode } from 'react';
import { QUEUE_METRICS, queueMetricOf, saturationColumn, useQueueMetricColor } from './queueMetric';
import { AreaTiersProvider, useAreaPriority } from './areaTiers';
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
    const colors = { background: '#470013', accent: '#89fe05' };
    const stops = projectStopsOf(colors);
    setProjectColors(colors);
    const { result } = renderHook(() => useQueueMetricColor('saturation', [done, fresh]));
    expect(result.current(done)).toBe(stops[0]);
    expect(result.current(fresh)).toBe(stops[4]);
    setProjectColors(null);
  });

  it('leaves a metric with no ramp uncolored', () => {
    const { result } = renderHook(() => useQueueMetricColor('passes', [done]));
    expect(result.current(done)).toBeNull();
  });
});

describe('saturationColumn', () => {
  it('is a column of its own, no metric the last column offers', () => {
    expect(QUEUE_METRICS.map((m) => m.id)).not.toContain('saturation');
  });

  it("heads the column with saturation's drop in place of its word, the word its name", () => {
    render(<QueueHead columns={[saturationColumn([])]} sort={null} onSort={() => {}} />);
    const head = screen.getByRole('button', { name: 'Saturation' });
    expect(head.querySelector('svg')).not.toBeNull();
    expect(head.textContent).toBe('');
  });
});

describe('the priority metric', () => {
  it("reads an area's priority from the tenant's tiers, ledger or not, the default where none is set", () => {
    const tiers = { a: '1', b: 'off 5' };
    const wrapper = ({ children }: { children: ReactNode }) => createElement(AreaTiersProvider, { value: tiers }, children);
    const { result } = renderHook(() => useAreaPriority(), { wrapper });
    expect(['a', 'b', 'c'].map((id) => queueMetricOf('priority', undefined, id, result.current))).toEqual([1, 5, 3]);
    expect(queueMetricOf('priority', undefined, 'a', renderHook(() => useAreaPriority()).result.current)).toBeNull();
  });
});
