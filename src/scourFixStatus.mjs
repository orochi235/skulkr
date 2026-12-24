/**
 * Where each of a ledger's defects stands in `skulkr scour fix`: the batch the plan puts it in, and the latest fix
 * run's verdict on it, read from the runs' records (`<state>/scour/fix-<N>/record.json`). For the Scour page's shelf.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { areasOfRun, fixRunsUnder, runStartIn, withBatchesEdited, withDeadLandingsEnded } from './fixRun.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { ledgerDirOf } from './ledger.mjs';
import { openTestFor, openTestOn } from './defectState.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { TO_FIX, scourFlagsOf } from './scourFlags.mjs';
import { fixStagesIn } from './scourFixStage.mjs';
import { fixPlanFor } from './scourFixPlan.mjs';
import { causesIn, clearedAndCausesIn, withRulings } from './scourRulings.mjs';
import { areaReportOf, ownOf } from './scourFixPool.mjs';
import { VERDICTS, batchVerifiedOf, fixStatusesFor, ownAreasOf, scourVerdictsOf, verdictIn, whyOf } from './fixVerdicts.mjs';

export { VERDICTS, batchVerifiedOf, fixStatusesFor, openTestFor, scourVerdictsOf, verdictIn, whyOf };


/** `record` with each verdict read again from its line, so a record written by an older reader reads as today's would. */
export const withVerdictsRead = (record) => {
  if (!record) return record;
  return withBatchesEdited(record, (batches) => batches.map((b) => ({ ...b, verdicts: (b.verdicts ?? []).map((v) => (v.line ? { ...v, verdict: verdictIn(v.line).verdict } : v)) })));
};

/** Every fix run in the state directory, oldest first, one per run id, an old guided group's members folded into its
 *  lowest: its number, directory, record (null before its first batch ends), the jobs it has out, when it started, and the
 *  rest of a `FixRun` (`fixRun.mjs`), `areas` among them, each with its batches. A run whose landing's process died
 *  mid-landing reads as `ended`.
 *  @returns {import('./fixRun.mjs').FixRunEntry[]} */
export const fixRunsIn = (cfg) => withDeadLandingsEnded(fixRunsUnder(scourStateDirOf(cfg), withVerdictsRead), (run) => isHeld(cfg, run));

/** Whether a live lease on one of `run`'s areas names its run directory (an old group's member, its own). */
const isHeld = (cfg, run) => areasOfRun(run).some((a) => {
  const lease = leaseAt(join(ledgerDirOf(cfg, a.area), 'lock'));
  return heldAlive(lease) && [`fix-${run.n}`, `fix-${a.run}`].includes(lease.jobs);
});

/** The latest fix run (a flush) on `ledger` from the `runs` (`fixRunsIn`): its number, when it started, and when it
 *  finished, null while it runs, and the defects its record's batches handed its fixers (`ids`, none before the record);
 *  null when no run has touched the area. A run counts from its record, or before its first batch ends, from a job out
 *  on the area. */
export const lastFixRunOf = (ledger, runs) => {
  const jobOn = new RegExp(`^${ledger.area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}~b\\d+$`);
  const run = runs.filter((r) => ownAreasOf(r, ledger).length > 0 || (!r.record && r.jobs.some((j) => jobOn.test(j)))).at(-1);
  if (!run) return null;
  const ids = ownAreasOf(run, ledger).flatMap((a) => a.batches ?? []).flatMap((b) => (b.defects ?? []).map((d) => d.id));
  return { n: run.n, started: run.record?.started ?? null, finished: run.record?.finished ?? null, ids };
};

/** A file's text, or '' where there is none. */
const readOr = (path) => {
  try { return path ? readFileSync(path, 'utf8') : ''; } catch { return ''; }
};

/** A ledger's shelf: its plan's batches of its open defects (`openTestFor`'s) as a fix run plans them (ids in order, with each one's size and whether it recurs), what goes to ask,
 *  and each defect's fix status, with its `stage` (`fixStagesIn`) while its batch is out, and `to fix` (with
 *  the `verdict` it overrides) where a person flagged it (`scourFlags.mjs`), the plan reading `registry` (its defects' registry lines by id), and a ruling's status (`rulingStatusOf`)
 *  where `rulings` (`rulingsOn`'s) holds one no later fix run outranks, a flag included; registry fixes are
 *  `withRegistryFixes`'s to apply; its `causes` are every cause the rulings name (`causesIn`), its symptoms fixed or not. A batch out is read by `live`, the running
 *  run's own batches (`liveScourOf`'s), where given: a run with `--size` or `--defects` numbers its batches its own way.
 *  A defect out in one is out, whatever an earlier run said of it, and a live run's fix awaiting its verify is `checking`.
 *  @param {readonly { n: number, ids: string[] }[] | null} [live] */
export const fixShelfOf = (cfg, ledger, runs = fixRunsIn(cfg), flags = scourFlagsOf(cfg), registry = new Map(), live = null, rulings = {}) => {
  if (ledger.defects.length === 0) return null;
  const statuses = fixStatusesFor(ledger, runs);
  const planWith = (ruled) => fixPlanFor(ledger, { open: openTestOn(ledger, statuses, ruled, registry, runs), recurrent: cfg.saturate.recurrent, ...clearedAndCausesIn(ruled) });
  const plan = planWith(rulings);
  const startedOf = (n) => runStartIn(runs, n);
  // A batch out with no record yet names no ids; the plan as it stood when its run started, before any ruling made
  // since, says which they are, and its job directory where each one stands.
  const outRun = Object.entries(statuses).find(([k, v]) => /^b\d+$/.test(k) && v.status === 'fixing')?.[1].run;
  const outStart = outRun == null ? null : startedOf(outRun);
  const planned = outStart === null ? plan : planWith(Object.fromEntries(Object.entries(rulings).filter(([, r]) => r.date <= outStart)));
  if (live) {
    const run = lastFixRunOf(ledger, runs)?.n;
    for (const [id, was] of Object.entries(statuses)) {
      if (was.pending && was.run === run) statuses[id] = { status: 'fixing', run, branch: was.branch, stage: 'checking' };
    }
  }
  const outBatches = live ?? planned.batches.map((b) => ({ n: b.n, ids: b.defects.map((d) => d.id) }));
  for (const b of outBatches) {
    const out = b.pool ? pooledOutOf(b, ledger.area, runs) : statuses[`b${b.n}`];
    if (out?.status !== 'fixing') continue;
    const dir = runs.find((r) => r.n === out.run)?.dir;
    const jobDir = dir ? join(dir, 'jobs', `${b.pool?.lead ?? ledger.area}~b${b.n}`) : null;
    // Every pooled defect is read at once, since the batch verifies only when all its areas' are written.
    const stages = b.pool ? Object.fromEntries(ownOf(new Map(Object.entries(fixStagesIn(jobDir, b.pool.ids))), ledger.area)) : fixStagesIn(jobDir, b.ids);
    // Once the fixer's report is in, a defect it found nothing to fix in shows that verdict, not a stage that never moves.
    const report = readOr(dir && join(dir, 'batches', `b${b.n}`, 'fix.md'));
    const said = new Map(scourVerdictsOf(b.pool ? areaReportOf(report, ledger.area) : report, b.ids)
      .filter((v) => v.verdict && v.verdict !== 'fixed').map((v) => [v.id, v]));
    for (const id of b.ids) {
      const v = said.get(id);
      const was = statuses[id];
      if (was && (was.run === out.run || was.status === 'moved')) continue;
      statuses[id] = v ? { status: v.verdict, run: out.run, branch: out.branch ?? null, ...(whyOf(v) ? { why: whyOf(v) } : {}) } : { ...out, stage: stages[id] };
    }
    delete statuses[`b${b.n}`];
  }
  // A person's flag outranks a fix run's verdict: the verdict is what is in doubt. A moved defect is its receiver's to
  // flag or rule, so neither reopens it here.
  for (const id of flags[ledger.area] ?? []) {
    const was = statuses[id];
    if (was?.status === 'moved') continue;
    statuses[id] = { status: TO_FIX, run: was?.run ?? null, branch: was?.branch ?? null, verdict: was?.status ?? null, ...(was?.why ? { why: was.why } : {}) };
  }
  const causes = [...new Set(causesIn(rulings).values())];
  return {
    lastRun: lastFixRunOf(ledger, runs),
    ...(causes.length ? { causes } : {}),
    batches: shelfBatchesOf(plan, live),
    ask: plan.ask.map((d) => d.id),
    statuses: withRulings(statuses, rulings, startedOf),
  };
};

/** A live pooled batch `b` (its lease's `pool`: the run, the area whose job it is) as `fixStatusesFor` enters a batch out,
 *  for any of the run's areas: null before its fixer's job starts, or once the run's record holds it. */
const pooledOutOf = (b, area, runs) => {
  const run = runs.find((r) => r.n === b.pool.run);
  const recorded = run && areasOfRun(run).some((a) => a.area === area && a.batches.some((x) => x.n === b.n));
  return run?.jobs.includes(`${b.pool.lead}~b${b.n}`) && !recorded ? { status: 'fixing', run: run.n, branch: null } : null;
};

/** The shelf's batches: a live run's own, as it sent them (it may batch at another size than the plan does now), then
 *  the plan's batches of whatever it left out, numbered after; else the plan's. */
const shelfBatchesOf = (plan, live) => {
  const tile = (d) => ({ id: d.id, size: d.size ?? null, recurrent: d.recurrent });
  if (!live?.length) return plan.batches.map((b) => ({ n: b.n, defects: b.defects.map(tile) }));
  const byId = new Map(plan.batches.flatMap((b) => b.defects).map((d) => [d.id, d]));
  const sent = new Set(live.flatMap((b) => b.ids));
  const rest = plan.batches.map((b) => b.defects.filter((d) => !sent.has(d.id))).filter((ds) => ds.length);
  const last = Math.max(...live.map((b) => b.n));
  return [
    ...live.map((b) => ({ n: b.n, defects: b.ids.map((id) => tile(byId.get(id) ?? { id })) })),
    ...rest.map((ds, k) => ({ n: last + k + 1, defects: ds.map(tile) })),
  ];
};

/** The ids of the defects whose registry line (`lines`, by ledger defect id) records them fixed: closed outside a fix
 *  run, by a round's fixer or by hand, so no fix plan hands them to a fixer again. */
export const registryFixedIn = (lines) => new Set([...lines].filter(([, line]) => line?.status === 'fixed').map(([id]) => id));

/** A ledger summary's `defects` as registry lines by id, as `registryFixedIn` takes them. */
export const registryLinesIn = (defects) => new Map(defects.map((d) => [d.id, d.registry]));

/**
 * `shelf` with each defect the registry records fixed (`defects`, a ledger summary's, with their `registry` lines)
 * shown as fixed, where no fix run has fixed it: a round's fixer, or a hand fix, closed it outside skulkr's fix runs.
 */
export const withRegistryFixes = (shelf, defects) => {
  if (!shelf) return shelf;
  const elsewhere = registryFixedIn(registryLinesIn(defects));
  const fixed = defects.filter((d) => elsewhere.has(d.id) && shelf.statuses[d.id]?.status !== 'fixed');
  if (!fixed.length) return shelf;
  const statuses = { ...shelf.statuses };
  for (const d of fixed) statuses[d.id] = { status: 'fixed', run: null, branch: null, verified: true, sha: d.registry.sha ?? null, registry: true };
  return { ...shelf, statuses };
};
