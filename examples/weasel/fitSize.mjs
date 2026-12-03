/**
 * weasel's `gate.fit`: a batch over `check:size`'s caps lands with the allowlist raised to what it measured, rather than
 * failing the gate. Mike (2026-12-02): "if it's a choice between a function that's 5 lines too long and running the
 * whole fucking gate again, keep the long function".
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ALLOW = 'scripts/check-size.allow.json';
const CAPS = { lines: 400, fn: 120 };

/** Each `  <path>  <n> lines, longest function <m>` line of a failed `check:size`'s report. */
export const oversOf = (text) => [...String(text).matchAll(/^ {2}(\S+)\s+(\d+) lines, longest function\s+(\d+)\s*$/gm)]
  .map(([, path, lines, fn]) => ({ path, lines: Number(lines), longestFunction: Number(fn) }));

/** `allow` with each of `overs` recorded at the size it measured, as `check:size --update` writes an entry. */
export const raisedAllowOf = (allow, overs) => {
  const next = { ...allow };
  for (const o of overs) {
    const entry = {};
    if (o.lines > CAPS.lines) entry.lines = o.lines;
    if (o.longestFunction > CAPS.fn) entry.longestFunction = o.longestFunction;
    next[o.path] = entry;
  }
  return Object.fromEntries(Object.keys(next).sort().map((k) => [k, next[k]]));
};

const checkSize = (root, tree, update = false) => spawnSync(
  process.execPath, [join(root, 'scripts', 'check-size.mjs'), '--root', tree, ...(update ? ['--update'] : [])],
  { encoding: 'utf8' },
);

/** Raises the allowlist in the batch at `tree` for every file `check:size` finds over its cap, and lowers stale entries,
 *  committed; answers what it did, or null where `check:size` passed or the fit could not make it pass. */
export const fitSize = ({ root, tree }) => {
  const first = checkSize(root, tree);
  if (first.status === 0) return null;
  const overs = oversOf(`${first.stdout}${first.stderr}`);
  if (overs.length > 0) {
    const path = join(tree, ALLOW);
    writeFileSync(path, `${JSON.stringify(raisedAllowOf(JSON.parse(readFileSync(path, 'utf8')), overs), null, 2)}\n`);
  }
  checkSize(root, tree, true);
  if (checkSize(root, tree).status !== 0) return null;
  const git = (...args) => spawnSync('git', ['-C', tree, ...args], { encoding: 'utf8' });
  git('add', ALLOW);
  const names = overs.map((o) => o.path);
  const subject = overs.length > 0 ? `raise check:size's allowlist for ${names.join(', ')}` : "lower check:size's stale allowlist entries";
  if (git('commit', '-qm', subject).status !== 0) return null;
  return overs.length > 0 ? `raised check:size's allowlist for ${names.join(', ')}, so the gate need not run again over a size cap` : "lowered check:size's stale allowlist entries";
};
