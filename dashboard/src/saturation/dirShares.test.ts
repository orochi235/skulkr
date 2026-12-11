import { describe, expect, it } from 'vitest';
import { splitDirsOf } from './dirShares';

describe('splitDirsOf', () => {
  it('rolls each side up by directory under the one they share', () => {
    const got = splitDirsOf([
      { to: 'a', files: ['p/src/x/1.ts', 'p/src/x/2.ts'], fileLines: { 'p/src/x/1.ts': 10, 'p/src/x/2.ts': 5 }, defects: [] },
      { to: 'b', files: ['p/src/y/3.ts', 'p/src/x/4.ts', 'p/src/5.ts'], fileLines: { 'p/src/y/3.ts': 1, 'p/src/x/4.ts': 2, 'p/src/5.ts': 3 }, defects: [] },
    ]);
    expect(got?.base).toBe('p/src/');
    expect(got?.before).toEqual([{ dir: './', files: 1, lines: 3 }, { dir: 'x/', files: 3, lines: 17 }, { dir: 'y/', files: 1, lines: 1 }]);
    expect(got?.after.map((a) => [a.to, a.dirs.map((d) => d.dir)])).toEqual([['a', ['x/']], ['b', ['./', 'x/', 'y/']]]);
  });
  it('leaves lines unknown where a move recorded none', () => {
    const got = splitDirsOf([{ to: 'a', files: ['d/1.ts', 'e/2.ts'], defects: [] }]);
    expect(got?.before.every((d) => d.lines === null)).toBe(true);
  });
});
