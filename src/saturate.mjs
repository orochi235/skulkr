/**
 * `skulkr scour` (alias `sat`): repeated blind reviews of one area at one frozen commit, folded into a ledger of
 * distinct defects until capture–recapture says the area is saturated. README "Scour" is its documentation.
 *
 *   skulkr scour next <area> [--agent <id>] [--metered] [--release] [--max N] [--per-defect $] [--price-by defect|kloc] [--at <sha>]
 *   skulkr scour [delve] <area> [--fleet] [--account <dir>] [--metered] [--sources claude,codex] [--max N] [--per-defect $] [--price-by defect|kloc] [--usd $] [--at <sha>] [--fresh]
 *   skulkr scour run [areas…] [--fleet] [--account <dir>] [--metered] [--by finish|cheapest|spread] [--usd $] [--passes N] [--per-defect $] [--price-by defect|kloc] [--fresh]
 *   skulkr scour run --cut
 *   skulkr scour cut [areas…] [--clear]
 *   skulkr scour split [parents…] | split ls | split cut <parents…>|--clear | split --queue
 *   skulkr scour areas [areas…] [--at <sha>] [--json]
 *   skulkr scour fold <area>
 *   skulkr scour ingest <area> <report.md> --source <name> [--at <sha>]
 *   skulkr scour import <area> <dir> --at <sha> [--fresh]
 *   skulkr scour fix <area> [--dry] [--batch k,…] [--defects D1,…] [--on <ref>] [--ready] [--spot] | <area> --land | --queue [--lanes N] [--ready]
 *   skulkr scour guide <area> [--defects D1,… | --batch k] | <area> say "…" | <area> --land
 *   skulkr scour queue add|drop <area>… | run [areas…] [--lanes N] | ls
 *   skulkr scour bump <area>… [--fix] [--clear]
 *   skulkr scour lanes [--delves N] [--fix-runs N] [--delve-refill on|off] [--fix-refill on|off] [--json]
 *   skulkr scour land <area>… | --all
 *   skulkr scour ls [--json]
 *   skulkr scour report <area>
 *   skulkr scour rm <area>
 *   skulkr scour name [<area> <name> | <area> --clear | --file <path>]
 */
import { accountLabelFor, configDir } from './account.mjs';
import { unknownFlagError } from './cliFlags.mjs';
import { ejectedListedIn } from './scourEject.mjs';
import { bumpCommand } from './scourBumpCommand.mjs';
import { dropGuide, openGuidedRunOf, scourGuide } from './scourGuide.mjs';
import { flagDefects } from './scourFlags.mjs';
import { heldLinesOf, ruleDefects, rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { fixShelfOf } from './scourFixStatus.mjs';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import {
  freezeCommitOf, keepReview, ledgerDirOf, ledgerOf, removeLedger, requireSameCommit, reviewCommitOf, withLedgerHeld, writeLedger,
} from './ledger.mjs';
import { startScourLedger } from './scourSplit.mjs';
import { liveSplitDrainOf, scourSplitCommand, splitQueueIn } from './scourSplitQueue.mjs';
import { areaLinesAt, areaTargetsAt, scourAreasCommand, subareasAt } from './scourAreas.mjs';
import { loggingSay, withJobProgress } from './delveLive.mjs';
import { takeLease } from './lease.mjs';
import { importLedger } from './saturateImport.mjs';
import { heldLedgerIdsOf, landableIdsOf, landLedgers } from './saturateLand.mjs';
import { ledgerListLines, ledgerListOf, scourQueueIn, scouredAreasOf } from './saturationList.mjs';
import { moveFormerScourState } from './scourPaths.mjs';
import { estimateOf, isSeenOut, spotDefectOf, stopReason } from './saturation.mjs';
import { holdForHandFix, queueAreaToFix, settleRuledSpots, startSpotFix } from './scourSpot.mjs';
import { bumpsOf } from './scourBumps.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { HALTED, haltCommand, isHalted } from './scourHalt.mjs';
import { handFixesIn, withBatchSizes } from './handFixes.mjs';
import { limitSpecOf, nextPriceOf, priceByOf, scourRuleOf } from './scourPrice.mjs';
import { ledgerLinesOf } from './scourLines.mjs';
import { scourRun } from './scourRun.mjs';
import { scourFix } from './scourFix.mjs';
import { delveEntryFor, recordDelve, scourHistoryIn } from './scourHistory.mjs';
import { dropSpentFromFixQueue } from './scourSpent.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { landingsIn, waitingBranchesIn } from './scourLanding.mjs';
import { tieredIn, tierRulesOf } from './tiers.mjs';
import { lanesOf, setLanes } from './lanes.mjs';
import { lanesCommand } from './lanesCommand.mjs';
import { liveDrainOf, startDrainOf, withStamps, writeCut } from './scourCut.mjs';
import { drainDelveCut, liveDelveDrainOf, scourCutCommand } from './scourDelveCut.mjs';
import { drainFixQueue, dropFromFixQueue, setFixHold, fixQueueIn, fixQueueLines, fixQueueOf, requireFixable, withQueued, writeFixQueue } from './scourFixQueue.mjs';
import { landTogether } from './scourLandTogether.mjs';
import { writeReport } from './saturationReport.mjs';
import { createSaturateContext, occasionJobsOf, requireSources, runReview } from './saturateJobs.mjs';
import { foldPending, stageReport } from './scourFold.mjs';
import { onStopSignal, pruneJobs } from './scourTeardown.mjs';
import { nextLines, scourNext } from './scourSession.mjs';
import { fixBatchesCommand } from './fixBatchStats.mjs';
import { scourArmsCommand } from './scourArms.mjs';
import { areaNamesAt, nameCommand, nameOf, withAreaIds } from './scourNames.mjs';

/** `--lanes N`, given, sets how many fix runs a drain keeps going (`lanes.mjs`), a drain already live included. */
const setFixLanesFrom = (cfg, args) => {
  if (args.lanes === undefined) return;
  const n = Number(args.lanes);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--lanes wants a whole number of fix runs, not ${args.lanes}`);
  setLanes(cfg, { fixRuns: n });
};

export const SATURATE_USAGE = 'usage: skulkr scour next <area> [--agent <id>] [--metered] [--release] [--max N] [--per-defect $] [--price-by defect|kloc] [--at <sha>] | [delve] <area> [--fleet] [--account <config dir>] [--metered] [--sources claude,codex] [--max N] [--per-defect $] [--price-by defect|kloc] [--usd $] [--at <sha>] [--fresh] | run [areas…] [--fleet] [--account <config dir>] [--metered] [--by finish|cheapest|spread] [--usd $] [--passes N] [--per-defect $] [--price-by defect|kloc] [--fresh] | run --cut | cut [areas…] [--clear] | split [parents…] | split ls | split cut <parents…> | split cut --clear | split --queue | areas [areas…] [--at <sha>] [--json] | fold <area> | ingest <area> <report.md> --source <name> [--at <sha>] | import <area> <dir> --at <sha> [--fresh] | fix <area> [--dry] [--batch k,…] [--defects D1,…] [--size N] [--on <ref>] [--ready] [--spot] | batches [--json] | arms [--json] | fix <area>… --land | fix --queue [--lanes N] [--ready] | guide <area> [--defects D1,… | --batch k] | guide <area> say "…" | guide <area> --land | queue add|drop <area>… | queue run [areas…] [--lanes N] | queue ls | lanes [--delves N] [--fix-runs N] [--delve-refill on|off] [--fix-refill on|off] [--json] | bump <area>… [--fix] [--clear] | halt <area>… [--clear] | flag <area> <ids…> [--clear] | rule <area> [<ids…> fix|dismiss|filed|fixed --why "…" [--in <where filed, or the fixing commit>]] | land <area>… | land --all | ls [--json] | ls --source <name> --ids | report <area> | rm <area> | name [<area> <name> | <area> --clear | --file <path>]';

/** `skulkr scour`'s flags: `flags` stand alone, `values` take the word after them. `--fleet` is read by the CLI. */
export const SATURATE_FLAGS = {
  flags: ['--fresh', '--all', '--json', '--ids', '--metered', '--release', '--dry', '--clear', '--queue', '--land', '--take', '--ready', '--fix', '--spot', '--cut', '--fleet'],
  values: ['--max', '--sources', '--source', '--at', '--why', '--in', '--agent', '--account', '--file', '--batch', '--defects', '--size', '--on', '--lanes', '--delves', '--fix-runs', '--delve-refill', '--fix-refill', '--usd', '--per-defect', '--passes', '--by', '--price-by'],
};

/** `argv`'s positional words and flags; a flag it does not know is refused. */
export const saturateArgsOf = (cfg, argv) => {
  const flags = {};
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (SATURATE_FLAGS.flags.includes(a)) flags[a.slice(2)] = true;
    else if (SATURATE_FLAGS.values.includes(a)) flags[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) throw unknownFlagError(a, SATURATE_USAGE);
    else words.push(a);
  }
  const max = flags.max === undefined ? cfg.saturate.max : Number(flags.max);
  if (!Number.isInteger(max) || max < 1) throw new Error(`--max wants a whole number of occasions, not ${flags.max}`);
  const sources = flags.sources ? flags.sources.split(',').map((s) => s.trim()).filter(Boolean) : cfg.saturate.sources;
  const dollars = (name) => {
    if (flags[name] === undefined) return undefined;
    const n = Number(flags[name].replace(/^\$/, ''));
    if (!(n > 0)) throw new Error(`--${name} wants an amount in dollars, not ${flags[name]}`);
    return n;
  };
  const passes = flags.passes === undefined ? undefined : Number(flags.passes);
  if (passes !== undefined && (!Number.isInteger(passes) || passes < 1)) throw new Error(`--passes wants a whole number, not ${flags.passes}`);
  return {
    words, max, sources, fresh: Boolean(flags.fresh), all: Boolean(flags.all), json: Boolean(flags.json), ids: Boolean(flags.ids), source: flags.source, at: flags.at, why: flags.why, in: flags.in, agent: flags.agent, metered: Boolean(flags.metered), release: Boolean(flags.release), account: flags.account, dry: Boolean(flags.dry), clear: Boolean(flags.clear), file: flags.file, batch: flags.batch, defects: flags.defects, size: flags.size, on: flags.on, queue: Boolean(flags.queue), land: Boolean(flags.land), take: Boolean(flags.take), ready: Boolean(flags.ready), spot: Boolean(flags.spot), fix: Boolean(flags.fix), cut: Boolean(flags.cut), lanes: flags.lanes, delves: flags.delves, 'fix-runs': flags['fix-runs'], 'delve-refill': flags['delve-refill'], 'fix-refill': flags['fix-refill'],
    usd: dollars('usd'), perDefect: flags['per-defect'] === undefined ? undefined : (limitSpecOf(flags['per-defect']), flags['per-defect']), passes, by: flags.by,
    priceBy: flags['price-by'] === undefined ? undefined : priceByOf(flags['price-by']),
  };
};

const pad = (n) => String(n).padStart(2, '0');

/**
 * The area's ledger and a frozen worktree of its commit, held by this process alone, then `work` run with them; the
 * worktree and the hold are let go however it ends, a stop signal included (`scourTeardown.mjs`). An existing ledger resumes at its own commit, wherever `main` has
 * gone since, unless `at` names another commit, which is refused unless `acceptOther`; with `fresh`, it is moved aside to `<area>.<commit>`.
 * A new ledger freezes at `at`, else `main`'s tip. `about` goes on the hold's lease, and `work`'s `say` also writes the
 * ledger's `scour.log`.
 */
const withFrozen = async (cfg, root, id, { fresh, at, acceptOther, about, say }, work) => withLedgerHeld(cfg, id, { fresh, about }, async (held) => {
  const logged = loggingSay(cfg, id, say);
  const git = gitIn(root);
  const wanted = at === undefined ? undefined : freezeCommitOf(cfg, root, at);
  if (!acceptOther) requireSameCommit(held, at, wanted);
  let ledger = held;
  if (!ledger) {
    const commit = wanted ?? freezeCommitOf(cfg, root);
    ledger = await startScourLedger(cfg, root, id, commit);
  }
  if (ledger.lines === undefined) ledger = { ...ledger, lines: ledgerLinesOf(cfg, root, ledger, id) };
  const commit = reviewCommitOf(ledger);
  pruneJobs(cfg, id);
  const frozen = addWorktree(root, `${cfg.naming.prefix}-saturate-${id}`, commit);
  const offSignal = onStopSignal(() => {
    removeWorktree(root, frozen);
    pruneJobs(cfg, id);
  });
  try {
    let base = commit;
    try {
      base = git('merge-base', commit, `${cfg.git.remote}/${cfg.git.main}`);
    } catch { /* no remote: the commit is its own base */ }
    return await work({ ledger, frozen, base, commit, wanted, say: logged });
  } finally {
    offSignal();
    removeWorktree(root, frozen);
    pruneJobs(cfg, id);
  }
});

const spentOn = (ledger) => ledger.occasions.reduce((sum, o) => sum + (o.costUsd ?? 0), 0);

/**
 * Reviews `id` until the stop rule holds, one review per source an iteration, or for `args.passes` iterations at most.
 * `args.usd` caps what this call spends; `args.onHalt` hears that it was canceled (`scourHalt.mjs`). Answers the ledger.
 */
export const saturateArea = async (cfg, runner, root, id, args, tell) => {
  requireSources(cfg, args.sources);
  // The going rate moves as passes land, so the rule is priced again before each use.
  const ruleNow = () => scourRuleOf(cfg, root, args);
  // The defect a tripped `stopSeen` gate names, spot-fixed once the ledger is let go (`scourSpot.mjs`).
  let spot = null;
  const done = await withFrozen(cfg, root, id, { ...args, about: { does: 'delve', max: args.max }, say: tell }, async ({ ledger: start, frozen, base, commit, say }) => {
    let ledger = start;
    writeLedger(cfg, ledger);
    say(`saturate ${id} at ${commit.slice(0, 10)}: ${ledger.files.length} files, ${ledger.occasions.length} occasions so far, sources ${args.sources.join(', ')}`);
    const ctx = createSaturateContext({ cfg, runner, frozen, base, commit, area: id, say });
    const area = { id, files: ledger.files };
    ledger = await foldPending(ctx, ledger, ruleNow);
    const startUsd = spentOn(ledger);
    const began = { started: new Date().toISOString(), from: ledger.occasions.length, why: null };
    try {
      for (let pass = 0; ; pass++) {
        const rule = ruleNow();
        const price = nextPriceOf(ledger, rule.factor, rule.priceBy);
        const stats = estimateOf(ledger);
        const stop = stopReason(stats, rule, { price, spentUsd: spentOn(ledger) - startUsd, lines: ledger.lines });
        if (stop) {
          say(`saturate ${id}: stopped, ${stop}`);
          if (isSeenOut(stats, rule)) spot = spotDefectOf(ledger, rule.stopSeen) ?? 'whole';
          began.why = stop;
          releaseFinished(cfg, 'delve', id);
          break;
        }
        if (isHalted(cfg, id)) {
          say(`saturate ${id}: ${HALTED} after ${ledger.occasions.length - began.from} passes`);
          began.why = HALTED;
          args.onHalt?.();
          break;
        }
        if (args.passes !== undefined && pass >= args.passes) {
          began.why = `ran the ${args.passes} passes asked`;
          break;
        }
        const batch = args.sources.slice(0, rule.max - stats.own);
        const at = ledger.occasions.length;
        const keys = batch.map((source, i) => `${pad(at + 1 + i)}-${source}`);
        const reviews = await Promise.all(batch.map((source, i) => runReview(ctx, area, keys[i], source)));
        let finished = 0;
        for (const [i, r] of reviews.entries()) {
          if (!r.finished) {
            keepReview(cfg, id, `unfinished-${keys[i]}-${Date.now()}`, batch[i], r.text);
            rmSync(occasionJobsOf(cfg, id, keys[i]), { recursive: true, force: true });
            say(`saturate ${id}: the ${batch[i]} review ${keys[i]} never finished; not counted`);
            continue;
          }
          ledger = stageReport(cfg, ledger, { key: keys[i], source: batch[i], kind: 'review', text: r.text, findings: r.findings, costUsd: r.costUsd, minutes: r.minutes });
          finished += 1;
        }
        ledger = await foldPending(ctx, ledger, ruleNow);
        if (ctx.metered) {
          throw new Error(`saturate ${id}: a job wrote only five-minute cache, the sign of usage overage, which is metered; stopping (--metered runs anyway)`);
        }
        if (finished === 0) throw new Error(`saturate ${id}: no review of this iteration finished; stopping`);
      }
    } catch (e) {
      began.why = `failed: ${e.message.replace(/^saturate \S+: /, '')}`;
      throw e;
    } finally {
      if (ledger.occasions.length > began.from) recordDelve(cfg, delveEntryFor(id, ledger, began));
    }
    say(`saturate ${id}: report at ${writeReport(cfg, id, ledger, ruleNow())}`);
    return ledger;
  });
  if (spot === 'whole') queueAreaToFix(cfg, id, 'its spot fix was tried before', loggingSay(cfg, id, tell));
  else if (spot && cfg.saturate.spotFix === 'hand') holdForHandFix(cfg, id, spot, loggingSay(cfg, id, tell));
  else if (spot) startSpotFix(cfg, root, id, spot, loggingSay(cfg, id, tell));
  return done;
};

/** Folds an externally written report into `id`'s ledger as one occasion. Answers the ledger. */
export const ingestReport = async (cfg, runner, root, id, path, source, args, tell) => {
  if (!source) throw new Error('ingest wants --source <name>: who wrote the report');
  if (!existsSync(path)) throw new Error(`no report at ${path}`);
  const text = readFileSync(path, 'utf8');
  const opts = { fresh: false, at: args.at, acceptOther: true, about: { does: 'ingest' }, say: tell };
  return withFrozen(cfg, root, id, opts, async ({ ledger, frozen, base, commit, wanted, say }) => {
    const ctx = createSaturateContext({ cfg, runner, frozen, base, commit, area: id, say });
    const key = `${pad(ledger.occasions.length + (ledger.unfolded?.length ?? 0) + 1)}-${source}`;
    const reviewed = wanted !== undefined && wanted !== ledger.commit ? wanted : undefined;
    if (reviewed) say(`ingest ${id}: the report reviewed ${reviewed.slice(0, 10)}; folding it into the ledger at ${ledger.commit.slice(0, 10)}`);
    const staged = stageReport(cfg, ledger, { key, source, kind: 'ingest', text, findings: [], costUsd: 0, minutes: 0, reviewed });
    const next = await foldPending(ctx, staged, () => scourRuleOf(cfg, root, args));
    say(`saturate ${id}: report at ${writeReport(cfg, id, next, scourRuleOf(cfg, root, args))}`);
    return next;
  });
};

/** Folds `id`'s unfolded reports into its ledger, as after a matcher failure. Answers the ledger. */
export const foldReports = async (cfg, runner, root, id, args, tell) => {
  if (!ledgerOf(cfg, id)) throw new Error(`${id} has no scour ledger`);
  return withFrozen(cfg, root, id, { fresh: false, about: { does: 'fold' }, say: tell }, async ({ ledger, frozen, base, commit, say }) => {
    if (!ledger.unfolded?.length) {
      say(`fold ${id}: nothing to fold`);
      return ledger;
    }
    const ctx = createSaturateContext({ cfg, runner, frozen, base, commit, area: id, say });
    return foldPending(ctx, ledger, () => scourRuleOf(cfg, root, args));
  });
};

/**
 * Throws unless Claude's reviews may run as `claude -p` jobs: only in fleet mode, since session mode gives them to the
 * running session's subagents (README "Scour", 2026-11-26).
 */
/**
 * `cfg` as scour runs its jobs on this machine: each `claude -p` as `account`, else as whichever account started the
 * run (its `CLAUDE_CONFIG_DIR`, else Claude Code's default), never the config's own `claude.configDir`; on Claude Code's
 * own cache lifetime, so a job's cache writes show whether it ran on plan usage; and watched for metered usage
 * unless `metered` allows it (README "Local mode", 2026-11-26).
 * @param {any} cfg @param {{ account?: string, metered?: boolean }} [opts] @param {Record<string, string | undefined>} [env]
 */
export const localScourConfigOf = (cfg, { account, metered = false } = {}, env = process.env) => ({
  ...cfg,
  claude: { ...cfg.claude, configDir: account ?? env.CLAUDE_CONFIG_DIR, cacheTtl: { ...cfg.claude.cacheTtl, review: undefined, match: undefined } },
  saturate: { ...cfg.saturate, guardMetered: !metered },
});

/** Each running task's progress as `runner` answers it; none where it cannot. */
const progressNow = (runner) => {
  try { return runner.progress?.() ?? new Map(); } catch { return new Map(); }
};

/**
 * `skulkr scour …`; each line it prints goes to `say`. With `fleet`, its jobs go through `runner` as the config
 * says; without, they run on this machine as `localScourConfigOf` says.
 */
export const saturateCommand = async (cfg0, runner, root, argv, say = (line) => console.log(line), { fleet = true, env = process.env } = {}) => {
  const args = saturateArgsOf(cfg0, argv);
  const cfg = fleet ? cfg0 : localScourConfigOf(cfg0, args, env);
  if (!args.words[0]) throw new Error(SATURATE_USAGE);
  moveFormerScourState(cfg);
  if (args.words[0] === 'name') return nameCommand(cfg, root, args.words.slice(1), args, say);
  // A guided session's `say` text is prose, not area names.
  const [first, ...rest] = args.words[0] === 'guide' ? [...withAreaIds(cfg, root, args.words.slice(0, 2)), ...args.words.slice(2)] : withAreaIds(cfg, root, args.words);
  if (first === 'guide') return scourGuide(fleet ? cfg : { ...cfg, runner: 'local' }, runner, root, rest, args, say, env);
  if (first === 'next') {
    if (!rest[0]) throw new Error(SATURATE_USAGE);
    const step = await scourNext(cfg, root, rest[0], args, say);
    for (const line of nextLines(rest[0], step)) say(line);
    return step;
  }
  if (first === 'ingest') {
    const [id, path] = rest;
    if (!id || !path) throw new Error(SATURATE_USAGE);
    return ingestReport(cfg, runner, root, id, path, args.source, args, say);
  }
  if (first === 'import') {
    const [id, dir] = rest;
    if (!id || !dir) throw new Error(SATURATE_USAGE);
    return importLedger(cfg, root, id, dir, args, say);
  }
  if (first === 'fix' && args.queue) {
    setFixLanesFrom(cfg, args);
    const lanes = () => lanesOf(cfg).fixRuns;
    const refill = () => lanesOf(cfg).fixRefill;
    const next = () => fixQueueIn(cfg, ledgerListOf(cfg, root), undefined, rulingsUnder(cfg, root)).find((r) => !r.running)?.area;
    const stamped = withStamps(say);
    return drainFixQueue(cfg, { lanes, refill, ready: args.ready, next, settle: () => { settleRuledSpots(cfg, root, stamped); dropSpentFromFixQueue(cfg, root, stamped); }, root, say: stamped });
  }
  if (first === 'queue') {
    const [verb, ...ids] = rest;
    if (verb === 'add' || verb === 'drop') {
      if (ids.length === 0) throw new Error(SATURATE_USAGE);
      if (verb === 'add') requireFixable(cfg, ids);
      if (verb === 'add') {
        writeFixQueue(cfg, withQueued(fixQueueOf(cfg), ids));
        for (const id of ids) setFixHold(cfg, id, null);
      }
      else dropFromFixQueue(cfg, ids);
    } else if (verb === 'run') {
      // A page a listing behind may name an area that left the queue since; run it all the same.
      requireFixable(cfg, ids);
      writeFixQueue(cfg, withQueued(fixQueueOf(cfg), ids));
      writeCut(cfg, 'fix', ids);
      if (ids.length) {
        setFixLanesFrom(cfg, args);
        const drain = startDrainOf(cfg, root, 'fix', ['fix', '--queue']);
        say(drain.started ? `fix drain started (pid ${drain.pid})` : `fix drain live (pid ${drain.pid})`);
      }
    } else if (verb !== 'ls' && verb !== undefined) throw new Error(SATURATE_USAGE);
    const rows = fixQueueIn(cfg, withJobProgress(ledgerListOf(cfg, root), progressNow(runner)), undefined, rulingsUnder(cfg, root));
    const names = areaNamesAt(cfg, root);
    for (const line of fixQueueLines(rows, (id) => nameOf(names, id))) say(line);
    return rows;
  }
  if (first === 'lanes') return lanesCommand(cfg, rest, args, say);
  if (first === 'bump') return bumpCommand(cfg, root, rest, args, say);
  if (first === 'halt') {
    // A guided run has no batch after its one: halting it drops it.
    const guided = args.clear ? [] : rest.filter((id) => openGuidedRunOf(cfg, id));
    for (const id of guided) dropGuide(cfg, root, id, say);
    const others = rest.filter((id) => !guided.includes(id));
    return [...guided, ...(others.length || !guided.length ? haltCommand(cfg, others, args, say) : [])];
  }
  if (first === 'fix') {
    if (!rest[0]) throw new Error(SATURATE_USAGE);
    if (args.land && rest.length > 1) return landTogether(cfg, rest, { root, say });
    if (rest.length > 1) throw new Error(`scour fix takes one area, or several with --land: ${rest.join(' ')}`);
    // A local fix run is the local runner's: its verify and its fixers' checks go to the fleet (`checksOnFleet`).
    return scourFix(fleet ? cfg : { ...cfg, runner: 'local' }, runner, root, rest[0], args, say);
  }
  if (first === 'batches') return fixBatchesCommand(cfg, args, say);
  if (first === 'arms') return scourArmsCommand(cfg, root, args, say);
  if (first === 'flag') {
    const [id, ...ids] = rest;
    const ledger = id ? ledgerOf(cfg, id) : null;
    if (!id || !ids.length) throw new Error(SATURATE_USAGE);
    if (!ledger) throw new Error(`${id} has no scour ledger`);
    return flagDefects(cfg, ledger, ids, args.clear, say);
  }
  if (first === 'rule') {
    const [id, ...words] = rest;
    const ruling = words.at(-1);
    const ids = words.slice(0, -1);
    const ledger = id ? ledgerOf(cfg, id) : null;
    if (!id) throw new Error(SATURATE_USAGE);
    if (!ledger) throw new Error(`${id} has no scour ledger`);
    if (!words.length) {
      for (const line of heldLinesOf(ledger, fixShelfOf(cfg, ledger, undefined, undefined, undefined, null, rulingsOn(ledger, rulingsUnder(cfg, root))))) say(line);
      return undefined;
    }
    if (!ids.length) throw new Error(SATURATE_USAGE);
    const ruled = ruleDefects(cfg, root, ledger, ids, ruling, { why: args.why, where: args.in }, say);
    settleRuledSpots(cfg, root, say);
    dropSpentFromFixQueue(cfg, root, say);
    return ruled;
  }
  if (first === 'land') {
    let ids = args.all ? landableIdsOf(cfg) : rest;
    if (ids.length === 0 && !args.all) throw new Error(SATURATE_USAGE);
    if (args.all) {
      const held = heldLedgerIdsOf(cfg, ids);
      if (held.length) say(`land: left out, held by a running scour: ${held.join(', ')}`);
      ids = ids.filter((id) => !held.includes(id));
    }
    say(await landLedgers(cfg, root, ids, say));
    return ids.map((id) => ledgerOf(cfg, id));
  }
  if (first === 'ls' && args.ids) {
    const ids = scouredAreasOf(cfg, root, args.source);
    for (const id of ids) say(id);
    return ids;
  }
  if (first === 'ls') {
    const read = ledgerListOf(cfg, root);
    const list = args.json ? withJobProgress(read, read.some((l) => l.running?.jobs.length) ? progressNow(runner) : new Map()) : read;
    if (args.json) {
      const queue = scourQueueIn(cfg, root, list);
      const runs = fixRunsIn(cfg);
      const areaLines = areaLinesAt(cfg, root, cfg.git.main);
      const landings = landingsIn(cfg, list);
      for (const g of landings) {
        const leader = list.find((l) => l.running?.pid === g.pid);
        if (leader) Object.assign(leader.running, { landing: g.stage, landingRepairs: g.repairs });
      }
      const rulings = rulingsUnder(cfg, root);
      const fixQueue = fixQueueIn(cfg, list, undefined, rulings);
      const handFixes = withBatchSizes(handFixesIn(cfg, root), fixQueue);
      const tiers = Object.fromEntries(tieredIn(tierRulesOf(cfg), [...new Set([...Object.keys(areaLines), ...list.map((l) => l.id)])]));
      say(JSON.stringify({ ledgers: list, queue: queue.ids, planned: queue.planned, delveCut: queue.cut, subareas: subareasAt(cfg, root, cfg.git.main), areaLines, tiers, areaTargets: areaTargetsAt(cfg, root, cfg.git.main), fixQueue, history: scourHistoryIn(cfg, list, runs, ledgerOf, handFixes), landings, waiting: waitingBranchesIn(cfg, root, list, runs, landings), bumps: bumpsOf(cfg), handFixes, ejected: ejectedListedIn(cfg, list, runs, rulings), fixDrain: liveDrainOf(cfg, 'fix'), delveDrain: liveDelveDrainOf(cfg), splitQueue: splitQueueIn(cfg, root), splitDrain: liveSplitDrainOf(cfg), names: areaNamesAt(cfg, root), account: accountLabelFor(configDir()), asOf: new Date().toISOString() }));
    } else {
      const names = areaNamesAt(cfg, root);
      for (const line of ledgerListLines(list, (id) => nameOf(names, id))) say(line);
    }
    return list;
  }
  if (first === 'report') {
    const ledger = rest[0] && ledgerOf(cfg, rest[0]);
    if (!ledger) throw new Error(rest[0] ? `${rest[0]} has no saturation ledger` : SATURATE_USAGE);
    say(`wrote ${writeReport(cfg, rest[0], ledger, scourRuleOf(cfg, root, args))}`);
    return ledger;
  }
  if (first === 'rm') {
    if (!rest[0]) throw new Error(SATURATE_USAGE);
    if (!existsSync(ledgerDirOf(cfg, rest[0]))) {
      say(`${rest[0]} has no saturation ledger`);
      return undefined;
    }
    if (!takeLease(join(ledgerDirOf(cfg, rest[0]), 'lock'), { does: 'rm' })) throw new Error(`another skulkr scour is working on ${rest[0]}`);
    removeLedger(cfg, rest[0]);
    say(`removed ${rest[0]}'s saturation ledger`);
    return undefined;
  }
  if (first === 'run' && args.cut) {
    if (rest.length) throw new Error('scour run --cut takes no areas: it delves those above the delve queue\'s cut');
    return drainDelveCut(cfg, { root, say: withStamps(say) });
  }
  if (first === 'run') return scourRun(cfg, runner, root, { ...args, words: rest }, say);
  if (first === 'cut') return scourCutCommand(cfg, root, rest, args, say);
  if (first === 'split') return scourSplitCommand(cfg, root, rest, args, say);
  if (first === 'areas') return scourAreasCommand(cfg, root, rest, args, say);
  if (first === 'fold') {
    if (!rest[0]) throw new Error(SATURATE_USAGE);
    return foldReports(cfg, runner, root, rest[0], args, say);
  }
  if (first === 'delve' && !rest[0]) throw new Error(SATURATE_USAGE);
  return saturateArea(cfg, runner, root, first === 'delve' ? rest[0] : first, args, say);
};
