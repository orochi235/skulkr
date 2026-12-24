/** A repository's own colors, from its `.hued` file (https://github.com/orochi235/hued). */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ProjectColors } from '../shared/projectColors.ts';

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `background` and `accent` of a `.hued` file's text, as `#rrggbb`; null with no background in hex. */
export function huedColorsIn(text: string): ProjectColors | null {
  const colorOf = (name: string) => {
    const value = new RegExp(`^\\s*${name}\\s*=\\s*(\\S+)`, 'm').exec(text)?.[1];
    if (!value || !HEX.test(value)) return undefined;
    return (value.length === 4 ? `#${[...value.slice(1)].map((c) => c + c).join('')}` : value).toLowerCase();
  };
  const background = colorOf('background');
  const accent = colorOf('accent');
  return background ? { background, ...(accent ? { accent } : {}) } : null;
}

/** The colors of the repository holding `dir`: the nearest `.hued` at or above it, no higher than the repository's root. */
export function huedColorsOf(dir: string): ProjectColors | null {
  for (let at = dir; ; at = dirname(at)) {
    try {
      return huedColorsIn(readFileSync(join(at, '.hued'), 'utf8'));
    } catch {
      if (existsSync(join(at, '.git')) || dirname(at) === at) return null;
    }
  }
}
