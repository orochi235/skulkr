import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claude } from './agent/claude.mjs';
import { codex } from './agent/codex.mjs';
import { quotaHoldOf, quotaLines, waitForQuota } from './quotaGate.mjs';
import { accountOf, clearHold, recordReading, takeProbe } from './quotaStore.mjs';

const MIN = 60_000;
const HOUR = 60 * MIN;
const START = new Date(2026, 11, 23, 21, 0).getTime();
const cfg = { claude: { configDir: '/x/.claude-pw' } };
const PW = accountOf(cfg);
const reading = (at: number, five: number, weekly = 5, resetsAt = START + 2.5 * HOUR) => ({ at, fiveHour: { used: five, resetsAt }, weekly: { used: weekly, resetsAt: START + 90 * HOUR }, overage: false });

let dir: string;
let now: number;
let said: string[];
const was = process.env.SKULKR_QUOTA;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-gate-'));
  process.env.SKULKR_QUOTA = dir;
  now = START;
  said = [];
});
afterEach(() => {
  process.env.SKULKR_QUOTA = was;
  rmSync(dir, { recursive: true, force: true });
});

/** A gate whose every poll moves the clock on by `step`, `onPoll` seeing how many there have been. */
const gate = ({ c = cfg as any, agent = claude as any, node = 'local' as string | undefined, step = 30_000, onPoll = (_n: number) => {}, until = undefined as undefined | (() => boolean) } = {}) => {
  let polls = 0;
  return waitForQuota(c, agent, {
    node, say: (l: string) => said.push(l), label: 'review a', until, now: () => now,
    sleep: async () => { polls += 1; now += step; if (polls > 5000) throw new Error('never went'); onPoll(polls); },
  }).then((r: any) => ({ ...r, polls }));
};

describe('waitForQuota', () => {
  it('starts nothing while held, then starts after the 5-hour reset', async () => {
    recordReading(PW, reading(now, 82), now);
    const { go } = await gate();
    expect(go).toBe(true);
    expect(now).toBeGreaterThanOrEqual(START + 2.5 * HOUR);
    expect(now).toBeLessThan(START + 2.5 * HOUR + MIN);
    expect(said).toEqual(['review a: held, PW is at 82% of its 5-hour limit; resumes 11:30pm', 'review a: resumed, PW is under its limits']);
  });

  it('resumes at the next poll when the clock jumps past the reset', async () => {
    recordReading(PW, reading(now, 82), now);
    expect(await gate({ step: 8 * HOUR })).toMatchObject({ go: true, polls: 1 });
  });

  it('keeps a weekly hold past its reset until it is cleared', async () => {
    recordReading(PW, reading(now, 1, 85), now);
    let clearedAt = 0;
    const { go } = await gate({ step: 24 * HOUR, onPoll: (n) => { if (n === 6) { clearHold(PW, now); clearedAt = now; } } });
    expect(go).toBe(true);
    expect(now).toBe(clearedAt);
    expect(said[0]).toBe('review a: held, PW is at 85% of its weekly limit; waiting for `skulkr quota resume PW`');
  });

  it('a halt ends the wait', async () => {
    recordReading(PW, reading(now, 82), now);
    expect(await gate({ until: () => now > START + 5 * MIN })).toMatchObject({ go: false });
    expect(now).toBeLessThan(START + 7 * MIN);
  });

  it('three jobs with no reading start one, and the others start on its reading', async () => {
    const first = await gate();
    expect(first).toMatchObject({ go: true, polls: 0 });
    let ready = false;
    const others = [1, 2].map(() => gate({ onPoll: (n) => { if (n === 3 && !ready) { ready = true; recordReading(PW, reading(now, 10), now); } } }));
    expect((await Promise.all(others)).every((r) => r.go)).toBe(true);
    expect(ready).toBe(true);
    first.release();
  });

  it('the others go on when the probe ends without a reading, and ask for none for 15 minutes', async () => {
    const first = await gate();
    expect(await gate({ onPoll: (n) => { if (n === 2) first.release(); } })).toMatchObject({ go: true, polls: 2 });
    expect(await gate()).toMatchObject({ go: true, polls: 0 });
    now += 16 * MIN;
    const probe = await gate();
    expect(probe.go).toBe(true);
    expect(takeProbe(PW, now)).toBeNull();
  });

  it('a probe that reported and then ran past 15 minutes leaves the next one to try, not everyone', async () => {
    const first = await gate();
    recordReading(PW, reading(now, 78), now);
    now += 20 * MIN;
    first.release();
    expect((await gate()).go).toBe(true);
    expect(takeProbe(PW, now)).toBeNull();
  });

  it('a halt with nothing held lets a job start', async () => {
    recordReading(PW, reading(now, 10), now);
    expect(await gate({ until: () => true })).toMatchObject({ go: true, polls: 0 });
  });

  it('a probe whose job never ran leaves the next one to try, not everyone', async () => {
    (await gate()).release(false);
    await gate();
    expect(takeProbe(PW, now)).toBeNull();
  });

  it('goes on past a probe that has brought nothing for 10 minutes', async () => {
    await gate();
    expect((await gate()).go).toBe(true);
    expect(now - START).toBeLessThan(11 * MIN);
    expect(await gate()).toMatchObject({ go: true, polls: 0 });
  });

  it('Codex is never held, --metered is never held, and another account is not held', async () => {
    recordReading(PW, { ...reading(now, 100, 100), overage: true }, now);
    expect(await gate({ agent: codex })).toMatchObject({ go: true, polls: 0 });
    expect(await gate({ c: { ...cfg, quota: { guard: false } } })).toMatchObject({ go: true, polls: 0 });
    expect(await gate({ c: { claude: { configDir: '/x/.claude-msb' } } })).toMatchObject({ go: true, polls: 0 });
    process.env.SKULKR_QUOTA = 'off';
    expect(await gate()).toMatchObject({ go: true, polls: 0 });
  });

  it("holds a job whose node is not chosen yet on any node's hold of that account", () => {
    recordReading(accountOf(cfg, 'studio'), reading(now, 82), now);
    expect(quotaHoldOf(cfg, claude, { now })).toBe('PW @studio is at 82% of its 5-hour limit; resumes 11:30pm');
    expect(quotaHoldOf(cfg, claude, { node: 'local', now })).toBeNull();
    expect(quotaHoldOf({ claude: { configDir: '/x/.claude-msb' } }, claude, { now })).toBeNull();
  });

  it('says overage is what holds it', () => {
    recordReading(PW, { at: now, overage: true }, now);
    expect(quotaHoldOf(cfg, claude, { node: 'local', now })).toBe('PW is in usage overage, which is billed; waiting for `skulkr quota resume PW`');
  });
});

describe('quotaLines', () => {
  it('hands over each reading and leaves its line out of the log', async () => {
    const got: any[] = [];
    const t = quotaLines((r: any) => got.push(r));
    let out = '';
    t.on('data', (d: Buffer) => { out += d; });
    const line = `skulkr: quota ${JSON.stringify(reading(5, 7))}\n`;
    t.write(`a\nskulkr: quo`);
    t.write(`ta {bad\n${line.slice(0, 30)}`);
    t.write(`${line.slice(30)}é`);
    t.end('b');
    await new Promise((r) => t.once('end', r));
    expect(out).toBe('a\néb');
    expect(got).toEqual([reading(5, 7)]);
  });
});
