/**
 * Hand-fix batches (docs/scour.md "Spot fix rounds"): the scour fix queue's defects fixed by hand, a batch at a time, each on
 * a branch `<branch>` (the first) or `<branch>-<N>`, one commit per defect carrying a `Defect: <area> <id>` line, landed
 * by a merge into `main` whose subject `merges` matches. Read from git alone, but for each batch's start: a branch's
 * creation lives only in its reflog, which goes with the branch once it lands, so each start seen is kept in
 * `<state>/scour/hand-fixes.json`, one line per batch ever started: `{ "<N>": { start, configDir } }`, `configDir` the
 * Claude config directory of the skulkr process that first saw it (the dashboard's, normally), for the card's account
 * badge; an older line is the start's ISO string alone.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { accountLabelFor, configDir } from './account.mjs';
import { gitIn } from './batch.mjs';
import { currentIdFor, formerIdsIn } from './scourIds.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

const startsFileOf = (cfg) => join(scourStateDirOf(cfg), 'hand-fixes.json');

const startsRawOf = (cfg) => {
  try { return JSON.parse(readFileSync(startsFileOf(cfg), 'utf8')); } catch { return {}; }
};

/** Each batch's recorded start, by its number: `{ start, configDir }`, `configDir` null on a line from before it was kept. */
export const handFixStartsOf = (cfg) => Object.fromEntries(Object.entries(startsRawOf(cfg))
  .map(([n, v]) => [n, typeof v === 'string' ? { start: v, configDir: null } : v]));

/** Records batch `n`'s start and this process's Claude config directory, unless a start is recorded already. */
export const recordHandFixStart = (cfg, n, iso, env = process.env) => {
  const starts = startsRawOf(cfg);
  if (starts[n]) return;
  const file = startsFileOf(cfg);
  if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...starts, [n]: { start: iso, configDir: configDir(env) } }, null, 1)}\n`);
};

const SEP = '\x1f';
const END = '\x1e';

/** The fixes among commits `range` names: each commit's `Defect:` lines, less a reverted commit's. A revert is git's
 *  (`This reverts commit <sha>`) or a commit whose subject opens with `revert`, taken to undo the latest fix before it
 *  that touched the same files. Answers `{ fixed, lastAt }`, `lastAt` the author time of the last commit counted, which
 *  a landing's rebase leaves alone, and `named`, each `Defect: <area> <id>` line's `{ area, id, sha, at, subject }`. */
export const fixesIn = (git, range) => {
  const commits = git('log', '--reverse', '--name-only', `--format=${END}%H${SEP}%aI${SEP}%B${SEP}`, range).split(END).filter((c) => c.trim())
    .map((c) => {
      const [sha, at, body, files] = c.split(SEP);
      const named = [...body.matchAll(/^Defect: (\S+) (\S+)\s*$/gm)].map(([, area, id]) => ({ area, id, sha: sha.slice(0, 10), at, subject: body.split('\n')[0] }));
      return { sha, at, body, files: files.split('\n').filter(Boolean).sort().join('\n'), defects: (body.match(/^Defect: .+$/gm) ?? []).length, named };
    });
  const undone = new Set();
  commits.forEach((c, i) => {
    const named = c.body.match(/This reverts commit ([0-9a-f]{7,40})/)?.[1];
    const target = named ? commits.find((x) => x.sha.startsWith(named))
      : /^revert\b/i.test(c.body) ? commits.slice(0, i).findLast((x) => x.defects > 0 && !undone.has(x.sha) && x.files === c.files) : null;
    if (target) undone.add(target.sha);
  });
  const counted = commits.filter((c) => c.defects > 0 && !undone.has(c.sha));
  return { fixed: counted.reduce((n, c) => n + c.defects, 0), lastAt: counted.map((c) => c.at).sort().at(-1) ?? null, named: counted.flatMap((c) => c.named) };
};

/** A live branch's creation time, from its reflog's oldest entry; null without one. */
const createdAt = (git, branch) => {
  try { return git('reflog', 'show', '--date=iso-strict', '--format=%gd', `refs/heads/${branch}`).split('\n').at(-1)?.match(/@\{(.+)\}$/)?.[1] ?? null; } catch { return null; }
};

/** The commits checked out detached in a worktree: a branch whose tip is among them is being tested to land. */
const detachedHeadsIn = (git) => {
  try {
    const blocks = git('worktree', 'list', '--porcelain').split('\n\n');
    return new Set(blocks.filter((b) => /^detached$/m.test(b)).map((b) => /^HEAD ([0-9a-f]+)$/m.exec(b)?.[1]).filter(Boolean));
  } catch { return new Set(); }
};

/** Whether a live branch's reflog shows a rebase onto `main` past the commit it started from: its batch is landing.
 *  A rebase onto the branch's own commits (an autosquash folding in a fixup) is still fixing. */
const rebasedIn = (git, branch, main) => {
  try {
    const log = git('reflog', 'show', '--format=%H %gs', `refs/heads/${branch}`).split('\n').filter(Boolean);
    const forked = log.at(-1)?.split(' ')[0];
    return log.some((line) => {
      const onto = /\brebase\b.*\(finish\):.* onto ([0-9a-f]{7,40})/.exec(line)?.[1];
      if (!onto || (forked && git('rev-parse', onto) === forked)) return false;
      try { git('merge-base', '--is-ancestor', onto, main); return true; } catch { return false; }
    });
  } catch { return false; }
};

/** The number a branch named `<branch>` or `<branch>-<N>` carries: 1 for the bare name. */
const numberOf = (prefix, name) => (name === prefix ? 1 : Number(name.slice(prefix.length + 1)));

/**
 * The hand-fix batches `saturate.handFixes` (`{ branch, merges, per }`) describes in `root`, oldest first, or null when
 * it is unset: each `{ n, phase, start, fixedAt, landedAt, fixed, defects }` (`defects` each `{ area, id, sha, at }`), `phase` `fixing`, `landing` (its fixes reached
 * `per` or its branch was rebased) or `landed`, the times ISO, `start` null where none was seen. Landed batches are
 * numbered in the order their merges were made (one may reach `main` as a later merge's second parent). Records a live batch's start (`recordHandFixStart`).
 */
export const handFixesIn = (cfg, root) => {
  const hf = cfg.saturate.handFixes;
  if (!hf?.branch || !root) return null;
  const git = gitIn(root);
  const main = cfg.git.main;
  let merges = [];
  try {
    merges = git('log', main, '--merges', '-i', '-E', `--grep=${hf.merges}`, `--format=%H${SEP}%cI`)
      .split('\n').filter(Boolean).map((l) => l.split(SEP)).reverse();
  } catch { return null; }
  const starts = handFixStartsOf(cfg);
  // A `Defect: <area> <id>` line may name the area by an id it had before a rename (`stroke_2` for `stroke.outline`).
  const former = formerIdsIn(cfg, root);
  const byId = (b) => ({ ...b, defects: b.defects?.map((d) => ({ ...d, area: currentIdFor(former, d.area) })) });
  const batches = merges.map(([sha, at], i) => {
    const n = i + 1;
    return { n, phase: 'landed', start: starts[n]?.start ?? null, account: accountLabelFor(starts[n]?.configDir), ...fixesOf(git, `${sha}^1..${sha}^2`), landedAt: at };
  });
  let live = [];
  try { live = git('for-each-ref', '--format=%(refname:short)', `refs/heads/${hf.branch}`, `refs/heads/${hf.branch}-*`).split('\n').filter(Boolean); } catch { /* none */ }
  let detached = null;
  for (const branch of live) {
    const n = numberOf(hf.branch, branch);
    if (!Number.isInteger(n) || batches.some((b) => b.n === n)) continue;
    const created = createdAt(git, branch);
    if (created && !starts[n]) {
      recordHandFixStart(cfg, n, created);
      starts[n] = handFixStartsOf(cfg)[n];
    }
    const { fixed, fixedAt, defects } = fixesOf(git, `${main}..${branch}`);
    const testing = (detached ??= detachedHeadsIn(git)).has(git('rev-parse', branch));
    const phase = fixed >= (hf.per ?? Infinity) || testing || rebasedIn(git, branch, main) ? 'landing' : 'fixing';
    batches.push({ n, phase, start: starts[n]?.start ?? created, account: accountLabelFor(starts[n]?.configDir), fixed, fixedAt, landedAt: null, defects });
  }
  return { per: hf.per ?? null, batches: batches.sort((a, b) => a.n - b.n).map(byId) };
};

/** `fixesIn` as a batch's fields. */
const fixesOf = (git, range) => {
  const { fixed, lastAt, named } = fixesIn(git, range);
  return { fixed, fixedAt: lastAt, defects: named };
};

/** `handFixes` with each unlanded batch's `size`, how many fixes it holds: `per` (the config's cap), or fewer where fewer
 *  blocking defects are in play, those the fix queue's `rows` still list as blocking and those the batch has fixed. A
 *  landed batch holds what it fixed. Null `per` leaves a live batch's size null. */
export const withBatchSizes = (handFixes, rows) => handFixes && {
  ...handFixes,
  batches: handFixes.batches.map((b) => {
    if (b.phase === 'landed') return b;
    const keys = new Set([...rows.flatMap((r) => (r.blocking ?? []).map((id) => `${r.area} ${id}`)), ...(b.defects ?? []).map((d) => `${d.area} ${d.id}`)]);
    return { ...b, size: handFixes.per === null ? null : Math.min(handFixes.per, Math.max(keys.size, b.fixed)) };
  }),
};
