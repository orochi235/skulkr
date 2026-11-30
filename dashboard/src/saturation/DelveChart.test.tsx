import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DelveChart, DelveKey, spanOf, stacksOf } from './DelveChart';
import type { SaturationLedger } from './saturation.types';

const defect = (id: string, seenAt: number[]) => ({
  id, claim: `claim ${id}`, where: 'x.ts:1', severity: '', sightings: seenAt.length, seenAt, firstOccasion: seenAt[0] ?? null, sources: ['claude'], onlyBy: null, registry: null,
});

const defects = [defect('D2', [3]), defect('D1', [1, 2, 3]), defect('D3', [2])];
const ledger: SaturationLedger = {
  id: 'core', area: 'core', commit: 'c0ffee', files: 3, occasions: 3, sources: { claude: 3 }, costUsd: 5, distinct: 3,
  total: 5.4, unseen: 2.4, nextNew: 0.4, nextUsd: null, lines: null, defectsPerKloc: null, unseenPerKloc: null, limit: { usd: 1.5, times: null, goingUsd: null, text: '$1.50' }, usdPerKloc: null, passes: [], stopped: null, updated: null, running: null, defects,
};

describe('DelveChart', () => {
  it('colors the first sighting of a defect set aside to ask, or answered with a question, as waiting on a decision, and keys it', () => {
    const fix = { lastRun: null, batches: [], ask: ['D1', 'D2'], statuses: { D3: { status: 'question' as const, run: 1, branch: null } } };
    const { container } = render(<DelveChart ledger={{ ...ledger, fix } as SaturationLedger} />);
    const held = [...container.querySelectorAll('g')].filter((g) => g.className.baseVal.split(' ').some((c) => /held/.test(c)));
    const first = held.filter((g) => g.className.baseVal.split(' ').some((c) => /^_?held(_|$)/.test(c)));
    expect(first.map((g) => g.querySelector('title')!.textContent!.split(' · ').slice(0, 2).join(' ')).sort()).toEqual(['pass 1 D1, new, seen again since', 'pass 2 D3, new, not seen again', 'pass 3 D2, new, not seen again']);
    expect(held).toHaveLength(5);
    render(<DelveKey held />);
    expect(screen.getByText('needs a decision')).toBeInTheDocument();
  });

  it("stacks each pass's own findings, the ones seen before at the bottom, by whether each was new", () => {
    expect(stacksOf(defects, 3).map((st) => st.map(({ defect: d, novelty }) => `${d.id}:${novelty}`))).toEqual([
      ['D1:new'], ['D1:again', 'D3:lone'], ['D1:again', 'D2:lone'],
    ]);
  });

  it('draws a tile per finding, and gives the defects not found yet only in its name', () => {
    const { container } = render(<DelveChart ledger={ledger} max={40} live />);
    expect(screen.getByRole('img')).toHaveAccessibleName('3 passes, 3 defects found, about 2 not found yet');
    expect(container.querySelectorAll('title')).toHaveLength(6);
    expect(screen.queryByText(/not found yet/)).toBeNull();
  });

  it('marks the spot each pass out will stack on, live only: the passes its jobs name, else the next', () => {
    const under = (c: HTMLElement) => [...c.querySelectorAll('title')].map((t) => t.textContent).filter((t) => /under way/.test(t ?? ''));
    expect(under(render(<DelveChart ledger={ledger} max={40} live />).container)).toEqual(['pass 4 · under way']);
    const running = { pid: 1, since: '', does: 'delve', max: 40, jobs: [{ key: '4-claude' }, { key: '5-codex' }], log: [] };
    expect(under(render(<DelveChart ledger={{ ...ledger, running } as unknown as SaturationLedger} max={40} live />).container)).toEqual(['pass 4 · under way', 'pass 5 · under way']);
    expect(under(render(<DelveChart ledger={ledger} />).container)).toEqual([]);
  });

  it("names a repeat sighting's first pass, and traces every sighting of a hovered defect", () => {
    const { container } = render(<DelveChart ledger={ledger} />);
    const titles = [...container.querySelectorAll('title')].map((t) => t.textContent);
    expect(titles).toContain('pass 3 · D1, seen before in pass 1 · claim D1');
    const tileOf = (title: string) => [...container.querySelectorAll('g')].find((g) => g.querySelector('title')?.textContent === title)!;
    fireEvent.pointerEnter(tileOf('pass 3 · D1, seen before in pass 1 · claim D1'));
    const traced = [...container.querySelectorAll('g')].filter((g) => g.className.baseVal.includes('traced'));
    expect(traced.map((g) => g.querySelector('title')!.textContent!.split(' ·')[0])).toEqual(['pass 1', 'pass 2', 'pass 3']);
    expect(screen.getByRole('img').getAttribute('class')).toContain('tracing');
    fireEvent.pointerLeave(tileOf('pass 3 · D1, seen before in pass 1 · claim D1'));
    expect(screen.getByRole('img').getAttribute('class')).not.toContain('tracing');
  });

  it("fades a resolved defect, fixed or won't fix, every sighting of it", () => {
    const fix = { batches: [], ask: [], statuses: { D1: { status: 'fixed' as const, run: 1, branch: 'scour1-core-b1', verified: true }, D2: { status: 'not a defect' as const, run: 1, branch: null, verified: true } } };
    const { container } = render(<DelveChart ledger={{ ...ledger, fix, fixLandings: [{ run: 1, after: 1 }] }} />);
    const settled = [...container.querySelectorAll('g')].filter((g) => g.className.baseVal.includes('settled'));
    expect(settled.map((g) => g.querySelector('title')!.textContent!.split(' · ')[1]!.split(',')[0])).toEqual(expect.arrayContaining(['D1', 'D2']));
    expect(settled.filter((g) => g.querySelector('title')!.textContent!.includes(' · D1')).length).toBe(3);
  });

  it('collapses a pass whose defects are all resolved, labeling each pass left with its own number', () => {
    const fix = { batches: [], ask: [], statuses: { D3: { status: 'fixed' as const, run: 1, branch: 'b', verified: true } } };
    const { container } = render(<DelveChart ledger={{ ...ledger, fix, fixLandings: [{ run: 1, after: 1 }] }} hideFixed />);
    const passes = [...new Set([...container.querySelectorAll('title')].map((t) => t.textContent!.split(' ·')[0]))];
    expect(passes).toEqual(['pass 1', 'pass 2', 'pass 3']);
    const fixAll = { ...fix, statuses: { ...fix.statuses, D1: fix.statuses.D3, D2: { status: 'not a defect' as const, run: 1, branch: null, verified: true } } };
    const collapsed = render(<DelveChart ledger={{ ...ledger, fix: fixAll, fixLandings: [{ run: 1, after: 1 }] }} hideFixed />).container;
    expect(collapsed.querySelectorAll('title')).toHaveLength(0);
  });

  it('marks a pass that found nothing with a patch on the ground', () => {
    const { container } = render(<DelveChart ledger={{ ...ledger, occasions: 4 }} />);
    expect([...container.querySelectorAll('title')].map((t) => t.textContent)).toContain('pass 4 · no findings');
  });

  it('spans a finished ledger by its passes, and a live one through its newest pass out, up to its cap', () => {
    expect(spanOf(25, 40, false)).toBe(25);
    expect(spanOf(6, 40, true)).toBe(7);
    expect(spanOf(20, 40, true, 22)).toBe(22);
    expect(spanOf(40, 40, true)).toBe(40);
  });
});
