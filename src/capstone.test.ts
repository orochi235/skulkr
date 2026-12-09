import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitIn } from './batch.mjs';
import { excerptFor, failureTextFor, repairRefusal } from './capstone.mjs';
import { resolveConfig } from './config.mjs';
import { batchAndTest } from './land.mjs';
import { leftOutIn } from './leftOut.mjs';

const dirs: string[] = [];
const scratch = () => {
  const d = mkdtempSync(join(tmpdir(), 'skulkr-capstone-'));
  dirs.push(d);
  return d;
};
const fleetWas = process.env.SKULKR_FLEET;
beforeEach(() => {
  process.env.SKULKR_FLEET = scratch();
});
afterEach(() => {
  if (fleetWas === undefined) delete process.env.SKULKR_FLEET;
  else process.env.SKULKR_FLEET = fleetWas;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A checkout on `main` at the round's frozen commit, with an area branch per entry of `areas` changing its files. */
const round = (areas: Record<string, Record<string, string>>) => {
  const root = scratch();
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'skulkr@example.invalid');
  git('config', 'user.name', 'skulkr');
  const put = (files: Record<string, string>, message: string) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  put({ 'src/a.ts': 'ok', 'src/a.test.ts': "import './a';", 'docs/d.md': 'd' }, 'base');
  const commit = git('rev-parse', 'HEAD');
  for (const [id, files] of Object.entries(areas)) {
    git('checkout', '-q', '-b', `audit5-${id}`);
    put(files, `fix ${id}`);
    git('checkout', '-q', 'main');
  }
  return { root, git, commit, branches: Object.keys(areas).map((id) => `audit5-${id}`) };
};

/** A gate failing `src/a.test.ts` while `src/a.ts` says broken. */
const GATE = 'if grep -q broken src/a.ts; then echo "fleet-fail: core src/a.test.ts :: a > works"; echo " FAIL  src/a.test.ts > a > works"; echo "AssertionError: broken"; exit 1; fi';

const summary = (id: string) => ({
  id, files: ['src/a.ts'], read: { A: 1, B: 1 }, a: 1, b: 1, m: 1, distinct: 1, patches: 1, questions: 0, fixCommits: [],
  jobs: { minutes: {}, weightedTokens: 0, costUsd: 0 },
});

const land = async (r: ReturnType<typeof round>, repair?: (id: string, files: string[], log: string, attempt: number) => Promise<{ ok: boolean }>, gate: object = {}, baseline?: (files: string[]) => Promise<string[]>, state = scratch(), mayRepair?: (started: number) => string) => {
  const said: string[] = [];
  const gates: { log: string, red: boolean, merged: string[] }[] = [];
  const cfg = resolveConfig({ name: 't', state, git: { push: false }, gate: { name: 'test', command: ['bash', '-c', GATE], cwd: 'batch', failPrefix: 'fleet-fail:', ...gate } });
  const results = r.branches.map((b) => summary(b.replace('audit5-', '')));
  const outcomes: Record<string, string> = {};
  const report = await batchAndTest({
    cfg, root: r.root, git: r.git, round: 5, commit: r.commit, date: '2026-11-20', nightDir: scratch(), branches: r.branches, results,
    sweep: undefined, outcomes, merge: true, say: (l: string) => said.push(l), setStep: () => {}, repair, mayRepair, baseline,
    onGate: (g: { log: string, red: boolean, merged: string[] }) => gates.push(g),
  });
  return { report, said, results, outcomes, gates };
};

describe('a red capstone', () => {
  // Fails each of src/a.ts and src/b.ts that says broken, naming its test file.
  const TWO = 'n=0; for f in a b; do if grep -q broken src/$f.ts; then echo "fleet-fail: core src/$f.test.ts :: $f > works"; n=1; fi; done; exit $n';
  const repairing = (r: ReturnType<typeof round>, fixes: string[][], attempts: number[]) => async (_id: string, _files: string[], _log: string, attempt: number) => {
    attempts.push(attempt);
    r.git('checkout', '-q', 'audit5-src');
    for (const f of fixes[attempt - 1] ?? []) writeFileSync(join(r.root, f), 'fixed');
    r.git('commit', '-q', '--allow-empty', '-am', `repair ${attempt}`);
    r.git('checkout', '-q', 'main');
    return { ok: true };
  };

  it('repairs again while each cycle leaves fewer failures than the one before', async () => {
    const r = round({ src: { 'src/a.ts': 'broken', 'src/b.ts': 'broken', 'src/b.test.ts': "import './b';" } });
    const attempts: number[] = [];
    const { report, said } = await land(r, repairing(r, [['src/a.ts'], ['src/b.ts']], attempts), { command: ['bash', '-c', TWO] });
    expect(attempts).toEqual([1, 2]);
    expect(said).toContain('capstone: 1 failures, down from 2; repairing again');
    expect(report).toMatch(/^main fast-forwarded to \w+; capstone repair: repaired src; 2 cycles; the capstone ran again green$/);
  });

  it('stops repairing once a cycle leaves no fewer failures', async () => {
    const r = round({ src: { 'src/a.ts': 'broken', 'src/b.ts': 'broken', 'src/b.test.ts': "import './b';" } });
    const attempts: number[] = [];
    const { report } = await land(r, repairing(r, [[]], attempts), { command: ['bash', '-c', TWO] });
    expect(attempts).toEqual([1]);
    expect(report).toMatch(/the capstone ran again red/);
  });

  it('runs a gate that failed without naming a failure once more, and lands when that passes', async () => {
    const r = round({ docs: { 'docs/d.md': 'e' } });
    const marker = join(scratch(), 'crashed');
    // The first run dies with nothing named; the second passes.
    const crashOnce = `if [ ! -e ${marker} ]; then touch ${marker}; echo "progress 20021/36960"; exit 1; fi`;
    const { report, said } = await land(r, undefined, { command: ['bash', '-c', crashOnce] });
    expect(said).toContain('gate: test named no failure, as a crashed run does; running it once more');
    expect(report).toMatch(/^main fast-forwarded to \w+/);
  });

  it('runs a gate that names its failures only once', async () => {
    const r = round({ src: { 'src/a.ts': 'broken' } });
    const { said } = await land(r);
    expect(said.filter((l) => l.startsWith('gate: test failed'))).toHaveLength(1);
    expect(said.some((l) => l.includes('running it once more'))).toBe(false);
  });

  it('repairs the branch whose commit broke a failing file, rebuilds the batch, and lands it green', async () => {
    const r = round({ src: { 'src/a.ts': 'broken' }, docs: { 'docs/d.md': 'e' } });
    const asked: [string, string[], string][] = [];
    const { report, said } = await land(r, async (id, files, log) => {
      asked.push([id, files, log]);
      r.git('checkout', '-q', 'audit5-src');
      writeFileSync(join(r.root, 'src/a.ts'), 'fixed');
      r.git('commit', '-qam', 'repair');
      r.git('checkout', '-q', 'main');
      return { ok: true };
    });
    expect(asked).toEqual([['src', ['src/a.test.ts'], expect.stringContaining('AssertionError: broken')]]);
    expect(said).toContain('capstone: 1 failures; src 1');
    expect(report).toMatch(/^main fast-forwarded to \w+; capstone repair: repaired src; the capstone ran again green$/);
  });

  it('leaves out a branch whose repair still fails, and names what no branch caused', async () => {
    const r = round({ src: { 'src/a.ts': 'broken' } });
    const { report, results } = await land(r, async () => ({ ok: false }));
    expect(report).toContain('capstone repair: left out src, whose repair still failed; the capstone ran again green');
    expect(results[0]!.fixCommits).toEqual([]);
    // Kept, the branch would hold the area out of every later round's plan.
    expect(r.git('branch', '--list', 'audit5-src')).toBe('');
  });

  it("lays a failed step at the branches that changed what the config's blame reads from its output", async () => {
    const r = round({ src: { 'src/a.ts': 'broken' }, docs: { 'docs/d.md': 'e' } });
    const step = 'if grep -q broken src/a.ts; then echo "fleet-fail: post npm run check:x"; echo "  [x] src: names a type it does not export"; exit 1; fi';
    const asked: [string, string[], string][] = [];
    const { said } = await land(r, async (id, files, log) => {
      asked.push([id, files, log]);
      return { ok: false };
    }, { command: ['bash', '-c', step], blame: (text: string, s: string) => (s === 'npm run check:x' && text.includes('[x] src:') ? ['src'] : []) });
    expect(asked).toEqual([['src', ['npm run check:x'], expect.stringContaining('[x] src: names a type')]]);
    expect(said).toContain('capstone: 1 failures; src 1');
  });

  it("hands the config's blame each failing test's name where a failed step is a file of tests", async () => {
    const r = round({ src: { 'src/a.ts': 'broken' }, docs: { 'docs/d.md': 'e' } });
    const step = 'if grep -q broken src/a.ts; then echo "fleet-fail: gate scripts/ci.gate.ts :: ci steps > npm run lint -w src"; exit 1; fi';
    const asked: [string, string[]][] = [];
    const { said } = await land(r, async (id, files) => {
      asked.push([id, files]);
      return { ok: false };
    }, { command: ['bash', '-c', step], blame: (_text: string, s: string) => (s === 'ci steps > npm run lint -w src' ? ['src'] : []) });
    expect(asked).toEqual([['src', ['scripts/ci.gate.ts']]]);
    expect(said).toContain('capstone: 1 failures; src 1');
  });

  it("lays a failed step the config's blame knows nothing of at the one branch that changed a path its message names", async () => {
    const r = round({ src: { 'src/a.ts': 'broken' }, docs: { 'docs/d.md': 'e' } });
    // As weasel's ci-checks prints a repository check it runs as a test.
    const step = [
      'if grep -q broken src/a.ts; then',
      'echo "fleet-fail: gate scripts/ci.gate.ts :: ci steps > npm run check:caches"',
      'echo " FAIL  gate  scripts/ci.gate.ts > ci steps > npm run check:caches"',
      'echo "AssertionError: check:caches — 1 hand-rolled cache(s):"',
      'echo "  src/a.ts:10"',
      'exit 1; fi',
    ].join('\n');
    const asked: [string, string[]][] = [];
    const { said } = await land(r, async (id, files) => {
      asked.push([id, files]);
      return { ok: false };
    }, { command: ['bash', '-c', step], blame: () => [] });
    expect(asked).toEqual([['src', ['scripts/ci.gate.ts']]]);
    expect(said).toContain('capstone: 1 failures; src 1');
  });

  it("lays a whole-repo scan's failure at the one branch that changed a path its message names", async () => {
    const r = round({ draw: { 'src/loupe.ts': '16' }, docs: { 'docs/d.md': 'e' } });
    // As weasel's gate prints it: a scanning test, in a file no branch reaches, listing the files it flags.
    const scan = [
      'if grep -q 16 src/loupe.ts; then',
      "printf 'onto: fail src/scan.test.ts > scans > find nothing\\texpected [ …(1) ] to deeply equal []\\n'",
      'echo "fleet-fail: core src/scan.test.ts :: scans > find nothing"',
      'echo " ✓  core  docs/d.md (1 test) 2ms"',
      'echo " FAIL  core  src/scan.test.ts > scans > find nothing"',
      'echo "+   src/loupe.ts: 16,"',
      'echo "⎯⎯⎯⎯[1/1]⎯"',
      'echo " ✓  core  docs/d.md (1 test) 2ms"',
      'exit 1; fi',
    ].join('\n');
    const asked: [string, string[]][] = [];
    const { said } = await land(r, async (id, files) => {
      asked.push([id, files]);
      return { ok: false };
    }, { command: ['bash', '-c', scan] });
    expect(said).toContain('capstone: 1 failures; draw 1');
    expect(asked).toEqual([['draw', ['src/scan.test.ts']]]);
  });

  it("leaves a scan's failure unattributed when the paths its message names were changed by two branches", async () => {
    const r = round({ one: { 'src/x.ts': 'x' }, two: { 'src/y.ts': 'y' } });
    const scan = 'echo "fleet-fail: core src/scan.test.ts :: scans"; echo " FAIL  core  src/scan.test.ts > scans"; echo "src/x.ts src/y.ts"; exit 1';
    const { said } = await land(r, async () => ({ ok: false }), { command: ['bash', '-c', scan] });
    expect(said).toContain('capstone: 1 failures; none laid at a branch; 1 unattributed');
  });

  it('lands over failures the frozen commit has too, and stays red over one it does not', async () => {
    const old = await land(round({ src: { 'src/a.ts': 'broken' } }), undefined, {}, async (files) => files);
    expect(old.report).toMatch(/^main fast-forwarded to \w+; landed over 1 failures main already has \(src\/a\.test\.ts\)$/);
    const fresh = await land(round({ src: { 'src/a.ts': 'broken' } }), undefined, {}, async () => []);
    expect(fresh.report).toMatch(/^red: /);
  });

  it("leaves out an earlier round's branch the failures are laid at, without a repair, and lands the rest", async () => {
    const r = round({ docs: { 'docs/d.md': 'e' } });
    r.git('checkout', '-q', '-b', 'audit4-src', r.commit);
    writeFileSync(join(r.root, 'src/a.ts'), 'broken');
    r.git('commit', '-qam', 'fix src in round 4');
    r.git('checkout', '-q', 'main');
    const state = scratch();
    writeFileSync(join(state, 'left-out.json'), JSON.stringify({ branches: [{ branch: 'audit4-src', round: 4, why: 'merge conflict in x' }] }));
    const asked: string[] = [];
    const { report, said } = await land(r, async (id) => {
      asked.push(id);
      return { ok: false };
    }, {}, undefined, state);
    expect(asked).toEqual([]);
    expect(said).toContain('repair audit4-src capstone: left out, not repairable this round');
    expect(report).toMatch(/^main fast-forwarded to \w+; .*capstone repair: left out audit4-src, not repairable this round; the capstone ran again green$/);
    expect(report).not.toContain('still failed');
    // Kept and recorded, every later round would merge it, go red, and run a capstone and a second gate over it.
    expect(r.git('branch', '--list', 'audit4-src')).toBe('');
    expect(leftOutIn(state)).toEqual([]);
  });

  it("repairs a landing train's rider, a branch of another of the batch's own runs, rather than leaving it out", async () => {
    const r = round({ docs: { 'docs/d.md': 'e' } });
    r.git('checkout', '-q', '-b', 'audit6-src', r.commit);
    writeFileSync(join(r.root, 'src/a.ts'), 'broken');
    r.git('commit', '-qam', 'fix src in run 6');
    r.git('checkout', '-q', 'main');
    const asked: string[] = [];
    const said: string[] = [];
    const cfg = resolveConfig({ name: 't', state: scratch(), git: { push: false }, gate: { name: 'test', command: ['bash', '-c', GATE], cwd: 'batch', failPrefix: 'fleet-fail:' } });
    const report = await batchAndTest({
      cfg, root: r.root, git: r.git, round: 5, rounds: [5, 6], commit: r.commit, date: '2026-11-20', nightDir: scratch(),
      branches: [...r.branches, 'audit6-src'], results: [summary('docs'), summary('src')], sweep: undefined, outcomes: {}, merge: true,
      say: (l: string) => said.push(l), setStep: () => {}, baseline: undefined,
      repair: async (id: string) => {
        asked.push(id);
        r.git('checkout', '-q', 'audit6-src');
        writeFileSync(join(r.root, 'src/a.ts'), 'fixed');
        r.git('commit', '-qam', 'repair');
        r.git('checkout', '-q', 'main');
        return { ok: true };
      },
    });
    expect(asked).toEqual(['src']);
    expect(said.join('\n')).not.toContain('not repairable');
    expect(report).toMatch(/^main fast-forwarded to \w+/);
  });

  it("keeps an earlier round's blamed branch for a retry when the batch lands only over failures main already has", async () => {
    const r = round({ docs: { 'docs/d.md': 'e' } });
    r.git('checkout', '-q', '-b', 'audit4-src', r.commit);
    writeFileSync(join(r.root, 'src/a.ts'), 'changed');
    r.git('commit', '-qam', 'fix src in round 4');
    r.git('checkout', '-q', 'main');
    const state = scratch();
    writeFileSync(join(state, 'left-out.json'), JSON.stringify({ branches: [{ branch: 'audit4-src', round: 4, why: 'merge conflict in x' }] }));
    const alwaysRed = 'echo "fleet-fail: core src/a.test.ts :: a > works"; echo " FAIL  src/a.test.ts > a > works"; exit 1';
    const { report } = await land(r, async () => ({ ok: false }), { command: ['bash', '-c', alwaysRed] }, async (files) => files, state);
    expect(report).toMatch(/^main fast-forwarded to \w+; .*landed over 1 failures main already has/);
    expect(r.git('branch', '--list', 'audit4-src')).not.toBe('');
    expect(leftOutIn(state).map((e: { branch: string }) => e.branch)).toEqual(['audit4-src']);
  });

  it("deletes an earlier round's blamed branch whose own failure went away without it, though the batch lands over an old one", async () => {
    const r = round({ docs: { 'docs/d.md': 'e' } });
    r.git('checkout', '-q', '-b', 'audit4-src', r.commit);
    writeFileSync(join(r.root, 'src/a.ts'), 'broken');
    r.git('commit', '-qam', 'fix src in round 4');
    r.git('checkout', '-q', 'main');
    const state = scratch();
    writeFileSync(join(state, 'left-out.json'), JSON.stringify({ branches: [{ branch: 'audit4-src', round: 4, why: 'merge conflict in x' }] }));
    const gate = `echo "fleet-fail: core src/x.test.ts :: x > old"; echo " FAIL  src/x.test.ts > x > old"; ${GATE}; exit 1`;
    const { report } = await land(r, async () => ({ ok: false }), { command: ['bash', '-c', gate] }, async (files) => files.filter((f) => f === 'src/x.test.ts'), state);
    expect(report).toMatch(/^main fast-forwarded to \w+; .*landed over 1 failures main already has \(src\/x\.test\.ts\)/);
    expect(r.git('branch', '--list', 'audit4-src')).toBe('');
    expect(leftOutIn(state)).toEqual([]);
  });

  it('starts a repair only while the dollar cap and stop requests allow, leaving out the branches it does not repair', async () => {
    const r = round({ src: { 'src/a.ts': 'broken' }, docs: { 'docs/d.md': 'e' } });
    const asked: string[] = [];
    const { report, said, outcomes } = await land(r, async (id) => {
      asked.push(id);
      return { ok: true };
    }, {}, undefined, scratch(), () => 'stop requested');
    expect(asked).toEqual([]);
    expect(said).toContain('repair src capstone: not started, stop requested');
    expect(outcomes.src).toBe('`audit5-src`, left out: its capstone repair never started, for the dollar cap or a stop request');
    expect(report).toMatch(/^main fast-forwarded to \w+; capstone repair: left out src, whose repair the dollar cap or a stop request kept from starting; the capstone ran again green$/);
    expect(r.git('branch', '--list', 'audit5-src')).toBe('');
  });

  it('stays red with no repair given, as before', async () => {
    const r = round({ src: { 'src/a.ts': 'broken' } });
    const { report, gates } = await land(r);
    expect(report).toMatch(/^red: batch\/2026-11-20-audit5 and its branches kept/);
    expect(report).not.toContain('capstone repair');
    // The landing hears the red gate and what it tested, which a scour landing repairs from (`scourReland.mjs`).
    expect(gates).toEqual([{ log: expect.any(String), red: true, merged: ['audit5-src'] }]);
    expect(readFileSync(gates[0]!.log, 'utf8')).toContain('fleet-fail: core src/a.test.ts');
  });
});

describe('repairRefusal', () => {
  it('refuses on a stop request, and once the fixer ceiling of this repair and those started before it would pass the cap', () => {
    expect(repairRefusal({ stopped: true, used: 0, started: 0, fix: 15, cap: 160 })).toBe('stop requested');
    expect(repairRefusal({ stopped: false, used: 130, started: 1, fix: 15, cap: 160 })).toBe('');
    expect(repairRefusal({ stopped: false, used: 131, started: 1, fix: 15, cap: 160 })).toBe('a repair at its $15.00 ceiling would cross the $160.00 cap ($131.00 used, 1 repairs started)');
    expect(repairRefusal({ stopped: false, used: 150, started: 0, fix: 15, cap: 160 })).toBe('a repair at its $15.00 ceiling would cross the $160.00 cap ($150.00 used)');
  });
});

describe('excerptFor', () => {
  it("keeps each line naming a file and what follows it, up to another file's failure", () => {
    const log = ['noise', ' FAIL  a.test.ts > one', 'Error: x', ' FAIL  b.test.ts > two', 'Error: y'].join('\n');
    expect(excerptFor(log, ['a.test.ts'])).toBe(' FAIL  a.test.ts > one\nError: x');
  });
});

describe('failureTextFor', () => {
  it("reads a failure's onto message and its FAIL block up to the block's rule, not the result lines around it", () => {
    const log = [
      'onto: fail p/scan.test.ts > scans\texpected [ …(4) ] to deeply equal []',
      ' ✓  ui  p/near.test.ts (2 tests) 1ms',
      ' \u001b[41mFAIL\u001b[49m  ui  p/scan.test.ts > scans',
      '+   "apps/draw/src/LoupeProvider.tsx: 16",',
      ' ❯ p/scan.test.ts:136:19',
      '⎯⎯⎯⎯[1/1]⎯',
      ' ✓  ui  p/other.test.ts (1 test) 1ms',
    ].join('\n');
    expect(failureTextFor(log, 'p/scan.test.ts')).toBe('expected [ …(4) ] to deeply equal []\n+   "apps/draw/src/LoupeProvider.tsx: 16",\n ❯ p/scan.test.ts:136:19');
  });
});
