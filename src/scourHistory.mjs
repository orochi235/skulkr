/**
 * What scour has done, newest first, for the Scour page's History: each delve (a run of passes on one ledger) and each
 * fix run. A delve writes its own line to `<state>/scour/history.jsonl` as it ends; one from before that file is read
 * back from its ledger's pass times, split where an hour passes between passes and where the ledger's `scour.log` says its
 * newest delve began, whose stop reason that log gives.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scourLogOf } from './delveLive.mjs';
import { areasOfRun } from './fixRun.mjs';
import { runCostOf } from './defectCost.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { ledgerDirOf } from './ledger.mjs';
import { splitHistoryOf, withFileLinesIn } from './scourSplitHistory.mjs';
import { linesByBlobIn } from './scourLines.mjs';
import { createNextHolder, createStatesLookup, heldDefectsOf, heldTallyOf, retakenOf, tallyText } from './fixRunTally.mjs';
import { seenOutDefectIn } from './saturation.mjs';

/** The most lines `history.jsonl` keeps; older ones are dropped as a delve appends. */
const KEEP = 2000;
/** The quiet between two passes that splits a ledger's passes into two delves, where no recorded line covers them. */
const GAP_MS = 60 * 60 * 1000;
/** How far a pass's time may fall outside the delve line that claims it, for clocks read at slightly different moments. */
const SLACK_MS = 60 * 1000;
/** The suffix a fresh delve gives the ledger it sets aside: its commit's first ten hex digits. */
const SET_ASIDE = /^\.[0-9a-f]{10}$/;

export const historyPathOf = (cfg) => join(scourStateDirOf(cfg), 'history.jsonl');

/** Each recorded line, delves and splits, oldest first; malformed lines are skipped. */
export const recordedLinesOf = (cfg) => {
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

/** Each recorded delve, oldest first. */
export const recordedDelvesOf = (cfg) => recordedLinesOf(cfg).filter((r) => !r.kind || r.kind === 'delve');

/** Appends delve `entry` (`ledger`, `area`, `commit`, `started`, `ended`, `from`, `to`, `found`, `usd`, `sources`, `why`). */
export const recordDelve = (cfg, entry) => appendHistory(cfg, { kind: 'delve', ...entry });

/** Appends `entry`, a delve's or a split's line (`kind`), keeping the newest `KEEP`. */
export const appendHistory = (cfg, entry) => {
  const path = historyPathOf(cfg);
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  appendFileSync(path, `${JSON.stringify(entry)}\n`);
  const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean);
  if (lines.length > KEEP) writeFileSync(path, `${lines.slice(-KEEP).join('\n')}\n`);
};

/** The defects of `ledger` first seen in its passes `from` to `to`: a defect carried in from another area holds the
 *  pass that first saw it here as its `firstOccasion`, though it was found before, so it is none of them. */
const foundIn = (ledger, from, to) => ledger.defects.filter((d) => !d.carried && d.firstOccasion >= from && d.firstOccasion <= to).length;

/** A delve's line from `ledger` as it ends, having started at `started` with `from` passes in. */
export const delveEntryFor = (id, ledger, { started, from, why }) => {
  const passes = ledger.occasions.filter((o) => o.n > from);
  return {
    ledger: id,
    area: ledger.area,
    commit: ledger.commit,
    started,
    ended: new Date().toISOString(),
    from: from + 1,
    to: from + passes.length,
    found: foundIn(ledger, from + 1, Infinity),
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
 *  newest delve's start and stop reason. An ingested report is no delve, so it opens no cycle (Mike, 2026-12-03). */
export const derivedDelvesOf = (id, ledger, covered, logged) => {
  const passes = [...ledger.occasions].filter((o) => o.at && o.kind !== 'ingest' && !covered(o.n)).sort((a, b) => a.n - b.n);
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
      found: foundIn(ledger, first.n, last.n),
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

/** The ledger recorded delve `r` delved, of `ledgers` (`[id, ledger]` pairs): of `r.ledger` and the copies a fresh delve set
 *  it aside as (`<id>.<commit>`), the one at the commit `r` names, else the one whose pass `r.to` ended within `r`'s
 *  minutes; `r.ledger` where none does. A line names the id its ledger had then, which a later fresh delve reuses. */
export const delveOwnerIn = (ledgers, r) => {
  const mine = ledgers.filter(([id]) => id === r.ledger || (id.startsWith(`${r.ledger}.`) && SET_ASIDE.test(id.slice(r.ledger.length))));
  const byCommit = r.commit && mine.find(([, l]) => l.commit === r.commit);
  if (byCommit) return byCommit[0];
  const from = Date.parse(r.started ?? '');
  const to = Date.parse(r.ended ?? '');
  const ran = mine.find(([, l]) => {
    const t = Date.parse(l.occasions.find((o) => o.n === r.to)?.at ?? '');
    return t >= from - SLACK_MS && (!Number.isFinite(to) || t <= to + SLACK_MS);
  });
  return ran?.[0] ?? r.ledger;
};

/** Every delve over `ledgers` (`[id, ledger]` pairs), recorded or read back, one a live process holds as `running`. */
export const delveHistoryOf = (cfg, ledgers, live = new Set()) => {
  const recorded = recordedDelvesOf(cfg).map((r) => ({ ...r, ledger: delveOwnerIn(ledgers, r) }));
  return ledgers.flatMap(([id, ledger]) => {
    const own = recorded.filter((r) => r.ledger === id);
    const covered = (n) => own.some((r) => n >= r.from && n <= r.to);
    const logged = loggedDelveOf(readLog(cfg, id));
    const derived = derivedDelvesOf(id, ledger, covered, logged);
    // A live delve's passes so far, where it has any, are its newest run, still going.
    if (live.has(id) && logged && derived.at(-1)?.from === logged.from + 1) derived[derived.length - 1] = { ...derived.at(-1), ended: null, why: null, running: true };
    return [...own, ...derived].map(withSpotDefect);
  });
};

/** A delve row that stopped for a spot fix, with the defect it stopped for as `spotDefect`. */
export const withSpotDefect = (r) => {
  const spotDefect = seenOutDefectIn(r.why);
  return spotDefect ? { ...r, spotDefect } : r;
};

/** A tally with its text. */
const withResult = (tally) => ({ tally, result: tallyText(tally) });

/** A fix run (`fixRunsIn`'s) as one history row over all its areas: what it held, where those defects stand now
 *  (`tally`, `heldTallyOf`'s, each area's read through `statesOf`, `createStatesLookup`'s, and `result`, its text), each
 *  area's share of those and of what it spent where it holds several (`byArea`), and what it spent (`runCostOf`);
 *  `running` while its live fix process is this run. A landed run ends when `main` took it (`landedAt`), not when its
 *  process ended, which for a run riding another's landing, or one stopped and landed by hand, can be earlier. `retaken`,
 *  of the run and of each area's share, is which of its defects later runs took up again (`retakenOf`, by `nextHolder`). */
export const fixEntryOf = (run, statesOf, running = false, guidesOf, nextHolder = () => null) => {
  const { n, record } = run;
  const held = heldDefectsOf(run, guidesOf);
  const tally = heldTallyOf(run, held, statesOf);
  const cost = runCostOf(run);
  const retakenIn = (some) => {
    const retaken = retakenOf(run, some, statesOf, nextHolder);
    return Object.keys(retaken).length ? { retaken } : {};
  };
  return {
    kind: 'fix',
    run: n,
    spot: Boolean(record?.spot),
    guided: Boolean(record?.guided),
    ledger: null,
    areas: held.map((h) => h.area.area),
    started: record?.started ?? null,
    ended: record?.landedAt ?? record?.finished ?? null,
    batches: held.reduce((sum, h) => sum + h.batches, 0),
    defects: held.reduce((sum, h) => sum + h.ids.length, 0),
    tally,
    result: tallyText(tally),
    ...retakenIn(held),
    ...(held.length > 1 ? { byArea: Object.fromEntries(held.map((h) => [h.area.area, { ...withResult(heldTallyOf(run, [h], statesOf)), ...retakenIn([h]), usd: cost.byArea[h.area.area] ?? null }])) } : {}),
    usd: cost.usd,
    running,
  };
};

/** A spot fix round (`handFixesIn`'s batch, docs/scour.md "Spot fix rounds") as a history row: round `n`, the areas its
 *  defects are in, how many it fixed of the `size` it holds (`withBatchSizes`; what it fixed, without one), from its
 *  start to its merge; `running` until it merges. It spends nothing skulkr counts: the session that fixes it pays. */
export const spotRoundEntryOf = ({ n, phase, start, landedAt, fixed, defects, size = /** @type {number | null} */ (null) }) => ({
  kind: 'spot',
  round: n,
  ledger: null,
  area: null,
  areas: [...new Set(defects.map((d) => d.area))],
  // git's times carry their offset; the rows sort as strings, so every time is UTC.
  started: start ? new Date(start).toISOString() : null,
  ended: landedAt ? new Date(landedAt).toISOString() : null,
  defects: size ?? defects.length,
  fixed,
  usd: null,
  running: phase !== 'landed',
});

// A running run sorts above every finished one (Mike, 2026-12-09), each part newest first.
const keyOf = (r) => (r.running ? `~${r.started}` : r.ended ?? r.started);

/** Delves and fix runs together: those still running first, newest started first, then the rest newest first by when
 *  each ended, or started for one that never did. All of them: an area's Cycles read its oldest. */
export const scourHistoryOf = (delves, fixes) => [...delves, ...fixes]
  .filter((r) => r.started || r.ended)
  .sort((a, b) => (keyOf(a) < keyOf(b) ? 1 : keyOf(a) > keyOf(b) ? -1 : 0));

/** Each recorded triage job (`scourTriageStage.mjs`) as a History row: its number (`run`, none on a line from before
 *  triage jobs had one), its area, its rulings by kind, the defects it
 *  marked read and put on the ask list, what it spent, and for one whose reply recorded nothing, `failed`, why. */
export const triageHistoryOf = (lines) => lines.filter((r) => r.kind === 'triage').map((r) => ({
  kind: 'triage', ...(r.run != null ? { run: r.run } : {}), ledger: r.area, area: r.area, commit: r.commit, started: r.started ?? null, ended: r.ended ?? null, usd: r.usd ?? 0,
  rulings: r.rulings ?? 0, fix: r.fix ?? 0, dismiss: r.dismiss ?? 0, fixed: r.fixed ?? 0, filed: r.filed ?? 0, read: r.read ?? 0, ask: r.ask ?? 0, left: r.left ?? 0,
  // None on a line from before they were recorded (2026-12-22).
  ...(r.answered !== undefined ? { symptoms: r.symptoms, causes: r.causes, answered: r.answered, forwarded: r.forwarded, raised: r.raised } : {}),
  ...(r.failed ? { failed: r.failed } : {}),
}));

/** The history `scour ls --json` carries, over `list` (`ledgerListOf`'s), `runs` (`fixRunsIn`'s), `handFixes`
 *  (`handFixesIn`'s, or null) and `rulings` (`rulingsUnder`'s), its ledgers read with `ledgerOf`; with `root`, the
 *  repository, each split's and carry's files given their lines where its line has none (`withFileLinesIn`). */
export const scourHistoryIn = (cfg, list, runs, ledgerOf, handFixes = null, rulings = [], root = null) => {
  const live = (does) => new Set(list.filter((l) => l.running?.does === does).map((l) => l.id));
  const fixing = live('fix');
  const newestRun = new Map(runs.flatMap((r) => areasOfRun(r).map((a) => [a.area, r.n])));
  const ledgers = list.flatMap((l) => {
    const ledger = ledgerOf(cfg, l.id);
    return ledger ? [[l.id, ledger]] : [];
  });
  const statesOf = createStatesLookup(cfg, (area) => list.filter((l) => l.area === area), runs, rulings);
  const recorded = runs.filter((r) => r.record);
  const nextHolder = createNextHolder(recorded);
  const fixes = [
    ...recorded.map((r) => fixEntryOf(r, statesOf, !r.record.finished && areasOfRun(r).some((a) => fixing.has(a.area) && newestRun.get(a.area) === r.n), undefined, nextHolder)),
    ...(handFixes?.batches ?? []).map(spotRoundEntryOf),
  ];
  const bornAt = (id) => {
    try { return statSync(ledgerDirOf(cfg, id)).birthtime.toISOString(); } catch { return null; }
  };
  const recordedLines = recordedLinesOf(cfg);
  const splits = splitHistoryOf(ledgers, recordedLines, bornAt);
  return scourHistoryOf([...delveHistoryOf(cfg, ledgers, live('delve')), ...(root ? withFileLinesIn(splits, (specs) => linesByBlobIn(root, specs)) : splits), ...triageHistoryOf(recordedLines)], fixes);
};
