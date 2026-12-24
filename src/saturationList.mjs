/**
 * `skulkr scour ls`: every saturation ledger in the state directory, summed up with its defects, for the dashboard's
 * saturation page (`--json`) or a terminal.
 */
import { existsSync, readdirSync } from 'node:fs';
import { lastCommitsFor } from './areaLastCommit.mjs';
import { gitIn } from './batch.mjs';
import { commitDatesIn } from './commitDates.mjs';
import { fixRunTipsUnder } from './registryFixes.mjs';
import { liveScourOf } from './delveLive.mjs';
import { ledgerOf, reviewCommitOf } from './ledger.mjs';
import { experimentOf } from './scourExperiment.mjs';
import { queryIndex } from './recordIndex.mjs';
import { estimateOf, limitText, passCountOf, sourcesOf, stopReason, trippedGatesOf } from './saturation.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { delveRulesFor } from './scourDelveCut.mjs';
import { nextPriceOf, passRowsOf, scourRuleOf } from './scourPrice.mjs';
import { bumpsOf, withBumpsFirst } from './scourBumps.mjs';
import { plannedIn } from './scourPlans.mjs';
import { cutOf } from './scourCut.mjs';
import { candidatePricesOf, scourQueueOf } from './scourQueue.mjs';
import { cycledIn } from './scourCycles.mjs';
import { tierFor } from './tiers.mjs';
import { ledgerLinesOf, perKloc } from './scourLines.mjs';
import { landedLedgersUnder, scourStateDirOf } from './scourPaths.mjs';
import { isRecurrent } from './triageFields.mjs';
import { carriedLandingsOf, fixLandingsOf } from './fixSpend.mjs';
import { costOf, detectUsdOf, runCostOf } from './defectCost.mjs';
import { fixRunsIn, fixShelfOf, registryLinesIn, withRegistryFixes } from './scourFixStatus.mjs';
import { rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { defectStatesOf, ledgerTallyOf } from './defectState.mjs';
import { carriedLinksOf, inheritedAtOf, ledgerKeyOf } from './scourCarried.mjs';

/**
 * One ledger's summary and defects; `id` is its directory, an area or a set-aside `<area>.<commit>`. `registered`
 * answers, for a landed ledger's key, each of its defects' registry line by defect id (`{ id, status, sha, date }`).
 */
export const ledgerSummaryOf = (cfg, id, ledger, registered = () => new Map(), rule = scourRuleOf(cfg, undefined)) => {
  const inRegistry = registryLinesOf(ledger, registered);
  const stats = estimateOf(ledger);
  const price = nextPriceOf(ledger, rule.prior, rule.priceBy, rule.sources);
  const costUsd = detectUsdOf(ledger);
  const inheritedPasses = ledger.carried?.occasions?.length ?? 0;
  return {
    id,
    area: ledger.area,
    commit: ledger.commit,
    // Where its passes review now: `commit` is the ledger's identity and never moves; a landed fix or spot fix moves this.
    reviewAt: reviewCommitOf(ledger),
    files: ledger.files.length,
    lines: ledger.lines ?? null,
    occasions: ledger.occasions.length,
    // The passes the stop rule counts: those since a spot fix last changed the area's code (`estimateOf`).
    own: stats.own,
    ...(inheritedPasses ? { inheritedPasses } : {}),
    ...(ledger.carried?.area ? { carriedFrom: ledger.carried.area } : {}),
    sources: Object.fromEntries(sourcesOf(ledger).map((s) => [s, ledger.occasions.filter((o) => o.source === s).length])),
    costUsd,
    distinct: ledger.defects.length,
    total: stats.total ?? null,
    unseen: stats.f0 ?? null,
    nextNew: stats.nextNew ?? null,
    // The new defects the next pass should find, from what its last three found (`nextPriceOf`).
    nextYield: price.expectedNew === undefined || !Number.isFinite(price.expectedNew) ? null : price.expectedNew,
    nextUsd: price.usd === undefined || !Number.isFinite(price.usd) ? null : price.usd,
    openingUsd: rule.openingUsd ?? null,
    limit: { usd: rule.stopUsdPerDefect, times: rule.limit?.times ?? null, goingUsd: rule.limit?.goingUsd ?? null, text: limitText(rule) },
    priceBy: rule.priceBy ?? 'defect',
    stops: { nextNew: rule.stopNextNew ?? null, unseenPerKloc: rule.stopUnseenPerKloc ?? null, max: rule.max ?? null, minPasses: rule.minPasses ?? null, gates: rule.stopGates ?? 1, nextYield: rule.stopNextYield ?? null, foundShare: rule.stopFoundShare ?? null, off: rule.stopsOff ?? [] },
    defectsPerKloc: perKloc(ledger.defects.length, ledger.lines),
    unseenPerKloc: perKloc(stats.f0, ledger.lines),
    usdPerKloc: perKloc(costUsd, ledger.lines),
    passes: passRowsOf(ledger, rule.prior),
    spotFixes: (ledger.spotFixes ?? []).map((f) => ({ id: f.id, verdict: f.verdict ?? null, after: f.after })),
    stopped: passCountOf(ledger) ? stopReason(stats, rule, { price, lines: ledger.lines }) : null,
    tripped: passCountOf(ledger) ? trippedGatesOf(stats, rule, { price, lines: ledger.lines }) : [],
    updated: ledger.occasions.at(-1)?.at ?? null,
    defects: ledger.defects.map((d) => ({
      id: d.id,
      claim: d.claim,
      where: d.where,
      severity: d.severity ?? '',
      sightings: d.sightings.length + inheritedOf(d, ledger),
      ...(inheritedOf(d, ledger) ? { inherited: inheritedOf(d, ledger) } : {}),
      recurrent: isRecurrent(d.sightings.length + inheritedOf(d, ledger), ledger.occasions.length + inheritedPasses, cfg.saturate.recurrent),
      seenAt: [...d.sightings],
      firstOccasion: d.firstOccasion ?? null,
      sources: Object.keys(d.sources ?? {}).filter((s) => d.sources[s].length),
      ...modelsOf(d, ledger),
      onlyBy: d.sightings.length + inheritedOf(d, ledger) ? null : d.source ?? null,
      ...(d.carried?.area ? { carried: { area: d.carried.area, id: d.carried.id, ...(d.carried.sightings?.length ? { firstSeen: Math.min(...d.carried.sightings) } : {}) } } : {}),
      registry: inRegistry.get(d.id) ?? null,
    })),
  };
};

/** `{ models }`, the models whose passes reported `d`, by source; nothing where none of those passes recorded one, as
 *  none did before 2026-12-24. */
const modelsOf = (d, ledger) => {
  const models = {};
  for (const o of ledger.occasions) {
    if (o.model && d.sightings.includes(o.n) && !models[o.source]?.includes(o.model)) models[o.source] = [...(models[o.source] ?? []), o.model];
  }
  return Object.keys(models).length ? { models } : {};
};

/** The sightings a part's defect carries from its parent's passes (`withInherited`): none for one carried from another
 *  donor than the ledger's passes came from. */
const inheritedOf = (d, ledger) => (d.carried?.area && d.carried.area === ledger.carried?.area ? d.carried.sightings?.length ?? 0 : 0);

/** A landed ledger's registry lines by defect id, from `registered` (`registeredIn`'s); a defect carried in from another
 *  ledger with no line of its own, the line of the defect it was there. */
export const registryLinesOf = (ledger, registered) => {
  const own = registered(ledgerKeyOf(ledger.area, ledger.commit));
  const carried = (ledger.defects ?? []).filter((d) => d.carried?.area && !own.has(d.id));
  if (!carried.length) return own;
  const out = new Map(own);
  for (const d of carried) {
    const line = carriedLinksOf(d).map((c) => registered(ledgerKeyOf(c.area, c.commit)).get(c.id)).find(Boolean);
    if (line) out.set(d.id, line);
  }
  return out;
};

/** For a landed ledger's key, its defects' registry lines by defect id, read from the index of the record under `root`. */
export const registeredIn = (cfg, root) => {
  let rows = [];
  let rounds = [];
  try {
    const git = gitIn(root);
    rows = queryIndex(cfg, git, root, 'select s.ledger, s.ledger_defect, d.id, d.status, d.resolved_sha, d.resolved_date, d.resolved_fix, d.resolved_round from sightings s join defects d on d.id = s.defect where s.ledger is not null');
    rounds = queryIndex(cfg, git, root, 'select round, max(date) as date from passes group by round');
  } catch { /* no record to index */ }
  // When each closed defect was closed: a fix run's, when the run landed (its newest verified batch tip, since a fixer's
  // own commits can be rebased away); else its commit's date, its ruling's, or its round's.
  const closed = rows.filter((r) => r.status !== 'open');
  const fixRuns = closed.some((r) => r.resolved_fix != null) ? fixRunTipsUnder(cfg, root) : new Map();
  const unrun = closed.filter((r) => r.resolved_fix == null || !fixRuns.get(r.resolved_fix)?.tips.length);
  const dated = commitDatesIn(root, [...unrun.map((r) => r.resolved_sha), ...[...fixRuns.values()].flatMap((f) => f.tips)]);
  const roundDates = new Map(rounds.map((r) => [r.round, r.date]));
  const resolvedDateOf = (r) => {
    if (r.status === 'open') return null;
    const run = r.resolved_fix == null ? null : fixRuns.get(r.resolved_fix);
    const landed = (run?.tips ?? []).map((t) => dated.get(t)).filter(Boolean).sort().at(-1);
    return landed ?? dated.get(r.resolved_sha) ?? r.resolved_date ?? run?.started ?? roundDates.get(r.resolved_round) ?? null;
  };
  const byLedger = new Map();
  for (const r of rows) {
    if (!byLedger.has(r.ledger)) byLedger.set(r.ledger, new Map());
    byLedger.get(r.ledger).set(r.ledger_defect, { id: r.id, status: r.status, sha: r.resolved_sha, date: resolvedDateOf(r) });
  }
  return (key) => byLedger.get(key) ?? new Map();
};

/**
 * Every ledger in `cfg`'s state directory, summed up, by id; each landed one's defects with their registry lines from
 * `root`'s record, `running`, what a live scour process holding it is doing (`liveScourOf`), else null, `states`,
 * each defect's state by id (`defectStatesOf`; a set-aside ledger's from the runs and rulings on its commit), and `tally`,
 * theirs summed (`ledgerTallyOf`), null for a set-aside ledger;
 * and `cost`, what finding and fixing its defects cost (`costOf`).
 */
export const ledgerListOf = (cfg, root, runs = fixRunsIn(cfg)) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  const registered = root ? registeredIn(cfg, root) : undefined;
  const ledgers = readdirSync(dir).sort().flatMap((id) => {
    const ledger = ledgerOf(cfg, id);
    return ledger ? [[id, ledger.lines === undefined ? { ...ledger, lines: ledgerLinesOf(cfg, root, ledger, id) } : ledger]] : [];
  });
  const ruleFor = delveRulesFor(cfg, root, ledgers.map(([, ledger]) => ledger));
  const runCosts = runs.map(runCostOf);
  const rulings = rulingsUnder(cfg, root);
  const lastCommits = lastCommitsFor(cfg, root, ledgers.map(([id, ledger]) => ({ id, files: ledger.files })));
  const byKey = new Map(ledgers.map(([, ledger]) => [ledgerKeyOf(ledger.area, ledger.commit), ledger]));
  const donorOf = (link) => byKey.get(ledgerKeyOf(link.area, link.commit));
  return ledgers.map(([id, ledger]) => {
    const inheritedAt = inheritedAtOf(ledger, donorOf);
    const summary = ledgerSummaryOf(cfg, id, ledger, registered, ruleFor(ledger.area));
    const running = liveScourOf(cfg, id);
    const shelf = id === ledger.area ? servedShelfOf(cfg, ledger, summary.defects, runs, running, rulings) : null;
    const listed = { ...summary, ...(inheritedAt.length ? { inheritedAt } : {}), lastCommit: lastCommits[id] ?? null, running, fix: withRegistryFixes(shelf, summary.defects), fixLandings: fixLandingsOf(runs, id, ledger.occasions), carriedLandings: carriedLandingsOf(runs, shelf?.statuses), experiment: experimentOf(cfg, id) };
    // A set-aside ledger has no shelf: its states are read from the fix runs and rulings on its own frozen commit, and
    // its tally stays null, its defects counted in no area's figures (Mike, 2026-12-17).
    const whole = id === ledger.area;
    const states = whole ? defectStatesOf(listed, runs) : defectStatesOf({ ...listed, fix: undefined }, runs, rulings);
    const served = { ...listed, states: Object.fromEntries(states), tally: whole ? ledgerTallyOf(states, listed.fix?.causes) : null };
    return { ...served, cost: costOf({ ...ledger, id, states: served.states }, runs, runCosts) };
  });
};

/** The fix shelf the list serves for whole-area ledger `ledger`, before `withRegistryFixes`: `fixShelfOf`'s over `runs`,
 *  read with its `defects`' registry lines (a summary's), the batches `running` (`liveScourOf`'s) has out, and `rulings`
 *  (`rulingsUnder`'s). */
const servedShelfOf = (cfg, ledger, defects, runs, running, rulings) =>
  fixShelfOf(cfg, ledger, runs, undefined, registryLinesIn(defects), running?.batches, rulingsOn(ledger, rulings));

/** A lookup of whole-area ledgers' list entries by id, with only what `ledgerListOf` serves of their defects (id and
 *  registry line) and their `states`, null for an id with no whole-area ledger: for a caller wanting a few areas' states,
 *  not the whole list. */
export const createServedLookup = (cfg, root, runs = fixRunsIn(cfg)) => {
  let registered;
  let rulings;
  const memo = new Map();
  const entryOf = (id) => {
    const ledger = ledgerOf(cfg, id);
    if (!ledger || ledger.area !== id) return null;
    registered ??= root ? registeredIn(cfg, root) : () => new Map();
    rulings ??= rulingsUnder(cfg, root);
    const lines = registryLinesOf(ledger, registered);
    const defects = ledger.defects.map((d) => ({ id: d.id, registry: lines.get(d.id) ?? null }));
    const fix = withRegistryFixes(servedShelfOf(cfg, ledger, defects, runs, liveScourOf(cfg, id), rulings), defects);
    return { id, area: id, commit: ledger.commit, defects, states: Object.fromEntries(defectStatesOf({ defects, fix }, runs)) };
  };
  return (id) => {
    if (!memo.has(id)) memo.set(id, entryOf(id));
    return memo.get(id);
  };
};

/**
 * The Scour page's delve queue: `planned`, the areas live `scour run`s have still to delve (`plannedIn`), `cut`, those
 * above the delve queue's cut (`cutOf`) not planned, and `ids`, those first and then every other area of the
 * partition at `main`'s tip that `scour run` would delve, in the order it would take them (bumped first, `low` tiers
 * last, none `off`); `list` is `ledgerListOf`'s. Its live delves, which the page lists apart, are left out of all
 * three; a stopped area follows the areas the stop rule still delves; an area another scour holds (a fix run) stays listed, locked, at the end of `ids` until that lets it go (Mike,
 * 2026-12-15), and the drain passes it by meanwhile.
 */
export const scourQueueIn = (cfg, root, list, runs = fixRunsIn(cfg)) => {
  const held = new Set(list.filter((l) => l.running?.does === 'delve').map((l) => l.area));
  const known = scourAreasAt(cfg, root, cfg.git.main).map((a) => a.id);
  const planned = plannedIn(cfg).filter((id) => !held.has(id) && known.includes(id));
  const cut = cutOf(cfg, 'delve').filter((id) => !held.has(id) && known.includes(id) && !planned.includes(id));
  const first = new Set([...planned, ...cut]);
  const candidates = candidatePricesOf(cfg, root, known, delveRulesFor(cfg, root), tierFor(cfg), cycledIn(runs));
  // A stopped area stays listed after the rest, so the list holds every area (Mike, 2026-12-15); queued by hand, it
  // delves once.
  const stopped = candidates.filter((c) => c.stopped && !held.has(c.id)).map((c) => c.id);
  const ranked = [...withBumpsFirst(scourQueueOf(candidates, (id) => held.has(id)).map((c) => c.id), bumpsOf(cfg).delve), ...stopped];
  // A locked area (a fix run holds it) goes last, below the cut's reach, until it is let go (Mike, 2026-12-15).
  const locked = new Set(list.filter((l) => l.running && l.running.does !== 'delve').map((l) => l.area));
  const order = [...first, ...ranked.filter((id) => !first.has(id))];
  return { planned, cut, ids: [...order.filter((id) => !locked.has(id)), ...order.filter((id) => locked.has(id))] };
};

const fixed = (n, digits) => (n === null ? '–' : n.toFixed(digits));

/** The list as terminal lines, one per ledger, the numbers right-aligned. */
export const ledgerListLines = (list) => {
  const width = Math.max(4, ...list.map((l) => l.id.length));
  const usd = (n) => (n === null ? '–' : `$${n.toFixed(2)}`);
  const cells = (l) => [
    l.id.padEnd(width),
    String(l.lines ?? '–').padStart(6),
    String(l.occasions).padStart(3),
    String(l.distinct).padStart(8),
    fixed(l.defectsPerKloc, 1).padStart(6),
    fixed(l.unseen, 1).padStart(6),
    fixed(l.unseenPerKloc, 1).padStart(6),
    (l.nextNew === null ? '–' : `${(l.nextNew * 100).toFixed(1)}%`).padStart(8),
    fixed(l.nextYield, 2).padStart(10),
    usd(l.nextUsd).padStart(6),
    usd(l.costUsd).padStart(7),
    usd(l.usdPerKloc).padStart(7),
  ].join('  ');
  return [
    `${'area'.padEnd(width)}   lines  occ  distinct  /kloc  unseen  /kloc  next-new  next-yield  next $     cost    /kloc`,
    ...list.map(cells),
    ...(list.some((l) => l.priceBy === 'kloc') ? ['next $ is per defect/kloc; – where an area\'s lines are not known, and no price limit stops it'] : []),
  ];
};

/**
 * The areas with a ledger, in the state directory or landed under `root`, holding an occasion from `source` (any
 * source when it is undefined). Names only: a reviewer that must stay blind to a ledger can ask it.
 */
export const scouredAreasOf = (cfg, root, source) => {
  const has = (ledger) => ledger.occasions.some((o) => source === undefined || o.source === source);
  const dir = scourStateDirOf(cfg);
  const kept = existsSync(dir) ? readdirSync(dir).flatMap((id) => {
    const ledger = ledgerOf(cfg, id);
    return ledger && has(ledger) ? [ledger.area] : [];
  }) : [];
  const landed = root ? landedLedgersUnder(cfg, root).filter(({ ledger }) => has(ledger)).map(({ ledger }) => ledger.area) : [];
  return [...new Set([...kept, ...landed])].sort();
};
