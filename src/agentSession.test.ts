import { describe, expect, it } from 'vitest';
import { agentSessionOf } from './agentSession.mjs';

describe('agentSessionOf', () => {
  it("takes Claude Code's session from its environment", () => {
    expect(agentSessionOf({ CLAUDE_PID: '42', CLAUDE_CODE_SESSION_ID: 's-1' }, () => [])).toMatchObject({ pid: 42, agent: 'Claude Code', label: 'Claude Code session s-1' });
  });

  it('finds the nearest Codex process above the command', () => {
    const ancestors = () => [{ pid: 9, command: '/bin/zsh' }, { pid: 7, command: '/opt/homebrew/lib/node_modules/@openai/codex/vendor/codex/codex' }, { pid: 5, command: 'node' }];
    expect(agentSessionOf({}, ancestors)).toMatchObject({ pid: 7, agent: 'Codex', label: 'Codex session pid 7' });
  });

  it('uses the Codex launcher PID when process ancestry is unavailable', () => {
    const env = { CODEX_SESSION_PID: '42', CODEX_THREAD_ID: 's-2' };
    expect(agentSessionOf(env, () => [])).toMatchObject({ pid: 42, kind: 'codex', label: 'Codex session s-2' });
  });

  it('answers null outside either', () => {
    expect(agentSessionOf({}, () => [{ pid: 9, command: '/bin/zsh' }])).toBeNull();
  });
});
