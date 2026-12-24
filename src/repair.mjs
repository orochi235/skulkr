/**
 * Verify and repair: after a fixer's job, skulkr reads the verdict of the verify step that job ran itself, and of its
 * GUI part where the changes need it (run in a job of its own where the fixer's job left none), and, while the verdict
 * is failing, hands the failing output
 * to a repair job on the same area's commits, up to {@link MAX_REPAIRS} times. Nothing here reads the fixer's report.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brief, fill, projectVars } from './brief.mjs';
import { JOB_IN } from './config.mjs';
import { settingOf } from './agent/stages.mjs';
import { dispatch } from './dispatch.mjs';
import { gitIn } from './batch.mjs';
import { AREA_MBOX, baselineShell, stageIn, jobDir, repairShell, stoppedBeforeModel, timeoutOf, verifyShell } from './jobs.mjs';
import { GUI_OUT, failedTestsIn, failureExcerpt, needsGui, verdictIn, verdictText, verifyOf } from './verify.mjs';
import { landingEnv } from './runner/index.mjs';

export const MAX_REPAIRS = 2;

/** How many commits the mbox at `mbox` holds: none when there is no mbox. */
export const patchesIn = (mbox) => (mbox && existsSync(mbox) ? (readFileSync(mbox, 'utf8').match(/^From [0-9a-f]{40} /gm) ?? []).length : 0);

/** Puts the area's commits so far where a node job applies them from: `.skulkr/in/<area>/area.mbox`. */
const stage = (ctx, id, mbox) => {
  const inDir = stageIn(ctx, { id });
  copyFileSync(mbox, join(inDir, AREA_MBOX));
  return inDir;
};

const nodeEnv = (ctx, extra = []) => ({ FROZEN_TREE: ctx.frozenTree, ...ctx.identity, ...ctx.jobEnv, ...(extra.length ? { VERIFY_EXTRA: extra.join(' ') } : {}) });

/** `ctx` for a landing's jobs, which go ahead of fixes' on the fleet; it shares `ctx`'s frozen-tree answers. */
export const atLandingPriority = (ctx) => {
  ctx.baseline ??= new Map();
  // A landing's verifies stay its own, ahead of fixes': none waits in the verify pool.
  return { ...ctx, jobEnv: landingEnv, verifyPool: undefined };
};

/** The verify step alone on `mbox`, its GUI part with `gui`, in a job of its own. Answers its verdict. */
export const soloVerify = async (ctx, area, mbox, { gui, label, extra, scope = null }) => {
  stage(ctx, area.id, mbox);
  const to = jobDir(ctx.nightDir, area.id, `verify-${label}${gui ? '-gui' : ''}`);
  await dispatch(ctx, area, 'verify', {
    kind: 'test', expect: 'none', gui, shell: verifyShell(ctx.cfg, area.id, { gui, scope }), to,
    env: { ...nodeEnv(ctx, extra), ...(scope?.tests && !gui ? { VERIFY_TESTS: scope.tests } : {}) },
    task: ctx.cfg.names.task(ctx.round, area.id, 'verify'), logPath: join(to, '..', `verify-${label}${gui ? '-gui' : ''}.log`),
    timeoutMin: timeoutOf(ctx.cfg, { model: false }),
    about: `Runs ${gui ? 'the browser part of ' : ''}the verify step on ${ctx.cfg.names.roundWords(ctx.round)}'s fixes to area ${area.id}.`,
  });
  return { ...verdictIn(to, ctx.cfg), dir: to, gui };
};

/** A short name for a frozen-tree check of `files` (in any order), `gui` or not. */
export const baselineKey = (files, gui) => createHash('sha256').update(`${gui ? 'gui' : 'plain'}\n${[...files].sort().join('\n')}`).digest('hex').slice(0, 10);

/**
 * Which of `verdict`'s failing files fail on the frozen tree without any area's commits, the same way: each test
 * `verdict.log` names failing in the file fails there too, so a file of checks is set aside only for the checks the
 * tree already fails. Each file is checked
 * once a round, in a job of `area`'s that runs the same part of the verify step, and the answer kept on `ctx` for
 * every area after it: a failure the tree already has is no area's to repair.
 */
export const baselineFailures = async (ctx, area, verdict) => {
  const files = verdict.failedFiles ?? [];
  if (!files.length) return [];
  const known = (ctx.baseline ??= new Map());
  const key = (file) => `${verdict.gui ? 'gui' : 'plain'}\n${file}`;
  const moved = movedOnMainIn(ctx, files.filter((file) => !known.has(key(file))), verdict.files ?? []);
  if (moved.length) ctx.say?.(`verify ${area.id}: ${moved.join(', ')} changed on ${ctx.cfg.git.main} since ${ctx.commit.slice(0, 10)} and not in its commits; set aside with no frozen-tree check`);
  // An empty set compares as a whole-file failure, so the file is set aside whatever tests fail in it.
  for (const file of moved) known.set(key(file), Promise.resolve(new Set()));
  // What an earlier check of this very tree answered (another batch, run or round on it), so none asks twice.
  const kept = keptBaselinesOf(ctx);
  for (const file of files) {
    if (known.has(key(file)) || !Object.hasOwn(kept, key(file))) continue;
    const tests = kept[key(file)];
    known.set(key(file), Promise.resolve(tests ? new Set(tests) : null));
  }
  const unknown = files.filter((file) => !known.has(key(file)));
  if (unknown.length) {
    // Named by what it checks, so a resume reuses only a run over the same files.
    const to = jobDir(ctx.nightDir, area.id, `verify-baseline-${baselineKey(unknown, verdict.gui)}${verdict.gui ? '-gui' : ''}`);
    const ran = dispatch(ctx, area, 'verify', {
      kind: 'test', expect: 'none', gui: Boolean(verdict.gui), shell: baselineShell(ctx.cfg, { gui: verdict.gui }), to,
      env: nodeEnv(ctx, unknown), task: ctx.cfg.names.task(ctx.round, area.id, 'verify'), logPath: `${to}.log`,
      timeoutMin: timeoutOf(ctx.cfg, { model: false }),
      about: `Checks whether the tests that failed on ${ctx.cfg.names.roundWords(ctx.round)}'s fixes to ${area.id} fail on the frozen tree without them.`,
    }).then(() => verdictIn(to, ctx.cfg), (error) => {
      ctx.say(`verify ${area.id}: the frozen-tree check failed (${error.message ?? error}); its files stay the area's`);
      return { unrun: true };
    });
    // A baseline run that gave no file-level answer, or none at all, clears nothing: those files stay the area's.
    // Otherwise each file it failed answers the tests failing in it there.
    const testsOf = (v, file) => (!v.unrun && v.counts !== undefined && v.failedFiles.includes(file) ? failedTestsIn(v.log).get(file) ?? new Set() : null);
    for (const file of unknown) known.set(key(file), ran.then((v) => testsOf(v, file)));
    // Kept only from a run that gave an answer: one that never ran may be asked again.
    ran.then((v) => {
      if (v.unrun || v.counts === undefined) return;
      keepBaselines(ctx, Object.fromEntries(unknown.map((file) => {
        const tests = testsOf(v, file);
        return [key(file), tests ? [...tests] : null];
      })));
    }, () => {});
  }
  const mine = failedTestsIn(verdict.log ?? '');
  const there = await Promise.all(files.map((file) => known.get(key(file))));
  // A file failing whole on either side names no test to compare, so it compares as a file.
  const same = (file, old) => {
    const now = mine.get(file);
    return old !== null && (!now?.size || !old.size || [...now].every((t) => old.has(t)));
  };
  return files.filter((file, i) => same(file, there[i]));
};

/** Where the frozen-tree answers for tree `ctx.frozenTree` are kept, across batches, runs and rounds; null without a
 *  state directory or tree. */
const keptBaselinesPath = (ctx) => (ctx.cfg?.state && ctx.frozenTree ? join(ctx.cfg.state, 'baselines', `${ctx.frozenTree}.json`) : null);

/** `{ "<plain|gui>\n<file>": [failing tests] | null }`, what checks of `ctx.frozenTree` answered: the tests of a file
 *  failing there, or null where it did not fail. */
const keptBaselinesOf = (ctx) => {
  const path = keptBaselinesPath(ctx);
  try { return path ? JSON.parse(readFileSync(path, 'utf8')) : {}; } catch { return {}; }
};

/** `answers` added to the kept answers for `ctx.frozenTree`. */
const keepBaselines = (ctx, answers) => {
  const path = keptBaselinesPath(ctx);
  if (!path) return;
  mkdirSync(join(ctx.cfg.state, 'baselines'), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ ...keptBaselinesOf(ctx), ...answers }, null, 1)}\n`);
  renameSync(tmp, path);
};

/**
 * Of failing `files`, those `main` changed since the tree the check ran on (`ctx.commit`, by a three-dot diff) that the
 * area's commits do not touch (`touched`, the files its verify was given): a failure there is `main`'s to answer, and
 * the landing's preflight tests the batch with `main` merged in, so no frozen-tree job asks about it. None where
 * `touched` is unknown. Weasel's fix 768 (2026-12-19) spent a fleet job rerunning a test `main` had fixed minutes
 * after the run's tree was cut.
 */
export const movedOnMainIn = (ctx, files, touched) => {
  if (!files.length || !touched.length || !ctx.frozen || !ctx.commit) return [];
  try {
    const changed = new Set(gitIn(ctx.frozen)('diff', '--name-only', `${ctx.commit}...${ctx.cfg.git.main}`, '--', ...files).split('\n').filter(Boolean));
    return files.filter((file) => changed.has(file) && !touched.includes(file));
  } catch { return []; }
};

/**
 * `verdict` with the failures the frozen tree already has set aside, naming them in `baseline`: passing only when
 * every failing file is one of them and the failing files account for the whole failure, so a non-zero exit from
 * an unhandled error or a command after the tests still fails.
 */
export const judged = async (ctx, area, verdict) => {
  if (verdict.ok || verdict.timedOut || verdict.unrun) return verdict;
  const baseline = await baselineFailures(ctx, area, verdict);
  if (!baseline.length) return verdict;
  const own = verdict.failedFiles.filter((file) => !baseline.includes(file));
  if (own.length) return { ...verdict, failedFiles: own, baseline };
  const accounted = verdict.counts?.failed === verdict.failedFiles.length && !verdict.unhandled;
  if (accounted) return { ...verdict, ok: true, failedFiles: [], baseline };
  return { ...verdict, failedFiles: [], baseline, why: verdict.unhandled ? 'unhandled errors or a failed step outside the test files' : `exited ${verdict.exit} beyond the failing test files` };
};

/**
 * The verdict on the commits a model job left in `dir` (its mbox `mbox`): the one that job ran, or one run now where
 * it left none, then the GUI part where the changes need it and the rest passed; `extra` are files checked beside
 * the changed ones. With `scope` ({@link repairScope}), a repair is checked on that alone, in jobs of its own.
 */
export const checkedIn = async (ctx, area, dir, mbox, label, extra = [], scope = null) => {
  if (scope) return checkedInScope(ctx, area, mbox, label, scope);
  const verify = verifyOf(ctx.cfg);
  // A scour fix run's verify waits in the verify pool (`scourVerifyPool.mjs`), which may run it with others'.
  const verifyJob = (opts) => (ctx.verifyPool ? ctx.verifyPool.verify(ctx, area, mbox, opts) : soloVerify(ctx, area, mbox, opts));
  let plain = { ...verdictIn(dir, ctx.cfg), dir };
  if (plain.unrun) plain = await verifyJob({ gui: false, label, extra });
  plain = await judged(ctx, area, plain);
  if (!plain.ok || !needsGui(verify, plain.dir)) return plain;
  // The model job may have run the GUI part beside its own (`verifyLines`' `alongside`); a job of its own otherwise.
  const beside = join(plain.dir, GUI_OUT);
  let ran = { ...verdictIn(beside, ctx.cfg), dir: beside, gui: true };
  if (ran.unrun) ran = await verifyJob({ gui: true, label, extra });
  if (!ran.files?.length) ran = { ...ran, files: plain.files };
  return withGui(plain, await judged(ctx, area, ran));
};

/** One verdict of a passing plain part's and the GUI part's. */
const withGui = (plain, gui) => {
  const sum = (k) => (plain.counts?.[k] ?? 0) + (gui.counts?.[k] ?? 0);
  const counts = plain.counts || gui.counts ? { failed: sum('failed'), passed: sum('passed'), total: sum('total') } : undefined;
  const baseline = [...(plain.baseline ?? []), ...(gui.baseline ?? [])];
  return { ...gui, ok: gui.ok, counts, failedFiles: gui.failedFiles, files: plain.files, guiRan: true, ...(baseline.length ? { baseline } : {}) };
};

/** Each patch's diff in the mbox at `path`, without the headers and trailer that change as it is applied again. */
const diffsIn = (path) => readFileSync(path, 'utf8').split(/^(?=From [0-9a-f]{40} )/m).filter((p) => p.startsWith('From ')).map((p) => {
  const end = p.lastIndexOf('\n-- \n');
  return p.slice(Math.max(0, p.search(/^diff --git /m)), end < 0 ? undefined : end).trim();
});

/** The tests `log` says failed in `files`, by their own names, as one pattern for a runner's test filter; '' for none. */
const testsPattern = (log, files) => {
  const failed = failedTestsIn(log ?? '');
  const names = files.flatMap((f) => [...(failed.get(f) ?? [])].map((t) => t.split(' > ').at(-1).trim()));
  return [...new Set(names)].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
};

/**
 * Whether a repair of `verdict` may be verified on its own changes (README "A repair's verify"): the config has a
 * `checks.verify.repair`, and the files that failed account for the whole failure. What else failed (an unhandled
 * error, a failed step) no list of files reruns, so the whole verify runs again.
 */
export const scopable = (cfg, verdict) => Boolean(verifyOf(cfg)?.repair?.command) && !verdict.ok && !verdict.timedOut && !verdict.unrun && !verdict.unhandled
  && verdict.failedFiles.length > 0 && verdict.counts?.failed === verdict.failedFiles.length + (verdict.baseline?.length ?? 0);

/**
 * What a repair's verify has left to check: `added`, the commits it put on those of the mbox `had`; `failed`, the
 * files that failed before it, and `tests`, their failing tests; the GUI part's own `guiAdded`, null where it has not
 * run on the area at all, and `guiFailed`; and `files`, all that earlier verdicts checked. `seen` is how many commits
 * the GUI part has run on and what failed there. Null where the repair changed a commit it was given, whose files its
 * own commits would not name.
 */
export const repairScope = ({ had, mbox, verdict, seen }) => {
  const before = diffsIn(had);
  const after = diffsIn(mbox);
  if (after.length < before.length || before.some((d, i) => d !== after[i])) return null;
  const failed = verdict.gui ? [] : verdict.failedFiles;
  return {
    added: after.length - before.length, guiAdded: seen.gui === null ? null : after.length - seen.gui,
    failed, tests: testsPattern(verdict.log, failed), guiFailed: seen.guiFailed, files: verdict.files ?? [],
  };
};

/** {@link checkedIn} over `scope`: the plain part, then, where its probe lists a test there or some of its own failed,
 *  the GUI part. */
const checkedInScope = async (ctx, area, mbox, label, scope) => {
  // A file `main` changed is set aside only where the area never touched it, so a verdict names all the area's files.
  const run = async (gui, extra) => {
    const v = await soloVerify(ctx, area, mbox, { gui, label, extra, scope });
    return judged(ctx, area, { ...v, files: [...new Set([...scope.files, ...(v.files ?? [])])] });
  };
  const plain = await run(false, scope.failed);
  if (!plain.ok || !(scope.guiFailed.length || needsGui(verifyOf(ctx.cfg), plain.dir))) return plain;
  return withGui(plain, await run(true, scope.guiFailed));
};

/**
 * The verdict of the files `verdict` failed, rerun alone on `area`'s commits `mbox` (README "A failure under load").
 * Passing, it names them `flaky`: the full run's load failed them, not the commits, so no repair is paid for and the
 * landing's gate runs them again. Null where the failure is not one such a rerun covers.
 */
const recheck = async (ctx, area, mbox, verdict, seen, attempt) => {
  if (!scopable(ctx.cfg, verdict)) return null;
  const files = verdict.failedFiles;
  const failed = verdict.gui ? [] : files;
  const guiAdded = seen.gui === null ? null : patchesIn(mbox) - seen.gui;
  const scope = { added: 0, guiAdded, failed, tests: testsPattern(verdict.log, failed), guiFailed: verdict.gui ? files : seen.guiFailed, files: verdict.files ?? [] };
  const again = await checkedInScope(ctx, area, mbox, `recheck-${attempt}`, scope);
  if (!again.ok) return again;
  ctx.say(`verify ${area.id}: ${files.join(', ')} passed rerun alone on its commits; failed under load, not repaired`);
  return { ...again, flaky: files };
};

/**
 * One repair job on `area`'s commits `mbox`, given `log`, the failing output, and asked to make it pass; `extra` are
 * files its verify step checks beside the ones the commits change. Answers the job's result, the mbox now holding
 * every commit of the area, how many commits the repair added, and the directory its verdict is in. `prompt` replaces
 * the repair brief, and `about` the job's description (a conflict repair's, `conflict.mjs`). `verify: false` leaves the
 * verify step out of the job, for one of its own.
 */
export const repairJob = async (ctx, area, { mbox, log, label, attempt, extra = [], baseline = [], prompt, about, role = 'repair', verify = true }) => {
  const inDir = stage(ctx, area.id, mbox);
  writeFileSync(join(inDir, 'verify.log'), log);
  const vars = {
    ...projectVars(ctx.cfg, 'repair'), round: ctx.round, area: area.id, attempt, command: verifyOf(ctx.cfg).command,
    failures: failureExcerpt(log), log: `${JOB_IN}/${area.id}/verify.log`,
    baseline: baseline.length
      ? `These failing files fail on the frozen tree without the area's commits too, so they are not yours to repair; leave them: ${baseline.map((f) => `\`${f}\``).join(', ')}.`
      : '',
  };
  writeFileSync(join(inDir, 'repair.md'), prompt ?? fill(brief(ctx.cfg, 'repair'), vars));
  const to = jobDir(ctx.nightDir, area.id, `repair-${label}`);
  const run = await dispatch(ctx, area, role, {
    kind: 'fix', expect: 'none', shell: (cfg) => repairShell(cfg, area.id, settingOf(ctx.budget, role), ctx.localFix, { verify: verify && !ctx.verifyPool, stage: role }), to, env: nodeEnv(ctx, extra),
    task: ctx.cfg.names.task(ctx.round, area.id, 'repair'), logPath: join(to, '..', `repair-${label}.log`), timeoutMin: timeoutOf(ctx.cfg, { stage: role }),
    about: about ?? `Repairs ${ctx.cfg.names.roundWords(ctx.round)}'s fixes to area ${area.id}, whose tests fail, without weakening the tests.`,
  });
  const stopped = stoppedBeforeModel(to);
  if (stopped) ctx.say(`repair ${area.id}: ${stopped}`);
  const next = join(to, 'fix.mbox');
  const total = patchesIn(next);
  const had = patchesIn(mbox);
  return { ...run, to, mbox: total >= had && total > 0 ? next : mbox, added: Math.max(0, total - had) };
};

/**
 * Checks what a fixer committed and repairs it until its verdict passes or {@link MAX_REPAIRS} repairs have run.
 * `fixed` is `fix`'s result and `dir` its job's directory. Answers `{ ok, mbox, verify, repairs, usage }`: `verify`
 * the last verdict's summary, `repairs` each repair's `{ node, added, minutes, ok }`, and `usage` their records.
 */
export const verifyAndRepair = async (ctx, area, fixed, dir) => {
  let mbox = fixed.mbox;
  let verdict = await checkedIn(ctx, area, dir, mbox, 'fix');
  ctx.say(`verify ${area.id}: ${verdictText(verdict)}`);
  const repairs = [];
  const usage = [];
  // How many commits the GUI part has run on, null for none, and the files that failed there.
  let seen = { gui: /** @type {number | null} */ (null), guiFailed: /** @type {string[]} */ ([]) };
  const note = () => { if (verdict.gui) seen = { gui: patchesIn(mbox), guiFailed: verdict.failedFiles }; };
  note();
  // A run that timed out says nothing a repair could act on; the area lands, and the capstone is its check. One that
  // never ran (a failed install, a tree mismatch) fails the same way for a repair job, so none is paid for.
  while (!verdict.ok && !verdict.timedOut && !verdict.unrun && repairs.length < MAX_REPAIRS) {
    const attempt = repairs.length + 1;
    // A scour fix says which of its defects the failure is laid at, for the Scour page; a round's passes no hook.
    try {
      ctx.layRepair?.({ jobsDir: join(ctx.nightDir, 'jobs', area.id), verdict, mbox, label: String(attempt) });
    } catch (error) {
      ctx.say(`repair ${area.id}: could not lay the failure at defects (${error.message ?? error})`);
    }
    // What the rerun found stands in for what the full run did: a failure it reproduced, or one its GUI part found.
    const again = await recheck(ctx, area, mbox, verdict, seen, attempt);
    if (again && !again.unrun && !again.timedOut) {
      verdict = again;
      note();
      if (verdict.ok) break;
    }
    const narrow = scopable(ctx.cfg, verdict);
    const run = await repairJob(ctx, area, { mbox, log: verdict.log, label: String(attempt), attempt, baseline: verdict.baseline, verify: !narrow });
    // Its run ended while its account was held: there is no repair to check.
    if (run.held) break;
    if (run.usage) usage.push(run.usage);
    const scope = narrow ? repairScope({ had: mbox, mbox: run.mbox, verdict, seen }) : null;
    mbox = run.mbox;
    verdict = await checkedIn(ctx, area, run.to, mbox, `repair-${attempt}`, [], scope);
    note();
    repairs.push({ node: run.node, added: run.added, minutes: Number(run.minutes.toFixed(1)), ok: verdict.ok });
    ctx.say(`repair ${area.id} ${attempt}/${MAX_REPAIRS} on ${run.node}: ${run.added} commits, ${run.minutes.toFixed(1)} min; verify ${verdict.ok ? 'passed' : verdictText(verdict)}`);
  }
  if (verdict.timedOut) ctx.say(`verify ${area.id}: timed out unverified; kept for the capstone to check`);
  else if (verdict.environmental) ctx.say(`verify ${area.id}: ${verdict.why}; left out of the batch, no repair tried`);
  else if (verdict.unrun) ctx.say(`verify ${area.id}: did not run (${verdict.why}); left out of the batch, no repair tried`);
  else if (!verdict.ok) ctx.say(`verify ${area.id}: still failing after ${repairs.length} repairs; left out of the batch`);
  return { ok: verdict.ok, mbox, verify: summaryOf(verdict), repairs, usage };
};

/** A verdict as the area's record keeps it. */
export const summaryOf = (v) => ({
  ok: v.ok, ...(v.ok ? {} : { why: v.why }), ...(v.timedOut ? { timedOut: true } : {}), ...(v.unrun ? { unrun: true } : {}), ...(v.environmental ? { environmental: true } : {}), files: v.files?.length ?? 0, ...(v.counts ? { testFiles: v.counts } : {}),
  ...(v.failedFiles?.length ? { failedFiles: v.failedFiles.slice(0, 20) } : {}), ...(v.guiRan ? { gui: true } : {}),
  ...(v.baseline?.length ? { baseline: v.baseline.slice(0, 20) } : {}), ...(v.flaky?.length ? { flaky: v.flaky.slice(0, 20) } : {}),
});

/**
 * Which of `files`, test files a red gate named, fail on the frozen tree too: the verify step's plain and GUI parts at
 * once, each in a job of the round's `gate` lane.
 */
export const gateBaseline = (landing) => async (files) => {
  const ctx = atLandingPriority(landing);
  const gate = { id: 'gate' };
  // A file runs in one part only, so the GUI part need not wait for the plain one's answer.
  const [plain, gui] = await Promise.all([
    baselineFailures(ctx, gate, { failedFiles: files, gui: false }),
    verifyOf(ctx.cfg)?.gui ? baselineFailures(ctx, gate, { failedFiles: files, gui: true }) : [],
  ]);
  return [...new Set([...plain, ...gui])];
};
