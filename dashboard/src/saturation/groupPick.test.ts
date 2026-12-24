import { describe, expect, it } from 'vitest';
import { areaSetOf, areaSetPickOf, carriedPickOf, groupBumpsOf, groupMembersOf, groupNameOf, groupPickOf, ignoredOf, renamedPickOf, tierTargetsOf, unscouredOf } from './groupPick';
import type { FixQueueRow, ListedLedger } from './saturation.types';

const ledger = (area: string, open: number, running: 'fix' | 'delve' | null = null) =>
  ({ id: area, area, counts: { open, fixed: 0 }, running: running && { does: running } }) as unknown as ListedLedger;

describe('group picks', () => {
  it('names a group by its frame id and an area by none', () => {
    expect(groupNameOf(groupPickOf('ui.components'))).toBe('ui.components');
    expect(groupNameOf('ui.components.Menu')).toBeNull();
    expect(groupNameOf(null)).toBeNull();
  });

  it('names areas picked together by their label and ids, apart from a group or an area', () => {
    const pick = areaSetPickOf('fix run 7', ['ui.a', 'ui.b']);
    expect(areaSetOf(pick)).toEqual({ label: 'fix run 7', members: ['ui.a', 'ui.b'] });
    expect(groupNameOf(pick)).toBeNull();
    expect([areaSetOf(groupPickOf('ui')), areaSetOf('ui.a'), areaSetOf(null)]).toEqual([null, null, null]);
  });

  it('holds the areas nested under it by name, each as the area tracking its cell', () => {
    const areas = [
      { id: 'ui.components.Menu', files: 3 },
      { id: 'ui.components.Prefs.part1', files: 2, name: 'ui.components.Prefs.views' },
      { id: 'ui.components.Prefs.part2', files: 2, name: 'ui.components.Prefs.leaves' },
      { id: 'ui.hooks', files: 4 },
      { id: 'core.x', files: 1 },
    ];
    expect(groupMembersOf('ui.components', areas, new Map())).toEqual(['ui.components.Menu', 'ui.components.Prefs.part1', 'ui.components.Prefs.part2']);
    expect(groupMembersOf('ui.components.Prefs', areas, new Map([['ui.components.Prefs.part2', 'ui.components.Prefs']])))
      .toEqual(['ui.components.Prefs.part1', 'ui.components.Prefs']);
    expect(groupMembersOf('nothing', areas, new Map())).toEqual([]);
  });

  it('sends a pick of an area carried into parts to the cell or frame its parts share', () => {
    const carried = (id: string, from: string) => ({ ...ledger(id, 0), carriedFrom: from }) as ListedLedger;
    const parts = ['svg.part4_1', 'svg.part4_2', 'svg.part4_3', 'svg.part4_4'].map((id) => carried(id, 'svg.old'));
    const areas = [{ id: 'svg.part3', files: 3 }, { id: 'svg.part4', files: 4 }, { id: 'ui.a.b', files: 1 }, { id: 'ui.a.c', files: 1 }];
    expect(carriedPickOf('svg.old', [ledger('svg.old', 0), ...parts], areas, new Map())).toBe('svg.part4');
    expect(carriedPickOf('ui.old', [carried('ui.a.b', 'ui.old'), carried('ui.a.c', 'ui.old')], areas, new Map())).toBe(groupPickOf('ui.a'));
    expect(carriedPickOf('x.old', [carried('ui.a.b', 'x.old')], areas, new Map())).toBe('ui.a.b');
    // A renamed area that gave files away is still a cell, under its name (`withScourIds`).
    expect(carriedPickOf('svg.old', parts, [...areas, { id: 'svg.old', files: 3 }], new Map())).toBeNull();
    expect(carriedPickOf('svg.part4', parts, areas, new Map())).toBeNull();
    expect(carriedPickOf('svg.gone', parts, areas, new Map())).toBeNull();
  });

  it('keeps an area scour still has picked, though no cell of the map has its id', () => {
    const parts = [{ ...ledger('svg.part4', 2), carriedFrom: 'svg.smil' } as ListedLedger];
    const areas = [{ id: 'svg.part3', files: 47 }, { id: 'svg.part4', files: 9 }];
    expect(carriedPickOf('svg.smil', parts, areas, new Map())).toBe('svg.part4');
    expect(carriedPickOf('svg.smil', parts, areas, new Map(), new Set(['svg.smil', 'svg.part4']))).toBeNull();
  });

  it('follows a pick by an id an area gave up to its id now, in a set too, but not an id some area has', () => {
    const former = { 'svg.part3': 'svg.smil', 'ui.old': 'ui.new' };
    expect(renamedPickOf('svg.part3', former, new Set(['svg.smil']))).toBe('svg.smil');
    expect(renamedPickOf('svg.part3', former, new Set(['svg.part3']))).toBeNull();
    expect(renamedPickOf(areaSetPickOf('2 areas', ['ui.old', 'ui.b']), former, new Set())).toBe(areaSetPickOf('2 areas', ['ui.new', 'ui.b']));
    expect([null, '*', groupPickOf('ui'), 'svg.smil'].map((p) => renamedPickOf(p, former, new Set()))).toEqual([null, null, null, null]);
  });

  it('ignores by the group prefix where it covers every member, else member by member', () => {
    expect(tierTargetsOf('ui', ['ui.a', 'ui.b'])).toEqual(['ui']);
    const computed = { audio_3: { slot: 'audio_3', partition: 'audio' }, 'audio.x_1': { slot: 'audio.x_1', partition: 'audio.x' }, audiox_1: { slot: 'audiox_1', partition: 'audiox' } };
    expect(tierTargetsOf('audio', ['audio_3', 'audio.x_1'], computed)).toEqual(['audio']);
    expect(tierTargetsOf('audio', ['audio_3', 'audiox_1'], computed)).toEqual(['audio_3', 'audiox_1']);
    // A renamed part is reached through its partition area, as the table says, never by parsing its id.
    expect(tierTargetsOf('text', ['text.runs', 'text_1'], { 'text.runs': { slot: 'text_3', partition: 'text' }, text_1: { slot: 'text_1', partition: 'text' } })).toEqual(['text']);
    expect(tierTargetsOf('audio', ['audio_3'])).toEqual(['audio_3']);
    expect(ignoredOf(['a', 'b'], { a: 'off' })).toBe('some');
    expect(ignoredOf(['a', 'b'], { a: 'off', b: 'off 2' })).toBe('all');
    expect(ignoredOf(['a'], { a: 'low' })).toBe('none');
  });

  it('counts as unscoured an area with no pass of its own or carried, a split one by its parts', () => {
    const passes = (id: string, occasions: number, more = {}) => ({ ...ledger(id, 0), occasions, ...more }) as unknown as ListedLedger;
    const areas = ['a', 'b', 'c', 'd_1', 'd_2', 'e'].map((id) => ({ id, files: 1 }));
    const shownAs = new Map([['d_1', 'd'], ['d_2', 'd']]);
    const ledgers = [passes('a', 3), passes('b', 0), passes('c', 0, { carriedFrom: 'x' })];
    expect(unscouredOf(areas, shownAs, ledgers)).toEqual(['b', 'd', 'e']);
    expect(unscouredOf(areas, shownAs, [...ledgers, passes('d', 1), { ...passes('e@old', 4), area: 'e' }])).toEqual(['b', 'e']);
  });

  it('bumps the members queued to delve, in queue order, and those with open defects, in fix queue order', () => {
    const ledgers = [ledger('a', 2), ledger('b', 0), ledger('c', 5, 'fix'), ledger('d', 1, 'delve')];
    const fixQueue = [{ area: 'd' }, { area: 'a' }] as FixQueueRow[];
    expect(groupBumpsOf(['a', 'b', 'c', 'd'], ledgers, ['x', 'd', 'b', 'a'], fixQueue)).toEqual({ delve: ['b', 'a'], fix: ['d', 'a'] });
  });
});
