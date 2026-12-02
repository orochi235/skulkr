import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { areaIdFor, areaNamesAt, defaultNamesFor, nameCommand, nameOf, namesFileOf, withAreaIds } from './scourNames.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { project } from './scourTestKit.ts';

const part = (parent: string, n: number) => ({ id: `${parent}_${n}`, parent, files: [] });

describe('defaultNamesFor', () => {
  it("numbers a directory's parts in one run when every chunk of it is cut", () => {
    const areas = [part('diagram.part1', 1), part('diagram.part1', 2), part('diagram.part2', 1), part('diagram.part2', 2)];
    expect(defaultNamesFor(areas)).toEqual({
      'diagram.part1_1': 'diagram_1', 'diagram.part1_2': 'diagram_2', 'diagram.part2_1': 'diagram_3', 'diagram.part2_2': 'diagram_4',
    });
  });
  it('orders chunks and parts by number, not as text', () => {
    const areas = [...Array.from({ length: 10 }, (_, i) => part(`d.part${i + 1}`, 1)), part('d.part1', 2)];
    const names = defaultNamesFor(areas);
    expect(names['d.part1_2']).toBe('d_2');
    expect(names['d.part10_1']).toBe('d_11');
  });
  it('names nothing where a chunk is whole, a directory has one chunk, or a name is taken', () => {
    expect(defaultNamesFor([part('c.part1', 1), part('c.part1', 2), { id: 'c.part2', files: [] }])).toEqual({});
    expect(defaultNamesFor([part('c.part1', 1), part('c.part1', 2)])).toEqual({});
    expect(defaultNamesFor([part('src', 1), part('src', 2)])).toEqual({});
    expect(defaultNamesFor([part('c.part1', 1), part('c.part2', 1)], new Set(['c_2']))).toEqual({});
  });
});

describe('names', () => {
  it('resolves a name to its id and shows an id by its name', () => {
    const names = { 'a.part1_1': 'a_1' };
    expect(nameOf(names, 'a.part1_1')).toBe('a_1');
    expect(nameOf(names, 'b')).toBe('b');
    expect(areaIdFor(names, 'a_1')).toBe('a.part1_1');
    expect(areaIdFor(names, 'b')).toBe('b');
  });

  it('sets, refuses, resolves and clears a hand-set name, committing the file', () => {
    const { root, cfg, git } = project(['src', 'lib']);
    const said: string[] = [];
    const say = (l: string) => said.push(l);
    nameCommand(cfg, root, ['src', 'sources'], {}, say);
    expect(JSON.parse(readFileSync(join(root, namesFileOf(cfg)), 'utf8'))).toEqual({ src: 'sources' });
    expect(git('log', '-1', '--format=%s')).toBe('name src sources on scour');
    expect(git('status', '--porcelain')).toBe('');
    expect(areaNamesAt(cfg, root)).toEqual({ src: 'sources' });
    expect(() => nameCommand(cfg, root, ['lib', 'src'], {}, say)).toThrow(/is an area's id/);
    expect(() => nameCommand(cfg, root, ['lib', 'sources'], {}, say)).toThrow(/already names src/);
    expect(() => nameCommand(cfg, root, ['lib', 'fix'], {}, say)).toThrow(/command's word/);
    expect(() => nameCommand(cfg, root, ['nope', 'x'], {}, say)).toThrow(/no scour area/);
    expect(withAreaIds(cfg, root, ['fix', 'sources', 'D1'])).toEqual(['fix', 'src', 'D1']);
    mkdirSync(join(scourStateDirOf(cfg), 'lib'), { recursive: true });
    expect(withAreaIds(cfg, root, ['lib'])).toEqual(['lib']);
    nameCommand(cfg, root, ['sources'], { clear: true }, say);
    expect(areaNamesAt(cfg, root)).toEqual({});
    expect(git('log', '-1', '--format=%s')).toBe("clear src's name on scour");
  });

  it('sets a list of names in one commit, all or none', () => {
    const { root, cfg, git } = project(['src', 'lib']);
    const say = () => {};
    const list = join(root, '..', `names-${process.pid}.txt`);
    writeFileSync(list, '# names\nsrc sources\n\nlib library\n');
    const commits = git('rev-list', '--count', 'HEAD');
    nameCommand(cfg, root, [], { file: list }, say);
    expect(areaNamesAt(cfg, root)).toEqual({ src: 'sources', lib: 'library' });
    expect(git('log', '-1', '--format=%s')).toBe('name 2 areas on scour');
    expect(Number(git('rev-list', '--count', 'HEAD'))).toBe(Number(commits) + 1);
    writeFileSync(list, 'lib library2\nsources library2\n');
    expect(() => nameCommand(cfg, root, [], { file: list }, say)).toThrow(/already names lib/);
    expect(areaNamesAt(cfg, root)).toEqual({ src: 'sources', lib: 'library' });
    writeFileSync(list, 'src\n');
    expect(() => nameCommand(cfg, root, [], { file: list }, say)).toThrow(/wants "<area> <name>"/);
    expect(() => nameCommand(cfg, root, ['src', 'x'], { file: list }, say)).toThrow(/usage/);
  });
});
