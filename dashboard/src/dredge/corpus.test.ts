import { describe, expect, it } from 'vitest';
import { corpusRowsOf, filteredRows, NO_FILTER, tallyBy, toggled, UNCATEGORIZED, type CategoryList } from './corpus';
import type { SaturationLedger } from '@dash/saturation/saturation.types';

const defect = (id: string, registry: string | null, severity = 'medium') => ({ id, claim: `claim ${id}`, where: 'a.ts:1', severity, sightings: 2, seenAt: [], firstOccasion: 1, sources: [], onlyBy: null, registry: registry ? { id: registry, status: 'open', sha: null } : null });
const ledger = (area: string, defects: ReturnType<typeof defect>[], closed: string[] = []) =>
  ({ id: area, area, defects, states: Object.fromEntries(closed.map((id) => [id, { state: 'closed', reason: 'landed', run: 1, tile: 'fixed' }])) }) as unknown as SaturationLedger;
const categories: CategoryList = {
  version: 1, taxonomy: [{ id: 'lifecycle', what: 'leaks' }], uncategorized: 1,
  byId: { 'd-1': { category: 'lifecycle', cause: 'no dispose', scenario: 'close twice', size: 'line' }, 'd-2': { category: null, cause: null, scenario: null, size: null } },
};

describe('the dredged corpus', () => {
  it("joins each defect to its registry line's category and triage, and reads its state", () => {
    const rows = corpusRowsOf([ledger('a', [defect('D1', 'd-1'), defect('D2', 'd-2')], ['D1']), ledger('b', [defect('D1', null, 'high')])], categories);
    expect(rows.map((r) => [r.key, r.category, r.state, r.cause])).toEqual([
      ['a/D1', 'lifecycle', 'closed', 'no dispose'], ['a/D2', UNCATEGORIZED, 'open', null], ['b/D1', UNCATEGORIZED, 'open', null],
    ]);
    expect(tallyBy(rows, (r) => r.category)).toEqual([{ key: UNCATEGORIZED, open: 2, closed: 0, total: 2 }, { key: 'lifecycle', open: 0, closed: 1, total: 1 }]);
    const f = { ...NO_FILTER, categories: [UNCATEGORIZED], severities: ['high'] };
    expect(filteredRows(rows, f).map((r) => r.key)).toEqual(['b/D1']);
    // A facet's own counts leave its own choice out.
    expect(filteredRows(rows, f, ['severities']).map((r) => r.key)).toEqual(['a/D2', 'b/D1']);
    expect(filteredRows(rows, { ...NO_FILTER, state: 'closed' }).map((r) => r.key)).toEqual(['a/D1']);
    expect(toggled(toggled([], 'x'), 'x')).toEqual([]);
  });
});
