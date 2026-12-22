import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../config.mjs';
import { STAGES, harnessNameOf, kindOf, settingOf, stageOf } from './stages.mjs';
import { withAgentRows } from '../agentTable.mjs';

describe('settingOf', () => {
  it('walks the chain', () => {
    expect(settingOf({ fix: 'f' }, 'conflict')).toBe('f');
    expect(settingOf({ ledgerMatch: 'opus', match: 'haiku' }, 'causes')).toBe('opus');
    expect(settingOf({ ledgerMatch: 'opus', match: 'haiku' }, 'fold')).toBe('opus');
    expect(settingOf({}, 'repair')).toBeUndefined();
    expect(settingOf(undefined, 'fix')).toBeUndefined();
  });
});

describe('stageOf', () => {
  it('maps dispatch roles', () => {
    expect(['review-A', 'review-codex', 'review-verify', 'match-T', 'repair', 'scanProve'].map(stageOf)).toEqual(['review', 'review', 'scanVerify', 'match', 'repair', 'scanProve']);
    expect(() => stageOf('verify')).toThrow('verify');
  });

  it('gives every stage a kind', () => {
    for (const s of STAGES) expect(['review', 'answer', 'edit', 'read', 'scan']).toContain(kindOf(s));
    expect([kindOf('conflict'), kindOf('scanVerify'), kindOf('causes')]).toEqual(['edit', 'review', 'answer']);
  });
});

describe('triage', () => {
  it('reads, and borrows fix\'s budget and cache lifetime until given its own', () => {
    expect(kindOf('triage')).toBe('read');
    expect(settingOf({ fix: 'f' }, 'triage')).toBe('f');
  });
});

describe('harnessNameOf', () => {
  it("names each stage's harness from the agents table, a delve's its first source's and a scan's LM Studio", () => {
    const cfg = resolveConfig({});
    for (const s of STAGES.filter((s) => !['delve', 'scan'].includes(s))) expect(harnessNameOf(cfg, s)).toBe('claude');
    expect(harnessNameOf(cfg, 'delve')).toBe('codex');
    expect(harnessNameOf(cfg, 'scan')).toBe('lmstudio');
    expect(harnessNameOf(withAgentRows(cfg, { conflict: { harness: 'codex', model: 'g', effort: null } }), 'conflict')).toBe('codex');
    expect(() => harnessNameOf(cfg, 'reviewer')).toThrow('no stage reviewer');
  });
});
