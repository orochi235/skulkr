/**
 * Where each of a ledger's defects stands, decided once on the server for every surface: the fix queue, history, area
 * counts, the landing panel and `scour drive ls` each tally these states rather than derive their own.
 */
import { runNumbered, runStartIn } from './fixRun.mjs';
import { fixStatusesFor } from './fixVerdicts.mjs';
import { rulingsOn, withRulings } from './scourRulings.mjs';

/**
 * `open` waits on a fixer; `fixing` is out in a live batch; `fixed` is fixed on a verified branch whose run has not landed
 * and is not landing (still fixing, or ended without landing); `landing` is the same with its run past `fixing`; `closed`
 * needs nothing more, `reason` saying what closed it; `question` waits on a person. `run` is the fix run whose verdict
 * it stands on; `tile` what the Scour page colors its tile by.
 * @typedef {'open' | 'fixing' | 'fixed' | 'landing' | 'closed' | 'question'} DefectStateName
 * @typedef {null | 'landed' | 'ruled fixed' | 'dismissed' | 'duplicate' | 'filed' | 'moved' | 'registry'} ClosedReason
 * @typedef {{ state: DefectStateName, reason: ClosedReason, run: number | null, tile: string }} DefectState
 */

/** Registry statuses that leave a defect open: `question` waits on a person, as the fix run's own question does. */
const OPEN_IN_REGISTRY = new Set(['open', 'question']);

/** A closing registry status's tile, where the defect's own fix entry does not close it. */
const REGISTRY_TILE = { fixed: 'fixed', dismissed: 'not a defect', duplicate: 'duplicate', declined: 'declined', filed: 'filed', moved: 'moved' };

/** What a closing fix entry's verdict, or the ruling standing as it, says closed it. */
const ENTRY_REASON = { 'not a defect': 'dismissed', duplicate: 'duplicate', filed: 'filed', moved: 'moved' };

/** The verdict each closing reason stands for, as a fix run would have written it; a registry closing is its tile's. */
const REASON_VERDICT = { landed: 'fixed', 'ruled fixed': 'fixed', dismissed: 'not a defect', duplicate: 'duplicate', filed: 'filed', moved: 'moved' };

/** Verdicts that close a defect though nothing fixed it: a fix entry's (`ENTRY_REASON`'s) and the registry's. */
export const CLOSED_UNFIXED = new Set([...Object.keys(ENTRY_REASON), ...Object.values(REGISTRY_TILE).filter((t) => t !== 'fixed')]);

/** The verdict a closed `state` (`defectStatesOf`'s) stands for, `fixed` or one of `CLOSED_UNFIXED`; null while it is
 *  not closed. */
export const closingVerdictOf = (state) =>
  state?.state !== 'closed' ? null : state.reason === 'registry' ? state.tile : REASON_VERDICT[state.reason] ?? null;

/** Run stages that leave a verified fix `fixed` rather than `landing`; `landed` closes it. */
const NOT_LANDING = new Set(['fixing', 'ended']);

/** A fix entry's own tile, before the registry or a landing has a say. */
const entryTileOf = (entry) =>
  entry.status === 'fixing' ? entry.stage ?? 'fixing'
    : entry.status === 'not a defect' && !entry.ruled && entry.why?.startsWith('(no longer applies)') ? 'stale'
    // No verify ran before its run died: it waits on a fixer, and nothing found the fix wrong.
    : entry.pending ? 'waiting'
    : entry.status === 'fixed' && entry.verified === false ? 'not fixed'
    : entry.status;

/** One defect's state from its fix `entry` (rulings applied), its `registry` line, whether triage set it aside to ask
 *  (`asked`), and `stageOf`, a run number's stage. */
const defectStateFor = (entry, registry, asked, stageOf) => {
  const run = entry?.run ?? null;
  const stage = run === null ? null : stageOf(run);
  const verifiedFix = entry?.status === 'fixed' && entry.verified === true && run !== null;
  const landedFix = verifiedFix && stage === 'landed';
  // A failed verify distrusts a batch's commits, not its dismissals.
  const entryCloses = Object.hasOwn(ENTRY_REASON, entry?.status ?? '');
  const registryCloses = registry != null && !OPEN_IN_REGISTRY.has(registry.status);
  const closed = (reason, tile) => ({ state: 'closed', reason, run, tile });
  if (entry?.ruled?.ruling === 'fixed') return closed('ruled fixed', 'fixed');
  if (landedFix) return closed('landed', 'fixed');
  if (registry?.status === 'fixed') return closed('registry', 'fixed');
  if (entryCloses) return closed(ENTRY_REASON[entry.status], entryTileOf(entry));
  if (registryCloses) return closed('registry', REGISTRY_TILE[registry.status] ?? 'filed');
  if (verifiedFix) return { state: stage === null || NOT_LANDING.has(stage) ? 'fixed' : 'landing', reason: null, run, tile: 'merging' };
  const tile = entry ? entryTileOf(entry) : 'waiting';
  if (entry?.status === 'fixing') return { state: 'fixing', reason: null, run, tile };
  const held = (asked && !entry?.ruled) || entry?.status === 'question' || registry?.status === 'question';
  return { state: held ? 'question' : 'open', reason: null, run, tile };
};

/**
 * Every defect's state in `ledger`, by id: its defects', every fix entry's, and every one set aside to ask. A ledger
 * the list serves (`ledgerListOf`'s) carries its shelf (`fix`, `fixShelfOf`'s with rulings, live batches and registry fixes applied), its
 * defects' `registry` lines and its ask list; a ledger as stored has none, so its fix entries are `fixStatusesFor`'s
 * over `runs` with `rulings` (`rulingsUnder`'s) applied. `runs` (`fixRunsIn`'s) say each run's stage.
 * @returns {Map<string, DefectState>}
 */
export const defectStatesOf = (ledger, runs, rulings = []) => {
  const startedOf = (n) => runStartIn(runs, n);
  const statuses = ledger.fix !== undefined ? ledger.fix?.statuses ?? {} : withRulings(fixStatusesFor(ledger, runs), rulingsOn(ledger, rulings), startedOf);
  return statesFor(ledger, statuses, ledger.fix?.ask ?? [], runs);
};

/** `ledger`'s states from its fix entries `statuses` (rulings applied) and the ids set aside to `ask`; a batch out
 *  with no defects named yet (`b<k>`) is no defect. */
export const statesFor = (ledger, statuses, ask, runs) => {
  const registry = new Map((ledger.defects ?? []).map((d) => [d.id, d.registry ?? null]));
  const stages = new Map();
  const stageOf = (n) => { if (!stages.has(n)) stages.set(n, runNumbered(runs, n)?.stage ?? null); return stages.get(n); };
  const ids = new Set([...(ledger.defects ?? []).map((d) => d.id), ...Object.keys(statuses).filter((k) => !/^b\d+$/.test(k)), ...ask]);
  return new Map([...ids].map((id) => [id, defectStateFor(statuses[id], registry.get(id) ?? null, ask.includes(id), stageOf)]));
};

/** How many of the open defects in `states` (by id) are folded into another's fix: each of `causes` (a shelf's) is one
 *  piece of work however many of its symptoms are open. */
export const foldedIn = (states, causes = []) => causes.reduce((n, c) => n + Math.max(0, c.ids.filter((id) => states.get(id)?.state === 'open').length - 1), 0);

/** A ledger's `tallyOf` over `states` (by id), with `folded` (`foldedIn`'s) where its fix shelf's `causes` fold any. */
export const ledgerTallyOf = (states, causes) => {
  const folded = foldedIn(states, causes);
  return { ...tallyOf(states.values()), ...(folded ? { folded } : {}) };
};

/** How many of `states` stand in each state, and of the closed, how many by each reason. */
export const tallyOf = (states) => {
  const out = { open: 0, fixing: 0, fixed: 0, landing: 0, closed: 0, question: 0, closedBy: /** @type {Record<string, number>} */ ({}) };
  for (const s of states) {
    out[s.state]++;
    if (s.state === 'closed' && s.reason) out.closedBy[s.reason] = (out.closedBy[s.reason] ?? 0) + 1;
  }
  return out;
};

/** States in which a defect waits for a fix plan: a question still goes to the plan's ask list. */
const PLANNED = new Set(['open', 'question']);

/** Whether a defect of `ledger` waits for a fix plan, as its state says, from its fix `statuses` (`fixStatusesFor`'s
 *  over `runs`), `ruled` (`rulingsOn`'s) and `registry`, its defects' registry lines by id. */
export const openTestOn = (ledger, statuses, ruled, registry, runs) => {
  const states = storedStatesOn(ledger, statuses, ruled, registry, runs);
  return (d) => PLANNED.has(states.get(d.id)?.state ?? 'open');
};

/** A stored ledger's states, as `defectStatesOf` decides them for a served one: its fix `statuses` (`fixStatusesFor`'s
 *  over `runs`) with `ruled` (`rulingsOn`'s) applied, and `registry`, its defects' registry lines by id. */
export const storedStatesOn = (ledger, statuses, ruled, registry, runs) => {
  const registered = { defects: ledger.defects.map((d) => ({ id: d.id, registry: registry.get(d.id) ?? null })) };
  return statesFor(registered, withRulings(statuses, ruled, (n) => runStartIn(runs, n)), [], runs);
};

/** Whether a defect of `ledger` is still open: no fix run (`runs`) fixed, dismissed or carried it away and no registry
 *  line (`registry`, by defect id) closed it; a standing ruling (`rulings`, `rulingsUnder`'s) to fix reopens it, one to
 *  dismiss, file or call it fixed closes it. */
export const openTestFor = (ledger, runs, registry = new Map(), rulings = []) =>
  openTestOn(ledger, fixStatusesFor(ledger, runs), rulingsOn(ledger, rulings), registry, runs);
