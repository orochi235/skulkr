/**
 * `skulkr scour` (alias `sat`): repeated blind reviews of one area at one frozen commit, folded into a ledger of
 * distinct defects until capture–recapture says the area is saturated. README "Scour" is its documentation.
 *
 *   skulkr scour next <area> [--agent <id>] [--metered] [--release] [--max N] [--per-defect $] [--price-by defect|kloc] [--at <sha>]
 *   skulkr scour [delve] <area> [--fleet] [--account <dir>] [--metered] [--sources claude,codex] [--max N] [--per-defect $] [--price-by defect|kloc] [--usd $] [--passes N --force] [--at-least N] [--at <sha>] [--fresh] [--matcher <agent>] [--experiment <name>]
 *   skulkr scour run [areas…] [--fleet] [--account <dir>] [--metered] [--by finish|cheapest|spread] [--usd $] [--passes N] [--per-defect $] [--price-by defect|kloc] [--fresh] [--matcher <agent>] [--experiment <name>]
 *   skulkr scour split [parents…]
 *   skulkr scour delve|fix|split run [areas…] [--sources claude,codex] [--lanes N] | ls | drain   (verb first works too)
 *   skulkr scour fix add|drop <area>…
 *   skulkr scour carry [areas…] | carry --closed
 *   skulkr scour unsight [areas…] [--dry]
 *   skulkr scour why <area> <commit> <when> [files…] [--at <ref>]
 *   skulkr scour areas [areas…] [--at <sha>] [--json]
 *   skulkr scour fold <area> [--matcher <agent>]
 *   skulkr scour ingest <area> <report.md> --source <name> [--at <sha>]
 *   skulkr scour import <area> <dir> --at <sha> [--fresh]
 *   skulkr scour fix <area> [--dry] [--batch k,…] [--defects D1,…] [--on <ref>] [--ready] [--spot] [--local-fix] [--experiment <name>] | <area> --land
 *   skulkr scour drive [<area>] [--solo | --defects D1,… | --batch k,…] [--experiment <name>] | <area> <area>… | <area> --take | <area> say "…" | <area> --next | <area> --land
 *   skulkr scour bump <area>… [--fix] [--clear] [--keep <area>,…] [--below]
 *   skulkr scour lanes [--delves N] [--fix-runs N] [--triage N] [--delve-refill on|off] [--fix-refill on|off] [--json]
 *   skulkr scour gates [--unseen N|on|off] [--new N|on|off] [--price $|Nx|on|off] [--yield N|on|off] [--found N|on|off] [--seen N|on|off] [--need N] [--min N] [--per-delve N] [--max N] [--unset <row,…>] [--json]
 *   skulkr scour land <area>… | --all
 *   skulkr scour ls [--json]
 *   skulkr scour report <area>
 *   skulkr scour scan <area> [--at <sha>] [--passes N] [--score [--key D1,…]] [--verify [--prove]] [--account <dir>] [--metered]
 *   skulkr scour rm <area>
 *   skulkr scour symptoms [<area> [[<ids…>] --read]]
 *   skulkr scour triage <area> | triage run [areas…] | triage ls | triage drain [--lanes N]
 *   skulkr scour name [<area> <name> | <area> --clear | --file <path>]
 *   skulkr scour experiment <area> [<name> [--from-pass N] | --clear]
 */
import { commitUrlIn } from './commitUrl.mjs';
import { requireUnsandboxed } from './agentSandbox.mjs';
import { experimentCommand, requireExperimentJob, tagExperiment, tagFixRunFor } from './scourExperiment.mjs';
import { DRAIN_ENV, accountLabelFor } from './account.mjs';
import { unknownFlagError } from './cliFlags.mjs';
import { ejectedListedIn } from './scourEject.mjs';
import { defectBucketsOf, defectTotalsOf, withFixedEver } from './scourTotals.mjs';
import { bumpCommand } from './scourBumpCommand.mjs';
import { areaIdsFor, dropGuide, openGuidedRunOf, scourGuide } from './scourGuide.mjs';
import { flagDefects } from './scourFlags.mjs';
import { TRIAGE_POINTER, symptomsCommand, unreadSymptomsIn, unreadSymptomsLine } from './scourSymptoms.mjs';
import { heldForTriageIn, liveTriageDrainOf, scourTriageCommand, startTriageWhenDue, triageQueueIn, triageQueueWorksIn } from './scourTriageQueue.mjs';
import { askListIn } from './scourTriageWork.mjs';
import { questionLines, questionsIn } from './scourQuestions.mjs';
import { triageSpendOf } from './scourTriageStage.mjs';
import { ruleDefects, rulingsOn, rulingsUnder, withSymptoms } from './scourRulings.mjs';
import { fixShelfOf } from './scourFixStatus.mjs';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  keepReview, ledgerDirOf, ledgerOf, removeLedger, writeLedger,
} from './ledger.mjs';
import { liveSplitDrainOf, scourSplitCommand, splitQueueIn } from './scourSplitQueue.mjs';
import { scourCarryCommand } from './scourCarry.mjs';
import { scourPruneCommand } from './scourPrune.mjs';
import { scourWhyCommand } from './scourMoveWhy.mjs';
import { scourCarryClosedCommand } from './scourCarryClosed.mjs';
import { areaCodeAt, areaLinesAt, areaTargetsAt, projectCodeLinesAt, requireAreaFilesAt, scourAreasAt, scourAreasCommand, subareasAt } from './scourAreas.mjs';
import { foldReports, ingestReport } from './scourIngest.mjs';
import { pad, withFrozen } from './scourFrozen.mjs';
import { loggingSay, withJobProgress } from './delveLive.mjs';
import { takeLease } from './lease.mjs';
import { importLedger } from './saturateImport.mjs';
import { heldLedgerIdsOf, landableIdsOf, landLedgers } from './saturateLand.mjs';
import { recordHandLandings } from './scourHandLanded.mjs';
import { ledgerListLines, ledgerListOf, scourQueueIn, scouredAreasOf } from './saturationList.mjs';
import { moveFormerScourState, scourStateDirOf } from './scourPaths.mjs';
import { estimateOf, isSeenOut, spotDefectOf, stopReason } from './saturation.mjs';
import { pauseForSpot, queueStoppedToFix, settleRuledSpots } from './scourSpot.mjs';
import { bumpsOf } from './scourBumps.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { waitForQuota } from './quotaGate.mjs';
import { LOCAL, accountOf, quotaDir, quotaNodeOf } from './quotaStore.mjs';
import { HALTED, haltCommand, isHalted } from './scourHalt.mjs';
import { pauseCommand, waitWhilePaused } from './scourPause.mjs';
import { handFixesIn, withBatchSizes } from './handFixes.mjs';
import { limitSpecOf, nextPriceOf, priceByOf, scourRuleOf } from './scourPrice.mjs';
import { scourRun } from './scourRun.mjs';
import { scourFix, scourFixPooled } from './scourFix.mjs';
import { delveEntryFor, recordDelve, scourHistoryIn } from './scourHistory.mjs';
import { dropSpentFromFixQueue, queueRuledToFix } from './scourSpent.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { clearStaleLocks, guidedListIn } from './scourGuideList.mjs';
import { landingsIn, markLandings, waitingBranchesIn } from './scourLanding.mjs';
import { servedTiersIn, tierRulesOf } from './tiers.mjs';
import { lanesOf, liveScoursIn, setLanes } from './lanes.mjs';
import { lanesCommand } from './lanesCommand.mjs';
import { GATE_FLAGS, gatesCommand } from './gatesCommand.mjs';
import { saturateWith } from './stops.mjs';
import { liveDrainOf, startDrainOf, withStamps, writeCut } from './scourCut.mjs';
import { delveNewCommand, drainDelveCut, liveDelveDrainOf, scourCutCommand } from './scourDelveCut.mjs';
import { queueArgvOf, queueSpellingOf } from './scourQueueWords.mjs';
import { drainFixQueue, dropFromFixQueue, setFixHold, fixQueueIn, fixQueueLines, fixQueueOf, requireFixable, withQueued, writeFixQueue } from './scourFixQueue.mjs';
import { landTogether } from './scourLandTogether.mjs';
import { writeReport } from './saturationReport.mjs';
import { agentFor } from './agent/index.mjs';
import { QuotaHeld, createSaturateContext, occasionJobsOf, requireLedgerMatcher, requireSources, runReview, sourceConfigOf, sourcesAgentOf, withMatcher } from './saturateJobs.mjs';
import { foldPending, stageReport } from './scourFold.mjs';
import { notedSectionOf, withNoted } from './scourNoted.mjs';
import { scourScan } from './scourScan.mjs';
import { scourUnsightCommand } from './scourUnsight.mjs';
import { nextLines, scourNext } from './scourSession.mjs';
import { fixBatchesCommand } from './fixBatchStats.mjs';
import { scourArmsCommand } from './scourArms.mjs';
import { nameCommand, withAreaIds } from './scourNames.mjs';
import { computedIdsFor, formerIdsIn, renamesIn } from './scourIds.mjs';
import { renameCommand, requireRenamed } from './scourRename.mjs';
import { delveSourceNamesOf } from './agentTable.mjs';

/** `--lanes N`, given, sets how many fix runs a drain keeps going (`lanes.mjs`), a drain already live included. */
const setFixLanesFrom = (cfg, args) => {
  if (args.lanes === undefined) return;
  const n = Number(args.lanes);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--lanes wants a whole number of fix runs, not ${args.lanes}`);
  setLanes(cfg, { fixRuns: n });
};

export const SATURATE_USAGE = 'usage: skulkr scour next <area> [--agent <id>] [--metered] [--release] [--max N] [--per-defect $] [--price-by defect|kloc] [--at <sha>] | [delve] <area> [--fleet] [--account <config dir>] [--metered] [--sources claude,codex] [--max N] [--per-defect $] [--price-by defect|kloc] [--usd $] [--passes N --force] [--at-least N] [--at <sha>] [--fresh] [--matcher <agent>] [--experiment <name>] | run [areas…] [--fleet] [--account <config dir>] [--metered] [--by finish|cheapest|spread] [--usd $] [--passes N] [--per-defect $] [--price-by defect|kloc] [--fresh] [--matcher <agent>] [--experiment <name>] | split [parents…] | delve|fix|split run [areas…] [--sources claude,codex] [--lanes N] | fix add|drop <area>… | delve new [--lanes N] [--sources claude,codex] [--dry] | delve|fix|split ls | delve|fix|split drain [--lanes N] [--ready] [--local-fix] | carry [areas…] | carry --closed | prune [--dry] | unsight [areas…] [--dry] | why <area> <commit> <when> [files…] [--at <ref>] | areas [areas…] [--at <sha>] [--json] | fold <area> [--matcher <agent>] | ingest <area> <report.md> --source <name> [--at <sha>] [--matcher <agent>] [--force] | import <area> <dir> --at <sha> [--fresh] | fix <area> [--dry] [--batch k,…] [--defects D1,…] [--size N] [--on <ref>] [--ready] [--spot] [--local-fix] [--experiment <name>] | batches [--json] | arms [--json] | fix <area>… --land | drive ls [--json] | drive commit <area> --defects D1,… --message "…" <file>… | drive [<area>] [--solo | --defects D1,… | --batch k,…] [--experiment <name>] | drive <area> <area>… | drive <area> --take | drive <area> say "…" | drive <area> --next | drive <area> --land | lanes [--delves N] [--fix-runs N] [--triage N] [--delve-refill on|off] [--fix-refill on|off] [--json] | gates [--unseen N|on|off] [--new N|on|off] [--price $|Nx|on|off] [--yield N|on|off] [--found N|on|off] [--seen N|on|off] [--need N] [--min N] [--per-delve N] [--max N] [--unset <row,…>] [--json] | bump <area>… [--fix] [--clear] [--keep <area>,…] [--below] | halt <area>… [--clear] | pause [delve|fix]… [--clear] | flag <area> <ids…> [--clear] | rule [<area> [<ids…> fix|dismiss|filed|fixed --why "…" [--in <where filed, or the fixing commit>]]] | symptoms [<area> [[<ids…>] --read]] | triage <area> | triage run [areas…] | triage ls | triage drain [--lanes N] | land <area>… | land --all | land --hand [--dry] | ls [--json] | ls --source <name> --ids | report <area> | scan <area> [--at <sha>] [--passes N] [--score [--key D1,…]] [--verify [--prove]] [--account <config dir>] [--metered] | rm <area> | name [<area> <name> | <area> --clear | --file <path>] | rename [--apply] | experiment <area> [<name> [--from-pass N] | --clear]';

/** `skulkr scour`'s flags: `flags` stand alone, `values` take the word after them. `--fleet` is read by the CLI. */
export const SATURATE_FLAGS = {
  flags: ['--fresh', '--all', '--json', '--ids', '--metered', '--release', '--dry', '--clear', '--queue', '--land', '--take', '--next', '--ready', '--fix', '--spot', '--cut', '--fleet', '--local-fix', '--force', '--apply', '--closed', '--solo', '--score', '--verify', '--prove', '--read', '--below', '--hand'],
  values: ['--max', '--sources', '--source', '--at', '--why', '--in', '--agent', '--account', '--file', '--batch', '--defects', '--message', '--size', '--on', '--lanes', '--delves', '--fix-runs', '--triage', '--delve-refill', '--fix-refill', '--delve-sources', '--usd', '--per-defect', '--passes', '--at-least', '--by', '--price-by', '--matcher', '--experiment', '--from-pass', '--keep', '--key', ...GATE_FLAGS.filter((f) => f !== '--max')],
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
  const sources = flags.sources ? flags.sources.split(',').map((s) => s.trim()).filter(Boolean) : delveSourceNamesOf(cfg);
  const dollars = (name) => {
    if (flags[name] === undefined) return undefined;
    const n = Number(flags[name].replace(/^\$/, ''));
    if (!(n > 0)) throw new Error(`--${name} wants an amount in dollars, not ${flags[name]}`);
    return n;
  };
  // Only `fix` plans without running; anywhere else `--dry` would be ignored and the command run for real.
  if (flags.dry && words[0] !== 'fix' && words[0] !== 'prune' && words[0] !== 'unsight' && words[0] !== 'new' && !(words[0] === 'land' && flags.hand)) throw new Error(`--dry is only for \`scour fix\`, \`scour prune\`, \`scour unsight\`, \`scour delve new\`, and \`scour land --hand\`; \`scour ${words[0] ?? '<area>'}\` has no dry run`);
  if (flags.apply && words[0] !== 'rename') throw new Error(`--apply is only for \`scour rename\``);
  if (flags.message !== undefined && !(words[0] === 'drive' && words[1] === 'commit')) throw new Error('--message is only for `scour drive commit`');
  if (flags.closed && words[0] !== 'carry') throw new Error('--closed is only for `scour carry`');
  if (flags.closed && words.length > 1) throw new Error('scour carry --closed takes no areas: it brings over what every split and carry left behind');
  for (const name of ['score', 'verify', 'prove', 'key']) if (flags[name] !== undefined && words[0] !== 'scan') throw new Error(`--${name} is only for \`scour scan\``);
  if (flags.prove && !flags.verify) throw new Error('--prove tries to prove what verifying leaves unresolved, so it needs --verify');
  if (flags.key !== undefined && !flags.score) throw new Error('--key adds defects to the score, so it needs --score');
  if (flags.solo && words[0] !== 'drive' && words[0] !== 'guide') throw new Error('--solo is only for `scour drive <area>`');
  requireExperimentJob(words[0], flags.experiment);
  if (flags.experiment !== undefined && words[0] === 'run' && flags.cut) throw new Error('--experiment tags the delves `scour run` starts itself, not those the delve cut\'s drain starts');
  if (flags['from-pass'] !== undefined && words[0] !== 'experiment') throw new Error('--from-pass is only for `scour experiment`');
  const gateFlags = GATE_FLAGS.map((f) => f.slice(2)).filter((f) => f !== 'max' && flags[f] !== undefined);
  if (gateFlags.length && words[0] !== 'gates') throw new Error(`--${gateFlags[0]} is only for \`scour gates\``);
  const passes = flags.passes === undefined ? undefined : Number(flags.passes);
  if (passes !== undefined && (!Number.isInteger(passes) || passes < 1)) throw new Error(`--passes wants a whole number, not ${flags.passes}`);
  const atLeast = flags['at-least'] === undefined ? undefined : Number(flags['at-least']);
  if (atLeast !== undefined && (!Number.isInteger(atLeast) || atLeast < 1)) throw new Error(`--at-least wants a whole number, not ${flags['at-least']}`);
  return {
    words, max, sources, fresh: Boolean(flags.fresh), all: Boolean(flags.all), json: Boolean(flags.json), ids: Boolean(flags.ids), source: flags.source, at: flags.at, why: flags.why, in: flags.in, agent: flags.agent, metered: Boolean(flags.metered), release: Boolean(flags.release), account: flags.account, dry: Boolean(flags.dry), clear: Boolean(flags.clear), read: Boolean(flags.read), below: Boolean(flags.below), hand: Boolean(flags.hand), keep: flags.keep, file: flags.file, batch: flags.batch, defects: flags.defects, message: flags.message, size: flags.size, on: flags.on, queue: Boolean(flags.queue), land: Boolean(flags.land), take: Boolean(flags.take), next: Boolean(flags.next), ready: Boolean(flags.ready), spot: Boolean(flags.spot), fix: Boolean(flags.fix), cut: Boolean(flags.cut), force: Boolean(flags.force), apply: Boolean(flags.apply), closed: Boolean(flags.closed), solo: Boolean(flags.solo), localFix: Boolean(flags['local-fix']) || Boolean(cfg.localFix?.enabled), lanes: flags.lanes, delves: flags.delves, 'fix-runs': flags['fix-runs'], triage: flags.triage, 'delve-refill': flags['delve-refill'], 'fix-refill': flags['fix-refill'], 'delve-sources': flags['delve-sources'], sourcesGiven: flags.sources !== undefined,
    usd: dollars('usd'), atLeast, perDefect: flags['per-defect'] === undefined ? undefined : (limitSpecOf(flags['per-defect']), flags['per-defect']), passes, by: flags.by,
    priceBy: flags['price-by'] === undefined ? undefined : priceByOf(flags['price-by']), matcher: flags.matcher, experiment: flags.experiment, fromPass: flags['from-pass'],
    score: Boolean(flags.score), verify: Boolean(flags.verify), prove: Boolean(flags.prove), key: flags.key?.split(',').map((d) => d.trim()).filter(Boolean),
    gates: Object.fromEntries(GATE_FLAGS.map((f) => [f.slice(2), flags[f.slice(2)]])),
  };
};

const spentOn = (ledger) => ledger.occasions.reduce((sum, o) => sum + (o.costUsd ?? 0), 0);

/**
 * Reviews `id` until the stop rule holds, one review per source an iteration, or for `args.passes` iterations at most.
 * `args.usd` caps what this call spends; `args.onHalt` hears that it was canceled (`scourHalt.mjs`). Answers the ledger.
 */
export const saturateArea = async (cfg, runner, root, id, args, tell) => {
  requireUnsandboxed(runner, `saturate ${id}`);
  requireSources(cfg, args.sources);
  requireAreaFilesAt(cfg, root, id);
  // The going rate moves as passes land, so the rule is priced again before each use. `--force` with `--passes` runs
  // that many whatever the gates and pass limits say, `--usd` still holding (an experiment's fixed pass count).
  const forced = Boolean(args.force && args.passes !== undefined);
  // `--at-least N` (the delve queue's drain passes 1: an area queued by hand delves once, Mike 2026-12-14) runs its first
  // N rounds whatever the gates and pass limits say, then follows them.
  const floor = args.atLeast ?? 0;
  // `saturate.delveMin` (3; `scour gates --per-delve`): no gate stops a delve before it has run that many passes, though
  // `max`, a dollar cap and the spot fix pause still do, and an explicit `--max` below it caps it (Mike, 2026-12-15).
  const perDelve = forced ? 0 : Math.min(cfg.saturate.delveMin ?? 0, args.max ?? Infinity);
  const ruleNow = () => {
    const rule = scourRuleOf(cfg, root, args);
    return forced ? { ...rule, max: Infinity, minPasses: Infinity, stopSeen: 0 } : rule;
  };
  // The defect a tripped `stopSeen` gate names, spot-fixed once the ledger is let go (`scourSpot.mjs`).
  let spot = null;
  let stopped = false;
  const done = await withFrozen(cfg, root, id, { ...args, about: { does: 'delve', max: args.max, agent: sourcesAgentOf(cfg, args.sources) }, say: tell }, async ({ ledger: start, frozen, base, commit, say }) => {
    let ledger = start;
    writeLedger(cfg, ledger);
    if (args.experiment) tagExperiment(cfg, id, args.experiment, { kind: 'delve', fromPass: ledger.occasions.length + 1 });
    say(`saturate ${id} at ${commit.slice(0, 10)}: ${ledger.files.length} files, ${ledger.occasions.length} occasions so far, sources ${args.sources.join(', ')}`);
    const haltWatches = [{ dir: ledgerDirOf(cfg, id), names: ['halt.json'] }];
    // Added to, not copied: its `usage` marks this very object metered.
    const ctx = Object.assign(createSaturateContext({ cfg, runner, frozen, base, commit, area: id, say }), { halted: () => isHalted(cfg, id), haltWatches });
    const area = { id, files: ledger.files };
    // A halt while a match is held leaves its report unfolded, for the next delve; the loop below then ends.
    const fold = async (from) => {
      try {
        return await foldPending(ctx, from, ruleNow);
      } catch (e) {
        if (!(e instanceof QuotaHeld)) throw e;
        return ledgerOf(cfg, id) ?? from;
      }
    };
    // The agent whose account a pass would spend: Claude's where any source is, since a pass runs them all.
    const passAgent = args.sources.map((s) => agentFor(sourceConfigOf(cfg, s), 'delve')).find((a) => a.quota);
    ledger = await fold(ledger);
    const startUsd = spentOn(ledger);
    const began = { started: new Date().toISOString(), from: ledger.occasions.length, why: null };
    try {
      for (let pass = 0; ; pass++) {
        await waitWhilePaused(cfg, 'delve', { say, label: `saturate ${id}`, until: () => isHalted(cfg, id), watches: haltWatches });
        await waitForQuota(cfg, passAgent, { node: quotaNodeOf(cfg, runner), say, label: `saturate ${id}`, until: () => isHalted(cfg, id), watches: haltWatches, probing: false });
        // A ruling made since the last pass counts from this one.
        ledger = withNoted(cfg, ledger);
        const rule = ruleNow();
        const price = nextPriceOf(ledger, rule.prior, rule.priceBy, rule.sources);
        const stats = estimateOf(ledger);
        const stop = pass < floor ? null : stopReason(stats, rule, { price, spentUsd: spentOn(ledger) - startUsd, lines: ledger.lines, gatesOff: pass < perDelve });
        if (stop) {
          say(`saturate ${id}: stopped, ${stop}`);
          if (isSeenOut(stats, rule)) spot = spotDefectOf(ledger, rule.stopSeen) ?? 'whole';
          else stopped = true;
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
        const batch = forced || pass < floor ? args.sources : args.sources.slice(0, rule.max - stats.own);
        const at = ledger.occasions.length;
        const keys = batch.map((source, i) => `${pad(at + 1 + i)}-${source}`);
        const reviews = await Promise.all(batch.map((source, i) => runReview(ctx, area, keys[i], source, notedSectionOf(ledger))));
        let finished = 0;
        for (const [i, r] of reviews.entries()) {
          if (r.held) continue;
          if (!r.finished) {
            keepReview(cfg, id, `unfinished-${keys[i]}-${Date.now()}`, batch[i], r.text);
            rmSync(occasionJobsOf(cfg, id, keys[i]), { recursive: true, force: true });
            say(`saturate ${id}: the ${batch[i]} review ${keys[i]} never finished; not counted`);
            continue;
          }
          ledger = stageReport(cfg, ledger, { key: keys[i], source: batch[i], model: r.model, kind: 'review', text: r.text, findings: r.findings, costUsd: r.costUsd, minutes: r.minutes });
          finished += 1;
        }
        ledger = await fold(ledger);
        // Where accounts are kept, its hold is placed and the next pass waits on it; with quota off, nothing else would stop it.
        if (ctx.metered && !quotaDir()) {
          throw new Error(`saturate ${id}: a job wrote only five-minute cache, the sign of usage overage, which is metered; stopping (--metered runs anyway)`);
        }
        if (finished === 0 && !reviews.some((r) => r.held)) throw new Error(`saturate ${id}: no review of this iteration finished; stopping`);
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
  if (spot) pauseForSpot(cfg, root, id, spot, loggingSay(cfg, id, tell, { keep: true }));
  else if (stopped) queueStoppedToFix(cfg, root, id, loggingSay(cfg, id, tell, { keep: true }));
  return done;
};

/**
 * `cfg` as scour runs its jobs on this machine: each `claude -p` as `account`, else the agents table's (`claudeDirOf`),
 * else, for a queue's `drain` or a job one started, the dashboard's, else whichever started the run (its
 * `CLAUDE_CONFIG_DIR`, else Claude Code's default), never the config's own `claude.configDir`; on Claude Code's
 * own cache lifetime, so a job's cache writes show whether it ran on plan usage; and watched for metered usage
 * unless `metered` allows it (README "Local mode", 2026-11-26), which also turns off holding near a limit ("Quota").
 * @param {any} cfg @param {{ account?: string, metered?: boolean, drain?: boolean }} [opts] @param {Record<string, string | undefined>} [env]
 */
export const localScourConfigOf = (cfg, { account, metered = false, drain = false } = {}, env = process.env) => ({
  ...cfg,
  claude: { ...cfg.claude, configDir: account ?? env.CLAUDE_CONFIG_DIR, fixed: account !== undefined, drain: drain || Boolean(env[DRAIN_ENV]), cacheTtl: { ...cfg.claude.cacheTtl, review: undefined, match: undefined } },
  saturate: saturateWith(cfg.saturate, { guardMetered: !metered }),
  quota: { ...cfg.quota, guard: !metered, node: LOCAL },
});

/** Whether `args` run a queue's drain (`queueArgvOf`'s forms of them). */
const isDrain = ({ words: [first, second], queue, cut }) => queue || (first === 'run' && cut) || (first === 'triage' && second === 'drain');

/** Each running task's progress as `runner` answers it; none where it cannot. */
const progressNow = (runner) => {
  try { return runner.progress?.() ?? new Map(); } catch { return new Map(); }
};

/**
 * `skulkr scour …`; each line it prints goes to `say`. With `fleet`, its jobs go through `runner` as the config
 * says; without, they run on this machine as `localScourConfigOf` says.
 */
export const saturateCommand = async (cfgIn, runner, root, argv, say = (line) => console.log(line), { fleet = true, env = process.env } = {}) => {
  // The rename table lives under the root, and readers with no root at hand (tiers) find it through `cfg.root`.
  const cfg0 = cfgIn.root ? cfgIn : { ...cfgIn, root };
  const former = queueSpellingOf(argv, SATURATE_FLAGS.values);
  if (former) console.error(`skulkr: this is now \`skulkr ${former}\``);
  const args = saturateArgsOf(cfg0, queueArgvOf(argv, SATURATE_FLAGS.values));
  const placed = !fleet ? localScourConfigOf(cfg0, { ...args, drain: isDrain(args) }, env) : args.metered ? { ...cfg0, quota: { ...cfg0.quota, guard: false } } : cfg0;
  const cfg = args.matcher ? withMatcher(placed, args.matcher) : placed;
  requireLedgerMatcher(cfg);
  if (!args.words[0]) throw new Error(SATURATE_USAGE);
  moveFormerScourState(cfg);
  // `guide`, its name until 2026-12-08, still drives: live landings, briefs and sessions run it.
  if (args.words[0] === 'guide') args.words[0] = 'drive';
  if (args.words[0] === 'rename') return renameCommand(cfg, root, args.words.slice(1), args, say);
  // Before the check, since a name may need changing for a rename to go through.
  if (args.words[0] === 'name') return nameCommand(cfg, root, args.words.slice(1), args, say);
  requireRenamed(cfg, root, formerIdsIn(cfg, root));
  if (args.words[0] === 'drive' && args.words[1] === 'commit') {
    const [area] = withAreaIds(cfg, root, args.words.slice(2, 3));
    return scourGuide(cfg, runner, root, ['commit', area, ...args.words.slice(3)], args, say, env);
  }
  // A guided session's `say` and `ask` text is prose, not area names.
  const [first, ...rest] = args.words[0] === 'drive' && ['say', 'ask'].includes(args.words[2]) ? [...withAreaIds(cfg, root, args.words.slice(0, 2)), ...args.words.slice(2)] : withAreaIds(cfg, root, args.words);
  if (first === 'experiment') return experimentCommand(cfg, rest, args, say);
  tagFixRunFor(cfg, first, rest, args);
  if (first === 'drive') return scourGuide(fleet ? cfg : { ...cfg, runner: 'local' }, runner, root, rest, args, say, env);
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
    // An area triage has yet to read waits for it, and the triage drain is started for it where none is live.
    // Its answer stands for a minute, since it reads every area's ledger, fix runs and rulings (5 s on weasel's 85).
    const answers = new Map();
    const untriaged = (ids) => {
      const key = ids.join(' ');
      const was = answers.get(key);
      if (was && Date.now() - was.at < 60_000) return was.held;
      const held = heldForTriageIn(cfg, root, ids);
      if (held.size) startTriageWhenDue(cfg, root, stamped);
      answers.set(key, { at: Date.now(), held });
      return held;
    };
    return drainFixQueue(cfg, { lanes, refill, ready: args.ready, next, untriaged, settle: () => { settleRuledSpots(cfg, root, stamped); dropSpentFromFixQueue(cfg, root, stamped); queueRuledToFix(cfg, root, stamped); }, root, say: stamped });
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
        const drain = startDrainOf(cfg, root, 'fix', ['fix', 'drain']);
        say(drain.started ? `fix drain started (pid ${drain.pid})` : `fix drain live (pid ${drain.pid})`);
      }
    } else if (verb !== 'ls' && verb !== undefined) throw new Error(SATURATE_USAGE);
    const rows = fixQueueIn(cfg, withJobProgress(ledgerListOf(cfg, root), progressNow(runner)), undefined, rulingsUnder(cfg, root));
    for (const line of fixQueueLines(rows)) say(line);
    const kept = verb === 'drop' ? ids.filter((id) => rows.some((r) => r.area === id && !r.running)) : [];
    if (kept.length) say(`${kept.join(', ')} still ${kept.length === 1 ? 'lists' : 'list'}, with defects open to fix: \`skulkr tier <area> off\` keeps an area off the queue`);
    return rows;
  }
  if (first === 'lanes') return lanesCommand(cfg, rest, args, say);
  if (first === 'gates') return gatesCommand(cfg, rest, args, say);
  if (first === 'bump') return bumpCommand(cfg, root, rest, args, say);
  if (first === 'pause') return pauseCommand(cfg, rest, args, say, (kind) => liveScoursIn(cfg, kind));
  if (first === 'halt') {
    const ids = [...new Set(areaIdsFor(cfg, rest))];
    // A guided run has no batch after its one: halting it drops it.
    const guided = args.clear ? [] : ids.filter((id) => openGuidedRunOf(cfg, id));
    // A guided group's areas drop together, so one named after another may be gone already.
    for (const id of guided) if (openGuidedRunOf(cfg, id)) dropGuide(cfg, root, id, say);
    const others = ids.filter((id) => !guided.includes(id));
    return [...guided, ...(others.length || !guided.length ? haltCommand(cfg, others, args, say) : [])];
  }
  if (first === 'fix') {
    if (!rest[0]) throw new Error(SATURATE_USAGE);
    if (args.land && rest.length > 1) return landTogether(cfg, rest, { root, say });
    // A local fix run is the local runner's: its verify and its fixers' checks go to the fleet (`checksOnFleet`).
    const fixCfg = fleet ? cfg : { ...cfg, runner: 'local' };
    // Several areas pool into one fix run (`scourFixPool.mjs`).
    const fix = () => (rest.length > 1 ? scourFixPooled(fixCfg, runner, root, rest, args, say) : scourFix(fixCfg, runner, root, rest[0], args, say));
    if (args.dry) return fix();
    // A run that ends, landed or failed, may leave questions or design-sized defects: they go to triage unasked.
    try {
      return await fix();
    } finally {
      startTriageWhenDue(cfg, root, say);
    }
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
  if (first === 'symptoms') return symptomsCommand(cfg, root, rest, args, say);
  if (first === 'triage') return scourTriageCommand(cfg, root, rest, args, say);
  if (first === 'rule') {
    const [id, ...words] = rest;
    const ruling = words.at(-1);
    const ids = words.slice(0, -1);
    const ledger = id ? ledgerOf(cfg, id) : null;
    const runs = fixRunsIn(cfg);
    if (!id) {
      const questions = questionsIn(ledgerListOf(cfg, root, runs), askListIn(cfg, root));
      for (const line of questionLines(questions)) say(line);
      const unread = unreadSymptomsLine(unreadSymptomsIn(cfg, root));
      if (unread) say(unread);
      if (questions.length || unread) say(TRIAGE_POINTER);
      return undefined;
    }
    if (!ledger) throw new Error(`${id} has no scour ledger`);
    if (!words.length) {
      // The same list bare `scour rule`, the Questions page, and the header read, so the four agree.
      for (const line of questionLines(questionsIn(ledgerListOf(cfg, root, runs), askListIn(cfg, root)), ledger.area)) say(line);
      return undefined;
    }
    if (!ids.length) throw new Error(SATURATE_USAGE);
    // A cause's id rules on all its symptoms.
    const ruled = ruleDefects(cfg, root, ledger, withSymptoms(ids, rulingsOn(ledger, rulingsUnder(cfg, root))), ruling, { why: args.why, where: args.in }, say);
    settleRuledSpots(cfg, root, say);
    dropSpentFromFixQueue(cfg, root, say);
    queueRuledToFix(cfg, root, say);
    return ruled;
  }
  if (first === 'land' && args.hand) {
    if (rest.length || args.all) throw new Error(SATURATE_USAGE);
    say(await recordHandLandings(cfg, root, { dry: args.dry }, say));
    return [];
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
    const runs = fixRunsIn(cfg);
    const read = ledgerListOf(cfg, root, runs);
    const list = args.json ? withJobProgress(read, read.some((l) => l.running?.jobs.length) ? progressNow(runner) : new Map()) : read;
    if (args.json) {
      const queue = scourQueueIn(cfg, root, list, runs);
      const areaLines = areaLinesAt(cfg, root, cfg.git.main);
      const areaCode = areaCodeAt(cfg, root, cfg.git.main);
      const landings = landingsIn(cfg, list, runs);
      markLandings(list, landings, runs);
      clearStaleLocks(cfg);
      const rulings = rulingsUnder(cfg, root);
      const triageWorks = triageQueueWorksIn(cfg, root, { runs, rulings });
      const triageQueue = triageQueueIn(cfg, root, { works: triageWorks });
      const ejected = ejectedListedIn(cfg, list, runs, rulings);
      const unread = new Set([...triageWorks.values()].flatMap((w) => w.unread.map((d) => `${w.ledger.area} ${d.id}`)));
      const triageAsk = askListIn(cfg, root, rulings);
      const questions = questionsIn(list, triageAsk);
      const buckets = defectBucketsOf(list, { unread, ejected: new Set(ejected.map((e) => `${e.area} ${e.id}`)), asked: new Set(questions.map((q) => `${q.area} ${q.id}`)) });
      const untriaged = new Map(triageQueue.map((r) => [r.area, r.unread]));
      const fixQueue = fixQueueIn(cfg, list, runs, rulings).map((r) => ({ ...r, untriaged: r.running ? 0 : untriaged.get(r.area) ?? 0 }));
      const handFixes = withBatchSizes(handFixesIn(cfg, root), fixQueue);
      const ids = [...new Set([...Object.keys(areaLines), ...list.map((l) => l.id)])];
      const renames = renamesIn(cfg, root);
      const tiers = servedTiersIn(tierRulesOf(cfg), ids, renames);
      say(JSON.stringify({ ledgers: withFixedEver(list).map((l) => ({ ...l, code: areaCode[l.id] ?? null })), totals: { ...defectTotalsOf(list), buckets }, queue: queue.ids, planned: queue.planned, delveCut: queue.cut, subareas: subareasAt(cfg, root, cfg.git.main), areaLines, areaCode, codeLines: projectCodeLinesAt(cfg, root, cfg.git.main), tiers, areaTargets: areaTargetsAt(cfg, root, cfg.git.main), fixQueue, history: scourHistoryIn(cfg, list, runs, ledgerOf, handFixes, rulings, root), landings, waiting: waitingBranchesIn(cfg, root, list, runs, landings), guided: guidedListIn(cfg, root, runs, list, rulings), bumps: bumpsOf(cfg), handFixes, ejected, fixDrain: liveDrainOf(cfg, 'fix'), delveDrain: liveDelveDrainOf(cfg), splitQueue: splitQueueIn(cfg, root, runs), splitDrain: liveSplitDrainOf(cfg), triageQueue, triageAsk, questions, triageUsd: triageSpendOf(cfg), triageDrain: liveTriageDrainOf(cfg), computedIds: computedIdsFor(renames, ids), formerIds: formerIdsIn(cfg, root), account: accountLabelFor(accountOf(cfg).configDir), commitUrl: commitUrlIn(root), asOf: new Date().toISOString() }));
    } else {
      for (const line of ledgerListLines(list)) say(line);
    }
    return list;
  }
  if (first === 'report') {
    const ledger = rest[0] && ledgerOf(cfg, rest[0]);
    if (!ledger) throw new Error(rest[0] ? `${rest[0]} has no saturation ledger` : SATURATE_USAGE);
    say(`wrote ${writeReport(cfg, rest[0], ledger, scourRuleOf(cfg, root, args))}`);
    return ledger;
  }
  if (first === 'scan') {
    if (rest.length !== 1) throw new Error(SATURATE_USAGE);
    // Its jobs' checks go to the fleet, as a local fix run's do.
    return scourScan(fleet ? cfg : { ...cfg, runner: 'local' }, runner, root, rest[0], args, say);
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
    if (rest.length) throw new Error('scour delve drain takes no areas: it delves those above the delve queue\'s cut');
    return drainDelveCut(cfg, { root, say: withStamps(say) });
  }
  if (first === 'run') return scourRun(cfg, runner, root, { ...args, words: rest }, say);
  if (first === 'new') return delveNewCommand(cfg, root, args, say);
  if (first === 'cut') return scourCutCommand(cfg, root, rest, args, say);
  if (first === 'split') return scourSplitCommand(cfg, root, rest, args, say);
  if (first === 'carry' && args.closed) return scourCarryClosedCommand(cfg, root, say);
  if (first === 'carry') return scourCarryCommand(cfg, root, rest, say);
  if (first === 'prune') {
    if (rest.length) throw new Error('scour prune takes no areas: it prunes every fix run landed `saturate.pruneDays` ago or more');
    return scourPruneCommand(cfg, { dry: args.dry }, say);
  }
  if (first === 'unsight') return scourUnsightCommand(cfg, root, rest, { dry: args.dry }, say);
  if (first === 'why') return scourWhyCommand(cfg, root, rest, args.at, say);
  if (first === 'areas') return scourAreasCommand(cfg, root, rest, args, say);
  if (first === 'fold') {
    if (!rest[0]) throw new Error(SATURATE_USAGE);
    return foldReports(cfg, runner, root, rest[0], args, say);
  }
  if (first === 'delve' && !rest[0]) throw new Error(SATURATE_USAGE);
  if (args.force && args.passes === undefined) throw new Error('scour delve --force runs the passes asked whatever the stop gates say, so it needs --passes N');
  // A delve may find design-sized defects, which await a ruling: they go to triage unasked.
  try {
    return await saturateArea(cfg, runner, root, first === 'delve' ? rest[0] : first, args, say);
  } finally {
    if (!args.dry) startTriageWhenDue(cfg, root, say);
  }
};
