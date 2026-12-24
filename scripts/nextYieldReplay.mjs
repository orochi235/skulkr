/**
 * Replays every recorded scour pass under other forecasts of the next pass's new defects (README "The price of the next
 * defect"): how close each comes to what the next pass found, and what each finds for the money when it picks the next
 * area to delve. Reads state directories only; runs no model.
 *
 *   node scripts/nextYieldReplay.mjs <state dir>…
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { chao2, withoutNoted } from '../src/saturation.mjs';
import { priorOf } from '../src/scourPrice.mjs';

const START = 3;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mean = (xs) => (xs.length ? sum(xs) / xs.length : NaN);

/** Each forecast of the next pass's new defects, from the trailing average `avg`, the unseen estimate `f0`, and `prior`. */
const FORECASTS = {
  now: ({ avg }) => avg,
  capped: ({ avg, f0 }) => Math.min(avg, f0),
  // The unseen estimate runs low, so the cap leaves the prior's own share of the average above it.
  'capped+prior': ({ avg, f0, prior }) => Math.min(avg, f0 + prior / (START + 1)),
  halfway: ({ avg, f0 }) => (f0 < avg ? (avg + f0) / 2 : avg),
};

const ledgersIn = (state) => readdirSync(join(state, 'scour')).flatMap((id) => {
  const path = join(state, 'scour', id, 'ledger.json');
  try {
    return existsSync(path) ? [withoutNoted(JSON.parse(readFileSync(path, 'utf8')))] : [];
  } catch {
    return [];
  }
});

/** A ledger's steps: after each pass from the third that another followed, what was known then and what the next one did. */
const stepsOf = (ledger, prior) => {
  const passes = [...ledger.occasions].sort((a, b) => a.n - b.n);
  const found = passes.map((o) => ledger.defects.filter((d) => !d.carried && d.firstOccasion === o.n).length);
  const moves = new Set([...(ledger.drifts ?? []), ...(ledger.fixLandings ?? []), ...(ledger.spotFixes ?? [])].map((m) => m.after));
  return passes.slice(START).map((next, i) => {
    const k = i + START;
    return {
      avg: (sum(found.slice(k - START, k)) + prior) / (START + 1), f0: chao2(passes.slice(0, k), ledger.defects).f0, prior,
      passUsd: mean(passes.slice(k - START, k).map((o) => o.costUsd ?? 0)), actual: found[k], usd: next.costUsd ?? 0, moved: moves.has(passes[k - 1].n), k,
    };
  });
};

/** New defects found for `budget` dollars when each next pass goes to the area whose forecast prices a defect lowest. */
const foundFor = (areas, forecast, budget) => {
  const priced = (area, at) => ({ area, at, price: area[at].passUsd / Math.max(1e-9, forecast(area[at])) });
  const open = areas.map((a) => priced(a, 0));
  let spent = 0;
  let found = 0;
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].price < open[best].price) best = i;
    const { area, at } = open[best];
    if (spent + area[at].usd > budget) break;
    spent += area[at].usd;
    found += area[at].actual;
    if (at + 1 < area.length) open[best] = priced(area, at + 1);
    else open.splice(best, 1);
  }
  return found;
};

for (const state of process.argv.slice(2)) {
  const ledgers = ledgersIn(state);
  const prior = priorOf(ledgers);
  const areas = ledgers.map((l) => stepsOf(l, prior)).filter((s) => s.length);
  const steps = areas.flat();
  const total = sum(steps.map((s) => s.usd));
  console.log(`\n${basename(state)}: ${areas.length} areas, ${steps.length} passes past the third, $${total.toFixed(0)}, ${sum(steps.map((s) => s.actual))} new, prior ${prior.toFixed(2)}`);
  const over = steps.filter((s) => s.avg > s.f0);
  const line = (label, xs) => console.log(`  ${label}: ${xs.length} passes; found ${mean(xs.map((s) => s.actual)).toFixed(2)}, next yield ${mean(xs.map((s) => s.avg)).toFixed(2)}, left ${mean(xs.map((s) => s.f0)).toFixed(2)}`);
  line('next yield over left', over);
  line('  code unmoved', over.filter((s) => !s.moved));
  line('  code moved', over.filter((s) => s.moved));
  line('  left under 1', over.filter((s) => s.f0 < 1));
  line('  third pass', over.filter((s) => s.k === START));
  console.log(`  ${'forecast'.padEnd(13)} ${'mean'.padStart(6)} ${'abs err'.padStart(8)}   found for 10%, 25%, 50%, 75% of the money`);
  for (const [name, f] of Object.entries(FORECASTS)) {
    console.log(`  ${name.padEnd(13)} ${mean(steps.map(f)).toFixed(2).padStart(6)} ${mean(steps.map((s) => Math.abs(f(s) - s.actual))).toFixed(2).padStart(8)}   ${[0.1, 0.25, 0.5, 0.75].map((b) => String(foundFor(areas, f, total * b)).padStart(6)).join('')}`);
  }
}
