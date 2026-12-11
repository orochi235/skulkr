/**
 * Splits as History rows (docs/scour.md "Subareas"): each recorded split line, and for a split from before splits
 * recorded one, a row read back from its parts' ledgers, which carry their parent's id and commit (`carried`).
 */

/**
 * What split or carry `row` moved into each of its parts, read back from `ledgers` for a line recorded before lines
 * carried it: each part's defects carried from the row's area at its commit, and for a carry, the files of the donor's
 * ledger the part's own ledger lists (none where that ledger predates the carry). Whether the donor retired is known
 * where its ledger at that commit still stands (kept) or only its set-aside one does (retired).
 */
export const movesOf = (row, ledgers) => {
  const donor = ledgers.find(([, l]) => l.area === row.area && l.commit === row.commit)?.[1];
  const donorFiles = new Set(donor?.files ?? []);
  const moves = (row.parts ?? []).map((part) => {
    const defects = ledgers.filter(([, l]) => l.area === part).flatMap(([, l]) => l.defects
      .filter((d) => d.carried?.area === row.area && d.carried.commit === row.commit)
      .map((d) => ({ from: d.carried.id, to: d.id })));
    const own = ledgers.find(([id, l]) => id === part && l.area === part)?.[1];
    const files = row.moved ? (own?.files ?? []).filter((f) => donorFiles.has(f)) : [];
    return { to: part, ...(files.length ? { files } : {}), defects };
  });
  const kept = ledgers.some(([id, l]) => id === row.area && l.commit === row.commit);
  const retired = !row.moved || (kept ? false : donor ? true : undefined);
  return { moves, ...(retired === undefined ? {} : { retired }) };
};

/**
 * Every split over `ledgers` (`[id, ledger]` pairs): `recorded` lines (`recordedLinesOf`'s) of kind `split`, then one row
 * per parent and commit the parts carry that no line covers, when its first part's ledger was made (`bornAt(id)`). Each
 * carries its `moves`, read back (`movesOf`, marked `movesDerived`) where its line holds none.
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
  return [...splits, ...[...derived.values()].map((r) => ({ ...r, parts: r.parts.sort() }))]
    .map((r) => (r.moves ? r : { ...r, ...movesOf(r, ledgers), movesDerived: true }));
};
