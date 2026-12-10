/**
 * The verify pool (docs/scour.md "Verify pool"): scour fix runs that need a verify at about the same time share one.
 * Each run's verify becomes a request in `<scour state>/verify-pool/<plain|gui>/requests/`; whichever waiting run takes
 * a lane's lease leads, holding while another live fix run's fixer has reached its final check (up to
 * `saturate.verifyPool.hold` seconds from the oldest request), then claims every request queued and runs them as one
 * (`scourVerifyPoolRun.mjs`). A member answered `solo` verifies alone, as it would with no pool.
 */
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { sleep } from './after.mjs';
import { CHECKS_PROOF } from './config.mjs';
import { liveScourOf } from './delveLive.mjs';
import { heldAlive, takeLease } from './lease.mjs';
import { removeWorktree } from './batch.mjs';
import { jobDir } from './jobs.mjs';
import { readJson } from './json.mjs';
import { readIf } from './text.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { verdictIn } from './verify.mjs';
import { deadTreesIn, runPool } from './scourVerifyPoolRun.mjs';

/** How long a pool run's directory is kept. */
const KEEP_RUNS_MS = 86_400_000;

export const poolDirOf = (cfg, gui) => join(scourStateDirOf(cfg), 'verify-pool', gui ? 'gui' : 'plain');

/** Whether the commits in `mbox` are the ones their job's own final check passed at, nothing left uncommitted. */
export const provenMbox = (mbox) => {
  const dir = dirname(mbox);
  const proof = readIf(join(dir, CHECKS_PROOF)).trim();
  const last = [...readIf(mbox).matchAll(/^From ([0-9a-f]{40}) /gm)].at(-1)?.[1];
  return Boolean(proof) && proof === last && readIf(join(dir, 'uncommitted.txt')).trim() === '';
};

/** The queued requests in `dir`, with their directory: complete ones only, those of dead processes removed. */
const requestsIn = (dir) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((id) => {
    const at = join(dir, id);
    const req = readJson(join(at, 'request.json'));
    if (!req) return [];
    if (!heldAlive(req)) {
      rmSync(at, { recursive: true, force: true });
      return [];
    }
    return [{ ...req, dir: at }];
  });
};

/** Requests not yet answered and not held by a live leader. */
const unclaimed = (reqs) => reqs.filter((r) => !existsSync(join(r.dir, 'result.json')) && !heldAlive(readJson(join(r.dir, 'claimed.json'))));

const FINAL = /^skulkr: final:/m;
const TAIL_BYTES = 64 * 1024;

/** The last {@link TAIL_BYTES} of the file at `path`. */
const tailOf = (path) => {
  const { size } = statSync(path);
  const length = Math.min(size, TAIL_BYTES);
  const buffer = Buffer.alloc(length);
  const fd = openSync(path, 'r');
  try { readSync(fd, buffer, 0, length, size - length); } finally { closeSync(fd); }
  return buffer.toString('utf8');
};

/**
 * The run directories of live fix runs, other than `except`, whose fixer or repair job has reached its final check
 * and not yet come home: each will ask for a verify within minutes.
 */
export const nearDoneIn = (cfg, except = new Set()) => {
  const state = scourStateDirOf(cfg);
  if (!existsSync(state)) return [];
  // A group's run is live on each of its areas, but is one run directory.
  return [...new Set(readdirSync(state).flatMap((id) => {
    const live = liveScourOf(cfg, id, 0);
    if (live?.does !== 'fix' || !live.run) return [];
    const runDir = join(state, `fix-${live.run}`);
    if (except.has(runDir)) return [];
    const jobs = join(runDir, 'jobs');
    if (!existsSync(jobs)) return [];
    const near = readdirSync(jobs).some((batch) => readdirSync(join(jobs, batch)).some((f) => {
      const role = /^(fix|repair-\d+)\.log$/.exec(f)?.[1];
      if (!role || existsSync(join(jobs, batch, role, 'exit'))) return false;
      return FINAL.test(tailOf(join(jobs, batch, f)));
    }));
    return near ? [runDir] : [];
  }))];
};

/** Drops pool runs older than {@link KEEP_RUNS_MS} and worktrees of pool runs whose process died. */
const tidy = (cfg, root, kindDir) => {
  const runs = join(kindDir, 'runs');
  if (existsSync(runs)) {
    for (const r of readdirSync(runs)) {
      try { if (Date.now() - statSync(join(runs, r)).mtimeMs > KEEP_RUNS_MS) rmSync(join(runs, r), { recursive: true, force: true }); } catch { /* gone */ }
    }
  }
  for (const tree of deadTreesIn(cfg, root, (pid) => heldAlive({ pid }))) removeWorktree(root, tree);
};

/**
 * A verify pool for this process's fix runs: `verify(ctx, area, mbox, { gui, label, extra })` answers a verdict as
 * `repair.mjs`'s `verifyJob` does, pooled where another run asks at about the same time; `solo(…)` is that
 * `verifyJob`, for a member the pool sends back. `pollMs` paces both waiting and the leader's hold.
 * @param {{ hold?: number, lanes?: number }} opts
 * @param {{ solo: (ctx: any, area: any, mbox: string, opts: any) => Promise<any>, pollMs?: number, now?: () => number }} deps
 */
export const createVerifyPool = ({ hold = 600, lanes = 2 } = {}, { solo, pollMs = 5_000, now = Date.now }) => {
  /** Waits while a live fix run outside the queue is near done, until `hold` seconds past the oldest request. */
  const holdFor = async (ctx, reqDir, oldest, logSay) => {
    for (let told = false; now() < oldest + hold * 1000; told = true) {
      const asked = new Set(unclaimed(requestsIn(reqDir)).map((r) => r.runDir));
      const near = nearDoneIn(ctx.cfg, asked);
      if (!near.length) return;
      if (!told) logSay(`verify pool: holding up to ${Math.round((oldest + hold * 1000 - now()) / 1000)}s for ${near.map((d) => basename(d)).join(', ')}, near done`);
      await sleep(pollMs);
    }
  };

  const lead = async (ctx, kindDir, gui, logSay) => {
    const reqDir = join(kindDir, 'requests');
    const first = unclaimed(requestsIn(reqDir));
    if (!first.length) return;
    tidy(ctx.cfg, ctx.root, kindDir);
    // While one leader holds, no other lane leads: the requests arriving meanwhile are the ones it holds for.
    const holdFile = join(kindDir, 'hold.json');
    writeFileSync(holdFile, `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`);
    let members = [];
    try {
      await holdFor(ctx, reqDir, Math.min(...first.map((r) => Date.parse(r.at))), logSay);
      // Claimed before the hold ends, so no other lane's leader takes the same requests.
      members = unclaimed(requestsIn(reqDir));
      for (const m of members) writeFileSync(join(m.dir, 'claimed.json'), `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`);
    } finally {
      rmSync(holdFile, { force: true });
    }
    if (!members.length) return;
    const runDir = join(kindDir, 'runs', `${process.pid}-${Date.now()}`);
    let results;
    try {
      results = await runPool(ctx, members.map((m) => ({ ...m, mbox: join(m.dir, 'area.mbox') })), { gui, runDir, say: logSay });
    } catch (error) {
      logSay(`verify pool: failed (${error.message ?? error}); each member verifies alone`);
      results = Object.fromEntries(members.map((m) => [m.id, { solo: `the pool failed: ${error.message ?? error}` }]));
    }
    for (const m of members) {
      const tmp = join(m.dir, `result.json.${process.pid}`);
      writeFileSync(tmp, `${JSON.stringify(results[m.id] ?? { solo: 'the pool gave it no answer' })}\n`);
      renameSync(tmp, join(m.dir, 'result.json'));
    }
  };

  const verify = async (ctx, area, mbox, { gui = false, label, extra = [] }) => {
    const kindDir = poolDirOf(ctx.cfg, gui);
    const id = `${process.pid}-${Date.now()}-${randomBytes(3).toString('hex')}`;
    const dir = join(kindDir, 'requests', id);
    mkdirSync(dir, { recursive: true });
    const to = jobDir(ctx.nightDir, area.id, `verify-${label}-pool${gui ? '-gui' : ''}`);
    rmSync(to, { recursive: true, force: true });
    const log = (line) => { mkdirSync(dirname(to), { recursive: true }); writeFileSync(`${to}.log`, `${line}\n`, { flag: 'a' }); };
    const logSay = (line) => { log(line); ctx.say(line); };
    copyFileSync(mbox, join(dir, 'area.mbox'));
    const req = { id, pid: process.pid, at: new Date().toISOString(), area: area.id, commit: ctx.commit, runDir: ctx.nightDir, to, extra, proven: !gui && provenMbox(mbox) };
    writeFileSync(join(dir, 'request.json.tmp'), `${JSON.stringify(req)}\n`);
    renameSync(join(dir, 'request.json.tmp'), join(dir, 'request.json'));
    log(`skulkr: waiting in the verify pool${gui ? ' (GUI part)' : ''}`);
    let result;
    try {
      for (;;) {
        result = readJson(join(dir, 'result.json'));
        if (result) break;
        const claim = readJson(join(dir, 'claimed.json'));
        if (claim && !heldAlive(claim)) rmSync(join(dir, 'claimed.json'), { force: true });
        if ((!claim || !heldAlive(claim)) && !heldAlive(readJson(join(kindDir, 'hold.json')))) {
          for (let k = 1; k <= lanes && !readJson(join(dir, 'result.json')); k++) {
            const release = takeLease(join(kindDir, `lane-${k}.lock`), { area: area.id });
            if (!release) continue;
            try { await lead(ctx, kindDir, gui, logSay); } finally { release(); }
          }
          if (readJson(join(dir, 'result.json'))) continue;
        }
        await sleep(pollMs);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    if (result.dir) {
      log(`skulkr: the pool's verdict is in ${result.dir}`);
      return { ...verdictIn(result.dir), dir: result.dir, gui };
    }
    log(`skulkr: verifying alone: ${result.solo}`);
    ctx.say(`verify ${area.id}: alone, ${result.solo}`);
    return solo(ctx, area, mbox, { gui, label, extra });
  };

  return { verify };
};
