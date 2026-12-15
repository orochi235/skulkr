/**
 * A red capstone's one repair cycle: each failing file of the gate's log is laid at the area branches that changed it
 * or code it imports (`attribute.mjs`), else at the one branch that changed a path its failure's message names, each such branch gets a repair job given its failures, and the branches whose
 * repair passes its verify step are patched again for the batch to be rebuilt; the rest are left out of it.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { attribute, changedBy, namedOwner, reachOf, workspacesIn } from './attribute.mjs';
import { applyFix, gitIn } from './batch.mjs';
import { failedWhereIn, testsFailingIn } from './gate.mjs';
import { atLandingPriority, checkedIn, repairJob, summaryOf } from './repair.mjs';
import { isTestPath, verdictText } from './verify.mjs';
import { stripAnsi } from './ansi.mjs';
import { usd } from './usage.mjs';

/** How many lines of the log a failing file's excerpt keeps after each line naming it; a failed step, whose output
 *  is all there is to go on, keeps more. */
const AFTER = 25;
const STEP_AFTER = 150;

/** The gate log's lines about `files`, verbatim: each line naming one, and the lines after it up to the next. */
export const excerptFor = (text, files, after = files.some((f) => !isTestPath(f)) ? STEP_AFTER : AFTER) => {
  const lines = stripAnsi(text).split('\n');
  const keep = new Set();
  lines.forEach((line, i) => {
    if (!files.some((f) => line.includes(f))) return;
    for (let j = i; j < Math.min(lines.length, i + 1 + after); j++) {
      if (j > i && /\bFAIL\b|^fleet-fail:/.test(lines[j]) && !files.some((f) => lines[j].includes(f))) break;
      keep.add(j);
    }
  });
  return [...keep].sort((a, b) => a - b).map((i) => lines[i]).join('\n');
};

/** Where a vitest failure ends: its block's closing rule, the next failure, or a test file's result line. */
const BLOCK_END = /^\s*⎯|\bFAIL\b|^fleet-fail:|^onto: |^\s*[✓❯×↓]\s.*\(\d+ tests?\b/;
/** How many lines a failure's message is read for. */
const BLOCK_LINES = 200;

/**
 * What the gate log says of `file`'s failures, verbatim: the message on each `onto: fail` line naming it, and each
 * vitest `FAIL` block naming it, its assertion and stack, up to the block's end.
 */
export const failureTextFor = (text, file) => {
  const lines = stripAnsi(text).split('\n');
  const out = [];
  lines.forEach((line, i) => {
    if (line.startsWith('onto: fail ') && (line.includes(file) || line.includes(` > ${file.split('/').at(-1)} > `))) out.push(line.split('\t').slice(1).join('\t'));
    if (!/\bFAIL\b/.test(line) || !line.includes(file)) return;
    for (let j = i + 1; j < Math.min(lines.length, i + 1 + BLOCK_LINES) && !BLOCK_END.test(lines[j]); j++) out.push(lines[j]);
  });
  return out.join('\n');
};

/**
 * A repair of one area's branch for a red capstone, through `ctx`'s jobs: given the failing files and the log's
 * lines about them, it checks those files beside the area's own, and on a pass patches the branch again. `mboxOf`
 * answers the commits of a branch that is not an area's, the sweep's. Answers `{ ok, commits?, added?, verify }`, `added`
 * the commits the repair made.
 */
/** `laneOf(id)` gives a branch's own `round` and `commit` where they differ from the landing's: a train's rider, rebuilt
 *  under its own fix run's name and base. */
export const capstoneRepairer = (landing, { root, results, mboxOf = () => undefined, laneOf = (/** @type {string} */ _id) => /** @type {{ round?: number, commit?: string }} */ ({}) }) => async (id, files, log, attempt = 1, { onlyMain = /** @type {(() => Promise<boolean>) | undefined} */ (undefined) } = {}) => {
  const ctx = atLandingPriority(landing);
  // The first cycle's names are kept; a later cycle's job and verdict get their own.
  const label = attempt === 1 ? 'capstone' : `capstone-${attempt}`;
  const { cfg, nightDir, round, commit } = ctx;
  const own = join(nightDir, 'areas', id, 'fix.mbox');
  const mbox = existsSync(own) ? own : mboxOf(id);
  if (!mbox) return { ok: false };
  const area = { id };
  const run = await repairJob(ctx, area, { mbox, log, label, attempt: label, extra: files });
  const verdict = await checkedIn(ctx, area, run.to, run.mbox, `repair-${label}`, files);
  ctx.say(`repair ${id} ${label} on ${run.node}: ${run.added} commits, ${run.minutes.toFixed(1)} min; verify ${verdict.ok ? 'passed' : verdictText(verdict)}`);
  const verify = { ...summaryOf(verdict), capstone: true };
  const summary = results.find((r) => r.id === id);
  if (summary) summary.verify = { ...summary.verify, ...verify, repairs: (summary.verify?.repairs ?? 0) + 1 };
  // Started beside `main`'s check: a repair of failures `main` has too is no branch's to make, so it never applies,
  // and failing, leaves nothing out.
  if (await onlyMain?.()) {
    ctx.say(`patch ${id}: not applied; every failure laid at it fails on ${cfg.git.main}'s tip too`);
    return { ok: false, mainToo: true, verify };
  }
  if (!verdict.ok) return { ok: false, verify };
  mkdirSync(join(nightDir, 'areas', id), { recursive: true });
  if (run.mbox !== own) copyFileSync(run.mbox, own);
  const lane = laneOf(id);
  const applied = applyFix(cfg, root, { round: lane.round ?? round, area: id, commit: lane.commit ?? commit, mbox: own });
  if (applied.error) {
    ctx.say(`patch ${id}: the capstone repair did not apply: ${applied.error}`);
    return { ok: false, verify };
  }
  if (summary) Object.assign(summary, { fixCommits: applied.commits, patches: applied.commits.length });
  ctx.say(`patch ${id}: ${applied.commits.length} commits on ${applied.branch}`);
  return { ok: true, commits: applied.commits, added: run.added, verify };
};

/**
 * Why a capstone repair may not start, or '': a stop is requested, or the night's `used` dollars plus `fix`, the
 * fixer's ceiling, for it and each of the `started` repairs before it would pass `cap`.
 */
export const repairRefusal = ({ stopped, used, started, fix, cap }) => {
  if (stopped) return 'stop requested';
  if (used + (started + 1) * fix <= cap) return '';
  return `a repair at its ${usd(fix)} ceiling would cross the ${usd(cap)} cap (${usd(used)} used${started ? `, ${started} repairs started` : ''})`;
};

/**
 * One repair cycle for a red capstone whose log is at `logPath`, on the batch `batch` built from the frozen commit
 * `commit`. `repair(id, files, log)` repairs one of this round's area branches, each started only while
 * `mayRepair(started)` answers '' (else why not), `started` the repairs started before it. Answers what was tried:
 * `repaired` and `dropped` branches, `changed`, the repaired ones a repair committed to, `skipped`, those whose repair never started, `unrepairable`, earlier rounds'
 * branches failures were laid at, `byBranch`, the failing files laid at each, and `unattributed`, the failures no
 * branch reaches.
 */
export const repairCapstone = async ({ cfg, root, round, rounds = [round], commit, batch, logPath, repair, say, mayRepair = /** @type {(started: number) => string} */ (() => ''), attempt = 1, mainLater = /** @type {Promise<{ onMain: { where: string[] } | null }> | undefined} */ (undefined) }) => {
  const text = readFileSync(logPath, 'utf8');
  const where = failedWhereIn(text, cfg.gate);
  const failing = where.filter(isTestPath);
  const steps = where.filter((w) => !isTestPath(w));
  const changed = changedBy(gitIn(root), commit, batch.merged);
  const workspaces = workspacesIn(batch.tree, (dir) => {
    try {
      return readdirSync(join(batch.tree, dir));
    } catch {
      return [];
    }
  });
  const attributed = attribute(failing, changed, (file) => reachOf(batch.tree, file, workspaces));
  const { byBranch } = attributed;
  // A test scanning the whole repository reaches no branch's files by import, but its message names the file it flags.
  const unattributed = attributed.unattributed.filter((file) => {
    const owner = namedOwner(failureTextFor(text, file), changed);
    if (owner) byBranch.set(owner, [...(byBranch.get(owner) ?? []), file]);
    return !owner;
  });
  // A failed step names no file of its own; the config's `gate.blame` reads which paths its output points at.
  const ownersOf = (paths) => [...changed].filter(([, files]) => [...files].some((f) => paths.some((p) => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`)))).map(([b]) => b);
  const unblamed = [];
  for (const step of steps) {
    // A file that runs steps as tests (weasel's ci-checks runs CI's) names the step in each failing test's name.
    const names = [step, ...testsFailingIn(text, cfg.gate, step)];
    const blamed = [...new Set(names.flatMap((name) => ownersOf(cfg.gate.blame?.(text, name) ?? [])))];
    // Past what `gate.blame` knows, the one branch that changed a path the step's message names (a repository check's).
    const named = blamed.length ? null : namedOwner(failureTextFor(text, step), changed);
    const owners = named ? [named] : blamed;
    if (!owners.length) unblamed.push(step);
    for (const b of owners) byBranch.set(b, [...(byBranch.get(b) ?? []), step]);
  }
  const idOf = cfg.names.idOf;
  const laid = [...byBranch].map(([b, files]) => `${idOf(b)} ${files.length}`).join(', ');
  say(`capstone: ${where.length} failures; ${laid || 'none laid at a branch'}${unattributed.length + unblamed.length ? `; ${unattributed.length + unblamed.length} unattributed` : ''}`);
  // A branch an earlier round left out has its commits in that round's night, not this one's: none to repair here.
  // `rounds` are the batch's own: a landing train's riders, each its own fix run, are repaired too.
  const earlier = (branch) => !rounds.includes(cfg.names.branchOf(branch)?.round);
  let started = 0;
  const tried = await Promise.all([...byBranch].map(async ([branch, files]) => {
    if (earlier(branch)) {
      say(`repair ${branch} capstone: left out, not repairable this round`);
      return { branch, ok: false, earlier: true };
    }
    const why = mayRepair(started);
    if (why) {
      say(`repair ${idOf(branch)} capstone: not started, ${why}`);
      return { branch, ok: false, skipped: why };
    }
    started += 1;
    try {
      const onlyMain = mainLater && (async () => {
        const where = (await mainLater).onMain?.where ?? [];
        return files.every((f) => where.includes(f));
      });
      return { branch, ...(await repair(idOf(branch), files, excerptFor(text, files), attempt, { onlyMain })) };
    } catch (error) {
      say(`repair ${idOf(branch)} capstone failed: ${error.stack ?? error}`);
      return { branch, ok: false };
    }
  }));
  return {
    repaired: tried.filter((t) => t.ok).map((t) => t.branch),
    // A repair that passed without a commit leaves its branch as it was: testing the batch again would test the same tree.
    changed: tried.filter((t) => t.ok && (t.added ?? 1) > 0).map((t) => t.branch),
    dropped: tried.filter((t) => !t.ok && !t.earlier && !t.skipped && !t.mainToo).map((t) => t.branch),
    // Repaired beside `main`'s check, for failures `main` has too: left as they were, in the batch.
    mainToo: tried.filter((t) => t.mainToo).map((t) => t.branch),
    skipped: tried.filter((t) => t.skipped).map((t) => t.branch),
    unrepairable: tried.filter((t) => t.earlier).map((t) => t.branch),
    byBranch: Object.fromEntries([...byBranch].map(([b, files]) => [earlier(b) ? b : idOf(b), files])),
    unattributed: [...unattributed, ...unblamed],
  };
};

/** What a capstone repair cycle did, for the round's report. */
export const capstoneText = (cycle, idOf, again) => {
  const ids = (bs) => bs.map(idOf).join(', ');
  return [
    'capstone repair:',
    cycle.repaired.length ? ` repaired ${ids(cycle.repaired)};` : '',
    cycle.dropped.length ? ` left out ${ids(cycle.dropped)}, whose repair still failed;` : '',
    cycle.skipped?.length ? ` left out ${ids(cycle.skipped)}, whose repair the dollar cap or a stop request kept from starting;` : '',
    cycle.unrepairable?.length ? ` left out ${cycle.unrepairable.join(', ')}, not repairable this round;` : '',
    cycle.unattributed.length ? ` unattributed: ${cycle.unattributed.slice(0, 5).join(', ')}${cycle.unattributed.length > 5 ? ', …' : ''};` : '',
    cycle.cycles > 1 ? ` ${cycle.cycles} cycles;` : '',
    again === undefined ? ' nothing to retest' : ` the capstone ran again ${again ? 'green' : 'red'}`,
  ].join('');
};
