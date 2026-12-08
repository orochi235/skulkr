import { describe, expect, it } from 'vitest';
import { defectGroupsOf, fixFactsOf, resolvedAtOf, tableGroupsOf } from './LedgerDetail';
import { leftStatOf, limitStatOf, nextDefectStatOf, nextNewFigureClassOf, nextNewStatOf, passStatOf } from './LedgerHero';
import { defectStatesOf, heroCountsOf } from './fixStatus';
import type { SaturationLedger } from './saturation.types';
import hero from './LedgerHero.module.css';

const defect = (id: string, registry: { id: string; status: string; sha: string | null; date?: string | null } | null = null) => ({
  id, claim: `claim ${id}`, where: 'x.ts:1', severity: '', sightings: 1, seenAt: [1], firstOccasion: 1, sources: ['claude'], onlyBy: null, registry,
});

const ledgerWith = (defects: ReturnType<typeof defect>[], statuses = {}) => ({
  defects, fix: { batches: [], ask: [], statuses }, fixLandings: [{ run: 1, after: 1 }],
}) as unknown as SaturationLedger;

describe("the defects table's groups", () => {
  it('shows every cycle with none picked, a set-aside ledger\'s defects under their own heads', () => {
    const area = { ...ledgerWith([defect('D1')]), id: 'a' } as SaturationLedger;
    const aside = { ...ledgerWith([defect('D1'), defect('D2')]), id: 'a.e368628b30' } as SaturationLedger;
    expect(tableGroupsOf(area, area, null, [aside]).map((g) => [g.label, g.of.id, g.rows.length])).toEqual([
      ['Unresolved', 'a', 1], ['Unresolved, set aside in a.e368628b30', 'a.e368628b30', 2],
    ]);
    expect(tableGroupsOf(area, area, [1, 1], [aside]).map((g) => g.of.id)).toEqual(['a']);
  });

  it("dates a resolved defect by its registry line, else by the ruling over its fix verdict, on the viewer's clock", () => {
    const at = new Date(2026, 11, 6, 21, 4).toISOString();
    const shelf = { batches: [], ask: [], statuses: { D2: { status: 'not a defect', run: null, branch: null, verified: true, ruled: { ruling: 'dismiss', date: at } } } } as const;
    expect(resolvedAtOf(defect('D1', { id: 'R1', status: 'fixed', sha: 'abc', date: at }), null)).toBe('2026-12-06 21:04');
    expect(resolvedAtOf(defect('D2'), shelf as never)).toBe('2026-12-06 21:04');
    expect(resolvedAtOf(defect('D3', { id: 'R3', status: 'fixed', sha: null }), shelf as never)).toBeNull();
  });

  it('puts the unresolved first and the resolved after, by fix verdict or registry status', () => {
    const groups = defectGroupsOf(ledgerWith(
      [defect('D1'), defect('D2'), defect('D3', { id: 'R9', status: 'fixed', sha: null }), defect('D4')],
      { D2: { status: 'fixed', run: 1, branch: 'b', verified: true }, D4: { status: 'fixed', run: 1, branch: 'b', verified: false } },
    ));
    expect(groups.map((g) => [g.label, g.rows.map((d) => d.id)])).toEqual([['Unresolved', ['D1', 'D4']], ['Resolved', ['D2', 'D3']]]);
  });

  it('counts a defect closed without a fix as fixed, ignored saying how many, so found, fixed and open add up', () => {
    const ledger = {
      ...ledgerWith([defect('D1'), defect('D2'), defect('D3'), defect('D4')], {
        D1: { status: 'fixed', run: 1, branch: 'b', verified: true }, D2: { status: 'fixing', run: 2, branch: null, stage: 'writing' },
        D3: { status: 'not a defect', run: 1, branch: 'b', verified: true },
      }),
      distinct: 4, unseen: 2.5, fixLandings: [{ run: 1, after: 3 }],
    } as unknown as SaturationLedger;
    // Open until resolved: D2, out in a fix batch, counts among the open.
    expect(heroCountsOf(ledger)).toEqual({ found: 4, fixed: 2, fixing: 1, merging: 0, open: 2, ignored: 1, questions: 0, unseen: 2.5 });
    expect(heroCountsOf({ ...ledger, fixLandings: [] })).toMatchObject({ fixed: 1, merging: 1, open: 3 });
  });

  it('counts as open questions the defects set aside to ask with no ruling, or answered with a question, while open', () => {
    const ledger = {
      ...ledgerWith([defect('D1'), defect('D2'), defect('D3'), defect('D4')], {
        D2: { status: 'question', run: 1, branch: null }, D3: { status: 'fixed', run: 1, branch: null, ruled: { ruling: 'fixed' } },
      }),
      distinct: 4, unseen: null,
    } as unknown as SaturationLedger;
    expect(heroCountsOf({ ...ledger, fix: { ...ledger.fix!, ask: ['D1', 'D3'] } }).questions).toBe(2);
  });

  it('shows one group while nothing is resolved', () => {
    expect(defectGroupsOf(ledgerWith([defect('D1')])).map((g) => g.label)).toEqual(['Unresolved']);
  });
});

describe("the hero's thresholds", () => {
  const at = (fields: object) => ({ occasions: 9, unseen: 3, unseenPerKloc: 1.5, nextNew: 0.2, stops: { nextNew: 0.15, unseenPerKloc: 1, max: 10 }, ...fields }) as unknown as SaturationLedger;
  const amber = (tone: string | undefined) => (tone ?? '').split(' ').includes(hero.over!);

  it('set next new, left and the pass in amber once each crosses the threshold a delve stops at, and not before', () => {
    expect(amber(nextNewStatOf(at({}), 'x')[2])).toBe(false);
    expect(amber(nextNewStatOf(at({ nextNew: 0.1 }), 'x')[2])).toBe(true);
    expect(amber(leftStatOf(at({}))[2])).toBe(false);
    expect(amber(leftStatOf(at({ unseenPerKloc: 0.5 }))[2])).toBe(true);
    expect(amber(leftStatOf(at({ unseenPerKloc: null, unseen: 0.4 }))[2])).toBe(true);
    expect(amber(passStatOf(at({ occasions: 8 }), null)[2])).toBe(false);
    expect(amber(passStatOf(at({}), null)[2])).toBe(true);
    expect(amber(nextNewStatOf(at({ nextNew: 0.1, stops: undefined }), 'x')[2])).toBe(false);
  });

  it("colors the delve queue's chance as the hero's next new: amber under the stop rule's, sky blue above", () => {
    expect(amber(nextNewFigureClassOf(at({})))).toBe(false);
    expect(nextNewFigureClassOf(at({})).split(' ')).toContain(hero.estimate);
    expect(amber(nextNewFigureClassOf(at({ nextNew: 0.1 })))).toBe(true);
  });
});

describe("the hero's price figures", () => {
  const priced = (priceBy?: 'defect' | 'kloc') => ({ nextUsd: 3, limit: { usd: 2.5 }, priceBy }) as unknown as SaturationLedger;

  it('read the next defect and the limit in one unit, naming kloc where it is the unit', () => {
    expect(nextDefectStatOf(priced(), 'x')[0]).toBe('next defect');
    expect(limitStatOf(priced('defect'))[0]).toBe('limit');
    const [word, , tone, tip] = nextDefectStatOf(priced('kloc'), 'x');
    expect([word, tip]).toEqual(['next defect/kloc', expect.stringMatching(/per thousand lines/)]);
    expect(tone).toMatch(/^x \S/);
    expect(limitStatOf(priced('kloc'))[0]).toBe('limit/kloc');
  });

  it('show the opening price, with a note saying so, until the area has two passes', () => {
    const fresh = (occasions: number) => ({ nextUsd: null, openingUsd: 0.4, occasions, limit: { usd: 0.1 } }) as unknown as SaturationLedger;
    const [, value, tone, tip] = nextDefectStatOf(fresh(1), 'x');
    expect([(value as { props: Record<string, unknown> }).props['aria-label'], tip]).toEqual(['$0.40', expect.stringMatching(/opening price/)]);
    expect(tone).toMatch(/^x \S/);
    expect(nextDefectStatOf(fresh(2), 'x').slice(1, 4)).toEqual(['–', 'x', expect.stringMatching(/next new defect.*over its limit, \$0.10/)]);
  });

  it('counts the fix plan\'s fixed among its own defects, not earlier runs\' verdicts on defects it leaves out', () => {
    const shelf = {
      batches: [{ n: 1, defects: [{ id: 'D3', size: 'line', recurrent: false }, { id: 'D4', size: 'line', recurrent: false }] }],
      ask: [],
      statuses: { D1: { status: 'fixed', run: 1, branch: 'b', verified: true }, D2: { status: 'fixed', run: 1, branch: 'b', verified: true }, D3: { status: 'fixed', run: 2, branch: 'c', verified: true } },
    } as const;
    expect(fixFactsOf(shelf as never, defectStatesOf({ fix: shelf, defects: [], fixLandings: [{ run: 1 }, { run: 2 }] }))).toBe('Fix plan · 1 batches · 1 of 2 fixed');
    expect(fixFactsOf(shelf as never, defectStatesOf({ fix: shelf, defects: [] }))).toBe('Fix plan · 1 batches · 0 of 2 fixed, 1 merging');
  });
});
