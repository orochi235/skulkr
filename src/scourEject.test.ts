import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { addWorktree } from './batch.mjs';
import { project, scratch } from './scourTestKit.ts';

// The preflight, run here in the tree it is given: a file under `src` holding `bad` fails the one test the gate failed.
const failing = vi.hoisted(() => ({ line: '' }));
vi.mock('./preflight.mjs', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    runPreflight: async (_ctx: unknown, { tree, label }: { tree: string; label: string }) => {
      const log = join(scratch(), `${label}.log`);
      const bad = readdirSync(join(tree, 'src')).some((f) => readFileSync(join(tree, 'src', f), 'utf8').includes('bad'));
      writeFileSync(log, bad ? `${failing.line}\n` : 'all passed\n');
      return { ok: !bad, unrun: false, log };
    },
  };
});

const { blameOf, createEjector, ejectionsIn, ejectedOpenIn } = await import('./scourEject.mjs');

const commitIn = (cwd: string, file: string, body: string, message: string) => {
  writeFileSync(join(cwd, file), body);
  execFileSync('git', ['add', '.'], { cwd });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message], { cwd });
};

/** A project whose branch `scour1-src-b1` holds three fixes, the second of which, writing `badFile`, breaks a test. */
const spoiled = (badFile = 'src/x.ts', line = 'fleet-fail: core src/x.test.ts :: x stays good') => {
  failing.line = line;
  const p = project();
  p.cfg.gate.failPrefix = 'fleet-fail:';
  p.git('checkout', '-qb', 'scour1-src-b1');
  commitIn(p.root, 'src/a.ts', 'a', 'fix a\n\nDefect: D1');
  commitIn(p.root, badFile, 'bad', 'fix b\n\nDefect: D2');
  commitIn(p.root, 'src/c.ts', 'c', 'fix c\n\nDefect: D3');
  p.git('checkout', '-q', 'main');
  const batch = { tree: addWorktree(p.root, 'batch', 'scour1-src-b1'), name: 'batch' };
  const log = join(scratch(), 'gate.log');
  writeFileSync(log, `${line}\n`);
  const said: string[] = [];
  const eject = createEjector({ cfg: p.cfg, say: () => {} }, { root: p.root, round: 1, lanes: [{ branch: 'scour1-src-b1', area: 'src' }] });
  const run = () => eject({ batch, tip: p.git('rev-parse', 'scour1-src-b1'), logPath: log, landing: ['scour1-src-b1'], say: (l: string) => said.push(l) });
  return { ...p, batch, run, said };
};

describe('the eject step', () => {
  it('reverts the fix that breaks the failing test on its branch, by the path it names, and records it', async () => {
    const p = spoiled('src/x.test.ts');
    const got = await p.run();
    expect(got.ejected).toHaveLength(1);
    expect(got.ejected![0]).toMatchObject({ area: 'src', ids: ['D2'], keys: ['core src/x.test.ts :: x stays good'] });
    expect(p.git('log', '-1', '--format=%B', 'scour1-src-b1')).toMatch(/^Revert "fix b"\n\nThis reverts commit [0-9a-f]{40}\.\n\nEjected: core src\/x\.test\.ts :: x stays good/);
    expect(p.git('ls-tree', '--name-only', 'scour1-src-b1', 'src/')).not.toContain('x.test.ts');
    expect(p.said.some((l) => l.includes('the commit the failures point at'))).toBe(true);
    expect(ejectionsIn(p.cfg).map((e: any) => e.ids)).toEqual([['D2']]);
    expect(ejectedOpenIn(p.cfg, () => true).map((e: any) => `${e.area} ${e.id}`)).toEqual(['src D2']);
    expect(ejectedOpenIn(p.cfg, () => false)).toEqual([]);
  });

  it('bisects when no one commit names the failing paths', async () => {
    const p = spoiled();
    const got = await p.run();
    expect(got.ejected![0]!.ids).toEqual(['D2']);
    expect(p.said.some((l) => l.startsWith('eject: with the first'))).toBe(true);
  });

  it('lands a batch whose failures pass when run again, ejecting nothing', async () => {
    const p = spoiled('notes.txt');
    const got = await p.run();
    expect(got).toEqual({ flaky: true });
    expect(existsSync(join(p.cfg.state, 'scour', 'ejected.jsonl'))).toBe(false);
  });
});

describe('blameOf', () => {
  const cfg = { gate: { failPrefix: 'fleet-fail:' }, preflight: null };
  const commits = [1, 2, 3, 4, 5, 6, 7].map((k) => ({ sha: `${k}`.repeat(40), files: [`f${k}.ts`] }));

  it('finds the first commit whose prefix fails, in log2 probes and one more on each side', async () => {
    const probes: number[] = [];
    const probe = async (picks: unknown[]) => {
      probes.push(picks.length);
      return picks.length >= 5 ? ['k'] : [];
    };
    const blamed = await blameOf({ commits, keys: ['k'], text: 'fleet-fail: core t.test.ts :: k', cfg, probe, say: () => {} });
    expect(blamed).toBe(commits[4]);
    expect(probes.length).toBeLessThanOrEqual(5);
    expect(probes.slice(-2)).toEqual([4, 5]);
  });

  it('probes main alone before blaming the first commit', async () => {
    const probes: number[] = [];
    const probe = async (picks: unknown[]) => (probes.push(picks.length), ['k']);
    expect(await blameOf({ commits, keys: ['k'], text: 'fleet-fail: core t.test.ts :: k', cfg, probe, say: () => {} })).toEqual({ flaky: true });
    expect(probes.at(-1)).toBe(0);
  });

  it('calls a failure flaky when a probe beside the blamed commit reads differently a second time', async () => {
    let fiveFails = 0;
    const probe = async (picks: unknown[]) => {
      if (picks.length === 5) fiveFails += 1;
      return picks.length > 5 || (picks.length === 5 && fiveFails === 1) ? ['k'] : [];
    };
    const said: string[] = [];
    const blamed = await blameOf({ commits, keys: ['k'], text: 'fleet-fail: core t.test.ts :: k', cfg, probe, say: (l: string) => said.push(l) });
    expect(blamed).toEqual({ flaky: true });
    expect(said.at(-1)).toMatch(/^eject: with 5 of 7 commits, the failures passed when run again; flaky, not blaming 5{10}$/);
  });

  it('confirms the passing side of a commit the failing paths name', async () => {
    const named = [{ sha: '1'.repeat(40), files: ['a.ts'] }, { sha: '2'.repeat(40), files: ['t.test.ts'] }];
    let runs = 0;
    const probe = async () => ((runs += 1) === 1 ? [] : ['k']);
    expect(await blameOf({ commits: named, keys: ['k'], text: 'fleet-fail: core t.test.ts :: k', cfg: { ...cfg, preflight: null }, probe, say: () => {} })).toEqual({ flaky: true });
    runs = 5;
    expect(await blameOf({ commits: named, keys: ['k'], text: 'fleet-fail: core t.test.ts :: k', cfg: { ...cfg, preflight: null }, probe: async () => [], say: () => {} })).toBe(named[1]);
  });

  it('takes the commit the errors point at with one run for a steady failure', async () => {
    const probes: number[] = [];
    const probe = async (picks: unknown[]) => (probes.push(picks.length), picks.includes(commits[2]) ? ['npm run typecheck'] : []);
    const steady = { ...cfg, saturate: { ejectSteady: /typecheck/ } };
    expect(await blameOf({ commits, keys: ['npm run typecheck'], text: '', cfg: steady, probe, say: () => {}, named: [commits[2]] })).toBe(commits[2]);
    expect(probes).toEqual([6]);
  });

  it('bisects below a passing reading a steady failure contradicts, rather than calling it flaky', async () => {
    let threes = 0;
    // Commit 3 breaks it; the first reading of three commits wrongly passed.
    const probe = async (picks: unknown[]) => (picks.length === 3 && (threes += 1) === 1 ? [] : picks.length >= 3 ? ['npm run typecheck'] : []);
    const steady = { ...cfg, saturate: { ejectSteady: /typecheck/ } };
    const said: string[] = [];
    expect(await blameOf({ commits, keys: ['npm run typecheck'], text: '', cfg: steady, probe, say: (l: string) => said.push(l) })).toBe(commits[2]);
    expect(said.some((l) => l.includes('bisecting below 3'))).toBe(true);
  });

  it('gives up on a probe with no verdict', async () => {
    expect(await blameOf({ commits, keys: ['k'], text: '', cfg, probe: async () => null, say: () => {} })).toBeNull();
  });
});
