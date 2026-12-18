import { describe, expect, it } from 'vitest';
import { layoutClearing, layoutMap } from './mapLayout';

const AREAS = ['core.a', 'core.b', 'ui.a', 'ui.b', 'ui.c', 'plot'].map((id, i) => ({ id, path: id.replace('.', '/'), files: 10 + i * 7 })) as unknown as Parameters<typeof layoutMap>[0];
const W = 600, H = 300;

describe('layoutClearing', () => {
  it('lays a flat map out as ever', () => {
    expect(layoutClearing(AREAS, W, H, 0, () => 0)).toEqual(layoutMap(AREAS, W, H));
  });

  it.each([10, 45, 90])('keeps every lid %i px up inside the map, and its cells above the bottom', (lift) => {
    const { cells } = layoutClearing(AREAS, W, H, 0, () => lift);
    expect(cells).toHaveLength(AREAS.length);
    expect(Math.min(...cells.map((c) => c.y))).toBeGreaterThanOrEqual(lift);
    expect(Math.max(...cells.map((c) => c.y + c.height))).toBeLessThanOrEqual(H);
  });

  it('gives up no room for a tall cell that stands clear of the top', () => {
    const flat = layoutMap(AREAS, W, H);
    const low = [...flat.cells].sort((a, b) => b.y - a.y)[0]!;
    expect(layoutClearing(AREAS, W, H, 0, (id) => (id === low.id ? low.y : 0))).toEqual(flat);
  });
});
