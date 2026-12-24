/**
 * The tenant's verify step (`checks.verify` in the config), run by skulkr itself over the files a fixer's commits
 * changed, never taken from the fixer's report. It runs at the end of every fixer and repair job, after the model
 * exits, and in a job of its own where a model job left no verdict. Its GUI part (`gui`) runs on a GUI node: beside
 * the plain part where the model job sends both to the fleet, else in a job of its own after it. The verdict is the
 * command's exit status and the runner's file-level counts.
 */
import { join } from 'node:path';
import { CHECKS_PROOF, JOB_IN, JOB_OUT } from './config.mjs';
import { stripAnsi } from './ansi.mjs';
import { failedWhereIn } from './gate.mjs';
import { q, readIf } from './text.mjs';


/** What a timed-out command exits with: perl's alarm is SIGALRM. */
export const TIMED_OUT = 142;
/** How long the GUI probe may take before it counts as saying a GUI job is needed. */
const PROBE_SECONDS = 600;

/** `command` with `env` (`{ NAME: value }`) exported first, so every part of a compound command sees it. */
const withEnv = (command, env) => {
  const names = Object.entries(env ?? {});
  if (!command || !names.length) return command;
  const bad = names.find(([k]) => !/^[A-Za-z_]\w*$/.test(k));
  if (bad) throw new Error(`checks.verify.env: ${JSON.stringify(bad[0])} is no variable name`);
  return `${names.map(([k, v]) => `export ${k}=${q(String(v))}`).join('; ')}; ${command}`;
};

/**
 * The config's verify step, or undefined when it names none. Its `env` (`{ NAME: value }`) is exported before every
 * command it runs: `command`, `repair.command`, `baseline.command`, `gui.command` and `gui.probe`, so a probe cannot run
 * under another environment than the verify it decides on (fix 1693, 2026-12-24: weasel's verify set `CI=1` and its
 * probe did not).
 */
export const verifyOf = (cfg) => {
  const verify = cfg.checks?.verify;
  if (!verify?.command) return undefined;
  const env = verify.env;
  if (!env || !Object.keys(env).length) return verify;
  const part = (o, keys) => (o ? { ...o, ...Object.fromEntries(keys.filter((k) => o[k]).map((k) => [k, withEnv(o[k], env)])) } : o);
  return { ...part(verify, ['command']), repair: part(verify.repair, ['command']), baseline: part(verify.baseline, ['command']), gui: part(verify.gui, ['command', 'probe']) };
};

/** `template` with `{files}` as the changed files, `{related}` as one `--related=<file>` each, and `{base}` as the
 *  commit they changed since. */
const filled = (template) => template.replaceAll('{files}', '$VERIFY_FILES').replaceAll('{related}', '$VERIFY_RELATED').replaceAll('{base}', '$VERIFY_BASE');

/** Shell lines that set `VERIFY_FILES`, the files changed since `$BASE` and `$VERIFY_EXTRA`'s that exist, and what is read from them. */
const filesLines = [
  `VERIFY_FILES=$( { git diff --name-only --diff-filter=d "$BASE..HEAD"; for f in \${VERIFY_EXTRA:-}; do [ -e "$f" ] && echo "$f"; done; } | sort -u | tr '\\n' ' ' | sed 's/ *$//')`,
  'VERIFY_RELATED=$(for f in $VERIFY_FILES; do printf -- "--related=%s " "$f"; done)',
  'VERIFY_BASE="$BASE"',
];

/** `$BASE` as the commit before the last `added` commits, or left as it is where `added` is null. */
const baseLines = (added) => (added === null ? [] : [`BASE=$(git rev-parse "HEAD~${added}")`]);

/**
 * A repair's verify (`verify.repair.command`) over the files its own `added` commits changed and `$VERIFY_EXTRA`, the
 * files that failed before it, then the GUI probe over the commits the GUI part has not run on: the last `guiAdded`,
 * or all of them where it is null. With `gui`, the GUI part over those commits instead. They expect what
 * {@link verifyLines}' do.
 */
export const repairVerifyLines = (verify, { added, guiAdded, gui = false, fleet = /** @type {string | false} */ (false) }) => (gui
  ? [...baseLines(guiAdded), ...verifyLines(verify, { command: verify.gui.command, probe: null, fleet, gui })]
  : [
    'AREA_BASE="$BASE"',
    ...baseLines(added),
    ...verifyLines(verify, { command: verify.repair.command, probe: null, fleet }),
    ...(verify.gui?.probe ? [
      'BASE="$AREA_BASE"', ...baseLines(guiAdded), ...filesLines, 'export VERIFY_FILES VERIFY_RELATED VERIFY_BASE',
      ...(fleet ? onFleetLines(fleet) : []), ...probeLines(verify.gui.probe, fleet),
    ] : []),
  ]);

/**
 * Shell lines that run `command` over the files changed since `$BASE` (and `$VERIFY_EXTRA`, files the caller adds),
 * writing `verify.log`, `verify.exit`, and `verify.files` under the job's output, then, when `probe` is given, the
 * probe's answer to `gui.txt` and its exit to `gui.exit`. Uncommitted changes are dropped first, so what is checked
 * is what the commits hold: a model job records them before. They expect `set +e`. With `fleet`, the project's name,
 * the command runs on the onto fleet ({@link fleetRunLines}), on a GUI node with `gui`, and here where it cannot.
 */
export const verifyLines = (verify, { command = verify.command, probe = verify.gui?.probe, fleet = /** @type {string | false} */ (false), gui = false, alongside = false, proven = false } = {}) => [
  'git reset -q --hard HEAD && git clean -qfd -e .skulkr/',
  ...filesLines,
  // The fixer's own final check passed at this very commit, with nothing left uncommitted (`progress.mjs --proof`):
  // a verify command may skip running it again.
  proven ? 'VERIFY_PROVEN=1' : `VERIFY_PROVEN=$( [ -s ${JOB_OUT}/${CHECKS_PROOF} ] && [ ! -s ${JOB_OUT}/uncommitted.txt ] && [ "$(cat ${JOB_OUT}/${CHECKS_PROOF})" = "$(git rev-parse HEAD)" ] && echo 1 )`,
  'export VERIFY_FILES VERIFY_RELATED VERIFY_PROVEN VERIFY_BASE',
  `echo "$VERIFY_FILES" > ${JOB_OUT}/verify.files`,
  'if [ -z "$VERIFY_FILES" ]; then',
  `  echo "no files changed" > ${JOB_OUT}/verify.log; echo 0 > ${JOB_OUT}/verify.exit`,
  'else',
  ...(fleet && alongside && verify.gui?.command
    ? [
      ...onFleetLines(fleet), ...probeLines(probe, fleet), ...guiAlongsideLines(verify, fleet, probe),
      `  ${fleetRun(filled(command), verify.timeoutMin ?? 20, { gui })}`, '  if [ -n "$GUI_PID" ]; then wait "$GUI_PID"; fi',
    ]
    : [
      ...(fleet ? fleetRunLines(filled(command), verify.timeoutMin ?? 20, { gui, project: fleet }) : [`  ${localRun(filled(command), verify.timeoutMin ?? 20)}`]),
      ...probeLines(probe, fleet),
    ]),
  'fi',
];

/** The GUI probe's lines: on the fleet where the verify runs there (Mike, 2026-12-07: a vitest startup per landing here
 *  pegged the machine running the round), a refusal reading as needing the GUI part. Expects {@link onFleetLines}. */
const probeLines = (probe, fleet = /** @type {string | false} */ (false)) =>
  (probe ? [`  perl -e 'alarm shift; exec @ARGV' ${PROBE_SECONDS} ${fleet ? `${ON_FLEET} test ${Math.ceil(PROBE_SECONDS / 60)} gui-probe -- ` : ''}bash -c ${q(filled(probe))} > ${JOB_OUT}/gui.txt 2> ${JOB_OUT}/gui.err; echo $? > ${JOB_OUT}/gui.exit`] : []);

/** Where a model job puts the GUI part it ran beside its own verify: `verify.log` and `verify.exit` under it. */
export const GUI_OUT = 'gui';

/**
 * The GUI part started on a GUI node in the background, where the probe says the changes need it (as
 * {@link needsGui} reads it), so it runs beside the plain part rather than after it; its pid in `$GUI_PID`.
 */
const guiAlongsideLines = (verify, fleet, probe) => {
  const out = `${JOB_OUT}/${GUI_OUT}`;
  const needed = probe ? `[ "$(cat ${JOB_OUT}/gui.exit)" != 0 ] || grep -qE ${q(GUI_TEST_PATH_ERE)} ${JOB_OUT}/gui.txt` : 'true';
  return [
    '  GUI_PID=',
    `  if ${needed}; then`,
    `    mkdir -p ${out}`,
    `    ( ${fleetRun(filled(verify.gui.command), verify.timeoutMin ?? 20, { gui: true, project: fleet, out })} ) &`,
    '    GUI_PID=$!',
    '  fi',
  ];
};

/** `command` run here, killed after `minutes`, its output in `verify.log` and its exit in `verify.exit`. */
const localRun = (command, minutes) =>
  `perl -e 'alarm shift; exec @ARGV' ${minutes * 60} bash -c ${q(command)} > ${JOB_OUT}/verify.log 2>&1; echo $? > ${JOB_OUT}/verify.exit`;

/** What onto prints when the job it placed ended, as against onto itself failing to place or sync it. */
const ONTO_RAN = '^onto do: job (exited|timed out|was killed)';

/** The project's name where a check runs on the onto fleet (under the local runner, unless `local.fleetChecks` is
 *  false), else false. */
export const checksOnFleet = (cfg) => cfg.runner === 'local' && cfg.local?.fleetChecks !== false && cfg.name;

/** What a brief puts before a check's command to run it on the fleet where {@link checksOnFleet}, else nothing. */
export const onFleetPrefix = (cfg, kind, minutes, name) => (checksOnFleet(cfg) ? `${ON_FLEET} ${kind} ${minutes} ${name} -- ` : '');

/** {@link onFleetScript}'s exit when the fleet would not take the job: it never ran. */
export const FLEET_REFUSED = 75;

/** Where a local runner's job keeps {@link onFleetScript}. */
export const ON_FLEET = `${JOB_IN}/on-fleet`;

/**
 * A script that runs its arguments on the onto fleet from a local runner's tree, `on-fleet <kind> <minutes> <name>
 * [--gui] -- <command…>`: under the project's `origin` URL, added to the tree as its `fleet` remote since onto syncs
 * only to a remote the tree names, so commits never pushed reach the node all the same; its task named
 * `<job>-<name>-<sha>`, where `<job>` is the local runner's task for the job running it (`SKULKR_TASK`, each run of other
 * characters than letters, digits, `.`, `_` and `-` made one `-`, less a trailing `-verify`, and cut so the whole name fits onto's 64 characters) so the fleet's listing names the round and area, else `<project>`; announced as `skulkr: on the fleet as <task>` on fd 3 where the caller opens it (the job's own
 * log, which the dashboard's tail reads it from, as onto holds a job's output until it ends), and `VERIFY_*` and
 * `PREFLIGHT_TESTS` passed along. Where `onto` is missing or `origin` is no URL, it runs the command here. Where onto
 * fails before its job runs (no node has room), it asks again, three tries a minute apart
 * (`SKULKR_FLEET_RETRY_SECONDS`), then fails with 75 rather than run a fleet job on the machine running the round.
 */
export const onFleetScript = (project) => `#!/bin/bash
kind=$1 minutes=$2 name=$3; shift 3
gui=; [ "$1" = --gui ] && { gui=--gui; shift; }
[ "$1" = -- ] && shift
url=$(git -C "$(git remote get-url origin)" remote get-url origin 2>/dev/null); case "$url" in /*) url= ;; esac
if [ -n "$url" ] && command -v onto >/dev/null; then
  git remote get-url fleet >/dev/null 2>&1 || git remote add fleet "$url" 2>/dev/null  # a run beside this one may add it first
  base=$(printf %s "\${SKULKR_TASK:-${project}}" | tr -c 'A-Za-z0-9._-' - | tr -s -); base=\${base%-verify}
  base=\${base:0:$((64 - \${#name} - 12))}; base=\${base%-}  # onto refuses a task name past 64 characters
  out=$(mktemp) task="$base-$name-$(git rev-parse --short=10 HEAD)"
  { echo "skulkr: on the fleet as $task" >&3; } 2>/dev/null
  for try in 1 2 3; do
    onto do --kind "$kind" --task "$task" --expect "\${minutes}m" --timeout "\${minutes}m" \\
      --about "skulkr: ${project} $name, off the machine running the round" --repo "$url" $gui \\
      --env VERIFY_FILES="$VERIFY_FILES" --env VERIFY_RELATED="$VERIFY_RELATED" --env VERIFY_PROVEN="$VERIFY_PROVEN" --env VERIFY_BASE="$VERIFY_BASE" --env VERIFY_TESTS="$VERIFY_TESTS" \\
      --env PREFLIGHT_TESTS="$PREFLIGHT_TESTS" -- "$@" 2>&1 | tee "$out"
    s=\${PIPESTATUS[0]}
    if [ "$s" = 0 ] || grep -qE ${q(ONTO_RAN)} "$out"; then rm -f "$out"; exit "$s"; fi
    [ "$try" = 3 ] || { echo "skulkr: the fleet did not take $name (try $try of 3); asking again"; sleep "\${SKULKR_FLEET_RETRY_SECONDS:-60}"; }
  done
  rm -f "$out"; echo "skulkr: the fleet did not take $name in 3 tries; not running it here"; exit ${FLEET_REFUSED}
fi
exec "$@"
`;

/** Shell lines that write {@link onFleetScript} for `project` into the job's tree. */
export const onFleetLines = (project) => [`mkdir -p ${JOB_IN} && cat > ${ON_FLEET} <<'SKULKR_ON_FLEET'`, ...onFleetScript(project).trimEnd().split('\n'), 'SKULKR_ON_FLEET', `chmod +x ${ON_FLEET}`];

/** `command` on the fleet through {@link onFleetScript}, its output in `verify.log` and its exit in `verify.exit`. */
const fleetRunLines = (command, minutes, { gui = false, project = 'skulkr' } = {}) => [
  ...onFleetLines(project),
  `  ${fleetRun(command, minutes, { gui })}`,
];

/**
 * One {@link onFleetScript} run writing `verify.log` and `verify.exit` under `out`. The job's own run sends the
 * script's progress line to the job's output (fd 3); one run beside it keeps that line in its own log, so the
 * job's output names the plain part's fleet job alone.
 */
/** Minutes a check sent to the fleet may wait in its queue on top of its own bound; the job running it allows for them. */
export const FLEET_QUEUE_MIN = 15;

const fleetRun = (command, minutes, { gui = false, out = JOB_OUT } = {}) => {
  const progress = out === JOB_OUT ? `3>&1 > ${out}/verify.log 2>&1` : `> ${out}/verify.log 2>&1 3>&1`;
  return `perl -e 'alarm shift; exec @ARGV' ${(minutes + FLEET_QUEUE_MIN) * 60} ${ON_FLEET} test ${minutes} verify${gui ? '-gui --gui' : ''} -- bash -c ${q(command)} ${progress}; echo $? > ${out}/verify.exit`;
};

/** A test file's path in a line of runner output. */
const TEST_PATH = /([\w@./-]+\.(?:test|spec)\.[cm]?[jt]sx?)\b/;
/** {@link TEST_PATH} for `grep -E`, which the job's shell reads the probe's answer with. */
const TEST_PATH_ERE = String.raw`[[:alnum:]_@./-]+\.(test|spec)\.[cm]?[jt]sx?`;
/** A file the GUI probe lists: a test file, or a story file, which a stories project runs as its tests. */
const GUI_TEST_PATH = /[\w@./-]+\.(?:test|spec|stories)\.[cm]?[jt]sx?\b/;
const GUI_TEST_PATH_ERE = String.raw`[[:alnum:]_@./-]+\.(test|spec|stories)\.[cm]?[jt]sx?`;
/** Whether `path` is a test file's path, rather than a step's name or another file. */
export const isTestPath = (path) => TEST_PATH.exec(path)?.[1] === path;

/** vitest's counts on its summary lines headed `head` in `text`, summed over every vitest run the command made
 *  (`Tests  1 failed | 2 passed (3)`); undefined with none. */
const summaryCountsOf = (text, head) => {
  const lines = stripAnsi(text).split('\n').filter((l) => new RegExp(`^\\s*${head}\\s{2,}\\d`).test(l));
  if (!lines.length) return undefined;
  const one = (line) => {
    const n = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(line)?.[1] ?? 0);
    const total = Number(/\((\d+)\)\s*$/.exec(line)?.[1] ?? n('failed') + n('passed'));
    return { failed: n('failed'), passed: n('passed'), total };
  };
  return lines.map(one).reduce((a, b) => ({ failed: a.failed + b.failed, passed: a.passed + b.passed, total: a.total + b.total }));
};

/** vitest's file-level counts in `text` (`Test Files  1 failed | 2 passed (3)`), summed over its runs. */
export const fileCountsOf = (text) => summaryCountsOf(text, 'Test Files');

/** vitest's test-level counts in `text` (`Tests  1 failed | 2 passed (3)`), summed over its runs. */
export const testCountsOf = (text) => summaryCountsOf(text, 'Tests');

/** The test files vitest's `--changed` run took as affected (`Affected  2912 of 5601 test files`), summed. */
export const affectedOf = (text) => {
  const hits = [...stripAnsi(text).matchAll(/^\s*Affected\s+(\d+) of (\d+) test files/gm)];
  return hits.length ? { files: hits.reduce((n, m) => n + Number(m[1]), 0), of: Math.max(...hits.map((m) => Number(m[2]))) } : undefined;
};

/** A script's path as the first token after `FAIL` gives it: a file vitest runs, whatever it is named. */
const SCRIPT_PATH = /^[\w@./-]+\.[cm]?[jt]sx?$/;

/**
 * Each failing file `text` reports, with the tests failing in it, from vitest's `FAIL <project> <file> > <test>`
 * lines: the file is a test file's path or else the first script path after `FAIL`, and a file failing whole names
 * no test. Answers `Map<file, Set<test>>`.
 */
export const failedTestsIn = (text) => {
  const out = new Map();
  for (const line of stripAnsi(text).split('\n')) {
    const at = /\bFAIL\b/.exec(line);
    if (!at) continue;
    const rest = line.slice(at.index + 4);
    const cut = rest.indexOf(' > ');
    const file = TEST_PATH.exec(line)?.[1] ?? (cut < 0 ? rest : rest.slice(0, cut)).trim().split(/\s+/).find((t) => SCRIPT_PATH.test(t));
    if (!file) continue;
    const tests = out.get(file) ?? new Set();
    if (cut >= 0) tests.add(rest.slice(cut + 3).trim());
    out.set(file, tests);
  }
  return out;
};

/** The files `text` reports failing (`failedTestsIn`), once each. */
export const failedFilesIn = (text) => [...failedTestsIn(text).keys()];

/** Whether `text` holds vitest's report of errors outside any test file (`Unhandled Errors`, ` Errors  2 errors`). */
export const unhandledIn = (text) => /Unhandled Errors?\b|^\s*Errors\s+\d+ errors?\b/m.test(stripAnsi(text));

/** The steps a verify command says failed beside its tests, each on a line `skulkr: failed step: <name>`. */
export const failedStepsIn = (text) => [...stripAnsi(text).matchAll(/^skulkr: failed step: (.+)$/gm)].map((m) => m[1].trim());

/** The config's `checks.environmental` patterns, each a RegExp matching per line. */
export const environmentalOf = (cfg) => (cfg?.checks?.environmental ?? [])
  .map((p) => (p instanceof RegExp ? new RegExp(p.source, p.flags.includes('m') ? p.flags : `${p.flags}m`) : new RegExp(p, 'm')));

/** The first line of `log` one of `patterns` matches, trimmed; null for none. */
const environmentalLineIn = (log, patterns) => {
  if (!patterns.length) return null;
  const text = stripAnsi(log);
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const start = text.lastIndexOf('\n', m.index) + 1;
      const end = text.indexOf('\n', m.index);
      return text.slice(start, end < 0 ? undefined : end).trim();
    }
  }
  return null;
};

/**
 * The verdict of one verify run from its exit status and log: `{ ok, exit, counts, failedFiles, why, timedOut? }`. It
 * passes only on exit 0 with no failed file counted; a run that left no exit status, or the fleet would not take, is `{ ok: false, unrun: true }`.
 * A failing run whose log matches one of `cfg`'s `checks.environmental` patterns ran on something other than the
 * branch (a node's own checkout of a library, say), so its failures are not the branch's: `{ ok: false, unrun: true,
 * environmental: true }`, its counts and failing files dropped and `why` naming the line, so no repair is paid for and a
 * landing runs it again in a fresh job rather than laying the failures at the branch (fix 1693, 2026-12-24).
 * @param {string} exitText
 * @param {string} log
 * @param {any} [cfg]
 */
export const verdictOf = (exitText, log, cfg = null) => {
  const exit = Number.parseInt(String(exitText).trim(), 10);
  if (!Number.isInteger(exit)) return { ok: false, unrun: true, exit: undefined, counts: undefined, failedFiles: [], why: 'no verdict came home' };
  if (exit === FLEET_REFUSED && /^skulkr: the fleet did not take /m.test(log)) {
    return { ok: false, unrun: true, exit, counts: undefined, failedFiles: [], why: /^onto do: (.+)$/m.exec(log)?.[1] ?? 'the fleet did not take it' };
  }
  const counts = fileCountsOf(log);
  const tests = testCountsOf(log);
  const affected = affectedOf(log);
  const failedFiles = failedFilesIn(log);
  const ok = exit === 0 && !(counts?.failed > 0);
  const why = ok ? '' : exit === TIMED_OUT ? 'timed out'
    : counts?.failed ? (tests?.failed ? `${tests.failed} of ${tests.total} tests failed, in ${counts.failed} of ${counts.total} test files` : `${counts.failed} of ${counts.total} test files failed`)
      : `exited ${exit}`;
  const env = ok || exit === TIMED_OUT ? null : environmentalLineIn(log, environmentalOf(cfg));
  if (env !== null) {
    const some = (n, what) => `${n} failing ${what}${n === 1 ? '' : 's'}`;
    const failed = tests?.failed ? some(tests.failed, 'test') : counts?.failed ? some(counts.failed, 'test file') : 'its failure';
    return { ok: false, unrun: true, environmental: true, exit, counts: undefined, failedFiles: [], why: `environmental (${env}); ${failed} not laid at the branch` };
  }
  return { ok, exit, counts, tests, affected, failedFiles, why, ...(exit === TIMED_OUT ? { timedOut: true } : {}), ...(unhandledIn(log) || failedStepsIn(log).length ? { unhandled: true } : {}) };
};

/**
 * {@link verdictOf} as a gate's reader takes it, by the gate's `failPrefix` lines: `failedWhere`, the files or steps they
 * name, and `crashed`, whether a failed run named none, as a crashed run does; null where the gate has no `failPrefix`,
 * so no line can tell a crash from a failure. The preflight and the gate's rerun both judge a run by it.
 */
export const gateVerdictOf = (exitText, log, gate) => {
  const verdict = verdictOf(exitText, log);
  const failedWhere = gate?.failPrefix ? failedWhereIn(log, gate) : null;
  const crashed = verdict.ok || verdict.unrun ? false : failedWhere === null ? null : failedWhere.length === 0;
  return { ...verdict, failedWhere: failedWhere ?? [], crashed };
};

/**
 * The verdict a job left in `dir`, with its log and the files it checked; `cfg` for {@link verdictOf}'s environmental patterns.
 * @param {string} dir
 * @param {any} [cfg]
 */
export const verdictIn = (dir, cfg = null) => {
  const log = readIf(join(dir, 'verify.log'));
  return { ...verdictOf(readIf(join(dir, 'verify.exit')), log, cfg), log, files: readIf(join(dir, 'verify.files')).split(/\s+/).filter(Boolean) };
};

/**
 * Whether the job in `dir` says the changes need the GUI step: its probe listed a test file or failed. Without a
 * probe configured, any changed file does.
 */
export const needsGui = (verify, dir) => {
  if (!verify.gui?.command) return false;
  if (!verify.gui.probe) return readIf(join(dir, 'verify.files')).trim() !== '';
  const exit = readIf(join(dir, 'gui.exit')).trim();
  if (exit === '') return readIf(join(dir, 'verify.files')).trim() !== '';
  return exit !== '0' || readIf(join(dir, 'gui.txt')).split('\n').some((l) => GUI_TEST_PATH.test(l));
};

/** How many lines of a failing run's output a repair is given in its brief; the whole log is beside it. */
const EXCERPT_LINES = 300;

/**
 * The part of a failing run's output a repair needs, verbatim: from its first failure report to the end, the
 * middle cut when it runs past {@link EXCERPT_LINES}.
 */
export const failureExcerpt = (log) => {
  const lines = stripAnsi(log).split('\n');
  const first = lines.findIndex((l) => /\bFAIL\b|Failed Tests|Unhandled Error|Error:/.test(l));
  const tail = lines.slice(first < 0 ? Math.max(0, lines.length - EXCERPT_LINES) : first);
  if (tail.length <= EXCERPT_LINES) return tail.join('\n').trim();
  const half = EXCERPT_LINES / 2;
  return [...tail.slice(0, half), `… ${tail.length - EXCERPT_LINES} lines cut …`, ...tail.slice(-half)].join('\n').trim();
};

/** What a passing verdict ran: `24175 tests in 2913 test files, 2912 of 5601 affected`, or less where vitest said
 *  less; empty with no counts. */
const ranText = (v) => {
  if (!v.counts) return '';
  const tests = v.tests ? `${v.tests.total} tests in ` : '';
  const affected = v.affected ? `, ${v.affected.files} of ${v.affected.of} affected` : '';
  return ` (${tests}${v.counts.total} test files${affected})`;
};

/** One verdict's few words for the log: `passed (40 tests in 12 test files)` or
 *  `failed: 1 of 40 tests failed, in 1 of 12 test files (a.test.ts)`. */
export const verdictText = (v) => {
  const some = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? ', …' : ''}`;
  const baseline = v.baseline?.length ? `; ${v.baseline.length} failing on the frozen tree too, set aside (${some(v.baseline)})` : '';
  if (v.ok) return `passed${ranText(v)}${baseline}`;
  const files = v.failedFiles?.length ? ` (${some(v.failedFiles)})` : '';
  return `failed: ${v.why}${files}${baseline}`;
};

/**
 * The round's verify results in one clause for its closing line: how many areas passed at once, passed after a
 * repair, timed out unverified, or were left out still failing, naming all but the first. Empty with none checked.
 */
export const verifyLine = (areas) => {
  const checked = areas.filter((a) => a.verify);
  if (!checked.length) return '';
  const group = (test) => checked.filter((a) => test(a.verify)).map((a) => a.id);
  const parts = [
    [group((v) => v.ok && !v.repairs).length, 'passed', []],
    ...[[group((v) => v.ok && v.repairs > 0), 'passed after repair'], [group((v) => v.timedOut), 'timed out unverified'], [group((v) => !v.ok && !v.timedOut), 'left out failing']]
      .map(([ids, what]) => [ids.length, what, ids]),
  ].filter(([n]) => n > 0);
  return `verify: ${parts.map(([n, what, ids]) => `${n} ${what}${ids.length ? ` (${ids.join(', ')})` : ''}`).join(', ')}`;
};
