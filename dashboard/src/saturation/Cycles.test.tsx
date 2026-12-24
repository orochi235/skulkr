import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cycleLabelsOf, cycleOptionsOf, Cycles, cyclesOf, fixesShareOf, fixShareOf, newOf } from './Cycles';
import type { ScourHistoryRow } from './saturation.types';

const row = (r: Partial<ScourHistoryRow>): ScourHistoryRow => ({ kind: 'delve', ledger: 'a', area: null, started: null, ended: null, usd: 1, ...r });

afterEach(cleanup);

describe('an area\'s cycles', () => {
  it('gathers delves until a fix run closes them, oldest first, leaving other areas out', () => {
    const rows = [
      row({ started: '2026-11-29T05:00:00Z', kind: 'fix', ledger: null, areas: ['b', 'a'], run: 7, defects: 6 }),
      row({ started: '2026-11-29T01:00:00Z', from: 1, to: 5, found: 9 }),
      row({ started: '2026-11-29T03:00:00Z', from: 6, to: 8, found: 2 }),
      row({ started: '2026-11-29T02:00:00Z', ledger: 'b' }),
      row({ started: '2026-11-29T09:00:00Z', from: 1, to: 6, found: 3, running: true }),
    ];
    const cycles = cyclesOf(rows, 'a');
    expect(cycles.map((c) => [c.delves.map((d) => d.from), c.fixes.map((f) => f.run)])).toEqual([[[1, 6], [7]], [[1], []]]);
    expect(cyclesOf(rows, 'b').map((c) => c.fixes.map((f) => f.run))).toEqual([[7]]);
  });

  it("takes in the delves and fix runs of the area whose passes its ledger carries", () => {
    const rows = [
      row({ started: '1', ledger: 'plot_2.c0ffee0000', area: 'plot_2', from: 1, to: 6 }),
      row({ started: '2', kind: 'fix', ledger: null, areas: ['plot_2'], run: 228 }),
      row({ started: '3', kind: 'split', ledger: 'plot_2', area: 'plot_2' }),
      row({ started: '4', ledger: 'plot.gantt', area: 'plot.gantt', from: 1, to: 2 }),
      row({ started: '5', ledger: 'other', area: 'other', from: 1, to: 2 }),
    ];
    const cycles = cyclesOf(rows, 'plot.gantt', 'plot_2');
    expect(cycles.map((c) => [c.delves.map((d) => d.ledger), c.fixes.map((f) => f.run)])).toEqual([[['plot_2.c0ffee0000'], [228]], [['plot.gantt'], []]]);
    expect(cyclesOf(rows, 'plot.gantt')).toHaveLength(1);
  });

  it('makes a fix run with no delve before it a cycle of its own', () => {
    expect(cyclesOf([row({ kind: 'fix', ledger: null, areas: ['a'], run: 3 })], 'a')).toEqual([{ delves: [], fixes: [expect.objectContaining({ run: 3 })] }]);
  });
});

describe("a cycle's fix runs", () => {
  const cycleOf = (n: number) => [row({ started: '2026-11-01T00:00:00Z', from: 1, to: 4 }), ...Array.from({ length: n }, (_, i) =>
    row({ started: `2026-11-0${i + 2}T00:00:00Z`, kind: 'fix', ledger: null, areas: ['a'], run: 20 + i, fixed: i, defects: 9 }))];

  it('are all shown up to three', () => {
    render(<Cycles rows={cycleOf(3)} area="a" />);
    expect(screen.getAllByLabelText(/^fix run/).map((t) => t.textContent)).toEqual(['20', '21', '22']);
    expect(screen.queryByRole('button', { name: /^All/ })).toBeNull();
  });

  it('past three show the newest two, a button opening every one without picking the cycle', () => {
    const onPick = vi.fn();
    render(<Cycles rows={cycleOf(6)} area="a" onPick={onPick} />);
    expect(screen.getAllByLabelText(/^fix run/).map((t) => t.textContent)).toEqual(['24', '25']);
    const more = screen.getByRole('button', { name: 'All 6 fix runs of cycle 1' });
    expect(more.textContent).toBe('+4');
    fireEvent.click(more);
    const dialog = screen.getByRole('dialog', { name: "Cycle 1's fix runs" });
    expect([...dialog.querySelectorAll('li')].map((li) => li.firstElementChild!.textContent)).toEqual(['25', '24', '23', '22', '21', '20']);
    expect(dialog.textContent).toContain('5/9 fixed');
    fireEvent.click(dialog.querySelector('li')!);
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('spot fixes', () => {
  const rows = [
    row({ started: '1', from: 1, to: 4 }), row({ started: '2', kind: 'fix', ledger: null, areas: ['a'], run: 4 }),
    row({ started: '3', from: 1, to: 3 }), row({ started: '4', kind: 'fix', spot: true, ledger: null, areas: ['a'], run: 8 }),
    row({ started: '5', from: 4, to: 6 }), row({ started: '6', kind: 'fix', ledger: null, areas: ['a'], run: 9 }),
    row({ started: '7', from: 1, to: 2 }), row({ started: '8', kind: 'fix', spot: true, ledger: null, areas: ['a'], run: 11 }),
    row({ started: '9', from: 3, to: 3, running: true }),
  ];
  it('letters the stretches a spot fix ends within the cycle the next full fix ends, numbering cycles by full fixes', () => {
    expect(cycleLabelsOf(cyclesOf(rows, 'a'))).toEqual(['1', '2a', '2b', '3a', '3b']);
  });

  it('names a spot fix so in the dropdown and marks its run in the table', () => {
    expect(cycleOptionsOf(cyclesOf(rows, 'a'), 'a')[1]!.label).toBe('Cycle 2a: passes 1–3, spot fix 8');
    render(<Cycles rows={rows} area="a" />);
    expect(screen.getAllByRole('img', { name: 'spot fix' })).toHaveLength(2);
  });
});

describe("a carried area's cycles", () => {
  it("counts only its own share of the donor's delves and fix runs, its own rows whole", () => {
    const delve = row({ ledger: 'snap', area: 'snap', from: 1, to: 3, found: 30 });
    const fix = row({ kind: 'fix', ledger: null, areas: ['snap'], run: 14, usd: 24, tally: { closed: 24, landing: 0, fixed: 0, fixing: 0, question: 0, open: 0, closedBy: {} } });
    const share = {
      defects: [
        { id: 'D1', carried: { area: 'snap', id: 'D4', firstSeen: 2 } },
        { id: 'D2', carried: { area: 'snap', id: 'D9', firstSeen: 5 } },
        { id: 'D3' },
      ],
      states: {
        D1: { state: 'closed' as const, reason: 'landed' as const, run: 14, tile: 'fixed' as const },
        D2: { state: 'closed' as const, reason: 'landed' as const, run: 14, tile: 'fixed' as const },
        D3: { state: 'open' as const, reason: null, run: null, tile: 'waiting' as const },
      },
    };
    expect(newOf(delve, 'throttle', share)).toBe(1);
    expect(newOf(delve, 'throttle', {})).toBeNull();
    expect(newOf(delve, 'snap', share)).toBe(30);
    expect(fixShareOf(fix, 'throttle', share)).toEqual({ closed: 2, total: 2, spent: 2 });
    expect(fixShareOf(fix, 'snap', share)).toEqual({ closed: 24, total: 24, spent: 24 });
  });

  it("take its donor's runs only up to the split that moved its files in", () => {
    const rows = [
      row({ started: '1', ledger: 'd', area: 'd', from: 1, to: 3 }), row({ started: '2', kind: 'fix', ledger: null, areas: ['d'], run: 14 }),
      row({ started: '3', kind: 'split', ledger: 'd', area: 'd', parts: ['t'], moved: true }),
      row({ started: '4', ledger: 'd', area: 'd', from: 4, to: 5 }), row({ started: '5', kind: 'fix', ledger: null, areas: ['d'], run: 65 }),
    ];
    expect(cyclesOf(rows, 't', 'd').map((c) => [c.delves.length, c.fixes.map((f) => f.run)])).toEqual([[1, [14]]]);
  });
});

describe('the cycle dropdown', () => {
  it('names a carry donor\'s cycle by its area, not as set aside', () => {
    const rows = [row({ started: '1', ledger: 'core.split-snapshot', area: 'core.split-snapshot', from: 1, to: 3 })];
    expect(cycleOptionsOf(cyclesOf(rows, 'snapshot', 'core.split-snapshot'), 'snapshot').map((o) => o.label))
      .toEqual(['Cycle 1: passes 1–3 of core.split-snapshot']);
  });

  it('offers each cycle by its passes, on the ledger its delves read, a set-aside one named so', () => {
    const rows = [
      row({ started: '1', ledger: 'a.c1f6644a67', area: 'a', from: 1, to: 5 }), row({ started: '2', kind: 'fix', ledger: null, areas: ['a'], run: 4 }),
      row({ started: '3', from: 1, to: 4 }), row({ started: '4', kind: 'fix', ledger: null, areas: ['a'], run: 9 }),
      row({ started: '5', from: 5, to: 7 }), row({ started: '6', kind: 'fix', ledger: null, areas: ['a'], run: 10 }),
    ];
    expect(cycleOptionsOf(cyclesOf(rows, 'a'), 'a')).toEqual([
      { cycle: '1', label: 'Cycle 1: passes 1–5, set-aside ledger, fix run 4', ledger: 'a.c1f6644a67', passes: [1, 5] },
      { cycle: '2', label: 'Cycle 2: passes 1–4, fix run 9', ledger: 'a', passes: [1, 4] },
      { cycle: '3', label: 'Cycle 3: passes 5–7, fix run 10', ledger: 'a', passes: [5, 7] },
    ]);
  });
});

describe('the cycles table', () => {
  const rows = [row({ started: '1', from: 1, to: 5 }), row({ started: '2', kind: 'fix', ledger: null, areas: ['a'], run: 4 }), row({ started: '3', kind: 'fix', ledger: null, areas: ['a'], run: 5 }), row({ started: '4', from: 6, to: 7 })];
  it('picks a cycle by a click on its row or its number, and unpicks it by another', () => {
    const picks: (number | null)[] = [];
    const { rerender } = render(<Cycles rows={rows} area="a" onPick={(i) => picks.push(i)} />);
    fireEvent.click(screen.getAllByRole('row')[2]!.querySelector('td')!);
    fireEvent.click(screen.getByRole('button', { name: "Show cycle 1's defects" }));
    rerender(<Cycles rows={rows} area="a" picked={0} onPick={(i) => picks.push(i)} />);
    fireEvent.click(screen.getByRole('button', { name: "Show cycle 1's defects" }));
    expect(picks).toEqual([0, 0, null]);
  });

  it('lists the newest cycle first, each keeping its number', () => {
    render(<Cycles rows={rows} area="a" />);
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['2', '1']);
  });

  it('gives a cycle every fix run before the next delve, a defect two of them took counted once', () => {
    const tally = (closed: number, later = 0) => ({ open: 0, fixing: 0, fixed: 0, landing: 0, closed, question: 0, closedBy: {}, later });
    const first = row({ started: '2026-12-02T01:00:00Z', kind: 'fix', ledger: null, areas: ['a'], run: 4, usd: 3, tally: tally(5, 2), retaken: { 5: { defects: 3, closed: 1 }, 9: { defects: 1, closed: 0 } } });
    const second = row({ started: '2026-12-03T01:00:00Z', kind: 'fix', ledger: null, areas: ['a'], run: 5, usd: 1, tally: tally(3) });
    expect(fixesShareOf([first, second], 'a', {})).toEqual({ closed: 7, total: 7, spent: 4 });
    render(<Cycles rows={[row({ started: '2026-12-01T01:00:00Z', from: 1, to: 5 }), first, second, row({ started: '2026-12-04T01:00:00Z', from: 6, to: 7 })]} area="a" />);
    const cells = screen.getAllByRole('row')[2]!.querySelectorAll('td');
    expect([...cells].slice(5).map((c) => c.textContent)).toEqual(['45', '7/7', '$4.00']);
  });

  it('dates a cycle with no delve by the review its fixes answer', () => {
    render(<Cycles rows={[row({ started: '2026-12-10T03:06:00Z', kind: 'fix', ledger: null, areas: ['a'], run: 552 })]} area="a" reviewed={['2026-12-09T12:00:00Z', '2026-12-11T12:00:00Z']} />);
    expect(screen.getAllByRole('row')[1]!.querySelector('td')!.textContent).not.toBe('–');
  });

  it("spends a run over several areas as the area's share, not the whole run's", () => {
    const tally = { open: 0, fixing: 0, fixed: 0, landing: 0, closed: 2, question: 0, closedBy: {}, later: 0 };
    const shared = row({ started: '2', kind: 'fix', ledger: null, areas: ['a', 'b'], run: 4, usd: 9, byArea: { a: { tally, result: '2 closed of 2', usd: 6 }, b: { tally, result: '1 closed of 1', usd: 3 } } });
    render(<Cycles rows={[row({ started: '1', from: 1, to: 5 }), shared]} area="a" />);
    expect(screen.getAllByRole('row')[1]!.querySelectorAll('td')[7]!.textContent).toBe('$6.00');
  });
});
