import { describe, expect, it } from 'vitest';
import { mostCommonOf } from './mostCommon';
import type { SaturationDefect } from './saturation.types';

const defect = (id: string, seenAt: number[]) => ({ id, seenAt }) as unknown as SaturationDefect;

describe('mostCommonOf', () => {
  const defects = [defect('D1', [1, 2, 3]), defect('D2', [4, 5]), defect('D3', [3, 4, 5])];

  it('counts only the passes from the delve’s first', () => {
    expect(mostCommonOf({ defects }, 1)).toMatchObject({ defect: { id: 'D1' }, seen: 3 });
    expect(mostCommonOf({ defects }, 4)).toMatchObject({ defect: { id: 'D2' }, seen: 2 });
  });

  it('is null before any of the delve’s passes reports one', () => {
    expect(mostCommonOf({ defects }, 6)).toBeNull();
  });
});
