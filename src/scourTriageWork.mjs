/**
 * What an area holds for the triage stage (docs/scour.md "Triage"): its defects awaiting a ruling (a fix run's
 * `question`, a design-sized defect the plan set aside to ask) and its open defects nobody has read for a shared cause
 * (`scourSymptoms.mjs`), less those settled for the queue: put on the ask list for a person, or left out of a triage
 * reply (`attempted`). Settled ids stay unruled and unread for a person, but no triage job is started for them alone.
 * Kept in `<state>/scour/triage-ask.json` as `{ "<area>@<ledger commit>": { ask: [{ ids, why, date }], attempted,
 * failed } }`, keyed as read marks are, so a move to `main` keeps them and a fresh ledger is triaged again; `failed`
 * counts, by id, the triage jobs handed it that recorded nothing, so the drain stops starting them by itself.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { updateJson } from './lease.mjs';
import { ledgerOf } from './ledger.mjs';
import { fixRunsIn, fixShelfOf } from './scourFixStatus.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { heldIdsIn, rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { unreadSymptomsIn } from './scourSymptoms.mjs';

export const triageAskFileOf = (cfg) => join(scourStateDirOf(cfg), 'triage-ask.json');

const keyOf = (ledger) => `${ledger.area}@${ledger.commit}`;

/** Every ledger's ask list and attempted ids, by `<area>@<commit>`. */
export const triageStateOf = (cfg) => {
  const path = triageAskFileOf(cfg);
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) ?? {} : {};
  } catch { return {}; }
};

/** Adds `ask` entries (`{ ids, why, unsettled? }`, dated now) and `attempted` ids to `ledger`'s.
 *  @param {any} cfg @param {{ area: string, commit: string }} ledger
 *  @param {{ ask?: { ids: string[], why: string, unsettled?: string }[], attempted?: string[] }} settled */
export const settleTriage = (cfg, ledger, { ask = [], attempted = [] }) => {
  const key = keyOf(ledger);
  const date = new Date().toISOString();
  // Under its lock: two triage lanes ending together each keep the other's marks.
  updateJson(triageAskFileOf(cfg), (state) => {
    const was = state[key] ?? { ask: [], attempted: [] };
    return {
      ...state,
      [key]: { ...was, ask: [...(was.ask ?? []), ...ask.map((a) => ({ ids: a.ids, why: a.why, ...(a.unsettled ? { unsettled: a.unsettled } : {}), date }))], attempted: [...new Set([...(was.attempted ?? []), ...attempted])] },
    };
  });
};

/** What triage put on the ask list for a person, each `{ area, ids, why, unsettled?, date }`, for current ledgers only, newest last,
 *  less each id a ruling under `root` (`rulings`, `rulingsUnder`'s) has settled since it was asked: a person who rules on
 *  an asked id with `scour rule` answers the ask. An entry with no id left goes. */
export const askListIn = (cfg, root, rulings = rulingsUnder(cfg, root)) => Object.entries(triageStateOf(cfg)).flatMap(([key, s]) => {
  const at = key.lastIndexOf('@');
  const [area, commit] = [key.slice(0, at), key.slice(at + 1)];
  const ledger = ledgerOf(cfg, area);
  if (ledger?.commit !== commit) return [];
  const ruled = rulingsOn(ledger, rulings);
  return (s?.ask ?? []).flatMap((a) => {
    const ids = a.ids.filter((id) => !(ruled[id] && ruled[id].date >= a.date));
    return ids.length ? [{ area, ...a, ids }] : [];
  });
}).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/** `askListIn`'s entries as terminal lines. */
export const askLines = (asks) => (asks.length === 0 ? [] : ['triage asks a person:', ...asks.flatMap((a) => [
  `  ${a.area} ${a.ids.join(' ')}: ${a.why}`,
  ...(a.unsettled ? [`    no rule settles it: ${a.unsettled}`] : []),
])]);

/** How many triage jobs that recorded nothing an id may be handed before the drain stops starting its area
 *  by itself (`triage run` still takes it). */
export const TRIAGE_TRIES = 2;

/** Counts one more failed triage job for each of `ids` of `ledger`'s, under the state file's lock. */
export const noteTriageFailed = (cfg, ledger, ids) => {
  if (!ids.length) return;
  const key = keyOf(ledger);
  updateJson(triageAskFileOf(cfg), (state) => {
    const was = state[key] ?? { ask: [], attempted: [] };
    const failed = { ...(was.failed ?? {}) };
    for (const id of ids) failed[id] = (failed[id] ?? 0) + 1;
    return { ...state, [key]: { ...was, failed } };
  });
};

/** Whether `work` (`triageWorksIn`'s) keeps its area from a fixer until triage has read it: it holds an id, awaiting or
 *  unread, that fewer than {@link TRIAGE_TRIES} triage jobs failed on. */
export const holdsFix = (work, state) => {
  const failed = state[keyOf(work.ledger)]?.failed ?? {};
  return [...work.awaiting.map((a) => a.defect), ...work.unread].some((d) => (failed[d.id] ?? 0) < TRIAGE_TRIES);
};

/** Whether `work` (`triageWorksIn`'s) holds an id awaiting a ruling that the drain takes without being asked: one fewer
 *  than {@link TRIAGE_TRIES} triage jobs failed on. `state` is `triageStateOf`'s. */
export const awaitsTriage = (work, state) => {
  const failed = state[keyOf(work.ledger)]?.failed ?? {};
  return work.awaiting.some((a) => (failed[a.defect.id] ?? 0) < TRIAGE_TRIES);
};

/** The ids of `ledger` settled for the triage queue: on its ask list, or attempted. */
export const settledIdsOf = (cfg, ledger) => {
  const s = triageStateOf(cfg)[keyOf(ledger)];
  return new Set([...(s?.ask ?? []).flatMap((a) => a.ids), ...(s?.attempted ?? [])]);
};

/**
 * `area`'s work for triage, `{ ledger, awaiting, unread }`: `awaiting` each `{ defect, why, fixer }` awaiting a ruling,
 * `unread` each open defect with no ruling and no read mark that is not awaiting, both without settled ids; null where
 * the area has no ledger of its own or both are empty.
 */
export const triageWorkOf = (cfg, root, area, opts = {}) => triageWorksIn(cfg, root, [area], opts).get(area) ?? null;

/** `triageWorkOf` for each of `areas` that has work, by area, reading the fix runs, rulings and unread lists once. */
export const triageWorksIn = (cfg, root, areas, { runs = fixRunsIn(cfg), rulings = rulingsUnder(cfg, root) } = {}) => {
  const out = new Map();
  const ledgers = areas.map((area) => ledgerOf(cfg, area)).filter((l, i) => l && l.area === areas[i] && l.defects?.length);
  if (ledgers.length === 0) return out;
  const unreadOf = new Map(unreadSymptomsIn(cfg, root, ledgers.map((l) => l.area), { runs, rulings }).map((u) => [u.ledger.area, u.defects]));
  const state = triageStateOf(cfg);
  for (const ledger of ledgers) {
    const s = state[keyOf(ledger)];
    const settled = new Set([...(s?.ask ?? []).flatMap((a) => a.ids), ...(s?.attempted ?? [])]);
    const shelf = fixShelfOf(cfg, ledger, runs, undefined, undefined, null, rulingsOn(ledger, rulings));
    const held = heldIdsIn(ledger, shelf);
    const heldIds = new Set(held.map((h) => h.defect.id));
    const awaiting = held.filter((h) => !settled.has(h.defect.id));
    const unread = (unreadOf.get(ledger.area) ?? []).filter((d) => !heldIds.has(d.id) && !settled.has(d.id));
    if (awaiting.length || unread.length) out.set(ledger.area, { ledger, awaiting, unread });
  }
  return out;
};
