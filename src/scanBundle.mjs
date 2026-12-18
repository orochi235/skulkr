/**
 * An area's code as prompt text for a model that has no tools (`skulkr scour scan`): its files at one commit, every line
 * numbered, then the files that import them or that they import, marked as context, within a budget of tokens.
 */
import { execFileSync } from 'node:child_process';
import { textsIn } from './gitTexts.mjs';
import { groupByImports, importsAt } from './partitionGroups.mjs';
import { isTestPath } from './verify.mjs';

/** Characters a token of code holds, on the low side so an estimate errs toward too many tokens. */
const CHARS_PER_TOKEN = 3.5;

/** `text`'s size in tokens, estimated. */
export const tokensOf = (text) => Math.ceil(text.length / CHARS_PER_TOKEN);

/** `text`'s lines, without the empty one after a final newline. */
export const linesIn = (text) => {
  const lines = text.split('\n');
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
};

const CODE = /\.[cm]?[jt]sx?$/;
const BARE = /\b(?:from|import)\s*\(?\s*['"]((?:@[\w.-]+\/)?[\w-][\w.-]*)/g;
const AREA = '## The files to review';
const CONTEXT = '## Context only: report nothing here';

/** Every file tracked at `commit`, submodules left out. */
const trackedAt = (root, commit) => execFileSync('git', ['ls-tree', '-r', '-z', commit], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
  .split('\0').filter((l) => / blob /.test(l)).map((l) => l.slice(l.indexOf('\t') + 1));

/** The names of the packages whose `package.json` is tracked at `commit`. */
const packagesAt = (root, commit, tracked) => {
  const names = new Set();
  for (const text of textsIn(root, tracked.filter((p) => /(^|\/)package\.json$/.test(p)).map((p) => `${commit}:${p}`)).values()) {
    try {
      const { name } = JSON.parse(text);
      if (name) names.add(name);
    } catch { /* not a manifest */ }
  }
  return names;
};

const sectionOf = (path, text) => `### \`${path}\`\n${linesIn(text).map((l, i) => `${i + 1}| ${l}`).join('\n')}`;

/**
 * `files` at `commit` as bundles of at most `bundleTokens` tokens, each `{ files, context, dropped, text, tokens }`.
 * Every file is in exactly one, with those it imports where they fit. A bundle's `context` is the direct imports and
 * importers of its files that fit beside them, source before tests and smaller before larger; `dropped` the rest. A
 * file over the budget goes alone with neither. What is left out is said.
 */
export const bundlesOf = (root, { commit, files, bundleTokens, say }) => {
  const tracked = trackedAt(root, commit);
  const code = tracked.filter((p) => CODE.test(p));
  const paths = [...new Set([...files.filter((f) => tracked.includes(f)), ...code])];
  const imports = importsAt(root, commit, paths);
  const importers = new Map();
  for (const [from, to] of imports) for (const t of to) importers.set(t, [...(importers.get(t) ?? []), from]);

  const around = new Set(files.flatMap((f) => [...(imports.get(f) ?? []), ...(importers.get(f) ?? [])]));
  const texts = textsIn(root, [...new Set([...files, ...around])].map((p) => `${commit}:${p}`));
  const textOf = (p) => texts.get(`${commit}:${p}`);
  const readable = files.filter((f) => textOf(f) !== undefined).sort();
  for (const f of files) if (textOf(f) === undefined) say(`scan: ${f} is no text file at ${commit.slice(0, 10)}; left out`);

  const packages = packagesAt(root, commit, tracked);
  const named = new Set(readable.flatMap((f) => [...textOf(f).matchAll(BARE)].map((m) => m[1]).filter((n) => packages.has(n))));
  if (named.size) say(`scan: imports of workspace packages are not followed: ${[...named].sort().join(', ')}`);

  // One over each section's own size covers the blank line between it and the next.
  const sections = new Map([...readable, ...around].filter((p) => textOf(p) !== undefined).map((p) => [p, sectionOf(p, textOf(p))]));
  const sizeOf = (p) => tokensOf(sections.get(p)) + 1;
  const room = bundleTokens - tokensOf(AREA) - 1;
  const groups = groupByImports(readable, { maxFiles: Infinity, maxLines: room }, sizeOf, imports);

  return groups.map((group) => {
    let left = room - group.reduce((n, f) => n + sizeOf(f), 0);
    const context = [];
    let dropped = [];
    if (left < 0) say(`scan: ${group[0]} is ${sizeOf(group[0])} tokens, over the bundle budget of ${bundleTokens}; sent alone`);
    else {
      const inGroup = new Set(group);
      const near = [...new Set(group.flatMap((f) => [...(imports.get(f) ?? []), ...(importers.get(f) ?? [])]))]
        .filter((p) => !inGroup.has(p) && sections.has(p))
        .sort((a, b) => Number(isTestPath(a)) - Number(isTestPath(b)) || sizeOf(a) - sizeOf(b) || (a < b ? -1 : 1));
      left -= tokensOf(CONTEXT) + 1;
      while (near.length && sizeOf(near[0]) <= left) {
        left -= sizeOf(near[0]);
        context.push(near.shift());
      }
      dropped = near;
      for (const p of dropped) say(`scan: left out of the context: ${p} (${sizeOf(p)} tokens)`);
    }
    const text = [AREA, ...group.map((f) => sections.get(f)), ...(context.length ? [CONTEXT, ...context.map((p) => sections.get(p))] : [])].join('\n\n');
    return { files: group, context, dropped, text, tokens: tokensOf(text) };
  });
};
