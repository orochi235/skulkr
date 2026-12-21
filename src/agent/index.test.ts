import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../config.mjs';
import { agentFor, requireAgents, stageOf } from './index.mjs';

describe('agentFor', () => {
  it('runs every stage on claude by default, and a repair and both reviewers as their stages', () => {
    const cfg = resolveConfig({});
    for (const role of ['review-A', 'review-B', 'match', 'fix', 'repair']) expect(agentFor(cfg, role).name).toBe('claude');
    expect(['review-A', 'repair', 'match'].map(stageOf)).toEqual(['review', 'repair', 'match']);
  });

  it('takes a name per role, and refuses one no agent answers to before anything runs', () => {
    expect(agentFor(resolveConfig({ agent: { review: 'claude' } }), 'fix').name).toBe('claude');
    expect(() => requireAgents(resolveConfig({ agent: { review: 'nobody' } }))).toThrow('no agent named nobody for review jobs');
    expect(() => agentFor(resolveConfig({ agent: 'nobody' }), 'repair')).toThrow('no agent named nobody for repair jobs');
  });

  it('refuses lmstudio for a model stage, and any other harness for scan', () => {
    expect(() => requireAgents(resolveConfig({ agents: { fix: 'lmstudio' } }))).toThrow('no agent named lmstudio for fix jobs');
    expect(() => requireAgents(resolveConfig({ agents: { scan: 'claude' } }))).toThrow('scan runs only on lmstudio');
    expect(() => requireAgents(resolveConfig({}))).not.toThrow();
  });

  it('refuses a slot no stage has, and a delve slot, whose harness its sources name', () => {
    expect(() => requireAgents(resolveConfig({ agents: { reviewer: 'codex' } }))).toThrow('no stage reviewer');
    expect(() => requireAgents(resolveConfig({ agents: { delve: 'codex' } }))).toThrow('saturate.sources');
  });
});
