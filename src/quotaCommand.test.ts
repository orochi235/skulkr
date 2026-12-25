import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { quotaCommand } from './quotaCommand.mjs';
import { clockOf } from './quotaGate.mjs';
import { accountOf, holdsOff, readAccount, recordReading } from './quotaStore.mjs';

const NOW = Date.now();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let dir: string;
const was = { quota: process.env.SKULKR_QUOTA, agents: process.env.SKULKR_AGENTS };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-quota-cmd-'));
  process.env.SKULKR_QUOTA = join(dir, 'quota');
  process.env.SKULKR_AGENTS = join(dir, 'agents.json');
});
afterEach(() => {
  process.env.SKULKR_QUOTA = was.quota;
  process.env.SKULKR_AGENTS = was.agents;
  rmSync(dir, { recursive: true, force: true });
});

const PW = accountOf({ claude: { configDir: '/x/.claude-pw' } });
const five = (used: number, resetsAt = NOW + HOUR) => ({ fiveHour: { used, resetsAt } });
const week = (used: number, resetsAt = NOW + DAY) => ({ weekly: { used, resetsAt } });
const run = (...words: string[]) => {
  const lines: string[] = [];
  quotaCommand(words, (l: string) => lines.push(l), { now: NOW });
  return lines;
};
const json = (...words: string[]) => JSON.parse(run(...words, '--json').join('\n'));
const kinds = () => readAccount(PW, NOW).holds.map((h: any) => h.kind);
const statusLine = (label: string, weekly: number) => {
  const path = join(dir, 'quota', 'statusline', `${label}.json`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ at: NOW / 1000, rate_limits: { seven_day: { used_percentage: weekly, resets_at: (NOW + DAY) / 1000 } } }));
};
const onClaudeAlone = () => writeFileSync(join(dir, 'agents.json'), JSON.stringify({ delve: { sources: [{ harness: 'claude', model: 'opus', effort: 'medium' }] } }));

describe('skulkr quota', () => {
  it('lists each account, what is held and until when', () => {
    recordReading(PW, { at: NOW, ...five(82.6), ...week(14) }, NOW);
    statusLine('MSB', 39);
    const resumes = `5h 82%  held, resumes ${clockOf(NOW + HOUR)}`;
    expect(run()).toEqual([
      `MSB  ${'5h –'.padEnd(resumes.length)}   week 39%`,
      `PW   ${resumes}   week 14%`,
      'GPT  unknown',
    ]);
    expect(run('ls')).toEqual(run());
  });

  it('names what ends a hold only a person clears', () => {
    onClaudeAlone();
    recordReading(PW, { at: NOW, ...week(85), overage: true }, NOW);
    expect(run()).toEqual(['PW  5h –   week 85%  held   in overage, held   clear with `skulkr quota resume PW`']);
  });

  it('prints the shape the dashboard reads', () => {
    recordReading(PW, { at: NOW, ...five(82), overage: false }, NOW);
    expect(json()).toEqual({ accounts: [
      { label: 'PW', node: 'local', at: NOW, fiveHour: { used: 82, resetsAt: NOW + HOUR }, weekly: null, overage: false, limits: { fiveHour: 80, weekly: 80 }, holds: [{ kind: 'fiveHour', until: NOW + HOUR }], holdsOff: false },
      { label: 'GPT', node: 'local', at: null, fiveHour: null, weekly: null, overage: null, limits: null, holds: [], holdsOff: false },
    ] });
  });

  it("shows the ChatGPT account's limits once Codex has given them, whatever the agents table runs", () => {
    onClaudeAlone();
    recordReading(PW, { at: NOW, ...week(14) }, NOW);
    expect(run()).toEqual(['PW  5h –   week 14%']);
    writeFileSync(join(dir, 'quota', 'codex.json'), JSON.stringify({ askedAt: NOW, reading: { at: NOW, ...week(100) } }));
    expect(run()).toEqual(['PW   5h –   week 14%', 'GPT  5h –   week 100%']);
    expect(json().accounts[1]).toEqual({ label: 'GPT', node: 'local', at: NOW, fiveHour: null, weekly: { used: 100, resetsAt: NOW + DAY }, overage: null, limits: null, holds: [], holdsOff: false });
  });

  it('clears a weekly and an overage hold, in any case', () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    expect(run('resume', 'pw')).toEqual(['PW: weekly hold cleared']);
    expect(kinds()).toEqual([]);
    recordReading(PW, { at: NOW, ...week(85), overage: true }, NOW);
    expect(run('resume', 'PW')).toEqual(['PW: overage hold cleared; one job starts, and its reading decides the rest']);
    expect(kinds()).toEqual([]);
  });

  it('answers a resume with the new listing as JSON', () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    expect(json('resume', 'PW').accounts[0]).toMatchObject({ label: 'PW', holds: [] });
  });

  it('says so when nothing is held, or only what ends by itself', () => {
    recordReading(PW, { at: NOW, ...week(5) }, NOW);
    expect(run('resume', 'PW')).toEqual(['PW: nothing is held']);
    recordReading(PW, { at: NOW, ...five(90) }, NOW);
    expect(run('resume', 'PW')).toEqual([`PW: held by its 5-hour limit alone, which ends by itself at ${clockOf(NOW + HOUR)}`]);
    expect(kinds()).toEqual(['fiveHour']);
  });

  it("takes a fleet node's account as its hold line names it, unquoted", () => {
    recordReading(accountOf({ claude: { configDir: '/x/.claude-pw' } }, 'studio'), { at: NOW, ...week(85) }, NOW);
    expect(run('resume', 'PW', '@studio')).toEqual(['PW @studio: weekly hold cleared']);
  });

  it('sets a threshold, which moves the hold', () => {
    recordReading(PW, { at: NOW, ...week(85) }, NOW);
    expect(run('limit', 'PW', '--week', '90')).toEqual(['PW: held at 80% of its 5-hour limit and 90% of its weekly one']);
    expect(kinds()).toEqual([]);
    run('limit', 'PW', '--5h', '50', '--week', '85');
    expect(kinds()).toEqual(['weekly']);
    expect(json().accounts[0].limits).toEqual({ fiveHour: 50, weekly: 85 });
  });

  it('refuses a threshold that is no percentage, an unknown account, and words it does not know', () => {
    recordReading(PW, { at: NOW, ...week(5) }, NOW);
    for (const n of ['0', '101', 'abc', '']) expect(() => run('limit', 'PW', '--week', n)).toThrow('1 to 100');
    expect(() => run('limit', 'PW')).toThrow(/^usage: skulkr quota/);
    expect(() => run('limit', 'PW', '--week')).toThrow(/--week takes a value/);
    expect(() => run('resume', 'nope')).toThrow('no account nope; there is PW');
    expect(() => run('resume')).toThrow(/^usage: skulkr quota/);
    expect(() => run('resume', 'PW', '--week', '9')).toThrow(/^usage: skulkr quota/);
    expect(() => run('clear')).toThrow(/^usage: skulkr quota/);
  });

  it('says quota is off, or that nothing is known', () => {
    onClaudeAlone();
    expect(run()).toEqual(['no account has reported its limits yet']);
    process.env.SKULKR_QUOTA = 'off';
    expect(run()).toEqual(['quota is off (SKULKR_QUOTA=off)']);
    expect(json()).toEqual({ accounts: [] });
    expect(() => run('resume', 'PW')).toThrow('quota is off');
  });

  it('runs outside any project', () => {
    recordReading(PW, { at: NOW, ...week(5) }, NOW);
    const out = execFileSync('node', [join(process.cwd(), 'bin/skulkr.mjs'), 'quota', '--json'], { cwd: dir, encoding: 'utf8', timeout: 15_000, env: { ...process.env, SKULKR_CONFIG: '' } });
    expect(JSON.parse(out).accounts[0]).toMatchObject({ label: 'PW', weekly: { used: 5 } });
  }, 20_000);

  it('never holds an account whose holds are off, on any node, until they are turned on', () => {
    onClaudeAlone();
    const studio = accountOf({ claude: { configDir: '/x/.claude-pw' } }, 'studio');
    for (const a of [PW, studio]) recordReading(a, { at: NOW, ...five(100), ...week(100), overage: true }, NOW);
    expect(run('holds', 'PW', 'off')).toEqual(['PW: never held, nor stopped in overage']);
    recordReading(PW, { at: NOW + 1, ...five(100), ...week(100), overage: true }, NOW + 1);
    for (const a of [PW, studio]) expect(readAccount(a, NOW + DAY / 2)).toMatchObject({ holds: [], recent: true });
    expect(run()[0]).toMatch(/^PW .*never held$/);
    const cfg = { claude: { configDir: '/x/.claude-pw' } };
    expect(holdsOff(accountOf(cfg))).toBe(true);
    run('holds', 'PW', 'on');
    expect(kinds()).toContain('fiveHour');
    expect(() => run('holds', 'PW', 'maybe')).toThrow('usage');
  });
});
