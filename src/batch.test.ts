import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { catchUpWithMain, commitRecord, fastForwardMain, foreignCommitsIn, gitIn, makeBatch, pushMain, runGate, waitForMainCheckout } from './batch.mjs';
import { leftOutIn, leftOutWhy, recordLeftOut } from './leftOut.mjs';
import { resolveConfig } from './config.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A repo on `batch` branched from `main`, each with a commit of its own touching `file`s. */
const repo = (mainFile: string, batchFile: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-batch-'));
  dirs.push(dir);
  const git = gitIn(dir);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'skulkr@example.invalid');
  git('config', 'user.name', 'skulkr');
  const commit = (file: string, text: string) => {
    writeFileSync(join(dir, file), text);
    git('add', file);
    git('commit', '-q', '-m', `${file}: ${text}`);
  };
  commit('base.txt', 'base');
  git('checkout', '-q', '-b', 'batch');
  commit(batchFile, 'batch');
  git('checkout', '-q', 'main');
  commit(mainFile, 'main');
  git('checkout', '-q', 'batch');
  return { dir, git };
};

describe('fastForwardMain', () => {
  it("waits out another git's index lock on the main checkout and fast-forwards once it clears", () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    git('checkout', '-q', 'main');
    git('checkout', '-q', '-b', 'tip');
    writeFileSync(join(dir, 'tip.txt'), 'tip');
    git('add', 'tip.txt');
    git('commit', '-q', '-m', 'tip');
    const tip = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');
    const lock = join(dir, '.git', 'index.lock');
    writeFileSync(lock, '');
    const waits: number[] = [];
    const said = fastForwardMain(dir, tip, 'main', { retryMs: [5, 10], wait: (ms: number) => (waits.push(ms), rmSync(lock)) });
    expect(waits).toEqual([5]);
    expect(said).toBe(`main fast-forwarded to ${tip.slice(0, 10)}`);
  });

  it("marks its git with SKULKR_GIT, so a project's hooks can tell its landings from a person's", () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    const tip = git('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'tip');
    git('checkout', '-q', 'main');
    writeFileSync(join(dir, '.git/hooks/post-merge'), '#!/bin/sh\necho "$SKULKR_GIT" > .git/saw\n', { mode: 0o755 });
    fastForwardMain(dir, tip, 'main');
    expect(readFileSync(join(dir, '.git/saw'), 'utf8')).toBe('1\n');
  });

  it('fast-forwards over uncommitted changes to files the batch leaves alone, and keeps them', () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    git('checkout', '-q', 'batch');
    git('checkout', '-q', '-b', 'tip', 'main');
    git('merge', '-q', 'batch');
    const tip = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main');
    writeFileSync(join(dir, 'main.txt'), 'edited');
    expect(fastForwardMain(dir, tip, 'main')).toBe(`main fast-forwarded to ${tip.slice(0, 10)}`);
    expect(git('status', '--porcelain')).toBe('M main.txt');
  });

  it('merges the tip into a main that moved since the batch caught up, as a clean catch-up would have', () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    const tip = git('rev-parse', 'batch');
    git('checkout', '-q', 'main');
    const said = fastForwardMain(dir, tip, 'main');
    expect(said).toBe(`main merged the batch at ${git('rev-parse', 'HEAD').slice(0, 10)}, since main moved during the landing`);
    expect(git('merge-base', '--is-ancestor', tip, 'main')).toBe('');
    expect(git('status', '--porcelain')).toBe('');
  });

  it('leaves main as it was when that merge conflicts', () => {
    const { dir, git } = repo('same.txt', 'same.txt');
    const tip = git('rev-parse', 'batch');
    git('checkout', '-q', 'main');
    const before = git('rev-parse', 'main');
    expect(fastForwardMain(dir, tip, 'main')).toMatch(/^not fast-forwarded: main moved during the landing and merging the batch into it conflicted/);
    expect([git('rev-parse', 'main'), git('status', '--porcelain')]).toEqual([before, '']);
  });
});

describe('pushMain', () => {
  /** A checkout on `main` with a bare `origin` holding its first commit, and a commit helper. */
  const pushed = () => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-push-'));
    dirs.push(dir);
    const origin = join(dir, 'origin.git');
    const root = join(dir, 'root');
    mkdirSync(root);
    gitIn(dir)('init', '-q', '--bare', '-b', 'main', origin);
    const git = gitIn(root);
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'skulkr@example.invalid');
    git('config', 'user.name', 'skulkr');
    const commit = (file: string, text = file) => {
      mkdirSync(join(root, file, '..'), { recursive: true });
      writeFileSync(join(root, file), text);
      git('add', file);
      git('commit', '-q', '-m', file);
      return git('rev-parse', 'HEAD');
    };
    commit('base.txt');
    git('remote', 'add', 'origin', origin);
    git('push', '-q', 'origin', 'main');
    const cfg = resolveConfig({ root, state: join(dir, 'state') });
    cfg.file = join(root, '.skulkr', 'config.mjs');
    const remoteMain = () => gitIn(origin)('rev-parse', 'main');
    return { root, git, commit, cfg, remoteMain };
  };

  it('pushes a landing onto a main that was even with origin', () => {
    const { root, git, commit, cfg, remoteMain } = pushed();
    const before = git('rev-parse', 'main');
    const tip = commit('src/fix.ts');
    expect(pushMain(root, cfg, before)).toBe('pushed to origin');
    expect(remoteMain()).toBe(tip);
  });

  it("holds the push where main was already ahead with commits skulkr did not make, naming how many", () => {
    const { root, git, commit, cfg, remoteMain } = pushed();
    const was = remoteMain();
    const a = commit('src/a.ts');
    const b = commit('.skulkr/config.mjs', 'export default {};');
    const before = git('rev-parse', 'main');
    commit('src/fix.ts');
    const said = pushMain(root, cfg, before);
    expect(said).toBe(`held the push: main was 2 commits ahead of origin/main before this landing that skulkr did not make (${a.slice(0, 7)}, ${b.slice(0, 7)}), which pushing would publish; push main once they should go`);
    expect(remoteMain()).toBe(was);
    expect(git('rev-parse', 'main')).not.toBe(was);
  });

  it("pushes over commits skulkr made on main itself, a ruling or a record, which touch only its record", () => {
    const { root, git, commit, cfg, remoteMain } = pushed();
    commit('.skulkr/scour/rulings.jsonl', '{}\n');
    commit('.skulkr/defects/a.json', '{}\n');
    const before = git('rev-parse', 'main');
    const tip = commit('src/fix.ts');
    expect(foreignCommitsIn(root, cfg, before)).toEqual([]);
    expect(pushMain(root, cfg, before)).toBe('pushed to origin');
    expect(remoteMain()).toBe(tip);
  });

  it("counts no commit someone pushed since the last fetch as main's own", () => {
    const { root, git, commit, cfg } = pushed();
    const other = join(root, '..', 'other');
    gitIn(join(root, '..'))('clone', '-q', join(root, '..', 'origin.git'), other);
    const o = gitIn(other);
    o('config', 'user.email', 'x@example.invalid');
    o('config', 'user.name', 'x');
    writeFileSync(join(other, 'theirs.txt'), 'x');
    o('add', 'theirs.txt');
    o('commit', '-q', '-m', 'theirs');
    o('push', '-q', 'origin', 'main');
    git('pull', '-q', '--no-rebase', '--no-edit', join(root, '..', 'origin.git'), 'main');
    const before = git('rev-parse', 'main');
    commit('src/fix.ts');
    expect(foreignCommitsIn(root, cfg, before)).toEqual([]);
    expect(pushMain(root, cfg, before)).toBe('pushed to origin');
  });
});

describe('waitForMainCheckout', () => {
  it('says what it waits on once, and returns when the main checkout comes clean', async () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    git('checkout', '-q', 'main');
    writeFileSync(join(dir, 'main.txt'), 'edited');
    const said: string[] = [];
    setTimeout(() => git('checkout', '--', 'main.txt'), 30);
    await waitForMainCheckout(dir, 'main', { ms: 5000, pollMs: 5, say: (l: string) => said.push(l), tip: git('rev-parse', 'batch') });
    expect(said).toEqual(['land: waiting: the main checkout has uncommitted changes']);
    expect(fastForwardMain(dir, git('rev-parse', 'batch'), 'main')).toMatch(/^main merged the batch/);
  });

  it('gives up after its time, leaving the fast-forward to say why', async () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    git('checkout', '-q', 'batch');
    await waitForMainCheckout(dir, 'main', { ms: 20, pollMs: 5, say: () => {} });
    expect(fastForwardMain(dir, git('rev-parse', 'HEAD'), 'main')).toBe('not fast-forwarded: the main checkout is not on main');
  });
});

describe('catchUpWithMain', () => {
  it('merges a moved main into the batch and answers the new tip', () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    const caught = catchUpWithMain(dir);
    expect(caught).toEqual({ moved: true, tip: git('rev-parse', 'HEAD') });
    expect(git('merge-base', '--is-ancestor', 'main', 'HEAD')).toBe('');
  });

  it('answers not moved when the batch already holds main', () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    catchUpWithMain(dir);
    const tip = git('rev-parse', 'HEAD');
    expect(catchUpWithMain(dir)).toEqual({ moved: false });
    expect(git('rev-parse', 'HEAD')).toBe(tip);
  });

  it('merges two rounds\' ledger rows at one spot by appending the batch\'s to main\'s', () => {
    const { dir, git } = repo('base.txt', 'base.txt');
    git('reset', '-q', '--hard', 'HEAD~1');
    const table = (rows: string[]) => ['# Ledger', '', '## Record', '', '| round |', '| --- |', ...rows, '', '## After', ''].join('\n');
    const put = (text: string) => {
      writeFileSync(join(dir, 'ledger.md'), text);
      git('add', 'ledger.md');
      git('commit', '-q', '-m', 'ledger');
    };
    git('checkout', '-q', 'main');
    git('reset', '-q', '--hard', 'HEAD~1');
    put(table(['| 50 |']));
    git('checkout', '-q', '-B', 'batch');
    put(table(['| 50 |', '| 53 |']));
    git('checkout', '-q', 'main');
    put(table(['| 50 |', '| 51 |']));
    git('checkout', '-q', 'batch');
    const caught = catchUpWithMain(dir, 'main', { path: 'ledger.md', section: 'Record' });
    expect(caught.moved).toBe(true);
    expect(readFileSync(join(dir, 'ledger.md'), 'utf8')).toBe(table(['| 50 |', '| 51 |', '| 53 |']));
    expect(git('status', '--porcelain')).toBe('');
  });

  it('answers a merge that fails without conflicting as failed, with git\'s message', () => {
    const { dir } = repo('main.txt', 'batch.txt');
    expect(catchUpWithMain(dir, 'nowhere')).toEqual({ moved: false, failed: expect.stringMatching(/nowhere/) });
  });

  it('answers a conflict and leaves the batch as it was', () => {
    const { dir, git } = repo('same.txt', 'same.txt');
    const tip = git('rev-parse', 'HEAD');
    expect(catchUpWithMain(dir)).toEqual({ moved: false, conflict: true });
    expect(git('rev-parse', 'HEAD')).toBe(tip);
    expect(git('status', '--porcelain')).toBe('');
  });
});

const area = (id: string) => ({
  id, files: [`src/${id}/a.ts`], a: 2, b: 1, m: 1, distinct: 2, chapman: 2, unfound: 0, read: { A: 1, B: 1 }, patches: 1, questions: 0,
  jobs: { weightedTokens: 1e6, costUsd: 1.5 }, fixCommits: [],
});

/** A repo on main with a branch per name, each adding a file of its own. */
const branched = (names: string[]) => {
  const { dir, git } = repo('main.txt', 'batch.txt');
  git('checkout', '-q', 'main');
  git('branch', '-q', '-D', 'batch');
  const frozen = git('rev-parse', 'HEAD');
  for (const name of names) {
    git('checkout', '-q', '-b', name, frozen);
    writeFileSync(join(dir, `${name}.txt`), name);
    git('add', '.');
    git('commit', '-q', '-m', name);
  }
  git('checkout', '-q', 'main');
  return { dir, git, frozen };
};

/** A git hook in `git`'s repo. */
const hookIn = (git: (...a: string[]) => string, name: string, body: string) => {
  const dir = join(git('rev-parse', '--path-format=absolute', '--git-common-dir'), 'hooks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
};

describe('makeBatch', () => {
  it('builds on main as it is now, leaving out only a branch that conflicts with it', () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    const frozen = git('rev-parse', 'HEAD~1');
    // Two area branches from the round's frozen commit: one touching a file main has since changed, one not.
    for (const [branch, file] of [['a-clean', 'clean.txt'], ['a-clash', 'main.txt']]) {
      git('checkout', '-q', '-b', branch, frozen);
      writeFileSync(join(dir, file), branch);
      git('add', file);
      git('commit', '-q', '-m', branch);
    }
    git('checkout', '-q', 'main');
    git('branch', '-q', '-D', 'batch');
    const made = makeBatch(resolveConfig({}), dir, { round: 9, date: '2026-11-20', commit: frozen, branches: ['a-clean', 'a-clash'] });
    expect(made.merged).toEqual(['a-clean']);
    expect(made.conflicted).toEqual([{ branch: 'a-clash', paths: ['main.txt'] }]);
    expect(made.failed).toEqual([]);
    expect(gitIn(made.tree)('merge-base', '--is-ancestor', 'main', 'HEAD')).toBe('');
    expect(gitIn(made.tree)('status', '--porcelain')).toBe('');
  });

  it('waits out another git\'s index lock and merges once it clears', () => {
    const { dir, git, frozen } = branched(['one', 'two']);
    // After the first merge, plant a lock in the batch worktree's git dir, as another git holding it would.
    hookIn(git, 'post-merge', '[ -e "$(git rev-parse --git-common-dir)/planted" ] && exit 0\ntouch "$(git rev-parse --git-common-dir)/planted" "$(git rev-parse --git-path index.lock)"');
    const waits: number[] = [];
    let tree = '';
    const wait = (ms: number) => {
      waits.push(ms);
      rmSync(gitIn(tree)('rev-parse', '--path-format=absolute', '--git-path', 'index.lock'));
    };
    const cfg = resolveConfig({});
    tree = join(dir, '.worktrees', cfg.names.batchTree('2026-11-20', 9));
    const made = makeBatch(cfg, dir, { round: 9, date: '2026-11-20', commit: frozen, branches: ['one', 'two'], retryMs: [5, 10], wait });
    expect(waits).toEqual([5]);
    expect(made.merged).toEqual(['one', 'two']);
    expect(made.conflicted).toEqual([]);
    expect(made.failed).toEqual([]);
  });

  it('gives up on a lock that never clears, as a failed merge naming it', () => {
    const { dir, git, frozen } = branched(['one']);
    const cfg = resolveConfig({});
    const tree = join(dir, '.worktrees', cfg.names.batchTree('2026-11-20', 9));
    const lock = () => gitIn(tree)('rev-parse', '--path-format=absolute', '--git-path', 'index.lock');
    hookIn(git, 'post-checkout', 'touch "$(git rev-parse --git-path index.lock)"');
    const waits: number[] = [];
    const made = makeBatch(cfg, dir, { round: 9, date: '2026-11-20', commit: frozen, branches: ['one'], retryMs: [1, 2], wait: (ms: number) => waits.push(ms) });
    expect(waits).toEqual([1, 2]);
    expect(made.merged).toEqual([]);
    expect(made.conflicted).toEqual([]);
    expect(made.failed).toHaveLength(1);
    expect(made.failed[0].error).toMatch(/index\.lock': File exists/);
    expect(existsSync(lock())).toBe(true);
  });

  it('records a merge that fails for another reason as failed with git\'s message, not a conflict', () => {
    const { dir, frozen } = branched(['one']);
    const made = makeBatch(resolveConfig({}), dir, { round: 9, date: '2026-11-20', commit: frozen, branches: ['one', 'gone'], wait: () => { throw new Error('no wait for a non-lock failure'); } });
    expect(made.merged).toEqual(['one']);
    expect(made.conflicted).toEqual([]);
    expect(made.failed).toEqual([{ branch: 'gone', error: expect.stringMatching(/gone/) }]);
    expect(leftOutWhy(made.failed[0])).toMatch(/^merge failed: .*gone/);
  });
});

describe('leftOut', () => {
  it('phrases each kind for the README, escaping pipes and shortening long path lists', () => {
    expect(leftOutWhy({ paths: ['a.ts', 'b.ts'] })).toBe('merge conflict in a.ts, b.ts');
    expect(leftOutWhy({ paths: ['1', '2', '3', '4', '5', '6', '7'] })).toBe('merge conflict in 1, 2, 3, 4, 5, and 2 more');
    expect(leftOutWhy({ error: 'fatal: x | y' })).toBe('merge failed: fatal: x \\| y');
  });

  it('keeps a left-out branch until main holds it or it is deleted', () => {
    const { git } = branched(['audit3-a', 'audit3-b', 'audit4-c']);
    const state = mkdtempSync(join(tmpdir(), 'skulkr-state-'));
    dirs.push(state);
    expect(leftOutIn(state)).toEqual([]);
    const entry = (branch: string, round: number) => ({ branch, round, why: 'merge conflict in x' });
    recordLeftOut(state, git, 'main', [entry('audit3-a', 3), entry('audit3-b', 3)]);
    expect(leftOutIn(state).map((e: { branch: string }) => e.branch)).toEqual(['audit3-a', 'audit3-b']);

    git('merge', '-q', '--no-edit', 'audit3-a');
    git('branch', '-q', '-D', 'audit3-b');
    const kept = recordLeftOut(state, git, 'main', [entry('audit4-c', 4)]);
    expect(kept).toEqual([entry('audit4-c', 4)]);
    expect(leftOutIn(state)).toEqual([entry('audit4-c', 4)]);
  });
});

describe('commitRecord', () => {
  it('writes the round under the config\'s record dir and appends to its ledger only when it names one', () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    mkdirSync(join(dir, 'src/x'), { recursive: true });
    writeFileSync(join(dir, 'src/x/a.ts'), 'x');
    git('add', '.');
    git('commit', '-q', '-m', 'src');
    const head = git('rev-parse', 'HEAD');
    const night = mkdtempSync(join(tmpdir(), 'skulkr-night-'));
    dirs.push(night);
    const plain = resolveConfig({ record: { dir: 'audit-log' } });
    commitRecord(plain, dir, { round: 3, commit: head, date: '2026-11-20', nightDir: night, areas: [area('x')], outcomes: {}, sweep: undefined });
    expect(readFileSync(join(dir, 'audit-log/round-3/README.md'), 'utf8')).toContain(`Blind pairs at \`${head}\` (2026-11-20)`);
    expect(existsSync(join(dir, 'audit-log/partition.json'))).toBe(true);
    expect(git('log', '-1', '--format=%B')).toBe("record audit round 3: 1 areas' raw findings, estimates and fixes");

    writeFileSync(join(dir, 'LEDGER.md'), '# L\n\n## Rounds\n\n| r |\n|---|\n');
    git('add', '.');
    git('commit', '-q', '-m', 'ledger');
    const ledgered = resolveConfig({ record: { ledger: { path: 'LEDGER.md', section: 'Rounds', row: ({ round }: { round: number }) => `| ${round} |` }, trailer: 'T: x' } });
    commitRecord(ledgered, dir, { round: 4, commit: head, date: '2026-11-20', nightDir: night, areas: [area('x')], outcomes: {}, sweep: undefined });
    expect(readFileSync(join(dir, 'LEDGER.md'), 'utf8')).toContain('|---|\n| 4 |');
    expect(git('log', '-1', '--format=%B')).toMatch(/\n\nT: x$/);
  });

  it("partitions the batch's tree as it lands, with what main gained after the round's commit", () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    mkdirSync(join(dir, 'src/x'), { recursive: true });
    writeFileSync(join(dir, 'src/x/a.ts'), 'x');
    git('add', '.');
    git('commit', '-q', '-m', 'src');
    const frozen = git('rev-parse', 'HEAD');
    mkdirSync(join(dir, 'src/y'), { recursive: true });
    writeFileSync(join(dir, 'src/y/b.ts'), 'y');
    git('add', '.');
    git('commit', '-q', '-m', 'landed meanwhile');
    const night = mkdtempSync(join(tmpdir(), 'skulkr-night-'));
    dirs.push(night);
    commitRecord(resolveConfig({ record: { dir: 'audit-log' } }), dir, { round: 3, commit: frozen, date: '2026-11-20', nightDir: night, areas: [area('x')], outcomes: {}, sweep: undefined });
    const files = JSON.parse(readFileSync(join(dir, 'audit-log/partition.json'), 'utf8')).flatMap((a: { files: string[] }) => a.files);
    expect(files).toContain('src/y/b.ts');
    expect(git('show', '--name-only', '--format=', 'HEAD').split('\n')).toEqual(expect.arrayContaining(['audit-log/round-3/README.md', 'audit-log/partition.json']));
  });

  it('commits the round and the registry by name, never a job’s scratch beside them in the record directory', () => {
    const { dir, git } = repo('main.txt', 'batch.txt');
    mkdirSync(join(dir, '.skulkr/in/x'), { recursive: true });
    writeFileSync(join(dir, '.skulkr/in/x/prompt.md'), 'scratch');
    const night = mkdtempSync(join(tmpdir(), 'skulkr-night-'));
    dirs.push(night);
    mkdirSync(join(night, 'areas/x'), { recursive: true });
    writeFileSync(join(night, 'areas/x/A.md'), '## A leak\n- where: src/x.ts:1\n');
    writeFileSync(join(night, 'areas/x/match.json'), JSON.stringify({ pairs: [], a: ['A leak'], b: [] }));
    commitRecord(resolveConfig({}), dir, { round: 3, commit: git('rev-parse', 'HEAD'), date: '2026-11-20', nightDir: night, areas: [area('x')], outcomes: {}, sweep: undefined });
    const committed = git('show', '--name-only', '--format=', 'HEAD').split('\n');
    expect(committed).not.toContain('.skulkr/in/x/prompt.md');
    const registry = committed.filter((p: string) => p.startsWith('.skulkr/defects/'));
    expect(registry).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dir, registry[0]!), 'utf8'))).toMatchObject({ claim: 'A leak', status: 'open', first: { round: 3 } });
  });
});

describe('runGate', () => {
  it('runs the config\'s command with the batch branch for {ref}, in the batch\'s worktree or the main checkout', async () => {
    const { dir } = repo('main.txt', 'batch.txt');
    const log = join(dir, 'gate.log');
    const echo = (cwd: string) => resolveConfig({ gate: { command: ['sh', '-c', 'pwd; echo "$0"', '{ref}'], cwd } });
    expect(await runGate(echo('batch'), { root: '/', batch: { name: 'batch/x', tree: dir }, logPath: log })).toBe(0);
    expect(await runGate(resolveConfig({ gate: { command: ['false'] } }), { root: dir, batch: { name: 'b', tree: dir }, logPath: log })).toBe(1);
    expect(readFileSync(log, 'utf8')).toContain('batch/x');
  });
});

describe('gitIn', () => {
  it('runs a command again once another git lets go of the index lock', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-lock-'));
    try {
      const git = gitIn(dir);
      git('init', '-q', '-b', 'main');
      writeFileSync(join(dir, 'a'), 'a');
      const lock = join(dir, '.git', 'index.lock');
      writeFileSync(lock, '');
      spawn('sh', ['-c', `sleep 0.3; rm -f '${lock}'`], { detached: true, stdio: 'ignore' }).unref();
      git('add', 'a');
      expect(git('ls-files')).toBe('a');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
