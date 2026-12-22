/**
 * A fixer's verdicts and what the fix runs say of each defect: the verdict reader that `fixStatusesFor` builds each
 * ledger's fix entries with, for the shelf (`scourFixStatus.mjs`) and the defect states (`defectState.mjs`).
 */
import { areasOfRun } from './fixRun.mjs';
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

/** Whether batch `b` of a fix run still going awaits its verify: it made commits and no verify has said anything of them,
 *  as each batch of a run of several does until the run's one verify (`scourFixVerify.mjs`). */
const awaitsVerify = (b, run) => !run.record?.finished && !batchVerifiedOf(b) && b.verify == null;

/** The defect a verdict's line says its own is a duplicate of (`duplicate of [D3]`), or null where it names none. */
const originalIn = (line) => /\bduplicate of \[?(D\d+)\b/i.exec(line ?? '')?.[1] ?? null;

/**
 * Each defect's fix status for `ledger` (its `area` and `commit`) from the `runs` (`fixRunsIn`): the latest run's verdict (`fixed`, `not a
 * defect`, `question`, `not fixed`, `duplicate`, or `unread` when its line could not be read), with the run, branch, and
 * whether the batch's verify passed (a batch that made no commits has nothing to verify, so it counts as passed), and
 * `why`, the fixer's reason for any verdict but `fixed` where it gave one, and `of`, a duplicate's original; a `fixed` one no verify has reached yet is
 * `pending`, which says nothing against the fix.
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
    for (const own of ownAreasOf(run, ledger)) {
      for (const b of own.batches ?? []) {
        done.add(b.n);
        const verified = batchVerifiedOf(b);
        for (const v of b.verdicts ?? []) {
          const why = whyOf(v);
          const of = v.verdict === 'duplicate' ? originalIn(v.line) : null;
          const pending = v.verdict === 'fixed' && awaitsVerify(b, run);
          out[v.id] = { status: v.verdict ?? 'unread', run: run.n, branch: b.branch ?? null, verified, ...(pending ? { pending } : {}), ...(why ? { why } : {}), ...(of ? { of } : {}) };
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
      // A duplicate's original is named by its id there, which is another defect's here.
      const { of: _of, ...here } = was;
      out[d.id] = { ...here, carried: { area: c.area, id: c.id } };
      break;
    }
  }
  return out;
};

/** The areas of `run` that are `ledger`: its area, and its ledger's commit where it names one. A group's members
 *  are all in the folded run's `areas`; a run built by hand with only a record reads from that. */
export const ownAreasOf = (run, ledger) => areasOfRun(run)
  .filter((a) => a.area === ledger.area && (!a.ledgerCommit || !ledger.commit || a.ledgerCommit === ledger.commit));
