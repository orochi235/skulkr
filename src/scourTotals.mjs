/**
 * Defect counts over several ledgers, each defect counted once. A split or a carry copies a defect, closed ones too,
 * into its receiver while the donor's ledger keeps it, so summing the ledgers counts it in each (weasel's 7,678 defects
 * read as 7,968, blits' 4,647 as 5,873, 2026-12-18). Copies share their claim word for word.
 */

import { closingVerdictOf } from './defectState.mjs';

const keyOf = (l, d) => String(d.claim ?? '').trim() || `${l.id}/${d.id}`;

/**
 * Over the listing's `ledgers` (`ledgerListOf`'s, set-aside ones included), `closed`: how many distinct defects stand
 * closed. A defect an area's own ledger holds is closed only where every such copy is; one only set-aside ledgers hold,
 * where any of them closed it.
 */
export const defectTotalsOf = (ledgers) => {
  const own = new Map();
  const aside = new Map();
  for (const l of ledgers) {
    const isOwn = l.id === l.area;
    const into = isOwn ? own : aside;
    for (const d of l.defects ?? []) {
      const key = keyOf(l, d);
      const closed = l.states?.[d.id]?.state === 'closed';
      const was = into.get(key);
      into.set(key, was === undefined ? closed : isOwn ? was && closed : was || closed);
    }
  }
  return { closed: [...new Map([...aside, ...own]).values()].filter(Boolean).length };
};

/** Each area's `fixedEver` by area: the distinct defects its ledgers among `ledgers`, its own and those set aside by a
 *  split or a fresh delve, hold as fixed (landed, or ruled or registered so), not closed any other way. Its own
 *  ledger's word stands for a defect both hold. */
export const fixedEverIn = (ledgers) => {
  const held = new Map();
  for (const l of ledgers) {
    if (!held.has(l.area)) held.set(l.area, { own: new Map(), aside: new Map() });
    const into = held.get(l.area)[l.id === l.area ? 'own' : 'aside'];
    for (const d of l.defects ?? []) {
      const key = keyOf(l, d);
      into.set(key, into.get(key) || closingVerdictOf(l.states?.[d.id]) === 'fixed');
    }
  }
  return new Map([...held].map(([area, { own, aside }]) => [area, [...new Map([...aside, ...own]).values()].filter(Boolean).length]));
};

/** `ledgers` with each area's own given its `fixedEver`. */
export const withFixedEver = (ledgers) => {
  const of = fixedEverIn(ledgers);
  return ledgers.map((l) => (l.id === l.area ? { ...l, fixedEver: of.get(l.area) } : l));
};

/**
 * The page header's buckets over the listing's own ledgers (a set-aside one's defects are its successor's already),
 * each defect in exactly one: `untriaged`, open and on `unread` (`<area> <id>` keys, triage has still to read it for a
 * shared cause); `questions`, waiting on a person, its state's word or on `asked` (the Questions page's list, which
 * holds the open defects triage asked about too); `open`, the rest open, waiting for a fix run, one cause's symptoms
 * (`fix.causes`) counting once; `ejected`, open after a
 * landing ejected its fix (`ejected` keys), ahead of unread; `fixing`, a fix run's now; `unlanded`, fixed on a branch
 * `main` does not hold yet. Closed ones are `defectTotalsOf`'s.
 */
export const defectBucketsOf = (ledgers, { unread = new Set(), ejected = new Set(), asked = new Set() } = {}) => {
  const out = { untriaged: 0, questions: 0, open: 0, ejected: 0, fixing: 0, unlanded: 0 };
  for (const l of ledgers) {
    if (l.id !== l.area) continue;
    const causeOf = new Map((l.fix?.causes ?? []).flatMap((c) => c.ids.map((id) => [id, c.id])));
    const counted = new Set();
    for (const d of l.defects ?? []) {
      const state = l.states?.[d.id]?.state;
      const key = `${l.area} ${d.id}`;
      if (state === 'question' || (state === 'open' && asked.has(key))) out.questions += 1;
      else if (state === 'fixing') out.fixing += 1;
      else if (state === 'fixed' || state === 'landing') out.unlanded += 1;
      else if (state === 'open') {
        const bucket = ejected.has(key) ? 'ejected' : unread.has(key) ? 'untriaged' : 'open';
        const cause = causeOf.get(d.id);
        if (bucket === 'open' && cause) {
          if (counted.has(cause)) continue;
          counted.add(cause);
        }
        out[bucket] += 1;
      }
    }
  }
  return out;
};
