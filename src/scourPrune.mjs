/**
 * Pruning landed fix runs' logs (docs/scour.md "Pruning"): a run `main` took `saturate.pruneDays` ago or more loses its
 * logs and patch files, which are nearly all of a run directory's size; its records, reports and markers (JSON and
 * Markdown, and the small files a job leaves) stay, so History, costs and verdicts read it as before. A run that ended
 * without landing keeps everything: its branch may still land, and its patches with it.
 */
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixRunsIn } from './scourFixStatus.mjs';

/** What pruning deletes: logs (and a log's `.own` copy), patch files, and captured output. */
export const BULKY = /\.(log|own|mbox|txt|err)$/;

/** The marker a pruned run directory holds, so a run is walked once. */
const PRUNED = 'pruned.json';

const DAY_MS = 864e5;

/** The `runs` (`fixRunsIn`'s) to prune at `now`: landed `days` or more ago, and not pruned yet. */
export const prunableRunsOf = (runs, now, days) => runs.filter((r) => {
  const at = Date.parse(r.landedAt ?? r.finished ?? '');
  return r.stage === 'landed' && at && now - at >= days * DAY_MS && !existsSync(join(r.dir, PRUNED));
});

/** The bulky files under `dir`, each `[path, bytes]`. */
export const bulkyFilesIn = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true })
  .filter((e) => e.isFile() && BULKY.test(e.name))
  .map((e) => {
    const path = join(e.parentPath, e.name);
    return [path, statSync(path).size];
  });

/**
 * Deletes the bulky files of every landed run due (`prunableRunsOf`), or with `dry` only counts them, and answers
 * `{ runs, files, bytes }`. `saturate.pruneDays` null keeps every run whole.
 * @param {{ now?: number, dry?: boolean, days?: number | null }} [opts]
 */
export const pruneFixRuns = (cfg, { now = Date.now(), dry = false, days = cfg.saturate.pruneDays } = {}) => {
  if (days == null) return { runs: 0, files: 0, bytes: 0 };
  const due = prunableRunsOf(fixRunsIn(cfg), now, days);
  let files = 0;
  let bytes = 0;
  for (const r of due) {
    const found = bulkyFilesIn(r.dir);
    files += found.length;
    bytes += found.reduce((n, [, b]) => n + b, 0);
    if (dry) continue;
    for (const [path] of found) rmSync(path, { force: true });
    writeFileSync(join(r.dir, PRUNED), `${JSON.stringify({ at: new Date(now).toISOString(), files: found.length, bytes: found.reduce((n, [, b]) => n + b, 0) })}\n`);
  }
  return { runs: due.length, files, bytes };
};

/** `pruneFixRuns`, never failing what called it: a landing does not fail on its cleanup. */
export const pruneFixRunsQuietly = (cfg, say = () => {}) => {
  try {
    const { runs, bytes } = pruneFixRuns(cfg);
    if (runs) say(`pruned ${runs} landed fix run${runs === 1 ? '' : 's'}' logs (${(bytes / 1e6).toFixed(0)} MB)`);
  } catch (e) {
    say(`pruning landed fix runs failed: ${e.message}`);
  }
};

/** `skulkr scour prune [--dry]`. */
export const scourPruneCommand = (cfg, { dry = false } = {}, say) => {
  const days = cfg.saturate.pruneDays;
  if (days == null) {
    say('saturate.pruneDays is null: landed fix runs are kept whole');
    return { runs: 0, files: 0, bytes: 0 };
  }
  const done = pruneFixRuns(cfg, { dry });
  say(`${dry ? 'would prune' : 'pruned'} ${done.runs} fix run${done.runs === 1 ? '' : 's'} landed ${days} day${days === 1 ? '' : 's'} ago or more: ${done.files} files, ${(done.bytes / 1e6).toFixed(0)} MB`);
  return done;
};
