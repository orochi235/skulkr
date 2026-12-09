import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DelveChart, DelveKey, spanOf, stacksOf } from './DelveChart';
import { TALL_RESOLVED } from './StackFold';
import { unsettledFoundOf } from './fixStatus';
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
    expect(container.querySelectorAll('title')).toHaveLength(5);
    expect(screen.queryByText(/not found yet/)).toBeNull();
  });

  it('marks the spot each pass out will stack on, live only: the passes its jobs name, none between passes', () => {
    const under = (c: HTMLElement) => [...c.querySelectorAll('title')].map((t) => t.textContent).filter((t) => /under way/.test(t ?? ''));
    expect(under(render(<DelveChart ledger={ledger} max={40} live />).container)).toEqual([]);
    const running = { pid: 1, since: '', does: 'delve', max: 40, jobs: [{ key: '4-claude' }, { key: '5-codex' }], log: [] };
    expect(under(render(<DelveChart ledger={{ ...ledger, running } as unknown as SaturationLedger} max={40} live />).container)).toEqual(['pass 4 · under way', 'pass 5 · under way']);
    expect(under(render(<DelveChart ledger={ledger} />).container)).toEqual([]);
  });

  it('stacks a neutral tile for each finding a pass out has written so far, before the pass folds', () => {
    const running = { pid: 1, since: '', does: 'delve', max: 40, jobs: [{ key: '4-claude', found: 2 }, { key: '4-codex', found: 1 }, { key: '5-claude' }], log: [] };
    const { container } = render(<DelveChart ledger={{ ...ledger, running } as unknown as SaturationLedger} max={40} live />);
    const found = [...container.querySelectorAll('g[data-tile]')].filter((g) => g.getAttribute('data-tile')!.startsWith('4:'));
    expect(found.map((g) => g.querySelector('title')!.textContent)).toEqual(['pass 4 · found 1 of 3, matched when the pass folds', 'pass 4 · found 2 of 3, matched when the pass folds', 'pass 4 · found 3 of 3, matched when the pass folds']);
    expect(container.querySelectorAll('g[data-tile^="5:"]')).toHaveLength(0);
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

  const tiledPasses = (root: Element) => [...new Set([...root.querySelectorAll('g[data-tile]')].map((g) => g.getAttribute('data-tile')!.split(':')[0]))];
  const folds = (root: Element) => [...root.querySelectorAll('[role="button"]')].map((b) => b.getAttribute('aria-label'));

  it('folds a run of passes whose findings are all resolved into one column a click unfolds and the bar under it folds again', () => {
    const fix = { batches: [], ask: [], statuses: { D1: { status: 'fixed' as const, run: 1, branch: 'b', verified: true }, D3: { status: 'fixed' as const, run: 1, branch: 'b', verified: true } } };
    const { container } = render(<DelveChart ledger={{ ...ledger, fix, fixLandings: [{ run: 1, after: 0 }] }} fold />);
    expect(tiledPasses(container)).toEqual(['3']);
    expect(folds(container)).toEqual(['passes 1–2 folded, every finding resolved · click to unfold']);
    expect([...container.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['1–2', '3']);
    fireEvent.click(container.querySelector('[role="button"]')!);
    expect(tiledPasses(container)).toEqual(['1', '2', '3']);
    expect(folds(container)).toEqual(['fold passes 1–2 again']);
    fireEvent.click(container.querySelector('[role="button"]')!);
    expect(tiledPasses(container)).toEqual(['3']);
  });

  it('folds a tall run of resolved findings in a stack into one tile a click unfolds and the bar beside it folds again', () => {
    const many = Array.from({ length: 10 }, (_, i) => defect(`D${i + 1}`, [1]));
    const statuses = Object.fromEntries(many.slice(0, TALL_RESOLVED).map((d) => [d.id, { status: 'fixed' as const, run: 1, branch: 'b', verified: true }]));
    const tall = { ...ledger, occasions: 1, defects: many, fix: { batches: [], ask: [], statuses }, fixLandings: [{ run: 1, after: 0 }] };
    const { container } = render(<DelveChart ledger={tall} fold />);
    expect(container.querySelectorAll('g[data-tile]')).toHaveLength(10 - TALL_RESOLVED);
    expect(folds(container)).toEqual([`pass 1 · ${TALL_RESOLVED} resolved findings folded · click to unfold`]);
    fireEvent.click(container.querySelector('[role="button"]')!);
    expect(container.querySelectorAll('g[data-tile]')).toHaveLength(10);
    expect(folds(container)).toEqual([`fold pass 1's ${TALL_RESOLVED} resolved findings again`]);
    const short = { ...tall, fix: { ...tall.fix, statuses: Object.fromEntries(Object.entries(statuses).slice(1)) } };
    expect(folds(render(<DelveChart ledger={short} fold />).container)).toEqual([]);
  });

  it('folds no pass that still holds an open defect, whatever fix landed after it', () => {
    const { container } = render(<DelveChart ledger={{ ...ledger, fixLandings: [{ run: 1, after: 2 }] }} fold />);
    expect(tiledPasses(container)).toEqual(['1', '2', '3']);
    const spot = render(<DelveChart ledger={{ ...ledger, spotFixes: [{ id: 'D3', verdict: 'fixed', after: 2 }] }} fold />).container;
    expect(tiledPasses(spot)).toEqual(['1', '2', '3']);
  });

  it('settles a spot-fixed defect through the pass it settled after, a later sighting being a recurrence', () => {
    const { container } = render(<DelveChart ledger={{ ...ledger, spotFixes: [{ id: 'D1', verdict: 'not a defect', after: 2 }] }} />);
    const d1 = [...container.querySelectorAll('g[data-tile$=":D1"]')].map((g) => `${g.getAttribute('data-tile')}:${g.getAttribute('class')!.includes('settled')}`);
    expect(d1).toEqual(['1:D1:true', '2:D1:true', '3:D1:false']);
  });

  it('stands each defect no pass saw, carried in from another area, in a column ahead of the passes', () => {
    const carried = { ...defect('D4', []), firstOccasion: null, carried: { area: 'core.gpu', id: 'D39' } };
    const { container } = render(<DelveChart ledger={{ ...ledger, defects: [...defects, carried], distinct: 4 }} />);
    expect(tiledPasses(container)).toEqual(['1', '2', '3', 'in']);
    expect(container.querySelector('g[data-tile="in:D4"] title')!.textContent).toBe('D4, carried in from core.gpu D39 · claim D4');
    expect([...container.querySelectorAll('text')].map((t) => t.textContent)[0]).toBe('in');
  });

  it('draws every pass with folding off', () => {
    const { container } = render(<DelveChart ledger={{ ...ledger, fixLandings: [{ run: 1, after: 2 }] }} />);
    expect(tiledPasses(container)).toEqual(['1', '2', '3']);
  });

  it("draws a live delve's own passes only, numbered from 1, a defect an earlier delve found named as such", () => {
    const { container } = render(<DelveChart ledger={ledger} from={2} />);
    expect(tiledPasses(container)).toEqual(['2', '3']);
    expect([...container.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['1']);
    const titles = [...container.querySelectorAll('g[data-tile] title')].map((t) => t.textContent!.split(' · ').slice(0, 2).join(' '));
    expect(titles.some((t) => t.startsWith('pass 1 ') && t.includes('in an earlier delve'))).toBe(true);
    expect(titles.every((t) => !t.startsWith('pass 3 '))).toBe(true);
  });

  it('spans a delve just under way over five passes, up to its cap', () => {
    const fresh = (max: number) => render(<DelveChart ledger={ledger} live max={max} from={4} />).container.querySelector('svg')!.getAttribute('viewBox');
    expect(fresh(40)).toBe(`0 0 ${5 * 38} 30`);
    expect(fresh(5)).toBe(`0 0 ${2 * 38} 30`);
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

  it("counts as found only the defects a fix has not settled every sighting of", () => {
    expect(unsettledFoundOf(ledger)).toBe(3);
    const fixed: SaturationLedger = { ...ledger, defects: defects.map((d) => ({ ...d, registry: { id: d.id, status: 'fixed', sha: null } })) };
    expect(unsettledFoundOf(fixed)).toBe(0);
    expect(unsettledFoundOf({ ...ledger, spotFixes: [{ id: 'D1', verdict: 'fixed', after: 2 }] })).toBe(3);
    expect(unsettledFoundOf({ ...ledger, spotFixes: [{ id: 'D1', verdict: 'fixed', after: 3 }] })).toBe(2);
  });
});
