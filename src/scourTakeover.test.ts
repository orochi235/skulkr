import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveScourOf } from './delveLive.mjs';
import { writeLedger } from './ledger.mjs';
import { saturateCommand } from './saturate.mjs';
import { fixingRunner, project, scratch } from './scourTestKit.ts';

let fleetWas: string | undefined;
const children: ChildProcess[] = [];
beforeEach(() => {
  fleetWas = process.env.SKULKR_FLEET;
  process.env.SKULKR_FLEET = scratch();
});
afterEach(() => {
  if (fleetWas === undefined) delete process.env.SKULKR_FLEET;
  else process.env.SKULKR_FLEET = fleetWas;
  for (const c of children.splice(0)) {
    try { process.kill(c.pid!, 'SIGCONT'); process.kill(c.pid!, 'SIGKILL'); } catch { /* gone */ }
  }
});

const env = { CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: 'session-1' };
const sleeper = (detached = false) => {
  const c = spawn('sleep', ['60'], { detached, stdio: 'ignore' });
  children.push(c);
  return c.pid!;
};
const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

/** A project whose `src` fix run 1 is live in process `run`, its fixer on batch 1 (D1, D2) in a pool tree holding one
 *  commit for D1 and a file it never committed; batch 2 (D3) not started. */
const liveFixRun = (lease: object = {}) => {
  const p = project();
  Object.assign(p.cfg.gate, { command: ['true'], cwd: 'root' });
  p.cfg.git.push = false;
  const main = p.git('rev-parse', 'main');
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/x.ts:${k}`, sightings: [1] });
  writeLedger(p.cfg, { area: 'src', commit: main, files: ['src/x.ts'], occasions: Array.from({ length: 10 }, () => ({})), defects: [1, 2, 3].map(defect) });
  const runDir = join(p.cfg.state, 'scour', 'fix-1');
  mkdirSync(join(runDir, 'jobs', 'src~b1'), { recursive: true });
  writeFileSync(join(runDir, 'jobs', 'src~b1', 'fix.log'), 'skulkr: commit 1/2 for D1\n');
  writeFileSync(join(runDir, 'record.json'), JSON.stringify({ run: 1, area: 'src', commit: main, on: 'main', ledgerCommit: main, size: 9, started: new Date().toISOString(), batches: [] }));
  const run = sleeper();
  const group = sleeper(true);
  const at = new Date(Date.now() + 1000).toISOString();
  writeFileSync(join(p.cfg.state, 'scour', 'src', 'lock'), JSON.stringify({ pid: run, at, does: 'fix', max: 2, jobs: 'fix-1', batches: [{ n: 1, ids: ['D1', 'D2'] }, { n: 2, ids: ['D3'] }], ...lease }));
  const tree = join(p.cfg.state, 'trees', 't1');
  execFileSync('git', ['clone', '-q', '--shared', p.root, tree]);
  execFileSync('git', ['checkout', '-q', '--detach', main], { cwd: tree });
  writeFileSync(join(tree, 'src', 'a.ts'), 'export const a = 1;\n');
  execFileSync('git', ['add', '.'], { cwd: tree });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'fix one\n\nDefect: D1'], { cwd: tree });
  writeFileSync(join(tree, 'src', 'half.ts'), 'export const h = 1;\n');
  writeFileSync(join(p.cfg.state, 'trees', 't1.lease'), JSON.stringify({ pid: run, at, group }));
  const guide = (...argv: string[]) => {
    const said: string[] = [];
    return saturateCommand(p.cfg, fixingRunner().runner, p.root, ['drive', ...argv], (l: string) => said.push(l), { env }).then((r: any) => ({ r, said }));
  };
  return { ...p, run, group, runDir, guide };
};

describe('skulkr scour drive --take', () => {
  it("stops the run and opens its batch as a guided one, keeping the fixer's commits", async () => {
    const { cfg, git, run, runDir, guide } = liveFixRun();
    const { r, said } = await guide('src', '--take');
    expect(alive(run)).toBe(false);
    expect(r.n).toBe(1);
    expect(r.record).toMatchObject({ guided: true, guide: { n: 1 }, takenOver: { by: 'session-1', fixerCommits: 1 } });
    expect(r.record.finished).toBeUndefined();
    expect(git('log', '--format=%s', 'main..scour1-src-b1')).toBe('fix one');
    expect(said).toContain('the fixer left 1 paths uncommitted, not kept: src/half.ts');
    expect(said.some((l) => l.includes('1 batches not started stay open'))).toBe(true);
    expect(readFileSync(join(runDir, 'jobs', 'src~b1', 'scour.md'), 'utf8')).toMatch(/^## Fix the rule, not the case\n[\s\S]*D2/);
    expect(liveScourOf(cfg, 'src')).toMatchObject({ guided: true, batches: [{ n: 1, ids: ['D1', 'D2'] }] });

    const { r: landed } = await guide('src', '--land');
    expect(landed.landing).toMatch(/^main fast-forwarded/);
    expect(landed.batches.map((b: any) => b.verdicts.map((v: any) => [v.id, v.verdict]))).toEqual([[['D1', 'fixed'], ['D2', 'not fixed']]]);
    expect(git('show', 'main:src/a.ts')).toContain('export const a');
  });

  it('refuses a run that is landing, and an area with no fix run', async () => {
    const landing = liveFixRun({ landing: true });
    await expect(landing.guide('src', '--take')).rejects.toThrow('is landing');
    expect(alive(landing.run)).toBe(true);
    const idle = liveFixRun({ does: 'delve' });
    await expect(idle.guide('src', '--take')).rejects.toThrow('has no fix run going to take over');
  });
});
