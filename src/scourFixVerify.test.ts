import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { scourFix } from './scourFix.mjs';
import { fixingRunner, project } from './scourTestKit.ts';

/** A project whose ledger plans `n` defects (two batches past 16), with a verify step whose jobs answer `exit()`. */
const verifiable = (n: number) => {
  const p = project();
  p.cfg.checks = { verify: { command: 'run {files}' } };
  const defects = Array.from({ length: n }, (_, k) => ({ id: `D${k + 1}`, claim: `claim ${k + 1}`, where: `src/f.ts:${k + 1}`, sightings: [1] }));
  writeLedger(p.cfg, { area: 'src', commit: p.git('rev-parse', 'main'), files: ['src/f.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects });
  return p;
};

const runnerAnswering = (exit: () => string) => {
  const verified: string[] = [];
  const { runner: fixing } = fixingRunner();
  const runner = {
    ...fixing,
    run: async (job: { to: string; task: string }, opts: { cwd: string }) => {
      if (!/verify/.test(job.task)) return fixing.run(job, opts);
      verified.push(job.task);
      mkdirSync(job.to, { recursive: true });
      writeFileSync(join(job.to, 'exit'), '0');
      writeFileSync(join(job.to, 'verify.exit'), exit());
      writeFileSync(join(job.to, 'verify.log'), exit() === '0' ? 'ok\n' : 'FAIL src/f.test.ts\n');
      return { status: 0 };
    },
  };
  return { runner, verified };
};

describe('one verify a fix run', () => {
  it('verifies a run of several batches once, at its end, each batch taking the verdict', async () => {
    const { root, cfg } = verifiable(17);
    const { runner, verified } = runnerAnswering(() => '0');
    const said: string[] = [];
    const record = await scourFix(cfg, runner, root, 'src', { ready: true }, (l: string) => said.push(l));
    expect(verified).toHaveLength(1);
    const batches = record.areas[0].batches;
    expect(batches).toHaveLength(2);
    for (const b of batches) expect(b.verify).toMatchObject({ ok: true, once: true });
    expect(record.ready).toBe('scour1-src-b2');
    expect(said).toContain("verify: the run's batches passed together");
  });

  it('lands none of a run whose batches fail together', async () => {
    const { root, cfg } = verifiable(17);
    const { runner } = runnerAnswering(() => '1');
    const said: string[] = [];
    const record = await scourFix(cfg, runner, root, 'src', { ready: true }, (l: string) => said.push(l));
    for (const b of record.areas[0].batches) expect(b.verify).toMatchObject({ ok: false, once: true });
    expect(record.ready).toBeUndefined();
    expect(said).toContain('land: no verified fix branch to land');
  }, 20_000);

  it('verifies a run of one batch after its fixer, as before', async () => {
    const { root, cfg } = verifiable(3);
    const { runner, verified } = runnerAnswering(() => '0');
    const record = await scourFix(cfg, runner, root, 'src', { ready: true }, () => {});
    expect(verified).toHaveLength(1);
    expect(record.areas[0].batches[0].verify).toMatchObject({ ok: true });
    expect(record.areas[0].batches[0].verify.once).toBeUndefined();
  });
});
