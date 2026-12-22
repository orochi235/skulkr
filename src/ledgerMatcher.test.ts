import { describe, expect, it } from 'vitest';
import { agentFor } from './agent/index.mjs';
import { agentRowOf, withAgentRows } from './agentTable.mjs';
import { resolveConfig } from './config.mjs';
import { saturateArgsOf } from './saturate.mjs';
import { ledgerMatchConfigOf, requireLedgerMatcher, sourceConfigOf, withMatcher } from './saturateJobs.mjs';

const priced = resolveConfig({ codex: { prices: { 'gpt-l': { input: 2, cachedInput: 0.2, output: 10 } } } });
const codexFold = withAgentRows(priced, { fold: { harness: 'codex', model: 'gpt-l', effort: null } });

describe('the ledger matcher', () => {
  it("runs on the agents table's fold row, Claude on opus by default, as its match jobs", () => {
    const m = ledgerMatchConfigOf(resolveConfig({}));
    expect(agentFor(m, 'match').name).toBe('claude');
    expect(agentRowOf(m, 'match').model).toBe('opus');
    const c = ledgerMatchConfigOf(codexFold);
    expect(agentFor(c, 'match').name).toBe('codex');
    expect(agentRowOf(c, 'match').model).toBe('gpt-l');
  });

  it("takes --matcher over the table, on the first row that harness has; a delve's source over the review row", () => {
    const flagged = withMatcher(resolveConfig({}), 'codex');
    expect(agentFor(ledgerMatchConfigOf(flagged), 'match').name).toBe('codex');
    expect(agentRowOf(ledgerMatchConfigOf(flagged), 'match').model).toBe('gpt-6.2-sol');
    expect(agentFor(withMatcher(codexFold, 'claude'), 'fold').name).toBe('claude');
    const source = sourceConfigOf(resolveConfig({}), 'codex');
    expect(agentFor(source, 'review-codex').name).toBe('codex');
    expect(agentFor(source, 'delve').name).toBe('codex');
    expect(agentRowOf(sourceConfigOf(resolveConfig({}), 'claude'), 'delve')).toEqual({ harness: 'claude', model: 'opus', effort: 'medium' });
  });

  it('takes --matcher for one command, and refuses a matcher the config cannot run', () => {
    const cfg = resolveConfig({});
    expect(saturateArgsOf(cfg, ['fold', 'src', '--matcher', 'codex']).matcher).toBe('codex');
    expect(() => requireLedgerMatcher(withAgentRows(cfg, { fold: { harness: 'codex', model: null, effort: null } }))).toThrow(/ledger matcher: codex needs a model for fold/);
    expect(() => requireLedgerMatcher(withMatcher(cfg, 'gemini'))).toThrow(/no agent named gemini/);
    expect(() => requireLedgerMatcher(codexFold)).not.toThrow();
  });
});
