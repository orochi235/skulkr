import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { resolveConfig } from './config.mjs';
import { partition as partitionWith, partitionAt, partitionCommand } from './partition.mjs';
import { project } from './scourTestKit.ts';
import { weaselConfig } from '../test/weaselConfig.ts';

const cfg = weaselConfig();
const { maxFiles: MAX_AREA_FILES, minFiles: MIN_AREA_FILES } = cfg.partition;
const isAuditSource = cfg.partition.isSource;
const areaId = cfg.partition.areaId;
const partition = (paths: string[]) => partitionWith(cfg, paths);

const files = (dir: string, n: number, ext = 'ts') => Array.from({ length: n }, (_, i) => `${dir}/f${String(i).padStart(3, '0')}.${ext}`);

describe('isAuditSource', () => {
  it('takes package src and app source, and leaves tests, fixtures, vendored code and declarations out', () => {
    expect(isAuditSource('packages/core/src/a.ts')).toBe(true);
    expect(isAuditSource('apps/draw/src/App.tsx')).toBe(true);
    expect(isAuditSource('apps/draw/src/app.css')).toBe(true);
    expect(isAuditSource('packages/core/src/a.test.ts')).toBe(false);
    expect(isAuditSource('packages/core/src/a.browser.test.tsx')).toBe(false);
    expect(isAuditSource('packages/geom/src/x.pbt.fixture.ts')).toBe(false);
    expect(isAuditSource('packages/text-shaping/src/vendor/hb.js')).toBe(false);
    expect(isAuditSource('packages/icons-plugin/src/fixtures/app/src/a.ts')).toBe(false);
    expect(isAuditSource('packages/core/src/types.d.ts')).toBe(false);
    expect(isAuditSource('packages/core/README.md')).toBe(false);
    expect(isAuditSource('packages/core/test/a.ts')).toBe(false);
  });
});

describe('partition', () => {
  it('keeps a package that fits as one area named for it', () => {
    expect(partition(files('packages/clock/src', 5))).toEqual([{ id: 'clock', files: files('packages/clock/src', 5) }]);
    expect(areaId('apps/draw/src/dev')).toBe('apps.draw.src.dev');
  });

  it('splits a large directory by subdirectory, folding small ones into the parent\'s own files', () => {
    const big = files('packages/core/src/canvas', MAX_AREA_FILES - 5);
    const small = files('packages/core/src/util', MIN_AREA_FILES - 1);
    const own = files('packages/core/src', 3);
    const areas = partition([...big, ...small, ...own]);
    expect(areas.map((a) => a.id)).toEqual(['core', 'core.canvas']);
    expect(areas[0].files).toEqual([...own, ...small].sort());
    expect(areas[1].files).toEqual(big);
  });

  it('chunks a flat directory past the limit into even parts', () => {
    const areas = partition(files('packages/ui/src/components', MAX_AREA_FILES * 2 + 1));
    expect(areas.map((a) => a.id)).toEqual(['ui.part1', 'ui.part2', 'ui.part3'].map((id) => id.replace('ui', 'ui.components')));
    expect(areas.every((a) => a.files.length <= MAX_AREA_FILES)).toBe(true);
  });

  it('answers the same areas whatever order the paths come in, and keeps an unchanged directory\'s id when another grows', () => {
    const before = [...files('packages/core/src/canvas', 40), ...files('packages/core/src/scene', 40)];
    expect(partition([...before].reverse())).toEqual(partition(before));
    const after = partition([...before, ...files('packages/core/src/scene/deep', 30)]);
    expect(after.find((a) => a.id === 'core.canvas')).toEqual(partition(before).find((a) => a.id === 'core.canvas'));
  });
});

describe('the default config', () => {
  it('cuts areas from src/ by directory, naming each for its path', () => {
    const plain = resolveConfig({});
    const paths = [...files('src/a', 3), ...files('src', 2), 'src/a/x.test.ts', 'lib/other.ts'];
    expect(partitionWith(plain, paths)).toEqual([{ id: 'src', files: [...files('src', 2), ...files('src/a', 3)].sort() }]);
  });

  it('takes its roots, limits and ids from the config', () => {
    const custom = resolveConfig({ partition: { roots: ['lib/*'], extensions: ['py'], maxFiles: 2, minFiles: 1, areaId: (d: string) => d.split('/').at(-1) } });
    const areas = partitionWith(custom, [...files('lib/one', 3, 'py'), ...files('lib/two', 1, 'py'), 'lib/two/x.ts']);
    expect(areas.map((a) => [a.id, a.files.length])).toEqual([['one.part1', 2], ['one.part2', 1], ['two', 1]]);
  });
});

it('refuses an areaId that gives two directories one id', () => {
  const flat = resolveConfig({ partition: { maxFiles: 2, minFiles: 1, areaId: () => 'same' } });
  expect(() => partitionWith(flat, [...files('src/a', 2), ...files('src/b', 2)])).toThrow(/names two directories same/);
});

describe('maxLines', () => {
  const capped = resolveConfig({ partition: { maxFiles: 10, minFiles: 3, maxLines: 100 } });

  it('cuts a directory under maxFiles by its lines, giving a file past the cap an area of its own', () => {
    const paths = files('src', 6);
    const lines = new Map(paths.map((p, i) => [p, i === 2 ? 250 : 40]));
    const areas = partitionWith(capped, paths, lines);
    expect(areas.map((a) => a.files.map((f: string) => lines.get(f)))).toEqual([[40, 40], [250], [40, 40], [40]]);
    expect(areas.map((a) => a.id)).toEqual(['src.part1', 'src.part2', 'src.part3', 'src.part4']);
  });

  it('leaves whole a directory within the tolerance of its caps, and cuts one past it', () => {
    const tolerant = resolveConfig({ partition: { maxFiles: 10, minFiles: 3, maxLines: 100, tolerance: 1.25 } });
    const paths = files('src', 4);
    expect(partitionWith(tolerant, paths, new Map(paths.map((p) => [p, 30]))).map((a) => a.id)).toEqual(['src']);
    expect(partitionWith(tolerant, paths, new Map(paths.map((p) => [p, 35]))).length).toBeGreaterThan(1);
    const twelve = files('src', 12);
    expect(partitionWith(tolerant, twelve).map((a) => a.id)).toEqual(['src']);
  });

  it('reads each file\'s lines from the commit', () => {
    const root = mkdtempSync(join(tmpdir(), 'skulkr-lines-'));
    try {
      mkdirSync(join(root, 'src/a'), { recursive: true });
      writeFileSync(join(root, 'src/a/long.ts'), 'x\n'.repeat(150));
      writeFileSync(join(root, 'src/a/short.ts'), 'x\n'.repeat(10));
      writeFileSync(join(root, 'src/b.ts'), 'x\n'.repeat(10));
      const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
      git('init', '-q', '-b', 'main');
      git('add', '.');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'files');
      expect(partitionAt(capped, root).map((a) => a.files)).toEqual([['src/a/long.ts'], ['src/a/short.ts', 'src/b.ts']]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("chunkBy: 'imports'", () => {
  const byImports = resolveConfig({ partition: { maxFiles: 2, minFiles: 3, chunkBy: 'imports' } });

  it('puts files that import each other in one part, where path order would split them', () => {
    const paths = ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts'];
    const imports = new Map([['src/a.ts', new Set(['src/c.ts'])], ['src/b.ts', new Set(['src/d.ts'])]]);
    expect(partitionWith(byImports, paths, undefined, imports).map((a) => a.id)).toEqual(['src.a', 'src.b']);
    expect(partitionWith(byImports, paths, undefined, imports).map((a) => a.files)).toEqual([
      ['src/a.ts', 'src/c.ts'],
      ['src/b.ts', 'src/d.ts'],
    ]);
    expect(partitionWith(resolveConfig({ partition: { maxFiles: 2, minFiles: 3 } }), paths).map((a) => a.files)).toEqual([
      ['src/a.ts', 'src/b.ts'],
      ['src/c.ts', 'src/d.ts'],
    ]);
  });

  it.each([
    ['relative', byImports, './c.js', './d'],
    ['aliased', resolveConfig({ partition: { maxFiles: 2, minFiles: 3, chunkBy: 'imports', aliases: { '@/': 'src/' } } }), '@/c.ts', '@/d'],
  ])('reads %s imports from the commit', (_kind, byImports, c, d) => {
    const root = mkdtempSync(join(tmpdir(), 'skulkr-imports-'));
    try {
      mkdirSync(join(root, 'src'), { recursive: true });
      writeFileSync(join(root, 'src/a.ts'), `import { c } from '${c}';\n`);
      writeFileSync(join(root, 'src/b.ts'), `export * from '${d}';\n`);
      writeFileSync(join(root, 'src/c.ts'), 'export const c = 1;\n');
      writeFileSync(join(root, 'src/d.ts'), 'export const d = 1;\n');
      const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
      git('init', '-q', '-b', 'main');
      git('add', '.');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'files');
      expect(partitionAt(byImports, root).map((a) => a.files)).toEqual([
        ['src/a.ts', 'src/c.ts'],
        ['src/b.ts', 'src/d.ts'],
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('skulkr partition', () => {
  it('writes the partition file while it is uncommitted, and after only with --write', () => {
    const { root, cfg, git } = project();
    const path = join(root, cfg.partition.path);
    const said: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((l: string) => { said.push(l); });
    try {
      partitionCommand(cfg, root, []);
      expect(existsSync(path)).toBe(true);
      git('add', cfg.partition.path);
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'partition');
      writeFileSync(path, '[]\n');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'empty it');
      partitionCommand(cfg, root, []);
      expect(readFileSync(path, 'utf8')).toBe('[]\n');
      expect(said.at(-1)).toContain('not written');
      partitionCommand(cfg, root, ['--write']);
      expect(readFileSync(path, 'utf8')).not.toBe('[]\n');
    } finally {
      log.mockRestore();
    }
  });
});
