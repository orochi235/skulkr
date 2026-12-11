import { describe, expect, it } from 'vitest';
import { requireUnsandboxed } from './agentSandbox.mjs';

describe('requireUnsandboxed', () => {
  it("refuses the local runner inside Codex's sandbox, and nothing else", () => {
    expect(() => requireUnsandboxed({ onThisMachine: true }, 'saturate a', { CODEX_SANDBOX: 'seatbelt' })).toThrow(/inside Codex's sandbox/);
    expect(() => requireUnsandboxed({ onThisMachine: true }, 'saturate a', {})).not.toThrow();
    expect(() => requireUnsandboxed({}, 'saturate a', { CODEX_SANDBOX: 'seatbelt' })).not.toThrow();
  });
});
