import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TIMED_OUT, affectedOf, failedFilesIn, failedTestsIn, failureExcerpt, fileCountsOf, gateVerdictOf, isTestPath, needsGui, testCountsOf, verdictIn, verdictOf, verdictText, verifyLine, verifyLines, verifyOf } from './verify.mjs';
import { DEFAULTS } from './config.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const jobOut = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-verify-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

// Round 57's `Bar` fixer read "Tests 1 passed" here and reported the file passing.
const TEARDOWN_THREW = [
  ' FAIL  |weasel-ui| packages/ui/src/components/Bar/Bar.test.tsx [ packages/ui/src/components/Bar/Bar.test.tsx ]',
  'Error: ResizeObserver loop completed with undelivered notifications.',
  '',
  ' Test Files  \x1b[31m1 failed\x1b[39m (1)',
  '      Tests  \x1b[32m1 passed\x1b[39m (1)',
].join('\n');

describe('verdictOf', () => {
  it('fails a file whose teardown threw, though every test in it passed', () => {
    const v = verdictOf('1\n', TEARDOWN_THREW);
    expect(v).toMatchObject({ ok: false, counts: { failed: 1, passed: 0, total: 1 }, why: '1 of 1 test files failed' });
    expect(v.failedFiles).toEqual(['packages/ui/src/components/Bar/Bar.test.tsx']);
  });

  it('fails on a failed file count even where the command exited 0', () => {
    expect(verdictOf('0', ' Test Files  1 failed | 2 passed (3)').ok).toBe(false);
  });

  it('reads a job the fleet would not take as one that never ran, not a failure', () => {
    const log = 'onto do: task name "x" is 70 characters; the limit is 64\nskulkr: the fleet did not take verify in 3 tries; not running it here';
    expect(verdictOf('75', log)).toMatchObject({ ok: false, unrun: true, why: 'task name "x" is 70 characters; the limit is 64' });
  });

  it('passes on exit 0 with no failed file, and with no tests related at all', () => {
    expect(verdictOf('0', ' Test Files  3 passed (3)\n      Tests  12 passed (12)')).toMatchObject({ ok: true, counts: { failed: 0, passed: 3, total: 3 } });
    expect(verdictOf('0', 'No affected test files found')).toMatchObject({ ok: true, counts: undefined });
  });

  it('reads a step the command says failed as a failure beyond the test files', () => {
    expect(verdictOf('1', 'skulkr: failed step: check:unnameable\n Test Files  3 passed (3)')).toMatchObject({ ok: false, unhandled: true });
  });

  it('marks a run its alarm stopped as timed out, and one that left no exit as unrun', () => {
    expect(verdictOf(String(TIMED_OUT), '')).toMatchObject({ ok: false, timedOut: true, why: 'timed out' });
    expect(verdictOf('', '')).toMatchObject({ ok: false, unrun: true });
  });
});

// Fix 1693's land verify (2026-12-24): alpo served blits, weasel and windease from the node's stale checkouts, and 28
// tests failed that the branch never touched.
const ALPO_LOG = [
  "alpo: @weasel-js/core wants @msb235/blits ^1.1.0, and the app has 3.1.0",
  "\x1b[2malpo: serving blits's source from ~/src/blits\x1b[22m",
  ' FAIL  core packages/core/src/core/scene/poseOverrides.test.ts > createPoseOverrides > read',
  ' Test Files  8 failed | 4983 passed (4991)',
  '      Tests  28 failed | 46895 passed | 2 skipped (46925)',
].join('\n');

describe('an environmental verify', () => {
  const cfg = { checks: DEFAULTS.checks };

  it("reads a failing run whose log matches checks.environmental as environmental, its failures not the branch's", () => {
    const v = verdictOf('1', ALPO_LOG, cfg);
    expect(v).toMatchObject({ ok: false, unrun: true, environmental: true, failedFiles: [], counts: undefined });
    expect(v.why).toBe("environmental (alpo: serving blits's source from ~/src/blits); 28 failing tests not laid at the branch");
    expect(verdictText(v)).toBe(`failed: ${v.why}`);
  });

  it('leaves a passing run, a timed-out one, and a config with no patterns as they were', () => {
    expect(verdictOf('0', ALPO_LOG.replace(/8 failed \| |28 failed \| /g, ''), cfg)).toMatchObject({ ok: true });
    expect(verdictOf(String(TIMED_OUT), ALPO_LOG, cfg)).toMatchObject({ timedOut: true });
    expect(verdictOf('1', ALPO_LOG, { checks: { environmental: [] } })).toMatchObject({ ok: false, failedFiles: ['packages/core/src/core/scene/poseOverrides.test.ts'] });
    expect(verdictOf('1', ALPO_LOG).environmental).toBeUndefined();
  });

  it("takes a project's own patterns, as sources or RegExps, and verdictIn reads them from the config", () => {
    const own = { checks: { environmental: [/^node: stale checkout/] } };
    expect(verdictOf('1', 'x\nnode: stale checkout of y\n Test Files  1 failed (1)', own)).toMatchObject({ environmental: true, why: 'environmental (node: stale checkout of y); 1 failing test file not laid at the branch' });
    const dir = jobOut({ 'verify.log': ALPO_LOG, 'verify.exit': '1\n', 'verify.files': 'a.ts' });
    expect(verdictIn(dir, cfg)).toMatchObject({ environmental: true, files: ['a.ts'] });
    expect(verdictIn(dir).environmental).toBeUndefined();
  });
});

describe("verify's env", () => {
  it('exports it before every command and the probe, and leaves a verify without one as it is', () => {
    const verify = { command: 'npx vitest related {files}; echo done', repair: { command: 'r' }, baseline: { command: 'b' }, gui: { command: 'g', probe: 'npx vitest list' }, timeoutMin: 9 };
    const v = verifyOf({ checks: { verify: { ...verify, env: { CI: '1', NOTE: "it's" } } } });
    const pre = "export CI='1'; export NOTE='it'\\''s'; ";
    expect(v).toMatchObject({ command: `${pre}${verify.command}`, repair: { command: `${pre}r` }, baseline: { command: `${pre}b` }, gui: { command: `${pre}g`, probe: `${pre}npx vitest list` }, timeoutMin: 9 });
    expect(verifyOf({ checks: { verify } })).toBe(verify);
    expect(() => verifyOf({ checks: { verify: { ...verify, env: { 'A B': '1' } } } })).toThrow(/no variable name/);
  });

  it('is set for the command bash runs', () => {
    const out = execFileSync('bash', ['-c', verifyOf({ checks: { verify: { command: 'true && echo "$CI"', env: { CI: '1' } } } }).command], { encoding: 'utf8' });
    expect(out.trim()).toBe('1');
  });
});

describe('fileCountsOf, failedFilesIn and failedTestsIn', () => {
  it("sum every vitest run's summary, and name each failing file once", () => {
    const log = ' Test Files  1 failed (1)\n FAIL  a/x.test.ts > one\n FAIL  a/x.test.ts > two\n FAIL  b/y.pbt.test.ts > p\n Test Files  2 failed | 5 passed (7)';
    expect(fileCountsOf(log)).toEqual({ failed: 3, passed: 5, total: 8 });
    expect(failedFilesIn(log)).toEqual(['a/x.test.ts', 'b/y.pbt.test.ts']);
  });

  it('read a file of checks by its path after FAIL, with the checks failing in it', () => {
    const log = [
      ' FAIL  gate  scripts/ci-checks.gate.ts > the checks ci.yml runs as steps > npm run lint -w @weasel-js/labkit',
      ' FAIL  core  a/x.test.ts [ a/x.test.ts ]',
      'pass 3/30 npm run typecheck',
      'FAIL 4/30 npm run check:token-reads (2.0 s)',
    ].join('\n');
    const got = failedTestsIn(log);
    expect([...got.keys()]).toEqual(['scripts/ci-checks.gate.ts', 'a/x.test.ts']);
    expect([...got.get('scripts/ci-checks.gate.ts')!]).toEqual(['the checks ci.yml runs as steps > npm run lint -w @weasel-js/labkit']);
    expect(got.get('a/x.test.ts')!.size).toBe(0);
  });
});

describe('test counts', () => {
  const LOG = [
    ' Test Files  1 failed | 2911 passed (2912)',
    '   Affected  2912 of 5601 test files (related to 13 files)',
    '      Tests  1 failed | 24141 passed | 3 skipped (24145)',
    ' FAIL  ui  a/x.test.tsx > one',
    ' Test Files  1 passed (1)',
    '      Tests  34 passed (34)',
  ].join('\n');

  it('sum test-level counts over every run, and read what --changed took as affected', () => {
    expect(testCountsOf(LOG)).toEqual({ failed: 1, passed: 24175, total: 24179 });
    expect(affectedOf(LOG)).toEqual({ files: 2912, of: 5601 });
    expect(testCountsOf(' Test Files  3 passed (3)')).toBeUndefined();
  });

  it('say how many tests ran, and how many failed, in the verdict line', () => {
    expect(verdictText(verdictOf('1', LOG))).toBe('failed: 1 of 24179 tests failed, in 1 of 2913 test files (a/x.test.tsx)');
    expect(verdictText(verdictOf('0', LOG.replace(/1 failed \| /g, '')))).toBe('passed (24179 tests in 2913 test files, 2912 of 5601 affected)');
    expect(verdictText(verdictOf('0', ' Test Files  3 passed (3)'))).toBe('passed (3 test files)');
  });
});

describe('isTestPath', () => {
  it('tells a test file the runner names from a step or another file, by the pattern failing lines are read with', () => {
    for (const path of ['src/a.test.ts', 'packages/ui/src/Bar.browser.test.tsx', '@scope/x.spec.mjs']) {
      expect(isTestPath(path)).toBe(true);
      expect(failedFilesIn(` FAIL  ${path} > works`)).toEqual([path]);
    }
    for (const step of ['npm run check:x', 'src/a.ts', 'src/a.test.ts.snap', 'run src/a.test.ts']) expect(isTestPath(step)).toBe(false);
  });
});

describe('needsGui', () => {
  const verify = { command: 'run {files}', gui: { probe: 'list {related}', command: 'run-gui {files}' } };

  it('dispatches the GUI part when the probe lists a test file or fails, and not when it lists none', () => {
    expect(needsGui(verify, jobOut({ 'verify.files': 'a.ts', 'gui.exit': '0', 'gui.txt': '[browser] a/b.browser.test.tsx\n' }))).toBe(true);
    expect(needsGui(verify, jobOut({ 'verify.files': 'a.ts', 'gui.exit': '1', 'gui.txt': '' }))).toBe(true);
    expect(needsGui(verify, jobOut({ 'verify.files': 'a.ts', 'gui.exit': '0', 'gui.txt': '\n' }))).toBe(false);
  });

  it('counts a story file a stories project lists as a GUI test', () => {
    expect(needsGui(verify, jobOut({ 'verify.files': 'a.ts', 'gui.exit': '0', 'gui.txt': '[forge-stories (chromium)] packages/ui/src/c.stories.tsx\n' }))).toBe(true);
  });

  it('without a probe, dispatches it for any changed file; without a GUI command, never', () => {
    expect(needsGui({ ...verify, gui: { command: 'run-gui' } }, jobOut({ 'verify.files': 'a.ts' }))).toBe(true);
    expect(needsGui({ command: 'run' }, jobOut({ 'verify.files': 'a.ts', 'gui.exit': '1' }))).toBe(false);
  });
});

describe('gateVerdictOf', () => {
  const gate = { failPrefix: 'onto: fail ' };

  it('fails a run that exits 0 with a failed test file, as a verify does', () => {
    expect(gateVerdictOf('0', ' Test Files  1 failed | 2 passed (3)\nonto: fail a.test.ts :: it breaks', gate))
      .toMatchObject({ ok: false, failedWhere: ['a.test.ts'], crashed: false });
  });

  it('reads a failure naming no failure line as crashed, and cannot tell without a prefix', () => {
    expect(gateVerdictOf('1', 'Segmentation fault', gate).crashed).toBe(true);
    expect(gateVerdictOf('1', 'Segmentation fault', {}).crashed).toBeNull();
    expect(gateVerdictOf('0', ' Test Files  3 passed (3)', gate)).toMatchObject({ ok: true, crashed: false });
    expect(gateVerdictOf('', '', gate)).toMatchObject({ unrun: true, crashed: false });
  });
});

describe('verifyLines', () => {
  it('checks the committed tree over the changed files, the command and probe bounded by an alarm', () => {
    const lines = verifyLines({ command: 'npx vitest related --run {files}', gui: { probe: 'npx vitest list {related}', command: 'x' }, timeoutMin: 3 }).join('\n');
    expect(lines).toContain('git reset -q --hard HEAD && git clean -qfd -e .skulkr/');
    expect(lines).toContain('git diff --name-only --diff-filter=d "$BASE..HEAD"');
    expect(lines).toContain(`alarm shift; exec @ARGV' 180 bash -c 'npx vitest related --run $VERIFY_FILES'`);
    expect(lines).toContain(`bash -c 'npx vitest list $VERIFY_RELATED' > .skulkr/out/gui.txt`);
  });

  it('exports the base commit for a probe that takes `{base}`', () => {
    const lines = verifyLines({ command: 'x', gui: { probe: 'npx vitest list --changed {base}', command: 'y' }, timeoutMin: 3 }).join('\n');
    expect(lines).toContain('export VERIFY_FILES VERIFY_RELATED VERIFY_PROVEN VERIFY_BASE');
    expect(lines).toContain(`bash -c 'npx vitest list --changed $VERIFY_BASE' > .skulkr/out/gui.txt`);
  });

  it('runs the probe on the fleet where the verify runs there', () => {
    const lines = verifyLines({ command: 'x', gui: { probe: 'npx vitest list --changed {base}', command: 'y' }, timeoutMin: 3 }, { fleet: 'weasel' }).join('\n');
    expect(lines).toContain(`.skulkr/in/on-fleet test 10 gui-probe -- bash -c 'npx vitest list --changed $VERIFY_BASE' > .skulkr/out/gui.txt`);
    expect(lines.indexOf('SKULKR_ON_FLEET')).toBeLessThan(lines.indexOf('gui-probe'));
    expect(lines).toContain('--env VERIFY_BASE="$VERIFY_BASE"');
  });
});

describe('failureExcerpt', () => {
  it('starts at the first failure and cuts a long middle', () => {
    const log = ['setup', 'more setup', ' FAIL  a.test.ts', ...Array.from({ length: 400 }, (_, i) => `line ${i}`)].join('\n');
    const excerpt = failureExcerpt(log);
    expect(excerpt.startsWith(' FAIL  a.test.ts'.trim())).toBe(true);
    expect(excerpt).toContain('lines cut');
    expect(excerpt.endsWith('line 399')).toBe(true);
  });
});

describe('verifyLines in bash', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

  it('passes the commits\' changed files, existing extras, and their --related form, and drops uncommitted edits first', () => {
    const tree = jobOut({});
    git(tree, 'init', '-q', '-b', 'main');
    writeFileSync(join(tree, 'a.ts'), '1');
    writeFileSync(join(tree, 'gone.ts'), '1');
    git(tree, 'add', '-A');
    git(tree, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
    const base = git(tree, 'rev-parse', 'HEAD');
    writeFileSync(join(tree, 'a.ts'), '2');
    rmSync(join(tree, 'gone.ts'));
    git(tree, 'add', '-A');
    git(tree, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'fix');
    writeFileSync(join(tree, 'a.ts'), 'uncommitted');
    writeFileSync(join(tree, 'x.test.ts'), 'stray');
    git(tree, 'add', 'x.test.ts');
    const lines = verifyLines({ command: 'echo "files: {files}"; cat a.ts; echo; exit 3', gui: { probe: 'echo {related}', command: 'x' } });
    const script = ['mkdir -p .skulkr/out', 'set +e', ...lines].join('\n');
    execFileSync('bash', ['-c', script], { cwd: tree, env: { ...process.env, BASE: base, VERIFY_EXTRA: 'a.ts missing.test.ts' } });
    const out = (f: string) => readFileSync(join(tree, '.skulkr/out', f), 'utf8').trim();
    expect(out('verify.exit')).toBe('3');
    expect(out('verify.log')).toBe('files: a.ts\n2');
    expect(out('gui.txt')).toBe('--related=a.ts');
    expect(existsSync(join(tree, 'x.test.ts'))).toBe(false);
  });

  it("says the fixer's final check is proven only where it passed at HEAD with nothing left uncommitted", () => {
    const tree = jobOut({});
    git(tree, 'init', '-q', '-b', 'main');
    writeFileSync(join(tree, 'a.ts'), '1');
    git(tree, 'add', '-A');
    git(tree, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
    const base = git(tree, 'rev-parse', 'HEAD');
    writeFileSync(join(tree, 'a.ts'), '2');
    git(tree, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'fix');
    const head = git(tree, 'rev-parse', 'HEAD');
    const proven = (proof: string | null, uncommitted = '') => {
      rmSync(join(tree, '.skulkr/out'), { recursive: true, force: true });
      mkdirSync(join(tree, '.skulkr/out'), { recursive: true });
      if (proof !== null) writeFileSync(join(tree, '.skulkr/out/checks.passed'), `${proof}\n`);
      writeFileSync(join(tree, '.skulkr/out/uncommitted.txt'), uncommitted);
      const script = ['set +e', ...verifyLines({ command: 'echo "proven=$VERIFY_PROVEN"' })].join('\n');
      execFileSync('bash', ['-c', script], { cwd: tree, env: { ...process.env, BASE: base } });
      return readFileSync(join(tree, '.skulkr/out/verify.log'), 'utf8').trim();
    };
    expect(proven(head)).toBe('proven=1');
    expect(proven(base)).toBe('proven=');
    expect(proven(null)).toBe('proven=');
    expect(proven(head, ' M a.ts\n')).toBe('proven=');
  });
});

describe('verifyLines on the fleet', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

  /** A local runner's tree: a clone of a project whose own origin is a URL, with one commit since BASE. */
  const tree = () => {
    const project = jobOut({});
    git(project, 'init', '-q', '-b', 'main');
    git(project, 'remote', 'add', 'origin', 'git@example.com:me/project.git');
    writeFileSync(join(project, 'a.ts'), '1');
    git(project, 'add', '-A');
    git(project, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-fleet-tree-'));
    dirs.push(dir);
    execFileSync('git', ['clone', '-q', '--shared', project, dir]);
    const base = git(dir, 'rev-parse', 'HEAD');
    writeFileSync(join(dir, 'a.ts'), '2');
    git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'fix');
    return { dir, base };
  };
  /** Runs the lines with `onto` as `script` (none when null) and answers verify.exit, verify.log and what onto got. */
  const run = (script: string | null, env: Record<string, string> = {}) => {
    const { dir, base } = tree();
    const bin = mkdtempSync(join(tmpdir(), 'skulkr-fake-onto-'));
    dirs.push(bin);
    if (script !== null) writeFileSync(join(bin, 'onto'), `#!/bin/bash\necho "$@" > ${join(bin, 'args')}\n${script}\n`, { mode: 0o755 });
    const lines = verifyLines({ command: 'echo "ran here: {files}"; exit 4' }, { fleet: 'proj', probe: null });
    execFileSync('bash', ['-c', ['mkdir -p .skulkr/out', 'set +e', ...lines].join('\n')], { cwd: dir, env: { ...process.env, SKULKR_TASK: '', ...env, BASE: base, SKULKR_FLEET_RETRY_SECONDS: '0', PATH: `${bin}:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin` } });
    const out = (f: string) => readFileSync(join(dir, '.skulkr/out', f), 'utf8').trim();
    return { exit: out('verify.exit'), log: out('verify.log'), args: existsSync(join(bin, 'args')) ? readFileSync(join(bin, 'args'), 'utf8') : '', remote: git(dir, 'remote', 'get-url', 'fleet') };
  };

  it("sends the command to onto under the project's URL, and keeps the job's own exit", () => {
    const r = run('echo "onto do: job exited 3 on studio"; exit 3');
    expect(r.exit).toBe('3');
    expect(r.log).toBe('onto do: job exited 3 on studio');
    expect(r.args).toContain('--repo git@example.com:me/project.git');
    expect(r.args).toMatch(/--task proj-verify-[0-9a-f]{10} /);
    expect(r.args).toContain('--kind test');
    expect(r.args).toContain('--env VERIFY_FILES=a.ts');
    expect(r.remote).toBe('git@example.com:me/project.git');
  });

  it("names the fleet task after the local job running it, so the fleet's listing shows the round and area", () => {
    const r = run('exit 0', { SKULKR_TASK: 'proj-scour-fix-311-anim.offsets~b1-verify' });
    expect(r.args).toMatch(/--task proj-scour-fix-311-anim\.offsets-b1-verify-[0-9a-f]{10} /);
  });

  it("cuts a long job's name so the fleet task fits onto's 64 characters", () => {
    const r = run('exit 0', { SKULKR_TASK: 'weasel-scour-fix-312-geom.booleans.crossings~b1-verify' });
    const task = /--task (\S+)/.exec(r.args)?.[1] ?? '';
    expect(task.length).toBeLessThanOrEqual(64);
    expect(task).toMatch(/^weasel-scour-fix-312-geom\.booleans\.cross\S*-verify-[0-9a-f]{10}$/);
  });

  it('asks the fleet three times where onto fails before its job runs, then fails without running it here', () => {
    const r = run('echo "onto do: no node has room"; exit 1');
    expect(r.exit).toBe('75');
    expect(r.log.split('\n')).toEqual([
      'onto do: no node has room', 'skulkr: the fleet did not take verify (try 1 of 3); asking again',
      'onto do: no node has room', 'skulkr: the fleet did not take verify (try 2 of 3); asking again',
      'onto do: no node has room', 'skulkr: the fleet did not take verify in 3 tries; not running it here',
    ]);
  });
});

describe('verifyLines alongside', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

  /** A local runner's tree with one commit since BASE, its lines run with a fake onto; answers what each part wrote. */
  const run = (probeSays: string) => {
    const project = jobOut({});
    git(project, 'init', '-q', '-b', 'main');
    git(project, 'remote', 'add', 'origin', 'git@example.com:me/project.git');
    writeFileSync(join(project, 'a.ts'), '1');
    git(project, 'add', '-A');
    git(project, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-fleet-tree-'));
    dirs.push(dir);
    execFileSync('git', ['clone', '-q', '--shared', project, dir]);
    const base = git(dir, 'rev-parse', 'HEAD');
    writeFileSync(join(dir, 'a.ts'), '2');
    git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'fix');
    const bin = jobOut({});
    // Each part waits up to 2 s for the other to have started: run one after the other, the first times out.
    writeFileSync(join(bin, 'onto'), [
      '#!/bin/bash',
      'case "$*" in *gui-probe*) while [ "$1" != -- ]; do shift; done; shift; exec "$@" ;; esac',
      `m=${bin}; case "$*" in *--gui*) me=gui other=plain ;; *) me=plain other=gui ;; esac`,
      'touch "$m/$me"; for i in $(seq 20); do [ -e "$m/$other" ] && break; sleep 0.1; done',
      '[ -e "$m/$other" ] && echo "onto do: job exited 0 on n ($me beside $other)" || echo "onto do: job exited 0 on n ($me alone)"',
    ].join('\n'), { mode: 0o755 });
    const verify = { command: 'run {files}', gui: { probe: `echo '${probeSays}'`, command: 'run-gui {files}' } };
    const lines = verifyLines(verify, { fleet: 'proj', alongside: true });
    execFileSync('bash', ['-c', ['mkdir -p .skulkr/out', 'set +e', ...lines].join('\n')], { cwd: dir, env: { ...process.env, BASE: base, PATH: `${bin}:/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin` } });
    const out = (f: string) => (existsSync(join(dir, '.skulkr/out', f)) ? readFileSync(join(dir, '.skulkr/out', f), 'utf8').trim() : null);
    return { plain: out('verify.log'), gui: out('gui/verify.log'), guiExit: out('gui/verify.exit') };
  };

  it('runs the GUI part beside the plain one where the probe lists a browser test', () => {
    const r = run('[browser] a/Bar.browser.test.tsx');
    expect(r.plain).toBe('onto do: job exited 0 on n (plain beside gui)');
    expect(r.gui).toContain('onto do: job exited 0 on n (gui beside plain)');
    expect(r.guiExit).toBe('0');
  });

  it('runs no GUI part where the probe lists none', () => {
    const r = run('');
    expect(r.plain).toBe('onto do: job exited 0 on n (plain alone)');
    expect(r.gui).toBeNull();
  }, 10_000);
});

describe('verifyLine', () => {
  it('counts the areas that passed at once and names the rest by how they ended', () => {
    const areas = [
      { id: 'a', verify: { ok: true, repairs: 0 } }, { id: 'b', verify: { ok: true, repairs: 0 } }, { id: 'c', verify: { ok: true, repairs: 1 } },
      { id: 'd', verify: { ok: false, timedOut: true, repairs: 0 } }, { id: 'e', verify: { ok: false, repairs: 2 } }, { id: 'f' },
    ];
    expect(verifyLine(areas)).toBe('verify: 2 passed, 1 passed after repair (c), 1 timed out unverified (d), 1 left out failing (e)');
    expect(verifyLine([{ id: 'f' }])).toBe('');
  });
});
