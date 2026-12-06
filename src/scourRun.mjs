/**
 * `skulkr scour run`: delves over several areas, each pass sent where a strategy says, within a budget. README "Scour",
 * "Choosing the next pass".
 */
import { ledgerOf } from './ledger.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { saturateArea } from './saturate.mjs';
import { pricingOf, scourRuleOf } from './scourPrice.mjs';
import { priceUnitFor } from './saturation.mjs';
import { bump, bumpsOf, withBumpsFirst } from './scourBumps.mjs';
import { candidatePricesOf, scourQueueOf } from './scourQueue.mjs';
import { dropPlan, writePlan } from './scourPlans.mjs';
import { LOW, allNormal, tierFor } from './tiers.mjs';

export const STRATEGIES = ['finish', 'cheapest', 'spread'];
const SPREAD_PASSES = 10;

const spentOn = (ledger) => (ledger?.occasions ?? []).reduce((sum, o) => sum + (o.costUsd ?? 0), 0);

/** `skulkr scour run [areas…] --by finish|cheapest|spread [--usd N] [--passes N] [--price-by defect|kloc]`, each line to
 *  `say`. A run over named areas keeps the ones it has still to delve as its plan (`scourPlans.mjs`) while it runs. */
export const scourRun = async (cfg, runner, root, args, say) => {
  if (args.words.length === 0) return runAreas(cfg, runner, root, args, say, () => {});
  const at = new Date().toISOString();
  try {
    return await runAreas(cfg, runner, root, args, say, (areas) => writePlan(cfg, areas, at));
  } finally {
    dropPlan(cfg);
  }
};

/** `scourRun`'s work, telling `plan` the areas left before each delve. */
const runAreas = async (cfg, runner, root, args, say, plan) => {
  const by = args.by ?? 'finish';
  if (!STRATEGIES.includes(by)) throw new Error(`--by wants one of ${STRATEGIES.join(', ')}, not ${by}`);
  if (args.words.length === 0 && args.usd === undefined) throw new Error('scour run over every area wants --usd <budget>');
  const known = scourAreasAt(cfg, root, cfg.git.main).map((a) => a.id);
  const unknown = args.words.filter((w) => !known.includes(w));
  if (unknown.length) throw new Error(`scour run: no area ${unknown.map((w) => JSON.stringify(w)).join(', ')} at ${cfg.git.main}`);
  const ids = args.words.length ? args.words : known;
  // Areas named on the command line are delved as named, whatever their tier.
  const tier = args.words.length ? allNormal : tierFor(cfg);
  const maxFor = (id) => (tier(id) === LOW ? Math.min(args.max, cfg.saturate.minPasses) : args.max);
  const budget = args.usd ?? Infinity;
  const unit = priceUnitFor(args.priceBy ?? cfg.saturate.priceBy);
  let spent = 0;
  const left = () => budget - spent;
  // An area whose delve was canceled is out of this run, though its stop rule does not hold yet.
  const canceled = new Set();
  const delve = async (id, passes) => {
    const before = spentOn(ledgerOf(cfg, id));
    if (bumpsOf(cfg).delve.includes(id)) bump(cfg, 'delve', [id], true);
    try {
      await saturateArea(cfg, runner, root, id, { ...args, passes, max: maxFor(id), usd: Number.isFinite(left()) ? left() : undefined, onHalt: () => canceled.add(id) }, say);
    } catch (error) {
      // Another run (a second lane, a session) holding an area is no reason to drop the rest of this run's areas.
      if (!/another skulkr scour is working on/.test(error.message)) throw error;
      say(`scour run: ${id} skipped, ${error.message}`);
    }
    spent += spentOn(ledgerOf(cfg, id)) - before;
  };
  const byPrice = () => {
    const rule = scourRuleOf(cfg, root, args);
    return withBumpsFirst(scourQueueOf(candidatePricesOf(cfg, root, ids, rule, pricingOf(cfg, undefined, rule.priceBy), tier)).filter((c) => !canceled.has(c.id)), bumpsOf(cfg).delve, (c) => c.id);
  };
  say(`scour run by ${by}: ${ids.length} ${ids.length === 1 ? 'area' : 'areas'}, ${Number.isFinite(budget) ? `$${budget.toFixed(2)} to spend` : 'no budget'}`);
  if (by === 'cheapest') {
    for (;;) {
      if (left() <= 0) break;
      const ranked = byPrice();
      const [best] = ranked;
      if (!best) {
        say('scour run: every area has stopped');
        break;
      }
      say(`scour run: ${best.id} next, its next defect ≈ ${best.usd === undefined ? 'unpriced, lines unknown' : `$${best.usd.toFixed(2)}${unit}`}`);
      plan(ranked.slice(1).map((c) => c.id));
      const before = spent;
      await delve(best.id, 1);
      if (spent === before) break;
    }
  } else {
    const order = args.words.length ? ids : byPrice().map((c) => c.id);
    for (const [i, id] of order.entries()) {
      if (left() <= 0) break;
      plan(order.slice(i + 1));
      const passes = by === 'spread' ? (args.passes ?? SPREAD_PASSES) - (ledgerOf(cfg, id)?.occasions.length ?? 0) : undefined;
      if (passes !== undefined && passes <= 0) continue;
      await delve(id, passes);
    }
  }
  say(`scour run: spent $${spent.toFixed(2)}${Number.isFinite(budget) ? ` of $${budget.toFixed(2)}` : ''}`);
  return { spent };
};
