import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useViewerChoice } from './viewerPref';
import { readQueueSort, type QueueSort } from '@dash/saturation/queueOrder';

afterEach(() => { cleanup(); localStorage.clear(); });

describe('useViewerChoice', () => {
  it('keeps a choice for the next visit, a sort included', () => {
    const first = renderHook(() => useViewerChoice<QueueSort>('test.sort', null, readQueueSort, JSON.stringify));
    act(() => first.result.current[1]({ column: 'lines', dir: 'desc' }));
    first.unmount();
    const next = renderHook(() => useViewerChoice<QueueSort>('test.sort', null, readQueueSort, JSON.stringify));
    expect(next.result.current[0]).toEqual({ column: 'lines', dir: 'desc' });
    act(() => next.result.current[1](null));
    expect(renderHook(() => useViewerChoice<QueueSort>('test.sort', { column: 'x', dir: 'asc' }, readQueueSort, JSON.stringify)).result.current[0]).toBeNull();
  });
});
