/**
 * Launching one job of an area: on whichever slot frees first, moving to another node when one turns it away, waiting
 * while no node has room, and reusing a resumed round's result that already came home.
 */
import { cpSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { sleep } from './after.mjs';
import { isFinished, reviewText } from './findings.mjs';
import { localCfg, pinAccount } from './account.mjs';
import { STARTED, runJob } from './jobs.mjs';
import { OVERAGE } from './progress.mjs';
import { quotaHoldOf, waitForQuota } from './quotaGate.mjs';
import { LOCAL, accountOf, quotaNodeOf, recordReading } from './quotaStore.mjs';
import { readIf } from './text.mjs';
import { readJson } from './json.mjs';
import { createWaker } from './scourCut.mjs';
import { agentFor, settingOf, stageOf } from './agent/index.mjs';

const minutesSince = (t0) => (Date.now() - t0) / 60_000;
/** How many times a job that never reached its node is launched before its area is recorded incomplete. */
const LAUNCHES = 3;
const RELAUNCH_WAIT_MS = 60_000;
/** How many minutes a job waits, one launch a minute, for a node to make room for its tree: a refusal for room
 *  never counts toward {@link LAUNCHES}, since no node being free is not the job failing. */
const ROOM_WAITS = 120;
/** How many times a placing runner may turn a job away, one launch a minute, before it is recorded not launched. */
const REFUSALS = 120;

/** Roles that run in fixer slots, never on a node that takes no fixers: each runs the project's code. */
const FIX_ROLES = new Set(['fix', 'repair', 'conflict', 'scanProve', 'verify']);
/** Roles whose job hands back commits as `fix.mbox`. */
const COMMITTING = new Set(['fix', 'repair', 'conflict', 'scanProve']);

/** The slots `role`'s job takes: a fixer or repair under `--local-fix` takes this machine's (`localFix`). */
export const poolFor = (ctx, role) => (ctx.localFix && COMMITTING.has(role) ? 'localFix' : FIX_ROLES.has(role) ? 'fix' : 'review');

/** The ceiling a job's `--max-budget-usd` came from: a reviewer's `review` (a scan's verify lays its own over it),
 *  else its stage's along the chain. */
const budgetOf = (budget, role) => (role.startsWith('review') ? budget.review : settingOf(budget, stageOf(role)));

/**
 * A job's earlier result, when a resumed round finds one that came home whole: an exit code, a reply that is
 * not an error (a usage-limit refusal is), and for a committing job its mbox; for a verify job, its verdict.
 * Answers undefined to run it again.
 */
export const cameHome = (spec, role, cfg) => {
  if (role === 'verify') {
    const exit = readIf(join(spec.to, 'verify.exit')).trim();
    return exit === '' ? undefined : { exit, raw: '' };
  }
  const exit = readIf(join(spec.to, 'exit')).trim();
  if (exit === '' || (COMMITTING.has(role) && !existsSync(join(spec.to, 'fix.mbox')))) return undefined;
  const agent = agentFor(cfg, role);
  const raw = readIf(join(spec.to, agent.resultFile));
  if (!raw.trim()) return undefined;
  const result = agent.resultOf(raw, { cfg, role });
  if (result.error) return undefined;
  if (role.startsWith('review') && !isFinished(reviewText(readIf(join(spec.to, 'findings.md')), result.reply))) return undefined;
  return { exit, raw };
};

/** The model role each of an area's job directories ran as, or undefined for one that runs no model (a verify). */
const roleOfDir = (name) => (/^T?[AB]$/.test(name) ? `review-${name}` : /^match(-T)?$/.test(name) ? 'match' : name === 'fix' ? 'fix' : /^repair-\d+$/.test(name) ? 'repair' : undefined);

/**
 * Whether area `id` would cost nothing new on a resume: its reviews came home, as did every model job it started
 * after them, and its fixer did too unless its reviews left nothing to fix. Each would be reused (`dispatch`).
 */
export const isPaidFor = (cfg, nightDir, id) => {
  const dir = join(nightDir, 'jobs', id);
  if (!existsSync(dir)) return false;
  const names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  const home = (name) => Boolean(cameHome({ to: join(dir, name) }, roleOfDir(name), cfg));
  if (!home('A') || !home('B')) return false;
  if (!names.every((name) => !roleOfDir(name) || home(name))) return false;
  if (names.includes('fix')) return true;
  const record = join(nightDir, 'areas', id);
  const matched = readJson(join(record, 'match.json'));
  return Boolean(matched) && matched.a.length + matched.b.length === 0 && !existsSync(join(record, 'carried.json'));
};

/**
 * A finished review of `area` from an earlier run at this round's commit (`ctx.earlierNights`), over the same files,
 * copied into `spec.to`: a stopped round's reviews are not paid for twice. Answers it as {@link cameHome} does.
 */
export const earlierReview = (ctx, area, role, spec) => {
  if (!role.startsWith('review') || !area.files) return undefined;
  const files = `${area.files.join('\n')}\n`;
  for (const night of ctx.earlierNights ?? []) {
    if (readIf(join(night, 'areas', area.id, 'files.txt')) !== files) continue;
    const to = join(night, relative(ctx.nightDir, spec.to));
    const found = cameHome({ to }, role, ctx.cfg);
    if (!found) continue;
    cpSync(to, spec.to, { recursive: true, preserveTimestamps: true });
    ctx.say?.(`${role} ${area.id}: reusing the finished review from ${night}`);
    return found;
  }
  return undefined;
};

/**
 * How long a job that came home took when it ran: from its `started` stamp to when its `exit` was written, or 0 where
 * either is missing (a verify job writes no stamp). A reused job reports these, so a resumed round's log and record
 * keep the minutes it first took.
 */
export const earlierMinutes = (dir) => {
  const started = Date.parse(readIf(join(dir, STARTED)).trim());
  const exit = join(dir, existsSync(join(dir, 'exit')) ? 'exit' : 'verify.exit');
  if (!Number.isFinite(started) || !existsSync(exit)) return 0;
  return Math.max(0, (statSync(exit).mtimeMs - started) / 60_000);
};

/** How long past a usage limit's reset a job waits before it runs again, so it does not meet the limit still in force. */
const LIMIT_SLACK_MS = 2 * 60_000;
/** How often a parked job looks at the clock and at whether its run was ended: a machine that slept past the reset goes
 *  on at once. */
const PARK_POLL_MS = 30_000;

/** Waits until `at` (ms), until `isMoved()` says the job's account is another now, or until `over()` says the run ended,
 *  whichever is first; answers false for the last. */
const parkUntil = async (at, over, isMoved, { sleep: nap, haltWatches = [] }) => {
  const waker = nap ? null : createWaker(haltWatches);
  try {
    while (Date.now() < at) {
      if (over()) return false;
      if (isMoved()) return true;
      const ms = Math.min(at - Date.now(), PARK_POLL_MS);
      await (nap ? nap(ms) : waker?.sleepFor(ms));
    }
    return true;
  } finally {
    waker?.close();
  }
};

/**
 * Runs one job of `area` as `role`. Answers where it ran, how long it took, the model's reply, and the job's usage
 * record (also passed to `ctx.usage`, which counts it against the night and logs it); a verify job runs no model
 * and has no usage.
 *
 * A model job waits for its account's limits first (`quotaGate.mjs`), taking no slot; a run stopped, halted, or past its
 * deadline ends the wait, and the job answers `held`, having never launched; so does one of a `ctx.refuseHeld`, whose wait
 * for a hold would keep a lock others need. One the account's usage limit stopped is parked until the limit resets, its
 * slots given back and its run keeping its lease and lane, and ends the same ways. Its account is the one the agents table
 * names as it launches (`claudeDirOf`), so `spec.shell` may be a function of the config fixed on it, and a job held or parked
 * goes on once the table names another. With nothing to wait for, a job of a run told to stop still launches.
 */
export const dispatch = async (ctx, area, role, spec) => {
  const model = role !== 'verify';
  const earlier = cameHome(spec, role, ctx.cfg) ?? earlierReview(ctx, area, role, spec);
  if (earlier) {
    const { reply, record } = model ? agentFor(ctx.cfg, role).resultOf(earlier.raw, { cfg: ctx.cfg, role }) : { reply: '', record: {} };
    const usage = model ? { area: area.id, role, node: 'earlier', ...record, exit: earlier.exit, reused: true } : undefined;
    if (usage) ctx.usage(usage);
    return { status: 0, launched: true, node: 'earlier', minutes: earlierMinutes(spec.to), reply, usage };
  }
  let roomWaits = 0;
  let refusals = 0;
  let firstRefused;
  let limitedUntil;
  let unheld = 0;
  const agentOf = () => agentFor(ctx.cfg, role);
  // The account the job spends: a local fixer's is this machine's, whatever the runner's nodes are signed in to.
  const fixesHere = Boolean(ctx.localFix) && COMMITTING.has(role);
  const spends = fixesHere ? localCfg(ctx.cfg, ctx.localFix) : ctx.cfg;
  const quotaNode = fixesHere ? LOCAL : quotaNodeOf(ctx.cfg, ctx.runner);
  const over = (held) => Boolean((held && ctx.refuseHeld) || ctx.stopped?.() || ctx.halted?.() || (ctx.deadline && new Date() >= ctx.deadline));
  const heldAnswer = () => {
    const { record } = agentOf().resultOf('', { cfg: ctx.cfg, role });
    return { status: 1, launched: false, held: true, node: 'none', minutes: 0, reply: '', usage: { area: area.id, role, node: 'none', ...record, exit: '' } };
  };
  for (let launches = 1; ; launches++) {
    const quota = model ? await waitForQuota(spends, agentOf(), { node: quotaNode, say: ctx.say, label: `${role} ${area.id}`, until: over, sleep: ctx.sleep, watches: ctx.haltWatches }) : null;
    if (quota && !quota.go) return heldAnswer();
    const slot = await ctx.acquire(poolFor(ctx, role));
    // Under the local runner a model job also holds one of the machine's agents, whatever its role.
    const agentSlot = model && ctx.cfg.runner === 'local' ? await ctx.acquire('agent') : null;
    // A hold can come while it waited for its place, which may be hours: it gives the place up and waits for that instead.
    if (model && quotaHoldOf(spends, agentOf(), { node: quotaNode })) {
      agentSlot?.release();
      slot.release();
      quota.release(false);
      launches -= 1;
      continue;
    }
    // Its account from here until it ends, whatever the agents table names meanwhile.
    const mine = pinAccount(spends, quotaNode === LOCAL);
    if (model && agentOf().quota && quotaNode === LOCAL) ctx.onAccount?.(accountOf(mine).configDir);
    const t0 = Date.now();
    // What an earlier launch left would otherwise read as this one's answer if this one never runs.
    const clear = () => { for (const f of [STARTED, 'exit', agentOf().resultFile, 'fix.mbox', 'quota.json']) rmSync(join(spec.to, f), { force: true }); };
    if (model) clear();
    let result;
    try {
      result = await runJob({
        ...spec, shell: typeof spec.shell === 'function' ? spec.shell(mine) : spec.shell, cfg: ctx.cfg, runner: ctx.runner, frozen: ctx.frozen, base: ctx.base, slot,
        ...(model && agentOf().quota ? { onReading: (reading, node) => recordReading(accountOf(mine, node), reading, Date.now()) } : {}),
      });
    } finally {
      agentSlot?.release();
      slot.release();
      quota?.release(existsSync(join(spec.to, STARTED)));
    }
    let gaveUp = false;
    if (result.refused) {
      ctx.refuse(slot.node);
      refusals += 1;
      firstRefused ??= Date.now();
      const stopped = Boolean(ctx.stopped?.());
      // A placing runner relaunches each minute, up to REFUSALS times; a pinned run waits out each node's cooldown
      // instead, so it gets the same span of time, after which every node it may use has gone on refusing.
      gaveUp = stopped || (slot.placed ? refusals >= REFUSALS : Date.now() - firstRefused >= REFUSALS * RELAUNCH_WAIT_MS);
      if (!gaveUp) {
        ctx.say(`${role} ${area.id} refused by ${result.node ?? slot.node}, trying ${slot.placed ? 'again' : 'another node'}`);
        if (slot.placed) await sleep(RELAUNCH_WAIT_MS);
        // A refusal has its own limit, REFUSALS; it spends none of the launches a failed launch may retry with.
        launches -= 1;
        continue;
      }
      ctx.say(`${role} ${area.id} refused by ${result.node ?? slot.node}; ${stopped ? 'stop requested' : `refused ${refusals} times over ${Math.round((Date.now() - firstRefused) / 60_000)} min`}, so not launched`);
    }
    const node = result.node ?? slot.node;
    const exit = readIf(join(spec.to, model ? 'exit' : 'verify.exit')).trim();
    // A model that started and left no exit was cut off, by a timeout or a kill: it ran (and was paid for), so it is
    // never launched again.
    const ran = Boolean(exit) || (model && existsSync(join(spec.to, STARTED)));
    // Neither: the job never ran on the node, so there is no reply to read, only another launch to try.
    if (!gaveUp && result.status !== 0 && !ran && roomWaits < ROOM_WAITS && result.noRoom) {
      roomWaits += 1;
      launches -= 1;
      if (roomWaits === 1 || roomWaits % 10 === 0) ctx.say(`${role} ${area.id}: no node has room for its tree (${roomWaits} min waited); waiting`);
      await sleep(RELAUNCH_WAIT_MS);
      continue;
    }
    if (!gaveUp && result.status !== 0 && !ran && launches < LAUNCHES) {
      ctx.say(`${role} ${area.id} did not launch${slot.placed ? '' : ` on ${slot.node}`} (launch ${launches} of ${LAUNCHES}); trying again`);
      await sleep(RELAUNCH_WAIT_MS);
      continue;
    }
    if (!model) return { status: result.status, launched: Boolean(exit), node, minutes: minutesSince(t0), reply: '' };
    const agent = agentFor(ctx.cfg, role);
    const { reply, record, error } = agent.resultOf(readIf(join(spec.to, agent.resultFile)), { cfg: ctx.cfg, role });
    const account = accountOf(mine, quotaNode ?? node);
    // Stopped in overage, its own stream's or another job's: what it left is no answer. Its account is held now, so it waits
    // and runs again, whole, once a person clears that.
    if (record.subtype === OVERAGE) {
      const last = readJson(join(spec.to, 'quota.json'));
      if (last?.overage) recordReading(account, last, Date.now());
      clear();
      ctx.say(`${role} ${area.id}: stopped, since its account went into usage overage, which is billed; this try is not counted`);
      // With no hold to wait for (quota is off, or a person cleared it already), one more try is all it gets, or it would
      // launch again and again, each billed.
      if (!quotaHoldOf(spends, agent, { node: quotaNode ?? node }) && ++unheld > 1) {
        return { status: 1, launched: ran, node, minutes: minutesSince(t0), reply: '', usage: { area: area.id, role, node, ...record, exit: '' } };
      }
      launches -= 1;
      continue;
    }
    // The account's usage limit stopped it partway: what it left is not its answer. It is parked until the limit resets,
    // then runs again, whole, unless the run is stopped or past its deadline first (Mike, 2026-12-24).
    const reset = error ? agent.limitResetOf?.(reply, new Date()) ?? null : null;
    if (reset && !ctx.stopped?.() && !(ctx.deadline && reset >= ctx.deadline)) {
      // The Scour page reads this line (`limitedUntilIn`). A try the same limit refused again ran nothing, so it adds no
      // usage record.
      ctx.say(`${role} ${area.id}: stopped by the usage limit; parked until ${reset.toISOString()}`);
      if (reply && (limitedUntil !== reset.getTime() || record.costUsd > 0)) ctx.usage({ area: area.id, role, node, ...record, exit, limited: true });
      limitedUntil = reset.getTime();
      // Or until the agents table puts its jobs on another account, whose limits are its own.
      const isMoved = () => accountOf(spends, quotaNode ?? node).key !== account.key;
      if (!await parkUntil(Math.max(reset.getTime(), Date.now()) + LIMIT_SLACK_MS, () => over(true), isMoved, ctx)) return heldAnswer();
      if (isMoved()) {
        limitedUntil = undefined;
        ctx.say(`${role} ${area.id}: resumed, on ${accountOf(spends, quotaNode ?? node).label} now`);
      }
      launches -= 1;
      continue;
    }
    const usage = { area: area.id, role, node, ...record, exit };
    // Where the stream does not say it is in overage, its cache writes still can: this job counts, and the next waits. Not
    // where the config sets the stage's cache lifetime: five-minute writes are then its own asking.
    if (ctx.cfg.saturate?.guardMetered && settingOf(spends.claude?.cacheTtl, stageOf(role)) === undefined && agent.meteredOf?.(record)) recordReading(account, { at: Date.now(), overage: true }, Date.now());
    ctx.usage(usage);
    if (usage.budgetHit) ctx.say(`${role} ${area.id} stopped at its $${budgetOf(ctx.budget, role)} ceiling`);
    return { status: result.status, launched: ran, node, minutes: minutesSince(t0), reply, usage };
  }
};
