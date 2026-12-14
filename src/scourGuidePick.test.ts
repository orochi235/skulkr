import { rmSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { saturateCommand } from './saturate.mjs';
import { writeFixQueue } from './scourFixQueue.mjs';
import { openGuidedRunOf } from './scourGuide.mjs';
import { lockOf } from './scourGuideRun.mjs';
import { areasOfRun } from './fixRun.mjs';
import { fixingRunner, project, scratch } from './scourTestKit.ts';

let fleetWas: string | undefined;
beforeEach(() => {
  fleetWas = process.env.SKULKR_FLEET;
  process.env.SKULKR_FLEET = scratch();
});
afterEach(() => {
  if (fleetWas === undefined) delete process.env.SKULKR_FLEET;
  else process.env.SKULKR_FLEET = fleetWas;
});

const env = { CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session-1' };

/** A project whose areas each hold the given number of open defects, every one queued to fix. */
const queued = (open: Record<string, number>) => {
  const areas = Object.keys(open);
  const p = project(areas);
  for (const area of areas) {
    const defect = (k: number) => ({ id: `D${k}`, claim: `${area} claim ${k}`, where: `${area}/x.ts:${k}`, sightings: [1] });
    writeLedger(p.cfg, { area, commit: p.git('rev-parse', 'main'), files: [`${area}/x.ts`], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: open[area] }, (_, i) => defect(i + 1)) });
  }
  writeFixQueue(p.cfg, areas);
  const { runner } = fixingRunner();
  const drive = async (...argv: string[]) => {
    const said: string[] = [];
    const r: any = await saturateCommand(p.cfg, runner, p.root, ['drive', ...argv], (l: string) => said.push(l), { env });
    return { r, said, areas: areasOfRun(r).map((a: { area: string }) => a.area) };
  };
  return { ...p, drive };
};

const family = { 'ui.grid': 5, 'ui.strip': 4, 'ui.tabs': 4, core: 14 };

describe('skulkr scour drive <area> on a small area', () => {
  it('widens to a hybrid group of its small siblings, naming them and their open total first', async () => {
    const { cfg, drive } = queued(family);
    const { said, areas } = await drive('ui.strip');
    expect(said[0]).toBe('hybrid drive: ui.strip, ui.grid, ui.tabs (13 open)');
    expect(areas).toEqual(['ui.strip', 'ui.grid', 'ui.tabs']);
    expect(openGuidedRunOf(cfg, 'ui.tabs')?.n).toBe(openGuidedRunOf(cfg, 'ui.strip')?.n);
    expect(openGuidedRunOf(cfg, 'core')).toBeNull();
  });

  it('opens just the named area with --solo', async () => {
    const { cfg, drive } = queued(family);
    const { said, areas } = await drive('ui.strip', '--solo');
    expect(areas).toEqual(['ui.strip']);
    expect(said.some((l) => l.startsWith('hybrid drive'))).toBe(false);
    expect(openGuidedRunOf(cfg, 'ui.grid')).toBeNull();
  });

  it('leaves out a sibling a guided run holds, its session gone, pooling the rest of its family under the floor', async () => {
    const { cfg, drive } = queued(family);
    await drive('ui.tabs', '--solo');
    rmSync(lockOf(cfg, 'ui.tabs'));
    const { said, areas } = await drive('ui.grid');
    expect(said[0]).toBe('hybrid drive: ui.grid, ui.strip (9 open)');
    expect(areas).toEqual(['ui.grid', 'ui.strip']);
  });

  it('opens a big area alone', async () => {
    const { drive } = queued(family);
    const { said, areas } = await drive('core');
    expect(areas).toEqual(['core']);
    expect(said.some((l) => l.startsWith('hybrid drive'))).toBe(false);
  });

  it('refuses --solo anywhere but drive', async () => {
    const { cfg, root, drive } = queued(family);
    await expect(drive('--solo')).rejects.toThrow(/usage/);
    await expect(saturateCommand(cfg, fixingRunner().runner, root, ['fix', 'core', '--solo'], () => {}, { env })).rejects.toThrow('--solo is only for `scour drive <area>`');
  });
});

describe('skulkr scour drive with no area', () => {
  it('opens the next hybrid group from the fix queue', async () => {
    const { drive } = queued(family);
    const { said, areas } = await drive();
    expect(said[0]).toBe('hybrid drive: ui.grid, ui.strip, ui.tabs (13 open)');
    expect(areas).toEqual(['ui.grid', 'ui.strip', 'ui.tabs']);
  });

  it('opens the queue\'s top area when no family reaches the floor, then refuses once nothing is left', async () => {
    const { drive } = queued({ 'ui.grid': 3, core: 14 });
    const first = await drive();
    expect(first.said[0]).toBe('next drive: core (14 open)');
    expect(first.areas).toEqual(['core']);
    expect((await drive()).areas).toEqual(['ui.grid']);
    await expect(drive()).rejects.toThrow(/^nothing to drive/);
  });
});
