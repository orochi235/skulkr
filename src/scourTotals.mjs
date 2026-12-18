/**
 * Defect counts over several ledgers, each defect counted once. A split or a carry copies a defect, closed ones too,
 * into its receiver while the donor's ledger keeps it, so summing the ledgers counts it in each (weasel's 7,678 defects
 * read as 7,968, blits' 4,647 as 5,873, 2026-12-18). Copies share their claim word for word.
 */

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

/** Each area's `lifetime` by area: the distinct defects its ledgers among `ledgers` hold, its own and those set aside
 *  by a split or a fresh delve. */
export const lifetimesIn = (ledgers) => {
  const held = new Map();
  for (const l of ledgers) {
    if (!held.has(l.area)) held.set(l.area, new Set());
    for (const d of l.defects ?? []) held.get(l.area).add(keyOf(l, d));
  }
  return new Map([...held].map(([area, keys]) => [area, keys.size]));
};

/** `ledgers` with each area's own given its `lifetime`. */
export const withLifetimes = (ledgers) => {
  const of = lifetimesIn(ledgers);
  return ledgers.map((l) => (l.id === l.area ? { ...l, lifetime: of.get(l.area) } : l));
};
