/**
 * Leases on disk, shared by every process that runs a round: a file created with `wx` holds a thing for
 * one process, and a lease whose process has died is taken back. Node tree slots, the merge lock and the
 * plan lock are all leases.
 */
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, writeSync, closeSync } from 'node:fs';
import { uptime } from 'node:os';
import { dirname, join } from 'node:path';
import { sleep } from './after.mjs';
import { readJson, writeJson } from './json.mjs';

/** When this machine booted, in ms since the epoch, or NaN when the sandbox denies the query. */
export const bootedAt = () => {
  try {
    return Date.now() - uptime() * 1000;
  } catch (error) {
    if (error.info?.code !== 'EPERM') throw error;
    return NaN;
  }
};

/** Leeway for the boot time against a record's own clock reading. */
const BOOT_SLACK_MS = 60_000;

/**
 * Whether process `pid` is alive. EPERM means it is, owned by someone else. `since`, when given, is when the record
 * naming `pid` was written: one written before this machine booted names a pid that may since have been reused, and is dead.
 */
export const pidAlive = (pid, since, booted = bootedAt()) =>
  Number.isInteger(pid) && pid > 0 && sinceBoot(since, booted) && answers(pid) && !startedAfter(pid, since);

/** Leeway for a process's start time, read to the second, against the record it wrote. */
const START_SLACK_MS = 5_000;

/**
 * Whether process `pid` started after `since`, the time its record was written: then it is another process that got the
 * pid once the record's own had died without clearing it (round 52's status.json, left by a stopped run, read as live
 * on 2026-11-22). False when either time cannot be read.
 */
const startedAfter = (pid, since) => {
  const at = Date.parse(since);
  if (!Number.isFinite(at)) return false;
  let started;
  try {
    started = Date.parse(execFileSync('ps', ['-p', String(pid), '-o', 'lstart='], { encoding: 'utf8', timeout: 5_000 }).trim());
  } catch {
    return false;
  }
  return Number.isFinite(started) && started > at + START_SLACK_MS;
};

const sinceBoot = (since, booted) => !(Date.parse(since) < booted - BOOT_SLACK_MS);

/** Whether `target` (a pid, or a negated process group id) takes a signal. EPERM means it is alive, someone else's. */
const answers = (target) => {
  try {
    process.kill(target, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/** What a lease file says, or `undefined` when it is gone or unreadable. */
export const leaseAt = readJson;

/**
 * Whether what a record (a lease, a ticket, a run's status) names is alive: its `pid`, or its process `group` (a job
 * that outlives the process that started it), written at its `at` or `started`.
 */
export const heldAlive = (record) => {
  if (!record) return false;
  const since = record.at ?? record.started;
  const { group } = record;
  return pidAlive(record.pid, since) || (Number.isInteger(group) && group > 0 && sinceBoot(since, bootedAt()) && answers(-group));
};

const create = (path, holder) => {
  const fd = openSync(path, 'wx');
  try {
    writeSync(fd, JSON.stringify(holder));
  } finally {
    closeSync(fd);
  }
};

/**
 * Takes the lease back when its holder is dead. Renaming moves exactly one file away even when two
 * processes race; if what moved turns out to be a live holder's new lease, it is linked back.
 */
const reclaim = (path) => {
  const held = leaseAt(path);
  // A half-written file reads as undefined; only a lease naming a dead pid is taken back.
  if (!held || heldAlive(held)) return false;
  const aside = `${path}.stale-${process.pid}-${Date.now()}`;
  try {
    renameSync(path, aside);
  } catch {
    return false;
  }
  const moved = leaseAt(aside);
  if (moved && heldAlive(moved)) {
    try {
      linkSync(aside, path);
    } catch { /* someone holds it again either way */ }
    rmSync(aside, { force: true });
    return false;
  }
  rmSync(aside, { force: true });
  return true;
};

/** Removes the lease at `path` when its holder is dead, as a taker would before taking it. Answers whether it did. */
export const clearDeadLease = (path) => reclaim(path);

/**
 * Takes the lease at `path` for this process, recording `{ pid, at, ...about }`. Answers a `release`
 * function, or `undefined` when a live process holds it.
 */
export const takeLease = (path, about = {}) => {
  // A holder that gave the lease up to a waiter, and has finished what it gave it up for, goes first.
  const first = claimsOf(path).find((c) => c.ready);
  if (first && first.pid !== process.pid) return undefined;
  mkdirSync(dirname(path), { recursive: true });
  const holder = { pid: process.pid, at: new Date().toISOString(), ...about };
  for (let tries = 0; tries < 2; tries++) {
    try {
      create(path, holder);
      rmSync(claimFile(path), { force: true });
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        if (leaseAt(path)?.pid === process.pid) rmSync(path, { force: true });
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!reclaim(path)) return undefined;
    }
  }
  return undefined;
};

/** Adds `about` to the lease at `path` while this process holds it. */
export const amendLease = (path, about) => {
  const held = leaseAt(path);
  if (held?.pid === process.pid) writeJson(path, { ...held, ...about });
};

/** Whether a live waiter for the lease at `path` announced before this process did (any, before it announces), unless
 *  this process gave the lease up and is ready to take it back, which goes first. */
const queuedBehind = (path, since) =>
  !claimsOf(path).some((c) => c.ready && c.pid === process.pid)
  && waitersOf(path).some((w) => since === undefined || Date.parse(w.at) < since);

/** Waits for the lease at `path`, polling every `pollMs`, and answers its `release`. Waiters take it in the order they
 *  began waiting, so one cannot lose every race to later arrivals. `onWait(holder)` hears once that it waits. */
/** @param {string} path @param {object} [about] @param {{ pollMs?: number, onWait?: (holder: any) => void }} [opts] */
export const waitForLease = async (path, about = {}, { pollMs = 15_000, onWait } = {}) => {
  let unannounce = () => {};
  let since;
  try {
    for (let waited = false; ; waited = true) {
      const release = queuedBehind(path, since) ? undefined : takeLease(path, about);
      if (release) return release;
      if (!waited) {
        since = Date.now();
        unannounce = announceWait(path, about, since);
        onWait?.(leaseAt(path));
      }
      await sleep(pollMs);
    }
  } finally {
    unannounce();
  }
};

/**
 * Says that this process waits for the lease at `path`, so a holder about to spend a while not needing it can give it
 * up (`yieldLease`). Answers a function that takes the announcement down.
 */
export const announceWait = (path, about = {}, at = Date.now()) => {
  const waiting = join(`${path}.waiting`, `${process.pid}.json`);
  writeJson(waiting, { pid: process.pid, at: new Date(at).toISOString(), ...about });
  return () => rmSync(waiting, { force: true });
};

/** The live records in directory `dir`, one per process, oldest first by `key`. */
const liveIn = (dir, key) => {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => /^\d+\.json$/.test(n)).map((n) => readJson(join(dir, n))).filter(heldAlive)
    .sort((a, b) => Date.parse(a[key]) - Date.parse(b[key]));
};

/** The live processes waiting for the lease at `path`, other than this one, longest waiting first. */
export const waitersOf = (path) => liveIn(`${path}.waiting`, 'at').filter((w) => w.pid !== process.pid);

const claimFile = (path, pid = process.pid) => join(`${path}.next`, `${pid}.json`);
/** The live claims on the lease at `path` by holders that gave it up, first given up first. */
const claimsOf = (path) => liveIn(`${path}.next`, 'yielded');

/**
 * Gives up the lease at `path`, held through `release`, while this process does something that does not need it, and
 * claims it back: once `readyLease` says that is done, no other process takes it before this one. Until then any may.
 */
export const yieldLease = (path, release, about = {}) => {
  const at = new Date().toISOString();
  writeJson(claimFile(path), { pid: process.pid, at, yielded: at, ready: false, ...about });
  release();
};

/** Marks this process's claim on the lease at `path` ready, so it takes the lease ahead of any process without one. */
export const readyLease = (path) => {
  const claim = readJson(claimFile(path));
  if (claim) writeJson(claimFile(path), { ...claim, ready: true });
};

/** Drops this process's claim on the lease at `path`, if it has one. */
export const dropClaim = (path) => rmSync(claimFile(path), { force: true });

const sleepSync = (ms) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * Rewrites the JSON file at `path` as `change(what it holds, or {})` answers, under the lease `<path>.lock`, so two
 * processes changing it at once each keep the other's change. Waits up to `waitMs` for the lease, then throws. Answers
 * what it wrote. @param {string} path @param {(was: any) => any} change @param {{ waitMs?: number, space?: number }} [opts]
 */
export const updateJson = (path, change, { waitMs = 30_000, space = undefined } = {}) => {
  const lock = `${path}.lock`;
  const until = Date.now() + waitMs;
  let release;
  while (!(release = takeLease(lock, { does: 'update' }))) {
    if (Date.now() > until) throw new Error(`${path}: another process held its lock past ${waitMs / 1000}s`);
    sleepSync(25);
  }
  try {
    const was = readJson(path);
    const now = change(was && typeof was === 'object' ? was : {});
    writeJson(path, now, space);
    return now;
  } finally {
    release();
  }
};
