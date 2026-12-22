import { describe, expect, it } from 'vitest';
import { withAgentRows } from '../agentTable.mjs';
import { resolveConfig } from '../config.mjs';
import { agentFor, requireAgents, stageOf } from './index.mjs';

const row = (harness: string, model: string | null = null) => ({ harness, model, effort: null });

describe('agentFor', () => {
  it('runs every stage on claude by default, and a repair and both reviewers as their stages', () => {
    const cfg = resolveConfig({});
    for (const role of ['review-A', 'review-B', 'match', 'fix', 'repair']) expect(agentFor(cfg, role).name).toBe('claude');
    expect(['review-A', 'repair', 'match'].map(stageOf)).toEqual(['review', 'repair', 'match']);
  });

  it('refuses a harness no agent answers to before anything runs', () => {
    expect(() => requireAgents(withAgentRows(resolveConfig({}), { review: row('nobody') }))).toThrow('no agent named nobody for review jobs');
    expect(() => agentFor(withAgentRows(resolveConfig({}), { repair: row('nobody') }), 'repair')).toThrow('no agent named nobody for repair jobs');
  });

  it('refuses lmstudio for a model stage, and checks neither scan nor delve, whose sources are checked apart', () => {
    expect(() => requireAgents(withAgentRows(resolveConfig({}), { fix: row('lmstudio') }))).toThrow('no agent named lmstudio for fix jobs');
    expect(() => requireAgents(withAgentRows(resolveConfig({}), { delve: row('nobody') }))).not.toThrow();
    expect(() => requireAgents(resolveConfig({}))).not.toThrow();
  });
});
