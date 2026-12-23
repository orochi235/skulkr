import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AuditArea } from '@dash/audits/skulkrMap.types';
import { delveQueueText, UnscouredArea, unscouredInfoOf, unscouredRoundsOf, unscouredScopeOf, unscouredScourOf } from './UnscouredArea';

const svg3 = {
  id: 'svg.part3', group: 'svg', files: 37, status: 'due', queue: 133, passes: [{}, {}, {}, {}], stage: null, staleLines: 1706, openFindings: 2,
  last: { round: 66, date: '2026-11-21', a: 8, b: 3, shared: 2, distinct: 9, est: 6.6, left: 1.2, leftCorrected: 1.4 },
} as unknown as AuditArea;
const svg2 = { ...svg3, id: 'svg.part2', files: 39, last: null, passes: [], staleLines: undefined, openFindings: undefined, priority: 5 } as unknown as AuditArea;
const subareas = [{ id: 'svg.part2_1', parent: 'svg.part2', files: 15 }, { id: 'svg.part2_2', parent: 'svg.part2', files: 8 }];
const lines = { 'svg.part3': 4547, 'svg.part2_2': 1249 };
const targets = { 'svg.part3': 2600, 'svg.part2_2': 1000, 'svg.part1': null };

describe('an area no delve has read', () => {
  it('says how scour cut a whole area, its lines, and where it waits in the delve queue', () => {
    const info = unscouredInfoOf('svg.part3', subareas, lines, targets, ['x', 'y', 'svg.part3', 'z'], 1, [svg3, svg2]);
    expect(unscouredScopeOf(info)).toEqual([['files', 37], ['lines', '4.5k'], ['target', '2.6k'], ['cut', 'whole']]);
    expect(unscouredScourOf(info)).toEqual([['delve queue', '2 of 3']]);
  });

  it('gives its lines of code where the service counts them', () => {
    const info = unscouredInfoOf('svg.part3', subareas, lines, targets, [], 0, [svg3], { 'svg.part3': 3100 });
    expect(unscouredScopeOf(info)).toContainEqual(['code lines', '3.1k']);
  });

  it('names a subarea\'s part and parent, its parent\'s rounds, and its tier', () => {
    const info = unscouredInfoOf('svg.part2_2', subareas, lines, targets, [], 0, [svg3, svg2]);
    expect(unscouredScopeOf(info)).toEqual([['files', 8], ['lines', '1.2k'], ['target', '1.0k'], ['cut', 'part 2 of 2'], ['parent', 'svg.part2']]);
    expect(info.rounds?.id).toBe('svg.part2');
    expect(unscouredScourOf(info)).toEqual([['delve queue', 'not queued'], ['tier', 'priority 5']]);
    expect(unscouredRoundsOf(svg2)).toEqual([['passes', 0], ['last', 'never audited'], ['changed since', '0'], ['open findings', 0]]);
  });

  it('marks a control and leaves the target out when the service sent none', () => {
    expect(unscouredScopeOf(unscouredInfoOf('svg.part1', [], {}, targets, [], 0, []))).toContainEqual(['target', 'none (control)']);
    expect(unscouredScopeOf(unscouredInfoOf('svg.part3', [], lines, {}, [], 0, [svg3])).map(([k]) => k)).toEqual(['files', 'lines', 'cut']);
  });

  it('counts the live run\'s plan apart from the queue behind it', () => {
    expect(delveQueueText('b', ['a', 'b', 'c'], 2)).toBe('planned in the live run (2 of 2)');
    expect(delveQueueText('c', ['a', 'b', 'c'], 2)).toBe('1 of 1');
  });

  it('gives the rounds\' last pass, what it left, and what changed since', () => {
    expect(unscouredRoundsOf(svg3)).toEqual([
      ['passes', 4], ['last', 'round 66, 2026-11-21'], ['found', '9.0'], ['left', '1.4', true], ['changed since', '1.7k'], ['open findings', 2],
    ]);
  });

  it('draws its scope, scour, and rounds boxes under its name', () => {
    render(<UnscouredArea info={unscouredInfoOf('svg.part3', subareas, lines, targets, ['svg.part3'], 0, [svg3])} />);
    expect(screen.getByRole('heading', { name: 'svg.part3' })).toBeInTheDocument();
    expect(screen.getByText('Not delved yet: no scour ledger.')).toBeInTheDocument();
    for (const box of ['Scope', 'Scour', 'Rounds']) expect(screen.getByRole('group', { name: box })).toBeInTheDocument();
  });
});
