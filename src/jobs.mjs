/**
 * Model jobs on the fleet. Each job runs through the runner from the frozen tree, so the node's tree is the
 * frozen commit plus `.skulkr/in`, in one of onto's pooled trees, which no other running job holds. What a job writes under `.skulkr/out` comes back to a local directory.
 */
import { copyFileSync, createWriteStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHECKS_PROOF, JOB_IN, JOB_OUT } from './config.mjs';
import { sleep } from './after.mjs';
import { q, readIf } from './text.mjs';
import { FLEET_QUEUE_MIN, checksOnFleet as verifiesOnFleet, onFleetLines, repairVerifyLines, verifyLines, verifyOf } from './verify.mjs';
import { agentFor, requireAgents } from './agent/index.mjs';
import { OVERAGE } from './progress.mjs';
import { quotaLines, quotaNodeOf } from './quotaGate.mjs';
import { LOCAL, holdPathOf } from './quotaStore.mjs';

export const BUSY_WAIT_MS = 30_000;


/** The config's `checks.tally`, beside the progress filter, for the fixer's checks. */
export const CHECKS_IN = `${JOB_IN}/checks.json`;

/** Readies the frozen tree's `.skulkr/in` for `area`'s jobs: its directory, each role's agent's progress filter, and the tally checks. Answers the directory. */
export const stageIn = (ctx, area) => {
  const inDir = join(ctx.frozen, JOB_IN, area.id);
  mkdirSync(inDir, { recursive: true });
  for (const { progress } of new Set(requireAgents(ctx.cfg))) for (const c of progress.copies()) copyFileSync(c.from, join(ctx.frozen, c.at));
  writeFileSync(join(ctx.frozen, CHECKS_IN), `${JSON.stringify(ctx.cfg.checks.tally ?? {})}\n`);
  return inDir;
};

/** The file a model job writes just before its agent starts: a job with it and no `exit` ran and was cut off. */
export const STARTED = 'started';

/** The agent the config names for `role`, run on `promptFile` after writing {@link STARTED}. On this machine (`here`) it
 *  also watches for a hold another job places on its account. */
const agentLine = (cfg, role, promptFile, budgetUsd, progress, stdin = false, here = quotaNodeOf(cfg) === LOCAL) =>
  `date -u +%FT%TZ > ${JOB_OUT}/${STARTED} && ${agentFor(cfg, role).line(cfg, role, { promptFile, budgetUsd, progress, stdin, holdFile: (here && holdPathOf(cfg)) || undefined })}`;

/** The progress filter's arguments for a job that commits: its `units` to count, its checks, and its proof. */
const commitProgress = (units) => `--commits ${units} --checks ${CHECKS_IN} --proof ${JOB_OUT}/${CHECKS_PROOF}`;

const fresh = `rm -rf ${JOB_OUT} && mkdir -p ${JOB_OUT}`;
const prelude = (cfg) => (cfg.setup.prelude ? [cfg.setup.prelude] : []);

/** A reviewer, counted through the files listed in `.skulkr/in/<area>/files.txt`. */
export const reviewShell = (cfg, area, budgetUsd, prompt = 'review.md', stdin = false, stage = 'review') =>
  [...prelude(cfg), fresh, agentLine(cfg, stage, `${JOB_IN}/${area}/${prompt}`, budgetUsd, q(`${JOB_IN}/${area}/files.txt`), stdin)].join(' && ');

export const matchShell = (cfg, area, budgetUsd, prompt = 'match.md', stage = 'match') =>
  [fresh, agentLine(cfg, stage, `${JOB_IN}/${area}/${prompt}`, budgetUsd)].join(' && ');

/**
 * Files a job writes under its output when it stops before the model runs, each holding why: the synced tree is not
 * the frozen one, or the install failed.
 */
export const STOPPED_BEFORE_MODEL = ['tree-mismatch', 'install-failed'];

/** Why the job in `dir` stopped before its model ran, or '' when it did not. */
export const stoppedBeforeModel = (dir) => STOPPED_BEFORE_MODEL.map((f) => readIf(join(dir, f)).trim()).filter(Boolean).join('; ');

/**
 * Installs when the lockfile changed since the tree's last install, or nothing when the config names no install. A
 * failed install stops the job before the model runs.
 */
export const installLines = (cfg) => {
  const install = cfg.setup.install;
  if (!install?.command) return [];
  const run = `if ! ${install.command} > ${JOB_OUT}/install.log 2>&1; then echo ${q(`install failed: ${install.command}; see install.log`)} > ${JOB_OUT}/install-failed; exit 0; fi`;
  if (!install.lockfile) return [run];
  const marker = install.marker ?? 'node_modules/.skulkr-lock';
  return [
    `LOCK=$(shasum ${q(install.lockfile)} | cut -d" " -f1)`,
    `if [ "$(cat ${marker} 2>/dev/null)" != "$LOCK" ]; then`,
    `  ${run}`,
    `  echo "$LOCK" > ${marker}`,
    'fi',
  ];
};

/**
 * Readies a node tree for a job that commits: the synced tree committed as it stands (it must hash to the frozen
 * commit's tree), `BASE` set to that commit, and an install when the lockfile changed since the tree's last one.
 */
export const treeLines = (cfg) => [
  'grep -qx ".skulkr/" .git/info/exclude 2>/dev/null || echo ".skulkr/" >> .git/info/exclude',
  'git add -A',
  'git -c user.name=skulkr -c user.email=skulkr@localhost commit -q --no-verify --allow-empty -m "skulkr: frozen tree"',
  `if [ "$(git rev-parse 'HEAD^{tree}')" != "$FROZEN_TREE" ]; then echo "synced tree $(git rev-parse 'HEAD^{tree}') is not the frozen tree $FROZEN_TREE" > ${JOB_OUT}/tree-mismatch; exit 0; fi`,
  'BASE=$(git rev-parse HEAD)',
  ...installLines(cfg),
];

/** The area's commits so far, `.skulkr/in/<area>/area.mbox`, applied on the frozen tree; a job whose patches do not
 *  apply stops there with a failing verdict. */
export const AREA_MBOX = 'area.mbox';
const applyLines = (area) => [
  `if ! git am -q --3way --keep-cr ${q(`${JOB_IN}/${area}/${AREA_MBOX}`)} > ${JOB_OUT}/am.log 2>&1; then git am --abort; `
    + `echo "the area's patches did not apply" > ${JOB_OUT}/verify.log; echo 1 > ${JOB_OUT}/verify.exit; exit 0; fi`,
];

/**
 * The config's `checks.fixup` over the files changed since `$BASE`, on the commits alone (what the model left
 * uncommitted is dropped, as verify drops it), its changes committed as one commit; its output goes to `fixup.log`.
 */
export const fixupLines = (fixup) => {
  if (!fixup?.command) return [];
  return [
    'git reset -q --hard HEAD && git clean -qfd -e .skulkr/',
    'FIXUP_FILES=$(git diff --name-only --diff-filter=d "$BASE..HEAD" | tr \'\\n\' \' \' | sed \'s/ *$//\')',
    'export FIXUP_FILES',
    'if [ -n "$FIXUP_FILES" ]; then',
    `  bash -c ${q(fixup.command.replaceAll('{files}', '$FIXUP_FILES'))} > ${JOB_OUT}/fixup.log 2>&1`,
    `  git add -u && git -c user.name=skulkr -c user.email=skulkr@localhost commit -q --no-verify -m ${q(fixup.message ?? 'apply the fixup command\'s fixes')} >> ${JOB_OUT}/fixup.log 2>&1`,
    'fi',
  ];
};

/**
 * How a fixer or repair runs on this machine under `--local-fix` (`localFixOf`): `account`, the `CLAUDE_CONFIG_DIR`
 * its agent runs as, and no verify step in the job, which skulkr then runs on the fleet in a job of its own.
 */
export const localCfg = (cfg, local) => (local ? { ...cfg, claude: { ...cfg.claude, configDir: local.account } } : cfg);


/** A model job's hand-back: its commits since `BASE` as one mbox and what it left uncommitted, then the verify step
 *  unless the job runs locally or `verify` is false (a verify pool's member, `scourVerifyPool.mjs`). */
const handBackLines = (cfg, local, verifyHere = true) => {
  const verify = local || !verifyHere ? null : verifyOf(cfg);
  const fleet = verifiesOnFleet(cfg);
  return [
    // Stopped in overage: nothing it left is its answer, so none of it is worth a verify.
    `if grep -qs '"subtype":"${OVERAGE}"' ${JOB_OUT}/claude.json; then exit 0; fi`,
    `git status --porcelain > ${JOB_OUT}/uncommitted.txt`,
    ...fixupLines(cfg.checks.fixup),
    `git format-patch --stdout "$BASE..HEAD" > ${JOB_OUT}/fix.mbox`,
    // The progress reader's `now`: the fixer is done, and what runs now is skulkr's verify.
    ...(verify ? ['echo "skulkr: verifying the fixer\'s commits"', ...verifyLines(verify, { fleet, alongside: true })] : []),
    'exit 0',
  ];
};

/**
 * The fixer readies the tree, lets the model fix and commit, hands back its commits as one mbox, and runs the
 * config's verify step over the files they changed.
 * @param {{ account?: string } | null} [local] a local fixer's run (`localFixOf`), or null for the runner's
 * @param {{ verify?: boolean }} [opts] `verify: false` leaves the verify step out of the job
 */
export const fixShell = (cfg, area, budgetUsd, findings, local = null, { verify = true } = {}) =>
  [
    'set -e', ...prelude(cfg), fresh, ...treeLines(cfg), ...(verifiesOnFleet(cfg) ? onFleetLines(verifiesOnFleet(cfg)) : []), 'set +e',
    agentLine(localCfg(cfg, local), 'fix', `${JOB_IN}/${area}/fix.md`, budgetUsd, commitProgress(findings), false, Boolean(local) || quotaNodeOf(cfg) === LOCAL),
    ...handBackLines(cfg, local, verify),
  ].join('\n');

/**
 * A scan's prover (`scanJudge.mjs`): the tree readied as a fixer's, and the model given `prove.md` to write tests for
 * `leads` claims. Its verdicts are its reply; nothing it commits is verified or handed back.
 */
export const proveShell = (cfg, area, budgetUsd, leads) =>
  [
    'set -e', ...prelude(cfg), fresh, ...treeLines(cfg), ...(verifiesOnFleet(cfg) ? onFleetLines(verifiesOnFleet(cfg)) : []), 'set +e',
    agentLine(cfg, 'scanProve', `${JOB_IN}/${area}/prove.md`, budgetUsd, commitProgress(leads)),
    'exit 0',
  ].join('\n');

/**
 * A repair: the area's commits applied, the model given `repair.md`, and every commit since the frozen tree handed
 * back and verified, as a fixer's are. It streams through the fixer's progress filter, so its log shows its work live.
 * @param {{ account?: string } | null} [local] as {@link fixShell}'s
 * @param {{ verify?: boolean }} [opts] as {@link fixShell}'s
 */
export const repairShell = (cfg, area, budgetUsd, local = null, { verify = true, stage = 'repair' } = {}) =>
  [
    'set -e', ...prelude(cfg), fresh, ...treeLines(cfg), ...(verifiesOnFleet(cfg) ? onFleetLines(verifiesOnFleet(cfg)) : []), ...applyLines(area), 'set +e',
    agentLine(localCfg(cfg, local), stage, `${JOB_IN}/${area}/repair.md`, budgetUsd, commitProgress(1), false, Boolean(local) || quotaNodeOf(cfg) === LOCAL),
    ...handBackLines(cfg, local, verify),
  ].join('\n');

/**
 * The verify step alone on the area's commits: its GUI part with `gui`, else the part a model job runs itself. `scope`
 * (`repair.mjs:repairScope`) narrows it to the commits each part has yet to see, the last `added` and `guiAdded`.
 * @param {{ gui?: boolean, scope?: { added: number, guiAdded: number | null } | null }} [opts]
 */
export const verifyShell = (cfg, area, { gui = false, scope = null } = {}) => {
  const verify = verifyOf(cfg);
  return [
    'set -e', ...prelude(cfg), fresh, ...treeLines(cfg), ...applyLines(area), 'set +e',
    // The GUI part beside the plain one, as a fixer's job runs it, so a landing's verify takes the longer of the two.
    ...(scope ? repairVerifyLines(verify, { ...scope, gui, fleet: verifiesOnFleet(cfg) })
      : verifyLines(verify, gui ? { command: verify.gui.command, probe: null, fleet: verifiesOnFleet(cfg), gui } : { fleet: verifiesOnFleet(cfg), alongside: true })),
    'exit 0',
  ].join('\n');
};

/**
 * The verify step on the frozen tree alone, no area's commits applied, over `$VERIFY_EXTRA`: which of the test files
 * an area's verify failed on fail without its commits too. Its GUI part with `gui`. `verify.baseline.command`, where
 * the config gives one, runs in place of `verify.command`: the failing files alone, without the checks and builds the
 * verify runs after its tests (weasel's ran its 36-check gate and a build to ask about one test file, 2026-12-19).
 */
export const baselineShell = (cfg, { gui = false } = {}) => {
  const verify = verifyOf(cfg);
  return [
    'set -e', ...prelude(cfg), fresh, ...treeLines(cfg), 'set +e',
    ...verifyLines(verify, gui ? { command: verify.gui.command, probe: null, fleet: verifiesOnFleet(cfg), gui } : { command: verify.baseline?.command ?? verify.command, probe: null, fleet: verifiesOnFleet(cfg) }),
    'exit 0',
  ].join('\n');
};

/** A job's runner timeout in minutes: its model's, plus the verify step's where the job runs one. */
export const timeoutOf = (cfg, { model = true, verify = Boolean(verifyOf(cfg)), stage = 'fix' } = {}) =>
  (model ? agentFor(cfg, stage).timeoutMin(cfg) : 0)
  // On the fleet the check's own alarm allows for its queue, and it must fire first: a job killed before it leaves no
  // verdict and reads as never launched, so it is launched again (398, 2026-12-08).
  + (verify ? (verifyOf(cfg).timeoutMin ?? 20) + 5 + (verifiesOnFleet(cfg) ? FLEET_QUEUE_MIN : 0) : 0) + 10;

/** One runner job from `cwd`, tried again while its tree is busy; its output goes to `logPath`. Answers `{ status, refused, noRoom, node? }`.
 *  `onReading(reading, node)`, when given, hears each reading of its account's limits as it comes (`quotaLines`), once the
 *  job's node is known; those lines stay out of the log. */
export const runUntilFree = async (runner, job, { cwd, logPath, waitMs = BUSY_WAIT_MS, onReading = undefined }) => {
  mkdirSync(job.to, { recursive: true });
  const again = existsSync(logPath) && statSync(logPath).size > 0;
  const file = createWriteStream(logPath, { flags: 'a' });
  let node = runner.onThisMachine ? LOCAL : job.node;
  let early = [];
  const onNode = (name) => {
    node ??= name;
    for (const reading of early.splice(0)) onReading(reading, node);
  };
  const log = onReading ? quotaLines((reading) => { if (node) onReading(reading, node); else early.push(reading); }) : file;
  if (log !== file) log.pipe(file);
  // A resume runs a job whose result never came home over again, its log appended to the earlier run's.
  if (again) log.write(`skulkr: relaunched at ${new Date().toISOString()}; the lines above are the earlier run's\n`);
  try {
    for (;;) {
      const run = await runner.run(job, { cwd, log, onNode });
      if (run.node) onNode(run.node);
      if (run.busy) {
        await sleep(waitMs);
        continue;
      }
      return { status: run.status, refused: Boolean(run.refused), noRoom: Boolean(run.noRoom), ...(run.node ? { node: run.node } : {}) };
    }
  } finally {
    // Flushed before the caller reads the log back for why a launch failed.
    await new Promise((resolve) => {
      file.once('error', resolve);
      file.once('finish', resolve);
      log.end();
    });
  }
};

/**
 * One job in `slot`; `expect` is the runner's `--expect`, a duration or `none`; `gui` asks for a node's GUI session. Answers
 * `{ status, refused }`: `refused` when the node turned the job away as quiet or unavailable before
 * anything ran, so the caller tries another node.
 */
export const runJob = ({ cfg, runner, frozen, base, slot, kind, task, about, expect, env = {}, shell, to, logPath, gui, onReading, timeoutMin = agentFor(cfg, kind === 'review' ? 'review' : 'fix').timeoutMin(cfg) + 10 }) =>
  runUntilFree(runner, {
    kind, node: slot.placed ? undefined : slot.node, ref: base, timeout: `${timeoutMin}m`, expect, task, about,
    out: JOB_OUT, to, env, shell, ...(gui ? { gui: true } : {}),
  }, { cwd: frozen, logPath, onReading });

export const jobDir = (nightDir, area, role) => join(nightDir, 'jobs', area, role);
