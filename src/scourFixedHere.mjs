/**
 * Which of a ledger's defects are fixed in the code a pass reviews (docs/scour.md "Fixed in the code reviewed"): closed
 * by a fix run whose landing that commit holds, or ruled fixed in a commit it holds. A finding there that reads like one is a new defect, never a sighting
 * of it (Mike, 2026-12-15: windease's focus D21, fixed by run 16, folded ten later findings in and so hid them).
 */
import { gitIn } from './batch.mjs';
import { defectStatesOf } from './defectState.mjs';
import { runNumbered } from './fixRun.mjs';
import { reviewCommitOf } from './ledger.mjs';
import { rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { holds, landedShaOf } from './scourCycles.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';

/** Each defect of `ledger` fixed in commit `at`, `Map<id, run | sha>`: closed by a landed fix run (`runs`, `fixRunsIn`'s)
 *  whose landing `at` holds, its run's number, or by a `fixed` ruling (`rulings`, `rulingsUnder`'s) whose `in` commit
 *  `at` holds, that commit: a hand fix, or a fix by any other path to `main` (Mike, 2026-12-15). `held` caches whether
 *  `at` holds each landing across calls. */
export const fixedAtOf = (root, ledger, runs, at = reviewCommitOf(ledger), held = new Map(), rulings = []) => {
  const git = gitIn(root);
  const own = new Set(ledger.defects.map((d) => d.id));
  const ruled = rulingsOn(ledger, rulings);
  const out = new Map();
  const holdsOnce = (key, sha) => {
    if (!held.has(key)) held.set(key, Boolean(sha) && holds(git, at, sha));
    return held.get(key);
  };
  for (const [id, s] of defectStatesOf(ledger, runs, rulings)) {
    if (!own.has(id) || s.state !== 'closed') continue;
    if (s.reason === 'landed' && s.run !== null) {
      if (holdsOnce(`${s.run}@${at}`, landedShaOf(runNumbered(runs, s.run)?.record?.landing))) out.set(id, s.run);
    } else if (s.reason === 'ruled fixed' && ruled[id]?.in) {
      const sha = ruled[id].in;
      let full = null;
      try { full = git('rev-parse', '--verify', '--quiet', `${sha}^{commit}`); } catch { /* not a commit here */ }
      if (holdsOnce(`${sha}@${at}`, full)) out.set(id, sha);
    }
  }
  return out;
};

/** {@link fixedAtOf} for the commit `ledger` reviews now, under `root` (else `cfg.root`); empty with neither. */
export const fixedHereOf = (cfg, root, ledger) => {
  const at = root ?? cfg.root;
  return at ? fixedAtOf(at, ledger, fixRunsIn(cfg), reviewCommitOf(ledger), new Map(), rulingsUnder(cfg, cfg.root ?? at)) : new Map();
};

/** The commit occasion `n` of `ledger` reviewed: its first commit, moved by each spot fix, fix-run move or drift to
 *  `main` (`moveToMain`) before it. */
export const occasionCommitOf = (ledger, n) => {
  const moves = [...(ledger.spotFixes ?? []), ...(ledger.fixMoves ?? []), ...(ledger.drifts ?? [])].filter((m) => m.to && m.after < n).sort((a, b) => a.after - b.after);
  return moves.at(-1)?.to ?? ledger.commit;
};

/**
 * Each sighting of `ledger` on code that held its defect's landed fix, `[{ id, n, run }]`: sightings the matcher made
 * before it was told which defects the reviewed code has fixed, which `scour unsight` takes out of the counts.
 */
export const lateSightingsOf = (root, ledger, runs, rulings = []) => {
  const held = new Map();
  const byCommit = new Map();
  const fixedAt = (at) => {
    if (!byCommit.has(at)) byCommit.set(at, fixedAtOf(root, ledger, runs, at, held, rulings));
    return byCommit.get(at);
  };
  const out = [];
  for (const d of ledger.defects) {
    for (const n of d.sightings ?? []) {
      if (n === d.firstOccasion) continue;
      const run = fixedAt(occasionCommitOf(ledger, n)).get(d.id);
      if (run !== undefined) out.push({ id: d.id, n, run });
    }
  }
  return out;
};

/** `ledger` with `late` (`lateSightingsOf`'s) taken out of its defects' sightings and sources, each kept on its
 *  defect's `late`, so no count reads them as a recapture. */
export const withoutLate = (ledger, late) => {
  const by = new Map();
  for (const s of late) by.set(s.id, [...(by.get(s.id) ?? []), s.n]);
  return {
    ...ledger,
    defects: ledger.defects.map((d) => {
      const drop = by.get(d.id);
      if (!drop) return d;
      const keep = (list = []) => list.filter((n) => !drop.includes(n));
      const sources = Object.fromEntries(Object.entries(d.sources ?? {}).map(([src, list]) => [src, keep(list)]).filter(([, list]) => list.length));
      return { ...d, sightings: keep(d.sightings), sources, late: [...new Set([...(d.late ?? []), ...drop])].sort((a, b) => a - b) };
    }),
  };
};
