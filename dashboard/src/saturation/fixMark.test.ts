import { describe, expect, it } from 'vitest';
import { fixMarkOf, queueFlagsOf } from './SaturationMap';
import { glyphPathsOf } from '@dash/audits/glyph';
import { FIX_GLYPHS, FLAG_GLYPHS } from '@dash/audits/markShapes';

describe('fixMarkOf', () => {
  it('marks a spot fix with the radio button and any other fix with the wrench, filled while it runs', () => {
    expect(fixMarkOf({ running: false })).toBe('queued');
    expect(fixMarkOf({ running: true })).toBe('fixing');
    expect(fixMarkOf({ running: false, spot: true })).toBe('spot-queued');
    expect(fixMarkOf({ running: true, spot: true })).toBe('spot-fixing');
  });
  it('draws the radio button as a stroked ring and a filled dot', () => {
    const paths = glyphPathsOf(FIX_GLYPHS['spot-queued']);
    expect(paths.map((p) => [p.fill, Boolean(p.stroke)])).toEqual([[false, true], [true, false]]);
  });
});

describe('queueFlagsOf', () => {
  it('marks an area bumped in either queue, and one whose stop gate tripped, leaving set-asides out', () => {
    const l = (area: string, id: string, tripped: string[]) => ({ area, id, tripped }) as never;
    const flags = queueFlagsOf([l('a', 'a', ['unseen']), l('b', 'b', []), l('c', 'c.0123', ['x'])], { delve: ['b'], fix: [], spot: ['a'] });
    expect(Object.fromEntries(flags)).toEqual({ a: ['bumped', 'tripped'], b: ['bumped'] });
  });
});

describe('FLAG_GLYPHS', () => {
  it('draws each queue flag as glyph paths', () => {
    for (const g of Object.values(FLAG_GLYPHS)) expect(glyphPathsOf(g).length).toBeGreaterThan(0);
  });
});
