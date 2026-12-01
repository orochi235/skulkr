/**
 * Splits as History rows (docs/scour.md "Subareas"): each recorded split line, and for a split from before splits
 * recorded one, a row read back from its parts' ledgers, which carry their parent's id and commit (`carried`).
 */

/**
 * Every split over `ledgers` (`[id, ledger]` pairs): `recorded` lines (`recordedLinesOf`'s) of kind `split`, then one row
 * per parent and commit the parts carry that no line covers, when its first part's ledger was made (`bornAt(id)`).
 * @param {readonly [string, any][]} ledgers
 * @param {readonly any[]} recorded
 * @param {(id: string) => string | null} bornAt
 */
export const splitHistoryOf = (ledgers, recorded, bornAt) => {
  const splits = recorded.filter((r) => r.kind === 'split');
  const covered = new Set(splits.map((r) => `${r.area}@${r.commit}`));
  const derived = new Map();
  for (const [id, ledger] of ledgers) {
    const from = ledger.carried;
    // A part's own ledger, not one a fresh delve set aside as `<part>.<commit>`.
    if (!from?.area || ledger.area !== id) continue;
    const key = `${from.area}@${from.commit}`;
    if (covered.has(key)) continue;
    const row = derived.get(key) ?? { kind: 'split', ledger: from.area, area: from.area, commit: from.commit, parts: [], defects: 0, started: null, ended: null, usd: 0, derived: true };
    row.parts.push(id);
    row.defects += ledger.defects.filter((d) => d.carried).length;
    const born = bornAt(id);
    if (born && (!row.started || born < row.started)) row.started = row.ended = born;
    derived.set(key, row);
  }
  return [...splits, ...[...derived.values()].map((r) => ({ ...r, parts: r.parts.sort() }))];
};
