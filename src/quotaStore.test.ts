import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accountOf, clearHold, knownAccounts, quotaDir, readAccount, recordReading, setLimits, takeProbe } from './quotaStore.mjs';

const NOW = Date.now();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let dir: string;
const was = process.env.SKULKR_QUOTA;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-quota-'));
  process.env.SKULKR_QUOTA = dir;
});
afterEach(() => {
  process.env.SKULKR_QUOTA = was;
  rmSync(dir, { recursive: true, force: true });
});

const PW = accountOf({ claude: { configDir: '/x/.claude-pw' } });
const MSB = accountOf({ claude: { configDir: '/x/.claude-msb' } });
const week = (used: number, resetsAt = NOW + DAY) => ({ weekly: { used, resetsAt } });
const kinds = (account: any, now: number) => readAccount(account, now).holds.map((h: any) => h.kind);
const statusLine = (label: string, at: number, five: number | null, weekly: number | null) => {
  mkdirSync(join(dir, 'statusline'), { recursive: true });
  const w = (used: number | null, resets: number) => (used === null ? undefined : { used_percentage: used, resets_at: resets / 1000 });
  writeFileSync(join(dir, 'statusline', `${label}.json`), JSON.stringify({ at: at / 1000, rate_limits: { five_hour: w(five, NOW + HOUR), seven_day: w(weekly, NOW + DAY) } }));
};

describe('an account', () => {
  it('is a config directory on a machine', () => {
    expect(PW).toEqual({ key: 'local:/x/.claude-pw', label: 'PW', configDir: '/x/.claude-pw', node: 'local' });
    expect(accountOf({ claude: { configDir: '/x/.claude-pw' } }, 'studio')).toMatchObject({ key: 'studio:/x/.claude-pw', label: 'PW @studio' });
    expect(accountOf({ claude: { configDir: '~/.claude' } })).toMatchObject({ label: 'CLAUDE', configDir: join(homedir(), '.claude') });
  });

  it('is off where SKULKR_QUOTA says so', () => {
    expect(quotaDir({ SKULKR_QUOTA: 'off' })).toBeNull();
    expect(quotaDir({})).toBe(join(homedir(), '.local/state/skulkr/quota'));
    process.env.SKULKR_QUOTA = 'off';
    recordReading(PW, { at: NOW, ...week(99) }, NOW);
    expect(readAccount(PW, NOW)).toMatchObject({ reading: null, holds: [] });
    expect(knownAccounts(NOW)).toEqual([]);
  });

  it('lists the accounts with a reading, a hold or a status line file', () => {
    recordReading(PW, { at: NOW, ...week(5) }, NOW);
    recordReading(accountOf({ claude: { configDir: '/x/.claude-pw' } }, 'studio'), { at: NOW, ...week(5) }, NOW);
    statusLine('MSB', NOW, 1, 2);
    statusLine('PW', NOW, 1, 2);
    expect(knownAccounts(NOW).map((a: any) => a.label)).toEqual(['MSB', 'PW', 'PW @studio']);
  });

  it('reads the newer of the status line and the stream', () => {
    recordReading(PW, { at: NOW - 60_000, ...week(5), overage: false }, NOW);
    statusLine('PW', NOW, 7, 6);
    expect(readAccount(PW, NOW)).toMatchObject({ recent: true, reading: { at: NOW, fiveHour: { used: 7 }, weekly: { used: 6 }, overage: false } });
  });
});

describe('holds', () => {
  it('a weekly hold outlives the weekly reset until it is cleared', () => {
    recordReading(PW, { at: NOW, ...week(80) }, NOW);
    expect(kinds(PW, NOW + 2 * DAY)).toEqual(['weekly']);
    clearHold(PW, NOW + 2 * DAY);
    expect(kinds(PW, NOW + 2 * DAY)).toEqual([]);
  });

  it('a weekly hold the status line alone calls for outlives the reset too', () => {
    statusLine('PW', NOW, 1, 85);
    expect(kinds(PW, NOW)).toEqual(['weekly']);
    expect(kinds(PW, NOW + 2 * DAY)).toEqual(['weekly']);
  });

  it('a cleared weekly hold stays cleared until that window resets, then holds again at 80', () => {
    recordReading(PW, { at: NOW, ...week(82) }, NOW);
    clearHold(PW, NOW);
    recordReading(PW, { at: NOW + HOUR, ...week(90) }, NOW + HOUR);
    expect(kinds(PW, NOW + HOUR)).toEqual([]);
    const later = NOW + DAY + HOUR;
    recordReading(PW, { at: later, ...week(79, later + DAY) }, later);
    expect(kinds(PW, later)).toEqual([]);
    recordReading(PW, { at: later + 1, ...week(80, later + DAY) }, later + 1);
    expect(kinds(PW, later + 1)).toEqual(['weekly']);
  });

  it('a cleared overage hold does not come back from the reading that placed it', () => {
    const placed = { at: NOW, ...week(20), overage: true };
    recordReading(PW, placed, NOW);
    expect(kinds(PW, NOW)).toEqual(['overage']);
    clearHold(PW, NOW + 1000);
    recordReading(PW, placed, NOW + 2000);
    expect(readAccount(PW, NOW + 2000)).toMatchObject({ holds: [], recent: false });
    recordReading(PW, { at: NOW + 3000, overage: true }, NOW + 3000);
    expect(kinds(PW, NOW + 3000)).toEqual(['overage']);
  });

  it('after an overage hold is cleared, only a job can say the account is clear of it', () => {
    recordReading(PW, { at: NOW, overage: true }, NOW);
    clearHold(PW, NOW + 1000);
    statusLine('PW', NOW + 2000, 5, 5);
    expect(readAccount(PW, NOW + 2000).recent).toBe(false);
    recordReading(PW, { at: NOW + 3000, ...week(5), overage: false }, NOW + 3000);
    expect(readAccount(PW, NOW + 3000).recent).toBe(true);
  });

  it('overage holds even while a weekly clearance is in force', () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    clearHold(PW, NOW);
    recordReading(PW, { at: NOW + 1, ...week(100), overage: true }, NOW + 1);
    expect(kinds(PW, NOW + 1)).toEqual(['overage']);
  });

  it("one account's hold leaves another free", () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    recordReading(MSB, { at: NOW, ...week(5) }, NOW);
    expect(kinds(MSB, NOW)).toEqual([]);
  });

  it('an unreadable file reads as no reading', () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    const at = readdirSync(dir).find((n) => n.includes('claude-pw'))!;
    for (const f of readdirSync(join(dir, at))) writeFileSync(join(dir, at, f), '{"at":');
    expect(readAccount(PW, NOW)).toMatchObject({ reading: null, holds: [], recent: false });
  });

  it('takes its thresholds by label, each from 1 to 100', () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    clearHold(PW, NOW);
    setLimits(MSB, { weekly: 50 });
    expect(readAccount(MSB, NOW).limits).toEqual({ fiveHour: 80, weekly: 50 });
    expect(readAccount(PW, NOW).limits).toEqual({ fiveHour: 80, weekly: 80 });
    for (const bad of [0, 101, NaN]) expect(() => setLimits(PW, { fiveHour: bad })).toThrow(/1 to 100/);
  });

  it('a raised threshold lets go of the weekly hold a lower one placed', () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    setLimits(PW, { weekly: 90 });
    expect(kinds(PW, NOW)).toEqual([]);
    setLimits(PW, { weekly: 80 });
    expect(kinds(PW, NOW)).toEqual(['weekly']);
  });
});

describe('the probe', () => {
  it('gives one probe to two callers', () => {
    const release = takeProbe(PW, NOW);
    expect(release).toBeTypeOf('function');
    expect(takeProbe(PW, NOW)).toBeNull();
    expect(takeProbe(MSB, NOW)).toBeTypeOf('function');
    release!();
    expect(takeProbe(PW, NOW)).toBeTypeOf('function');
  });

  it('takes over the probe of a process that is gone, or one older than 10 minutes', async () => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `import { accountOf, takeProbe } from ${JSON.stringify(new URL('./quotaStore.mjs', import.meta.url).href)}; takeProbe(accountOf({ claude: { configDir: '/x/.claude-pw' } }), Date.now());`], { stdio: 'inherit' });
    await new Promise((r) => child.once('exit', r));
    const first = takeProbe(PW, NOW);
    expect(first).toBeTypeOf('function');
    const second = takeProbe(PW, NOW + 10 * 60_000 + 1);
    expect(second).toBeTypeOf('function');
    first!();
    expect(takeProbe(PW, NOW + 10 * 60_000 + 2)).toBeNull();
    expect(readAccount(PW, NOW + 10 * 60_000 + 2).recent).toBe(true);
  });

  it('taking over a probe that did report leaves the others waiting for the next one', () => {
    takeProbe(PW, NOW);
    recordReading(PW, { at: NOW + 1000, ...week(78) }, NOW + 1000);
    const later = NOW + 20 * 60_000;
    expect(takeProbe(PW, later)).toBeTypeOf('function');
    expect(readAccount(PW, later).recent).toBe(false);
  });
});

it('a reading and a hold written by two processes both survive', async () => {
  const run = (reading: object) => new Promise((r) => {
    const code = `import { accountOf, recordReading } from ${JSON.stringify(new URL('./quotaStore.mjs', import.meta.url).href)};
      for (let i = 0; i < 50; i++) recordReading(accountOf({ claude: { configDir: '/x/.claude-pw' } }), { at: ${NOW} + i, ...${JSON.stringify(reading)} }, ${NOW} + i);`;
    spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'inherit' }).once('exit', r);
  });
  expect(await Promise.all([run({ fiveHour: { used: 30, resetsAt: NOW + HOUR } }), run({ ...week(85), overage: true })])).toEqual([0, 0]);
  const at = join(dir, readdirSync(dir).find((n) => n.includes('claude-pw'))!);
  for (const f of readdirSync(at)) JSON.parse(readFileSync(join(at, f), 'utf8'));
  expect(existsSync(at)).toBe(true);
  expect(readAccount(PW, NOW + 50)).toMatchObject({ reading: { fiveHour: { used: 30 }, weekly: { used: 85 } } });
  expect(kinds(PW, NOW + 50)).toEqual(['weekly', 'overage']);
}, 60_000);
