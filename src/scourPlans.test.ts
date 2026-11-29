import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { saturateCommand } from './saturate.mjs';
import { dropPlan, plannedIn, writePlan } from './scourPlans.mjs';
import { fakeRunner, project } from './scourTestKit.ts';

describe('delve plans', () => {
  it('lists a live plan\'s areas and forgets them once dropped', () => {
    const { cfg } = project();
    writePlan(cfg, ['lib', 'src'], new Date().toISOString());
    expect(plannedIn(cfg)).toEqual(['lib', 'src']);
    dropPlan(cfg);
    expect(plannedIn(cfg)).toEqual([]);
  });

  it('ignores a dead process\'s plan, and the next writer deletes it', () => {
    const { cfg } = project();
    const dir = join(cfg.state, 'scour', 'plans');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '999999.json'), JSON.stringify({ pid: 999999, at: new Date().toISOString(), areas: ['gone'] }));
    expect(plannedIn(cfg)).toEqual([]);
    writePlan(cfg, ['lib'], new Date().toISOString());
    expect(readdirSync(dir)).toEqual([`${process.pid}.json`]);
    dropPlan(cfg);
  });

  it('holds what a named scour run has left while it runs, and nothing after', async () => {
    const { root, cfg } = project(['lib', 'src']);
    const seen = new Set<string>();
    await saturateCommand(cfg, fakeRunner([['A'], ['B']]), root, ['run', 'lib', 'src', '--max', '1'], () => seen.add(plannedIn(cfg).join(' ')));
    expect([...seen]).toEqual(expect.arrayContaining(['src', '']));
    expect(existsSync(join(cfg.state, 'scour', 'plans', `${process.pid}.json`))).toBe(false);
  });
});
