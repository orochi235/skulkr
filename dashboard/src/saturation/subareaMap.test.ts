import { describe, expect, it } from 'vitest';
import { areaTree } from '@dash/audits/areaTree';
import { labelIn } from '@dash/audits/areaData';
import { layoutMap } from '@dash/audits/mapLayout';
import type { AuditArea } from '@dash/audits/skulkrMap.types';
import { ledgerTreeOf } from './ledgerTree';
import type { ListedLedger } from './saturation.types';
import { cellOf, queuePlacesOf, trackerOf, withScourIds, withSubareas } from './subareaMap';
import { withListedTiers as listedTiers } from './subareaMap';

const area = (id: string, files: number) => ({ id, files, group: 'g', status: 'idle', queue: null, passes: [], stage: null }) as unknown as AuditArea;
const ledger = (id: string, area = id) => ({ id, area, commit: 'abc1234567', distinct: 0, unseen: null, costUsd: 0, counts: { open: 0, fixed: 0 } }) as unknown as ListedLedger;
const parts = [
  { id: 'core.canvas_1', parent: 'core.canvas', files: 3 },
  { id: 'core.canvas_2', parent: 'core.canvas', files: 4 },
];

describe('the Scour map cut into subareas', () => {
  it('names a renamed whole area as scour does, leaving parts and the rest by their ids', () => {
    const computed = { 'svg.smil': { slot: 'svg.part3', partition: 'svg.part3' }, 'svg.groups': { slot: 'svg.part2_1', partition: 'svg.part2' } };
    expect(withScourIds([area('svg.part2', 5), area('svg.part3', 47), area('ui', 1)], computed).map((a) => [a.id, a.files])).toEqual([['svg.part2', 5], ['svg.smil', 47], ['ui', 1]]);
    // Another area has the name as its own id: scour leaves the renamed one its computed id, and so does the map.
    expect(withScourIds([area('svg.part3', 47), area('svg.smil', 2)], computed).map((a) => a.id)).toEqual(['svg.part3', 'svg.smil']);
  });

  it('draws a split area as its parts, each with its own file count', () => {
    const { areas } = withSubareas([area('core.canvas', 7), area('core.text', 2)], parts, []);
    expect(areas.map((a) => [a.id, a.files])).toEqual([['core.canvas_1', 3], ['core.canvas_2', 4], ['core.text', 2]]);
  });

  it('draws a parent whose own ledger is live as one cell until it splits, its parts leading to it', () => {
    const { areas, shownAs } = withSubareas([area('core.canvas', 7)], parts, [ledger('core.canvas')]);
    expect(areas.map((a) => [a.id, a.files])).toEqual([['core.canvas', 7]]);
    expect(['core.canvas_1', 'core.canvas_2'].map((id) => trackerOf(id, shownAs))).toEqual(['core.canvas', 'core.canvas']);
    expect(cellOf('core.canvas', areas.map((a) => a.id), shownAs)).toBe('core.canvas');
    expect(queuePlacesOf(['x', 'core.canvas_2', 'core.canvas_1'], shownAs, ['x', ...areas.map((a) => a.id)])).toEqual(new Map([['x', 1], ['core.canvas', 2]]));
  });

  it('draws the parts once one has a ledger, the parent set aside', () => {
    const { areas } = withSubareas([area('core.canvas', 7)], parts, [ledger('core.canvas.abc1234567', 'core.canvas'), ledger('core.canvas_1')]);
    expect(areas.map((a) => a.id)).toEqual(['core.canvas_1', 'core.canvas_2']);
  });

  it('nests the parts in a frame of their parent, each labeled by its number', () => {
    const shown = [{ id: 'core.canvas_1', files: 3 }, { id: 'core.canvas_2', files: 4 }, { id: 'core.text', files: 2 }];
    expect(areaTree(shown)).toEqual([{ kind: 'frame', name: 'core', files: 9, size: 9, children: [
      { kind: 'frame', name: 'core.canvas', files: 7, size: 7, children: [{ kind: 'area', id: 'core.canvas_1', files: 3, size: 3 }, { kind: 'area', id: 'core.canvas_2', files: 4, size: 4 }] },
      { kind: 'area', id: 'core.text', files: 2, size: 2 },
    ] }]);
    const cell = layoutMap(shown, 400, 300).cells.find((c) => c.id === 'core.canvas_2')!;
    expect(cell.parent).toBe('core.canvas');
    expect(labelIn(cell.id, cell.parent)).toBe('part 2');
  });

  it('lists a part under its parent in the ledger tree', () => {
    const [core] = ledgerTreeOf([ledger('core.canvas_1')], ['core.canvas', 'core.canvas_1', 'core.canvas_2', 'core.text']);
    const canvas = core!.children.find((c) => c.id === 'core.canvas')!;
    expect(canvas.children.map((c) => [c.id, c.label])).toEqual([['core.canvas_1', 'part 1'], ['core.canvas_2', 'part 2']]);
  });

  it("takes each cell's tier and priority from the listing, a part's own rule over its parent's", () => {
    const cells = [{ id: 'site_1', tier: 'off' }, { id: 'site_2', tier: 'off' }, { id: 'menu' }] as unknown as Parameters<typeof listedTiers>[0];
    expect(listedTiers(cells, { site_1: 'off', menu: '5' }).map((a) => [a.id, a.tier, a.priority])).toEqual([['site_1', 'off', undefined], ['site_2', undefined, undefined], ['menu', undefined, 5]]);
    expect(listedTiers(cells, { site_1: 'off 2' }).map((a) => [a.id, a.tier, a.priority])[0]).toEqual(['site_1', 'off', 2]);
  });
});
