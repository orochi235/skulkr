import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveConfig } from './config.mjs';
import { withAgentRows } from './agentTable.mjs';

const lines: string[] = [];
vi.mock('node:child_process', async (real) => ({
  ...(await real<typeof import('node:child_process')>()),
  spawnSync: (_bin: string, args: string[]) => { lines.push(args[1]); return { status: 0 }; },
}));
const { askModel } = await import('./askModel.mjs');

afterEach(() => { lines.length = 0; });

describe('askModel', () => {
  it("runs its stage's harness: categorize and causes have slots of their own", () => {
    const cfg = withAgentRows(resolveConfig({ codex: { prices: { 'gpt-m': { input: 1, cachedInput: 0.1, output: 5 } } } }), { categorize: { harness: 'codex', model: 'gpt-m', effort: null } });
    askModel(cfg, 'q', { stage: 'categorize' });
    askModel(cfg, 'q', { stage: 'causes' });
    askModel(cfg, 'q');
    expect(lines.map((l) => (l.includes('codex exec') ? 'codex' : l.includes('claude -p') ? 'claude' : l))).toEqual(['codex', 'claude', 'claude']);
    expect(lines[1]).toContain('--model opus');
  });
});
