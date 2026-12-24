/**
 * What the next defect a scour finds should cost, from the ledgers in the state directory: README "Scour", "The price
 * of the next defect".
 */
import { existsSync, readdirSync } from 'node:fs';
import { ledgerOf } from './ledger.mjs';
import { medianOf } from './median.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { estimateOf, stopRuleOf, withInherited, withoutNoted, yieldRows } from './saturation.mjs';
import { ledgerLinesOf, perKloc } from './scourLines.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { delveSourceNamesOf } from './agentTable.mjs';

/** The passes a ledger's opening price is taken from. */
const WINDOW = 5;

const inOrder = (ledger) => [...ledger.occasions].sort((a, b) => a.n - b.n);
/** Defects pass `n` found: first sighted there and carried from no other area. */
const foundAt = (ledger, n) => ledger.defects.filter((d) => !d.carried && d.firstOccasion === n).length;
const costOf = (occasions) => occasions.reduce((sum, o) => sum + (o.costUsd ?? 0), 0);

/** Passes a ledger's next pass is forecast from: its last three, and the first three of every ledger for the prior. */
const RECENT = 3;
/** The prior's new defects a pass where no ledger has had `RECENT` passes. */
const PRIOR_FALLBACK = 0.5;

/**
 * The prior a ledger's forecast starts from, as one pass more: half the new defects a pass found over the first
 * `RECENT` passes of every ledger that has had them, pooled (by `sources`' own passes where any ledger has had that
 * many); `PRIOR_FALLBACK` with none. Half, since an area's first passes find the most (the replay of 2026-12-17).
 */
export const priorOf = (ledgers, sources = /** @type {string[] | undefined} */ (undefined)) => {
  const firstOf = (ledger) => (sources ? inOrder(ledger).filter((o) => sources.includes(o.source)) : inOrder(ledger)).slice(0, RECENT);
  const pick = sources && ledgers.some((l) => firstOf(l).length >= RECENT) ? firstOf : (ledger) => inOrder(ledger).slice(0, RECENT);
  let found = 0;
  let passes = 0;
  for (const ledger of ledgers.map(withoutNoted)) {
    const first = pick(ledger);
    if (first.length < RECENT) continue;
    found += first.reduce((sum, o) => sum + foundAt(ledger, o.n), 0);
    passes += first.length;
  }
  return passes ? found / passes / 2 : PRIOR_FALLBACK;
};

/** The units a price can be in: dollars per defect, or per defect per thousand lines (README "Pricing by density"). */
export const PRICE_BASES = ['defect', 'kloc'];

/** A price basis as the config or `--price-by` gives it, checked; throws on anything but `PRICE_BASES`. */
export const priceByOf = (given) => {
  if (!PRICE_BASES.includes(given)) throw new Error(`--price-by wants one of ${PRICE_BASES.join(', ')}, not ${given}`);
  return given;
};

/**
 * What a new defect cost over the first passes of every ledger that has had them, pooled; `fallback` with none. With
 * `sources`, over each ledger's first passes by them, where any ledger has had enough.
 * Under `kloc`, spend over defects per thousand lines, from ledgers whose `lines` are known; with none, `fallback`
 * scaled to the median known area, or as given where no ledger's lines are known.
 */
export const openingPriceOf = (ledgers, fallback, priceBy = 'defect', sources = /** @type {string[] | undefined} */ (undefined)) => {
  const kloc = priceBy === 'kloc';
  const firstOf = (ledger) => (sources ? inOrder(ledger).filter((o) => sources.includes(o.source)) : inOrder(ledger)).slice(0, WINDOW);
  const priced = sources && ledgers.some((l) => firstOf(l).length >= WINDOW) ? firstOf : (ledger) => inOrder(ledger).slice(0, WINDOW);
  let spent = 0;
  let found = 0;
  for (const ledger of ledgers.map(withoutNoted)) {
    const first = priced(ledger);
    if (first.length < WINDOW || (kloc && !ledger.lines)) continue;
    spent += costOf(first);
    const fresh = first.reduce((sum, o) => sum + foundAt(ledger, o.n), 0);
    found += kloc ? (fresh * 1000) / ledger.lines : fresh;
  }
  if (found > 0) return spent / found;
  const lines = ledgers.map((l) => l.lines).filter((n) => n > 0);
  return kloc && lines.length ? (fallback * medianOf(lines)) / 1000 : fallback;
};

/** The ledgers in `cfg`'s state directory, set-aside ones included, each with its `lines` where they are kept. */
export const stateLedgersOf = (cfg) => {
  const dir = scourStateDirOf(cfg);
  return existsSync(dir) ? readdirSync(dir).flatMap((id) => {
    const ledger = ledgerOf(cfg, id);
    return ledger ? [ledger.lines === undefined ? { ...ledger, lines: ledgerLinesOf(cfg, undefined, ledger, id) } : ledger] : [];
  }) : [];
};

/**
 * The pricing every price in a command goes by: the forecast's `prior` (`priorOf`), `priceBy`, the unit, `sources`, the reviewers
 * whose passes price a pass (`nextPriceOf`), and `openingUsd`, a fresh area's price in it.
 */
export const pricingOf = (cfg, ledgers = stateLedgersOf(cfg), priceBy = cfg.saturate.priceBy ?? 'defect', sources = delveSourceNamesOf(cfg)) => ({
  prior: priorOf(ledgers, sources),
  priceBy,
  sources,
  openingUsd: openingPriceOf(ledgers, cfg.saturate.openingUsdPerDefect, priceBy, sources),
});

/**
 * A per-defect limit as the config or `--per-defect` gives it: dollars (`2.5`, `'$2.5'`) as `{ usd }`, or a multiple
 * of the going rate (`{ times: 4 }`, `'4x'`) as `{ times }`. Throws on anything else.
 */
export const limitSpecOf = (given) => {
  const times = typeof given === 'object' && given !== null ? given.times : /^\s*(\d+(?:\.\d+)?)\s*[x×]\s*$/i.exec(String(given))?.[1];
  if (times !== undefined) {
    if (!(Number(times) > 0)) throw new Error(`a per-defect limit's multiple must be over 0, not ${times}`);
    return { times: Number(times) };
  }
  const usd = Number(String(given).replace(/^\s*\$/, ''));
  if (!(usd > 0)) throw new Error(`a per-defect limit is dollars (2.5) or a multiple of the going rate (4x), not ${given}`);
  return { usd };
};

/**
 * The going rate: the median next defect in the project, among its areas' own ledgers with `saturate.minPasses`
 * passes or more (a price from fewer is noise: ui.components.Timeline stopped rich on 2026-11-26 under a rate set by
 * another delve's second pass), and no more than the opening price while any area of the partition under `root` has
 * fewer (with no `root`, assumed so). The median, not the cheapest, so one area's run of cheap passes cannot set every
 * delve's limit (Mike, 2026-12-05: animator.engine_5's Codex passes took it from about $0.55 to $0.19); only ledgers
 * with a pass by one of `sources`, each priced by those passes.
 * @param {any} cfg
 * @param {string | undefined} root
 * @param {{ prior: number, openingUsd: number, priceBy?: string, sources?: string[] }} opts
 */
export const goingRateOf = (cfg, root, { prior, openingUsd, priceBy = 'defect', sources }) => {
  const dir = scourStateDirOf(cfg);
  const deep = (existsSync(dir) ? readdirSync(dir) : []).flatMap((id) => {
    const ledger = ledgerOf(cfg, id);
    if (!(ledger && ledger.area === id && estimateOf(ledger).own >= Math.max(2, cfg.saturate.minPasses ?? 0))) return [];
    return [priceBy === 'kloc' && ledger.lines === undefined ? { ...ledger, lines: ledgerLinesOf(cfg, root, ledger, id) } : ledger];
  });
  let fresh = true;
  if (root) {
    try {
      const delved = new Set(deep.map((l) => l.area));
      fresh = scourAreasAt(cfg, root, cfg.git.main).some((a) => !delved.has(a.id));
    } catch { /* no partition to read: assumed fresh */ }
  }
  // Priced by `sources`' own passes: a Codex pass cost a quarter of a Claude one on 2026-12-06 (README "Pricing by source").
  const theirs = sources ? deep.filter((l) => l.occasions.some((o) => sources.includes(o.source))) : deep;
  const ran = theirs.length ? theirs : deep;
  const prices = ran.map((l) => nextPriceOf(l, prior, priceBy, sources).usd).filter((p) => p !== undefined && Number.isFinite(p));
  return Math.min(medianOf(prices) ?? Infinity, fresh ? openingUsd : Infinity);
};

/**
 * The stop rule for a scour command's flags (`max`, `perDefect`, `usd`, `priceBy`, `sources`), priced by `cfg`'s ledgers
 * and the passes of `sources`, the reviewers the command runs; `root`
 * is the project, whose partition says whether fresh areas remain. Its `limit` says how the per-defect limit was set:
 * `{ usd }`, or `{ usd, times, goingUsd }` for a multiple of the going rate, each in the unit `priceBy` names; its
 * `openingUsd` is `pricingOf`'s, a fresh area's price in that unit.
 * @param {any} cfg @param {string | undefined} root
 * @param {{ max?: number, perDefect?: string | number | { times: number }, usd?: number, priceBy?: string, sources?: string[] }} [flags] @param {any[]} [ledgers]
 */
export const scourRuleOf = (cfg, root, { max = cfg.saturate.max, perDefect, usd, priceBy, sources = delveSourceNamesOf(cfg) } = {}, ledgers = undefined) => {
  const pricing = pricingOf(cfg, ledgers, priceByOf(priceBy ?? cfg.saturate.priceBy ?? 'defect'), sources);
  const spec = limitSpecOf(perDefect ?? cfg.saturate.stopUsdPerDefect);
  const limit = spec.times === undefined ? spec : (() => {
    const goingUsd = goingRateOf(cfg, root, pricing);
    return { usd: spec.times * goingUsd, times: spec.times, goingUsd };
  })();
  return { ...stopRuleOf(cfg, max, { perDefect: limit.usd, usd, prior: pricing.prior, priceBy: pricing.priceBy }), sources, limit, openingUsd: pricing.openingUsd };
};


/** A pass's cost grows with its area's lines as `lines^0.32` (docs/scour.md "Arms", first read). */
const COST_EXPONENT = 0.32;

/**
 * The passes `ledger`'s price reads: its own from its second on; under two, those it inherited from a split's parent or a
 * carry's main donor too (`withInherited`), each pass's cost scaled to its size by `COST_EXPONENT` where both sizes are
 * known, so a fresh part is priced as its parent was rather than not at all (Mike, 2026-12-11).
 */
const pricedOf = (ledger) => {
  if (ledger.occasions.length >= 2 || !ledger.carried?.occasions?.length) return ledger;
  const { lines } = ledger;
  const scale = lines && ledger.carried.lines ? (lines / ledger.carried.lines) ** COST_EXPONENT : 1;
  const all = withInherited(ledger);
  return { ...all, occasions: all.occasions.map((o) => (o.inherited && o.costUsd !== undefined ? { ...o, costUsd: o.costUsd * scale } : o)) };
};

/** The new defects pass `o` of `ledger` (`withInherited`'s, for an inherited pass) found: those first sighted on it,
 *  less one carried in from another area, which that area found; an inherited pass's, wherever they went since. */
const newOn = (ledger, o) => (o.inherited
  ? ledger.defects.filter((d) => d.sightings.length && Math.min(...d.sightings) === o.n).length
  : foundAt(ledger, o.n));

/**
 * The price of `ledger`'s next defect: `usd`, the average cost of its last three passes (by `sources`, where any are
 * given and it has some) over the new defects its next pass should find (`expectedNew`): what those passes found, with
 * `prior` (`priorOf`) as one pass more, so a run of empty passes prices high but never at Infinity; and `passUsd`, that
 * average. Replayed over every recorded pass (2026-12-17), this order found more for the money than Chao2's
 * expectation: weasel 443 new defects against 417, blits 877 against 826, windease 3,320 against 3,179 (README "The
 * price of the next defect"). `usd` is undefined under two passes, its inherited ones counted while it has fewer of its
 * own (`pricedOf`). Under `priceBy` `kloc` it is per defect per thousand lines, `usd × lines / 1000`, and undefined
 * where `ledger.lines` is not known.
 */
export const nextPriceOf = (ledger, prior = PRIOR_FALLBACK, priceBy = 'defect', sources = /** @type {string[] | undefined} */ (undefined)) => {
  const priced = pricedOf(withoutNoted(ledger));
  const occasions = inOrder(priced);
  const theirs = sources ? occasions.filter((o) => sources.includes(o.source)) : [];
  const last = (theirs.length ? theirs : occasions).slice(-RECENT);
  const passUsd = last.length ? costOf(last) / last.length : undefined;
  if (occasions.length < 2 || passUsd === undefined) return { usd: undefined, expectedNew: undefined, passUsd };
  const expectedNew = (last.reduce((sum, o) => sum + newOn(priced, o), 0) + prior) / (last.length + 1);
  const usd = expectedNew > 0 ? passUsd / expectedNew : Infinity;
  if (priceBy !== 'kloc') return { usd, expectedNew, passUsd };
  return { usd: ledger.lines ? (usd * ledger.lines) / 1000 : undefined, expectedNew, passUsd };
};

const orNull = (n) => (n === undefined || !Number.isFinite(n) ? null : n);

/**
 * The ledger's yield by pass, for the dashboard: each pass's findings, new defects and cost, and the estimates, spend,
 * next pass's expected new defects (`nextYield`), next defect's price and per-kloc figures (from `ledger.lines`) as they stood after it; null where one has no value.
 */
export const passRowsOf = (ledger, prior = PRIOR_FALLBACK) => yieldRows(ledger).map((r) => {
  const price = nextPriceOf({ ...ledger, occasions: ledger.occasions.filter((o) => o.n <= r.n) }, prior);
  return {
    n: r.n,
    source: r.source,
    ...(r.model ? { model: r.model } : {}),
    findings: r.findings,
    new: r.new,
    distinct: r.stats.S,
    unseen: orNull(r.stats.f0),
    nextNew: orNull(r.stats.nextNew),
    costUsd: r.costUsd ?? 0,
    spentUsd: r.spentUsd,
    usdPerDefect: orNull(r.usdPerDefect),
    nextYield: orNull(price.expectedNew),
    nextUsd: orNull(price.usd),
    defectsPerKloc: perKloc(r.stats.S, ledger.lines),
    unseenPerKloc: perKloc(r.stats.f0, ledger.lines),
    costPerKloc: perKloc(r.costUsd ?? 0, ledger.lines),
    at: r.at ?? null,
  };
});
