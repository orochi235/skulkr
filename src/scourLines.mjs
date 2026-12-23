/** How many lines a scour ledger's area holds at its frozen commit: README "Scour", "Per thousand lines". */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ledgerDirOf } from './ledger.mjs';

/** Every line of a file's bytes, blanks and comments too. */
export const rawLinesOf = (path, body) => {
  let lines = 0;
  for (let i = 0; i < body.length; i++) if (body[i] === 10) lines += 1;
  return body.length > 0 && body[body.length - 1] !== 10 ? lines + 1 : lines;
};

/** Each of `files`' lines at `commit` in the repository at `root`, by `count` of its path and bytes (every line, unless
 *  given), read in one `git cat-file --batch`; a missing file is left out. */
export const linesByFileAt = (root, commit, files, count = rawLinesOf) => {
  const got = linesByBlobIn(root, files.map((f) => `${commit}:${f}`), count);
  return new Map(files.flatMap((f) => (got.has(`${commit}:${f}`) ? [[f, got.get(`${commit}:${f}`)]] : [])));
};

/** Each `<commit>:<path>` of `specs`' lines in the repository at `root`, by `count` as `linesByFileAt` takes it, read in one `git cat-file --batch`; a missing
 *  one is left out. */
export const linesByBlobIn = (root, specs, count = rawLinesOf) => {
  const counts = new Map();
  if (!specs.length) return counts;
  const out = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root, input: specs.map((s) => `${s}\n`).join(''), maxBuffer: 1 << 30,
  });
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
    if (type !== 'blob') continue;
    counts.set(spec, count(spec.slice(spec.indexOf(':') + 1), body));
  }
  return counts;
};

/** The lines of `files` at `commit` in the repository at `root`. */
export const linesAt = (root, commit, files) => [...linesByFileAt(root, commit, files).values()].reduce((a, b) => a + b, 0);

/**
 * The lines `ledger`'s area holds at its commit: the ledger's own `lines`, else the count kept beside it in
 * `lines.json`, else counted under `root` and kept there; undefined with no `root` to count in.
 */
export const ledgerLinesOf = (cfg, root, ledger, id = ledger.area) => {
  if (ledger.lines !== undefined) return ledger.lines;
  const path = join(ledgerDirOf(cfg, id), 'lines.json');
  if (existsSync(path)) {
    try {
      const kept = JSON.parse(readFileSync(path, 'utf8'));
      if (kept.commit === ledger.commit && kept.files === ledger.files.length) return kept.lines;
    } catch { /* counted again below */ }
  }
  if (!root) return undefined;
  let lines;
  try {
    lines = linesAt(root, ledger.commit, ledger.files);
  } catch {
    return undefined;
  }
  writeFileSync(path, `${JSON.stringify({ commit: ledger.commit, files: ledger.files.length, lines })}\n`);
  return lines;
};

/** `n` per thousand of `lines`; null where either is missing. */
export const perKloc = (n, lines) => (n === null || n === undefined || !lines ? null : (n * 1000) / lines);
