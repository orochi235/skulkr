/**
 * What waits on a person in a tenant's scour, as one list: a fix run's `question`, a design-sized defect the fix plan set
 * aside, a registry line whose status is `question` (each a defect whose served state is `question`, `defectState.mjs`),
 * and every defect triage put on its ask list that no ruling stands on, held or not. The Questions page and bare
 * `skulkr scour rule` both read it, and the Scour page's header counts it, so the three agree (docs/scour.md "Rulings").
 */

const numberOf = (id) => Number(id.replace(/^\D+/, '')) || 0;

/** The kind a defect waits as: why its state is `question`, else `asked` where only triage's ask holds it. */
const kindOf = (ledger, defect, entry) =>
  entry?.status === 'question' ? 'question'
    : ledger.fix?.ask?.includes(defect.id) && !entry?.ruled ? 'design-sized'
    : defect.registry?.status === 'question' ? 'registry'
    : 'asked';

/**
 * Each question in `list` (`ledgerListOf`'s), whole-area ledgers only, in the list's order and then by defect number:
 * `{ area, id, claim, where, kind, run, fixer, ask }`, `ask` the `{ why, date }` of `asks` (`askListIn`'s) naming it.
 */
export const questionsIn = (list, asks) => {
  const askOf = new Map(asks.flatMap((a) => a.ids.map((id) => [`${a.area} ${id}`, { why: a.why, date: a.date }])));
  return list.filter((l) => l.id === l.area).flatMap((ledger) => ledger.defects.flatMap((d) => {
    const state = ledger.states?.[d.id]?.state;
    const entry = ledger.fix?.statuses?.[d.id];
    const ask = askOf.get(`${ledger.area} ${d.id}`) ?? null;
    const waits = state === 'question' || (ask !== null && (state === 'open' || state === 'question') && !entry?.ruled);
    if (!waits) return [];
    const kind = kindOf(ledger, d, entry);
    return [{ area: ledger.area, id: d.id, claim: d.claim, where: d.where, kind, run: kind === 'question' ? entry.run ?? null : null, fixer: entry?.why ?? null, ask }];
  }).sort((a, b) => numberOf(a.id) - numberOf(b.id)));
};

/** `questionsIn`'s list as terminal lines, by area; `area`'s alone where given. */
export const questionLines = (all, area = /** @type {string | null} */ (null)) => {
  const questions = area === null ? all : all.filter((q) => q.area === area);
  if (!questions.length) return [area === null ? 'nothing awaits a ruling' : `${area}: nothing awaits a ruling`];
  const out = [];
  let heading = null;
  for (const q of questions) {
    if (q.area !== heading) out.push((heading = q.area));
    out.push(`  ${q.id}  ${q.kind}${q.run !== null ? ` (fix run ${q.run})` : ''}: ${q.claim}`, `    where: ${q.where}`);
    if (q.fixer) out.push(`    fixer: ${q.fixer}`);
    if (q.ask) out.push(`    triage asked: ${q.ask.why}`);
  }
  return out;
};
