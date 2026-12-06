import { describe, expect, it } from 'vitest';
import { fileTreeOf } from './fileTree';

describe('fileTreeOf', () => {
  it('nests files under their directories, directories first, a lone chain of directories in one row', () => {
    const files = ['p/src/z.ts', 'p/src/a/deep/x.ts', 'p/src/b/y.ts', 'p/src/b/c/w.ts'];
    const tree = fileTreeOf(files, { 'p/src/z.ts': 5, 'p/src/a/deep/x.ts': 2, 'p/src/b/y.ts': 3 }, 'p/src/');
    expect(tree).toEqual([
      { id: 'p/src/a/deep/', name: 'a/deep/', lines: 2, children: [{ id: 'p/src/a/deep/x.ts', name: 'x.ts', lines: 2 }] },
      { id: 'p/src/b/', name: 'b/', lines: 3, children: [
        { id: 'p/src/b/c/', name: 'c/', lines: 0, children: [{ id: 'p/src/b/c/w.ts', name: 'w.ts', lines: null }] },
        { id: 'p/src/b/y.ts', name: 'y.ts', lines: 3 },
      ] },
      { id: 'p/src/z.ts', name: 'z.ts', lines: 5 },
    ]);
  });
});
