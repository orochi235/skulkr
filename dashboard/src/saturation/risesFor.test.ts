import { describe, expect, it } from 'vitest';
import type { AuditArea } from '@dash/audits/skulkrMap.types';
import { risesFor } from './SaturationMap';

const area = (id: string, saturation: object) => ({ id, saturation }) as unknown as AuditArea;
const open = (...counts: number[]) => counts.map((n, i) => area(`a${i}`, { open: n }));

describe('risesFor', () => {
  it('caps the height one defect stands for, the rest still in proportion', () => {
    expect([...risesFor(open(1, 3, 0), 'saturationOpen', 28, 4)!]).toEqual([['a0', 4], ['a1', 12]]);
  });

  it('keeps the highest area at the most height once its defects reach it', () => {
    expect([...risesFor(open(14, 7), 'saturationOpen', 28, 4)!]).toEqual([['a0', 28], ['a1', 14]]);
  });

  it('leaves a metric that counts no defects uncapped', () => {
    expect([...risesFor([area('a', { costUsd: 2 })], 'saturationSpend', 28, 4)!]).toEqual([['a', 28]]);
  });

  it('is null flat, or with nothing to raise', () => {
    expect(risesFor(open(2), 'flat', 28, 4)).toBeNull();
    expect(risesFor(open(0), 'saturationOpen', 28, 4)).toBeNull();
  });
});
