/**
 * Why a split or a carry moved what it moved (docs/scour.md "Subareas", "Carry"), as its History line records it: the
 * commit the areas were cut at, the rule that cut them, the commits that changed their files since the donor's ledger,
 * and the areas holding those files before and after, so the dashboard can say which change regrouped them.
 */
import { execFileSync } from 'node:child_process';
import { scourAreasAt } from './scourAreas.mjs';
import { linesByFileAt } from './scourLines.mjs';

/** The most commits a line lists; `commits` counts them all. */
const LISTED = 8;
/** The most rounds of widening to every area that traded files with the donor's. */
const ROUNDS = 4;

/** Each moved file's lines at `commit`, as a move records them (`fileLines`). */
export const fileLinesFor = (root, commit, files) => Object.fromEntries(linesByFileAt(root, commit, files));

/** `{ id, files, lines }` for each of `areas`, its lines summed from `lines`. */
const sizedOf = (areas, lines) => areas.map((a) => ({ id: a.id, files: a.files.length, lines: a.files.reduce((n, f) => n + (lines.get(f) ?? 0), 0) }));

/** The rule that cut `donor`'s files at the cut: a rename, its parent's subarea target, or the partition's caps. */
const ruleFor = (cfg, donor, after) => {
  if (after.some((a) => a.slot === donor)) return { by: 'rename' };
  const part = after.find((a) => a.parent && (a.parent === donor || donor.startsWith(`${a.parent}.`)));
  if (part) return { by: 'subareas', parent: part.parent, target: part.target ?? null, tolerance: cfg.saturate?.subareas?.tolerance ?? 1 };
  const p = cfg.partition;
  return { by: p.chunkBy === 'imports' ? 'imports' : 'size', maxFiles: p.maxFiles, ...(p.maxLines ? { maxLines: p.maxLines } : {}), tolerance: p.tolerance ?? 1 };
};

/**
 * Why `donor`'s ledger at `before` gave `moved` files away when areas were cut at `after`: `{ at, rule, commits,
 * listed, before, after, added, removed }`. `before` and `after` are the areas that traded files with the donor's at
 * each commit (`{ id, files, lines }`); `commits` counts the commits between that changed their files, `listed` the
 * newest of them; `added` and `removed` are those areas' files that exist at only one of the two commits.
 */
export const moveWhyOf = (cfg, root, donor, before, after, moved) => {
  const was = scourAreasAt(cfg, root, before);
  const now = scourAreasAt(cfg, root, after);
  // Every area that traded files with the donor's, at either commit: closed over both cuts, a few rounds at most.
  let files = new Set([...(was.find((a) => a.id === donor)?.files ?? []), ...moved]);
  let wasAreas = [];
  let nowAreas = [];
  for (let round = 0; round < ROUNDS; round++) {
    wasAreas = was.filter((a) => a.id === donor || a.files.some((f) => files.has(f)));
    nowAreas = now.filter((a) => a.files.some((f) => files.has(f)));
    const grown = new Set([...wasAreas, ...nowAreas].flatMap((a) => a.files));
    if (grown.size === files.size) break;
    files = grown;
  }
  const wasFiles = new Set(wasAreas.flatMap((a) => a.files));
  const nowFiles = new Set(nowAreas.flatMap((a) => a.files));
  const all = [...new Set([...wasFiles, ...nowFiles])].sort();
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
  const linesBefore = linesByFileAt(root, before, all);
  const linesAfter = linesByFileAt(root, after, all);
  const log = before === after ? [] : git(['log', '--no-merges', '--format=%H%x09%s', `${before}..${after}`, '--', ...all]).split('\n').filter(Boolean);
  return {
    at: after,
    rule: ruleFor(cfg, donor, now),
    commits: log.length,
    listed: log.slice(0, LISTED).map((l) => ({ sha: l.slice(0, 40), subject: l.slice(41) })),
    before: sizedOf(wasAreas, linesBefore),
    after: sizedOf(nowAreas, linesAfter),
    added: all.filter((f) => !linesBefore.has(f)),
    removed: all.filter((f) => !linesAfter.has(f)),
  };
};

/**
 * `skulkr scour why <area> <commit> <when> [files…] [--at <ref>]`: `moveWhyOf` as JSON, for a split's or carry's History
 * line recorded without its why (the dashboard asks when one is picked). `commit` is the donor's ledger's; the cut is at
 * `--at`, else at `main`'s tip as it stood at `when`, which the line's time gives.
 */
export const scourWhyCommand = (cfg, root, words, at, say) => {
  const [donor, commit, when, ...files] = words;
  if (!donor || !commit || !when) throw new Error('usage: skulkr scour why <area> <commit> <when> [files…] [--at <ref>]');
  if (Number.isNaN(Date.parse(when))) throw new Error(`scour why: ${when} is no time`);
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const cut = at ? git(['rev-parse', '--verify', `${at}^{commit}`]) : git(['rev-list', '-1', `--before=${when}`, cfg.git.main]);
  if (!cut) throw new Error(`scour why: ${cfg.git.main} has no commit before ${when}`);
  const why = moveWhyOf(cfg, root, donor, git(['rev-parse', '--verify', `${commit}^{commit}`]), cut, files);
  say(JSON.stringify({ ...why, derived: true }));
  return why;
};
