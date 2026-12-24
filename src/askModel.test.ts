import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveConfig } from './config.mjs';
import { withAgentRows } from './agentTable.mjs';

const lines: string[] = [];
vi.mock('node:child_process', async (real) => ({
  ...(await real<typeof import('node:child_process')>()),
  spawnSync: (_bin: string, args: string[]) => { lines.push(args[1]); return { status: 0 }; },
}));
const { askModel, runStage } = await import('./askModel.mjs');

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

describe('runStage', () => {
  it('keeps what a job says and reads in its log as it works, and still answers with its reply', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-stage-'));
    const path = process.env.PATH;
    try {
      const events = [
        { type: 'assistant', message: { content: [{ type: 'text', text: 'Reading the rules first.' }] } },
        { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'src/a.ts' } }] } },
        { type: 'result', result: 'the reply', total_cost_usd: 0.5 },
      ];
      const [bin, tree] = [join(dir, 'bin'), join(dir, 'tree')];
      mkdirSync(bin);
      mkdirSync(tree);
      // Stands in for the CLI: a stream where the line asks for one.
      writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat <<'EOF'\n${events.map((e) => JSON.stringify(e)).join('\n')}\nEOF\n`);
      chmodSync(join(bin, 'claude'), 0o755);
      process.env.PATH = `${bin}:${path}`;
      const logFile = join(dir, 'reading.log');
      const got = await runStage(resolveConfig({}), 'triage', 'q', { cwd: tree, files: ['src/a.ts', 'src/b.ts'], logFile });
      expect(got).toMatchObject({ reply: 'the reply', costUsd: 0.5 });
      expect(readFileSync(logFile, 'utf8').trim().split('\n')).toEqual([
        'onto: progress 0/2', 'skulkr: says: Reading the rules first.', 'skulkr: reads src/a.ts', 'onto: progress 1/2',
      ]);
    } finally {
      process.env.PATH = path;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
