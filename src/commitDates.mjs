/** Commit dates by sha, read from git in one `git cat-file --batch` and kept: a commit's date never changes. */
import { execFileSync } from 'node:child_process';

const known = new Map();

/** Each of `shas` (full or abbreviated) that `root` holds as a commit, mapped to its committer date as ISO 8601. */
export const commitDatesIn = (root, shas) => {
  const want = [...new Set(shas.filter((sha) => sha && /^[0-9a-f]{4,40}$/.test(sha)))];
  const ask = want.filter((sha) => !known.has(`${root}\0${sha}`));
  if (ask.length) {
    let raw = Buffer.alloc(0);
    try {
      raw = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: `${ask.join('\n')}\n`, maxBuffer: 1 << 28 });
    } catch { /* not a repository */ }
    let at = 0;
    for (const sha of ask) {
      if (at >= raw.length) break;
      const eol = raw.indexOf(10, at);
      const [, type, size] = raw.subarray(at, eol).toString('utf8').split(' ');
      at = eol + 1;
      if (size === undefined) { known.set(`${root}\0${sha}`, null); continue; }
      const body = raw.subarray(at, at + Number(size)).toString('utf8');
      at += Number(size) + 1;
      const m = type === 'commit' ? /^committer .* (\d+) [+-]\d{4}$/m.exec(body) : null;
      known.set(`${root}\0${sha}`, m ? new Date(Number(m[1]) * 1000).toISOString() : null);
    }
  }
  const out = new Map();
  for (const sha of want) {
    const date = known.get(`${root}\0${sha}`);
    if (date) out.set(sha, date);
  }
  return out;
};
