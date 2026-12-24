import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitsIn, foundIn, limitedUntilIn, verifyingOf, withJobProgress } from './delveLive.mjs';

const job = (step: string, line: string, progress: { done: number; of: number } | null = null) => ({ key: 'b1', step, at: null, line, progress });

describe('verifyingOf', () => {
  it('reads a fixer handing its commits to the fleet as verifying there, dropping its commit count', () => {
    expect(verifyingOf(job('fix', 'skulkr: on the fleet as weasel-verify-d5', { done: 8, of: 8 })))
      .toMatchObject({ step: 'verify', of: 'fix', fleet: 'weasel-verify-d5', progress: null });
  });
  it('reads a local verify the same way, with no fleet task', () => {
    expect(verifyingOf(job('repair-1', "skulkr: verifying the fixer's commits"))).toMatchObject({ step: 'verify', of: 'repair-1', fleet: null });
  });
  it('names the fleet task of a verify step with its own log, and leaves a working fixer alone', () => {
    expect(verifyingOf(job('verify-fix-gui', 'skulkr: on the fleet as weasel-verify-gui-9a'))).toMatchObject({ step: 'verify-fix-gui', fleet: 'weasel-verify-gui-9a' });
    expect(verifyingOf(job('fix', 'skulkr: says: adding the test'))).toEqual(job('fix', 'skulkr: says: adding the test'));
  });
});

describe('limitedUntilIn', () => {
  const said = '2026-12-18T17:35:38.625Z review-codex layout.shelf-stack: stopped by the usage limit; parked until 2026-12-21T21:01:00.000Z';
  const at = (step: string, time: string) => ({ key: '22-codex', step, at: time });
  it("reads the line dispatch wrote before it parked jobs", () => {
    expect(limitedUntilIn([said.replace('parked until', 'running it again after')], at('review', '2026-12-18T17:35:27.631Z'))).toBe('2026-12-21T21:01:00.000Z');
  });
  it('reads when a parked job runs again, and none once the job writes its log again', () => {
    expect(limitedUntilIn([said, '2026-12-18T17:36:00.000Z something else'], at('review', '2026-12-18T17:35:27.631Z'))).toBe('2026-12-21T21:01:00.000Z');
    expect(limitedUntilIn([said], at('review', '2026-12-18T17:50:00.000Z'))).toBeNull();
    expect(limitedUntilIn([said], at('match', '2026-12-18T17:35:27.631Z'))).toBeNull();
    expect(limitedUntilIn([], at('review', '2026-12-18T17:35:27.631Z'))).toBeNull();
  });
});

describe('withJobProgress', () => {
  const ledger = (jobs: object[]) => ({ area: 'routing.tools', running: { jobs } });
  it("gives a fleet job its fleet task's count", () => {
    const [l] = withJobProgress([ledger([{ ...job('verify-fix-gui', ''), fleet: 'weasel-verify-gui-9a' }])], new Map([['weasel-verify-gui-9a', { done: 208, total: 1812 }]]));
    expect(l.running.jobs[0].progress).toEqual({ done: 208, of: 1812 });
  });
  it("gives a local job the runner's tests and checks for its batch and step", () => {
    const progress = new Map([['weasel-scour-fix-10-routing.tools~b1-fix', { done: 1, total: 8, tests: { done: 24, total: 24, failed: 1 }, checks: { done: 1, total: 2 } }]]);
    const [l] = withJobProgress([ledger([job('fix', 'skulkr: says: x', { done: 1, of: 8 })])], progress);
    expect(l.running.jobs[0]).toMatchObject({ progress: { done: 1, of: 8 }, tests: { done: 24, total: 24, failed: 1 }, checks: { done: 1, total: 2 } });
  });
});

describe('commitsIn', () => {
  it("reads a fixer's last counted commit from its fix.log, past fixups, none from its opening counter, and nothing before that", () => {
    const dir = mkdtempSync(join(tmpdir(), 'commits-'));
    try {
      expect(commitsIn(dir)).toBeNull();
      writeFileSync(join(dir, 'fix.log'), 'skulkr: says: reading\n');
      expect(commitsIn(dir)).toBeNull();
      writeFileSync(join(dir, 'fix.log'), 'onto: progress 0/7\nonto: progress 21/21 tests\n');
      expect(commitsIn(dir)).toEqual({ done: 0, of: 7 });
      writeFileSync(join(dir, 'fix.log'), 'skulkr: commit 1/7 for D7: warn\nskulkr: commit 2/7\nskulkr: fixup commit for D2\n');
      expect(commitsIn(dir)).toEqual({ done: 2, of: 7 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('foundIn', () => {
  it("counts a reviewer's findings from its log while it works, then from its findings file once back", () => {
    const dir = mkdtempSync(join(tmpdir(), 'found-'));
    try {
      expect(foundIn(dir)).toEqual({});
      const line = (claim: string) => `skulkr: finding ${JSON.stringify({ claim, where: 'a.ts:1' })}`;
      writeFileSync(join(dir, 'review.log'), ['skulkr: reads a.ts', line('one'), line('two'), line('one')].join('\n'));
      expect(foundIn(dir)).toEqual({ found: 2 });
      mkdirSync(join(dir, 'review'));
      writeFileSync(join(dir, 'review', 'findings.md'), ['one', 'two', 'three'].map((c) => `## ${c}\n- where: a.ts:1\n`).join('\n'));
      expect(foundIn(dir)).toEqual({ found: 3 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
