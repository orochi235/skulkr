import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { besideFolder, besideLines, pairLine } from './besideFolder.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('besideFolder', () => {
  it('lists a source file beside a folder of its name, in any source extension', () => {
    const files = ['src/gpu.ts', 'src/gpu/side.ts', 'src/gpu/webgpu/wire.ts', 'ui/Card.swift', 'ui/Card/Row.swift', 'src/a.mjs', 'src/a/b.css'];
    expect(besideFolder(files)).toEqual([
      { file: 'src/a.mjs', folder: 'src/a', holds: ['src/a/b.css'], index: null },
      { file: 'src/gpu.ts', folder: 'src/gpu', holds: ['src/gpu/side.ts', 'src/gpu/webgpu/wire.ts'], index: null },
      { file: 'ui/Card.swift', folder: 'ui/Card', holds: ['ui/Card/Row.swift'], index: null },
    ]);
  });

  it('names the index the folder already has, which the file cannot take', () => {
    const [ts] = besideFolder(['x.ts', 'x/index.tsx', 'x/deep/index.ts']);
    expect(ts.index).toBe('x/index.tsx');
    expect(besideFolder(['x.py', 'x/__init__.py'])[0].index).toBe('x/__init__.py');
    expect(besideFolder(['x.rs', 'x/mod.rs'])[0].index).toBe('x/mod.rs');
    expect(besideFolder(['x.ts', 'x/deep/index.ts'])[0].index).toBeNull();
  });

  it('leaves out a file elsewhere, one whose stem only starts with the folder, and what is no source', () => {
    expect(besideFolder(['lib/x.ts', 'src/x/a.ts', 'src/x.test.ts', 'src/x.d.ts', 'src/x.md', 'src/xy.ts'])).toEqual([]);
    // A run's script beside the folder its output went to.
    expect(besideFolder(['bench/run.ts', 'bench/run/out.json'])).toEqual([]);
  });

  it("takes a file the project's config calls source", () => {
    const files = ['q/list.sql', 'q/list/by-name.sql'];
    expect(besideFolder(files)).toEqual([]);
    expect(besideFolder(files, (f: string) => f.endsWith('.sql'))).toHaveLength(1);
  });
});

describe('pairLine', () => {
  const pair = { file: 'src/gpu.ts', folder: 'src/gpu', holds: ['src/gpu/a.ts', 'src/gpu/b.ts'], index: null };

  it('says the pair is in one area, or which areas read its halves', () => {
    expect(pairLine(pair)).toBe('src/gpu.ts beside src/gpu/ (2 source files, no index)');
    const whole = [{ id: 'gpu', files: ['src/gpu.ts', ...pair.holds] }];
    expect(pairLine(pair, whole)).toBe('src/gpu.ts beside src/gpu/ (2 source files, no index): in one area, gpu');
    const cut = [{ id: 'core', files: ['src/gpu.ts'] }, { id: 'gpu.a', files: ['src/gpu/a.ts'] }, { id: 'gpu.b', files: ['src/gpu/b.ts'] }];
    expect(pairLine(pair, cut)).toBe('src/gpu.ts beside src/gpu/ (2 source files, no index): split, the file in core, the folder in gpu.a, gpu.b');
  });

  it('says nothing of areas for a pair the partition leaves out', () => {
    expect(pairLine({ ...pair, index: 'src/gpu/index.ts' }, [{ id: 'other', files: ['src/z.ts'] }])).toBe('src/gpu.ts beside src/gpu/ (2 source files, has index.ts): in no area');
  });
});

describe('besideLines', () => {
  it("reads the repository's tracked files from any directory in it, with no config", () => {
    const root = mkdtempSync(join(tmpdir(), 'skulkr-beside-'));
    dirs.push(root);
    for (const f of ['src/x.ts', 'src/x/a.ts', 'src/y/b.ts', 'src/y.ts']) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), '\n');
    }
    execFileSync('git', ['init', '-q'], { cwd: root });
    expect(besideLines(root)).toEqual(['no source file beside a folder of its name']);
    execFileSync('git', ['add', 'src/x.ts', 'src/x/a.ts', 'src/y/b.ts'], { cwd: root });
    expect(besideLines(join(root, 'src/x'))).toEqual(['src/x.ts beside src/x/ (1 source file, no index)']);
  });
});
