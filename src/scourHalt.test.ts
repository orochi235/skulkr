import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveScourOf } from './delveLive.mjs';
import { ledgerOf, writeLedger } from './ledger.mjs';
import { saturateCommand } from './saturate.mjs';
import { scourFix } from './scourFix.mjs';
import { isHalted } from './scourHalt.mjs';
import { fakeRunner, fixingRunner, project } from './scourTestKit.ts';

const lease = (cfg: { state: string }, area: string, extra: object, at = '2099-01-01T00:00:00.000Z') => {
  mkdirSync(join(cfg.state, 'scour', area), { recursive: true });
  writeFileSync(join(cfg.state, 'scour', area, 'lock'), JSON.stringify({ pid: process.pid, at, ...extra }));
};
const halt = (cfg: any, root: string, ...args: string[]) => saturateCommand(cfg, fakeRunner([]), root, ['halt', ...args], () => {});

describe('skulkr scour halt', () => {
  it('asks the run holding the ledger now, and no later one', async () => {
    const { root, cfg } = project();
    lease(cfg, 'src', { does: 'delve', max: 40 }, new Date(Date.now() - 1000).toISOString());
    await halt(cfg, root, 'src');
    expect(isHalted(cfg, 'src')).toBe(true);
    expect(liveScourOf(cfg, 'src')?.halted).toBe(true);
    lease(cfg, 'src', { does: 'delve', max: 40 }, new Date().toISOString());
    expect(isHalted(cfg, 'src')).toBe(false);
  });

  it('takes the ask back with --clear', async () => {
    const { root, cfg } = project();
    lease(cfg, 'src', { does: 'delve' }, new Date().toISOString());
    await halt(cfg, root, 'src');
    await halt(cfg, root, 'src', '--clear');
    expect(isHalted(cfg, 'src')).toBe(false);
  });

  it('refuses an area with nothing live, a run only landing, and a fix run of one batch', async () => {
    const { root, cfg } = project();
    await expect(halt(cfg, root, 'src')).rejects.toThrow('no live delve or fix run');
    lease(cfg, 'src', { does: 'fix', max: 3, landing: true }, new Date().toISOString());
    await expect(halt(cfg, root, 'src')).rejects.toThrow('only landing');
    lease(cfg, 'src', { does: 'fix', max: 1 }, new Date().toISOString());
    await expect(halt(cfg, root, 'src')).rejects.toThrow('one batch');
    // Parked by a usage limit, its one batch has yet to run.
    const run = join(cfg.state, 'scour', 'fix-1');
    mkdirSync(join(run, 'jobs', 'src~b1'), { recursive: true });
    writeFileSync(join(run, 'jobs', 'src~b1', 'fix.log'), '');
    const at = new Date(Date.now() - 5000).toISOString();
    lease(cfg, 'src', { does: 'fix', max: 1, jobs: 'fix-1' }, at);
    writeFileSync(join(cfg.state, 'scour', 'src', 'scour.log'), `${new Date(Date.now() + 5000).toISOString()} fix src~b1: stopped by the usage limit; parked until 2099-01-02T00:00:00.000Z\n`);
    await halt(cfg, root, 'src');
    expect(isHalted(cfg, 'src')).toBe(true);
  });

  it('ends a delve after the pass under way', async () => {
    const { root, cfg } = project();
    const runner = fakeRunner([['A'], ['B'], ['C'], ['D']]);
    const lines: string[] = [];
    let asked = false;
    await saturateCommand(cfg, runner, root, ['src', '--max', '4'], (l: string) => {
      lines.push(l);
      if (asked || !/^saturate src at /.test(l)) return;
      asked = true;
      void halt(cfg, root, 'src');
    });
    expect(ledgerOf(cfg, 'src')?.occasions.length).toBeLessThan(2);
    expect(lines.some((l) => l.startsWith('saturate src: canceled'))).toBe(true);
  });

  it('ends a fix run after the batch under way, keeping what that batch fixed', async () => {
    const { root, cfg, git } = project();
    const defects = Array.from({ length: 17 }, (_, k) => ({ id: `D${k + 1}`, claim: `claim ${k + 1}`, where: `src/f.ts:${k + 1}`, sightings: [1] }));
    writeLedger(cfg, { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects });
    const asks: Promise<unknown>[] = [];
    const record = await scourFix(cfg, fixingRunner().runner, root, 'src', { ready: true }, (l: string) => {
      if (/^batch 1: \d+ defects/.test(l)) asks.push(halt(cfg, root, 'src'));
    });
    await Promise.all(asks);
    expect(record.areas[0].batches.map((b: { n: number }) => b.n)).toEqual([1]);
    expect(record).toMatchObject({ halted: true, ready: 'scour1-src-b1' });
  });
});
