import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createWaker, withStamps } from './scourCut.mjs';

const raced = (p: Promise<void>, ms: number) => Promise.race([p.then(() => 'woke'), new Promise((r) => setTimeout(() => r('slept'), ms))]);

describe("a drain's waker", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const dirIn = () => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-wake-'));
    dirs.push(dir);
    return dir;
  };

  it('ends a long sleep once a watched file changes, and not for another', async () => {
    const dir = dirIn();
    const waker = createWaker([{ dir, names: ['fix-run.json'] }], 10);
    try {
      const other = waker.sleepFor(60_000);
      setTimeout(() => writeFileSync(join(dir, 'other.json'), '[]'), 20);
      expect(await raced(other, 400)).toBe('slept');
      setTimeout(() => writeFileSync(join(dir, 'fix-run.json'), '["a"]'), 20);
      expect(await raced(other, 2_000)).toBe('woke');
    } finally { waker.close(); }
  });

  it('ends the next sleep at once for a wake while awake, and only that one', async () => {
    const waker = createWaker([], 10);
    waker.wake();
    expect(await raced(waker.sleepFor(60_000), 500)).toBe('woke');
    expect(await raced(waker.sleepFor(60_000), 300)).toBe('slept');
    waker.close();
  });

  it('leads each line with the time', () => {
    const said: string[] = [];
    withStamps((l: string) => said.push(l))('fix queue: started a');
    expect(said[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z fix queue: started a$/);
  });
});
