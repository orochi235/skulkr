#!/usr/bin/env node
/**
 * How fast scour fixes get through the pipeline to `main`, spot fixes (`--spot`, one defect) beside whole-area fixes
 * started in the same window: runs started, landed, settled without landing, failed, still running; defects landed per
 * hour; start-to-`main` minutes; dollars per landed defect.
 *
 *   node scripts/spotFixRate.mjs --state <scour state dir> [--repo <project root>] [--since <iso>] [--out <file.jsonl>]
 *
 * With `--repo`, a run whose landing failed or that was stopped still counts as landed when every commit its fixer made
 * is on the project's `main`, matched by subject (a later landing took its branch).
 *
 * `--since` defaults to the first spot fix's start. `--out` gets one record per run, the rows the summary is made from.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { areaRecordsOf } from '../src/fixRun.mjs';
import { execFileSync } from 'node:child_process';

const USAGE = 'usage: node scripts/spotFixRate.mjs --state <scour state dir> [--repo <project root>] [--since <iso>] [--out <file.jsonl>]\n';
const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) { process.stdout.write(USAGE); process.exit(0); }
const opt = {};
for (let i = 0; i < args.length; i += 2) {
  const k = args[i];
  if (!['--state', '--repo', '--since', '--out'].includes(k) || args[i + 1] === undefined) { process.stderr.write(`unknown or empty flag ${k}\n${USAGE}`); process.exit(2); }
  opt[k.slice(2)] = args[i + 1];
}
if (!opt.state) { process.stderr.write(USAGE); process.exit(2); }

/** Verdicts that settle a defect with nothing to land (scourSpot.mjs). */
const SETTLED = new Set(['not a defect', 'duplicate']);
const LANDED = /^(landed with \S+: )?main fast-forwarded/;

const runs = readdirSync(opt.state).filter((d) => /^fix-\d+$/.test(d)).flatMap((d) => {
  const file = join(opt.state, d, 'record.json');
  if (!existsSync(file)) return [];
  try { return areaRecordsOf(JSON.parse(readFileSync(file, 'utf8'))); } catch { return []; }
}).filter((r) => r.started);

/** The subjects of the commits a run's fixers made, from each batch's `fix.mbox` (folded headers unfolded). */
const fixSubjectsOf = (run) => {
  const dir = join(opt.state, `fix-${run}`, 'batches');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((b) => {
    const mbox = join(dir, b, 'fix.mbox');
    if (!existsSync(mbox)) return [];
    return [...readFileSync(mbox, 'utf8').matchAll(/^Subject: (?:\[PATCH[^\]]*\] )?(.*(?:\n[ \t].*)*)/gm)].map((m) => m[1].replace(/\n[ \t]+/g, ' ').trim());
  });
};

/** Whether every commit run `r`'s fixers made is on `--repo`'s `main` since the run started, matched by subject: a
 *  landing rebases them, so their shas differ. False without `--repo` or commits. */
const reachedMain = (r) => {
  if (!opt.repo) return false;
  const subjects = fixSubjectsOf(r.run);
  if (!subjects.length) return false;
  const log = new Set(execFileSync('git', ['-C', opt.repo, 'log', 'main', `--since=${r.started}`, '--format=%s'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n'));
  return subjects.every((s) => log.has(s));
};

const rowOf = (r) => {
  const verdicts = (r.batches ?? []).flatMap((b) => b.verdicts ?? []);
  const fixed = verdicts.filter((v) => v.verdict === 'fixed').length;
  const landed = r.finished && (LANDED.test(r.landing ?? '') || (fixed > 0 && reachedMain(r)));
  const outcome = !r.finished ? 'running'
    : verdicts.length && verdicts.every((v) => SETTLED.has(v.verdict)) ? 'settled'
    : landed ? 'landed'
    : r.stopped ? 'stopped'
    : 'failed';
  return {
    run: r.run, area: r.area, kind: r.spot ? 'spot' : 'whole', started: r.started, finished: r.finished ?? null, outcome,
    defects: (r.batches ?? []).reduce((n, b) => n + (b.defects?.length ?? 0), 0), fixed, landedDefects: landed ? fixed : 0,
    // Start to main is unknown for a run whose fix reached main by a later landing.
    minutes: r.finished && LANDED.test(r.landing ?? '') ? (Date.parse(r.finished) - Date.parse(r.started)) / 60_000 : null,
    fixMinutes: (r.batches ?? []).reduce((n, b) => n + (b.minutes ?? 0), 0),
    usd: (r.batches ?? []).reduce((n, b) => n + (b.costUsd ?? 0), 0),
    why: outcome === 'failed' ? (r.landing ?? 'no landing recorded').replace(/;.*/, '')
      : outcome === 'landed' && !LANDED.test(r.landing ?? '') ? 'on main by a later landing' : null,
  };
};

const since = opt.since ?? runs.filter((r) => r.spot).map((r) => r.started).sort()[0];
if (!since) { process.stderr.write('no spot fix runs found\n'); process.exit(1); }
const rows = runs.filter((r) => r.started >= since).map(rowOf).sort((a, b) => a.run - b.run);
if (opt.out) writeFileSync(opt.out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

const now = Date.now();
const hours = (now - Date.parse(since)) / 3_600_000;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const num = (x, w, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-').padStart(w);

process.stdout.write(`window ${since} to ${new Date(now).toISOString()} (${hours.toFixed(1)} h)\n\n`);
for (const r of rows) {
  process.stdout.write(`${String(r.run).padStart(4)}  ${r.kind.padEnd(5)}  ${r.area.padEnd(28)}  ${r.outcome.padEnd(7)}  ${num(r.minutes, 6)} min  ${num(r.usd, 6, 2)} $  ${String(r.landedDefects).padStart(2)}/${String(r.defects).padEnd(2)}${r.why ? `  ${r.why}` : ''}\n`);
}
process.stdout.write(`\n${'kind'.padEnd(5)}  ${'runs'.padStart(4)}  ${'landed'.padStart(6)}  ${'settled'.padStart(7)}  ${'failed'.padStart(6)}  ${'stopped'.padStart(7)}  ${'running'.padStart(7)}  ${'land %'.padStart(6)}  ${'defects/h'.padStart(9)}  ${'med min'.padStart(7)}  ${'$/defect'.padStart(8)}\n`);
for (const kind of ['spot', 'whole']) {
  const k = rows.filter((r) => r.kind === kind);
  if (!k.length) continue;
  const count = (o) => k.filter((r) => r.outcome === o).length;
  const done = count('landed') + count('settled') + count('failed');
  const landedDefects = k.reduce((n, r) => n + r.landedDefects, 0);
  const usd = k.filter((r) => r.outcome !== 'running').reduce((n, r) => n + r.usd, 0);
  process.stdout.write(`${kind.padEnd(5)}  ${String(k.length).padStart(4)}  ${String(count('landed')).padStart(6)}  ${String(count('settled')).padStart(7)}  ${String(count('failed')).padStart(6)}  ${String(count('stopped')).padStart(7)}  ${String(count('running')).padStart(7)}  ${num(done ? (100 * count('landed')) / done : NaN, 6, 0)}  ${num(landedDefects / hours, 9, 2)}  ${num(median(k.filter((r) => r.outcome === 'landed').map((r) => r.minutes)), 7, 0)}  ${num(landedDefects ? usd / landedDefects : NaN, 8, 2)}\n`);
}
process.stdout.write('\nland % is landed over landed, settled and failed (stopped runs left out); defects/h counts fixed defects that reached main over the whole window; med min is start to main for landed runs; $/defect is model spend of finished runs over defects landed.\n');
