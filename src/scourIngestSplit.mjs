/**
 * Ingesting a report written for an area scour has cut (docs/scour.md "Ingest"): its findings dealt to the parts by the
 * file each cites, so every part takes the review as one occasion, with only its own findings.
 */
import { resolvedFile } from './scourFixPlan.mjs';

const HEADING = /^#{2,6} /;
const PATH_TOKEN = /[\w@.\-/]*[\w-]\.[a-z0-9]+(?=[#:)`\s,;]|$)/gi;

/** The repository files `section` cites, in order, each resolved against `known` (`resolvedFile`); and whether it cites
 *  a path at all, known or not. */
const citedIn = (section, known) => {
  const tokens = section.match(PATH_TOKEN) ?? [];
  const files = tokens.map((t) => resolvedFile(t, known)).filter((f) => f && known.includes(f));
  return { files, pathlike: tokens.some((t) => t.includes('/')) };
};

/**
 * `text` dealt to `parts` (`{ id, files }`): a Map of part id to its report, `empty`, the parts given no finding, and `leftOut`, each finding section that
 * cites a path no part holds. A section (from a `##`–`######` heading to the next) goes to the part holding the first
 * file it cites; a section citing no path, like the text before the first heading, goes to every part, so each keeps the
 * report's scope, pass ledger and stop reason. A part with no finding of its own still takes the report: the review
 * read its files and found nothing there.
 */
export const splitReportOf = (text, parent, parts) => {
  const known = parts.flatMap((p) => p.files);
  const owner = new Map(parts.flatMap((p) => p.files.map((f) => [f, p.id])));
  const sections = [];
  for (const line of text.split('\n')) {
    if (HEADING.test(line) || !sections.length) sections.push([line]);
    else sections.at(-1).push(line);
  }
  const dealt = sections.map((lines, i) => {
    const body = lines.join('\n');
    if (i === 0 && !HEADING.test(lines[0])) return { body, to: null };
    const { files, pathlike } = citedIn(body, known);
    return { body, to: files.length ? owner.get(files[0]) : pathlike ? 'left out' : null };
  });
  const note = `\n> Dealt by skulkr from a review of \`${parent}\`: the findings below are those in this part's files.\n`;
  const reports = new Map(parts.map((p) => {
    const mine = dealt.filter((s) => s.to === null || s.to === p.id).map((s) => s.body);
    const [head, ...rest] = mine;
    const titled = /^# /.test(head ?? '') ? [head.replace(/\n|$/, `\n${note}`), ...rest] : [note, ...mine];
    return [p.id, titled.join('\n')];
  }));
  const empty = new Set(parts.map((p) => p.id).filter((id) => !dealt.some((s) => s.to === id)));
  return { reports, empty, leftOut: dealt.filter((s) => s.to === 'left out').map((s) => s.body.split('\n')[0]) };
};
