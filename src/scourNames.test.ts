import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formerIdsFileOf, formerIdsIn, namesFileOf, renamesIn } from './scourIds.mjs';
import { nameCommand, requireNameable, withAreaIds } from './scourNames.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { project } from './scourTestKit.ts';

const ledgerAt = (cfg: any, id: string) => {
  const dir = join(scourStateDirOf(cfg), id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'ledger.json'), JSON.stringify({ area: id, commit: 'c0ffee', files: [], occasions: [], defects: [] }, null, 1));
};

describe('requireNameable', () => {
  it('refuses a name a path, a branch or a derived id cannot carry', () => {
    const taken = new Set(['lib']);
    expect(() => requireNameable('src', 'a/b', taken)).toThrow(/one word/);
    expect(() => requireNameable('src', 'a..b', taken)).toThrow(/one word/);
    expect(() => requireNameable('src', 'src_2', taken)).toThrow(/derives/);
    expect(() => requireNameable('src', 'src-b1', taken)).toThrow(/derives/);
    expect(() => requireNameable('src', 'rename', taken)).toThrow(/command's word/);
    expect(() => requireNameable('src', 'lib', taken)).toThrow(/is an area's id/);
    expect(() => requireNameable('src', 'LIB', taken)).toThrow(/only in case/);
    expect(() => requireNameable('src', 'Src', taken)).not.toThrow();
    expect(() => requireNameable('src', 'src.outline', taken)).not.toThrow();
  });
});

describe('the words scour reads in an area\'s place', () => {
  it('refuses each as a name', () => {
    const source = readFileSync(new URL('./saturate.mjs', import.meta.url), 'utf8');
    const words = [...new Set([...source.matchAll(/(?:\bfirst|words\[0\]) === '([\w-]+)'/g)].map((m) => m[1]))];
    expect(words.length).toBeGreaterThan(20);
    const nameable = words.filter((w) => {
      try { requireNameable('src', w, new Set()); return true; } catch { return false; }
    });
    expect(nameable).toEqual([]);
  });
});

describe('scour name', () => {
  it("renames an area's id, moving its ledger with it, and reads the old id as the new one", () => {
    const { root, cfg, git } = project(['src', 'lib']);
    ledgerAt(cfg, 'src');
    writeFileSync(join(scourStateDirOf(cfg), 'fix-queue.json'), '["src","lib"]\n');
    const say = () => {};
    nameCommand(cfg, root, ['src', 'sources'], {}, say);
    expect(renamesIn(cfg, root)).toEqual({ src: 'sources' });
    expect(git('log', '-1', '--format=%s')).toBe('name src sources on scour');
    expect(git('status', '--porcelain')).toBe('');
    expect(existsSync(join(scourStateDirOf(cfg), 'src'))).toBe(false);
    expect(JSON.parse(readFileSync(join(scourStateDirOf(cfg), 'sources', 'ledger.json'), 'utf8'))).toMatchObject({ area: 'sources', firstArea: 'src' });
    expect(JSON.parse(readFileSync(join(scourStateDirOf(cfg), 'fix-queue.json'), 'utf8'))).toEqual(['sources', 'lib']);
    expect(withAreaIds(cfg, root, ['fix', 'src', 'D1'])).toEqual(['fix', 'sources', 'D1']);
    expect(() => nameCommand(cfg, root, ['lib', 'src'], {}, say)).toThrow(/or was one/);
    expect(() => nameCommand(cfg, root, ['lib', 'sources'], {}, say)).toThrow(/is an area's id/);
    expect(() => nameCommand(cfg, root, ['lib', 'fix'], {}, say)).toThrow(/command's word/);
    expect(() => nameCommand(cfg, root, ['nope', 'x'], {}, say)).toThrow(/no scour area/);

    nameCommand(cfg, root, ['sources', 'source'], {}, say);
    expect(formerIdsIn(cfg, root)).toEqual({ src: 'source', sources: 'source' });
    expect(JSON.parse(readFileSync(join(root, formerIdsFileOf(cfg)), 'utf8'))).toEqual({ sources: 'source' });
    expect(existsSync(join(scourStateDirOf(cfg), 'source', 'ledger.json'))).toBe(true);

    nameCommand(cfg, root, ['source'], { clear: true }, say);
    expect(renamesIn(cfg, root)).toEqual({});
    expect(formerIdsIn(cfg, root)).toEqual({ sources: 'src', source: 'src' });
    expect(JSON.parse(readFileSync(join(scourStateDirOf(cfg), 'src', 'ledger.json'), 'utf8'))).toMatchObject({ area: 'src', firstArea: 'src' });
    expect(git('log', '-1', '--format=%s')).toBe("clear src's name on scour");
  });

  it('sets a list of names in one commit, all or none', () => {
    const { root, cfg, git } = project(['src', 'lib']);
    const say = () => {};
    const list = join(root, '..', `names-${process.pid}.txt`);
    writeFileSync(list, '# names\nsrc sources\n\nlib library\n');
    const commits = git('rev-list', '--count', 'HEAD');
    nameCommand(cfg, root, [], { file: list }, say);
    expect(renamesIn(cfg, root)).toEqual({ src: 'sources', lib: 'library' });
    expect(git('log', '-1', '--format=%s')).toBe('name 2 areas on scour');
    expect(Number(git('rev-list', '--count', 'HEAD'))).toBe(Number(commits) + 1);
    writeFileSync(list, 'library lib2\nsources lib2\n');
    expect(() => nameCommand(cfg, root, [], { file: list }, say)).toThrow(/2 names refused|or was one/);
    expect(renamesIn(cfg, root)).toEqual({ src: 'sources', lib: 'library' });
    writeFileSync(list, 'src\n');
    expect(() => nameCommand(cfg, root, [], { file: list }, say)).toThrow(/wants "<area> <name>"/);
    expect(() => nameCommand(cfg, root, ['src', 'x'], { file: list }, say)).toThrow(/usage/);
    expect(JSON.parse(readFileSync(join(root, namesFileOf(cfg)), 'utf8'))).toEqual({ lib: 'library', src: 'sources' });
  });

  it('drops a former id a live area holds when it writes the former ids', () => {
    const { root, cfg } = project(['src', 'lib']);
    mkdirSync(join(root, '.skulkr', 'scour'), { recursive: true });
    writeFileSync(join(root, formerIdsFileOf(cfg)), '{"src": "gone"}\n');
    ledgerAt(cfg, 'src');
    expect(withAreaIds(cfg, root, ['src'])).toEqual(['src']);
    nameCommand(cfg, root, ['lib', 'library'], {}, () => {});
    nameCommand(cfg, root, ['library', 'books'], {}, () => {});
    expect(JSON.parse(readFileSync(join(root, formerIdsFileOf(cfg)), 'utf8'))).toEqual({ library: 'books' });
    expect(existsSync(join(scourStateDirOf(cfg), 'src', 'ledger.json'))).toBe(true);
  });
});
