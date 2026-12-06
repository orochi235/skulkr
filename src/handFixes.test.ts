import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handFixesIn, handFixStartsOf, withBatchSizes } from './handFixes.mjs';
import { namesFileOf } from './scourIds.mjs';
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
  it("reads a defect line naming its area by an id it had before a rename as the id it has now", () => {
    const p = handProject();
    const file = join(p.root, namesFileOf(p.cfg));
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, JSON.stringify({ src_2: 'src.outline' }));
    p.git('checkout', '-q', '-b', 'hand');
    p.commit('fix one\n\nDefect: src.outline D1\nDefect: src_2 D2', '2026-11-30T10:05:00Z');
    expect(handFixesIn(p.cfg, p.root)!.batches[0]!.defects.map((d: { area: string }) => d.area)).toEqual(['src.outline', 'src.outline']);
  });

  it('keeps a live batch fixing through an autosquash rebase, and lands it once rebased onto a moved main', () => {
    const p = handProject();
    p.git('checkout', '-q', '-b', 'hand');
    p.commit('fix one\n\nDefect: src D1', '2026-11-30T10:05:00Z', 'src/a.ts');
    p.commit('fixup! fix one', '2026-11-30T10:06:00Z', 'src/a.ts');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'sequence.editor=:', 'rebase', '-q', '-i', '--autosquash', 'main');
    expect(handFixesIn(p.cfg, p.root)!.batches[0]).toMatchObject({ n: 1, phase: 'fixing', fixed: 1 });
    p.git('checkout', '-q', 'main');
    p.commit('main moves', '2026-11-30T10:07:00Z', 'src/b.ts');
    p.git('checkout', '-q', 'hand');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'rebase', '-q', 'main');
    expect(handFixesIn(p.cfg, p.root)!.batches[0]).toMatchObject({ n: 1, phase: 'landing' });
  });

  it('lands a live batch while its tip is checked out detached, as a test of it does', () => {
    const p = handProject();
    p.git('checkout', '-q', '-b', 'hand');
    p.commit('fix one\n\nDefect: src D1', '2026-11-30T10:05:00Z');
    p.git('checkout', '-q', 'main');
    expect(handFixesIn(p.cfg, p.root)!.batches[0]).toMatchObject({ phase: 'fixing' });
    p.git('worktree', 'add', '-q', '--detach', join(p.root, '.wt-test'), 'hand');
    expect(handFixesIn(p.cfg, p.root)!.batches[0]).toMatchObject({ phase: 'landing' });
  });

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
    // With the Claude config directory that saw it, for the card's account badge.
    expect(handFixStartsOf(p.cfg)).toEqual({ 2: { start: two.start, configDir: expect.any(String) } });
    expect(two).toHaveProperty('account');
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

describe('withBatchSizes', () => {
  const batch = (phase: string, defects: { area: string; id: string }[]) => ({ n: 1, phase, start: null, fixedAt: null, landedAt: null, fixed: defects.length, defects });
  it("sizes a live batch by the blocking defects in play, open or fixed by it, up to the config's cap; a landed one keeps none", () => {
    const rows = [{ area: 'measure', blocking: ['D1'] }, { area: 'animator.timeline', blocking: ['D16', 'D21'] }, { area: 'x', blocking: [] }];
    const live = batch('fixing', [{ area: 'measure', id: 'D1' }, { area: 'apps.forge', id: 'D5' }]);
    expect(withBatchSizes({ per: 12, batches: [live] }, rows)!.batches[0]).toMatchObject({ size: 4 });
    expect(withBatchSizes({ per: 3, batches: [live] }, rows)!.batches[0]).toMatchObject({ size: 3 });
    expect(withBatchSizes({ per: null, batches: [live] }, rows)!.batches[0]).toMatchObject({ size: null });
    expect(withBatchSizes({ per: 12, batches: [batch('landed', [])] }, rows)!.batches[0]).not.toHaveProperty('size');
    expect(withBatchSizes(null, rows)).toBeNull();
  });
});
