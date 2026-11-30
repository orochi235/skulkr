#!/usr/bin/env node
/**
 * Backtests Chao2's unseen count, classic against bias-corrected, on held-out passes: each ledger's history is cut at
 * pass k, each form's unseen count drives the incidence extrapolation (Chao et al. 2014) of how many new defects the
 * passes after k should find, and that is set against how many they did. A ledger stays at its commit, so nothing is
 * removed between the cut and the passes after it. Ledgers carrying a parent's passes are left out.
 * Usage: node scripts/chao2Backtest.mjs [--state <state>/scour] [--cuts 5,10] [--out <file.jsonl>]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chao2 } from '../src/saturation.mjs';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('usage: node scripts/chao2Backtest.mjs [--state <state>/scour] [--cuts 5,10] [--out <file.jsonl>]');
  process.exit(0);
}
const flag = (name, otherwise) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : otherwise;
};
for (const a of args) if (a.startsWith('--') && !['--state', '--cuts', '--out'].includes(a)) throw new Error(`unknown flag ${a}`);
const dir = flag('--state', join(process.env.HOME, '.local/state/weasel-skulkr/scour'));
const cuts = flag('--cuts', '5,10').split(',').map(Number);
const out = flag('--out', null);

/** The two forms' unseen counts for Chao2's statistics `s`. */
const forms = (s) => ({
  classic: s.Q2 > 0 ? ((s.m - 1) / s.m) * s.Q1 * s.Q1 / (2 * s.Q2) : ((s.m - 1) / s.m) * s.Q1 * Math.max(0, s.Q1 - 1) / 2,
  corrected: ((s.m - 1) / s.m) * s.Q1 * Math.max(0, s.Q1 - 1) / (2 * (s.Q2 + 1)),
});

/** New defects expected over `t` more passes, from `T` passes with `Q1` singletons and `f0` unseen. */
const extrapolate = (T, Q1, f0, t) => (f0 <= 0 ? 0 : f0 * (1 - (1 - Q1 / (T * f0 + Q1)) ** t));

const ids = readdirSync(dir).filter((id) => existsSync(join(dir, id, 'ledger.json')));
const records = [];
ids.forEach((id, i) => {
  const ledger = JSON.parse(readFileSync(join(dir, id, 'ledger.json'), 'utf8'));
  if (ledger.carried?.occasions?.length) return;
  const passes = ledger.occasions.map((o) => o.n).sort((a, b) => a - b);
  for (const k of cuts) {
    if (passes.length < k + 2) continue;
    const before = passes.slice(0, k), after = passes.slice(k);
    const s = chao2(before, ledger.defects);
    const seen = new Set(before);
    const found = ledger.defects.filter((d) => d.sightings.length && !d.sightings.some((n) => seen.has(n)) && d.sightings.some((n) => after.includes(n))).length;
    const f = forms(s);
    const r = {
      id, k, t: after.length, S: s.S, Q1: s.Q1, Q2: s.Q2, found,
      classic: { f0: f.classic, predicted: extrapolate(k, s.Q1, f.classic, after.length) },
      corrected: { f0: f.corrected, predicted: extrapolate(k, s.Q1, f.corrected, after.length) },
    };
    records.push(r);
    console.log(`${i + 1}/${ids.length} ${id} k=${k} t=${r.t}: found ${found}, classic ${r.classic.predicted.toFixed(1)}, corrected ${r.corrected.predicted.toFixed(1)}`);
  }
});
if (out) writeFileSync(out, records.map((r) => JSON.stringify(r)).join('\n') + '\n');

const pad = (v, w, p = 1) => v.toFixed(p).padStart(w);
console.log(`\n  k  ledgers  found  ${'classic'.padStart(23)}  ${'corrected'.padStart(23)}`);
console.log(`${''.padStart(23)}predicted   bias    MAE  predicted   bias    MAE`);
for (const k of cuts) {
  const rs = records.filter((r) => r.k === k);
  if (!rs.length) continue;
  const found = rs.reduce((n, r) => n + r.found, 0);
  const cells = ['classic', 'corrected'].map((form) => {
    const predicted = rs.reduce((n, r) => n + r[form].predicted, 0);
    const bias = (predicted - found) / rs.length;
    const mae = rs.reduce((n, r) => n + Math.abs(r[form].predicted - r.found), 0) / rs.length;
    return `${pad(predicted, 9)} ${pad(bias, 6, 2)} ${pad(mae, 6, 2)}`;
  });
  console.log(`${String(k).padStart(3)}  ${String(rs.length).padStart(7)}  ${String(found).padStart(5)}  ${cells.join('  ')}`);
}
