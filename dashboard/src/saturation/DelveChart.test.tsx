import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DelveChart, DelveKey, spanOf, stacksOf } from './DelveChart';
import { TALL_RESOLVED } from './StackFold';
import { unsettledFoundOf } from './fixStatus';
import type { SaturationLedger } from './saturation.types';
import { tileClassOf } from './FixShelf';
import s from './DelveChart.module.css';

const defect = (id: string, seenAt: number[]) => ({
  id, claim: `claim ${id}`, where: 'x.ts:1', severity: '', sightings: seenAt.length, seenAt, firstOccasion: seenAt[0] ?? null, sources: ['claude'], onlyBy: null, registry: null,
});

const defects = [defect('D2', [3]), defect('D1', [1, 2, 3]), defect('D3', [2])];
const ledger: SaturationLedger = {
  id: 'core', area: 'core', commit: 'c0ffee', files: 3, occasions: 3, sources: { claude: 3 }, costUsd: 5, distinct: 3,
  total: 5.4, unseen: 2.4, nextNew: 0.4, nextUsd: null, lines: null, defectsPerKloc: null, unseenPerKloc: null, limit: { usd: 1.5, times: null, goingUsd: null, text: '$1.50' }, usdPerKloc: null, passes: [], stopped: null, updated: null, running: null, defects,
};

const closedIn = (ids: readonly string[]): NonNullable<SaturationLedger['states']> =>
  Object.fromEntries(ids.map((id) => [id, { state: 'closed', reason: 'landed', run: 1, tile: 'fixed' } as const]));

describe('DelveChart', () => {
  it('colors the first sighting of a defect set aside to ask, or answered with a question, as waiting on a decision, and keys it', () => {
    const question = (tile: 'waiting' | 'question') => ({ state: 'question', reason: null, run: tile === 'question' ? 1 : null, tile }) as const;
    const { container } = render(<DelveChart ledger={{ ...ledger, states: { D1: question('waiting'), D2: question('waiting'), D3: question('question') } }} />);
    const held = [...container.querySelectorAll('g')].filter((g) => g.className.baseVal.split(' ').some((c: string) => /held/.test(c)));
    const first = held.filter((g) => g.className.baseVal.split(' ').some((c: string) => /^_?held(_|$)/.test(c)));
    expect(first.map((g) => g.querySelector('title')!.textContent!.split(' · ').slice(0, 2).join(' ')).sort()).toEqual(['pass 1 D1, new, seen again since', 'pass 2 D3, new, not seen again', 'pass 3 D2, new, not seen again']);
    expect(held).toHaveLength(5);
    render(<DelveKey held />);
    expect(screen.getByText('needs a decision')).toBeInTheDocument();
  });

  it("colors a tile by its defect's fix status where asked, a duplicate as its original, a repeat dimmed, and by novelty with no fix plan", () => {
    const hot = { ...defect('D1', [1, 2, 3]), sightings: 9 };
    const planned = {
      ...ledger, defects: [hot, defect('D2', [3]), defect('D3', [2])],
      fix: { batches: [], ask: [], statuses: { D3: { status: 'duplicate', of: 'D2' } } },
      states: { D1: { state: 'open', reason: null, run: null, tile: 'to fix' }, D2: { state: 'open', reason: null, run: 1, tile: 'not fixed' }, D3: { state: 'closed', reason: 'duplicate', run: 1, tile: 'duplicate' } },
    } as unknown as SaturationLedger;
    const classesAt = (root: HTMLElement, tile: string) => root.querySelector(`[data-tile="${tile}"]`)!.getAttribute('class')!.split(' ');
    const { container } = render(<DelveChart ledger={planned} byStatus />);
    expect(classesAt(container, '1:D1')).toEqual([tileClassOf('to fix')]);
    expect(classesAt(container, '2:D1')).toEqual([tileClassOf('to fix'), s.repeat]);
    expect(classesAt(container, '3:D2')).toEqual([tileClassOf('not fixed')]);
    expect(classesAt(container, '2:D3')).toEqual([tileClassOf('not fixed'), s.pastelled, s.settled]);
    expect(classesAt(render(<DelveChart ledger={{ ...planned, fix: null } as SaturationLedger} byStatus />).container, '1:D1')).toEqual([s.new, s.hot]);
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
    const states = { ...closedIn(['D1']), D2: { state: 'closed', reason: 'dismissed', run: 1, tile: 'not a defect' } } as const;
    const { container } = render(<DelveChart ledger={{ ...ledger, states }} />);
    const settled = [...container.querySelectorAll('g')].filter((g) => g.className.baseVal.includes('settled'));
    expect(settled.map((g) => g.querySelector('title')!.textContent!.split(' · ')[1]!.split(',')[0])).toEqual(expect.arrayContaining(['D1', 'D2']));
    expect(settled.filter((g) => g.querySelector('title')!.textContent!.includes(' · D1')).length).toBe(3);
  });

  const tiledPasses = (root: Element) => [...new Set([...root.querySelectorAll('g[data-tile]')].map((g) => g.getAttribute('data-tile')!.split(':')[0]))];
  const folds = (root: Element) => [...root.querySelectorAll('[role="button"]')].map((b) => b.getAttribute('aria-label'));

  it('folds a run of passes whose findings are all resolved into one column a click unfolds and the bar under it folds again', () => {
    const { container } = render(<DelveChart ledger={{ ...ledger, states: closedIn(['D1', 'D3']) }} fold />);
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
    const resolved = many.slice(0, TALL_RESOLVED).map((d) => d.id);
    const tall = { ...ledger, occasions: 1, defects: many, states: closedIn(resolved) };
    const { container } = render(<DelveChart ledger={tall} fold />);
    expect(container.querySelectorAll('g[data-tile]')).toHaveLength(10 - TALL_RESOLVED);
    expect(folds(container)).toEqual([`pass 1 · ${TALL_RESOLVED} resolved findings folded · click to unfold`]);
    fireEvent.click(container.querySelector('[role="button"]')!);
    expect(container.querySelectorAll('g[data-tile]')).toHaveLength(10);
    expect(folds(container)).toEqual([`fold pass 1's ${TALL_RESOLVED} resolved findings again`]);
    const short = { ...tall, states: closedIn(resolved.slice(1)) };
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

  it('draws no tile for a defect no pass saw, carried in from another area', () => {
    const carried = { ...defect('D4', []), firstOccasion: null, carried: { area: 'core.gpu', id: 'D39' } };
    const { container } = render(<DelveChart ledger={{ ...ledger, defects: [...defects, carried], distinct: 4 }} />);
    expect(tiledPasses(container)).toEqual(['1', '2', '3']);
    expect(container.querySelector('g[data-tile$=":D4"]')).toBeNull();
    expect([...container.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['1']);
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

  it("counts a live delve's cap from where its code last moved, so one past that many passes in all still draws", () => {
    const { container } = render(<DelveChart ledger={{ ...ledger, own: 1 }} live max={2} from={3} />);
    expect(tiledPasses(container)).toEqual(['3']);
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toMatch(/^0 0 76 /);
  });

  it('marks a pass that found nothing with a patch on the ground', () => {
    const { container } = render(<DelveChart ledger={{ ...ledger, occasions: 4 }} />);
    expect([...container.querySelectorAll('title')].map((t) => t.textContent)).toContain('pass 4 · no findings');
  });

  it('spans a finished ledger by its passes, and a live one through its newest pass out', () => {
    expect(spanOf(25, false)).toBe(25);
    expect(spanOf(6, true, 7)).toBe(7);
    expect(spanOf(20, true, 22)).toBe(22);
    expect(spanOf(40, true)).toBe(40);
  });

  it("counts as found only the defects a fix has not settled every sighting of", () => {
    expect(unsettledFoundOf(ledger)).toBe(3);
    const fixed: SaturationLedger = { ...ledger, states: closedIn(defects.map((d) => d.id)) };
    expect(unsettledFoundOf(fixed)).toBe(0);
    expect(unsettledFoundOf({ ...ledger, spotFixes: [{ id: 'D1', verdict: 'fixed', after: 2 }] })).toBe(3);
    expect(unsettledFoundOf({ ...ledger, spotFixes: [{ id: 'D1', verdict: 'fixed', after: 3 }] })).toBe(2);
  });
});
