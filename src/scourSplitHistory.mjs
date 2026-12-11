/**
 * Splits as History rows (docs/scour.md "Subareas"): each recorded split line, and for a split from before splits
 * recorded one, a row read back from its parts' ledgers, which carry their parent's id and commit (`carried`).
 */

const numberOf = (id) => Number(String(id).slice(1)) || 0;

/**
 * What split or carry `row` moved into each of its parts, read back from `ledgers` for a line recorded before lines
 * carried it: each part's defects carried from the row's area at its commit, and its files: a split's part's own
 * ledger's, and for a carry those of the donor's ledger the part's own ledger lists (none where that ledger predates the
 * carry). Whether the donor retired is known
 * where its ledger at that commit still stands (kept) or only its set-aside one does (retired).
 * Several carries from one donor ledger share its commit: `taken` counts, by part, the defects earlier ones took, and a
 * one-part row takes its `defects` next, since each carry numbers its defects after the receiver's highest. A row of
 * several parts, whose split among them the line does not say, takes all that are left.
 */
export const movesOf = (row, ledgers, taken = new Map()) => {
  const donor = ledgers.find(([, l]) => l.area === row.area && l.commit === row.commit)?.[1];
  const donorFiles = new Set(donor?.files ?? []);
  const parts = row.parts ?? [];
  const moves = parts.map((part) => {
    const all = ledgers.filter(([, l]) => l.area === part).flatMap(([, l]) => l.defects
      .filter((d) => d.carried?.area === row.area && d.carried.commit === row.commit)
      .map((d) => ({ from: d.carried.id, to: d.id })))
      .sort((a, b) => numberOf(a.to) - numberOf(b.to));
    const skip = taken.get(part) ?? 0;
    const defects = all.slice(skip, parts.length === 1 && row.defects !== undefined ? skip + row.defects : undefined);
    taken.set(part, skip + defects.length);
    const own = ledgers.find(([id, l]) => id === part && l.area === part)?.[1];
    const files = row.moved ? (own?.files ?? []).filter((f) => donorFiles.has(f)) : own?.files ?? [];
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
  const rows = [...splits, ...[...derived.values()].map((r) => ({ ...r, parts: r.parts.sort() }))];
  // Read back oldest first, so each carry from one donor ledger takes the defects it numbered before the next.
  const takenBy = new Map();
  const read = new Map([...rows].sort((a, b) => ((a.ended ?? '') < (b.ended ?? '') ? -1 : 1)).filter((r) => !r.moves).map((r) => {
    const key = `${r.area}@${r.commit}`;
    if (!takenBy.has(key)) takenBy.set(key, new Map());
    return [r, { ...r, ...movesOf(r, ledgers, takenBy.get(key)), movesDerived: true }];
  }));
  return rows.map((r) => read.get(r) ?? r);
};

/**
 * `rows` with each split's or carry's moves given `fileLines` where they list files but no line counts (a line from
 * before lines were recorded, or one read back): each file's lines at the row's `commit`, the donor's ledger's, all
 * read in one batch by `linesOf` (`linesByBlobIn` under the repository's root). Rows unchanged where that read fails.
 * @param {readonly any[]} rows
 * @param {(specs: string[]) => Map<string, number>} linesOf
 */
export const withFileLinesIn = (rows, linesOf) => {
  const lacking = (r) => r.kind === 'split' && r.commit && (r.moves ?? []).some((m) => m.files?.length && !m.fileLines);
  const specs = [...new Set(rows.filter(lacking).flatMap((r) => r.moves.flatMap((m) => (m.fileLines ? [] : (m.files ?? []).map((f) => `${r.commit}:${f}`)))))];
  if (!specs.length) return rows;
  let got;
  try { got = linesOf(specs); } catch { return rows; }
  return rows.map((r) => (!lacking(r) ? r : {
    ...r,
    moves: r.moves.map((m) => (m.fileLines || !m.files?.length ? m : { ...m, fileLines: Object.fromEntries(m.files.map((f) => [f, got.get(`${r.commit}:${f}`) ?? 0])) })),
  }));
};
