// @vitest-environment node
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createScourFeed, movesScour } from './scourFeed';

const response = () => {
  const frames: string[] = [];
  const res = { writeHead: vi.fn(), write: (f: string) => (frames.push(f), true) } as unknown as ServerResponse;
  return { res, changed: () => frames.filter((f) => f.startsWith('event: changed')).length };
};

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('createScourFeed', () => {
  it('counts the queues, cuts, drains, leases and ledgers as moves, and nothing deeper', () => {
    expect(movesScour('fix-run.json')).toBe(true);
    expect(movesScour(join('text.layout', 'lock'))).toBe(true);
    expect(movesScour(join('text.layout', 'ledger.json'))).toBe(true);
    expect(movesScour(join('text.layout', 'reviews', '03-claude.md'))).toBe(false);
    expect(movesScour(join('fix-134', 'jobs', 'x.log'))).toBe(false);
    expect(movesScour('fix-text.layout.log')).toBe(false);
  });

  it('builds the listing again on a move and says so when it changed, once for a burst', async () => {
    let onChange: (file: string) => void = () => {};
    let n = 0;
    const rebuild = vi.fn(async () => `listing ${++n}`);
    const feed = createScourFeed({ dir: async () => '/s/scour', rebuild, debounceMs: 5, watch: (_dir, fn) => ((onChange = fn), { close: vi.fn() }) });
    const r = response();
    let close = () => {};
    feed.subscribe(r.res, (fn) => { close = fn; });
    await tick(0);
    onChange('fix-run.json');
    onChange('fix-queue.json');
    onChange(join('a', 'ledger.json'));
    await tick(30);
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(r.changed()).toBe(1);
    onChange(join('a', 'lock'));
    await tick(30);
    expect(r.changed()).toBe(2);
    close();
    onChange(join('a', 'lock'));
    await tick(30);
    expect(rebuild).toHaveBeenCalledTimes(2);
  });

  it('says nothing when the rebuilt listing is the same', async () => {
    let onChange: (file: string) => void = () => {};
    const feed = createScourFeed({ dir: async () => '/s/scour', rebuild: async () => 'same', debounceMs: 5, watch: (_dir, fn) => ((onChange = fn), { close: () => {} }) });
    const r = response();
    feed.subscribe(r.res, () => {});
    await tick(0);
    onChange('bumps.json');
    await tick(30);
    onChange('bumps.json');
    await tick(30);
    expect(r.changed()).toBe(1);
  });
});
