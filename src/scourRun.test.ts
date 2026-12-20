import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ledgerOf } from './ledger.mjs';
import { saturateCommand } from './saturate.mjs';
import { fakeRunner, project } from './scourTestKit.ts';
import { cutOf, writeCut } from './scourCut.mjs';
import { lanesOf } from './lanes.mjs';

const reviews = (tasks: string[]) => tasks.filter((t) => t.endsWith('-claude-claude')).map((t) => t.replace(/^proj-saturate-|-claude-claude$/g, ''));
const occasionsOf = (cfg: unknown, id: string) => ledgerOf(cfg, id)?.occasions.length ?? 0;
/** `cfg` with estimates allowed to stop a delve from its first pass, as the worked examples need. */
const early = (cfg: any) => ({ ...cfg, saturate: { ...cfg.saturate, minPasses: 0 } });

describe('a delve\'s cost cutoffs', () => {
  it('stops before a pass would spend past --usd', async () => {
    const { root, cfg } = project();
    const lines: string[] = [];
    // Passes cost $0.50, then $0.60 with their matcher: after two, $1.10 spent and a $0.55 pass would pass $1.50.
    await saturateCommand(cfg, fakeRunner([['A', 'B'], ['C', 'D'], ['E']]), root, ['src', '--usd', '1.5'], (l) => lines.push(l));
    expect(occasionsOf(cfg, 'src')).toBe(2);
    expect(lines).toContain('saturate src: stopped, another pass would take spending past the $1.50 limit ($1.10 spent)');
  });

  it('stops once the next defect would cost over --per-defect', async () => {
    const { root, cfg } = project();
    const lines: string[] = [];
    const seen = [['A', 'B', 'C', 'D'], ['D', 'B', 'E', 'F', 'G', 'H', 'I'], ['J', 'A', 'K', 'H'], ['A', 'D']];
    // Passes 2 to 4 found 5, 2 and 0 for $0.60 each; the prior, from passes 1 to 3, is 11/6: $0.60 / (8.83 / 4).
    await saturateCommand(early(cfg), fakeRunner(seen), root, ['src', '--per-defect', '0.25'], (l) => lines.push(l));
    expect(occasionsOf(cfg, 'src')).toBe(4);
    expect(lines).toContain('saturate src: stopped, the next defect would cost about $0.27, over the limit of $0.25');
  });
});

describe('skulkr scour run', () => {
  it('refuses an area the partition does not have, before delving any', async () => {
    const { root, cfg } = project(['lib', 'src']);
    const runner = fakeRunner([['A']]);
    await expect(saturateCommand(cfg, runner, root, ['run', 'lib', 'lib src'], () => {})).rejects.toThrow('no area "lib src"');
    expect(runner.tasks).toEqual([]);
  });

  it('finishes each named area in turn by default', async () => {
    const { root, cfg } = project(['lib', 'src']);
    const runner = fakeRunner([['A'], ['B'], ['C'], ['D']]);
    await saturateCommand(cfg, runner, root, ['run', 'lib', 'src', '--max', '2'], () => {});
    expect(reviews(runner.tasks)).toEqual(['lib-01', 'lib-02', 'src-01', 'src-02']);
  });

  it('skips an area another live process holds, and goes on to the next', async () => {
    const { root, cfg } = project(['lib', 'src']);
    mkdirSync(join(cfg.state, 'scour', 'lib'), { recursive: true });
    writeFileSync(join(cfg.state, 'scour', 'lib', 'lock'), JSON.stringify({ pid: process.ppid, at: new Date().toISOString() }));
    const runner = fakeRunner([['A'], ['B']]);
    const lines: string[] = [];
    await saturateCommand(cfg, runner, root, ['run', 'lib', 'src', '--max', '2'], (l) => lines.push(l));
    expect(reviews(runner.tasks)).toEqual(['src-01', 'src-02']);
    expect(lines.some((l) => /lib skipped, another skulkr scour is working on lib/.test(l))).toBe(true);
  });

  it('sends each pass to the cheapest next defect, skipping stopped areas, within --usd', async () => {
    const { root, cfg } = project(['lib', 'src']);
    // lib's second pass repeats its first, so nothing is unseen there and its stop rule holds; src goes next.
    const runner = fakeRunner([['A', 'B'], ['A', 'B'], ['C', 'D'], ['E']]);
    const lines: string[] = [];
    await saturateCommand(early(cfg), runner, root, ['run', 'lib', 'src', '--by', 'cheapest', '--usd', '2'], (l) => lines.push(l));
    expect(reviews(runner.tasks)).toEqual(['lib-01', 'lib-02', 'src-01']);
    expect(lines.at(-1)).toBe('scour run: spent $1.60 of $2.00');
  });

  it('spreads --passes over every area before any gets more', async () => {
    const { root, cfg } = project(['lib', 'src']);
    const runner = fakeRunner([['A'], ['B'], ['C'], ['D']]);
    await saturateCommand(cfg, runner, root, ['run', 'lib', 'src', '--by', 'spread', '--passes', '1'], () => {});
    expect(reviews(runner.tasks)).toEqual(['lib-01', 'src-01']);
  });

  it('wants a budget to run over every area, and a strategy it knows', async () => {
    const { root, cfg } = project();
    await expect(saturateCommand(cfg, fakeRunner([]), root, ['run'], () => {})).rejects.toThrow(/wants --usd/);
    await expect(saturateCommand(cfg, fakeRunner([]), root, ['run', 'src', '--by', 'random'], () => {})).rejects.toThrow(/--by wants one of finish, cheapest, spread/);
  });
});

describe('skulkr scour delve new', () => {
  it('lists the areas with no ledger yet, by priority, leaving out ignored ones and changing nothing on --dry', async () => {
    const { root, cfg } = project(['lib', 'src', 'web']);
    await saturateCommand(cfg, fakeRunner([['A']]), root, ['lib', '--max', '1'], () => {});
    await saturateCommand(cfg, fakeRunner([]), root, ['delve', 'run'], () => {});
    writeFileSync(join(cfg.state, 'tiers.json'), JSON.stringify({ web: '1', src: 'off' }));
    const lines: string[] = [];
    expect(await saturateCommand(cfg, fakeRunner([]), root, ['delve', 'new', '--dry'], (l) => lines.push(l))).toEqual(['web']);
    expect(lines).toEqual(['no ledger yet: web']);
    expect(cutOf(cfg, 'delve')).toEqual([]);
  });

  it('puts them above the cut after those already there, sets the lanes, and leaves a live drain to take them', async () => {
    const { root, cfg } = project(['lib', 'src', 'web']);
    await saturateCommand(cfg, fakeRunner([['A']]), root, ['lib', '--max', '1'], () => {});
    writeCut(cfg, 'delve', ['lib']);
    writeFileSync(join(cfg.state, 'scour', 'delve-drain.json'), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    const lines: string[] = [];
    await saturateCommand(cfg, fakeRunner([]), root, ['delve', 'new', '--lanes', '3'], (l) => lines.push(l));
    expect(cutOf(cfg, 'delve')).toEqual(['lib', 'src', 'web']);
    expect(lanesOf(cfg).delves).toBe(3);
    expect(lines).toEqual(['no ledger yet: src web', `delve drain live (pid ${process.pid})`, 'delves at once: 3; 3 above the cut']);
  });

  it('refuses areas, and any other queue', async () => {
    const { root, cfg } = project(['lib']);
    await expect(saturateCommand(cfg, fakeRunner([]), root, ['delve', 'new', 'lib'], () => {})).rejects.toThrow(/takes no areas/);
    await expect(saturateCommand(cfg, fakeRunner([]), root, ['fix', 'new'], () => {})).rejects.toThrow(/only the delve queue/);
  });
});
