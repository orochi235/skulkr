/**
 * Spot fixes (docs/scour.md "Spot fixes"): a delve that has found one defect `saturate.stopSeen` times pauses, and that
 * defect alone goes through a fix run of its own (`scour fix <area> --defects <id> --spot`). Once the fix lands, the
 * ledger's passes review `main`'s new tip, the defect's earlier sightings stop counting toward the gate, and the area's
 * delve can resume from its place in the delve queue. A spot fix that does not settle its defect queues the whole area to fix
 * first, as the gate did before spot fixes. A ruling closing that defect, a fix by hand among them, settles it the same
 * way (`settleRuledSpots`).
 */
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitIn } from './batch.mjs';
import { freezeCommitOf, ledgerOf, reviewCommitOf, writeLedger } from './ledger.mjs';
import { bump } from './scourBumps.mjs';
import { dropFromFixQueue, fixHoldsOf, fixQueueOf, isWholeFixDue, openToFixOf, setFixHold, withQueued, writeFixQueue } from './scourFixQueue.mjs';
import { landed } from './scourCycles.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { fixRunsIn, fixStatusesFor } from './scourFixStatus.mjs';
import { areaOf, areasOfRun } from './fixRun.mjs';
import { mostSeenOf } from './saturation.mjs';

const BIN = fileURLToPath(new URL('../bin/skulkr.mjs', import.meta.url));

/** Verdicts that settle a spot fix's defect without its fix landing: there is nothing in the code to take out, or it is
 *  tracked elsewhere (a `filed` ruling). */
const SETTLED_UNFIXED = new Set(['not a defect', 'duplicate', 'filed']);

/** A ruling as the verdict a spot fix of its defect would have reached. */
const RULED_VERDICT = { fixed: 'fixed', dismiss: 'not a defect', filed: 'filed' };

/** Queues `area` whole at the head of the fix queue, `why` the spot fix's failure; `defect`, the one it tried, goes on
 *  the ledger's `spotTried`, so the queue fixes the area whole rather than trying it again. */
export const queueAreaToFix = (cfg, area, why, say, defect = null) => {
  const ledger = defect ? ledgerOf(cfg, area) : null;
  if (ledger && !(ledger.spotTried ?? []).includes(defect)) writeLedger(cfg, { ...ledger, spotTried: [...(ledger.spotTried ?? []), defect] });
  writeFixQueue(cfg, withQueued(fixQueueOf(cfg), [area]));
  setFixHold(cfg, area, null);
  bump(cfg, 'fix', [area]);
  say(`${area}: ${why}; queued the whole area to fix first`);
};

/** Holds `area` on the fix queue for a fix of `defect` by hand (`saturate.spotFix: 'hand'`): the drain passes it by,
 *  and a ruling closing the defect lets it go (`settleRuledSpots`). */
export const holdForHandFix = (cfg, area, defect, say) => {
  const queued = fixQueueOf(cfg).includes(area);
  writeFixQueue(cfg, withQueued(fixQueueOf(cfg), [area]));
  // An area already queued to fix whole stays queued whole.
  if (!queued || area in fixHoldsOf(cfg)) setFixHold(cfg, area, defect);
  say(`saturate ${area}: paused for a spot fix of ${defect} by hand; held on the fix queue until a ruling closes it`);
};

/**
 * What a delve that stopped at `saturate.stopSeen` does next, `spot` the defect it would spot-fix or `whole` when one
 * was tried before. A defect a ruling, a landed fix run or the registry already closed settles rather than pausing the
 * delve. An area with `saturate.spotWhole` open defects or more is queued to fix whole; the rest get a spot fix, by a
 * run or held for one by hand.
 */
export const pauseForSpot = (cfg, root, area, spot, say) => {
  if (spot === 'whole') return queueAreaToFix(cfg, area, 'its spot fix was tried before', say);
  if (settleRuledSpots(cfg, root, say, null, [area]).length) return undefined;
  const open = root ? openToFixOf(cfg, area, root) : null;
  if (isWholeFixDue(cfg, open)) return queueAreaToFix(cfg, area, `${open} defects open, ${cfg.saturate.spotWhole} or more fix whole rather than a spot fix of ${spot}`, say);
  if (cfg.saturate.spotFix === 'hand') return holdForHandFix(cfg, area, spot, say);
  return startSpotFix(cfg, root, area, spot, say);
};

/** Queues `area`, its delve stopped by its rule with defects still open, at the fix queue's end, below the cut (Mike,
 *  2026-12-04); one already queued keeps its place. Answers whether it queued it. */
export const queueStoppedToFix = (cfg, root, area, say) => {
  const open = root ? openToFixOf(cfg, area, root) : null;
  if (!open || fixQueueOf(cfg).includes(area)) return false;
  writeFixQueue(cfg, withQueued(fixQueueOf(cfg), [area]));
  say(`saturate ${area}: stopped with ${open} open; queued at the fix queue's end`);
  return true;
};

/** Where a spot fix of `area` logs. */
export const spotLogOf = (cfg, area) => join(scourStateDirOf(cfg), `spot-${area}.log`);

/**
 * Starts the spot fix of `defect` in `area` as its own detached process, once the delve has let the ledger go.
 * Without a config file to hand the process, queues the area whole instead. Answers the pid, or null.
 */
export const startSpotFix = (cfg, root, area, defect, say) => {
  if (!cfg.file) {
    queueAreaToFix(cfg, area, 'no config file to start a spot fix with', say);
    return null;
  }
  const log = spotLogOf(cfg, area);
  const child = spawn(process.execPath, [BIN, 'scour', 'fix', area, '--defects', defect, '--spot', '--config', cfg.file],
    { cwd: root, detached: true, stdio: ['ignore', openSync(log, 'w'), openSync(log, 'a')] });
  child.unref();
  say(`saturate ${area}: paused for a spot fix of ${defect} (pid ${child.pid}); log ${log}`);
  return child.pid;
};

/** Whether commit `sha` is in `ref`. */
const isIn = (git, sha, ref) => {
  try { git('merge-base', '--is-ancestor', sha, ref); return true; } catch { return false; }
};

/** Whether any of `files` differs between commits `from` and `to`; true where git cannot say. */
export const changedIn = (git, from, to, files = []) => {
  if (!files.length) return true;
  try { git('diff', '--quiet', from, to, '--', ...files); return false; } catch { return true; }
};

/**
 * Settles spot fix run `record` of `defect` in `area`, after its landing: `tip` is the fix branch's tip before the
 * landing, null with no branch to land. A fixed defect whose branch reached `main`, or one ruled not a defect or a
 * duplicate, is settled: the ledger records it in `spotFixes` (its sightings up to `after` no longer count toward the
 * gate), its passes review `main`'s tip from then on where the branch landed (`reviewAt`; `commit` stays the ledger's
 * identity), and its delve can resume from its place in the delve queue (Mike, 2026-12-10: no bump to its head).
 * Anything else queues the area whole. Answers the ledger written, or null.
 */
export const settleSpotFix = (cfg, root, area, defect, { record, tip, resume = true }, say) => {
  const verdict = (areaOf(record, area)?.batches ?? []).flatMap((b) => b.verdicts).find((v) => v.id === defect)?.verdict ?? null;
  const git = gitIn(root);
  const landed = tip !== null && isIn(git, tip, cfg.git.main);
  if (!(verdict === 'fixed' ? landed : SETTLED_UNFIXED.has(verdict))) {
    const why = verdict === 'fixed' ? `the spot fix of ${defect} did not land` : `the spot fix of ${defect} ended ${verdict ?? 'with no verdict'}`;
    queueAreaToFix(cfg, area, why, say, defect);
    return null;
  }
  const ledger = ledgerOf(cfg, area);
  const after = Math.max(0, ...ledger.occasions.map((o) => o.n));
  const from = reviewCommitOf(ledger);
  const to = landed ? freezeCommitOf(cfg, root) : from;
  const moved = to !== from;
  const next = {
    ...ledger,
    spotFixes: [...(ledger.spotFixes ?? []), { id: defect, run: record.run, verdict, after, from, to, changed: moved && changedIn(git, from, to, ledger.files) }],
    ...(moved ? { reviewAt: to } : {}),
  };
  writeLedger(cfg, next);
  say(`spot: ${defect} ${verdict}${moved ? `; the ledger moves to ${to.slice(0, 10)}` : ''}; ${area} ${resume ? 'can delve again' : 'stays queued to fix whole'}`);
  return next;
};

/**
 * Settles each defect already closed while its sightings still pause its area's delve, as a spot fix reaching that
 * verdict would (`settleSpotFix`, `run` null): one a standing ruling closes (`fixed`, `dismiss`, `filed`; a fix by hand
 * among them), or, with no ruling, one a fix run settled (`fixed` once that run landed, `not a defect`, `duplicate`),
 * or, with neither, one the registry records fixed (a round's fixer closed it; the registry is `main`'s own record, so
 * that fix is in it, though its sha may be a fixer commit the landing rewrote). Otherwise a delve keeps re-finding, on
 * its frozen commit, what a fix round already closed. A `fixed` ruling's commit, the last sha in its `in`, must be in
 * `main`; until then it waits. `registered` is `registeredIn`'s, read here when not given.
 * `only`, when given, limits it to those areas. Answers the areas settled.
 */
/** @param {((key: string) => Map<string, any>) | null} [registered] @param {string[] | null} [only] */
export const settleRuledSpots = (cfg, root, say, registered = null, only = null) => {
  const stopSeen = cfg.saturate.stopSeen;
  if (!stopSeen || !root) return [];
  const all = rulingsUnder(cfg, root);
  const runs = fixRunsIn(cfg);
  const landedRuns = new Set(runs.filter((r) => r.record?.landedAt || landed(r.record?.landing)).map((r) => r.n));
  const areas = new Set(only ?? [...all.map((r) => r.area), ...runs.flatMap(areasOfRun).map((a) => a.area), ...fixQueueOf(cfg)]);
  const settled = [];
  for (const area of areas) {
    // One defect at a time: settling one can leave another past the gate.
    for (;;) {
      const ledger = ledgerOf(cfg, area);
      // A set-aside ledger (`<area>.<commit>`) would be settled onto its area's and read back unchanged, forever.
      if (!ledger || ledger.area !== area) break;
      const { id, count } = mostSeenOf(ledger);
      if (!id || count < stopSeen) break;
      // A `fix` ruling directs a fixer and settles nothing, so the run or registry that fixed it still decides.
      const ruled = rulingsOn(ledger, all)[id] ?? null;
      const r = ruled && RULED_VERDICT[ruled.ruling] ? ruled : null;
      const run = r ? null : fixStatusesFor(ledger, runs)[id];
      const byRun = run && (run.status === 'fixed' ? landedRuns.has(run.run) : SETTLED_UNFIXED.has(run.status) && run.verified) ? run.status : null;
      const reg = r || byRun ? null : registryLinesOf(ledger, registered ??= registeredIn(cfg, root)).get(id);
      const verdict = r ? RULED_VERDICT[r.ruling] : byRun ?? (reg?.status === 'fixed' ? 'fixed' : null);
      if (!verdict) break;
      let tip = null;
      if (!r && verdict === 'fixed') tip = gitIn(root)('rev-parse', cfg.git.main).trim();
      else if (verdict === 'fixed') {
        const sha = String(r.in ?? '').match(/[0-9a-f]{7,40}/g)?.at(-1);
        try { tip = sha ? gitIn(root)('rev-parse', '--verify', '--quiet', `${sha}^{commit}`).trim() : null; } catch { tip = null; }
        if (!tip || !isIn(gitIn(root), tip, cfg.git.main)) { say(`spot: ${area} ${id} is ruled fixed in ${r.in ?? 'no commit'}, not yet in ${cfg.git.main}; its delve stays paused`); break; }
      }
      // Queued to fix whole, not held for this spot fix, or held with enough open to fix whole: the defect settles, and the
      // area keeps its place.
      const held = area in fixHoldsOf(cfg);
      const whole = fixQueueOf(cfg).includes(area) && (!held || isWholeFixDue(cfg, openToFixOf(cfg, area, root, { runs, rulings: all, registered: registered ??= registeredIn(cfg, root) })));
      if (whole && held) setFixHold(cfg, area, null);
      if (!settleSpotFix(cfg, root, area, id, { record: { run: null, batches: [{ verdicts: [{ id, verdict }] }] }, tip, resume: !whole }, say)) break;
      // Held for that defect's spot fix: its delve resumes instead, and queues it again by its stop rule.
      if (!whole) dropFromFixQueue(cfg, [area]);
      settled.push(area);
    }
  }
  return settled;
};
