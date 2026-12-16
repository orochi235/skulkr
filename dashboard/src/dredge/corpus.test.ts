import { describe, expect, it } from 'vitest';
import { corpusRowsOf, filteredRows, NO_FILTER, tallyBy, toggled, UNCATEGORIZED, type CategoryList } from './corpus';
import type { SaturationLedger } from '@dash/saturation/saturation.types';

const defect = (id: string, registry: string | null, severity = 'medium') => ({ id, claim: `claim ${id}`, where: 'a.ts:1', severity, sightings: 2, seenAt: [], firstOccasion: 1, sources: [], onlyBy: null, registry: registry ? { id: registry, status: 'open', sha: null } : null });
const ledger = (area: string, defects: ReturnType<typeof defect>[], closed: string[] = []) =>
  ({ id: area, area, defects, passes: [], states: Object.fromEntries(closed.map((id) => [id, { state: 'closed', reason: 'landed', run: 1, tile: 'fixed' }])) }) as unknown as SaturationLedger;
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

  it("dates each defect by the pass that first sighted it, a carried one by its donor's, and a closed one by its registry line", () => {
    const passes = (...at: string[]) => at.map((iso, i) => ({ n: i + 1, at: iso }));
    const donor = { ...ledger('a', [{ ...defect('D4', null), firstOccasion: 2 }]), passes: passes('2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z') } as unknown as SaturationLedger;
    const carried = { ...defect('D1', 'd-1'), firstOccasion: null, carried: { area: 'a', id: 'D4', firstSeen: 2 }, registry: { id: 'd-1', status: 'fixed', sha: 'abc', date: '2026-12-05T00:00:00Z' } };
    const receiver = { ...ledger('b', [carried as unknown as ReturnType<typeof defect>], ['D1']), passes: passes('2026-12-03T00:00:00Z') } as unknown as SaturationLedger;
    const [row] = corpusRowsOf([receiver], categories, [donor]);
    expect([row!.foundAt, row!.closedAt]).toEqual([Date.parse('2026-12-02T00:00:00Z'), Date.parse('2026-12-05T00:00:00Z')]);
    // Without its donor at hand it has no date, and a range over first sightings leaves it out.
    const [alone] = corpusRowsOf([receiver], categories);
    expect(alone!.foundAt).toBeNull();
    const range = { mode: 'found' as const, from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2026-12-02T00:00:00Z') };
    expect(filteredRows([row!, alone!], { ...NO_FILTER, range }).map((r) => r.foundAt)).toEqual([row!.foundAt]);
  });
});
