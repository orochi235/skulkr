import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../config.mjs';
import { withAgentRows } from '../agentTable.mjs';
import { meteredRecord } from '../saturateJobs.mjs';
import { claude } from './claude.mjs';
import { codex } from './codex.mjs';

describe("each agent's usage-limit reset", () => {
  it("reads Claude's reset in its zone, and nothing from another reply", () => {
    const now = new Date('2026-11-24T22:05:30Z');
    expect(claude.limitResetOf("You've hit your 5-hour limit · resets 6:30pm (America/New_York)", now)?.toISOString()).toBe('2026-11-24T23:30:00.000Z');
    // Past that time today, it is tomorrow's.
    expect(claude.limitResetOf("You've hit your 5-hour limit · resets 4pm (America/New_York)", now)?.toISOString()).toBe('2026-11-25T21:00:00.000Z');
    // One just passed is this refusal's own, not tomorrow's, midnight between them or not.
    expect(claude.limitResetOf("You've hit your 5-hour limit · resets 5pm (America/New_York)", now)?.toISOString()).toBe(now.toISOString());
    const pastMidnight = new Date('2026-11-25T05:01:00Z');
    expect(claude.limitResetOf("You've hit your 5-hour limit · resets 11:55pm (America/New_York)", pastMidnight)?.toISOString()).toBe(pastMidnight.toISOString());
    expect(claude.limitResetOf('You have hit your usage limit', now)?.toISOString()).toBe('2026-11-24T22:20:30.000Z');
    expect(claude.limitResetOf('fixed 1a2b3c4d', now)).toBeNull();
  });

  it("reads Codex's `Try again at`, dated or a time alone, from a failed turn's message", () => {
    const now = new Date('2026-11-24T22:05:30Z');
    expect(codex.limitResetOf("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), or try again at Nov 25th, 2026 3:12 AM.", now)?.getTime())
      .toBe(new Date(2026, 10, 25, 3, 12).getTime());
    const timeOnly = codex.limitResetOf("You've hit your usage limit. Try again at 11:59 PM.", now)!;
    expect([timeOnly.getHours(), timeOnly.getMinutes()]).toEqual([23, 59]);
    expect(timeOnly.getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect(codex.limitResetOf("You've hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits", now)?.toISOString()).toBe('2026-11-24T22:20:30.000Z');
    expect(codex.limitResetOf('fixed 1a2b3c4d', now)).toBeNull();
    const failed = `${JSON.stringify({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again at 4:00 PM." } })}\n`;
    expect(codex.resultOf(failed).reply).toContain('Try again at 4:00 PM');
  });

  it("watches for metered usage by the job's agent: Claude's five-minute cache, never Codex's", () => {
    const cfg = withAgentRows(resolveConfig({ codex: { prices: { 'gpt-x': { input: 1, cachedInput: 0.1, output: 5 } } } }), { fix: { harness: 'codex', model: 'gpt-x', effort: null } });
    const tokens = { input: 1, output: 1, cacheWrite5m: 100, cacheWrite1h: 0, cacheRead: 0 };
    expect(meteredRecord(cfg, { role: 'review-a', tokens })).toBe(true);
    expect(meteredRecord(cfg, { role: 'review-a', tokens: { ...tokens, cacheWrite1h: 5 } })).toBe(false);
    expect(meteredRecord(cfg, { role: 'fix', tokens })).toBe(false);
  });
});
