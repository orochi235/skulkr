import { describe, expect, it } from 'vitest';
import { HEAT_SCHEMES, heatStopsOf, projectStopsOf, type HeatScheme } from './heatSchemes';

describe('heatStopsOf', () => {
  it('leaves thermal to the theme and gives every other scheme five oklch stops, darkest first', () => {
    expect(heatStopsOf('thermal')).toBeNull();
    for (const scheme of HEAT_SCHEMES.filter((s): s is Exclude<HeatScheme, 'project'> => s !== 'thermal' && s !== 'project')) {
      const stops = heatStopsOf(scheme)!;
      expect(stops).toHaveLength(5);
      const lightness = stops.map((s) => Number(/^oklch\(([\d.]+) /.exec(s)![1]));
      expect(lightness[0]).toBeLessThan(lightness[4]!);
    }
    expect(heatStopsOf('whitehot')).toEqual(['oklch(0.0000 0.0000 0.00)', expect.any(String), expect.any(String), expect.any(String), 'oklch(1.0000 0.0000 0.00)']);
  });
});

describe('projectStopsOf', () => {
  const partsOf = (stops: readonly string[]) => stops.map((s) => /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(s)!.slice(1).map(Number) as [number, number, number]);

  it('climbs from dark to light in every repository, whatever its colors\' own lightness', () => {
    for (const colors of [{ background: '#7fff00' }, { background: '#470013', accent: '#89fe05' }, { background: '#fa8072' }, { background: '#000000' }]) {
      const lightness = partsOf(projectStopsOf(colors)).map(([l]) => l);
      expect(lightness).toEqual([0.25, 0.42, 0.59, 0.76, 0.92]);
    }
  });

  it("keeps the background's hue with no accent, and turns the short way to an accent's", () => {
    expect(new Set(partsOf(projectStopsOf({ background: '#3a4c6c' })).map(([, , h]) => h)).size).toBe(1);
    // Indigo to orange, through magenta rather than green.
    const hues = partsOf(projectStopsOf({ background: '#35395f', accent: '#f2b35b' })).map(([, , h]) => h);
    expect(hues.some((h) => h > 100 && h < 250)).toBe(false);
  });

  it('gives a slate enough color to read as a hue, and leaves a gray gray', () => {
    const middle = (background: string) => partsOf(projectStopsOf({ background }))[2]![1];
    expect(middle('#3a4c6c')).toBeCloseTo(0.1);
    expect(middle('#808080')).toBeLessThan(0.02);
  });
});
