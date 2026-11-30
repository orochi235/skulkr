#!/usr/bin/env node
/**
 * How fast scour fixes get through the pipeline to `main`, spot fixes (`--spot`, one defect) beside whole-area fixes
 * started in the same window: runs started, landed, settled without landing, failed, still running; defects landed per
 * hour; start-to-`main` minutes; dollars per landed defect.
 *
 *   node scripts/spotFixRate.mjs --state <scour state dir> [--since <iso>] [--out <file.jsonl>]
 *
 * `--since` defaults to the first spot fix's start. `--out` gets one record per run, the rows the summary is made from.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const USAGE = 'usage: node scripts/spotFixRate.mjs --state <scour state dir> [--since <iso>] [--out <file.jsonl>]\n';
const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) { process.stdout.write(USAGE); process.exit(0); }
const opt = {};
for (let i = 0; i < args.length; i += 2) {
  const k = args[i];
  if (!['--state', '--since', '--out'].includes(k) || args[i + 1] === undefined) { process.stderr.write(`unknown or empty flag ${k}\n${USAGE}`); process.exit(2); }
  opt[k.slice(2)] = args[i + 1];
}
if (!opt.state) { process.stderr.write(USAGE); process.exit(2); }

/** Verdicts that settle a defect with nothing to land (scourSpot.mjs). */
const SETTLED = new Set(['not a defect', 'duplicate']);
const LANDED = /^(landed with \S+: )?main fast-forwarded/;

const runs = readdirSync(opt.state).filter((d) => /^fix-\d+$/.test(d)).flatMap((d) => {
  const file = join(opt.state, d, 'record.json');
  if (!existsSync(file)) return [];
  try { return [JSON.parse(readFileSync(file, 'utf8'))]; } catch { return []; }
}).filter((r) => r.started);

const rowOf = (r) => {
  const verdicts = (r.batches ?? []).flatMap((b) => b.verdicts ?? []);
  const fixed = verdicts.filter((v) => v.verdict === 'fixed').length;
  const landed = r.finished && LANDED.test(r.landing ?? '');
  const outcome = !r.finished ? 'running'
    : verdicts.length && verdicts.every((v) => SETTLED.has(v.verdict)) ? 'settled'
    : landed ? 'landed'
    : r.stopped ? 'stopped'
    : 'failed';
  return {
    run: r.run, area: r.area, kind: r.spot ? 'spot' : 'whole', started: r.started, finished: r.finished ?? null, outcome,
    defects: (r.batches ?? []).reduce((n, b) => n + (b.defects?.length ?? 0), 0), fixed, landedDefects: landed ? fixed : 0,
    minutes: r.finished ? (Date.parse(r.finished) - Date.parse(r.started)) / 60_000 : null,
    fixMinutes: (r.batches ?? []).reduce((n, b) => n + (b.minutes ?? 0), 0),
    usd: (r.batches ?? []).reduce((n, b) => n + (b.costUsd ?? 0), 0),
    why: outcome === 'failed' ? (r.landing ?? 'no landing recorded').replace(/;.*/, '') : null,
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
