/**
 * The fix queue (docs/scour.md "Fix queue"): areas waiting for `skulkr scour fix`, in order, kept in
 * `<state>/scour/fix-queue.json`. `scour fix add|drop|ls` edits and prints it; `scour fix drain [--lanes N]` drains
 * it, starting the first area whenever fewer than N fix runs are live, any fix run counting, queued or not.
 */
import { byLevel, tierFor } from './tiers.mjs';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveScoursIn } from './lanes.mjs';
import { isSetAside, ledgerDirOf, ledgerOf } from './ledger.mjs';
import { blockingOf, spotDefectOf } from './saturation.mjs';
import { bump, bumpsOf, withBumpsFirst } from './scourBumps.mjs';
import { cycledIn } from './scourCycles.mjs';
import { areasOfRun } from './fixRun.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { isLanding } from './scourTrain.mjs';
import { fixRunsIn, openTestFor, registryLinesIn } from './scourFixStatus.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { fixPlanFor } from './scourFixPlan.mjs';
import { aboveCutOf } from './scourAbove.mjs';
import { agentFor } from './agent/index.mjs';
import { quotaHoldOf } from './quotaGate.mjs';
import { quotaNodeOf } from './quotaStore.mjs';
import { cutOf, drainCut, spawnScour, withRunFirst, writeCut } from './scourCut.mjs';
import { clearedAndCausesIn, ruledOutIn, rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { holdsFilesAt } from './scourAreas.mjs';
import { createStatesLookup } from './fixRunTally.mjs';
import { ledgerTallyOf } from './defectState.mjs';
import { isPaused } from './scourPause.mjs';
import { holderOf } from './delveLive.mjs';
import { drivePickIn } from './scourGuidePick.mjs';
import { leaseAt } from './lease.mjs';

const queueFileOf = (cfg) => join(scourStateDirOf(cfg), 'fix-queue.json');

/** The queued area ids, first to start first. */
export const fixQueueOf = (cfg) => {
  try {
    const ids = JSON.parse(readFileSync(queueFileOf(cfg), 'utf8'));
    // A set-aside ledger is never fixed; one queued before this rule reads as gone.
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string' && !isSetAside(cfg, x)) : [];
  } catch { return []; }
};

/** Refuses to queue `ids` to fix where one has no ledger or a set-aside one. */
export const requireFixable = (cfg, ids) => {
  const missing = ids.filter((id) => !ledgerOf(cfg, id));
  if (missing.length) throw new Error(`no scour ledger for ${missing.join(', ')}`);
  const aside = ids.filter((id) => isSetAside(cfg, id));
  if (aside.length) throw new Error(`${aside.join(', ')} ${aside.length === 1 ? 'is a set-aside ledger' : 'are set-aside ledgers'}, never fixed: fix the areas that hold its defects now`);
};

/** Writes the queue whole, through a rename so a reader never sees half of it. */
export const writeFixQueue = (cfg, ids) => {
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  const tmp = `${queueFileOf(cfg)}.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(ids)}\n`);
  renameSync(tmp, queueFileOf(cfg));
};

/** `ids` in the order the queue takes them: every cycled area (`workOf(id).cycled`, `cycledIn`) after the rest; then
 *  areas whose delve is complete (`complete`, it tripped a stop gate) and with at least `min` open defects first, then
 *  the most open defects, then queued order; an area with no count goes last among its kind. */
export const byFixFirst = (ids, workOf, min = 0) => ids.map((id, i) => {
  const w = workOf(id);
  return { id, i, cycled: w?.cycled ? 1 : 0, complete: w?.complete && (w.open ?? 0) >= min ? 1 : 0, open: w?.open ?? -1 };
})
  .sort((a, b) => a.cycled - b.cycled || b.complete - a.complete || b.open - a.open || a.i - b.i).map((x) => x.id);

const holdsFileOf = (cfg) => join(scourStateDirOf(cfg), 'fix-holds.json');

/** The areas held on the queue for a spot fix by hand, each with its defect (`holdForHandFix`): settling that defect
 *  takes the area off the queue, where an area queued to fix whole stays. */
export const fixHoldsOf = (cfg) => {
  try {
    const holds = JSON.parse(readFileSync(holdsFileOf(cfg), 'utf8'));
    return holds && typeof holds === 'object' && !Array.isArray(holds) ? holds : {};
  } catch { return {}; }
};

/** Sets the defect `area` is held for, or with null lets the hold go. */
export const setFixHold = (cfg, area, defect) => {
  const holds = { ...fixHoldsOf(cfg) };
  if (defect === null) {
    if (!(area in holds)) return;
    delete holds[area];
  } else holds[area] = defect;
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  const tmp = `${holdsFileOf(cfg)}.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(holds)}\n`);
  renameSync(tmp, holdsFileOf(cfg));
};

/** Takes `ids` off the fix queue, its bumps and its holds: a run took them, or they were dropped by hand. */
export const dropFromFixQueue = (cfg, ids) => {
  writeFixQueue(cfg, withDropped(fixQueueOf(cfg), ids));
  for (const id of ids) setFixHold(cfg, id, null);
  const bumped = ids.filter((id) => bumpsOf(cfg).fix.includes(id));
  if (bumped.length) bump(cfg, 'fix', bumped, true);
};

/** Puts `area` back at the head of the fix queue and above the cut, as it was before a run that never started took it. */
export const putBackOnFixQueue = (cfg, area) => {
  writeFixQueue(cfg, [area, ...withDropped(fixQueueOf(cfg), [area])]);
  writeCut(cfg, 'fix', [area, ...cutOf(cfg, 'fix').filter((id) => id !== area)]);
};

/** A fix run's exit status when its fixer never launched; the drain stops on it, since its next run would fail the same way. */
export const NOT_LAUNCHED_EXIT = 75;

export { openTestFor };

/** The queue with `ids` added at its end, those already queued left where they are. */
export const withQueued = (queue, ids) => [...queue, ...ids.filter((id, i) => !queue.includes(id) && ids.indexOf(id) === i)];

/** The queue less `ids`. */
export const withDropped = (queue, ids) => queue.filter((id) => !ids.includes(id));

/** What a fix run on ledger `id` would take on now: its defects no fix run has settled and the registry does not record
 *  fixed or closed (`registry`, its defects' registry lines by id), less those `rulings` (`rulingsUnder`'s) dismiss or file and plus those
 *  they send back to fix, one cause's symptoms counting as one, and the batches made of them; null with no ledger. */
export const fixWorkOf = (cfg, id, runs = fixRunsIn(cfg), registry = new Map(), rulings = []) => {
  const ledger = ledgerOf(cfg, id);
  if (!ledger) return null;
  const open = openTestFor(ledger, runs, registry, rulings);
  const plan = fixPlanFor(ledger, { open, recurrent: cfg.saturate.recurrent, ...clearedAndCausesIn(rulingsOn(ledger, rulings)) });
  return { open: plan.batches.reduce((n, b) => n + new Set(b.defects.map((d) => d.oneFix?.id ?? d.id)).size, 0) + plan.ask.length, batches: plan.batches.length };
};

/** `fixWorkOf`'s `open` for `area` with the closings `root`'s registry and rulings record; null with no ledger.
 *  `registered` is `registeredIn`'s, read here when not given. */
export const openToFixOf = (cfg, area, root, { runs = fixRunsIn(cfg), rulings = rulingsUnder(cfg, root), registered = null } = {}) => {
  const ledger = ledgerOf(cfg, area);
  if (!ledger) return null;
  const lines = registryLinesOf(ledger, registered ?? registeredIn(cfg, root));
  return fixWorkOf(cfg, area, runs, lines, rulings)?.open ?? null;
};

/** Whether an area with `open` defects to fix is fixed whole rather than spot-fixed: `saturate.spotWhole` or more, since
 *  a run's fixed cost spread over that many beats a spot fix of one (docs/scour.md "Spot fixes"). */
export const isWholeFixDue = (cfg, open) => Boolean(cfg.saturate.spotWhole) && (open ?? 0) >= cfg.saturate.spotWhole;

/** The defect the drain would spot-fix in `area`, its delve having found it `saturate.stopSeen` times, unless its `open`
 *  defects (`openToFixOf`'s) are enough to fix it whole; else null. */
const spotDefectFor = (cfg, area, open) => (isWholeFixDue(cfg, open) ? null : spotDefectOf(ledgerOf(cfg, area) ?? { defects: [] }, cfg.saturate.stopSeen));

/** A live row's phase as its caption says it: `spot-fixing` for a spot fix's `fixing`. */
const phaseWordOf = (row) => { const phase = row.phase ?? 'fixing'; return phase !== 'fixing' ? phase : row.spot ? 'spot-fixing' : phase; };

/** What a fix batch's job is doing, from its step: `fixing`, `verifying`, `repairing`, or `starting` before its first log. */
export const phaseOf = (step) => (!step ? 'starting' : step.startsWith('verify') ? 'verifying' : step.startsWith('repair') ? 'repairing' : 'fixing');

/** How far a live fix run is through its defects (`batches`, its lease's `{ ids }` per batch): every defect of its `done`
 *  batches, then the current batch's while it fixes, by the fixer's commits (`commits`), and whole once its fixer is
 *  done; null when its lease lists no batches. */
export const runDefectsOf = (batches, done, phase, progress) => {
  if (!Array.isArray(batches) || batches.length === 0) return null;
  const sizes = batches.map((b) => b.ids?.length ?? 0);
  const of = sizes.reduce((a, b) => a + b, 0);
  const finished = sizes.slice(0, done).reduce((a, b) => a + b, 0);
  const current = sizes[done] ?? 0;
  const inBatch = phase === 'landing' ? 0 : phase === 'fixing' ? Math.min(progress?.done ?? 0, current) : phase === 'starting' ? 0 : current;
  return { done: Math.min(of, finished + inBatch), of };
};

/** A live fix row's readout: its batch's phase, which batch (an index, never past the last: a run landing has every
 *  batch done), and the run's defects worked through, else its step's own count. */
export const fixingTextOf = (row) => {
  const count = row.defects ?? row.progress;
  return `${phaseWordOf(row)} ${row.batches ? Math.min(row.done + 1, row.batches) : row.done + 1}/${row.batches ?? '?'}${count ? ` · ${count.done.toLocaleString('en-US')}/${(count.of).toLocaleString('en-US')}` : ''}`;
};

/**
 * The fix queue as the Scour page shows it: each area a live fix run holds first (`running`, with its batches done of
 * its `max`, the area's open defects (its tally's) and batches as a queued row counts them (`areaOpen`, `areaBatches`), and its batch's `phase` and that step's `progress`, or `landing` once every batch is back), then the queued ones with their tally's counts, `fixWorkOf`'s batches, and `complete`, its delve stopped by a gate: those above the cut first, marked `run`, then the rest in `byFixFirst`'s order, bumped ones first. `list` is `ledgerListOf`'s, `rulings` `rulingsUnder`'s.
 */
export const fixQueueIn = (cfg, list, runs = fixRunsIn(cfg), rulings = []) => {
  const running = list.filter((l) => l.id === l.area && l.running?.does === 'fix').map((l) => {
    const run = runs.find((r) => r.n === l.fix?.lastRun?.n);
    const job = l.running.jobs[0];
    const done = run ? areasOfRun(run).filter((a) => a.area === l.area).flatMap((a) => a.batches).length : 0;
    const max = l.running.max ?? null;
    // Every batch back: the run is landing them (stack, preflight, gate), which no batch job reports. A guided run's
    // batches are all back once its fixer reports, and one taken back after a failed verify is fixing again: its lease says.
    const landing = l.running.guided ? Boolean(l.running.landing) : max !== null && done >= max;
    const phase = landing ? 'landing' : phaseOf(job?.step);
    return { area: l.area, running: true, spot: Boolean(l.running.spot), guided: Boolean(l.running.guided), done, batches: max, open: null, phase, progress: landing ? null : job?.progress ?? null, defects: runDefectsOf(l.running.batches, done, phase, job?.commits ?? null) };
  });
  const live = new Set(running.map((r) => r.area));
  const linesOf = (id) => registryLinesIn(list.find((l) => l.id === id)?.defects ?? []);
  const statesOf = createStatesLookup(cfg, (area) => list.filter((l) => l.area === area), runs, rulings);
  // A row's counts are its area's tally: `open` what a fix run would take on (open and questions, one cause's symptoms
  // as one), `questions` those of them waiting on a person.
  const countsOf = (id) => {
    const tally = ledgerTallyOf(statesOf({ area: id }), list.find((l) => l.id === id)?.fix?.causes);
    return { open: tally.open + tally.question - (tally.folded ?? 0), questions: tally.question, tally };
  };
  // A live row's own `open` and `batches` are its run's; the area's whole ride beside: its tally's open, and the batches
  // a queued row would plan, its run's own verdicts left out so its defects stay batched while they merge.
  for (const r of running) {
    const own = list.find((l) => l.id === r.area)?.fix?.lastRun?.n;
    const work = fixWorkOf(cfg, r.area, runs.filter((x) => x.n !== own), linesOf(r.area), rulings);
    const counts = countsOf(r.area);
    r.areaOpen = work ? counts.open : null;
    r.areaBatches = work?.batches ?? null;
    r.tally = counts.tally;
  }
  // An area tiered off is never taken from the queue (README "Tiers"); `scour fix <area>` still fixes it, named.
  const tier = tierFor(cfg);
  const workOf = (id) => { const w = fixWorkOf(cfg, id, runs, linesOf(id), rulings); return w && { batches: w.batches, ...countsOf(id) }; };
  const work = new Map(fixQueueOf(cfg).filter((id) => !live.has(id) && tier(id) !== 'off').map((id) => [id, workOf(id)]));
  // Every area with defects open to fix lists, queued or not, after the queued ones (Mike, 2026-12-08): a run that leaves
  // some, or a delve that never stopped, queues nothing.
  for (const id of openUnqueuedIn(cfg, list, work, live, tier)) {
    const w = workOf(id);
    if (w?.open) work.set(id, w);
  }
  const complete = (id) => Boolean(list.find((l) => l.id === id)?.stopped);
  const cycled = cycledIn(runs);
  // Priority first, then the queue's own order (README "Tiers"); a bump still goes ahead of both.
  const queued = withBumpsFirst(byFixFirst([...work.keys()], (id) => work.get(id) && { ...work.get(id), complete: complete(id), cycled: cycled.has(id) }, cfg.saturate.fixFirstMin).sort((a, b) => byLevel(tier(a), tier(b))), bumpsOf(cfg).fix)
    .map((id) => ({ area: id, running: false, ...spotFieldsFor(cfg, id, work.get(id)?.open), blocking: blockingIn(cfg, id, runs, linesOf(id), rulings), done: 0, complete: complete(id), cycled: cycled.has(id), ...(work.get(id) ?? { open: null, batches: null }) }));
  return [...running, ...withRunFirst(queued, cutOf(cfg, 'fix'))];
};

/** The whole-area ledgers in `list` whose fix shelf still holds a batch or a question, not in `work`, held by a live
 *  run, set aside, or tiered off. */
const openUnqueuedIn = (cfg, list, work, live, tier) => list
  .filter((l) => l.id === l.area && (l.fix?.batches?.length || l.fix?.ask?.length) && !work.has(l.id) && !live.has(l.id) && tier(l.id) !== 'off' && !isSetAside(cfg, l.id))
  .map((l) => l.id);

/** A queued area's spot fix fields, `spot` and `spotDefect`, when its delve paused for one defect. */
const spotFieldsFor = (cfg, area, open) => {
  const id = spotDefectFor(cfg, area, open);
  return id ? { spot: true, spotDefect: id } : {};
};

/** The ids of the defects holding `area` at `saturate.stopSeen` still open (`openTestFor`'s, over `runs`, `registry`
 *  and `rulings`), most-seen first: what clears its spot mark. */
const blockingIn = (cfg, area, runs, registry, rulings) => {
  const ledger = ledgerOf(cfg, area);
  if (!ledger) return [];
  const open = openTestFor(ledger, runs, registry, rulings);
  const byId = new Map(ledger.defects.map((d) => [d.id, d]));
  return blockingOf(ledger, cfg.saturate.stopSeen, ruledOutIn(rulingsOn(ledger, rulings))).map((b) => b.id).filter((id) => open(byId.get(id)));
};

/** The areas a live fix run holds now. */
export const liveFixesIn = (cfg) => liveScoursIn(cfg, 'fix');

/** The queue as terminal lines, the numbers right-aligned. */
export const fixQueueLines = (rows) => {
  if (rows.length === 0) return ['the fix queue is empty'];
  const width = Math.max(4, ...rows.map((r) => r.area.length));
  const n = (x, w) => String(x ?? '–').padStart(w);
  return [
    `${'area'.padEnd(width)}  ${'open'.padStart(6)}  ${'batches'.padStart(7)}  blocking`,
    ...rows.flatMap((r, i) => [
      ...(!r.running && !r.run && (i === 0 || rows[i - 1].running || rows[i - 1].run) ? [`${'── cut: the drain runs the areas above '.padEnd(width + 19, '─')}`] : []),
      `${r.area.padEnd(width)}  ${r.running ? `${n(r.areaOpen, 6)}  ${n(r.areaBatches, 7)}  ${fixingTextOf(r)}` : `${n(r.open, 6)}  ${n(r.batches, 7)}  ${(r.blocking ?? []).join(' ')}`}`.trimEnd(),
    ]),
  ];
};

/**
 * `skulkr scour fix drain`: every 30 seconds, while fewer than `lanes()` fix runs are live and still fixing (as `liveFixes`
 * counts them, less those `landing` says only land)
 * and an area above the cut (`cutOf(cfg, 'fix')`) is queued, takes the one `next` names (the first queued row of `fixQueueIn`, so
 * `fix ls` shows the order it takes them in), else the first above the cut, off the queue and the cut's list, and starts
 * `skulkr scour fix <area>` as its own process, detached, its output in `<state>/scour/fix-<area>.log`; a small area is
 * widened by `pool` to the areas a guided drive on it would pool (`drivePickIn`), all fixed in one run
 * (`scourFixPool.mjs`), which takes one lane. It passes over each area `untriaged` names, of those above the cut, until
 * triage has read it, and pools none. It starts no
 * delve: a settled spot fix leaves its area's delve for someone to start. Ends once nothing above the cut
 * is queued and the runs it started have ended, so the cut is back at the top. With `refill()` false it starts none past
 * its first `lanes()`, and ends with its last.
 * @param {{ lanes?: () => number, refill?: () => boolean, ready?: boolean, liveFixes?: () => string[], landing?: (area: string) => boolean, untriaged?: (ids: string[]) => Set<string>, next?: () => string | undefined, holds?: (area: string) => boolean, pool?: (area: string) => string[], runOf?: (area: string) => string | null, root: string, say: (line: string) => void, pollMs?: number }} opts
 */
export const drainFixQueue = async (cfg, { lanes = () => 1, refill = () => true, ready = false, liveFixes = () => liveFixesIn(cfg), landing = (area) => isLanding(cfg, area), untriaged = () => new Set(), next = () => undefined, settle = () => undefined, holds = (area) => holdsFilesAt(cfg, root, area), pool = (area) => drivePickIn(cfg, root, area).ids, runOf = (area) => leaseAt(join(ledgerDirOf(cfg, area), 'lock'))?.jobs ?? null, root, say, pollMs = 30_000 }) => {
  if (!cfg.file) throw new Error('the fix queue starts its runs with --config, and this config has no file');
  const logOf = (area) => join(scourStateDirOf(cfg), `fix-${area}.log`);
  // The areas each started run pooled, by the one it was started for, so a fixer that never launched puts them all back.
  const pooledWith = new Map();
  // A run past fixing gives up its lane: its landing waits on the merge lock, and runs finishing meanwhile land with it.
  // A pooled run holds several areas and takes one lane.
  const busyIn = (live) => new Set(live.filter((area) => !landing(area)).map((area) => runOf(area) ?? area)).size;
  return drainCut(cfg, 'fix', {
    label: 'fix queue', logOf, lanes, refill, say, pollMs,
    // A ruling made since the last check, a fix by hand among them, settles its area's spot defect first.
    tick: settle,
    live: liveFixes,
    paused: () => isPaused(cfg, 'fix'),
    heldBy: () => {
      const why = quotaHoldOf(cfg, agentFor(cfg, 'fix'), { node: quotaNodeOf(cfg) });
      // Read only where a run could start: it takes every area's ledger, fix runs and rulings.
      const unread = why || busyIn(liveFixes()) >= lanes() ? new Set() : untriaged(aboveCutOf(cfg, 'fix'));
      return (id) => why ?? (unread.has(id) ? `${id} waits for triage to read it` : null);
    },
    busy: busyIn,
    // Areas no longer queued, taken by hand or dropped, leave the cut's list.
    above: () => aboveCutOf(cfg, 'fix', { prune: true }),
    // An area a delve or other scour holds stays in the cut until it lets go; one a fix run holds is dropped at start.
    pick: (above) => {
      const free = above.filter((id) => [null, 'fix'].includes(holderOf(cfg, id)));
      const picked = next();
      return picked && free.includes(picked) ? picked : free[0];
    },
    reap: (area, child) => {
      if (child.exitCode !== NOT_LAUNCHED_EXIT) return;
      for (const id of [...(pooledWith.get(area) ?? [area])].reverse()) putBackOnFixQueue(cfg, id);
      say(`fix queue: ${area}'s fixer never launched; it is back on the queue and the drain stopped; see ${logOf(area)}`);
      throw new Error(`the fixer of ${area} never launched`);
    },
    putBack: (area) => { for (const id of [...(pooledWith.get(area) ?? [area])].reverse()) putBackOnFixQueue(cfg, id); },
    start: async (area) => {
      const live = liveFixes();
      dropFromFixQueue(cfg, [area]);
      writeCut(cfg, 'fix', cutOf(cfg, 'fix').filter((id) => id !== area));
      if (live.includes(area)) { say(`fix queue: ${area} already has a live fix run; dropped`); return null; }
      if (!holds(area)) { say(`fix queue: ${area} holds no files; dropped`); return null; }
      // An area its delve paused for one defect found again and again gets a spot fix of that defect alone, unless spot
      // fixes are by hand: the pause holds back only its delve, so the area is fixed whole and its hold lets go.
      const hand = cfg.saturate.spotFix === 'hand';
      const spot = hand ? null : spotDefectFor(cfg, area, openToFixOf(cfg, area, root));
      if (hand) setFixHold(cfg, area, null);
      // A spot fix stays one defect; any other run takes the small areas a guided drive on this one would pool.
      const others = spot ? [] : pool(area).filter((id) => id !== area && !live.includes(id));
      const waiting = untriaged(others);
      const pooled = [area, ...others.filter((id) => !waiting.has(id))];
      if (pooled.length > 1) writeCut(cfg, 'fix', cutOf(cfg, 'fix').filter((id) => !pooled.includes(id)));
      pooledWith.set(area, pooled);
      const child = spawnScour(cfg, root, ['fix', ...pooled, ...(spot ? ['--defects', spot, '--spot'] : []), ...(ready ? ['--ready'] : [])], logOf(area));
      const fixing = live.filter((id) => !landing(id));
      say(`fix queue: started ${spot ? `a spot fix of ${spot} in ` : ''}${area}${pooled.length > 1 ? ` pooled with ${pooled.slice(1).join(', ')}` : ''} (pid ${child.pid}, ${fixing.length + 1} of ${lanes()} lanes${live.length > fixing.length ? `, ${live.length - fixing.length} landing` : ''}); log ${logOf(area)}`);
      return child;
    },
  });
};

