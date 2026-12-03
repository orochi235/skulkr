import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { scourFix } from './scourFix.mjs';
import { landPreflightFor, scourCfgOf } from './scourLand.mjs';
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

/** A project whose `src` ledger holds nine defects on one file, so triage makes two batches, and a gate of `gate`. */
const fixable = (gate: string[]) => {
  const p = project();
  Object.assign(p.cfg.gate, { command: gate, cwd: 'root' });
  p.cfg.git.push = false;
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, sightings: [1] });
  writeLedger(p.cfg, { area: 'src', commit: p.git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: Array.from({ length: 17 }, (_, k) => defect(k + 1)) });
  return p;
};

describe('landing a scour fix run', () => {
  it('names its branches and batches for scour, leaving the rounds\' names as they were', () => {
    const { cfg } = project();
    const scour = scourCfgOf(cfg);
    expect(scour.names.batch('2026-11-27', 12)).toBe('batch/2026-11-27-scour12');
    expect(scour.names.idOf('scour12-src-b2')).toBe('src-b2');
    expect(scour.names.area(12, 'src-b2')).toBe('scour12-src-b2');
    expect(cfg.names.area(12, 'src')).toBe('audit12-src');
  });

  it('lands the area\'s newest branch on main with its record, and deletes the branches main now holds', async () => {
    const { root, cfg, git } = fixable(['true']);
    const said: string[] = [];
    const record = await scourFix(cfg, fixingRunner().runner, root, 'src', {}, (l: string) => said.push(l));
    expect(record.landing).toMatch(/^main fast-forwarded/);
    expect(git('show', 'main:src/b1.ts')).toContain('b1');
    expect(git('show', 'main:src/b2.ts')).toContain('b2');
    expect(git('show', 'main:.skulkr/scour/fix-1/record.json')).toContain('"area": "src"');
    // The ledger lands with its fixes, so the registry holds its defects to close.
    expect(git('ls-tree', '-r', '--name-only', 'main', '.skulkr/scour/src')).toContain('ledger.json');
    expect(git('branch', '--list', 'scour1-*')).toBe('');
    expect(said.some((l) => l.startsWith('land: scour1-src-b2, 2 commits from fix runs 1'))).toBe(true);
    expect(existsSync(join(cfg.state, 'left-out.json'))).toBe(false);
  });

  it('leaves main and the branch alone when the gate is red, and with --ready', async () => {
    const red = fixable(['false']);
    const before = red.git('rev-parse', 'main');
    const record = await scourFix(red.cfg, fixingRunner().runner, red.root, 'src', {}, () => {});
    expect(record.landing).not.toMatch(/fast-forwarded/);
    expect(red.git('rev-parse', 'main')).toBe(before);
    expect(red.git('branch', '--list', 'scour1-src-b2')).toContain('scour1-src-b2');

    // --land lands the kept branch once the gate is green, as the same run, without fixing anything.
    red.cfg.gate.command = ['true'];
    const said: string[] = [];
    const relanded = await scourFix(red.cfg, fixingRunner().runner, red.root, 'src', { land: true }, (l: string) => said.push(l));
    expect(relanded.run).toBe(1);
    expect(relanded.batches).toHaveLength(2);
    expect(relanded.relanded).toBeTruthy();
    expect(relanded.landing).toMatch(/^main fast-forwarded/);
    expect(red.git('show', 'main:src/b2.ts')).toContain('b2');
    expect(red.git('branch', '--list', 'scour1-*')).toBe('');
    expect(existsSync(join(red.cfg.state, 'scour', 'fix-2'))).toBe(false);
    expect(said.some((l) => l.includes('landing only'))).toBe(true);
    await expect(scourFix(red.cfg, fixingRunner().runner, red.root, 'src', { land: true }, () => {})).rejects.toThrow(/no unlanded fix branch/);

    const ready = fixable(['true']);
    const was = ready.git('rev-parse', 'main');
    const kept = await scourFix(ready.cfg, fixingRunner().runner, ready.root, 'src', { ready: true }, () => {});
    expect(kept.ready).toBe('scour1-src-b2');
    expect(ready.git('rev-parse', 'main')).toBe(was);
  });
});

describe('landPreflightFor', () => {
  const cfg = { saturate: { landPreflight: false } };
  const runs = [{ n: 3, record: {} }, { n: 4, record: { guided: true } }];

  it("takes the preflight for a lane carrying a guided run, whose commits no verify checked, else the config's", () => {
    expect(landPreflightFor(cfg, [{ carried: [3] }], runs)).toBe(false);
    expect(landPreflightFor(cfg, [{ carried: [3] }, { carried: [4] }], runs)).toBe(true);
    expect(landPreflightFor({ saturate: { landPreflight: true } }, [{ carried: [3] }], runs)).toBe(true);
  });
});
