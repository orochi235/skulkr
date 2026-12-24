import { afterEach, describe, expect, it } from 'vitest';
import { areaActionsOf, areasUnder, countText, menuTargetsOf, resolveAreas, type AreaMenuState } from './areaMenu';
import type { ListedLedger } from './saturation.types';

afterEach(() => { document.body.innerHTML = ''; });
const under = (html: string) => {
  document.body.innerHTML = html;
  return areasUnder(document.querySelector('#hit')!);
};

describe('what a right-click lands on', () => {
  it('is the area whose name is under it', () => {
    expect(under('<p><span data-area="a"><b id="hit">a</b></span></p>')).toEqual({ ids: ['a'], pick: null });
  });

  it("is a row's area where the click is on the row's padding or a figure", () => {
    expect(under('<div role="option"><span data-area="a">a</span><i id="hit">3</i></div>')).toEqual({ ids: ['a'], pick: null });
    expect(under('<ul><li id="hit"><span data-area="a">a</span></li><li><span data-area="b">b</span></li></ul>')).toEqual({ ids: ['a'], pick: null });
  });

  it('is every area of a row marked with several, though one name is under it, with the pick the row makes', () => {
    expect(under('<li data-areas="a,b" data-pick="areas:fix run 7:a,b"><span data-area="a" id="hit">a</span></li>'))
      .toEqual({ ids: ['a', 'b'], pick: 'areas:fix run 7:a,b' });
  });

  it('is nothing where no area is named, on a link, or in a field', () => {
    expect(under('<section><p id="hit">Landing</p></section>')).toBeNull();
    expect(under('<li data-areas="a"><a href="#x" id="hit">commit</a></li>')).toBeNull();
    expect(under('<div data-areas="a"><input id="hit"></div>')).toBeNull();
  });
});

describe('the areas a menu acts on', () => {
  it('are the whole selection for a click inside it, and those clicked for one outside or only partly inside', () => {
    expect(menuTargetsOf(['b'], ['a', 'b', 'c'])).toEqual({ ids: ['a', 'b', 'c'], keeps: true });
    expect(menuTargetsOf(['d'], ['a', 'b'])).toEqual({ ids: ['d'], keeps: false });
    expect(menuTargetsOf(['a', 'd'], ['a', 'b'])).toEqual({ ids: ['a', 'd'], keeps: false });
  });

  it("are a group's where a name is a group's, and none for a name that is neither", () => {
    const members = (name: string) => (name === 'ui' ? ['ui.menu', 'ui.tabs'] : []);
    expect(resolveAreas(['ui', 'geom'], new Set(['geom', 'ui.menu']), members)).toEqual(['ui.menu', 'ui.tabs', 'geom']);
    expect(resolveAreas(['geom.9c4522d635'], new Set(['geom']), members)).toEqual([]);
  });
});

const ledger = (area: string, open: number, does?: string) =>
  ({ id: area, area, counts: { open, closed: 0 }, stopped: null, running: does ? { does } : null }) as unknown as ListedLedger;
const state = (over: Partial<AreaMenuState> = {}): AreaMenuState => ({
  ledgers: [ledger('a', 2), ledger('b', 0), ledger('c', 1, 'delve')], queue: ['c', 'b', 'a'], planned: 0, cut: [], fixQueue: [], tiers: {}, ...over,
});

describe('what each action takes', () => {
  it('is the areas it can, in the order their queue has them, and a count where that is not all', () => {
    const on = areaActionsOf(['a', 'b', 'c'], state());
    expect(on.delve.ids).toEqual(['b', 'a']);
    expect(on.fix.ids).toEqual(['a', 'c']);
    expect(countText(on.delve, 3)).toBe('2 of 3');
    expect(countText(on.delve, 2)).toBeUndefined();
  });

  it('says why where it takes none', () => {
    const on = areaActionsOf(['c'], state({ ledgers: [ledger('c', 0, 'delve')] }));
    expect(on.delve).toEqual({ ids: [], off: 'Delving now' });
    expect(on.fix).toEqual({ ids: [], off: 'No open defects to fix' });
    expect(on.run).toEqual({ ids: [], off: 'Delving now' });
    expect(areaActionsOf(['x', 'y'], state()).delve.off).toBe('None of them is waiting in the delve queue');
  });

  it('runs scours on a stopped area out of the queue, but none ignored, delving, planned, or already set to run', () => {
    const on = areaActionsOf(['a', 'b', 'c', 'p', 'stopped', 'off'], state({ queue: ['p', 'b', 'a'], planned: 1, cut: ['b'], tiers: { off: 'off 2' } }));
    expect(on.run.ids).toEqual(['a', 'stopped']);
    expect(areaActionsOf(['b'], state({ cut: ['b'] })).run.off).toBe('Already set to run');
    expect(areaActionsOf(['off'], state({ tiers: { off: 'off' } })).run.off).toBe('Ignored');
  });

  it('gives one priority where every area has it, and ignored only where all are', () => {
    expect(areaActionsOf(['a', 'b'], state({ tiers: { a: '2', b: 'off 2' } }))).toMatchObject({ priority: 2, ignored: 'some' });
    expect(areaActionsOf(['a', 'b'], state({ tiers: { a: '2' } }))).toMatchObject({ priority: null, ignored: 'none' });
    expect(areaActionsOf(['a'], state({ tiers: { a: 'off' } })).ignored).toBe('all');
  });
});
