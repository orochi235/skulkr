import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { asideLedgersOf, causeKeyOf, columnsFor, groupCountOf, defectGroupsOf, finderText, liftColumns, resolvedAtOf, tableGroupsOf, tableRowsOf } from './LedgerDetail';
import { leftStatOf, limitStatOf, nextDefectStatOf, nextNewFigureClassOf, nextNewStatOf, passStatOf } from './LedgerHero';
import { heroCountsOf, statesOf } from './fixStatus';
import type { DefectState, SaturationLedger } from './saturation.types';
import hero from './LedgerHero.module.css';

const defect = (id: string, registry: { id: string; status: string; sha: string | null; date?: string | null } | null = null) => ({
  id, claim: `claim ${id}`, where: 'x.ts:1', severity: '', sightings: 1, seenAt: [1], firstOccasion: 1, sources: ['claude'], onlyBy: null, registry,
});

const closed = (reason: DefectState['reason'], tile: DefectState['tile'] = 'fixed'): DefectState => ({ state: 'closed', reason, run: 1, tile });

const ledgerWith = (defects: ReturnType<typeof defect>[], states: Record<string, DefectState> = {}) => ({
  defects, fix: { batches: [], ask: [], statuses: {} }, states,
}) as unknown as SaturationLedger;

describe("the defects table's groups", () => {
  it("shows every cycle with none picked, a set-aside ledger's defects folded into the same groups by their states", () => {
    const area = { ...ledgerWith([defect('D1')]), id: 'a' } as SaturationLedger;
    const aside = { ...ledgerWith([defect('D1'), defect('D2')], { D2: closed('landed') }), id: 'a.e368628b30' } as SaturationLedger;
    expect(tableGroupsOf(area, null, [{ of: aside, tag: 'c1' }]).map((g) => [g.label, g.of.id, g.tag, g.rows.length])).toEqual([
      ['Unresolved', 'a', null, 1], ['Unresolved', 'a.e368628b30', 'c1', 1], ['Resolved', 'a.e368628b30', 'c1', 1],
    ]);
    expect(tableGroupsOf(area, [1, 1], [{ of: aside, tag: 'c1' }]).map((g) => g.of.id)).toEqual(['a']);
  });

  it("lists the area's own set-aside ledgers, never the live ledger of the area it carries passes from", () => {
    const of = (id: string) => ({ ...ledgerWith([]), id }) as SaturationLedger;
    const ledgers = [of('snapshot'), of('snapshot.e368628b30'), of('core.split-snapshot')];
    const cycles = ['core.split-snapshot', 'snapshot.e368628b30', 'snapshot', null].map((ledger, i) => ({ label: '', cycle: String(i + 1), ledger, passes: null }));
    expect(asideLedgersOf(cycles, 'snapshot', ledgers).map((a) => [a.of.id, a.tag])).toEqual([['snapshot.e368628b30', 'c2']]);
  });

  it("dates a resolved defect by its registry line, else by the ruling over its fix verdict, on the viewer's clock", () => {
    const at = new Date(2026, 11, 6, 21, 4).toISOString();
    const shelf = { batches: [], ask: [], statuses: { D2: { status: 'not a defect', run: null, branch: null, verified: true, ruled: { ruling: 'dismiss', date: at } }, D4: { status: 'to fix', run: null, branch: null, ruled: { ruling: 'fix', date: at } } } } as const;
    expect(resolvedAtOf(defect('D1', { id: 'R1', status: 'fixed', sha: 'abc', date: at }), null)).toBe('2026-12-06 21:04');
    expect(resolvedAtOf(defect('D2'), shelf as never)).toBe('2026-12-06 21:04');
    expect(resolvedAtOf(defect('D4'), shelf as never)).toBeNull();
    expect(resolvedAtOf(defect('D3', { id: 'R3', status: 'fixed', sha: null }), shelf as never)).toBeNull();
  });

  it('puts the unresolved first and the resolved after, by served state', () => {
    const groups = defectGroupsOf(ledgerWith(
      [defect('D1'), defect('D2'), defect('D3', { id: 'R9', status: 'fixed', sha: null }), defect('D4')],
      { D2: closed('landed'), D3: closed('registry'), D4: { state: 'open', reason: null, run: 1, tile: 'not fixed' } },
    ));
    expect(groups.map((g) => [g.label, g.rows.map((d) => d.id)])).toEqual([['Unresolved', ['D1', 'D4']], ['Resolved', ['D2', 'D3']]]);
  });

  it('reads its counts from the served tally: open with its questions, fixed but unlanded and closed apart', () => {
    const tally = { open: 1, fixing: 1, fixed: 2, landing: 1, closed: 3, question: 2, closedBy: { landed: 2, dismissed: 1 } };
    expect(heroCountsOf({ distinct: 10, unseen: 2.5, tally })).toEqual({ found: 10, open: 3, questions: 2, fixing: 1, unlanded: 3, closed: 3, closedBy: { landed: 2, dismissed: 1 }, unseen: 2.5 });
    expect(heroCountsOf({ distinct: 2, unseen: null, tally: null })).toMatchObject({ open: 0, closed: 0 });
  });

  it("folds one cause's open symptoms into a row of its own, opening to theirs, each sorting where it does", () => {
    const cause = { id: 'F1', ids: ['D1', 'D3', 'D4'], why: 'One cause: nothing owns the pin. Record it once.' };
    const symptom = { status: 'symptom', run: null, branch: null, why: cause.why, cause: { id: 'F1', ids: cause.ids } };
    const area = {
      ...ledgerWith([{ ...defect('D1'), severity: 'low', sightings: 2 }, { ...defect('D2'), sightings: 5 }, { ...defect('D3'), severity: 'high', sightings: 4, where: 'y.ts:2' }, defect('D4')],
        { D1: { state: 'open', reason: null, run: null, tile: 'symptom' }, D3: { state: 'open', reason: null, run: null, tile: 'symptom' }, D4: closed('landed') }),
      id: 'a', fix: { batches: [], ask: [], causes: [cause], statuses: { D1: symptom, D3: symptom } },
    } as unknown as SaturationLedger;
    const groups = tableGroupsOf(area, null, []);
    const shut = tableRowsOf(groups);
    // D4 is closed, alone of its cause among the resolved, so it stands as itself.
    expect(shut.map((r) => [r.d.id, r.group])).toEqual([['F1', 'Unresolved'], ['D2', 'Unresolved'], ['D4', 'Resolved']]);
    expect(groupCountOf(shut.filter((r) => !r.closed))).toBe('2 (3 defects)');
    expect(shut[0]!.d).toMatchObject({ claim: 'nothing owns the pin.', severity: 'high', sightings: 4 });
    const rows = tableRowsOf(groups, new Set([causeKeyOf('a', cause)]));
    expect(rows.map((r) => r.d.id)).toEqual(['F1', 'D1', 'D3', 'D2', 'D4']);
    const opened: [string, boolean][] = [];
    const columns = liftColumns(new Map([[area, columnsFor(area.fix, statesOf(area))]]), (key, open) => opened.push([key, open]));
    const cell = (id: string) => columns.find((c) => c.id === id)!;
    expect(rows.map((r) => cell('sightings').accessor!(r))).toEqual([4, 4, 4, 5, 1]);
    const drawn = (id: string, r: (typeof rows)[number]) => render(<>{cell(id).render!(r)}</>).container;
    expect(drawn('fix', rows[0]!).textContent).toBe('to fix');
    expect(drawn('fix', rows[1]!).textContent).toBe('symptom of F1');
    expect(drawn('claim', rows[0]!).textContent).toBe('nothing owns the pin. 2 symptoms');
    drawn('id', shut[0]!).querySelector('button')!.click();
    expect(opened).toEqual([['a/F1', true]]);
  });

  it("lays every group into one table, a set-aside ledger's rows keyed apart, tagged with their cycle and drawn by its own columns", () => {
    const area = { ...ledgerWith([defect('D1')], { D1: { state: 'open', reason: null, run: 1, tile: 'not fixed' } }), id: 'a' } as SaturationLedger;
    const aside = { ...ledgerWith([defect('D1')]), id: 'a.e368628b30', fix: null } as SaturationLedger;
    const rows = tableRowsOf(tableGroupsOf(area, null, [{ of: aside, tag: 'c1' }]));
    expect(rows.map((r) => [r.id, r.group, r.tag])).toEqual([['a/D1', 'Unresolved', null], ['a.e368628b30/D1', 'Unresolved', 'c1']]);
    const columns = liftColumns(new Map([[area, columnsFor(area.fix, statesOf(area))], [aside, columnsFor(null, statesOf(aside))]]));
    const fix = columns.find((c) => c.id === 'fix')!;
    expect(rows.map((r) => fix.render!(r) === '–')).toEqual([false, true]);
    expect(rows.map((r) => columns.find((c) => c.id === 'sightings')!.accessor!(r))).toEqual([1, 1]);
    const { container } = render(<>{columns.find((c) => c.id === 'id')!.render!(rows[1]!)}</>);
    expect(container.textContent).toBe('c1 D1');
  });

  it('reads a ledger served no states as all unresolved', () => {
    expect(defectGroupsOf({ ...ledgerWith([defect('D1')]), states: null } as SaturationLedger).map((g) => g.label)).toEqual(['Unresolved']);
  });

  it("names who found a defect by model, or by source where no pass recorded one", () => {
    expect(finderText({ sources: ['claude', 'codex'], models: { codex: ['gpt-6.2-sol'] } })).toBe('claude, gpt-6.2-sol');
    expect(finderText({ sources: ['codex'] })).toBe('codex');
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
});
