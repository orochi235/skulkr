/**
 * What scour has done, newest first, for the Scour page's History: each delve (a run of passes on one ledger) and each
 * fix run. A delve writes its own line to `<state>/scour/history.jsonl` as it ends; one from before that file is read
 * back from its ledger's pass times, split where an hour passes between passes and where the ledger's `scour.log` says its
 * newest delve began, whose stop reason that log gives.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scourLogOf } from './delveLive.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

/** The most lines `history.jsonl` keeps; older ones are dropped as a delve appends. */
const KEEP = 2000;
/** The quiet between two passes that splits a ledger's passes into two delves, where no recorded line covers them. */
const GAP_MS = 60 * 60 * 1000;

export const historyPathOf = (cfg) => join(scourStateDirOf(cfg), 'history.jsonl');

/** Each recorded delve, oldest first; malformed lines are skipped. */
export const recordedDelvesOf = (cfg) => {
  const path = historyPathOf(cfg);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').flatMap((line) => {
    try {
      return line ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
};

/** Appends delve `entry` (`ledger`, `area`, `started`, `ended`, `from`, `to`, `found`, `usd`, `sources`, `why`). */
export const recordDelve = (cfg, entry) => {
  const path = historyPathOf(cfg);
  appendFileSync(path, `${JSON.stringify({ kind: 'delve', ...entry })}\n`);
  const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean);
  if (lines.length > KEEP) writeFileSync(path, `${lines.slice(-KEEP).join('\n')}\n`);
};

/** A delve's line from `ledger` as it ends, having started at `started` with `from` passes in. */
export const delveEntryFor = (id, ledger, { started, from, why }) => {
  const passes = ledger.occasions.filter((o) => o.n > from);
  return {
    ledger: id,
    area: ledger.area,
    started,
    ended: new Date().toISOString(),
    from: from + 1,
    to: from + passes.length,
    found: ledger.defects.filter((d) => (d.firstOccasion ?? 0) > from).length,
    usd: passes.reduce((sum, o) => sum + (o.costUsd ?? 0), 0),
    sources: [...new Set(passes.map((o) => o.source))],
    why: why ?? null,
  };
};

const START = /saturate \S+ at \S+: \d+ files, (\d+) occasions so far/;
const STOP = /saturate \S+: stopped, (.*)$/;

/** The passes in before the delve `scour.log` holds, and its stop reason; null without a log. */
export const loggedDelveOf = (text) => {
  const start = START.exec(text);
  if (!start) return null;
  return { from: Number(start[1]), why: STOP.exec(text.split('\n').findLast((l) => STOP.test(l)) ?? '')?.[1] ?? null };
};

/** `ledger`'s delves no recorded line covers, read from its pass times; `logged` (`loggedDelveOf`) names its newest's
 *  newest delve's start and stop reason. */
export const derivedDelvesOf = (id, ledger, covered, logged) => {
  const passes = [...ledger.occasions].filter((o) => o.at && !covered(o.n)).sort((a, b) => a.n - b.n);
  const runs = [];
  for (const o of passes) {
    const run = runs.at(-1);
    const prev = run?.at(-1);
    // The delve `scour.log` holds began after `logged.from` passes, however soon after the last one.
    const logStart = logged && o.n === logged.from + 1;
    if (prev && !logStart && o.n === prev.n + 1 && Date.parse(o.at) - Date.parse(prev.at) < GAP_MS) run.push(o);
    else runs.push([o]);
  }
  return runs.map((run) => {
    const first = run[0];
    const last = run.at(-1);
    const from = first.n - 1;
    return {
      kind: 'delve',
      ledger: id,
      area: ledger.area,
      started: new Date(Date.parse(first.at) - (first.minutes ?? 0) * 60_000).toISOString(),
      ended: last.at,
      from: first.n,
      to: last.n,
      found: ledger.defects.filter((d) => d.firstOccasion >= first.n && d.firstOccasion <= last.n).length,
      usd: run.reduce((sum, o) => sum + (o.costUsd ?? 0), 0),
      sources: [...new Set(run.map((o) => o.source))],
      why: logged && logged.from === from && last.n === ledger.occasions.length ? logged.why : null,
      derived: true,
    };
  });
};

const readLog = (cfg, id) => {
  try {
    return readFileSync(scourLogOf(cfg, id), 'utf8');
  } catch {
    return '';
  }
};

/** Every delve over `ledgers` (`[id, ledger]` pairs), recorded or read back, one a live process holds as `running`. */
export const delveHistoryOf = (cfg, ledgers, live = new Set()) => {
  const recorded = recordedDelvesOf(cfg);
  return ledgers.flatMap(([id, ledger]) => {
    const own = recorded.filter((r) => r.ledger === id);
    const covered = (n) => own.some((r) => n >= r.from && n <= r.to);
    const logged = loggedDelveOf(readLog(cfg, id));
    const derived = derivedDelvesOf(id, ledger, covered, logged);
    // A live delve's passes so far, where it has any, are its newest run, still going.
    if (live.has(id) && logged && derived.at(-1)?.from === logged.from + 1) derived[derived.length - 1] = { ...derived.at(-1), ended: null, why: null, running: true };
    return [...own, ...derived];
  });
};

/** A fix run (`fixRunsIn`'s) as a history row: its defects, how many it fixed, what it spent; `running` where its area's
 *  live fix process is this run. */
export const fixEntryOf = ({ n, record }, running = false) => {
  const batches = record?.batches ?? [];
  const verdicts = batches.flatMap((b) => b.verdicts ?? []);
  return {
    kind: 'fix',
    run: n,
    ledger: record?.area ?? null,
    area: record?.area ?? null,
    started: record?.started ?? null,
    ended: record?.finished ?? null,
    batches: batches.length,
    defects: batches.reduce((sum, b) => sum + (b.defects?.length ?? 0), 0),
    fixed: verdicts.filter((v) => v.verdict === 'fixed').length,
    usd: batches.reduce((sum, b) => sum + (b.costUsd ?? 0), 0),
    running,
  };
};

const keyOf = (r) => (r.running ? `~${r.started}` : r.ended ?? r.started);

/** Delves and fix runs together, those running first, then newest first by when each ended (or started, for one that
 *  never did), at most `limit`. */
export const scourHistoryOf = (delves, fixes, limit = 100) => [...delves, ...fixes]
  .filter((r) => r.started || r.ended)
  .sort((a, b) => (keyOf(a) < keyOf(b) ? 1 : keyOf(a) > keyOf(b) ? -1 : 0))
  .slice(0, limit);

/** The history `scour ls --json` carries, over `list` (`ledgerListOf`'s) and `runs` (`fixRunsIn`'s), its ledgers read
 *  with `ledgerOf`. */
export const scourHistoryIn = (cfg, list, runs, ledgerOf) => {
  const live = (does) => new Set(list.filter((l) => l.running?.does === does).map((l) => l.id));
  const fixing = live('fix');
  const newestRun = new Map(runs.filter((r) => r.record?.area).map((r) => [r.record.area, r.n]));
  const ledgers = list.flatMap((l) => {
    const ledger = ledgerOf(cfg, l.id);
    return ledger ? [[l.id, ledger]] : [];
  });
  const fixes = runs.filter((r) => r.record).map((r) => fixEntryOf(r, !r.record.finished && fixing.has(r.record.area) && newestRun.get(r.record.area) === r.n));
  return scourHistoryOf(delveHistoryOf(cfg, ledgers, live('delve')), fixes);
};
