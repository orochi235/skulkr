import { describe, expect, it } from 'vitest';
import { groupBumpsOf, groupLevelOf, groupMembersOf, groupNameOf, groupPickOf, ignoredOf, tierTargetsOf } from './groupPick';
import type { FixQueueRow, ListedLedger } from './saturation.types';

const ledger = (area: string, open: number, running: 'fix' | 'delve' | null = null) =>
  ({ id: area, area, counts: { open, fixed: 0 }, running: running && { does: running } }) as unknown as ListedLedger;

describe('group picks', () => {
  it('names a group by its frame id and an area by none', () => {
    expect(groupNameOf(groupPickOf('ui.components'))).toBe('ui.components');
    expect(groupNameOf('ui.components.Menu')).toBeNull();
    expect(groupNameOf(null)).toBeNull();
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

  it('ignores by the group prefix where it covers every member, else member by member', () => {
    expect(tierTargetsOf('ui', ['ui.a', 'ui.b'], {})).toEqual(['ui']);
    const computed = { audio_3: { slot: 'audio_3', partition: 'audio' }, 'audio.x_1': { slot: 'audio.x_1', partition: 'audio.x' }, audiox_1: { slot: 'audiox_1', partition: 'audiox' } };
    expect(tierTargetsOf('audio', ['audio_3', 'audio.x_1'], {}, computed)).toEqual(['audio']);
    expect(tierTargetsOf('audio', ['audio_3', 'audiox_1'], {}, computed)).toEqual(['audio_3', 'audiox_1']);
    // A renamed part is reached through its partition area, as the table says, never by parsing its id.
    expect(tierTargetsOf('text', ['text.runs', 'text_1'], {}, { 'text.runs': { slot: 'text_3', partition: 'text' }, text_1: { slot: 'text_1', partition: 'text' } })).toEqual(['text']);
    expect(tierTargetsOf('audio', ['audio_3'], {})).toEqual(['audio_3']);
    expect(tierTargetsOf('ui', ['ui.a', 'ui.b'], { 'ui.b': 'off' })).toEqual(['ui', 'ui.b']);
    expect(tierTargetsOf('ui', ['ui.a', 'ui.b', 'ui.c'], { 'ui.a': '5', 'ui.b': '5', 'ui.c': '2' })).toEqual(['ui', 'ui.c']);
    expect(groupLevelOf(['a', 'b', 'c'], { a: '2' })).toBe('3');
    expect(ignoredOf(['a', 'b'], { a: 'off' })).toBe('some');
    expect(ignoredOf(['a', 'b'], { a: 'off', b: 'off' })).toBe('all');
    expect(ignoredOf(['a'], { a: 'low' })).toBe('none');
  });

  it('bumps the members queued to delve, in queue order, and those with open defects, in fix queue order', () => {
    const ledgers = [ledger('a', 2), ledger('b', 0), ledger('c', 5, 'fix'), ledger('d', 1, 'delve')];
    const fixQueue = [{ area: 'd' }, { area: 'a' }] as FixQueueRow[];
    expect(groupBumpsOf(['a', 'b', 'c', 'd'], ledgers, ['x', 'd', 'b', 'a'], fixQueue)).toEqual({ delve: ['b', 'a'], fix: ['d', 'a'] });
  });
});
