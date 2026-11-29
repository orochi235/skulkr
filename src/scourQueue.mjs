/**
 * Which area `skulkr scour run` delves next: each candidate's next-defect price, and the order those put them in.
 * README "Scour", "Choosing the next pass".
 */
import { ledgerOf } from './ledger.mjs';
import { chao2, stopReason } from './saturation.mjs';
import { ledgerLinesOf } from './scourLines.mjs';
import { nextPriceOf } from './scourPrice.mjs';
import { cycledIn } from './scourCycles.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { TIER_ORDER, allNormal } from './tiers.mjs';

/**
 * Each candidate's next defect: its ledger's price from two passes on, the pooled opening price before, in
 * `pricing.priceBy`'s unit; `stopped` where its own stop rule already holds; `known`, its defects found per thousand lines;
 * `begun`, whether its ledger holds a pass; `tier`, its level from `tier` (an area id's, `tiers.mjs`); `cycled`, whether
 * it is in `cycled` (`cycledIn`, a fix run has landed for it). An `off` area is stopped, and so is a `low` one whose ledger holds `saturate.minPasses` passes.
 */
export const candidatePricesOf = (cfg, root, ids, rule, pricing, tier = allNormal, cycled = cycledIn(fixRunsIn(cfg))) => ids.map((id) => {
  const level = tier(id);
  if (level === 'off') return { id, usd: undefined, stopped: 'tier off', known: 0, begun: false, tier: level, cycled: cycled.has(id) };
  const ledger = ledgerOf(cfg, id);
  const low = level === 'low' && (ledger?.occasions.length ?? 0) >= (cfg.saturate.minPasses ?? 0) ? `tier low: ${ledger.occasions.length} passes` : null;
  return { ...candidateOf(cfg, root, id, ledger, rule, pricing), tier: level, cycled: cycled.has(id), ...(low ? { stopped: low } : {}) };
});

const candidateOf = (cfg, root, id, ledger, rule, pricing) => {
  if (!ledger) return { id, usd: pricing.openingUsd, stopped: null, known: 0, begun: false };
  const begun = ledger.occasions.length > 0;
  const lines = ledgerLinesOf(cfg, root, ledger, id);
  const known = lines ? ledger.defects.length / (lines / 1000) : 0;
  if (ledger.occasions.length < 2) return { id, usd: pricing.openingUsd, stopped: null, known, begun };
  const price = nextPriceOf({ ...ledger, lines }, pricing.factor, pricing.priceBy);
  return { id, usd: price.usd, stopped: stopReason(chao2(ledger.occasions, ledger.defects), rule, { price, lines }), known, begun };
};

/**
 * The order `scour run` takes candidates in: every `low` area after the rest (`tier`, 2026-11-28), then every `cycled`
 * one after those on their first cycle (2026-11-28), then incomplete delves (`begun` and not stopped) ahead of areas never delved
 * (2026-11-28), then within each, cheapest next defect first, ties by `known` defects per thousand lines,
 * densest first (most areas sit at the opening price after one pass), then in the order given; those whose stop rule
 * holds or that `held` names (a live process has them) left out, and one with no price (its lines unknown, under
 * `kloc`) last.
 * @template {{ id: string, usd: number | undefined, stopped: string | null, known?: number, begun?: boolean, tier?: string, cycled?: boolean }} C
 * @param {readonly C[]} candidates
 * @param {(id: string) => boolean} [held]
 * @returns {C[]}
 */
export const scourQueueOf = (candidates, held = () => false) =>
  candidates.filter((c) => !c.stopped && !held(c.id)).sort((a, b) => {
    const tiers = (TIER_ORDER[a.tier] ?? 1) - (TIER_ORDER[b.tier] ?? 1);
    if (tiers !== 0 && (a.tier === 'low' || b.tier === 'low')) return tiers;
    if (Boolean(a.cycled) !== Boolean(b.cycled)) return a.cycled ? 1 : -1;
    if (Boolean(a.begun) !== Boolean(b.begun)) return a.begun ? -1 : 1;
    const [x, y] = [a.usd ?? Infinity, b.usd ?? Infinity];
    return x === y ? (b.known ?? 0) - (a.known ?? 0) : x - y;
  });
