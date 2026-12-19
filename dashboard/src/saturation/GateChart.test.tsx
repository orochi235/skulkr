import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { axisTopOf, fixMarksOf, GateChart, gatesOf, short, ticksTo } from './GateChart';
import type { SaturationLedger, SaturationPass } from './saturation.types';

const pass = (n: number, f: Partial<SaturationPass>): SaturationPass => ({
  n, source: 'claude', findings: 1, new: 0, distinct: 3, unseen: null, nextNew: null, costUsd: 1, spentUsd: n, usdPerDefect: null,
  nextUsd: null, defectsPerKloc: null, unseenPerKloc: null, costPerKloc: null, at: null, ...f,
});

const ledger = (lines: number | null, passes: SaturationPass[]) => ({
  lines, passes, limit: { usd: 2, times: 4, goingUsd: 0.5, text: '' }, stops: { nextNew: 0.2, unseenPerKloc: 1, max: 40, minPasses: 5, nextYield: 1, off: [] },
}) as unknown as SaturationLedger;

describe('gatesOf', () => {
  it('reads each gate as its figure over its threshold, under 1 where it stops the delve', () => {
    const p = pass(6, { unseenPerKloc: 0.5, unseen: 3, nextNew: 0.4, nextUsd: 4, nextYield: 0.5 });
    expect(gatesOf(ledger(800, [p])).map((g) => [g.key, Number(g.ratioOf(p)!.toFixed(6))])).toEqual([['unseen', 0.5], ['nextNew', 2], ['price', 0.5], ['yield', 0.5], ['found', 5]]);
  });
  it('holds unseen defects to one where the lines are not known, and skips a gate with no figure', () => {
    const p = pass(2, { unseen: 3 });
    const gates = gatesOf(ledger(null, [p]));
    expect(gates[0]!.tip).toBe('Unseen defects, over 1');
    expect(gates.map((g) => g.ratioOf(p) && Number(g.ratioOf(p)!.toFixed(6)))).toEqual([3, null, null, null, 5]);
  });
});

describe('the y axis', () => {
  it('tops out at 16 times the threshold, or past the highest figure drawn', () => {
    expect(axisTopOf([])).toBe(4);
    expect(axisTopOf([0, 0.1, 16])).toBe(4);
    expect(axisTopOf([3, 27.8])).toBe(5);
    expect(axisTopOf([393])).toBe(9);
  });

  it('ticks every fourfold up to its top, sparser on a tall one', () => {
    expect(ticksTo(4).map((t) => t.text)).toEqual(['¼', '1', '4', '16']);
    expect(ticksTo(7).map((t) => t.text)).toEqual(['¼', '1', '4', '16', '64']);
    expect(ticksTo(12).map((t) => t.text)).toEqual(['¼', '1', '16', '256', '4096']);
  });

  it('keeps apart two passes both far past 16 times the threshold', () => {
    const { container } = render(<GateChart ledger={ledger(800, [pass(2, { unseenPerKloc: 200 }), pass(3, { unseenPerKloc: 40 })])} />);
    const [from, to] = container.querySelector('polyline')!.getAttribute('points')!.split(' ').map((q) => Number(q.split(',')[1]));
    expect(from).toBeLessThan(to!);
  });
});

describe('switched-off gates', () => {
  it("marks the gates the ledger's stop rule switched off, yield alone where it names none, and draws yield against its threshold", () => {
    const p = pass(6, { unseen: 3, nextNew: 0.4, nextUsd: 4, nextYield: 1 });
    const old = { ...ledger(null, [p]), stops: { nextNew: 0.2, unseenPerKloc: 1, max: 40 } } as unknown as SaturationLedger;
    expect(gatesOf(old).filter((g) => g.off).map((g) => g.label)).toEqual(['yield off', 'found off']);
    const set = { ...ledger(null, [p]), stops: { nextNew: 0.2, unseenPerKloc: 1, max: 40, nextYield: 2, off: ['new'] } } as unknown as SaturationLedger;
    const gates = gatesOf(set);
    expect(gates.filter((g) => g.off).map((g) => g.key)).toEqual(['nextNew', 'found']);
    expect(gates.find((g) => g.key === 'yield')!.ratioOf(p)).toBe(0.5);
  });
});

describe('GateChart', () => {
  it('draws a line per gate and the watched next yield from pass 2, and nothing for one pass', () => {
    const passes = [pass(1, {}), pass(2, { unseen: 2, nextNew: 0.5, nextUsd: 1, nextYield: 2 }), pass(3, { unseen: 1, nextNew: 0.3, nextUsd: 1.5, nextYield: 1 })];
    const { container } = render(<GateChart ledger={ledger(null, passes)} />);
    expect([...container.querySelectorAll('g > polyline:first-child')].map((p) => p.getAttribute('points')!.split(' ').length)).toEqual([2, 2, 2, 2, 2]);
    expect(render(<GateChart ledger={ledger(null, [pass(1, {})])} />).container.innerHTML).toBe('');
  });

  describe('its width', () => {
    afterEach(() => vi.unstubAllGlobals());

    it("is its box's, for a chart mounted before the area had a pass to draw", () => {
      const seen = new Map<Element, (w: number) => void>();
      vi.stubGlobal('ResizeObserver', class {
        constructor(private readonly cb: (entries: unknown[]) => void) {}
        observe(el: Element) { seen.set(el, (width) => this.cb([{ contentRect: { width, height: 90 } }])); }
        disconnect() {}
      });
      const { container, rerender } = render(<GateChart ledger={ledger(null, [pass(1, {})])} />);
      rerender(<GateChart ledger={ledger(null, [pass(1, {}), pass(2, { unseen: 2 })])} />);
      const svg = container.querySelector('svg[role="img"]')!;
      act(() => seen.get(svg.parentElement!)?.(600));
      expect(svg.getAttribute('width')).toBe('600');
    });
  });

  it('marks every landed fix run: just past its pass, after the last, before the axis, and side by side at one spot', () => {
    const passes = [2, 3, 4].map((n) => pass(n, { unseen: 2, nextNew: 0.5, nextUsd: 1 }));
    const fixLandings = [{ run: 36, after: 0 }, { run: 38, after: 3 }, { run: 39, after: 3 }, { run: 40, after: 4 }];
    const { container } = render(<GateChart ledger={{ ...ledger(null, passes), fixLandings }} />);
    expect([...container.querySelectorAll('line title')].map((t) => t.textContent)).toEqual([
      'Fix run 36 landed before the first pass', 'Fix run 38 landed after pass 3', 'Fix run 39 landed after pass 3', 'Fix run 40 landed after pass 4',
    ]);
    expect(fixMarksOf(fixLandings, 4).map((f) => [f.at, f.nudge])).toEqual([[2, 1], [3, 1], [3, 2], [4, 1]]);
  });

  it('draws a fix run that landed after the last pass just past that pass, with no room right of it', () => {
    const passes = [2, 3, 4].map((n) => pass(n, { unseen: 2, nextNew: 0.5, nextUsd: 1 }));
    const { container } = render(<GateChart ledger={{ ...ledger(null, passes), fixLandings: [{ run: 40, after: 4 }] }} />);
    const fixX = container.querySelector('line title')!.parentElement!.getAttribute('x1');
    const lastTick = [...container.querySelectorAll('text')].findLast((t) => t.textContent === '4')!;
    expect(Number(fixX)).toBe(Number(lastTick.getAttribute('x')) + 3);
  });

  it('makes room right of the last pass for every fix line past it', () => {
    const passes = [2, 3, 4].map((n) => pass(n, { unseen: 2, nextNew: 0.5, nextUsd: 1 }));
    const { container } = render(<GateChart ledger={{ ...ledger(null, passes), fixLandings: [40, 41, 42].map((run) => ({ run, after: 4 })) }} />);
    const xs = [...container.querySelectorAll('line title')].map((t) => Number(t.parentElement!.getAttribute('x1')));
    const width = Number(container.querySelector('svg')!.getAttribute('width') ?? container.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[2]);
    expect(Math.max(...xs)).toBeLessThan(width);
  });

  it('calls out every gate at the pass nearest the pointer, beside its threshold, a tripped one in the secondary accent, and drops it on leaving', () => {
    const passes = [pass(2, { unseen: 2, nextNew: 0.5, nextUsd: 1, nextYield: 1.25 }), pass(3, { unseen: 1, nextNew: 0.3, nextUsd: 1.5, nextYield: 0.5 })];
    const { container } = render(<GateChart ledger={ledger(null, passes)} />);
    const svg = container.querySelector('svg')!;
    fireEvent.pointerMove(svg, { clientX: 0 });
    const rows = [...screen.getByRole('tooltip').querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent));
    expect(rows).toEqual([['unseen', '2.0', 'under 1'], ['new', '50.0%', 'under 20%'], ['price', '$1.00', 'over $2.00'], ['yield', '1.25', 'under 1'], ['found off', '60.0%', '90% or more']]);
    expect([...screen.getByRole('tooltip').querySelectorAll('tr')].map((r) => r.className.includes('trips'))).toEqual([false, false, false, false, false]);
    fireEvent.pointerMove(svg, { clientX: 10_000 });
    expect([...screen.getByRole('tooltip').querySelectorAll('tr')].map((r) => r.className.includes('trips'))).toEqual([false, false, false, true, false]);
    fireEvent.pointerLeave(svg);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it("reads the y ticks in a line's own figures while it is pointed at, and the ratios again after; a gate drawn against 1 only tints them", () => {
    const passes = [pass(2, { unseen: 2, nextNew: 0.5, nextUsd: 1, nextYield: 2 }), pass(3, { unseen: 1, nextNew: 0.3, nextUsd: 1.5, nextYield: 1 })];
    const { container } = render(<GateChart ledger={ledger(null, passes)} />);
    const ticks = () => [...container.querySelectorAll('text')].map((t) => t.textContent).filter((x) => x !== '2' && x !== '3');
    expect(ticks()).toEqual(['¼', '1', '4', '16']);
    const hits = container.querySelectorAll('g > polyline:last-child');
    fireEvent.pointerEnter(hits[1]!);
    expect(ticks()).toEqual(['5%', '20%', '80%', '']);
    fireEvent.pointerLeave(hits[1]!);
    fireEvent.pointerDown(hits[2]!);
    expect(ticks()).toEqual(['$8', '$2', '$.5', '$.13']);
    fireEvent.pointerLeave(hits[2]!);
    expect(ticks()).toEqual(['¼', '1', '4', '16']);
    fireEvent.pointerEnter(hits[3]!);
    expect(ticks()).toEqual(['¼', '1', '4', '16']);
    expect(container.querySelector('text')!.getAttribute('class')).toMatch(/tinted/);
    fireEvent.pointerLeave(hits[3]!);
    expect([0.0625, 0.25, 1.5, 12.4].map(short)).toEqual(['.063', '.25', '1.5', '12']);
  });
});
