/**
 * A guided fix run's job log (docs/scour.md "Guided fix runs"). Its fixer is a Claude Code session, not a job, so no
 * one writes `skulkr: commit` lines as it commits: they are read from the run's branch instead, each commit's
 * `Defect:` trailer naming what it fixed, and set after the session's own `says:` lines in its `fix.log`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './json.mjs';
import { trailerDefectsOf } from './progress.mjs';

/** The file in a guided batch's job directory naming its branch, base, worktree, area and defects. */
export const GUIDED = 'guided.json';

/** The other ids a trailer may name `guide`'s area by (`GUIDED`'s record): those it had before a rename, and the name
 *  a record from before names were ids kept. */
export const aliasesOf = (guide) => [...(guide.aliases ?? []), ...(guide.name ? [guide.name] : [])];

/** The defects a commit `message` names that are among `ids`: `Defect: D3, D7` as a fixer writes it, or one
 *  `Defect: <area> D3` line per defect as a hand fix does, for `area` only, named by its id or one of its `aliases`.
 *  `qualified`, for a guided group's member, counts only the second form: ids repeat across a group's areas. */
export const guidedDefectsOf = (message, area, ids, aliases = [], qualified = false) => {
  const own = [...String(message).matchAll(/^Defect: (\S+) (D\d+)\s*$/gm)].filter(([, a]) => a === area || aliases.includes(a)).map(([, , id]) => id);
  return [...new Set([...(qualified ? [] : trailerDefectsOf(message)), ...own])].filter((id) => ids.includes(id));
};

/** The defects commit `message` names among guided batch `guide`'s (`GUIDED`'s record), by `guidedDefectsOf`. */
export const guideDefectsOf = (message, guide) => guidedDefectsOf(message, guide.area, guide.ids, aliasesOf(guide), Boolean(guide.group));

/** The `skulkr: commit N/M for …` lines a fixer's log would hold for `messages` (oldest first): N counts the defects
 *  committed so far of the `ids` handed, M. A commit naming none of them adds no line. */
export const commitLinesOf = (messages, area, ids, aliases = [], qualified = false) => {
  const done = new Set();
  return messages.flatMap((m) => {
    const of = guidedDefectsOf(m, area, ids, aliases, qualified);
    if (!of.length) return [];
    for (const id of of) done.add(id);
    return [`skulkr: commit ${done.size}/${ids.length} for ${of.join(' ')}`];
  });
};

/** The commits `guide` (`GUIDED`'s record) has on its branch past its base, oldest first, each `{ sha, message }`
 *  (the sha cut to 10); none where git cannot say. */
export const guidedCommitsOf = (guide) => {
  try {
    const out = execFileSync('git', ['-C', guide.root, 'log', '--reverse', '--format=%H%x1f%B%x1e', `${guide.base}..refs/heads/${guide.branch}`], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\x1e').map((c) => c.trim()).filter(Boolean).map((c) => {
      const [sha, message = ''] = c.split('\x1f');
      return { sha: sha.slice(0, 10), message: message.trim() };
    });
  } catch {
    return [];
  }
};

/** When job directory `dir`'s guided run last committed on its branch past its base, in ms; null for a job not guided,
 *  one with no commits yet, or where git cannot say. Its session commits without writing to `fix.log`. */
export const guidedCommittedAtIn = (dir) => {
  const guide = readJson(join(dir, GUIDED));
  if (!guide) return null;
  try {
    const out = execFileSync('git', ['-C', guide.root, 'log', '-1', '--format=%ct', `${guide.base}..refs/heads/${guide.branch}`], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return out ? Number(out) * 1000 : null;
  } catch {
    return null;
  }
};

/** Job directory `dir`'s `fix.log` as a fixer's would read: with a guided run's commit lines after its own, read from
 *  its branch. Null with no log. */
export const fixLogTextIn = (dir) => {
  const path = join(dir, 'fix.log');
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  const guide = readJson(join(dir, GUIDED));
  if (!guide) return text;
  const lines = commitLinesOf(guidedCommitsOf(guide).map((c) => c.message), guide.area, guide.ids, aliasesOf(guide), Boolean(guide.group));
  return lines.length ? `${text.replace(/\n?$/, '\n')}${lines.join('\n')}\n` : text;
};

/** Whether job directory `dir` is a guided run's. */
export const isGuidedIn = (dir) => existsSync(join(dir, GUIDED));

/** An open guided run's progress, read from its jobs' `GUIDED` records under run directory `dir` (`jobs` its job
 *  directory names) and their branches: the defects handed, and how many a commit names so far. Null for a run with no
 *  guided job. */
export const guidedProgressIn = (dir, jobs) => {
  const guides = jobs.map((j) => readJson(join(dir, 'jobs', j, GUIDED))).filter(Boolean);
  if (!guides.length) return null;
  let defects = 0;
  let fixed = 0;
  for (const g of guides) {
    defects += g.ids.length;
    fixed += new Set(guidedCommitsOf(g).flatMap((c) => guideDefectsOf(c.message, g))).size;
  }
  return { batches: guides.length, defects, fixed };
};
