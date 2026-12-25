import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_EVERY_MS, askCodex, codexReading, readingOfCodex, refreshCodex } from './codexQuota.mjs';

const NOW = Date.now();
const RESETS = Math.floor(NOW / 1000) + 86_400;
const week = (usedPercent: number) => ({ usedPercent, windowDurationMins: 10_080, resetsAt: RESETS });
const five = (usedPercent: number) => ({ usedPercent, windowDurationMins: 300, resetsAt: RESETS });
const said = (primary: unknown, secondary: unknown = null) => ({ rateLimits: { primary, secondary } });

let dir: string;
const was = process.env.SKULKR_QUOTA;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-codex-quota-'));
  process.env.SKULKR_QUOTA = join(dir, 'quota');
});
afterEach(() => {
  process.env.SKULKR_QUOTA = was;
  rmSync(dir, { recursive: true, force: true });
});

describe("Codex's account limits", () => {
  it('tells each window by its length, wherever the plan puts it', () => {
    expect(readingOfCodex(said(week(24)), NOW)).toEqual({ at: NOW, weekly: { used: 24, resetsAt: RESETS * 1000 } });
    expect(readingOfCodex(said(five(3), week(24)), NOW)).toEqual({ at: NOW, fiveHour: { used: 3, resetsAt: RESETS * 1000 }, weekly: { used: 24, resetsAt: RESETS * 1000 } });
    expect(readingOfCodex(said({ ...week(5), windowDurationMins: 43_200 }), NOW)).toBeNull();
    expect(readingOfCodex(null, NOW)).toBeNull();
  });

  it('asks again only once its answer is old, and keeps the last reading where Codex does not answer', async () => {
    const ask = vi.fn(async (): Promise<unknown> => said(week(24)));
    await refreshCodex({ now: NOW, ask });
    await refreshCodex({ now: NOW + ASK_EVERY_MS - 1, ask });
    expect(ask).toHaveBeenCalledTimes(1);
    ask.mockResolvedValue(null);
    await refreshCodex({ now: NOW + ASK_EVERY_MS, ask });
    await refreshCodex({ now: NOW + ASK_EVERY_MS + 1, ask });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(codexReading(NOW + ASK_EVERY_MS)?.weekly?.used).toBe(24);
    expect(codexReading(RESETS * 1000)).toBeNull();
  });

  it('asks nothing with quota off', async () => {
    process.env.SKULKR_QUOTA = 'off';
    const ask = vi.fn(async () => said(week(24)));
    await refreshCodex({ now: NOW, ask });
    expect(ask).not.toHaveBeenCalled();
    expect(codexReading(NOW)).toBeNull();
  });

  it('speaks the app server protocol, and gives up on one missing, failing, or silent', async () => {
    const server = (onLine: string) => {
      const path = join(dir, 'server.mjs');
      writeFileSync(path, `import { createInterface } from 'node:readline';
        const say = (m) => console.log(JSON.stringify(m));
        let ready = false;
        createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); ${onLine} });`);
      return { command: process.execPath, args: [path] };
    };
    const answers = server(`if (m.method === 'initialize') say({ id: m.id, result: {} });
      if (m.method === 'initialized') { ready = true; say({ method: 'some/notice' }); }
      if (m.method === 'account/rateLimits/read' && ready) say({ id: m.id, result: { rateLimits: { primary: { usedPercent: 7 } } } });`);
    expect(await askCodex(answers)).toEqual({ rateLimits: { primary: { usedPercent: 7 } } });
    expect(await askCodex(server('process.exit(1);'))).toBeNull();
    expect(await askCodex({ ...server(''), waitMs: 200 })).toBeNull();
    expect(await askCodex({ command: join(dir, 'no-such-codex') })).toBeNull();
  });
});
