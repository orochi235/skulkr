/** Many files' texts at commits, read from git in one process. */
import { execFileSync } from 'node:child_process';

/** Each `<commit>:<path>` of `specs`' text, read in one `git cat-file --batch`; a missing or non-blob one is left out,
 *  and so is a binary one (a NUL in its first 8 KB). */
export const textsIn = (root, specs) => {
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
