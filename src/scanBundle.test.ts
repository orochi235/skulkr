import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundlesOf, tokensOf } from './scanBundle.mjs';
import { scratch } from './scourTestKit.ts';

/** A repository holding `files` in one commit, its root and that commit. */
const repo = (files: Record<string, string>) => {
  const root = scratch();
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  return { root, commit: git('rev-parse', 'HEAD') };
};
const CONTEXT = '## Context only: report nothing here';
/** A bundle's text ahead of its context, and the context. */
const halves = (text: string) => { const [area, context = ''] = text.split(CONTEXT); return { area, context }; };
const bundle = (files: Record<string, string>, area: string[], bundleTokens = 10_000) => {
  const { root, commit } = repo(files);
  const said: string[] = [];
  return { bundles: bundlesOf(root, { commit, files: area, bundleTokens, say: (l: string) => said.push(l) }), said, root, commit };
};
const filler = (n: number) => `// ${'x'.repeat(n)}\n`;

describe('bundlesOf', () => {
  it('numbers each area file\'s lines as they are at the commit', () => {
    const { root, commit } = repo({ 'src/a.ts': 'one\n\nthree\n' });
    writeFileSync(join(root, 'src/a.ts'), 'edited\n');
    const [b, ...more] = bundlesOf(root, { commit, files: ['src/a.ts'], bundleTokens: 1000, say: () => {} });
    expect(more).toEqual([]);
    expect(b.text).toContain('### `src/a.ts`\n1| one\n2| \n3| three');
    expect(b.text).not.toMatch(/4\||edited/);
    expect(b).toMatchObject({ files: ['src/a.ts'], context: [], dropped: [], tokens: tokensOf(b.text) });
  });

  it('adds direct imports and importers as context, and nothing further off', () => {
    const { bundles: [b] } = bundle({
      'src/a.ts': "import { d } from '../lib/dep';\n", 'lib/dep.ts': "import '../lib/far';\n", 'lib/far.ts': 'far\n',
      'app/user.ts': "import { a } from '../src/a';\n", 'app/usersUser.ts': "import './user';\n", 'lib/other.ts': 'other\n',
    }, ['src/a.ts']);
    expect([...b.context].sort()).toEqual(['app/user.ts', 'lib/dep.ts']);
    const { area, context } = halves(b.text);
    expect(area).toContain('### `src/a.ts`');
    expect(context).toContain('### `lib/dep.ts`');
    expect(context).toContain('### `app/user.ts`');
    expect(b.text).not.toMatch(/`lib\/far|`app\/usersUser|`lib\/other/);
  });

  it('keeps source before tests and smaller before larger when context does not fit, saying what it left out', () => {
    const uses = (n: number) => `import '../src/a';\n${filler(n)}`;
    const files = { 'src/a.ts': 'a\n', 'app/big.ts': uses(2000), 'app/mid.ts': uses(700), 'app/small.ts': uses(350), 'app/tiny.test.ts': uses(10) };
    const roomy = bundle(files, ['src/a.ts'], 500);
    expect(roomy.bundles[0].context).toEqual(['app/small.ts', 'app/mid.ts']);
    expect(roomy.bundles[0].dropped).toEqual(['app/big.ts', 'app/tiny.test.ts']);
    expect(roomy.said).toContainEqual(expect.stringMatching(/^scan: left out of the context: app\/big\.ts \(\d+ tokens\)$/));
    expect(roomy.said).toContainEqual(expect.stringMatching(/^scan: left out of the context: app\/tiny\.test\.ts \(\d+ tokens\)$/));
    expect(roomy.bundles[0].tokens).toBeLessThanOrEqual(500);
  });

  it('cuts an area over the budget into bundles holding each file once, importing files together', () => {
    const { bundles } = bundle({
      'src/a.ts': `import './z';\n${filler(700)}`, 'src/b.ts': filler(700), 'src/y.ts': `import './b';\n${filler(700)}`, 'src/z.ts': filler(700),
    }, ['src/a.ts', 'src/b.ts', 'src/y.ts', 'src/z.ts'], 500);
    expect(bundles.map((b) => b.files)).toEqual([['src/a.ts', 'src/z.ts'], ['src/b.ts', 'src/y.ts']]);
    for (const b of bundles) expect(b.tokens).toBeLessThanOrEqual(500);
  });

  it('sends a file over the budget alone, without context, and says so', () => {
    const { bundles, said } = bundle({ 'src/a.ts': filler(4000), 'src/b.ts': "import './a';\n", 'app/u.ts': "import '../src/a';\n" }, ['src/a.ts', 'src/b.ts'], 500);
    const big = bundles.find((b) => b.files.includes('src/a.ts'))!;
    expect(big).toMatchObject({ files: ['src/a.ts'], context: [] });
    expect(big.text).not.toContain(CONTEXT);
    expect(bundles.flatMap((b) => b.files).sort()).toEqual(['src/a.ts', 'src/b.ts']);
    expect(said).toContainEqual(expect.stringMatching(/^scan: src\/a\.ts is \d+ tokens, over the bundle budget of 500; sent alone$/));
  });

  it('names an imported workspace package once, and does not follow it', () => {
    const { bundles: [b], said } = bundle({
      'packages/core/package.json': '{"name":"@w/core"}', 'packages/core/index.ts': 'core\n',
      'src/a.ts': "import { c } from '@w/core';\nimport fs from 'node:fs';\nimport x from 'left-pad';\n", 'src/b.ts': "import d from '@w/core/deep';\n",
    }, ['src/a.ts', 'src/b.ts']);
    expect(b.context).toEqual([]);
    expect(said.filter((l) => l.includes('@w/core'))).toHaveLength(1);
    expect(said.join('\n')).not.toMatch(/left-pad|node:fs/);
  });
});
