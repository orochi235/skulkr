/**
 * What a scour process holding a ledger is doing now, read from that ledger's directory: its lease, the jobs it has
 * out, and the end of its own log. `skulkr scour ls --json` carries it for the dashboard's Scour page.
 */
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { leaseBadgeOf } from './account.mjs';
import { readJson } from './json.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { ledgerDirOf } from './ledger.mjs';
import { isHalted } from './scourHalt.mjs';
import { isPaused } from './scourPause.mjs';
import { parseFindings } from './findings.mjs';
import { lineTextOf, loggedFindings } from './progress.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { fixLogTextIn, guidedCommittedAtIn } from './scourGuideLog.mjs';
import { openBatchCostOf, runningFixerCostOf } from './guidedCost.mjs';
import { areaOf, areasOfRecord, runNumbered } from './fixRun.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';

/** The scour process's own log in a ledger's directory, started over by each process that holds the ledger. */
export const scourLogOf = (cfg, area) => join(ledgerDirOf(cfg, area), 'scour.log');

/** `say` that also appends each line to the ledger's `scour.log`, which it first empties unless told to `keep` it. */
export const loggingSay = (cfg, area, say, { keep = false } = {}) => {
  const path = scourLogOf(cfg, area);
  if (!keep) writeFileSync(path, '');
  return (line) => {
    appendFileSync(path, `${new Date().toISOString()} ${line}\n`);
    say(line);
  };
};

const TAIL_BYTES = 32 * 1024;

/** The last `n` non-empty lines of `path`, its terminal colors stripped. */
const lastLines = (path, n) => {
  const { size } = statSync(path);
  const length = Math.min(size, TAIL_BYTES);
  const buffer = Buffer.alloc(length);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, buffer, 0, length, size - length);
  } finally {
    closeSync(fd);
  }
  const lines = buffer.toString('utf8').split('\n');
  if (length < size) lines.shift();
  return lines.map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trimEnd()).filter(Boolean).slice(-n);
};

const PROGRESS = /^onto: progress (\d+)\/(\d+)/;
const COMMIT = /^skulkr: commit (\d+)\/(\d+)/gm;

const OPENING = /^onto: progress 0\/(\d+)$/m;

/** A fixer's defects committed so far of those it was handed (its commits, where they name none), from the last `skulkr: commit N/M` line of `fix.log` in job
 *  directory `dir`, or none of its opening `onto: progress 0/M`; null before either. Fixups past M are not counted. */
export const commitsIn = (dir) => {
  const text = fixLogTextIn(dir);
  if (text === null) return null;
  const last = [...text.matchAll(COMMIT)].at(-1);
  if (last) return { done: Number(last[1]), of: Number(last[2]) };
  const opening = OPENING.exec(text);
  return opening ? { done: 0, of: Number(opening[1]) } : null;
};

/** A job log's `skulkr:` lines worth showing as it works (its commits, notes, findings, tests, hand-offs), the commands
 *  it runs left out; the newest `n`, without the prefix. */
const recentOf = (lines, n = 5) => lines.filter((l) => l.startsWith('skulkr: ') && !l.startsWith('skulkr: running:'))
  .slice(-n).map((l) => lineTextOf(l.slice('skulkr: '.length)));

/** The log in job directory `dir` written last (`f`, its name, with its `stat`), whose name is the step the job is on;
 *  null before any. */
export const newestLogIn = (dir) => {
  if (!existsSync(dir)) return null;
  return readdirSync(dir).filter((f) => f.endsWith('.log'))
    .map((f) => ({ f, ...statSync(join(dir, f)) }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0] ?? null;
};

/**
 * Each job a scour process has out, from its occasion directories under `jobs/`: the occasion's key, when its
 * directory was made (`started`, the pass or batch's start), the step its
 * newest log is for (`review`, `match1`, …), when that log last changed (or a guided run last committed, if later), its
 * last line worth reading, its last few
 * `skulkr:` lines (`recent`), and onto's
 * progress counter where the job prints one.
 */
const withCommits = (dir) => { const commits = commitsIn(dir); return commits ? { commits } : {}; };

/** How many findings a delve pass's reviewer in job directory `dir` has written: its findings file once it is back, else
 *  its log's finding lines so far; absent with none, as for a fix batch. */
export const foundIn = (dir) => {
  const report = join(dir, 'review', 'findings.md');
  if (existsSync(report)) return { found: parseFindings(readFileSync(report, 'utf8')).length };
  const log = join(dir, 'review.log');
  const n = existsSync(log) ? new Set(loggedFindings(readFileSync(log, 'utf8')).map((f) => f.claim)).size : 0;
  return n ? { found: n } : {};
};

const jobsIn = (dir) => {
  const root = join(dir, 'jobs');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name)).flatMap((occasion) => {
    const started = new Date(statSync(join(root, occasion.name)).birthtimeMs).toISOString();
    const newest = newestLogIn(join(root, occasion.name));
    if (!newest) return [{ key: occasion.name, started, step: null, at: null, line: null, recent: [], progress: null }];
    const lines = newest.size ? lastLines(join(root, occasion.name, newest.f), 40) : [];
    const counter = lines.findLast((l) => PROGRESS.test(l))?.match(PROGRESS);
    return [{
      key: occasion.name,
      started,
      step: newest.f.replace(/\.log$/, ''),
      at: new Date(Math.max(newest.mtimeMs, guidedCommittedAtIn(join(root, occasion.name)) ?? 0)).toISOString(),
      line: lines.findLast((l) => !PROGRESS.test(l)) ?? null,
      recent: recentOf(lines),
      progress: counter ? { done: Number(counter[1]), of: Number(counter[2]) } : null,
      ...withCommits(join(root, occasion.name)),
      ...foundIn(join(root, occasion.name)),
    }];
  });
};

/** A fix run's batches still out, keyed `b<k>`: its job directories stay after a batch ends, and its record holds a
 *  batch once it has. */
const fixJobsIn = (runDir, record, id) => {
  const done = new Set((areaOf(record, id)?.batches ?? []).map((b) => `b${b.n}`));
  // A group's run keeps every area's jobs; area `id` shows only its own.
  const others = areasOfRecord(record).map((a) => a.area).filter((a) => a !== id);
  return jobsIn(runDir).filter((j) => !others.some((a) => j.key.startsWith(`${a}~`)))
    .map((j) => ({ ...verifyingOf(j), key: j.key.replace(/^.*~/, '') })).filter((j) => !done.has(j.key));
};

/** The fix run a lease's `fix-<N>` names, null for none: an old group's member, whose record names its group, as the
 *  run `fixRunsIn` folds it into. */
const runOfLease = (cfg, lease, record) => {
  const n = Number(/^fix-(\d+)$/.exec(lease.jobs ?? '')?.[1]) || null;
  return n && Array.isArray(record?.group) ? runNumbered(fixRunsIn(cfg), n)?.n ?? n : n;
};

/** The batches a fix run canceled after them ended with on area `id`, null for any other. */
const haltedAtOf = (record, id) => (record?.halted ? areaOf(record, id)?.batches.length ?? 0 : null);

/** A fix run's spend on area `id`'s batches back so far, and for a guided run what its open batch's fixer has spent
 *  (`open`); null for a guided run none of whose fixers' costs is known yet. */
const spentOf = (record, id, guided, open) => {
  const known = (areaOf(record, id)?.batches ?? []).filter((b) => b.costUsd != null);
  if (guided && known.length === 0 && open == null) return null;
  return known.reduce((sum, b) => sum + b.costUsd, open ?? 0);
};

/** What the Claude fixers of area `id`'s batches still out (`jobs`, `fixJobsIn`'s) have spent so far, from their
 *  transcripts under the lease's account (`runningFixerCostOf`); null where none is found, or the fixers run on Codex. */
const runningCostOf = (cfg, lease, id, jobs) => {
  if (lease.agent && lease.agent !== 'claude') return null;
  const costs = jobs.filter((j) => /^b\d+$/.test(j.key) && j.started).map((j) => runningFixerCostOf({ configDir: lease.configDir ?? cfg.claude?.configDir, prices: cfg.claude?.prices, area: id, key: j.key, since: j.started }));
  const known = costs.filter((c) => c != null);
  return known.length ? known.reduce((s, c) => s + c, 0) : null;
};

/** `dispatch`'s line for a parked job; `running it again after` is what it said before 2026-12-24. */
const LIMITED = /^(\S+) (\S+) .*: stopped by the usage limit; (?:parked until|running it again after) (\d{4}-[\d:.T-]+Z)/;

/**
 * When the usage limit holding `job` resets, as scour log `lines` last said (`dispatch`'s line naming the job's step),
 * or null for a job it does not hold: one whose own log has been written since is running again.
 */
export const limitedUntilIn = (lines, job) => {
  const said = lines.map((l) => LIMITED.exec(l)).findLast((m) => m && job.step && m[2].startsWith(job.step));
  return said && Date.parse(said[1]) >= Date.parse(job.at) ? said[3] : null;
};

const VERIFYING = /^skulkr: verifying the fixer/;
const ON_FLEET = /^skulkr: on the fleet as (\S+)/;

/**
 * A job as the Scour page reads it: `fleet`, the fleet task its last line hands work to, where it does; and a fix or
 * repair job whose last line hands its commits to their verify, as on that verify: `step` `verify`, `of` the step it
 * verifies, and no progress until the fleet's is added (the log's last counter is the fixer's commits).
 */
export const verifyingOf = (job) => {
  const fleet = ON_FLEET.exec(job.line ?? '')?.[1] ?? null;
  const handed = job.step && /^(fix|repair-.+)$/.test(job.step) && (fleet || VERIFYING.test(job.line ?? ''));
  if (handed) return { ...job, step: 'verify', of: job.step, fleet, progress: null };
  return fleet ? { ...job, fleet } : job;
};

/**
 * `list`'s (`ledgerListOf`'s) live jobs with what `progress` (a runner's `progress()`: task to `{ done, total, tests,
 * checks }`) knows of them: a job on the fleet takes its fleet task's count; any other, the runner's own job for that
 * batch and step (a task ending `<area>~<key>-<step>`), its count where the log gave none, and its `tests` and `checks`.
 */
export const withJobProgress = (list, progress) => list.map((l) => {
  if (!l.running?.jobs.length || progress.size === 0) return l;
  const own = (j) => [...progress].find(([task]) => task.endsWith(`${l.area}~${j.key}-${(j.of ?? j.step ?? '').replace(/^verify-.*/, 'verify')}`))?.[1];
  return {
    ...l,
    running: { ...l.running, jobs: l.running.jobs.map((j) => {
      const fleet = j.fleet ? progress.get(j.fleet) : undefined;
      if (fleet?.total) return { ...j, progress: { done: fleet.done, of: fleet.total } };
      const p = own(j);
      if (!p) return j;
      return {
        ...j,
        ...(j.progress === null && j.step !== 'verify' && p.total ? { progress: { done: p.done, of: p.total } } : {}),
        ...(p.tests ? { tests: p.tests } : {}),
        ...(p.checks ? { checks: p.checks } : {}),
      };
    }) },
  };
});

/**
 * What the live process holding ledger `id` is doing: its `pid`, `since` it took the ledger, what it `does` (`delve`,
 * `fold`, `ingest`, `fix`, or null for a process that did not say), the occasion cap it runs to (a fix run's batches), a fix run's
 * `batches` (`{ n, ids }`, null for any other holder or a run started before they were recorded), its jobs out, and the last
 * `n` lines of its `scour.log`; null when no live process holds it.
 */
/** What a live scour holding area `id`'s ledger is doing (`delve`, `fix`, …), or null when none holds it. */
export const holderOf = (cfg, id) => liveScourOf(cfg, id, 0)?.does ?? null;

export const liveScourOf = (cfg, id, n = 8) => {
  const dir = ledgerDirOf(cfg, id);
  const lease = leaseAt(join(dir, 'lock'));
  if (!heldAlive(lease)) return null;
  const log = scourLogOf(cfg, id);
  // A fix run keeps its jobs in its own run directory (`fix-<N>`), one per batch, keyed `b<k>`.
  // A canceled fix run has no more batches than it ended with, so what is left of it is its landing.
  const record = lease.jobs ? readJson(join(scourStateDirOf(cfg), lease.jobs, 'record.json')) : null;
  const haltedAt = haltedAtOf(record, id);
  const jobs = lease.jobs ? fixJobsIn(join(scourStateDirOf(cfg), lease.jobs), record, id) : jobsIn(dir);
  const logged = existsSync(log) && statSync(log).mtimeMs >= Date.parse(lease.at);
  const recent = logged ? lastLines(log, 40) : [];
  // Only a job a usage limit holds carries `limitedUntil`.
  const limitOf = (j) => { const until = limitedUntilIn(recent, j); return until ? { limitedUntil: until } : {}; };
  const paused = !lease.guided && !lease.landing && (lease.does === 'delve' || lease.does === 'fix') && isPaused(cfg, lease.does);
  return {
    pid: lease.pid,
    since: lease.at,
    // The account its jobs run under, as the card's badge: GPT on Codex; null for plain `.claude` or an older lease.
    account: leaseBadgeOf(lease),
    does: lease.does ?? null,
    max: haltedAt ?? lease.max ?? null,
    // A `scour fix --land` run, which goes straight to its landing.
    landing: Boolean(lease.landing),
    // A spot fix (`scour fix --spot`): one defect its delve found again and again.
    spot: Boolean(lease.spot),
    // A guided fix run (`scour drive`), whose fixer is a Claude Code session.
    guided: Boolean(lease.guided),
    // Asked to end after its current pass or batch (`scourHalt.mjs`).
    halted: isHalted(cfg, id),
    // Held before its next pass or batch while its kind is paused (`scourPause.mjs`); a guided run never holds.
    paused,
    // Holding now, its current pass or batch done: `waitWhilePaused` said so last in its log.
    held: paused && logged && / paused; waiting for /.test(lastLines(log, 1)[0] ?? ''),
    batches: lease.batches ?? null,
    // A triage job's work: how many defects await a ruling, and how many it reads for a shared cause.
    ...(lease.triage ? { triage: lease.triage } : {}),
    // A fix run's lease names its run directory, `fix-<N>`; its branches are `<prefix><N>-…` (`scour59`).
    run: runOfLease(cfg, lease, record),
    // Where the area's record and jobs live: an old group's member keeps its own run directory.
    runDir: lease.jobs ? join(scourStateDirOf(cfg), lease.jobs) : null,
    // A fix run's spend: its batches back so far, and what the fixer of a batch still out has spent; null for a delve.
    spentUsd: lease.jobs ? spentOf(record, id, Boolean(lease.guided), lease.guided ? openBatchCostOf(cfg, join(scourStateDirOf(cfg), lease.jobs), id, record) : runningCostOf(cfg, lease, id, jobs)) : null,
    jobs: jobs.map((j) => ({ ...j, ...limitOf(j) })),
    log: logged ? lastLines(log, n) : [],
  };
};
