/**
 * `skulkr loc`: a project's lines by area, split into blank, comment, and code, ported from schema-engine's
 * `tools/loc.py` (Mike, 2026-12-15). Every other line count in skulkr (`scourLines.mjs`, the partition's `maxLines`)
 * counts raw lines, blank and comment ones included; this reports what share of them is code. Reports; writes nothing.
 *
 * A comment-only line counts as comment; a line holding code and a trailing comment counts as code, and as `trail`
 * besides. A Python docstring is prose, so it counts as comment (`docstring`, a subtotal of it). The C-style lexer
 * tracks strings and template literals, so a `//` in a URL is no comment, but not regex literals: a `//` inside one
 * still reads as a comment, which would take the parser state this deliberately does without.
 */
import { execFileSync } from 'node:child_process';
import { extname } from 'node:path';
import { partitionAt } from './partition.mjs';
import { scourAreasAt } from './scourAreas.mjs';

const C_STYLE = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.css', '.scss', '.jsonc', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs']);
const HASH_STYLE = new Set(['.yaml', '.yml', '.toml', '.sh', '.bash', '.zsh', '.cfg', '.ini', '.rb']);
const MARKDOWN = new Set(['.md', '.markdown', '.mdx']);

/** @typedef {{ files: number, total: number, blank: number, comment: number, docstring: number, trail: number, code: number }} Counts */

/** @returns {Counts} */
export const zeroCounts = () => ({ files: 0, total: 0, blank: 0, comment: 0, docstring: 0, trail: 0, code: 0 });

/** `into` with `c` added, field by field. */
const addInto = (into, c) => {
  for (const k of Object.keys(into)) into[k] += c[k];
  return into;
};

const finish = (total, blank, comment, trail, docstring = 0) =>
  ({ files: 1, total, blank, comment: comment + docstring, docstring, trail, code: total - blank - comment - docstring });

/** Lines as `splitlines` gives them: no empty last line after a final newline. */
const linesOf = (text) => {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length && lines.at(-1) === '') lines.pop();
  return lines;
};

const isBlank = (line) => !line.trim();

/** `//`- and `/*`-commented languages, tracking strings and template literals across lines. */
export const countCStyle = (text) => {
  const lines = linesOf(text);
  let blank = 0;
  let commentOnly = 0;
  let trail = 0;
  let inBlock = false;
  let inTemplate = false;
  for (const line of lines) {
    if (isBlank(line)) {
      blank += 1;
      continue;
    }
    let hasCode = false;
    let hasComment = false;
    let quote = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const pair = line.slice(i, i + 2);
      if (inBlock) {
        hasComment = true;
        if (pair === '*/') { inBlock = false; i += 1; }
      } else if (inTemplate) {
        hasCode = true;
        if (ch === '\\') i += 1;
        else if (ch === '`') inTemplate = false;
      } else if (quote) {
        hasCode = true;
        if (ch === '\\') i += 1;
        else if (ch === quote) quote = '';
      } else if (pair === '//') {
        hasComment = true;
        break;
      } else if (pair === '/*') {
        hasComment = true;
        inBlock = true;
        i += 1;
      } else if (ch === "'" || ch === '"') {
        hasCode = true;
        quote = ch;
      } else if (ch === '`') {
        hasCode = true;
        inTemplate = true;
      } else if (!/\s/.test(ch)) {
        hasCode = true;
      }
    }
    if (hasComment && !hasCode) commentOnly += 1;
    else if (hasComment) trail += 1;
  }
  return finish(lines.length, blank, commentOnly, trail);
};

/** `#`-commented languages; YAML starts a comment only at a line's start or after whitespace, so `a#b` is a value. */
export const countHashStyle = (text) => {
  const lines = linesOf(text);
  let blank = 0;
  let commentOnly = 0;
  let trail = 0;
  for (const line of lines) {
    if (isBlank(line)) {
      blank += 1;
      continue;
    }
    let hasCode = false;
    let hasComment = false;
    let quote = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote) {
        hasCode = true;
        if (ch === quote) quote = '';
      } else if (ch === "'" || ch === '"') {
        hasCode = true;
        quote = ch;
      } else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
        hasComment = true;
        break;
      } else if (!/\s/.test(ch)) {
        hasCode = true;
      }
    }
    if (hasComment && !hasCode) commentOnly += 1;
    else if (hasComment) trail += 1;
  }
  return finish(lines.length, blank, commentOnly, trail);
};

/**
 * Python, by its `#` comments and its docstrings: a triple-quoted string opening a statement (nothing before it on
 * its line but indentation) counts as prose. `loc.py` reads them from Python's tokenizer and also discounts wrapped
 * parameter lines through the AST; with neither here, a triple-quoted string assigned on a later line of a wrapped
 * expression is still code, and no signature line is discounted.
 */
export const countPython = (text) => {
  const lines = linesOf(text);
  let blank = 0;
  let commentOnly = 0;
  let trail = 0;
  let doc = 0;
  let inDoc = '';
  for (const line of lines) {
    if (isBlank(line)) {
      blank += 1;
      continue;
    }
    const s = line.trim();
    if (inDoc) {
      doc += 1;
      if (s.includes(inDoc)) inDoc = '';
      continue;
    }
    const opener = /^[rRbBuUfF]{0,2}("""|''')/.exec(s);
    if (opener) {
      doc += 1;
      if (!s.slice(opener[0].length).includes(opener[1])) inDoc = opener[1];
      continue;
    }
    if (s.startsWith('#')) {
      commentOnly += 1;
      continue;
    }
    let quote = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote) {
        if (ch === '\\') i += 1;
        else if (ch === quote) quote = '';
      } else if (ch === "'" || ch === '"') quote = ch;
      else if (ch === '#') { trail += 1; break; }
    }
  }
  return finish(lines.length, blank, commentOnly, trail, doc);
};

/** Markdown: `<!-- -->` comments, blank lines, and the rest as content. */
export const countMarkdown = (text) => {
  const lines = linesOf(text);
  let blank = 0;
  let commentOnly = 0;
  let inComment = false;
  for (const line of lines) {
    const s = line.trim();
    if (!s) { blank += 1; continue; }
    if (inComment) {
      commentOnly += 1;
      if (s.includes('-->')) inComment = false;
      continue;
    }
    if (s.startsWith('<!--')) {
      commentOnly += 1;
      if (!s.slice(4).includes('-->')) inComment = true;
    }
  }
  return finish(lines.length, blank, commentOnly, 0);
};

const countPlain = (text) => {
  const lines = linesOf(text);
  return finish(lines.length, lines.filter(isBlank).length, 0, 0);
};

/** The language bucket `path` counts in. */
export const languageOf = (path) => {
  const ext = extname(path).toLowerCase();
  if (ext === '.py') return 'python';
  if (ext === '.css' || ext === '.scss') return 'css';
  if (C_STYLE.has(ext)) return ext === '.jsonc' ? 'data/text' : 'typescript/js';
  if (MARKDOWN.has(ext)) return 'markdown';
  if (HASH_STYLE.has(ext)) return 'yaml/config';
  return 'data/text';
};

/** `text`, the contents of `path`, counted by its language. */
export const countFile = (path, text) => {
  const ext = extname(path).toLowerCase();
  if (ext === '.py') return countPython(text);
  if (C_STYLE.has(ext)) return countCStyle(text);
  if (MARKDOWN.has(ext)) return countMarkdown(text);
  if (HASH_STYLE.has(ext)) return countHashStyle(text);
  return countPlain(text);
};

/** Each `<commit>:<path>` of `specs`' text, read in one `git cat-file --batch`; a missing or non-blob one is left out,
 *  and so is a binary one (a NUL in its first 8 KB). */
const textsIn = (root, specs) => {
  const texts = new Map();
  if (!specs.length) return texts;
  const out = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: specs.map((s) => `${s}\n`).join(''), maxBuffer: 1 << 30 });
  let at = 0;
  for (const spec of specs) {
    const eol = out.indexOf(10, at);
    const header = out.subarray(at, eol).toString();
    at = eol + 1;
    if (header.endsWith(' missing')) continue;
    const [, type, sizeText] = header.split(' ');
    const size = Number(sizeText);
    const body = out.subarray(at, at + size);
    at += size + 1;
    if (type !== 'blob' || body.subarray(0, 8192).includes(0)) continue;
    texts.set(spec, body.toString('utf8'));
  }
  return texts;
};

/** The groupings `locOf` takes. */
export const LOC_BY = ['area', 'partition', 'language', 'file'];

/**
 * The lines of the project at `ref` (`main` by default), by `by`: `area`, its scour areas (`scourAreasAt`, subareas
 * cut); `partition`, its round areas; `language`; or `file`. Only the files the partition takes as source count, as
 * every other skulkr line count does. `prefix` keeps only areas whose id starts with it. Answers
 * `{ by, ref, rows: [{ key, ...Counts }], total }`, rows largest first (by path for `file`).
 */
export const locOf = (cfg, root, { by = 'area', ref = cfg.git.main, prefix } = {}) => {
  if (!LOC_BY.includes(by)) throw new Error(`--by takes ${LOC_BY.join(', ')}, not ${by}`);
  const areas = (by === 'area' ? scourAreasAt(cfg, root, ref) : partitionAt(cfg, root, ref)).filter((a) => !prefix || a.id.startsWith(prefix));
  const files = areas.flatMap((a) => a.files.map((f) => ({ area: a.id, f })));
  const texts = textsIn(root, files.map(({ f }) => `${ref}:${f}`));
  const rows = new Map();
  const total = zeroCounts();
  for (const { area, f } of files) {
    const text = texts.get(`${ref}:${f}`);
    if (text === undefined) continue;
    const counts = countFile(f, text);
    const key = by === 'file' ? f : by === 'language' ? languageOf(f) : area;
    addInto(rows.get(key) ?? rows.set(key, zeroCounts()).get(key), counts);
    addInto(total, counts);
  }
  const list = [...rows].map(([key, c]) => ({ key, ...c }));
  list.sort(by === 'file' ? (x, y) => (x.key < y.key ? -1 : 1) : (x, y) => y.total - x.total || (x.key < y.key ? -1 : 1));
  return { by, ref, rows: list, total };
};

const COLUMNS = ['files', 'total', 'blank', 'comment', 'docstring', 'trail', 'code'];
const HEADINGS = { docstring: '(of doc)' };
const pct = (n, of) => `${((100 * n) / of).toFixed(1)}%`;

/** `report` (`locOf`'s) as a table, with the share of blank and comment lines below it. */
export const locTable = (report) => {
  const width = Math.max(report.by.length, 'TOTAL'.length, ...report.rows.map((r) => r.key.length));
  const widths = Object.fromEntries(COLUMNS.map((c) => [c, Math.max((HEADINGS[c] ?? c).length, 7)]));
  const row = (key, c) => `${key.padEnd(width)}  ${COLUMNS.map((k) => String(c[k]).padStart(widths[k])).join('  ')}`;
  const head = `${report.by.padEnd(width)}  ${COLUMNS.map((k) => (HEADINGS[k] ?? k).padStart(widths[k])).join('  ')}`;
  const out = [head, '-'.repeat(head.length), ...report.rows.map((r) => row(r.key, r)), '-'.repeat(head.length), row('TOTAL', report.total)];
  const t = report.total;
  if (t.total) {
    out.push('', `blank+comment ${t.blank + t.comment} (${pct(t.blank + t.comment, t.total)}) · of that, docstring ${t.docstring} · code ${t.code} (${pct(t.code, t.total)})`);
    out.push(`${t.trail} more lines carry a trailing comment beside code, and are counted as code.`);
  }
  return out.join('\n');
};

/** `skulkr loc [--by area|partition|language|file] [--prefix p] [--ref r] [--json]`. */
export const locCommand = (cfg, root, args) => {
  const valueOf = (flag) => { const i = args.indexOf(flag); return i === -1 ? undefined : args[i + 1]; };
  const report = locOf(cfg, root, { by: valueOf('--by') ?? 'area', ref: valueOf('--ref') ?? cfg.git.main, prefix: valueOf('--prefix') });
  console.log(args.includes('--json') ? JSON.stringify(report) : locTable(report));
};
