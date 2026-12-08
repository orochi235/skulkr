import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { namesFileOf } from './scourIds.mjs';
import { nameDriftAt } from './scourNameDrift.mjs';
import { project } from './scourTestKit.ts';

describe('nameDriftAt', () => {
  it('lists a name whose area kept under half the files it was named for', () => {
    const { root, cfg, git } = project(['a', 'b']);
    const commit = (m: string) => git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', m);
    for (const f of ['y', 'z', 'w']) writeFileSync(join(root, 'a', `${f}.ts`), `export const ${f} = 1;\n`);
    mkdirSync(join(root, '.skulkr', 'scour'), { recursive: true });
    writeFileSync(join(root, namesFileOf(cfg)), '{"a": "alpha", "b": "beta"}\n');
    git('add', '.');
    commit('name');
    expect(nameDriftAt(cfg, root)).toEqual([]);
    for (const f of ['y', 'z', 'w']) git('mv', `a/${f}.ts`, `b/${f}.ts`);
    commit('move');
    expect(nameDriftAt(cfg, root)).toEqual([{ slot: 'a', name: 'alpha', named: 4, kept: 1, to: [] }]);
  });
});
