/**
 * A local model's replies made into leads (`skulkr scour scan`): each finding's citation checked against the area, then
 * findings of different passes that say the same thing joined. It leans toward keeping two apart: a duplicate costs a
 * little verification, where a wrong join hides a bug.
 */
import { parseFindings, severityOf } from './findings.mjs';
import { resolvedFile } from './scourFixPlan.mjs';

/** How far apart two passes may place one bug. */
const LINES_APART = 10;
/** The share of the shorter claim's words the other must hold. */
const WORDS_SHARED = 0.4;

const STOP = new Set(['and', 'are', 'but', 'can', 'does', 'for', 'from', 'has', 'have', 'into', 'its', 'not', 'that', 'the', 'then', 'this', 'was', 'when', 'where', 'which', 'while', 'will', 'with']);
const SEVERITIES = ['low', 'medium', 'high'];

const lineIn = (where) => Number((/[:#]\s*L?(\d+)/.exec(where) ?? /\blines?\s+(\d+)/i.exec(where))?.[1] ?? 0);

/**
 * The findings of a reply, `{ kept, dropped }`: a kept one cites one of `files` and a line it has (`linesOf(file)`), and
 * carries that `file` and `line`; a dropped one says `why`.
 */
export const checkedFindings = (text, { files, linesOf }) => {
  const kept = [];
  const dropped = [];
  for (const { claim, where, body } of parseFindings(text)) {
    const plain = where.replace(/[`*]/g, '').replace(/#L?(?=\d)/, ':').replace(/,(?=\s|$)/g, '');
    const file = resolvedFile(plain, files);
    const line = lineIn(plain);
    const why = !file || !files.includes(file) ? 'cites no file of the area'
      : !line ? 'cites no line'
        : line > linesOf(file) ? `${file} has ${linesOf(file)} lines, not ${line}` : null;
    if (why) dropped.push({ claim, where, why });
    else kept.push({ claim, where, body, severity: severityOf({ body }), file, line });
  }
  return { kept, dropped };
};

const wordsOf = (claim) => new Set(claim.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter((w) => w.length > 2 && !STOP.has(w)));

/** The share of the shorter claim's words that both hold; 1 for one claim worded the same. */
const likeness = (a, b) => {
  if (a === b) return 1;
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const least = Math.min(x.size, y.size);
  return least ? [...x].filter((w) => y.has(w)).length / least : 0;
};

const worst = (findings) => findings.map((f) => f.severity).sort((a, b) => SEVERITIES.indexOf(b) - SEVERITIES.indexOf(a))[0];

/**
 * Passes' findings (`[{ pass, findings }]`) as leads `L1`… in file and line order. Findings of different passes join when
 * they cite one file within {@link LINES_APART} lines and their claims are alike, the likeliest pairs first. A lead is
 * its fullest finding, at the highest severity any gave, with the `passes` that found it and every claim as worded.
 */
export const mergeLeads = (passes) => {
  const groups = [];
  for (const { pass, findings } of passes) {
    const pairs = findings.flatMap((f, i) => groups.map((g) => ({ i, g, like: f.file === g[0].f.file && Math.abs(f.line - g[0].f.line) <= LINES_APART ? likeness(f.claim, g[0].f.claim) : 0 })))
      .filter((p) => p.like >= WORDS_SHARED).sort((a, b) => b.like - a.like);
    const placed = new Set();
    const joined = new Set();
    for (const { i, g } of pairs) {
      if (placed.has(i) || joined.has(g)) continue;
      g.push({ pass, f: findings[i] });
      placed.add(i);
      joined.add(g);
    }
    findings.forEach((f, i) => { if (!placed.has(i)) groups.push([{ pass, f }]); });
  }
  return groups.map((g) => {
    const all = g.map((m) => m.f);
    const fullest = all.reduce((best, f) => (f.body.length > best.body.length ? f : best));
    return { ...fullest, severity: worst(all), passes: g.map((m) => m.pass), claims: [...new Set(all.map((f) => f.claim))] };
  }).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line)).map((lead, i) => ({ id: `L${i + 1}`, ...lead }));
};
