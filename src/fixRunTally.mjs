/**
 * A fix run's defects and an area's, tallied from their served states (`defectStatesOf`), so History, the fix queue and
 * `scour drive ls` count one defect the same way.
 */
import { join } from 'node:path';
import { areasOfRun } from './fixRun.mjs';
import { defectStatesOf, tallyOf } from './defectState.mjs';
import { ledgerOf } from './ledger.mjs';
import { guidesIn } from './scourGuideLog.mjs';
import { registryLinesIn } from './scourFixStatus.mjs';

/** A defect no state names: no run, ruling or registry line has touched it. */
const WAITING = { state: 'open', reason: null, run: null, tile: 'waiting' };

/** Whether list entry (or ledger) `l` is the ledger run area `a` (`{ area, ledgerCommit }`) worked on, as
 *  `ownAreasOf` matches them. */
const fits = (a, l) => l.area === a.area && (!a.ledgerCommit || !l.commit || a.ledgerCommit === l.commit);

/** Every state of stored `ledger` (no shelf), its defects' registry lines `lines` (by id) and `rulings` applied. */
export const storedStatesOf = (ledger, lines, runs, rulings = []) =>
  defectStatesOf({ ...ledger, fix: undefined, defects: ledger.defects.map((d) => ({ ...d, registry: lines.get(d.id) ?? null })) }, runs, rulings);

/**
 * A lookup of each run area's (`{ area, ledgerCommit }`) defect states by id, memoized per ledger. `entriesOf(area)`
 * answers the list's entries (`ledgerListOf`'s) for an area: the whole-area one's served `states` stand where it is the
 * ledger the area names; a set-aside ledger's, or one the list does not serve, are read from its stored ledger; a
 * ledger gone from the state directory leaves only what the runs' verdicts say.
 */
export const createStatesLookup = (cfg, entriesOf, runs, rulings = []) => {
  const memo = new Map();
  return (a) => {
    const key = `${a.area}\0${a.ledgerCommit ?? ''}`;
    if (!memo.has(key)) memo.set(key, statesOfArea(cfg, entriesOf(a.area), a, runs, rulings));
    return memo.get(key);
  };
};

const statesOfArea = (cfg, entries, a, runs, rulings) => {
  const fit = entries.filter((l) => fits(a, l));
  const served = fit.find((l) => l.id === a.area && l.states);
  if (served) return new Map(Object.entries(served.states));
  const entry = fit.find((l) => l.id === a.area) ?? fit[0];
  const stored = ledgerOf(cfg, entry?.id ?? a.area);
  const ledger = stored && fits(a, stored) ? stored : { area: a.area, commit: a.ledgerCommit ?? null, defects: [] };
  return storedStatesOf(ledger, registryLinesIn(entry?.defects ?? []), runs, rulings);
};

/** Each area of `run` with the defects it holds (`ids`, each once) and its batch count: its record's batches', or, for a
 *  guided run whose area's record holds none yet (its session still fixing), the guides its jobs hand that session. */
export const heldDefectsOf = (run, guidesOf = guidesIn) => areasOfRun(run).map((a) => {
  const batches = a.batches ?? [];
  if (batches.length || !run.record?.guided || !(a.dir ?? run.dir)) return { area: a, batches: batches.length, ids: [...new Set(batches.flatMap((b) => (b.defects ?? []).map((d) => d.id ?? d)))] };
  const guides = guidesOf(a.dir ?? run.dir, (run.jobs ?? []).filter((j) => j.startsWith(`${a.area}~`)));
  return { area: a, batches: guides.length, ids: [...new Set(guides.flatMap((g) => g.ids))] };
});

/** The tally of fix run `run`'s held defects (`held`, `heldDefectsOf`'s), each area's read through `statesOf`
 *  (`createStatesLookup`'s), with `later`: those whose state stands on a later run's word, which that run's row counts,
 *  not this one. A closing with no run (a ruling, the registry) counts here as it stands. */
export const heldTallyOf = (run, held, statesOf) => {
  const each = heldStatesOf(run, held, statesOf);
  const current = each.filter((x) => !x.later);
  return { ...tallyOf(current.map((x) => x.state)), later: each.length - current.length };
};

/** Each defect fix run `run` holds with its state, and whether that state stands on a later run's word (`later`). */
const heldStatesOf = (run, held, statesOf) => held.flatMap(({ area, ids }) => {
  const states = statesOf(area);
  const own = area.run ?? run.n;
  return ids.map((id) => {
    const state = states.get(id) ?? WAITING;
    return { area, id, state, later: state.run !== null && state.run > own && state.run !== run.n };
  });
});

const heldKey = (area, id) => `${area.area}\0${area.ledgerCommit ?? ''}\0${id}`;

/** A lookup, over `runs`, of the next run after run `n` that holds an area's defect too: its number, or null. */
export const createNextHolder = (runs, guidesOf) => {
  const holders = new Map();
  for (const run of [...runs].sort((a, b) => a.n - b.n)) {
    for (const { area, ids } of heldDefectsOf(run, guidesOf)) {
      for (const id of ids) {
        const key = heldKey(area, id);
        holders.set(key, [...(holders.get(key) ?? []), run.n]);
      }
    }
  }
  return (area, id, n) => holders.get(heldKey(area, id))?.find((other) => other > n) ?? null;
};

/** Of the defects fix run `run` holds, those a later run took up again, by the next run that did: how many (`defects`),
 *  and how many of them `run`'s own tally counts closed (`closed`), so rows added together count a defect once. */
export const retakenOf = (run, held, statesOf, nextHolder) => {
  const out = {};
  for (const { area, id, state, later } of heldStatesOf(run, held, statesOf)) {
    const next = nextHolder(area, id, run.n);
    if (next === null) continue;
    const at = out[next] ??= { defects: 0, closed: 0 };
    at.defects++;
    if (!later && state.state === 'closed') at.closed++;
  }
  return out;
};

/** The order a tally reads in: what needs nothing more first, what waits on someone last, what a later run took after. */
const ORDER = ['closed', 'landing', 'fixed', 'fixing', 'question', 'open', 'later'];
const WORDS = { later: 'taken by a later run' };

/** A tally as text, its non-zero counts in `ORDER`: `5 closed, 8 fixed of 13`. */
export const tallyText = (tally) => {
  const total = ORDER.reduce((n, k) => n + (tally[k] ?? 0), 0);
  const parts = ORDER.filter((k) => tally[k]).map((k) => `${tally[k]} ${WORDS[k] ?? k}`);
  return `${parts.join(', ') || 'none'} of ${total}`;
};
