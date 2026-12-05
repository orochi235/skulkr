/**
 * What a scour landing does with a red gate in place of a capstone repair (docs/scour.md "Ejecting", Mike 2026-12-03:
 * "disabling it for now and replacing it with an eject step"): no model job. First an easy retry, the red result's
 * failures run again on the batch's tip, which lands a batch spoiled only by a flaky test. Then each failure that
 * holds is laid at one fix commit, by the paths it names and one check without that commit, else by bisecting the
 * batch's fix commits, and that commit is reverted on its branch, so the batch lands without it and its defects go back
 * to be fixed on their own. Each ejection is kept in `<state>/scour/ejected.jsonl` for the Scour page.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import { failedWhereIn } from './gate.mjs';
import { failureKeysIn, runPreflight, testsToRerun } from './preflight.mjs';
import { ledgerOf } from './ledger.mjs';
import { trailerDefectsOf } from './progress.mjs';
import { stripAnsi } from './ansi.mjs';
import { revertOn } from './scourEjectRevert.mjs';
import { commitsNamedIn } from './scourEjectWhere.mjs';
import { openTestFor, registryFixedIn, registryLinesIn } from './scourFixStatus.mjs';

export const ejectedLogOf = (cfg) => join(cfg.state, 'scour', 'ejected.jsonl');

/** Every ejection on record, oldest first: `{ at, area, ids, sha, subject, keys, branch, round }`. */
export const ejectionsIn = (cfg) => {
  const path = ejectedLogOf(cfg);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l)]; } catch { return []; }
  });
};

/**
 * The defects still out after an ejection: each `{ area, id, at, sha, keys }` whose defect `isOpen(area, id)` says is
 * open, newest ejection first and once each.
 */
export const ejectedOpenIn = (cfg, isOpen) => {
  const seen = new Set();
  const out = [];
  for (const e of ejectionsIn(cfg).toReversed()) {
    for (const id of e.ids) {
      const key = `${e.area} ${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (isOpen(e.area, id)) out.push({ area: e.area, id, at: e.at, sha: e.sha, keys: e.keys });
    }
  }
  return out;
};

/** `ejectedOpenIn` for `scour ls --json`: open as the fix queue reads it, over `list` (the listing's ledgers), `runs`
 *  and `rulings` (`rulingsUnder`'s). */
export const ejectedListedIn = (cfg, list, runs, rulings) => {
  const tests = new Map();
  return ejectedOpenIn(cfg, (area, id) => {
    if (!tests.has(area)) {
      const ledger = ledgerOf(cfg, area);
      const elsewhere = registryFixedIn(registryLinesIn(list.find((l) => l.id === area)?.defects ?? []));
      tests.set(area, ledger ? { ledger, open: openTestFor(ledger, runs, elsewhere, rulings) } : null);
    }
    const t = tests.get(area);
    const d = t?.ledger.defects.find((x) => x.id === id);
    return Boolean(d && t.open(d));
  });
};

/** The failure lines of `text` (a gate or preflight log) among `keys`. */
const failingIn = (text, keys, gate) => {
  const there = new Set(failureKeysIn(text, gate));
  return keys.filter((k) => there.has(k));
};

/** Each lane's fix commits above `main`, oldest first: `{ sha, subject, body, files, branch, area }`. */
export const laneCommitsOf = (git, main, lanes) => lanes.flatMap(({ branch, area }) => {
  const base = git('merge-base', branch, main);
  return git('rev-list', '--reverse', '--no-merges', `${base}..${branch}`).split('\n').filter(Boolean).map((sha) => ({
    sha, branch, area,
    subject: git('log', '-1', '--format=%s', sha),
    body: git('log', '-1', '--format=%B', sha),
    files: git('show', '--name-only', '--format=', sha).split('\n').filter(Boolean),
  }));
});

/** The commits among `commits` that changed a path the failures in `text` name or a test file they ran. */
export const pathSuspectsOf = (commits, text, gate, cfg) => {
  const tests = testsToRerun(text, cfg);
  const named = new Set([...tests.plain, ...tests.gui, ...failedWhereIn(text, gate)]);
  return commits.filter((c) => c.files.some((f) => named.has(f) || [...named].some((n) => n.endsWith(`/${f}`))));
};

/**
 * Lays the failures `keys` (of the log text `text`) at one of `commits`, `probe(picks)` answering which keys fail on
 * `main` with the commits `picks` applied (null for no verdict). A commit the failures' paths name alone is tried
 * first, by one probe without it; else the shortest prefix of `commits` that fails, by bisection. Each probe either
 * side of the commit found is run once more: a flaky test passes and fails on the same tree, so where a second reading
 * disagrees with the first, answers `{ flaky: true }`. Otherwise answers the commit, or null when neither finds one.
 */
export const blameOf = async ({ commits, keys, text, cfg, probe, say, named = /** @type {any[]} */ ([]) }) => {
  /** Whether `picks` reads as it did once (failing where `failed`) when probed again: null for no verdict. */
  const holds = async (picks, failed) => {
    const again = await probe(picks);
    return again === null ? null : (again.length > 0) === failed;
  };
  /** `c` where every reading `sides` lists, `[picks, failed]`, holds when run again; else flaky, or null. */
  const steady = cfg.saturate?.ejectSteady;
  // A typecheck or lint reads the same on the same tree, so where two readings disagree the failing one is right.
  const isSteady = steady instanceof RegExp && keys.every((k) => steady.test(k));
  const confirmed = async (c, sides) => {
    for (const [picks, failed] of sides) {
      const held = await holds(picks, failed);
      if (held === null) return null;
      if (!held && isSteady) {
        if (failed) continue;
        say(`eject: with ${picks.length} of ${commits.length} commits, the failures failed when run again, and they read the same on one tree; bisecting below ${picks.length}`);
        return { below: picks.length };
      }
      if (!held) {
        say(`eject: with ${picks.length} of ${commits.length} commits, the failures ${failed ? 'passed' : 'failed'} when run again; flaky, not blaming ${c.sha.slice(0, 10)}`);
        return { flaky: true };
      }
    }
    return c;
  };
  // The commit the errors' lines or names point at comes first, read from git (`commitsNamedIn`); else the one commit
  // touching a path the failures name.
  const suspects = named?.length ? named.slice(0, 1) : pathSuspectsOf(commits, text, cfg.gate, cfg);
  if (suspects.length === 1) {
    const [s] = suspects;
    // Without `s`, else without `s` and the fixes after it on its branch, which may build on it.
    const after = commits.filter((c) => c.branch === s.branch && commits.indexOf(c) > commits.indexOf(s));
    let rest = commits.filter((c) => c !== s);
    let without = await probe(rest);
    if (without === null && after.length) {
      rest = rest.filter((c) => !after.includes(c));
      without = await probe(rest);
    }
    if (without && without.length === 0) {
      say(`eject: ${s.sha.slice(0, 10)} is the commit the failures point at, and the batch passes without it`);
      // A steady failure reads the same on the same tree: one run is the answer.
      if (isSteady) return s;
      const sure = await confirmed(s, [[rest, false]]);
      if (sure?.below === undefined) return sure;
    }
    say(`eject: ${s.sha.slice(0, 10)} is the commit the failures point at, but ${without ? `${without.length} still fail` : 'the check gave no verdict'} without it; bisecting`);
  }
  // Commits 0..lo pass, 0..hi fail: the batch's whole list fails, as the retry showed, and `main` alone passes.
  for (let top = commits.length; ;) {
    let lo = 0;
    let hi = top;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      const failing = await probe(commits.slice(0, mid));
      if (failing === null) return null;
      say(`eject: with the first ${mid} of ${commits.length} commits, ${failing.length} of ${keys.length} failures fail`);
      if (failing.length) hi = mid;
      else lo = mid;
    }
    if (hi < 1) return null;
    // The whole list failed twice already (the gate and the retry); `main` alone, where it is the passing side, is
    // probed too, since only the landing's check on `main`'s tip read it before.
    const sides = [[commits.slice(0, lo), false], ...(hi < commits.length ? [[commits.slice(0, hi), true]] : [])];
    const sure = await confirmed(commits[hi - 1], sides);
    if (sure?.below === undefined) return sure;
    if (sure.below < 1) return null;
    top = sure.below;
  }
};

/**
 * The landing's eject step, for `batchAndTest`'s `eject`: given the red result at `logPath` on `batch`'s tip `tip` and
 * the branches it is `landing`, answers `{ flaky }` when the retry passed or the probes disagreed, else `{ ejected, out }`: the commits reverted
 * on their branches, and the branches to leave out whole, where a revert would not apply. `lanes` maps each branch to
 * its area (ledger id).
 */
export const createEjector = (ctx, { root, lanes, round }) => async ({ batch, tip, logPath, landing, say }) => {
  const { cfg } = ctx;
  const gate = cfg.gate;
  const git = gitIn(root);
  const main = cfg.git.main;
  const text = readFileSync(logPath, 'utf8');
  const keys = failureKeysIn(text, gate);
  if (!keys.length) return { ejected: [], out: [] };
  const tests = testsToRerun(text, cfg);
  let n = 0;
  const check = async (tree, commit, label) => {
    const ran = await runPreflight(ctx, { tree, commit, tests, label: `${label}-${(n += 1)}` });
    return ran.unrun ? null : failingIn(readFileSync(ran.log, 'utf8'), keys, gate);
  };
  const again = await check(batch.tree, tip, `retry-${tip.slice(0, 10)}`);
  if (again && again.length === 0) {
    say(`eject: the ${keys.length} failures passed when run again on ${tip.slice(0, 10)}; flaky, landing`);
    return { flaky: true };
  }
  if (again === null) {
    say('eject: running the failures again gave no verdict; ejecting nothing');
    return { ejected: [], out: [] };
  }
  const held = again;
  say(`eject: ${held.length} of ${keys.length} failures failed again; finding the fix that broke them`);
  const commits = laneCommitsOf(git, main, lanes.filter((l) => landing.includes(l.branch)));
  const mainTip = git('rev-parse', main);
  const probe = async (picks) => {
    const tree = addWorktree(root, `${cfg.naming.prefix}-eject-probe`, mainTip);
    try {
      const g = gitIn(tree);
      for (const c of picks) {
        try { g('cherry-pick', '--allow-empty', '--keep-redundant-commits', c.sha); } catch {
          say(`eject: ${c.sha.slice(0, 10)} would not apply in order; no verdict`);
          return null;
        }
      }
      return await check(tree, g('rev-parse', 'HEAD'), 'eject-probe');
    } finally {
      removeWorktree(root, tree);
    }
  };
  const named = commitsNamedIn(git, tip, commits, stripAnsi(text));
  if (named.length) say(`eject: the errors point at ${named.map((c) => `${c.sha.slice(0, 10)} (${c.area})`).join(', ')}`);
  const blamed = await blameOf({ commits, keys: held, text, cfg, probe, say, named });
  if (blamed?.flaky) return { flaky: true };
  if (!blamed) {
    say('eject: no one commit fails them; the batch stays red');
    return { ejected: [], out: [] };
  }
  const got = revertOn(cfg, root, blamed, held);
  const taken = got ? commits.filter((c) => got.reverted.includes(c.sha)) : [blamed];
  const ids = [...new Set(taken.flatMap((c) => trailerDefectsOf(c.body)))];
  const revert = got?.sha;
  const entry = { at: new Date().toISOString(), area: blamed.area, ids, sha: blamed.sha, subject: blamed.subject, keys: held, branch: blamed.branch, round };
  mkdirSync(dirname(ejectedLogOf(cfg)), { recursive: true });
  if (!revert) {
    say(`eject: ${blamed.sha.slice(0, 10)} (${blamed.area} ${ids.join(' ') || 'no defect'}) would not revert on ${blamed.branch}, alone or with the fixes after it; leaving the branch out`);
    appendFileSync(ejectedLogOf(cfg), `${JSON.stringify({ ...entry, whole: true })}\n`);
    return { ejected: [], out: [blamed.branch] };
  }
  const also = taken.length > 1 ? ` with the ${taken.length - 1} fixes after it, which build on it` : '';
  say(`eject: reverted ${blamed.sha.slice(0, 10)} "${blamed.subject}"${also} (${blamed.area} ${ids.join(' ') || 'no defect'}) on ${blamed.branch}; its defects go back to be fixed alone`);
  appendFileSync(ejectedLogOf(cfg), `${JSON.stringify({ ...entry, revert })}\n`);
  return { ejected: [{ ...entry, revert }], out: [] };
};
