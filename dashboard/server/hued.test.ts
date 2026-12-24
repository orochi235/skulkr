import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { huedColorsIn, huedColorsOf } from './hued';

describe('huedColorsIn', () => {
  it('reads the background and accent, comments beside them left out', () => {
    expect(huedColorsIn('# hued\nbackground=#470013\naccent=#89FE05  # limegreen\naccent2=#111111\n')).toEqual({ background: '#470013', accent: '#89fe05' });
    expect(huedColorsIn('background=#abc\n')).toEqual({ background: '#aabbcc' });
    expect(huedColorsIn('accent=#89fe05\n')).toBeNull();
    expect(huedColorsIn('background=salmon\n')).toBeNull();
  });
});

describe('huedColorsOf', () => {
  let top = '';
  afterEach(() => rmSync(top, { recursive: true, force: true }));

  it("finds the repository's from the folder its config is in, and looks no higher than its root", () => {
    top = mkdtempSync(join(tmpdir(), 'hued-'));
    writeFileSync(join(top, '.hued'), 'background=#111111\n');
    const config = join(top, 'repo', '.skulkr');
    mkdirSync(config, { recursive: true });
    mkdirSync(join(top, 'repo', '.git'));
    expect(huedColorsOf(config)).toBeNull();
    writeFileSync(join(top, 'repo', '.hued'), 'background=#222222\n');
    expect(huedColorsOf(config)).toEqual({ background: '#222222' });
  });
});
