#!/usr/bin/env node
/**
 * What `saturate.minPasses` costs and buys on recent delves: each delve since `--since` (a run of review passes with
 * no gap over an hour) is replayed pass by pass against today's stop rule, priced by the delve's own sources, and the
 * pass at which the gates alone would have stopped it is set against what the passes after it found and how those
 * defects were ruled. One JSON record per delve pass goes to `--out`; the digest prints from them.
 * Usage: node scripts/minPassesProbe.mjs [--root <repo>] [--config <file>] [--since <ISO>] [--source codex] [--out <file.jsonl>]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { scourRuleOf, nextPriceOf, calibrationOf, stateLedgersOf } from '../src/scourPrice.mjs';
import { estimateOf, trippedGatesOf } from '../src/saturation.mjs';

const args = process.argv.slice(2);
const usage = 'usage: node scripts/minPassesProbe.mjs [--root <repo>] [--config <file>] [--since <ISO>] [--source codex] [--out <file.jsonl>]';
if (args.includes('--help') || args.includes('-h')) {
  console.log(usage);
  process.exit(0);
}
for (const a of args) if (a.startsWith('--') && !['--root', '--config', '--since', '--source', '--out'].includes(a)) throw new Error(`unknown flag ${a}\n${usage}`);
const flag = (name, otherwise) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : otherwise;
};
const root = flag('--root', join(process.env.HOME, 'src/weasel'));
const since = flag('--since', new Date(Date.now() - 48 * 3600e3).toISOString());
const source = flag('--source', 'codex');
const out = flag('--out', null);

const cfg = await loadConfig({ root, config: flag('--config', join(import.meta.dirname, '../examples/weasel.config.mjs')) });
const dir = join(process.env.HOME, `.local/state/${cfg.name}-skulkr/scour`);
const ledgers = stateLedgersOf(cfg);
const factor = calibrationOf(ledgers).factor;
const rule = scourRuleOf(cfg, root, { sources: [source] }, ledgers);
const min = cfg.saturate.minPasses;

const rulingsPath = join(root, '.skulkr/scour/rulings.jsonl');
const rulings = new Map();
if (existsSync(rulingsPath)) {
  for (const line of readFileSync(rulingsPath, 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(line);
    for (const id of r.ids ?? [r.id]) rulings.set(`${r.area}/${id}`, r.ruling ?? r.verdict);
  }
}

/** `ledger` as it stood after pass `n`: later passes dropped, and sightings on them with them. */
const cutAt = (ledger, n) => ({
  ...ledger,
  occasions: ledger.occasions.filter((o) => o.n <= n),
  spotFixes: (ledger.spotFixes ?? []).filter((f) => f.after < n),
  defects: ledger.defects.filter((d) => d.firstOccasion <= n).map((d) => ({ ...d, sightings: d.sightings.filter((s) => s <= n) })),
});

/** The ledger's delves since `since`: runs of review passes, split where an hour passes between two. */
const delvesOf = (ledger) => {
  const runs = [];
  let run = [];
  for (const o of ledger.occasions.filter((o) => o.kind === 'review' && o.at >= since)) {
    if (run.length && Date.parse(o.at) - Date.parse(run.at(-1).at) > 3600e3) runs.push(run), (run = []);
    run.push(o);
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.some((o) => o.source === source));
};

const records = [];
for (const id of readdirSync(dir).filter((id) => existsSync(join(dir, id, 'ledger.json')))) {
  const ledger = JSON.parse(readFileSync(join(dir, id, 'ledger.json'), 'utf8'));
  for (const delve of delvesOf(ledger)) {
    delve.forEach((o, i) => {
      const cut = cutAt(ledger, o.n);
      const stats = estimateOf(cut);
      const price = nextPriceOf(cut, factor, rule.priceBy, [source]);
      const tripped = trippedGatesOf(stats, rule, { price, lines: ledger.lines });
      const fresh = ledger.defects.filter((d) => d.firstOccasion === o.n);
      records.push({
        area: id, start: delve[0].n, pass: i + 1, n: o.n, own: stats.own, source: o.source, at: o.at, costUsd: o.costUsd ?? null,
        findings: o.findings ?? null, newIds: fresh.map((d) => d.id), newSizes: fresh.map((d) => d.size ?? null),
        newRulings: fresh.map((d) => rulings.get(`${id}/${d.id}`) ?? null),
        f0: stats.f0 ?? null, nextNew: stats.nextNew ?? null, priceUsd: Number.isFinite(price.usd) ? price.usd : null,
        lines: ledger.lines ?? null, tripped, gatesStop: tripped.length >= Math.max(1, rule.stopGates),
      });
    });
  }
}
if (out) writeFileSync(out, records.map((r) => JSON.stringify(r)).join('\n') + '\n');

// Digest: per delve, the pass the gates alone would have stopped at while the floor held it, and what came after.
const byDelve = Map.groupBy(records, (r) => `${r.area}@${r.start}`);
const rows = [];
let i = 0;
for (const [key, passes] of byDelve) {
  i++;
  const early = passes.find((p) => p.gatesStop && p.own < min);
  const held = early ? passes.filter((p) => p.n > early.n && p.own <= min) : [];
  const after = held.flatMap((p) => p.newIds.map((id, k) => ({ id, size: p.newSizes[k], ruling: p.newRulings[k] })));
  const row = {
    key, passes: passes.length, ownAtStart: passes[0].own - 1, earlyAt: early?.pass ?? null, heldPasses: held.length,
    heldUsd: held.reduce((s, p) => s + (p.costUsd ?? 0), 0), heldNew: after.length,
    heldDismissed: after.filter((d) => d.ruling === 'dismiss').length, heldFixRuled: after.filter((d) => d.ruling === 'fix').length,
    totalNew: passes.reduce((s, p) => s + p.newIds.length, 0),
  };
  rows.push(row);
  console.log(`${String(i).padStart(3)}/${byDelve.size} ${key.padEnd(48)} passes ${String(row.passes).padStart(2)}  own before ${String(row.ownAtStart).padStart(2)}  gates stop at ${String(row.earlyAt ?? '-').padStart(2)}  held ${row.heldPasses} passes $${row.heldUsd.toFixed(2).padStart(5)} → ${String(row.heldNew).padStart(2)} new (${row.heldDismissed} dismissed)  delve new ${String(row.totalNew).padStart(3)}`);
}
const bound = rows.filter((r) => r.earlyAt !== null);
const sum = (k) => bound.reduce((s, r) => s + r[k], 0);
console.log(`\n${rows.length} ${source} delves since ${since}; the floor held ${bound.length} past a gate stop: ${sum('heldPasses')} passes, $${sum('heldUsd').toFixed(2)}, ${sum('heldNew')} new defects (${sum('heldDismissed')} dismissed), of ${rows.reduce((s, r) => s + r.totalNew, 0)} new in all.`);
const gateOf = (t) => (t.startsWith('fewer') ? 'unseen' : t.startsWith('the next occasion') ? 'nextNew' : 'price');
const firstStops = bound.map((r) => byDelve.get(r.key).find((p) => p.pass === r.earlyAt));
console.log(`gates at the early stop: ${Object.entries(Object.groupBy(firstStops.flatMap((p) => p.tripped.map(gateOf)), (g) => g)).map(([g, l]) => `${g} ${l.length}`).join(', ')}`);
const past = records.filter((p) => p.own > min);
console.log(`passes past the floor: ${past.length}, finding ${past.reduce((s, p) => s + p.newIds.length, 0)} new for $${past.reduce((s, p) => s + (p.costUsd ?? 0), 0).toFixed(2)}`);
console.log(`rule: stopGates ${rule.stopGates}, nextNew < ${rule.stopNextNew}, unseen/kloc < ${rule.stopUnseenPerKloc}, per-defect limit $${rule.stopUsdPerDefect.toFixed(2)}`);
