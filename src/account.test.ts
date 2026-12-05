import { describe, expect, it } from 'vitest';
import { accountLabelFor, configDir, leaseBadgeOf } from './account.mjs';
import { sourcesAgentOf } from './saturateJobs.mjs';

describe('accountLabelFor', () => {
  it('names a `.claude-<name>` directory `<NAME>`, and none for plain `.claude` or no directory', () => {
    expect(accountLabelFor('/u/.claude-abc', {})).toBe('ABC');
    expect(accountLabelFor('/u/.claude', {})).toBeNull();
    expect(accountLabelFor(undefined, {})).toBeNull();
  });

  it('takes an override by path, then by name, an empty one hiding the badge', () => {
    expect(accountLabelFor('/u/.claude-abc', { '/u/.claude-abc': 'Home', '.claude-abc': 'X' })).toBe('Home');
    expect(accountLabelFor('/u/.claude', { '.claude': 'Main' })).toBe('Main');
    expect(accountLabelFor('/u/.claude-abc', { '.claude-abc': '' })).toBeNull();
  });
});

describe('configDir', () => {
  it('reads CLAUDE_CONFIG_DIR, else ~/.claude', () => {
    expect(configDir({ CLAUDE_CONFIG_DIR: '/u/.claude-abc' })).toBe('/u/.claude-abc');
    expect(configDir({})).toMatch(/\/\.claude$/);
  });
});

describe('leaseBadgeOf', () => {
  it("badges a lease whose jobs run on Codex GPT, and any other by its Claude account", () => {
    expect(leaseBadgeOf({ agent: 'codex', configDir: '/u/.claude-msb' }, {})).toBe('GPT');
    expect(leaseBadgeOf({ agent: 'claude', configDir: '/u/.claude-msb' }, {})).toBe('MSB');
    expect(leaseBadgeOf({ configDir: '/u/.claude-msb' }, {})).toBe('MSB');
  });
});

describe('sourcesAgentOf', () => {
  it('names the agent the sources share, so a Codex-only delve badges GPT, and claude for a mix', () => {
    expect(sourcesAgentOf({}, ['codex'])).toBe('codex');
    expect(leaseBadgeOf({ agent: sourcesAgentOf({}, ['codex']) })).toBe('GPT');
    expect(sourcesAgentOf({}, ['claude'])).toBe('claude');
    expect(sourcesAgentOf({}, ['claude', 'codex'])).toBe('claude');
    expect(leaseBadgeOf({ agent: 'Codex' })).toBe('GPT');
  });
});
