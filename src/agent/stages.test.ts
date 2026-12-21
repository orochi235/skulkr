import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../config.mjs';
import { STAGES, harnessNameOf, kindOf, settingOf, stageOf } from './stages.mjs';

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
  it('reads on fix\'s harness and settings until given its own', () => {
    expect(kindOf('triage')).toBe('read');
    expect(harnessNameOf(resolveConfig({ agent: 'codex' }), 'triage')).toBe('codex');
    expect(harnessNameOf(resolveConfig({ agents: { fix: 'codex', triage: 'claude' } }), 'triage')).toBe('claude');
    expect(settingOf({ fix: 'f' }, 'triage')).toBe('f');
  });
});

describe('harnessNameOf', () => {
  it("reproduces today's harness for every stage", () => {
    const codex = resolveConfig({ agent: 'codex' });
    for (const s of ['review', 'match', 'fix', 'repair', 'conflict', 'categorize']) expect(harnessNameOf(codex, s)).toBe('codex');
    for (const s of ['fold', 'causes', 'scanVerify', 'scanProve']) expect(harnessNameOf(codex, s)).toBe('claude');
    expect(harnessNameOf(codex, 'scan')).toBe('lmstudio');
    const matcher = resolveConfig({ agent: 'codex', saturate: { matcher: 'codex' } });
    expect([harnessNameOf(matcher, 'fold'), harnessNameOf(matcher, 'causes')]).toEqual(['codex', 'codex']);
    const byRole = resolveConfig({ agent: { fix: 'codex' } });
    expect([harnessNameOf(byRole, 'review'), harnessNameOf(byRole, 'repair'), harnessNameOf(byRole, 'conflict')]).toEqual(['claude', 'codex', 'codex']);
  });

  it('takes agents along the chain', () => {
    expect([harnessNameOf(resolveConfig({ agents: { fix: 'codex' } }), 'repair'), harnessNameOf(resolveConfig({ agents: { fix: 'codex' } }), 'conflict')]).toEqual(['codex', 'codex']);
    const both = resolveConfig({ agents: { fix: 'codex', conflict: 'claude' } });
    expect([harnessNameOf(both, 'repair'), harnessNameOf(both, 'conflict')]).toEqual(['codex', 'claude']);
    expect(harnessNameOf(resolveConfig({ agents: { fold: 'codex' } }), 'causes')).toBe('codex');
  });
});
