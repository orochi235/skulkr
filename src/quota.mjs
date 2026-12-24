/**
 * The rules that keep a Claude account off metered usage (README "Quota"): what a reading of its limits says, how two
 * readings merge, and what holds its work. Pure; the files are `quotaStore.mjs`'s and the waiting `quotaGate.mjs`'s.
 *
 * A field a source leaves out is unknown, never zero.
 *
 * @typedef {{ used: number, resetsAt: number, at?: number }} Window percent used, when it resets (ms), and when it was
 *   read, where that is not its reading's own `at`
 * @typedef {{ at: number, fiveHour?: Window, weekly?: Window, overage?: boolean }} Reading
 * @typedef {{ fiveHour: number, weekly: number }} Limits the percentages work is held at
 * @typedef {{ kind: 'fiveHour' | 'weekly' | 'overage', until: number | null }} Hold `until` null: until a person clears it
 */

/** How long a reading speaks for an account: past it, one job starts and the rest wait for what it reports. */
export const RECENT_MS = 15 * 60_000;

/** @type {Limits} */
export const DEFAULT_LIMITS = Object.freeze({ fiveHour: 80, weekly: 80 });

/** The names of a reading's windows. */
export const WINDOWS = /** @type {const} */ (['fiveHour', 'weekly']);

const windowOf = (used, resetsAt) => (Number.isFinite(used) && Number.isFinite(resetsAt) ? { used, resetsAt } : undefined);

/** `reading` with what is unknown left out, or null where that is all of it.
 *  @returns {Reading | null} */
const known = ({ at, fiveHour, weekly, overage }) =>
  Number.isFinite(at) && (fiveHour || weekly || typeof overage === 'boolean')
    ? { at, ...(fiveHour ? { fiveHour } : {}), ...(weekly ? { weekly } : {}), ...(typeof overage === 'boolean' ? { overage } : {}) }
    : null;

/** The reading in a status line's `rate-limits.json`, whose times are in seconds; it says nothing about overage.
 *  @returns {Reading | null} */
export const readingOfStatusLine = (json) => {
  const w = (raw) => windowOf(raw?.used_percentage, raw?.resets_at * 1000);
  return known({ at: json?.at * 1000, fiveHour: w(json?.rate_limits?.five_hour), weekly: w(json?.rate_limits?.seven_day), overage: undefined });
};

/** A stored or reported reading, its malformed parts left out.
 *  @returns {Reading | null} */
export const readingFrom = (raw) => {
  const w = (x) => {
    const good = windowOf(x?.used, x?.resetsAt);
    return good && Number.isFinite(x.at) ? { ...good, at: x.at } : good;
  };
  return raw && typeof raw === 'object' ? known({ at: raw.at, fiveHour: w(raw.fiveHour), weekly: w(raw.weekly), overage: raw.overage }) : null;
};

/** What `a` and `b` together say at `now`: each window from whichever read it last, one past its reset left out.
 *  @param {Reading | null | undefined} a @param {Reading | null | undefined} b @param {number} now @returns {Reading | null} */
export const mergeReadings = (a, b, now) => {
  const both = [a, b].filter((r) => r != null).sort((x, y) => y.at - x.at);
  if (!both.length) return null;
  const { at } = both[0];
  const window = (key) => {
    const [newest] = both.flatMap((r) => (r[key] ? [{ ...r[key], at: r[key].at ?? r.at }] : [])).sort((x, y) => y.at - x.at);
    if (!newest || newest.resetsAt <= now) return undefined;
    const { at: readAt, ...rest } = newest;
    return readAt === at ? rest : newest;
  };
  return known({ at, fiveHour: window('fiveHour'), weekly: window('weekly'), overage: both.find((r) => r.overage !== undefined)?.overage });
};

/** Whether `window` has reached `limit` and not yet reset. */
export const isOver = (window, limit, now) => Boolean(window) && window.used >= limit && window.resetsAt > now;

/**
 * What holds an account's work at `now`. The 5-hour hold is worked out from the reading, so it ends at the reset; the
 * weekly and overage ones also stand on `hold`, when each was placed, until a person clears them. `clearedUntil` is the
 * reset a cleared weekly hold stays cleared to.
 * @param {{ reading?: Reading | null, hold?: { weekly?: number, overage?: number } | null, clearedUntil?: number | null, limits?: Limits, now: number }} account
 * @returns {Hold[]}
 */
export const holdsOf = ({ reading, hold, clearedUntil, limits = DEFAULT_LIMITS, now }) => {
  /** @type {Hold[]} */
  const holds = [];
  if (reading?.fiveHour && isOver(reading.fiveHour, limits.fiveHour, now)) holds.push({ kind: 'fiveHour', until: reading.fiveHour.resetsAt });
  if (hold?.weekly || (!(now < (clearedUntil ?? 0)) && isOver(reading?.weekly, limits.weekly, now))) holds.push({ kind: 'weekly', until: null });
  if (hold?.overage || reading?.overage) holds.push({ kind: 'overage', until: null });
  return holds;
};

/** Whether `reading` is fresh enough at `now` to start work on. */
export const isRecent = (reading, now) => Boolean(reading) && now - reading.at < RECENT_MS;
