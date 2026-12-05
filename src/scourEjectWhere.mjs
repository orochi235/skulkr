/**
 * Which of a batch's fix commits a red log's errors point at, read from git rather than run (docs/scour.md "Ejecting",
 * Mike 2026-12-04: "you can't look at diffs? bisect is a terrible way to do it if every step is a full run"). An error
 * naming `path(line,col)` or `path:line:col` is laid at the commit that last wrote that line on the batch's tip; one
 * whose line no batch commit wrote, as when a type changed elsewhere, at the commits whose diffs add or remove a name
 * the error quotes.
 */

const SOURCE = String.raw`((?:[\w.@-]+\/)*[\w.@-]+\.(?:[cm]?[jt]sx?|vue|svelte|css|less))`;
/** tsc's `path(line,col): error TS…: message` and a linter's `path:line:col message`. */
const WHERE = new RegExp(String.raw`(?:^|[\s'"(])${SOURCE}(?:\((\d+),\d+\)|:(\d+):\d+)\s*:?\s*(.*)$`, 'gm');

/** Words a quoted type is made of that name nothing a commit could have changed. */
const PLAIN = new Set([
  'readonly', 'string', 'number', 'boolean', 'bigint', 'symbol', 'object', 'undefined', 'null', 'unknown', 'any',
  'never', 'void', 'true', 'false', 'typeof', 'keyof', 'extends', 'infer', 'Array', 'ReadonlyArray', 'Record',
  'Partial', 'Readonly', 'Pick', 'Omit', 'Promise', 'Map', 'Set', 'Function', 'id', 'kind', 'data', 'parent',
]);

/** Each error in `text`: `{ path, line, names }`, `names` the identifiers its message quotes. */
export const errorsIn = (text) => [...new Map([...String(text).matchAll(WHERE)].map((m) => [`${m[1]}:${m[2] ?? m[3]}`, m])).values()].map((m) => ({
  path: m[1],
  line: Number(m[2] ?? m[3]),
  names: [...new Set([...m[4].matchAll(/['`"]([^'`"]+)['`"]/g)].flatMap((q) => q[1].match(/[A-Za-z_$][\w$]*/g) ?? []))]
    .filter((n) => n.length > 2 && !PLAIN.has(n)),
}));

/**
 * The commits among `commits` that the errors in `text` point at, most pointed at first, as `git` reads `tip`: by the
 * line each names, else by the names it quotes. Empty when the errors name nothing a batch commit wrote.
 */
export const commitsNamedIn = (git, tip, commits, text) => {
  const ours = new Map(commits.map((c) => [c.sha, c]));
  const votes = new Map();
  const vote = (sha) => votes.set(sha, (votes.get(sha) ?? 0) + 1);
  const unplaced = [];
  for (const e of errorsIn(text)) {
    let sha = null;
    try {
      sha = git('blame', '--porcelain', '-L', `${e.line},${e.line}`, tip, '--', e.path).split(' ')[0];
    } catch { /* not a path in the tree */ }
    if (sha && ours.has(sha)) vote(sha);
    else unplaced.push(e);
  }
  const names = [...new Set(unplaced.flatMap((e) => e.names))];
  if (names.length) {
    const word = new RegExp(String.raw`^[+-](?![+-]).*\b(?:${names.map((n) => n.replace(/\$/g, '\\$')).join('|')})\b`, 'm');
    for (const c of commits) {
      if (word.test(git('show', '--format=', '--unified=0', c.sha))) vote(c.sha);
    }
  }
  return [...votes].sort((a, b) => b[1] - a[1]).map(([sha]) => ours.get(sha));
};
