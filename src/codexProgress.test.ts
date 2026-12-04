import { describe, expect, it } from 'vitest';
import { createCodexCommitProgress } from './codexProgress.mjs';

const event = (type: string, item: object) => JSON.stringify({ type, item });

describe('the codex fixer filter', () => {
  it('says what the fixer says and starts, and counts each commit by its Defect trailer once its command ends', () => {
    const made: (string[] | null)[] = [[], ['fix a\n\nDefect: D1, D2'], ['tidy a']];
    const { start, feed } = createCodexCommitProgress(3, () => made.shift() ?? []);
    expect(start).toBe('onto: progress 0/3');
    expect(feed(event('item.completed', { type: 'agent_message', text: 'Looking at D1.' })).progress).toBe('skulkr: says: Looking at D1.');
    expect(feed(event('item.started', { type: 'command_execution', command: 'npx vitest run a.test.ts' })).progress).toBe('skulkr: running: npx vitest run a.test.ts');
    expect(feed(event('item.completed', { type: 'command_execution', command: 'npx vitest run a.test.ts' })).progress).toBeUndefined();
    expect(feed(event('item.completed', { type: 'command_execution', command: 'git commit -F m' })).progress).toBe('skulkr: commit 2/3 for D1 D2: fix a\nonto: progress 2/3');
    expect(feed(event('item.completed', { type: 'command_execution', command: 'git commit -m tidy' })).progress).toBe('skulkr: fixup commit: tidy a');
    expect(feed(JSON.stringify({ type: 'turn.completed', usage: {} })).keep).toBe(true);
  });
});
