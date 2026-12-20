/**
 * Capture–recapture over a saturation ledger (`ledger.mjs`): each occasion is one sample, each defect's sightings its
 * incidence. README "Scour" says what each figure means and when to trust it.
 */
import { chapman } from './rounds.mjs';
import { COUNTED } from './stops.mjs';
import { carriedLinksOf } from './scourCarried.mjs';

/** Marks a defect dismissed and found again since, holding why (`withNoted`, `scourNoted.mjs`). A symbol, so a copy of
 *  the defect keeps it and JSON never stores it. */
export const NOTED = Symbol('noted');

/** `ledger` as its estimates read it, without its noted defects: they are none, and a reviewer told of one skips it, so
 *  counted they would read as recaptures of a real defect, or as a singleton for good. */
export const withoutNoted = (ledger) =>
  (ledger.defects.some((d) => d[NOTED]) ? { ...ledger, defects: ledger.defects.filter((d) => !d[NOTED]) } : ledger);

/** The occasion numbers of `occasions`, whether given as numbers or as the ledger's occasion records. */
const numbersOf = (occasions) => new Set(occasions.map((o) => (typeof o === 'number' ? o : o.n)));

/**
 * Chao2 over `occasions` (numbers or records) and `defects` (each with `sightings`, occasion numbers): `m` samples,
 * `S` defects seen, `Q1`/`Q2` those seen exactly once/twice, `U` all sightings, `f0` the unseen estimate (bias-corrected
 * when Q2 is 0 or 1), `total` S + f0, `coverage` the sample coverage, and `nextNew` the chance the next occasion's finding is
 * new. With fewer than two occasions, every estimate is undefined.
 */
export const chao2 = (occasions, defects) => {
  const at = numbersOf(occasions);
  const m = at.size;
  const counts = defects.map((d) => new Set(d.sightings.filter((n) => at.has(n))).size).filter((y) => y > 0);
  const S = counts.length;
  const Q1 = counts.filter((y) => y === 1).length;
  const Q2 = counts.filter((y) => y === 2).length;
  const U = counts.reduce((s, y) => s + y, 0);
  if (m < 2) return { m, S, Q1, Q2, U, f0: undefined, total: undefined, coverage: undefined, nextNew: undefined };
  const k = (m - 1) / m;
  // Bias-corrected while one defect or none is seen twice: scripts/chao2Backtest.mjs found classic over-predicts there
  // and corrected runs low from two up (2026-11-29).
  const f0 = Q2 > 1 ? k * Q1 * Q1 / (2 * Q2) : k * Q1 * Math.max(0, Q1 - 1) / (2 * (Q2 + 1));
  // With no doubletons, Chao and Jost's Q2 = 0 form (as iNEXT has it), so one singleton alone, like f0, says nothing unseen.
  const share = Q2 > 0 ? ((m - 1) * Q1) / ((m - 1) * Q1 + 2 * Q2) : ((m - 1) * (Q1 - 1)) / ((m - 1) * (Q1 - 1) + 2);
  const coverage = Q1 === 0 ? 1 : 1 - (Q1 / U) * share;
  return { m, S, Q1, Q2, U, f0, total: S + f0, coverage, nextNew: 1 - coverage };
};

/**
 * `ledger` as its estimates read it: a part split from a delved parent (`scourSplit.mjs`), or an area a carry gave a
 * ledger (`scourCarry.mjs`), holds its parent's or main donor's passes
 * first, numbered from `-k` to `-1` ahead of its own, each marked `inherited`, and each defect it carries sighted on
 * them where the parent saw it. Any other ledger as it is.
 */
/** The passes the stop rule judges `ledger` by: its own and those it inherited from a split's parent or a carry's donor. */
export const passCountOf = (ledger) => withInherited(ledger).occasions.length;

export const withInherited = (ledger) => {
  const passes = ledger.carried?.occasions ?? [];
  if (!passes.length) return ledger;
  const k = Math.max(...passes.map((o) => o.n));
  const at = (n) => n - k - 1;
  return {
    ...ledger,
    occasions: [...passes.map((o) => ({ ...o, n: at(o.n), inherited: true })), ...ledger.occasions],
    // A defect carried from another donor than the passes' (`scourCarry.mjs`) was never seen on them.
    defects: ledger.defects.map((d) => {
      // A defect carried twice names its last donor first; the passes can come from the one before.
      const hop = carriedLinksOf(d).find((c) => c.area === ledger.carried.area);
      return hop?.sightings?.length ? { ...d, sightings: [...hop.sightings.map(at), ...d.sightings] } : d;
    }),
  };
};

/** Whether spot fix `f` changed the code its area's passes read: `changed`, where its settling compared the area's own
 *  files, else (recorded before that) any move of `reviewAt`. */
const changedCode = (f) => (f.changed ?? (Boolean(f.to) && f.from !== f.to));

/** The pass after which `ledger`'s passes last began reading other code: its latest spot fix or landed fix run
 *  (`fixMoves`, `scourMove.mjs`) that changed the area's files (docs/scour.md "Spot fixes"); 0 for none. */
export const movedAfterOf = (ledger) => Math.max(0, ...[...(ledger.spotFixes ?? []), ...(ledger.fixMoves ?? [])].filter(changedCode).map((f) => f.after));

/** `ledger` with its inherited passes (`withInherited`), less every pass before its code last moved (`movedAfterOf`):
 *  a defect closed by then can never be sighted again, so those passes would keep it a singleton and swell Chao2
 *  (Mike, 2026-12-02). */
export const withCurrentPasses = (ledger) => {
  const all = withInherited(ledger);
  const after = movedAfterOf(ledger);
  return after > 0 ? { ...all, occasions: all.occasions.filter((o) => o.n > after) } : all;
};

/** The share of the code pass `n` of `ledger` read that `main`'s tip, where its last delve moved it, still holds: the
 *  product of each later drift's `kept` (`moveToMain`, `scourMove.mjs`); 1 with none. */
export const keptSinceOf = (ledger, n) => (ledger.drifts ?? []).filter((d) => d.after >= n).reduce((share, d) => share * (d.kept ?? 1), 1);

/** The passes the stop rule's pass limits count, each weighed by the share of the code it read still standing
 *  (`keptSinceOf`, Mike, 2026-12-15) and the sum rounded down: `ledger`'s own since its code last moved, and while it has not moved,
 *  the passes it inherited from its parent or main donor since that one's code last moved (`carried.after`), so a
 *  split's part or a carry's fresh receiver is as far along as its parent (Mike, 2026-12-07). */
const passesSinceMoveOf = (ledger, after) => {
  const own = ledger.occasions.filter((o) => o.n > after).reduce((sum, o) => sum + keptSinceOf(ledger, o.n), 0);
  const carried = ledger.carried;
  // Inherited passes read the code before every drift of the receiver's own, and `kept` of it where it was made
  // (`carriedAtOf`).
  const inherited = after > 0 || !carried?.occasions?.length ? 0 : carried.occasions.filter((o) => o.n > (carried.after ?? 0)).length * (carried.kept ?? 1) * keptSinceOf(ledger, 0);
  return Math.floor(own + inherited + 1e-9);
};

/** Chao2 over every pass `ledger` has had, inherited ones included: a move of its code discards none (Mike,
 *  2026-12-03, reversing 2026-12-02's cut to the passes since); `own`, the passes the stop rule's pass limits count
 *  (`passesSinceMoveOf`), so a delve after the code moves runs its minimum again (Mike, 2026-12-03); and `total`, every
 *  pass it ever had. */
export const estimateOf = (whole) => {
  const ledger = withoutNoted(whole);
  const all = withInherited(ledger);
  const most = mostSeenOf(ledger);
  const after = movedAfterOf(ledger);
  const own = passesSinceMoveOf(ledger, after);
  return { ...mixedEstimateOf(all, chao2(all.occasions, all.defects)), own, total: ledger.occasions.length, mostSeen: most.count, mostSeenId: most.id };
};

/**
 * `pooled`, the Chao2 over every source's occasions, or Chapman between two sources where that leaves more unseen
 * (Mike, 2026-12-04): pooling treats every source as one reviewer, which runs low while two sources find different
 * defects. Then `f0` and `total` are Chapman's, `nextNew` the larger of the pooled one and Chapman's unseen share, and
 * `pooled` keeps the Chao2 figures with `by: 'chapman'`.
 */
const mixedEstimateOf = (ledger, pooled) => {
  if (pooled.f0 === undefined) return pooled;
  const unseen = Math.max(0, ...chapmanPairs(ledger).map((p) => p.total - pooled.S));
  if (!(unseen > pooled.f0)) return pooled;
  return {
    ...pooled, f0: unseen, total: pooled.S + unseen, nextNew: Math.max(pooled.nextNew ?? 0, unseen / (pooled.S + unseen)),
    by: 'chapman', pooled: { f0: pooled.f0, total: pooled.total, nextNew: pooled.nextNew },
  };
};

/** The defect to spot-fix in `ledger`: its most-seen one, found `stopSeen` times or more since any spot fix of it,
 *  unless a spot fix of it was tried and failed (`spotTried`), when the area is fixed whole instead; else null. */
export const spotDefectOf = (ledger, stopSeen) => {
  const { id, count } = mostSeenOf(ledger);
  return stopSeen && count >= stopSeen && !(ledger.spotTried ?? []).includes(id) ? id : null;
};

/** The defect a ledger has found most often and how often, counting a spot-fixed defect's sightings only after its
 *  fix (`ledger.spotFixes`, docs/scour.md "Spot fixes"): `{ id, count }`, `id` null with no sightings. */
export const mostSeenOf = (ledger) => {
  let best = { id: null, count: 0 };
  for (const s of seenCountsOf(ledger)) if (s.count > best.count) best = s;
  return best;
};

/** Spot verdicts that close a defect with nothing in the code to take out: sighting it again changes nothing. */
const CLOSED_UNFIXED = new Set(['not a defect', 'duplicate', 'filed']);

/** Each defect's sightings since its last spot fix, as `mostSeenOf` counts them: `[{ id, count }]` in ledger order. A
 *  defect last settled unfixed (dismissed, a duplicate, filed) counts none, so a reviewer re-finding it pauses nothing. */
const seenCountsOf = (ledger) => {
  const last = new Map((ledger.spotFixes ?? []).map((f) => [f.id, f]));
  return ledger.defects.map((d) => {
    const f = last.get(d.id);
    if (d[NOTED]) return { id: d.id, count: 0 };
    if (f && CLOSED_UNFIXED.has(f.verdict)) return { id: d.id, count: 0 };
    return { id: d.id, count: (d.sightings ?? []).filter((n) => n > (f?.after ?? 0)).length };
  });
};

/** The defects holding a ledger's delve at `stopSeen` (docs/scour.md "Spot fixes"), most-seen first, less the ids in
 *  `ruledOut` (`ruledOutIn`'s: a ruling has closed them): `[{ id, count }]`, empty with no `stopSeen`. */
export const blockingOf = (ledger, stopSeen, ruledOut = new Set()) =>
  stopSeen ? seenCountsOf(ledger).filter((s) => s.count >= stopSeen && !ruledOut.has(s.id)).sort((a, b) => b.count - a.count) : [];

/** The sources a ledger's occasions came from, in the order each first appears. */
export const sourcesOf = (ledger) => [...new Set(ledger.occasions.map((o) => o.source))];

/** Chao2 per source, over that source's occasions on the current code alone: `{ source: stats }`. */
export const perSource = (ledger) => {
  const all = withCurrentPasses(withoutNoted(ledger));
  return Object.fromEntries(sourcesOf(all).map((s) => [s, chao2(all.occasions.filter((o) => o.source === s), all.defects)]));
};

/**
 * Chapman between each pair of sources, each source's union of defects one list: `{ a, b, n1, n2, overlap, total }`.
 * Empty with fewer than two sources.
 */
export const chapmanPairs = (ledger) => {
  const sources = sourcesOf(ledger);
  const { defects } = withoutNoted(ledger);
  const seenBy = (s) => new Set(defects.filter((d) => d.sources?.[s]?.length).map((d) => d.id));
  return sources.flatMap((a, i) => sources.slice(i + 1).map((b) => {
    const [x, y] = [seenBy(a), seenBy(b)];
    const overlap = [...x].filter((id) => y.has(id)).length;
    return { a, b, n1: x.size, n2: y.size, overlap, total: chapman(x.size, y.size, overlap) };
  }));
};

/** Every estimate over the whole ledger: `combined` Chao2, `perSource`, and `chapman` between sources. */
export const estimatesOf = (ledger) => ({ combined: estimateOf(ledger), perSource: perSource(ledger), chapman: chapmanPairs(ledger) });

/**
 * The yield table: one row per occasion, in order, with what it found (`findings`, `new`), the combined estimate over
 * the occasions up to it, what they have cost (`spentUsd`), and that per distinct defect so far (`usdPerDefect`,
 * undefined while none is found).
 */
export const yieldRows = (ledger) => {
  const occasions = [...ledger.occasions].sort((a, b) => a.n - b.n);
  const { defects } = withoutNoted(ledger);
  let spentUsd = 0;
  return occasions.map((o, i) => {
    spentUsd += o.costUsd ?? 0;
    const stats = chao2(occasions.slice(0, i + 1), defects);
    return {
      ...o,
      // A carried defect's first sighting here is no find: another area found it.
      new: ledger.defects.filter((d) => !d.carried && d.firstOccasion === o.n).length,
      stats,
      spentUsd,
      usdPerDefect: stats.S > 0 ? spentUsd / stats.S : undefined,
    };
  });
};

/**
 * The stop rule `stopReason` takes: `max` occasions, `stopGates`, how many of its gates must trip at once (1), the config's `saturate.stopNextNew`, the most the next defect may
 * cost (`perDefect`, else `saturate.stopUsdPerDefect`), `usd`, the most one command may spend, if any, `prior`, the
 * next pass's forecast's prior (`priorOf`, `scourPrice.mjs`), and `priceBy`, the unit the limit and prices are in.
 */
export const stopRuleOf = (cfg, max, { perDefect, usd, prior, priceBy = 'defect' } = {}) => ({
  max,
  minPasses: cfg.saturate.minPasses,
  stopGates: cfg.saturate.stopGates,
  stopSeen: cfg.saturate.stopSeen,
  stopNextNew: cfg.saturate.stopNextNew,
  stopUnseenPerKloc: cfg.saturate.stopUnseenPerKloc,
  stopNextYield: cfg.saturate.stopNextYield,
  stopsOff: cfg.saturate.stopsOff ?? [],
  stopUsdPerDefect: perDefect ?? cfg.saturate.stopUsdPerDefect,
  usd,
  prior,
  priceBy,
});

/** What follows a dollar figure in the unit `priceBy` names: nothing per defect, ` per defect/kloc` per density. */
export const priceUnitFor = (priceBy) => (priceBy === 'kloc' ? ' per defect/kloc' : '');

/** How a rule's per-defect limit reads: `$1.48 (4× the $0.37 going rate)`, or `$2.50`, its unit named under `kloc`. */
export const limitText = ({ stopUsdPerDefect, limit, priceBy }) => (limit?.times === undefined
  ? `$${stopUsdPerDefect.toFixed(2)}${priceUnitFor(priceBy)}`
  : `$${limit.usd.toFixed(2)}${priceUnitFor(priceBy)} (${limit.times}× the $${limit.goingUsd.toFixed(2)} going rate)`);

/**
 * Why saturation should stop, given the combined estimate `stats`, the rule (`stopRuleOf`), the next defect's `price`
 * (`nextPriceOf`, in the rule's unit), `spentUsd`, what this command has spent, and `lines`, the area's lines; null to
 * go on. Unseen defects are held to `stopUnseenPerKloc` per thousand lines, or under one where the lines are not known.
 * `max` and `minPasses` count the ledger's passes on its current code, inherited ones included until its own code
 * moves (`stats.own`, from `estimateOf`).
 * With `gatesOff`, a delve short of its `saturate.delveMin` passes, no gate stops it: only `max`, the spot fix pause
 * and a dollar cap do (Mike, 2026-12-15).
 * @param {any} stats
 * @param {any} rule
 * @param {{ price?: any, spentUsd?: number, lines?: number | null, gatesOff?: boolean }} [options]
 */
export const stopReason = (stats, rule, { price, spentUsd, lines, gatesOff = false } = {}) => {
  const { max, minPasses = 0, stopGates = 1, stopNextNew, stopUnseenPerKloc, stopUsdPerDefect, usd } = rule;
  const own = stats.own ?? stats.m;
  if (own >= max) return `reached the limit of ${max} occasions`;
  if (isSeenOut(stats, rule)) return seenOutWhy(stats.mostSeenId ?? 'a defect', stats.mostSeen);
  if (own >= minPasses && !gatesOff) {
    const tripped = trippedGatesOf(stats, rule, { price, lines });
    // Never more than the gates switched on, which could otherwise never all trip.
    const need = Math.min(Math.max(1, stopGates), COUNTED.filter((g) => !(rule.stopsOff ?? []).includes(g)).length);
    if (tripped.length >= need) return tripped.slice(0, need).join('; ');
  }
  if (usd !== undefined && spentUsd !== undefined && spentUsd + (price?.passUsd ?? 0) > usd) {
    return `another pass would take spending past the $${usd.toFixed(2)} limit ($${spentUsd.toFixed(2)} spent)`;
  }
  return null;
};

/** A delve's stop reason once it has found defect `id` `n` times; `seenOutDefectIn` reads `id` back. */
export const seenOutWhy = (id, n) => `${id} has been found ${n} times, so it goes to a spot fix first`;

const SEEN_OUT = /^(.+?) has been found \d+ times, so it goes to a spot fix first$/;

/** The defect a `seenOutWhy` stop reason names; null for any other reason. */
export const seenOutDefectIn = (why) => SEEN_OUT.exec(why ?? '')?.[1] ?? null;

/** Whether a delve has found one defect `rule.stopSeen` times (`stats.mostSeen`, from `estimateOf`): a gate of its own,
 *  outside `stopGates`, after which that defect is spot-fixed before the area is delved again. */
export const isSeenOut = (stats, rule) => Boolean(rule.stopSeen) && (stats.mostSeen ?? 0) >= rule.stopSeen;

/** Why each of the stop rule's gates switched on would stop a delve, given what `stopReason` takes: unseen defects, the
 *  next-new chance, the next defect's price, the next pass's expected new defects (`price.expectedNew`), and the share
 *  of the estimated total already found (`S / total`); empty where none would. `stopReason` stops once `saturate.stopGates` of them do. */
export const trippedGatesOf = (stats, rule, { price, lines } = {}) => {
  const { stopNextNew, stopUnseenPerKloc, stopUsdPerDefect, stopNextYield, stopFoundShare } = rule;
  const on = (gate) => !(rule.stopsOff ?? []).includes(gate);
  const tripped = [];
  if (on('unseen') && stats.f0 !== undefined) {
    if (lines && stopUnseenPerKloc !== undefined) {
      const density = (stats.f0 * 1000) / lines;
      if (density < stopUnseenPerKloc) tripped.push(`fewer than ${stopUnseenPerKloc} ${stopUnseenPerKloc === 1 ? 'defect' : 'defects'} per thousand lines estimated unseen (${density.toFixed(2)})`);
    } else if (stats.f0 < 1) tripped.push(`fewer than one defect estimated unseen (${stats.f0.toFixed(2)})`);
  }
  if (on('new') && stats.nextNew !== undefined && stats.nextNew < stopNextNew) tripped.push(`the next occasion's chance of a new finding is under ${Math.round(stopNextNew * 100)}% (${(stats.nextNew * 100).toFixed(1)}%)`);
  if (on('price') && stopUsdPerDefect !== undefined && price?.usd !== undefined && price.usd > stopUsdPerDefect) {
    tripped.push(`the next defect would cost about $${price.usd.toFixed(2)}${priceUnitFor(rule.priceBy)}, over the limit of ${limitText(rule)}`);
  }
  if (on('yield') && stopNextYield !== undefined && price?.expectedNew !== undefined && price.expectedNew < stopNextYield) {
    tripped.push(`the next pass is expected to find fewer than ${stopNextYield} new ${stopNextYield === 1 ? 'defect' : 'defects'} (${price.expectedNew.toFixed(2)})`);
  }
  if (on('found') && stopFoundShare !== undefined && stats.total > 0 && stats.S / stats.total >= stopFoundShare) {
    tripped.push(`${(100 * stats.S / stats.total).toFixed(1)}% of the defects estimated are found, at least ${Math.round(stopFoundShare * 100)}%`);
  }
  return tripped;
};
