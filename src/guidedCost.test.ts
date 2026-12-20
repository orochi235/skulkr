import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guidedCostOf, runningFixerCostOf } from './guidedCost.mjs';
import { scratch } from './scourTestKit.ts';

const PRICES = { 'claude-opus-5-5': { input: 4, cacheRead: 0.2, output: 20 } };

/** A subagent transcript in `config` that began at `at`, worked in worktree `tree`, and wrote `output` tokens. */
const transcript = (config: string, id: string, at: string, tree: string, output: number) => {
  const dir = join(config, 'projects', '-proj', 'sess', 'subagents');
  mkdirSync(dir, { recursive: true });
  const lines = [
    { type: 'user', timestamp: at, message: { role: 'user', content: `cd /r/.worktrees/${tree} && git log` } },
    { type: 'assistant', timestamp: at, message: { id: `m-${id}`, model: 'claude-opus-5-5', content: [], usage: { output_tokens: output } } },
  ];
  writeFileSync(join(dir, `agent-${id}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
};

describe('guidedCostOf', () => {
  it("prices the fixer that worked in the batch's worktree, and is null before one is found", () => {
    const root = scratch();
    const config = join(root, 'config');
    const jobDir = join(root, 'job');
    mkdirSync(jobDir, { recursive: true });
    const env = { CLAUDE_CONFIG_DIR: config };
    const guide = { tree: '/r/.worktrees/w-scour-guide7' };
    const cost = () => guidedCostOf({ guide, jobDir, guidedFile: 'guided.json', prices: PRICES, env });
    writeFileSync(join(jobDir, 'guided.json'), '{}');
    expect(cost()).toBeNull();
    const now = new Date().toISOString();
    transcript(config, 'mine', now, 'w-scour-guide7', 1_000_000);
    transcript(config, 'other', now, 'w-scour-guide8', 2_000_000);
    expect(cost()).toBeCloseTo(20);
  });
});

describe('runningFixerCostOf', () => {
  it("prices the session that reads the batch's input directory, begun since the job, and is null with none", () => {
    const config = join(scratch(), 'config');
    const session = (name: string, area: string, output: number) => {
      const dir = join(config, 'projects', '-trees-t1');
      mkdirSync(dir, { recursive: true });
      const lines = [
        { type: 'user', message: { role: 'user', content: `cat .skulkr/in/${area}~b1/scour.md` } },
        { type: 'assistant', message: { id: `m-${name}`, model: 'claude-opus-5-5', content: [], usage: { output_tokens: output } } },
      ];
      writeFileSync(join(dir, `${name}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    };
    const since = new Date(Date.now() - 60_000).toISOString();
    const ask = (area: string) => runningFixerCostOf({ configDir: config, prices: PRICES, area, key: 'b1', since });
    expect(ask('a')).toBeNull();
    session('other', 'b', 1_000_000);
    session('mine', 'a', 50_000);
    expect(ask('a')).toBeCloseTo(1, 10);
    expect(runningFixerCostOf({ configDir: config, prices: PRICES, area: 'a', key: 'b1', since: new Date(Date.now() + 60_000).toISOString() })).toBeNull();
  });
});
