/**
 * Holding a job while its Claude account is near a limit (README "Quota"). `dispatch` asks before every launch, and the
 * queues and loops before they start work; each asks the account's files (`quotaStore.mjs`), so it holds with nothing
 * else running. Work on another account, on Codex, or allowed to run metered (`quota.guard` false) goes on.
 */
import { Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { QUOTA_LINE } from './progress.mjs';
import { createWaker } from './scourCut.mjs';
import { ANY_NODE, LOCAL, accountDirOf, accountOf, hasReportedSince, nodesOf, noteNoReading, quotaDir, readAccount, takeProbe } from './quotaStore.mjs';

/** `11:30pm`, in this machine's time. */
export const clockOf = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase();

/** Whether `cfg`'s jobs on `agent` are held near a limit at all. */
const isGated = (cfg, agent) => Boolean(agent?.quota) && cfg?.quota?.guard !== false && quotaDir() !== null;

/** Why `hold` holds `account`, with what ends it: `PW is at 82% of its 5-hour limit; resumes 11:30pm`. */
const holdText = (account, { reading }, { kind, until }) => {
  const at = (window) => (window ? `is at ${Math.floor(window.used)}% of` : 'came near');
  if (kind === 'fiveHour') return `${account.label} ${at(reading.fiveHour)} its 5-hour limit; resumes ${clockOf(until)}`;
  const why = kind === 'overage' ? 'is in usage overage, which is billed' : `${at(reading?.weekly)} its weekly limit`;
  return `${account.label} ${why}; waiting for \`skulkr quota resume ${account.label}\``;
};

/** What stands on the account a job of `cfg` on `node` would spend: its first `hold`, one only a person ends before a
 *  5-hour one, as `{ kind, text }`; and whether its reading is `recent`. With no `node`, every node's reading of it counts. */
const standingOf = (cfg, node, now) => {
  const own = accountOf(cfg, node ?? ANY_NODE);
  const read = nodesOf(own, now).map((account) => ({ account, state: readAccount(account, now) }));
  const holds = read.flatMap(({ account, state }) => state.holds.map((h) => ({ kind: h.kind, text: holdText(account, state, h), until: h.until ?? Infinity })))
    .sort((a, b) => (a.until === b.until ? 0 : b.until - a.until));
  return { account: own, hold: holds[0] ?? null, recent: read.some(({ state }) => state.recent) };
};

/** Why `cfg`'s jobs on `agent` are held at `now`, for people, or null. `node` as {@link waitForQuota}'s.
 *  @returns {string | null} */
export const quotaHoldOf = (cfg, agent, { node = undefined, now = Date.now() } = /** @type {{ node?: string, now?: number }} */ ({})) =>
  (isGated(cfg, agent) ? standingOf(cfg, node, now).hold?.text ?? null : null);

/** The node `cfg`'s jobs spend the account of: this machine where they run here (scour's own, `localScourConfigOf`, whatever
 *  the project's runner), else undefined, not known until the runner chooses.
 *  @returns {string | undefined} */
export const quotaNodeOf = (cfg, runner = undefined) => (runner?.onThisMachine || cfg?.runner === 'local' ? LOCAL : cfg?.quota?.node);

/**
 * Waits until the account a job of `cfg` on `agent` would spend may run it, or until `until()` says to give up. `node` is
 * the job's, or undefined where the runner has yet to choose. `until` is asked only while there is something to wait for, with whether that is a
 * hold (else another job's reading), so a run told to stop still finishes what is under way. It compares clocks at each poll, so a machine that slept
 * through a reset goes on at once. With no recent reading, one job goes and the others wait for what it reports; with
 * `probing` false it waits for holds alone, for a loop whose jobs ask for themselves. It polls every `pollMs`, and sooner
 * once the account's files or one of `watches` (`createWaker`'s) change.
 *
 * Answers `{ go, release }`: `go` false once `until()` did, and `release(ran)` for when the job is over, `ran` false
 * where it never started.
 * @param {any} cfg @param {any} agent
 * @param {{ node?: string, say: (line: string) => void, label: string, until?: (held: boolean) => boolean, now?: () => number, sleep?: (ms: number) => Promise<unknown>, pollMs?: number, probing?: boolean, watches?: { dir: string, names: string[] }[] }} opts
 * @returns {Promise<{ go: boolean, release: (ran?: boolean) => void }>}
 */
export const waitForQuota = async (cfg, agent, { node, say, label, until = () => false, now = Date.now, sleep, pollMs = 30_000, probing = true, watches = [] }) => {
  const nothing = () => {};
  if (!isGated(cfg, agent)) return { go: true, release: nothing };
  /** What the last line said it waits for. */
  let waiting = null;
  const waitFor = (what, line) => {
    if (waiting !== what) say(`${label}: ${line}`);
    waiting = what;
  };
  /** @type {ReturnType<typeof createWaker> | null} */
  let waker = null;
  const nap = () => {
    if (sleep) return sleep(pollMs);
    if (waker) return waker.sleepFor(pollMs);
    // Watching from now on, it looks once more before it sleeps: what changed since it last looked would ring nothing.
    waker = createWaker([{ dir: accountDirOf(accountOf(cfg, node ?? ANY_NODE)), names: ['hold.json', 'reading.json', 'probe.lease'] }, ...watches]);
    return undefined;
  };
  try { for (;;) {
    const { account, hold, recent } = standingOf(cfg, node, now());
    if (hold) {
      if (until(true)) return { go: false, release: nothing };
      waitFor(hold.kind, `held, ${hold.text}`);
    } else {
      const taken = now();
      const release = recent || !probing ? nothing : takeProbe(account, now());
      if (release) {
        if (waiting && waiting !== 'reading') say(`${label}: resumed, ${account.label.replace(` @${ANY_NODE}`, '')} is under its limits`);
        if (release === nothing) return { go: true, release: nothing };
        return {
          go: true,
          release: (ran = true) => {
            if (ran && !standingOf(cfg, node, now()).recent && !hasReportedSince(account, taken, now())) noteNoReading(account, now());
            release();
          },
        };
      }
      if (until(false)) return { go: false, release: nothing };
      waitFor('reading', `waiting for another job to report ${account.label.replace(` @${ANY_NODE}`, '')}'s limits`);
    }
    await nap();
  } } finally {
    waker?.close();
  }
};

/**
 * A log on its way to its file: each `skulkr: quota` line goes to `onReading` rather than into it, since what reads a log for
 * a job's latest line would show it. Everything else passes as it came.
 */
export const quotaLines = (onReading) => {
  const decoder = new StringDecoder('utf8');
  // The start of a line that may yet be a quota line, held back until it ends or cannot be one.
  let partial = '';
  /** Whether the line `partial` continues has already been passed on in part. */
  let midLine = false;
  const take = (text) => {
    let out = '';
    const lines = (partial + text).split('\n');
    partial = '';
    lines.forEach((line, i) => {
      const ended = i < lines.length - 1;
      const start = i === 0 && midLine;
      if (!start && line.startsWith(QUOTA_LINE) && ended) {
        try { onReading(JSON.parse(line.slice(QUOTA_LINE.length))); } catch { /* cut or garbled: says nothing */ }
        return;
      }
      if (!ended && !start && line && (line.startsWith(QUOTA_LINE) || QUOTA_LINE.startsWith(line))) {
        partial = line;
        return;
      }
      out += ended ? `${line}\n` : line;
    });
    if (partial || lines.length > 1 || lines[0]) midLine = !partial && lines.at(-1) !== '';
    return out;
  };
  return new Transform({
    transform: (chunk, _encoding, done) => done(null, take(decoder.write(chunk))),
    flush: (done) => done(null, partial + decoder.end()),
  });
};
