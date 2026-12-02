import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { batchSizeOf, HandFixes, HandFixTimes, headTextOf, hmText, shelfOf, spanText } from './HandFixes';
import { shelfCountsOf } from './FixShelf';
import type { HandFixBatch } from './saturation.types';

const landed: HandFixBatch = { n: 5, phase: 'landed', start: '2026-11-30T19:38:04-05:00', fixedAt: '2026-11-30T19:51:57-05:00', landedAt: '2026-11-30T19:56:02-05:00', fixed: 12 };
// Twelve blocking defects open, so a live batch keeps the config's cap of 12.
const TWELVE = [{ area: 'a', blocking: Array.from({ length: 12 }, (_, i) => `D${i + 1}`) }] as never;
const live: HandFixBatch = { n: 8, phase: 'fixing', start: '2026-11-30T21:36:08-05:00', fixedAt: null, landedAt: null, fixed: 5 };

describe('hand-fix card', () => {
  it('spells spans to the second, hours only past an hour', () => {
    expect(spanText(545)).toBe('9m05s');
    expect(spanText(4164)).toBe('1h09m');
    expect(spanText(2 * 86_400 + 3 * 3600 + 59 * 60)).toBe('2d03h');
    expect(spanText(86_400 + 300)).toBe('1d');
    expect(spanText(null)).toBe('–');
  });

  it("sizes a live batch by the blocking defects in play, open or fixed by it, up to the config's cap", () => {
    const rows = [{ area: 'measure', blocking: ['D1'] }, { area: 'animator.timeline', blocking: ['D16', 'D21'] }, { area: 'x', blocking: [] }] as never;
    const batch = { ...live, fixed: 2, defects: [{ area: 'measure', id: 'D1', sha: 'a', at: '' }, { area: 'apps.forge', id: 'D5', sha: 'b', at: '' }] };
    expect(batchSizeOf(batch, 12, rows)).toBe(4);
    expect(batchSizeOf(batch, 3, rows)).toBe(3);
    expect(batchSizeOf(batch, null, rows)).toBeNull();
  });

  it('heads with the live batch, then its landing time once landed', () => {
    const now = Date.parse('2026-11-30T22:00:30-05:00');
    expect(headTextOf(live, 12, now)).toBe('batch 8 · 5/12 · 24m · fixing');
    expect(headTextOf({ ...live, phase: 'landing' }, 12, now)).toBe('batch 8 · 5/12 · 24m · landing');
    expect(headTextOf(landed, 12, now)).toBe('batch 5 · 12/12 · landed 17m58s');
  });

  it('lists each earlier batch with its fixes and its fixing, landing and whole times', () => {
    render(<HandFixTimes data={{ per: 12, batches: [landed, live] }} rows={TWELVE} stamp={{ asOf: Date.parse('2026-11-30T22:00:30-05:00'), arrived: performance.now() }} />);
    expect(screen.getByLabelText('Spot fix round times').querySelector('header')!.textContent).toBe('Spot fix roundsbatch 8 · 5/12 · 24m · fixing');
    const cells = screen.getByRole('table').querySelectorAll('tr')[1]!.querySelectorAll('td');
    expect([...cells].map((c) => c.textContent)).toEqual(['5', '12', '14m', '4m', '18m']);
  });
});

describe('HandFixes', () => {
  it('draws the newest batch as a live run: pill, branch, phase, hero and shelf', () => {
    render(<HandFixes data={{ per: 12, batches: [landed, live] }} rows={TWELVE} stamp={{ asOf: Date.parse('2026-11-30T22:00:30-05:00'), arrived: performance.now() }} />);
    const card = screen.getByLabelText('Spot fix rounds');
    expect(card.querySelector('header')!.textContent).toMatch(/^spotinline-spot-fixes-8fixingbatch /);
    expect(card.textContent).toContain('avg. per fix');
    expect(card.textContent).not.toContain('running');
    expect(card.textContent).toContain('fixed5/12');
  });

  it('draws no card once the newest batch has landed', () => {
    render(<HandFixes data={{ per: 12, batches: [live, landed] }} rows={[]} stamp={{ asOf: Date.parse('2026-11-30T22:00:30-05:00'), arrived: performance.now() }} />);
    expect(screen.queryByLabelText('Spot fix rounds')).toBeNull();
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
});

describe('hmText', () => {
  it('spells spans in hours and minutes only, days folded into hours', () => {
    expect(hmText(545)).toBe('9m');
    expect(hmText(4164)).toBe('1h09m');
    expect(hmText(2 * 86_400 + 3 * 3600 + 3 * 60)).toBe('51h03m');
    expect(hmText(null)).toBe('–');
  });
});
