import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codexStretchCostOf, codexThreadOf, nextOpenedBy } from './codexCost.mjs';
import { guidedCostOf } from './guidedCost.mjs';
import { scratch } from './scourTestKit.ts';

const PRICES = { 'gpt-x': { input: 2, cachedInput: 0.1, output: 10 } };
const ID = '01a2721d-f507-7db1-a34f-53cf8ec391a5';

/** A rollout for thread `ID` under `home`, its token totals growing by `steps` ([iso time, input, cached, output]). */
const rollout = (home: string, steps: [string, number, number, number][]) => {
  const dir = join(home, 'sessions', '2026', '12', '13');
  mkdirSync(dir, { recursive: true });
  let t = { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0 };
  const lines = [{ timestamp: steps[0]![0], type: 'turn_context', payload: { model: 'gpt-x' } }];
  for (const [at, input, cached, output] of steps) {
    t = { ...t, input_tokens: t.input_tokens + input, cached_input_tokens: t.cached_input_tokens + cached, output_tokens: t.output_tokens + output };
    lines.push({ timestamp: at, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: t } } } as never);
  }
  writeFileSync(join(dir, `rollout-2026-12-13T20-14-55-${ID}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
};

describe('codexStretchCostOf', () => {
  it("prices the growth of a thread's token totals inside the stretch", () => {
    const home = scratch();
    rollout(home, [
      ['2026-12-15T10:00:00Z', 1_000_000, 0, 0], // before: $2, not counted
      ['2026-12-15T11:00:00Z', 1_000_000, 1_000_000, 100_000], // $0.10 + $1
      ['2026-12-15T11:30:00Z', 2_000_000, 1_000_000, 0], // $2 + $0.10
      ['2026-12-15T13:00:00Z', 1_000_000, 0, 0], // after: not counted
    ]);
    const env = { CODEX_HOME: home };
    const from = Date.parse('2026-12-15T10:30:00Z');
    const to = Date.parse('2026-12-15T12:00:00Z');
    expect(codexStretchCostOf({ id: ID, from, to, prices: PRICES, env })).toBeCloseTo(3.2);
    expect(codexStretchCostOf({ id: ID, from, to, prices: {}, env })).toBeNull();
    expect(codexStretchCostOf({ id: 'missing', from, to, prices: PRICES, env })).toBeNull();
  });

  it('reads the thread from a guided batch log, and stops a batch where its thread opened another', () => {
    expect(codexThreadOf(`skulkr: guided by Codex session ${ID}\n`)).toBe(ID);
    expect(codexThreadOf('skulkr: guided by Claude Code session abc\n')).toBeNull();
    const home = scratch();
    const scour = join(home, 'scour');
    const job = (run: string, area: string, log: string) => {
      const dir = join(scour, run, 'jobs', area);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'fix.log'), log);
      writeFileSync(join(dir, 'guided.json'), JSON.stringify({ tree: '/r/.worktrees/t', n: 1 }));
      return dir;
    };
    const mine = job('fix-1', 'a~b1', `skulkr: guided by Codex session ${ID}\n`);
    // The batch's group member opens with it, and another thread's batch is not this thread's.
    job('fix-1', 'b~b1', `skulkr: guided by Codex session ${ID}\n`);
    job('fix-2', 'c~b1', 'skulkr: guided by Codex session other\n');
    expect(nextOpenedBy(scour, ID, 0, 'fix-1', 1)).toBe(Infinity);
    job('fix-1', 'a~b2', `skulkr: guided by Codex session ${ID}\n`);
    expect(nextOpenedBy(scour, ID, 0, 'fix-1', 1)).toBeLessThan(Infinity);
    // With no rollout kept, a Codex batch's cost is unknown, never a Claude transcript's.
    expect(guidedCostOf({ guide: { tree: '/r/.worktrees/t' }, jobDir: mine, guidedFile: 'guided.json', prices: {}, codexPrices: PRICES, env: { CODEX_HOME: home, CLAUDE_CONFIG_DIR: home } })).toBeNull();
  });
});
