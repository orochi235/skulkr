import { expect, it } from 'vitest';
import { addedIn } from './scourSuccessors.mjs';

it('reads what each changed file gained from one diff of a whole commit', () => {
  const diff = [
    'diff --git a/src/a.ts b/src/a.ts', 'index 1..2 100644', '--- a/src/a.ts', '+++ b/src/a.ts',
    '@@ -1 +1,2 @@', '-const gone = 1;', '+const one = 1;', '+diff --git a/x b/x',
    'diff --git a/my file.ts b/my file.ts', 'index 1..2 100644', '--- a/my file.ts\t', '+++ b/my file.ts\t',
    '@@ -0,0 +1 @@', '+const two = 2;',
    'diff --git a/pic.png b/pic.png', 'index 1..2 100644', 'Binary files a/pic.png and b/pic.png differ', '',
  ].join('\n');
  expect([...addedIn(diff)]).toEqual([
    ['src/a.ts', 'const one = 1;\ndiff --git a/x b/x'],
    ['my file.ts', 'const two = 2;'],
  ]);
});
