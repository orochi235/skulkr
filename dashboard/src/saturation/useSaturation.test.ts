import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSaturation } from './useSaturation';

afterEach(() => vi.unstubAllGlobals());

describe('useSaturation', () => {
  it('keeps the state it has while the listing answers the same, so nothing re-renders for it', async () => {
    let body = { ledgers: [], queue: ['a'], asOf: '2026-12-07T00:00:00Z' };
    const fetch = vi.fn(async () => new Response(JSON.stringify(body)));
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useSaturation('/listing', 20));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const first = result.current;
    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(3));
    expect(result.current).toBe(first);
    body = { ...body, queue: ['b'] };
    await waitFor(() => expect(result.current).not.toBe(first));
    expect(result.current.status === 'ready' && result.current.queue).toEqual(['b']);
  });
});
