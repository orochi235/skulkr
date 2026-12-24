/**
 * Each Claude account's limits on disk, shared by every project on this machine (README "Quota"). An account is a config
 * directory on a node, and keeps a directory of its own under `quotaDir()`: `reading.json`, what its jobs last reported;
 * `hold.json`, the holds only a person clears and what they cleared; `probe.lease`, the one job starting to get a reading
 * where there is none recent; and `account.json`, which account it is. Many processes write them at once, each file whole
 * and under its own lock.
 *
 * `SKULKR_QUOTA` moves all of it, the thresholds and the status line files too, or with `off` turns quota off.
 *
 * @typedef {import('./quota.mjs').Reading} Reading
 * @typedef {{ key: string, label: string, configDir: string, node: string }} Account
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { accountNameOf, claudeDirOf, configDir } from './account.mjs';
import { readJson, writeJson } from './json.mjs';
import { leaseAt, takeLease, updateJson } from './lease.mjs';
import { DEFAULT_LIMITS, RECENT_MS, WINDOWS, holdsOf, isOver, isRecent, mergeReadings, readingFrom, readingOfStatusLine } from './quota.mjs';

/** This machine, as an account's node. */
export const LOCAL = 'local';
/** The node a job's account is kept under while its runner has yet to choose one. */
export const ANY_NODE = 'fleet';
/** How long a probe may take to bring a reading before another job takes its place. */
const PROBE_MS = 10 * 60_000;

/** Where accounts are kept, or null with quota off. @returns {string | null} */
export const quotaDir = (env = process.env) =>
  (env.SKULKR_QUOTA === 'off' ? null : env.SKULKR_QUOTA || join(homedir(), '.local', 'state', 'skulkr', 'quota'));

const limitsPath = (env = process.env) => (env.SKULKR_QUOTA ? join(env.SKULKR_QUOTA, 'limits.json') : join(homedir(), '.config', 'skulkr', 'quota.json'));

const fileOf = (account, name) => join(/** @type {string} */ (quotaDir()), encodeURIComponent(account.key), name);

/** The directory `account`'s files are in, made if it is not there, for a waiter to watch. */
export const accountDirOf = (account) => {
  const dir = fileOf(account, '.');
  mkdirSync(dir, { recursive: true });
  return dir;
};

/** Where a hold on `cfg`'s account on this machine appears, or null with quota off. */
export const holdPathOf = (cfg) => (quotaDir() ? fileOf(accountOf(cfg), 'hold.json') : null);

/** The account signed in at `dir` on `node`. @returns {Account} */
const accountAt = (dir, node = LOCAL) => {
  const at = resolve(dir.replace(/^~(?=\/|$)/, homedir()));
  return { key: `${node}:${at}`, label: `${accountNameOf(at)}${node === LOCAL ? '' : ` @${node}`}`, configDir: at, node };
};

/** The account `cfg`'s Claude jobs spend on `node` now (`claudeDirOf`), else this process's. */
export const accountOf = (cfg, node = LOCAL) => accountAt(claudeDirOf(cfg, node === LOCAL) ?? configDir(), node);

/** The node `cfg`'s jobs spend the account of: this machine where they run here (scour's own, `localScourConfigOf`, whatever
 *  the project's runner), else undefined, not known until the runner chooses.
 *  @returns {string | undefined} */
export const quotaNodeOf = (cfg, runner = undefined) => (runner?.onThisMachine || cfg?.runner === 'local' ? LOCAL : cfg?.quota?.node);

/** What the account's status line last wrote; only this machine's can be read. */
const statusLineOf = (account) => {
  if (account.node !== LOCAL) return null;
  const moved = process.env.SKULKR_QUOTA;
  return readingOfStatusLine(readJson(moved ? join(moved, 'statusline', `${account.label}.json`) : join(account.configDir, 'rate-limits.json')));
};

const limitsOf = (account) => {
  const own = readJson(limitsPath())?.[account.label];
  return { ...DEFAULT_LIMITS, ...Object.fromEntries(WINDOWS.flatMap((w) => (Number.isFinite(own?.[w]) ? [[w, own[w]]] : []))) };
};

const holdFileOf = (account) => {
  const raw = readJson(fileOf(account, 'hold.json'));
  return raw && typeof raw === 'object' ? raw : {};
};

/** Whether a person turned `account`'s holds off (`skulkr quota holds <account> off`), on every node: its work starts
 *  whatever its limits say, and none is stopped in overage. */
export const holdsOff = (account) => readJson(limitsPath())?.[account.label.split(' @')[0]]?.holds === false;

/** Stores the weekly and overage holds `reading` calls for that `hold.json` does not have. */
const placeHolds = (account, reading, limits, now) => {
  if (holdsOff(account)) return;
  const calledFor = (h) => ({
    ...(!h.weekly && !(now < (h.clearedUntil ?? 0)) && isOver(reading.weekly, limits.weekly, now) ? { weekly: now } : {}),
    // The reading that placed a hold a person has since cleared does not place it again.
    ...(!h.overage && reading.overage && !(reading.at <= (h.overageClearedAt ?? 0)) ? { overage: now } : {}),
  });
  if (Object.keys(calledFor(holdFileOf(account))).length) updateJson(fileOf(account, 'hold.json'), (h) => ({ ...h, ...calledFor(h) }));
};

/**
 * What is known of `account` at `now`. `recent` says its reading can be started on: after an overage hold is cleared, only
 * once a job has reported since, the status line being silent on overage; or that a job lately brought no reading at all.
 */
export const readAccount = (account, now) => {
  if (!quotaDir()) return { reading: null, hold: {}, clearedUntil: null, limits: DEFAULT_LIMITS, holds: [], recent: false };
  const limits = limitsOf(account);
  const stored = readingFrom(readJson(fileOf(account, 'reading.json')));
  const reading = mergeReadings(stored, statusLineOf(account), now);
  if (reading) placeHolds(account, { ...reading, overage: undefined }, limits, now);
  if (holdsOff(account)) return { reading, hold: {}, clearedUntil: null, limits, holds: [], recent: true };
  const { clearedUntil = null, overageClearedAt = 0, blindAt = -Infinity, weekly, overage } = holdFileOf(account);
  const hold = { ...(weekly ? { weekly } : {}), ...(overage ? { overage } : {}) };
  const fresh = overageClearedAt ? mergeReadings(stored && stored.at > overageClearedAt ? stored : null, null, now) : reading;
  return { reading, hold, clearedUntil, limits, holds: holdsOf({ reading, hold, clearedUntil, limits, now }), recent: isRecent(fresh, now) || now - blindAt < RECENT_MS };
};

const remember = (account) => writeJson(fileOf(account, 'account.json'), account);

/** Merges `reading` into what is known of `account`, and places the weekly or overage hold it calls for. */
export const recordReading = (account, reading, now) => {
  const good = readingFrom(reading);
  if (!quotaDir() || !good) return;
  // What a job read before a person cleared its overage says nothing about the account since.
  const stale = good.overage === true && good.at <= (holdFileOf(account).overageClearedAt ?? 0);
  const said = stale ? readingFrom({ ...good, overage: undefined }) : good;
  if (!said) return;
  remember(account);
  updateJson(fileOf(account, 'reading.json'), (was) => mergeReadings(readingFrom(was), said, now) ?? {});
  placeHolds(account, said, limitsOf(account), now);
};

/** Notes that a job ran on `account` and brought no reading, so for a while others start without one. */
export const noteNoReading = (account, now) => {
  if (!quotaDir()) return;
  remember(account);
  updateJson(fileOf(account, 'hold.json'), (h) => ({ ...h, blindAt: now }));
};

/** Clears `account`'s weekly hold until that window resets, and its overage hold, whose reading goes with it so that one
 *  job starts and says whether the account is still in overage. Answers the kinds it cleared. */
export const clearHold = (account, now) => {
  if (!quotaDir()) return [];
  const { reading, holds } = readAccount(account, now);
  const cleared = holds.map((h) => h.kind).filter((k) => k !== 'fiveHour');
  if (!cleared.length) return [];
  updateJson(fileOf(account, 'hold.json'), ({ weekly: _w, overage: _o, blindAt: _b, ...h }) => ({
    ...h,
    ...(cleared.includes('weekly') && reading?.weekly ? { clearedUntil: reading.weekly.resetsAt } : {}),
    ...(cleared.includes('overage') ? { overageClearedAt: now } : {}),
  }));
  if (cleared.includes('overage')) rmSync(fileOf(account, 'reading.json'), { force: true });
  return cleared;
};

/** Sets the percentages `account`'s work is held at, by its label. A weekly hold its reading is now under goes. */
export const setLimits = (account, next) => {
  const set = Object.fromEntries(WINDOWS.flatMap((w) => (next[w] === undefined ? [] : [[w, next[w]]])));
  if (Object.values(set).some((n) => !(n >= 1 && n <= 100))) throw new Error('a threshold is a percentage, 1 to 100');
  if (!quotaDir()) throw new Error('quota is off (SKULKR_QUOTA=off)');
  updateJson(limitsPath(), (all) => ({ ...all, [account.label]: { ...all[account.label], ...set } }), { space: 2 });
  const { reading, hold, limits } = readAccount(account, Date.now());
  if (hold.weekly && reading?.weekly && reading.weekly.used < limits.weekly) updateJson(fileOf(account, 'hold.json'), ({ weekly: _, ...h }) => h);
};

/** Turns `account`'s holds off, on every node, or back on. Holds already standing go with either. */
export const setHolds = (account, on) => {
  if (!quotaDir()) throw new Error('quota is off (SKULKR_QUOTA=off)');
  const [label] = account.label.split(' @');
  for (const a of knownAccounts(Date.now()).filter((k) => k.label.split(' @')[0] === label)) {
    updateJson(fileOf(a, 'hold.json'), ({ weekly: _w, overage: _o, ...h }) => h);
  }
  updateJson(limitsPath(), (all) => {
    const { holds: _, ...own } = all[label] ?? {};
    return { ...all, [label]: on ? own : { ...own, holds: false } };
  }, { space: 2 });
};

/** The Claude config directories in the home directory whose status line keeps its limits. */
const statusLineAccounts = () => {
  const names = (dir) => {
    try { return readdirSync(dir); } catch { return []; }
  };
  const moved = process.env.SKULKR_QUOTA;
  if (moved) {
    return names(join(moved, 'statusline')).map((n) => basename(n, '.json')).map((label) => ({
      ...accountAt(join(homedir(), label === 'CLAUDE' ? '.claude' : `.claude-${label.toLowerCase()}`)), label,
    }));
  }
  return names(homedir()).filter((n) => /^\.claude(-|$)/.test(n)).map((n) => accountAt(join(homedir(), n))).filter((a) => statusLineOf(a));
};

/** Every account with a reading, a hold, or a status line file, by label. @returns {Account[]} */
export const knownAccounts = (now) => {
  const dir = quotaDir();
  if (!dir) return [];
  let names = [];
  try { names = readdirSync(dir); } catch { /* none yet */ }
  const stored = names.flatMap((n) => {
    const raw = readJson(join(dir, n, 'account.json'));
    return raw?.configDir && raw.node ? [accountAt(raw.configDir, raw.node)] : [];
  }).filter((a) => {
    const { reading, holds } = readAccount(a, now);
    return reading || holds.length;
  });
  const labels = new Set(stored.map((a) => a.label));
  return [...stored, ...statusLineAccounts().filter((a) => !labels.has(a.label))].sort((a, b) => a.label.localeCompare(b.label));
};

/** `account`, and where its node is yet to be chosen ({@link ANY_NODE}), the same config directory's on every known node. */
export const nodesOf = (account, now) =>
  (account.node === ANY_NODE ? [account, ...knownAccounts(now).filter((a) => a.configDir === account.configDir && a.key !== account.key)] : [account]);

/** Whether a job has reported on `account` since `since`, when a probe was taken. A probe is taken only with no recent
 *  reading, so one a little older than `since` is a node's clock behind this machine's. */
export const hasReportedSince = (account, since, now) =>
  Boolean(quotaDir()) && nodesOf(account, now).some((a) => (readJson(fileOf(a, 'reading.json'))?.at ?? -Infinity) > since - RECENT_MS);

/**
 * Takes the place of the one job that starts on `account` with no recent reading, or answers null while another live
 * process's (or this one's) has it. One held past {@link PROBE_MS} is taken over, and counts as having brought no reading
 * unless its job reported one.
 * @returns {(() => void) | null}
 */
export const takeProbe = (account, now) => {
  if (!quotaDir()) return () => {};
  const path = fileOf(account, 'probe.lease');
  const { taken = now } = leaseAt(path) ?? {};
  if (now - taken > PROBE_MS) {
    rmSync(path, { force: true });
    if (!hasReportedSince(account, taken, now)) noteNoReading(account, now);
  }
  const token = randomUUID();
  const release = takeLease(path, { taken: now, token });
  // Its own check, since a probe taken over by another job of this process carries the same pid.
  return release ? () => { if (leaseAt(path)?.token === token) release(); } : null;
};
