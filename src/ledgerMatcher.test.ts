import { describe, expect, it } from 'vitest';
import { agentFor } from './agent/index.mjs';
import { resolveConfig } from './config.mjs';
import { saturateArgsOf } from './saturate.mjs';
import { ledgerMatchConfigOf, requireLedgerMatcher, sourceConfigOf, withMatcher } from './saturateJobs.mjs';

const codexPriced = { codex: { models: { match: 'gpt-m', ledgerMatch: 'gpt-l' }, prices: { 'gpt-m': { input: 1, cachedInput: 0.1, output: 5 }, 'gpt-l': { input: 2, cachedInput: 0.2, output: 10 } } } };

describe('the ledger matcher', () => {
  it('runs on Claude by default, on its ledgerMatch model', () => {
    const m = ledgerMatchConfigOf(resolveConfig({}));
    expect(agentFor(m, 'match').name).toBe('claude');
    expect(m.claude.models.match).toBe('opus');
  });

  it('runs on the agent saturate.matcher names, on its ledgerMatch model, else its match model', () => {
    const m = ledgerMatchConfigOf(resolveConfig({ ...codexPriced, saturate: { matcher: 'codex' } }));
    expect(agentFor(m, 'match').name).toBe('codex');
    expect(m.codex.models.match).toBe('gpt-l');
    const plain = ledgerMatchConfigOf(resolveConfig({ codex: { ...codexPriced.codex, models: { match: 'gpt-m' } }, saturate: { matcher: 'codex' } }));
    expect(plain.codex.models.match).toBe('gpt-m');
  });

  it("takes agents.fold over saturate.matcher, and --matcher over both; a delve's source over agents.review", () => {
    expect(agentFor(ledgerMatchConfigOf(resolveConfig({ ...codexPriced, agents: { fold: 'codex' } })), 'match').name).toBe('codex');
    const flagged = withMatcher(resolveConfig({ ...codexPriced, agents: { fold: 'claude' } }), 'codex');
    expect(agentFor(ledgerMatchConfigOf(flagged), 'match').name).toBe('codex');
    expect(agentFor(sourceConfigOf(resolveConfig({ agents: { review: 'gemini' } }), 'codex'), 'review-codex').name).toBe('codex');
  });

  it('takes --matcher for one command, and refuses a matcher the config cannot run', () => {
    const cfg = resolveConfig({});
    expect(saturateArgsOf(cfg, ['fold', 'src', '--matcher', 'codex']).matcher).toBe('codex');
    expect(() => requireLedgerMatcher({ ...cfg, codex: { ...cfg.codex, models: { ...cfg.codex.models, match: '' } }, saturate: { ...cfg.saturate, matcher: 'codex' } })).toThrow(/ledger matcher: codex needs `codex.models.match`/);
    expect(() => requireLedgerMatcher({ ...cfg, saturate: { ...cfg.saturate, matcher: 'gemini' } })).toThrow(/no agent named gemini/);
  });
});
