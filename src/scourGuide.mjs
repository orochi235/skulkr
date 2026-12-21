/**
 * Guided fix runs, `skulkr scour drive <area>` (docs/scour.md "Guided fix runs"): a fix run whose fixer is the Claude
 * Code session running the command. Opening one claims a run and a branch as `scour fix` does and holds the area for
 * the session; the session commits on the branch's worktree, each commit's `Defect:` trailer naming what it fixed,
 * which is all the Scour page reads; `--land` records a verdict for each defect and lands the branch through the fix
 * landing, gate and all. No model job runs.
 */
import { jamLine, jamsIn } from './jams.mjs';
import { appendFileSync, existsSync, lstatSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn, removeWorktree } from './batch.mjs';
import { loggingSay } from './delveLive.mjs';
import { readJson, writeJson } from './json.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { freezeCommitOf, ledgerOf } from './ledger.mjs';
import { claimFixRunIn, fixBatchesFor, landFixRun } from './scourFix.mjs';
import { dropFromFixQueue } from './scourFixQueue.mjs';
import { stackBranchFor } from './scourFixBase.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { areaOf, areasOfRun, runNumbered } from './fixRun.mjs';
import { landed } from './scourCycles.mjs';
import { clearStaleLocks, guideListLines, guidedLandedOf, guidedListIn } from './scourGuideList.mjs';
import { PLANNED, advanceGuide, askLineFor, guidedVerdictsOf, leaseBatchesOf, recordGuideBatch, writeGuideBatch } from './scourGuideBatch.mjs';
import { GUIDED, guidedCommitsOf } from './scourGuideLog.mjs';
import { addGuideTree, guideLines, holdFor, jobDirOf, lockOf, requireSession } from './scourGuideRun.mjs';
import { dropGroup, landGroup, openGroup, takeUpGroup } from './scourGuideGroup.mjs';
import { drivePickIn } from './scourGuidePick.mjs';
import { aliasesFor, formerIdsIn } from './scourIds.mjs';
import { takeOverFixRun } from './scourTakeover.mjs';
import { filesOf } from './scourFixPlan.mjs';
import { requireAreaFilesAt } from './scourAreas.mjs';

export const GUIDE_USAGE = 'usage: skulkr scour drive ls [--json] | drive (the next from the fix queue) | drive <area> [--solo | --defects D1,… | --batch k,… | --take] | drive <area> <area>… (a group) | drive <area> say "…" | drive <area> ask <Dn> "…" | drive <area> --next | drive commit <area> --defects D1,… --message "…" <file>… | drive <area> --land [--agent <id>]; a fix run number <N> stands for its areas';

/** The guided run on `id` still open (unfinished, or finished without landing, and not dropped), with its batch's `GUIDED` record; null for none. */
export const openGuidedRunOf = (cfg, id) => {
  // A landing that did not land, red or not fast-forwarded, keeps it open, so the session can land again (Mike, 2026-12-02).
  // One that landed `main` but left its own branch out stays open too.
  const open = fixRunsIn(cfg).filter((r) => r.record?.guided && !r.record.dropped && areasOfRun(r).some((a) => a.area === id))
    .map((r) => ({ ...r, guide: readJson(join(jobDirOf(r, id, r.record.guide.n), GUIDED)) }))
    .filter((r) => !r.record.finished || !guidedLandedOf(r.record, r.guide)).at(-1);
  return open?.guide ? open : null;
};

/** Whether run `run` is a guided group's: one run over several areas, or an old group folded into one. */
export const isGroup = (run) => areasOfRun(run).length > 1;

/** The area ids `words` name: each as it is, but a number that is no ledger's id, which stands for the areas of the
 *  open fix run it numbers (`scour drive <N>`, `scour halt <N>`): one still running, or a guided one not yet landed. */
export const areaIdsFor = (cfg, words) => words.flatMap((w) => {
  if (!/^\d+$/.test(w) || ledgerOf(cfg, w)) return [w];
  const run = runNumbered(fixRunsIn(cfg), Number(w));
  const r = run?.record;
  if (!run || r?.dropped || (r?.finished && !(r.guided && !landed(r.landing)))) throw new Error(`no fix run ${w} is open`);
  return areasOfRun(run).map((a) => a.area);
});

/** The batches after open run `open`'s current one, `{ n, ids }` each. */
const laterOf = (open) => {
  const all = leaseBatchesOf(open, open.guide);
  return all.slice(all.findIndex((b) => b.n === open.guide.n) + 1);
};

/** Opens a guided run on `id` over the batches `args` picks (`--defects`, `--batch`, else every batch the plan makes),
 *  at the first of them, or takes back the open one, from a live session too with `--take`; answers it. */
const openGuide = (cfg, root, id, args, say, env) => {
  const session = requireSession(env);
  const open = openGuidedRunOf(cfg, id);
  if (open) {
    if (args.defects !== undefined || args.batch !== undefined) throw new Error(`${id} has guided fix ${open.n} open; land it or \`skulkr scour halt ${id}\` first`);
    if (isGroup(open)) return takeUpGroup(cfg, root, open, say, env);
    holdFor(cfg, id, session, open.n, leaseBatchesOf(open, open.guide), { force: Boolean(args.take) });
    if (!existsSync(open.guide.tree)) addGuideTree(cfg, root, open.n, open.guide.branch, open.guide.branch);
    loggingSay(cfg, id, say, { keep: true })(`guided fix ${open.n}: taken up by ${session.label}`);
    for (const line of guideLines(open, open.guide, laterOf(open))) say(line);
    return open;
  }
  const ledger = ledgerOf(cfg, id);
  if (!ledger) throw new Error(`${id} has no scour ledger`);
  requireAreaFilesAt(cfg, root, id);
  const { plan, batches } = fixBatchesFor(cfg, root, id, ledger, args);
  if (batches.length === 0) throw new Error(`${id}: nothing to fix${plan.ask.length ? `; ${plan.ask.map((d) => d.id).join(', ')} to ask` : ''}`);
  const planned = batches.map((b) => ({ n: b.n, ids: b.defects.map((d) => d.id), defects: b.defects.map((d) => ({ ...d, files: filesOf(d, ledger.files) })) }));
  const [b] = planned;
  const { n, runDir } = claimFixRunIn(cfg);
  const run = { n, dir: runDir };
  writeJson(join(runDir, PLANNED), planned, 1);
  holdFor(cfg, id, session, n, leaseBatchesOf(run, null));
  // The run takes the area's open defects, as `scour fix` does, so its queued place is spent.
  dropFromFixQueue(cfg, [id]);
  // Stacked as `scour fix` stacks, so landing this run carries the area's earlier unlanded fixes.
  const on = stackBranchFor(cfg, root, id) ?? cfg.git.main;
  const base = freezeCommitOf(cfg, root, on);
  const branch = `scour${n}-${id}-b${b.n}`;
  const tree = addGuideTree(cfg, root, n, base, branch);
  const guide = writeGuideBatch(cfg, run, id, b, { aliases: aliasesFor(formerIdsIn(cfg, root), id), branch, base, tree, root, first: `skulkr: guided by ${session.label}` });
  const record = { run: n, areas: [{ area: id, ledgerCommit: ledger.commit, size: planned.reduce((k, p) => k + p.ids.length, 0), batches: [] }], commit: base, on, guided: true, guide: { n: b.n }, started: new Date().toISOString() };
  writeJson(join(runDir, 'record.json'), record, 1);
  const more = planned.length > 1 ? `; ${planned.length} batches, ${planned.slice(1).map((p) => p.ids.join(' ')).join(' | ')} after it` : '';
  loggingSay(cfg, id, say)(`guided fix ${n} on ${id} at ${base.slice(0, 10)}${on === cfg.git.main ? '' : ` (on ${on})`}: batch ${b.n}, ${b.ids.join(' ')}${more}`);
  for (const line of guideLines(run, guide, planned.slice(1))) say(line);
  return { ...run, record, guide };
};

/** The open guided run on `id`, held by this session (taken back when its holder died); throws when there is none. */
const requireOwnGuide = (cfg, id, env) => {
  const session = requireSession(env);
  const open = openGuidedRunOf(cfg, id);
  if (!open) throw new Error(`${id} has no guided fix open; \`skulkr scour drive ${id}\` opens one`);
  const own = areasOfRun(open).find((a) => a.area === id);
  holdFor(cfg, id, session, own.run, leaseBatchesOf(own, open.guide));
  return { ...open, session };
};

/** Commit only the named paths on the current guided branch, recording this area's defect trailers. */
const commitGuide = (cfg, root, id, paths, args, say, env) => {
  const title = args.message?.trim();
  const defects = [...new Set((args.defects ?? '').split(',').map((defect) => defect.trim()))];
  if (!id || !title || /[\r\n]/.test(title) || !paths.length || defects.some((defect) => !/^D\d+$/.test(defect))) {
    throw new Error(GUIDE_USAGE);
  }
  if (args.land || args.next || args.take) throw new Error('drive commit only commits to the current guided branch');
  if (paths.some((path) => path.split('/').some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git'))) {
    throw new Error('drive commit wants individual file paths relative to the guided worktree');
  }

  const open = requireOwnGuide(cfg, id, env);
  const { guide } = open;
  const earlier = (areaOf(open.record, id)?.batches ?? [])
    .filter((batch) => batch.n !== guide.n)
    .flatMap((batch) => (batch.verdicts ?? []).filter((verdict) => verdict.verdict === 'fixed').map((verdict) => verdict.id));
  const outsideBatch = defects.find((defect) => !guide.ids.includes(defect) && !earlier.includes(defect));
  if (outsideBatch) throw new Error(`${outsideBatch} is not in ${id}'s batch (${guide.ids.join(' ')})`);
  if (!existsSync(guide.tree)) throw new Error(`${guide.tree} is missing; take up the drive again first`);

  const git = gitIn(guide.tree);
  const commonDir = (runGit) => realpathSync(runGit('rev-parse', '--path-format=absolute', '--git-common-dir'));
  if (realpathSync(git('rev-parse', '--show-toplevel')) !== realpathSync(guide.tree)
    || commonDir(git) !== commonDir(gitIn(root))
    || git('symbolic-ref', '--quiet', 'HEAD') !== `refs/heads/${guide.branch}`) {
    throw new Error(`${guide.tree} is no longer on the expected guided branch ${guide.branch}`);
  }

  const added = [];
  for (const path of paths) {
    const entry = lstatSync(join(guide.tree, path), { throwIfNoEntry: false });
    const tracked = git('--literal-pathspecs', 'ls-files', '-z', '--', path).split('\0');
    if (entry?.isDirectory() || (!entry && !tracked.includes(path))) throw new Error(`drive commit needs an individual file: ${path}`);
    if (!tracked.includes(path)) added.push(path);
  }

  if (added.length) git('--literal-pathspecs', 'add', '--intent-to-add', '--', ...added);
  const trailers = defects.map((defect) => `Defect: ${id} ${defect}`).join('\n');
  say(git('--literal-pathspecs', 'commit', '--only', '-m', title, '-m', trailers, '--', ...paths));
  return open;
};

/** `scour drive <area> --next`: records the batch the session finished and opens the next, stacked on its tip. */
const nextGuide = (cfg, root, id, say, env) => {
  const open = requireOwnGuide(cfg, id, env);
  const done = open.guide;
  const guide = advanceGuide(cfg, root, open, open.session);
  const run = { ...openGuidedRunOf(cfg, id), guide };
  const fixed = guidedVerdictsOf(done, guidedCommitsOf(done)).filter((v) => v.verdict === 'fixed').length;
  loggingSay(cfg, id, say, { keep: true })(`guided fix ${open.n}: batch ${done.n} done, ${fixed} of ${done.ids.length} fixed; batch ${guide.n}, ${guide.ids.join(' ')}`);
  for (const line of guideLines(run, guide, laterOf(run))) say(line);
  return run;
};

/** `scour drive <area> say "…"`: a line for the live row, as a fixer's `skulkr: says:`. */
const sayGuide = (cfg, id, text, say, env) => {
  if (!text) throw new Error(GUIDE_USAGE);
  const open = requireOwnGuide(cfg, id, env);
  appendFileSync(join(jobDirOf(open, id, open.guide.n), 'fix.log'), `skulkr: says: ${text.replace(/\s+/g, ' ')}\n`);
  loggingSay(cfg, id, () => {}, { keep: true })(`says: ${text}`);
  return open;
};

/** `scour drive <area> ask <Dn> "…"`: leaves defect `Dn` of the session's batch as a question, read as its verdict
 *  where no commit names it (`guidedVerdictsOf`). */
const askGuide = (cfg, id, [defect, ...text], env) => {
  const what = text.join(' ').trim();
  if (!/^D\d+$/.test(defect ?? '') || !what) throw new Error(GUIDE_USAGE);
  const open = requireOwnGuide(cfg, id, env);
  const dir = jobDirOf(open, id, open.guide.n);
  const ids = readJson(join(dir, GUIDED))?.ids ?? open.guide.ids;
  if (!ids.includes(defect)) throw new Error(`${defect} is not in ${id}'s batch (${ids.join(' ')})`);
  appendFileSync(join(dir, 'fix.log'), `${askLineFor(defect, what)}\n`);
  loggingSay(cfg, id, () => {}, { keep: true })(`asks: ${defect} ${what}`);
  return open;
};

/** `scour drive <area> --land`: records the batch from its branch and lands it as a fix run's landing (`landFixRun`),
 *  its branch holding every batch's fixes. Batches never opened stay open defects. */
const landGuide = async (cfg, runner, root, id, args, say, env) => {
  const open = requireOwnGuide(cfg, id, env);
  if (isGroup(open)) return landGroup(cfg, runner, root, open, args, say, env);
  const { guide } = open;
  const { record } = recordGuideBatch(open, { cfg, agent: args.agent, env });
  const own = areaOf(record, id).batches.filter((b) => b.guided);
  const commits = own.reduce((k, b) => k + b.commits, 0);
  if (commits === 0) throw new Error(`${guide.branch} has no commits; \`skulkr scour halt ${id}\` drops the run`);
  const verdicts = own.flatMap((b) => b.verdicts);
  const later = laterOf(open);
  const tell = loggingSay(cfg, id, say, { keep: true });
  tell(`guided fix ${open.n}: ${verdicts.filter((v) => v.verdict === 'fixed').length} of ${verdicts.length} fixed in ${commits} commits on ${guide.branch}${later.length ? `; batches ${later.map((b) => b.n).join(', ')} not started, their defects left open` : ''}; landing`);
  // The landing works in its own trees; the session's would hold the branch checked out.
  removeWorktree(root, guide.tree);
  rmSync(lockOf(cfg, id), { force: true });
  return landFixRun(cfg, runner, root, id, open, args, say, { again: Boolean(open.record.finished) });
};

/** `scour halt <area>` on a guided run: drops it, its branch kept and its defects open again. */
export const dropGuide = (cfg, root, id, say) => {
  const open = openGuidedRunOf(cfg, id);
  if (!open) throw new Error(`${id} has no guided fix open`);
  if (isGroup(open)) return dropGroup(cfg, root, open, say);
  const held = leaseAt(lockOf(cfg, id));
  if (held?.landing && heldAlive(held)) throw new Error(`${id}'s guided fix is landing; there is nothing left to drop`);
  if (existsSync(open.guide.tree)) removeWorktree(root, open.guide.tree);
  writeJson(join(open.dir, 'record.json'), { ...open.record, dropped: true, finished: new Date().toISOString() }, 1);
  if (held?.guided) rmSync(lockOf(cfg, id), { force: true });
  loggingSay(cfg, id, say, { keep: true })(`guided fix ${open.n}: dropped; ${open.guide.branch} kept`);
  return open;
};

/** `scour drive ls`: the open guided runs and stale locks (`scourGuideList.mjs`), as lines or, with `--json`, one object. */
const listGuides = (cfg, root, args, say) => {
  clearStaleLocks(cfg);
  const listed = guidedListIn(cfg, root);
  if (args.json) say(JSON.stringify(listed));
  else for (const line of [...guideListLines(listed), ...jamsIn(cfg).map(jamLine)]) say(line);
  return listed;
};

/** `skulkr scour drive …`, `env` being the one Claude Code gives the commands it runs. */
export const scourGuide = (cfg, runner, root, words, args, say, env = process.env) => {
  const [word, verb, ...text] = words;
  if (word === 'commit') return commitGuide(cfg, root, verb, text, args, say, env);
  if (word === 'ls' && verb === undefined) return listGuides(cfg, root, args, say);
  // A run number names the run by its first area: a group's --land, take-up and halt from any member are the run's.
  const id = word && (verb === undefined || verb === 'say' || verb === 'ask') ? areaIdsFor(cfg, [word])[0] : word;
  if (id && verb !== undefined && verb !== 'say' && verb !== 'ask') {
    if (args.land || args.next || args.take) throw new Error(`${GUIDE_USAGE}\n--land, --next and --take name one area; a group's --land names any of its areas`);
    return openGroup(cfg, root, words, args, say, env);
  }
  const fresh = args.defects === undefined && args.batch === undefined && !args.land && !args.next && !args.take;
  if (!id) {
    if (!fresh || args.solo) throw new Error(GUIDE_USAGE);
    return openPicked(cfg, root, null, args, say, env);
  }
  if (verb === 'say') return sayGuide(cfg, id, text.join(' '), say, env);
  if (verb === 'ask') return askGuide(cfg, id, text, env);
  if (args.land) return landGuide(cfg, runner, root, id, args, say, env);
  if (args.next) return nextGuide(cfg, root, id, say, env);
  if (args.take && !openGuidedRunOf(cfg, id)) return takeOverFixRun(cfg, root, id, say, env);
  // `--experiment` tags only the named area, so its drive stays that area's alone.
  if (fresh && !args.solo && args.experiment === undefined && !openGuidedRunOf(cfg, id)) return openPicked(cfg, root, id, args, say, env);
  return openGuide(cfg, root, id, args, say, env);
};

/** Opens the drive `drivePickIn` picks for `id` (null for the fix queue's next): a hybrid group, naming its areas and
 *  their open defects first, or the one area as `openGuide` does. */
const openPicked = (cfg, root, id, args, say, env) => {
  requireSession(env);
  const pick = drivePickIn(cfg, root, id);
  if (!pick) throw new Error('nothing to drive: no area on the fix queue has a batch to fix that no run holds');
  if (pick.pooled) say(`${pick.ids.length > 1 ? 'hybrid drive' : 'next drive'}: ${pick.ids.join(', ')} (${pick.open} open)`);
  return pick.ids.length > 1 ? openGroup(cfg, root, pick.ids, args, say, env) : openGuide(cfg, root, pick.ids[0], args, say, env);
};
