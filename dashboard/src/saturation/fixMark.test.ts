import { describe, expect, it } from 'vitest';
import { fixMarkOf } from './SaturationMap';
import { glyphPathsOf } from '@dash/audits/glyph';
import { FIX_GLYPHS } from '@dash/audits/markShapes';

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
