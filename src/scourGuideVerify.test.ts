import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guidedBaseOf, guidedPatchesOf, refusalText, refusesLanding } from './scourGuideVerify.mjs';
import { project } from './scourTestKit.ts';

describe('the base a guided branch is verified from', () => {
  it("is the batch's own base, or the main a branch merged, so only the branch's commits are replayed", () => {
    const { root, git } = project();
    const commit = (file: string) => {
      writeFileSync(join(root, 'src', file), `export const v = '${file}';\n`);
      git('add', '.');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file);
    };
    const on = git('rev-parse', 'main');
    git('checkout', '-q', '-b', 'scour9-src-b1');
    commit('fix.ts');
    expect(guidedBaseOf(git, on, git('rev-parse', 'HEAD'), 'main')).toBe(on);
    git('checkout', '-q', 'main');
    commit('later.ts');
    const merged = git('rev-parse', 'main');
    git('checkout', '-q', 'scour9-src-b1');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-edit', 'main');
    commit('after.ts');
    const tip = git('rev-parse', 'HEAD');
    expect(guidedBaseOf(git, on, tip, 'main')).toBe(merged);
    expect(git('rev-list', '--no-merges', '--count', `${merged}..${tip}`)).toBe('2');
  });

  it('replays a branch that merged main through a conflict as one commit of its tip, which applies on that main', () => {
    const { root, git } = project();
    const write = (text: string, msg: string) => {
      writeFileSync(join(root, 'src', 'f.ts'), text);
      git('add', '.');
      git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg);
    };
    write('export const f = 0;\n', 'f');
    const on = git('rev-parse', 'main');
    git('checkout', '-q', '-b', 'scour9-src-b1');
    write('export const f = 1;\n', 'branch');
    git('checkout', '-q', 'main');
    write('export const f = 2;\n', 'main');
    git('checkout', '-q', 'scour9-src-b1');
    try { git('-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-edit', 'main'); } catch { /* the conflict */ }
    write('export const f = 3;\n', 'resolved');
    const tip = git('rev-parse', 'HEAD');
    writeFileSync(join(root, 'p.mbox'), `${guidedPatchesOf(git, on, tip, 'main')}\n`);
    git('checkout', '-q', '--detach', 'main');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'am', '-q', join(root, 'p.mbox'));
    expect(git('rev-parse', 'HEAD^{tree}')).toBe(git('rev-parse', `${tip}^{tree}`));
  });
});

describe('a guided landing refuses', () => {
  it('any verify that did not pass, including one that timed out or never ran', () => {
    expect(refusesLanding({ ok: false, unrun: false })).toBe(true);
    expect(refusesLanding({ ok: false, unrun: true, why: 'no verdict came home' })).toBe(true);
    expect(refusesLanding({ ok: false, timedOut: true })).toBe(true);
    expect(refusesLanding({ ok: true })).toBe(false);
    expect(refusesLanding(null)).toBe(false);
  });

  it('saying whether the commits failed or the verify never ran', () => {
    expect(refusalText({ ok: false, unrun: true, why: 'no verdict came home' }, 'stroke_4')).toMatch(/verify never ran, twice \(no verdict came home\).*drive stroke_4 --land/);
    expect(refusalText({ ok: false, timedOut: true }, 'stroke_4')).toMatch(/verify timed out/);
    expect(refusalText({ ok: false, unrun: true, environmental: true, why: 'environmental (alpo: serving x)' }, 'stroke_4'))
      .toMatch(/verify was environmental twice \(environmental \(alpo: serving x\)\), so its failures are not the branch's.*drive stroke_4 --land/);
    expect(refusalText({ ok: false }, 'stroke_4')).toMatch(/fail their verify; fix them/);
  });
});
