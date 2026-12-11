import { describe, expect, it } from 'vitest';
import { requireUnsandboxed } from './agentSandbox.mjs';

const sandboxed = { CODEX_SANDBOX: 'seatbelt', CODEX_HOME: '/h/codex' };

describe('requireUnsandboxed', () => {
  it("refuses the local runner inside a Codex sandbox that keeps an agent's home shut, naming it", () => {
    expect(() => requireUnsandboxed({ onThisMachine: true }, 'saturate a', sandboxed, (d: string) => d !== '/h/codex')).toThrow(/cannot write \/h\/codex,/);
  });

  it('lets it run where the sandbox grants both homes, outside a sandbox, or on another runner', () => {
    expect(() => requireUnsandboxed({ onThisMachine: true }, 'saturate a', sandboxed, () => true)).not.toThrow();
    expect(() => requireUnsandboxed({ onThisMachine: true }, 'saturate a', {}, () => false)).not.toThrow();
    expect(() => requireUnsandboxed({}, 'saturate a', sandboxed, () => false)).not.toThrow();
  });
});
