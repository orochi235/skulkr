/**
 * A tenant's defect totals for the Scour page's header, each defect counted once. A split or a carry copies a defect,
 * closed ones too, into its receiver while the donor's ledger keeps it, so summing the ledgers counts it in each
 * (weasel's 7,678 defects read as 7,968, blits' 4,647 as 5,873, 2026-12-18). Copies share their claim word for word.
 */

/**
 * Over the listing's `ledgers` (`ledgerListOf`'s, set-aside ones included): `found`, every distinct defect any pass or
 * import has found, and `closed`, those that stand closed. A defect an area's own ledger holds stands as it does there,
 * closed only where every such copy is; one only set-aside ledgers hold, closed where any of them closed it.
 */
export const defectTotalsOf = (ledgers) => {
  const own = new Map();
  const aside = new Map();
  for (const l of ledgers) {
    const isOwn = l.id === l.area;
    const into = isOwn ? own : aside;
    for (const d of l.defects ?? []) {
      const key = String(d.claim ?? '').trim() || `${l.id}/${d.id}`;
      const closed = l.states?.[d.id]?.state === 'closed';
      const was = into.get(key);
      into.set(key, was === undefined ? closed : isOwn ? was && closed : was || closed);
    }
  }
  const all = new Map([...aside, ...own]);
  return { found: all.size, closed: [...all.values()].filter(Boolean).length };
};
