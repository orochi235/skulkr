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

  it('passes over a defect no longer open, keeping one waiting on a question', () => {
    const state = (s: string) => ({ state: s, reason: null, run: null, tile: 'waiting' });
    const states = { D1: state('closed'), D3: state('question') } as never;
    expect(mostCommonOf({ defects, states }, 1)).toMatchObject({ defect: { id: 'D3' }, seen: 3 });
    expect(mostCommonOf({ defects, states: { ...(states as object), D3: state('fixed') } as never }, 1)).toMatchObject({ defect: { id: 'D2' }, seen: 2 });
  });
});
