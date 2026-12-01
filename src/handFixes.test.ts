import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handFixesIn, handFixStartsOf } from './handFixes.mjs';
import { project } from './scourTestKit.ts';

const HAND = { branch: 'hand', merges: 'hand[ -]fix', per: 3 };

/** A project configured for hand-fix batches, with a commit helper that sets the author's time. */
const handProject = () => {
  const p = project();
  const cfg = { ...p.cfg, saturate: { ...p.cfg.saturate, handFixes: HAND } };
  let k = 0;
  const commit = (msg: string, at: string, file = `src/f${k + 1}.ts`) => {
    k += 1;
    writeFileSync(join(p.root, file), `export const v = ${k};\n`);
    p.git('add', '.');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg, '--date', at);
  };
  return { ...p, cfg, commit };
};

describe('hand-fix batches', () => {
  it('reads a landed batch from its merge, counting Defect lines less a reverted fix, and a live one from its branch', () => {
    const p = handProject();
    p.git('checkout', '-q', '-b', 'hand');
    p.commit('fix one\n\nDefect: src D1\nDefect: src D2', '2026-11-30T10:05:00Z');
    p.commit('fix three\n\nDefect: src D3', '2026-11-30T10:09:00Z', 'src/same.ts');
    p.commit('revert fix three, a test holds against it', '2026-11-30T10:12:00Z', 'src/same.ts');
    p.git('checkout', '-q', 'main');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-ff', '-m', 'merge hand-fix batch 1', 'hand');
    p.git('branch', '-q', '-D', 'hand');
    p.git('checkout', '-q', '-b', 'hand-2');
    p.commit('fix four\n\nDefect: src D4', '2026-11-30T11:00:00Z');
    p.git('checkout', '-q', 'main');

    const out = handFixesIn(p.cfg, p.root)!;
    expect(out.per).toBe(3);
    const [one, two] = out.batches;
    expect(one).toMatchObject({ n: 1, phase: 'landed', start: null, fixed: 2, fixedAt: '2026-11-30T10:05:00Z' });
    expect(one.landedAt).toEqual(expect.any(String));
    expect(two).toMatchObject({ n: 2, phase: 'fixing', fixed: 1, fixedAt: '2026-11-30T11:00:00Z', landedAt: null });
    // The live branch's creation is kept, so it outlives the branch.
    expect(two.start).toEqual(expect.any(String));
    expect(handFixStartsOf(p.cfg)).toEqual({ 2: two.start });
  });

  it('reads a live batch as landing once it holds a batch\'s fixes, and is off without the setting', () => {
    const p = handProject();
    p.git('checkout', '-q', '-b', 'hand');
    for (const n of [1, 2, 3]) p.commit(`fix ${n}\n\nDefect: src D${n}`, `2026-11-30T10:0${n}:00Z`);
    p.git('checkout', '-q', 'main');
    expect(handFixesIn(p.cfg, p.root)!.batches).toEqual([expect.objectContaining({ n: 1, phase: 'landing', fixed: 3 })]);
    expect(handFixesIn({ ...p.cfg, saturate: { ...p.cfg.saturate, handFixes: null } }, p.root)).toBeNull();
  });
});
