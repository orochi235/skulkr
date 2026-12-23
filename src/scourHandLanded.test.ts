import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { scourFix } from './scourFix.mjs';
import { landed } from './scourCycles.mjs';
import { handLandedRunsOf, recordHandLandings } from './scourHandLanded.mjs';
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

/** A project with one fix run stopped at ready: its `src` ledger holds nine defects, and its gate passes. */
const readyRun = async () => {
  const p = project();
  Object.assign(p.cfg.gate, { command: ['true'], cwd: 'root' });
  p.cfg.git.push = false;
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
  writeLedger(p.cfg, { area: 'src', commit: p.git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 9 }, (_, k) => defect(k + 1)) });
  const run = await scourFix(p.cfg, fixingRunner().runner, p.root, 'src', { ready: true }, () => {});
  return { ...p, branch: run.ready as string };
};

const landingOf = (state: string) => JSON.parse(readFileSync(join(state, 'scour', 'fix-1', 'record.json'), 'utf8')).landing;

describe('recording hand landings', () => {
  it('records a ready run once a person merges its branch, and only then', async () => {
    const p = await readyRun();
    expect(handLandedRunsOf(p.cfg, p.root)).toEqual([]);
    expect(await recordHandLandings(p.cfg, p.root)).toMatch(/no hand-landed fix run/);

    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-ff', '-m', 'land by hand', p.branch);
    const merge = p.git('rev-parse', '--short=10', 'main');
    expect(handLandedRunsOf(p.cfg, p.root).map((f) => [f.run.n, f.sha])).toEqual([[1, merge]]);

    // --dry names it and changes nothing.
    const said: string[] = [];
    expect(await recordHandLandings(p.cfg, p.root, { dry: true }, (l: string) => said.push(l))).toMatch(/^1 hand-landed/);
    expect(said).toEqual([`land --hand: fix-1 ${p.branch} landed at ${merge}`]);
    expect(p.git('rev-parse', '--short=10', 'main')).toBe(merge);
    expect(landed(landingOf(p.cfg.state))).toBe(false);

    expect(await recordHandLandings(p.cfg, p.root)).toMatch(/^recorded 1 hand-landed fix run\(s\) on 1 area\(s\); main fast-forwarded/);
    expect(landingOf(p.cfg.state)).toBe(`main merged ${merge} by hand`);
    expect(landed(landingOf(p.cfg.state))).toBe(true);
    expect(JSON.parse(readFileSync(join(p.cfg.state, 'scour', 'fix-1', 'record.json'), 'utf8')).landedAt).toBe(new Date(p.git('show', '-s', '--format=%cI', merge)).toISOString());
    expect(JSON.parse(p.git('show', 'main:.skulkr/scour/fix-1/record.json')).landing).toBe(`main merged ${merge} by hand`);
    expect(p.git('ls-tree', '-r', '--name-only', 'main', '.skulkr/scour/src')).toContain('ledger.json');
    expect(p.git('branch', '--list', '*-scour-hand')).toBe('');
    expect(handLandedRunsOf(p.cfg, p.root)).toEqual([]);
  }, 15_000);
});
