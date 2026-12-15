/**
 * Which area `skulkr scour run` delves next: each candidate's next-defect price, and the order those put them in.
 * README "Scour", "Choosing the next pass".
 */
import { ledgerOf } from './ledger.mjs';
import { estimateOf, passCountOf, stopReason } from './saturation.mjs';
import { ledgerLinesOf } from './scourLines.mjs';
import { nextPriceOf } from './scourPrice.mjs';
import { cycledIn } from './scourCycles.mjs';
import { fixRunsIn } from './scourFixStatus.mjs';
import { LOW, allNormal, byLevel } from './tiers.mjs';

/**
 * Each candidate's next defect, priced by `ruleFor(id)` (`scourRuleOf`'s): its ledger's price from two passes on, the
 * pooled opening price before, in the rule's unit; `stopped` where its own stop rule already holds; `known`, its defects found per thousand lines;
 * `begun`, whether its ledger holds a pass; `tier`, its level from `tier` (an area id's, `tiers.mjs`); `cycled`, whether
 * it is in `cycled` (`cycledIn`, a fix run has landed for it). An `off` area is stopped, and so is a `low` one whose ledger holds `saturate.minPasses` passes.
 */
export const candidatePricesOf = (cfg, root, ids, ruleFor, tier = allNormal, cycled = cycledIn(fixRunsIn(cfg))) => ids.map((id) => {
  const level = tier(id);
  if (level === 'off') return { id, usd: undefined, stopped: 'tier off', known: 0, begun: false, tier: level, cycled: cycled.has(id) };
  const ledger = ledgerOf(cfg, id);
  const own = ledger ? estimateOf(ledger).own : 0;
  const low = level === LOW && own >= (cfg.saturate.minPasses ?? 0) ? `priority 5: ${own} passes` : null;
  return { ...candidateOf(cfg, root, id, ledger, ruleFor(id)), tier: level, cycled: cycled.has(id), ...(low ? { stopped: low } : {}) };
});

/** `id`'s place on the delve queue; an area judged by passes it inherited is begun, and stopped where they settle it. */
export const candidateOf = (cfg, root, id, ledger, rule) => {
  if (!ledger) return { id, usd: rule.openingUsd, stopped: null, known: 0, begun: false };
  const passes = passCountOf(ledger);
  const begun = passes > 0;
  const lines = ledgerLinesOf(cfg, root, ledger, id);
  const known = lines ? ledger.defects.length / (lines / 1000) : 0;
  if (passes < 2) return { id, usd: rule.openingUsd, stopped: null, known, begun };
  const price = nextPriceOf({ ...ledger, lines }, rule.factor, rule.priceBy, rule.sources);
  return { id, usd: price.usd, stopped: stopReason(estimateOf(ledger), rule, { price, lines }), known, begun };
};

/**
 * The order `scour run` takes candidates in: by priority first (`tier`, 2026-11-28; five levels from 2026-12-06), then every `cycled`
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
    const tiers = byLevel(a.tier, b.tier);
    if (tiers !== 0) return tiers;
    if (Boolean(a.cycled) !== Boolean(b.cycled)) return a.cycled ? 1 : -1;
    if (Boolean(a.begun) !== Boolean(b.begun)) return a.begun ? -1 : 1;
    const [x, y] = [a.usd ?? Infinity, b.usd ?? Infinity];
    return x === y ? (b.known ?? 0) - (a.known ?? 0) : x - y;
  });
