import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { areaCodeAt, areaLinesAt, areaTargetsAt, armOf, cutOf, emptyScourLedgerAt, holdsFilesAt, projectCodeLinesAt, renameClashesIn, requireAreaFilesAt, scourAreasAt, scourAreasCommand } from './scourAreas.mjs';
import { pinCut } from './scourCuts.mjs';
import { namesFileOf } from './scourIds.mjs';
import { project } from './scourTestKit.ts';

const lines = (n: number) => 'x\n'.repeat(n);

describe('cutOf', () => {
  const sizes = new Map([['a', 300], ['b', 300], ['c', 300], ['d', 300], ['e', 300]]);
  const files = [...sizes.keys()];
  it('leaves files whole when they fit the target, or with no target', () => {
    expect(cutOf(files, sizes, 2000)).toEqual([files]);
    expect(cutOf(files, sizes, null)).toEqual([files]);
  });
  it('cuts into the fewest contiguous runs under the target, as even as the files allow', () => {
    expect(cutOf(files, sizes, 1000)).toEqual([['a', 'b'], ['c', 'd', 'e']]);
    expect(cutOf(files, sizes, 600)).toEqual([['a', 'b'], ['c'], ['d', 'e']]);
  });
  it('leaves files whole within the tolerance of the target, and cuts past it by the target', () => {
    expect(cutOf(files, sizes, 1300, 1.25)).toEqual([files]);
    expect(cutOf(files, sizes, 1000, 1.25)).toEqual([['a', 'b'], ['c', 'd', 'e']]);
  });
  it('keeps a file bigger than the target whole, in one run', () => {
    expect(cutOf(['big', 'small'], new Map([['big', 5000], ['small', 10]]), 1000).flat()).toEqual(['big', 'small']);
  });
});

describe('armOf', () => {
  it('gives an id the same arm every time, and spreads ids over the arms', () => {
    const arms = [1000, 1600, 2600, null];
    expect(armOf('core.canvas.part1', arms)).toBe(armOf('core.canvas.part1', arms));
    const seen = new Set(Array.from({ length: 200 }, (_, i) => armOf(`area${i}`, arms)));
    expect(seen).toEqual(new Set(arms));
  });
});

describe('scourAreasAt', () => {
  it("is the partition's areas when no arms are set", () => {
    const { root, cfg } = project();
    expect(scourAreasAt(cfg, root)).toEqual([{ id: 'src', files: ['src/x.ts'] }]);
  });
  it("counts the project's lines of code, blanks and comments left out", () => {
    const { root, cfg, git } = project();
    const before = projectCodeLinesAt(cfg, root);
    writeFileSync(join(root, 'src/e.ts'), '// a comment\n\nexport const e = 1; // kept\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one line of code');
    expect(projectCodeLinesAt(cfg, root)).toBe(before + 1);
    expect(areaCodeAt(cfg, root)).toEqual({ src: before + 1 });
  });
  it("cuts an area past its arm's target into parts named <area>_<n>, each with its target and parent", () => {
    const { root, cfg, git } = project();
    for (const f of ['a', 'b', 'c', 'd']) writeFileSync(join(root, `src/${f}.ts`), lines(450));
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'more');
    const split = { ...cfg, saturate: { ...cfg.saturate, subareas: { arms: [1000] } } };
    expect(scourAreasAt(split, root)).toEqual([
      { id: 'src_1', files: ['src/a.ts', 'src/b.ts'], target: 1000, parent: 'src' },
      { id: 'src_2', files: ['src/c.ts', 'src/d.ts', 'src/x.ts'], target: 1000, parent: 'src' },
    ]);
    const xLines = readFileSync(join(root, 'src/x.ts'), 'utf8').split('\n').filter((l, i, all) => i < all.length - 1 || l).length;
    expect(areaLinesAt(split, root)).toEqual({ src_1: 900, src_2: 900 + xLines });
    expect(areaTargetsAt(split, root)).toEqual({ src_1: 1000, src_2: 1000 });
    const whole = { ...cfg, saturate: { ...cfg.saturate, subareas: { arms: [null] } } };
    expect(areaTargetsAt(whole, root)).toEqual({ src: null });
    expect(areaTargetsAt(cfg, root)).toEqual({});
    expect(scourAreasAt(whole, root)).toEqual([{ id: 'src', files: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/x.ts'], target: null }]);
    const commit = git('rev-parse', 'HEAD');
    expect(emptyScourLedgerAt(split, root, 'src_2', commit)).toMatchObject({ area: 'src_2', commit, target: 1000, parent: 'src', files: ['src/c.ts', 'src/d.ts', 'src/x.ts'] });
    expect(() => emptyScourLedgerAt(split, root, 'src', commit)).toThrow(/no scour area named src/);
  });

  it('keeps a pinned cut as files grow and arrive, a new file joining the part before it', () => {
    const { root, cfg, git } = project();
    const commit = (m: string) => { git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', m); };
    for (const f of ['a', 'b', 'c', 'd']) writeFileSync(join(root, `src/${f}.ts`), lines(450));
    commit('more');
    const split = { ...cfg, saturate: { ...cfg.saturate, subareas: { arms: [1000] } } };
    pinCut(split, 'src', scourAreasAt(split, root).map((a: { files: string[] }) => a.files));
    writeFileSync(join(root, 'src/a.ts'), lines(1800));
    writeFileSync(join(root, 'src/bb.ts'), lines(10));
    commit('grow');
    expect(scourAreasAt(split, root).map((a: { id: string; files: string[] }) => [a.id, a.files])).toEqual([
      ['src_1', ['src/a.ts', 'src/b.ts', 'src/bb.ts']],
      ['src_2', ['src/c.ts', 'src/d.ts', 'src/x.ts']],
    ]);
  });

  it('drops a pinned part its files all left, the parts after it keeping their numbers, and refuses it to a delve or fix', () => {
    const { root, cfg, git } = project();
    const commit = (m: string) => { git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', m); };
    for (const f of ['a', 'b', 'c', 'd']) writeFileSync(join(root, `src/${f}.ts`), lines(450));
    commit('more');
    const split = { ...cfg, saturate: { ...cfg.saturate, subareas: { arms: [1000] } } };
    pinCut(split, 'src', scourAreasAt(split, root).map((a: { files: string[] }) => a.files));
    git('rm', '-q', 'src/a.ts', 'src/b.ts');
    commit('empty src_1');
    expect(scourAreasAt(split, root).map((a: { id: string }) => a.id)).toEqual(['src_2']);
    expect(holdsFilesAt(split, root, 'src_1')).toBe(false);
    expect(() => requireAreaFilesAt(split, root, 'src_1')).toThrow(/src_1 holds no files/);
    expect(requireAreaFilesAt(split, root, 'src_2')).toEqual(['src/c.ts', 'src/d.ts', 'src/x.ts']);
  });
});


describe('scourAreasAt under the rename table', () => {
  it('gives a renamed part and a renamed whole area their names as ids, the computed ones kept as slot, and pins by slot', () => {
    const { root, cfg, git } = project(['src', 'lib']);
    for (const f of ['a', 'b', 'c', 'd']) writeFileSync(join(root, `src/${f}.ts`), lines(450));
    mkdirSync(join(root, '.skulkr/scour'), { recursive: true });
    writeFileSync(join(root, namesFileOf(cfg)), JSON.stringify({ src_2: 'src.tail', lib: 'library', src: 'source' }));
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'more');
    const split = { ...cfg, saturate: { ...cfg.saturate, subareas: { arms: [1000] } } };
    expect(scourAreasAt(split, root).map((a: any) => [a.id, a.slot, a.parent])).toEqual([
      ['library', 'lib', undefined],
      ['src.tail', 'src_2', 'source'],
      ['src_1', undefined, 'source'],
    ]);
    expect(scourAreasAt(cfg, root).map((a: any) => a.id)).toEqual(['library', 'source']);
    expect(Object.keys(areaLinesAt(split, root))).toEqual(['library', 'src.tail', 'src_1']);
  });

  it("keeps an area's computed id where another area's computed id has come to be its name", () => {
    const { root, cfg, git } = project(['src', 'lib']);
    mkdirSync(join(root, '.skulkr/scour'), { recursive: true });
    writeFileSync(join(root, namesFileOf(cfg)), JSON.stringify({ src: 'lib' }));
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'names');
    expect(scourAreasAt(cfg, root).map((a: any) => a.id)).toEqual(['lib', 'src']);
    expect(renameClashesIn({ src: 'lib', x_1: 'y' }, [{ id: 'lib' }, { id: 'src' }, { id: 'x_1', parent: 'x' }])).toEqual([['src', 'lib']]);
    // A name differing from another area's computed id only in case clashes too: their ledgers would share a directory.
    expect(renameClashesIn({ x_2: 'x.transport' }, [{ id: 'x.Transport' }, { id: 'x_2', parent: 'x' }])).toEqual([['x_2', 'x.transport']]);
    expect(renameClashesIn({ src: 'Src' }, [{ id: 'src' }])).toEqual([]);
  });
});

describe('scour areas', () => {
  const splitProject = () => {
    const { root, cfg, git } = project();
    for (const f of ['a', 'b', 'c', 'd']) writeFileSync(join(root, `src/${f}.ts`), lines(450));
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'more');
    return { root, cfg: { ...cfg, saturate: { ...cfg.saturate, subareas: { arms: [1000] } } } };
  };

  it('lists every area, subareas included, with its lines, files and parent', () => {
    const { root, cfg } = splitProject();
    const said: string[] = [];
    scourAreasCommand(cfg, root, [], {}, (l: string) => said.push(l));
    expect(said).toHaveLength(2);
    expect(said[0]).toMatch(/^src_1 {2}900 lines {2}2 files {2}part of src$/);
  });

  it("prints a named area's files one per line, and refuses one it does not have", () => {
    const { root, cfg } = splitProject();
    const said: string[] = [];
    scourAreasCommand(cfg, root, ['src_1'], {}, (l: string) => said.push(l));
    expect(said).toEqual(['src/a.ts', 'src/b.ts']);
    expect(() => scourAreasCommand(cfg, root, ['src'], {}, () => {})).toThrow(/no scour area named src/);
  });

  it("gives each file's lines in --json", () => {
    const { root, cfg } = splitProject();
    const said: string[] = [];
    scourAreasCommand(cfg, root, ['src_1'], { json: true }, (l: string) => said.push(l));
    expect(JSON.parse(said.join('\n')).areas[0].fileLines).toEqual({ 'src/a.ts': 450, 'src/b.ts': 450 });
  });
});
