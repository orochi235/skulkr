/**
 * Where a file a ledger lists went once it is gone (docs/scour.md "Carry"): the commit that deleted it either renamed
 * it, or split it into files that commit added or changed, which share its lines. A defect's `where` picks one of those
 * by the symbol or the line it names.
 */
import { execFileSync } from 'node:child_process';
import { textsIn } from './gitTexts.mjs';

/** The most renames or splits followed from one file. */
const HOPS = 4;
/** The fewest of a gone file's lines a file must share to count as taking its code. */
const SHARED = 3;
/** How many lines either side of a `where` line help find where it went. */
const NEAR = 5;

/** Lines worth matching on: long enough to say something, and not an import, which a split copies into every part. */
const telling = (line) => line.length >= 8 && !/^(import\b|export \* from|export \{[^}]*\} from|\} from )/.test(line);

/** `{ line, symbol }` from a `where` like `src/a.ts:12 (Zone)`, either absent when it names none. */
export const whereParts = (where) => ({
  line: Number(/:(\d+)/.exec(String(where))?.[1]) || null,
  symbol: /\((\w+)\)/.exec(String(where))?.[1] ?? null,
});

/** Of `files` (`[path, text]`), the one `where` names in `old`, the gone file's text: by a declaration of its symbol,
 *  then by its line's text and the lines around it, else the first. */
export const pickFor = (files, old, where) => {
  if (!files.length) return undefined;
  const { line, symbol } = whereParts(where);
  if (symbol) {
    const declares = new RegExp(`\\b(function|const|let|var|class|interface|type|enum)\\s+${symbol}\\b`);
    const hit = files.find(([, text]) => declares.test(text));
    if (hit) return hit[0];
  }
  if (!line) return files[0][0];
  // The named line and its neighbors: a renamed symbol still carries most of the lines around it.
  const near = old.split('\n').slice(Math.max(0, line - 1 - NEAR), line + NEAR).map((l) => l.trim()).filter(telling);
  const said = old.split('\n')[line - 1]?.trim() ?? '';
  const score = (text) => {
    const has = new Set(text.split('\n').map((l) => l.trim()));
    return (telling(said) && has.has(said) ? NEAR * 2 : 0) + near.filter((l) => has.has(l)).length;
  };
  const best = files.map(([path, text]) => [path, score(text)]).reduce((a, b) => (b[1] > a[1] ? b : a));
  return best[1] > 0 ? best[0] : files[0][0];
};

/** What each file of `diff`, a `git diff --unified=0` with `b/` prefixes, gained: its added lines as one text, by path. */
export const addedIn = (diff) => new Map(diff.split(/^(?=diff --git )/m).flatMap((section) => {
  const lines = section.split('\n');
  const path = lines.find((l) => l.startsWith('+++ b/'))?.slice(6).replace(/\t$/, '');
  return path ? [[path, lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1)).join('\n')]] : [];
}));

/** Of `candidates` (`[path, text]`), those sharing at least `SHARED` of `old`'s telling lines, most shared first. */
export const takersOf = (old, candidates) => {
  const lines = new Set(old.split('\n').map((l) => l.trim()).filter(telling));
  return candidates
    .map(([path, text]) => [path, text.split('\n').filter((l) => lines.has(l.trim())).length])
    .filter(([, n]) => n >= SHARED)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([path]) => path);
};

/**
 * Successors of the files a ledger frozen at `from` lists, read from `root`'s history up to `to`: `filesOf(file)` the
 * files at `to` that took a gone file's code (none for a file still there), `fileFor(file, where)` the one of them a
 * defect's `where` names. Answers are cached; git is read only for a file that is gone, a commit's files in one call each
 * way: a process per file was 800 for one carry scan, which held a drain's first delve for minutes on a loaded machine.
 */
export const successorsFor = (root, from, to) => {
  const git = (args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
  const textAt = (commit, file) => { try { return git(['show', `${commit}:${file}`]); } catch { return null; } };
  const nowText = new Map();
  const now = (file) => {
    if (!nowText.has(file)) nowText.set(file, textAt(to, file));
    return nowText.get(file);
  };
  /** Reads `files` at `to` ahead of `now`, in one call. */
  const readNow = (files) => {
    const ask = files.filter((f) => !nowText.has(f));
    if (!ask.length) return;
    const texts = textsIn(root, ask.map((f) => `${to}:${f}`));
    for (const f of ask) nowText.set(f, texts.get(`${to}:${f}`) ?? null);
  };
  /** The files the commit deleting `file` (after `since`) moved its code to, or none found. */
  const stepOf = (file, since) => {
    const [c] = git(['log', '--format=%H', '--diff-filter=D', '--no-renames', `${since}..${to}`, '--', file]).split('\n').filter(Boolean);
    if (!c) return { commit: null, files: [] };
    const status = git(['diff-tree', '-r', '-M', '--name-status', `${c}^`, c]).split('\n').filter(Boolean).map((l) => l.split('\t'));
    const renamed = status.find(([s, a]) => s.startsWith('R') && a === file);
    if (renamed) return { commit: c, files: [renamed[2]] };
    const old = textAt(`${c}^`, file) ?? '';
    // A changed file is scored by what that commit added to it, so an importer whose import lines alone changed shares nothing.
    const gained = status.some(([st]) => st === 'M') ? addedIn(git(['diff', '--unified=0', '--no-renames', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', '--diff-filter=M', `${c}^`, c])) : new Map();
    const fresh = status.flatMap(([st, a]) => (st === 'A' ? [`${c}:${a}`] : []));
    const texts = fresh.length ? textsIn(root, fresh) : new Map();
    const candidates = status.flatMap(([st, a]) => (st === 'A' ? [[a, texts.get(`${c}:${a}`) ?? '']] : st === 'M' ? [[a, gained.get(a) ?? '']] : []));
    return { commit: c, files: takersOf(old, candidates) };
  };
  const found = new Map();
  const filesOf = (file) => {
    if (found.has(file)) return found.get(file);
    let out = [];
    if (now(file) === null) {
      let front = [[file, from]];
      for (let hop = 0; hop < HOPS && front.length; hop++) {
        front = front.flatMap(([f, since]) => {
          const { commit, files } = stepOf(f, since);
          readNow(files);
          return files.flatMap((g) => (now(g) !== null ? (out.push(g), []) : [[g, commit]]));
        });
      }
      out = [...new Set(out)];
    }
    found.set(file, out);
    return out;
  };
  const oldText = new Map();
  const fileFor = (file, where) => {
    if (!oldText.has(file)) oldText.set(file, textAt(from, file) ?? '');
    return pickFor(filesOf(file).map((f) => [f, now(f)]), oldText.get(file), where);
  };
  return { filesOf, fileFor };
};
