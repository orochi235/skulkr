import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { cycleOptionsOf, Cycles, cyclesOf } from './Cycles';
import type { ScourHistoryRow } from './saturation.types';

const row = (r: Partial<ScourHistoryRow>): ScourHistoryRow => ({ kind: 'delve', ledger: 'a', area: null, started: null, ended: null, usd: 1, ...r });

describe('an area\'s cycles', () => {
  it('gathers delves until a fix run closes them, oldest first, leaving other areas out', () => {
    const rows = [
      row({ started: '2026-11-29T05:00:00Z', kind: 'fix', ledger: null, area: 'a', run: 7, fixed: 5, defects: 6 }),
      row({ started: '2026-11-29T01:00:00Z', from: 1, to: 5, found: 9 }),
      row({ started: '2026-11-29T03:00:00Z', from: 6, to: 8, found: 2 }),
      row({ started: '2026-11-29T02:00:00Z', ledger: 'b' }),
      row({ started: '2026-11-29T09:00:00Z', from: 1, to: 6, found: 3, running: true }),
    ];
    const cycles = cyclesOf(rows, 'a');
    expect(cycles.map((c) => [c.delves.map((d) => d.from), c.fix?.run ?? null])).toEqual([[[1, 6], 7], [[1], null]]);
  });

  it('makes a fix run with no delve before it a cycle of its own', () => {
    expect(cyclesOf([row({ kind: 'fix', ledger: null, area: 'a', run: 3 })], 'a')).toEqual([{ delves: [], fix: expect.objectContaining({ run: 3 }) }]);
  });
});

describe('the cycle dropdown', () => {
  it('offers each cycle by its passes, on the ledger its delves read, a set-aside one named so', () => {
    const rows = [
      row({ started: '1', ledger: 'a.c1f6644a67', area: 'a', from: 1, to: 5 }), row({ started: '2', kind: 'fix', ledger: null, area: 'a', run: 4 }),
      row({ started: '3', from: 1, to: 4 }), row({ started: '4', kind: 'fix', ledger: null, area: 'a', run: 9 }),
      row({ started: '5', from: 5, to: 7 }), row({ started: '6', kind: 'fix', ledger: null, area: 'a', run: 10 }),
    ];
    expect(cycleOptionsOf(cyclesOf(rows, 'a'), 'a')).toEqual([
      { label: 'Cycle 1: passes 1–5, set-aside ledger, fix run 4', ledger: 'a.c1f6644a67', passes: [1, 5] },
      { label: 'Cycle 2: passes 1–4, fix run 9', ledger: 'a', passes: [1, 4] },
      { label: 'Cycle 3: passes 5–7, fix run 10', ledger: 'a', passes: [5, 7] },
    ]);
  });
});

describe('the cycles table', () => {
  const rows = [row({ started: '1', from: 1, to: 5 }), row({ started: '2', kind: 'fix', ledger: null, area: 'a', run: 4 }), row({ started: '3', kind: 'fix', ledger: null, area: 'a', run: 5 })];
  it('picks a cycle by a click on its row or its number, and unpicks it by another', () => {
    const picks: (number | null)[] = [];
    const { rerender } = render(<Cycles rows={rows} area="a" onPick={(i) => picks.push(i)} />);
    fireEvent.click(screen.getAllByRole('row')[1]!.querySelector('td')!);
    fireEvent.click(screen.getByRole('button', { name: "Show cycle 1's defects" }));
    rerender(<Cycles rows={rows} area="a" picked={0} onPick={(i) => picks.push(i)} />);
    fireEvent.click(screen.getByRole('button', { name: "Show cycle 1's defects" }));
    expect(picks).toEqual([0, 0, null]);
    expect(screen.queryByRole('button', { name: "Show cycle 2's defects" })).toBeNull();
  });
});
