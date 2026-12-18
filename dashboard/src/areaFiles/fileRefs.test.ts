import { describe, expect, it } from 'vitest';
import { fileRefsIn, placesIn, shortPathOf } from './fileRefs';

describe('fileRefsIn', () => {
  it('finds each path with its first line, keeping the prose between', () => {
    expect(fileRefsIn('`packages/a/src/x.ts:176` (fn), packages/a/loop.ts:69-80 and src/b.tsx')).toEqual([
      { text: 'packages/a/src/x.ts:176', path: 'packages/a/src/x.ts', line: 176 },
      ' (fn), ',
      { text: 'packages/a/loop.ts:69-80', path: 'packages/a/loop.ts', line: 69 },
      ' and ',
      { text: 'src/b.tsx', path: 'src/b.tsx', line: null },
    ]);
  });

  it('leaves text naming no path as it is', () => {
    expect(fileRefsIn('the whole engine, see notes.md')).toEqual(['the whole engine, see notes.md']);
  });
});

describe('shortPathOf', () => {
  it('names a file alone, and an index file by its directory', () => {
    expect(shortPathOf('src/react/Container.tsx')).toBe('Container.tsx');
    expect(shortPathOf('src/react/index.ts')).toBe('react/index.ts');
  });
});

describe('placesIn', () => {
  it('lists each place once, without the prose', () => {
    expect(placesIn('src/a.ts:1 (f), src/b.ts:2 (g); src/a.ts:1 (h)').map((p) => p.text)).toEqual(['src/a.ts:1', 'src/b.ts:2']);
    expect(placesIn('the whole engine')).toEqual([]);
  });
});
