/**
 * `skulkr scour fix <area>`: a fix run over one ledger's defects (docs/scour.md "Building the fix stage"). Triage
 * batches them (`scourFixPlan.mjs`); each batch goes to a round's fixer job, verified and repaired as a round's is, and
 * its commits land on a branch of their own, `scour<N>-<area>-b<k>`. Batches stack (`scourFixBase.mjs`): each is fixed
 * on the tip of the last one that applied and verified, so the area's newest branch holds all its fixes. The run then
 * lands that branch on `main` (`scourLand.mjs`), or with `--ready` leaves it for the repository's own batching.
 * The registry closes the defects a fix run fixed from its landed fix records (`registryFixes.mjs`).
 */
import { requireUnsandboxed } from './agentSandbox.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixInto } from './area.mjs';
import { agentFor } from './agent/index.mjs';
import { stageIn } from './jobs.mjs';
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import { onStopSignal } from './scourTeardown.mjs';
import { JOB_IN } from './config.mjs';
import { readJson } from './json.mjs';
import { areaOf, areasOfRun, claimRunIn, setRunStage, writeRunRecord } from './fixRun.mjs';
import { freezeCommitOf, ledgerDirOf, ledgerOf, showAccount, withLedgerHeld } from './ledger.mjs';
import { loggingSay } from './delveLive.mjs';
import { localFixOf } from './args.mjs';
import { createSaturateContext } from './saturateJobs.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { stackBranchFor } from './scourFixBase.mjs';
import { createRepairLayer } from './scourFixLay.mjs';
import { clearedAndCausesIn, rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { VERDICTS, fixRunsIn, scourVerdictsOf } from './scourFixStatus.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { landFixBranch } from './scourLand.mjs';
import { redGateFor, repairRedLanding } from './scourReland.mjs';
import { refusalText, refusesLanding, verifyGuidedBatchRetried } from './scourGuideVerify.mjs';
import { queueAreaToFix, settleSpotFix } from './scourSpot.mjs';
import { moveLedgerAfterFix } from './scourMove.mjs';
import { NOT_LAUNCHED_EXIT, dropFromFixQueue, openTestFor } from './scourFixQueue.mjs';
import { revertedDefectsOf, trailerFixesOf, withLandingRead, withTrailersRead, withRevertsRead } from './scourReverts.mjs';
import { holdsChanges, landed, landingOf } from './scourCycles.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { HALTED, isHalted } from './scourHalt.mjs';
import { waitWhilePaused } from './scourPause.mjs';
import { localCfg } from './account.mjs';
import { waitForQuota } from './quotaGate.mjs';
import { LOCAL, quotaNodeOf } from './quotaStore.mjs';
import { BATCH_MAX, SIZE_LIMIT, fixPlanFor, fixPlanLines, filesOf } from './scourFixPlan.mjs';
import { requireAreaFilesAt } from './scourAreas.mjs';
import { pruneFixRunsQuietly } from './scourPrune.mjs';
import { readCausesWhenDue } from './causesDue.mjs';
import { verifiesOnce, verifyRunOnce } from './scourFixVerify.mjs';
import { isPooled, ownOf, poolFindingsMarkdown, poolHooksOf, poolSource, poolSharesOf, poolVerdictsOf, pooledIdOf } from './scourFixPool.mjs';


/** Claims the next fix run (`claimRunIn`'s): its number and directory. */
export const claimFixRunIn = (cfg) => claimRunIn(cfg, 'fix');

/** One defect as a findings file has it, headed at `level` by its ledger id; a symptom under its cause leaves the
 *  direction to the cause's own entry. */
const findingLines = (d, level) => [
  `${level} [${d.id}] ${d.claim}`,
  `- where: ${d.where}`,
  ...(d.severity ? [`- severity: ${d.severity}`] : []),
  ...(d.scenario ? [`- scenario: ${d.scenario}`] : []),
  ...(d.cause ? [`- cause: ${d.cause}`] : []),
  ...(d.fix?.length ? [`- a fix would touch: ${d.fix.join(', ')}`] : []),
  ...(d.size ? [`- size: ${d.size}`] : []),
  ...(d.direction && level === '##' ? [`- cleared to fix, the ruling's direction: ${d.direction}`] : []),
  ...(d.confidence ? [`- confidence: ${d.confidence}`] : []),
  `- seen in ${d.sightings.length} review${d.sightings.length === 1 ? '' : 's'}${d.recurrent ? ' (recurrent: most reviews find it)' : ''}`,
  ...(d.recurred?.length ? [
    '- recurs: reads like these defects, each already fixed in this code, oldest first. The match is a model\'s, so check it:',
    ...d.recurred.map((r) => `  - [${r.id}] ${r.claim} (${r.where})`),
  ] : []),
  '',
];

/** A cause's entry: its symptoms in this batch, the ruling's direction, and that it is one change. */
const causeLines = (cause, symptoms) => {
  const elsewhere = cause.ids.filter((id) => !symptoms.some((d) => d.id === id));
  return [
    `## [${cause.id}] one fix for ${symptoms.length} symptoms of one cause: ${symptoms.map((d) => `[${d.id}]`).join(' ')}`,
    `- cleared to fix, the ruling's direction: ${cause.why}`,
    ...(elsewhere.length ? [`- other symptoms of it, not to fix here (closed, or out with another fixer): ${elsewhere.join(', ')}`] : []),
    '- Make the one change at the cause, not one per symptom. Then check it against every symptom below, each on its own: the grouping is a judgment, and one of them may have a cause of its own, to be fixed separately.',
    '- Commit it once, its trailer naming every symptom it fixes. Report a verdict line for each symptom, led by that symptom\'s own id; none for the cause. N counts the symptoms.',
    '',
    ...symptoms.flatMap((d) => findingLines(d, '###')),
  ];
};

/** The defects a batch's fixer is handed, as a findings file, each headed by its ledger id: the symptoms of one cause
 *  (`oneFix`) under one entry for it, where at least two of them are here. */
export const scourFindingsMarkdown = (defects) => [...Map.groupBy(defects, (d) => d.oneFix?.id ?? d.id).values()]
  .flatMap((ds) => [(ds.length > 1 ? causeLines(ds[0].oneFix, ds) : findingLines(ds[0], '##')).join('\n')]).join('\n');

/** What the fixer's brief says its findings are. */
export const scourSource = (id, commit, at, ledgerCommit, n) => [
  `No round's reviewers ran here. These ${n} defects come from this area's saturation ledger: many blind`,
  `reviews of it at ${ledgerCommit.slice(0, 10)}, folded into distinct defects. They are in \`${JOB_IN}/${id}/scour.md\`,`,
  `each headed by its id in brackets. You are at ${commit.slice(0, 10)}, ${at}, and the code may have`,
  'changed since the ledger: check each still applies first (`not a defect (no longer applies)` when it is gone).',
  'Lead each verdict line with its id in brackets, `[D7]`, and give `scour` as where it came from. They count in N.',
  'After any verdict but `fixed`, say why in a sentence or two on the same line: it is kept as the reason.',
  'End each commit message with a trailer naming the defects it fixes, `Defect: D7`, or `Defect: D3, D7` for one',
  'commit covering several; a commit fixing none, such as a lint fix, takes no trailer.',
].join('\n');

/**
 * One batch of exactly the defects `ids` names, taken from `plan`'s batches with their files, numbered as the first
 * one's batch: to send again the defects a batch left unfixed. Throws for an id no batch holds.
 */
/** The defect ids a `--defects D1,D2,…` value names. */
const defectIdsOf = (value) => String(value).split(',').map((x) => x.trim()).filter(Boolean);

/** The most defects a batch holds: `--size`'s whole number from 1 to `SIZE_LIMIT`, else `BATCH_MAX`. */
export const fixSizeOf = (value) => {
  if (value === undefined) return BATCH_MAX;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > SIZE_LIMIT) throw new Error(`--size wants a whole number of defects from 1 to ${SIZE_LIMIT}, not ${value}`);
  return n;
};

export const defectsBatchOf = (plan, ids) => {
  if (ids.length > SIZE_LIMIT) {
    const cut = plan.batches.map((b) => `${b.n}: ${b.defects.map((d) => d.id).join(',')}`).join('; ');
    throw new Error(`--defects names ${ids.length} defects; a batch holds at most ${SIZE_LIMIT}. Send them as the plan's batches (--batch k)${cut ? `: ${cut}` : ''}`);
  }
  const all = plan.batches.flatMap((b) => b.defects.map((d) => ({ d, n: b.n })));
  const picked = ids.map((id) => all.find((x) => x.d.id === id) ?? (() => { throw new Error(`no batch holds ${id}`); })());
  return { n: picked[0].n, defects: picked.map((x) => x.d), files: [...new Set(picked.flatMap((x) => x.d.files ?? []))] };
};

/** `branch` made at `commit` in `root` with `mbox` applied by `git am`; answers whether it applied. */
const branchWith = (root, branch, commit, mbox) => {
  const tree = addWorktree(root, `${branch}-am`, commit, branch);
  try {
    gitIn(tree)('am', '--3way', mbox);
    return true;
  } catch {
    try { gitIn(tree)('am', '--abort'); } catch { /* nothing to abort */ }
    return false;
  } finally {
    removeWorktree(root, tree);
  }
};

/**
 * `skulkr scour fix <area> [--dry] [--batch k,…] [--defects D1,…] [--size N] [--on <ref>]`: the plan with `--dry`, else every batch
 * (those listed, one of exactly the defects named, or with `--size` those defects planned at most N to a batch) through a fixer, one at a time, from `--on`'s tip, else the
 * area's newest fix branch (`stackBranchFor`), else `main`'s.
 * Answers the run's record.
 */
export const scourFix = async (cfg, runner, root, id, args, say) => {
  requireUnsandboxed(runner, `scour fix ${id}`);
  if (!args.spot) return fixArea(cfg, runner, root, id, args, say);
  if (args.defects === undefined || defectIdsOf(args.defects).length !== 1) throw new Error('--spot fixes one defect: give --defects D<n>');
  try {
    return await fixArea(cfg, runner, root, id, args, say);
  } catch (e) {
    queueAreaToFix(cfg, id, `the spot fix of ${args.defects} failed: ${e.message}`, say, String(args.defects));
    throw e;
  }
};

/**
 * `skulkr scour fix <area> <area>… [--dry] [--size N]`: one fix run over several areas' open defects, one fixer and one
 * branch, as the fix queue's drain pools small areas (`scourFixPool.mjs`, docs/scour.md "Pooled fix runs"). Each area
 * gives what its own run would plan (`fixBatchesFor`), all in one batch; an area with an unlanded fix branch is refused,
 * since one shared branch cannot stack on it. Answers the run's record, or with `--dry` each area's plan.
 */
export const scourFixPooled = async (cfg, runner, root, ids, args, say) => {
  requireUnsandboxed(runner, `scour fix ${ids.join(' ')}`);
  if (args.defects !== undefined || args.batch !== undefined || args.spot || args.on !== undefined) throw new Error('--defects, --batch, --spot and --on take one area; a pooled fix run takes every planned defect of each');
  const twice = ids.filter((a, i) => ids.indexOf(a) !== i);
  if (twice.length) throw new Error(`named twice: ${[...new Set(twice)].join(', ')}`);
  const runs = fixRunsIn(cfg);
  const parts = ids.map((id) => {
    const ledger = ledgerOf(cfg, id);
    if (!ledger) throw new Error(`${id} has no scour ledger`);
    if (!args.dry) requireAreaFilesAt(cfg, root, id);
    const stacked = stackBranchFor(cfg, root, id, runs);
    if (stacked && !args.dry) throw new Error(`${id} has an unlanded fix branch, ${stacked}; land it (\`skulkr scour fix ${id} --land\`) before pooling ${id}`);
    const { plan, batches } = fixBatchesFor(cfg, root, id, ledger, { size: args.size });
    return { id, ledger, plan, defects: batches.flatMap((b) => b.defects) };
  });
  if (args.dry) {
    for (const p of parts) for (const line of fixPlanLines(p.id, p.plan)) say(line);
    say(`pooled: ${parts.reduce((k, p) => k + p.defects.length, 0)} defects over ${parts.length} areas in one batch`);
    return { plans: parts.map((p) => ({ area: p.id, plan: p.plan })) };
  }
  const empty = parts.filter((p) => !p.defects.length).map((p) => p.id);
  if (empty.length) throw new Error(`nothing to fix in ${empty.join(', ')}; pool only areas with defects to fix`);
  const total = parts.reduce((k, p) => k + p.defects.length, 0);
  if (total > SIZE_LIMIT) throw new Error(`these areas hold ${total} defects to fix; a pooled batch holds at most ${SIZE_LIMIT}`);
  const { n, runDir } = claimFixRunIn(cfg);
  // The run takes each area's open defects, so their queued places are spent.
  dropFromFixQueue(cfg, ids);
  const batch = {
    n: 1, defects: parts.flatMap((p) => p.defects), files: [...new Set(parts.flatMap((p) => p.defects.flatMap((d) => d.files ?? [])))].sort(),
    parts: parts.map((p) => ({ area: p.id, defects: p.defects })),
  };
  const pool = parts.map((p) => ({ id: p.id, ledger: p.ledger }));
  const [lead, ...others] = parts;
  for (const p of others) loggingSay(cfg, p.id, () => {})(`scour fix ${n}: pooled with ${ids.filter((x) => x !== p.id).join(', ')}, through ${lead.id}'s log: ${p.defects.map((d) => d.id).join(' ')}`);
  // Held as a delve holds it, each area, so the Scour page shows the run live and no delve starts on a ledger meanwhile.
  // `pool` says whose job the shared batch is and all it holds, since the run's record says neither until the batch ends.
  const poolIds = parts.flatMap((p) => p.defects.map((d) => pooledIdOf(p.id, d.id)));
  const about = (p) => ({ does: 'fix', max: 1, jobs: `fix-${n}`, batches: [{ n: 1, ids: p.defects.map((d) => d.id), pool: { run: n, lead: lead.id, ids: poolIds } }] });
  const work = () => withLedgerHeld(cfg, lead.id, { about: about(lead) }, () => fixBatches(cfg, runner, root, lead.id, lead.ledger, [batch], n, runDir, args, loggingSay(cfg, lead.id, say), null, true, null, pool));
  return others.reduceRight((next, p) => () => withLedgerHeld(cfg, p.id, { about: about(p) }, next), work)();
};

/** What a fix run on ledger `id` would take with `args` (`--size`, `--defects`, `--batch`): the plan, and the batches it
 *  sends, empty when there is nothing to fix or with `--dry`. Throws for a defect or batch the plan does not hold. */
export const fixBatchesFor = (cfg, root, id, ledger, args) => {
  const registry = registryLinesOf(ledger, registeredIn(cfg, root));
  // The queue's test: settled by a fix run, fixed in the registry, or dismissed or filed by a ruling, none goes to a
  // fixer again unless a later ruling sends it back.
  const rulings = rulingsUnder(cfg, root);
  const isOpen = openTestFor(ledger, fixRunsIn(cfg), registry, rulings);
  const size = fixSizeOf(args.size);
  const planned = clearedAndCausesIn(rulingsOn(ledger, rulings));
  // Naming one symptom takes the open ones of its cause along: one fix is never split between fixers.
  const withCauses = (ids) => {
    const fellows = ids.flatMap((d) => planned.causes.get(d)?.ids ?? []);
    const takes = new Set(ledger.defects.filter((d) => fellows.includes(d.id) && isOpen(d)).map((d) => d.id));
    return [...new Set([...ids, ...takes])];
  };
  // With `--size`, `--defects` names what to plan rather than one batch to send: half an area at one size.
  const named = args.size !== undefined && args.defects !== undefined ? withCauses(defectIdsOf(args.defects)) : null;
  const open = (d) => isOpen(d) && (!named || named.includes(d.id));
  const plan = fixPlanFor(ledger, { open, recurrent: cfg.saturate.recurrent, size, ...planned });
  if (named) {
    const batched = new Set(plan.batches.flatMap((b) => b.defects.map((d) => d.id)));
    const missing = named.filter((d) => !batched.has(d));
    if (missing.length) throw new Error(`${id} has no open defect ${missing.join(', ')} to fix`);
  }
  if (args.dry) return { plan, batches: [] };
  if (args.batch !== undefined && args.defects !== undefined) throw new Error('give --batch or --defects, not both');
  const wanted = args.batch === undefined ? null : new Set(String(args.batch).split(',').map(Number));
  const batches = args.defects !== undefined && !named ? [defectsBatchOf(plan, withCauses(defectIdsOf(args.defects)))]
    : wanted ? plan.batches.filter((b) => wanted.has(b.n)) : plan.batches;
  if (batches.length === 0 && wanted) throw new Error(`${id} has no batch ${args.batch}`);
  return { plan, batches };
};

/** {@link scourFix} itself; with `--spot`, its one defect settled after the landing (`scourSpot.mjs`). */
const fixArea = async (cfg, runner, root, id, args, say) => {
  const ledger = ledgerOf(cfg, id);
  if (!ledger) throw new Error(`${id} has no scour ledger`);
  if (args.land && !args.dry) return relandFix(cfg, runner, root, id, args, say);
  if (!args.dry) requireAreaFilesAt(cfg, root, id);
  const { plan, batches } = fixBatchesFor(cfg, root, id, ledger, args);
  if (args.dry) {
    for (const line of fixPlanLines(id, plan)) say(line);
    return { plan };
  }
  if (batches.length === 0) {
    say(`${id}: nothing to fix${plan.ask.length ? `; ${plan.ask.length} design-sized defect${plan.ask.length === 1 ? '' : 's'} to ask (${plan.ask.map((d) => d.id).join(', ')}), for \`skulkr scour rule\`` : ''}`);
    return { plan };
  }
  const { n, runDir } = claimFixRunIn(cfg);
  // The run takes the area's open defects, so a queued place for it, from a drain or by hand, is spent.
  if (!args.spot) dropFromFixQueue(cfg, [id]);
  // Held as a delve holds it, so the Scour page shows the run live and no delve starts on the ledger meanwhile.
  return withLedgerHeld(cfg, id, { about: { does: 'fix', ...(args.spot ? { spot: true } : {}), max: batches.length, jobs: `fix-${n}`, batches: batches.map((b) => ({ n: b.n, ids: b.defects.map((d) => d.id) })) } }, () => fixBatches(cfg, runner, root, id, ledger, batches, n, runDir, args, loggingSay(cfg, id, say)));
};

/**
 * `skulkr scour fix <area> --land`: lands the area's newest fix branch with no fixing, as its run would have, for a
 * run whose landing crashed or was stopped. The landing is that run's: its directory, its record, its number.
 */
const relandFix = (cfg, runner, root, id, args, say) => {
  if (args.ready || args.batch !== undefined || args.defects !== undefined || args.on !== undefined) throw new Error('--land takes no other fix flag');
  const runs = fixRunsIn(cfg);
  const newest = stackBranchFor(cfg, root, id, runs);
  if (!newest) throw new Error(`${id} has no unlanded fix branch`);
  const run = runs.find((r) => areasOfRun(r).some((a) => a.area === id && a.batches.some((b) => b.branch === newest)));
  if (!run) throw new Error(`no fix run on record made ${newest}`);
  // A group's branch carries every area's fixes, so only the group's own landing records and releases them all.
  if (areasOfRun(run).length > 1 && !isPooled(run.record)) throw new Error(`${newest} is guided group fix ${run.n}'s; \`skulkr scour drive ${run.n} --land\` lands every area of it`);
  // A pooled run lands through its first area, as it did, every other area held meanwhile and landing with it.
  if (areasOfRun(run).length > 1) {
    const [lead, ...others] = areasOfRun(run).map((a) => a.area);
    const land = () => landFixRun(cfg, runner, root, lead, { n: run.n, dir: run.dir }, args, say, { again: true });
    return others.reduceRight((work, a) => () => withLedgerHeld(cfg, a, { about: { does: 'fix', max: 1, jobs: `fix-${run.n}`, landing: true } }, work), land)();
  }
  const own = areasOfRun(run).find((a) => a.area === id);
  return landFixRun(cfg, runner, root, id, { n: own.run, dir: own.dir }, args, say, { again: true });
};

/** Lands fix run `run`'s branches (`fixRunsIn`'s entry) as its own landing, with no fixing: its directory, its record,
 *  its number. `again` marks the record relanded, for a landing that crashed or was stopped before. `group`, a guided
 *  group's other members (`scourGuideGroup.mjs`): `lanes` land in the same batch, `verified(record)` hears a verify
 *  that let the landing start, `landed(record)` a landing that landed, and `ended(record)` the end, landed or not. */
export const landFixRun = (cfg, runner, root, id, run, args, say, { again = false, group = null } = {}) => {
  const seed = JSON.parse(readFileSync(join(run.dir, 'record.json'), 'utf8'));
  return withLedgerHeld(cfg, id, { about: { does: 'fix', max: areaOf(seed, id).batches.length, jobs: `fix-${run.n}`, landing: true, ...(seed.guided ? { guided: true } : {}) } },
    () => fixBatches(cfg, runner, root, id, ledgerOf(cfg, id), [], run.n, run.dir, args, loggingSay(cfg, id, say), seed, again, group));
};

/**
 * `tip` with `main` merged in, in the run's frozen tree `frozen`, where `main` has moved past it and merges without a
 * conflict, so a batch stacked on an earlier one fixes, and is verified, on what `main` holds now rather than a tree
 * missing its fixes since (weasel's fix 768, 2026-12-19: batch 2 started on batch 1's tip, cut 12 s before `main` fixed
 * a test, and failed that test again). Answers the commit the batch starts on: the merge, or `tip` as it was.
 */
export const withMainMerged = (frozen, main, tip) => {
  const git = gitIn(frozen);
  try {
    git('merge-base', '--is-ancestor', main, tip);
    return tip;
  } catch { /* main moved past tip */ }
  git('checkout', '--quiet', '--detach', tip);
  try {
    git('merge', '--quiet', '--no-verify', '--no-edit', '-m', `Merge ${main} into the fix run's tree`, main);
    return git('rev-parse', 'HEAD');
  } catch {
    try { git('merge', '--abort'); } catch { /* nothing to abort */ }
    return tip;
  }
};

/** Moves the run's frozen tree to `tip`, and its jobs with it: what they sync from, check against, and are told. */
const moveTo = (ctx, tip, base) => {
  gitIn(ctx.frozen)('checkout', '--quiet', '--detach', tip);
  Object.assign(ctx, { commit: tip, base, frozenTree: gitIn(ctx.frozen)('rev-parse', 'HEAD^{tree}') });
};

/** Fix run `n`'s `batches` of ledger `id`, one at a time, recorded in `runDir`, then its landing. `seed` is the run's
 *  record when `--land` lands an earlier run's branch, which this run then keeps instead of starting one. `pool`, a
 *  pooled run's areas (`[{ id, ledger }]`, `id` first; `scourFixPool.mjs`), makes its one batch's `parts` theirs. */
const fixBatches = async (cfg, runner, root, id, ledger, batches, n, runDir, args, say, seed = null, again = true, group = null, pool = null) => {
  const reverify = { reverify: seed?.guided ? n : null };
  const stacked = args.on === undefined ? stackBranchFor(cfg, root, id, fixRunsIn(cfg), reverify) : null;
  const on = args.on ?? stacked ?? cfg.git.main;
  const commit = freezeCommitOf(cfg, root, on);
  const git = gitIn(root);
  const frozen = addWorktree(root, `${cfg.naming.prefix}-scour-fix${n}`, commit);
  const record = seed ? { ...seed, ...(again ? { relanded: new Date().toISOString() } : {}) }
    : { run: n, areas: pool ? pool.map((m) => ({ area: m.id, ledgerCommit: m.ledger.commit, size: fixSizeOf(args.size), batches: [] })) : [{ area: id, ledgerCommit: ledger.commit, size: fixSizeOf(args.size), batches: [] }],
      commit, on, ...(pool ? { pooled: true } : {}), ...(args.spot ? { spot: true } : {}), started: new Date().toISOString() };
  const keep = (r = record) => writeRunRecord(runDir, r);
  const setStage = (stage) => setRunStage(cfg, n, stage);
  const baseOf = (tip) => {
    try { return git('merge-base', tip, `${cfg.git.remote}/${cfg.git.main}`); } catch { return tip; /* no remote */ }
  };
  const tipOf = (ref) => (ref === cfg.git.main ? `\`${ref}\`'s tip` : `the tip of \`${ref}\``);
  const offSignal = onStopSignal(() => {
    removeWorktree(root, frozen);
    keep({ ...record, finished: new Date().toISOString(), stopped: true });
    setStage(landed(record.landing) ? 'landed' : 'ended');
  });
  // A `--land` starts its landing over whatever stage the earlier attempt left, so it reads live, not `ended` or a dead
  // landing's `combining`.
  if (seed) setRunStage(cfg, n, 'verifying', { anew: true });
  // A pooled run's landing takes its other areas along (`poolHooksOf`), set once its branch is known.
  let hooks = group;
  try {
    const ctx = {
      ...createSaturateContext({ cfg, runner, frozen, base: baseOf(commit), commit, area: id, say }),
      root, round: `scour fix ${n}`, nightDir: runDir, date: record.started.slice(0, 10),
      frozenTree: git('rev-parse', `${commit}^{tree}`),
      identity: Object.fromEntries(['NAME', 'EMAIL'].flatMap((k) => {
        const v = git('config', `user.${k.toLowerCase()}`);
        return [[`GIT_AUTHOR_${k}`, v], [`GIT_COMMITTER_${k}`, v]];
      })),
      onAccount: (dir) => showAccount(cfg, pool ? pool.map((m) => m.id) : [id], dir),
      localFix: localFixOf(cfg, { localFix: Boolean(args.localFix) }),
      total: { fix: batches.length },
      halted: () => isHalted(cfg, id),
      haltWatches: [{ dir: ledgerDirOf(cfg, id), names: ['halt.json'] }],
      progress: (kind, msg, total) => say(`${kind} ${msg}${total ? ` (of ${total})` : ''}`),
      layRepair: createRepairLayer(cfg, frozen),
      setStage,
      // Several batches stack unverified and are verified together once the last is fixed (`scourFixVerify.mjs`).
      verifyLater: verifiesOnce(cfg, batches),
    };
    const why = stacked ? ', the area\'s newest fix branch' : '';
    say(`scour fix ${n} on ${pool ? pool.map((m) => m.id).join(', ') : id} at ${commit.slice(0, 10)}, ${tipOf(on)}${why} (ledger at ${ledger.commit.slice(0, 10)}): ${seed ? 'landing only' : `${batches.length} batches`}`);
    let at = on;
    for (const b of batches) {
      // Paused (`scourPause.mjs`), it holds before its next batch; a halt meanwhile ends it.
      await waitWhilePaused(cfg, 'fix', { say, label: `scour fix ${n}`, until: () => isHalted(cfg, id), watches: [{ dir: ledgerDirOf(cfg, id), names: ['halt.json'] }] });
      const spends = localCfg(cfg, ctx.localFix);
      await waitForQuota(spends, agentFor(cfg, 'fix'), { node: ctx.localFix ? LOCAL : quotaNodeOf(cfg, runner), say, label: `scour fix ${n}`, until: ctx.halted, watches: ctx.haltWatches, probing: false });
      // Asked to end after its current batch: what is fixed still lands, and the rest stay open.
      const halt = () => {
        record.halted = true;
        keep();
        say(`scour fix ${n}: ${HALTED}; ${batches.length - areaOf(record, id).batches.length} of its ${batches.length} batches not started`);
      };
      if (isHalted(cfg, id)) {
        halt();
        break;
      }
      const stacked = git('rev-parse', `${at}^{commit}`);
      const tip = at === cfg.git.main ? stacked : withMainMerged(frozen, cfg.git.main, stacked);
      if (tip !== stacked) {
        say(`batch ${b.n}: merged ${cfg.git.main} at ${git('rev-parse', '--short=10', cfg.git.main)} into the tip of \`${at}\`, which it had moved past`);
        // What the tree failed before the merge says nothing of the merged one.
        ctx.baseline = new Map();
      }
      if (tip !== ctx.commit) moveTo(ctx, tip, baseOf(tip));
      const area = { id: `${id}~b${b.n}`, files: [...new Set([...(pool ? pool.flatMap((m) => m.ledger.files) : ledger.files), ...b.files])] };
      const inDir = stageIn(ctx, area);
      writeFileSync(join(inDir, 'scour.md'), pool ? poolFindingsMarkdown(b.parts, scourFindingsMarkdown) : scourFindingsMarkdown(b.defects));
      const dir = join(runDir, 'batches', `b${b.n}`);
      mkdirSync(dir, { recursive: true });
      say(`batch ${b.n}: ${b.defects.length} defects (${b.defects.map((d) => d.id).join(' ')}) over ${b.files.length} files, on ${tipOf(at)}`);
      const source = pool ? poolSource(area.id, ctx.commit, tipOf(at), pool.map((m) => m.id), b.defects.length) : scourSource(area.id, ctx.commit, tipOf(at), ledger.commit, b.defects.length);
      const fixed = await fixInto(ctx, area, dir, b.defects.length, source);
      // Halted while its account was held: it never started, and its defects stay as they were.
      if (fixed.held) {
        halt();
        break;
      }
      // A fixer that never launched read nothing: its defects stay as they were, not `unread`, and the run stops.
      if (!fixed.launched) {
        record.notLaunched = b.n;
        say(`batch ${b.n}: the fixer never launched; the run stopped; see ${join(runDir, 'jobs', area.id, 'fix.log')}`);
        throw Object.assign(new Error(`the fixer of ${area.id} never launched`), { exitCode: NOT_LAUNCHED_EXIT });
      }
      const mbox = fixed.mbox && existsSync(fixed.mbox) ? readFileSync(fixed.mbox, 'utf8') : '';
      const fixes = trailerFixesOf(mbox);
      const reverted = revertedDefectsOf(mbox);
      // A pooled batch's verdicts, trailers and reverts each name their area (`<area> D3`), read area by area.
      const byPart = pool ? poolVerdictsOf(fixed.report, b.parts, (vs, a) => withRevertsRead(withTrailersRead(vs, ownOf(fixes, a)), ownOf(reverted, a)))
        : [withRevertsRead(withTrailersRead(scourVerdictsOf(fixed.report, b.defects.map((d) => d.id)), fixes), reverted)];
      const verdicts = byPart.flat();
      const branch = pool ? `scour${n}-group-b${b.n}` : `scour${n}-${id}-b${b.n}`;
      const applied = fixed.mbox ? branchWith(root, branch, ctx.commit, fixed.mbox) : false;
      // The next batch stacks on this one only if it is sound: a failed verify is kept on its branch for a look, not built on.
      if (applied && fixed.verify?.ok !== false) at = branch;
      const costUsd = [fixed.usage, ...(fixed.repairUsage ?? [])].reduce((sum, u) => sum + (u?.costUsd ?? 0), 0);
      const result = {
        n: b.n, on: ctx.commit, defects: b.defects.map((d) => ({ id: d.id, recurrent: d.recurrent, files: filesOf(d, ledger.files) })), verdicts,
        commits: fixed.patches ?? 0, branch: applied ? branch : null, verify: fixed.verify ?? null, repairs: fixed.repairs?.length ?? 0,
        costUsd, minutes: fixed.minutes ?? 0,
      };
      if (!pool) areaOf(record, id).batches.push(result);
      else {
        // Each area keeps its own defects and verdicts on the shared branch, and its share of the cost and minutes.
        const shares = poolSharesOf(costUsd, byPart);
        b.parts.forEach((p, i) => areaOf(record, p.area).batches.push({
          ...result, defects: p.defects.map((d) => ({ id: d.id, recurrent: d.recurrent, files: filesOf(d, pool[i].ledger.files) })), verdicts: byPart[i],
          costUsd: shares[i], minutes: costUsd > 0 ? (result.minutes * shares[i]) / costUsd : result.minutes / b.parts.length,
        }));
      }
      keep();
      const tally = VERDICTS.map((v) => [v, verdicts.filter((x) => x.verdict === v).length]).filter(([, k]) => k > 0).map(([v, k]) => `${k} ${v}`).join(', ');
      say(`batch ${b.n}: ${tally || 'no verdicts read'}; ${result.commits} commits${applied ? ` on ${branch}` : ''}; verify ${result.verify?.ok === false ? 'failed' : result.verify ? 'passed' : ctx.verifyLater ? 'with the run\'s other batches' : 'not run'}; $${costUsd.toFixed(2)}`);
    }
    if (ctx.verifyLater) {
      ctx.verifyLater = false;
      const verify = await verifyRunOnce(ctx, { record, id, runDir, files: ledger.files, rebuild: (branch, base, mbox) => branchWith(root, branch, base, mbox) });
      keep();
      if (verify) say(`verify: the run's batches ${verify.ok ? 'passed' : 'failed'} together`);
    }
    // The area's newest branch holds every unlanded fix, this run's and any it stacked on.
    const newest = stackBranchFor(cfg, root, id, fixRunsIn(cfg), reverify);
    const tip = newest ? git('rev-parse', newest) : null;
    if (!hooks && newest && isPooled(record)) hooks = poolHooksOf(cfg, root, record, id, newest, say);
    let verdict;
    if (!newest) say('land: no verified fix branch to land');
    else if (args.ready) {
      record.ready = newest;
      say(`ready: ${newest} holds the area's fixes; --ready, so ${cfg.git.main} is untouched`);
    } else if (refusesLanding(verdict = await verifyGuidedBatchRetried(ctx, record, runDir, id))) {
      record.verifyRefused = new Date().toISOString();
      say(refusalText(verdict, id));
    } else {
      hooks?.verified(record);
      keep();
      // A landing that ends red repairs its branch and lands again (`scourReland.mjs`).
      for (let attempt = 1; ; attempt++) {
        const tip = gitIn(root)('rev-parse', `${newest}^{commit}`);
        const gates = [];
        const report = await landFixBranch({ ctx, cfg, root, area: id, branch: newest, runs: fixRunsIn(cfg), say, runner, onGate: (g) => gates.push(g), ...(args.spot ? { waitMs: 0 } : {}), ...(hooks ? { lanes: hooks.lanes } : {}) });
        record.landing = landingOf(report, holdsChanges(gitIn(root), cfg.git.main, tip), newest);
        Object.assign(record, withLandingRead(record, readJson(join(runDir, 'record.json'))));
        const red = landed(record.landing) || attempt > (cfg.saturate.relands ?? 0) || isHalted(cfg, id) ? null : redGateFor(gates, newest);
        if (!red) break;
        keep();
        setStage('repairing');
        const tried = await repairRedLanding(ctx, { root, id, branch: newest, red, attempt });
        record.relands = [...(record.relands ?? []), { ...tried, at: new Date().toISOString() }];
        keep();
        if (!tried.ok) {
          say(`reland ${attempt}: not landing again, ${tried.why}`);
          break;
        }
        say(`reland ${attempt}: landing ${newest} again`);
      }
      // When `main` took the branch: a leader's just now; a rider's within a poll of its leader posting the result.
      if (landed(record.landing)) {
        record.landedAt = new Date().toISOString();
        if (!args.spot && !seed?.spot) {
          releaseFinished(cfg, 'fix', id);
          moveLedgerAfterFix(cfg, root, id, n, say);
        }
        hooks?.landed(record);
      }
    }
    // A `--land` of a spot fix's branch settles its defect too, read off the run's record.
    const spotDefect = args.spot ? defectIdsOf(args.defects)[0] : seed?.spot ? areaOf(seed, id).batches[0]?.verdicts?.[0]?.id : null;
    if (spotDefect) settleSpotFix(cfg, root, id, spotDefect, { record, tip: record.landing ? tip : null }, say);
  } finally {
    offSignal();
    removeWorktree(root, frozen);
    record.finished = new Date().toISOString();
    keep();
    setStage(landed(record.landing) ? 'landed' : 'ended');
    hooks?.ended(record);
    if (landed(record.landing)) {
      pruneFixRunsQuietly(cfg, say);
      readCausesWhenDue(cfg, root, say);
    }
  }
  return record;
};
