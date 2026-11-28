#!/usr/bin/env node
/**
 * The batch-size split's arms side by side (docs/scour.md "Whether batching saves"): each fix run's batches summed,
 * with cost and minutes per defect and per fix. Usage: node scripts/fixSplitArms.mjs [<run>…] [--state <state>/scour]
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('usage: node scripts/fixSplitArms.mjs [<run>…] [--state <state>/scour]  (default runs: 26 29 30 27 28 31)');
  process.exit(0);
}
const at = args.indexOf('--state');
const dir = at >= 0 ? args[at + 1] : join(process.env.HOME, '.local/state/weasel-skulkr/scour');
const runs = args.filter((a, i) => i !== at && i !== at + 1);
const bad = runs.find((a) => !/^\d+$/.test(a));
if (bad) { console.error(`fixSplitArms: unknown argument ${bad}`); process.exit(2); }

const pad = (v, w, d = 2) => (typeof v === 'number' ? v.toFixed(d) : String(v)).padStart(w);
console.log(['area'.padEnd(18), 'run', 'cap', 'batches', 'defects', 'fixed', '  $', ' $/defect', '  $/fix', '   min', 'min/defect', 'repairs'].join(' '));
for (const n of runs.length ? runs : ['26', '29', '30', '27', '28', '31']) {
  const f = join(dir, `fix-${n}`, 'record.json');
  if (!existsSync(f)) { console.log(`fix ${n}: no record`); continue; }
  const r = JSON.parse(readFileSync(f, 'utf8'));
  const bs = (r.batches ?? []).filter((b) => b.costUsd != null && b.defects?.length);
  const defects = bs.reduce((s, b) => s + b.defects.length, 0);
  const fixed = bs.reduce((s, b) => s + (b.verdicts ?? []).filter((v) => v.verdict === 'fixed').length, 0);
  const usd = bs.reduce((s, b) => s + b.costUsd, 0), min = bs.reduce((s, b) => s + (b.minutes ?? 0), 0);
  const cap = Math.max(...bs.map((b) => b.defects.length));
  const repairs = bs.reduce((s, b) => s + (b.repairs ?? 0), 0);
  console.log([r.area.padEnd(18), pad(r.run, 3, 0), pad(cap, 3, 0), pad(bs.length, 7, 0), pad(defects, 7, 0), pad(fixed, 5, 0), pad(usd, 6),
    pad(usd / defects, 9), pad(fixed ? usd / fixed : NaN, 7), pad(min, 6, 1), pad(min / defects, 10, 1), pad(repairs, 7, 0)].join(' '));
}
