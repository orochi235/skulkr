import { describe, expect, it } from 'vitest';
import { defectsBatchOf } from './scourFix.mjs';

const planOf = (sizes: number[]) => {
  let k = 0;
  return { batches: sizes.map((n, i) => ({ n: i + 1, defects: Array.from({ length: n }, () => ({ id: `D${++k}`, files: [] })) })), ask: [] };
};

describe('--defects', () => {
  it('sends up to a batch of defects as one batch', () => {
    const plan = planOf([16]);
    expect(defectsBatchOf(plan, plan.batches[0].defects.map((d) => d.id)).defects).toHaveLength(16);
  });

  it("refuses more than a batch holds, naming the plan's batches to send instead", () => {
    const plan = planOf([16, 16, 3]);
    const ids = plan.batches.flatMap((b) => b.defects.map((d) => d.id));
    expect(() => defectsBatchOf(plan, ids)).toThrow(/names 35 defects; a batch holds at most 32.*--batch k\): 1: D1,.*; 3: D33,D34,D35/);
  });
});
