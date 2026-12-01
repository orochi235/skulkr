import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HandFixes, headTextOf, spanText } from './HandFixes';
import type { HandFixBatch } from './saturation.types';

const landed: HandFixBatch = { n: 5, phase: 'landed', start: '2026-11-30T19:38:04-05:00', fixedAt: '2026-11-30T19:51:57-05:00', landedAt: '2026-11-30T19:56:02-05:00', fixed: 12 };
const live: HandFixBatch = { n: 8, phase: 'fixing', start: '2026-11-30T21:36:08-05:00', fixedAt: null, landedAt: null, fixed: 5 };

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
    render(<HandFixes data={{ per: 12, batches: [landed, live] }} stamp={{ asOf: Date.parse('2026-11-30T22:00:30-05:00'), arrived: performance.now() }} />);
    expect(screen.getByRole('heading').textContent).toBe('Hand fixes');
    expect(screen.getByLabelText('Hand fixes').querySelector('header')!.textContent).toBe('Hand fixesbatch 8 · 5/12 · 24m · fixing');
    const cells = screen.getAllByRole('row')[1]!.querySelectorAll('td');
    expect([...cells].map((c) => c.textContent)).toEqual(['5', '12', '13m53s', '4m05s', '17m58s']);
  });
});
