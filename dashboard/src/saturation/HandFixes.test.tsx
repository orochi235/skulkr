import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HandFixes, spotAreasOf, tileDefectOf, HandFixTimes, headTextOf, hmText, shelfOf, spanText } from './HandFixes';
import { FixShelf, shelfCountsOf } from './FixShelf';
import type { HandFixBatch } from './saturation.types';

const landed: HandFixBatch = { n: 5, phase: 'landed', start: '2026-11-30T19:38:04-05:00', fixedAt: '2026-11-30T19:51:57-05:00', landedAt: '2026-11-30T19:56:02-05:00', fixed: 12 };
const live: HandFixBatch = { n: 8, phase: 'fixing', start: '2026-11-30T21:36:08-05:00', fixedAt: null, landedAt: null, fixed: 5, size: 12 };

describe('hand-fix card', () => {
  it('spells spans to the second, hours only past an hour', () => {
    expect(spanText(545)).toBe('9m05s');
    expect(spanText(4164)).toBe('1h09m');
    expect(spanText(2 * 86_400 + 3 * 3600 + 59 * 60)).toBe('2d03h');
    expect(spanText(86_400 + 300)).toBe('1d');
    expect(spanText(null)).toBe('–');
  });

  it('heads with the live batch, then its landing time once landed', () => {
    const now = Date.parse('2026-11-30T22:00:30-05:00');
    expect(headTextOf(live, 12, now)).toBe('batch 8 · 5/12 · 24m · fixing');
    expect(headTextOf({ ...live, phase: 'landing' }, 12, now)).toBe('batch 8 · 5/12 · 24m · landing');
    expect(headTextOf(landed, 12, now)).toBe('batch 5 · 12/12 · landed 17m58s');
  });

  it('lists each earlier batch with its fixes and its fixing, landing and whole times', () => {
    render(<HandFixTimes data={{ per: 12, batches: [landed, live] }} stamp={{ asOf: Date.parse('2026-11-30T22:00:30-05:00'), arrived: performance.now() }} />);
    expect(screen.getByLabelText('Spot fix round times').querySelector('header')!.textContent).toBe('Spot fix roundsbatch 8 · 5/12 · 24m · fixing');
    const cells = screen.getByRole('table').querySelectorAll('tr')[1]!.querySelectorAll('td');
    expect([...cells].map((c) => c.textContent)).toEqual(['5', '12', '14m', '4m', '18m']);
  });
});

describe('HandFixes', () => {
  it('draws the newest batch as a live run: pill, branch, phase, hero and shelf', () => {
    render(<HandFixes data={{ per: 12, batches: [landed, live] }} ledgers={[]} onPickDefect={() => {}} stamp={{ asOf: Date.parse('2026-11-30T22:00:30-05:00'), arrived: performance.now() }} />);
    const card = screen.getByLabelText('Spot fix rounds');
    expect(card.querySelector('header')!.textContent).toMatch(/^spotinline-spot-fixes-8fixingbatch /);
    expect(card.textContent).toContain('avg. per fix');
    expect(card.textContent).not.toContain('running');
    expect(card.textContent).toContain('fixed5/12');
  });

  it('draws no card once the newest batch has landed', () => {
    render(<HandFixes data={{ per: 12, batches: [live, landed] }} ledgers={[]} onPickDefect={() => {}} stamp={{ asOf: Date.parse('2026-11-30T22:00:30-05:00'), arrived: performance.now() }} />);
    expect(screen.queryByLabelText('Spot fix rounds')).toBeNull();
  });
});

describe('tileDefectOf', () => {
  it("finds a tile's ledger and defect by its `<area> <id>`, and none for a tile still to do", () => {
    const ledgers = [{ id: 'svg.part2_1', defects: [{ id: 'D5' }] }] as never;
    expect(tileDefectOf(ledgers, 'svg.part2_1 D5')).toMatchObject({ ledger: { id: 'svg.part2_1' }, id: 'D5' });
    expect(tileDefectOf(ledgers, 'to do 3')).toBeNull();
    expect(tileDefectOf(ledgers, 'other D1')).toBeNull();
    expect(tileDefectOf(ledgers, null)).toBeNull();
  });

  it("asks for the areas of the newest unlanded batch's fixes, and none once it lands", () => {
    const fix = (area: string, id: string) => ({ area, id, sha: 'a', at: '' });
    const batch = { ...live, defects: [fix('b', 'D1'), fix('a', 'D2'), fix('b', 'D3')] };
    expect(spotAreasOf({ per: 12, batches: [landed, batch] })).toEqual(['a', 'b']);
    expect(spotAreasOf({ per: 12, batches: [{ ...batch, phase: 'landed' }] })).toEqual([]);
    expect(spotAreasOf(null)).toEqual([]);
  });
});

describe('shelfOf', () => {
  it('draws a batch as one shelf batch: its fixes merging until it lands, then waiting tiles up to per', () => {
    const b = { n: 9, phase: 'landing' as const, start: null, fixedAt: null, landedAt: null, fixed: 2,
      defects: [{ area: 'tiles', id: 'D9', sha: 'a', at: '' }, { area: 'hud', id: 'D1', sha: 'b', at: '' }] };
    const shelf = shelfOf(b, 4);
    expect(shelf.batches[0]!.defects.map((d) => d.id)).toEqual(['tiles D9', 'hud D1', 'to do 1', 'to do 2']);
    expect(shelfCountsOf(shelf)).toEqual([['waiting', 2], ['merging', 2]]);
    expect(shelfCountsOf(shelf, new Set([9]))).toEqual([['waiting', 2], ['fixed', 2]]);
  });

  it('marks the next fix fixing while the batch fixes, so its tile breathes', () => {
    const b = { n: 9, phase: 'fixing' as const, start: null, fixedAt: null, landedAt: null, fixed: 1,
      defects: [{ area: 'tiles', id: 'D9', sha: 'a', at: '' }] };
    const shelf = shelfOf(b, 3);
    expect(shelf.statuses['to do 1']?.status).toBe('fixing');
    expect(shelf.statuses['to do 2']).toBeUndefined();
    expect(shelfOf({ ...b, defects: [b.defects[0]!, { area: 'hud', id: 'D1', sha: 'b', at: '' }, { area: 'hud', id: 'D2', sha: 'c', at: '' }] }, 3).statuses['to do 1']).toBeUndefined();
  });

  it('names its tiles\' spot fix round, not a fix run', () => {
    const b = { n: 9, phase: 'fixing' as const, start: null, fixedAt: null, landedAt: null, fixed: 1,
      defects: [{ area: 'tiles', id: 'D9', sha: 'a', at: '' }] };
    const { container } = render(<FixShelf shelf={shelfOf(b, 2)} />);
    const titles = [...container.querySelectorAll('title')].map((t) => t.textContent);
    expect(titles).toEqual(['tiles D9 · batch 9 · merging (spot fix round 9)', 'to do 1 · batch 9 · fixing (spot fix round 9)']);
  });
});

describe('hmText', () => {
  it('spells spans in hours and minutes only, days folded into hours', () => {
    expect(hmText(545)).toBe('9m');
    expect(hmText(4164)).toBe('1h09m');
    expect(hmText(2 * 86_400 + 3 * 3600 + 3 * 60)).toBe('51h03m');
    expect(hmText(null)).toBe('–');
  });
});
