import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { nodeBin } from './nodeBin.mjs';

it("names Homebrew's node by the link an upgrade moves, and any other by its own path", () => {
  const cellar = '/opt/homebrew/Cellar/node@26/26.14.0/bin/node';
  expect(nodeBin(cellar, () => true)).toBe('/opt/homebrew/opt/node@26/bin/node');
  expect(nodeBin(cellar, () => false)).toBe(cellar);
  expect(nodeBin('/Users/x/.nvm/versions/node/v26.1.0/bin/node', () => true)).toBe('/Users/x/.nvm/versions/node/v26.1.0/bin/node');
});

it('is the only way skulkr starts a child of its own', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const using = ['src', 'bin', 'dashboard/server'].flatMap((dir) => readdirSync(`${root}${dir}`, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(mjs|ts)$/.test(f) && !/\.test\.ts$/.test(f))
    .map((f) => `${dir}/${f}`)
    .filter((f) => readFileSync(`${root}${f}`, 'utf8').includes('process.execPath')));
  expect(using).toEqual(['src/nodeBin.mjs']);
});
