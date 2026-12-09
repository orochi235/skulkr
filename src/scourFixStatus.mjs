/**
 * Where each of a ledger's defects stands in `skulkr scour fix`: the batch the plan puts it in, and the latest fix
 * run's verdict on it, read from the runs' records (`<state>/scour/fix-<N>/record.json`). For the Scour page's shelf.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { scourStateDirOf } from './scourPaths.mjs';
import { FLAGGED, scourFlagsOf } from './scourFlags.mjs';
import { fixStagesIn } from './scourFixStage.mjs';
import { fixPlanFor } from './scourTriage.mjs';
import { clearedIn, rulingStatusOf, rulingsOn } from './scourRulings.mjs';
import { carriedLinksOf, ledgerKeyOf } from './scourCarried.mjs';

export const VERDICTS = ['not a defect', 'not fixed', 'duplicate', 'question', 'fixed'];

/**
 * A fixer's verdict line's verdict and where in the line it starts (`{ verdict, at }`, null and -1 for none): the first
 * verdict after the line's source, `(scour):`, since a claim may hold a verdict's word ("a duplicate id"); else a
 * `fixed <sha>`; else the line's first verdict word.
 */
export const verdictIn = (line) => {
  const lower = String(line ?? '').toLowerCase();
  const first = (from) => VERDICTS.map((v) => ({ verdict: v, at: lower.indexOf(v, from) })).filter((h) => h.at >= 0).sort((a, b) => a.at - b.at)[0];
  const source = /\((?:scour|carried|sweep|a\+b|a|b)\b[^)]*\)\s*:?/.exec(lower);
  const sha = /\bfixed\s+[0-9a-f]{7,40}\b/.exec(lower);
  return (source && first(source.index + source[0].length)) || (sha && { verdict: 'fixed', at: sha.index }) || first(0) || { verdict: null, at: -1 };
};

/** Each defect's verdict from a fixer's report: the line led by its `[D<n>]`, its first verdict word, and the rest. */
export const scourVerdictsOf = (report, ids) => {
  const out = new Map();
  for (const line of String(report ?? '').split('\n')) {
    const m = /\[(D\d+)\]/.exec(line);
    if (!m || !ids.includes(m[1]) || out.has(m[1])) continue;
    const { verdict } = verdictIn(line);
    out.set(m[1], { verdict, line: line.trim(), sha: /\bfixed\s+([0-9a-f]{7,40})\b/i.exec(line)?.[1] ?? null });
  }
  return ids.map((id) => ({ id, ...(out.get(id) ?? { verdict: null, line: null, sha: null }) }));
};

/** `record` with each verdict read again from its line, so a record written by an older reader reads as today's would. */
export const withVerdictsRead = (record) => (record ? {
  ...record,
  batches: (record.batches ?? []).map((b) => ({ ...b, verdicts: (b.verdicts ?? []).map((v) => (v.line ? { ...v, verdict: verdictIn(v.line).verdict } : v)) })),
} : record);

/** Every fix run in the state directory, oldest first: its number, its directory, its record (null before its first
 *  batch ends), the batches it has jobs out for, and when it began.
 *  @returns {{ n: number, dir: string, record: any, jobs: string[], began?: string }[]} */
export const fixRunsIn = (cfg) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const n = Number(/^fix-(\d+)$/.exec(name)?.[1]);
    if (!n) return [];
    const at = join(dir, name);
    let record = null;
    try { record = withVerdictsRead(JSON.parse(readFileSync(join(at, 'record.json'), 'utf8'))); } catch { /* not written yet */ }
    const jobs = existsSync(join(at, 'jobs')) ? readdirSync(join(at, 'jobs')) : [];
    // A run's record is written as it ends; until then its directory's birth says when it started.
    return [{ n, dir: at, record, jobs, began: record?.started ?? new Date(statSync(at).birthtimeMs).toISOString() }];
  }).sort((a, b) => a.n - b.n);
};

/** What a verdict line says after its verdict, for any verdict but `fixed`: the fixer's reason, `(no longer applies).
 *  On release, …`; null where it gives none. */
export const whyOf = ({ verdict, line }) => {
  if (!verdict || verdict === 'fixed' || !line) return null;
  const { at } = verdictIn(line);
  const rest = at < 0 ? '' : line.slice(at + verdict.length).replace(/^[\s:.,;—–-]+/, '').trim();
  return rest || null;
};

/** Whether a fix run's batch `b` counts as verified: its verify passed, it made no commits to verify, or it was guided,
 *  whose batch its record gains only at `--land`, the landing's gate standing as its verify. */
export const batchVerifiedOf = (b) => b.verify?.ok === true || b.guided === true || (b.commits === 0 && !b.branch);

/**
 * Each defect's fix status for `ledger` (its `area` and `commit`) from the `runs` (`fixRunsIn`): the latest run's verdict (`fixed`, `not a
 * defect`, `question`, `not fixed`, `duplicate`, or `unread` when its line could not be read), with the run, branch, and
 * whether the batch's verify passed (a batch that made no commits has nothing to verify, so it counts as passed), and
 * `why`, the fixer's reason for any verdict but `fixed` where it gave one.
 * A batch with a job out in an unfinished run that has not recorded it is entered as `b<k>`, `fixing`. A defect no run
 * has touched has no entry. A run on an earlier ledger of the area counts for nothing: a fresh ledger numbers its
 * defects from D1 again. A defect carried in from another ledger (`carried`) that no run here touched takes the status
 * the runs gave it there, marked `carried` with its id there.
 */
export const fixStatusesFor = (ledger, runs) => {
  const { area } = ledger;
  const out = /** @type {Record<string, any>} */ ({});
  for (const run of runs) {
    const done = new Set();
    if (isRunOn(run.record, ledger)) {
      for (const b of run.record.batches ?? []) {
        done.add(b.n);
        const verified = batchVerifiedOf(b);
        for (const v of b.verdicts ?? []) {
          const why = whyOf(v);
          out[v.id] = { status: v.verdict ?? 'unread', run: run.n, branch: b.branch ?? null, verified, ...(why ? { why } : {}) };
        }
      }
    }
    if (run.record?.finished) continue;
    for (const job of run.jobs) {
      const m = new RegExp(`^${area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}~b(\\d+)$`).exec(job);
      if (!m || done.has(Number(m[1]))) continue;
      // Which defects the batch holds is the plan's to say (`fixShelfOf`); the record has none of an unfinished batch.
      out[`b${m[1]}`] = { status: 'fixing', run: run.n, branch: null };
    }
  }
  // A defect `scour carry` moved to the area now holding its file is closed here (docs/scour.md "Carry").
  for (const d of ledger.defects ?? []) if (d.movedTo) out[d.id] = { status: 'moved', run: null, branch: null, why: `moved to ${d.movedTo.area} ${d.movedTo.id}` };
  // One carried here from another ledger, with no word of its own, stands as the runs left it where it was found.
  const donors = new Map();
  for (const d of ledger.defects ?? []) {
    if (out[d.id] || d.movedTo) continue;
    for (const c of carriedLinksOf(d)) {
      const key = ledgerKeyOf(c.area, c.commit);
      if (!donors.has(key)) donors.set(key, fixStatusesFor({ area: c.area, commit: c.commit, defects: [] }, runs));
      const was = donors.get(key)[c.id];
      if (!was) continue;
      out[d.id] = { ...was, carried: { area: c.area, id: c.id } };
      break;
    }
  }
  return out;
};

/** Whether a fix run's `record` is of `ledger`: its area, and its ledger's commit where it names one. */
const isRunOn = (record, ledger) => record?.area === ledger.area && (!record.ledgerCommit || !ledger.commit || record.ledgerCommit === ledger.commit);

/** The latest fix run (a flush) on `ledger` from the `runs` (`fixRunsIn`): its number, when it started, and when it
 *  finished, null while it runs, and the defects its record's batches handed its fixers (`ids`, none before the record);
 *  null when no run has touched the area. A run counts from its record, or before its first batch ends, from a job out
 *  on the area. */
export const lastFixRunOf = (ledger, runs) => {
  const jobOn = new RegExp(`^${ledger.area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}~b\\d+$`);
  const run = runs.filter((r) => isRunOn(r.record, ledger) || (!r.record && r.jobs.some((j) => jobOn.test(j)))).at(-1);
  if (!run) return null;
  const ids = (run.record?.batches ?? []).flatMap((b) => (b.defects ?? []).map((d) => d.id));
  return { n: run.n, started: run.record?.started ?? null, finished: run.record?.finished ?? null, ids };
};

const SETTLED = new Set(['fixed', 'not a defect', 'duplicate']);

/** A file's text, or '' where there is none. */
const readOr = (path) => {
  try { return path ? readFileSync(path, 'utf8') : ''; } catch { return ''; }
};

/** Whether a defect is still open, by its fix `statuses` (`fixStatusesFor`'s), `ruled` (`rulingsOn`'s) and
 *  `fixedElsewhere`: a ruling to fix reopens it, one to dismiss or file closes it. One carried to the area now holding
 *  its file (`movedTo`, `scourCarry.mjs`) is closed here. */
const openTestOn = (statuses, ruled, fixedElsewhere) =>
  (d) => !d.movedTo && !fixedElsewhere.has(d.id) && (ruled[d.id] ? ruled[d.id].ruling === 'fix' : !SETTLED.has(statuses[d.id]?.status));

/** Whether a defect of `ledger` is still open: no fix run (`runs`) settled it and the registry does not record it fixed
 *  (`fixedElsewhere`), unless `rulings` (`rulingsUnder`'s) send it back to fix; a ruling to dismiss or file closes it. */
export const openTestFor = (ledger, runs, fixedElsewhere = new Set(), rulings = []) =>
  openTestOn(fixStatusesFor(ledger, runs), rulingsOn(ledger, rulings), fixedElsewhere);

/** A ledger's shelf: its plan's batches of its open defects (`openTestFor`'s) as a fix run plans them (ids in order, with each one's size and whether it recurs), what goes to ask,
 *  and each defect's fix status, with its `stage` (`fixStagesIn`) while its batch is out, and `flagged` (with
 *  the `verdict` it overrides) where a person flagged it (`scourFlags.mjs`), and a ruling's status (`rulingStatusOf`)
 *  where `rulings` (`rulingsOn`'s) holds one no later fix run outranks. A batch out is read by `live`, the running
 *  run's own batches (`liveScourOf`'s), where given: a run with `--size` or `--defects` numbers its batches its own way.
 *  @param {readonly { n: number, ids: string[] }[] | null} [live] */
export const fixShelfOf = (cfg, ledger, runs = fixRunsIn(cfg), flags = scourFlagsOf(cfg), fixedElsewhere = new Set(), live = null, rulings = {}) => {
  if (ledger.defects.length === 0) return null;
  const statuses = fixStatusesFor(ledger, runs);
  const planWith = (ruled) => fixPlanFor(ledger, { open: openTestOn(statuses, ruled, fixedElsewhere), recurrent: cfg.saturate.recurrent, cleared: clearedIn(ruled) });
  const plan = planWith(rulings);
  const startedOf = (n) => { const r = runs.find((x) => x.n === n); return r?.record?.started ?? r?.began ?? null; };
  // A batch out with no record yet names no ids; the plan as it stood when its run started, before any ruling made
  // since, says which they are, and its job directory where each one stands.
  const outRun = Object.entries(statuses).find(([k, v]) => /^b\d+$/.test(k) && v.status === 'fixing')?.[1].run;
  const outStart = outRun == null ? null : startedOf(outRun);
  const planned = outStart === null ? plan : planWith(Object.fromEntries(Object.entries(rulings).filter(([, r]) => r.date <= outStart)));
  const outBatches = live ?? planned.batches.map((b) => ({ n: b.n, ids: b.defects.map((d) => d.id) }));
  for (const b of outBatches) {
    const out = statuses[`b${b.n}`];
    if (out?.status !== 'fixing') continue;
    const dir = runs.find((r) => r.n === out.run)?.dir;
    const stages = fixStagesIn(dir ? join(dir, 'jobs', `${ledger.area}~b${b.n}`) : null, b.ids);
    // Once the fixer's report is in, a defect it found nothing to fix in shows that verdict, not a stage that never moves.
    const said = new Map(scourVerdictsOf(readOr(dir && join(dir, 'batches', `b${b.n}`, 'fix.md')), b.ids)
      .filter((v) => v.verdict && v.verdict !== 'fixed').map((v) => [v.id, v]));
    for (const id of b.ids) {
      const v = said.get(id);
      statuses[id] ??= v ? { status: v.verdict, run: out.run, branch: out.branch ?? null, ...(whyOf(v) ? { why: whyOf(v) } : {}) } : { ...out, stage: stages[id] };
    }
    delete statuses[`b${b.n}`];
  }
  // A person's flag outranks a fix run's verdict: the verdict is what is in doubt. A moved defect is its receiver's to
  // flag or rule, so neither reopens it here.
  for (const id of flags[ledger.area] ?? []) {
    const was = statuses[id];
    if (was?.status === 'moved') continue;
    statuses[id] = { status: FLAGGED, run: was?.run ?? null, branch: was?.branch ?? null, verdict: was?.status ?? null, ...(was?.why ? { why: was.why } : {}) };
  }
  for (const r of Object.values(rulings)) {
    const was = statuses[r.id];
    if (was?.status === 'fixing' || was?.status === 'moved' || (was?.run != null && (startedOf(was.run) ?? '') > r.date)) continue;
    statuses[r.id] = rulingStatusOf(r, was);
  }
  return {
    lastRun: lastFixRunOf(ledger, runs),
    batches: shelfBatchesOf(plan, live),
    ask: plan.ask.map((d) => d.id),
    statuses,
  };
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
